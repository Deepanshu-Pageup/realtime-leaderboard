import { publishRealtimeEvent } from "../../infrastructure/realtime/realtime.js";
import { redis } from "../../infrastructure/redis/redis.js";

/** How many top entries a score-updated event carries, so clients can redraw without refetching. */
const BROADCAST_TOP_SIZE = 10;

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  score: number;
}

export interface ScoreUpdate {
  leaderboardId: string;
  /** The player's best score and rank after this submission. */
  entry: LeaderboardEntry;
  top: LeaderboardEntry[];
}

/** Public channel the frontend subscribes to for one leaderboard. */
export const leaderboardChannel = (leaderboardId: string) => `leaderboard-${leaderboardId}`;

export const LEADERBOARD_EVENTS = {
  scoreUpdated: "score-updated",
} as const;

const leaderboardKey = (leaderboardId: string) => `leaderboard:${leaderboardId}`;

export async function getLeaderboard(leaderboardId: string, limit: number): Promise<LeaderboardEntry[]> {
  const rows = await redis.zRangeWithScores(leaderboardKey(leaderboardId), 0, limit - 1, { REV: true });
  return rows.map((row, index) => ({ rank: index + 1, playerId: row.value, score: row.score }));
}

export async function submitScore(input: {
  leaderboardId: string;
  playerId: string;
  score: number;
  excludeSocketId?: string;
}): Promise<ScoreUpdate> {
  const { leaderboardId, playerId, score, excludeSocketId } = input;
  const key = leaderboardKey(leaderboardId);

  // GT keeps each player's best score: a lower submission leaves it unchanged.
  await redis.zAdd(key, { score, value: playerId }, { comparison: "GT" });

  const [bestScore, reverseRank, top] = await Promise.all([
    redis.zScore(key, playerId),
    redis.zRevRank(key, playerId),
    getLeaderboard(leaderboardId, BROADCAST_TOP_SIZE),
  ]);

  const update: ScoreUpdate = {
    leaderboardId,
    entry: { playerId, score: bestScore ?? score, rank: (reverseRank ?? 0) + 1 },
    top,
  };

  // The score is already stored, so a realtime outage must not fail the request;
  // clients that miss the event catch up on their next fetch.
  try {
    await publishRealtimeEvent({
      channel: leaderboardChannel(leaderboardId),
      event: LEADERBOARD_EVENTS.scoreUpdated,
      data: update,
      ...(excludeSocketId ? { excludeSocketId } : {}),
    });
  } catch (error) {
    console.error("Failed to publish leaderboard update", error);
  }

  return update;
}
