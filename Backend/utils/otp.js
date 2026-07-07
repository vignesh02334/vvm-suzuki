const bcrypt = require('bcryptjs');
const crypto = require('crypto');

/**
 * Generate a 6-digit numeric OTP
 */
function generateOTP() {
    return crypto.randomInt(100000, 999999).toString();
}

/**
 * Hash an OTP for secure storage
 */
async function hashOTP(otp) {
    return bcrypt.hash(otp, 10);
}

/**
 * Verify a plain OTP against its hash
 */
async function verifyOTP(otp, hash) {
    return bcrypt.compare(otp, hash);
}

/**
 * OTP expiry: 10 minutes from now
 */
function getOTPExpiry() {
    return new Date(Date.now() + 10 * 60 * 1000);
}

module.exports = { generateOTP, hashOTP, verifyOTP, getOTPExpiry };
