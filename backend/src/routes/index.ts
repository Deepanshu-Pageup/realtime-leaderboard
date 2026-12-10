import { Router } from "express";
import env from "../config/env.js";
import type { ApiResponse } from "../lib/api-response.js";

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

export default router;
