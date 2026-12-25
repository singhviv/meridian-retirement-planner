// All 50 US States + DC: effective marginal tax rates, SS/IRA exemptions, HSA conformity,
// and 2026 state-adjusted median annual LTC costs (nursing home, assisted living, home aide).

export const STATE_DATA = {
  AL: { name: 'Alabama', rate: 0.05, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 96000, assistedCost: 54000, homeAideCost: 58000, notes: 'SS & traditional pensions exempt; 401k/IRA partially exempt ($6k @ 65+).' },
  AK: { name: 'Alaska', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 340000, assistedCost: 84000, homeAideCost: 78000, notes: 'No state income tax; high local nursing care costs.' },
  AZ: { name: 'Arizona', rate: 0.025, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 62000, homeAideCost: 72000, notes: 'Low 2.5% flat income tax; Social Security exempt.' },
  AR: { name: 'Arkansas', rate: 0.039, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 89000, assistedCost: 52000, homeAideCost: 59000, notes: 'SS exempt; $6k retirement income exemption.' },
  CA: { name: 'California', rate: 0.093, ssExempt: true, iraExempt: false, hsaDeductible: false, nursingCost: 158000, assistedCost: 79000, homeAideCost: 84000, notes: 'Progressive 1%–13.3% (9.3% starts @ $150,395 MFJ / $75,198 Single; +1% surtax >$1M); SS exempt; LTCG & IRA taxed as ordinary; HSAs not state-deductible.' },
  CO: { name: 'Colorado', rate: 0.044, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 126000, assistedCost: 68000, homeAideCost: 82000, notes: '4.4% flat tax; SS exempt @ 65+; up to $24k retirement income deduction.' },
  CT: { name: 'Connecticut', rate: 0.055, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 185000, assistedCost: 82000, homeAideCost: 78000, notes: 'Graduated tax; phase-out exemptions for SS and IRA below AGI limits.' },
  DE: { name: 'Delaware', rate: 0.055, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 152000, assistedCost: 76000, homeAideCost: 74000, notes: 'SS exempt; $12.5k pension/IRA exclusion @ 60+; no sales tax.' },
  DC: { name: 'District of Columbia', rate: 0.085, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 162000, assistedCost: 88000, homeAideCost: 78000, notes: 'Progressive 4%–10.75% brackets; SS exempt; IRA and capital gains taxed as ordinary.' },
  FL: { name: 'Florida', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 124000, assistedCost: 62000, homeAideCost: 66000, notes: '0% state income tax on SS, IRA withdrawals, Roth conversions, and capital gains.' },
  GA: { name: 'Georgia', rate: 0.0539, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 102000, assistedCost: 56000, homeAideCost: 62000, notes: 'SS exempt; generous $65k/person retirement income exclusion @ 65+.' },
  HI: { name: 'Hawaii', rate: 0.0825, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 178000, assistedCost: 81000, homeAideCost: 82000, notes: 'Progressive 1.4%–11% brackets; SS & employer pensions exempt; IRA/401k withdrawals taxed.' },
  ID: { name: 'Idaho', rate: 0.05695, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 118000, assistedCost: 59000, homeAideCost: 73000, notes: 'Flat income tax; Social Security exempt.' },
  IL: { name: 'Illinois', rate: 0.0495, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 108000, assistedCost: 64000, homeAideCost: 74000, notes: '4.95% flat tax on wages/brokerage, but 100% exempt on SS, 401k, IRA & Roth conversions.' },
  IN: { name: 'Indiana', rate: 0.03, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 112000, assistedCost: 60000, homeAideCost: 69000, notes: 'Low 3.0% flat state tax (plus county); SS exempt.' },
  IA: { name: 'Iowa', rate: 0.038, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 104000, assistedCost: 58000, homeAideCost: 70000, notes: 'Retirement income (SS, 401k, IRA) fully exempt at age 55+.' },
  KS: { name: 'Kansas', rate: 0.0558, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 94000, assistedCost: 58000, homeAideCost: 66000, notes: 'SS exempt; IRA/401k withdrawals taxed.' },
  KY: { name: 'Kentucky', rate: 0.04, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 104000, assistedCost: 56000, homeAideCost: 64000, notes: '4.0% flat tax; SS exempt; $31,110 pension/IRA exclusion.' },
  LA: { name: 'Louisiana', rate: 0.03, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 88000, assistedCost: 54000, homeAideCost: 56000, notes: '3.0% flat tax; SS exempt; $12k retirement exclusion @ 65+.' },
  ME: { name: 'Maine', rate: 0.068, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 158000, assistedCost: 84000, homeAideCost: 84000, notes: 'SS exempt; partial pension deduction.' },
  MD: { name: 'Maryland', rate: 0.0575, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 148000, assistedCost: 72000, homeAideCost: 72000, notes: 'SS exempt; 401k/pension exclusion @ 65+; state estate & inheritance tax.' },
  MA: { name: 'Massachusetts', rate: 0.05, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 184000, assistedCost: 86000, homeAideCost: 84000, notes: '5.0% flat tax (+4% surtax >$1.08M); SS exempt; $2M estate tax threshold.' },
  MI: { name: 'Michigan', rate: 0.0425, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 124000, assistedCost: 62000, homeAideCost: 72000, notes: '4.25% flat tax; SS exempt; phased-in pension/retirement exemptions.' },
  MN: { name: 'Minnesota', rate: 0.0785, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 146000, assistedCost: 68000, homeAideCost: 84000, notes: 'Progressive 5.35%–9.85%; high-income SS partially taxed; IRA & capital gains taxed as ordinary.' },
  MS: { name: 'Mississippi', rate: 0.044, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 96000, assistedCost: 50000, homeAideCost: 55000, notes: 'Qualified retirement distributions (SS, 401k, IRA) 100% exempt.' },
  MO: { name: 'Missouri', rate: 0.047, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 86000, assistedCost: 52000, homeAideCost: 64000, notes: 'SS exempt; IRA/401k taxed at up to 4.7%.' },
  MT: { name: 'Montana', rate: 0.059, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 118000, assistedCost: 60000, homeAideCost: 76000, notes: 'SS partially taxed; no state sales tax.' },
  NE: { name: 'Nebraska', rate: 0.052, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 59000, homeAideCost: 74000, notes: 'SS exempt; top rate stepping down toward 3.99%.' },
  NV: { name: 'Nevada', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 122000, assistedCost: 58000, homeAideCost: 72000, notes: '0% state income tax on all retirement income and Roth conversions.' },
  NH: { name: 'New Hampshire', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 162000, assistedCost: 84000, homeAideCost: 82000, notes: '0% state income tax (interest & dividends tax repealed in 2025).' },
  NJ: { name: 'New Jersey', rate: 0.0637, ssExempt: true, iraExempt: false, hsaDeductible: false, nursingCost: 158000, assistedCost: 86000, homeAideCost: 76000, notes: 'Progressive 1.4%–10.75%; SS exempt; HSAs not state-deductible; retirement exclusion under $150k.' },
  NM: { name: 'New Mexico', rate: 0.049, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 116000, assistedCost: 64000, homeAideCost: 66000, notes: 'SS exempt below $150k MFJ; IRA withdrawals taxed.' },
  NY: { name: 'New York', rate: 0.0685, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 176000, assistedCost: 76000, homeAideCost: 78000, notes: 'Progressive 4%–10.9%; SS exempt; $20k/person IRA/pension exclusion @ 59.5+; NY estate tax cliff.' },
  NC: { name: 'North Carolina', rate: 0.0425, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 114000, assistedCost: 62000, homeAideCost: 66000, notes: 'Flat 4.25% rate; Social Security exempt.' },
  ND: { name: 'North Dakota', rate: 0.0195, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 152000, assistedCost: 58000, homeAideCost: 78000, notes: 'Very low 1.95% top rate; SS exempt.' },
  OH: { name: 'Ohio', rate: 0.035, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 112000, assistedCost: 62000, homeAideCost: 68000, notes: 'Low graduated brackets (0% under $26k); SS exempt.' },
  OK: { name: 'Oklahoma', rate: 0.0475, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 86000, assistedCost: 52000, homeAideCost: 64000, notes: 'SS exempt; $10k retirement income exclusion.' },
  OR: { name: 'Oregon', rate: 0.0875, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 146000, assistedCost: 74000, homeAideCost: 84000, notes: 'Progressive 4.75%–9.9% (8.75% starts early); SS exempt; no sales tax; $1M state estate tax.' },
  PA: { name: 'Pennsylvania', rate: 0.0307, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 144000, assistedCost: 68000, homeAideCost: 70000, notes: '3.07% flat tax on wages/brokerage, but 100% exempt on SS, 401k, IRA & Roth conversions.' },
  RI: { name: 'Rhode Island', rate: 0.0475, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 142000, assistedCost: 82000, homeAideCost: 80000, notes: 'SS & $20k retirement exclusion subject to AGI phase-out.' },
  SC: { name: 'South Carolina', rate: 0.062, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 58000, homeAideCost: 66000, notes: 'SS exempt; $10k-$15k age 65+ deduction.' },
  SD: { name: 'South Dakota', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 112000, assistedCost: 54000, homeAideCost: 78000, notes: '0% state income tax; favorable trust & asset protection laws.' },
  TN: { name: 'Tennessee', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 106000, assistedCost: 58000, homeAideCost: 66000, notes: '0% state income tax on all retirement income, dividends, and gains.' },
  TX: { name: 'Texas', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 92000, assistedCost: 58000, homeAideCost: 64000, notes: '0% state income tax on SS, IRA withdrawals, and Roth conversions.' },
  UT: { name: 'Utah', rate: 0.0455, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 56000, homeAideCost: 74000, notes: '4.55% flat tax; SS tax credit phases out at higher incomes.' },
  VT: { name: 'Vermont', rate: 0.066, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 156000, assistedCost: 78000, homeAideCost: 84000, notes: 'SS taxed at higher incomes; IRA withdrawals taxed.' },
  VA: { name: 'Virginia', rate: 0.0575, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 122000, assistedCost: 68000, homeAideCost: 70000, notes: 'SS exempt; $12k age 65+ deduction (income-tested).' },
  WA: { name: 'Washington', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 148000, assistedCost: 76000, homeAideCost: 86000, notes: '0% tax on SS/IRA/Roth; 7% capital gains tax only above $270k/yr; WA Cares LTC program.' },
  WV: { name: 'West Virginia', rate: 0.0512, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 142000, assistedCost: 58000, homeAideCost: 58000, notes: 'SS fully exempt starting 2026; IRA withdrawals taxed.' },
  WI: { name: 'Wisconsin', rate: 0.053, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 128000, assistedCost: 64000, homeAideCost: 76000, notes: 'SS exempt; 30% LTCG exclusion; IRA withdrawals taxed.' },
  WY: { name: 'Wyoming', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 114000, assistedCost: 58000, homeAideCost: 74000, notes: '0% state income tax on all retirement income and conversions.' },
};

// Official 2026 Progressive State Income Tax Schedules (major progressive & surtax states)
// Brackets are indexed with inflation in future years; unindexed surtaxes (like CA Prop 63/1 >$1M) are flagged explicitly.
export const STATE_TAX_SCHEDULES_2026 = {
  CA: {
    stdDed: { mfj: 11800, single: 5900 },
    credits: { mfj: 316, single: 158, perDependent: 491 },
    surtax: { threshold: 1000000, rate: 0.01, indexed: false }, // 1% Behavioral/Mental Health Services Tax >$1M
    brackets: {
      mfj: [
        { rate: 0.01, max: 22912 },
        { rate: 0.02, max: 54314 },
        { rate: 0.04, max: 85722 },
        { rate: 0.06, max: 118996 },
        { rate: 0.08, max: 150394 },
        { rate: 0.093, max: 768218 },
        { rate: 0.103, max: 921854 },
        { rate: 0.113, max: 1536426 },
        { rate: 0.123, max: Infinity },
      ],
      single: [
        { rate: 0.01, max: 11456 },
        { rate: 0.02, max: 27157 },
        { rate: 0.04, max: 42861 },
        { rate: 0.06, max: 59498 },
        { rate: 0.08, max: 75197 },
        { rate: 0.093, max: 384109 },
        { rate: 0.103, max: 460927 },
        { rate: 0.113, max: 768213 },
        { rate: 0.123, max: Infinity },
      ],
    },
  },
  NY: {
    stdDed: { mfj: 16050, single: 8000 },
    iraExclusionAge595PerPerson: 20000,
    brackets: {
      mfj: [
        { rate: 0.04, max: 17150 },
        { rate: 0.045, max: 23600 },
        { rate: 0.0525, max: 27900 },
        { rate: 0.055, max: 161550 },
        { rate: 0.06, max: 323200 },
        { rate: 0.0685, max: 2155350 },
        { rate: 0.0965, max: 5000000 },
        { rate: 0.103, max: 25000000 },
        { rate: 0.109, max: Infinity },
      ],
      single: [
        { rate: 0.04, max: 8500 },
        { rate: 0.045, max: 11700 },
        { rate: 0.0525, max: 13900 },
        { rate: 0.055, max: 80650 },
        { rate: 0.06, max: 215400 },
        { rate: 0.0685, max: 1077550 },
        { rate: 0.0965, max: 5000000 },
        { rate: 0.103, max: 25000000 },
        { rate: 0.109, max: Infinity },
      ],
    },
  },
  NJ: {
    stdDed: { mfj: 2000, single: 1000 },
    brackets: {
      mfj: [
        { rate: 0.014, max: 20000 },
        { rate: 0.0175, max: 50000 },
        { rate: 0.0245, max: 70000 },
        { rate: 0.035, max: 80000 },
        { rate: 0.05525, max: 150000 },
        { rate: 0.0637, max: 500000 },
        { rate: 0.0897, max: 1000000 },
        { rate: 0.1075, max: Infinity },
      ],
      single: [
        { rate: 0.014, max: 20000 },
        { rate: 0.0175, max: 35000 },
        { rate: 0.035, max: 40000 },
        { rate: 0.05525, max: 75000 },
        { rate: 0.0637, max: 500000 },
        { rate: 0.0897, max: 1000000 },
        { rate: 0.1075, max: Infinity },
      ],
    },
  },
  OR: {
    stdDed: { mfj: 5600, single: 2800 },
    brackets: {
      mfj: [
        { rate: 0.0475, max: 8800 },
        { rate: 0.0675, max: 22100 },
        { rate: 0.0875, max: 250000 },
        { rate: 0.099, max: Infinity },
      ],
      single: [
        { rate: 0.0475, max: 4400 },
        { rate: 0.0675, max: 11050 },
        { rate: 0.0875, max: 125000 },
        { rate: 0.099, max: Infinity },
      ],
    },
  },
  MN: {
    stdDed: { mfj: 29900, single: 14950 },
    brackets: {
      mfj: [
        { rate: 0.0535, max: 48700 },
        { rate: 0.068, max: 193480 },
        { rate: 0.0785, max: 330410 },
        { rate: 0.0985, max: Infinity },
      ],
      single: [
        { rate: 0.0535, max: 33310 },
        { rate: 0.068, max: 109430 },
        { rate: 0.0785, max: 198630 },
        { rate: 0.0985, max: Infinity },
      ],
    },
  },
  HI: {
    stdDed: { mfj: 8800, single: 4400 },
    brackets: {
      mfj: [
        { rate: 0.014, max: 19200 },
        { rate: 0.032, max: 28800 },
        { rate: 0.055, max: 38400 },
        { rate: 0.064, max: 48000 },
        { rate: 0.068, max: 72000 },
        { rate: 0.072, max: 96000 },
        { rate: 0.076, max: 144000 },
        { rate: 0.079, max: 192000 },
        { rate: 0.0825, max: 300000 },
        { rate: 0.09, max: 350000 },
        { rate: 0.10, max: 400000 },
        { rate: 0.11, max: Infinity },
      ],
      single: [
        { rate: 0.014, max: 9600 },
        { rate: 0.032, max: 14400 },
        { rate: 0.055, max: 19200 },
        { rate: 0.064, max: 24000 },
        { rate: 0.068, max: 36000 },
        { rate: 0.072, max: 48000 },
        { rate: 0.076, max: 72000 },
        { rate: 0.079, max: 96000 },
        { rate: 0.0825, max: 150000 },
        { rate: 0.09, max: 175000 },
        { rate: 0.10, max: 200000 },
        { rate: 0.11, max: Infinity },
      ],
    },
  },
  DC: {
    stdDed: { mfj: 32200, single: 16100 },
    brackets: {
      mfj: [
        { rate: 0.04, max: 10000 },
        { rate: 0.06, max: 40000 },
        { rate: 0.065, max: 60000 },
        { rate: 0.085, max: 250000 },
        { rate: 0.0925, max: 500000 },
        { rate: 0.0975, max: 1000000 },
        { rate: 0.1075, max: Infinity },
      ],
      single: [
        { rate: 0.04, max: 10000 },
        { rate: 0.06, max: 40000 },
        { rate: 0.065, max: 60000 },
        { rate: 0.085, max: 250000 },
        { rate: 0.0925, max: 500000 },
        { rate: 0.0975, max: 1000000 },
        { rate: 0.1075, max: Infinity },
      ],
    },
  },
  MA: {
    stdDed: { mfj: 8800, single: 4400 },
    surtax: { threshold: 1083150, rate: 0.04, indexed: true },
    brackets: {
      mfj: [{ rate: 0.05, max: Infinity }],
      single: [{ rate: 0.05, max: Infinity }],
    },
  },
  WA: {
    ltcgOnlySurtax: { threshold: 270000, rate: 0.07, indexed: true },
  },
};

import { BASE_YEAR, getTaxRulesForYear } from './taxTables2026.js';

export const STATE_CODES = Object.keys(STATE_DATA).sort((a, b) =>
  STATE_DATA[a].name.localeCompare(STATE_DATA[b].name)
);

function getStateOverrides(year = BASE_YEAR) {
  return getTaxRulesForYear(year)?.stateOverrides || {};
}

export function getStateInfo(code, year = BASE_YEAR) {
  const base = STATE_DATA[code] || STATE_DATA.CA;
  const ov = getStateOverrides(year)?.stateInfo?.[code];
  return ov ? { ...base, ...ov } : base;
}

function normalizeStateBrackets(brackets) {
  if (!brackets || typeof brackets !== 'object') return brackets;
  const normList = (arr) => (arr || []).map((b) => ({
    ...b,
    max: b.max == null || b.max === Infinity ? Infinity : Number(b.max),
  }));
  return {
    ...brackets,
    ...(brackets.mfj ? { mfj: normList(brackets.mfj) } : {}),
    ...(brackets.single ? { single: normList(brackets.single) } : {}),
  };
}

export function getStateTaxSchedule(code, year = BASE_YEAR) {
  const base = STATE_TAX_SCHEDULES_2026[code] || null;
  const ov = getStateOverrides(year)?.stateSchedules?.[code];
  if (!ov) return base;
  const merged = base ? { ...base, ...ov } : { ...ov };
  if (ov.brackets) {
    merged.brackets = normalizeStateBrackets({ ...(base?.brackets || {}), ...ov.brackets });
  }
  return merged;
}

// Returns the statutory base year that a state's schedule/rate corresponds to for CPI indexing.
export function getStateScheduleBaseYear(year = BASE_YEAR, code = null) {
  const rules = getTaxRulesForYear(year);
  const ov = rules?.stateOverrides;
  if (code && (ov?.stateSchedules?.[code] || ov?.stateInfo?.[code])) {
    return Number(year) || 2026;
  }
  return Number(rules?.stateScheduleYear) || 2026;
}

// Age-based state retirement-income exclusions (2026 law baseline, overridable per tax year).
//   tiers: per-person cap by minimum age (last matching tier wins)
//   householdCap: overrides per-person caps (e.g. NJ $100k MFJ / $75k single)
//   agiLimit: exclusion disappears above this federal AGI (cliff); phaseout: $1-for-$1 reduction above AGI
//   includesSs: taxable SS counts as eligible income; includesInvestment: interest/dividends/gains also eligible
export const STATE_RETIREMENT_EXCLUSIONS = {
  GA: { tiers: [{ age: 62, amount: 35000 }, { age: 65, amount: 65000 }], includesInvestment: true, note: 'GA retirement income exclusion: $35k (62–64) / $65k (65+) per person, includes interest, dividends & gains' },
  CO: { tiers: [{ age: 55, amount: 20000 }, { age: 65, amount: 24000 }], includesSs: true, note: 'CO pension/annuity/IRA subtraction: $20k (55–64) / $24k (65+) per person' },
  KY: { tiers: [{ age: 0, amount: 31110 }], note: 'KY pension/IRA exclusion $31,110 per person' },
  DE: { tiers: [{ age: 60, amount: 12500 }], includesInvestment: true, note: 'DE pension & eligible retirement income exclusion $12,500 per person (60+)' },
  LA: { tiers: [{ age: 65, amount: 12000 }], note: 'LA retirement income exclusion $12,000 per person (65+)' },
  NJ: { tiers: [{ age: 62, amount: 1 }], householdCap: { mfj: 100000, single: 75000 }, agiLimit: { mfj: 150000, single: 150000 }, includesInvestment: true, note: 'NJ pension/IRA exclusion up to $100k MFJ / $75k single at 62+ when income ≤ $150k' },
  SC: { tiers: [{ age: 0, amount: 3000 }, { age: 65, amount: 25000 }], includesInvestment: true, note: 'SC $3k retirement deduction (<65); $10k retirement + $15k age deduction (65+) per person' },
  VA: { tiers: [{ age: 65, amount: 12000 }], phaseout: { mfj: 75000, single: 50000 }, includesInvestment: true, note: 'VA $12k age deduction per person (65+), reduced $1 per $1 of AGI over $75k MFJ / $50k single' },
  OK: { tiers: [{ age: 0, amount: 10000 }], note: 'OK $10,000 per person retirement income exclusion' },
  AL: { tiers: [{ age: 65, amount: 6000 }], note: 'AL $6,000 IRA/401k exclusion per person (65+); defined-benefit pensions fully exempt' },
  AR: { tiers: [{ age: 0, amount: 6000 }], note: 'AR $6,000 per person retirement income exemption' },
  CT: { tiers: [{ age: 0, amount: 1e12 }], agiLimit: { mfj: 100000, single: 75000 }, note: 'CT IRA/pension income fully exempt below $100k MFJ / $75k single AGI (simplified cliff)' },
  MT: { tiers: [{ age: 65, amount: 5500 }], includesInvestment: true, note: 'MT $5,500 senior subtraction per person (65+)' },
  MI: { tiers: [{ age: 0, amount: 1e12 }], note: 'MI retirement/pension benefits fully deductible from 2026 (phase-in complete)' },
};

export function getStateRetirementExclusion(code, year = BASE_YEAR) {
  const base = STATE_RETIREMENT_EXCLUSIONS[code] || null;
  const ov = getStateOverrides(year)?.retirementExclusions?.[code];
  if (!ov) return base;
  return base ? { ...base, ...ov } : ov;
}

// State estate / inheritance taxes (2026 baseline, overridable per tax year).
// cliff: whole estate taxed once it exceeds 105% of the exemption (NY). inheritanceRate: applied to whole
// estate passing to children (PA lineal rate). Portability is NOT available for state exemptions.
export const STATE_ESTATE_TAX = {
  OR: { exemption: 1000000, rate: 0.12 },
  MA: { exemption: 2000000, rate: 0.12 },
  WA: { exemption: 3000000, rate: 0.2 },
  NY: { exemption: 7350000, rate: 0.14, cliff: true },
  IL: { exemption: 4000000, rate: 0.14 },
  MN: { exemption: 3000000, rate: 0.13 },
  ME: { exemption: 7000000, rate: 0.1 },
  VT: { exemption: 5000000, rate: 0.16 },
  RI: { exemption: 1838000, rate: 0.12 },
  MD: { exemption: 5000000, rate: 0.16 },
  HI: { exemption: 5490000, rate: 0.15 },
  DC: { exemption: 4873200, rate: 0.14 },
  CT: { exemption: 15000000, rate: 0.12 },
  PA: { exemption: 0, rate: 0, inheritanceRate: 0.045 },
};

export function calcStateEstateTax(stateCode, estateValue, inflFactor = 1, year = BASE_YEAR) {
  const base = STATE_ESTATE_TAX[stateCode];
  const ov = getStateOverrides(year)?.estateTax?.[stateCode];
  const r = ov ? { ...(base || {}), ...ov } : base;
  if (!r || estateValue <= 0) return 0;
  if (r.inheritanceRate) return estateValue * r.inheritanceRate;
  const ex = r.exemption * inflFactor;
  if (estateValue <= ex) return 0;
  if (r.cliff && estateValue > ex * 1.05) return estateValue * r.rate;
  return (estateValue - ex) * r.rate;
}
