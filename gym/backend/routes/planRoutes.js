import express from "express";
import { createPlan, getPlans, updatePlan, deletePlan } from "../controllers/PlanController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", protect, getPlans);//any logged-in user
router.post("/", protect, authorize("admin"), createPlan);//admin only
router.put("/:id", protect, authorize("admin"), updatePlan);//admin only
router.delete("/:id", protect, authorize("admin"), deletePlan);//admin only

export default router;
