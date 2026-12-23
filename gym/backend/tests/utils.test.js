// Unit tests for the helpers in utils/ and config/settings.js: no database, no HTTP
import { addMonths, parseDate, isValidDate, daysBetween, dateRangeFilter } from "../utils/dates.js";
import { isId, positiveInt, readPage } from "../utils/validation.js";
import { extendMembership } from "../utils/membership.js";
import { missingSettings } from "../config/settings.js";

describe("addMonths", () => {
    test("keeps the day of the month", () => {
        expect(addMonths(new Date(2026, 0, 15), 1)).toEqual(new Date(2026, 1, 15));
    });

    test("uses the month's last day when the day doesn't exist there", () => {
        expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 28));
        expect(addMonths(new Date(2028, 0, 31), 1)).toEqual(new Date(2028, 1, 29)); // leap year
    });

    test("crosses into the next year", () => {
        expect(addMonths(new Date(2026, 10, 30), 3)).toEqual(new Date(2027, 1, 28));
    });

    test("doesn't change the date it was given", () => {
        const date = new Date(2026, 0, 31);
        addMonths(date, 1);
        expect(date).toEqual(new Date(2026, 0, 31));
    });
});

describe("parseDate", () => {
    test("reads YYYY-MM-DD as local midnight, not UTC", () => {
        expect(parseDate("2026-12-01")).toEqual(new Date(2026, 11, 1));
    });

    test("rejects days that don't exist", () => {
        expect(isValidDate(parseDate("2026-02-30"))).toBe(false);
    });

    test("rejects values that aren't dates", () => {
        expect(isValidDate(parseDate("tomorrow"))).toBe(false);
        expect(isValidDate(parseDate({ $gt: "" }))).toBe(false);
    });
});

describe("daysBetween", () => {
    test("counts calendar days, negative when going back", () => {
        expect(daysBetween(new Date(2026, 0, 1), new Date(2026, 0, 31))).toBe(30);
        expect(daysBetween(new Date(2026, 0, 31, 23, 0), new Date(2026, 0, 1, 1, 0))).toBe(-30);
    });
});

describe("dateRangeFilter", () => {
    test("'to' covers the whole of its day", () => {
        const { range } = dateRangeFilter("2026-03-01", "2026-03-31");
        expect(range.$gte).toEqual(new Date(2026, 2, 1));
        expect(range.$lte).toEqual(new Date(2026, 2, 31, 23, 59, 59, 999));
    });

    test("no dates means no filter", () => {
        expect(dateRangeFilter()).toEqual({ range: null });
    });

    test("a bad date gives an error", () => {
        expect(dateRangeFilter("2026-13-01").error).toMatch(/from/);
    });
});

describe("isId", () => {
    test("accepts a 24-character ObjectId and nothing else", () => {
        expect(isId("507f1f77bcf86cd799439011")).toBe(true);
        expect(isId("not-an-id")).toBe(false);
        expect(isId({ $ne: null })).toBe(false); // a query object sent as JSON
    });
});

describe("positiveInt and readPage", () => {
    test("positiveInt takes whole numbers from 1 to max only", () => {
        expect(positiveInt(undefined, 7)).toBe(7);
        expect(positiveInt("5", 7)).toBe(5);
        for (const bad of ["0", "-1", "1.5", "abc", ["1", "2"]]) expect(positiveInt(bad, 7)).toBeNull();
        expect(positiveInt("101", 7, 100)).toBeNull();
    });

    test("readPage works out skip, with limit 20 by default and at most 100", () => {
        expect(readPage({})).toEqual({ page: 1, limit: 20, skip: 0 });
        expect(readPage({ page: "3", limit: "10" })).toEqual({ page: 3, limit: 10, skip: 20 });
        expect(readPage({ limit: "500" }).error).toBeDefined();
    });
});

describe("extendMembership", () => {
    const plan = { _id: "plan-id", durationInMonths: 2 };

    test("active: the new period starts at the old endDate", () => {
        const end = new Date(Date.now() + 5 * 86_400_000);
        const member = { startDate: new Date(2026, 0, 1), endDate: end, status: "active" };
        const { periodStart } = extendMembership(member, plan);
        expect(periodStart).toEqual(end);
        expect(member.endDate).toEqual(addMonths(end, 2));
        expect(member.startDate).toEqual(new Date(2026, 0, 1)); // unchanged
    });

    test("expired: the new period starts today and so does startDate", () => {
        const member = { startDate: new Date(2025, 0, 1), endDate: new Date(2025, 2, 1), status: "expired" };
        const before = Date.now();
        extendMembership(member, plan);
        expect(member.startDate.getTime()).toBeGreaterThanOrEqual(before);
        expect(member.status).toBe("active");
        expect(member.plan).toBe("plan-id");
    });
});

describe("missingSettings (the startup check in server.js)", () => {
    test("checks MONGODB_URI and JWT_SECRET by default", () => {
        expect(missingSettings(undefined, {})).toEqual(["MONGODB_URI", "JWT_SECRET"]);
        expect(missingSettings(undefined, { MONGODB_URI: "mongodb://localhost/gym", JWT_SECRET: "secret" })).toEqual([]);
    });

    test("a blank value counts as missing", () => {
        expect(missingSettings(undefined, { MONGODB_URI: "mongodb://localhost/gym", JWT_SECRET: "   " })).toEqual(["JWT_SECRET"]);
    });

    test("can check other names", () => {
        expect(missingSettings(["MONGODB_URI"], { JWT_SECRET: "secret" })).toEqual(["MONGODB_URI"]);
    });
});
