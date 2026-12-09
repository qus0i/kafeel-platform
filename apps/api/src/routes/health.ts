import type { HealthResponse } from "@kafeel/shared";
import { Hono } from "hono";

export function healthRoutes(version: string) {
  return new Hono().get("/", (c) =>
    c.json({
      status: "ok",
      service: "api",
      version,
      time: new Date().toISOString(),
    } satisfies HealthResponse),
  );
}
