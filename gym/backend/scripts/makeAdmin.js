// Make someone an admin, from the command line on the server:
//   npm run make-admin -- someone@example.com
//   npm run make-admin -- someone@example.com --name "Their Name"
// An existing account becomes an admin. With no account yet, one is created with a random
// password that is printed once: log in with it, then change it (POST /api/auth/change-password).
// After that, admins can give roles to others with PUT /api/users/:id/role.
import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import { missingSettings } from "../config/settings.js";
import { makeAdmin } from "../utils/admins.js";
import { EMAIL_PATTERN } from "../utils/validation.js";

const args = process.argv.slice(2);
const nameAt = args.indexOf("--name");
const name = nameAt >= 0 ? args[nameAt + 1] : undefined;
const email = args.filter((arg, i) => !arg.startsWith("--") && !(nameAt >= 0 && i === nameAt + 1))[0]?.trim().toLowerCase();

if (!email || !EMAIL_PATTERN.test(email) || (nameAt >= 0 && !name)) {
    console.error('Usage: npm run make-admin -- someone@example.com [--name "Their Name"]');
    process.exit(1);
}
// Only the database is needed here
if (missingSettings(["MONGODB_URI"]).length) {
    console.error("Missing setting: MONGODB_URI. Add it to .env and try again.");
    process.exit(1);
}

await connectDB();
try {
    const result = await makeAdmin(email, name);
    if (result.created) {
        console.log(`Created the admin account ${email}.`);
        console.log(`Password: ${result.password}`);
        console.log("It is shown only now: log in with it, then change it.");
    } else {
        console.log(`${email} is now an admin.`);
    }
} catch (error) {
    console.error("Couldn't make the admin:", error.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
