import { createClient } from "redis";
import env from "../../config/env.js";
import { error } from "node:console";

export const redis = createClient({
    url: env.REDIS_URL,
    socket: {
        connectTimeout: 5000, // 5 second inital timout
        reconnectStrategy: (retires) => {
            if(retires > 18) {
                console.log('Redis max reconnection attempts reached');
                return new Error('Redis reconnection exhausted');
            }
            const delay = Math.min(retires * 100 , 3000);
            return delay;
        }
    },
})

// Event listner

redis.on('connect', () => {
    console.log('Redis socket connected')
});

redis.on('ready', () => {
    console.log('Redis client ready to connection')
});

redis.on('reconnecting', () => {
    console.warn('Redis reconnecting..')
});

redis.on('end', () => {
    console.log('Redis connection closed')
});

redis.on('error', () => {
    console.error('Redis client error ',error)
});

let connectionPromise : Promise<void> | null = null;

export async function connectRedis(): Promise<void> {
    if(redis.isOpen) return;

    if(!connectionPromise) {
        connectionPromise = redis
        .connect()
        .then(() => undefined)
        .finally(() => {
            connectionPromise = null
        })
    };

    await connectionPromise;
};

export async function disconnectRedis(): Promise<void> {
    if(!redis.isOpen) return;
    await redis.quit()
}