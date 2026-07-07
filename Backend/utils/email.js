const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

/**
 * Send OTP email to user
 */
async function sendOTPEmail(toEmail, otp, purpose) {
    const subjects = {
        register: 'Verify your email – Vignesh Vishnu Motors',
        forgot_password: 'Password Reset OTP – Vignesh Vishnu Motors',
        update_profile: 'Profile Update OTP – Vignesh Vishnu Motors',
    };

    const actions = {
        register: 'complete your registration',
        forgot_password: 'reset your password',
        update_profile: 'update your profile',
    };

    await transporter.sendMail({
        from: `"Vignesh Vishnu Motors" <${process.env.EMAIL_USER}>`,
        to: toEmail,
        subject: subjects[purpose] || 'Your OTP – Vignesh Vishnu Motors',
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 8px;">
                <h2 style="color: #1a1a2e; margin-bottom: 8px;">Vignesh Vishnu Motors</h2>
                <p style="color: #555;">Use the OTP below to ${actions[purpose] || 'proceed'}:</p>
                <div style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #e63946; text-align: center; padding: 16px 0;">
                    ${otp}
                </div>
                <p style="color: #888; font-size: 13px;">This OTP is valid for <strong>10 minutes</strong>. Do not share it with anyone.</p>
                <hr style="border: none; border-top: 1px solid #eee; margin: 16px 0;" />
                <p style="color: #aaa; font-size: 12px;">If you did not request this, please ignore this email.</p>
            </div>
        `,
    });
}

/**
 * Notify manager about a new submission
 */
async function notifyManager(subject, htmlBody) {
    await transporter.sendMail({
        from: `"VVM Website" <${process.env.EMAIL_USER}>`,
        to: process.env.MANAGER_EMAIL,
        subject,
        html: htmlBody,
    });
}

/**
 * Build a simple table HTML for manager notifications
 */
function buildManagerTable(title, rows) {
    const rowsHtml = rows
        .map(
            ([label, value]) => `
            <tr>
                <td style="padding: 8px 12px; font-weight: bold; color: #555; white-space: nowrap;">${label}</td>
                <td style="padding: 8px 12px; color: #222;">${value || '—'}</td>
            </tr>`
        )
        .join('');

    return `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 8px;">
            <h2 style="color: #1a1a2e;">${title}</h2>
            <table style="width: 100%; border-collapse: collapse; margin-top: 16px;">
                ${rowsHtml}
            </table>
            <p style="color: #aaa; font-size: 12px; margin-top: 24px;">This is an automated notification from the VVM website.</p>
        </div>
    `;
}

module.exports = { sendOTPEmail, notifyManager, buildManagerTable };
