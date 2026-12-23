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
