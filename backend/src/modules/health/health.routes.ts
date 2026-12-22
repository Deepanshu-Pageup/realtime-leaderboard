import { Router } from "express";
import { isReady } from "./health.service.js";

const router = Router();

router.get("/live", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ status: "alive" });
});

router.get("/ready", async (_req, res) => {
  const ready = await isReady();
  res.set("Cache-Control", "no-store").status(ready ? 200 : 503)
    .json({ status: ready ? "ready" : "unavailable" });
});

export default router;
