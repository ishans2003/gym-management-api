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
