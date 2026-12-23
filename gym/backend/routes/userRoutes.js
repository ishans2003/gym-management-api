import express from "express";
import { getUsers, updateUserRole } from "../controllers/userController.js";
import { authorize, protect } from "../middleware/authMiddleware.js";

const router = express.Router();
router.use(protect, authorize("admin")); // every route here is admin-only

router.get("/", getUsers); // list accounts: ?role=trainer&search=&page=&limit=
router.put("/:id/role", updateUserRole); // { role: "member" | "trainer" | "admin" }

export default router;
