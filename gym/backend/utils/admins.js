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
