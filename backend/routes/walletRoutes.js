import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  claimDaily,
  claimWelcome,
  promotions,
  balance,
} from "../controllers/walletController.js";

const router = Router();
router.use(requireAuth);

router.get("/promotions", promotions);
router.post("/claim-daily", claimDaily);
router.post("/claim-welcome", claimWelcome);
router.get("/balance", balance);

export default router;