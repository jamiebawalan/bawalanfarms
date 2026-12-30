"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AmountInput, Button, Card, Chip, ChipGroup, Field, Input, Note,
} from "./ui";
import { newId, send } from "@/lib/queue";
import { formatPeso, lineTotal, parsePeso } from "@/lib/domain/money";
import { formatDate, formatDateShort, todayISO } from "@/lib/domain/dates";
import { suggestDrawQuantity } from "@/lib/domain/dosing";
import { drawUnits, samePurchaseExists, type StockLot } from "@/lib/domain/draws";
import type { ShelfItem } from "./use-inputs";

export type InputCategory = "care" | "protection" | "forcing";
type InputType = {
  code: string;
  label: string;
  unit: string;
  kgPerUnit: number | null;
  category: InputCategory;
};

/**
 * Which shelf of the shed, in the order he walks it. Feeding the crop is the
 * common errand; forcing happens once a cycle and sits last so it is never
 * the thing a thumb lands on by accident.
 */
const SHELVES: { key: InputCategory; label: string }[] = [
  { key: "care", label: "Crop care" },
  { key: "protection", label: "Crop protection" },
  { key: "forcing", label: "Forcing" },
];
type CycleOption = {
  id: string;
  label: string;
  counts: { date: string; count: number }[];
};

/**
 * Selling surplus off the shed.
 *
 * We over-bought fertiliser. Before this existed the only way to shrink a lot
 * was to draw it onto a cycle, which would have charged a plot for sacks it
 * never received. This takes the stock out and charges nobody.
 *
 * The money received is deliberately not recorded. It is written on the screen
 * so nobody has to guess whether the app is keeping it.
 */
export function LiquidateForm({
  items, shed,
}: {
  items: ShelfItem[];
  shed: StockLot[];
}) {
  const router = useRouter();
  const today = todayISO();

  const [inputType, setInputType] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const item = items.find((i) => i.inputType === inputType) ?? null;
  const amount = Number(quantity);
  const valid = Number.isFinite(amount) && amount > 0;
  const tooMuch = item !== null && valid && amount > item.onHand;
  const walk =
    item !== null && valid && !tooMuch
      ? drawUnits(item.inputType, amount, shed, item.unit)
      : null;

  if (items.length === 0) {
    return <Note tone="info">No stock on hand, so there is nothing to sell.</Note>;
  }

  async function save() {
    if (!item || !valid || tooMuch || walk === null) return;
    setSaving(true);
    setError(null);

    const id = newId();
    const result = await send({
      id,
      endpoint: "/api/inputs",
      body: {
        kind: "liquidation",
        id,
        date,
        note: note.trim() || undefined,
        lines: walk.draws.map((d) => ({
          id: newId(),
          purchase_id: d.purchaseId,
          quantity: d.quantity,
        })),
      },
      describe: `sold ${amount} ${item.unit} ${item.label} off the shed`,
    });

    setSaving(false);
    if (result.ok || result.queued) {
      setSaved(true);
      setQuantity("");
      setNote("");
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  return (
    <>
      {saved ? (
        <Note tone="good">
          Out of the shed. No plot was charged for it.
        </Note>
      ) : null}

      {/*
        * What is being sold, not which trip to town it came off. Six lots of
        * urea at one price made that question unanswerable at the shed, and
        * it was never the farm's question anyway.
        */}
      <Field label="What are you selling?">
        <ChipGroup>
          {items.map((i) => (
            <Chip
              key={i.inputType}
              selected={inputType === i.inputType}
              onClick={() => setInputType(i.inputType)}
            >
              {i.label} ({i.onHand} {i.unit})
            </Chip>
          ))}
        </ChipGroup>
      </Field>

      <Field
        label={`How much went out? (${item?.unit ?? "units"})`}
        htmlFor="sell-qty"
        hint={item ? `${item.onHand} ${item.unit} in the shed` : undefined}
        error={tooMuch ? `The shed has only ${item?.onHand} ${item?.unit} of that.` : undefined}
      >
        <AmountInput
          id="sell-qty"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="0"
        />
      </Field>

      {walk !== null ? (
        <div className="mb-4 rounded-xl border-2 border-line bg-paper-sunk px-4 py-3">
          <span className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Comes off stock on hand
          </span>
          <div className="tabular text-3xl font-bold">{formatPeso(walk.costCentavos)}</div>
          <span className="text-sm text-ink-soft">what we paid for it, not what it sold for</span>
        </div>
      ) : null}

      <details className="mb-4">
        <summary className="min-h-12 cursor-pointer list-none font-semibold text-brand">
          Date and note
        </summary>
        <div className="mt-3">
          <Field label="Date" htmlFor="sell-date" hint={formatDate(date)}>
            <Input id="sell-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Note" htmlFor="sell-note" hint="Who bought it, for example">
            <Input
              id="sell-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional"
            />
          </Field>
        </div>
      </details>

      {error ? <Note tone="danger">{error}</Note> : null}

      <Button
        className="w-full"
        disabled={saving || !item || !valid || tooMuch}
        onClick={save}
      >
        {saving ? "Saving…" : "Take it off the shed"}
      </Button>

      <Note tone="info">
        This records the stock leaving, not the sale. Hand the money to Jamie
        rather than spending it from the float.
      </Note>
    </>
  );
}

/**
 * Drawing stock. This is the moment a bulk purchase becomes a cost on a cycle.
 *
 * It asks what came out of the shed and which plot it went onto. It does not
 * ask which lot, and that is the point: the farm held six lots of urea, all
 * 250 kg at one price and indistinguishable on a chip, and this form offered
 * the newest one first. A week of real use piled onto the sack bought that
 * morning while 1,250 kg sat in lots the app called untouched.
 *
 * So the lots are the app's problem now. The walk is oldest first — the same
 * one the plot's own page has always used — and a want spanning two lots is
 * split across them at each lot's own price, so a plot's P&L still reflects
 * what was actually paid.
 */
export function DrawForm({
  items, shed, cycles,
}: {
  items: ShelfItem[];
  shed: StockLot[];
  cycles: CycleOption[];
}) {
  const router = useRouter();
  const today = todayISO();

  const [inputType, setInputType] = useState<string | null>(null);
  const [cycleId, setCycleId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const item = items.find((i) => i.inputType === inputType) ?? null;
  const cycle = cycles.find((c) => c.id === cycleId) ?? null;
  const amount = Number(quantity);
  const valid = item !== null && Number.isFinite(amount) && amount > 0;

  /** What this would take, lot by lot, oldest first. */
  const plan = useMemo(
    () =>
      item === null || !valid
        ? null
        : drawUnits(item.inputType, amount, shed, item.unit),
    [item, amount, valid, shed],
  );
  const short = plan !== null && plan.shortfall > 0;

  /*
   * What the protocol would ask for: offered, never filled in.
   *
   * It used to pre-fill the box and stand as the answer whenever the box was
   * untouched, so a whole round could leave the shed on a tap nobody read.
   * Offered on a line he can take, it is help; filled in for him, it is a
   * figure he agrees to without having said it.
   */
  const suggestion = useMemo(() => {
    if (item === null || cycle === null) return null;
    return suggestDrawQuantity({
      observations: cycle.counts,
      onDate: date,
      kgPerUnit: item.unit.toLowerCase() === "kg" ? 1 : null,
      unit: item.unit,
    });
  }, [item, cycle, date]);

  if (items.length === 0) {
    return <Note tone="info">No stock on hand. Record a purchase first.</Note>;
  }

  async function save() {
    if (plan === null || cycleId === null || short || plan.draws.length === 0) return;
    setSaving(true);
    setError(null);

    const result = await send({
      id: newId(),
      endpoint: "/api/draws",
      body: {
        cycle_id: cycleId,
        date,
        note: note.trim() || undefined,
        lines: plan.draws.map((d) => ({
          id: newId(),
          purchase_id: d.purchaseId,
          quantity: d.quantity,
        })),
      },
      describe: `${amount} ${item?.unit ?? ""} ${item?.label ?? ""} → ${cycle?.label ?? "cycle"}`,
    });

    setSaving(false);
    if (result.ok || result.queued) {
      setSaved(true);
      setQuantity("");
      setNote("");
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  return (
    <>
      {saved ? <Note tone="good">Recorded. It is now a cost on that cycle.</Note> : null}

      {SHELVES.map((shelf) => {
        const onThisShelf = items.filter((i) => i.category === shelf.key);
        if (onThisShelf.length === 0) return null;
        return (
          <Field key={shelf.key} label={shelf.label}>
            <ChipGroup>
              {onThisShelf.map((i) => (
                <Chip
                  key={i.inputType}
                  selected={inputType === i.inputType}
                  onClick={() => setInputType(i.inputType)}
                >
                  {i.label} ({i.onHand} {i.unit})
                </Chip>
              ))}
            </ChipGroup>
          </Field>
        );
      })}

      <Field label="For which cycle?">
        {cycles.length === 0 ? (
          <Note tone="warn">No cycle is running, so there is nothing to draw against.</Note>
        ) : (
          <ChipGroup>
            {cycles.map((c) => (
              <Chip key={c.id} selected={cycleId === c.id} onClick={() => setCycleId(c.id)}>
                {c.label}
              </Chip>
            ))}
          </ChipGroup>
        )}
      </Field>

      <Field
        label={`How much? (${item?.unit ?? "units"})`}
        htmlFor="draw-qty"
        hint={item === null ? undefined : `${item.onHand} ${item.unit} in the shed`}
        error={
          short ? `The shed has only ${item?.onHand} ${item?.unit} of that left.` : undefined
        }
      >
        <AmountInput
          id="draw-qty"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="0"
        />
      </Field>

      {suggestion !== null && !valid ? (
        <Button
          variant="quiet"
          size="md"
          className="mb-4 px-0"
          onClick={() => setQuantity(String(suggestion.quantity))}
        >
          Use the protocol round: {suggestion.workingNote}
        </Button>
      ) : null}

      {plan !== null && !short && plan.costCentavos > 0 ? (
        <div className="mb-4 rounded-xl border-2 border-line bg-paper-sunk px-4 py-3">
          <span className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Cost to this cycle
          </span>
          <div className="tabular text-3xl font-bold">{formatPeso(plan.costCentavos)}</div>
          {plan.draws.length > 1 ? (
            <span className="text-sm text-ink-soft">
              off {plan.draws.length} lots, oldest first, each at what it cost
            </span>
          ) : null}
        </div>
      ) : null}

      <details className="mb-4">
        <summary className="min-h-12 cursor-pointer list-none font-semibold text-brand">
          Date and note
        </summary>
        <div className="mt-3">
          <Field label="Date" htmlFor="draw-date" hint={formatDate(date)}>
            <Input
              id="draw-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="Dose note" htmlFor="draw-note">
            <Input
              id="draw-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional"
            />
          </Field>
        </div>
      </details>

      {error ? <Note tone="danger">{error}</Note> : null}

      <Button
        className="w-full"
        disabled={saving || !valid || cycleId === null || short}
        onClick={save}
      >
        {saving
          ? "Saving…"
          : plan !== null && !short && plan.costCentavos > 0
            ? `Take out ${formatPeso(plan.costCentavos)} worth`
            : "Take out"}
      </Button>
    </>
  );
}

export type ExistingLot = {
  inputType: string;
  date: string;
  quantity: number;
  unitCostCentavos: number;
};

/** Recording a purchase. Explicitly not a cost against any plot. */
export function PurchaseForm({
  inputTypes,
  existing = [],
}: {
  inputTypes: InputType[];
  existing?: ExistingLot[];
}) {
  const router = useRouter();
  const today = todayISO();

  const [type, setType] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [supplier, setSupplier] = useState("");
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmedDuplicate, setConfirmedDuplicate] = useState(false);

  const chosen = inputTypes.find((t) => t.code === type) ?? null;
  const qty = Number(quantity);
  const unit = parsePeso(unitCost);
  const total = unit !== null && qty > 0 ? lineTotal(unit, qty) : null;

  /*
   * The same thing, the same day, the same amount, the same price.
   *
   * Which is what a purchase recorded twice looks like, and the farm has six
   * lots of urea to prove it happens: the save gives no sign the shed grew —
   * the lots are on another screen — so somebody unsure whether it went
   * through does it again. A second real purchase of exactly this shape is
   * possible but rare, so this warns and lets it through rather than
   * refusing. It has to be caught here: nothing in the app can delete a lot
   * once it is written.
   */
  const alreadyRecorded =
    chosen !== null &&
    unit !== null &&
    qty > 0 &&
    samePurchaseExists(existing, {
      inputType: chosen.code,
      date,
      quantity: qty,
      unitCostCentavos: unit,
    });

  async function save() {
    if (!chosen || total === null) return;
    setSaving(true);
    setError(null);

    const id = newId();
    const result = await send({
      id,
      endpoint: "/api/inputs",
      body: {
        kind: "purchase",
        id,
        date,
        input_type: chosen.code,
        quantity: qty,
        unit: chosen.unit,
        unit_cost_centavos: unit,
        supplier: supplier.trim() || undefined,
      },
      describe: `${qty} ${chosen.unit} ${chosen.label} — ${formatPeso(total)}`,
    });

    setSaving(false);
    if (result.ok || result.queued) {
      setSaved(true);
      setQuantity("");
      setUnitCost("");
      setConfirmedDuplicate(false);
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  return (
    <>
      {saved ? (
        <Note tone="good">
          Recorded as stock. It becomes a cost when it is drawn for a cycle.
        </Note>
      ) : null}

      {SHELVES.map((shelf) => {
        const onThisShelf = inputTypes.filter((t) => t.category === shelf.key);
        if (onThisShelf.length === 0) return null;
        return (
          <Field key={shelf.key} label={shelf.label}>
            <ChipGroup>
              {onThisShelf.map((t) => (
                <Chip key={t.code} selected={type === t.code} onClick={() => setType(t.code)}>
                  {t.label}
                </Chip>
              ))}
            </ChipGroup>
          </Field>
        );
      })}

      <div className="flex gap-3">
        <Field label={`How many ${chosen?.unit ?? "units"}?`} htmlFor="buy-qty">
          <AmountInput
            id="buy-qty"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="250"
          />
        </Field>
        <Field label="Price each" htmlFor="buy-cost">
          <AmountInput
            id="buy-cost"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            placeholder="1100"
          />
        </Field>
      </div>

      <div className="mb-4 rounded-xl border-2 border-line bg-paper-sunk px-4 py-3">
        <span className="text-sm font-bold uppercase tracking-wide text-ink-soft">Total</span>
        <div className="tabular text-3xl font-bold">
          {total === null ? "—" : formatPeso(total)}
        </div>
      </div>

      <Field label="Supplier" htmlFor="supplier">
        <Input
          id="supplier"
          value={supplier}
          onChange={(e) => setSupplier(e.target.value)}
          placeholder="Optional"
        />
      </Field>
      <Field label="Date" htmlFor="buy-date" hint={formatDate(date)}>
        <Input id="buy-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>

      {alreadyRecorded && !confirmedDuplicate ? (
        <Note tone="warn">
          This is already in the shed: {quantity} {chosen?.unit}{" "}
          {chosen?.label} on {formatDate(date)} at the same price. If it went
          through the first time, nothing more is needed. A lot recorded twice
          cannot be deleted afterwards.
        </Note>
      ) : null}

      {error ? <Note tone="danger">{error}</Note> : null}

      <Button
        className="w-full"
        disabled={saving || !chosen || total === null}
        onClick={
          alreadyRecorded && !confirmedDuplicate
            ? () => setConfirmedDuplicate(true)
            : save
        }
      >
        {saving
          ? "Saving…"
          : alreadyRecorded && !confirmedDuplicate
            ? "This is a second purchase — record it"
            : "Record the purchase"}
      </Button>
    </>
  );
}

/**
 * Taking a lot back off the shed, when it was never bought.
 *
 * Offered only where it can be true: a lot nothing has been drawn from. One
 * purchase written down twice is the farm's commonest stock mistake — six
 * lots of urea, three of them repeats — and until this existed the only cure
 * was an owner with a database console, which in practice meant the phantom
 * sacks stayed on the books.
 *
 * Two taps, because it is not an undo: the second one says what it is.
 */
/**
 * The purchases behind a figure, folded away.
 *
 * Jamie's rule, after the urea: a lot is bookkeeping, and the man at the shed
 * should never be asked which sack. But the purchases are still where the
 * money is, and taking one off is how a trip to town written down twice gets
 * corrected — so they are kept, one tap away, and nothing is asked of anybody
 * who does not go looking.
 */
export function Purchases({
  label, lots,
}: {
  label: string;
  lots: readonly {
    id: string;
    date: string;
    quantity: number;
    remaining: number;
    unit: string;
    sold: number;
    supplier?: string | null;
    totalCentavos: number;
    untouched: boolean;
    label: string;
  }[];
}) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <Button variant="quiet" size="md" className="px-0" onClick={() => setOpen(true)}>
        {lots.length === 1 ? "1 purchase" : `${lots.length} purchases`}
      </Button>
    );
  }

  return (
    <div>
      <Button variant="quiet" size="md" className="px-0" onClick={() => setOpen(false)}>
        Hide the purchases
      </Button>
      <ul className="mt-1">
        {lots.map((l) => (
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
              * Only where nothing has been drawn from it. A lot that has fed a
              * plot is a lot the farm had, whatever the paperwork says.
              */}
            {l.untouched ? (
              <VoidLot
                id={l.id}
                label={label}
                date={l.date}
                quantity={l.quantity}
                unit={l.unit}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VoidLot({
  id, label, date, quantity, unit,
}: {
  id: string;
  label: string;
  date: string;
  quantity: number;
  unit: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setSaving(true);
    setError(null);
    const result = await send({
      id: newId(),
      endpoint: "/api/inputs",
      body: {
        kind: "void",
        id,
        reason: "Entered twice. The shed was never given this.",
      },
      describe: `took ${quantity} ${unit} ${label} of ${formatDate(date)} off the shed`,
    });
    setSaving(false);
    if (result.ok || result.queued) {
      setAsking(false);
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  if (!asking) {
    return (
      <Button variant="quiet" size="md" className="px-0" onClick={() => setAsking(true)}>
        Entered twice?
      </Button>
    );
  }

  return (
    <div>
      <Note tone="warn">
        Take this lot off the shed? Stock drops by {quantity} {unit}. Nothing
        was ever drawn from it, so no plot&rsquo;s costs change.
      </Note>
      {error ? <Note tone="danger">{error}</Note> : null}
      <div className="flex gap-3">
        <Button size="md" disabled={saving} onClick={remove}>
          {saving ? "Taking it off…" : "It was never bought"}
        </Button>
        <Button variant="quiet" size="md" disabled={saving} onClick={() => setAsking(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
