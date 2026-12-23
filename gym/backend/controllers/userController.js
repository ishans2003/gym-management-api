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
