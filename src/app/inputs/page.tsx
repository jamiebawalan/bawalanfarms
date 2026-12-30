import { Card, Empty, Note, Page, Stat, StatGrid } from "@/components/ui";
import { LiquidateForm, VoidLot } from "@/components/inputs-client";
import { loadStockScreen } from "@/lib/db/stock-screen";
import { formatDate } from "@/lib/domain/dates";
import { formatPeso } from "@/lib/domain/money";

export const dynamic = "force-dynamic";

/**
 * The shed.
 *
 * This screen exists because of one number: ₱275,000 of fertiliser bought as
 * a single lot of 250 sacks and attributed to nothing, because it was
 * consumed across many plots over months. Buying is not a cost here. Using
 * is — and that now happens under Log, where the day's writing-down happens.
 * What is left here is the question only this screen answers: what is
 * actually in the shed, and what has left it without going onto a plot.
 */
export default async function InputsPage() {
  const { lots, open, stockValueCentavos, lotOptions } = await loadStockScreen();

  return (
    <Page title="Stock" subtitle="What is in the shed.">
      <StatGrid>
        <Stat label="Lots open" value={String(open.length)} />
        <Stat
          label="Stock on hand"
          value={formatPeso(stockValueCentavos)}
          hint="not yet a cost"
        />
      </StatGrid>

      <Card title="Sell surplus">
        <LiquidateForm lots={lotOptions} />
      </Card>

      <Card title="What is in the shed">
        {lots.length === 0 ? (
          <Empty>Nothing bought yet.</Empty>
        ) : (
          <ul className="divide-y-2 divide-line">
            {byInput(lots).map((g) => (
              <li key={g.inputType} className="py-3">
                {/*
                  * One figure per thing, because that is the question being
                  * asked: how much urea is there. The lots under it are where
                  * the money is kept — six of them at one price answered the
                  * question six times and never once added up.
                  */}
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{g.label}</span>
                  <span className="tabular font-bold">
                    {g.onHand} {g.unit}
                  </span>
                </div>
                <ul className="mt-1">
                  {g.lots.map((l) => (
                    <li key={l.id} className="py-0.5">
                      <div className="flex items-baseline justify-between gap-3 text-sm text-ink-soft">
                        <span>
                          {formatDate(l.date)}
                          {l.supplier ? ` · ${l.supplier}` : ""}
                          {l.sold > 0 ? ` · ${l.sold} ${l.unit} sold off` : ""}
                        </span>
                        <span className="tabular">
                          {l.remaining} of {l.quantity} {l.unit} ·{" "}
                          {formatPeso(l.totalCentavos)}
                        </span>
                      </div>
                      {/*
                        * Only where nothing has been drawn from it. A lot that
                        * has fed a plot is a lot the farm had, whatever the
                        * paperwork says.
                        */}
                      {l.untouched ? (
                        <VoidLot
                          id={l.id}
                          label={l.label}
                          date={l.date}
                          quantity={l.quantity}
                          unit={l.unit}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Note tone="info">
        Stock still in the shed is not a cost against any cycle. It becomes one
        the day it is used, on the plot that used it. Surplus sold off never
        becomes a cost at all — it leaves the shed without touching a plot.
      </Note>
    </Page>
  );
}

/**
 * The lots gathered under the thing they are lots of.
 *
 * Newest first inside each group, which is the order they were bought in and
 * the order somebody looking for "the one from yesterday" reads in. The
 * drawing order is the opposite and deliberately not shown here: which sack
 * empties first is the app's business now.
 */
function byInput<
  T extends {
    inputType: string;
    label: string;
    unit: string;
    date: string;
    remaining: number;
  },
>(lots: readonly T[]) {
  const groups = new Map<string, { inputType: string; label: string; unit: string; lots: T[] }>();
  for (const lot of lots) {
    const group = groups.get(lot.inputType);
    if (group === undefined) {
      groups.set(lot.inputType, {
        inputType: lot.inputType,
        label: lot.label,
        unit: lot.unit,
        lots: [lot],
      });
    } else {
      group.lots.push(lot);
    }
  }
  return [...groups.values()]
    .map((g) => ({
      ...g,
      lots: [...g.lots].sort((a, b) => b.date.localeCompare(a.date)),
      onHand:
        Math.round(g.lots.reduce((a, l) => a + l.remaining, 0) * 1000) / 1000,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
