// Sending email over SMTP, so any provider works (Gmail, Brevo, Resend, Mailtrap...).
// Settings come from .env: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM.
import nodemailer from "nodemailer";

let transporter = null;

const getTransporter = () => {
    if (!process.env.SMTP_HOST) return null;
    if (!transporter) {
        const port = Number(process.env.SMTP_PORT) || 587;
        transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port,
            secure: port === 465, // 465 = SSL from the start; 587 = upgrades with STARTTLS
            auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
    }
    return transporter;
};

// Email a 6-digit code. kind names it in the subject and text ("verification", "password reset");
// ignoreLine tells someone who didn't ask for it what to do.
const sendCodeEmail = async ({ to, name, code, kind, ignoreLine }) => {
    const mailer = getTransporter();
    if (!mailer) {
        // No email provider set up yet. In development, print the code so the flow can be tested;
        // in production, fail loudly instead of silently never sending.
        if (process.env.NODE_ENV === "production") {
            throw new Error("Email is not configured: set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and EMAIL_FROM");
        }
        console.warn(`[dev] SMTP_HOST is not set, so no email was sent. ${kind} code for ${to}: ${code}`);
        return;
    }
    await mailer.sendMail({
        from: process.env.EMAIL_FROM || process.env.SMTP_USER,
        to,
        subject: `${code} is your ${kind} code`,
        text: `Hi ${name},\n\nYour ${kind} code is ${code}. It expires in 10 minutes.\n\n${ignoreLine}`,
        html: `<p>Hi ${escapeHtml(name)},</p><p>Your ${kind} code is <strong style="font-size:20px;letter-spacing:2px">${code}</strong>. It expires in 10 minutes.</p><p>${ignoreLine}</p>`,
    });
};

export const sendVerificationEmail = (to, name, code) => sendCodeEmail({
    to, name, code, kind: "verification",
    ignoreLine: "If you didn't sign up, you can ignore this email.",
});

export const sendPasswordResetEmail = (to, name, code) => sendCodeEmail({
    to, name, code, kind: "password reset",
    ignoreLine: "If you didn't ask to reset your password, you can ignore this email: your password hasn't changed.",
});

// The name is typed by whoever signs up, so don't let it inject HTML into the email
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
