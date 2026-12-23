// Emailed 6-digit codes, for sign-up (emailVerification) and forgot-password (passwordReset).
// Each code is valid 10 minutes with 5 tries. Sending is limited to one code a minute and 5 a day
// per account and kind, which also stops anyone from guessing their way through codes
// (at most 25 guesses a day out of a million).
import crypto from "node:crypto";
import { sendVerificationEmail, sendPasswordResetEmail } from "./email.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

// The field on the user that holds each kind of code, and how it's emailed
const SENDERS = {
    emailVerification: sendVerificationEmail,
    passwordReset: sendPasswordResetEmail,
};

// Only a keyed hash of the code is stored, so a database leak doesn't reveal live codes
const hashCode = (code) => crypto.createHmac("sha256", process.env.JWT_SECRET).update(String(code)).digest("hex");

// Make a new code, save it in user[field] and email it.
// The user must be loaded with that field, e.g. .select("+emailVerification").
// Returns null when the code was sent, otherwise { status, message } to send back.
const issueCode = async (user, field) => {
    const now = Date.now();
    const previous = user[field] || {};

    if (previous.sentAt && now - previous.sentAt.getTime() < RESEND_COOLDOWN_MS) {
        return { status: 429, message: "Please wait a minute before asking for another code" };
    }
    const windowIsFresh = previous.windowStart && now - previous.windowStart.getTime() < SEND_WINDOW_MS;
    const sendCount = windowIsFresh ? previous.sendCount : 0;
    if (sendCount >= MAX_SENDS_PER_WINDOW) {
        return { status: 429, message: "Too many codes requested for this email, try again tomorrow" };
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    user[field] = {
        codeHash: hashCode(code),
        expiresAt: new Date(now + CODE_TTL_MS),
        attempts: 0,
        sentAt: new Date(now),
        sendCount: sendCount + 1,
        windowStart: windowIsFresh ? previous.windowStart : new Date(now),
    };
    await user.save(); // also validates and hashes a new password on sign-up

    try {
        await SENDERS[field](user.email, user.name, code);
    } catch (error) {
        console.error("Error sending code email:", error);
        user[field].sentAt = undefined; // let them retry straight away
        await user.save();
        return { status: 502, message: "We couldn't send the email, please try again" };
    }
    return null;
};

// Check a code against the one in user[field]. Counts wrong tries, so save the user afterwards.
// Returns null if the code is right, otherwise a message explaining why not.
const checkCode = (user, field, code) => {
    const current = user[field];
    if (!current?.codeHash) return "No code has been sent, ask for a new one";
    if (current.expiresAt < new Date()) return "This code has expired, ask for a new one";
    if (current.attempts >= MAX_ATTEMPTS) return "Too many wrong tries, ask for a new code";

    const matches = crypto.timingSafeEqual(Buffer.from(hashCode(code)), Buffer.from(current.codeHash));
    if (!matches) {
        current.attempts += 1;
        return "That code is not right";
    }
    return null;
};

export const issueVerificationCode = (user) => issueCode(user, "emailVerification");
export const checkVerificationCode = (user, code) => checkCode(user, "emailVerification", code);
export const issuePasswordResetCode = (user) => issueCode(user, "passwordReset");
export const checkPasswordResetCode = (user, code) => checkCode(user, "passwordReset", code);
