// Shared test setup: a throwaway database, ready-made users and token helpers.
import { jest } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import User from "../models/User.js";
import { createAccessToken } from "../utils/tokens.js";

// Start an in-memory MongoDB for this test file and empty it after every test,
// so each test starts from nothing. Call once at the top of a test file.
export const useTestDatabase = () => {
    let mongo;
    beforeAll(async () => {
        mongo = await MongoMemoryServer.create();
        await mongoose.connect(mongo.getUri());
        // Build the unique indexes before any test, so duplicate checks (409) work from the start
        await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    });
    afterEach(async () => {
        await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
    });
    afterAll(async () => {
        await mongoose.disconnect();
        await mongo.stop();
    });
};

// A verified user saved straight to the database, and an access token for them.
// There is no route that makes admins or trainers, so tests create them this way.
export const makeUser = async ({ role = "member", email = `${role}@test.com`, name = `Test ${role}`, password = "password123" } = {}) => {
    const user = await User.create({ name, email, password, role, isVerified: true });
    return { user, password, token: createAccessToken(user._id) };
};

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

// With no SMTP_HOST, email.js prints "... Verification code for <email>: 123456" with console.warn.
// This catches those lines (and keeps them out of the test output) so a test can read the code.
export const captureCodes = () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    return {
        last: () => String(warn.mock.calls.at(-1)?.[0] ?? "").match(/(\d{6})$/)?.[1],
        count: () => warn.mock.calls.length, // how many codes were "sent"
        restore: () => warn.mockRestore(),
    };
};

// "refreshToken=<value>" from a response's Set-Cookie header, ready to send back as a Cookie header
export const refreshCookie = (res) =>
    (res.headers["set-cookie"] || []).find((c) => c.startsWith("refreshToken="))?.split(";")[0];
