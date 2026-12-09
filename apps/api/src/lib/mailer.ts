import type { Env } from "../env";

export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Sends one email. Implementations throw on failure. */
export type Mailer = (email: Email) => Promise<void>;

const RESEND_URL = "https://api.resend.com/emails";

/**
 * Resend in staging/production. Without RESEND_API_KEY the code is printed to
 * the API log in development (so sign-up and reset can be tried locally) and
 * refused anywhere else, so a missing key is noticed instead of silently
 * dropping password resets.
 */
export function createMailer(
  env: Pick<Env, "RESEND_API_KEY" | "EMAIL_FROM" | "NODE_ENV">,
  fetchFn: typeof fetch = fetch,
): Mailer {
  const { RESEND_API_KEY: key, EMAIL_FROM: from } = env;
  if (!key || !from) {
    return async (email) => {
      if (env.NODE_ENV === "development") {
        console.log(`[mail] to=${email.to} subject=${email.subject}\n${email.text}`);
        return;
      }
      throw new Error("Email is not configured (RESEND_API_KEY and EMAIL_FROM)");
    };
  }
  return async (email) => {
    const res = await fetchFn(RESEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text }),
    });
    if (!res.ok) throw new Error(`Resend refused the email: ${res.status} ${await res.text()}`);
  };
}
