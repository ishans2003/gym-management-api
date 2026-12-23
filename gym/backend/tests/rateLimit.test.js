// The login rate limit. In its own file because the limiter's count lasts for the whole file.
import request from "supertest";
import app from "../app.js";
import { useTestDatabase, makeUser } from "./helpers.js";

useTestDatabase();

test("after 10 wrong passwords in 15 minutes, login is blocked even with the right one", async () => {
    await makeUser({ email: "sam@test.com" });
    for (let i = 0; i < 10; i++) {
        const res = await request(app).post("/api/auth/login").send({ email: "sam@test.com", password: "wrong-password" });
        expect(res.statusCode).toBe(401);
    }
    const blocked = await request(app).post("/api/auth/login").send({ email: "sam@test.com", password: "password123" });
    expect(blocked.statusCode).toBe(429);
});
