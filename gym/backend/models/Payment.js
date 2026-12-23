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
