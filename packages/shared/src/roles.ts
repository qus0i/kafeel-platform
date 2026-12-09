import { z } from "zod";

/** The three kinds of account on the platform. Each maps to one app variant. */
export const ROLES = ["sponsor", "worker", "admin"] as const;

export const roleSchema = z.enum(ROLES);

export type Role = z.infer<typeof roleSchema>;
