// Settings the API can't run without. server.js checks them before connecting to anything, so a
// missing one stops the start and is named, instead of the API starting and then failing on
// every sign-up and login (JWT_SECRET signs access tokens and keys the hash of emailed codes).
export const REQUIRED_SETTINGS = ["MONGODB_URI", "JWT_SECRET"];

// The settings in names that are missing or blank in env
export const missingSettings = (names = REQUIRED_SETTINGS, env = process.env) =>
    names.filter((name) => !env[name]?.trim());
