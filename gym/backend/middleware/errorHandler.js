// Last stop for errors that no route handled, such as a request body that isn't valid JSON.
// Answers in JSON like every other route. Express's own handler sends an HTML page with the
// stack trace (including server file paths) whenever NODE_ENV isn't "production".
// Express knows this is an error handler because it takes four arguments.
export const errorHandler = (err, req, res, next) => {
    if (res.headersSent) {
        return next(err); // too late to send a response: let Express close the connection
    }
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ message: "The request body is not valid JSON" });
    }
    // Errors meant to be shown, such as "request entity too large" (413)
    const status = err.status || err.statusCode;
    if (err.expose && status >= 400 && status < 500) {
        return res.status(status).json({ message: err.message });
    }
    console.error("Unhandled error:", err);
    return res.status(500).json({ message: "Server error" });
};
