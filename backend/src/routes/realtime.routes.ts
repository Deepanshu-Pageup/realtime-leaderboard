import { Router, type Request } from "express";
import { z } from "zod";
import { signChannelAuth } from "../infrastructure/realtime/realtime.js";
import { ApiError } from "../shared/errors/app-error.js";

const router = Router();

const authBodySchema = z.object({
  // A colon would let "socketId:channel" be split two ways, so reject it.
  socketId: z.string().trim().min(1).max(128).regex(/^[^:]+$/, "socketId must not contain ':'"),
  channel: z.string().trim().min(1).max(200).startsWith("private-", "Only private-* channels need auth"),
});

/**
 * Decides whether the requester may subscribe to a private channel.
 * The app has no user sessions yet, so every private channel is denied:
 * add the session lookup and per-channel rules here once auth exists
 * (for example, allow "private-user-<id>" only to user <id>).
 */
function canAccessPrivateChannel(_req: Request, _channel: string): boolean {
  return false;
}

router.post("/auth", (req, res) => {
  const parsed = authBodySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError("Invalid realtime auth request", 400, "VALIDATION_ERROR", z.flattenError(parsed.error).fieldErrors);
  }

  const { socketId, channel } = parsed.data;
  if (!canAccessPrivateChannel(req, channel)) {
    throw new ApiError("Not allowed to subscribe to this channel", 403, "CHANNEL_FORBIDDEN");
  }

  res.json({ auth: signChannelAuth(socketId, channel) });
});

export default router;
