// Rate limits for the sign-in routes, counted per IP address.
// Counts are kept in memory: they reset when the server restarts and aren't shared between
// several server processes. Behind a hosting proxy, set TRUST_PROXY (see app.js), or
// every visitor looks like the proxy and they all share one count.
import { rateLimit } from "express-rate-limit";

// Routes that check a password (login, verify-email): 10 failed tries per 15 minutes.
// Successful requests don't count, so someone who types their password right is never
// blocked. Both routes use this one limiter, so their failures add up together.
export const passwordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many failed attempts, please try again in 15 minutes" },
});

// Routes that send an email (register, resend-code): 20 requests an hour, so nobody can
// use the server to send mail to lots of addresses. A whole gym on one Wi-Fi shares this.
export const emailLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many requests, please try again in an hour" },
});
