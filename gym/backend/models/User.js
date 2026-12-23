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