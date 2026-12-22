import { RealtimeClient, SUBSCRIPTION_ERROR } from "./websocket";

// Must match backend/src/modules/leaderboard/leaderboard.service.ts.
export const leaderboardChannel = (leaderboardId: string) => `leaderboard-${leaderboardId}`;
export const SCORE_UPDATED = "score-updated";

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  score: number;
}

export interface ScoreUpdate {
  leaderboardId: string;
  entry: LeaderboardEntry;
  top: LeaderboardEntry[];
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

let client: RealtimeClient | null = null;

/** One shared connection per browser tab. Call only in client components or effects. */
export function getRealtimeClient(): RealtimeClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_REALTIME_WS_URL;
    const appKey = process.env.NEXT_PUBLIC_REALTIME_APP_KEY;
    if (!url || !appKey) {
      throw new Error("Set NEXT_PUBLIC_REALTIME_WS_URL and NEXT_PUBLIC_REALTIME_APP_KEY");
    }
    client = new RealtimeClient({ url, appKey, authEndpoint: `${API_URL}/api/realtime/auth` });
  }
  return client;
}

/**
 * Calls onUpdate with each score change on a leaderboard. Returns a cleanup function,
 * so in React: useEffect(() => subscribeToLeaderboard(id, setUpdate), [id]).
 */
export function subscribeToLeaderboard(
  leaderboardId: string,
  onUpdate: (update: ScoreUpdate) => void,
): () => void {
  const realtime = getRealtimeClient();
  const channel = realtime.subscribe(leaderboardChannel(leaderboardId));
  const unbindUpdate = channel.bind<ScoreUpdate>(SCORE_UPDATED, onUpdate);
  const unbindError = channel.bind(SUBSCRIPTION_ERROR, (error) => {
    console.error(`Could not subscribe to leaderboard ${leaderboardId}`, error);
  });

  return () => {
    unbindUpdate();
    unbindError();
    channel.unsubscribe();
  };
}

export async function fetchLeaderboard(leaderboardId: string, limit = 10): Promise<LeaderboardEntry[]> {
  const response = await fetch(`${API_URL}/api/v1/leaderboards/${encodeURIComponent(leaderboardId)}?limit=${limit}`);
  if (!response.ok) throw new Error(`Fetching leaderboard failed with ${response.status}`);
  const body = (await response.json()) as { data: { entries: LeaderboardEntry[] } };
  return body.data.entries;
}

/** Submits a score. Passing this tab's socket id stops the server echoing the update back to it. */
export async function submitScore(leaderboardId: string, playerId: string, score: number): Promise<ScoreUpdate> {
  const socketId = client?.currentSocketId;
  const response = await fetch(`${API_URL}/api/v1/leaderboards/${encodeURIComponent(leaderboardId)}/scores`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, score, ...(socketId ? { socketId } : {}) }),
  });
  if (!response.ok) throw new Error(`Submitting score failed with ${response.status}`);
  const body = (await response.json()) as { data: ScoreUpdate };
  return body.data;
}
