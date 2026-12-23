// Date helpers shared by members, renewals and payments.

// Turn request input into a Date.
// "YYYY-MM-DD" is read as midnight *local* time: new Date("2026-12-01") would give
// midnight UTC, which is 05:30 in India and the previous evening in the Americas.
// Returns an Invalid Date for impossible days such as "2026-02-30".
export const parseDate = (value) => {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const [year, month, day] = value.split("-").map(Number);
        const date = new Date(year, month - 1, day);
        const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
        return exists ? date : new Date(NaN);
    }
    if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
        return new Date(value);
    }
    return new Date(NaN);
};

export const isValidDate = (date) => date instanceof Date && !Number.isNaN(date.getTime());

// Add whole months, keeping the day where possible and otherwise using the last day
// of the month: 31 Jan + 1 month = 28/29 Feb (setMonth alone would give 2/3 Mar).
export const addMonths = (date, months) => {
    const result = new Date(date);
    const day = result.getDate();
    result.setDate(1);
    result.setMonth(result.getMonth() + months);
    const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(day, lastDayOfMonth));
    return result;
};

// Same calendar day in server-local time (ignores the time of day)
export const isSameDay = (a, b) => a.toDateString() === b.toDateString();

// Whole calendar days from a to b in server-local time (negative when b is earlier)
export const daysBetween = (a, b) =>
    Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
        Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);

// Build a { $gte, $lte } filter from optional ?from=&to= query values.
// "to" covers the whole of its last day. Returns { error } if a date is invalid.
export const dateRangeFilter = (from, to) => {
    const range = {};
    if (from) {
        const start = parseDate(from);
        if (!isValidDate(start)) return { error: "Invalid 'from' date, use YYYY-MM-DD" };
        range.$gte = start;
    }
    if (to) {
        const end = parseDate(to);
        if (!isValidDate(end)) return { error: "Invalid 'to' date, use YYYY-MM-DD" };
        end.setHours(23, 59, 59, 999); // include the whole last day
        range.$lte = end;
    }
    return { range: Object.keys(range).length ? range : null };
};
