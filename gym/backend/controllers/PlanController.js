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