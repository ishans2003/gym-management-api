// Runs before every test file (see "setupFiles" in package.json).
// Tests never load .env (only server.js does), so they use these settings and nothing real:
// no real database (each file starts its own, see helpers.js) and no real emails.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret";
process.env.ACCESS_TOKEN_EXPIRES_IN = "15m";
process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS = "7";
delete process.env.SMTP_HOST;        // email.js then prints the code instead of sending it
delete process.env.CLIENT_ORIGIN;
delete process.env.TRUST_PROXY;
delete process.env.COOKIE_SAME_SITE;
