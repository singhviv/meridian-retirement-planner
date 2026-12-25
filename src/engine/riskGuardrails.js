import { MARKET_ASSUMPTIONS } from '../data/historicalReturns.js';

// Deterministic Mulberry32 PRNG for flicker-free, reproducible guardrail trigger thresholds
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

export const DEFAULT_RISK_GUARDRAILS = {
  targetSuccess: 80,      // Target remaining-horizon probability of success (%)
  upperSuccess: 95,       // Prosperity guardrail: raise spending back toward target (%)
  lowerSuccess: 60,       // Preservation guardrail: trim spending back toward target (%)
  maxAnnualChangePct: 10, // Smooth annual adjustment cap (%)
  floorAtEssential: true, // Never cut below Essential Living + Healthcare floor
};

export function normalizeRiskGuardrails(raw) {
  const cfg = { ...DEFAULT_RISK_GUARDRAILS, ...(raw || {}) };
  cfg.targetSuccess = Math.min(92, Math.max(65, Math.round(Number(cfg.targetSuccess) || 80)));
  cfg.upperSuccess = Math.min(99, Math.max(cfg.targetSuccess + 5, Math.round(Number(cfg.upperSuccess) || 95)));
  cfg.lowerSuccess = Math.min(cfg.targetSuccess - 5, Math.max(35, Math.round(Number(cfg.lowerSuccess) || 60)));
  cfg.maxAnnualChangePct = Math.min(25, Math.max(3, Math.round(Number(cfg.maxAnnualChangePct) || 10)));
  cfg.floorAtEssential = cfg.floorAtEssential !== false;
  return cfg;
}

// Build a compact, ultra-fast remaining-horizon Monte Carlo context from baseline deterministic rows.
// Incorporates future Social Security, pensions, rental cash flow, mortgage payoffs, healthcare/IRMAA,
// Spending Smile phases, and effective tax drag so early retirees get true total-risk guardrails.
export function buildRiskGuardrailContext(plan, baseRows, trials = 160) {
  const nYears = baseRows.length;
  const M = MARKET_ASSUMPTIONS;
  const inflBase = Number(plan.expenses?.inflationRate) || M.inflation.mean;
  const returnShift = Number(plan.portfolio?.returnShift) || 0;

  // Cholesky factors for correlated [equity, bond, inflation]
  const c12 = M.corrEqBond;
  const c13 = M.corrEqInf;
  const c23 = M.corrBondInf;
  const l22 = Math.sqrt(Math.max(0.01, 1 - c12 * c12));
  const l32 = (c23 - c12 * c13) / l22;
  const l33 = Math.sqrt(Math.max(0.01, 1 - c13 * c13 - l32 * l32));

  // Pre-generate real gross return multipliers [trial * nYears + year]
  const rng = createRng(20260917);
  const realFactors = new Float64Array(trials * nYears);
  for (let t = 0; t < trials; t++) {
    const rowOff = t * nYears;
    for (let y = 0; y < nYears; y++) {
      const mix = baseRows[y].mix || { equity: 0.6, bond: 0.35, cash: 0.05 };
      const z1 = randNormal(rng);
      const z2 = randNormal(rng);
      const z3 = randNormal(rng);
      const eZ = z1;
      const bZ = c12 * z1 + l22 * z2;
      const iZ = c13 * z1 + l32 * z2 + l33 * z3;

      const eqRet = Math.max(-0.55, M.equity.nominalMean + returnShift + M.equity.stdDev * eZ);
      const bondRet = Math.max(-0.25, M.bond.nominalMean + returnShift * 0.4 + M.bond.stdDev * bZ);
      const cashRet = Math.max(0.0, M.cash.nominalMean + M.cash.stdDev * (bZ * 0.5 + iZ * 0.5));
      const cpi = Math.max(-0.03, Math.min(0.14, inflBase + M.inflation.stdDev * iZ));
      const nomPort = mix.equity * eqRet + mix.bond * bondRet + mix.cash * cashRet;
      realFactors[rowOff + y] = Math.max(0.35, (1 + nomPort) / Math.max(0.85, 1 + cpi));
    }
  }

  // Extract per-year real cash-flow components from the full deterministic engine
  // In any year y:
  //   baseLivingReal = essentialReal + discretionaryReal
  //   baselineNetWithdrawalReal = (grossWd - surplusReinvested) / inflFactor
  //   nonLivingOffsetReal = baselineNetWithdrawalReal - baseLivingReal * taxGrossUp
  // So changing living spending by deltaSpendReal shifts net portfolio withdrawal by deltaSpendReal * margTaxGrossUp!
  const years = baseRows.map((r) => {
    const inf = Math.max(1e-6, r.inflFactor || 1);
    const essentialReal = (r.essentialSpending || 0) / inf;
    const discReal = (r.discretionarySpending || 0) / inf;
    const livingReal = essentialReal + discReal;
    const grossWd = (r.wdPreTax || 0) + (r.wdBrokerage || 0) + (r.wdCash || 0) + (r.wdRoth || 0) + (r.wdHsa || 0);
    // Exact pre-return net portfolio flow from the engine (includes contributions, real-estate proceeds, surplus)
    const baseNetWdReal =
      r.spendableNetFlowNom != null ? -r.spendableNetFlowNom / inf : (grossWd - (r.surplusReinvested || 0)) / inf;
    // Marginal federal + state rate on the next dollar withdrawn (falls back to effective rate x1.15)
    const margCombined = Math.min(
      0.5,
      Math.max(0.06, r.combinedMarginalRate != null ? r.combinedMarginalRate : (r.effectiveRate || 0.14) * 1.15)
    );
    const taxGrossUp = 1 / Math.max(0.55, 1 - margCombined);
    const fixedOtherNetWdReal = baseNetWdReal - livingReal; // includes SS, rentals, healthcare, mortgages, base taxes
    return {
      age: r.age,
      spouseAge: r.spouseAge,
      year: r.year,
      inflFactor: inf,
      isRetired: Boolean(r.isRetired),
      startPortfolioReal: (r.startSpendable || r.endSpendable || 0) / inf,
      endPortfolioReal: (r.endSpendable || 0) / inf,
      essentialReal,
      discReal,
      livingReal,
      baseNetWdReal,
      fixedOtherNetWdReal,
      taxGrossUp,
    };
  });

  return { nYears, trials, realFactors, years };
}

// Compute exact remaining-horizon Monte Carlo probability of success (0..100)
// given starting yearIdx, real wealth W, and a multiplier on planned living spending.
export function evaluateRemainingRisk(ctx, yearIdx, wealthReal, spendingMult = 1.0, floorAtEssential = true) {
  const { nYears, trials, realFactors, years } = ctx;
  if (yearIdx >= nYears) return 100;
  if (wealthReal <= 0) {
    // Only survives if all remaining years have non-positive portfolio net withdrawals
    for (let y = yearIdx; y < nYears; y++) {
      if (years[y].baseNetWdReal > 100) return 0;
    }
    return 100;
  }

  let successes = 0;
  for (let t = 0; t < trials; t++) {
    let bal = wealthReal;
    let ok = true;
    const rowOff = t * nYears;
    for (let y = yearIdx; y < nYears; y++) {
      const yr = years[y];
      let targetLiving = yr.livingReal * spendingMult;
      if (floorAtEssential && targetLiving < yr.essentialReal) {
        targetLiving = yr.essentialReal;
      }
      const deltaLiving = targetLiving - yr.livingReal;
      const netWd = yr.baseNetWdReal + deltaLiving * (deltaLiving >= 0 ? yr.taxGrossUp : 1 / yr.taxGrossUp);
      bal -= netWd;
      if (bal < -500) {
        ok = false;
        break;
      }
      bal = Math.max(0, bal) * realFactors[rowOff + y];
    }
    if (ok) successes++;
  }
  return (successes / trials) * 100;
}

// Binary-search the spending multiplier that achieves targetSuccessPct from (yearIdx, wealthReal)
export function solveSpendingMultForTargetRisk(ctx, yearIdx, wealthReal, targetSuccessPct, floorAtEssential = true) {
  const minMult = floorAtEssential ? 0.35 : 0.25;
  const maxMult = 2.6;
  const pLow = evaluateRemainingRisk(ctx, yearIdx, wealthReal, minMult, floorAtEssential);
  if (pLow < targetSuccessPct) return minMult;
  const pHigh = evaluateRemainingRisk(ctx, yearIdx, wealthReal, maxMult, floorAtEssential);
  if (pHigh >= targetSuccessPct) return maxMult;

  let lo = minMult;
  let hi = maxMult;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    const p = evaluateRemainingRisk(ctx, yearIdx, wealthReal, mid, floorAtEssential);
    if (p >= targetSuccessPct) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Binary-search the portfolio balance W at which spendingMult produces targetRiskPct probability of success
export function solvePortfolioForRiskLevel(ctx, yearIdx, spendingMult, targetRiskPct, floorAtEssential = true) {
  const baseW = Math.max(100000, ctx.years[yearIdx]?.startPortfolioReal || 1000000);
  let lo = 0;
  let hi = baseW * 3.5;

  // Expand upper bracket if needed so hi reaches at least targetRiskPct
  for (let k = 0; k < 4; k++) {
    if (evaluateRemainingRisk(ctx, yearIdx, hi, spendingMult, floorAtEssential) >= targetRiskPct) break;
    hi *= 2.0;
  }

  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    const p = evaluateRemainingRisk(ctx, yearIdx, mid, spendingMult, floorAtEssential);
    if (p >= targetRiskPct) hi = mid;
    else lo = mid;
  }
  return Math.round(hi);
}

// Precompute fast per-year (lowerTriggerW, targetW, upperTriggerW) table for 500-trial Monte Carlo stepping
// Allows all 500 Monte Carlo trials to run dynamic Risk-Based Guardrails in <15ms total!
export function buildFastGuardrailLookup(ctx, rawConfig) {
  const cfg = normalizeRiskGuardrails(rawConfig);
  const { nYears, years } = ctx;
  const table = new Array(nYears);

  for (let y = 0; y < nYears; y++) {
    if (!years[y].isRetired) {
      table[y] = null;
      continue;
    }
    // Portfolio required at year y for baseline 1.0x spending to hit Lower, Target, and Upper risk levels
    const wLower = solvePortfolioForRiskLevel(ctx, y, 1.0, cfg.lowerSuccess, cfg.floorAtEssential);
    const wTarget = solvePortfolioForRiskLevel(ctx, y, 1.0, cfg.targetSuccess, cfg.floorAtEssential);
    const wUpper = solvePortfolioForRiskLevel(ctx, y, 1.0, cfg.upperSuccess, cfg.floorAtEssential);
    table[y] = {
      wLower: Math.max(1, wLower),
      wTarget: Math.max(1, wTarget),
      wUpper: Math.max(1, wUpper),
    };
  }
  return { cfg, table };
}

// Live Dollar Guardrail Trigger Analysis (Income Lab–style dashboard output)
export function analyzeRiskBasedGuardrails(plan, baseRows) {
  const cfg = normalizeRiskGuardrails(plan.strategy?.riskGuardrails);
  if (!baseRows || !baseRows.length) {
    return null;
  }
  const ctx = buildRiskGuardrailContext(plan, baseRows, 180);
  const firstRetIdx = Math.max(0, baseRows.findIndex((r) => r.isRetired));
  const yr = ctx.years[firstRetIdx];
  const anchorWealth = Math.max(1, yr.startPortfolioReal);
  const plannedLivingReal = Math.max(1, yr.livingReal);
  const essentialFloorReal = yr.essentialReal;

  const currentSuccessPct = Math.round(
    evaluateRemainingRisk(ctx, firstRetIdx, anchorWealth, 1.0, cfg.floorAtEssential)
  );

  // Safe spending at Target Success Rate (e.g., 80%)
  const targetMult = solveSpendingMultForTargetRisk(ctx, firstRetIdx, anchorWealth, cfg.targetSuccess, cfg.floorAtEssential);
  const targetSafeSpendReal = Math.round(
    Math.max(cfg.floorAtEssential ? essentialFloorReal : 0, plannedLivingReal * targetMult)
  );

  let statusZone = 'on_track';
  let statusLabel = 'Inside Comfort Band';
  if (currentSuccessPct >= cfg.upperSuccess) {
    statusZone = 'prosperity';
    statusLabel = 'Above Upper Guardrail — Safe to Raise Spending';
  } else if (currentSuccessPct <= cfg.lowerSuccess) {
    statusZone = 'preservation';
    statusLabel = 'Below Lower Guardrail — Trim Recommended';
  }

  // Anchor Upper/Lower dollar portfolio triggers to planned spending when inside the band,
  // or to Target-Risk Safe Spending when already over/under-funded so Lower < Current < Upper always holds.
  const triggerAnchorMult = statusZone === 'on_track' ? 1.0 : targetMult;
  const triggerAnchorSpendReal = Math.round(
    Math.max(cfg.floorAtEssential ? essentialFloorReal : 0, plannedLivingReal * triggerAnchorMult)
  );

  // Upper Prosperity Guardrail: portfolio balance where operating spending hits upperSuccess (e.g., 95%)
  const upperPortfolioReal = solvePortfolioForRiskLevel(ctx, firstRetIdx, triggerAnchorMult, cfg.upperSuccess, cfg.floorAtEssential);
  const upperMult = solveSpendingMultForTargetRisk(ctx, firstRetIdx, upperPortfolioReal, cfg.targetSuccess, cfg.floorAtEssential);
  const upperRaisedSpendReal = Math.round(
    Math.max(triggerAnchorSpendReal * 1.04, plannedLivingReal * Math.min(2.6, upperMult))
  );

  // Lower Preservation Guardrail: portfolio balance where operating spending hits lowerSuccess (e.g., 60%)
  const lowerPortfolioReal = solvePortfolioForRiskLevel(ctx, firstRetIdx, triggerAnchorMult, cfg.lowerSuccess, cfg.floorAtEssential);
  const lowerMult = solveSpendingMultForTargetRisk(ctx, firstRetIdx, lowerPortfolioReal, cfg.targetSuccess, cfg.floorAtEssential);
  const lowerRawTrim = Math.min(triggerAnchorSpendReal * 0.95, plannedLivingReal * lowerMult);
  const lowerTrimmedSpendReal = Math.round(
    cfg.floorAtEssential ? Math.max(essentialFloorReal, lowerRawTrim) : Math.max(1000, lowerRawTrim)
  );

  const upperDeltaPct = anchorWealth > 0 ? Math.round(((upperPortfolioReal - anchorWealth) / anchorWealth) * 100) : 0;
  const lowerDeltaPct = anchorWealth > 0 ? Math.round(((lowerPortfolioReal - anchorWealth) / anchorWealth) * 100) : 0;

  // Build milestone schedule across retirement (every 5 years) showing how SS & shorter horizon lower the risk floor
  const schedule = [];
  for (let y = firstRetIdx; y < ctx.nYears; y += 5) {
    const r = ctx.years[y];
    if (!r.isRetired) continue;
    const wLow = solvePortfolioForRiskLevel(ctx, y, 1.0, cfg.lowerSuccess, cfg.floorAtEssential);
    const wUp = solvePortfolioForRiskLevel(ctx, y, 1.0, cfg.upperSuccess, cfg.floorAtEssential);
    const ssReal = Math.round((baseRows[y].ssGross || 0) / r.inflFactor);
    schedule.push({
      age: r.age,
      spouseAge: r.spouseAge,
      year: r.year,
      projectedPortfolioReal: Math.round(r.startPortfolioReal),
      plannedLivingReal: Math.round(r.livingReal),
      ssIncomeReal: ssReal,
      lowerPortfolioReal: wLow,
      upperPortfolioReal: wUp,
    });
  }

  return {
    config: cfg,
    anchorAge: yr.age,
    anchorSpouseAge: yr.spouseAge,
    anchorYear: yr.year,
    anchorPortfolioReal: Math.round(anchorWealth),
    plannedAnnualSpendReal: Math.round(plannedLivingReal),
    plannedMonthlySpendReal: Math.round(plannedLivingReal / 12),
    triggerAnchorSpendReal,
    triggerAnchorMonthlyReal: Math.round(triggerAnchorSpendReal / 12),
    triggersAnchoredToTarget: statusZone !== 'on_track',
    essentialFloorReal: Math.round(essentialFloorReal),
    currentSuccessPct,
    statusZone,
    statusLabel,
    targetSafeSpendReal,
    targetSafeMonthlyReal: Math.round(targetSafeSpendReal / 12),
    spendGapReal: targetSafeSpendReal - Math.round(plannedLivingReal),
    upperPortfolioReal,
    upperDeltaPct,
    upperRaisedSpendReal,
    upperRaisedMonthlyReal: Math.round(upperRaisedSpendReal / 12),
    upperRaiseDeltaMonthly: Math.round((upperRaisedSpendReal - triggerAnchorSpendReal) / 12),
    lowerPortfolioReal,
    lowerDeltaPct,
    lowerTrimmedSpendReal,
    lowerTrimmedMonthlyReal: Math.round(lowerTrimmedSpendReal / 12),
    lowerTrimDeltaMonthly: Math.round((lowerTrimmedSpendReal - triggerAnchorSpendReal) / 12),
    schedule,
  };
}
