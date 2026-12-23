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
