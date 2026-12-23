// Sign-up with email codes, login, refresh-token rotation and logout
import crypto from "node:crypto";
import request from "supertest";
import app from "../app.js";
import User from "../models/User.js";
import Member from "../models/Member.js";
import Plan from "../models/Plan.js";
import RefreshToken from "../models/RefreshToken.js";
import { useTestDatabase, makeUser, bearer, captureCodes, refreshCookie } from "./helpers.js";

useTestDatabase();

const asha = { name: "Asha", email: "asha@test.com", password: "password123" };
const register = (body = asha) => request(app).post("/api/auth/register").send(body);
const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });
const refresh = (cookie) => request(app).post("/api/auth/refresh").set("Cookie", cookie);

describe("sign-up and email verification", () => {
    let codes;
    beforeEach(() => { codes = captureCodes(); });
    afterEach(() => codes.restore());

    test("register creates an unverified account and sends a code", async () => {
        const res = await register();
        expect(res.statusCode).toBe(201);
        expect(res.body.accessToken).toBeUndefined(); // no tokens until the email is verified
        expect(codes.last()).toMatch(/^\d{6}$/);

        const user = await User.findOne({ email: asha.email }).select("+password +emailVerification");
        expect(user.isVerified).toBe(false);
        expect(user.password).not.toBe(asha.password);                   // stored as a bcrypt hash
        expect(user.emailVerification.codeHash).not.toBe(codes.last());  // only a hash of the code
    });

    test("register refuses missing fields", async () => {
        const res = await register({ email: asha.email });
        expect(res.statusCode).toBe(400);
    });

    test("register refuses a password under 8 characters", async () => {
        const res = await register({ ...asha, password: "short" });
        expect(res.statusCode).toBe(400);
    });

    test("a verified email can't be registered again", async () => {
        await makeUser({ email: asha.email });
        const res = await register();
        expect(res.statusCode).toBe(409);
    });

    test("login is refused until the email is verified", async () => {
        await register();
        const res = await login(asha.email, asha.password);
        expect(res.statusCode).toBe(403);
        expect(res.body.needsVerification).toBe(true);
    });

    test("a wrong code is refused and counted as a try", async () => {
        await register();
        const wrong = codes.last() === "000000" ? "111111" : "000000";
        const res = await request(app).post("/api/auth/verify-email").send({ ...asha, code: wrong });
        expect(res.statusCode).toBe(400);
        const user = await User.findOne({ email: asha.email }).select("+emailVerification");
        expect(user.emailVerification.attempts).toBe(1);
    });

    test("the right code verifies, links the gym's member record and logs in", async () => {
        const plan = await Plan.create({ name: "Monthly", durationInMonths: 1, price: 1000 });
        const member = await Member.create({
            name: "Asha", phone: "9876543210", email: asha.email, plan: plan._id,
            endDate: new Date(Date.now() + 30 * 86_400_000),
        });
        await register();

        const res = await request(app).post("/api/auth/verify-email").send({ ...asha, code: codes.last() });
        expect(res.statusCode).toBe(200);
        expect(res.body.accessToken).toBeDefined();
        expect(refreshCookie(res)).toBeDefined();

        const user = await User.findOne({ email: asha.email });
        expect(user.isVerified).toBe(true);
        expect(String((await Member.findById(member._id)).user)).toBe(String(user._id));
    });

    test("asking for another code within a minute is refused", async () => {
        await register();
        const res = await request(app).post("/api/auth/resend-code").send({ email: asha.email });
        expect(res.statusCode).toBe(429);
    });

    test("resend gives the same answer for an email nobody registered", async () => {
        const res = await request(app).post("/api/auth/resend-code").send({ email: "nobody@test.com" });
        expect(res.statusCode).toBe(200);
    });
});

describe("login", () => {
    test("a wrong password and an unknown email get the same answer", async () => {
        await makeUser({ email: "sam@test.com" });
        const wrongPassword = await login("sam@test.com", "wrong-password");
        const unknownEmail = await login("nobody@test.com", "password123");
        expect(wrongPassword.statusCode).toBe(401);
        expect(unknownEmail.statusCode).toBe(401);
        expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
    });

    test("login returns an access token and an httpOnly refresh cookie", async () => {
        await makeUser({ email: "sam@test.com" });
        const res = await login("sam@test.com", "password123");
        expect(res.statusCode).toBe(200);
        expect(res.body.user).toEqual(expect.objectContaining({ email: "sam@test.com", role: "member" }));
        expect(res.body.user.password).toBeUndefined();
        expect(res.headers["set-cookie"][0]).toMatch(/HttpOnly/);

        const me = await request(app).get("/api/auth/me").set(bearer(res.body.accessToken));
        expect(me.statusCode).toBe(200);
        expect(me.body.user.email).toBe("sam@test.com");
    });
});

describe("refresh tokens", () => {
    let first; // the refresh cookie from logging in
    beforeEach(async () => {
        await makeUser({ email: "sam@test.com" });
        first = refreshCookie(await login("sam@test.com", "password123"));
    });

    test("refresh swaps the cookie for a new one that also works", async () => {
        const res = await refresh(first);
        expect(res.statusCode).toBe(200);
        expect(res.body.accessToken).toBeDefined();
        const second = refreshCookie(res);
        expect(second).not.toBe(first);
        expect((await refresh(second)).statusCode).toBe(200);
    });

    test("only a hash of each refresh token is stored", async () => {
        const token = first.split("=")[1];
        const stored = await RefreshToken.find();
        expect(stored).toHaveLength(1);
        expect(stored[0].tokenHash).toBe(crypto.createHash("sha256").update(token).digest("hex"));
        expect(await RefreshToken.exists({ tokenHash: token })).toBeNull();
    });

    test("refresh without a cookie gets 401", async () => {
        const res = await request(app).post("/api/auth/refresh");
        expect(res.statusCode).toBe(401);
    });

    test("two refreshes at the same moment both succeed (10-second grace period)", async () => {
        const [a, b] = await Promise.all([refresh(first), refresh(first)]);
        expect(a.statusCode).toBe(200);
        expect(b.statusCode).toBe(200);
    });

    test("reusing a swapped token after the grace period ends the whole login", async () => {
        const second = refreshCookie(await refresh(first));
        // Pretend the first token was swapped a minute ago, past the 10-second grace period
        await RefreshToken.updateMany({ usedAt: { $ne: null } }, { usedAt: new Date(Date.now() - 60_000) });

        const reuse = await refresh(first);
        expect(reuse.statusCode).toBe(401);
        expect(reuse.body.message).toMatch(/session has ended/);
        // The newer token from the same login stops working too
        expect((await refresh(second)).statusCode).toBe(401);
    });

    test("logout ends that login", async () => {
        const res = await request(app).post("/api/auth/logout").set("Cookie", first);
        expect(res.statusCode).toBe(200);
        expect((await refresh(first)).statusCode).toBe(401);
    });

    test("logout-all ends every login of the user", async () => {
        const other = await login("sam@test.com", "password123");
        const res = await request(app).post("/api/auth/logout-all").set(bearer(other.body.accessToken));
        expect(res.statusCode).toBe(200);
        expect((await refresh(first)).statusCode).toBe(401);
        expect((await refresh(refreshCookie(other))).statusCode).toBe(401);
    });
});
