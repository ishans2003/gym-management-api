import express from "express";
import {
    registerUser, verifyEmail, resendVerificationCode, loginUser, getMe,
    refreshTokens, logoutUser, logoutAllDevices,
    changePassword, forgotPassword, resetPassword,
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";
import { emailLimiter, passwordLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

router.post("/register", emailLimiter, registerUser)//creates an unverified account and emails a code
router.post("/verify-email", passwordLimiter, verifyEmail);//{ email, password, code } → verifies and logs in, like /login
router.post("/resend-code", emailLimiter, resendVerificationCode);//{ email } → emails a new code
router.post("/login", passwordLimiter, loginUser);//{ email, password } → { accessToken, user } + refresh token cookie
router.post("/refresh", refreshTokens);//refresh token cookie → { accessToken } + new cookie
router.post("/logout", logoutUser);//clears the cookie; that login's refresh tokens stop working
router.post("/logout-all", protect, logoutAllDevices);//every refresh token of the logged-in user stops working
router.get("/me", protect, getMe);//any logged-in user
router.post("/change-password", passwordLimiter, protect, changePassword);//{ currentPassword, newPassword } → { accessToken } + new cookie; other logins end
router.post("/forgot-password", emailLimiter, forgotPassword);//{ email } → emails a password reset code
router.post("/reset-password", passwordLimiter, resetPassword);//{ email, code, newPassword } → every login ends; log in again

export default router;
