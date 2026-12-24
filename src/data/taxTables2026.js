// 2026 Federal Tax, LTCG, NIIT, Social Security Provisional Income,
// Medicare IRMAA (2-year lookback), SECURE 2.0 RMD Divisors, and 2026 FPL

export const BASE_YEAR = 2026;

export const STANDARD_DEDUCTION_2026 = {
  mfj: 32200,
  single: 16100,
};

export const SENIOR_DEDUCTION_2026 = {
  mfjPerSpouse: 1650,
  single: 2050,
};

// Ordinary income brackets (taxable income upper bounds in 2026 dollars)
export const FEDERAL_BRACKETS_2026 = {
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
};

// Long-term capital gains & qualified dividend brackets (stacked on ordinary taxable income)
export const LTCG_BRACKETS_2026 = {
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
};

// Statutorily unindexed thresholds per IRS rules
export const NIIT_THRESHOLD = {
  mfj: 250000,
  single: 200000,
  rate: 0.038,
};

export const SS_PROVISIONAL_THRESHOLDS = {
  mfj: { tier1: 32000, tier2: 44000 },
  single: { tier1: 25000, tier2: 34000 },
};

// 2026 Medicare Base Part B & Part D annual per-person cost
export const MEDICARE_BASE_ANNUAL_2026 = {
  partB: 2340, // ~$195/mo
  partD: 600,  // ~$50/mo
  medigap: 2640, // ~$220/mo Plan G median
};

// 2026 Medicare IRMAA Tiers (annual surcharge PER PERSON, Part B + Part D combined)
// MAGI thresholds are indexed with inflation in future years; 2-year lookback applies starting at age 63.
export const IRMAA_TIERS_2026 = {
  mfj: [
    { tier: 0, max: 218000, annualPerPerson: 0 },
    { tier: 1, max: 274000, annualPerPerson: 1092 },
    { tier: 2, max: 342000, annualPerPerson: 2748 },
    { tier: 3, max: 410000, annualPerPerson: 4404 },
    { tier: 4, max: 750000, annualPerPerson: 6060 },
    { tier: 5, max: Infinity, annualPerPerson: 6624 },
  ],
  single: [
    { tier: 0, max: 109000, annualPerPerson: 0 },
    { tier: 1, max: 137000, annualPerPerson: 1092 },
    { tier: 2, max: 171000, annualPerPerson: 2748 },
    { tier: 3, max: 205000, annualPerPerson: 4404 },
    { tier: 4, max: 500000, annualPerPerson: 6060 },
    { tier: 5, max: Infinity, annualPerPerson: 6624 },
  ],
};

// Official 2026 HHS Federal Poverty Guidelines (contiguous US + AK & HI)
// Family of 4 (contiguous US) = $15,960 + 3 * $5,680 = $33,000 -> 400% FPL = $132,000
export const FPL_2026 = {
  base: 15960,
  perAdditionalPerson: 5680,
  AK: { base: 19950, perAdditionalPerson: 7100 },
  HI: { base: 18360, perAdditionalPerson: 6530 },
};

export function getFpl2026(householdSize, stateCode = '') {
  const size = Math.max(1, Math.round(Number(householdSize) || 1));
  if (stateCode === 'AK') {
    return FPL_2026.AK.base + (size - 1) * FPL_2026.AK.perAdditionalPerson;
  }
  if (stateCode === 'HI') {
    return FPL_2026.HI.base + (size - 1) * FPL_2026.HI.perAdditionalPerson;
  }
  return FPL_2026.base + (size - 1) * FPL_2026.perAdditionalPerson;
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

export const QCD_ANNUAL_LIMIT_2026 = 111000;
export const PRIMARY_HOME_CG_EXCLUSION = { mfj: 500000, single: 250000 };
