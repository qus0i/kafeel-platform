import { type HealthResponse, healthResponseSchema } from "@kafeel/shared";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_URL}/health`);
  if (!res.ok) throw new Error(`API responded ${res.status}`);
  return healthResponseSchema.parse(await res.json());
}
