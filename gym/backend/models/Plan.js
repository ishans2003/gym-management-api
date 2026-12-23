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