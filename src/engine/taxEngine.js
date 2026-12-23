import {
  STANDARD_DEDUCTION_2026,
  SENIOR_DEDUCTION_2026,
  FEDERAL_BRACKETS_2026,
  LTCG_BRACKETS_2026,
  NIIT_THRESHOLD,
  SS_PROVISIONAL_THRESHOLDS,
  IRMAA_TIERS_2026,
  getFpl2026,
} from '../data/taxTables2026.js';
import { getStateInfo } from '../data/stateData.js';

// IRS Pub 915 Provisional Income Social Security Taxability (statutorily unindexed)
export function calcTaxableSocialSecurity(ssGross, otherAgiExclSs, taxExemptInterest, filingStatus) {
  if (ssGross <= 0) return 0;
  const { tier1, tier2 } = SS_PROVISIONAL_THRESHOLDS[filingStatus] || SS_PROVISIONAL_THRESHOLDS.mfj;
  const provisional = otherAgiExclSs + taxExemptInterest + 0.5 * ssGross;
  if (provisional <= tier1) return 0;
  if (provisional <= tier2) {
    return Math.min(0.5 * ssGross, 0.5 * (provisional - tier1));
  }
  const base50 = 0.5 * (tier2 - tier1);
  const excess85 = 0.85 * (provisional - tier2);
  return Math.min(0.85 * ssGross, Math.min(0.5 * ssGross, base50) + excess85);
}

export function getStandardDeduction(filingStatus, primaryAge, spouseAge, spouseAlive, inflFactor) {
  const base = STANDARD_DEDUCTION_2026[filingStatus] || STANDARD_DEDUCTION_2026.mfj;
  let senior = 0;
  if (filingStatus === 'mfj') {
    if (primaryAge >= 65) senior += SENIOR_DEDUCTION_2026.mfjPerSpouse;
    if (spouseAlive && spouseAge >= 65) senior += SENIOR_DEDUCTION_2026.mfjPerSpouse;
  } else {
    if (primaryAge >= 65) senior += SENIOR_DEDUCTION_2026.single;
  }
  return (base + senior) * inflFactor;
}

export function calcFederalOrdinaryTax(taxableOrdinary, filingStatus, inflFactor) {
  if (taxableOrdinary <= 0) return { tax: 0, marginalRate: 0.10 };
  const brackets = FEDERAL_BRACKETS_2026[filingStatus] || FEDERAL_BRACKETS_2026.mfj;
  let tax = 0;
  let prev = 0;
  let marginalRate = 0.10;
  for (const b of brackets) {
    const cap = b.max === Infinity ? Infinity : b.max * inflFactor;
    if (taxableOrdinary > prev) {
      const slice = Math.min(taxableOrdinary, cap) - prev;
      tax += slice * b.rate;
      marginalRate = b.rate;
      prev = cap;
    } else {
      break;
    }
  }
  return { tax, marginalRate };
}

// Long-term capital gains & qualified dividends stacked on top of ordinary taxable income
export function calcLtcgTax(ltcgIncome, taxableOrdinary, filingStatus, inflFactor) {
  if (ltcgIncome <= 0) return 0;
  const brackets = LTCG_BRACKETS_2026[filingStatus] || LTCG_BRACKETS_2026.mfj;
  let tax = 0;
  let cursor = Math.max(0, taxableOrdinary);
  let remaining = ltcgIncome;
  for (const b of brackets) {
    const cap = b.max === Infinity ? Infinity : b.max * inflFactor;
    if (cursor < cap && remaining > 0) {
      const room = cap - cursor;
      const chunk = Math.min(remaining, room);
      tax += chunk * b.rate;
      cursor += chunk;
      remaining -= chunk;
    }
  }
  return tax;
}

export function calcNiit(magi, netInvestmentIncome, filingStatus) {
  const threshold = NIIT_THRESHOLD[filingStatus] || NIIT_THRESHOLD.mfj;
  if (magi <= threshold || netInvestmentIncome <= 0) return 0;
  return Math.min(netInvestmentIncome, magi - threshold) * NIIT_THRESHOLD.rate;
}

export function calcStateTax({
  stateCode,
  ordinaryExclIraAndSs,
  iraAndConversionIncome,
  ltcgIncome,
  taxableSs,
  standardDeduction,
}) {
  const st = getStateInfo(stateCode);
  if (!st || st.rate <= 0) return 0;
  let stateTaxable = ordinaryExclIraAndSs + ltcgIncome;
  if (!st.iraExempt) stateTaxable += iraAndConversionIncome;
  if (!st.ssExempt) stateTaxable += taxableSs;
  // Approximate state standard deduction (~40% of federal)
  const net = Math.max(0, stateTaxable - standardDeduction * 0.4);
  return net * st.rate;
}

// 2-year Medicare IRMAA lookup (returns annual surcharge across enrolled persons)
export function calcIrmaa(lookbackMagi, filingStatus, enrolledCount, inflFactor) {
  if (enrolledCount <= 0) return { tier: 0, surcharge: 0, nextCliff: null };
  const tiers = IRMAA_TIERS_2026[filingStatus] || IRMAA_TIERS_2026.mfj;
  let matched = tiers[0];
  let nextCliff = null;
  for (let i = 0; i < tiers.length; i++) {
    const cap = tiers[i].max === Infinity ? Infinity : tiers[i].max * inflFactor;
    if (lookbackMagi <= cap) {
      matched = tiers[i];
      nextCliff = cap === Infinity ? null : cap;
      break;
    }
  }
  return {
    tier: matched.tier,
    surcharge: matched.annualPerPerson * inflFactor * enrolledCount,
    nextCliff,
  };
}

// Compute full annual tax breakdown
export function computeAnnualTaxes({
  filingStatus,
  stateCode,
  primaryAge,
  spouseAge,
  spouseAlive,
  inflFactor,
  wagesAndOrdinary,
  iraAndRothConv,
  ltcgIncome,
  ssGross,
  taxExemptIncome = 0,
}) {
  const otherAgiExclSs = wagesAndOrdinary + iraAndRothConv + ltcgIncome;
  const taxableSs = calcTaxableSocialSecurity(ssGross, otherAgiExclSs, taxExemptIncome, filingStatus);
  const agi = otherAgiExclSs + taxableSs;
  const magi = agi + taxExemptIncome;

  const stdDed = getStandardDeduction(filingStatus, primaryAge, spouseAge, spouseAlive, inflFactor);
  const ordinaryGross = wagesAndOrdinary + iraAndRothConv + taxableSs;
  const taxableOrdinary = Math.max(0, ordinaryGross - stdDed);
  const unusedDed = Math.max(0, stdDed - ordinaryGross);
  const taxableLtcg = Math.max(0, ltcgIncome - unusedDed);

  const fedOrd = calcFederalOrdinaryTax(taxableOrdinary, filingStatus, inflFactor);
  const ltcgTax = calcLtcgTax(taxableLtcg, taxableOrdinary, filingStatus, inflFactor);
  const niit = calcNiit(magi, ltcgIncome, filingStatus);
  const stateTax = calcStateTax({
    stateCode,
    ordinaryExclIraAndSs: wagesAndOrdinary,
    iraAndConversionIncome: iraAndRothConv,
    ltcgIncome,
    taxableSs,
    standardDeduction: stdDed,
  });

  const federalTax = fedOrd.tax + ltcgTax + niit;
  const totalTax = federalTax + stateTax;
  const effectiveRate = magi > 0 ? totalTax / magi : 0;

  return {
    taxableSs,
    agi,
    magi,
    stdDed,
    taxableOrdinary,
    taxableLtcg,
    federalOrdinaryTax: fedOrd.tax,
    ltcgTax,
    niit,
    federalTax,
    stateTax,
    totalTax,
    marginalRate: fedOrd.marginalRate,
    effectiveRate,
  };
}

// 3-Step Roth Conversion Headroom Calculator (The Retirement Nerds framework)
// Step 1: Taxable SS + Baseline income -> current taxable & MAGI
// Step 2: Target Federal bracket ceiling (12%, 22%, or 24%)
// Step 3: Optional Medicare IRMAA cliff cap (Tier 1 or Tier 2) minus configurable safety buffer
export function computeRothHeadroom({
  policy,
  filingStatus,
  primaryAge,
  spouseAge,
  spouseAlive,
  inflFactor,
  baselineOrdinary,
  ltcgIncome,
  ssGross,
  irmaaBuffer = 4000,
  preTaxAvailable = 0,
}) {
  if (policy === 'none' || preTaxAvailable <= 0) {
    return { recommendedConversion: 0, bracketCap: 0, irmaaCap: Infinity, limiter: 'Policy Off' };
  }

  const brackets = FEDERAL_BRACKETS_2026[filingStatus] || FEDERAL_BRACKETS_2026.mfj;
  const irmaaTiers = IRMAA_TIERS_2026[filingStatus] || IRMAA_TIERS_2026.mfj;
  const stdDed = getStandardDeduction(filingStatus, primaryAge, spouseAge, spouseAlive, inflFactor);

  let targetRate = 0.22;
  let irmaaTierCap = null;
  if (policy === 'fill12') {
    targetRate = 0.12;
  } else if (policy === 'fill22_irmaa1') {
    targetRate = 0.22;
    irmaaTierCap = 0; // keep MAGI under Tier 1 cliff ($218k MFJ)
  } else if (policy === 'fill22_full') {
    targetRate = 0.22;
  } else if (policy === 'fill24_irmaa2') {
    targetRate = 0.24;
    irmaaTierCap = 1; // keep MAGI under Tier 2 cliff ($274k MFJ)
  } else if (policy === 'fill24_full') {
    targetRate = 0.24;
  }

  const targetBracket = brackets.find((b) => Math.abs(b.rate - targetRate) < 0.001) || brackets[2];
  const bracketTaxableLimit = targetBracket.max * inflFactor;

  // Iterative solve (3 steps) because conversion can pull additional Social Security into taxable income
  let currentTaxableSs = calcTaxableSocialSecurity(ssGross, baselineOrdinary + ltcgIncome, 0, filingStatus);
  let roomByBracket = Math.max(0, bracketTaxableLimit + stdDed - (baselineOrdinary + currentTaxableSs));

  let irmaaLimitMagi = Infinity;
  const isInIrmaaWindow = primaryAge >= 63 || (spouseAlive && spouseAge >= 63);
  if (irmaaTierCap !== null && isInIrmaaWindow) {
    irmaaLimitMagi = Math.max(0, irmaaTiers[irmaaTierCap].max * inflFactor - irmaaBuffer * inflFactor);
  }
  let roomByIrmaa =
    irmaaLimitMagi === Infinity
      ? Infinity
      : Math.max(0, irmaaLimitMagi - (baselineOrdinary + ltcgIncome + currentTaxableSs));

  let conv = Math.min(preTaxAvailable, roomByBracket, roomByIrmaa);

  // Refine once for SS torpedo interaction
  for (let i = 0; i < 2; i++) {
    const newTaxableSs = calcTaxableSocialSecurity(ssGross, baselineOrdinary + ltcgIncome + conv, 0, filingStatus);
    roomByBracket = Math.max(0, bracketTaxableLimit + stdDed - (baselineOrdinary + newTaxableSs));
    roomByIrmaa =
      irmaaLimitMagi === Infinity
        ? Infinity
        : Math.max(0, irmaaLimitMagi - (baselineOrdinary + ltcgIncome + newTaxableSs));
    conv = Math.max(0, Math.min(preTaxAvailable, roomByBracket, roomByIrmaa));
  }

  let limiter = `${Math.round(targetRate * 100)}% Bracket`;
  if (roomByIrmaa < roomByBracket && irmaaLimitMagi !== Infinity) {
    limiter = `IRMAA Tier ${irmaaTierCap + 1} Cliff (-$${Math.round(irmaaBuffer).toLocaleString()})`;
  } else if (preTaxAvailable <= Math.min(roomByBracket, roomByIrmaa)) {
    limiter = 'Pre-Tax Depleted';
  }

  return {
    recommendedConversion: Math.round(conv),
    bracketRoom: Math.round(roomByBracket),
    irmaaRoom: roomByIrmaa === Infinity ? null : Math.round(roomByIrmaa),
    limiter,
  };
}

// Pre-65 ACA Benchmark Premium & 400% FPL Subsidy Cliff Estimator
export function calcAcaAnnualCost({ magi, householdSize, adultsCovered, bridgeType, inflFactor, gapYearIndex }) {
  if (adultsCovered <= 0) return { premium: 0, subsidy: 0, fplPct: 0, overCliff: false };
  const fpl = getFpl2026(householdSize) * inflFactor;
  const fplPct = fpl > 0 ? (magi / fpl) * 100 : 0;

  // 2026 unsubsidized benchmark Silver ~ $11,400/adult (late-50s/early-60s age-rated)
  const silverFull = 11400 * adultsCovered * inflFactor;
  const bronzeFull = 8400 * adultsCovered * inflFactor;
  const cobraFull = 10800 * adultsCovered * inflFactor;
  const spousePlanFull = 4200 * adultsCovered * inflFactor;

  if (bridgeType === 'spouse_plan') {
    return { premium: spousePlanFull, subsidy: 0, fplPct, overCliff: false };
  }
  if (bridgeType === 'cobra') {
    // COBRA lasts max 18 months (1.5 years), then transitions to unsubsidized/ACA Silver
    if (gapYearIndex < 2) {
      return { premium: cobraFull, subsidy: 0, fplPct, overCliff: false };
    }
  }

  // ACA PTC cap: up to 8.5% of MAGI when <= 400% FPL (assuming post-2025 400% FPL cliff vigilance)
  const overCliff = fplPct > 400;
  let maxContrib = Infinity;
  if (!overCliff) {
    const pct = fplPct <= 150 ? 0.0 : fplPct <= 250 ? 0.04 : fplPct <= 300 ? 0.06 : 0.085;
    maxContrib = magi * pct;
  }

  const benchmarkSubsidy = overCliff ? 0 : Math.max(0, silverFull - maxContrib);
  const rawPlan = bridgeType === 'aca_bronze_hsa' ? bronzeFull : silverFull;
  const netPremium = Math.max(0, rawPlan - benchmarkSubsidy);

  return {
    premium: netPremium,
    subsidy: Math.min(rawPlan, benchmarkSubsidy),
    fplPct,
    overCliff,
  };
}
