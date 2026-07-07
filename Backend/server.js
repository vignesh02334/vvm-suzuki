require('dotenv').config();
const express = require('express');
const cors = require('cors');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const jwt = require('jsonwebtoken');
const pool = require('./db/db');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const quotationRoutes = require('./routes/quotation');
const bookingRoutes = require('./routes/booking');
const testRideRoutes = require('./routes/testRide');
const feedbackRoutes = require('./routes/feedback');
const contactRoutes = require('./routes/contact');

const app = express();

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (mobile apps, curl, Postman)
        // and any localhost origin for development
        if (!origin || origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) {
            return callback(null, true);
        }
        // In production, restrict to FRONTEND_URL
        if (process.env.NODE_ENV === 'production' && process.env.FRONTEND_URL) {
            if (origin === process.env.FRONTEND_URL) {
                return callback(null, true);
            }
            return callback(new Error('Not allowed by CORS'));
        }
        callback(null, true);
    },
    credentials: true,
}));
app.use(express.json());
app.use(passport.initialize());

// ─── Google OAuth Strategy ────────────────────────────────────────────────────
passport.use(new GoogleStrategy(
    {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL,
    },
    async (accessToken, refreshToken, profile, done) => {
        try {
            const email = profile.emails?.[0]?.value;
            const googleId = profile.id;
            const firstName = profile.name?.givenName || profile.displayName;
            const lastName = profile.name?.familyName || null;

            if (!email) {
                return done(new Error('No email returned from Google.'));
            }

            // Check if user exists by Google ID or email
            let result = await pool.query(
                'SELECT * FROM users WHERE google_id = $1 OR email = $2',
                [googleId, email]
            );

            let user;
            if (result.rows.length > 0) {
                user = result.rows[0];
                // Link Google ID if not already linked
                if (!user.google_id) {
                    await pool.query(
                        'UPDATE users SET google_id = $1, is_verified = TRUE, updated_at = NOW() WHERE id = $2',
                        [googleId, user.id]
                    );
                    user.google_id = googleId;
                }
            } else {
                // Create new user
                const insertResult = await pool.query(
                    'INSERT INTO users (first_name, last_name, email, google_id, is_verified) VALUES ($1, $2, $3, $4, TRUE) RETURNING *',
                    [firstName, lastName, email, googleId]
                );
                user = insertResult.rows[0];
            }

            return done(null, user);
        } catch (err) {
            return done(err);
        }
    }
));

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/quotation', quotationRoutes);
app.use('/api/booking', bookingRoutes);
app.use('/api/test-ride', testRideRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/contact', contactRoutes);

// ─── Google OAuth Routes ──────────────────────────────────────────────────────
app.get('/auth/google',
    passport.authenticate('google', { scope: ['profile', 'email'], session: false })
);

app.get('/auth/google/callback',
    passport.authenticate('google', { session: false, failureRedirect: `${process.env.FRONTEND_URL}/html/login.html?error=oauth_failed` }),
    (req, res) => {
        const token = jwt.sign(
            { id: req.user.id, email: req.user.email, firstName: req.user.first_name },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
        );
        // Redirect to frontend with token in query param
        // Frontend should read this token, store it, and redirect to main.html
        res.redirect(`${process.env.FRONTEND_URL}/html/login.html?token=${token}&firstName=${encodeURIComponent(req.user.first_name)}`);
    }
);

// ─── Health Check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── 404 Handler ─────────────────────────────────────────────────────────────
app.use((req, res) => {
    res.status(404).json({ error: 'Route not found.' });
});

// ─── Global Error Handler ─────────────────────────────────────────────────────
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'An unexpected error occurred.' });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`VVM Backend running on port ${PORT}`);
});
