// Forgot password: an emailed code to set a new one.
// In its own file: wrong codes count toward the login rate limit, which lasts for the whole file.
import request from "supertest";
import app from "../app.js";
import User from "../models/User.js";
import { issueVerificationCode } from "../utils/verification.js";
import { useTestDatabase, makeUser, captureCodes, refreshCookie } from "./helpers.js";

useTestDatabase();

const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });
const forgot = (email) => request(app).post("/api/auth/forgot-password").send({ email });
const reset = (body) => request(app).post("/api/auth/reset-password").send({ email: "sam@test.com", newPassword: "newpassword1", ...body });
const resetCode = async () => (await User.findOne({ email: "sam@test.com" }).select("+passwordReset")).passwordReset;

let codes;
beforeEach(async () => {
    codes = captureCodes();
    await makeUser({ email: "sam@test.com" });
});
afterEach(() => codes.restore());

test("an unknown email gets the same reply, and nothing is sent", async () => {
    const known = await forgot("sam@test.com");
    const unknown = await forgot("nobody@test.com");
    expect(unknown.statusCode).toBe(200);
    expect(unknown.body.message).toBe(known.body.message);
    expect(codes.count()).toBe(1); // only the real account got a code
});

test("asking again within a minute gets the same reply, without a second code", async () => {
    await forgot("sam@test.com");
    const again = await forgot("sam@test.com");
    expect(again.statusCode).toBe(200);
    expect(codes.count()).toBe(1);
});

test("an account that hasn't verified its email gets no code", async () => {
    await User.updateOne({ email: "sam@test.com" }, { isVerified: false });
    expect((await forgot("sam@test.com")).statusCode).toBe(200);
    expect(codes.count()).toBe(0);
});

test("the right code sets the new password and ends every login", async () => {
    const before = refreshCookie(await login("sam@test.com", "password123"));
    await forgot("sam@test.com");

    const res = await reset({ code: codes.last() });
    expect(res.statusCode).toBe(200);
    expect((await login("sam@test.com", "newpassword1")).statusCode).toBe(200);
    expect((await request(app).post("/api/auth/refresh").set("Cookie", before)).statusCode).toBe(401);
    expect(await resetCode()).toBeUndefined(); // the code is used up
});

test("a code works only once", async () => {
    await forgot("sam@test.com");
    const code = codes.last();
    expect((await reset({ code })).statusCode).toBe(200);
    expect((await reset({ code, newPassword: "another-password" })).statusCode).toBe(400);
});

test("a wrong code is refused and counted as a try", async () => {
    await forgot("sam@test.com");
    const wrong = codes.last() === "000000" ? "111111" : "000000";
    expect((await reset({ code: wrong })).statusCode).toBe(400);
    expect((await resetCode()).attempts).toBe(1);
});

test("a short new password is refused without using up a try", async () => {
    await forgot("sam@test.com");
    const code = codes.last();
    expect((await reset({ code, newPassword: "short" })).statusCode).toBe(400);
    expect((await resetCode()).attempts).toBe(0);
    expect((await reset({ code })).statusCode).toBe(200);
});

test("a sign-up code can't be used to reset a password", async () => {
    const user = await User.findOne({ email: "sam@test.com" }).select("+emailVerification");
    await issueVerificationCode(user);
    const res = await reset({ code: codes.last() });
    expect(res.statusCode).toBe(400);
    expect((await login("sam@test.com", "password123")).statusCode).toBe(200); // unchanged
});
