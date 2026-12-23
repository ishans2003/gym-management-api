import { addMonths } from "./dates.js";

// Extend a member's membership by one plan period.
// Renewal rule (Module 1):
//   - still active  → new period starts from the current endDate (no lost days)
//   - expired       → new period starts from today (no paying for the gap)
// Changes the member in memory only; the caller must save it.
export const extendMembership = (member, plan) => {
    const today = new Date();
    const isActive = member.endDate && member.endDate >= today;

    // active → continue from current endDate; expired → start today
    const periodStart = isActive ? new Date(member.endDate) : today;
    const periodEnd = addMonths(periodStart, plan.durationInMonths);

    if (!isActive) {
        member.startDate = today;   // fresh membership after a gap
    }
    member.endDate = periodEnd;     // assign a NEW Date, so Mongoose sees the change
    member.plan = plan._id;
    member.status = "active";

    return { periodStart, periodEnd };
};