import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import type { InboxRow } from "../lib/api";
import { inboxFeed } from "../lib/inboxFeed";
import { groupInbox } from "../lib/inboxStacks";

// The ← and → shortcuts drive the links from the single listener in App. Each
// does what a click does and does nothing at the stack's ends.
export type StackHandle = { next: () => void; prev: () => void };

const href = (row: InboxRow) => `/?pr=${row.prKey}`;

// Previous/next PR in this PR's stack, as the inbox groups it. Hidden when the
// PR isn't stacked (or the inbox can't be read). It fills in as GitHub lists the
// stack's repository.
export function StackNav({ prKey, ref }: { prKey: string; ref?: Ref<StackHandle> }) {
  const [stack, setStack] = useState<InboxRow[]>([]);
  useEffect(() => {
    const unsubscribe = inboxFeed.subscribe(({ rows }) =>
      setStack(groupInbox(rows).find((g) => g.rows.some((r) => r.prKey === prKey))?.rows ?? []),
    );
    inboxFeed.refresh();
    return unsubscribe;
  }, [prKey]);
  const i = stack.findIndex((r) => r.prKey === prKey);
  const go = (row: InboxRow | undefined) => {
    if (row) window.location.href = href(row);
  };
  useImperativeHandle(ref, () => ({ next: () => go(stack[i + 1]), prev: () => go(stack[i - 1]) }), [stack, i]);
  if (stack.length < 2) return null;
  const link = (row: InboxRow | undefined, label: string, dir: string) =>
    row ? (
      <a
        href={href(row)}
        title={`${dir}: #${row.number} ${row.title}`}
        aria-label={`${dir} PR in stack`}
        className="rounded px-2 py-0.5 text-fg-secondary hover:bg-canvas-hover hover:text-fg-emphasis"
      >
        {label}
      </a>
    ) : (
      <span className="px-2 py-0.5 text-fg-disabled">{label}</span>
    );
  return (
    <div className="flex items-center gap-1 text-small text-fg-muted" title="Position in stack">
      {link(stack[i - 1], "←", "Previous")}
      <span>
        {i + 1}/{stack.length}
      </span>
      {link(stack[i + 1], "→", "Next")}
    </div>
  );
}
