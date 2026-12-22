import { createClient } from "redis";
import env from "../../config/env.js";

let hasBeenReady = false;
let isShuttingDown = false;

export const redis = createClient({
    url: env.REDIS_URL,
    disableOfflineQueue: true,
    socket: {
        connectTimeout: 5000,
        reconnectStrategy: (retries) => {
            if(isShuttingDown) {
                return false; // Stop reconnecting if it shutting down
            }

            if (!hasBeenReady && retries >= 5) {
                return new Error('Redis startup retries exhausted');
            }
            const maxJitter = 100;
            const baseDelay = Math.min((retries + 1) * 100, 3000 - maxJitter);
            return baseDelay + Math.floor(Math.random() * (maxJitter + 1));
        }
    },
})

// Event listner

redis.on('connect', () => {
    console.log('Redis socket connected')
});

redis.on('ready', () => {
    hasBeenReady = true;
    console.log('Redis client ready');
});

redis.on('reconnecting', () => {
    console.warn('Redis reconnecting..')
});

redis.on('end', () => {
    console.log('Redis connection closed')
});

redis.on('error', (error) => {
    console.error('Redis client error ',error)
});

let connectionPromise : Promise<void> | null = null;

export async function connectRedis(): Promise<void> {
    if (connectionPromise) return connectionPromise;
    if (redis.isOpen) return;

    hasBeenReady = false;
    isShuttingDown = false;

    connectionPromise = redis
        .connect()
        .then(() => undefined)
        .finally(() => {
            connectionPromise = null
        })

    await connectionPromise;
    await pingRedis();
    console.log("Redis connection verified.");
};

const PING_TIMEOUT_MS = 2000;

// A socket can connect while the server is unable to answer (loading, paused, overloaded),
// so a PING round trip proves Redis can actually serve commands.
// node-redis cannot cancel a command once sent, so the timeout only stops the wait.
export async function pingRedis(timeoutMs: number = PING_TIMEOUT_MS): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Redis PING timed out after ${timeoutMs}ms`)), timeoutMs);
    });

    try {
        const reply = await Promise.race([redis.ping(), timeout]);
        if (reply !== "PONG") {
            throw new Error(`Unexpected Redis PING reply: ${reply}`);
        }
    } finally {
        clearTimeout(timer);
    }
}

export async function disconnectRedis(): Promise<void> {
    isShuttingDown = true;

    if(!redis.isOpen) return;

    try {
        if (redis.isReady) {
            // close() waits for commands already sent to get their replies.
            await redis.close();
        } else {
            // Still connecting or reconnecting: nothing to flush, so drop the socket.
            redis.destroy();
        }
    } catch (error) {
        console.error("Error closing redis cleanly, forcing destroy", error)
        redis.destroy();
    }
}
