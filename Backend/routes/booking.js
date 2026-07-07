const express = require('express');
const pool = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const { notifyManager, buildManagerTable } = require('../utils/email');

const router = express.Router();

// POST /api/booking
router.post('/', requireAuth, async (req, res) => {
    const { model, variant, color, helmetType, seatColor, deliveryDate, insurance, additionalNotes } = req.body;

    if (!model) {
        return res.status(400).json({ error: 'Model is required.' });
    }

    try {
        const userResult = await pool.query(
            'SELECT first_name, last_name, email, phone FROM users WHERE id = $1',
            [req.user.id]
        );
        const user = userResult.rows[0];

        await pool.query(
            `INSERT INTO bookings (user_id, model, variant, color, helmet_type, seat_color, delivery_date, insurance, additional_notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [req.user.id, model, variant || null, color || null, helmetType || null, seatColor || null,
            deliveryDate || null, insurance || false, additionalNotes || null]
        );

        const html = buildManagerTable('New Bike Booking – VVM Website', [
            ['Customer', `${user.first_name} ${user.last_name || ''}`.trim()],
            ['Email', user.email],
            ['Phone', user.phone],
            ['Model', model],
            ['Variant', variant],
            ['Color', color],
            ['Helmet Type', helmetType],
            ['Seat Color', seatColor],
            ['Delivery Date', deliveryDate],
            ['Insurance', insurance ? 'Yes' : 'No'],
            ['Additional Notes', additionalNotes],
            ['Submitted At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
        ]);

        await notifyManager('New Bike Booking – VVM Website', html);

        res.status(201).json({ message: 'Booking submitted successfully. Our team will contact you shortly.' });
    } catch (err) {
        console.error('Booking error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
