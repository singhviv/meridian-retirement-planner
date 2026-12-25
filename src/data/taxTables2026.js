// Multi-year US tax tables (bundled 2026 + 2027 offline fallback + runtime JSON packs)
// with automatic Jan-1 rollover, declarative legislative rules, and dynamic year loading.
//
// File name kept as taxTables2026.js for import stability; it now manages every published year.

import { BUNDLED_TAX_PACKS } from './taxYears/bundled.js';

export const FIRST_TAX_YEAR = 2026;

const DEFAULT_RULES = {
  seniorBonus: {
    perPerson: 6000,
    firstYear: 2025,
    lastYear: 2028,
    phaseoutStart: { mfj: 150000, single: 75000 },
    phaseoutRate: 0.06,
  },
  acaEnhancedPtc: false,
  niit: { mfj: 250000, single: 200000, rate: 0.038 },
  ssProvisional: {
    mfj: { tier1: 32000, tier2: 44000 },
    single: { tier1: 25000, tier2: 34000 },
  },
  stateScheduleYear: 2026,
  stateOverrides: {},
};

function cloneAndConvertBrackets(list) {
  return (list || []).map((b) => ({
    ...b,
    max: b.max == null || b.max === Infinity ? Infinity : Number(b.max),
  }));
}

export function validateTaxPack(raw) {
  if (!raw || typeof raw !== 'object') return 'Tax pack must be an object';
  const y = Number(raw.year);
  if (!Number.isInteger(y) || y < FIRST_TAX_YEAR || y > 2100) return 'Invalid tax pack year';
  if (!raw.standardDeduction || !(Number(raw.standardDeduction.mfj) > 0) || !(Number(raw.standardDeduction.single) > 0)) {
    return `Tax pack ${y}: missing standardDeduction`;
  }
  if (!raw.agedAddOn || !Number.isFinite(Number(raw.agedAddOn.mfjPerSpouse))) {
    return `Tax pack ${y}: missing agedAddOn`;
  }
  for (const status of ['mfj', 'single']) {
    if (!Array.isArray(raw.federalBrackets?.[status]) || raw.federalBrackets[status].length < 2) {
      return `Tax pack ${y}: missing federalBrackets.${status}`;
    }
    if (!Array.isArray(raw.ltcgBrackets?.[status]) || raw.ltcgBrackets[status].length < 2) {
      return `Tax pack ${y}: missing ltcgBrackets.${status}`;
    }
    if (!Array.isArray(raw.irmaa?.[status]) || raw.irmaa[status].length < 2) {
      return `Tax pack ${y}: missing irmaa.${status}`;
    }
  }
  if (!Array.isArray(raw.acaApplicablePct) || raw.acaApplicablePct.length < 2) {
    return `Tax pack ${y}: missing acaApplicablePct`;
  }
  if (!raw.medicare || !(Number(raw.medicare.partBMonthly) > 0)) {
    return `Tax pack ${y}: missing medicare rates`;
  }
  if (!raw.contributionLimits || !(Number(raw.contributionLimits.k401) > 0)) {
    return `Tax pack ${y}: missing contributionLimits`;
  }
  if (!raw.fpl || typeof raw.fpl !== 'object' || Object.keys(raw.fpl).length === 0) {
    return `Tax pack ${y}: missing fpl table`;
  }
  return null;
}

export function normalizeTaxPack(raw) {
  const err = validateTaxPack(raw);
  if (err) throw new Error(err);
  const rules = {
    seniorBonus: { ...DEFAULT_RULES.seniorBonus, ...(raw.rules?.seniorBonus || {}) },
    acaEnhancedPtc: Boolean(raw.rules?.acaEnhancedPtc),
    niit: { ...DEFAULT_RULES.niit, ...(raw.rules?.niit || {}) },
    ssProvisional: {
      mfj: { ...DEFAULT_RULES.ssProvisional.mfj, ...(raw.rules?.ssProvisional?.mfj || {}) },
      single: { ...DEFAULT_RULES.ssProvisional.single, ...(raw.rules?.ssProvisional?.single || {}) },
    },
    stateScheduleYear: Number(raw.rules?.stateScheduleYear) || 2026,
    stateOverrides: raw.rules?.stateOverrides && typeof raw.rules.stateOverrides === 'object' ? raw.rules.stateOverrides : {},
  };
  return {
    ...raw,
    year: Number(raw.year),
    federalBrackets: {
      mfj: cloneAndConvertBrackets(raw.federalBrackets.mfj),
      single: cloneAndConvertBrackets(raw.federalBrackets.single),
    },
    ltcgBrackets: {
      mfj: cloneAndConvertBrackets(raw.ltcgBrackets.mfj),
      single: cloneAndConvertBrackets(raw.ltcgBrackets.single),
    },
    irmaa: {
      mfj: cloneAndConvertBrackets(raw.irmaa.mfj),
      single: cloneAndConvertBrackets(raw.irmaa.single),
    },
    saltCap: {
      cap: Number(raw.saltCap?.cap ?? 40400),
      phaseoutStart: Number(raw.saltCap?.phaseoutStart ?? 505000),
      floor: Number(raw.saltCap?.floor ?? 10000),
      sunsetAfterYear: Number(raw.saltCap?.sunsetAfterYear ?? 2029),
      postSunsetCap: Number(raw.saltCap?.postSunsetCap ?? 10000),
    },
    estateExemptionPerPerson: Number(raw.estateExemptionPerPerson) || 15000000,
    rules,
    verifiedOn: raw.verifiedOn || 'bundled',
    sources: Array.isArray(raw.sources) ? raw.sources : [],
  };
}

export function getDetectedCalendarYear() {
  const now = new Date().getFullYear();
  return Math.max(FIRST_TAX_YEAR, now);
}

function resolveBaseYear() {
  let override = null;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.__MERIDIAN_BASE_YEAR__) {
      override = Number(globalThis.__MERIDIAN_BASE_YEAR__);
    } else if (typeof process !== 'undefined' && process.env && process.env.MERIDIAN_BASE_YEAR) {
      override = Number(process.env.MERIDIAN_BASE_YEAR);
    } else if (typeof window !== 'undefined' && window.location?.search) {
      const q = new URLSearchParams(window.location.search).get('taxYear');
      if (q) override = Number(q);
    }
  } catch {
    override = null;
  }
  if (Number.isFinite(override) && override >= 2020 && override <= 2100) return Math.round(override);
  return getDetectedCalendarYear();
}

// First projected calendar year (rolls automatically on Jan 1; override via
// MERIDIAN_BASE_YEAR env var, globalThis.__MERIDIAN_BASE_YEAR__, or ?taxYear=YYYY)
export const BASE_YEAR = resolveBaseYear();

export const TAX_TABLES = {};
export const FPL_TABLES = {};
const _runtimeRawPacks = new Map();

function applyNormalizedPack(norm) {
  TAX_TABLES[norm.year] = norm;
  if (norm.fpl && typeof norm.fpl === 'object') {
    for (const [k, row] of Object.entries(norm.fpl)) {
      const fy = Number(k);
      if (Number.isInteger(fy) && row && Number(row.base) > 0) {
        FPL_TABLES[fy] = row;
      }
    }
  }
}

for (const raw of Object.values(BUNDLED_TAX_PACKS)) {
  applyNormalizedPack(normalizeTaxPack(raw));
}

export const BUNDLED_LATEST_TAX_YEAR = Math.max(...Object.keys(TAX_TABLES).map(Number));
export let LATEST_TAX_YEAR = BUNDLED_LATEST_TAX_YEAR;
export let LATEST_FPL_YEAR = Math.max(...Object.keys(FPL_TABLES).map(Number));

const _packStatus = {
  source: 'bundled', // 'bundled' | 'cache' | 'network'
  detectedYear: getDetectedCalendarYear(),
  bundledLatestYear: BUNDLED_LATEST_TAX_YEAR,
  activeLatestYear: LATEST_TAX_YEAR,
  loadedYears: Object.keys(TAX_TABLES).map(Number).sort((a, b) => a - b),
  lastCheckedAt: null,
  lastError: null,
};

function syncMetaCounts() {
  const taxYears = Object.keys(TAX_TABLES).map(Number).sort((a, b) => a - b);
  const fplYears = Object.keys(FPL_TABLES).map(Number).sort((a, b) => a - b);
  LATEST_TAX_YEAR = taxYears[taxYears.length - 1] || BUNDLED_LATEST_TAX_YEAR;
  LATEST_FPL_YEAR = fplYears[fplYears.length - 1] || 2026;
  _packStatus.activeLatestYear = LATEST_TAX_YEAR;
  _packStatus.loadedYears = taxYears;
  _packStatus.detectedYear = getDetectedCalendarYear();
}

export function registerRuntimeTaxPack(rawPack, { source = 'network', checkedAt = null } = {}) {
  const norm = normalizeTaxPack(rawPack);
  const prev = TAX_TABLES[norm.year];
  const changed =
    !prev ||
    prev.verifiedOn !== norm.verifiedOn ||
    JSON.stringify(prev.standardDeduction) !== JSON.stringify(norm.standardDeduction) ||
    JSON.stringify(prev.federalBrackets) !== JSON.stringify(norm.federalBrackets) ||
    JSON.stringify(prev.rules) !== JSON.stringify(norm.rules);
  applyNormalizedPack(norm);
  _runtimeRawPacks.set(norm.year, JSON.parse(JSON.stringify(rawPack)));
  syncMetaCounts();
  _packStatus.source = source;
  if (checkedAt) _packStatus.lastCheckedAt = checkedAt;
  _packStatus.lastError = null;
  return { year: norm.year, changed };
}

export function exportRuntimeTaxPacks() {
  return Array.from(_runtimeRawPacks.values());
}

export function hydrateRuntimeTaxPacks(rawPacks, meta = {}) {
  if (!Array.isArray(rawPacks) || !rawPacks.length) return false;
  let changed = false;
  for (const raw of rawPacks) {
    try {
      const res = registerRuntimeTaxPack(raw, meta);
      if (res.changed) changed = true;
    } catch {
      // Ignore invalid runtime entries and keep bundled fallback safe
    }
  }
  return changed;
}

export function getTaxPackStatus() {
  return {
    ..._packStatus,
    detectedYear: getDetectedCalendarYear(),
    loadedYears: [..._packStatus.loadedYears],
  };
}

export function setTaxPackStatus(patch = {}) {
  Object.assign(_packStatus, patch);
  _packStatus.detectedYear = getDetectedCalendarYear();
}

export function getActiveBaseYear() {
  return BASE_YEAR;
}

export function getLatestTaxYear() {
  return LATEST_TAX_YEAR;
}

export function getLatestFplYear() {
  return LATEST_FPL_YEAR;
}

export function getAvailableTaxYears() {
  return Object.keys(TAX_TABLES).map(Number).sort((a, b) => a - b);
}

// Resolves a plan's effective starting tax/projection year:
// 'auto' (default) -> BASE_YEAR (detected calendar year >= 2026);
// explicit numeric string (e.g. '2026', '2027', '2028') -> that chosen year.
export function resolvePlanStartYear(plan) {
  const mode = plan?.strategy?.taxYearMode;
  if (mode && mode !== 'auto') {
    const y = Math.round(Number(mode));
    if (Number.isInteger(y) && y >= FIRST_TAX_YEAR && y <= 2100) return y;
  }
  return BASE_YEAR;
}

// OBBBA "senior bonus" deduction defaults (2025-2028), mirrored per year inside pack.rules
export const OBBBA_SENIOR_DEDUCTION = {
  perPerson: 6000,
  firstYear: 2025,
  lastYear: 2028,
  phaseoutStart: { mfj: 150000, single: 75000 },
  phaseoutRate: 0.06,
};

export function getTaxTableYear(year) {
  const y = Math.round(Number(year) || BASE_YEAR);
  const avail = getAvailableTaxYears();
  if (TAX_TABLES[y]) return y;
  if (y <= FIRST_TAX_YEAR) return avail[0] || FIRST_TAX_YEAR;
  // Find highest published year <= y (supports gaps or future packs cleanly)
  let best = avail[0] || FIRST_TAX_YEAR;
  for (const ay of avail) {
    if (ay <= y) best = ay;
  }
  return Math.min(LATEST_TAX_YEAR, best);
}

export function getTaxTable(year = BASE_YEAR) {
  return TAX_TABLES[getTaxTableYear(year)];
}

export function getTaxRulesForYear(year = BASE_YEAR) {
  return getTaxTable(year)?.rules || DEFAULT_RULES;
}

export function getSaltCapForYear(year = BASE_YEAR, inflFactor = 1) {
  const y = Math.round(Number(year) || BASE_YEAR);
  const tbl = getTaxTable(y);
  const cfg = tbl.saltCap;
  if (cfg.sunsetAfterYear && y > cfg.sunsetAfterYear) {
    return {
      cap: cfg.postSunsetCap ?? 10000,
      phaseoutStart: Infinity,
      floor: cfg.postSunsetCap ?? 10000,
      sunsetApplied: true,
    };
  }
  return {
    cap: cfg.cap * inflFactor,
    phaseoutStart: cfg.phaseoutStart * inflFactor,
    floor: cfg.floor * inflFactor,
    sunsetApplied: false,
  };
}

export function getTablesMeta() {
  return getAvailableTaxYears().map((y) => {
    const t = TAX_TABLES[y];
    return { year: t.year, verifiedOn: t.verifiedOn, sources: t.sources };
  });
}

// ---------------------------------------------------------------------------
// Statutorily unindexed thresholds (defaults / compatibility exports)
// ---------------------------------------------------------------------------
export const NIIT_THRESHOLD = {
  mfj: 250000,
  single: 200000,
  rate: 0.038,
};

export const SS_PROVISIONAL_THRESHOLDS = {
  mfj: { tier1: 32000, tier2: 44000 },
  single: { tier1: 25000, tier2: 34000 },
};

// ---------------------------------------------------------------------------
// Backward-compatible 2026 aliases (used by older imports & tests)
// ---------------------------------------------------------------------------
export const STANDARD_DEDUCTION_2026 = TAX_TABLES[2026].standardDeduction;
export const SENIOR_DEDUCTION_2026 = TAX_TABLES[2026].agedAddOn;
export const FEDERAL_BRACKETS_2026 = TAX_TABLES[2026].federalBrackets;
export const LTCG_BRACKETS_2026 = TAX_TABLES[2026].ltcgBrackets;
export const IRMAA_TIERS_2026 = TAX_TABLES[2026].irmaa;
export const QCD_ANNUAL_LIMIT_2026 = TAX_TABLES[2026].qcdLimit;

export function getMedicareBaseAnnual(year = BASE_YEAR) {
  const m = getTaxTable(year).medicare;
  return { partB: m.partBMonthly * 12, partD: m.partDMonthly * 12, medigap: m.medigapMonthly * 12 };
}
export const MEDICARE_BASE_ANNUAL_2026 = getMedicareBaseAnnual(2026);

// Official 2026 HHS Federal Poverty Guidelines (contiguous US + AK & HI)
// Family of 4 (contiguous US) = $15,960 + 3 * $5,680 = $33,000 -> 400% FPL = $132,000
export const FPL_2026 = FPL_TABLES[2026];

export function getFplForYear(fplYear, householdSize, stateCode = '') {
  const t = FPL_TABLES[Math.min(LATEST_FPL_YEAR, Math.max(2025, Math.round(Number(fplYear) || LATEST_FPL_YEAR)))];
  const size = Math.max(1, Math.round(Number(householdSize) || 1));
  const row = stateCode === 'AK' ? t.AK : stateCode === 'HI' ? t.HI : t;
  return row.base + (size - 1) * row.perAdditionalPerson;
}

export function getFpl2026(householdSize, stateCode = '') {
  return getFplForYear(2026, householdSize, stateCode);
}

// ACA coverage-year poverty line (coverage year N uses FPL published for N-1)
export function getAcaFpl(coverageYear, householdSize, stateCode = '') {
  return getFplForYear(getTaxTable(coverageYear).acaFplYear, householdSize, stateCode);
}

// IRS Uniform Lifetime Table (SECURE 2.0 updated divisors)
export const RMD_DIVISORS = {
  72: 27.4, 73: 26.5, 74: 25.5, 75: 24.6, 76: 23.7, 77: 22.9, 78: 22.0,
  79: 21.1, 80: 20.2, 81: 19.4, 82: 18.5, 83: 17.7, 84: 16.8, 85: 16.0,
  86: 15.2, 87: 14.4, 88: 13.7, 89: 12.9, 90: 12.2, 91: 11.5, 92: 10.8,
  93: 10.1, 94: 9.5, 95: 8.9, 96: 8.4, 97: 7.8, 98: 7.3, 99: 6.8,
  100: 6.4, 101: 6.0, 102: 5.6, 103: 5.2, 104: 4.9, 105: 4.6,
};

export function getRmdDivisor(age) {
  if (age < 72) return null;
  if (age >= 105) return 4.6;
  return RMD_DIVISORS[Math.floor(age)] || 10.0;
}

// SECURE 2.0 RMD Start Age
export function getRmdStartAge(dobString) {
  const year = parseInt(String(dobString || '1977-01-01').slice(0, 4), 10) || 1977;
  if (year <= 1950) return 72;
  if (year <= 1959) return 73;
  return 75;
}

export function getAgeFromDob(dobString, referenceYear = BASE_YEAR) {
  if (!dobString) return 49;
  const parts = String(dobString).split('-');
  const y = parseInt(parts[0], 10);
  if (!Number.isFinite(y)) return 49;
  return Math.max(0, Math.min(110, referenceYear - y));
}

// Birth month (1-12) used for the age-59½ test
export function getBirthMonth(dobString) {
  const m = parseInt(String(dobString || '').split('-')[1], 10);
  return Number.isFinite(m) && m >= 1 && m <= 12 ? m : 7;
}

// True when the owner has reached 59½ at some point during the calendar year in which they reach `ageInYear`.
// (Withdrawals are modeled as occurring after the 59½ date in that year.)
export function reaches595InYear(ageInYear, dobString) {
  if (ageInYear >= 60) return true;
  if (ageInYear === 59) return getBirthMonth(dobString) <= 6;
  return false;
}

export const PRIMARY_HOME_CG_EXCLUSION = { mfj: 500000, single: 250000 };
