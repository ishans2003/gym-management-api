// The Express app: middleware and routes, but no database connection and no listen().
// server.js connects to MongoDB and starts it; tests import it and call it with supertest.
// Settings must already be in process.env when this file is imported (server.js loads .env first).
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import authRoutes from "./routes/authRoutes.js";
import planRoutes from "./routes/planRoutes.js";
import memberRoutes from "./routes/memberRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();

// Behind a hosting proxy (Render, Railway, Heroku, nginx...) every request seems to come from
// the proxy's IP, so the rate limits would be shared by everyone. TRUST_PROXY=1 makes Express
// take the visitor's IP from the proxy's X-Forwarded-For header instead. Leave it unset when
// there is no proxy: anyone could then fake their IP with that header.
const proxyHops = Number(process.env.TRUST_PROXY);
if (proxyHops > 0) app.set("trust proxy", proxyHops);

// The refresh token travels in a cookie. When the frontend is on another origin (say a React app
// on localhost:5173 calling this API on localhost:8000), browsers only send that cookie if CORS
// allows credentials for that exact origin, so CLIENT_ORIGIN lists the frontend's origins.
// Without it, any origin may call the API but no browser sends it cookies from another origin.
const clientOrigins = (process.env.CLIENT_ORIGIN || "").split(",").map((o) => o.trim()).filter(Boolean);
app.use(clientOrigins.length ? cors({ origin: clientOrigins, credentials: true }) : cors());
app.use(express.json());
app.use(cookieParser()); // fills req.cookies
// Express 5 leaves req.body undefined when a request has no JSON body (none at all, or another
// content type such as text/plain), and unpacking fields from it would crash with a 500.
// With an empty object instead, routes answer "missing fields" (400).
app.use((req, res, next) => {
    req.body ??= {};
    next();
});

app.use("/api/auth", authRoutes);
app.use("/api/plans", planRoutes);
app.use("/api/members", memberRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/users", userRoutes);

app.get("/", (req, res) => {
    res.send("Welcome to the Gym Management System API");
});

app.use(errorHandler); // after every route

export default app;
