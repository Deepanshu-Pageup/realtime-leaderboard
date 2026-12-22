# Study notes · Redis client configuration with node-redis v5

## What does the client need to decide?

**A Redis client is a long-lived connection, not a request.** Each setting answers a question about what should happen when that connection is slow, missing or closing.

| Question | Setting or code in this repo | Answer chosen here |
| --- | --- | --- |
| Where is Redis? | `url: env.REDIS_URL` | One URL, validated at startup. |
| How long can a connection attempt take? | `socket.connectTimeout: 5000` | Give up on one attempt after 5 seconds. |
| What if Redis is down at startup? | `reconnectStrategy` with `hasBeenReady` | Retry 5 times, then fail startup. |
| What if Redis drops later? | `reconnectStrategy` after the first `ready` | Retry forever, waiting up to about 3 seconds between attempts. |
| What happens to commands while disconnected? | `disableOfflineQueue: true` | Reject them immediately. |
| How do we know Redis can answer? | `pingRedis()` | Send `PING` and expect `PONG` within 2 seconds. |
| How do we stop? | `disconnectRedis()` | `close()` when ready, `destroy()` otherwise. |

## Connected, ready and open

node-redis reports two flags. They differ during connection and reconnection.

| Flag | True when | Use it for |
| --- | --- | --- |
| `redis.isOpen` | The client has started connecting and has not been closed. It stays true while reconnecting. | Checking whether `connect()` was called and not yet undone. |
| `redis.isReady` | The socket is connected and the client can send commands. | Deciding whether commands can run now. |

The events follow the same lifecycle: `connect` (socket open) → `ready` (commands allowed) → `reconnecting` / `error` when the socket drops → `end` after closing.

> **Quick check:** During a reconnect, `isOpen` is `true` and `isReady` is `false`. Which one should a readiness endpoint (LB-107) report? `isReady`, plus a `PING`, because an open client may still be unable to run commands.

## Why reject commands while offline?

By default node-redis keeps commands sent while disconnected in an **offline queue** and runs them after reconnecting. This repo turns that off.

| | Offline queue on (default) | Offline queue off (this repo) |
| --- | --- | --- |
| Command during an outage | Waits, possibly for minutes. | Rejects at once with `The client is offline`. |
| HTTP request using Redis | Hangs until Redis returns or the client times out. | Fails fast; the error middleware can answer 500 or 503. |
| Memory during a long outage | The queue keeps growing. | Nothing accumulates. |
| Writes after recovery | Old writes run late, possibly out of order with newer data. | Nothing stale replays. |

The cost: the caller must handle the rejection. For a ranking projection, that fits the roadmap. PostgreSQL holds the truth, and Redis can be rebuilt (LB-506).

## Implementation walkthrough

### 1. Validate `REDIS_URL`

In [env.ts](../../../backend/src/config/env.ts), Zod requires a valid URL starting with `redis:` (plain TCP) or `rediss:` (TLS). A typo fails at startup instead of on the first command.

```ts
REDIS_URL: z.string().url("REDIS_URL must be valid url").refine(
  (url) => url.startsWith('redis:') || url.startsWith('rediss:'),
  "REDIS_URL must start with redis: or rediss:",
),
```

### 2. Create one shared client

[redis.ts](../../../backend/src/infrastructure/redis/redis.ts) creates the client once at module level and exports it. Every import gets the same connection. Do not create a client per request: each one opens a new TCP connection.

### 3. Write the reconnect strategy

node-redis calls `reconnectStrategy(retries)` after every failed or lost connection. `retries` counts attempts and starts at 0. The return value decides what happens next.

| Return value | Meaning |
| --- | --- |
| A number | Wait that many milliseconds, then try again. |
| `false` | Stop reconnecting quietly. Used during shutdown. |
| An `Error` | Stop reconnecting and reject `connect()` with a `ReconnectStrategyError` wrapping it. |

```ts
reconnectStrategy: (retries) => {
    if (isShuttingDown) return false;
    if (!hasBeenReady && retries >= 5) {
        return new Error('Redis startup retries exhausted');
    }
    const maxJitter = 100;
    const baseDelay = Math.min((retries + 1) * 100, 3000 - maxJitter);
    return baseDelay + Math.floor(Math.random() * (maxJitter + 1));
}
```

- **Startup vs runtime.** `hasBeenReady` becomes true on the first `ready` event. Before that, a missing Redis is a configuration problem, so startup gives up after 5 retries. After that, an outage is usually temporary, so the client keeps trying.
- **Linear backoff with a cap.** Delays grow 100, 200, 300 ms… up to 2900 ms. The cap keeps recovery quick once Redis returns.
- **Jitter.** Up to 100 ms of randomness spreads out reconnects when many server instances lose Redis at the same moment.

### 4. Always listen for `error`

The client is an `EventEmitter`. **An `error` event with no listener crashes the Node process.** The `redis.on('error', …)` handler logs connection failures, which lets the reconnect strategy do its job. The other listeners only log lifecycle changes.

### 5. Connect once, then prove it with `PING`

`connectRedis()` stores the pending `connect()` promise in `connectionPromise`. A second call made while the first is still connecting reuses that promise instead of opening another connection.

A connected socket does not prove Redis can serve commands. It may be loading data, paused or overloaded. `pingRedis()` races `PING` against a timer:

```ts
const reply = await Promise.race([redis.ping(), timeout]);
if (reply !== "PONG") throw new Error(`Unexpected Redis PING reply: ${reply}`);
```

The `finally` block clears the timer so it cannot keep the process alive. node-redis cannot cancel a command already sent, so the timeout stops **waiting** and does not stop the command.

**Detail to notice:** a concurrent second caller receives `connectionPromise` directly and returns once the socket is ready, before the first caller's `PING` finishes. At startup only one caller exists, so this does not matter yet.

### 6. Close cleanly: `close()` vs `destroy()`

| Method | Behaviour | When `disconnectRedis()` uses it |
| --- | --- | --- |
| `close()` | Stops accepting new commands, waits for replies to commands already sent, then closes. | The client is ready. |
| `destroy()` | Drops the socket now. Pending commands reject. | The client is still connecting or reconnecting, or `close()` threw. |

`disconnectRedis()` sets `isShuttingDown` first. The reconnect strategy then returns `false`, so closing the socket does not trigger a reconnect.

### 7. Wire it into startup and shutdown

In [http-server.ts](../../../backend/src/http-server.ts), the server connects PostgreSQL, then Redis, and listens only after both succeed. If either fails, it closes whatever did connect and exits with code 1. On `SIGINT` or `SIGTERM` it stops accepting HTTP connections, then closes both clients with `Promise.allSettled`, so one failure does not skip the other.

```ts
await Promise.allSettled([disconnectRedis(), disconnectDatabase()]);
```

## Trace a few situations

These results were observed against a local WSL Redis while verifying LB-106.

| Situation | What happened |
| --- | --- |
| Normal start | `Redis socket connected` → `Redis client ready` → `Redis connection verified.` → server listens. |
| Redis not running at startup | 6 connection errors with 5 `reconnecting` lines between them, then `ReconnectStrategyError: Redis startup retries exhausted` and exit code 1. |
| Redis paused (`CLIENT PAUSE 3000 ALL`), `PING` with a 500 ms limit | Rejected after about 503 ms with `Redis PING timed out after 500ms`; `PING` worked again after the pause. |
| Server kills the client connection (`CLIENT KILL TYPE normal`) | `Socket closed unexpectedly` → `reconnecting` → `ready`. The next `PING` returned `PONG`. |
| Redis stopped while the app runs; `SET` sent | Rejected within about 1 ms with `The client is offline`. The client kept retrying and became ready when Redis restarted. |
| `disconnectRedis()` while a 0.6 s `BLPOP` is in flight | The `BLPOP` returned its reply (`null`) after about 611 ms, then the connection closed. No reconnect followed. |

## Practice basic Redis commands in `redis-cli`

With your local development Redis server running, open a terminal and run `redis-cli`. In the session below, `practice:player:alice` is the **key** (the name Redis looks up) and `Alice` is its **value** (the string Redis stores).

| Command | Purpose | Time complexity |
| --- | --- | --- |
| `PING` | Check whether Redis can answer a command. | O(1) |
| `SET key value` | Store a string, replacing any previous value. | O(1) |
| `GET key` | Read a string. A missing key returns `(nil)`. | O(1) |
| `DEL key [key ...]` | Delete keys and return the number removed. | O(N) for string keys |
| `EXISTS key [key ...]` | Count how many of the supplied keys exist. | O(N) |
| `EXPIRE key seconds` | Set a key to expire after the given number of seconds. | O(1) |
| `TTL key` | Read the remaining time to live in seconds. | O(1) |

For `DEL` and `EXISTS`, **N** counts the keys in the command. Checking one key or deleting one string key takes O(1). Deleting a collection such as a Sorted Set can also take time proportional to its number of members.

Run each line at the Redis prompt. Before each `TTL`, predict whether the key exists and whether it has an expiration.

```text
PING
SET practice:player:alice Alice
GET practice:player:alice
EXISTS practice:player:alice
TTL practice:player:alice
EXPIRE practice:player:alice 60
TTL practice:player:alice
DEL practice:player:alice
TTL practice:player:alice
```

`PING` should return `PONG`. After `SET` returns `OK`, `GET` should return `"Alice"` and `EXISTS` should return `1`.

| When you run `TTL` | Expected reply | Meaning |
| --- | --- | --- |
| Just after `SET` | `-1` | The key exists with no expiration. |
| Just after `EXPIRE` | A number near `60` | The key has this many seconds left. |
| After `DEL` or expiration | `-2` | The key is missing. |

**Quick check.** What happens if you wait more than 60 seconds after `EXPIRE` before running `DEL`? Redis expires the key, so `DEL` returns `0` and `GET` returns `(nil)`.

## Practice: Sorted Set commands in `redis-cli`

Leaderboards in Phase 5 are Sorted Sets: each **member** (a user ID) has a numeric **score**, and Redis keeps members ordered by score. Predict each result before running it.

```text
ZADD lb:demo 100 alice 250 bob 175 carol
ZREVRANGE lb:demo 0 -1 WITHSCORES      # highest first
ZREVRANK lb:demo carol                 # zero-based: what rank does the UI show?
ZSCORE lb:demo bob
ZINCRBY lb:demo 50 alice               # run it twice: is that safe on a retried request? (see LB-505)
ZADD lb:demo GT 90 bob                 # does bob's score change?
ZADD lb:demo GT 300 bob
ZADD lb:demo 175 dave                  # tie with carol: who ranks higher, and why?
ZCARD lb:demo
DEL lb:demo
```

> **Quick check:** Why is `ZINCRBY` risky when a client retries a request, while `ZADD … GT` with a best score is not? `ZINCRBY` adds again on every retry. `ZADD GT` with the same value changes nothing the second time, so it is idempotent.
