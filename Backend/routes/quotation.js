const express = require('express');
const pool = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const { notifyManager, buildManagerTable } = require('../utils/email');

const router = express.Router();

// POST /api/quotation
router.post('/', requireAuth, async (req, res) => {
    const { model, variant, color, insurance } = req.body;

    if (!model) {
        return res.status(400).json({ error: 'Model is required.' });
    }

    try {
        // Get user details for manager notification
        const userResult = await pool.query(
            'SELECT first_name, last_name, email, phone FROM users WHERE id = $1',
            [req.user.id]
        );
        const user = userResult.rows[0];

        await pool.query(
            'INSERT INTO quotations (user_id, model, variant, color, insurance) VALUES ($1, $2, $3, $4, $5)',
            [req.user.id, model, variant || null, color || null, insurance || null]
        );

        // Notify manager
        const html = buildManagerTable('New Quotation Request', [
            ['Customer', `${user.first_name} ${user.last_name || ''}`.trim()],
            ['Email', user.email],
            ['Phone', user.phone],
            ['Model', model],
            ['Variant', variant],
            ['Color', color],
            ['Insurance', insurance],
            ['Submitted At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
        ]);

        await notifyManager('New Quotation Request – VVM Website', html);

        res.status(201).json({ message: 'Quotation request submitted. Our team will contact you shortly.' });
    } catch (err) {
        console.error('Quotation error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
