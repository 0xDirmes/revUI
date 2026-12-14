import { useId, useRef, useState } from "react";
import type { Overview } from "../types";
import { BlockView } from "./Blocks";
import { Octicon } from "./Octicon";
import { renderInline } from "../lib/inline";

export function OverviewGroups({ groups }: { groups: NonNullable<Overview["sections"][number]["groups"]> }) {
  const panelId = useId();
  const [selected, setSelected] = useState<{ group: number; point: number } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const active = selected && groups[selected.group].points[selected.point];
  function close() {
    setSelected(null);
    trigger.current?.focus();
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(300px,2fr)_minmax(0,3fr)]">
      <div className="min-w-0 space-y-7">
        {groups.map((group, groupIndex) => (
          <section key={group.title}>
            <h3 className="mb-3 font-semibold text-fg-emphasis">{renderInline(group.title)}</h3>
            <ul className="list-disc space-y-3 pl-5 text-body leading-relaxed text-fg-default marker:text-fg-muted">
              {group.points.map((point, pointIndex) => {
                const isActive = selected?.group === groupIndex && selected.point === pointIndex;
                return (
                  <li key={point.label} className={isActive ? "rounded bg-blue-500/10 ring-4 ring-blue-500/10" : ""}>
                    {renderInline(point.text)}{" "}
                    <button
                      type="button"
                      aria-label={`Show code: ${point.label}`}
                      title={`Show code: ${point.label}`}
                      aria-controls={panelId}
                      aria-expanded={isActive}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded align-middle focus-visible:outline-2 focus-visible:outline-blue-400 ${isActive ? "bg-blue-500/20 text-blue-200" : "text-fg-muted hover:bg-canvas-hover hover:text-blue-300"}`}
                      onClick={(event) => {
                        trigger.current = event.currentTarget;
                        setSelected(isActive ? null : { group: groupIndex, point: pointIndex });
                      }}
                    >
                      <Octicon name="code" className="h-4 w-4" />
                    </button>
                    {/* Below xl there is no room for the side panel: the code opens under its claim. */}
                    {isActive && (
                      <div className="mt-2 min-w-0 space-y-3 xl:hidden">
                        {point.evidence.map((block, i) => (
                          <BlockView key={i} block={block} />
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <aside
        id={panelId}
        aria-label="Code for selected overview point"
        className="hidden min-w-0 rounded-lg border border-border-default bg-canvas-subtle xl:sticky xl:top-4 xl:block"
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-default p-3">
          <div aria-live="polite">
            <p className="text-small font-medium uppercase tracking-wider text-fg-muted">Code</p>
            {selected && active && (
              <>
                <h3 className="mt-1 text-body font-semibold text-fg-emphasis">
                  {renderInline(groups[selected.group].title)}
                </h3>
                <p className="mt-1 text-small text-fg-muted">{renderInline(active.label)}</p>
              </>
            )}
          </div>
          {active && (
            <button
              type="button"
              aria-label="Close code panel"
              title="Close code panel"
              onClick={close}
              className="rounded p-1 text-fg-muted hover:bg-canvas-hover hover:text-fg-emphasis"
            >
              <Octicon name="x" />
            </button>
          )}
        </div>
        <div className="max-h-[65vh] overflow-auto p-3">
          {active ? (
            <div key={`${selected!.group}:${selected!.point}`} className="space-y-3">
              {active.evidence.map((block, i) => (
                <BlockView key={i} block={block} />
              ))}
            </div>
          ) : (
            <p className="text-body leading-relaxed text-fg-muted">
              Select a <Octicon name="code" className="inline h-4 w-4 align-middle" /> beside a bullet to inspect its
              code.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
