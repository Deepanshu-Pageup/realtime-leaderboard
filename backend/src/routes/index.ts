import { Router } from "express";
import env from "../config/env.js";
import type { ApiResponse } from "../lib/api-response.js";
import healthRouter from "../modules/health/health.routes.js";
import leaderboardRouter from "../modules/leaderboard/leaderboard.routes.js";
import realtimeRouter from "./realtime.routes.js";

const router = Router();
const apiVersion = env.API_VERSION;
const welcomeMessage = "Welcome to the Realtime Leaderboard API";

router.get("/", (_req, res) => {
  res.send(welcomeMessage);
});

router.get(`/api/${apiVersion}`, (_req, res) => {
  res.json({
    success: true,
    message: welcomeMessage,
    data: { version: apiVersion },
  } satisfies ApiResponse<{ version: string }>);
});

// Unversioned on purpose: the realtime client SDK posts to this fixed path.
router.use("/api/realtime", realtimeRouter);
router.use("/health", healthRouter);
router.use(`/api/${apiVersion}/leaderboards`, leaderboardRouter);

export default router;
