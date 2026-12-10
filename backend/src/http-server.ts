import { createServer } from "node:http";
import app from "./app.js";
import env from "./config/env.js";

export const httpServer = createServer(app);

export function startHttpServer(): void {
  httpServer.listen(env.PORT, () => {
    const address = httpServer.address();
    console.log("Server is listening on", typeof address === "object" ? address?.port : address);
  });
}
