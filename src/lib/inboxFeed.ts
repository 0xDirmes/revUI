import { getInbox, type Inbox } from "./api.ts";

// One inbox feed per tab, shared by the inbox page, the unread badge and stack
// navigation. A refresh reads the inbox, then keeps asking for the next GitHub
// completion while any repository is checking, so every listener sees each
// repository land as it does. Reads run one at a time, so an older answer can
// never replace a newer one.
type Listener = { data: (inbox: Inbox) => void; error?: (e: Error) => void };

export function createInboxFeed(read: (since?: number) => Promise<Inbox>) {
  const listeners = new Set<Listener>();
  let latest: Inbox | null = null;
  let running = false;

  async function follow() {
    running = true;
    try {
      let since: number | undefined;
      for (;;) {
        const inbox = await read(since);
        latest = inbox;
        for (const l of listeners) l.data(inbox);
        if (listeners.size === 0 || !inbox.repos?.some((r) => r.state === "checking")) return;
        since = inbox.version;
      }
    } catch (e) {
      for (const l of listeners) l.error?.(e instanceof Error ? e : new Error(String(e)));
    } finally {
      running = false;
    }
  }

  return {
    // Reads now, unless a read is already running: every listener gets its answers.
    refresh() {
      if (!running) void follow();
    },
    // Hands a new listener the latest answer at once. Returns the unsubscribe.
    subscribe(data: Listener["data"], error?: Listener["error"]): () => void {
      const listener = { data, error };
      listeners.add(listener);
      if (latest) data(latest);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const inboxFeed = createInboxFeed(getInbox);
