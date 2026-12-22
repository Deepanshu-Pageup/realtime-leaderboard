import { createServer } from "node:http";
import app from "./app.js";
import { beginShutdown, isShuttingDown } from "./modules/health/health.service.js";
import env from "./config/env.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "./infrastructure/database/prisma.js";
import { connectRedis, disconnectRedis } from "./infrastructure/redis/redis.js";

export const httpServer = createServer(app);

export async function startHttpServer(): Promise<void> {
  try {
    await connectDatabase();
    await connectRedis();

    httpServer.listen(env.PORT, () => {
      const address = httpServer.address();
      console.log(
        "Server is listening on",
        typeof address === "object" ? address?.port : address,
      );
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    // A dependency that did connect (e.g. the database when Redis fails) is closed before exiting.
    await Promise.allSettled([disconnectRedis(), disconnectDatabase()]);
    process.exit(1);
  }
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;

  beginShutdown();
  console.log(`${signal} received, shutting down`);

  const force = setTimeout(() => {
    console.error("Shutdown timed out, forcing exit");
    process.exit(1);
  }, 10_000);
  force.unref();

  try {
    await new Promise<void>((res, rej) =>
      httpServer.close((err) => (err ? rej(err) : res())),
    );
    await Promise.allSettled([disconnectRedis(), disconnectDatabase()]);
    process.exit(0);
  } catch (error) {
    console.error("Error during shutdown:", error);
    process.exit(1);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
