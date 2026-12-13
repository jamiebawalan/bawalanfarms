"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Chip, Empty, cx } from "./ui";
import {
  BANDS, monthForPlot, type Band, type Day, type MonthGrid,
} from "@/lib/domain/calendar";
import { formatPeso } from "@/lib/domain/money";
import { formatDate } from "@/lib/domain/dates";
import type { Route } from "next";

/**
 * What was actually done, two months at a glance and further back on a tap.
 *
 * The dots are an index, not a report: one says the day was not empty and
 * roughly what kind of day it was. What actually happened is in the modal.
 *
 * That split is deliberate rather than a shortcut. One of this farm's three
 * users is a man, and roughly one man in twelve cannot reliably separate blue
 * from purple at six pixels. So the colours are chosen to differ in lightness
 * as well as hue — they stay distinguishable in greyscale — the legend sits
 * on screen rather than behind a toggle, and no decision ever rests on
 * telling two dots apart.
 */

/**
 * Light and dark pairs, ordered the way a season runs.
 *
 * Every one clears 3:1 against the cell it sits on — 3.57:1 at worst in
 * light, 5.25:1 in dark — because a six-pixel dot nobody can see outdoors on
 * a phone in Cavite sun is not a design, it is a decoration.
 *
 * That floor is also why they cannot all be told apart in greyscale. Clearing
 * 3:1 on a near-white cell caps a mark's luminance at about 0.26, and seven
 * marks squeezed under one ceiling are necessarily close in lightness. We
 * tried the other way round and got dots you could rank but could not see.
 *
 * So: hue is the channel for anyone who reads hue, contrast is the floor for
 * everyone, and nothing on this screen requires telling two dots apart. The
 * dot says the day was not empty. The modal says what happened.
 */
const COLOURS: Record<Band, { light: string; dark: string }> = {
  plant:     { light: "#9c7b00", dark: "#e8c33f" }, // gold — her yellow, darkened to stay visible
  fertilise: { light: "#c05a00", dark: "#f0903c" }, // amber
  foliar:    { light: "#0f8a52", dark: "#3cc98a" }, // green — her choice
  protect:   { light: "#7a4fcc", dark: "#b394ef" }, // purple
  induce:    { light: "#1a5fd0", dark: "#5f9df0" }, // blue — her choice
  harvest:   { light: "#a8291c", dark: "#e8705f" }, // rust
  other:     { light: "#767670", dark: "#9aa0a8" }, // grey
};

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

export type PlotOption = { id: string; label: string };

export function WorkCalendar({
  months, plots, today, openWith = 2,
}: {
  months: MonthGrid[];
  plots: PlotOption[];
  today: string;
  /** Months visible before anything is revealed. Newest first. */
  openWith?: number;
}) {
  // Not remembered between visits, on purpose: a filter you forgot you set
  // is a calendar that lies to you at a glance.
  const [plotId, setPlotId] = useState<string | null>(null);
  const [open, setOpen] = useState<Day | null>(null);
  // This month and last. Earlier ones are already here and are revealed a
  // month at a time: the farm's year is long, and a screen that opens on all
  // of it buries the fortnight everyone actually came to look at.
  const [shown, setShown] = useState(openWith);

  const filtered = useMemo(
    () =>
      months.slice(0, shown).map((m) => monthForPlot(m, plotId)),
    [months, plotId, shown],
  );

  const anything = filtered.some((m) =>
    m.weeks.some((w) => w.some((c) => c !== null && c.bands.length > 0)),
  );
  const earlier = months[shown] ?? null;

  return (
    <>
      <style>{`
        .cal { ${Object.entries(COLOURS).map(([k, v]) => `--b-${k}:${v.light};`).join("")} }
        @media (prefers-color-scheme: dark) {
          :root:where(:not([data-theme="light"])) .cal {
            ${Object.entries(COLOURS).map(([k, v]) => `--b-${k}:${v.dark};`).join("")} }
        }
        :root[data-theme="dark"] .cal {
          ${Object.entries(COLOURS).map(([k, v]) => `--b-${k}:${v.dark};`).join("")} }
      `}</style>

      <div className="cal">
        {plots.length > 0 ? (
          /*
           * One scrolling row, not a wrapping block. Eighteen plots wrap to
           * five rows of chips, which is a screenful of filter before any
           * calendar — on the tab whose problem is that nobody opens it.
           */
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <Chip
              className="shrink-0 whitespace-nowrap"
              selected={plotId === null}
              onClick={() => setPlotId(null)}
            >
              All plots
            </Chip>
            {plots.map((p) => (
              <Chip
                key={p.id}
                className="shrink-0 whitespace-nowrap"
                selected={plotId === p.id}
                onClick={() => setPlotId(p.id)}
              >
                {p.label}
              </Chip>
            ))}
          </div>
        ) : null}

        <ul className="my-3 flex flex-wrap gap-x-4 gap-y-1">
          {BANDS.map((b) => (
            <li key={b.key} className="flex items-center gap-1.5 text-sm text-ink-soft">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 shrink-0 rounded-full"
                style={{ background: `var(--b-${b.key})` }}
              />
              {b.label}
            </li>
          ))}
        </ul>

        {!anything ? (
          <Empty>
            Nothing logged on {plotId === null ? "the farm" : "this plot"} in{" "}
            {filtered.length === 1 ? "this month" : `these ${filtered.length} months`}.
            {earlier === null ? "" : " There are earlier months below."}
          </Empty>
        ) : null}

        {filtered.map((month) => (
          <section key={month.label} className="mb-6">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-soft">
              {month.label}
            </h3>
            <div className="grid grid-cols-7 gap-px" role="grid">
              {WEEKDAYS.map((d, i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className="pb-1 text-center text-xs font-bold text-ink-soft"
                >
                  {d}
                </div>
              ))}
              {month.weeks.flat().map((cell, i) =>
                cell === null ? (
                  <div key={i} aria-hidden="true" />
                ) : (
                  <DayCell
                    key={cell.date}
                    day={cell}
                    isToday={cell.date === today}
                    onOpen={() => setOpen(cell)}
                  />
                ),
              )}
            </div>
          </section>
        ))}

        {/*
          * Named with the month it opens, not "show more". On a screen whose
          * whole point is when something happened, the person is looking for
          * a month, and the button should say whether this tap is the one
          * that gets them there.
          */}
        {earlier === null ? null : (
          <button
            type="button"
            onClick={() => setShown((n) => n + 1)}
            className="min-h-12 w-full rounded-xl border-2 border-line-strong bg-paper px-4 font-semibold text-ink active:bg-paper-sunk"
          >
            Show {earlier.label}
          </button>
        )}
      </div>

      {open === null ? null : <DayModal day={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * One day.
 *
 * At 390px these come out around 51px square — past the 44px minimum, and
 * enough for the date and a row of dots. Three dots then a count, because
 * four tiny circles in a 51px box is a smudge, and the modal has the rest.
 */
function DayCell({
  day, isToday, onOpen,
}: {
  day: Day;
  isToday: boolean;
  onOpen: () => void;
}) {
  const empty = day.bands.length === 0;
  const shown = day.bands.slice(0, 3);
  const extra = day.bands.length - shown.length;

  if (empty) {
    return (
      <div
        className={cx(
          "flex aspect-square flex-col items-center justify-start pt-1 text-sm",
          isToday ? "rounded-lg bg-brand-tint font-bold text-ink" : "text-ink-soft",
        )}
      >
        {Number(day.date.slice(8, 10))}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${formatDate(day.date)} — ${day.bands.length} kind${day.bands.length === 1 ? "" : "s"} of work. Open.`}
      className={cx(
        "flex aspect-square flex-col items-center justify-start gap-1 rounded-lg pt-1",
        "text-sm font-semibold text-ink",
        isToday ? "bg-brand-tint" : "bg-paper-sunk",
      )}
    >
      {Number(day.date.slice(8, 10))}
      <span className="flex flex-wrap items-center justify-center gap-0.5 px-0.5">
        {shown.map((b) => (
          <span
            key={b}
            aria-hidden="true"
            className="inline-block size-1.5 rounded-full"
            style={{ background: `var(--b-${b})` }}
          />
        ))}
        {extra > 0 ? (
          <span aria-hidden="true" className="text-[0.6rem] font-bold text-ink-soft">
            +{extra}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** What happened that day, grouped by plot — the way the question is asked. */
function DayModal({ day, onClose }: { day: Day; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={formatDate(day.date)}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-paper p-4 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold">{formatDate(day.date)}</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 px-2 font-semibold text-brand"
          >
            Close
          </button>
        </div>

        {day.plots.map((plot) => (
          <div key={plot.plotId ?? plot.plotLabel} className="mb-4">
            <h3 className="mb-1.5 text-sm font-bold uppercase tracking-wide text-ink-soft">
              {plot.cycleId === null ? (
                plot.plotLabel
              ) : (
                <Link href={`/cycles/${plot.cycleId}` as Route} className="text-brand underline underline-offset-4">
                  {plot.plotLabel}
                </Link>
              )}
            </h3>
            <ul className="divide-y-2 divide-line">
              {plot.entries.map((e, i) => (
                <li key={i} className="flex items-start gap-2 py-2">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 inline-block size-2.5 shrink-0 rounded-full"
                    style={{ background: `var(--b-${e.band})` }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{e.what}</div>
                    {e.detail === null ? null : (
                      <div className="text-sm text-ink-soft">{e.detail}</div>
                    )}
                    {e.note === null ? null : (
                      <div className="text-sm text-ink-soft">&ldquo;{e.note}&rdquo;</div>
                    )}
                  </div>
                  {e.amount === null ? null : (
                    <span className="tabular shrink-0 text-sm font-semibold">{e.amount}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}

        {day.totalCentavos > 0 ? (
          <div className="flex items-baseline justify-between gap-3 border-t-2 border-line pt-3">
            <span className="font-semibold text-ink-soft">Cash that day</span>
            <span className="tabular text-lg font-bold">{formatPeso(day.totalCentavos)}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
