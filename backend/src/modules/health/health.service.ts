import { prisma } from "../../infrastructure/database/prisma.js";
import { pingRedis, redis } from "../../infrastructure/redis/redis.js";

const probeTimeoutMs = 2_000;
export let isShuttingDown = false;

export function beginShutdown(): void {
  isShuttingDown = true;
}

// A timeout ends the HTTP wait. Share the database query until it actually settles.
let databaseProbe: Promise<unknown> | undefined;

export async function isReady(): Promise<boolean> {
  if (isShuttingDown || !redis.isReady) return false;

  databaseProbe ??= prisma.$queryRaw`SELECT 1`.finally(() => {
    databaseProbe = undefined;
  });

  let timer: NodeJS.Timeout | undefined;
  try {
    const deadline = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), probeTimeoutMs);
    });
    const probes = Promise.all([databaseProbe, pingRedis(probeTimeoutMs)]);
    return await Promise.race([probes.then(() => !isShuttingDown && redis.isReady), deadline]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
