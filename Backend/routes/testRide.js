const express = require('express');
const pool = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const { notifyManager, buildManagerTable } = require('../utils/email');

const router = express.Router();

// POST /api/test-ride
router.post('/', requireAuth, async (req, res) => {
    const { bikeModel, preferredDate, timeSlot, customerAddress } = req.body;

    if (!bikeModel || !preferredDate || !timeSlot) {
        return res.status(400).json({ error: 'Bike model, preferred date, and time slot are required.' });
    }

    try {
        const userResult = await pool.query(
            'SELECT first_name, last_name, email, phone FROM users WHERE id = $1',
            [req.user.id]
        );
        const user = userResult.rows[0];

        await pool.query(
            'INSERT INTO test_rides (user_id, bike_model, preferred_date, time_slot, customer_address) VALUES ($1, $2, $3, $4, $5)',
            [req.user.id, bikeModel, preferredDate, timeSlot, customerAddress || null]
        );

        const html = buildManagerTable('New Test Ride Booking – VVM Website', [
            ['Customer', `${user.first_name} ${user.last_name || ''}`.trim()],
            ['Email', user.email],
            ['Phone', user.phone],
            ['Bike Model', bikeModel],
            ['Preferred Date', preferredDate],
            ['Time Slot', timeSlot],
            ['Customer Location', customerAddress],
            ['Submitted At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
        ]);

        await notifyManager('New Test Ride Booking – VVM Website', html);

        res.status(201).json({ message: 'Test ride booked successfully. Our team will confirm your appointment.' });
    } catch (err) {
        console.error('Test ride error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
