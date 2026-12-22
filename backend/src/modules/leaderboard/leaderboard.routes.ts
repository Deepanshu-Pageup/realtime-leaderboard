import { Router } from "express";
import { z } from "zod";
import type { ApiResponse } from "../../lib/api-response.js";
import { ApiError } from "../../shared/errors/app-error.js";
import {
  getLeaderboard,
  submitScore,
  type LeaderboardEntry,
  type ScoreUpdate,
} from "./leaderboard.service.js";

const router = Router();

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Use 1-64 letters, digits, '_' or '-'");

const paramsSchema = z.object({ leaderboardId: idSchema });

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

const scoreBodySchema = z.object({
  playerId: idSchema,
  score: z.number().finite(),
  // The submitting client's realtime socket, so it is not sent its own update.
  socketId: z.string().trim().min(1).max(128).optional(),
});

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError("Invalid request", 400, "VALIDATION_ERROR", z.flattenError(result.error).fieldErrors);
  }
  return result.data;
}

router.get("/:leaderboardId", async (req, res) => {
  const { leaderboardId } = parse(paramsSchema, req.params);
  const { limit } = parse(querySchema, req.query);

  const entries = await getLeaderboard(leaderboardId, limit);
  res.json({
    success: true,
    message: "Leaderboard fetched",
    data: { leaderboardId, entries },
  } satisfies ApiResponse<{ leaderboardId: string; entries: LeaderboardEntry[] }>);
});

router.post("/:leaderboardId/scores", async (req, res) => {
  const { leaderboardId } = parse(paramsSchema, req.params);
  const { playerId, score, socketId } = parse(scoreBodySchema, req.body);

  const update = await submitScore({
    leaderboardId,
    playerId,
    score,
    ...(socketId ? { excludeSocketId: socketId } : {}),
  });
  res.status(201).json({
    success: true,
    message: "Score submitted",
    data: update,
  } satisfies ApiResponse<ScoreUpdate>);
});

export default router;
