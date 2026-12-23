# Gym Management System API

A REST API for running a gym. It handles accounts, membership plans, members, renewals and payments. It is built with Node.js, Express and MongoDB.

## Features

- **Accounts:** sign up with email verification, log in, log out (on one device or all of them), change password, and reset a forgotten password. Codes are sent by email.
- **Secure sessions:** a short-lived access token (JWT) plus a refresh token kept in an httpOnly cookie, which is replaced every time it is used.
- **Roles:** `member`, `trainer` and `admin`, each with its own permissions.
- **Plans:** admins create plans with a name, a length in months and a price.
- **Members:** admins add, edit, renew and remove members. Admins and trainers can see which memberships expire soon.
- **Payments:** admins record payments (cash, card or online) and can filter them by member and date. Members can see their own payments.
- **Rate limiting** on login, sign-up and password routes.
- **Tests** with Jest and Supertest, run against an in-memory MongoDB.

## Tech stack

Node.js 26 · Express 5 · MongoDB + Mongoose · JSON Web Tokens · bcrypt · Nodemailer · Jest

## Getting started

### Requirements

- Node.js 26
- A MongoDB database, either local or [MongoDB Atlas](https://www.mongodb.com/atlas)

### Setup

```bash
git clone https://github.com/ishans2003/gym-management-api.git
cd gym-management-api/gym/backend
npm install
```

Create a `.env` file in `gym/backend` (see [Environment variables](#environment-variables)), then start the server:

```bash
npm run dev     # restarts whenever a file changes (nodemon)
npm start       # production
```

The API runs at `http://localhost:8000` by default.

### Make the first admin

```bash
npm run make-admin -- you@example.com --name "Your Name"
```

If no account exists for that email, one is created and a one-time password is printed. After that, admins can change other users' roles with `PUT /api/users/:id/role`.

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | A long random string used to sign tokens |
| `PORT` | No | Server port (default `8000`) |
| `ACCESS_TOKEN_EXPIRES_IN` | No | How long an access token lasts (default `15m`) |
| `REFRESH_TOKEN_EXPIRES_IN_DAYS` | No | How many days a refresh token lasts (default `7`) |
| `CLIENT_ORIGIN` | No | The frontend's address, comma-separated if there are several, e.g. `http://localhost:5173`. Needed for the refresh cookie to work across origins |
| `COOKIE_SAME_SITE` | No | The SameSite setting for the refresh cookie |
| `TRUST_PROXY` | No | Set to `1` when running behind a proxy (Render, Railway, nginx…) |
| `NODE_ENV` | No | Set to `production` when deployed |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | In production | Email provider settings. In development, codes are printed to the console instead |
| `EMAIL_FROM` | No | The sender address (defaults to `SMTP_USER`) |

The server refuses to start if a required variable is missing, and names the one it lacks. Never commit `.env`.

## API endpoints

All routes start with `/api`. 🔒 means you must be logged in (`Authorization: Bearer <accessToken>`).

### Auth: `/api/auth`

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/register` | Public | Create an account and email a verification code |
| POST | `/verify-email` | Public | Verify the code and log in |
| POST | `/resend-code` | Public | Email a new verification code |
| POST | `/login` | Public | Log in and get an access token and refresh cookie |
| POST | `/refresh` | Cookie | Get a new access token |
| POST | `/logout` | Public | End this session |
| POST | `/logout-all` | 🔒 | End every session |
| GET | `/me` | 🔒 | Get the current user |
| POST | `/change-password` | 🔒 | Change your password |
| POST | `/forgot-password` | Public | Email a reset code |
| POST | `/reset-password` | Public | Reset your password with the code |

### Plans: `/api/plans`

| Method | Route | Access |
|---|---|---|
| GET | `/` | 🔒 Any user |
| POST | `/` | 🔒 Admin |
| PUT / DELETE | `/:id` | 🔒 Admin |

### Members: `/api/members`

| Method | Route | Access |
|---|---|---|
| GET | `/me` | 🔒 Any user: your own membership |
| GET | `/`, `/:id`, `/expiring-soon` | 🔒 Admin, trainer |
| POST | `/` | 🔒 Admin |
| PUT | `/:id`, `/:id/renew` | 🔒 Admin |
| DELETE | `/:id` | 🔒 Admin |

### Payments: `/api/payments`

| Method | Route | Access |
|---|---|---|
| GET | `/me` | 🔒 Any user: your own payments |
| GET / POST | `/` | 🔒 Admin |
| GET | `/member/:memberId` | 🔒 Admin |
| GET / PUT / DELETE | `/:id` | 🔒 Admin |

### Users: `/api/users` (admin only)

| Method | Route | Description |
|---|---|---|
| GET | `/` | List users (`?role=&search=&page=&limit=`) |
| PUT | `/:id/role` | Change a user's role |

## Running tests

```bash
cd gym/backend
npm test
```

The tests start their own in-memory MongoDB, so they don't need a database or a `.env` file.

## Project structure

```
gym/backend/
├── server.js        # loads .env, connects to MongoDB, starts the server
├── app.js           # Express app: middleware and routes
├── config/          # database connection and required settings
├── controllers/     # route logic
├── middleware/      # auth, roles, rate limiting, error handling
├── models/          # Mongoose schemas: User, Member, Plan, Payment, RefreshToken
├── routes/          # API routes
├── scripts/         # makeAdmin.js
├── utils/           # tokens, email, dates, validation
└── tests/           # Jest + Supertest
```

## Author

[ishans2003](https://github.com/ishans2003)
