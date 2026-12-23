// protect and authorize: who gets through to which routes
import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../app.js";
import User from "../models/User.js";
import { useTestDatabase, makeUser, bearer } from "./helpers.js";

useTestDatabase();

describe("protect", () => {
    test("blocks request without token", async () => {
        const res = await request(app).get("/api/members");
        expect(res.statusCode).toBe(401);
    });

    test("blocks a token signed with another secret", async () => {
        const { user } = await makeUser({ role: "admin" });
        const forged = jwt.sign({ id: user._id }, "not-the-secret");
        const res = await request(app).get("/api/members").set(bearer(forged));
        expect(res.statusCode).toBe(401);
        expect(res.body.message).toMatch(/invalid token/);
    });

    test("tells the app when a token has expired, so it can refresh", async () => {
        const { user } = await makeUser({ role: "admin" });
        const expired = jwt.sign({ id: user._id, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
        const res = await request(app).get("/api/members").set(bearer(expired));
        expect(res.statusCode).toBe(401);
        expect(res.body.code).toBe("TOKEN_EXPIRED");
    });

    test("blocks a valid token whose user was deleted", async () => {
        const { user, token } = await makeUser({ role: "admin" });
        await User.deleteOne({ _id: user._id });
        const res = await request(app).get("/api/members").set(bearer(token));
        expect(res.statusCode).toBe(401);
    });

    test("blocks an account whose email isn't verified", async () => {
        const { user, token } = await makeUser();
        await User.updateOne({ _id: user._id }, { isVerified: false });
        const res = await request(app).get("/api/auth/me").set(bearer(token));
        expect(res.statusCode).toBe(403);
    });
});

describe("authorize", () => {
    test("members can't list members", async () => {
        const { token } = await makeUser({ role: "member" });
        const res = await request(app).get("/api/members").set(bearer(token));
        expect(res.statusCode).toBe(403);
    });

    test("trainers can list members but not add them", async () => {
        const { token } = await makeUser({ role: "trainer" });
        const list = await request(app).get("/api/members").set(bearer(token));
        expect(list.statusCode).toBe(200);
        const create = await request(app).post("/api/members").set(bearer(token)).send({});
        expect(create.statusCode).toBe(403);
    });

    test("only admins see payments", async () => {
        const trainer = await makeUser({ role: "trainer" });
        const admin = await makeUser({ role: "admin" });
        expect((await request(app).get("/api/payments").set(bearer(trainer.token))).statusCode).toBe(403);
        expect((await request(app).get("/api/payments").set(bearer(admin.token))).statusCode).toBe(200);
    });

    test("any logged-in user can read plans", async () => {
        const { token } = await makeUser();
        const res = await request(app).get("/api/plans").set(bearer(token));
        expect(res.statusCode).toBe(200);
        expect(res.body.plans).toEqual([]);
    });
});

describe("errors", () => {
    test("a body that isn't valid JSON gets a JSON 400, not an HTML page", async () => {
        const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad json");
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toMatch(/not valid JSON/);
    });
});
