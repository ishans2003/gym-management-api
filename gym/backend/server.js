// Loads .env, checks the required settings, connects to MongoDB, then starts the app from app.js.
// "dotenv/config" comes first: imports run in order, and app.js reads settings when it loads.
import "dotenv/config";
import app from "./app.js";
import connectDB from "./config/db.js";
import { missingSettings } from "./config/settings.js";
import User from "./models/User.js";

const PORT = process.env.PORT || 8000;

// Refuse to start without them, and say which are missing
const missing = missingSettings();
if (missing.length) {
    const [word, them] = missing.length > 1 ? ["settings", "them"] : ["setting", "it"];
    console.error(`Missing ${word}: ${missing.join(", ")}. Add ${them} to .env (or to the host's settings) and start again.`);
    process.exit(1);
}

// Connect to MongoDB first, then start accepting requests
connectDB().then(async () => {
    // Accounts made before email verification existed count as verified, so nobody is locked out
    const { modifiedCount } = await User.verifyLegacyAccounts();
    if (modifiedCount) console.log(`Marked ${modifiedCount} existing account(s) as verified`);

    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
});
