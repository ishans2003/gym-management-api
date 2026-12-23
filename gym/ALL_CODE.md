# Gym management system: all code so far

Generated 2026-12-23. Excludes .env, node_modules and package-lock.json.

```
backend/.gitignore
backend/app.js
backend/config/db.js
backend/config/settings.js
backend/controllers/PlanController.js
backend/controllers/authController.js
backend/controllers/memberController.js
backend/controllers/paymentController.js
backend/controllers/userController.js
backend/middleware/authMiddleware.js
backend/middleware/errorHandler.js
backend/middleware/rateLimit.js
backend/models/Member.js
backend/models/Payment.js
backend/models/Plan.js
backend/models/RefreshToken.js
backend/models/User.js
backend/package.json
backend/routes/authRoutes.js
backend/routes/memberRoutes.js
backend/routes/paymentRoutes.js
backend/routes/planRoutes.js
backend/routes/userRoutes.js
backend/scripts/makeAdmin.js
backend/server.js
backend/tests/access.test.js
backend/tests/auth.test.js
backend/tests/changePassword.test.js
backend/tests/env.js
backend/tests/helpers.js
backend/tests/members.test.js
backend/tests/payments.test.js
backend/tests/rateLimit.test.js
backend/tests/resetPassword.test.js
backend/tests/users.test.js
backend/tests/utils.test.js
backend/utils/admins.js
backend/utils/dates.js
backend/utils/email.js
backend/utils/membership.js
backend/utils/tokens.js
backend/utils/validation.js
backend/utils/verification.js
```

## backend/.gitignore

```
node_modules/
.env
*.env
altas-credentials.env
```

## backend/app.js

```js
// The Express app: middleware and routes, but no database connection and no listen().
// server.js connects to MongoDB and starts it; tests import it and call it with supertest.
// Settings must already be in process.env when this file is imported (server.js loads .env first).
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import authRoutes from "./routes/authRoutes.js";
import planRoutes from "./routes/planRoutes.js";
import memberRoutes from "./routes/memberRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();

// Behind a hosting proxy (Render, Railway, Heroku, nginx...) every request seems to come from
// the proxy's IP, so the rate limits would be shared by everyone. TRUST_PROXY=1 makes Express
// take the visitor's IP from the proxy's X-Forwarded-For header instead. Leave it unset when
// there is no proxy: anyone could then fake their IP with that header.
const proxyHops = Number(process.env.TRUST_PROXY);
if (proxyHops > 0) app.set("trust proxy", proxyHops);

// The refresh token travels in a cookie. When the frontend is on another origin (say a React app
// on localhost:5173 calling this API on localhost:8000), browsers only send that cookie if CORS
// allows credentials for that exact origin, so CLIENT_ORIGIN lists the frontend's origins.
// Without it, any origin may call the API but no browser sends it cookies from another origin.
const clientOrigins = (process.env.CLIENT_ORIGIN || "").split(",").map((o) => o.trim()).filter(Boolean);
app.use(clientOrigins.length ? cors({ origin: clientOrigins, credentials: true }) : cors());
app.use(express.json());
app.use(cookieParser()); // fills req.cookies
// Express 5 leaves req.body undefined when a request has no JSON body (none at all, or another
// content type such as text/plain), and unpacking fields from it would crash with a 500.
// With an empty object instead, routes answer "missing fields" (400).
app.use((req, res, next) => {
    req.body ??= {};
    next();
});

app.use("/api/auth", authRoutes);
app.use("/api/plans", planRoutes);
app.use("/api/members", memberRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/users", userRoutes);

app.get("/", (req, res) => {
    res.send("Welcome to the Gym Management System API");
});

app.use(errorHandler); // after every route

export default app;
```

## backend/config/db.js

```js
//connect to db
import dns from "node:dns";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

// mongodb+srv:// URIs need a DNS SRV lookup before connecting. Some home routers
// intermittently refuse or drop SRV queries (querySrv ECONNREFUSED / ETIMEOUT),
// so resolve through public DNS servers instead of the router.
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const connectDB = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("MongoDB connected successfully");
    } catch (error) {
        console.error("Error connecting to MongoDB:", error);
        process.exit(1); // Exit process with failure
    }
};

export default connectDB;
```

## backend/config/settings.js

```js
// Settings the API can't run without. server.js checks them before connecting to anything, so a
// missing one stops the start and is named, instead of the API starting and then failing on
// every sign-up and login (JWT_SECRET signs access tokens and keys the hash of emailed codes).
export const REQUIRED_SETTINGS = ["MONGODB_URI", "JWT_SECRET"];

// The settings in names that are missing or blank in env
export const missingSettings = (names = REQUIRED_SETTINGS, env = process.env) =>
    names.filter((name) => !env[name]?.trim());
```

## backend/controllers/PlanController.js

```js
import Plan from "../models/Plan.js";
import Member from "../models/Member.js";

//admin only
export const createPlan = async (req, res) => {
    const { name, durationInMonths, price } = req.body;
    try {
        if (!name || !durationInMonths || price == undefined) {
            return res.status(400).json({ message: "Please provide all required fields" })
        }
        const plan = await Plan.create({
            name,
            durationInMonths,
            price
        });
        return res.status(201).json({ message: "Plan created successfully", plan })
    } catch (error) {
        console.error("Error creating plan:", error)
        if (error.code === 11000) {
            return res.status(409).json({ message: "Plan with this name already exists" })
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ')
            return res.status(400).json({ message: messages })
        }
        return res.status(500).json({ message: "Server error" })
    }
};

//any logged in user
export const getPlans = async (req, res) => {
    try {
        const plans = await Plan.find().sort({ durationInMonths: 1 })
        return res.status(200).json({ plans })
    } catch (error) {
        console.error("Error fetching plans:", error)
        return res.status(500).json({ message: "Server error" })
    }
};

//update plan - admin only
export const updatePlan = async (req, res) => {
    const { id } = req.params;
    const { name, durationInMonths, price } = req.body;
    try {
        const plan = await Plan.findById(id);
        if (!plan) {
            return res.status(404).json({ message: "Plan not found" });
        }
        plan.name = name || plan.name;
        plan.durationInMonths = durationInMonths || plan.durationInMonths;
        plan.price = price !== undefined ? price : plan.price;
        await plan.save();
        return res.status(200).json({ message: "Plan updated successfully", plan });
    } catch (error) {
        console.error("Error updating plan:", error);
        if (error.code === 11000) {
            return res.status(409).json({ message: "Plan with this name already exists" });
        }
        if (error.name === 'CastError' && error.kind === 'ObjectId') {
            return res.status(400).json({ message: "Invalid plan ID" });
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        return res.status(500).json({ message: "Server error" });
    }
};

//delete plan - admin only
export const deletePlan = async (req, res) => {
    const { id } = req.params;
    try {
        const plan = await Plan.findById(id);
        if (!plan) {
            return res.status(404).json({ message: "Plan not found" });
        }
        // Refuse while any member is on this plan (exists stops at the first match)
        if (await Member.exists({ plan: id })) {
            return res.status(400).json({ message: "Cannot delete plan; members are associated with this plan" });
        }
        await plan.deleteOne();
        return res.status(200).json({ message: "Plan deleted successfully" });
    } catch (error) {
        console.error("Error deleting plan:", error);
        if (error.name === 'CastError' && error.kind === 'ObjectId') {
            return res.status(400).json({ message: "Invalid plan ID" });
        }
        return res.status(500).json({ message: "Server error" });
    }
};
```

## backend/controllers/authController.js

```js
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
```

## backend/controllers/memberController.js

```js
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import User from "../models/User.js";
import { extendMembership } from "../utils/membership.js";
import { addMonths, daysBetween, isSameDay, isValidDate, parseDate } from "../utils/dates.js";
import { isId, positiveInt, readPage } from "../utils/validation.js";

const STATUSES = ["active", "inactive", "expired"];
const MAX_EXPIRING_DAYS = 365;

// Name the field that clashed in a duplicate-key (11000) error
const duplicateMessage = (error) => {
    const field = Object.keys(error.keyValue || error.keyPattern || {})[0];
    if (field === "email") return "A member with this email already exists";
    if (field === "phone") return "A member with this phone already exists";
    if (field === "user") return "This user account is already linked to another member";
    return "A member with these details already exists";
};

// The verified account with this email, if it isn't already linked to another member.
// Unverified accounts are never linked: anyone can sign up with any email address.
const findAccountToLink = async (email, memberId) => {
    const account = await User.findOne({ email, isVerified: true });
    if (!account) return null;
    const filter = { user: account._id };
    if (memberId) filter._id = { $ne: memberId };
    return (await Member.exists(filter)) ? null : account;
};

//admin only
export const createMember = async (req, res) => {
    const { name, phone, email, plan, startDate, trainer } = req.body;
    try {
        if (!name || !phone || !plan || !email) {
            return res.status(400).json({ message: "Name, phone, email and plan are required" });
        }
        if (typeof email !== "string") {
            return res.status(400).json({ message: "Please use a valid email address" });
        }
        const start = startDate ? parseDate(startDate) : new Date();
        if (!isValidDate(start)) {
            return res.status(400).json({ message: "Invalid start date, use YYYY-MM-DD" });
        }
        const selectedPlan = isId(plan) ? await Plan.findById(plan) : null;
        if (!selectedPlan) {
            return res.status(400).json({ message: "Invalid plan" })
        }
        if (trainer) {
            const trainerUser = isId(trainer) ? await User.findById(trainer) : null;
            if (!trainerUser || trainerUser.role !== "trainer") {
                return res.status(400).json({ message: "Invalid trainer" })
            }
        }
        // If this person already has a verified account, link it now
        // (verifyEmail only links members that already exist when the email is verified)
        const account = await findAccountToLink(email.trim().toLowerCase());
        const member = await Member.create({
            name,
            phone,
            email,
            plan: selectedPlan._id,
            startDate: start,
            endDate: addMonths(start, selectedPlan.durationInMonths),
            trainer: trainer || undefined,
            user: account?._id,
        });
        return res.status(201).json({ message: "Member created successfully", member })
    } catch (error) {
        console.error("Error creating member:", error);
        if (error.code === 11000) {
            return res.status(409).json({ message: duplicateMessage(error) });
        }
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid value for " + error.path });
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        return res.status(500).json({ message: "Internal server error" })
    }
}

//admin and trainer -list of members with optional filters for status and search,
//one page at a time: ?page=1&limit=20 (limit at most 100)
export const getMembers = async (req, res) => {
    const { status, search } = req.query;
    try {
        if (status && !STATUSES.includes(status)) {
            return res.status(400).json({ message: "status must be active, inactive or expired" });
        }
        if (search !== undefined && typeof search !== "string") {
            return res.status(400).json({ message: "search must be a single value" });
        }
        const { page, limit, skip, error } = readPage(req.query);
        if (error) {
            return res.status(400).json({ message: error });
        }
        await Member.expireLapsed(); // so the status filter and values below are up to date
        const query = {};
        if (status) {
            query.status = status;
        }
        if (search) {
            const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // Escape special characters for regex
            query.$or = [
                { name: { $regex: safe, $options: 'i' } },
                { phone: { $regex: safe, $options: 'i' } },
                { email: { $regex: safe, $options: 'i' } }
            ];
        }
        const [members, total] = await Promise.all([
            Member.find(query)
                .populate('plan', 'name price durationInMonths')
                .populate('trainer', 'name')
                .sort({ createdAt: -1, _id: -1 }) // _id breaks ties, so no member shows on two pages
                .skip(skip)
                .limit(limit),
            Member.countDocuments(query),
        ]);
        return res.status(200).json({ members, page, limit, total, totalPages: Math.ceil(total / limit) });
    } catch (error) {
        console.error("Error fetching members:", error);
        return res.status(500).json({ message: "Internal server error" })
    }
}

//admin and trainer -get one member to open profile
export const getMemberById = async (req, res) => {
    const { id } = req.params;
    try {
        await Member.expireLapsed();
        const member = await Member.findById(id)
            .populate('plan', 'name price durationInMonths')
            .populate('trainer', 'name');
        if (!member) {
            return res.status(404).json({ message: "Member not found" });
        }
        return res.status(200).json({ member });
    } catch (error) {
        console.error("Error fetching member:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member ID" });
        }
        return res.status(500).json({ message: "Internal server error" })
    }
}

//admin only -update member details
export const updateMember = async (req, res) => {
    const { id } = req.params;
    const { name, phone, email, status, plan, startDate, trainer } = req.body;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid member ID" });
        }
        const member = await Member.findById(id);
        if (!member) {
            return res.status(404).json({ message: "Member not found" });
        }

        // Only a real change of plan or start date can move endDate: edit forms usually
        // send every field back unchanged.
        let newPlan = null;
        if (plan && String(plan) !== String(member.plan)) {
            newPlan = isId(plan) ? await Plan.findById(plan) : null;
            if (!newPlan) {
                return res.status(400).json({ message: "Invalid plan" })
            }
        }
        let newStart = null;
        if (startDate) {
            const parsed = parseDate(startDate);
            if (!isValidDate(parsed)) {
                return res.status(400).json({ message: "Invalid start date, use YYYY-MM-DD" });
            }
            if (!isSameDay(parsed, member.startDate)) newStart = parsed;
        }
        if (newPlan || newStart) {
            // Still in the first period (endDate is exactly start + plan)? Then this is fixing how
            // the member was set up, so work endDate out again from the start date and plan.
            // Once renewed, endDate also holds the renewed time, and working it out from
            // the start date would throw that away. So a new plan applies from the next
            // renewal, and a corrected start date moves endDate by the same number of days.
            // (If the plan's length was edited since, this reads as renewed: the safe side.)
            const currentPlan = await Plan.findById(member.plan);
            const inFirstPeriod = currentPlan &&
                isSameDay(member.endDate, addMonths(member.startDate, currentPlan.durationInMonths));
            if (inFirstPeriod) {
                if (newStart) member.startDate = newStart;
                member.endDate = addMonths(member.startDate, (newPlan || currentPlan).durationInMonths);
            } else if (newStart) {
                const endDate = new Date(member.endDate);
                endDate.setDate(endDate.getDate() + daysBetween(member.startDate, newStart));
                member.startDate = newStart;
                member.endDate = endDate;
            }
            if (newPlan) member.plan = newPlan._id;
        }

        if (trainer === null || trainer === "") {
            member.trainer = undefined; // send trainer: null (or "") to remove the trainer
        } else if (trainer) {
            const trainerUser = isId(trainer) ? await User.findById(trainer) : null;
            if (!trainerUser || trainerUser.role !== "trainer") {
                return res.status(400).json({ message: "Invalid trainer" })
            }
            member.trainer = trainerUser._id;
        }
        if (name) member.name = name;
        if (phone) member.phone = phone;
        if (email) {
            if (typeof email !== "string") {
                return res.status(400).json({ message: "Please use a valid email address" });
            }
            member.email = email; // the schema trims and lowercases it
        }
        // "inactive" sticks; "active"/"expired" are corrected from endDate when saving
        if (status) member.status = status;

        // Not linked to an account yet? Link one registered with this email, if any
        if (!member.user) {
            const account = await findAccountToLink(member.email, member._id);
            if (account) member.user = account._id;
        }

        await member.save();
        return res.status(200).json({ message: "Member updated successfully", member });
    } catch (error) {
        console.error("Error updating member:", error);
        if (error.code === 11000) {
            return res.status(409).json({ message: duplicateMessage(error) });
        }
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid value for " + error.path });
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        return res.status(500).json({ message: "Internal server error" })
    }
}

//admin only -renew member plan - extend endDate based on plan duration
export const renewMember = async (req, res) => {
    const { id } = req.params;
    const { plan } = req.body;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid member ID" });
        }
        const member = await Member.findById(id);
        if (!member) {
            return res.status(404).json({ message: "Member not found" });
        }
        const planId = plan || member.plan;
        const selectedPlan = isId(planId) ? await Plan.findById(planId) : null;
        if (!selectedPlan) {
            return res.status(400).json({ message: "Invalid plan" })
        }
        extendMembership(member, selectedPlan);
        await member.save();
        return res.status(200).json({ message: "Member plan renewed successfully", member });
    } catch (error) {
        console.error("Error renewing member plan:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid value for " + error.path });
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ');
            return res.status(400).json({ message: messages });
        }
        return res.status(500).json({ message: "Internal server error" })
    }
}

//admin and trainer -active members whose membership ends within the next ?days= days (default 7)
export const getExpiringSoonMembers = async (req, res) => {
    const days = positiveInt(req.query.days, 7, MAX_EXPIRING_DAYS);
    if (days === null) {
        return res.status(400).json({ message: `days must be a whole number from 1 to ${MAX_EXPIRING_DAYS}` });
    }
    const today = new Date();
    const futureDate = new Date(today);
    futureDate.setDate(futureDate.getDate() + days);

    try {
        const expiringMembers = await Member.find({
            status: "active",
            endDate: { $gte: today, $lte: futureDate }
        })
            .populate('plan', 'name price durationInMonths')
            .populate('trainer', 'name')
            .sort({ endDate: 1 });

        return res.status(200).json({ expiringMembers });
    } catch (error) {
        console.error("Error fetching expiring members:", error);
        return res.status(500).json({ message: "Internal server error" })
    }
};

//admin only -delete member
export const deleteMember = async (req, res) => {
    const { id } = req.params;
    try {
        const member = await Member.findById(id);
        if (!member) {
            return res.status(404).json({ message: "Member not found" });
        }
        await member.deleteOne();
        return res.status(200).json({ message: "Member deleted successfully" });
    } catch (error) {
        console.error("Error deleting member:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member ID" });
        }
        return res.status(500).json({ message: "Internal server error" })
    }
}

//any logged-in user - get their own membership
export const getMyMembership = async (req, res) => {
    try {
        await Member.expireLapsed();
        const member = await Member.findOne({ user: req.user._id })
            .populate("plan", "name price durationInMonths");
        if (!member) {
            return res.status(404).json({ message: "No membership linked to this account" });
        }
        return res.status(200).json({ member });
    } catch (error) {
        console.error("Error fetching my membership:", error);
        return res.status(500).json({ message: "Server error" });
    }
};
```

## backend/controllers/paymentController.js

```js
import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { dateRangeFilter, isValidDate, parseDate } from "../utils/dates.js";
import { isId, readPage } from "../utils/validation.js";

// What a member sees of their own payments: not the admin's note or who entered it
const MEMBER_HIDDEN_FIELDS = "-note -recordedBy -updatedBy";

// One page of the payments matching filter, newest first, with the count and amount of
// ALL matching payments (not just this page). aggregate() doesn't cast values the way
// find() does, so filter must already hold ObjectIds and Dates, not strings.
// forMember: leave out what only admins see.
const listPayments = async (filter, { page, limit, skip }, { forMember = false } = {}) => {
    const query = Payment.find(filter)
        .sort({ paymentDate: -1, _id: -1 }) // _id breaks ties, so no payment shows on two pages
        .skip(skip)
        .limit(limit);
    if (forMember) {
        query.select(MEMBER_HIDDEN_FIELDS);
    } else {
        query.populate("recordedBy", "name").populate("updatedBy", "name");
    }
    const [payments, [summary]] = await Promise.all([
        query,
        Payment.aggregate([
            { $match: filter },
            { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$amount" } } },
        ]),
    ]);
    const total = summary?.count ?? 0;
    return {
        payments,
        // rounded to whole paise: adding decimals can give 0.30000000000000004
        totalAmount: Math.round((summary?.amount ?? 0) * 100) / 100,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
    };
};

//admin only -record a payment(does not renew the membership)
export const createPayment = async (req, res) => {
    const { member, plan, amount, paymentMethod, paymentDate, note } = req.body;
    try {
        if (!member || !plan || amount === undefined || !paymentMethod) {
            return res.status(400).json({ message: "Please provide all required fields" })
        }
        if (!isId(member)) {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        if (!isId(plan)) {
            return res.status(400).json({ message: "Invalid plan ID" })
        }
        const paidOn = paymentDate ? parseDate(paymentDate) : undefined;
        if (paidOn && !isValidDate(paidOn)) {
            return res.status(400).json({ message: "Invalid payment date, use YYYY-MM-DD" })
        }
        const memberDoc = await Member.findById(member);
        if (!memberDoc) {
            return res.status(404).json({ message: "Member not found" })
        }
        const planDoc = await Plan.findById(plan);
        if (!planDoc) {
            return res.status(404).json({ message: "Plan not found" })
        }
        const payment = await Payment.create({
            member: memberDoc._id,
            memberName: memberDoc.name,
            plan: planDoc._id,
            planName: planDoc.name,
            amount,
            paymentMethod,
            paymentDate: paidOn,
            recordedBy: req.user._id,
            note,
        });
        return res.status(201).json({ message: "Payment recorded successfully", payment })
    } catch (error) {
        console.error("Error recording payment:", error)
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member or plan ID" })
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ')
            return res.status(400).json({ message: messages })
        }
        return res.status(500).json({ message: "Server error" })
    }
};

//admin only -list payments, optionally for one member (?member=) and dates (?from=&to=),
//one page at a time: ?page=1&limit=20 (limit at most 100)
export const getPayments = async (req, res) => {
    const { member, from, to } = req.query;
    try {
        const { range, error } = dateRangeFilter(from, to);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const pageInfo = readPage(req.query);
        if (pageInfo.error) {
            return res.status(400).json({ message: pageInfo.error });
        }
        const filter = {};
        if (member) {
            if (!isId(member)) {
                return res.status(400).json({ message: "Invalid member ID" })
            }
            filter.member = new mongoose.Types.ObjectId(member);
        }
        if (range) {
            filter.paymentDate = range;
        }
        return res.status(200).json(await listPayments(filter, pageInfo))
    } catch (error) {
        console.error("Error fetching payments:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin only -payment history for a member with optional date range filter, one page at a time
export const getMemberPayments = async (req, res) => {
    const { memberId } = req.params;
    const { from, to } = req.query;
    try {
        const { range, error } = dateRangeFilter(from, to);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const pageInfo = readPage(req.query);
        if (pageInfo.error) {
            return res.status(400).json({ message: pageInfo.error });
        }
        if (!isId(memberId)) {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        const memberExists = await Member.exists({ _id: memberId });
        if (!memberExists) {
            return res.status(404).json({ message: "Member not found" });
        }
        const filter = { member: new mongoose.Types.ObjectId(memberId) };
        if (range) {
            filter.paymentDate = range;
        }
        return res.status(200).json(await listPayments(filter, pageInfo))
    } catch (error) {
        console.error("Error fetching member payments:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin -get one payment details
export const getPaymentById = async (req, res) => {
    const { id } = req.params;
    try {
        const payment = await Payment.findById(id)
            .populate("recordedBy", "name")
            .populate("updatedBy", "name");
        if (!payment) {
            return res.status(404).json({ message: "Payment not found" })
        }
        return res.status(200).json({ payment })
    } catch (error) {
        console.error("Error fetching payment:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid payment ID" })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin only -correct a payment's amount, method, date or note. The member and plan can't change:
//delete the payment and record it again instead. Edit forms may send them back unchanged, which is fine.
export const updatePayment = async (req, res) => {
    const { id } = req.params;
    const { member, plan, amount, paymentMethod, paymentDate, note } = req.body;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid payment ID" })
        }
        const payment = await Payment.findById(id);
        if (!payment) {
            return res.status(404).json({ message: "Payment not found" })
        }
        if ((member !== undefined && String(member) !== String(payment.member)) ||
            (plan !== undefined && String(plan) !== String(payment.plan))) {
            return res.status(400).json({ message: "A payment's member and plan can't be changed: delete it and record it again" })
        }
        if (paymentDate !== undefined) {
            const paidOn = parseDate(paymentDate);
            if (!isValidDate(paidOn)) {
                return res.status(400).json({ message: "Invalid payment date, use YYYY-MM-DD" })
            }
            payment.paymentDate = paidOn;
        }
        if (amount !== undefined) payment.amount = amount;
        if (paymentMethod !== undefined) payment.paymentMethod = paymentMethod;
        if (note !== undefined) payment.note = note;
        payment.updatedBy = req.user._id;
        await payment.save(); // the schema checks amount and method again
        return res.status(200).json({ message: "Payment updated successfully", payment })
    } catch (error) {
        console.error("Error updating payment:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid value for " + error.path })
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ')
            return res.status(400).json({ message: messages })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin only -delete a payment recorded by mistake. This can't be undone.
export const deletePayment = async (req, res) => {
    const { id } = req.params;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid payment ID" })
        }
        const payment = await Payment.findByIdAndDelete(id);
        if (!payment) {
            return res.status(404).json({ message: "Payment not found" })
        }
        return res.status(200).json({ message: "Payment deleted successfully" })
    } catch (error) {
        console.error("Error deleting payment:", error);
        return res.status(500).json({ message: "Server error" })
    }
}

//any logged-in user -their own payments, through the member record linked to their account.
//Optional ?from=&to=, one page at a time. Leaves out the admin's note and who entered each payment.
export const getMyPayments = async (req, res) => {
    const { from, to } = req.query;
    try {
        const { range, error } = dateRangeFilter(from, to);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const pageInfo = readPage(req.query);
        if (pageInfo.error) {
            return res.status(400).json({ message: pageInfo.error });
        }
        const member = await Member.findOne({ user: req.user._id }).select("_id");
        if (!member) {
            return res.status(404).json({ message: "No membership linked to this account" });
        }
        const filter = { member: member._id };
        if (range) {
            filter.paymentDate = range;
        }
        return res.status(200).json(await listPayments(filter, pageInfo, { forMember: true }))
    } catch (error) {
        console.error("Error fetching my payments:", error);
        return res.status(500).json({ message: "Server error" })
    }
}
```

## backend/controllers/userController.js

```js
import User from "../models/User.js";
import Member from "../models/Member.js";
import { isId, readPage } from "../utils/validation.js";

const ROLES = ["member", "trainer", "admin"];

// The account details an admin sees (never the password or pending codes)
const userSummary = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    isVerified: user.isVerified,
    createdAt: user.createdAt,
});

//admin only -list accounts, e.g. ?role=trainer to find a trainer's ID to assign to a member.
//Optional ?search= (name or email), one page at a time: ?page=1&limit=20 (limit at most 100)
export const getUsers = async (req, res) => {
    const { role, search } = req.query;
    try {
        if (role && !ROLES.includes(role)) {
            return res.status(400).json({ message: "role must be member, trainer or admin" });
        }
        if (search !== undefined && typeof search !== "string") {
            return res.status(400).json({ message: "search must be a single value" });
        }
        const { page, limit, skip, error } = readPage(req.query);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const query = {};
        if (role) {
            query.role = role;
        }
        if (search) {
            const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // match the text literally
            query.$or = [
                { name: { $regex: safe, $options: 'i' } },
                { email: { $regex: safe, $options: 'i' } },
            ];
        }
        const [users, total] = await Promise.all([
            User.find(query).sort({ name: 1, _id: 1 }).skip(skip).limit(limit),
            User.countDocuments(query),
        ]);
        return res.status(200).json({ users: users.map(userSummary), page, limit, total, totalPages: Math.ceil(total / limit) });
    } catch (error) {
        console.error("Error fetching users:", error);
        return res.status(500).json({ message: "Server error" });
    }
};

//admin only -make an account a member, trainer or admin: { role }.
//The change applies to the account's very next request, since protect loads the user each time.
export const updateUserRole = async (req, res) => {
    const { id } = req.params;
    const { role } = req.body;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid user ID" });
        }
        if (!ROLES.includes(role)) {
            return res.status(400).json({ message: "role must be member, trainer or admin" });
        }
        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        // Anyone can sign up with any email, and signing up again replaces an unverified account's
        // password. So an unverified account given a role could be taken over by someone else.
        if (!user.isVerified) {
            return res.status(400).json({ message: "This account hasn't verified its email yet" });
        }
        if (user.role === "admin" && role !== "admin" && (await User.countDocuments({ role: "admin" })) <= 1) {
            return res.status(400).json({ message: "There must always be at least one admin" });
        }
        const wasTrainer = user.role === "trainer" && role !== "trainer";
        user.role = role;
        await user.save();

        // A member's trainer must be a trainer, so members of a former trainer lose them
        let unassigned = 0;
        if (wasTrainer) {
            ({ modifiedCount: unassigned } = await Member.updateMany({ trainer: user._id }, { $unset: { trainer: 1 } }));
        }
        const message = unassigned
            ? `Role changed; ${unassigned} member(s) no longer have a trainer`
            : "Role changed";
        return res.status(200).json({ message, user: userSummary(user) });
    } catch (error) {
        console.error("Error changing user role:", error);
        return res.status(500).json({ message: "Server error" });
    }
};
```

## backend/middleware/authMiddleware.js

```js
import jwt from "jsonwebtoken";
import User from "../models/User.js";

// Require a valid "Authorization: Bearer <access token>" header; attaches the user to req.user
export const protect = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Not authorized, no token" });
    }

    const token = authHeader.split(" ")[1];
    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
        // Only token problems get a 401. On code TOKEN_EXPIRED the app gets new tokens from
        // POST /api/auth/refresh and tries again; on any other 401 it logs the person out.
        if (error.name === "TokenExpiredError") {
            return res.status(401).json({ message: "Not authorized, token expired", code: "TOKEN_EXPIRED" });
        }
        return res.status(401).json({ message: "Not authorized, invalid token" });
    }

    let user;
    try {
        user = await User.findById(decoded.id);
    } catch (error) {
        // e.g. the database is unreachable: the token is fine, so don't log anyone out
        console.error("Error loading the logged-in user:", error);
        return res.status(500).json({ message: "Server error" });
    }
    if (!user) {
        return res.status(401).json({ message: "Not authorized, user no longer exists" });
    }
    if (!user.isVerified) {
        // login never hands out tokens to unverified accounts; this is a second safety check
        return res.status(403).json({ message: "Please verify your email first" });
    }
    req.user = user;
    next();
};

// Restrict a route to certain roles; use after protect, e.g. authorize("admin", "trainer")
export const authorize = (...roles) => (req, res, next) => {
    if (!roles.includes(req.user.role)) {
        return res.status(403).json({ message: "Forbidden: insufficient permissions" });
    }
    next();
};
```

## backend/middleware/errorHandler.js

```js
// Last stop for errors that no route handled, such as a request body that isn't valid JSON.
// Answers in JSON like every other route. Express's own handler sends an HTML page with the
// stack trace (including server file paths) whenever NODE_ENV isn't "production".
// Express knows this is an error handler because it takes four arguments.
export const errorHandler = (err, req, res, next) => {
    if (res.headersSent) {
        return next(err); // too late to send a response: let Express close the connection
    }
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ message: "The request body is not valid JSON" });
    }
    // Errors meant to be shown, such as "request entity too large" (413)
    const status = err.status || err.statusCode;
    if (err.expose && status >= 400 && status < 500) {
        return res.status(status).json({ message: err.message });
    }
    console.error("Unhandled error:", err);
    return res.status(500).json({ message: "Server error" });
};
```

## backend/middleware/rateLimit.js

```js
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
```

## backend/models/Member.js

```js
//Member model with name, phone, email, plan, startDate, endDate and status fields
import mongoose from "mongoose";
import { EMAIL_PATTERN } from "../utils/validation.js";

const memberSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Name is required'],
        trim: true,
    },
    phone: {
        type: String,
        required: [true, 'Phone number is required'],
        trim: true,
        unique: true,
        match: [/^[6-9]\d{9}$/, 'Please use a valid 10-digit phone number'],
    },
    email: {
        type: String,
        required: [true, 'Email is required'],
        trim: true,
        lowercase: true,
        unique: true,
        match: [EMAIL_PATTERN, 'Please use a valid email address'],
    },
    plan: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Plan",
        required: true,
    },
    startDate: {
        type: Date,
        required: true,
        default: Date.now,
    },
    endDate: {
        type: Date,
        required: true,
    },
    // "active" / "expired" follow endDate automatically (see the hook below);
    // "inactive" is set by an admin by hand and is left alone.
    status: {
        type: String,
        enum: ["active", "inactive", "expired"],
        default: "active",
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        unique: true,
        // sparse: members with NO user field are left out of the unique index.
        // An explicit null is still indexed, so unlink with $unset / undefined, never null.
        sparse: true,
    },
    trainer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",      // trainers are Users with role "trainer"
    },
},
    {
        timestamps: true,
    });

memberSchema.index({ status: 1, endDate: 1 }); // used by expireLapsed and status filters

// On every save/create: a membership that has ended is "expired", otherwise "active"
// (unless an admin made it "inactive"). Runs before validation, so status is always valid.
memberSchema.pre("validate", function () {
    if (this.status !== "inactive" && this.endDate) {
        this.status = this.endDate < new Date() ? "expired" : "active";
    }
});

// Mark every membership whose endDate has passed as expired.
// Saves only catch the documents being written, so call this before reading statuses.
memberSchema.statics.expireLapsed = function () {
    return this.updateMany(
        { status: "active", endDate: { $lt: new Date() } },
        { $set: { status: "expired" } }
    );
};

const Member = mongoose.model("Member", memberSchema);
export default Member;
```

## backend/models/Payment.js

```js
//Payment schema with member, amount, paymentDate and paymentMethod fields
import mongoose from "mongoose";


const paymentSchema = new mongoose.Schema({
    member: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Member",
        required: true,
    },
    memberName: {
        type: String,
        required: true,
    },//copied, survives member name changes or deletions
    plan: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Plan",
        required: true,
    },
    planName: {
        type: String,
        required: true,
    },//copied, survives plan name changes or deletions
    amount: {
        type: Number,
        required: [true, 'Amount is required'],
        min: [0.01, 'Amount must be greater than zero'],
    },
    paymentDate: {
        type: Date,
        required: true,
        default: Date.now,
    },
    paymentMethod: {
        type: String,
        enum: ["cash", "card", "online"],
        required: [true, "Payment method is required"],
    },
    recordedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    // The admin who last corrected it, if anyone has (updatedAt says when)
    updatedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
    },
    note: {
        type: String,
        trim: true,
    },
},
    {
        timestamps: true,
    });

const Payment = mongoose.model("Payment", paymentSchema);
export default Payment;
```

## backend/models/Plan.js

```js
//Plan model with name, durationInMonths and price fields
import mongoose from "mongoose";

const planSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Name is required'],
        unique: true,
        trim: true
    },
    durationInMonths: {
        type: Number,
        required: [true, 'Duration in months is required'],
        min: 1,
        validate: {
            validator: Number.isInteger,
            message: 'Duration must be a whole number of months',
        },
    },
    price: {
        type: Number,
        required: [true, 'Price is required'],
        min: 0
    },
},
    {
        timestamps: true
    });

const Plan = mongoose.model("Plan", planSchema);
export default Plan;
```

## backend/models/RefreshToken.js

```js
// A refresh token handed out at login (see utils/tokens.js). Only its hash is stored.
import mongoose from "mongoose";

const refreshTokenSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
    },
    tokenHash: {
        type: String,
        required: true,
        unique: true,
    },
    // Every token that comes from one login shares a family, so that whole login can be ended at once
    family: {
        type: String,
        required: true,
        index: true,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    // When it was swapped for a new token. Kept until it expires, so a second use can be spotted.
    usedAt: {
        type: Date,
        default: null,
    },
},
    {
        timestamps: true,
    })

// MongoDB deletes each token by itself once expiresAt has passed (it checks about once a minute)
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RefreshToken = mongoose.model("RefreshToken", refreshTokenSchema);
export default RefreshToken;
```

## backend/models/User.js

```js
//user schema
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { EMAIL_PATTERN } from "../utils/validation.js";

// A pending emailed code and its send limits (see utils/verification.js)
const codeSchema = new mongoose.Schema({
    codeHash: String,
    expiresAt: Date,
    attempts: { type: Number, default: 0 },
    sentAt: Date,
    sendCount: { type: Number, default: 0 },
    windowStart: Date,
}, { _id: false });

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,        // same rules as Member.email, so the two can be matched
        lowercase: true,
        match: [EMAIL_PATTERN, 'Please use a valid email address'],
    },
    password: {
        type: String,
        required: true,
        minlength: 8,
        select: false, // Exclude password from query results by default
    },
    role: {
        type: String,
        enum: ["member", "admin", "trainer"],
        default: "member",
    },
    // true once the person has entered the code emailed to them at sign-up
    isVerified: {
        type: Boolean,
        default: false,
    },
    // The sign-up code; removed once verified
    emailVerification: {
        type: codeSchema,
        select: false,
    },
    // The forgot-password code; removed once the password is reset.
    // Kept apart from emailVerification, so a sign-up code can't reset a password.
    passwordReset: {
        type: codeSchema,
        select: false,
    },
},
    {
        timestamps: true,
    })

// Accounts created before email verification existed have no isVerified field.
// Mark them verified so existing admins and members aren't locked out. Safe to run on every start.
userSchema.statics.verifyLegacyAccounts = function () {
    return this.updateMany({ isVerified: { $exists: false } }, { $set: { isVerified: true } });
};

userSchema.pre("save", async function () {
    if (!this.isModified("password")) {
        return;
    }
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});
userSchema.methods.matchPassword = async function (enteredPassword) {
    // Compare entered password with hashed password
    return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", userSchema);
export default User;
```

## backend/package.json

```json
{
  "name": "gym",
  "version": "1.0.0",
  "description": "gym management system",
  "license": "ISC",
  "author": "ishans",
  "type": "module",
  "main": "server.js",
  "engines": {
    "node": "26.x"
  },
  "scripts": {
    "start": "node server.js",
    "dev": "nodemon server.js",
    "test": "node --experimental-vm-modules node_modules/jest/bin/jest.js",
    "make-admin": "node scripts/makeAdmin.js"
  },
  "jest": {
    "testEnvironment": "node",
    "transform": {},
    "setupFiles": [
      "<rootDir>/tests/env.js"
    ],
    "testTimeout": 30000
  },
  "dependencies": {
    "bcryptjs": "^3.0.3",
    "cookie-parser": "^1.4.7",
    "cors": "^2.8.6",
    "dotenv": "^18.0.10",
    "express": "^5.3.0",
    "express-rate-limit": "^8.7.6",
    "jsonwebtoken": "^9.0.3",
    "mongoose": "^9.13.6",
    "nodemailer": "^10.6.10"
  },
  "devDependencies": {
    "jest": "^30.5.2",
    "mongodb-memory-server": "^12.1.0",
    "nodemon": "^3.1.14",
    "supertest": "^7.3.2"
  }
}
```

## backend/routes/authRoutes.js

```js
import express from "express";
import {
    registerUser, verifyEmail, resendVerificationCode, loginUser, getMe,
    refreshTokens, logoutUser, logoutAllDevices,
    changePassword, forgotPassword, resetPassword,
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";
import { emailLimiter, passwordLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

router.post("/register", emailLimiter, registerUser)//creates an unverified account and emails a code
router.post("/verify-email", passwordLimiter, verifyEmail);//{ email, password, code } → verifies and logs in, like /login
router.post("/resend-code", emailLimiter, resendVerificationCode);//{ email } → emails a new code
router.post("/login", passwordLimiter, loginUser);//{ email, password } → { accessToken, user } + refresh token cookie
router.post("/refresh", refreshTokens);//refresh token cookie → { accessToken } + new cookie
router.post("/logout", logoutUser);//clears the cookie; that login's refresh tokens stop working
router.post("/logout-all", protect, logoutAllDevices);//every refresh token of the logged-in user stops working
router.get("/me", protect, getMe);//any logged-in user
router.post("/change-password", passwordLimiter, protect, changePassword);//{ currentPassword, newPassword } → { accessToken } + new cookie; other logins end
router.post("/forgot-password", emailLimiter, forgotPassword);//{ email } → emails a password reset code
router.post("/reset-password", passwordLimiter, resetPassword);//{ email, code, newPassword } → every login ends; log in again

export default router;
```

## backend/routes/memberRoutes.js

```js
import express from "express";
import { createMember, getMembers, updateMember, deleteMember, getMemberById, renewMember, getExpiringSoonMembers, getMyMembership } from "../controllers/memberController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", protect, authorize("admin", "trainer"), getMembers);//admin and trainer
router.get("/me", protect, getMyMembership); // any logged-in user
router.get("/expiring-soon", protect, authorize("admin", "trainer"), getExpiringSoonMembers);//admin and trainer - list members whose membership is expiring soon
router.get("/:id", protect, authorize("admin", "trainer"), getMemberById);//admin and trainer
router.post("/", protect, authorize("admin"), createMember);//admin only
router.put("/:id", protect, authorize("admin"), updateMember);//admin only
router.put("/:id/renew", protect, authorize("admin"), renewMember);//admin only - renew membership
router.delete("/:id", protect, authorize("admin"), deleteMember);//admin only

export default router;
```

## backend/routes/paymentRoutes.js

```js
import express from "express";
import {
    createPayment, getPayments, getMemberPayments, getPaymentById,
    updatePayment, deletePayment, getMyPayments,
} from "../controllers/paymentController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();
const adminOnly = [protect, authorize("admin")];

router.get("/me", protect, getMyPayments); // any logged-in user - their own payments (before /:id, or "me" would be read as an ID)
router.post("/", adminOnly, createPayment); // record a payment
router.get("/", adminOnly, getPayments); // all payments, filtered by member and dates
router.get("/member/:memberId", adminOnly, getMemberPayments); // one member's payments
router.get("/:id", adminOnly, getPaymentById); // one payment
router.put("/:id", adminOnly, updatePayment); // correct amount, method, date or note
router.delete("/:id", adminOnly, deletePayment); // delete a payment recorded by mistake

export default router;
```

## backend/routes/planRoutes.js

```js
import express from "express";
import { createPlan, getPlans, updatePlan, deletePlan } from "../controllers/PlanController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", protect, getPlans);//any logged-in user
router.post("/", protect, authorize("admin"), createPlan);//admin only
router.put("/:id", protect, authorize("admin"), updatePlan);//admin only
router.delete("/:id", protect, authorize("admin"), deletePlan);//admin only

export default router;
```

## backend/routes/userRoutes.js

```js
import express from "express";
import { getUsers, updateUserRole } from "../controllers/userController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();
router.use(protect, authorize("admin")); // every route here is admin-only

router.get("/", getUsers); // list accounts: ?role=trainer&search=&page=&limit=
router.put("/:id/role", updateUserRole); // { role: "member" | "trainer" | "admin" }

export default router;
```

## backend/scripts/makeAdmin.js

```js
// Make someone an admin, from the command line on the server:
//   npm run make-admin -- someone@example.com
//   npm run make-admin -- someone@example.com --name "Their Name"
// An existing account becomes an admin. With no account yet, one is created with a random
// password that is printed once: log in with it, then change it (POST /api/auth/change-password).
// After that, admins can give roles to others with PUT /api/users/:id/role.
import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import { missingSettings } from "../config/settings.js";
import { makeAdmin } from "../utils/admins.js";
import { EMAIL_PATTERN } from "../utils/validation.js";

const args = process.argv.slice(2);
const nameAt = args.indexOf("--name");
const name = nameAt >= 0 ? args[nameAt + 1] : undefined;
const email = args.filter((arg, i) => !arg.startsWith("--") && !(nameAt >= 0 && i === nameAt + 1))[0]?.trim().toLowerCase();

if (!email || !EMAIL_PATTERN.test(email) || (nameAt >= 0 && !name)) {
    console.error('Usage: npm run make-admin -- someone@example.com [--name "Their Name"]');
    process.exit(1);
}
// Only the database is needed here
if (missingSettings(["MONGODB_URI"]).length) {
    console.error("Missing setting: MONGODB_URI. Add it to .env and try again.");
    process.exit(1);
}

await connectDB();
try {
    const result = await makeAdmin(email, name);
    if (result.created) {
        console.log(`Created the admin account ${email}.`);
        console.log(`Password: ${result.password}`);
        console.log("It is shown only now: log in with it, then change it.");
    } else {
        console.log(`${email} is now an admin.`);
    }
} catch (error) {
    console.error("Couldn't make the admin:", error.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
```

## backend/server.js

```js
// Loads .env, checks the required settings, connects to MongoDB, then starts the app from app.js.
// "dotenv/config" comes first: imports run in order, and app.js reads settings when it loads.
import "dotenv/config";
import app from "./app.js";
import connectDB from "./config/db.js";
import { missingSettings } from "./config/settings.js";
import User from "./models/User.js";

const PORT = process.env.PORT || 8000;

// Refuse to start without them, and say which are missing
const missing = missingSettings();
if (missing.length) {
    const [word, them] = missing.length > 1 ? ["settings", "them"] : ["setting", "it"];
    console.error(`Missing ${word}: ${missing.join(", ")}. Add ${them} to .env (or to the host's settings) and start again.`);
    process.exit(1);
}

// Connect to MongoDB first, then start accepting requests
connectDB().then(async () => {
    // Accounts made before email verification existed count as verified, so nobody is locked out
    const { modifiedCount } = await User.verifyLegacyAccounts();
    if (modifiedCount) console.log(`Marked ${modifiedCount} existing account(s) as verified`);

    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
});
```

## backend/tests/access.test.js

```js
// protect and authorize: who gets through to which routes
import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../app.js";
import User from "../models/User.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

describe("protect", () => {
    test("blocks request without token", async () => {
        const res = await request(app).get("/api/members");
        expect(res.statusCode).toBe(401);
    });

    test("blocks a token signed with another secret", async () => {
        const { user } = await makeUser({ role: "admin" });
        const forged = jwt.sign({ id: user._id }, "not-the-secret");
        const res = await request(app).get("/api/members").set(bearer(forged));
        expect(res.statusCode).toBe(401);
        expect(res.body.message).toMatch(/invalid token/);
    });

    test("tells the app when a token has expired, so it can refresh", async () => {
        const { user } = await makeUser({ role: "admin" });
        const expired = jwt.sign({ id: user._id, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
        const res = await request(app).get("/api/members").set(bearer(expired));
        expect(res.statusCode).toBe(401);
        expect(res.body.code).toBe("TOKEN_EXPIRED");
    });

    test("blocks a valid token whose user was deleted", async () => {
        const { user, token } = await makeUser({ role: "admin" });
        await User.deleteOne({ _id: user._id });
        const res = await request(app).get("/api/members").set(bearer(token));
        expect(res.statusCode).toBe(401);
    });

    test("blocks an account whose email isn't verified", async () => {
        const { user, token } = await makeUser();
        await User.updateOne({ _id: user._id }, { isVerified: false });
        const res = await request(app).get("/api/auth/me").set(bearer(token));
        expect(res.statusCode).toBe(403);
    });
});

describe("authorize", () => {
    test("members can't list members", async () => {
        const { token } = await makeUser({ role: "member" });
        const res = await request(app).get("/api/members").set(bearer(token));
        expect(res.statusCode).toBe(403);
    });

    test("trainers can list members but not add them", async () => {
        const { token } = await makeUser({ role: "trainer" });
        const list = await request(app).get("/api/members").set(bearer(token));
        expect(list.statusCode).toBe(200);
        const create = await request(app).post("/api/members").set(bearer(token)).send({});
        expect(create.statusCode).toBe(403);
    });

    test("only admins see payments", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const admin = await makeUser({ role: "admin" });
        expect((await request(app).get("/api/payments").set(bearer(trainer.token))).statusCode).toBe(403);
        expect((await request(app).get("/api/payments").set(bearer(admin.token))).statusCode).toBe(200);
    });

    test("any logged-in user can read plans", async () => {
        const { token } = await makeUser();
        const res = await request(app).get("/api/plans").set(bearer(token));
        expect(res.statusCode).toBe(200);
        expect(res.body.plans).toEqual([]);
    });
});

describe("errors", () => {
    test("a body that isn't valid JSON gets a JSON 400, not an HTML page", async () => {
        const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad json");
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toMatch(/not valid JSON/);
    });
});
```

## backend/tests/auth.test.js

```js
// Sign-up with email codes, login, refresh-token rotation and logout
import crypto from "node:crypto";
import request from "supertest";
import app from "../app.js";
import User from "../models/User.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import RefreshToken from "../models/RefreshToken.js";
import { useTestDatabase, makeUser, bearer, captureCodes, refreshCookie } from "./helpers.js";

useTestDatabase();

const asha = { name: "Asha", email: "asha@test.com", password: "password123" };
const register = (body = asha) => request(app).post("/api/auth/register").send(body);
const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });
const refresh = (cookie) => request(app).post("/api/auth/refresh").set("Cookie", cookie);

describe("sign-up and email verification", () => {
    let codes;
    beforeEach(() => { codes = captureCodes(); });
    afterEach(() => codes.restore());

    test("register creates an unverified account and sends a code", async () => {
        const res = await register();
        expect(res.statusCode).toBe(201);
        expect(res.body.accessToken).toBeUndefined(); // no tokens until the email is verified
        expect(codes.last()).toMatch(/^\d{6}$/);

        const user = await User.findOne({ email: asha.email }).select("+password +emailVerification");
        expect(user.isVerified).toBe(false);
        expect(user.password).not.toBe(asha.password);                   // stored as a bcrypt hash
        expect(user.emailVerification.codeHash).not.toBe(codes.last());  // only a hash of the code
    });

    test("register refuses missing fields", async () => {
        const res = await register({ email: asha.email });
        expect(res.statusCode).toBe(400);
    });

    test("register refuses a password under 8 characters", async () => {
        const res = await register({ ...asha, password: "short" });
        expect(res.statusCode).toBe(400);
    });

    test("a verified email can't be registered again", async () => {
        await makeUser({ email: asha.email });
        const res = await register();
        expect(res.statusCode).toBe(409);
    });

    test("login is refused until the email is verified", async () => {
        await register();
        const res = await login(asha.email, asha.password);
        expect(res.statusCode).toBe(403);
        expect(res.body.needsVerification).toBe(true);
    });

    test("a wrong code is refused and counted as a try", async () => {
        await register();
        const wrong = codes.last() === "000000" ? "111111" : "000000";
        const res = await request(app).post("/api/auth/verify-email").send({ ...asha, code: wrong });
        expect(res.statusCode).toBe(400);
        const user = await User.findOne({ email: asha.email }).select("+emailVerification");
        expect(user.emailVerification.attempts).toBe(1);
    });

    test("the right code verifies, links the gym's member record and logs in", async () => {
        const plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await Member.create({
            name: "Asha", phone: "9876543210", email: asha.email, plan: plan._id,
            endDate: new Date(Date.now() + 30 * 86_400_000),
        });
        await register();

        const res = await request(app).post("/api/auth/verify-email").send({ ...asha, code: codes.last() });
        expect(res.statusCode).toBe(200);
        expect(res.body.accessToken).toBeDefined();
        expect(refreshCookie(res)).toBeDefined();

        const user = await User.findOne({ email: asha.email });
        expect(user.isVerified).toBe(true);
        expect(String((await Member.findById(member._id)).user)).toBe(String(user._id));
    });

    test("asking for another code within a minute is refused", async () => {
        await register();
        const res = await request(app).post("/api/auth/resend-code").send({ email: asha.email });
        expect(res.statusCode).toBe(429);
    });

    test("resend gives the same answer for an email nobody registered", async () => {
        const res = await request(app).post("/api/auth/resend-code").send({ email: "nobody@test.com" });
        expect(res.statusCode).toBe(200);
    });
});

describe("login", () => {
    test("a wrong password and an unknown email get the same answer", async () => {
        await makeUser({ email: "sam@test.com" });
        const wrongPassword = await login("sam@test.com", "wrong-password");
        const unknownEmail = await login("nobody@test.com", "password123");
        expect(wrongPassword.statusCode).toBe(401);
        expect(unknownEmail.statusCode).toBe(401);
        expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
    });

    test("login returns an access token and an httpOnly refresh cookie", async () => {
        await makeUser({ email: "sam@test.com" });
        const res = await login("sam@test.com", "password123");
        expect(res.statusCode).toBe(200);
        expect(res.body.user).toEqual(expect.objectContaining({ email: "sam@test.com", role: "member" }));
        expect(res.body.user.password).toBeUndefined();
        expect(res.headers["set-cookie"][0]).toMatch(/HttpOnly/);

        const me = await request(app).get("/api/auth/me").set(bearer(res.body.accessToken));
        expect(me.statusCode).toBe(200);
        expect(me.body.user.email).toBe("sam@test.com");
    });
});

describe("refresh tokens", () => {
    let first; // the refresh cookie from logging in
    beforeEach(async () => {
        await makeUser({ email: "sam@test.com" });
        first = refreshCookie(await login("sam@test.com", "password123"));
    });

    test("refresh swaps the cookie for a new one that also works", async () => {
        const res = await refresh(first);
        expect(res.statusCode).toBe(200);
        expect(res.body.accessToken).toBeDefined();
        const second = refreshCookie(res);
        expect(second).not.toBe(first);
        expect((await refresh(second)).statusCode).toBe(200);
    });

    test("only a hash of each refresh token is stored", async () => {
        const token = first.split("=")[1];
        const stored = await RefreshToken.find();
        expect(stored).toHaveLength(1);
        expect(stored[0].tokenHash).toBe(crypto.createHash("sha256").update(token).digest("hex"));
        expect(await RefreshToken.exists({ tokenHash: token })).toBeNull();
    });

    test("refresh without a cookie gets 401", async () => {
        const res = await request(app).post("/api/auth/refresh");
        expect(res.statusCode).toBe(401);
    });

    test("two refreshes at the same moment both succeed (10-second grace period)", async () => {
        const [a, b] = await Promise.all([refresh(first), refresh(first)]);
        expect(a.statusCode).toBe(200);
        expect(b.statusCode).toBe(200);
    });

    test("reusing a swapped token after the grace period ends the whole login", async () => {
        const second = refreshCookie(await refresh(first));
        // Pretend the first token was swapped a minute ago, past the 10-second grace period
        await RefreshToken.updateMany({ usedAt: { $ne: null } }, { usedAt: new Date(Date.now() - 60_000) });

        const reuse = await refresh(first);
        expect(reuse.statusCode).toBe(401);
        expect(reuse.body.message).toMatch(/session has ended/);
        // The newer token from the same login stops working too
        expect((await refresh(second)).statusCode).toBe(401);
    });

    test("logout ends that login", async () => {
        const res = await request(app).post("/api/auth/logout").set("Cookie", first);
        expect(res.statusCode).toBe(200);
        expect((await refresh(first)).statusCode).toBe(401);
    });

    test("logout-all ends every login of the user", async () => {
        const other = await login("sam@test.com", "password123");
        const res = await request(app).post("/api/auth/logout-all").set(bearer(other.body.accessToken));
        expect(res.statusCode).toBe(200);
        expect((await refresh(first)).statusCode).toBe(401);
        expect((await refresh(refreshCookie(other))).statusCode).toBe(401);
    });
});
```

## backend/tests/changePassword.test.js

```js
// Changing the password while logged in.
// In its own file: the failures here count toward the login rate limit, which lasts for the whole file.
import request from "supertest";
import app from "../app.js";
import { useTestDatabase, makeUser, bearer, refreshCookie } from "./helpers.js";

useTestDatabase();

const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });
const refresh = (cookie) => request(app).post("/api/auth/refresh").set("Cookie", cookie);

let session; // the access token and refresh cookie from logging in
beforeEach(async () => {
    await makeUser({ email: "sam@test.com" });
    const res = await login("sam@test.com", "password123");
    session = { token: res.body.accessToken, cookie: refreshCookie(res) };
});
const change = (body) => request(app).post("/api/auth/change-password").set(bearer(session.token)).send(body);

test("needs to be logged in", async () => {
    const res = await request(app).post("/api/auth/change-password").send({ currentPassword: "password123", newPassword: "newpassword1" });
    expect(res.statusCode).toBe(401);
});

test("a wrong current password gets 400, not 401, so the app doesn't log the person out", async () => {
    const res = await change({ currentPassword: "wrong-password", newPassword: "newpassword1" });
    expect(res.statusCode).toBe(400);
});

test("a new password under 8 characters is refused", async () => {
    const res = await change({ currentPassword: "password123", newPassword: "short" });
    expect(res.statusCode).toBe(400);
});

test("changes the password, ends every other login and keeps this one", async () => {
    const otherDevice = refreshCookie(await login("sam@test.com", "password123"));

    const res = await change({ currentPassword: "password123", newPassword: "newpassword1" });
    expect(res.statusCode).toBe(200);
    expect(res.body.accessToken).toBeDefined();

    expect((await login("sam@test.com", "password123")).statusCode).toBe(401);
    expect((await login("sam@test.com", "newpassword1")).statusCode).toBe(200);
    expect((await refresh(otherDevice)).statusCode).toBe(401);
    expect((await refresh(session.cookie)).statusCode).toBe(401);        // this device's old cookie...
    expect((await refresh(refreshCookie(res))).statusCode).toBe(200);    // ...was replaced by a new one
});
```

## backend/tests/env.js

```js
// Runs before every test file (see "setupFiles" in package.json).
// Tests never load .env (only server.js does), so they use these settings and nothing real:
// no real database (each file starts its own, see helpers.js) and no real emails.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret";
process.env.ACCESS_TOKEN_EXPIRES_IN = "15m";
process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS = "7";
delete process.env.SMTP_HOST;        // email.js then prints the code instead of sending it
delete process.env.CLIENT_ORIGIN;
delete process.env.TRUST_PROXY;
delete process.env.COOKIE_SAME_SITE;
```

## backend/tests/helpers.js

```js
// Shared test setup: a throwaway database, ready-made users and token helpers.
import { jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import User from "../models/User.js";
import { createAccessToken } from "../utils/tokens.js";

// Start an in-memory MongoDB for this test file and empty it after every test,
// so each test starts from nothing. Call once at the top of a test file.
export const useTestDatabase = () => {
    let mongo;
    beforeAll(async () => {
        mongo = await MongoMemoryServer.create();
        await mongoose.connect(mongo.getUri());
        // Build the unique indexes before any test, so duplicate checks (409) work from the start
        await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    });
    afterEach(async () => {
        await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
    });
    afterAll(async () => {
        await mongoose.disconnect();
        await mongo.stop();
    });
};

// A verified user saved straight to the database, and an access token for them.
// There is no route that makes admins or trainers, so tests create them this way.
export const makeUser = async ({ role = "member", email = `${role}@test.com`, name = `Test ${role}`, password = "password123" } = {}) => {
    const user = await User.create({ name, email, password, role, isVerified: true });
    return { user, password, token: createAccessToken(user._id) };
};

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

// With no SMTP_HOST, email.js prints "... Verification code for <email>: 123456" with console.warn.
// This catches those lines (and keeps them out of the test output) so a test can read the code.
export const captureCodes = () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    return {
        last: () => String(warn.mock.calls.at(-1)?.[0] ?? "").match(/(\d{6})$/)?.[1],
        count: () => warn.mock.calls.length, // how many codes were "sent"
        restore: () => warn.mockRestore(),
    };
};

// "refreshToken=<value>" from a response's Set-Cookie header, ready to send back as a Cookie header
export const refreshCookie = (res) =>
    (res.headers["set-cookie"] || []).find((c) => c.startsWith("refreshToken="))?.split(";")[0];
```

## backend/tests/members.test.js

```js
// Members: creating, status, renewing, listing, editing and "my membership"
import request from "supertest";
import app from "../app.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { addMonths, isSameDay } from "../utils/dates.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

const DAY = 24 * 60 * 60 * 1000;
let admin, plan;
beforeEach(async () => {
    admin = await makeUser({ role: "admin" });
    plan = await Plan.create({ name: "Quarterly", durationInMonths: 3, price: 3000 });
});
const asAdmin = () => bearer(admin.token);

// A member saved straight to the database, active for another 30 days unless fields say otherwise
const addMember = (fields = {}) => Member.create({
    name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id,
    endDate: new Date(Date.now() + 30 * DAY), ...fields,
});
const createViaApi = (fields = {}) => request(app).post("/api/members").set(asAdmin()).send({
    name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id, ...fields,
});

describe("creating a member", () => {
    test("endDate is one plan length after startDate, clamped to the month's last day", async () => {
        const res = await createViaApi({ email: "Ravi@Test.com", startDate: "2026-01-31" });
        expect(res.statusCode).toBe(201);
        const { member } = res.body;
        expect(new Date(member.startDate)).toEqual(new Date(2026, 0, 31));
        expect(new Date(member.endDate)).toEqual(new Date(2026, 3, 30)); // 31 Jan + 3 months = 30 Apr
        expect(member.email).toBe("ravi@test.com");                      // stored lowercased
    });

    test("a phone number that isn't a 10-digit mobile number is refused", async () => {
        const res = await createViaApi({ phone: "12345" });
        expect(res.statusCode).toBe(400);
    });

    test("a second member with the same phone is refused, naming the field", async () => {
        await addMember();
        const res = await createViaApi({ email: "other@test.com" });
        expect(res.statusCode).toBe(409);
        expect(res.body.message).toMatch(/phone/);
    });

    test("an unknown plan is refused", async () => {
        const res = await createViaApi({ plan: "507f1f77bcf86cd799439011" });
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Invalid plan");
    });

    test("the trainer must be a user with role trainer", async () => {
        const res = await createViaApi({ trainer: admin.user._id });
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Invalid trainer");
    });

    test("an already verified account with the same email is linked", async () => {
        const account = await makeUser({ email: "ravi@test.com" });
        const res = await createViaApi();
        expect(res.body.member.user).toBe(String(account.user._id));
    });
});

describe("status", () => {
    test("a member whose endDate has passed is listed as expired", async () => {
        const member = await addMember();
        // Move endDate into the past without going through Mongoose, as time passing would
        await Member.collection.updateOne({ _id: member._id }, { $set: { endDate: new Date(Date.now() - DAY) } });
        expect((await Member.findById(member._id)).status).toBe("active"); // the stored value is stale

        const res = await request(app).get("/api/members?status=expired").set(asAdmin());
        expect(res.body.members.map((m) => m.name)).toEqual(["Ravi"]);
    });

    test("inactive, set by an admin, survives later edits", async () => {
        const member = await addMember();
        await request(app).put(`/api/members/${member._id}`).set(asAdmin()).send({ status: "inactive" });
        const res = await request(app).put(`/api/members/${member._id}`).set(asAdmin()).send({ name: "Ravi K" });
        expect(res.body.member.status).toBe("inactive");
    });
});

describe("renewing", () => {
    const renew = (id, body = {}) => request(app).put(`/api/members/${id}/renew`).set(asAdmin()).send(body);

    test("an active member's new period starts at the old endDate", async () => {
        const member = await addMember({ endDate: new Date(Date.now() + 10 * DAY) });
        const res = await renew(member._id);
        expect(res.statusCode).toBe(200);
        expect(new Date(res.body.member.endDate)).toEqual(addMonths(member.endDate, 3));
        expect(new Date(res.body.member.startDate)).toEqual(member.startDate); // unchanged
    });

    test("an expired member's new period starts today", async () => {
        const member = await addMember({ startDate: new Date(Date.now() - 100 * DAY), endDate: new Date(Date.now() - 10 * DAY) });
        expect(member.status).toBe("expired");

        const res = await renew(member._id);
        const today = new Date();
        expect(isSameDay(new Date(res.body.member.startDate), today)).toBe(true);
        expect(isSameDay(new Date(res.body.member.endDate), addMonths(today, 3))).toBe(true);
        expect(res.body.member.status).toBe("active");
    });

    test("renewing onto another plan switches the plan and uses its length", async () => {
        const monthly = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await addMember();
        const res = await renew(member._id, { plan: monthly._id });
        expect(res.body.member.plan).toBe(String(monthly._id));
        expect(new Date(res.body.member.endDate)).toEqual(addMonths(member.endDate, 1));
    });
});

describe("listing", () => {
    test("search treats symbols literally", async () => {
        await addMember({ name: "Abc Kumar", phone: "9000000001", email: "abc@test.com" });
        await addMember({ name: "A.c Rao", phone: "9000000002", email: "ac@test.com" });
        // As a regex, "a.c" would also match "Abc"
        const res = await request(app).get("/api/members?search=a.c").set(asAdmin());
        expect(res.body.members.map((m) => m.name)).toEqual(["A.c Rao"]);
    });

    test("pages hold at most ?limit= members and report the total", async () => {
        for (const n of [1, 2, 3]) await addMember({ name: `M${n}`, phone: `900000000${n}`, email: `m${n}@test.com` });
        const res = await request(app).get("/api/members?limit=2&page=2").set(asAdmin());
        expect(res.body.members).toHaveLength(1);
        expect(res.body).toEqual(expect.objectContaining({ page: 2, limit: 2, total: 3, totalPages: 2 }));
    });

    test("a page number below 1 is refused", async () => {
        const res = await request(app).get("/api/members?page=0").set(asAdmin());
        expect(res.statusCode).toBe(400);
    });

    test("expiring-soon lists active members ending within ?days=", async () => {
        await addMember({ name: "Soon", endDate: new Date(Date.now() + 3 * DAY) });
        await addMember({ name: "Later", phone: "9000000009", email: "later@test.com", endDate: new Date(Date.now() + 20 * DAY) });
        const res = await request(app).get("/api/members/expiring-soon?days=7").set(asAdmin());
        expect(res.body.expiringMembers.map((m) => m.name)).toEqual(["Soon"]);
    });
});

describe("editing", () => {
    test("a new plan in the first period recalculates endDate from startDate", async () => {
        const monthly = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const created = await createViaApi({ startDate: "2026-01-31" });
        const res = await request(app).put(`/api/members/${created.body.member._id}`).set(asAdmin()).send({ plan: monthly._id });
        expect(new Date(res.body.member.endDate)).toEqual(new Date(2026, 1, 28)); // 31 Jan + 1 month
    });

    test("an invalid member ID is refused", async () => {
        const res = await request(app).put("/api/members/not-an-id").set(asAdmin()).send({ name: "X" });
        expect(res.statusCode).toBe(400);
    });
});

describe("my membership", () => {
    test("a member sees the record linked to their account", async () => {
        const me = await makeUser({ email: "ravi@test.com" });
        await addMember({ user: me.user._id });
        const res = await request(app).get("/api/members/me").set(bearer(me.token));
        expect(res.statusCode).toBe(200);
        expect(res.body.member.name).toBe("Ravi");
        expect(res.body.member.plan.name).toBe("Quarterly");
    });

    test("404 when no record is linked yet", async () => {
        const me = await makeUser();
        const res = await request(app).get("/api/members/me").set(bearer(me.token));
        expect(res.statusCode).toBe(404);
    });
});
```

## backend/tests/payments.test.js

```js
// Payments and plans: admin bookkeeping
import request from "supertest";
import app from "../app.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

const DAY = 24 * 60 * 60 * 1000;
let admin, plan, member;
beforeEach(async () => {
    admin = await makeUser({ role: "admin" });
    plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
    member = await Member.create({
        name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id,
        endDate: new Date(Date.now() + 10 * DAY),
    });
});
const asAdmin = () => bearer(admin.token);
const pay = (fields = {}) => request(app).post("/api/payments").set(asAdmin())
    .send({ member: member._id, plan: plan._id, amount: 1000, paymentMethod: "cash", ...fields });

describe("recording a payment", () => {
    test("copies the member's and plan's names and records who entered it", async () => {
        const res = await pay();
        expect(res.statusCode).toBe(201);
        expect(res.body.payment).toEqual(expect.objectContaining({
            memberName: "Ravi", planName: "Monthly", amount: 1000, recordedBy: String(admin.user._id),
        }));
    });

    test("doesn't renew the membership", async () => {
        await pay();
        expect((await Member.findById(member._id)).endDate).toEqual(member.endDate);
    });

    test("the amount must be above zero", async () => {
        expect((await pay({ amount: 0 })).statusCode).toBe(400);
    });

    test("the method must be cash, card or online", async () => {
        expect((await pay({ paymentMethod: "cheque" })).statusCode).toBe(400);
    });

    test("an unknown member gets 404", async () => {
        expect((await pay({ member: "507f1f77bcf86cd799439011" })).statusCode).toBe(404);
    });

    test("a query object instead of an ID is refused", async () => {
        expect((await pay({ member: { $ne: null } })).statusCode).toBe(400);
    });
});

describe("listing payments", () => {
    test("the total covers every matching payment, not just the page", async () => {
        await pay({ amount: 1000 });
        await pay({ amount: 499.9 });
        await pay({ amount: 0.1 });
        const res = await request(app).get("/api/payments?limit=2").set(asAdmin());
        expect(res.body.payments).toHaveLength(2);
        expect(res.body.total).toBe(3);
        expect(res.body.totalAmount).toBe(1500); // rounded: 499.9 + 0.1 alone isn't exact
    });

    test("from and to filter by payment date, including all of the last day", async () => {
        await pay({ paymentDate: "2026-03-01" });
        await pay({ paymentDate: "2026-03-31" });
        await pay({ paymentDate: "2026-04-01" });
        const res = await request(app).get("/api/payments?from=2026-03-01&to=2026-03-31").set(asAdmin());
        expect(res.body.total).toBe(2);
    });

    test("a date that doesn't exist is refused", async () => {
        const res = await request(app).get("/api/payments?from=2026-02-30").set(asAdmin());
        expect(res.statusCode).toBe(400);
    });

    test("one member's history shows only their payments", async () => {
        const other = await Member.create({
            name: "Meera", phone: "9000000001", email: "meera@test.com", plan: plan._id,
            endDate: new Date(Date.now() + 10 * DAY),
        });
        await pay();
        await pay({ member: other._id });
        const res = await request(app).get(`/api/payments/member/${member._id}`).set(asAdmin());
        expect(res.body.payments.map((p) => p.memberName)).toEqual(["Ravi"]);
    });

    test("payments stay, with the name, after the member is deleted", async () => {
        await pay();
        await request(app).delete(`/api/members/${member._id}`).set(asAdmin());
        const res = await request(app).get("/api/payments").set(asAdmin());
        expect(res.body.payments.map((p) => p.memberName)).toEqual(["Ravi"]);
    });
});

describe("plans", () => {
    test("a plan with members on it can't be deleted", async () => {
        const res = await request(app).delete(`/api/plans/${plan._id}`).set(asAdmin());
        expect(res.statusCode).toBe(400);
        expect(await Plan.exists({ _id: plan._id })).not.toBeNull();
    });

    test("an unused plan can be deleted", async () => {
        const unused = await Plan.create({ name: "Yearly", durationInMonths: 12, price: 10000 });
        const res = await request(app).delete(`/api/plans/${unused._id}`).set(asAdmin());
        expect(res.statusCode).toBe(200);
    });

    test("plan names are unique", async () => {
        const res = await request(app).post("/api/plans").set(asAdmin()).send({ name: "Monthly", durationInMonths: 1, price: 900 });
        expect(res.statusCode).toBe(409);
    });

    test("a free plan (price 0) is allowed", async () => {
        const res = await request(app).post("/api/plans").set(asAdmin()).send({ name: "Trial", durationInMonths: 1, price: 0 });
        expect(res.statusCode).toBe(201);
    });

    test("plans are listed shortest first", async () => {
        await Plan.create({ name: "Yearly", durationInMonths: 12, price: 10000 });
        await Plan.create({ name: "Quarterly", durationInMonths: 3, price: 2800 });
        const res = await request(app).get("/api/plans").set(asAdmin());
        expect(res.body.plans.map((p) => p.name)).toEqual(["Monthly", "Quarterly", "Yearly"]);
    });
});

describe("correcting and deleting payments", () => {
    const edit = (id, body, token = admin.token) => request(app).put(`/api/payments/${id}`).set(bearer(token)).send(body);
    const remove = (id, token = admin.token) => request(app).delete(`/api/payments/${id}`).set(bearer(token));

    test("an admin can correct the amount, and who did it is recorded", async () => {
        const { body } = await pay({ amount: 100 });
        const res = await edit(body.payment._id, { amount: 1000 });
        expect(res.statusCode).toBe(200);
        expect(res.body.payment).toEqual(expect.objectContaining({ amount: 1000, updatedBy: String(admin.user._id) }));

        const shown = await request(app).get(`/api/payments/${body.payment._id}`).set(asAdmin());
        expect(shown.body.payment.updatedBy.name).toBe(admin.user.name);
    });

    test("a corrected amount must still be above zero", async () => {
        const { body } = await pay();
        expect((await edit(body.payment._id, { amount: -5 })).statusCode).toBe(400);
    });

    test("an edit form may send the member and plan back unchanged", async () => {
        const { body } = await pay();
        const res = await edit(body.payment._id, { member: member._id, plan: plan._id, note: "paid late" });
        expect(res.statusCode).toBe(200);
        expect(res.body.payment.note).toBe("paid late");
    });

    test("the member can't be changed", async () => {
        const { body } = await pay();
        const res = await edit(body.payment._id, { member: "507f1f77bcf86cd799439011" });
        expect(res.statusCode).toBe(400);
    });

    test("a deleted payment is gone and no longer counts in the totals", async () => {
        await pay({ amount: 1000 });
        const { body } = await pay({ amount: 500 });
        expect((await remove(body.payment._id)).statusCode).toBe(200);

        const list = await request(app).get("/api/payments").set(asAdmin());
        expect(list.body).toEqual(expect.objectContaining({ total: 1, totalAmount: 1000 }));
        expect((await request(app).get(`/api/payments/${body.payment._id}`).set(asAdmin())).statusCode).toBe(404);
        expect((await remove(body.payment._id)).statusCode).toBe(404);
    });

    test("trainers can't edit or delete payments", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const { body } = await pay();
        expect((await edit(body.payment._id, { amount: 1 }, trainer.token)).statusCode).toBe(403);
        expect((await remove(body.payment._id, trainer.token)).statusCode).toBe(403);
    });
});

describe("my payments", () => {
    test("a member sees only their own payments, without the admin's note", async () => {
        const me = await makeUser({ email: "ravi@test.com" });
        await Member.updateOne({ _id: member._id }, { user: me.user._id });
        const other = await Member.create({
            name: "Meera", phone: "9000000001", email: "meera@test.com", plan: plan._id,
            endDate: new Date(Date.now() + 10 * DAY),
        });
        await pay({ note: "paid late" });
        await pay({ member: other._id, amount: 700 });

        const res = await request(app).get("/api/payments/me").set(bearer(me.token));
        expect(res.statusCode).toBe(200);
        expect(res.body.payments).toHaveLength(1);
        expect(res.body.payments[0]).toEqual(expect.objectContaining({ memberName: "Ravi", amount: 1000, planName: "Monthly" }));
        expect(res.body.payments[0].note).toBeUndefined();
        expect(res.body.payments[0].recordedBy).toBeUndefined();
        expect(res.body.totalAmount).toBe(1000);
    });

    test("404 when no membership is linked to the account", async () => {
        const me = await makeUser();
        const res = await request(app).get("/api/payments/me").set(bearer(me.token));
        expect(res.statusCode).toBe(404);
    });

    test("needs to be logged in", async () => {
        expect((await request(app).get("/api/payments/me")).statusCode).toBe(401);
    });
});
```

## backend/tests/rateLimit.test.js

```js
// The login rate limit. In its own file because the limiter's count lasts for the whole file.
import request from "supertest";
import app from "../app.js";
import { useTestDatabase, makeUser } from "./helpers.js";

useTestDatabase();

test("after 10 wrong passwords in 15 minutes, login is blocked even with the right one", async () => {
    await makeUser({ email: "sam@test.com" });
    for (let i = 0; i < 10; i++) {
        const res = await request(app).post("/api/auth/login").send({ email: "sam@test.com", password: "wrong-password" });
        expect(res.statusCode).toBe(401);
    }
    const blocked = await request(app).post("/api/auth/login").send({ email: "sam@test.com", password: "password123" });
    expect(blocked.statusCode).toBe(429);
});
```

## backend/tests/resetPassword.test.js

```js
// Forgot password: an emailed code to set a new one.
// In its own file: wrong codes count toward the login rate limit, which lasts for the whole file.
import request from "supertest";
import app from "../app.js";
import User from "../models/User.js";
import { issueVerificationCode } from "../utils/verification.js";
import { useTestDatabase, makeUser, captureCodes, refreshCookie } from "./helpers.js";

useTestDatabase();

const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });
const forgot = (email) => request(app).post("/api/auth/forgot-password").send({ email });
const reset = (body) => request(app).post("/api/auth/reset-password").send({ email: "sam@test.com", newPassword: "newpassword1", ...body });
const resetCode = async () => (await User.findOne({ email: "sam@test.com" }).select("+passwordReset")).passwordReset;

let codes;
beforeEach(async () => {
    codes = captureCodes();
    await makeUser({ email: "sam@test.com" });
});
afterEach(() => codes.restore());

test("an unknown email gets the same reply, and nothing is sent", async () => {
    const known = await forgot("sam@test.com");
    const unknown = await forgot("nobody@test.com");
    expect(unknown.statusCode).toBe(200);
    expect(unknown.body.message).toBe(known.body.message);
    expect(codes.count()).toBe(1); // only the real account got a code
});

test("asking again within a minute gets the same reply, without a second code", async () => {
    await forgot("sam@test.com");
    const again = await forgot("sam@test.com");
    expect(again.statusCode).toBe(200);
    expect(codes.count()).toBe(1);
});

test("an account that hasn't verified its email gets no code", async () => {
    await User.updateOne({ email: "sam@test.com" }, { isVerified: false });
    expect((await forgot("sam@test.com")).statusCode).toBe(200);
    expect(codes.count()).toBe(0);
});

test("the right code sets the new password and ends every login", async () => {
    const before = refreshCookie(await login("sam@test.com", "password123"));
    await forgot("sam@test.com");

    const res = await reset({ code: codes.last() });
    expect(res.statusCode).toBe(200);
    expect((await login("sam@test.com", "newpassword1")).statusCode).toBe(200);
    expect((await request(app).post("/api/auth/refresh").set("Cookie", before)).statusCode).toBe(401);
    expect(await resetCode()).toBeUndefined(); // the code is used up
});

test("a code works only once", async () => {
    await forgot("sam@test.com");
    const code = codes.last();
    expect((await reset({ code })).statusCode).toBe(200);
    expect((await reset({ code, newPassword: "another-password" })).statusCode).toBe(400);
});

test("a wrong code is refused and counted as a try", async () => {
    await forgot("sam@test.com");
    const wrong = codes.last() === "000000" ? "111111" : "000000";
    expect((await reset({ code: wrong })).statusCode).toBe(400);
    expect((await resetCode()).attempts).toBe(1);
});

test("a short new password is refused without using up a try", async () => {
    await forgot("sam@test.com");
    const code = codes.last();
    expect((await reset({ code, newPassword: "short" })).statusCode).toBe(400);
    expect((await resetCode()).attempts).toBe(0);
    expect((await reset({ code })).statusCode).toBe(200);
});

test("a sign-up code can't be used to reset a password", async () => {
    const user = await User.findOne({ email: "sam@test.com" }).select("+emailVerification");
    await issueVerificationCode(user);
    const res = await reset({ code: codes.last() });
    expect(res.statusCode).toBe(400);
    expect((await login("sam@test.com", "password123")).statusCode).toBe(200); // unchanged
});
```

## backend/tests/users.test.js

```js
// Accounts and roles: listing users, changing roles, and making the first admin
import request from "supertest";
import app from "../app.js";
import User from "../models/User.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { makeAdmin } from "../utils/admins.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

let admin;
beforeEach(async () => {
    admin = await makeUser({ role: "admin" });
});
const asAdmin = () => bearer(admin.token);
const setRole = (id, role) => request(app).put(`/api/users/${id}/role`).set(asAdmin()).send({ role });

describe("listing users", () => {
    test("?role=trainer lists only trainers, without passwords", async () => {
        await makeUser({ role: "trainer", name: "Tara" });
        await makeUser({ role: "member" });
        const res = await request(app).get("/api/users?role=trainer").set(asAdmin());
        expect(res.statusCode).toBe(200);
        expect(res.body.users.map((u) => u.name)).toEqual(["Tara"]);
        expect(res.body.users[0]).toEqual(expect.objectContaining({ email: "trainer@test.com", role: "trainer" }));
        expect(res.body.users[0].password).toBeUndefined();
    });

    test("search matches name or email", async () => {
        await makeUser({ role: "trainer", name: "Tara" });
        const res = await request(app).get("/api/users?search=tar").set(asAdmin());
        expect(res.body.users.map((u) => u.name)).toEqual(["Tara"]);
    });

    test("an unknown role filter is refused", async () => {
        const res = await request(app).get("/api/users?role=owner").set(asAdmin());
        expect(res.statusCode).toBe(400);
    });

    test("only admins can list users", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const res = await request(app).get("/api/users").set(bearer(trainer.token));
        expect(res.statusCode).toBe(403);
    });
});

describe("changing roles", () => {
    test("a new trainer can use trainer routes straight away and be assigned to members", async () => {
        const person = await makeUser({ email: "tara@test.com" });
        const res = await setRole(person.user._id, "trainer");
        expect(res.statusCode).toBe(200);
        expect(res.body.user.role).toBe("trainer");

        // Their existing token now reaches a trainer route
        expect((await request(app).get("/api/members").set(bearer(person.token))).statusCode).toBe(200);
        // And an admin can assign them to a member
        const plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await request(app).post("/api/members").set(asAdmin()).send({
            name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id, trainer: person.user._id,
        });
        expect(member.statusCode).toBe(201);
    });

    test("an invalid role is refused", async () => {
        const person = await makeUser();
        expect((await setRole(person.user._id, "owner")).statusCode).toBe(400);
    });

    test("an account that hasn't verified its email can't be given a role", async () => {
        const person = await makeUser();
        await User.updateOne({ _id: person.user._id }, { isVerified: false });
        expect((await setRole(person.user._id, "admin")).statusCode).toBe(400);
    });

    test("the last admin can't stop being an admin", async () => {
        expect((await setRole(admin.user._id, "member")).statusCode).toBe(400);
        await makeUser({ role: "admin", email: "admin2@test.com" });
        expect((await setRole(admin.user._id, "member")).statusCode).toBe(200);
    });

    test("a former trainer's members lose their trainer", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await Member.create({
            name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id,
            endDate: new Date(Date.now() + 30 * 86_400_000), trainer: trainer.user._id,
        });
        const res = await setRole(trainer.user._id, "member");
        expect(res.body.message).toMatch(/1 member/);
        expect((await Member.findById(member._id)).trainer).toBeUndefined();
    });
});

describe("makeAdmin (npm run make-admin)", () => {
    test("makes an existing account an admin", async () => {
        const person = await makeUser({ email: "boss@test.com" });
        expect(await makeAdmin("boss@test.com")).toEqual({ created: false });
        expect((await User.findById(person.user._id)).role).toBe("admin");
    });

    test("counts an unverified account it promotes as verified", async () => {
        const person = await makeUser({ email: "boss@test.com" });
        await User.updateOne({ _id: person.user._id }, { isVerified: false });
        await makeAdmin("boss@test.com");
        expect((await User.findById(person.user._id)).isVerified).toBe(true);
    });

    test("creates a new admin with a random password that works", async () => {
        const { created, password } = await makeAdmin("boss@test.com", "Boss");
        expect(created).toBe(true);
        expect(password).toHaveLength(16);
        const res = await request(app).post("/api/auth/login").send({ email: "boss@test.com", password });
        expect(res.statusCode).toBe(200);
        expect(res.body.user).toEqual(expect.objectContaining({ name: "Boss", role: "admin" }));
    });
});
```

## backend/tests/utils.test.js

```js
// Unit tests for the helpers in utils/ and config/settings.js: no database, no HTTP
import { addMonths, parseDate, isValidDate, daysBetween, dateRangeFilter } from "../utils/dates.js";
import { isId, positiveInt, readPage } from "../utils/validation.js";
import { extendMembership } from "../utils/membership.js";
import { missingSettings } from "../config/settings.js";

describe("addMonths", () => {
    test("keeps the day of the month", () => {
        expect(addMonths(new Date(2026, 0, 15), 1)).toEqual(new Date(2026, 1, 15));
    });

    test("uses the month's last day when the day doesn't exist there", () => {
        expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 28));
        expect(addMonths(new Date(2028, 0, 31), 1)).toEqual(new Date(2028, 1, 29)); // leap year
    });

    test("crosses into the next year", () => {
        expect(addMonths(new Date(2026, 10, 30), 3)).toEqual(new Date(2027, 1, 28));
    });

    test("doesn't change the date it was given", () => {
        const date = new Date(2026, 0, 31);
        addMonths(date, 1);
        expect(date).toEqual(new Date(2026, 0, 31));
    });
});

describe("parseDate", () => {
    test("reads YYYY-MM-DD as local midnight, not UTC", () => {
        expect(parseDate("2026-12-01")).toEqual(new Date(2026, 11, 1));
    });

    test("rejects days that don't exist", () => {
        expect(isValidDate(parseDate("2026-02-30"))).toBe(false);
    });

    test("rejects values that aren't dates", () => {
        expect(isValidDate(parseDate("tomorrow"))).toBe(false);
        expect(isValidDate(parseDate({ $gt: "" }))).toBe(false);
    });
});

describe("daysBetween", () => {
    test("counts calendar days, negative when going back", () => {
        expect(daysBetween(new Date(2026, 0, 1), new Date(2026, 0, 31))).toBe(30);
        expect(daysBetween(new Date(2026, 0, 31, 23, 0), new Date(2026, 0, 1, 1, 0))).toBe(-30);
    });
});

describe("dateRangeFilter", () => {
    test("'to' covers the whole of its day", () => {
        const { range } = dateRangeFilter("2026-03-01", "2026-03-31");
        expect(range.$gte).toEqual(new Date(2026, 2, 1));
        expect(range.$lte).toEqual(new Date(2026, 2, 31, 23, 59, 59, 999));
    });

    test("no dates means no filter", () => {
        expect(dateRangeFilter()).toEqual({ range: null });
    });

    test("a bad date gives an error", () => {
        expect(dateRangeFilter("2026-13-01").error).toMatch(/from/);
    });
});

describe("isId", () => {
    test("accepts a 24-character ObjectId and nothing else", () => {
        expect(isId("507f1f77bcf86cd799439011")).toBe(true);
        expect(isId("not-an-id")).toBe(false);
        expect(isId({ $ne: null })).toBe(false); // a query object sent as JSON
    });
});

describe("positiveInt and readPage", () => {
    test("positiveInt takes whole numbers from 1 to max only", () => {
        expect(positiveInt(undefined, 7)).toBe(7);
        expect(positiveInt("5", 7)).toBe(5);
        for (const bad of ["0", "-1", "1.5", "abc", ["1", "2"]]) expect(positiveInt(bad, 7)).toBeNull();
        expect(positiveInt("101", 7, 100)).toBeNull();
    });

    test("readPage works out skip, with limit 20 by default and at most 100", () => {
        expect(readPage({})).toEqual({ page: 1, limit: 20, skip: 0 });
        expect(readPage({ page: "3", limit: "10" })).toEqual({ page: 3, limit: 10, skip: 20 });
        expect(readPage({ limit: "500" }).error).toBeDefined();
    });
});

describe("extendMembership", () => {
    const plan = { _id: "plan-id", durationInMonths: 2 };

    test("active: the new period starts at the old endDate", () => {
        const end = new Date(Date.now() + 5 * 86_400_000);
        const member = { startDate: new Date(2026, 0, 1), endDate: end, status: "active" };
        const { periodStart } = extendMembership(member, plan);
        expect(periodStart).toEqual(end);
        expect(member.endDate).toEqual(addMonths(end, 2));
        expect(member.startDate).toEqual(new Date(2026, 0, 1)); // unchanged
    });

    test("expired: the new period starts today and so does startDate", () => {
        const member = { startDate: new Date(2025, 0, 1), endDate: new Date(2025, 2, 1), status: "expired" };
        const before = Date.now();
        extendMembership(member, plan);
        expect(member.startDate.getTime()).toBeGreaterThanOrEqual(before);
        expect(member.status).toBe("active");
        expect(member.plan).toBe("plan-id");
    });
});

describe("missingSettings (the startup check in server.js)", () => {
    test("checks MONGODB_URI and JWT_SECRET by default", () => {
        expect(missingSettings(undefined, {})).toEqual(["MONGODB_URI", "JWT_SECRET"]);
        expect(missingSettings(undefined, { MONGODB_URI: "mongodb://localhost/gym", JWT_SECRET: "secret" })).toEqual([]);
    });

    test("a blank value counts as missing", () => {
        expect(missingSettings(undefined, { MONGODB_URI: "mongodb://localhost/gym", JWT_SECRET: "   " })).toEqual(["JWT_SECRET"]);
    });

    test("can check other names", () => {
        expect(missingSettings(["MONGODB_URI"], { JWT_SECRET: "secret" })).toEqual(["MONGODB_URI"]);
    });
});
```

## backend/utils/admins.js

```js
// Making the first admin, which no route can do (only admins can change roles).
// Used by scripts/makeAdmin.js.
import crypto from "node:crypto";
import User from "../models/User.js";

// Make the account with this email an admin. If it's unverified it counts as verified from now on,
// since whoever runs this vouches for it.
// No account yet: create one with a random password and return it, so it can be shown once.
// Returns { created: false } or { created: true, password }.
export const makeAdmin = async (email, name = "Admin") => {
    const user = await User.findOne({ email });
    if (user) {
        user.role = "admin";
        if (!user.isVerified) {
            user.isVerified = true;
            user.emailVerification = undefined;
        }
        await user.save();
        return { created: false };
    }
    const password = crypto.randomBytes(12).toString("base64url"); // 16 characters
    await User.create({ name, email, password, role: "admin", isVerified: true });
    return { created: true, password };
};
```

## backend/utils/dates.js

```js
// Date helpers shared by members, renewals and payments.

// Turn request input into a Date.
// "YYYY-MM-DD" is read as midnight *local* time: new Date("2026-12-01") would give
// midnight UTC, which is 05:30 in India and the previous evening in the Americas.
// Returns an Invalid Date for impossible days such as "2026-02-30".
export const parseDate = (value) => {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const [year, month, day] = value.split("-").map(Number);
        const date = new Date(year, month - 1, day);
        const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
        return exists ? date : new Date(NaN);
    }
    if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
        return new Date(value);
    }
    return new Date(NaN);
};

export const isValidDate = (date) => date instanceof Date && !Number.isNaN(date.getTime());

// Add whole months, keeping the day where possible and otherwise using the last day
// of the month: 31 Jan + 1 month = 28/29 Feb (setMonth alone would give 2/3 Mar).
export const addMonths = (date, months) => {
    const result = new Date(date);
    const day = result.getDate();
    result.setDate(1);
    result.setMonth(result.getMonth() + months);
    const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(day, lastDayOfMonth));
    return result;
};

// Same calendar day in server-local time (ignores the time of day)
export const isSameDay = (a, b) => a.toDateString() === b.toDateString();

// Whole calendar days from a to b in server-local time (negative when b is earlier)
export const daysBetween = (a, b) =>
    Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
        Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);

// Build a { $gte, $lte } filter from optional ?from=&to= query values.
// "to" covers the whole of its last day. Returns { error } if a date is invalid.
export const dateRangeFilter = (from, to) => {
    const range = {};
    if (from) {
        const start = parseDate(from);
        if (!isValidDate(start)) return { error: "Invalid 'from' date, use YYYY-MM-DD" };
        range.$gte = start;
    }
    if (to) {
        const end = parseDate(to);
        if (!isValidDate(end)) return { error: "Invalid 'to' date, use YYYY-MM-DD" };
        end.setHours(23, 59, 59, 999); // include the whole last day
        range.$lte = end;
    }
    return { range: Object.keys(range).length ? range : null };
};
```

## backend/utils/email.js

```js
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
```

## backend/utils/membership.js

```js
import { addMonths } from "./dates.js";

// Extend a member's membership by one plan period.
// Renewal rule (Module 1):
//   - still active  → new period starts from the current endDate (no lost days)
//   - expired       → new period starts from today (no paying for the gap)
// Changes the member in memory only; the caller must save it.
export const extendMembership = (member, plan) => {
    const today = new Date();
    const isActive = member.endDate && member.endDate >= today;

    // active → continue from current endDate; expired → start today
    const periodStart = isActive ? new Date(member.endDate) : today;
    const periodEnd = addMonths(periodStart, plan.durationInMonths);

    if (!isActive) {
        member.startDate = today;   // fresh membership after a gap
    }
    member.endDate = periodEnd;     // assign a NEW Date, so Mongoose sees the change
    member.plan = plan._id;
    member.status = "active";

    return { periodStart, periodEnd };
};
```

## backend/utils/tokens.js

```js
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
```

## backend/utils/validation.js

```js
// Checks for values that come straight from a request (body, params or query string).
import mongoose from "mongoose";

export const PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// An email address made only of characters that are plain text in an email header.
// No spaces, commas, semicolons, quotes, brackets or colons: nodemailer reads
// "a@x.com,b@y.com" as two recipients, so one sign-up could email several people.
// The domain needs at least one dot.
export const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

// True only for a 24-character hex ID (or an ObjectId). Check IDs with this before findById:
// a malformed one would otherwise fail as "Invalid value for _id", and an object such as
// { "$ne": null } in a JSON body would be run as a query and match some other document.
export const isId = (value) => mongoose.isObjectIdOrHexString(value);

// A whole-number query value from 1 to max. Missing → fallback; anything else invalid → null.
// At most 9 digits, so page * limit stays a safe number for skip().
export const positiveInt = (value, fallback, max = Infinity) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return null;
    const number = Number(value);
    return number >= 1 && number <= max ? number : null;
};

// ?page= and ?limit= from a query string (limit defaults to PAGE_SIZE, at most MAX_PAGE_SIZE).
// Returns { page, limit, skip }, or { error } to send back with a 400.
export const readPage = (query) => {
    const page = positiveInt(query.page, 1);
    if (page === null) return { error: "page must be a whole number from 1" };
    const limit = positiveInt(query.limit, PAGE_SIZE, MAX_PAGE_SIZE);
    if (limit === null) return { error: `limit must be a whole number from 1 to ${MAX_PAGE_SIZE}` };
    return { page, limit, skip: (page - 1) * limit };
};
```

## backend/utils/verification.js

```js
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
```
