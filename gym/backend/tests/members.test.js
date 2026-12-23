// Members: creating, status, renewing, listing, editing and "my membership"
import request from "supertest";
import app from "../app.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { addMonths, isSameDay } from "../utils/dates.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

const DAY = 24 * 60 * 60 * 1000;
let admin, plan;
beforeEach(async () => {
    admin = await makeUser({ role: "admin" });
    plan = await Plan.create({ name: "Quarterly", durationInMonths: 3, price: 3000 });
});
const asAdmin = () => bearer(admin.token);

// A member saved straight to the database, active for another 30 days unless fields say otherwise
const addMember = (fields = {}) => Member.create({
    name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id,
    endDate: new Date(Date.now() + 30 * DAY), ...fields,
});
const createViaApi = (fields = {}) => request(app).post("/api/members").set(asAdmin()).send({
    name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id, ...fields,
});

describe("creating a member", () => {
    test("endDate is one plan length after startDate, clamped to the month's last day", async () => {
        const res = await createViaApi({ email: "Ravi@Test.com", startDate: "2026-01-31" });
        expect(res.statusCode).toBe(201);
        const { member } = res.body;
        expect(new Date(member.startDate)).toEqual(new Date(2026, 0, 31));
        expect(new Date(member.endDate)).toEqual(new Date(2026, 3, 30)); // 31 Jan + 3 months = 30 Apr
        expect(member.email).toBe("ravi@test.com");                      // stored lowercased
    });

    test("a phone number that isn't a 10-digit mobile number is refused", async () => {
        const res = await createViaApi({ phone: "12345" });
        expect(res.statusCode).toBe(400);
    });

    test("a second member with the same phone is refused, naming the field", async () => {
        await addMember();
        const res = await createViaApi({ email: "other@test.com" });
        expect(res.statusCode).toBe(409);
        expect(res.body.message).toMatch(/phone/);
    });

    test("an unknown plan is refused", async () => {
        const res = await createViaApi({ plan: "507f1f77bcf86cd799439011" });
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Invalid plan");
    });

    test("the trainer must be a user with role trainer", async () => {
        const res = await createViaApi({ trainer: admin.user._id });
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Invalid trainer");
    });

    test("an already verified account with the same email is linked", async () => {
        const account = await makeUser({ email: "ravi@test.com" });
        const res = await createViaApi();
        expect(res.body.member.user).toBe(String(account.user._id));
    });
});

describe("status", () => {
    test("a member whose endDate has passed is listed as expired", async () => {
        const member = await addMember();
        // Move endDate into the past without going through Mongoose, as time passing would
        await Member.collection.updateOne({ _id: member._id }, { $set: { endDate: new Date(Date.now() - DAY) } });
        expect((await Member.findById(member._id)).status).toBe("active"); // the stored value is stale

        const res = await request(app).get("/api/members?status=expired").set(asAdmin());
        expect(res.body.members.map((m) => m.name)).toEqual(["Ravi"]);
    });

    test("inactive, set by an admin, survives later edits", async () => {
        const member = await addMember();
        await request(app).put(`/api/members/${member._id}`).set(asAdmin()).send({ status: "inactive" });
        const res = await request(app).put(`/api/members/${member._id}`).set(asAdmin()).send({ name: "Ravi K" });
        expect(res.body.member.status).toBe("inactive");
    });
});

describe("renewing", () => {
    const renew = (id, body = {}) => request(app).put(`/api/members/${id}/renew`).set(asAdmin()).send(body);

    test("an active member's new period starts at the old endDate", async () => {
        const member = await addMember({ endDate: new Date(Date.now() + 10 * DAY) });
        const res = await renew(member._id);
        expect(res.statusCode).toBe(200);
        expect(new Date(res.body.member.endDate)).toEqual(addMonths(member.endDate, 3));
        expect(new Date(res.body.member.startDate)).toEqual(member.startDate); // unchanged
    });

    test("an expired member's new period starts today", async () => {
        const member = await addMember({ startDate: new Date(Date.now() - 100 * DAY), endDate: new Date(Date.now() - 10 * DAY) });
        expect(member.status).toBe("expired");

        const res = await renew(member._id);
        const today = new Date();
        expect(isSameDay(new Date(res.body.member.startDate), today)).toBe(true);
        expect(isSameDay(new Date(res.body.member.endDate), addMonths(today, 3))).toBe(true);
        expect(res.body.member.status).toBe("active");
    });

    test("renewing onto another plan switches the plan and uses its length", async () => {
        const monthly = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await addMember();
        const res = await renew(member._id, { plan: monthly._id });
        expect(res.body.member.plan).toBe(String(monthly._id));
        expect(new Date(res.body.member.endDate)).toEqual(addMonths(member.endDate, 1));
    });
});

describe("listing", () => {
    test("search treats symbols literally", async () => {
        await addMember({ name: "Abc Kumar", phone: "9000000001", email: "abc@test.com" });
        await addMember({ name: "A.c Rao", phone: "9000000002", email: "ac@test.com" });
        // As a regex, "a.c" would also match "Abc"
        const res = await request(app).get("/api/members?search=a.c").set(asAdmin());
        expect(res.body.members.map((m) => m.name)).toEqual(["A.c Rao"]);
    });

    test("pages hold at most ?limit= members and report the total", async () => {
        for (const n of [1, 2, 3]) await addMember({ name: `M${n}`, phone: `900000000${n}`, email: `m${n}@test.com` });
        const res = await request(app).get("/api/members?limit=2&page=2").set(asAdmin());
        expect(res.body.members).toHaveLength(1);
        expect(res.body).toEqual(expect.objectContaining({ page: 2, limit: 2, total: 3, totalPages: 2 }));
    });

    test("a page number below 1 is refused", async () => {
        const res = await request(app).get("/api/members?page=0").set(asAdmin());
        expect(res.statusCode).toBe(400);
    });

    test("expiring-soon lists active members ending within ?days=", async () => {
        await addMember({ name: "Soon", endDate: new Date(Date.now() + 3 * DAY) });
        await addMember({ name: "Later", phone: "9000000009", email: "later@test.com", endDate: new Date(Date.now() + 20 * DAY) });
        const res = await request(app).get("/api/members/expiring-soon?days=7").set(asAdmin());
        expect(res.body.expiringMembers.map((m) => m.name)).toEqual(["Soon"]);
    });
});

describe("editing", () => {
    test("a new plan in the first period recalculates endDate from startDate", async () => {
        const monthly = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const created = await createViaApi({ startDate: "2026-01-31" });
        const res = await request(app).put(`/api/members/${created.body.member._id}`).set(asAdmin()).send({ plan: monthly._id });
        expect(new Date(res.body.member.endDate)).toEqual(new Date(2026, 1, 28)); // 31 Jan + 1 month
    });

    test("an invalid member ID is refused", async () => {
        const res = await request(app).put("/api/members/not-an-id").set(asAdmin()).send({ name: "X" });
        expect(res.statusCode).toBe(400);
    });
});

describe("my membership", () => {
    test("a member sees the record linked to their account", async () => {
        const me = await makeUser({ email: "ravi@test.com" });
        await addMember({ user: me.user._id });
        const res = await request(app).get("/api/members/me").set(bearer(me.token));
        expect(res.statusCode).toBe(200);
        expect(res.body.member.name).toBe("Ravi");
        expect(res.body.member.plan.name).toBe("Quarterly");
    });

    test("404 when no record is linked yet", async () => {
        const me = await makeUser();
        const res = await request(app).get("/api/members/me").set(bearer(me.token));
        expect(res.statusCode).toBe(404);
    });
});
