import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { httpServer, startHttpServer } from "../../src/http-server.ts";
import { redis } from "../../src/infrastructure/redis/redis.ts";

const signal = process.argv[2] ?? "SIGINT";
assert.ok(["SIGINT", "SIGTERM"].includes(signal), "Use SIGINT or SIGTERM");

const listening = once(httpServer, "listening");
await startHttpServer();
await listening;
assert.equal(await redis.ping(), "PONG");

// An empty, unique list makes BLPOP wait for its timeout without creating data.
let replyReceived = false;
let connectionClosed = false;
redis.once("end", () => { connectionClosed = true; });
const pending = redis.blPop(`test:shutdown:${randomUUID()}`, 1).then((reply) => {
  assert.equal(reply, null);
  replyReceived = true;
});
// Surface a rejected command even if the shutdown handler exits immediately.
pending.catch((error) => console.error("BLPOP failed", error));
await new Promise((resolve) => setImmediate(resolve));
assert.equal(replyReceived, false, "BLPOP must still be pending at shutdown");

// The application calls process.exit(), so the final checks must be synchronous.
process.once("exit", (code) => {
  assert.equal(code, 0, "Shutdown must finish before the force-exit deadline");
  assert.ok(replyReceived, "Redis must deliver the pending BLPOP reply");
  assert.ok(connectionClosed, "The client must emit end");
  assert.equal(redis.isOpen, false);
  assert.equal(httpServer.listening, false);
  console.log(`PASS: ${signal} drained the Redis command and closed the connection`);
});

if (process.platform === "win32") {
  process.emit(signal);
} else {
  process.kill(process.pid, signal);
}
