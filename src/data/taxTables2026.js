// Multi-year US tax tables (2026 + 2027 official figures) with automatic Jan-1 rollover.
// Federal brackets/LTCG/std deduction, OBBBA senior deduction, NIIT, SS provisional income,
// Medicare Part B/D + IRMAA (2-year lookback), ACA applicable %, HHS FPL, SECURE 2.0 RMDs, QCD,
// contribution limits. Years beyond the latest table are indexed from the latest table by inflation.
//
// File name kept as taxTables2026.js for import stability; it now holds every published year.

// ---------------------------------------------------------------------------
// Active projection start year
// ---------------------------------------------------------------------------
export const FIRST_TAX_YEAR = 2026;
export const LATEST_TAX_YEAR = 2027;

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
  const now = new Date().getFullYear();
  return Math.max(FIRST_TAX_YEAR, now);
}

// First projected calendar year (rolls automatically on Jan 1; override via
// MERIDIAN_BASE_YEAR env var, globalThis.__MERIDIAN_BASE_YEAR__, or ?taxYear=YYYY)
export const BASE_YEAR = resolveBaseYear();

// ---------------------------------------------------------------------------
// Published tables keyed by tax year
// ---------------------------------------------------------------------------
export const TAX_TABLES = {
  2026: {
    year: 2026,
    standardDeduction: { mfj: 32200, single: 16100 },
    agedAddOn: { mfjPerSpouse: 1650, single: 2050 },
    federalBrackets: {
      mfj: [
        { rate: 0.10, max: 24800 },
        { rate: 0.12, max: 100800 },
        { rate: 0.22, max: 211400 },
        { rate: 0.24, max: 403550 },
        { rate: 0.32, max: 512450 },
        { rate: 0.35, max: 768700 },
        { rate: 0.37, max: Infinity },
      ],
      single: [
        { rate: 0.10, max: 12400 },
        { rate: 0.12, max: 50400 },
        { rate: 0.22, max: 105700 },
        { rate: 0.24, max: 201775 },
        { rate: 0.32, max: 256225 },
        { rate: 0.35, max: 640600 },
        { rate: 0.37, max: Infinity },
      ],
    },
    ltcgBrackets: {
      mfj: [
        { rate: 0.00, max: 98900 },
        { rate: 0.15, max: 613700 },
        { rate: 0.20, max: Infinity },
      ],
      single: [
        { rate: 0.00, max: 49450 },
        { rate: 0.15, max: 545500 },
        { rate: 0.20, max: Infinity },
      ],
    },
    // Medicare (CMS 2026 fact sheet, Nov 14 2025)
    medicare: { partBMonthly: 202.9, partDMonthly: 50, medigapMonthly: 220 },
    irmaa: {
      // annual per-person surcharge (Part B + Part D IRMAA)
      mfj: [
        { tier: 0, max: 218000, annualPerPerson: 0 },
        { tier: 1, max: 274000, annualPerPerson: 1148.4 },
        { tier: 2, max: 342000, annualPerPerson: 2884.8 },
        { tier: 3, max: 410000, annualPerPerson: 4620 },
        { tier: 4, max: 750000, annualPerPerson: 6355.2 },
        { tier: 5, max: Infinity, annualPerPerson: 6936 },
      ],
      single: [
        { tier: 0, max: 109000, annualPerPerson: 0 },
        { tier: 1, max: 137000, annualPerPerson: 1148.4 },
        { tier: 2, max: 171000, annualPerPerson: 2884.8 },
        { tier: 3, max: 205000, annualPerPerson: 4620 },
        { tier: 4, max: 500000, annualPerPerson: 6355.2 },
        { tier: 5, max: Infinity, annualPerPerson: 6936 },
      ],
    },
    // ACA required contribution % of household income (Rev. Proc. 2025-25), linear within bands
    acaApplicablePct: [
      { from: 0, to: 133, start: 0.021, end: 0.021 },
      { from: 133, to: 150, start: 0.0314, end: 0.0419 },
      { from: 150, to: 200, start: 0.0419, end: 0.066 },
      { from: 200, to: 250, start: 0.066, end: 0.0844 },
      { from: 250, to: 300, start: 0.0844, end: 0.0996 },
      { from: 300, to: 400, start: 0.0996, end: 0.0996 },
    ],
    // ACA coverage year N uses the HHS poverty guideline published for year N-1
    acaFplYear: 2025,
    qcdLimit: 111000,
    saltCap: { cap: 40400, phaseoutStart: 505000, floor: 10000 },
    contributionLimits: {
      k401: 24500, k401CatchUp50: 8000, k401CatchUp6063: 11250,
      ira: 7500, iraCatchUp50: 1100,
      hsaSelf: 4400, hsaFamily: 8750, hsaCatchUp55: 1000,
      rothCatchUpWageThreshold: 150000,
    },
    ssEarningsTest: { underFra: 24480, fraYear: 65160 },
    estateExemptionPerPerson: 15000000,
    sources: [
      'IRS Rev. Proc. 2025-32 (2026 brackets, std deduction, LTCG, QCD)',
      'P.L. 119-21 OBBBA (senior deduction 2025-2028, SALT cap, estate exemption)',
      'CMS 2026 Medicare Parts B & D premiums fact sheet (Nov 14 2025)',
      'IRS Rev. Proc. 2025-25 (2026 ACA applicable percentage)',
      'HHS 2025 Poverty Guidelines (used for 2026 ACA coverage)',
      'IRS Notice 2025-67 (2026 retirement plan limits), Rev. Proc. 2025-19 (2026 HSA)',
    ],
    verifiedOn: '2026-12-24',
  },
  2027: {
    year: 2027,
    standardDeduction: { mfj: 33200, single: 16600 },
    agedAddOn: { mfjPerSpouse: 1700, single: 2100 },
    federalBrackets: {
      mfj: [
        { rate: 0.10, max: 25600 },
        { rate: 0.12, max: 104050 },
        { rate: 0.22, max: 218250 },
        { rate: 0.24, max: 416650 },
        { rate: 0.32, max: 529100 },
        { rate: 0.35, max: 793650 },
        { rate: 0.37, max: Infinity },
      ],
      single: [
        { rate: 0.10, max: 12800 },
        { rate: 0.12, max: 52025 },
        { rate: 0.22, max: 109125 },
        { rate: 0.24, max: 208325 },
        { rate: 0.32, max: 264550 },
        { rate: 0.35, max: 661375 },
        { rate: 0.37, max: Infinity },
      ],
    },
    ltcgBrackets: {
      mfj: [
        { rate: 0.00, max: 102100 },
        { rate: 0.15, max: 633600 },
        { rate: 0.20, max: Infinity },
      ],
      single: [
        { rate: 0.00, max: 51050 },
        { rate: 0.15, max: 563200 },
        { rate: 0.20, max: Infinity },
      ],
    },
    medicare: { partBMonthly: 209.4, partDMonthly: 52, medigapMonthly: 228 },
    irmaa: {
      mfj: [
        { tier: 0, max: 224000, annualPerPerson: 0 },
        { tier: 1, max: 282000, annualPerPerson: 1189.2 },
        { tier: 2, max: 354000, annualPerPerson: 2989.2 },
        { tier: 3, max: 424000, annualPerPerson: 4788 },
        { tier: 4, max: 750000, annualPerPerson: 6586.8 },
        { tier: 5, max: Infinity, annualPerPerson: 7185.6 },
      ],
      single: [
        { tier: 0, max: 112000, annualPerPerson: 0 },
        { tier: 1, max: 141000, annualPerPerson: 1189.2 },
        { tier: 2, max: 177000, annualPerPerson: 2989.2 },
        { tier: 3, max: 212000, annualPerPerson: 4788 },
        { tier: 4, max: 500000, annualPerPerson: 6586.8 },
        { tier: 5, max: Infinity, annualPerPerson: 7185.6 },
      ],
    },
    acaApplicablePct: [
      { from: 0, to: 133, start: 0.0215, end: 0.0215 },
      { from: 133, to: 150, start: 0.0323, end: 0.043 },
      { from: 150, to: 200, start: 0.043, end: 0.0678 },
      { from: 200, to: 250, start: 0.0678, end: 0.0866 },
      { from: 250, to: 300, start: 0.0866, end: 0.1022 },
      { from: 300, to: 400, start: 0.1022, end: 0.1022 },
    ],
    acaFplYear: 2026,
    qcdLimit: 114000,
    saltCap: { cap: 40804, phaseoutStart: 510050, floor: 10000 },
    contributionLimits: {
      k401: 25500, k401CatchUp50: 8500, k401CatchUp6063: 11750,
      ira: 7500, iraCatchUp50: 1100,
      hsaSelf: 4500, hsaFamily: 9000, hsaCatchUp55: 1000,
      rothCatchUpWageThreshold: 155000,
    },
    ssEarningsTest: { underFra: 25560, fraYear: 67920 },
    estateExemptionPerPerson: 15500000,
    sources: [
      'IRS Rev. Proc. 2026-35 (2027 brackets, std deduction, LTCG, QCD)',
      'CMS 2027 Medicare Parts B & D premiums fact sheet',
      'IRS Rev. Proc. 2026-26 (2027 ACA applicable percentage)',
      'HHS 2026 Poverty Guidelines (used for 2027 ACA coverage)',
      'IRS 2027 retirement plan & HSA limits; SSA 2027 COLA fact sheet',
    ],
    verifiedOn: '2026-12-24',
  },
};

// HHS poverty guidelines by publication year (contiguous US, AK, HI)
export const FPL_TABLES = {
  2025: { base: 15650, perAdditionalPerson: 5500, AK: { base: 19550, perAdditionalPerson: 6880 }, HI: { base: 17990, perAdditionalPerson: 6330 } },
  2026: { base: 15960, perAdditionalPerson: 5680, AK: { base: 19950, perAdditionalPerson: 7100 }, HI: { base: 18360, perAdditionalPerson: 6530 } },
};
export const LATEST_FPL_YEAR = 2026;

// OBBBA "senior bonus" deduction: $6,000 per person 65+, tax years 2025-2028 (not indexed),
// reduced by 6% of MAGI above $75k (single) / $150k (MFJ). Available to itemizers too.
export const OBBBA_SENIOR_DEDUCTION = {
  perPerson: 6000,
  firstYear: 2025,
  lastYear: 2028,
  phaseoutStart: { mfj: 150000, single: 75000 },
  phaseoutRate: 0.06,
};

export function getTaxTableYear(year) {
  const y = Math.round(Number(year) || BASE_YEAR);
  return Math.min(LATEST_TAX_YEAR, Math.max(FIRST_TAX_YEAR, y));
}

export function getTaxTable(year = BASE_YEAR) {
  return TAX_TABLES[getTaxTableYear(year)];
}

export function getTablesMeta() {
  return Object.values(TAX_TABLES).map((t) => ({ year: t.year, verifiedOn: t.verifiedOn, sources: t.sources }));
}

// ---------------------------------------------------------------------------
// Statutorily unindexed thresholds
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
