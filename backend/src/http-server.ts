import { createServer } from "node:http";
import app from "./app.js";
import env from "./config/env.js";
import { connectDatabase } from "./infrastructure/database/prisma.js";

export const httpServer = createServer(app);

export async function startHttpServer(): Promise<void> {
  try {
    await connectDatabase();

    httpServer.listen(env.PORT, () => {
      const address = httpServer.address();
      console.log(
        "Server is listening on",
        typeof address === "object" ? address?.port : address,
      );
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}
