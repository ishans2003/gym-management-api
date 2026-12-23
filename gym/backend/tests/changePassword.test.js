// Changing the password while logged in.
// In its own file: the failures here count toward the login rate limit, which lasts for the whole file.
import request from "supertest";
import app from "../app.js";
import { useTestDatabase, makeUser, bearer, refreshCookie } from "./helpers.js";

useTestDatabase();

const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });
const refresh = (cookie) => request(app).post("/api/auth/refresh").set("Cookie", cookie);

let session; // the access token and refresh cookie from logging in
beforeEach(async () => {
    await makeUser({ email: "sam@test.com" });
    const res = await login("sam@test.com", "password123");
    session = { token: res.body.accessToken, cookie: refreshCookie(res) };
});
const change = (body) => request(app).post("/api/auth/change-password").set(bearer(session.token)).send(body);

test("needs to be logged in", async () => {
    const res = await request(app).post("/api/auth/change-password").send({ currentPassword: "password123", newPassword: "newpassword1" });
    expect(res.statusCode).toBe(401);
});

test("a wrong current password gets 400, not 401, so the app doesn't log the person out", async () => {
    const res = await change({ currentPassword: "wrong-password", newPassword: "newpassword1" });
    expect(res.statusCode).toBe(400);
});

test("a new password under 8 characters is refused", async () => {
    const res = await change({ currentPassword: "password123", newPassword: "short" });
    expect(res.statusCode).toBe(400);
});

test("changes the password, ends every other login and keeps this one", async () => {
    const otherDevice = refreshCookie(await login("sam@test.com", "password123"));

    const res = await change({ currentPassword: "password123", newPassword: "newpassword1" });
    expect(res.statusCode).toBe(200);
    expect(res.body.accessToken).toBeDefined();

    expect((await login("sam@test.com", "password123")).statusCode).toBe(401);
    expect((await login("sam@test.com", "newpassword1")).statusCode).toBe(200);
    expect((await refresh(otherDevice)).statusCode).toBe(401);
    expect((await refresh(session.cookie)).statusCode).toBe(401);        // this device's old cookie...
    expect((await refresh(refreshCookie(res))).statusCode).toBe(200);    // ...was replaced by a new one
});
