// Access tokens and refresh tokens.
//
// Access token: a JWT that works for a short time (ACCESS_TOKEN_EXPIRES_IN, default 15 minutes).
// The app sends it with every request as "Authorization: Bearer <token>". A JWT can't be
// cancelled before it expires, which is why it is short-lived.
//
// Refresh token: a long random string that works for REFRESH_TOKEN_EXPIRES_IN_DAYS (default 7).
// It lives in an httpOnly cookie (see authController.js), which the browser sends by itself to
// POST /api/auth/refresh to get a new pair once the access token has expired, so the person
// stays logged in without typing their password again.
// Only its SHA-256 hash is stored, so a database leak doesn't reveal tokens that still work.
// Each one works once: using it gives a new refresh token (rotation). If a used one comes back
// later, someone has a copy of it, so every token from that login is cancelled.
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import RefreshToken from "../models/RefreshToken.js";
import User from "../models/User.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// A used refresh token still works for this long after its first use. The app may send two
// refresh requests at once (two tabs, or several API calls that all got a 401 together), and
// without this the slower one would look like a stolen token and log the person out.
const REUSE_GRACE_MS = 10 * 1000;

// How long a refresh token works, in milliseconds (also how long its cookie is kept)
export const refreshTokenLifetimeMs = () => {
    const days = Number(process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS);
    return (days > 0 ? days : 7) * DAY_MS;
};

// Random tokens are long enough that a plain hash is safe (no salt or secret key needed)
const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

export const createAccessToken = (userId) =>
    jwt.sign({ id: userId }, process.env.JWT_SECRET, {
        expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m",
    });

// Make a refresh token, store its hash and return the token itself (the only time it exists in full).
// When rotating, pass the old token's family; at login leave it out to start a new one.
const createRefreshToken = async (userId, family = crypto.randomUUID()) => {
    const token = crypto.randomBytes(32).toString("base64url");
    await RefreshToken.create({
        user: userId,
        tokenHash: hashToken(token),
        family,
        expiresAt: new Date(Date.now() + refreshTokenLifetimeMs()),
    });
    return token;
};

// Both tokens, for someone who has just logged in or verified their email
export const issueTokens = async (userId) => ({
    accessToken: createAccessToken(userId),
    refreshToken: await createRefreshToken(userId),
});

// Swap a refresh token for a new access token and refresh token.
// Returns { accessToken, refreshToken }, or { error } to send back with a 401.
export const rotateRefreshToken = async (token) => {
    const now = new Date();
    const tokenHash = hashToken(token);

    // Find it and mark it used in one step, so two requests can't both use it unnoticed
    let current = await RefreshToken.findOneAndUpdate({ tokenHash, usedAt: null }, { usedAt: now });
    if (!current) {
        const used = await RefreshToken.findOne({ tokenHash });
        if (!used) {
            return { error: "Invalid refresh token, please log in again" };
        }
        if (now - used.usedAt > REUSE_GRACE_MS) {
            // Used once already, so someone else has a copy. End that whole login, for them and for us.
            await RefreshToken.deleteMany({ family: used.family });
            return { error: "This session has ended, please log in again" };
        }
        current = used; // two refreshes at the same moment: let the slower one through too
    }
    if (current.expiresAt <= now) {
        return { error: "Refresh token expired, please log in again" };
    }

    const user = await User.findById(current.user);
    if (!user || !user.isVerified) {
        await RefreshToken.deleteMany({ user: current.user });
        return { error: "This account is no longer available, please log in again" };
    }
    return {
        accessToken: createAccessToken(user._id),
        refreshToken: await createRefreshToken(user._id, current.family),
    };
};

// Log out: cancel this refresh token and every other one from the same login
export const revokeRefreshToken = async (token) => {
    const found = await RefreshToken.findOne({ tokenHash: hashToken(token) });
    if (found) {
        await RefreshToken.deleteMany({ family: found.family });
    }
};

// Log out everywhere: cancel every refresh token the user has
export const revokeAllRefreshTokens = (userId) => RefreshToken.deleteMany({ user: userId });
