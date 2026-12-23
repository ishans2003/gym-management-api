import express from "express";
import {
    createPayment, getPayments, getMemberPayments, getPaymentById,
    updatePayment, deletePayment, getMyPayments,
} from "../controllers/paymentController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();
const adminOnly = [protect, authorize("admin")];

router.get("/me", protect, getMyPayments); // any logged-in user - their own payments (before /:id, or "me" would be read as an ID)
router.post("/", adminOnly, createPayment); // record a payment
router.get("/", adminOnly, getPayments); // all payments, filtered by member and dates
router.get("/member/:memberId", adminOnly, getMemberPayments); // one member's payments
router.get("/:id", adminOnly, getPaymentById); // one payment
router.put("/:id", adminOnly, updatePayment); // correct amount, method, date or note
router.delete("/:id", adminOnly, deletePayment); // delete a payment recorded by mistake

export default router;
