import type { Tx } from "../../db/client";

export type LinkEndedHandler = (
  tx: Tx,
  link: { id: string; workerId: string; sponsorId: string },
) => Promise<void>;

const handlers: LinkEndedHandler[] = [];

/**
 * Modules that keep worker data for a link register here; endLink calls every
 * handler inside its transaction, so the link ends and the data goes together
 * (contract 12.6).
 */
export function onLinkEnded(handler: LinkEndedHandler) {
  handlers.push(handler);
}

export async function runLinkEnded(
  tx: Tx,
  link: { id: string; workerId: string; sponsorId: string },
) {
  for (const h of handlers) await h(tx, link);
}
