import {
  BASE_YEAR,
  getTaxTable,
  getTaxRulesForYear,
  getAcaFpl,
  NIIT_THRESHOLD,
  SS_PROVISIONAL_THRESHOLDS,
  OBBBA_SENIOR_DEDUCTION,
} from '../data/taxTables2026.js';
import { getStateInfo, getStateTaxSchedule, getStateRetirementExclusion } from '../data/stateData.js';

// Convention used throughout this module:
//   year      -> calendar tax year (selects the published table: 2026, 2027, or dynamically loaded years)
//   inflFactor-> indexing multiplier applied to that table's dollar thresholds
//                (1.0 for any year that has a published table; >1 for years indexed beyond the latest table)

// IRS Pub 915 Provisional Income Social Security Taxability (statutorily unindexed)
export function calcTaxableSocialSecurity(ssGross, otherAgiExclSs, taxExemptInterest, filingStatus, year = BASE_YEAR) {
  if (ssGross <= 0) return 0;
  const tiers = getTaxRulesForYear(year)?.ssProvisional || SS_PROVISIONAL_THRESHOLDS;
  const { tier1, tier2 } = tiers[filingStatus] || tiers.mfj;
  const provisional = otherAgiExclSs + taxExemptInterest + 0.5 * ssGross;
  if (provisional <= tier1) return 0;
  if (provisional <= tier2) {
    return Math.min(0.5 * ssGross, 0.5 * (provisional - tier1));
  }
  const base50 = 0.5 * (tier2 - tier1);
  const excess85 = 0.85 * (provisional - tier2);
  return Math.min(0.85 * ssGross, Math.min(0.5 * ssGross, base50) + excess85);
}

// Standard deduction + additional "aged 65+" amount (indexed). Excludes the OBBBA senior bonus (see below).
export function getStandardDeduction(filingStatus, primaryAge, spouseAge, spouseAlive, inflFactor = 1, year = BASE_YEAR) {
  const t = getTaxTable(year);
  const base = t.standardDeduction[filingStatus] || t.standardDeduction.mfj;
  let senior = 0;
  if (filingStatus === 'mfj') {
    if (primaryAge >= 65) senior += t.agedAddOn.mfjPerSpouse;
    if (spouseAlive && spouseAge >= 65) senior += t.agedAddOn.mfjPerSpouse;
  } else if (primaryAge >= 65) {
    senior += t.agedAddOn.single;
  }
  return (base + senior) * inflFactor;
}

// OBBBA $6,000 per-person senior deduction (2025-2028 by default, configurable per tax year), 6% MAGI phase-out.
export function calcSeniorBonusDeduction({ filingStatus, primaryAge, spouseAge, spouseAlive, magi, year = BASE_YEAR }) {
  const cfg = getTaxRulesForYear(year)?.seniorBonus || OBBBA_SENIOR_DEDUCTION;
  if (year < cfg.firstYear || year > cfg.lastYear) return 0;
  let eligible = primaryAge >= 65 ? 1 : 0;
  if (filingStatus === 'mfj' && spouseAlive && spouseAge >= 65) eligible += 1;
  if (!eligible) return 0;
  const start = cfg.phaseoutStart[filingStatus] || cfg.phaseoutStart.mfj;
  const reductionEach = Math.max(0, (Number(magi) || 0) - start) * cfg.phaseoutRate;
  return eligible * Math.max(0, cfg.perPerson - reductionEach);
}

export function getFederalBrackets(filingStatus, year = BASE_YEAR) {
  const t = getTaxTable(year);
  return t.federalBrackets[filingStatus] || t.federalBrackets.mfj;
}

// Taxable-income ceiling of the bracket with the given rate (e.g. 0.12)
export function getBracketCeiling(rate, filingStatus, inflFactor = 1, year = BASE_YEAR) {
  const b = getFederalBrackets(filingStatus, year).find((x) => Math.abs(x.rate - rate) < 0.001);
  return b ? b.max * inflFactor : Infinity;
}

export function calcFederalOrdinaryTax(taxableOrdinary, filingStatus, inflFactor = 1, year = BASE_YEAR) {
  if (taxableOrdinary <= 0) return { tax: 0, marginalRate: 0.10 };
  const brackets = getFederalBrackets(filingStatus, year);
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
export function calcLtcgTax(ltcgIncome, taxableOrdinary, filingStatus, inflFactor = 1, year = BASE_YEAR) {
  if (ltcgIncome <= 0) return 0;
  const t = getTaxTable(year);
  const brackets = t.ltcgBrackets[filingStatus] || t.ltcgBrackets.mfj;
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

export function calcNiit(magi, netInvestmentIncome, filingStatus, year = BASE_YEAR) {
  const niitCfg = getTaxRulesForYear(year)?.niit || NIIT_THRESHOLD;
  const threshold = niitCfg[filingStatus] || niitCfg.mfj;
  if (magi <= threshold || netInvestmentIncome <= 0) return 0;
  return Math.min(netInvestmentIncome, magi - threshold) * niitCfg.rate;
}

// Detailed progressive state tax engine (2026+ schedules for CA, NY, NJ, OR, MN, HI, DC, MA, WA;
// flat/exempt for others) + age-based retirement-income exclusions for states that have them.
export function calcStateTaxDetailed({
  stateCode,
  filingStatus = 'mfj',
  inflFactor = 1,
  year = BASE_YEAR,
  primaryAge = 50,
  spouseAge = 50,
  spouseAlive = false,
  dependentsCount = 0,
  ordinaryExclIraAndSs = 0,
  iraAndConversionIncome = 0,
  ltcgIncome = 0,
  taxableSs = 0,
  standardDeduction = 0,
  hsaAddBack = 0,
  federalAgi = 0,
}) {
  const st = getStateInfo(stateCode, year);
  const sched = getStateTaxSchedule(stateCode, year);
  const status = filingStatus === 'single' ? 'single' : 'mfj';

  // Washington: 0% ordinary income tax, 7% LTCG surtax above $270k (indexed)
  if (sched?.ltcgOnlySurtax) {
    const thresh = sched.ltcgOnlySurtax.threshold * (sched.ltcgOnlySurtax.indexed ? inflFactor : 1);
    const excess = Math.max(0, ltcgIncome - thresh);
    const tax = excess * sched.ltcgOnlySurtax.rate;
    return {
      tax,
      marginalRate: excess > 0 ? sched.ltcgOnlySurtax.rate : 0,
      effectiveRate: ltcgIncome > 0 ? tax / ltcgIncome : 0,
      retirementExclusion: 0,
    };
  }

  if (!st || (st.rate <= 0 && !sched)) {
    return { tax: 0, marginalRate: 0, effectiveRate: 0, retirementExclusion: 0 };
  }

  let iraTaxable = st.iraExempt ? 0 : iraAndConversionIncome;
  // NY $20k/person IRA & pension exclusion at age 59.5+
  if (sched?.iraExclusionAge595PerPerson && iraTaxable > 0) {
    let excl = 0;
    if (primaryAge >= 60) excl += sched.iraExclusionAge595PerPerson;
    if (status === 'mfj' && spouseAlive && spouseAge >= 60) excl += sched.iraExclusionAge595PerPerson;
    iraTaxable = Math.max(0, iraTaxable - excl);
  }

  let ssTaxable = st.ssExempt ? 0 : taxableSs;

  // Generic age-based retirement-income exclusion (GA, CO, KY, DE, LA, MI, NJ, SC, VA, OK, etc.)
  let retirementExclusion = 0;
  const rex = getStateRetirementExclusion(stateCode, year);
  if (rex && !(rex.agiLimit && federalAgi > rex.agiLimit[status] * (rex.indexed ? inflFactor : 1))) {
    const people = [primaryAge, status === 'mfj' && spouseAlive ? spouseAge : null].filter((a) => a != null);
    let perPersonCap = 0;
    for (const age of people) {
      let cap = 0;
      for (const tier of rex.tiers) if (age >= tier.age) cap = tier.amount;
      perPersonCap += cap;
    }
    const capTotal = perPersonCap * (rex.indexed ? inflFactor : 1);
    if (capTotal > 0) {
      // Eligible income: IRA/pension (+ SS where taxable) (+ investment income where the state includes it)
      let eligible = iraTaxable + (rex.includesSs ? ssTaxable : 0);
      if (rex.includesInvestment) eligible += ltcgIncome + Math.max(0, ordinaryExclIraAndSs);
      retirementExclusion = Math.min(capTotal, Math.max(0, eligible));
    }
  }

  let stateGross = ordinaryExclIraAndSs + ltcgIncome + iraTaxable + ssTaxable + Math.max(0, hsaAddBack) - retirementExclusion;
  stateGross = Math.max(0, stateGross);

  if (sched?.brackets) {
    const brackets = sched.brackets[status] || sched.brackets.mfj;
    const stateStdDed = ((sched.stdDed?.[status]) || 0) * inflFactor;
    const taxable = Math.max(0, stateGross - stateStdDed);
    if (taxable <= 0) return { tax: 0, marginalRate: brackets[0]?.rate || 0, effectiveRate: 0, retirementExclusion };

    let tax = 0;
    let prev = 0;
    let marginalRate = brackets[0]?.rate || 0;
    for (const b of brackets) {
      const cap = b.max === Infinity ? Infinity : b.max * inflFactor;
      if (taxable > prev) {
        const slice = Math.min(taxable, cap) - prev;
        tax += slice * b.rate;
        marginalRate = b.rate;
        prev = cap;
      } else {
        break;
      }
    }

    // Optional state millionaire surtax (e.g., CA 1% Prop 63 > $1M unindexed; MA 4% > $1.083M indexed)
    if (sched.surtax) {
      const thresh = sched.surtax.threshold * (sched.surtax.indexed ? inflFactor : 1);
      if (taxable > thresh) {
        tax += (taxable - thresh) * sched.surtax.rate;
        marginalRate += sched.surtax.rate;
      }
    }

    // Optional personal / dependent exemption credits (e.g., CA Form 540 credits)
    if (sched.credits) {
      const baseCred = (sched.credits[status] || 0) * inflFactor;
      const depCred = (sched.credits.perDependent || 0) * Math.max(0, dependentsCount) * inflFactor;
      tax = Math.max(0, tax - baseCred - depCred);
    }

    return {
      tax,
      marginalRate,
      effectiveRate: stateGross > 0 ? tax / stateGross : 0,
      retirementExclusion,
    };
  }

  // Flat-rate or approximate state fallback (~40% of federal standard deduction)
  const net = Math.max(0, stateGross - standardDeduction * 0.4);
  const tax = net * st.rate;
  return {
    tax,
    marginalRate: net > 0 ? st.rate : 0,
    effectiveRate: stateGross > 0 ? tax / stateGross : 0,
    retirementExclusion,
  };
}

export function calcStateTax(params) {
  return calcStateTaxDetailed(params).tax;
}

// 2-year Medicare IRMAA lookup (returns annual surcharge across enrolled persons)
export function calcIrmaa(lookbackMagi, filingStatus, enrolledCount, inflFactor = 1, year = BASE_YEAR, surchargeIdx = null) {
  if (enrolledCount <= 0) return { tier: 0, surcharge: 0, nextCliff: null };
  const t = getTaxTable(year);
  const tiers = t.irmaa[filingStatus] || t.irmaa.mfj;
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
    surcharge: matched.annualPerPerson * (surchargeIdx ?? inflFactor) * enrolledCount,
    nextCliff,
  };
}

export function getIrmaaTiers(filingStatus, year = BASE_YEAR) {
  const t = getTaxTable(year);
  return t.irmaa[filingStatus] || t.irmaa.mfj;
}

// State early-distribution penalty add-ons (CA 2.5% on IRA/401k early distributions; others 0)
const STATE_EARLY_WD_PENALTY = { CA: 0.025 };

// Compute full annual tax breakdown
export function computeAnnualTaxes({
  filingStatus,
  stateCode,
  primaryAge,
  spouseAge,
  spouseAlive,
  dependentsCount = 0,
  inflFactor = 1,
  year = BASE_YEAR,
  wagesAndOrdinary,
  iraAndRothConv,
  ltcgIncome,
  ssGross,
  taxExemptIncome = 0,
  netInvestmentOrdinary = 0, // interest + taxable rental income already inside wagesAndOrdinary (for NIIT)
  penaltyIncome = 0, // early distributions subject to the 10% additional tax
  hsaPenaltyIncome = 0, // non-qualified HSA distributions before 65 (20% additional tax)
  hsaStateAddBack = 0,
  stateInflFactor = null, // indexing for 2026-based state schedules (defaults to inflFactor)
  federalRateBump = 0, // tax-law sunset/increase scenario: extra rate on ordinary income above the 10% bracket
}) {
  const otherAgiExclSs = wagesAndOrdinary + iraAndRothConv + ltcgIncome;
  const taxableSs = calcTaxableSocialSecurity(ssGross, otherAgiExclSs, taxExemptIncome, filingStatus, year);
  const agi = otherAgiExclSs + taxableSs;
  const magi = agi + taxExemptIncome; // IRMAA MAGI (AGI + tax-exempt interest)
  const acaMagi = magi + Math.max(0, ssGross - taxableSs); // ACA MAGI adds back non-taxable Social Security

  const baseStdDed = getStandardDeduction(filingStatus, primaryAge, spouseAge, spouseAlive, inflFactor, year);
  const seniorBonus = calcSeniorBonusDeduction({ filingStatus, primaryAge, spouseAge, spouseAlive, magi: agi, year });
  const stdDed = baseStdDed + seniorBonus;
  const ordinaryGross = wagesAndOrdinary + iraAndRothConv + taxableSs;
  const taxableOrdinary = Math.max(0, ordinaryGross - stdDed);
  const unusedDed = Math.max(0, stdDed - ordinaryGross);
  const taxableLtcg = Math.max(0, ltcgIncome - unusedDed);

  const fedOrd = calcFederalOrdinaryTax(taxableOrdinary, filingStatus, inflFactor, year);
  if (federalRateBump > 0) {
    const tenCeil = getBracketCeiling(0.1, filingStatus, inflFactor, year);
    const above = Math.max(0, taxableOrdinary - tenCeil);
    fedOrd.tax += above * federalRateBump;
    if (above > 0) fedOrd.marginalRate += federalRateBump;
  }
  const ltcgTax = calcLtcgTax(taxableLtcg, taxableOrdinary, filingStatus, inflFactor, year);
  const niit = calcNiit(magi, ltcgIncome + Math.max(0, netInvestmentOrdinary), filingStatus, year);
  const stateRes = calcStateTaxDetailed({
    stateCode,
    filingStatus,
    inflFactor: stateInflFactor ?? inflFactor,
    year,
    primaryAge,
    spouseAge,
    spouseAlive,
    dependentsCount,
    ordinaryExclIraAndSs: wagesAndOrdinary,
    iraAndConversionIncome: iraAndRothConv,
    ltcgIncome,
    taxableSs,
    standardDeduction: baseStdDed,
    hsaAddBack: hsaStateAddBack,
    federalAgi: agi,
  });
  const stateTax = stateRes.tax;

  const pen = Math.max(0, penaltyIncome);
  const federalPenalty = pen * 0.10 + Math.max(0, hsaPenaltyIncome) * 0.20;
  const statePenalty = pen * (STATE_EARLY_WD_PENALTY[stateCode] || 0);
  const earlyWdPenalty = federalPenalty + statePenalty;

  const federalTax = fedOrd.tax + ltcgTax + niit + federalPenalty;
  const totalTax = federalTax + stateTax + statePenalty;
  const effectiveRate = magi > 0 ? totalTax / magi : 0;

  // Marginal federal rate on the next $ of qualified LTCG (0/15/20%)
  const t = getTaxTable(year);
  const ltcgBr = t.ltcgBrackets[filingStatus] || t.ltcgBrackets.mfj;
  const top = taxableOrdinary + taxableLtcg;
  const ltcgMarginal = (ltcgBr.find((b) => top < (b.max === Infinity ? Infinity : b.max * inflFactor)) || ltcgBr[ltcgBr.length - 1]).rate;

  return {
    taxableSs,
    agi,
    magi,
    acaMagi,
    stdDed,
    seniorBonusDeduction: seniorBonus,
    taxableOrdinary,
    taxableLtcg,
    federalOrdinaryTax: fedOrd.tax,
    ltcgTax,
    niit,
    earlyWdPenalty,
    federalTax,
    stateTax: stateTax + statePenalty,
    stateRetirementExclusion: stateRes.retirementExclusion || 0,
    stateMarginalRate: stateRes.marginalRate,
    stateEffectiveRate: stateRes.effectiveRate,
    combinedMarginalRate: fedOrd.marginalRate + stateRes.marginalRate,
    ltcgMarginalRate: ltcgMarginal,
    totalTax,
    marginalRate: fedOrd.marginalRate,
    effectiveRate,
  };
}

// 3-Step (+ Optional ACA Pre-65 Guard) Roth Conversion Headroom Calculator
// Step 1: Taxable SS + Baseline income -> current taxable & MAGI
// Step 2: Target Federal bracket ceiling (12%, 22%, or 24%)
// Step 3: Optional Medicare IRMAA cliff cap (Tier 1 or Tier 2) minus configurable safety buffer
// Step 4 (Optional): Pre-65 ACA 400% FPL cliff cap minus buffer (on ACA MAGI incl. untaxed SS)
export function computeRothHeadroom({
  policy,
  filingStatus,
  primaryAge,
  spouseAge,
  spouseAlive,
  inflFactor = 1,
  year = BASE_YEAR,
  baselineOrdinary,
  ltcgIncome,
  ssGross,
  taxExemptIncome = 0,
  irmaaBuffer = 4000,
  acaCliffCap = Infinity,
  preTaxAvailable = 0,
  ladderTargetNeed = Infinity,
}) {
  if (policy === 'none' || preTaxAvailable <= 0) {
    return { recommendedConversion: 0, bracketCap: 0, irmaaCap: Infinity, limiter: 'Policy Off' };
  }

  const brackets = getFederalBrackets(filingStatus, year);
  const irmaaTiers = getIrmaaTiers(filingStatus, year);

  let targetRate = 0.22;
  let irmaaTierCap = null;
  let ladderCap = Infinity;
  if (policy === 'fill12') {
    targetRate = 0.12;
  } else if (policy === 'fill22_irmaa1') {
    targetRate = 0.22;
    irmaaTierCap = 0; // keep MAGI under Tier 1 cliff
  } else if (policy === 'fill22_full') {
    targetRate = 0.22;
  } else if (policy === 'fill24_irmaa2') {
    targetRate = 0.24;
    irmaaTierCap = 1; // keep MAGI under Tier 2 cliff
  } else if (policy === 'fill24_full') {
    targetRate = 0.24;
  } else if (policy === 'roth_ladder') {
    targetRate = 0.22;
    irmaaTierCap = 0;
    if (primaryAge < 59 && Number.isFinite(ladderTargetNeed)) {
      ladderCap = Math.max(0, ladderTargetNeed);
    }
  }

  const targetBracket = brackets.find((b) => Math.abs(b.rate - targetRate) < 0.001) || brackets[2];
  const bracketTaxableLimit = targetBracket.max * inflFactor;

  const dedFor = (conv) => {
    const tSs = calcTaxableSocialSecurity(ssGross, baselineOrdinary + ltcgIncome + conv, taxExemptIncome, filingStatus);
    const agi = baselineOrdinary + ltcgIncome + conv + tSs;
    return {
      tSs,
      ded:
        getStandardDeduction(filingStatus, primaryAge, spouseAge, spouseAlive, inflFactor, year) +
        calcSeniorBonusDeduction({ filingStatus, primaryAge, spouseAge, spouseAlive, magi: agi, year }),
    };
  };

  let irmaaLimitMagi = Infinity;
  const isInIrmaaWindow = primaryAge >= 63 || (spouseAlive && spouseAge >= 63);
  if (irmaaTierCap !== null && isInIrmaaWindow) {
    irmaaLimitMagi = Math.max(0, irmaaTiers[irmaaTierCap].max * inflFactor - irmaaBuffer * inflFactor);
  }

  let conv = 0;
  let roomByBracket = 0;
  let roomByIrmaa = Infinity;
  let roomByAca = Infinity;
  // Iterative solve: conversions pull extra Social Security into taxable income and shrink the senior deduction
  for (let i = 0; i < 4; i++) {
    const { tSs, ded } = dedFor(conv);
    roomByBracket = Math.max(0, bracketTaxableLimit + ded - (baselineOrdinary + tSs));
    roomByIrmaa =
      irmaaLimitMagi === Infinity
        ? Infinity
        : Math.max(0, irmaaLimitMagi - (baselineOrdinary + ltcgIncome + tSs + taxExemptIncome));
    roomByAca =
      acaCliffCap === Infinity
        ? Infinity
        : Math.max(0, acaCliffCap - (baselineOrdinary + ltcgIncome + ssGross + taxExemptIncome));
    conv = Math.max(0, Math.min(preTaxAvailable, roomByBracket, roomByIrmaa, roomByAca, ladderCap));
  }

  // Informational: qualified gains pushed from the 0% into the 15% LTCG bracket by the conversion
  const t = getTaxTable(year);
  const zeroCap = ((t.ltcgBrackets[filingStatus] || t.ltcgBrackets.mfj)[0].max) * inflFactor;
  const before = dedFor(0);
  const after = dedFor(conv);
  const ordBefore = Math.max(0, baselineOrdinary + before.tSs - before.ded);
  const ordAfter = Math.max(0, baselineOrdinary + conv + after.tSs - after.ded);
  const zeroUsedBefore = Math.min(ltcgIncome, Math.max(0, zeroCap - ordBefore));
  const zeroUsedAfter = Math.min(ltcgIncome, Math.max(0, zeroCap - ordAfter));
  const ltcgBumped = Math.max(0, zeroUsedBefore - zeroUsedAfter);

  let limiter = `${Math.round(targetRate * 100)}% Bracket`;
  if (policy === 'roth_ladder' && ladderCap < Math.min(roomByBracket, roomByIrmaa, roomByAca)) {
    limiter = '5-Yr Ladder Need';
  } else if (roomByAca < Math.min(roomByBracket, roomByIrmaa) && acaCliffCap !== Infinity) {
    limiter = 'ACA 400% FPL Cliff Guard';
  } else if (roomByIrmaa < roomByBracket && irmaaLimitMagi !== Infinity) {
    limiter = `IRMAA Tier ${irmaaTierCap + 1} Cliff (-$${Math.round(irmaaBuffer).toLocaleString()})`;
  } else if (preTaxAvailable <= Math.min(roomByBracket, roomByIrmaa, roomByAca, ladderCap)) {
    limiter = 'Pre-Tax Depleted';
  }

  return {
    recommendedConversion: Math.round(conv),
    bracketRoom: Math.round(roomByBracket),
    irmaaRoom: roomByIrmaa === Infinity ? null : Math.round(roomByIrmaa),
    acaRoom: roomByAca === Infinity ? null : Math.round(roomByAca),
    ltcgBumped: Math.round(ltcgBumped),
    limiter,
  };
}

// ACA federal default age-rating curve (45 CFR 147.102), ratio vs age 21
export function getAcaAgeFactor(age) {
  const a = Math.round(Number(age) || 40);
  if (a <= 20) return 0.765;
  if (a <= 24) return 1.0;
  const pts = [
    [24, 1.0], [25, 1.004], [30, 1.135], [35, 1.222], [40, 1.278], [45, 1.444],
    [50, 1.786], [55, 2.135], [60, 2.714], [64, 3.0],
  ];
  if (a >= 64) return 3.0;
  for (let i = 1; i < pts.length; i++) {
    if (a <= pts[i][0]) {
      const [a0, f0] = pts[i - 1];
      const [a1, f1] = pts[i];
      return f0 + ((a - a0) / (a1 - a0)) * (f1 - f0);
    }
  }
  return 3.0;
}

export function getAcaApplicablePct(fplPct, year = BASE_YEAR) {
  const bands = getTaxTable(year).acaApplicablePct;
  if (fplPct <= bands[0].to) return bands[0].start;
  for (const b of bands) {
    if (fplPct <= b.to) {
      const t = (fplPct - b.from) / Math.max(1, b.to - b.from);
      return b.start + t * (b.end - b.start);
    }
  }
  return null; // above 400% FPL -> no subsidy
}

// National-average 2026 benchmark (second-lowest-cost silver) premium for a 40-year-old, per month (KFF)
export const ACA_BENCHMARK_40_MONTHLY_2026 = 625;

// Pre-65 ACA Benchmark Premium (age-rated) & 400% FPL Subsidy Cliff Estimator
export function calcAcaAnnualCost({
  magi,
  householdSize,
  adultsCovered,
  adultAges = null,
  bridgeType,
  inflFactor = 1,
  premiumIdx = null,
  fplIdx = null,
  year = BASE_YEAR,
  gapYearIndex,
  stateCode = '',
  benchmark40Monthly = ACA_BENCHMARK_40_MONTHLY_2026,
}) {
  const hhSize = Math.max(1, Math.round(Number(householdSize) || 1));
  const pIdx = premiumIdx ?? inflFactor;
  const fpl = getAcaFpl(year, hhSize, stateCode) * (fplIdx ?? inflFactor);
  const fpl400 = fpl * 4;
  if (adultsCovered <= 0) {
    return { premium: 0, subsidy: 0, fpl, fpl400, fplPct: 0, overCliff: false, householdSize: hhSize, benchmark: 0, applicablePct: null };
  }
  const fplPct = fpl > 0 ? (magi / fpl) * 100 : 0;

  // Age-rated benchmark silver for each covered adult (falls back to age 60 when ages unknown)
  const ages = Array.isArray(adultAges) && adultAges.length ? adultAges.slice(0, adultsCovered) : Array(adultsCovered).fill(60);
  const yearlyBench40 = (Number(benchmark40Monthly) || ACA_BENCHMARK_40_MONTHLY_2026) * 12;
  const silverFull = ages.reduce((s, a) => s + (yearlyBench40 * getAcaAgeFactor(a)) / getAcaAgeFactor(40), 0) * pIdx;
  const bronzeFull = silverFull * 0.76;
  const cobraFull = 10800 * adultsCovered * pIdx;
  const spousePlanFull = 4200 * adultsCovered * pIdx;

  if (bridgeType === 'spouse_plan') {
    return { premium: spousePlanFull, subsidy: 0, fpl, fpl400, fplPct, overCliff: false, householdSize: hhSize, benchmark: silverFull, applicablePct: null };
  }
  if (bridgeType === 'cobra' && gapYearIndex < 2) {
    // COBRA lasts max 18 months (1.5 years), then transitions to ACA Marketplace
    return { premium: cobraFull, subsidy: 0, fpl, fpl400, fplPct, overCliff: false, householdSize: hhSize, benchmark: silverFull, applicablePct: null };
  }

  // Post-2025 ACA Premium Tax Credit rules: hard 400% FPL cliff unless year pack enables acaEnhancedPtc
  const acaEnhanced = !!getTaxRulesForYear(year)?.acaEnhancedPtc;
  const overCliff = !acaEnhanced && magi > fpl400;
  let pct = overCliff ? null : getAcaApplicablePct(fplPct, year);
  if (acaEnhanced && pct == null) pct = 0.085;
  const maxContrib = pct == null ? Infinity : magi * pct;

  const benchmarkSubsidy = overCliff ? 0 : Math.max(0, silverFull - maxContrib);
  const rawPlan = bridgeType === 'aca_bronze_hsa' ? bronzeFull : silverFull;
  const netPremium = Math.max(0, rawPlan - benchmarkSubsidy);

  return {
    premium: netPremium,
    subsidy: Math.min(rawPlan, benchmarkSubsidy),
    fpl,
    fpl400,
    fplPct,
    overCliff,
    householdSize: hhSize,
    benchmark: silverFull,
    applicablePct: pct,
  };
}
