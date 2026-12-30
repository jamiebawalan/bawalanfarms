import { Card, Empty, Note, Page, Stat, StatGrid } from "@/components/ui";
import { LiquidateForm, Purchases } from "@/components/inputs-client";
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
  const { lots, stockValueCentavos, shelfItems, shed } = await loadStockScreen();

  return (
    <Page title="Stock" subtitle="What is in the shed.">
      <StatGrid>
        <Stat label="Things in stock" value={String(byInput(lots).length)} />
        <Stat
          label="Stock on hand"
          value={formatPeso(stockValueCentavos)}
          hint="not yet a cost"
        />
      </StatGrid>

      <Card title="Sell surplus">
        <LiquidateForm items={shelfItems} shed={shed} />
      </Card>

      <Card title="What is in the shed">
        {lots.length === 0 ? (
          <Empty>Nothing bought yet.</Empty>
        ) : (
          <ul className="divide-y-2 divide-line">
            {byInput(lots).map((g) => (
              <li key={g.inputType} className="py-3">
                {/*
                  * One figure per thing, and nothing else by default.
                  *
                  * The shed holds urea, not six purchases of urea. Listing the
                  * purchases answered the question as many times as there had
                  * been trips to town, and never once added up — which is how
                  * 1,000 kg the farm had never bought came to be standing in
                  * it for a month. The purchases are still kept, because that
                  * is where the money is and how a repeat gets corrected, but
                  * they are bookkeeping and they fold away.
                  */}
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{g.label}</span>
                  <span className="tabular font-bold">
                    {g.onHand} {g.unit}
                  </span>
                </div>
                <div className="text-sm text-ink-soft">
                  {formatPeso(g.valueCentavos)} in the shed
                </div>
                <Purchases label={g.label} lots={g.lots} />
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
    remainingValueCentavos: number;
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
      valueCentavos: g.lots.reduce((a, l) => a + l.remainingValueCentavos, 0),
      onHand:
        Math.round(g.lots.reduce((a, l) => a + l.remaining, 0) * 1000) / 1000,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
