# The Plan calendar: what was actually done

Design direction, for approval before any code is written.

---

## 1. The premise needs one correction first

The brief says the calendar should reflect "the expenses Anthony is logging."
If we build it that way, two of the three activities you named would barely
show up.

Since the inputs build, work reaches the books by **three** different routes:

| Route | What lands | Example |
|---|---|---|
| An expense | date, activity, plot, amount | "Foliar spray — ₱1,800, plot 17" |
| A stock draw | date, cycle, input, quantity | 40 kg of urea used on plot 17 |
| A protocol round | date, activity, cycle/block | "Month-5 foliar round, done 2 Dec" |

**Fertilisation is now usually a draw, not an expense.** Anthony opens the
plot, taps *Record inputs used*, types the kilos. No expense row is written —
the cost comes from the stock. A calendar reading only `expenses` would show
an empty Tuesday on the day the farm fertilised twelve hectares.

**Induction and foliar are usually protocol rounds.** When he answers a round
on the plot page, it writes to `protocol_plan.done_on` and draws the stock. No
expense row there either.

So the calendar reads all three. This is not scope creep — it is the
difference between a calendar that is right and one that is quietly, silently
wrong on exactly the days you care about most.

### The de-duplication rule

A protocol round *creates* draws, tagged with its `protocol_plan_id`. Left
alone, one foliar round would appear as two dots on the same day: the round,
and the stock it consumed.

**Rule: a draw carrying a `protocol_plan_id` is folded into its round and
never shown separately.** The round is the event; the stock is a detail of it,
shown inside the day modal under that round.

---

## 2. The question this screen answers

The Plan tab today shows the **Agenda** — tasks and protocol rounds that are
*due*. Forward-looking. The calendar you are describing is backward-looking:
what was *done*.

These are different questions and both are worth answering. The proposal:

```
Plan
├── Cash on hand                  (unchanged)
├── ▸ What was done               ← NEW: three-month calendar
├── ▸ What is coming up           (the existing Agenda, unchanged)
├── Land use                      (unchanged)
└── Cost per plant                (unchanged)
```

The calendar goes **above** the Agenda, because you said the tab is barely
used today, and the reason is that it opens on a planning list for a farm
whose manager plans in his head. A record of the last ninety days is
something all three of you will actually look at.

**Decision needed:** calendar above the Agenda, or below it?

---

## 3. Layout

### Three months, stacked, current month first

```
┌─────────────────────────────┐
│  [All plots] [1] [2] [4] …  │  ← filter chips, horizontal scroll
├─────────────────────────────┤
│  ● Fertilise  ● Foliar      │  ← legend, two rows
│  ● Induce     ● Protect     │
│  ● Plant      ● Harvest     │
├─────────────────────────────┤
│  DECEMBER 2026              │
│  M  T  W  T  F  S  S        │
│     1  2  3  4  5  6        │
│        ●●                   │  ← 2 Dec: foliar + fertilise
│  7  8  9 10 11 12 13        │
│  ●           ●●●            │
│  …                          │
├─────────────────────────────┤
│  NOVEMBER 2026              │
│  …                          │
├─────────────────────────────┤
│  OCTOBER 2026               │
│  …                          │
└─────────────────────────────┘
```

**Why current month first rather than chronological.** You land on today
without scrolling. Scrolling down goes back in time, which is the direction
the question runs — "what did we do before this?" The alternative, oldest at
the top, means opening the tab on October every single time.

**Decision needed:** current month first, or strict chronological order?

### The numbers that make it fit

At 390px (Anthony's phone) with the page's 16px gutters: 358px ÷ 7 columns =
**51px per cell**. That clears the 44px minimum tap target with room, and
holds a date number plus a row of four 6px dots. Three month grids stack to
roughly 900px of scroll — one flick.

A day with more than four kinds of work shows three dots and a `+2`. The
modal has the rest; the grid is an index, not a report.

---

## 4. Colour

Six colours and a grey. Your three choices are kept.

| Colour | Covers | Why it earns a colour |
|---|---|---|
| **Blue** | Induction / forcing | Your choice. The hinge of the season |
| **Green** | Foliar feed | Your choice |
| **Amber** | Fertilise — side-dress, granular | Your third key activity; kept apart from foliar because they are different decisions on different months |
| **Yellow** | Planting, land prep, planting material | Your choice |
| **Purple** | Protection — weeds, pests, disease | One colour, not three: the question "did we spray anything" is commoner than which |
| **Rust** | Harvest and post-harvest | The other thing that defines a month |
| **Grey** | Everything else — upkeep, machines, selling, crew, overheads | Present so a day is never falsely empty |

### Colour cannot be the only channel

One of your three users is a man, and roughly one man in twelve has some
colour vision deficiency. At 6px, blue and purple are a coin flip for him.

So: **the dot says a day is not empty and roughly what kind of work. The modal
says what actually happened.** The colours are chosen to differ in lightness
as well as hue, so they read as distinct even in greyscale, and the legend is
always on screen rather than hidden behind a toggle. We are not asking anyone
to diagnose a field from a dot.

---

## 5. The day modal

Tapping any day with work opens it. Grouped **by plot**, because that is how
you asked the question — "what was deployed that day for which plot."

```
┌──────────────────────────────┐
│  Tuesday 2 December      ✕  │
├──────────────────────────────┤
│  PLOT 17 · pineapple         │
│  ● Foliar round (month 5)    │
│    40 kg urea, 12 kg MOP     │
│    ₱3,120                    │
│  ● Deweed                    │
│    ₱1,800 · "west side"      │
├──────────────────────────────┤
│  PLOT 4 · pineapple          │
│  ● Side-dress                │
│    ₱2,400                    │
├──────────────────────────────┤
│  Total that day      ₱7,320  │
└──────────────────────────────┘
```

Each plot heading links to the plot page. Money is shown because you will ask,
but it is the last thing in each row, not the first: the question is what was
done, not what it cost.

---

## 6. The filter

A chip row above the calendar: **All plots**, then one chip per plot that has
any work in the window. Plots with nothing in ninety days are left out rather
than shown as dead chips.

Choosing a plot redraws the dots for that plot only, and the day modal narrows
with it. The filter persists while you scroll between months but is **not**
remembered between visits — a filter you forgot you set is a calendar that
lies to you, and this is a screen people will open quickly and trust at a
glance.

**Decision needed:** should the filter survive leaving and returning to the
tab? I would say no, for the reason above.

---

## 7. What this is not

- **Not editable.** You cannot drag work to another day. The calendar reads
  the books; it does not write them. Corrections go through the cost entry
  that owns them, which keeps the revision history honest.
- **Not forward-looking.** Due work stays in the Agenda below. A grid holding
  both "did" and "will do" in the same dots would make the one question it is
  good at — what actually happened — ambiguous.
- **Not a cost report.** Money appears in the modal as context. The reports
  tab answers cost questions properly.

---

## 8. Open questions for you

1. Calendar **above** the Agenda, or below?
2. Current month **first**, or strict chronological (oldest at top)?
3. Should the plot filter be **remembered** between visits? (I suggest no.)
4. Three months is the brief. Worth a "show more" that loads three more, or is
   ninety days genuinely the window?
5. Harvest gets its own colour in this proposal and you did not ask for it.
   Keep it, or fold it into grey?
