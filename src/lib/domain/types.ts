/**
 * The shape of the ledger as the reports see it.
 *
 * Reports are pure functions over these rows. At this farm's volume — roughly
 * two transactions a day, about 700 expense rows a year — reading the whole
 * ledger and computing in one place is both fast enough and far easier to
 * follow a year from now than a stack of SQL views. The invariants still live
 * in the database; only the arithmetic lives here.
 */

import type { Centavos } from "./money";

export type ISODate = string; // yyyy-mm-dd

export type ExpenseCategory =
  | "Labor"
  | "Farm Inputs"
  | "Farm Transport"
  | "Selling Transport"
  | "Machines"
  | "Admin"
  | "Miscellaneous";

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  "Labor",
  "Farm Inputs",
  "Farm Transport",
  "Selling Transport",
  "Machines",
  // Money paid for running the farm rather than for working a plot — the
  // management salary above all. It was Miscellaneous until 0049, where the
  // reasoning is written down.
  "Admin",
  "Miscellaneous",
] as const;

export type Attribution = "direct" | "split" | "farm_wide" | "capital";
export type FarmWideReason = "vehicle" | "selling" | "general" | "animal_care";
export type LabourMode = "daily" | "pakyaw" | "kasama";

export const FARM_WIDE_REASONS: Record<FarmWideReason, string> = {
  vehicle: "Vehicle — repairs, parts, diesel for the farm truck",
  selling: "Selling — tollgates, hauling, market trips",
  general: "General — anything covering the whole farm",
  animal_care: "Animal care",
};

export const LABOUR_MODES: Record<LabourMode, string> = {
  daily: "Daily — per person, per day",
  pakyaw: "Pakyaw — contract price for the whole job",
  kasama: "Kasama — tenant sharecropper",
};

export type CycleStatus =
  | "planned"
  | "land_prep"
  | "planted"
  | "growing"
  | "harvesting"
  | "closed";

export const CYCLE_STATUSES: readonly CycleStatus[] = [
  "planned",
  "land_prep",
  "planted",
  "growing",
  "harvesting",
  "closed",
] as const;

import type { SubPlot } from "./subplots";
export type { SubPlot };

export type Plot = {
  id: string;
  code: string;
  label: string;
  sharesOverhead: boolean;
  active: boolean;
  notes?: string | null;
};

export type PlotArea = {
  plotId: string;
  effectiveFrom: ISODate;
  areaSqm: number;
};

export type Cycle = {
  id: string;
  plotId: string;
  crop: string;
  status: CycleStatus;
  dateStarted: ISODate | null;
  datePlanted: ISODate | null;
  dateClosed: ISODate | null;
  kasamaSharePct: number | null;
  targetForcingDate: ISODate | null;
  targetHarvestDate: ISODate | null;
  /** Where the cycle sits on the protocol. See SubPlot.effectivePlantedOn. */
  effectivePlantedOn?: ISODate | null;
  plantingMaterialSource?: string | null;
  notes?: string | null;
};

export type Expense = {
  id: string;
  date: ISODate;
  category: ExpenseCategory;
  activity: string;
  activityOtherNote?: string | null;
  attribution: Attribution;
  farmWideReason: FarmWideReason | null;
  capitalAssetId: string | null;
  labourMode: LabourMode | null;
  unitPriceCentavos: Centavos | null;
  quantity: number | null;
  amountCentavos: Centavos;
  paidTo?: string | null;
  note?: string | null;
  /** Set when the entry has been corrected since it was first saved. */
  revisedAt?: string | null;
  /** Set by the spreadsheet import, so an imported row can be told apart. */
  importKey?: string | null;
  /**
   * When somebody confirmed this cost belongs to no single plot. Only the
   * unassigned-costs queue writes it, and it is what stops that queue asking
   * the same question twice.
   */
  plotConfirmedAt?: string | null;
};

export type Allocation = {
  expenseId: string;
  plotId: string;
  cycleId: string | null;
  /** The block this cost was tagged to, or null for the whole plot. */
  subPlotId?: string | null;
  amountCentavos: Centavos;
};

export type InputPurchase = {
  id: string;
  date: ISODate;
  inputType: string;
  /** The catalogue's name for it, resolved at load. Never the bare code. */
  inputTypeLabel: string;
  quantity: number;
  unit: string;
  unitCostCentavos: Centavos;
  totalCentavos: Centavos;
  supplier?: string | null;
};

/**
 * Stock leaving the shed. Two kinds, and the difference is the whole point:
 * "applied" went onto a crop and is a cost on that cycle; "sold" left the farm
 * because we over-bought, and is a cost on nothing — so it carries no cycle.
 */
export type InputDraw = {
  id: string;
  purchaseId: string;
  cycleId: string | null;
  reason: "applied" | "sold";
  date: ISODate;
  quantity: number;
  doseNote?: string | null;
  /**
   * The protocol round that took this stock, where one did.
   *
   * It is what lets a round and the sacks it consumed be shown as one job
   * rather than two, and what lets undoing a round put the stock back.
   */
  protocolPlanId?: string | null;
};

export type Harvest = { id: string; cycleId: string; date: ISODate; note?: string | null };
export type HarvestLine = { harvestId: string; product: string; quantity: number };

export type Sale = {
  id: string;
  cycleId: string;
  buyerId: string;
  date: ISODate;
  note?: string | null;
};

export type SaleLine = {
  saleId: string;
  product: string;
  quantity: number;
  unitPriceCentavos: Centavos;
  totalCentavos: Centavos;
  isBulk: boolean;
};

export type CapitalAsset = {
  id: string;
  name: string;
  purchaseDate: ISODate;
  costCentavos: Centavos;
  usefulLifeMonths: number;
  disposedOn: ISODate | null;
  note?: string | null;
};

export type Buyer = { id: string; name: string };

/** What was put on the scale. The two numbers are nothing like each other. */
export type BiomassBasis = "d_leaf" | "whole_plant";

export const BIOMASS_BASES: Record<BiomassBasis, string> = {
  d_leaf: "D-leaf — the leaf you just measured, weighed",
  whole_plant: "Whole plant — cut at the base and weighed",
};

export type LeafMeasurement = {
  id: string;
  cycleId: string;
  date: ISODate;
  avgLengthCm: number;
  sampleSize: number | null;
  /** Null when nothing was weighed that morning. */
  avgWeightGrams?: number | null;
  biomassBasis?: BiomassBasis | null;
};

/**
 * One plant, measured. The average is derived from these, never typed, so it
 * cannot drift from the numbers it came from — and the spread survives, which
 * a lone average throws away.
 */
export type LeafPlantReading = {
  measurementId: string;
  plantNo: number;
  lengthCm: number;
  /** Null when this plant was measured but not weighed. */
  weightGrams?: number | null;
};

/** Soil and leaf are different samples, units and thresholds. See 0042. */
export type LabKind = "soil" | "tissue";

/** One certificate from the laboratory. */
export type LabReport = {
  id: string;
  reportNo: string;
  kind: LabKind;
  laboratory: string;
  /** When the sample was taken. The date the numbers are about. */
  sampledOn: ISODate;
  /** When the paper arrived. Null until it has. */
  issuedOn: ISODate | null;
  /** The lab's own wording for its analysis dates, kept verbatim. */
  analysisNote: string | null;
  note: string | null;
};

/** What a laboratory can measure, and in what unit. */
export type LabDetermination = {
  code: string;
  label: string;
  /** '%', 'mg/kg', 'cmol/kg', or empty for pH, which has none. */
  unit: string;
  kind: LabKind;
  method: string | null;
  sortOrder: number;
  active: boolean;
};

/** One number: this report, this plot, this determination. */
export type LabResult = {
  reportId: string;
  plotId: string;
  determination: string;
  /** The laboratory's code for this one bag. Null on an older entry. */
  labCode: string | null;
  value: number;
};

/**
 * How a result reads against its target. Ordered low to high, and the order
 * matters: the screen sorts and colours by it.
 */
export type LabBand = "very_low" | "suboptimal" | "optimal" | "high";

/** One band of one determination, and where its numbers came from. */
export type LabRange = {
  determination: string;
  band: LabBand;
  unit: string;
  /** Inclusive. Null means the band is open at the bottom. */
  lowerValue: number | null;
  /** Exclusive, so bands meet without overlapping. Null means open at the top. */
  upperValue: number | null;
  source: string;
  note: string | null;
};

export type Task = {
  id: string;
  plotId: string | null;
  cycleId: string | null;
  title: string;
  activity: string | null;
  dueDate: ISODate;
  isCritical: boolean;
  doneAt: string | null;
};

/** Assumptions the reports rest on, kept as data so they can be corrected. */
export type FarmSettings = {
  targetPlantsPerSqm: number;
  pineappleMonthsToHarvest: number;
  /** D-leaf length at which the plants are big enough to force. */
  dleafForcingCm: number;
  /** Months from forcing to harvest. */
  monthsForcingToHarvest: number;
  dleafSampleSize: number;
};

export const DEFAULT_SETTINGS: FarmSettings = {
  targetPlantsPerSqm: 2.5,
  pineappleMonthsToHarvest: 18,
  dleafForcingCm: 100,
  monthsForcingToHarvest: 5,
  dleafSampleSize: 10,
};
export type Crop = { code: string; label: string };
export type Product = { code: string; label: string; sortOrder: number; isGrade: boolean };
export type Activity = {
  code: string;
  label: string;
  activityGroup: string;
  defaultCategory: ExpenseCategory | null;
  /**
   * When set, choosing this activity settles the attribution: the cost is
   * whole-farm for this reason and the form stops asking. Feeding an animal is
   * not a cost any one plot carries, and it never was — so it is not a question
   * worth putting to him every week.
   */
  impliesFarmWideReason?: FarmWideReason | null;
  /**
   * False for a code that has been retired.
   *
   * Retired codes are kept, not deleted: eighteen months of expenses point at
   * them, and the cost list still has to be able to print their labels. So
   * anything offering a choice filters on this, and anything rendering
   * history does not.
   */
  active?: boolean;
};

/**
 * A nutrient the farm can apply, and whether it is an oxide.
 *
 * `element` and `elementFactor` are set only where the sack is labelled in an
 * oxide and the laboratory reports the plain element: P2O5 against P, K2O
 * against K. Both are shown, never one converted in place of the other.
 */
export type Nutrient = {
  code: string;
  label: string;
  symbol: string;
  element: string | null;
  elementFactor: number | null;
  sortOrder: number;
};

/** Percent by weight of one nutrient in one product, and where it came from. */
export type InputNutrient = {
  inputType: string;
  nutrient: string;
  percent: number;
  source: string;
};

/** Everything the reports read. Loaded once, reused across every cut. */
export type Ledger = {
  plots: Plot[];
  plotAreas: PlotArea[];
  cycles: Cycle[];
  expenses: Expense[];
  allocations: Allocation[];
  purchases: InputPurchase[];
  inputTypes: {
    code: string;
    label: string;
    unit: string;
    /** Kilos in one unit, where the pack size is known. */
    kgPerUnit: number | null;
    /** Which shelf of the shed; see 0038. */
    category: "care" | "protection" | "forcing";
    /** False means retired: no longer offered for buying, still drawable. */
    active: boolean;
  }[];
  draws: InputDraw[];
  harvests: Harvest[];
  harvestLines: HarvestLine[];
  sales: Sale[];
  saleLines: SaleLine[];
  plantCounts: { cycleId: string; date: ISODate; count: number; note?: string | null }[];
  capitalAssets: CapitalAsset[];
  buyers: Buyer[];
  products: Product[];
  activities: Activity[];
  crops: Crop[];
  subPlots: SubPlot[];
  leafMeasurements: LeafMeasurement[];
  leafPlants: LeafPlantReading[];
  labReports: LabReport[];
  labDeterminations: LabDetermination[];
  labResults: LabResult[];
  labRanges: LabRange[];
  nutrients: Nutrient[];
  inputNutrients: InputNutrient[];
  boundaries: { plotId: string; part: string; ring: [number, number][]; areaSqm: number }[];
  tasks: Task[];
  settings: FarmSettings;
};

export const EMPTY_LEDGER: Ledger = {
  plots: [], plotAreas: [], cycles: [], expenses: [], allocations: [],
  purchases: [], inputTypes: [], draws: [], harvests: [], harvestLines: [], sales: [],
  saleLines: [], plantCounts: [], capitalAssets: [], buyers: [], products: [],
  activities: [], crops: [], subPlots: [], leafMeasurements: [], leafPlants: [],
  nutrients: [], inputNutrients: [],
  labReports: [], labDeterminations: [], labResults: [], labRanges: [],
  boundaries: [], tasks: [],
  settings: DEFAULT_SETTINGS,
};
