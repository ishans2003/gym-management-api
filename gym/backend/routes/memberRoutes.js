import express from "express";
import { createMember, getMembers, updateMember, deleteMember, getMemberById, renewMember, getExpiringSoonMembers, getMyMembership } from "../controllers/memberController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", protect, authorize("admin", "trainer"), getMembers);//admin and trainer
router.get("/me", protect, getMyMembership); // any logged-in user
router.get("/expiring-soon", protect, authorize("admin", "trainer"), getExpiringSoonMembers);//admin and trainer - list members whose membership is expiring soon
router.get("/:id", protect, authorize("admin", "trainer"), getMemberById);//admin and trainer
router.post("/", protect, authorize("admin"), createMember);//admin only
router.put("/:id", protect, authorize("admin"), updateMember);//admin only
router.put("/:id/renew", protect, authorize("admin"), renewMember);//admin only - renew membership
router.delete("/:id", protect, authorize("admin"), deleteMember);//admin only

export default router;