import { createHmac } from "node:crypto";
import env from "../../config/env.js";

const PUBLISH_TIMEOUT_MS = 5000;

export interface PublishRealtimeEventInput {
  channel: string;
  event: string;
  data: unknown;
  /** Socket that triggered the change; the realtime-server skips it when broadcasting. */
  excludeSocketId?: string;
}

export class RealtimePublishError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly responseBody?: string,
  ) {
    super(message);
    this.name = "RealtimePublishError";
  }
}

/**
 * Broadcasts an event to every socket subscribed to `channel` on the realtime-server.
 * Throws RealtimePublishError on a network failure, a timeout or a non-2xx response.
 */
export async function publishRealtimeEvent({
  channel,
  event,
  data,
  excludeSocketId,
}: PublishRealtimeEventInput): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${env.REALTIME_API_URL}/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-app-key": env.REALTIME_APP_KEY,
        "x-app-secret": env.REALTIME_APP_SECRET,
      },
      body: JSON.stringify({
        channel,
        event,
        data,
        ...(excludeSocketId ? { excludeSocketId } : {}),
      }),
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    });
  } catch (error) {
    throw new RealtimePublishError(
      `Failed to reach realtime-server publishing "${event}" to "${channel}"`,
      undefined,
      error instanceof Error ? error.message : String(error),
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new RealtimePublishError(
      `Realtime-server rejected "${event}" on "${channel}" with ${response.status}`,
      response.status,
      body,
    );
  }
}

/**
 * Signs a private channel subscription for one socket, in the format the
 * realtime-server verifies: hex HMAC-SHA256(appSecret, "socketId:channel").
 */
export function signChannelAuth(socketId: string, channel: string): string {
  return createHmac("sha256", env.REALTIME_APP_SECRET)
    .update(`${socketId}:${channel}`)
    .digest("hex");
}
