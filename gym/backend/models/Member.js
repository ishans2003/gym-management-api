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