const express = require('express');
const pool = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const { notifyManager, buildManagerTable } = require('../utils/email');

const router = express.Router();

// POST /api/feedback
router.post('/', requireAuth, async (req, res) => {
    const { rating, overallReview, thingsLiked, improvements } = req.body;

    if (!rating || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'A rating between 1 and 5 is required.' });
    }

    try {
        const userResult = await pool.query(
            'SELECT first_name, last_name, email, phone FROM users WHERE id = $1',
            [req.user.id]
        );
        const user = userResult.rows[0];

        await pool.query(
            'INSERT INTO feedback (user_id, rating, overall_review, things_liked, improvements) VALUES ($1, $2, $3, $4, $5)',
            [req.user.id, rating, overallReview || null, thingsLiked || null, improvements || null]
        );

        const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
        const html = buildManagerTable('New Customer Feedback – VVM Website', [
            ['Customer', `${user.first_name} ${user.last_name || ''}`.trim()],
            ['Email', user.email],
            ['Phone', user.phone],
            ['Rating', `${stars} (${rating}/5)`],
            ['Overall Review', overallReview],
            ['Things Liked', thingsLiked],
            ['Improvements', improvements],
            ['Submitted At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
        ]);

        await notifyManager('New Customer Feedback – VVM Website', html);

        res.status(201).json({ message: 'Thank you for your feedback!' });
    } catch (err) {
        console.error('Feedback error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
