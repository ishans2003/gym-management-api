// Payments and plans: admin bookkeeping
import request from "supertest";
import app from "../app.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

const DAY = 24 * 60 * 60 * 1000;
let admin, plan, member;
beforeEach(async () => {
    admin = await makeUser({ role: "admin" });
    plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
    member = await Member.create({
        name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id,
        endDate: new Date(Date.now() + 10 * DAY),
    });
});
const asAdmin = () => bearer(admin.token);
const pay = (fields = {}) => request(app).post("/api/payments").set(asAdmin())
    .send({ member: member._id, plan: plan._id, amount: 1000, paymentMethod: "cash", ...fields });

describe("recording a payment", () => {
    test("copies the member's and plan's names and records who entered it", async () => {
        const res = await pay();
        expect(res.statusCode).toBe(201);
        expect(res.body.payment).toEqual(expect.objectContaining({
            memberName: "Ravi", planName: "Monthly", amount: 1000, recordedBy: String(admin.user._id),
        }));
    });

    test("doesn't renew the membership", async () => {
        await pay();
        expect((await Member.findById(member._id)).endDate).toEqual(member.endDate);
    });

    test("the amount must be above zero", async () => {
        expect((await pay({ amount: 0 })).statusCode).toBe(400);
    });

    test("the method must be cash, card or online", async () => {
        expect((await pay({ paymentMethod: "cheque" })).statusCode).toBe(400);
    });

    test("an unknown member gets 404", async () => {
        expect((await pay({ member: "507f1f77bcf86cd799439011" })).statusCode).toBe(404);
    });

    test("a query object instead of an ID is refused", async () => {
        expect((await pay({ member: { $ne: null } })).statusCode).toBe(400);
    });
});

describe("listing payments", () => {
    test("the total covers every matching payment, not just the page", async () => {
        await pay({ amount: 1000 });
        await pay({ amount: 499.9 });
        await pay({ amount: 0.1 });
        const res = await request(app).get("/api/payments?limit=2").set(asAdmin());
        expect(res.body.payments).toHaveLength(2);
        expect(res.body.total).toBe(3);
        expect(res.body.totalAmount).toBe(1500); // rounded: 499.9 + 0.1 alone isn't exact
    });

    test("from and to filter by payment date, including all of the last day", async () => {
        await pay({ paymentDate: "2026-03-01" });
        await pay({ paymentDate: "2026-03-31" });
        await pay({ paymentDate: "2026-04-01" });
        const res = await request(app).get("/api/payments?from=2026-03-01&to=2026-03-31").set(asAdmin());
        expect(res.body.total).toBe(2);
    });

    test("a date that doesn't exist is refused", async () => {
        const res = await request(app).get("/api/payments?from=2026-02-30").set(asAdmin());
        expect(res.statusCode).toBe(400);
    });

    test("one member's history shows only their payments", async () => {
        const other = await Member.create({
            name: "Meera", phone: "9000000001", email: "meera@test.com", plan: plan._id,
            endDate: new Date(Date.now() + 10 * DAY),
        });
        await pay();
        await pay({ member: other._id });
        const res = await request(app).get(`/api/payments/member/${member._id}`).set(asAdmin());
        expect(res.body.payments.map((p) => p.memberName)).toEqual(["Ravi"]);
    });

    test("payments stay, with the name, after the member is deleted", async () => {
        await pay();
        await request(app).delete(`/api/members/${member._id}`).set(asAdmin());
        const res = await request(app).get("/api/payments").set(asAdmin());
        expect(res.body.payments.map((p) => p.memberName)).toEqual(["Ravi"]);
    });
});

describe("plans", () => {
    test("a plan with members on it can't be deleted", async () => {
        const res = await request(app).delete(`/api/plans/${plan._id}`).set(asAdmin());
        expect(res.statusCode).toBe(400);
        expect(await Plan.exists({ _id: plan._id })).not.toBeNull();
    });

    test("an unused plan can be deleted", async () => {
        const unused = await Plan.create({ name: "Yearly", durationInMonths: 12, price: 10000 });
        const res = await request(app).delete(`/api/plans/${unused._id}`).set(asAdmin());
        expect(res.statusCode).toBe(200);
    });

    test("plan names are unique", async () => {
        const res = await request(app).post("/api/plans").set(asAdmin()).send({ name: "Monthly", durationInMonths: 1, price: 900 });
        expect(res.statusCode).toBe(409);
    });

    test("a free plan (price 0) is allowed", async () => {
        const res = await request(app).post("/api/plans").set(asAdmin()).send({ name: "Trial", durationInMonths: 1, price: 0 });
        expect(res.statusCode).toBe(201);
    });

    test("plans are listed shortest first", async () => {
        await Plan.create({ name: "Yearly", durationInMonths: 12, price: 10000 });
        await Plan.create({ name: "Quarterly", durationInMonths: 3, price: 2800 });
        const res = await request(app).get("/api/plans").set(asAdmin());
        expect(res.body.plans.map((p) => p.name)).toEqual(["Monthly", "Quarterly", "Yearly"]);
    });
});

describe("correcting and deleting payments", () => {
    const edit = (id, body, token = admin.token) => request(app).put(`/api/payments/${id}`).set(bearer(token)).send(body);
    const remove = (id, token = admin.token) => request(app).delete(`/api/payments/${id}`).set(bearer(token));

    test("an admin can correct the amount, and who did it is recorded", async () => {
        const { body } = await pay({ amount: 100 });
        const res = await edit(body.payment._id, { amount: 1000 });
        expect(res.statusCode).toBe(200);
        expect(res.body.payment).toEqual(expect.objectContaining({ amount: 1000, updatedBy: String(admin.user._id) }));

        const shown = await request(app).get(`/api/payments/${body.payment._id}`).set(asAdmin());
        expect(shown.body.payment.updatedBy.name).toBe(admin.user.name);
    });

    test("a corrected amount must still be above zero", async () => {
        const { body } = await pay();
        expect((await edit(body.payment._id, { amount: -5 })).statusCode).toBe(400);
    });

    test("an edit form may send the member and plan back unchanged", async () => {
        const { body } = await pay();
        const res = await edit(body.payment._id, { member: member._id, plan: plan._id, note: "paid late" });
        expect(res.statusCode).toBe(200);
        expect(res.body.payment.note).toBe("paid late");
    });

    test("the member can't be changed", async () => {
        const { body } = await pay();
        const res = await edit(body.payment._id, { member: "507f1f77bcf86cd799439011" });
        expect(res.statusCode).toBe(400);
    });

    test("a deleted payment is gone and no longer counts in the totals", async () => {
        await pay({ amount: 1000 });
        const { body } = await pay({ amount: 500 });
        expect((await remove(body.payment._id)).statusCode).toBe(200);

        const list = await request(app).get("/api/payments").set(asAdmin());
        expect(list.body).toEqual(expect.objectContaining({ total: 1, totalAmount: 1000 }));
        expect((await request(app).get(`/api/payments/${body.payment._id}`).set(asAdmin())).statusCode).toBe(404);
        expect((await remove(body.payment._id)).statusCode).toBe(404);
    });

    test("trainers can't edit or delete payments", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const { body } = await pay();
        expect((await edit(body.payment._id, { amount: 1 }, trainer.token)).statusCode).toBe(403);
        expect((await remove(body.payment._id, trainer.token)).statusCode).toBe(403);
    });
});

describe("my payments", () => {
    test("a member sees only their own payments, without the admin's note", async () => {
        const me = await makeUser({ email: "ravi@test.com" });
        await Member.updateOne({ _id: member._id }, { user: me.user._id });
        const other = await Member.create({
            name: "Meera", phone: "9000000001", email: "meera@test.com", plan: plan._id,
            endDate: new Date(Date.now() + 10 * DAY),
        });
        await pay({ note: "paid late" });
        await pay({ member: other._id, amount: 700 });

        const res = await request(app).get("/api/payments/me").set(bearer(me.token));
        expect(res.statusCode).toBe(200);
        expect(res.body.payments).toHaveLength(1);
        expect(res.body.payments[0]).toEqual(expect.objectContaining({ memberName: "Ravi", amount: 1000, planName: "Monthly" }));
        expect(res.body.payments[0].note).toBeUndefined();
        expect(res.body.payments[0].recordedBy).toBeUndefined();
        expect(res.body.totalAmount).toBe(1000);
    });

    test("404 when no membership is linked to the account", async () => {
        const me = await makeUser();
        const res = await request(app).get("/api/payments/me").set(bearer(me.token));
        expect(res.statusCode).toBe(404);
    });

    test("needs to be logged in", async () => {
        expect((await request(app).get("/api/payments/me")).statusCode).toBe(401);
    });
});
