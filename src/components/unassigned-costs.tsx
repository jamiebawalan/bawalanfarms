"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Button, Card, Chip, ChipGroup, Empty, Money, Note, Stat, StatGrid } from "./ui";
import { formatDate } from "@/lib/domain/dates";
import { formatPeso } from "@/lib/domain/money";
import { splitByArea } from "@/lib/domain/split";
import { FARM_WIDE_REASONS, type FarmWideReason, type Plot, type PlotArea } from "@/lib/domain/types";
import { plotChoicesOn, type UnassignedCost } from "@/lib/domain/unassigned";

const entriesOf = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

/**
 * One unassigned cost at a time, with the plots to tap.
 *
 * One at a time because that is how the question is actually answered. A list
 * of a hundred and thirty rows each with eighteen plot chips is a wall, and
 * the way through a wall is to be shown the next brick: here is ₱5,000 of
 * fertiliser from the third of March, whose was it. Answering it brings up the
 * next one with the plots already in front of you.
 *
 * Nothing is lost by stopping. Every answer is saved as it is given, so
 * closing the phone after four of them has cleared four.
 */
export function UnassignedCosts({
  costs, plots, areas, orphanCentavos, importedCentavos,
}: {
  costs: UnassignedCost[];
  plots: Plot[];
  /** Effective-dated areas, so each cost is offered the areas of its own date. */
  areas: PlotArea[];
  orphanCentavos: number;
  importedCentavos: number;
}) {
  const router = useRouter();
  const [answered, setAnswered] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const waiting = costs.filter(
    (c) => answered[c.id] === undefined && !skipped.includes(c.id),
  );
  const current = waiting[0] ?? null;
  const doneCount = Object.keys(answered).length;

  // The areas in force on the date of the cost being answered, not today's.
  const choices = useMemo(
    () => plotChoicesOn(plots, areas, current?.date ?? "2015-01-01"),
    [plots, areas, current?.date],
  );

  /*
   * The preview of what tapping Save will write, computed with the same
   * function the server uses. He is approving a split, so he has to be able
   * to see it — and a plot with no surveyed area has to say so here, on the
   * screen, rather than coming back as an error after the tap.
   */
  const preview = useMemo(() => {
    if (current === null || selected.length < 2) return null;
    return splitByArea(
      current.amountCentavos,
      selected.map((id) => {
        const p = choices.find((x) => x.plotId === id)!;
        return { plotId: id, label: p.label, areaSqm: p.areaSqm };
      }),
    );
  }, [current, selected, choices]);

  const answer = async (body: Record<string, unknown>, describe: string) => {
    if (current === null) return;
    setBusy(true);
    setError(null);
    setWarning(null);
    const res = await fetch("/api/costs/unassigned", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expense_id: current.id, ...body }),
    });
    setBusy(false);
    if (!res.ok) {
      const detail = await res.json().catch(() => ({ error: "Could not save" }));
      setError(detail.error ?? "Could not save");
      return;
    }
    const detail = await res.json().catch(() => ({}));
    if (Array.isArray(detail.excluded) && detail.excluded.length > 0) {
      setWarning(
        `${detail.excluded.join(", ")} took no share — no surveyed area on that date.`,
      );
    }
    setAnswered((a) => ({ ...a, [current.id]: describe }));
    setSelected([]);
    // The queue is served by the page, so the counts and the rest of the list
    // come back from the server rather than being guessed at here.
    router.refresh();
  };

  if (costs.length === 0) {
    return (
      <Card title="Costs with no plot">
        <Empty>
          Nothing waiting. Every cost is either on a plot or confirmed as the
          whole farm&apos;s.
        </Empty>
      </Card>
    );
  }

  return (
    <>
      <StatGrid>
        <Stat
          label="No plot at all"
          value={formatPeso(orphanCentavos)}
          hint={entriesOf(costs.filter((c) => c.kind === "orphan").length)}
        />
        <Stat
          label="Whole farm, from the import"
          value={formatPeso(importedCentavos)}
          hint={entriesOf(costs.filter((c) => c.kind === "imported").length)}
        />
      </StatGrid>

      {error === null ? null : <Note tone="danger">{error}</Note>}
      {warning === null ? null : <Note tone="warn">{warning}</Note>}

      {current === null ? (
        <Card title="Nothing left in the queue">
          <Empty>
            {doneCount > 0
              ? `${doneCount} answered. The ones you skipped will be back next time.`
              : "Everything here was skipped. Reload to see them again."}
          </Empty>
        </Card>
      ) : (
        <Card
          title={current.kind === "orphan" ? "No plot at all" : "Whole farm, from the import"}
          action={
            <span className="text-sm text-ink-soft tabular">
              {doneCount + 1} of {doneCount + waiting.length}
            </span>
          }
        >
          <div className="mb-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-lg font-semibold">{current.what}</span>
              <Money centavos={current.amountCentavos} className="text-lg" />
            </div>
            <div className="mt-1 text-sm text-ink-soft">
              {formatDate(current.date)} · {current.category}
              {current.paidTo ? ` · paid to ${current.paidTo}` : ""}
            </div>
            {current.note === null ? null : (
              <p className="mt-2 text-sm">{current.note}</p>
            )}
            {current.kind === "imported" && current.farmWideReason !== null ? (
              <p className="mt-2 text-sm text-ink-soft">
                The import filed this as{" "}
                <strong>
                  {FARM_WIDE_REASONS[current.farmWideReason as FarmWideReason]
                    ?.split(" — ")[0] ?? current.farmWideReason}
                </strong>{" "}
                because the plot column was empty — it was a guess from the
                category, not something anybody wrote down.
              </p>
            ) : null}
          </div>

          <p className="mb-2 text-sm font-semibold">Whose cost was this?</p>
          <ChipGroup>
            {choices.map((p) => (
              <Chip
                key={p.plotId}
                selected={selected.includes(p.plotId)}
                onClick={() =>
                  setSelected((s) =>
                    s.includes(p.plotId)
                      ? s.filter((x) => x !== p.plotId)
                      : [...s, p.plotId],
                  )
                }
              >
                {p.code}
              </Chip>
            ))}
          </ChipGroup>
          <p className="mt-2 text-sm text-ink-soft">
            Tap more than one and it is split between them by area, the way the
            book always did it.
          </p>

          {preview === null ? null : (
            <div className="mt-3 rounded-xl bg-paper-sunk p-3">
              <ul className="space-y-1 text-sm">
                {preview.lines.map((l) => (
                  <li key={l.plotId} className="flex justify-between gap-3">
                    <span>
                      {l.label}{" "}
                      <span className="text-ink-soft">
                        {(l.fraction * 100).toFixed(0)}%
                      </span>
                    </span>
                    <span className="tabular font-semibold">
                      {formatPeso(l.amountCentavos)}
                    </span>
                  </li>
                ))}
              </ul>
              {preview.excluded.length > 0 ? (
                <p className="mt-2 text-sm text-warn">
                  {preview.excluded.map((x) => x.label).join(", ")} cannot take a
                  share — no surveyed area on this date.
                </p>
              ) : null}
            </div>
          )}

          <div className="mt-4 flex flex-col gap-2">
            <Button
              /*
               * A split the server would refuse is not offered. Two plots
               * tapped where only one has a surveyed area is one share, and
               * that is not a split — it is the whole cost on one plot, which
               * he should say on purpose if he means it.
               */
              disabled={
                busy || selected.length === 0 || (preview !== null && preview.lines.length < 2)
              }
              onClick={() =>
                answer(
                  { plot_ids: selected, revision_id: crypto.randomUUID() },
                  selected
                    .map((id) => choices.find((p) => p.plotId === id)?.code ?? "?")
                    .join(", "),
                )
              }
            >
              {busy
                ? "Saving…"
                : selected.length === 0
                  ? "Pick a plot"
                  : preview !== null && preview.lines.length < 2
                    ? "Only one of those has a surveyed area — pick it on its own"
                    : selected.length === 1
                    ? `Put it on ${choices.find((p) => p.plotId === selected[0])?.code}`
                    : // What will actually be written, not what was tapped: a
                      // plot with no surveyed area takes no share, and the
                      // button should not promise it one.
                      `Split across ${preview?.lines.length ?? selected.length} plots`}
            </Button>

            {/*
              * Only for a row that already says whole-farm. An orphan says it
              * belongs to a plot, and turning that into overhead needs a
              * reason picked on the form, where the change is kept in the
              * revision history rather than done by a queue.
              */}
            {current.kind === "imported" ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => answer({ confirm_farm_wide: true }, "whole farm")}
              >
                No, this really is the whole farm&apos;s
              </Button>
            ) : null}

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSkipped((s) => [...s, current.id]);
                  setSelected([]);
                  setError(null);
                  setWarning(null);
                }}
                className="min-h-11 text-sm font-semibold text-ink-soft underline underline-offset-4"
              >
                Skip for now
              </button>
              <Link
                href={`/expenses/${current.id}` as Route}
                className="min-h-11 py-3 text-sm font-semibold text-brand underline underline-offset-4"
              >
                Open the whole entry →
              </Link>
            </div>
          </div>
        </Card>
      )}

      {doneCount === 0 ? null : (
        <Card title={`Answered just now (${doneCount})`}>
          <ul className="divide-y-2 divide-line">
            {costs
              .filter((c) => answered[c.id] !== undefined)
              .map((c) => (
                <li key={c.id} className="flex justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0 truncate">
                    {c.what} · {formatDate(c.date)}
                  </span>
                  <span className="shrink-0 font-semibold">{answered[c.id]}</span>
                </li>
              ))}
          </ul>
          <p className="mt-3 text-sm text-ink-soft">
            Each one is saved as it is answered. Every change is kept in the
            entry&apos;s history, so a wrong tap can be corrected on the cost
            itself.
          </p>
        </Card>
      )}
    </>
  );
}
