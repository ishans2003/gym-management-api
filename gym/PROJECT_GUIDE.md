# Gym Management System backend: project guide and interview prep

This guide explains every file in the project: why it exists, how it works, and which functions and tools it uses. The last part has interview questions with answers you can practise.

**Contents**

1. [The project in short](#1-the-project-in-short)
2. [Tools and packages](#2-tools-and-packages)
3. [Folder map and how a request moves through the code](#3-folder-map-and-how-a-request-moves-through-the-code)
4. [Every file explained](#4-every-file-explained)
5. [Main flows, step by step](#5-main-flows-step-by-step)
6. [Interview questions and answers](#6-interview-questions-and-answers)

---

## 1. The project in short

This is a **REST API** (the backend) for running a gym. There is no frontend yet. Any web or mobile app can call it and get JSON back.

What it does:

- **Accounts:** people sign up with their email, confirm it with a 6-digit code, log in and stay logged in. They can change their password, reset a forgotten one, and log out on one device or all of them.
- **Admins** manage plans (for example "3 months, ₹3000"), members, renewals, payments and staff roles.
- **Trainers** see the member list and the members whose membership ends soon.
- **Members** see their own membership and their own payments.

It is built with **Node.js**, **Express 5** and **MongoDB** (through **Mongoose**). The code uses ES modules (`import` / `export`). There are **116 automated tests**.

### Roles

| Role | What it can do |
|---|---|
| `member` (every new sign-up) | Read plans, see their own membership and payments, manage their own password and logins |
| `trainer` | Everything a member can, plus list members, open a member's profile and see who expires soon |
| `admin` | Everything: plans, members, renewals, payments, user list and roles |

### Two words that are easy to mix up

- A **user** is a login account (collection `users`). Everyone who logs in is a user.
- A **member** is the gym's record of a customer: phone, plan, start and end date (collection `members`).

An admin can add a member who has no account yet, for example someone who walks in. When that person later signs up with the same email and verifies it, the account and the member record are **linked** (the `user` field on the member). After that, the member can see their own membership and payments.

---

## 2. Tools and packages

### Packages the app needs to run (`dependencies`)

| Package | What it is | What this project uses it for |
|---|---|---|
| `express` 5 | Web framework for Node.js | Routes, middleware, JSON responses. Express 5 also sends errors from `async` functions to the error handler by itself. |
| `mongoose` 9 | Object modelling library for MongoDB | Schemas with validation rules, hooks, indexes, `populate` for references |
| `bcryptjs` | Password hashing | Hashes passwords with a salt before saving, compares them at login |
| `jsonwebtoken` | JSON Web Tokens (JWT) | Signs the 15-minute access token and checks it on every protected request |
| `cookie-parser` | Reads cookies | Fills `req.cookies` so the refresh token cookie can be read |
| `cors` | Cross-Origin Resource Sharing headers | Lets a frontend on another address call the API and send cookies |
| `express-rate-limit` | Limits requests per IP address | Slows down password guessing and stops the server being used to send lots of emails |
| `nodemailer` | Sends email over SMTP | Sends the sign-up and password reset codes |
| `dotenv` | Loads a `.env` file into `process.env` | Keeps secrets (database address, JWT secret, email password) out of the code |

### Built into Node.js (nothing to install)

| Module | Used for |
|---|---|
| `node:crypto` | Random tokens and codes (`randomBytes`, `randomInt`, `randomUUID`), hashes (`createHash` for SHA-256, `createHmac`), and `timingSafeEqual` to compare hashes safely |
| `node:dns` | `dns.setServers()` so the MongoDB Atlas address lookup uses public DNS servers |

### Tools for development only (`devDependencies`)

| Tool | Used for |
|---|---|
| `jest` | Test runner: `describe`, `test`, `expect`, spies |
| `supertest` | Sends real HTTP requests to the app inside tests, without starting a server |
| `mongodb-memory-server` | Starts a throwaway MongoDB in memory for each test file |
| `nodemon` | Restarts the server whenever a file changes (`npm run dev`) |

### npm scripts (from `package.json`)

| Command | What it runs | When to use it |
|---|---|---|
| `npm start` | `node server.js` | On the live server |
| `npm run dev` | `nodemon server.js` | While coding |
| `npm test` | `node --experimental-vm-modules node_modules/jest/bin/jest.js` | Run all 116 tests |
| `npm run make-admin -- someone@example.com --name "Name"` | `node scripts/makeAdmin.js` | Create the first admin |

### Node.js version

The project runs on **Node.js 26**, the newest long-term support (LTS) version. `package.json` says so in its `engines` field (`"node": "26.x"`). Hosting services such as Render, Railway and Heroku read that field and install the newest Node 26 release. It is written as `26.x` and not `>=26`, so a host never jumps to Node 27 on its own: it gets Node 26's security fixes and nothing that could break the app. On a computer with a different Node version, `npm install` prints an "EBADENGINE" warning, but still works.

---

## 3. Folder map and how a request moves through the code

```
gym/
├── PROJECT_GUIDE.md          this guide
├── ALL_CODE.md               every code file in one document
├── backend-explained.html    visual explainer page with flowcharts
└── backend/
    ├── server.js             starts everything: loads and checks settings, connects to the database, listens
    ├── app.js                builds the Express app: middleware and routes
    ├── package.json          packages, scripts, Node version and Jest settings
    ├── package-lock.json     exact versions of every installed package (made by npm)
    ├── .env                  secret settings (never shared or put in git)
    ├── .gitignore            files git must ignore
    ├── config/
    │   ├── db.js             connects to MongoDB
    │   └── settings.js       lists the settings the app can't start without
    ├── models/               the shape and rules of the data (5 collections)
    ├── routes/               URL → checks → controller function
    ├── controllers/          what each endpoint actually does
    ├── middleware/           checks that run before controllers
    ├── utils/                shared helpers: tokens, codes, email, dates, validation
    ├── scripts/
    │   └── makeAdmin.js      command-line tool to create the first admin
    └── tests/                116 automated tests
```

**The pattern** is Model–Route–Controller. It is like MVC without the "view", because the API answers with JSON instead of pages:

- **Models** describe the data and its rules.
- **Routes** say which URL runs which functions, and in which order.
- **Controllers** hold the logic for each endpoint.
- **Middleware** runs checks that many routes share (login, roles, rate limits).
- **Utils** are small helpers used by several files.

### One request, start to finish

Example: an admin adds a member with `POST /api/members`.

```
Request with "Authorization: Bearer <access token>"
   │
   ▼
app.js       cors → express.json → cookieParser → req.body ??= {}
   │
   ▼
URL starts with /api/members → routes/memberRoutes.js
   │
   ▼
[rate limiter]   only on the login, sign-up and password routes
   │
   ▼
protect          no token or a bad one → 401 · email not verified → 403
                 otherwise loads the user into req.user
   │
   ▼
authorize("admin")   role not allowed → 403
   │
   ▼
createMember     checks the input → reads/writes MongoDB through the models
   │
   ▼
JSON response    201 created, or 400 / 404 / 409 with a message

Any error nobody handled → errorHandler → JSON 400, 413 or 500
```

---

## 4. Every file explained

Each file has three parts:

- **Why:** the reason it was created.
- **How it works:** what it does, step by step.
- **Uses:** the functions, methods and tools it relies on.

### 4.1 Files in the backend folder

#### `server.js`

**Why:** This is the entry point that starts the real server. It is separate from `app.js`, so tests can use the app without connecting to a database or opening a port.

**How it works:**
1. `import "dotenv/config"` is the **first** line. It loads `.env` into `process.env`. It must come first because ES module imports run in order, and `app.js` reads settings (`TRUST_PROXY`, `CLIENT_ORIGIN`) as soon as it loads.
2. **Startup check:** it calls `missingSettings()` from `config/settings.js`. If `MONGODB_URI` or `JWT_SECRET` is missing or blank, it prints which one, for example `Missing setting: JWT_SECRET. Add it to .env (or to the host's settings) and start again.`, and stops with `process.exit(1)` before connecting to anything. The message says "setting" or "settings" depending on how many are missing. Without this check the server would start, then fail on every sign-up and login.
3. It calls `connectDB()` and waits for MongoDB.
4. It calls `User.verifyLegacyAccounts()`. Accounts made before email verification existed have no `isVerified` field, so they are marked verified and nobody is locked out.
5. It calls `app.listen(PORT)`. The port comes from `PORT`, or 8000 by default.

**Uses:** `dotenv/config`, `missingSettings` from `config/settings.js`, `process.exit`, `connectDB` from `config/db.js`, a `User` static method, `app.listen`, `.then()` on a promise.

#### `app.js`

**Why:** It builds the Express app (middleware, routes and the error handler) and exports it. It doesn't connect to the database or start listening, so the tests can import it and send requests to it with supertest.

**How it works:**
1. **Trust proxy:** if `TRUST_PROXY` is a number above 0, it calls `app.set("trust proxy", n)`. Hosting services put a proxy in front of the app. Without this, every visitor would seem to have the proxy's IP address and would share one rate limit.
2. **CORS:** `CLIENT_ORIGIN` holds a comma-separated list of frontend addresses. If it is set, `cors({ origin: list, credentials: true })` allows those addresses to send cookies. If not, `cors()` lets any address call the API, but without cookies.
3. `express.json()` turns JSON request bodies into `req.body`. The default size limit is 100 kB.
4. `cookieParser()` fills `req.cookies`.
5. `req.body ??= {}`: Express 5 leaves `req.body` undefined when a request has no JSON body. Code like `const { email } = req.body` would then crash with a 500. With an empty object, the route answers with a clear 400 "missing fields".
6. It mounts the five routers: `/api/auth`, `/api/plans`, `/api/members`, `/api/payments` and `/api/users`.
7. `GET /` answers "Welcome to the Gym Management System API". It can be used as a health check.
8. `app.use(errorHandler)` comes **last**, after every route.

**Uses:** `express()`, `app.use`, `app.set`, `cors`, `cookie-parser`, `express.json`, the `??=` operator.

#### `package.json`

**Why:** It describes the project to npm: its name, packages, scripts and settings.

**How it works:**
- `"type": "module"` makes every `.js` file an ES module, so the code uses `import` and `export` instead of `require`.
- `"engines": { "node": "26.x" }`: the Node.js version the project needs, so the live server runs the same major version as the tests (see "Node.js version" in section 2).
- `scripts`: the four commands listed in section 2.
- `jest` settings:
  - `testEnvironment: "node"`: run tests in Node, not a fake browser.
  - `transform: {}`: no Babel. Jest runs the real ES modules (which needs `--experimental-vm-modules`).
  - `setupFiles: ["<rootDir>/tests/env.js"]`: test settings that load before every test file.
  - `testTimeout: 30000`: 30 seconds, because starting the in-memory MongoDB can take a few seconds.
- `dependencies` are needed to run the app; `devDependencies` only for development and tests.

#### `package-lock.json`

**Why:** It records the exact version of every installed package, including the packages they depend on. That way `npm ci` installs exactly the same code on every machine. npm writes this file, so you never edit it by hand.

#### `.env`

**Why:** It holds settings and secrets that must not be in the code. The code reads them through `process.env.NAME`. The file must never be shared or put in git.

| Setting | What it is for |
|---|---|
| `MONGODB_URI` (required) | Address of the database, including its username and password |
| `JWT_SECRET` (required) | Secret key that signs access tokens and protects the emailed codes |
| `ACCESS_TOKEN_EXPIRES_IN` | Access token lifetime (default `15m`) |
| `REFRESH_TOKEN_EXPIRES_IN_DAYS` | Refresh token lifetime in days (default 7) |
| `CLIENT_ORIGIN` | Frontend addresses allowed to send cookies |
| `COOKIE_SAME_SITE` | `strict` (default), `lax` or `none` for the refresh cookie |
| `TRUST_PROXY` | Number of proxies in front of the app (use `1` on most hosts) |
| `TZ` | Time zone. Node reads it itself, and membership dates use it. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Email provider settings |
| `PORT` (optional) | Port to listen on (default 8000) |
| `NODE_ENV` | Set it to `production` on the live server |

The server refuses to start if either **required** setting is missing (see `config/settings.js`). The others have defaults, or are only needed on the live server.

`MONGODB_USERNAME` and `MONGODB_PASSWORD` are also in the file, but the code doesn't read them, because the username and password are already inside `MONGODB_URI`.

#### `.gitignore`

**Why:** It tells git which files to leave out: `node_modules/` (installed packages, which npm can rebuild), `.env`, any file ending in `.env`, and `altas-credentials.env`. This keeps secrets out of any repository.

### 4.2 `config/`

#### `config/db.js`

**Why:** One place that connects to MongoDB, used by `server.js` and by the make-admin script.

**How it works:**
1. `dns.setServers(["1.1.1.1", "8.8.8.8"])`. A `mongodb+srv://` address needs a special DNS lookup (an SRV record). Some home routers drop those lookups, so the app asks public DNS servers (Cloudflare and Google) instead.
2. `mongoose.connect(process.env.MONGODB_URI)`.
3. If the connection fails, it logs the error and calls `process.exit(1)`. The app is useless without a database, and hosting services restart an app that exits.

It also calls `dotenv.config()` again. That does no harm: dotenv never overwrites settings that are already loaded.

**Uses:** `mongoose.connect`, `node:dns`, `process.exit`.

#### `config/settings.js`

**Why:** It lists the settings the API can't run without, so a missing one stops the start straight away, with its name, instead of letting the server run and fail on every request that needs it. `JWT_SECRET` signs access tokens and is the key for hashing the emailed codes, so without it no one could sign up or log in.

**How it works:**
- `REQUIRED_SETTINGS` is the list `["MONGODB_URI", "JWT_SECRET"]`.
- `missingSettings(names, env)` returns the names that are missing or blank. A value of only spaces counts as missing, because of `?.trim()`. Both arguments have defaults (`REQUIRED_SETTINGS` and `process.env`), so `server.js` calls it with none. The make-admin script passes `["MONGODB_URI"]` because it needs only the database, and the tests pass their own `env` object.

It doesn't print anything or stop the program itself. It only returns the list, which keeps it easy to unit test. `server.js` and the make-admin script decide what to print and when to exit.

**Uses:** `Array.filter`, optional chaining (`?.`), `String.trim`, default parameters.

### 4.3 `models/` (the data)

A **schema** describes the fields of a document and their rules. A **model** is built from a schema and is what you use to query and save documents (`User.findOne(...)`, `Member.create(...)`). Mongoose checks the rules every time a document is saved or created.

#### `models/User.js`

**Why:** It stores every login account: members, trainers and admins.

**Fields:**

| Field | Rules |
|---|---|
| `name` | required, trimmed |
| `email` | required, unique, trimmed, lowercase, must match `EMAIL_PATTERN` |
| `password` | required, at least 8 characters, `select: false` (left out of query results unless asked for) |
| `role` | `member`, `trainer` or `admin`; default `member` |
| `isVerified` | `false` until the emailed code is entered |
| `emailVerification` | pending sign-up code; `select: false` |
| `passwordReset` | pending forgot-password code; `select: false` |
| `createdAt`, `updatedAt` | added by `timestamps: true` |

Both code fields use a small shared **sub-schema**, `codeSchema`, with the fields `codeHash`, `expiresAt`, `attempts`, `sentAt`, `sendCount` and `windowStart`. It is set with `_id: false`, so the sub-document gets no ID of its own. The two codes are kept in separate fields so that a sign-up code can never be used to reset a password.

**Hooks and methods:**
- `pre("save")` hook: if the password has changed, it hashes it with `bcrypt.genSalt(10)` and `bcrypt.hash()`. Every place that sets a password (sign-up, change, reset, make-admin) gets hashing for free, and a plain password is never stored.
- `matchPassword(entered)` (an **instance method**, used on one user): `bcrypt.compare()` against the stored hash.
- `verifyLegacyAccounts()` (a **static**, used on the whole model): `updateMany` sets `isVerified: true` where the field doesn't exist.

**Uses:** `mongoose.Schema`, a nested schema, `select: false`, `pre` hook, `methods`, `statics`, `bcryptjs`.

#### `models/Member.js`

**Why:** It stores the gym's record of each customer and their membership. It is kept apart from the login account (see section 1).

**Fields:**

| Field | Rules |
|---|---|
| `name` | required |
| `phone` | required, unique, must be a 10-digit Indian mobile number (`/^[6-9]\d{9}$/`) |
| `email` | required, unique, lowercase |
| `plan` | ID of a Plan (`ref: "Plan"`), required |
| `startDate` | defaults to now |
| `endDate` | required |
| `status` | `active`, `inactive` or `expired`; default `active` |
| `user` | ID of the linked login account; `unique` and `sparse` |
| `trainer` | ID of a user whose role is trainer |

**Indexes and logic:**
- `user` is **unique and sparse**. Many members can have no account at all, but one account can be linked to only one member. "Sparse" means documents without the field are left out of the index, so they don't clash with each other. (A `null` value *is* indexed, which is why links are removed with `$unset` and never set to `null`.)
- A **compound index** `{ status: 1, endDate: 1 }` makes the "mark expired" update and the status filter fast.
- `pre("validate")` hook: unless an admin set `inactive`, status becomes `expired` if `endDate` has passed, otherwise `active`.
- `expireLapsed()` static: `updateMany` marks every active member whose end date has passed as expired. The hook only runs when a member is saved, so this runs before member lists are read.

**Uses:** `ref`, `unique`, `sparse`, `schema.index()`, `pre("validate")`, `statics`, `updateMany`.

#### `models/Plan.js`

**Why:** It stores the membership plans the gym sells.

**Fields:**
- `name`: unique, so there are no two plans with the same name.
- `durationInMonths`: at least 1, and a whole number (checked with a custom validator, `Number.isInteger`).
- `price`: at least 0, so free plans are allowed.

#### `models/Payment.js`

**Why:** It stores every payment a member makes.

**Fields:**
- `member` (ref Member) and `memberName`; `plan` (ref Plan) and `planName`.
- `amount`: at least 0.01.
- `paymentDate`: defaults to now.
- `paymentMethod`: `cash`, `card` or `online`.
- `recordedBy`: the admin who entered it (required).
- `updatedBy`: the admin who last corrected it, if anyone.
- `note`, plus timestamps.

**Why the names are copied:** a payment is a financial record and must stay readable for ever. If the member is deleted or the plan renamed, the payment still shows who paid and for what. Saving a copy like this is called **denormalization** (or keeping a snapshot).

#### `models/RefreshToken.js`

**Why:** It stores one document per refresh token handed out, so tokens can be checked, rotated and cancelled (see `utils/tokens.js`).

**Fields:**
- `user` (indexed).
- `tokenHash`: unique. Only a SHA-256 hash of the token is stored, never the token itself.
- `family` (indexed): every token from one login shares a family, so that whole login can be ended at once.
- `expiresAt`.
- `usedAt`: when the token was swapped for a new one; `null` until then.

**TTL index:** `{ expiresAt: 1 }` with `expireAfterSeconds: 0`. MongoDB deletes each token by itself once `expiresAt` has passed. Its background job runs about once a minute.

### 4.4 `routes/` (which URL runs what)

A router lists, for each method and URL, the functions to run in order: rate limiter, then `protect`, then `authorize`, then the controller. **Order matters:** `/me` and `/expiring-soon` come **before** `/:id`, otherwise Express would treat the word "me" as an ID.

The five files are `authRoutes.js`, `planRoutes.js`, `memberRoutes.js`, `paymentRoutes.js` and `userRoutes.js`. Two small tricks:

- `paymentRoutes.js` keeps the admin checks in an array, `const adminOnly = [protect, authorize("admin")]`, and Express accepts an array of middleware.
- `userRoutes.js` uses `router.use(protect, authorize("admin"))`, which applies both checks to every route in the file.

**All 32 endpoints**

| Method and path | Rate limit | Who can call it | Controller function |
|---|---|---|---|
| **/api/auth** | | | |
| POST `/register` | email | anyone | `registerUser` |
| POST `/verify-email` | password | anyone | `verifyEmail` |
| POST `/resend-code` | email | anyone | `resendVerificationCode` |
| POST `/login` | password | anyone | `loginUser` |
| POST `/refresh` | none | holder of the refresh cookie | `refreshTokens` |
| POST `/logout` | none | holder of the refresh cookie | `logoutUser` |
| POST `/logout-all` | none | logged in | `logoutAllDevices` |
| GET `/me` | none | logged in | `getMe` |
| POST `/change-password` | password | logged in | `changePassword` |
| POST `/forgot-password` | email | anyone | `forgotPassword` |
| POST `/reset-password` | password | anyone | `resetPassword` |
| **/api/plans** | | | |
| GET `/` | | logged in | `getPlans` |
| POST `/` | | admin | `createPlan` |
| PUT `/:id` | | admin | `updatePlan` |
| DELETE `/:id` | | admin | `deletePlan` |
| **/api/members** | | | |
| GET `/` | | admin, trainer | `getMembers` |
| GET `/me` | | logged in | `getMyMembership` |
| GET `/expiring-soon` | | admin, trainer | `getExpiringSoonMembers` |
| GET `/:id` | | admin, trainer | `getMemberById` |
| POST `/` | | admin | `createMember` |
| PUT `/:id` | | admin | `updateMember` |
| PUT `/:id/renew` | | admin | `renewMember` |
| DELETE `/:id` | | admin | `deleteMember` |
| **/api/payments** | | | |
| GET `/me` | | logged in | `getMyPayments` |
| POST `/` | | admin | `createPayment` |
| GET `/` | | admin | `getPayments` |
| GET `/member/:memberId` | | admin | `getMemberPayments` |
| GET `/:id` | | admin | `getPaymentById` |
| PUT `/:id` | | admin | `updatePayment` |
| DELETE `/:id` | | admin | `deletePayment` |
| **/api/users** | | | |
| GET `/` | | admin | `getUsers` |
| PUT `/:id/role` | | admin | `updateUserRole` |

### 4.5 `controllers/` (what each endpoint does)

Every controller follows the same steps:
1. Read the input from `req.body`, `req.params` or `req.query`.
2. Check it, and answer 400 if it's wrong.
3. Find the documents it needs, and answer 404 if one is missing.
4. Change or save them.
5. Send JSON back.

Each controller wraps this in `try/catch` and turns known database errors into clear answers:

| Error | Meaning | Answer |
|---|---|---|
| `error.code === 11000` | duplicate value in a unique field | 409 |
| `ValidationError` | a schema rule failed | 400, with every message joined together |
| `CastError` | a value of the wrong type, such as a malformed ID | 400 |
| anything else | unexpected | logged with `console.error`, then 500 |

**Status codes used:** 200 OK · 201 created · 400 bad input · 401 not logged in · 403 not allowed · 404 not found · 409 duplicate · 413 body too large · 429 too many requests · 500 server error · 502 email could not be sent.

#### `controllers/authController.js`

**Why:** It handles everything to do with accounts and logging in.

**Helpers inside the file:**
- `refreshCookieOptions()`: the cookie settings.
  - `httpOnly`: the frontend's JavaScript can't read the cookie.
  - `secure`: HTTPS only. It is on in production and whenever `sameSite` is `none`.
  - `sameSite`: from `COOKIE_SAME_SITE`, default `strict`.
  - `path: "/api/auth"`: the browser sends the cookie only to the auth routes.
- `setRefreshCookie` / `clearRefreshCookie`: set and clear the cookie with the same options. A cookie set with one set of options can't be cleared with another.
- `readRefreshToken(req)`: accepts the cookie only if it is text of at most 200 characters. cookie-parser turns a cookie that starts with `j:` into an object, and this stops objects or huge values from reaching the database.
- `userResponse(user)`: only `id`, `name`, `email` and `role` are sent back, never the password hash.
- `newPasswordProblem(pw)`: the new password must be text and at least 8 characters.

**Endpoint functions:**

| Function | What it does |
|---|---|
| `registerUser` | Checks the fields. A **verified** email that is already registered gets 409. An unverified account with that email is reused: its name and password are replaced and a new code is sent, so nobody can block an email by signing up with it first. Calls `issueVerificationCode` (which saves the user and emails the code), then answers 201. |
| `verifyEmail` | Needs the email, password **and** code. Checks the password, then the code; a wrong code is saved as a used try. On success it sets `isVerified`, deletes the code, links a member record with the same email, issues tokens, sets the cookie and returns the access token. |
| `resendVerificationCode` | Sends a new code. The reply is the **same** whether or not the account exists. |
| `loginUser` | Checks that the email and password are text, loads the user with `.select("+password")` and compares. A wrong password and an unknown email get the **same** 401 message. An unverified account gets 403 with `needsVerification: true`. On success: tokens and cookie. |
| `refreshTokens` | Reads the cookie and calls `rotateRefreshToken`. On success it sets a new cookie and returns a new access token. On failure it clears the cookie and answers 401. |
| `logoutUser` | Cancels this login's refresh tokens and clears the cookie. It always answers 200. |
| `logoutAllDevices` | Cancels every refresh token of the user. |
| `getMe` | Returns the logged-in user (already loaded by `protect`). |
| `changePassword` | Checks the current password. A wrong one gets **400, not 401**, because the app logs people out on any 401. On success it saves the new password, ends every login, and gives this device new tokens. |
| `forgotPassword` | Emails a reset code. The reply is always the same, even when the code was refused for being asked too soon, so nobody can use it to find out who has an account. Unverified accounts get nothing (signing up again replaces their password anyway). |
| `resetPassword` | Checks the code format and the new password first, then the code. On success it sets the password, deletes the code and ends every login, so the person logs in again. |

**Uses:** `User.findOne`, `.select("+field")`, `user.save()`, `Member.findOneAndUpdate`, `res.cookie` / `res.clearCookie`, and functions from `utils/tokens.js` and `utils/verification.js`.

#### `controllers/memberController.js`

**Why:** It handles adding, listing, editing, renewing and deleting gym members.

**Helpers:**
- `duplicateMessage(error)`: reads `error.keyValue` to say which field clashed: "A member with this phone already exists".
- `findAccountToLink(email, memberId)`: finds a **verified** account with that email that isn't already linked to another member. Unverified accounts are never linked, because anyone can sign up with any email.

**Endpoint functions:**

| Function | What it does |
|---|---|
| `createMember` | Checks the fields, reads the start date with `parseDate` and checks the plan and trainer. Sets `endDate = addMonths(start, plan.durationInMonths)` and links an existing verified account. Then `Member.create`. |
| `getMembers` | Optional `?status=` and `?search=` (matched against name, phone or email, with regex symbols escaped), and pages (`?page=&limit=`). Runs `expireLapsed()` first. Uses `populate` to fill in the plan and trainer names, sorts newest first with `_id` to break ties, and counts the total at the same time with `Promise.all`. |
| `getMemberById` | One member with the plan and trainer filled in. 404 if missing. |
| `updateMember` | Changes only what was sent. A change of plan or start date moves `endDate` carefully (see section 5.6). `trainer: null` removes the trainer. It links an account if there isn't one yet. |
| `renewMember` | Optional new plan, then `extendMembership()` (see `utils/membership.js`). |
| `getExpiringSoonMembers` | Active members whose `endDate` is within `?days=` (1 to 365, default 7), soonest first. |
| `deleteMember` | Deletes the member. Their payments stay, with the copied name. |
| `getMyMembership` | The member record linked to the logged-in account, or 404. |

**Uses:** `populate`, `sort`, `skip`, `limit`, `countDocuments`, `Promise.all`, regex search with `$regex` and `$options: 'i'` (ignore case), `Member.exists`, and the date helpers.

#### `controllers/PlanController.js`

**Why:** It manages the plans the gym sells.

| Function | What it does |
|---|---|
| `createPlan` | Creates a plan. A duplicate name gets 409. |
| `getPlans` | All plans, shortest first. Any logged-in user can call it. |
| `updatePlan` | Changes the fields that were sent. |
| `deletePlan` | Refused while any member is on the plan (`Member.exists`, which stops at the first match). |

(The file name starts with a capital P, unlike the other controllers. It works because the import uses the same spelling. Linux file systems are case-sensitive, so the spelling must always match exactly.)

#### `controllers/paymentController.js`

**Why:** It records, lists, corrects and deletes payments, and shows members their own.

| Function | What it does |
|---|---|
| `listPayments` (helper) | One page of payments, newest first, plus the count and total amount of **all** matching payments. Two queries run at the same time with `Promise.all`: a `find` for the page, and an `aggregate` with `$match` and `$group` / `$sum` for the totals. The total is rounded to whole paise, because adding decimals can give 0.30000000000000004. Members don't see `note`, `recordedBy` or `updatedBy`. |
| `createPayment` | Checks the IDs, date, member and plan. It copies `memberName` and `planName`, saves `recordedBy` as the admin, and does **not** renew the membership. |
| `getPayments` | Every payment, with optional `?member=`, `?from=`, `?to=` and pages. |
| `getMemberPayments` | One member's payments. 404 if the member doesn't exist. |
| `getPaymentById` | One payment, with the names of who recorded and who last edited it. |
| `updatePayment` | Corrects the amount, method, date or note, and sets `updatedBy`. Changing the member or plan is refused, but sending the same values back is fine. |
| `deletePayment` | `findByIdAndDelete`. 404 if missing. |
| `getMyPayments` | Finds the member linked to the logged-in account, then lists their payments without the admin-only fields. |

**Important detail:** `aggregate()` does **not** convert strings to ObjectIds or Dates the way `find()` does. So the filter is built with `new mongoose.Types.ObjectId(id)` and real `Date` objects. With plain strings, the totals would always come back as 0.

#### `controllers/userController.js`

**Why:** Admins need to see accounts (for example to find a trainer's ID to assign to a member) and to give people roles.

| Function | What it does |
|---|---|
| `getUsers` | List of accounts with an optional `?role=` and `?search=` (name or email), in pages, sorted by name. It returns only safe fields through `userSummary`. |
| `updateUserRole` | Sets `member`, `trainer` or `admin`, with three rules: (1) unverified accounts can't get a role, because someone else could still take them over by signing up again; (2) the last admin can't be demoted; (3) when a trainer stops being a trainer, their members lose them as trainer (`updateMany` with `$unset`). The change applies on the user's very next request, because `protect` loads the user from the database every time. |

### 4.6 `middleware/` (checks before the controller)

#### `middleware/authMiddleware.js`

**Why:** Shared login and role checks, so no controller has to repeat them.

**`protect`:**
1. Requires an `Authorization: Bearer <token>` header, otherwise 401.
2. `jwt.verify(token, JWT_SECRET)`. An expired token gets 401 with `code: "TOKEN_EXPIRED"`, so the app knows to call `/refresh` and try again. Any other token problem gets a plain 401.
3. Loads the user from the database with `User.findById(decoded.id)`. A deleted user gets 401, and an unverified one gets 403. If the database itself fails, the answer is 500, not 401, so people aren't logged out because of a server problem.
4. Puts the user in `req.user` and calls `next()`.

**`authorize(...roles)`:** a function that **returns** a middleware function (a higher-order function using a closure). If `req.user.role` isn't one of the given roles, it answers 403. It is always used after `protect`.

#### `middleware/errorHandler.js`

**Why:** It catches any error that no route handled. Express's own handler sends an HTML page with the stack trace (file paths on the server) whenever `NODE_ENV` isn't `production`. This one always answers with JSON.

**How it works:** Express recognises an error handler because it takes **four** arguments `(err, req, res, next)`.
- If the response has already started, it passes the error on.
- Invalid JSON (`err.type === "entity.parse.failed"`) gets 400.
- Errors marked safe to show (`err.expose`, a 4xx status, such as 413 "request entity too large") get their own status and message.
- Anything else is logged and gets 500 "Server error".

#### `middleware/rateLimit.js`

**Why:** It slows down password guessing and stops the server being used to send lots of emails.

**How it works:**
- `passwordLimiter`: 10 **failed** tries per 15 minutes per IP. `skipSuccessfulRequests: true` means correct logins don't count. Used on login, verify-email, change-password and reset-password, which share one count.
- `emailLimiter`: 20 requests per hour per IP. Used on register, resend-code and forgot-password.
- Both send the standard `RateLimit` headers (`standardHeaders: "draft-8"`) and a JSON message with status 429.
- The counts are kept **in memory**. They reset when the server restarts, and several server copies wouldn't share them.

**Uses:** `rateLimit()` from `express-rate-limit`.

### 4.7 `utils/` (shared helpers)

#### `utils/tokens.js`

**Why:** It creates, checks and cancels access and refresh tokens.

| Function | What it does |
|---|---|
| `refreshTokenLifetimeMs()` | `REFRESH_TOKEN_EXPIRES_IN_DAYS` (default 7) in milliseconds |
| `hashToken(token)` | SHA-256 hash, with `crypto.createHash` |
| `createAccessToken(userId)` | `jwt.sign({ id }, JWT_SECRET, { expiresIn: "15m" })` |
| `createRefreshToken(userId, family)` | 32 random bytes (`crypto.randomBytes(32).toString("base64url")`, which is 43 characters). Saves only the hash, with the family (a new `crypto.randomUUID()` at login) and the expiry date. |
| `issueTokens(userId)` | Both tokens, for login and email verification |
| `rotateRefreshToken(token)` | Swaps a refresh token for a new pair (see below) |
| `revokeRefreshToken(token)` | Deletes every token in that token's family (one login) |
| `revokeAllRefreshTokens(userId)` | Deletes all of a user's tokens (every login) |

**How rotation works:**
1. `findOneAndUpdate({ tokenHash, usedAt: null }, { usedAt: now })` finds an unused token and marks it used **in one step**, so two requests can't both use it unnoticed.
2. If no unused token matched:
   - The token doesn't exist at all → 401.
   - It was used **more than 10 seconds ago** → someone has a copy of it, so the whole family is deleted (theft detection) → 401.
   - It was used **within 10 seconds** → two tabs refreshed at the same moment, so it is allowed through (the grace period).
3. If the token has expired, or the user is gone or unverified → 401.
4. Otherwise it returns a new access token and a new refresh token in the **same family**.

#### `utils/verification.js`

**Why:** The 6-digit email codes, for both sign-up and forgot-password, built once and used for both.

**Rules:** a code is valid for 10 minutes and allows 5 wrong tries. One code can be requested per minute, and at most 5 a day for each account and kind. That is at most 25 guesses a day out of a million possible codes.

| Function | What it does |
|---|---|
| `SENDERS` | Maps the field name to the email function: `emailVerification` → `sendVerificationEmail`, `passwordReset` → `sendPasswordResetEmail` |
| `hashCode(code)` | `crypto.createHmac("sha256", JWT_SECRET)`, a **keyed** hash |
| `issueCode(user, field)` | Checks the one-minute cooldown and the daily limit (429 if hit). Makes a code with `crypto.randomInt(0, 1_000_000)` padded to 6 digits, saves its hash, expiry and counters, then sends the email. If sending fails, it clears `sentAt` so the person can retry at once, and returns 502. |
| `checkCode(user, field, code)` | No code, expired, or too many tries gives a message. It compares the hashes with `crypto.timingSafeEqual`, and a wrong code adds 1 to `attempts`. |
| `issueVerificationCode`, `checkVerificationCode`, `issuePasswordResetCode`, `checkPasswordResetCode` | Short wrappers that pass the right field |

#### `utils/email.js`

**Why:** It sends the code emails through any SMTP provider (Gmail, Brevo, Resend and so on).

| Function | What it does |
|---|---|
| `getTransporter()` | Creates the nodemailer transporter once and reuses it. It uses `secure: true` on port 465 (SSL from the start); 587 upgrades with STARTTLS. Returns `null` if `SMTP_HOST` isn't set. |
| `sendCodeEmail(...)` | With no SMTP set up: in development it prints the code with `console.warn` (so the flow can be tested), and in production it **throws**, so the problem is never silent. Otherwise it sends a plain-text and an HTML version. |
| `sendVerificationEmail`, `sendPasswordResetEmail` | The two kinds of email, with their own subject line and "ignore this email if..." line |
| `escapeHtml(text)` | Replaces `& < > " '` in the person's name, so a name like `<script>` can't inject HTML into the email |

#### `utils/dates.js`

**Why:** Date handling is easy to get wrong, so it lives in one tested place.

| Function | What it does |
|---|---|
| `parseDate(value)` | Reads `"YYYY-MM-DD"` as midnight **local** time. `new Date("2026-12-01")` would be midnight UTC, which is 05:30 in India and the evening before in the Americas. Impossible days such as `2026-02-30` give an Invalid Date. |
| `isValidDate(date)` | true for a real `Date` that isn't Invalid Date |
| `addMonths(date, n)` | Adds months but keeps the day **inside the month**: 31 Jan + 1 month = 28 or 29 Feb. Plain `setMonth` would give 2 or 3 March. |
| `isSameDay(a, b)` | Same calendar day, ignoring the time |
| `daysBetween(a, b)` | Whole calendar days between two dates (negative if `b` is earlier) |
| `dateRangeFilter(from, to)` | Builds `{ $gte, $lte }` for `?from=&to=`. `to` covers its whole day, up to 23:59:59.999. |

#### `utils/membership.js`

**Why:** The renewal rule is used by `renewMember` and is tested on its own.

**`extendMembership(member, plan)`:**
- **Still active:** the new period starts at the current `endDate`, so no paid days are lost.
- **Expired:** the new period starts today, and so does `startDate`, so nobody pays for the gap.

It then sets the plan and `status: "active"`. It only changes the member in memory, and the caller saves it.

#### `utils/validation.js`

**Why:** Shared checks for values that come straight from a request.

| Name | What it does |
|---|---|
| `PAGE_SIZE` = 20, `MAX_PAGE_SIZE` = 100 | Page size limits |
| `EMAIL_PATTERN` | A strict email regex. It has no commas, semicolons, spaces or quotes, because nodemailer reads `a@x.com,b@y.com` as two people, and one sign-up could then email several. |
| `isId(value)` | `mongoose.isObjectIdOrHexString`: true only for a 24-character hex ID. Without it, a body such as `{ "plan": { "$ne": null } }` could run as a query (**NoSQL injection**). |
| `positiveInt(value, fallback, max)` | A whole number from 1 to max, written with at most 9 digits. A missing value gives the fallback; anything invalid gives `null`. |
| `readPage(query)` | Returns `{ page, limit, skip }` from `?page=&limit=`, or `{ error }` |

#### `utils/admins.js`

**Why:** It makes an admin, which no route can do. Only admins can change roles, so the first one has to come from somewhere.

**`makeAdmin(email, name)`:**
- If the account exists, it sets `role: "admin"`, and marks it verified if it wasn't, since whoever runs the command vouches for it.
- Otherwise it creates the account with a random 16-character password (`crypto.randomBytes(12).toString("base64url")`) and returns that password so it can be shown once.

### 4.8 `scripts/`

#### `scripts/makeAdmin.js`

**Why:** The command line tool for `npm run make-admin -- someone@example.com --name "Their Name"`.

**How it works:**
1. It loads `.env` and reads the email and `--name` from `process.argv`.
2. A missing or invalid email prints the usage line and exits **before** connecting to the database.
3. If `MONGODB_URI` is missing, it says so and exits (it uses `missingSettings(["MONGODB_URI"])`, since it needs only the database).
4. It connects, calls `makeAdmin()`, and prints the result (and the new password, if an account was created).
5. It disconnects in `finally`, so the database connection closes even after an error. It sets `process.exitCode = 1` instead of calling `process.exit()`, so `finally` still runs.
6. It uses **top-level `await`**, which works in ES modules.

### 4.9 `tests/`

**How to run:** `npm test`. All 116 tests pass in about 6 seconds. Tests never use the real database or send real emails.

#### `tests/env.js`

**Why:** Test settings, loaded before every test file (`setupFiles` in package.json). It sets `NODE_ENV=test`, a fake `JWT_SECRET` and the token lifetimes. It **deletes** `SMTP_HOST` (so no real email is sent), plus `CLIENT_ORIGIN`, `TRUST_PROXY` and `COOKIE_SAME_SITE`. Tests never load `.env`.

#### `tests/helpers.js`

**Why:** Setup shared by every test file.

| Helper | What it does |
|---|---|
| `useTestDatabase()` | Before all tests in a file, starts `MongoMemoryServer`, connects, and runs `model.init()` so unique indexes exist (and duplicates get 409 from the first test). After **each** test, it empties every collection. After all tests, it disconnects and stops the server. |
| `makeUser({ role, email, ... })` | Saves a verified user straight to the database and returns `{ user, password, token }` |
| `bearer(token)` | `{ Authorization: "Bearer <token>" }` |
| `captureCodes()` | `jest.spyOn(console, "warn")` catches the "code for ...: 123456" lines that `email.js` prints when there is no SMTP. `last()` reads the newest code, `count()` says how many were "sent", and `restore()` undoes the spy. |
| `refreshCookie(res)` | Gets `refreshToken=...` from the `Set-Cookie` header, ready to send back |

#### The test files

| File | Tests | What it checks |
|---|---|---|
| `access.test.js` | 10 | `protect` (no token, wrong secret, expired, deleted user, unverified), `authorize` for each role, and invalid JSON getting a JSON 400 |
| `auth.test.js` | 18 | Sign-up, codes, resend, login, refresh rotation, only hashes stored, grace period, reuse detection, logout and logout-all |
| `changePassword.test.js` | 4 | Needs a login, a wrong current password gets 400, the length rule, and other logins ending |
| `resetPassword.test.js` | 8 | Same reply for unknown emails, the cooldown, unverified accounts, success ending every login, single use, wrong codes, short passwords, and a sign-up code not working for reset |
| `rateLimit.test.js` | 1 | After 10 wrong passwords, even the right one is blocked with 429 |
| `members.test.js` | 19 | Creating (end date, phone, duplicates, plan, trainer, linking), status, renewal rules, search, pages, expiring-soon, editing and "my membership" |
| `payments.test.js` | 25 | Recording, totals and filters, member history, deleted members, plan rules, corrections and deletes, and "my payments" |
| `users.test.js` | 12 | User list and search, role changes and their rules, and `makeAdmin` |
| `utils.test.js` | 19 | Unit tests for the date helpers, `isId`, paging, `extendMembership` and the startup check (`missingSettings`) |

The password tests are split across separate files because each test file gets fresh rate-limit counts. In one file, the wrong passwords from different tests would add up and trigger the limit.

### 4.10 Other files

- `gym/ALL_CODE.md`: every code file in one Markdown document, for reading or sharing the code in one go.
- `gym/backend-explained.html`: the visual explainer page with flowcharts.
- `node_modules/`: installed packages. It is never edited, and npm can rebuild it from `package-lock.json`.

---

## 5. Main flows, step by step

### 5.1 Sign up and verify the email

1. `POST /api/auth/register` with `{ name, email, password }`.
2. The account is saved **unverified**, with the password hashed by the `pre("save")` hook.
3. A 6-digit code is made. Only its HMAC hash is saved, and the code is emailed.
4. `POST /api/auth/verify-email` with `{ email, password, code }`.
5. The password is checked, then the code (with the expiry and 5-try limit).
6. The account becomes verified, and a member record with the same email is linked.
7. The reply has an **access token**, and a **refresh token** comes in an httpOnly cookie. The person is logged in.

### 5.2 Log in and stay logged in

1. `POST /api/auth/login` returns an access token (15 minutes) and the refresh cookie (7 days).
2. The app sends `Authorization: Bearer <access token>` with every request.
3. When the token expires, the server answers 401 with `code: "TOKEN_EXPIRED"`.
4. The app calls `POST /api/auth/refresh`, and the browser sends the cookie by itself.
5. The old refresh token is marked used, and a new pair comes back. The app repeats the request that failed.
6. If an old refresh token is used again later, the whole login is ended (theft detection).

### 5.3 Forgot password

1. `POST /api/auth/forgot-password` with `{ email }` always gets the same reply.
2. If the account exists and is verified, a reset code is emailed (stored in `passwordReset`, separate from the sign-up code).
3. `POST /api/auth/reset-password` with `{ email, code, newPassword }`.
4. If the code is right, the password is saved (hashed), the code is deleted, and **every** login ends. The person logs in again.

### 5.4 Change password (while logged in)

1. `POST /api/auth/change-password` with `{ currentPassword, newPassword }`.
2. A wrong current password gets 400.
3. On success, the new password is saved, every refresh token is deleted, and this device gets new tokens. Other devices are logged out.

### 5.5 Admin adds a member

1. The admin gets plans from `GET /api/plans`, and trainers from `GET /api/users?role=trainer`.
2. `POST /api/members` with name, phone, email, plan, and optionally the start date and trainer.
3. The end date is the start date plus the plan's months, using `addMonths`.
4. If a verified account with that email exists, it is linked at once. If the person signs up later, it is linked when they verify their email.
5. The member can then call `GET /api/members/me` and `GET /api/payments/me`.

### 5.6 Renewing and editing dates

- **Renew** (`PUT /api/members/:id/renew`): an active member continues from the current end date; an expired member starts again today.
- **Edit the plan or start date** (`PUT /api/members/:id`):
  - If the member is still in the **first period** (end date = start + plan length), the end date is worked out again.
  - If they have **renewed**, a new plan applies from the next renewal, and a corrected start date moves the end date by the same number of days. This way renewed time is never thrown away.

### 5.7 Payments

1. `POST /api/payments` records a payment. The member and plan names are copied, and `recordedBy` is saved. It does **not** renew the membership; that is a separate action.
2. `GET /api/payments?member=&from=&to=&page=` returns one page plus the total count and amount of all matches.
3. `PUT /api/payments/:id` corrects the amount, method, date or note, and saves `updatedBy`.
4. `DELETE /api/payments/:id` deletes a payment entered by mistake.
5. A member sees their own payments at `GET /api/payments/me`, without the admin's note or staff names.

### 5.8 Staff and roles

1. Whoever runs the server makes the first admin once: `npm run make-admin -- owner@gym.com --name "Owner"`.
2. That admin logs in and changes the printed password.
3. A trainer signs up and verifies their email like anyone else.
4. The admin finds them with `GET /api/users?search=...` and calls `PUT /api/users/:id/role` with `{ "role": "trainer" }`. It works on their very next request.

---

## 6. Interview questions and answers

**How to use this part:**

- Read the question, answer it out loud in your own words, then check against the answer here. Don't learn the answers word for word.
- Interviewers often ask you to open a file and explain a few lines, so keep the code open while you practise.
- If you don't know something, say so and explain how you would find out. That is a good answer too.

### A. About the project

**Q1. Tell me about this project.**
It's the backend for a gym management system, built with Node.js, Express 5 and MongoDB. It has three roles: admin, trainer and member. Admins manage plans, members, renewals, payments and staff roles; trainers see members and who expires soon; members see their own membership and payments. It has full account security: email verification codes, short-lived access tokens with refresh token rotation, password reset and rate limiting. It has 116 automated tests that run against an in-memory database.

**Q2. Why did you choose Node.js, Express and MongoDB?**
I could use JavaScript for the whole project, and Express is small, well known and easy to structure with middleware. MongoDB stores JSON-like documents, which matches what the API sends and receives, and Mongoose adds schemas and validation on top. This data (members, plans, payments) is also quite relational, so a SQL database like PostgreSQL would have worked well too. I used references and `populate` to connect the documents.

**Q3. How is your code organised?**
In layers: routes, controllers, models, middleware and utils. Routes decide which checks and which controller run for each URL. Controllers hold the logic, models hold the data rules, middleware holds the shared checks (login, roles, rate limits), and utils hold small tested helpers like dates and tokens. I also split `app.js`, which builds the app, from `server.js`, which connects to the database and listens, so tests can import the app directly.

**Q4. What is the difference between a user and a member in your project?**
A user is a login account; a member is the gym's record of a customer, with phone, plan and dates. An admin can add a member who has no account yet. When that person signs up with the same email and verifies it, the account gets linked to the member record. I only link **verified** accounts, because anyone can sign up with any email address.

**Q5. Which part was the hardest?**
The login system, especially refresh token rotation. Each refresh token works once, and using an old one again ends the whole login, because it means someone copied it. The catch is that two tabs refreshing at the same moment look exactly like theft, and would log people out. So I added a 10-second grace period, and I mark the token used with one atomic `findOneAndUpdate` so two requests can't both slip through.

**Q6. What would you add or improve next?**
A frontend; a "pay and renew" action that records the payment and extends the membership in one database transaction; a scheduled job to mark expired memberships instead of doing it before each list; a shared Redis store for rate limits if there are several servers; request validation with a library like Zod; structured logging; API documentation with Swagger; and a CI pipeline that runs the tests on every push.

### B. Node.js and Express

**Q7. What is middleware? Give examples from your project.**
Middleware is a function that runs between the request arriving and the response being sent. It gets `req`, `res` and `next`, and it either answers or calls `next()` to pass the request on. In my project: `cors`, `express.json`, `cookieParser`, the rate limiters, `protect` (checks the token), `authorize` (checks the role) and `errorHandler` (turns errors into JSON).

**Q8. Why does the order of middleware and routes matter?**
Express runs them top to bottom. `express.json()` must come before the routes, or `req.body` is empty. `protect` must come before `authorize`, because `authorize` needs `req.user`. The error handler must be last. And `/me` must come before `/:id`, otherwise Express treats "me" as an ID.

**Q9. Why did you split `app.js` and `server.js`?**
`app.js` builds and exports the app without connecting to a database or listening on a port. `server.js` loads settings, connects to MongoDB and calls `listen()`. Tests import `app.js` and send requests to it with supertest, using an in-memory database, so they never touch the real database or need a free port.

**Q10. What changed in Express 5 that affected your code?**
Two things. First, `req.body` is `undefined` when a request has no JSON body, so destructuring it would crash; I added `req.body ??= {}` so routes answer with a clear 400 instead. Second, Express 5 passes errors from `async` route functions to the error handler by itself, so a rejected promise doesn't hang the request.

**Q11. How does your error handler work?**
It is middleware with four arguments, `(err, req, res, next)`, which is how Express recognises an error handler. It turns invalid JSON into a 400, passes on safe 4xx errors like 413 "too large", and turns everything else into a logged 500 "Server error". Without it, Express in development would send an HTML page with the stack trace, which shows file paths on the server.

**Q12. What are ES modules and how did they affect the project?**
ES modules are the standard JavaScript module system: `import` and `export`, turned on with `"type": "module"` in package.json. They affected three things. Imports run in order, so `import "dotenv/config"` must be the very first line of `server.js`. Jest needs the `--experimental-vm-modules` flag. And I could use top-level `await` in the make-admin script.

**Q13. How do you keep secrets out of the code?**
All secrets (the database URI, JWT secret and email password) live in a `.env` file that `dotenv` loads into `process.env`. `.env` is in `.gitignore`, so it never goes into git. On a hosting service, I'd set them in its settings page instead, and use a new JWT secret there, different from development. And if `MONGODB_URI` or `JWT_SECRET` is missing, `server.js` refuses to start and names the missing one, so a forgotten setting shows up at once instead of as failed logins later.

### C. MongoDB and Mongoose

**Q14. What is the difference between a schema and a model?**
A schema describes the fields, their types and rules, and adds hooks, methods and indexes. A model is built from a schema with `mongoose.model("User", userSchema)`, and you use it to query and save documents, like `User.findOne()` or `Member.create()`.

**Q15. How do you connect documents to each other?**
With ObjectId references: a member has `plan: { type: ObjectId, ref: "Plan" }`. When I need the plan details, I use `.populate('plan', 'name price durationInMonths')`. Mongoose runs a second query and replaces the ID with those fields. I choose the fields so I don't send more than needed.

**Q16. Why do payments store `memberName` and `planName` as well as their IDs?**
A payment is a financial record and must stay readable for ever. If a member is deleted or a plan renamed, the payment still shows who paid and for what. Storing a copy like this is called denormalization. The trade-off is that the copy doesn't update when the name changes, which is exactly what I want for a record of the past.

**Q17. Which indexes did you create, and why?**
- Unique indexes on user email, member email and phone, plan name and refresh token hash, to block duplicates.
- A unique **sparse** index on `Member.user`, so one account links to one member at most.
- A compound index on `{ status, endDate }`, for marking expired members and filtering by status.
- Indexes on `user` and `family` for refresh tokens.
- A **TTL** index on `expiresAt`, so MongoDB deletes expired tokens by itself.

**Q18. What is a sparse index?**
An index that leaves out documents that don't have the field. On `Member.user` it means many members can have no linked account without clashing, while the unique rule still stops two members from linking the same account. One catch: an explicit `null` *is* indexed, so I remove links with `$unset` rather than setting `null`.

**Q19. What is a TTL index?**
A "time to live" index on a date field. With `expireAfterSeconds: 0`, MongoDB deletes each document once its `expiresAt` date has passed. A background job runs about once a minute. I use it so old refresh tokens clean themselves up without any code of mine.

**Q20. How do you handle duplicate emails or phone numbers?**
The unique index is the real guarantee. I also check with `findOne` first in some places for a nicer message, but two requests at the same moment could both pass that check. Then MongoDB rejects the second insert with error code 11000. I catch that, read `error.keyValue` to see which field clashed, and answer 409, for example "A member with this phone already exists".

**Q21. What are Mongoose hooks, and where do you use them?**
Hooks are functions that run before or after an action. `pre("save")` on User hashes the password whenever it has changed, so every place that sets a password gets hashing for free. `pre("validate")` on Member sets the status to `expired` or `active` from the end date, unless an admin set `inactive`.

**Q22. What is the difference between statics and methods?**
Methods work on one document: `user.matchPassword(password)` compares that user's password. Statics work on the whole model: `Member.expireLapsed()` updates many members, and `User.verifyLegacyAccounts()` updates many users.

**Q23. Why is the password field `select: false`?**
So it is never returned by accident. A normal `User.find()` leaves it out. Only login and password checks ask for it with `.select("+password")`. The same goes for the pending email codes.

**Q24. How does a member's status stay correct over time?**
On every save, the `pre("validate")` hook sets it from the end date. But nothing saves a member on the day their membership ends, so before listing members I run `expireLapsed()`, an `updateMany` that marks every lapsed active member as expired. In a larger system I'd move that to a scheduled job, or work the status out when reading.

**Q25. How does pagination work?**
`readPage()` reads `?page=` and `?limit=`. The limit defaults to 20 with a maximum of 100, and a bad value gets 400. Then `skip = (page - 1) * limit`. I always sort with `_id` as a tie-breaker, otherwise documents with the same date could appear on two pages. I run the page query and `countDocuments` at the same time with `Promise.all` and return `total` and `totalPages`. For very large collections, cursor-based paging is faster than `skip`.

**Q26. How do you compute payment totals, and what is the catch?**
With an aggregation: `$match` with the same filter, then `$group` with `$sum: "$amount"`, so the total covers every matching payment, not just one page. The catch is that `aggregate()` doesn't convert strings to ObjectIds the way `find()` does, so a string member ID would match nothing. I build the filter with `new mongoose.Types.ObjectId()` and real `Date` objects. I also round the total to two decimals, because floating-point sums can give values like 0.30000000000000004.

**Q27. Do you use transactions?**
Not yet. Each request mostly changes a single document, and single-document writes are atomic in MongoDB. Where several writes must succeed or fail together, like a future "pay and renew" action, I'd use a Mongoose session with `withTransaction`. That needs a replica set, which MongoDB Atlas provides.

### D. Authentication and security

**Q28. Explain your login system from start to finish.**
1. On sign-up, the password is hashed with bcrypt and a 6-digit code is emailed.
2. After the code is verified, login returns a 15-minute JWT access token in the response body, and a 7-day random refresh token in an httpOnly cookie.
3. The app sends the access token as `Authorization: Bearer` on each request, and `protect` checks it.
4. When it expires, the app calls `/refresh`, which swaps the refresh token for a new pair and marks the old one used.
5. Logging out deletes that login's refresh tokens. Changing or resetting the password deletes all of them.

**Q29. What is a JWT, and what is inside yours?**
A JSON Web Token has three parts separated by dots: a header, a payload and a signature. Mine contains only the user's `id`, plus `iat` (issued at) and `exp` (expiry). It is signed with HS256 using `JWT_SECRET`, so it can't be changed without the secret. It is **not** encrypted, though: anyone can read the payload, so I never put secrets in it.

**Q30. Why use two tokens instead of one?**
A JWT can't be cancelled before it expires, so the access token is short (15 minutes) to limit the damage if it leaks. The refresh token is long-lived but is stored in the database, so it **can** be cancelled at logout or after a password change. Together they keep people logged in without leaving a long-lived token that can't be revoked.

**Q31. Why is the refresh token in an httpOnly cookie, but the access token isn't?**
JavaScript can't read an httpOnly cookie, so even an XSS bug in the frontend can't steal the long-lived token. The cookie is also `sameSite: strict` and only sent to `/api/auth`. The access token is short-lived and is best kept in the app's memory, not in localStorage.

**Q32. What is refresh token rotation and reuse detection?**
Rotation means every refresh gives a new refresh token, and the old one stops working. Reuse detection means that if an old one shows up again, someone must have a copy. So I delete every token in that login's "family", which logs out both the attacker and the real user, and the real user logs in again.

**Q33. Why the 10-second grace period?**
An app can send two refresh requests at almost the same moment, from two tabs or several API calls that all got a 401 together. Without a grace period, the second one would look like a stolen token and log the person out. Within 10 seconds of the first use, a used token is still accepted.

**Q34. Why are refresh tokens hashed with SHA-256, but passwords with bcrypt?**
Passwords are short and guessable, so they need a **slow**, salted hash like bcrypt to make guessing expensive. A refresh token is 32 random bytes (256 bits), which nobody can guess, so a fast hash is safe. A fast hash also gives the same output every time, which lets me look the token up by its hash. bcrypt can't do that, because each hash has its own salt.

**Q35. How does bcrypt protect passwords?**
It adds a random salt to each password, so two equal passwords get different hashes and precomputed tables don't work. It is also deliberately slow: cost factor 10 means 2^10 rounds. Logging in is still fast enough, but trying millions of guesses becomes very expensive. `bcrypt.compare` checks a password against the stored hash.

**Q36. How do your email codes work, and how are they protected?**
A code is 6 digits from `crypto.randomInt`, which is cryptographically secure. It is valid for 10 minutes and allows 5 wrong tries. You can request one per minute and 5 per day for each account and kind, so an attacker gets at most 25 guesses a day out of a million. Only an HMAC hash of the code is stored, and it is compared with `timingSafeEqual`.

**Q37. Why use HMAC for the codes instead of a plain hash?**
There are only a million possible 6-digit codes. If the database leaked and the codes had a plain SHA-256 hash, someone could hash all million and find each code in under a second. HMAC mixes in a secret key (`JWT_SECRET`), so without the server's secret the stored hashes are useless.

**Q38. What is `timingSafeEqual` for?**
A normal comparison stops at the first different character, so it takes slightly longer the more characters match. An attacker could measure that to guess a value bit by bit. `crypto.timingSafeEqual` always takes the same time.

**Q39. What is user enumeration, and how do you prevent it?**
It means finding out which emails have accounts, which helps attackers. Login gives the same message for a wrong password and for an unknown email. Resend-code and forgot-password give the same reply whether or not the account exists, even when the request was refused for coming too soon. Reset-password gives the same error for unknown accounts as for accounts with no code.

**Q40. What rate limits do you have?**
Using `express-rate-limit`, per IP address:
- **Password routes:** 10 failed tries per 15 minutes. Successful requests don't add to the count, so people who log in normally never reach the limit. After 10 failures, even the right password is blocked until the 15 minutes are over.
- **Email routes:** 20 requests an hour.

The counts are in memory, which is fine for one server. With several servers I'd use a shared Redis store. Behind a hosting proxy, I set `trust proxy` so the real visitor's IP is used.

**Q41. What is NoSQL injection, and how do you prevent it?**
If code passes request values straight into a query, someone can send an object instead of text. For example, `{ "email": { "$ne": null } }` matches the first user in the database. I prevent it by checking that email and password are strings, checking every ID with `isId()` (a 24-character hex string) before using it, and validating query values like `status`, `role` and page numbers against allowed values.

**Q42. Why do you escape the search text before using it in a regex?**
The search box text goes into `$regex`. Characters like `.`, `*` or `(` have special meanings there: they could match everything, break the query, or build a very slow pattern. I escape them so the text is matched literally.

**Q43. What is CORS, and how did you set it up?**
Browsers block a page on one origin from reading responses from another origin unless the server allows it. `CLIENT_ORIGIN` lists the frontend's addresses, and I use `cors({ origin: list, credentials: true })`. With credentials allowed, the browser sends the refresh cookie. Browsers don't allow `*` together with credentials, so the exact origins are needed.

**Q44. What does SameSite on a cookie do?**
It controls whether the browser sends the cookie with requests started from other sites. `strict` sends it only from the same site, which blocks CSRF, where another site makes the browser call `/refresh` or `/logout`. If the frontend is on a different site from the API, it has to be `none`, which also requires `secure` (HTTPS).

**Q45. What is the difference between 401 and 403?**
401 means "I don't know who you are": the token is missing, invalid or expired. 403 means "I know who you are, but you're not allowed": the wrong role, or the email isn't verified. In change-password I return 400 for a wrong current password, not 401, because the app logs people out on any 401.

**Q46. What happens to existing logins when a password is changed or reset?**
Every refresh token of that account is deleted, so other devices are logged out when their access token expires (within 15 minutes). After a change, the current device gets new tokens and stays logged in. After a reset, everyone, including whoever knew the old password, must log in again.

**Q47. Is the role checked from the token or from the database?**
From the database. The JWT only holds the user ID, and `protect` loads the user on every request. So a role change or a deleted account takes effect on the very next request, instead of waiting up to 15 minutes for the token to expire. The cost is one quick lookup by `_id` per request.

**Q48. Why can't an unverified account be given a role or linked to a member?**
Anyone can sign up with any email, and signing up again replaces an unverified account's password. If an admin made an unverified account a trainer, the real owner of that email (or anyone else) could take it over by signing up again. Only accounts that proved they own the email get a role or a link.

**Q49. How was the first admin created, and why must there always be one?**
Only admins can change roles, so the first one can't come from the API. I wrote a command-line script, `npm run make-admin`, that whoever runs the server uses once. It prints a random password to change straight away. The API refuses to demote the last admin, because otherwise nobody could manage roles any more.

**Q50. How do you protect the emails you send?**
The person's name goes into the HTML email, so `escapeHtml` turns `<` and `>` into safe text and nobody can inject HTML. The email pattern doesn't allow commas, semicolons or spaces, because nodemailer would read `a@x.com,b@y.com` as two recipients and one sign-up could email several people.

### E. Business logic

**Q51. How do you calculate a membership's end date?**
Start date plus the plan's months, using my `addMonths` helper. It keeps the same day of the month when possible and otherwise uses the month's last day: 31 January plus one month is 28 or 29 February. JavaScript's `setMonth` alone would overflow into March.

**Q52. How does renewal work?**
If the membership is still active, the new period starts at the current end date, so no paid days are lost. If it has expired, the new period starts today, so the member doesn't pay for the gap. The admin can switch to another plan at renewal time.

**Q53. Why doesn't recording a payment renew the membership?**
They are different events. A payment could be for part of a fee, a late payment, or a correction. Keeping them separate means a mistyped payment can't change someone's dates. A combined "pay and renew" action, done in a transaction, would be a good addition.

**Q54. What happens when an admin changes a member's plan or start date?**
If the member is still in their first period (the end date is exactly the start date plus the plan length), I treat it as fixing a set-up mistake and work the end date out again. If they have already renewed, working it out from the start date would throw away the renewed time. So a new plan applies from the next renewal, and a corrected start date moves the end date by the same number of days.

**Q55. Why can't a payment's member or plan be changed?**
The copied names and the history must stay consistent. Moving a payment to another member is really a different payment. So I allow correcting the amount, method, date and note, and for the wrong member the admin deletes the payment and records it again. Edit forms usually send every field back, so sending the same member and plan is allowed.

**Q56. What happens when you delete a member or a plan?**
Deleting a member keeps their payments, which still show the copied name. Deleting a plan is refused while any member is on it, because those members would point to a plan that no longer exists.

**Q57. How did you handle dates and time zones?**
`new Date("2026-12-01")` means midnight UTC, which is a different day or time in other time zones. My `parseDate` reads `YYYY-MM-DD` as local midnight and rejects impossible days like 30 February. Date filters include the whole last day, up to 23:59:59.999. The server's time zone comes from `TZ`, so I must set it on the host, which usually runs in UTC.

### F. Testing

**Q58. How did you test the API?**
I used Jest as the test runner, supertest to send HTTP requests to the app, and mongodb-memory-server for a throwaway database. That's 116 tests in 9 files. Most are integration tests that go through the real routes, middleware and database; `utils.test.js` has unit tests for helpers like `addMonths`. They cover security (tokens, roles, rate limits, reuse detection) as well as the business rules.

**Q59. How do your tests avoid the real database and real emails?**
`tests/env.js` runs first and sets test values, removing `SMTP_HOST`, and tests never load `.env`. Each test file starts its own in-memory MongoDB, and every collection is emptied after each test, so tests don't affect each other. With no SMTP set, the email code prints the code instead of sending it.

**Q60. How do you test the email code flow without sending email?**
A helper, `captureCodes()`, uses `jest.spyOn(console, "warn")` to catch the line where the code is printed. A test can then read the latest code and send it to `/verify-email` or `/reset-password`, just like a real user would.

**Q61. Why are some tests in separate files?**
The rate limiter counts failures in memory. Jest gives each test file its own fresh copy of the modules, so every file starts with zero. If all the password tests were in one file, wrong passwords from different tests would add up and trigger the limit in the middle of unrelated tests.

**Q62. What was tricky about Jest with ES modules?**
Jest's ES module support is still experimental. I run it with `node --experimental-vm-modules`, turn off Babel with `transform: {}`, and import `jest` itself from `@jest/globals`, because in ES modules it isn't a global.

**Q63. What is the difference between unit and integration tests in your project?**
A unit test checks one function on its own: `addMonths(31 Jan, 1)` gives 28 or 29 Feb. An integration test checks pieces working together: sending `POST /api/members` through Express, the middleware, the controller and a real (in-memory) MongoDB, then checking the response.

### G. Deployment and scaling

**Q64. How would you deploy this backend?**
1. Push the code to GitHub and connect a host such as Render or Railway.
2. Set `npm ci --omit=dev` as the build command and `npm start` as the start command. The host picks Node 26 from the `engines` field in package.json, the same version the tests run on.
3. Enter the settings in the host's settings page: `NODE_ENV=production`, a production `MONGODB_URI`, a new `JWT_SECRET`, `CLIENT_ORIGIN`, `COOKIE_SAME_SITE`, `TRUST_PROXY=1`, `TZ` and the SMTP settings.
4. In MongoDB Atlas, create a separate database and user and allow the host's IP addresses.
5. Run `make-admin` once, then test sign-up, login, refresh and password reset with a real email.

**Q65. What changes when `NODE_ENV` is `production`?**
The refresh cookie becomes HTTPS-only. If email isn't configured, sending a code fails loudly instead of printing it to the log. Express and many libraries also switch to their production behaviour.

**Q66. How would you scale this to several servers?**
Access tokens are checked without shared memory, and refresh tokens are already in the database, so logins work on any server. I would move the rate limit counts to a shared Redis store, move the "mark expired" update to a scheduled job, add indexes for any new heavy queries, and put a load balancer in front.

**Q67. What would you add for running it in production?**
I've already added two: a check at start-up that stops the server if `MONGODB_URI` or `JWT_SECRET` is missing, and a pinned Node version (`engines` in package.json). Next I'd add structured logging (for example pino) instead of `console.log`, error tracking (for example Sentry), uptime checks on the `/` health route, security headers with `helmet`, database backups, and a graceful shutdown, so requests that are still running can finish when the host restarts the app.

### H. Problems you solved and lessons

**Q68. Tell me about a tricky problem you handled.**
Pick one you can explain well. If you really ran into one of these as a bug, say so; otherwise describe it as a problem you designed around.
- **Dates:** `new Date("2026-12-01")` is midnight UTC, which is the previous evening in the Americas, so a membership could start on the wrong day. `parseDate` reads it as local midnight and rejects impossible dates.
- **Month ends:** 31 January plus one month with `setMonth` gives 3 March. `addMonths` clamps it to the end of February.
- **Logouts:** two tabs refreshing at the same moment look like token theft and would log people out, so there is a 10-second grace period.
- **Totals of 0:** `aggregate()` doesn't convert string IDs, so filtering payment totals by member would give 0. The IDs are converted to ObjectIds first.

**Q69. Did you use AI tools to build this?**
Answer honestly with what is true for you. For example: "Yes, I used an AI coding assistant (Claude Code) to help write and review parts of the code, the tests and the docs. I read and checked every change, ran the tests, and I can explain how each part works." Interviewers mostly want to see that you understand the code and can change it yourself, so be ready to walk through any file.

**Q70. What did you learn from this project?**
That security details matter more than they first look: rotating and hashing tokens, same replies to avoid leaking who has an account, rate limits, and checking every input type. That dates are tricky and deserve their own tested helpers. And that automated tests let me change code with confidence: after each change I could run all 116 tests in a few seconds.

---

*If the code changes, update this guide too, so it keeps matching the real files.*
