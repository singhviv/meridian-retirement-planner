import { MARKET_ASSUMPTIONS, HISTORICAL_CRASHES } from '../data/historicalReturns.js';
import { US_ANNUAL_RETURNS } from '../data/historicalAnnual.js';
import { resolveWithdrawalConfig } from '../data/defaults.js';
import { runProjection } from './simulation.js';
import { buildRiskGuardrailContext } from './riskGuardrails.js';
import { getAgeFromDob, resolvePlanStartYear } from '../data/taxTables2026.js';

// Tax-aware Monte Carlo
// ---------------------------------------------------------------------------------------------
// Every trial re-runs the FULL deterministic engine (taxes, RMDs, IRMAA, ACA, penalties, Roth
// conversions, guardrail spending rules, survivor filing) on its own sampled market path, so tax
// drag, bracket effects and sequence risk all interact exactly as they would in real life.
//
// Return models (plan.portfolio.mcReturnModel):
//   'normal'    – correlated normal draws (equity / bond / inflation, Cholesky) around forward-looking CMAs
//   'fat_tail'  – same correlations but Student-t (df=5) shocks scaled to the same σ (more crash years)
//   'bootstrap' – 5-year block bootstrap of actual US years 1928–2025 (keeps real crash/inflation
//                 sequences); means re-centred on forward CMAs unless plan.portfolio.mcBootstrapRaw
// Longevity (plan.household.longevityMode):
//   'fixed'      – everyone lives to their planned longevity age
//   'stochastic' – Gompertz mortality, calibrated so ~25% of trials outlive the planned age

// Deterministic Mulberry32 PRNG so Monte Carlo results are reproducible & flicker-free
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// Student-t(df) scaled to unit variance
function randStudentT(rng, df = 5) {
  const z = randNormal(rng);
  let chi = 0;
  for (let k = 0; k < df; k++) {
    const n = randNormal(rng);
    chi += n * n;
  }
  return (z / Math.sqrt(chi / df)) * Math.sqrt((df - 2) / df);
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[idx];
}

// Wilson score interval for a binomial proportion (95%)
export function wilsonInterval(successes, n, z = 1.96) {
  if (!n) return [0, 100];
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, (center - half) * 100), Math.min(100, (center + half) * 100)];
}

const HIST_STATS = (() => {
  const n = US_ANNUAL_RETURNS.length;
  const mean = (k) => US_ANNUAL_RETURNS.reduce((a, r) => a + r[k], 0) / n;
  return { eq: mean('eq'), bond: mean('bond'), cash: mean('cash'), cpi: mean('cpi') };
})();

export const MC_RETURN_MODELS = [
  { id: 'normal', label: 'Correlated normal (forward-looking CMAs)' },
  { id: 'fat_tail', label: 'Fat-tailed Student-t (more frequent crashes)' },
  { id: 'bootstrap', label: 'Historical block bootstrap 1928–2025' },
];

// Build one trial's market path: [{ eq, bond, cash, cpi }]
export function generateReturnPath(model, nYears, rng, inflBase, opts = {}) {
  const M = MARKET_ASSUMPTIONS;
  const path = new Array(nYears);
  if (model === 'bootstrap') {
    const H = US_ANNUAL_RETURNS;
    const block = opts.blockSize || 5;
    const recentre = !opts.raw;
    const dEq = recentre ? M.equity.nominalMean - HIST_STATS.eq : 0;
    const dBond = recentre ? M.bond.nominalMean - HIST_STATS.bond : 0;
    const dCash = recentre ? M.cash.nominalMean - HIST_STATS.cash : 0;
    const dCpi = recentre ? inflBase - HIST_STATS.cpi : 0;
    let y = 0;
    while (y < nYears) {
      const start = Math.floor(rng() * H.length);
      for (let k = 0; k < block && y < nYears; k++, y++) {
        const h = H[(start + k) % H.length];
        path[y] = {
          eq: h.eq + dEq,
          bond: h.bond + dBond,
          cash: Math.max(0, h.cash + dCash),
          cpi: h.cpi + dCpi,
        };
      }
    }
    return path;
  }
  const c12 = M.corrEqBond;
  const c13 = M.corrEqInf;
  const c23 = M.corrBondInf;
  const l22 = Math.sqrt(Math.max(0.01, 1 - c12 * c12));
  const l32 = (c23 - c12 * c13) / l22;
  const l33 = Math.sqrt(Math.max(0.01, 1 - c13 * c13 - l32 * l32));
  const draw = model === 'fat_tail' ? () => randStudentT(rng, 5) : () => randNormal(rng);
  for (let y = 0; y < nYears; y++) {
    const z1 = draw();
    const z2 = randNormal(rng);
    const z3 = randNormal(rng);
    const bZ = c12 * z1 + l22 * z2;
    const iZ = c13 * z1 + l32 * z2 + l33 * z3;
    path[y] = {
      eq: Math.max(-0.6, M.equity.nominalMean + M.equity.stdDev * z1),
      bond: Math.max(-0.25, M.bond.nominalMean + M.bond.stdDev * bZ),
      cash: Math.max(0, M.cash.nominalMean + M.cash.stdDev * (bZ * 0.5 + iZ * 0.5)),
      cpi: Math.max(-0.03, Math.min(0.14, inflBase + M.inflation.stdDev * iZ)),
    };
  }
  return path;
}

// Gompertz mortality: survival from age x to x+t = exp(e^((x-m)/b) * (1 - e^(t/b)))
const GOMPERTZ_B = 9.5;
function gompertzSurvival(x, t, m, b = GOMPERTZ_B) {
  return Math.exp(Math.exp((x - m) / b) * (1 - Math.exp(t / b)));
}
// Solve modal age m so that P(survive from currentAge to planAge) = target
export function calibrateGompertzMode(currentAge, planAge, target = 0.25) {
  let lo = 60;
  let hi = 115;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    const s = gompertzSurvival(currentAge, Math.max(0, planAge - currentAge), mid);
    if (s < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
function sampleDeathAge(currentAge, mode, rng, cap = 105) {
  const u = Math.max(1e-9, rng());
  const t = GOMPERTZ_B * Math.log(1 - Math.log(u) / Math.exp((currentAge - mode) / GOMPERTZ_B));
  return Math.min(cap, Math.max(currentAge + 1, Math.floor(currentAge + t)));
}

// Overlay the plan's stress settings (single crash % / historical crash replay / Stress Lab shock) onto a return path
function applyStressOverlay(plan, path, pStartAge, options = {}) {
  const pRetAge = Number(plan.household?.primary?.retireAge) || 60;
  const stressCrash = Number(options.crashShockPct) || 0;
  if (stressCrash > 0) {
    const idx = options.crashShockTiming === 'retirement' ? Math.max(0, pRetAge - pStartAge) : 0;
    if (idx < path.length) {
      path[idx] = {
        ...path[idx],
        eq: -Math.min(0.65, stressCrash / 100),
        bond: Math.min(path[idx].bond, 0.01),
      };
    }
  }
  const crashPct = Number(plan.strategy?.crashPctAtRetirement) || 0;
  const crashAge = Number(plan.strategy?.crashAge) || pRetAge;
  if (crashPct > 0) {
    const i = crashAge - pStartAge;
    if (i >= 0 && i < path.length) {
      path[i] = { ...path[i], eq: -Math.min(0.65, crashPct / 100), bond: Math.min(path[i].bond, 0.01) };
    }
    return path;
  }
  const crashObj = plan.strategy?.crashOverride ? HISTORICAL_CRASHES.find((c) => c.id === plan.strategy.crashOverride) : null;
  if (crashObj) {
    const retIdx = Math.max(0, pRetAge - pStartAge);
    crashObj.years.forEach((cy, k) => {
      const i = retIdx + k;
      if (i < path.length) path[i] = { eq: cy.eq, bond: cy.bond, cash: cy.cash ?? path[i].cash, cpi: cy.cpi ?? path[i].cpi };
    });
  }
  return path;
}

function heirBucketsFromSummary(s) {
  const primaryEquityReal = s.endingPrimaryEquityReal || 0;
  const rentalEquityReal = s.endingRentalEquityReal || 0;
  const earmarkedReal = s.endingEarmarkedReal || 0;
  return {
    rothReal: s.endingRothReal || 0,
    brokCashReal: (s.endingBrokerageReal || 0) + (s.endingCashReal || 0),
    preTaxAfterTaxReal: s.heirPreTaxAfterTaxReal || 0,
    preTaxTaxPaidReal: s.heirPreTaxTaxPaidReal || 0,
    hsaAfterTaxReal: s.heirHsaAfterTaxReal || 0,
    hsaTaxPaidReal: s.heirHsaTaxPaidReal || 0,
    estateTaxReal: s.estateTaxReal || 0,
    primaryEquityReal,
    rentalEquityReal,
    earmarkedReal,
    totalNonSpendableReal: primaryEquityReal + rentalEquityReal + earmarkedReal,
  };
}

export function runMonteCarlo(plan, options = {}) {
  const trials = Math.max(20, Math.min(5000, options.trials || Number(plan.portfolio?.mcTrials) || 500));
  const model = options.returnModel || plan.portfolio?.mcReturnModel || 'normal';
  const stochasticLongevity = (options.longevityMode || plan.household?.longevityMode) === 'stochastic';
  const wdCfg = resolveWithdrawalConfig(plan, options);
  const hasSpouse = !!plan.household?.includeSpouse;

  const baseProj = runProjection(plan, options);
  const baseRows = baseProj.rows;
  const nYears = baseRows.length;
  if (nYears === 0) {
    return {
      trials, successRate: 100, successCi95: [100, 100], medianEndingReal: 0, p10EndingReal: 0, p90EndingReal: 0,
      bands: [], base: baseProj, model, stochasticLongevity,
    };
  }

  // Risk-Based Guardrails: build the remaining-horizon context once and share it across trials
  let rbgCtx = options._rbgCtx || null;
  if (wdCfg.spendingPolicy === 'risk_based_guardrails' && !rbgCtx) {
    const fixedRef = runProjection(plan, { ...options, spendingPolicyOverride: 'fixed', _skipGuardrailPrepass: true });
    rbgCtx = buildRiskGuardrailContext(plan, fixedRef.rows, 140);
  }

  const startYear = resolvePlanStartYear(plan);
  const rng = createRng(options.seed || 20260415);
  const inflBase = Number(plan.expenses?.inflationRate) || MARKET_ASSUMPTIONS.inflation.mean;
  const pStartAge = getAgeFromDob(plan.household.primary.dob, startYear);
  const sStartAge = hasSpouse ? getAgeFromDob(plan.household.spouse.dob, startYear) : pStartAge;
  const extraLon = Math.max(0, Number(options.longevityExtraYears) || 0);
  const pPlanLon = (Number(plan.household.primary.longevityAge) || 92) + extraLon;
  const sPlanLon = hasSpouse ? (Number(plan.household.spouse.longevityAge) || 95) + extraLon : pPlanLon;
  const pMode = calibrateGompertzMode(pStartAge, pPlanLon);
  const sMode = calibrateGompertzMode(sStartAge, sPlanLon);
  const pathLen = Math.max(nYears + 2, nYears + extraLon + 2);

  const yearlyValuesReal = Array.from({ length: nYears }, () => new Float64Array(trials));
  const endReal = new Float64Array(trials);
  const lifetimeTaxReal = new Float64Array(trials);
  const spendReal = new Float64Array(trials);
  const summaries = new Array(trials);
  let successes = 0;
  let shortfallYearsTotal = 0;
  let spendCutTrials = 0;

  for (let t = 0; t < trials; t++) {
    const path = applyStressOverlay(
      plan,
      generateReturnPath(model, pathLen, rng, inflBase, { raw: !!plan.portfolio?.mcBootstrapRaw }),
      pStartAge,
      options
    );
    const trialOpts = { ...options, annualReturns: path, _rbgCtx: rbgCtx, _skipGuardrailPrepass: true };
    if (stochasticLongevity) {
      trialOpts.longevityOverride = {
        primary: sampleDeathAge(pStartAge, pMode, rng),
        spouse: hasSpouse ? sampleDeathAge(sStartAge, sMode, rng) : undefined,
      };
    }
    const proj = runProjection(plan, trialOpts);
    const rows = proj.rows;
    let lastReal = 0;
    let minSpendMult = 1;
    let spendSum = 0;
    for (let y = 0; y < nYears; y++) {
      const r = rows[y];
      if (r) {
        lastReal = Math.max(0, (r.endSpendable || 0) / (r.inflFactor || 1));
        spendSum += ((r.essentialSpending || 0) + (r.discretionarySpending || 0)) / (r.inflFactor || 1);
        if (r.guardrailSpendMult != null) minSpendMult = Math.min(minSpendMult, r.guardrailSpendMult);
      }
      // After both deaths the estate is held flat in real terms (the plan has ended)
      yearlyValuesReal[y][t] = lastReal;
    }
    const s = proj.summary;
    if (s.survived) successes++;
    shortfallYearsTotal += s.shortfallYears || 0;
    if (minSpendMult < 0.999) spendCutTrials++;
    endReal[t] = lastReal;
    lifetimeTaxReal[t] = s.lifetimeTaxPlusIrmaaReal || 0;
    spendReal[t] = spendSum;
    summaries[t] = s;
  }

  const bands = yearlyValuesReal.map((arr, y) => {
    const sorted = Array.from(arr).sort((a, b) => a - b);
    const br = baseRows[y];
    const inflFactor = br.inflFactor;
    const p50Real = Math.round(percentile(sorted, 50));
    const nonSpendableReal = Math.round(((br.earmarked || 0) + (br.primaryEquity || 0) + (br.totalRentalEquity || 0)) / inflFactor);
    const heirRate = Number(plan.household?.heirMarginalRate) || 0.32;
    const baseEndSp = br.endSpendable || 0;
    const taxableHeirShare = baseEndSp > 0 ? ((br.preTax || 0) + (br.hsa || 0)) / baseEndSp : 0;
    return {
      year: br.year,
      age: br.age,
      spouseAge: br.spouseAge,
      inflFactor,
      p10Real: Math.round(percentile(sorted, 10)),
      p25Real: Math.round(percentile(sorted, 25)),
      p50Real,
      p75Real: Math.round(percentile(sorted, 75)),
      p90Real: Math.round(percentile(sorted, 90)),
      baseReal: Math.round(baseEndSp / inflFactor),
      nonSpendableReal,
      netWorthP50Real: p50Real + nonSpendableReal,
      heirAfterTaxP50Real: Math.round(p50Real * (1 - taxableHeirShare * heirRate)) + nonSpendableReal,
      cumTaxPlusIrmaaReal: Math.round(br.cumTaxPlusIrmaaReal || 0),
      cumTaxPlusIrmaaNom: Math.round(br.cumTaxPlusIrmaaNom || 0),
      annualTaxPlusIrmaaReal: Math.round(br.annualTaxPlusIrmaaReal || 0),
      annualTaxPlusIrmaaNom: Math.round(br.annualTaxPlusIrmaaNom || 0),
    };
  });

  // Representative median trial: the trial whose ending portfolio is the median → heir buckets reconcile exactly
  const order = Array.from(endReal.keys()).sort((a, b) => endReal[a] - endReal[b]);
  const medIdx = order[Math.min(order.length - 1, Math.floor(order.length / 2))];
  const medSum = summaries[medIdx];
  const sortedTax = Array.from(lifetimeTaxReal).sort((a, b) => a - b);
  const sortedSpend = Array.from(spendReal).sort((a, b) => a - b);
  const lastBand = bands[bands.length - 1];
  const successRate = (successes / trials) * 100;
  const [ciLo, ciHi] = wilsonInterval(successes, trials);

  return {
    trials,
    model,
    stochasticLongevity,
    successRate: Math.round(successRate),
    successRateExact: successRate,
    successCi95: [Math.round(ciLo), Math.round(ciHi)],
    avgShortfallYears: shortfallYearsTotal / trials,
    spendingCutProbabilityPct: Math.round((spendCutTrials / trials) * 100),
    medianEndingReal: Math.round(endReal[medIdx]),
    p10EndingReal: lastBand.p10Real,
    p90EndingReal: lastBand.p90Real,
    medianLifetimeTaxReal: Math.round(percentile(sortedTax, 50)),
    p10LifetimeSpendReal: Math.round(percentile(sortedSpend, 10)),
    medianLifetimeSpendReal: Math.round(percentile(sortedSpend, 50)),
    medianHeirLegacyReal: medSum.heirAfterTaxReal || 0,
    medianHeirTaxFreeSharePct: medSum.heirTaxFreeSharePct ?? 100,
    medianHeirBuckets: heirBucketsFromSummary(medSum),
    bands,
    base: baseProj,
    startSpendable: Math.round(baseRows[0].startSpendable || 0),
  };
}

// Replay retirement start year directly into each of the 4 historical crash sequences
export function runHistoricalCrashStressTests(plan, options = {}) {
  const pStartAge = getAgeFromDob(plan.household.primary.dob, resolvePlanStartYear(plan));
  const retIdx = Math.max(0, (Number(plan.household.primary.retireAge) || 60) - pStartAge);
  const M = MARKET_ASSUMPTIONS;
  const inflBase = Number(plan.expenses.inflationRate) || 0.025;
  const wdCfg = resolveWithdrawalConfig(plan, options);
  // The scenario's own crash settings are replaced by each historical sequence
  const cleanPlan = { ...plan, strategy: { ...plan.strategy, crashOverride: null, crashPctAtRetirement: 0 } };

  let sharedRbgCtx = options._rbgCtx || null;
  if (wdCfg.spendingPolicy === 'risk_based_guardrails' && !sharedRbgCtx) {
    const fixedPre = runProjection(cleanPlan, { ...options, spendingPolicyOverride: 'fixed', _skipGuardrailPrepass: true });
    sharedRbgCtx = buildRiskGuardrailContext(cleanPlan, fixedPre.rows, 140);
  }

  return HISTORICAL_CRASHES.map((crash) => {
    // Normal (median-path) assumptions before retirement, actual crash sequence at retirement, then assumptions again
    const schedule = [];
    for (let i = 0; i < 80; i++) {
      const crashOffset = i - retIdx;
      if (crashOffset >= 0 && crashOffset < crash.years.length) {
        schedule.push(crash.years[crashOffset]);
      } else {
        schedule.push({ eq: M.equity.nominalMean, bond: M.bond.nominalMean, cash: M.cash.nominalMean, cpi: inflBase, isAssumption: true });
      }
    }

    const proj = runProjection(cleanPlan, { ...options, annualReturns: schedule, _rbgCtx: sharedRbgCtx, _skipGuardrailPrepass: true });
    const series = proj.rows.map((r) => ({
      age: r.age,
      spouseAge: r.spouseAge,
      year: r.year,
      inflFactor: r.inflFactor,
      valueReal: Math.round(r.endSpendable / r.inflFactor),
    }));

    return {
      id: crash.id,
      name: crash.name,
      era: crash.era,
      summary: crash.summary,
      survived: proj.summary.survived,
      depletedAge: proj.summary.depletedAge,
      depletedSpouseAge: proj.summary.depletedSpouseAge,
      endingPortfolioReal: proj.summary.endingPortfolioReal,
      series,
    };
  });
}
