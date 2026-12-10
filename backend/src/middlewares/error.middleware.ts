import type { NextFunction, Request, Response } from "express";
import env from "../config/env.js";
import { ApiError } from "../shared/errors/app-error.js";

export const errorMiddleWare = (error: unknown, _req: Request, res: Response, next: NextFunction) => {
  // Express's default handler can log the stack even after the response has started.
  if (res.headersSent) {
    if (env.NODE_ENV === "production") {
      console.error("Request failed after headers were sent");
      res.destroy();
      return;
    }
    return next(error);
  }

  // Express's JSON parser marks malformed input with entity.parse.failed.
  // Return the submitted text and parser message so the client can correct the request.
  if (error instanceof SyntaxError && "type" in error && error.type === "entity.parse.failed") {
    res.status(400).json({
      success: false,
      code: "INVALID_JSON",
      message: error.message,
      details: "body" in error ? { value: error.body } : undefined,
    });
    return;
  }

  if (!(error instanceof ApiError)) {
    // Other client errors, such as an oversized body (413), keep their status through Express.
    if (error instanceof Error && "status" in error && typeof error.status === "number"
      && error.status >= 400 && error.status < 500) {
      return next(error);
    }

    // Keep the stack available for local debugging and omit it from production logs.
    if (env.NODE_ENV === "production") {
      console.error("Unexpected request error");
    } else {
      console.error("Unexpected request error", error);
    }
    res.status(500).json({
      success: false,
      code: "INTERNAL_SERVER_ERROR",
      message: "Internal server error",
    });
    return;
  }

  // An ApiError carries the status, code, and details chosen by the application for the client.
  res.status(error.statusCode).json({
    success: false,
    code: error.code,
    message: error.message,
    details: error.details,
  });
};
