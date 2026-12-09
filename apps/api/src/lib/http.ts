import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";

/** Parses the JSON body with a shared Zod schema; 400 with the issues if it does not match. */
export async function parseJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest("invalid_json");
  }
  return parseWith(schema, raw);
}

export function parseWith<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HTTPException(400, {
      res: Response.json(
        {
          error: "validation_failed",
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        { status: 400 },
      ),
    });
  }
  return parsed.data;
}

/** An error the client can act on: `{ error: code }` with the given status. */
export class ApiError extends HTTPException {
  constructor(
    status: 400 | 403 | 404 | 409 | 410 | 503,
    readonly code: string,
  ) {
    super(status, { res: Response.json({ error: code }, { status }) });
  }
}

export const badRequest = (code: string) => new ApiError(400, code);
export const notFound = (code = "not_found") => new ApiError(404, code);
export const conflict = (code: string) => new ApiError(409, code);
