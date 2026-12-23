import User from "../models/User.js";
import Member from "../models/Member.js";
import {
    checkVerificationCode, issueVerificationCode, checkPasswordResetCode, issuePasswordResetCode,
} from "../utils/verification.js";
import {
    issueTokens, rotateRefreshToken, revokeRefreshToken, revokeAllRefreshTokens, refreshTokenLifetimeMs,
} from "../utils/tokens.js";

// The refresh token lives in an httpOnly cookie: the browser stores it and sends it by itself,
// and the frontend's JavaScript can't read it, so an XSS bug can't steal it. The app only holds
// the short-lived access token (best kept in memory, not localStorage).
const REFRESH_COOKIE = "refreshToken";

const refreshCookieOptions = () => {
    // strict: the browser sends the cookie only with requests from the same site, so other sites
    // can't make it call /refresh or /logout (CSRF). none is for a frontend on another site.
    const setting = String(process.env.COOKIE_SAME_SITE || "").toLowerCase();
    const sameSite = ["strict", "lax", "none"].includes(setting) ? setting : "strict";
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" || sameSite === "none", // HTTPS only; browsers insist on it for none
        sameSite,
        path: "/api/auth", // where authRoutes is mounted in app.js: sent to the auth routes only
    };
};

const setRefreshCookie = (res, token) =>
    res.cookie(REFRESH_COOKIE, token, { ...refreshCookieOptions(), maxAge: refreshTokenLifetimeMs() });

// Cleared with the same settings it was set with, or the browser may keep it
const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());

// The refresh token from its cookie, or null. Refresh tokens are 43 characters, and cookie-parser
// turns a cookie starting with "j:" into an object, so only short text gets near the database.
const readRefreshToken = (req) => {
    const token = req.cookies[REFRESH_COOKIE];
    return typeof token === "string" && token.length > 0 && token.length <= 200 ? token : null;
};

// The user details sent back to the app
const userResponse = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
});

//register the user: creates an unverified account and emails a 6-digit code.
//No token yet: sign-up is finished with POST /api/auth/verify-email.
export const registerUser = async (req, res) => {
    const { name, email, password } = req.body;
    try {
        if (!name || !email || !password) {
            return res.status(400).json({ message: "Please provide all required fields" });
        }
        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ message: "Email and password must be text" });
        }
        const existingUser = await User.findOne({ email }).select("+emailVerification");
        if (existingUser?.isVerified) {
            return res.status(409).json({ message: "User already exists" });
        }
        // An unverified account hasn't been claimed yet, so signing up again replaces its name
        // and password and sends a new code. That way nobody can block an email by signing up
        // with it first. verifyEmail also checks the password, so only the person who set the
        // latest password AND can read the inbox can finish signing up.
        const user = existingUser || new User();
        user.name = name;
        user.email = email;
        user.password = password;

        const problem = await issueVerificationCode(user); // saves the user, then emails the code
        if (problem) {
            return res.status(problem.status).json({ message: problem.message });
        }
        res.status(201).json({
            message: "Account created. Enter the 6-digit code we emailed you to finish signing up.",
            email: user.email,
        });
    } catch (error) {
        console.error("Error registering user:", error);
        if (error.code === 11000) {
            // two sign-ups with the same email at the same moment: the findOne check above missed it
            return res.status(409).json({ message: "User already exists" });
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        res.status(500).json({ message: "Server error" });
    }
}

//check the emailed code; on success the account is verified and the person is logged in
export const verifyEmail = async (req, res) => {
    const { email, password, code } = req.body;
    try {
        if (!email || !password || !code) {
            return res.status(400).json({ message: "Email, password and code are required" });
        }
        if (typeof email !== "string" || typeof password !== "string" || !/^\d{6}$/.test(String(code))) {
            return res.status(400).json({ message: "Enter your email, password and the 6-digit code" });
        }
        const user = await User.findOne({ email }).select("+password +emailVerification");
        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ message: "Invalid email or password" });
        }
        if (user.isVerified) {
            return res.status(400).json({ message: "This email is already verified, please log in" });
        }
        const problem = checkVerificationCode(user, String(code));
        if (problem) {
            await user.save(); // remember the wrong try
            return res.status(400).json({ message: problem });
        }
        user.isVerified = true;
        user.emailVerification = undefined;
        await user.save();

        // Now that we know they own this email, link the gym's member record for it, if there is one
        await Member.findOneAndUpdate(
            { email: user.email, user: null },   // 1st: filter: who to find
            { user: user._id }                   // 2nd: update: what to change
        );
        const { accessToken, refreshToken } = await issueTokens(user._id);
        setRefreshCookie(res, refreshToken);
        res.status(200).json({
            message: "Email verified",
            accessToken,
            user: userResponse(user),
        });
    } catch (error) {
        console.error("Error verifying email:", error);
        res.status(500).json({ message: "Server error" });
    }
}

//email a new code to an account that hasn't been verified yet
export const resendVerificationCode = async (req, res) => {
    const { email } = req.body;
    try {
        if (!email || typeof email !== "string") {
            return res.status(400).json({ message: "Please provide your email" });
        }
        // Same reply whether or not the account exists, so this can't be used to look up emails
        const reply = { message: "If that email has an account waiting for verification, we've sent it a new code" };
        const user = await User.findOne({ email }).select("+emailVerification");
        if (!user || user.isVerified) {
            return res.status(200).json(reply);
        }
        const problem = await issueVerificationCode(user);
        if (problem) {
            return res.status(problem.status).json({ message: problem.message });
        }
        res.status(200).json(reply);
    } catch (error) {
        console.error("Error resending verification code:", error);
        res.status(500).json({ message: "Server error" });
    }
}

//login the user
export const loginUser = async (req, res) => {
    const { email, password } = req.body
    try {
        if (!email || !password) {
            return res.status(400).json({ message: "Please provide all required fields" })
        }
        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ message: "Invalid email or password" })
        }
        // password has select: false in the schema, so request it explicitly
        const user = await User.findOne({ email }).select("+password")
        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ message: "Invalid email or password" })
        }
        if (!user.isVerified) {
            return res.status(403).json({
                message: "Please verify your email first: enter the code we emailed you, or ask for a new one",
                needsVerification: true,
            })
        }
        const { accessToken, refreshToken } = await issueTokens(user._id)
        setRefreshCookie(res, refreshToken)
        res.status(200).json({
            message: "Login successful",
            accessToken,
            user: userResponse(user),
        })
    } catch (error) {
        console.error("Error logging in user:", error)
        res.status(500).json({ message: "Server error" })
    }
}

//swap the refresh token cookie for a new access token and a new cookie; the old refresh token
//stops working. Also how the app finds out, on page load, whether the person is still logged in.
//On a 401 the app should log the person out.
export const refreshTokens = async (req, res) => {
    const refreshToken = readRefreshToken(req);
    try {
        if (!refreshToken) {
            clearRefreshCookie(res); // in case it was there but unreadable
            return res.status(401).json({ message: "Not logged in, please log in" });
        }
        const result = await rotateRefreshToken(refreshToken);
        if (result.error) {
            clearRefreshCookie(res); // it no longer works
            return res.status(401).json({ message: result.error });
        }
        setRefreshCookie(res, result.refreshToken);
        res.status(200).json({ accessToken: result.accessToken });
    } catch (error) {
        console.error("Error refreshing tokens:", error);
        res.status(500).json({ message: "Server error" });
    }
}

//log out: clears the cookie, and its refresh token (and the others from the same login) stop working.
//The access token keeps working until it expires (at most ACCESS_TOKEN_EXPIRES_IN), so the app should forget it too.
export const logoutUser = async (req, res) => {
    const refreshToken = readRefreshToken(req);
    try {
        if (refreshToken) {
            await revokeRefreshToken(refreshToken);
        }
        clearRefreshCookie(res);
        res.status(200).json({ message: "Logged out" }); // also with no cookie or an unknown token: logged out either way
    } catch (error) {
        console.error("Error logging out:", error);
        res.status(500).json({ message: "Server error" });
    }
}

//log out on every device (requires protect middleware)
export const logoutAllDevices = async (req, res) => {
    try {
        await revokeAllRefreshTokens(req.user._id);
        clearRefreshCookie(res);
        res.status(200).json({ message: "Logged out on every device" });
    } catch (error) {
        console.error("Error logging out on every device:", error);
        res.status(500).json({ message: "Server error" });
    }
}

//get the logged-in user (requires protect middleware)
export const getMe = async (req, res) => {
    res.status(200).json({ user: userResponse(req.user) })
}

// Problems with a new password that can be spotted before touching the database
const newPasswordProblem = (newPassword) => {
    if (typeof newPassword !== "string") return "The new password must be text";
    if (newPassword.length < 8) return "The new password must be at least 8 characters";
    return null;
};

//change the password of the logged-in user (requires protect middleware): { currentPassword, newPassword }.
//Every other login of this account ends; this one gets new tokens. A wrong current password gets 400,
//not 401, because the app logs the person out on a 401.
export const changePassword = async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    try {
        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: "Please provide your current and new password" });
        }
        const problem = typeof currentPassword !== "string" ? "Passwords must be text" : newPasswordProblem(newPassword);
        if (problem) {
            return res.status(400).json({ message: problem });
        }
        const user = await User.findById(req.user._id).select("+password");
        if (!(await user.matchPassword(currentPassword))) {
            return res.status(400).json({ message: "Your current password is not right" });
        }
        user.password = newPassword;
        await user.save(); // hashes it
        await revokeAllRefreshTokens(user._id);
        const { accessToken, refreshToken } = await issueTokens(user._id);
        setRefreshCookie(res, refreshToken);
        res.status(200).json({ message: "Password changed", accessToken });
    } catch (error) {
        console.error("Error changing password:", error);
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        res.status(500).json({ message: "Server error" });
    }
}

//forgot password: emails a 6-digit code to reset it, used with POST /api/auth/reset-password.
//The reply is the same whether or not the account exists (even when a code was sent a moment ago),
//so this can't be used to find out who has an account.
export const forgotPassword = async (req, res) => {
    const { email } = req.body;
    try {
        if (!email || typeof email !== "string") {
            return res.status(400).json({ message: "Please provide your email" });
        }
        const reply = { message: "If that email has an account, we've sent it a code to reset the password" };
        const user = await User.findOne({ email }).select("+passwordReset");
        // An unverified account doesn't need this: signing up again replaces its password
        if (!user || !user.isVerified) {
            return res.status(200).json(reply);
        }
        const problem = await issuePasswordResetCode(user);
        if (problem && problem.status !== 429) {
            return res.status(problem.status).json({ message: problem.message });
        }
        res.status(200).json(reply);
    } catch (error) {
        console.error("Error sending password reset code:", error);
        res.status(500).json({ message: "Server error" });
    }
}

//reset the password with the emailed code: { email, code, newPassword }. Every login of the account
//ends, including any by someone who knew the old password, so the person logs in again afterwards.
export const resetPassword = async (req, res) => {
    const { email, code, newPassword } = req.body;
    try {
        if (!email || !code || !newPassword) {
            return res.status(400).json({ message: "Email, code and new password are required" });
        }
        if (typeof email !== "string" || !/^\d{6}$/.test(String(code))) {
            return res.status(400).json({ message: "Enter your email and the 6-digit code" });
        }
        const passwordProblem = newPasswordProblem(newPassword);
        if (passwordProblem) {
            return res.status(400).json({ message: passwordProblem });
        }
        const user = await User.findOne({ email }).select("+passwordReset");
        if (!user || !user.isVerified) {
            // Same message as for an account with no code, so this doesn't reveal who has an account
            return res.status(400).json({ message: "No code has been sent, ask for a new one" });
        }
        const problem = checkPasswordResetCode(user, String(code));
        if (problem) {
            await user.save(); // remember the wrong try
            return res.status(400).json({ message: problem });
        }
        user.password = newPassword;
        user.passwordReset = undefined;
        await user.save();
        await revokeAllRefreshTokens(user._id);
        res.status(200).json({ message: "Password changed, please log in with your new password" });
    } catch (error) {
        console.error("Error resetting password:", error);
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        res.status(500).json({ message: "Server error" });
    }
}
