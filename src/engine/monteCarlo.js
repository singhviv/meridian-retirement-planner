import { MARKET_ASSUMPTIONS, HISTORICAL_CRASHES } from '../data/historicalReturns.js';
import { resolveWithdrawalConfig } from '../data/defaults.js';
import { runProjection } from './simulation.js';
import { buildRiskGuardrailContext, buildFastGuardrailLookup } from './riskGuardrails.js';
import { getAgeFromDob, BASE_YEAR } from '../data/taxTables2026.js';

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

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[idx];
}

// Fast 500-trial correlated Monte Carlo engine (executes in ~40-120ms)
export function runMonteCarlo(plan, options = {}) {
  const trials = options.trials || 500;
  const wdCfg = resolveWithdrawalConfig(plan, options);
  const { threeBucketShield, spendingPolicy, riskGuardrails } = wdCfg;

  const baseProj = runProjection(plan, options);
  const baseRows = baseProj.rows;
  const nYears = baseRows.length;
  if (nYears === 0) {
    return {
      trials,
      successRate: 100,
      medianEndingReal: 0,
      p10EndingReal: 0,
      p90EndingReal: 0,
      bands: [],
      base: baseProj,
    };
  }

  // Build fast remaining-horizon risk trigger lookup when Risk-Based Guardrails are active
  let fastRbg = null;
  let flowSourceRows = baseRows;
  if (spendingPolicy === 'risk_based_guardrails') {
    const fixedRef = runProjection(plan, {
      ...options,
      spendingPolicyOverride: 'fixed',
      _skipGuardrailPrepass: true,
    });
    flowSourceRows = fixedRef.rows;
    const rbgCtx = buildRiskGuardrailContext(plan, fixedRef.rows, 120);
    fastRbg = buildFastGuardrailLookup(rbgCtx, riskGuardrails);
  }

  const rng = createRng(options.seed || 20260415);
  const M = MARKET_ASSUMPTIONS;
  const inflBase = Number(plan.expenses.inflationRate) || M.inflation.mean;
  const returnShift = Number(plan.portfolio.returnShift) || 0;

  // Cholesky factors for [equity, bond, inflation]
  const c12 = M.corrEqBond;
  const c13 = M.corrEqInf;
  const c23 = M.corrBondInf;
  const l22 = Math.sqrt(Math.max(0.01, 1 - c12 * c12));
  const l32 = (c23 - c12 * c13) / l22;
  const l33 = Math.sqrt(Math.max(0.01, 1 - c13 * c13 - l32 * l32));

  const isThreeBucket = threeBucketShield;
  const isGuytonKlinger = spendingPolicy === 'guyton_klinger';
  const isRiskGuardrails = spendingPolicy === 'risk_based_guardrails' && Boolean(fastRbg);

  const startSpendable =
    (baseRows[0].endSpendable || 0) /
    Math.max(0.5, 1 + (baseRows[0].mix.equity * M.equity.nominalMean + baseRows[0].mix.bond * M.bond.nominalMean + baseRows[0].mix.cash * M.cash.nominalMean)) +
    Math.max(0, baseRows[0].wdPreTax + baseRows[0].wdBrokerage + baseRows[0].wdCash + baseRows[0].wdRoth - baseRows[0].surplusReinvested);

  const initialPortfolio = Math.max(
    1,
    (Number(plan.accounts.preTax) || 0) +
      (Number(plan.accounts.roth) || 0) +
      (Number(plan.accounts.brokerage) || 0) +
      (Number(plan.accounts.cash) || 0) +
      (Number(plan.accounts.hsa) || 0) +
      (plan.accounts.customBuckets || []).reduce((s, b) => s + (b.spendable === false ? 0 : Number(b.balance) || 0), 0)
  );

  // Per-year real net cash flows from the un-guardrailed deterministic engine (positive = net deposit, negative = net withdrawal)
  const yearlyNetFlowsReal = flowSourceRows.map((r) => {
    const grossWd = r.wdPreTax + r.wdBrokerage + r.wdCash + r.wdRoth + r.wdHsa;
    const netFlowNom = r.surplusReinvested - grossWd;
    const livingReal = ((r.essentialSpending || 0) + (r.discretionarySpending || 0)) / r.inflFactor;
    const essentialReal = (r.essentialSpending || 0) / r.inflFactor;
    const effTax = Math.min(0.38, Math.max(0.05, r.effectiveRate || 0.14));
    return {
      age: r.age,
      year: r.year,
      isRetired: r.isRetired,
      netFlowReal: netFlowNom / r.inflFactor,
      livingReal,
      essentialReal,
      taxGrossUp: 1 / Math.max(0.6, 1 - effTax),
      discShare: r.discretionarySpending / Math.max(1, r.essentialSpending + r.discretionarySpending),
      mix: r.mix,
      baseInflFactor: r.inflFactor,
    };
  });

  // Matrix [yearIndex][trialIndex] storing real portfolio values (Today's $)
  const yearlyValuesReal = Array.from({ length: nYears }, () => new Float64Array(trials));
  let successes = 0;

  for (let t = 0; t < trials; t++) {
    let bal = initialPortfolio;
    let cumInfl = 1.0;
    let survived = true;
    let gkMult = 1.0;
    let rbgMult = 1.0;

    for (let y = 0; y < nYears; y++) {
      const f = yearlyNetFlowsReal[y];
      const z1 = randNormal(rng);
      const z2 = randNormal(rng);
      const z3 = randNormal(rng);

      const eZ = z1;
      const bZ = c12 * z1 + l22 * z2;
      const iZ = c13 * z1 + l32 * z2 + l33 * z3;

      let eqRet = Math.max(-0.55, M.equity.nominalMean + returnShift + M.equity.stdDev * eZ);
      let bondRet = Math.max(-0.25, M.bond.nominalMean + returnShift * 0.4 + M.bond.stdDev * bZ);
      const cashRet = Math.max(0.0, M.cash.nominalMean + M.cash.stdDev * (bZ * 0.5 + iZ * 0.5));
      const cpi = Math.max(-0.03, Math.min(0.14, inflBase + M.inflation.stdDev * iZ));

      const pRetAge = Number(plan.household?.primary?.retireAge) || 62;
      const crashPct = Number(plan.strategy?.crashPctAtRetirement) || 0;
      const crashAge = Number(plan.strategy?.crashAge) || pRetAge;
      if (crashPct > 0 && f.age === crashAge) {
        eqRet = -Math.min(0.65, crashPct / 100);
        bondRet = Math.min(bondRet, 0.01);
      } else if (plan.strategy?.crashOverride && f.age >= pRetAge) {
        const crashObj = HISTORICAL_CRASHES.find((c) => c.id === plan.strategy.crashOverride);
        const cIdx = f.age - pRetAge;
        if (crashObj && cIdx >= 0 && cIdx < crashObj.series.length) {
          eqRet = crashObj.series[cIdx].eq + returnShift;
          bondRet = crashObj.series[cIdx].bond + returnShift * 0.4;
        }
      }

      if (y > 0) cumInfl *= 1 + cpi;

      // Apply flow in nominal dollars of this trial's inflation path
      let flowNom = f.netFlowReal * cumInfl;
      if (isGuytonKlinger && f.isRetired && flowNom < 0 && bal > 0) {
        const wdRate = -flowNom / bal;
        if (wdRate > 0.055) gkMult = Math.max(0.78, gkMult * 0.9);
        else if (wdRate < 0.032) gkMult = Math.min(1.15, gkMult * 1.08);
        flowNom *= 1 - f.discShare * (1 - gkMult);
      } else if (isRiskGuardrails && f.isRetired && bal > 0) {
        const trig = fastRbg.table[y];
        if (trig && trig.wTarget > 10000) {
          const balReal = bal / cumInfl;
          const stepCap = (fastRbg.cfg.maxAnnualChangePct || 10) / 100;
          // Compare current wealth against lower/upper thresholds scaled for active spending multiplier
          const scaledLower = trig.wLower * Math.max(0.5, rbgMult);
          const scaledUpper = trig.wUpper * Math.max(0.5, rbgMult);
          if (balReal < scaledLower) {
            const desiredM = Math.max(0.55, rbgMult * (balReal / Math.max(1, trig.wTarget * rbgMult)));
            rbgMult = Math.max(0.55, Math.max(rbgMult * (1 - stepCap), Math.min(rbgMult, desiredM)));
          } else if (balReal > scaledUpper && rbgMult < 1.35) {
            // Prosperity raise: modest bounded step-up (never depleting safety margin)
            const desiredM = Math.min(1.35, rbgMult * (1 + stepCap * 0.6));
            rbgMult = Math.min(1.35, desiredM);
          }
          let adjLiving = f.livingReal * rbgMult;
          if (fastRbg.cfg.floorAtEssential && adjLiving < f.essentialReal) {
            adjLiving = f.essentialReal;
          }
          const deltaReal = adjLiving - f.livingReal;
          const taxAdjDelta = deltaReal >= 0 ? deltaReal * f.taxGrossUp : deltaReal;
          flowNom = (f.netFlowReal - taxAdjDelta) * cumInfl;
        }
      }

      // 3-Bucket shield slightly dampens sequence-of-returns drag during deep equity crashes
      let portRet = f.mix.equity * eqRet + f.mix.bond * bondRet + f.mix.cash * cashRet;
      if (isThreeBucket && f.isRetired && eqRet < -0.10) {
        portRet += 0.014; // cash buffer prevents selling equities at trough
      }

      bal = bal + flowNom;
      if (bal <= 0) {
        bal = 0;
        survived = false;
      } else {
        bal = Math.max(0, bal * (1 + portRet));
      }

      yearlyValuesReal[y][t] = bal / cumInfl;
    }

    if (survived) successes++;
  }

  const bands = yearlyValuesReal.map((arr, y) => {
    const sorted = Array.from(arr).sort((a, b) => a - b);
    const inflFactor = baseRows[y].inflFactor;
    return {
      year: baseRows[y].year,
      age: baseRows[y].age,
      spouseAge: baseRows[y].spouseAge,
      inflFactor,
      p10Real: Math.round(percentile(sorted, 10)),
      p25Real: Math.round(percentile(sorted, 25)),
      p50Real: Math.round(percentile(sorted, 50)),
      p75Real: Math.round(percentile(sorted, 75)),
      p90Real: Math.round(percentile(sorted, 90)),
      baseReal: Math.round(baseRows[y].endSpendable / inflFactor),
      cumTaxPlusIrmaaReal: Math.round(baseRows[y].cumTaxPlusIrmaaReal || 0),
      cumTaxPlusIrmaaNom: Math.round(baseRows[y].cumTaxPlusIrmaaNom || 0),
      annualTaxPlusIrmaaReal: Math.round(baseRows[y].annualTaxPlusIrmaaReal || 0),
      annualTaxPlusIrmaaNom: Math.round(baseRows[y].annualTaxPlusIrmaaNom || 0),
    };
  });

  const lastBand = bands[bands.length - 1];
  return {
    trials,
    successRate: Math.round((successes / trials) * 100),
    medianEndingReal: lastBand.p50Real,
    p10EndingReal: lastBand.p10Real,
    p90EndingReal: lastBand.p90Real,
    bands,
    base: baseProj,
    startSpendable: Math.round(startSpendable),
  };
}

// Replay retirement start year directly into each of the 4 historical crash sequences
export function runHistoricalCrashStressTests(plan, options = {}) {
  const pStartAge = getAgeFromDob(plan.household.primary.dob, BASE_YEAR);
  const retIdx = Math.max(0, (Number(plan.household.primary.retireAge) || 60) - pStartAge);
  const M = MARKET_ASSUMPTIONS;
  const inflBase = Number(plan.expenses.inflationRate) || 0.025;
  const wdCfg = resolveWithdrawalConfig(plan, options);

  // Build RBG context once across all 4 crash sequences for fast execution
  let sharedRbgCtx = options._rbgCtx || null;
  if (wdCfg.spendingPolicy === 'risk_based_guardrails' && !sharedRbgCtx) {
    const fixedPre = runProjection(plan, { ...options, spendingPolicyOverride: 'fixed', _skipGuardrailPrepass: true });
    sharedRbgCtx = buildRiskGuardrailContext(plan, fixedPre.rows, 140);
  }

  return HISTORICAL_CRASHES.map((crash) => {
    // Build full horizon return schedule: normal assumptions before retirement, crash sequence at retirement, then normal
    const schedule = [];
    for (let i = 0; i < 65; i++) {
      const crashOffset = i - retIdx;
      if (crashOffset >= 0 && crashOffset < crash.years.length) {
        schedule.push(crash.years[crashOffset]);
      } else {
        schedule.push({
          eq: M.equity.nominalMean,
          bond: M.bond.nominalMean,
          cash: M.cash.nominalMean,
          cpi: inflBase,
        });
      }
    }

    const proj = runProjection(plan, { ...options, annualReturns: schedule, _rbgCtx: sharedRbgCtx });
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
