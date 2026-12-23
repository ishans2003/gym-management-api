// Accounts and roles: listing users, changing roles, and making the first admin
import request from "supertest";
import app from "../app.js";
import User from "../models/User.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import { makeAdmin } from "../utils/admins.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

let admin;
beforeEach(async () => {
    admin = await makeUser({ role: "admin" });
});
const asAdmin = () => bearer(admin.token);
const setRole = (id, role) => request(app).put(`/api/users/${id}/role`).set(asAdmin()).send({ role });

describe("listing users", () => {
    test("?role=trainer lists only trainers, without passwords", async () => {
        await makeUser({ role: "trainer", name: "Tara" });
        await makeUser({ role: "member" });
        const res = await request(app).get("/api/users?role=trainer").set(asAdmin());
        expect(res.statusCode).toBe(200);
        expect(res.body.users.map((u) => u.name)).toEqual(["Tara"]);
        expect(res.body.users[0]).toEqual(expect.objectContaining({ email: "trainer@test.com", role: "trainer" }));
        expect(res.body.users[0].password).toBeUndefined();
    });

    test("search matches name or email", async () => {
        await makeUser({ role: "trainer", name: "Tara" });
        const res = await request(app).get("/api/users?search=tar").set(asAdmin());
        expect(res.body.users.map((u) => u.name)).toEqual(["Tara"]);
    });

    test("an unknown role filter is refused", async () => {
        const res = await request(app).get("/api/users?role=owner").set(asAdmin());
        expect(res.statusCode).toBe(400);
    });

    test("only admins can list users", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const res = await request(app).get("/api/users").set(bearer(trainer.token));
        expect(res.statusCode).toBe(403);
    });
});

describe("changing roles", () => {
    test("a new trainer can use trainer routes straight away and be assigned to members", async () => {
        const person = await makeUser({ email: "tara@test.com" });
        const res = await setRole(person.user._id, "trainer");
        expect(res.statusCode).toBe(200);
        expect(res.body.user.role).toBe("trainer");

        // Their existing token now reaches a trainer route
        expect((await request(app).get("/api/members").set(bearer(person.token))).statusCode).toBe(200);
        // And an admin can assign them to a member
        const plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await request(app).post("/api/members").set(asAdmin()).send({
            name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id, trainer: person.user._id,
        });
        expect(member.statusCode).toBe(201);
    });

    test("an invalid role is refused", async () => {
        const person = await makeUser();
        expect((await setRole(person.user._id, "owner")).statusCode).toBe(400);
    });

    test("an account that hasn't verified its email can't be given a role", async () => {
        const person = await makeUser();
        await User.updateOne({ _id: person.user._id }, { isVerified: false });
        expect((await setRole(person.user._id, "admin")).statusCode).toBe(400);
    });

    test("the last admin can't stop being an admin", async () => {
        expect((await setRole(admin.user._id, "member")).statusCode).toBe(400);
        await makeUser({ role: "admin", email: "admin2@test.com" });
        expect((await setRole(admin.user._id, "member")).statusCode).toBe(200);
    });

    test("a former trainer's members lose their trainer", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await Member.create({
            name: "Ravi", phone: "9876543210", email: "ravi@test.com", plan: plan._id,
            endDate: new Date(Date.now() + 30 * 86_400_000), trainer: trainer.user._id,
        });
        const res = await setRole(trainer.user._id, "member");
        expect(res.body.message).toMatch(/1 member/);
        expect((await Member.findById(member._id)).trainer).toBeUndefined();
    });
});

describe("makeAdmin (npm run make-admin)", () => {
    test("makes an existing account an admin", async () => {
        const person = await makeUser({ email: "boss@test.com" });
        expect(await makeAdmin("boss@test.com")).toEqual({ created: false });
        expect((await User.findById(person.user._id)).role).toBe("admin");
    });

    test("counts an unverified account it promotes as verified", async () => {
        const person = await makeUser({ email: "boss@test.com" });
        await User.updateOne({ _id: person.user._id }, { isVerified: false });
        await makeAdmin("boss@test.com");
        expect((await User.findById(person.user._id)).isVerified).toBe(true);
    });

    test("creates a new admin with a random password that works", async () => {
        const { created, password } = await makeAdmin("boss@test.com", "Boss");
        expect(created).toBe(true);
        expect(password).toHaveLength(16);
        const res = await request(app).post("/api/auth/login").send({ email: "boss@test.com", password });
        expect(res.statusCode).toBe(200);
        expect(res.body.user).toEqual(expect.objectContaining({ name: "Boss", role: "admin" }));
    });
});
