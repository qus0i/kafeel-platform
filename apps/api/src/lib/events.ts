/**
 * Things that happened, announced after their transaction committed. Modules
 * that react (notifications today) subscribe here instead of being called by
 * the module that owns the change, so links, consent and salary know nothing
 * about push delivery. Handlers run in the background; a failing handler is
 * logged and never fails the request that emitted the event.
 */
export type AppEvents = {
  linked: { linkId: string; sponsorId: string; workerId: string };
  linkEnded: {
    linkId: string;
    sponsorId: string;
    workerId: string;
    endedBy: string;
    /** Set when an account was deleted: its name is gone from the database by now. */
    endedByName?: string;
  };
  consentChanged: { sponsorId: string; workerId: string; granted: boolean };
  salaryRecorded: {
    sponsorId: string;
    workerId: string;
    month: string;
    amountMinor: number;
    currency: string;
  };
  /** A chat message, already shaped for each side (each in their own language). */
  chatMessage: {
    recipientId: string;
    senderId: string;
    senderName: string;
    forRecipient: import("@kafeel/shared").ChatMessage;
    forSender: import("@kafeel/shared").ChatMessage;
  };
  /** A moderator removed a reported chat message. */
  chatMessageRemoved: { linkId: string; messageId: string; sponsorId: string; workerId: string };
  /** A payment succeeded and the sponsor's paid time now runs until `endsAt`. */
  subscriptionActivated: { sponsorId: string; endsAt: Date };
  /** A screen-share session was requested, started, declined or ended. */
  screenSession: { session: import("@kafeel/shared").ScreenSession };
};

type Handler<K extends keyof AppEvents> = (event: AppEvents[K]) => Promise<void>;
const handlers: { [K in keyof AppEvents]?: Handler<K>[] } = {};

/** Subscribes; returns the function that unsubscribes. */
export function on<K extends keyof AppEvents>(kind: K, handler: Handler<K>): () => void {
  if (!handlers[kind]) handlers[kind] = [];
  const list = handlers[kind] as Handler<K>[];
  list.push(handler);
  return () => {
    const i = list.indexOf(handler);
    if (i >= 0) list.splice(i, 1);
  };
}

/** Runs every handler; resolves when all have finished. Callers usually do not wait. */
export async function emit<K extends keyof AppEvents>(kind: K, event: AppEvents[K]) {
  const list = (handlers[kind] ?? []) as Handler<K>[];
  const results = await Promise.allSettled(list.map((h) => h(event)));
  for (const r of results) {
    if (r.status === "rejected") console.error(`[events] ${kind} handler failed`, r.reason);
  }
}
