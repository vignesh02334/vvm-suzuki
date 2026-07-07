const express = require('express');
const pool = require('../db/db');
const { notifyManager, buildManagerTable } = require('../utils/email');

const router = express.Router();

// POST /api/contact  (public — no auth required)
router.post('/', async (req, res) => {
    const { name, email, phone, message } = req.body;

    if (!name || !email || !message) {
        return res.status(400).json({ error: 'Name, email, and message are required.' });
    }

    try {
        await pool.query(
            'INSERT INTO contact_messages (name, email, phone, message) VALUES ($1, $2, $3, $4)',
            [name, email, phone || null, message]
        );

        const html = buildManagerTable('New Contact Message – VVM Website', [
            ['Name', name],
            ['Email', email],
            ['Phone', phone],
            ['Message', message],
            ['Submitted At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
        ]);

        await notifyManager('New Contact Message – VVM Website', html);

        res.status(201).json({ message: 'Message sent successfully. We will get back to you soon.' });
    } catch (err) {
        console.error('Contact error:', err);
        res.status(500).json({ error: 'Server error. Please try again.' });
    }
});

module.exports = router;
