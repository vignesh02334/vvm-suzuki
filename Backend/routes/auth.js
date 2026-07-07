const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db/db');
const { generateOTP, hashOTP, verifyOTP, getOTPExpiry } = require('../utils/otp');
const { sendOTPEmail } = require('../utils/email');

const router = express.Router();

function signToken(user) {
    return jwt.sign(
        { id: user.id, email: user.email, firstName: user.first_name },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );
}

// POST /api/auth/register
// Body: { firstName, lastName, email, phone, password }
router.post('/register', async (req, res) => {
    const { firstName, lastName, email, phone, password } = req.body;

    if (!firstName || !email || !phone || !password) {
        return res.status(400).json({ error: 'All fields are required.' });
    }

    try {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            // Check if email already exists
            const existing = await client.query('SELECT id, is_verified FROM users WHERE email = $1', [email]);
            if (existing.rows.length > 0) {
                if (existing.rows[0].is_verified) {
                    await client.query('ROLLBACK');
                    client.release();
                    return res.status(409).json({ error: 'An account with this email already exists.' });
                }
                // Unverified account — allow re-registration
                await client.query('DELETE FROM users WHERE email = $1', [email]);
            }

            const passwordHash = await bcrypt.hash(password, 12);

            await client.query(
                'INSERT INTO users (first_name, last_name, email, phone, password_hash) VALUES ($1, $2, $3, $4, $5)',
                [firstName, lastName || null, email, phone, passwordHash]
            );

            // Generate OTP
            const otp = generateOTP();
            const otpHash = await hashOTP(otp);
            const expiresAt = getOTPExpiry();

            await client.query('DELETE FROM otps WHERE email = $1 AND purpose = $2', [email, 'register']);
            await client.query(
                'INSERT INTO otps (email, otp_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)',
                [email, otpHash, 'register', expiresAt]
            );

            await client.query('COMMIT');
            client.release();

            // Send email after transaction commits
            await sendOTPEmail(email, otp, 'register');

            res.status(201).json({ message: 'Registration successful. OTP sent to your email.' });
        } catch (err) {
            await client.query('ROLLBACK');
            client.release();
            throw err;
        }
    } catch (err) {
        console.error('Register error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// POST /api/auth/verify-otp
// Body: { email, otp, purpose }  purpose: 'register' | 'forgot_password'
router.post('/verify-otp', async (req, res) => {
    const { email, otp, purpose } = req.body;

    if (!email || !otp || !purpose) {
        return res.status(400).json({ error: 'Email, OTP, and purpose are required.' });
    }

    try {
        const result = await pool.query(
            'SELECT * FROM otps WHERE email = $1 AND purpose = $2 AND used = FALSE ORDER BY created_at DESC LIMIT 1',
            [email, purpose]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({ error: 'No valid OTP found. Please request a new one.' });
        }

        const otpRecord = result.rows[0];

        if (new Date() > new Date(otpRecord.expires_at)) {
            return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
        }

        const isValid = await verifyOTP(otp, otpRecord.otp_hash);
        if (!isValid) {
            return res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
        }

        // Mark OTP as used
        await pool.query('UPDATE otps SET used = TRUE WHERE id = $1', [otpRecord.id]);

        if (purpose === 'register') {
            // Mark user as verified and issue JWT
            const userResult = await pool.query(
                'UPDATE users SET is_verified = TRUE WHERE email = $1 RETURNING *',
                [email]
            );
            const user = userResult.rows[0];
            const token = signToken(user);
            return res.json({ message: 'Email verified successfully.', token, firstName: user.first_name });
        }

        if (purpose === 'forgot_password') {
            // Issue a short-lived reset token
            const resetToken = jwt.sign(
                { email, purpose: 'reset' },
                process.env.JWT_SECRET,
                { expiresIn: '15m' }
            );
            return res.json({ message: 'OTP verified.', resetToken });
        }

        res.json({ message: 'OTP verified.' });
    } catch (err) {
        console.error('Verify OTP error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// POST /api/auth/login
// Body: { email, password }
router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
    }

    try {
        const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);

        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const user = result.rows[0];

        if (!user.is_verified) {
            return res.status(403).json({ error: 'Please verify your email before logging in.' });
        }

        if (!user.password_hash) {
            return res.status(400).json({ error: 'This account uses Google sign-in. Please use Google to log in.' });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const token = signToken(user);
        res.json({ message: 'Login successful.', token, firstName: user.first_name });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// POST /api/auth/resend-otp
// Body: { email, purpose }
router.post('/resend-otp', async (req, res) => {
    const { email, purpose } = req.body;

    if (!email || !purpose) {
        return res.status(400).json({ error: 'Email and purpose are required.' });
    }

    try {
        // For register: user must exist and be unverified
        if (purpose === 'register') {
            const userResult = await pool.query('SELECT id, is_verified FROM users WHERE email = $1', [email]);
            if (userResult.rows.length === 0) {
                return res.status(404).json({ error: 'No pending registration found for this email.' });
            }
            if (userResult.rows[0].is_verified) {
                return res.status(400).json({ error: 'This email is already verified.' });
            }
        }

        const otp = generateOTP();
        const otpHash = await hashOTP(otp);
        const expiresAt = getOTPExpiry();

        await pool.query('DELETE FROM otps WHERE email = $1 AND purpose = $2', [email, purpose]);
        await pool.query(
            'INSERT INTO otps (email, otp_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)',
            [email, otpHash, purpose, expiresAt]
        );

        await sendOTPEmail(email, otp, purpose);
        res.json({ message: 'OTP resent successfully.' });
    } catch (err) {
        console.error('Resend OTP error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// POST /api/auth/forgot-password
// Body: { email }
router.post('/forgot-password', async (req, res) => {
    const { email } = req.body;

    if (!email) {
        return res.status(400).json({ error: 'Email is required.' });
    }

    try {
        const result = await pool.query('SELECT id, is_verified, password_hash FROM users WHERE email = $1', [email]);

        // Always respond with success to prevent email enumeration
        if (result.rows.length === 0 || !result.rows[0].is_verified || !result.rows[0].password_hash) {
            return res.json({ message: 'If this email is registered, an OTP has been sent.' });
        }

        const otp = generateOTP();
        const otpHash = await hashOTP(otp);
        const expiresAt = getOTPExpiry();

        await pool.query('DELETE FROM otps WHERE email = $1 AND purpose = $2', [email, 'forgot_password']);
        await pool.query(
            'INSERT INTO otps (email, otp_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)',
            [email, otpHash, 'forgot_password', expiresAt]
        );

        await sendOTPEmail(email, otp, 'forgot_password');
        res.json({ message: 'If this email is registered, an OTP has been sent.' });
    } catch (err) {
        console.error('Forgot password error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// POST /api/auth/reset-password
// Body: { resetToken, newPassword }
router.post('/reset-password', async (req, res) => {
    const { resetToken, newPassword } = req.body;

    if (!resetToken || !newPassword) {
        return res.status(400).json({ error: 'Reset token and new password are required.' });
    }

    try {
        let decoded;
        try {
            decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
        } catch {
            return res.status(400).json({ error: 'Invalid or expired reset token.' });
        }

        if (decoded.purpose !== 'reset') {
            return res.status(400).json({ error: 'Invalid reset token.' });
        }

        const passwordHash = await bcrypt.hash(newPassword, 12);
        await pool.query(
            'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE email = $2',
            [passwordHash, decoded.email]
        );

        res.json({ message: 'Password reset successfully. You can now log in.' });
    } catch (err) {
        console.error('Reset password error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
