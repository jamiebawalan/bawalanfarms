import Link from "next/link";
import type { ComponentProps } from "react";
import { Card, Empty, Note, Page, Stat, StatGrid } from "@/components/ui";
import { loadLedger } from "@/lib/db/ledger";
import { loadCompletedWork } from "@/lib/db/protocol";
import { checkInputUse, SAME_JOB_DAYS, type UseCheckRow } from "@/lib/domain/stock-check";
import { formatDate, todayISO } from "@/lib/domain/dates";
import type { ISODate } from "@/lib/domain/types";

export const dynamic = "force-dynamic";

/** A season's worth. Long enough to hold a whole feeding programme. */
const MONTHS_BACK = 6;

/**
 * Does the shed's story match the field's?
 *
 * Six lots of urea on the Stock screen started this: three were the same
 * purchase written down again, and nobody could have told from looking. The
 * matching question is the one this answers — on the days somebody was paid
 * to feed a plot, did fertiliser leave the shed, and on the days it left, was
 * anybody there to apply it.
 *
 * It only ever reports. A gap here is a question for the man who was in the
 * field, not something an app should quietly correct: a round applied from an
 * already-open sack and a draw entered against the wrong day look identical
 * from here, and they need opposite fixes.
 */
export default async function StockCheckPage({
  searchParams,
}: {
  searchParams: Promise<{ input?: string }>;
}) {
  const asked = (await searchParams).input;
  const today = todayISO();
  const from = monthsBefore(today, MONTHS_BACK);

  const [ledger, rounds] = await Promise.all([loadLedger(), loadCompletedWork(from)]);

  // Only things the farm has actually drawn in the window: a catalogue of
  // thirty chips, most of them never touched, is not a thing to read.
  const drawnTypes = new Set(
    ledger.draws
      .filter((d) => d.date >= from && d.reason === "applied")
      .map((d) => ledger.purchases.find((p) => p.id === d.purchaseId)?.inputType)
      .filter((code): code is string => code !== undefined),
  );
  const offered = ledger.inputTypes
    .filter((t) => drawnTypes.has(t.code))
    .sort((a, b) => a.label.localeCompare(b.label));

  // Urea by default, because it is the one that was wrong.
  const chosen =
    offered.find((t) => t.code === asked)?.code ??
    offered.find((t) => t.code === "urea")?.code ??
    offered[0]?.code ??
    null;

  if (chosen === null) {
    return (
      <Page title="Stock check" subtitle="What was applied, against what left the shed">
        <Card>
          <Empty>Nothing has been drawn from the shed in the last six months.</Empty>
        </Card>
      </Page>
    );
  }

  const check = checkInputUse(ledger, rounds, chosen, from);

  return (
    <Page
      title="Stock check"
      subtitle={`What was applied, against what left the shed · since ${formatDate(from)}`}
    >
      <div className="mb-5 flex flex-wrap gap-2">
        {offered.map((t) => (
          <FilterChip
            key={t.code}
            href={{ pathname: "/reports/stock-check", query: { input: t.code } }}
            label={t.label}
            selected={t.code === chosen}
          />
        ))}
      </div>

      <StatGrid>
        <Stat label="Days that agree" value={String(check.matched)} />
        <Stat
          label="Worth a look"
          value={String(check.questions.length)}
          hint={check.questions.length === 0 ? "nothing to chase" : "listed below"}
        />
      </StatGrid>

      {check.questions.length === 0 ? (
        <Card>
          <Empty>
            Every day {check.label} left the shed has work recorded against it, and
            every day it was applied took stock out. Nothing to chase.
          </Empty>
        </Card>
      ) : (
        <Card title="Days worth a look">
          <ul className="divide-y-2 divide-line">
            {check.questions.map((row) => (
              <li key={`${row.plotId}-${row.date}`} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{row.plotLabel}</span>
                  <span className="text-sm text-ink-soft">{formatDate(row.date)}</span>
                </div>
                <div className="mt-0.5 text-sm">{sentenceFor(row, check.label)}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Note tone="info">
        This changes nothing. Work recorded within {SAME_JOB_DAYS} days of the
        stock it used is counted as the same job, because writing up on Friday
        what was done on Wednesday is ordinary. To correct a day, use the plot
        it happened on; a lot entered twice comes off on the{" "}
        <Link href="/inputs" className="font-semibold text-brand">
          Stock screen
        </Link>
        .
      </Note>
    </Page>
  );
}

/** A chip that is a link, as the costs list has. */
function FilterChip({
  href, label, selected,
}: {
  href: ComponentProps<typeof Link>["href"];
  label: string;
  selected: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={selected ? "true" : undefined}
      className={
        "flex min-h-12 items-center justify-center rounded-xl border-2 px-3 font-semibold " +
        (selected
          ? "border-brand bg-brand text-white"
          : "border-line-strong bg-paper text-ink active:bg-paper-sunk")
      }
    >
      {label}
    </Link>
  );
}

/**
 * What to say about a day, in the farm's own terms.
 *
 * Not a status word. "no_stock" means nothing to the person reading it, and
 * the useful thing is the question it raises, which is different each time.
 */
function sentenceFor(row: UseCheckRow, label: string): string {
  const work = row.work.join(", ");
  if (row.state === "nearby" && row.pairedWith !== null) {
    return row.drawn > 0
      ? `${row.drawn} ${row.unit} taken out. The work is written against ${formatDate(row.pairedWith)}.`
      : `${work}. The ${label} for it came out on ${formatDate(row.pairedWith)}.`;
  }
  if (row.state === "no_stock") {
    return `${work}, but no ${label} left the shed. Either it came from an already-open sack, or the draw was never recorded.`;
  }
  return `${row.drawn} ${row.unit} of ${label} taken out, with no work recorded that day. Either the day is wrong, or the round was never written down.`;
}

/** The first of the month `months` back, which is where the window starts. */
function monthsBefore(today: ISODate, months: number): ISODate {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - months;
  const shift = Math.floor((month - 1) / 12);
  const m = month - shift * 12;
  return `${year + shift}-${String(m).padStart(2, "0")}-01` as ISODate;
}
