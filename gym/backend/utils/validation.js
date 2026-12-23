// Checks for values that come straight from a request (body, params or query string).
import mongoose from "mongoose";

export const PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// An email address made only of characters that are plain text in an email header.
// No spaces, commas, semicolons, quotes, brackets or colons: nodemailer reads
// "a@x.com,b@y.com" as two recipients, so one sign-up could email several people.
// The domain needs at least one dot.
export const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

// True only for a 24-character hex ID (or an ObjectId). Check IDs with this before findById:
// a malformed one would otherwise fail as "Invalid value for _id", and an object such as
// { "$ne": null } in a JSON body would be run as a query and match some other document.
export const isId = (value) => mongoose.isObjectIdOrHexString(value);

// A whole-number query value from 1 to max. Missing → fallback; anything else invalid → null.
// At most 9 digits, so page * limit stays a safe number for skip().
export const positiveInt = (value, fallback, max = Infinity) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return null;
    const number = Number(value);
    return number >= 1 && number <= max ? number : null;
};

// ?page= and ?limit= from a query string (limit defaults to PAGE_SIZE, at most MAX_PAGE_SIZE).
// Returns { page, limit, skip }, or { error } to send back with a 400.
export const readPage = (query) => {
    const page = positiveInt(query.page, 1);
    if (page === null) return { error: "page must be a whole number from 1" };
    const limit = positiveInt(query.limit, PAGE_SIZE, MAX_PAGE_SIZE);
    if (limit === null) return { error: `limit must be a whole number from 1 to ${MAX_PAGE_SIZE}` };
    return { page, limit, skip: (page - 1) * limit };
};
