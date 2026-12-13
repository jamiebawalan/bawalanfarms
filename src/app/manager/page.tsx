import Link from "next/link";
import { Bar, Card, Empty, Note, Page, Stat, StatGrid, cx, Section } from "@/components/ui";
import { ChartStyles, Legend, SERIES, StackedBar } from "@/components/charts";
import { loadLedger } from "@/lib/db/ledger";
import { landUse, plotCostByAge } from "@/lib/domain/dashboards";
import { Agenda } from "@/components/agenda";
import { WorkCalendar } from "@/components/work-calendar";
import { buildCalendar, monthsOfWork } from "@/lib/domain/calendar";
import type { AgendaItem } from "@/lib/domain/agenda";
import { loadCompletedWork, loadScheduledWork } from "@/lib/db/protocol";
import { cycleAgeMonths, groupByBand } from "@/lib/domain/age";
import { formatPeso, formatPesoPrecise } from "@/lib/domain/money";
import { formatDate, formatDateShort, todayISO } from "@/lib/domain/dates";

export const dynamic = "force-dynamic";

/**
 * The day-to-day view: what to plant, what is costing too much, and what needs
 * doing this week. A step down in detail from the owner's page, and pointed at
 * decisions rather than results.
 */
export default async function ManagerPage() {
  const ledger = await loadLedger();
  const today = todayISO();
  const land = landUse(ledger, today);
  const rows = plotCostByAge(ledger, today);
  const cycleById = new Map(ledger.cycles.map((c) => [c.id, c]));

  /*
   * The calendar is the farm's week, not one plot's, so it merges the two
   * kinds of dated work: tasks somebody typed, and protocol rounds Anthony
   * accepted and gave a date to. In the field they are the same thing — a job,
   * on a day, on a plot — so keeping them in two lists would mean each told
   * half the story of any given Tuesday.
   */
  const scheduled = await loadScheduledWork();

  /*
   * What was actually done, above the agenda of what is due.
   *
   * Above it because the tab went unread: it opened on a planning list for a
   * manager who plans in his head. A record of the recent past is the thing
   * all three of them look at.
   *
   * It opens on this month and last, and holds every earlier month that has
   * anything in it, revealed a tap at a time. Built here rather than fetched
   * on demand because the ledger is already in memory on this page: an older
   * month costs a grid, not a round trip, and the whole point of the screen
   * is answering "when was this plot last forced" without leaving it.
   */
  const CAP = 23; // Two years, counting this month. A cycle runs about 18.
  const oldest = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  oldest.setUTCMonth(oldest.getUTCMonth() - CAP);
  const rounds = await loadCompletedWork(oldest.toISOString().slice(0, 10));
  const monthsBack = monthsOfWork(ledger, rounds, today, CAP);
  const calendar = buildCalendar(ledger, rounds, today, monthsBack);
  // Only plots with something in the calendar. A chip that filters to a
  // calendar with nothing on it is a chip nobody should be offered.
  const busy = new Set(
    calendar.flatMap((m) =>
      m.weeks.flat().flatMap((d) => (d === null ? [] : d.plots.map((p) => p.plotId))),
    ),
  );
  const calendarPlots = ledger.plots
    .filter((p) => busy.has(p.id))
    .map((p) => ({ id: p.id, label: p.label }));
  const plotLabelFor = new Map(ledger.plots.map((p) => [p.id, p.label]));
  const agenda: AgendaItem[] = [
    ...ledger.tasks
      .filter((t) => t.doneAt === null)
      .map((t) => ({
        id: `task-${t.id}`,
        kind: "task" as const,
        title: t.title,
        dueOn: t.dueDate,
        plotLabel: t.plotId === null ? null : plotLabelFor.get(t.plotId) ?? null,
        blockName: null,
        isCritical: t.isCritical,
        href: t.cycleId === null ? "/manager" : `/cycles/${t.cycleId}`,
      })),
    ...scheduled.map((w) => ({
      id: `protocol-${w.id}`,
      kind: "protocol" as const,
      title: w.title,
      dueOn: w.dueOn,
      plotLabel:
        plotLabelFor.get(cycleById.get(w.cycleId)?.plotId ?? "") ?? null,
      blockName: w.blockName,
      // The protocol does not rank its own rounds; a round is a round.
      isCritical: false,
      href: `/cycles/${w.cycleId}`,
    })),
  ];

  // Bars are drawn in cost per plant and scaled to the worst of them, so their
  // lengths mean something across rows rather than only within one.
  const perPlant = (value: number, plants: number | null) =>
    plants === null || plants <= 0 ? 0 : value / plants;
  const worstCost = Math.max(1, ...rows.map((r) => r.costPerPlantCentavos ?? 0));
  const banded = groupByBand(rows, (r) => ({ cycle: cycleById.get(r.cycleId)! }), today);
  const worst = rows.find((r) => r.costPerPlantCentavos !== null) ?? null;

  return (
    <Page title="Plan" subtitle="Land, cost per plant, and what is coming up">
      <ChartStyles />

      {/* 1. Keep the land planted. */}
      <Section
        title="Land in use"
        summary={`${Math.round(land.utilisation * 100)}% planted · ${land.idlePlots.length} idle`}
        tone={land.utilisation < 0.7 ? "warn" : undefined}
      >
        <StatGrid>
          <Stat
            label="Planted"
            value={`${Math.round(land.utilisation * 100)}%`}
            hint={`${land.plantedSqm.toLocaleString("en-PH")} of ${land.totalSqm.toLocaleString("en-PH")} sqm`}
            tone={land.utilisation >= 0.9 ? "up" : undefined}
          />
          <Stat
            label="Plants standing"
            value={land.plantsStanding.toLocaleString("en-PH")}
            hint={
              land.plantUtilisation === null
                ? "no counts yet"
                : `${Math.round(land.plantUtilisation * 100)}% of ${land.plantsPotential.toLocaleString("en-PH")} possible`
            }
          />
          <Stat
            label="Idle plots"
            value={String(land.idlePlots.length)}
            tone={land.idlePlots.length > 0 ? "down" : "up"}
            hint={
              land.idlePlots.length > 0
                ? `${land.idlePlots.reduce((a, p) => a + p.areaSqm, 0).toLocaleString("en-PH")} sqm`
                : "everything is planted"
            }
          />
        </StatGrid>

        <Bar fraction={land.utilisation} />
        <p className="mt-1 text-sm text-ink-soft">
          Planted area against the area that could carry a crop. Plants standing
          are measured against {ledger.settings.targetPlantsPerSqm} per sqm — the
          density the farm plants for, about{" "}
          {(ledger.settings.targetPlantsPerSqm * 10_000).toLocaleString("en-PH")}{" "}
          a hectare.
        </p>

        {land.idlePlots.length > 0 ? (
          <ul className="mt-3 divide-y-2 divide-line">
            {land.idlePlots.map((p) => (
              <li key={p.plotId} className="flex justify-between gap-3 py-2">
                <span className="font-semibold">{p.label}</span>
                <span className="tabular text-ink-soft">
                  {p.areaSqm.toLocaleString("en-PH")} sqm sitting empty
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {land.nextPlanned ? (
          <Note tone="good">
            Next in: <strong>{land.nextPlanned.crop}</strong> on{" "}
            <strong>{land.nextPlanned.label}</strong>
            {land.nextPlanned.areaSqm !== null
              ? ` (${land.nextPlanned.areaSqm.toLocaleString("en-PH")} sqm)`
              : ""}
            .{" "}
            {land.utilisationAfterNext !== null
              ? `Once it goes in, ${Math.round(land.utilisationAfterNext * 100)}% of the land is planted.`
              : ""}
          </Note>
        ) : (
          <Note tone="warn">
            No cycle is queued. Every empty plot is still carrying its share of the
            farm-wide costs while it earns nothing.
          </Note>
        )}
      </Section>

      {/* 2. Which plots cost the most to grow. */}
      <Section
        title="Cost per plant"
        summary={
          worst === null
            ? "no pineapple cycle running"
            : `oldest first · worst ${formatPesoPrecise(worst.costPerPlantCentavos!)} on ${worst.plotLabel}`
        }
      >
        {rows.length === 0 ? (
          <Empty>No pineapple cycle is running.</Empty>
        ) : (
          <>
            <Legend
              items={[
                { color: "var(--s-labour)", label: SERIES.labour.label },
                { color: "var(--s-inputs)", label: SERIES.inputs.label },
                { color: "var(--s-other)", label: SERIES.other.label },
              ]}
            />
            {banded.map(({ band, items }) => (
            <section key={band?.key ?? "rest"} className="viz">
              <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-ink-soft first:mt-0">
                {band === null ? "Everything else" : band.label}
              </h3>
              <ul className="divide-y-2 divide-line">
              {items.map((r) => (
                <li key={r.cycleId} className="py-3">
                  <Link href={`/cycles/${r.cycleId}`} className="block">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold">{r.plotLabel}</span>
                      <span className="tabular font-bold">
                        {r.costPerPlantCentavos === null
                          ? "—"
                          : `${formatPesoPrecise(r.costPerPlantCentavos)} / plant`}
                      </span>
                    </div>
                    <div className="mb-1.5 text-sm text-ink-soft">
                      {(() => {
                        const months = cycleAgeMonths(cycleById.get(r.cycleId)!, today);
                        return months === null ? "not started" : `${months} months in`;
                      })()}
                      {" · "}
                      {r.plants === null
                        ? "no plant count"
                        : `${r.plants.toLocaleString("en-PH")} plants`}
                      {" · "}
                      {formatPeso(r.totalCostCentavos)}
                    </div>
                    <StackedBar
                      of={worstCost}
                      segments={[
                        { value: perPlant(r.labourCentavos, r.plants), color: "var(--s-labour)", label: "Labour" },
                        { value: perPlant(r.inputsCentavos, r.plants), color: "var(--s-inputs)", label: "Inputs" },
                        { value: perPlant(r.otherCentavos, r.plants), color: "var(--s-other)", label: "Everything else" },
                      ]}
                    />
                    {/* Written out as well as coloured: the aqua sits below 3:1
                        on white, and identity must never be colour alone. */}
                    <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-soft tabular">
                      <span>Labour {formatPeso(r.labourCentavos)}</span>
                      <span>Inputs {formatPeso(r.inputsCentavos)}</span>
                      <span>Other {formatPeso(r.otherCentavos)}</span>
                    </div>

                    <div className="mt-2 rounded-lg bg-paper-sunk px-3 py-2 text-sm">
                      {r.latestDleafCm === null ? (
                        <div className="text-ink-soft">No D-leaf measured yet.</div>
                      ) : (
                        <div className="text-ink">
                          D-leaf{" "}
                          <span className="tabular font-semibold">{r.latestDleafCm} cm</span>{" "}
                          <span className="text-ink-soft">
                            on {formatDateShort(r.latestDleafDate)}
                          </span>
                        </div>
                      )}

                      {/*
                        * No projected forcing date here any more.
                        *
                        * It was extrapolated from D-leaf length, which the
                        * protocol treats as reference only. Forcing goes on
                        * weight now, and that verdict lives on the plot page
                        * beside the weights it was read from — a date on this
                        * list would be a guess wearing a number.
                        */}
                    </div>
                  </Link>
                </li>
              ))}
              </ul>
            </section>
            ))}
          </>
        )}
      </Section>

      {/* 3. What was actually done, then what is still to do. */}
      <Section title="What was done" summary="the last two months, and back" defaultOpen>
        <WorkCalendar months={calendar} plots={calendarPlots} today={today} />
      </Section>

      {/* 4. What the farm has committed to, and when. */}
      <Agenda items={agenda} today={today} />

      <Card>
        <Link href="/owner" className="font-semibold text-brand underline underline-offset-4">
          ← The whole-farm view
        </Link>
      </Card>
    </Page>
  );
}

