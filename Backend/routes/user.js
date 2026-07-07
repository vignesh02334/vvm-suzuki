const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const { generateOTP, hashOTP, verifyOTP, getOTPExpiry } = require('../utils/otp');
const { sendOTPEmail } = require('../utils/email');

const router = express.Router();

// GET /api/user/profile
router.get('/profile', requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT id, first_name, last_name, email, phone, created_at FROM users WHERE id = $1',
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const user = result.rows[0];
        res.json({
            id: user.id,
            firstName: user.first_name,
            lastName: user.last_name,
            email: user.email,
            phone: user.phone,
            joinDate: user.created_at,
        });
    } catch (err) {
        console.error('Get profile error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// POST /api/user/profile/request-otp
// Sends OTP to current email before allowing profile update
router.post('/profile/request-otp', requireAuth, async (req, res) => {
    try {
        const result = await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const email = result.rows[0].email;
        const otp = generateOTP();
        const otpHash = await hashOTP(otp);
        const expiresAt = getOTPExpiry();

        await pool.query('DELETE FROM otps WHERE email = $1 AND purpose = $2', [email, 'update_profile']);
        await pool.query(
            'INSERT INTO otps (email, otp_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)',
            [email, otpHash, 'update_profile', expiresAt]
        );

        await sendOTPEmail(email, otp, 'update_profile');
        res.json({ message: 'OTP sent to your registered email.' });
    } catch (err) {
        console.error('Profile OTP error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

// PUT /api/user/profile
// Body: { firstName, lastName, phone, otp, currentPassword?, newPassword? }
router.put('/profile', requireAuth, async (req, res) => {
    const { firstName, lastName, phone, otp, currentPassword, newPassword } = req.body;

    if (!firstName || !phone || !otp) {
        return res.status(400).json({ error: 'First name, phone, and OTP are required.' });
    }

    try {
        const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
        if (userResult.rows.length === 0) {
            return res.status(404).json({ error: 'User not found.' });
        }
        const user = userResult.rows[0];

        // Verify OTP
        const otpResult = await pool.query(
            'SELECT * FROM otps WHERE email = $1 AND purpose = $2 AND used = FALSE ORDER BY created_at DESC LIMIT 1',
            [user.email, 'update_profile']
        );

        if (otpResult.rows.length === 0) {
            return res.status(400).json({ error: 'No valid OTP found. Please request a new one.' });
        }

        const otpRecord = otpResult.rows[0];

        if (new Date() > new Date(otpRecord.expires_at)) {
            return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
        }

        const isValidOTP = await verifyOTP(otp, otpRecord.otp_hash);
        if (!isValidOTP) {
            return res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
        }

        await pool.query('UPDATE otps SET used = TRUE WHERE id = $1', [otpRecord.id]);

        // Handle password change if requested
        let passwordHash = user.password_hash;
        if (newPassword) {
            if (!currentPassword) {
                return res.status(400).json({ error: 'Current password is required to set a new password.' });
            }
            if (!user.password_hash) {
                return res.status(400).json({ error: 'Password change is not available for Google accounts.' });
            }
            const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
            if (!isMatch) {
                return res.status(400).json({ error: 'Current password is incorrect.' });
            }
            passwordHash = await bcrypt.hash(newPassword, 12);
        }

        await pool.query(
            'UPDATE users SET first_name = $1, last_name = $2, phone = $3, password_hash = $4, updated_at = NOW() WHERE id = $5',
            [firstName, lastName || null, phone, passwordHash, req.user.id]
        );

        res.json({ message: 'Profile updated successfully.' });
    } catch (err) {
        console.error('Update profile error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
