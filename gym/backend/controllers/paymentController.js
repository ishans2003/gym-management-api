import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { dateRangeFilter, isValidDate, parseDate } from "../utils/dates.js";
import { isId, readPage } from "../utils/validation.js";

// What a member sees of their own payments: not the admin's note or who entered it
const MEMBER_HIDDEN_FIELDS = "-note -recordedBy -updatedBy";

// One page of the payments matching filter, newest first, with the count and amount of
// ALL matching payments (not just this page). aggregate() doesn't cast values the way
// find() does, so filter must already hold ObjectIds and Dates, not strings.
// forMember: leave out what only admins see.
const listPayments = async (filter, { page, limit, skip }, { forMember = false } = {}) => {
    const query = Payment.find(filter)
        .sort({ paymentDate: -1, _id: -1 }) // _id breaks ties, so no payment shows on two pages
        .skip(skip)
        .limit(limit);
    if (forMember) {
        query.select(MEMBER_HIDDEN_FIELDS);
    } else {
        query.populate("recordedBy", "name").populate("updatedBy", "name");
    }
    const [payments, [summary]] = await Promise.all([
        query,
        Payment.aggregate([
            { $match: filter },
            { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$amount" } } },
        ]),
    ]);
    const total = summary?.count ?? 0;
    return {
        payments,
        // rounded to whole paise: adding decimals can give 0.30000000000000004
        totalAmount: Math.round((summary?.amount ?? 0) * 100) / 100,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
    };
};

//admin only -record a payment(does not renew the membership)
export const createPayment = async (req, res) => {
    const { member, plan, amount, paymentMethod, paymentDate, note } = req.body;
    try {
        if (!member || !plan || amount === undefined || !paymentMethod) {
            return res.status(400).json({ message: "Please provide all required fields" })
        }
        if (!isId(member)) {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        if (!isId(plan)) {
            return res.status(400).json({ message: "Invalid plan ID" })
        }
        const paidOn = paymentDate ? parseDate(paymentDate) : undefined;
        if (paidOn && !isValidDate(paidOn)) {
            return res.status(400).json({ message: "Invalid payment date, use YYYY-MM-DD" })
        }
        const memberDoc = await Member.findById(member);
        if (!memberDoc) {
            return res.status(404).json({ message: "Member not found" })
        }
        const planDoc = await Plan.findById(plan);
        if (!planDoc) {
            return res.status(404).json({ message: "Plan not found" })
        }
        const payment = await Payment.create({
            member: memberDoc._id,
            memberName: memberDoc.name,
            plan: planDoc._id,
            planName: planDoc.name,
            amount,
            paymentMethod,
            paymentDate: paidOn,
            recordedBy: req.user._id,
            note,
        });
        return res.status(201).json({ message: "Payment recorded successfully", payment })
    } catch (error) {
        console.error("Error recording payment:", error)
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member or plan ID" })
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ')
            return res.status(400).json({ message: messages })
        }
        return res.status(500).json({ message: "Server error" })
    }
};

//admin only -list payments, optionally for one member (?member=) and dates (?from=&to=),
//one page at a time: ?page=1&limit=20 (limit at most 100)
export const getPayments = async (req, res) => {
    const { member, from, to } = req.query;
    try {
        const { range, error } = dateRangeFilter(from, to);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const pageInfo = readPage(req.query);
        if (pageInfo.error) {
            return res.status(400).json({ message: pageInfo.error });
        }
        const filter = {};
        if (member) {
            if (!isId(member)) {
                return res.status(400).json({ message: "Invalid member ID" })
            }
            filter.member = new mongoose.Types.ObjectId(member);
        }
        if (range) {
            filter.paymentDate = range;
        }
        return res.status(200).json(await listPayments(filter, pageInfo))
    } catch (error) {
        console.error("Error fetching payments:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin only -payment history for a member with optional date range filter, one page at a time
export const getMemberPayments = async (req, res) => {
    const { memberId } = req.params;
    const { from, to } = req.query;
    try {
        const { range, error } = dateRangeFilter(from, to);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const pageInfo = readPage(req.query);
        if (pageInfo.error) {
            return res.status(400).json({ message: pageInfo.error });
        }
        if (!isId(memberId)) {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        const memberExists = await Member.exists({ _id: memberId });
        if (!memberExists) {
            return res.status(404).json({ message: "Member not found" });
        }
        const filter = { member: new mongoose.Types.ObjectId(memberId) };
        if (range) {
            filter.paymentDate = range;
        }
        return res.status(200).json(await listPayments(filter, pageInfo))
    } catch (error) {
        console.error("Error fetching member payments:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid member ID" })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin -get one payment details
export const getPaymentById = async (req, res) => {
    const { id } = req.params;
    try {
        const payment = await Payment.findById(id)
            .populate("recordedBy", "name")
            .populate("updatedBy", "name");
        if (!payment) {
            return res.status(404).json({ message: "Payment not found" })
        }
        return res.status(200).json({ payment })
    } catch (error) {
        console.error("Error fetching payment:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid payment ID" })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin only -correct a payment's amount, method, date or note. The member and plan can't change:
//delete the payment and record it again instead. Edit forms may send them back unchanged, which is fine.
export const updatePayment = async (req, res) => {
    const { id } = req.params;
    const { member, plan, amount, paymentMethod, paymentDate, note } = req.body;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid payment ID" })
        }
        const payment = await Payment.findById(id);
        if (!payment) {
            return res.status(404).json({ message: "Payment not found" })
        }
        if ((member !== undefined && String(member) !== String(payment.member)) ||
            (plan !== undefined && String(plan) !== String(payment.plan))) {
            return res.status(400).json({ message: "A payment's member and plan can't be changed: delete it and record it again" })
        }
        if (paymentDate !== undefined) {
            const paidOn = parseDate(paymentDate);
            if (!isValidDate(paidOn)) {
                return res.status(400).json({ message: "Invalid payment date, use YYYY-MM-DD" })
            }
            payment.paymentDate = paidOn;
        }
        if (amount !== undefined) payment.amount = amount;
        if (paymentMethod !== undefined) payment.paymentMethod = paymentMethod;
        if (note !== undefined) payment.note = note;
        payment.updatedBy = req.user._id;
        await payment.save(); // the schema checks amount and method again
        return res.status(200).json({ message: "Payment updated successfully", payment })
    } catch (error) {
        console.error("Error updating payment:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid value for " + error.path })
        }
        if (error.name === 'ValidationError') {
            const messages = Object.values(error.errors).map(err => err.message).join(', ')
            return res.status(400).json({ message: messages })
        }
        return res.status(500).json({ message: "Server error" })
    }
}

//admin only -delete a payment recorded by mistake. This can't be undone.
export const deletePayment = async (req, res) => {
    const { id } = req.params;
    try {
        if (!isId(id)) {
            return res.status(400).json({ message: "Invalid payment ID" })
        }
        const payment = await Payment.findByIdAndDelete(id);
        if (!payment) {
            return res.status(404).json({ message: "Payment not found" })
        }
        return res.status(200).json({ message: "Payment deleted successfully" })
    } catch (error) {
        console.error("Error deleting payment:", error);
        return res.status(500).json({ message: "Server error" })
    }
}

//any logged-in user -their own payments, through the member record linked to their account.
//Optional ?from=&to=, one page at a time. Leaves out the admin's note and who entered each payment.
export const getMyPayments = async (req, res) => {
    const { from, to } = req.query;
    try {
        const { range, error } = dateRangeFilter(from, to);
        if (error) {
            return res.status(400).json({ message: error });
        }
        const pageInfo = readPage(req.query);
        if (pageInfo.error) {
            return res.status(400).json({ message: pageInfo.error });
        }
        const member = await Member.findOne({ user: req.user._id }).select("_id");
        if (!member) {
            return res.status(404).json({ message: "No membership linked to this account" });
        }
        const filter = { member: member._id };
        if (range) {
            filter.paymentDate = range;
        }
        return res.status(200).json(await listPayments(filter, pageInfo, { forMember: true }))
    } catch (error) {
        console.error("Error fetching my payments:", error);
        return res.status(500).json({ message: "Server error" })
    }
}