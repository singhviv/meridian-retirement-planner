import {
  BASE_YEAR,
  PRIMARY_HOME_CG_EXCLUSION,
  getTaxTable,
  getTaxTableYear,
  getLatestTaxYear,
  getMedicareBaseAnnual,
  getAgeFromDob,
  getRmdDivisor,
  getRmdStartAge,
  reaches595InYear,
  resolvePlanStartYear,
} from '../data/taxTables2026.js';
import { getStateInfo, getStateScheduleBaseYear, calcStateEstateTax } from '../data/stateData.js';
import { MARKET_ASSUMPTIONS, HISTORICAL_CRASHES } from '../data/historicalReturns.js';
import { getEffectiveAccounts, getOperatingExpenseTotal, resolveWithdrawalConfig } from '../data/defaults.js';
import { getAnnualSsBenefit, getSpousalAdjustmentFactor } from './socialSecurity.js';
import {
  computeAnnualTaxes,
  computeRothHeadroom,
  calcIrmaa,
  calcAcaAnnualCost,
  getBracketCeiling,
} from './taxEngine.js';
import {
  buildRiskGuardrailContext,
  evaluateRemainingRisk,
  solveSpendingMultForTargetRisk,
  normalizeRiskGuardrails,
} from './riskGuardrails.js';

// Spending Smile multiplier (Go-Go -> Slow-Go -> No-Go discretionary curve)
export function getSpendingSmileMultiplier(ageOrYears, curve, expensesConfig = null) {
  if (curve === 'flat') return 1.0;
  if (expensesConfig) {
    const pAge = Number(ageOrYears) || 65;
    const goGo = Math.max(0.4, Math.min(1.6, (Number(expensesConfig.goGoPct) || 105) / 100));
    const slowGo = Math.max(0.4, Math.min(1.6, (Number(expensesConfig.slowGoPct) || 88) / 100));
    const noGo = Math.max(0.4, Math.min(1.6, (Number(expensesConfig.noGoPct) || 78) / 100));
    if (pAge <= 74) return goGo;
    if (pAge <= 84) return slowGo;
    return noGo;
  }
  const yearsInRetirement = Number(ageOrYears) || 0;
  if (yearsInRetirement <= 0) return 1.0;
  if (yearsInRetirement <= 8) return 1.05; // Go-Go early retirement travel
  if (yearsInRetirement <= 18) {
    const t = (yearsInRetirement - 8) / 10;
    return 1.05 - t * 0.17; // smoothly taper to 0.88x
  }
  return 0.78; // No-Go base discretionary (healthcare grows separately)
}

// Manish's age-stepped Bucket-1 (Bonds + Cash) Safe / Caution / Danger thresholds:
// Pre-65: Safe <= 35%, Caution 35-40%, Danger > 40%. From 65->70 steps +1%/yr up to 40% / 45%.
export function getBucket1ZoneThresholds(age) {
  const a = Number(age) || 60;
  const step = a >= 65 ? Math.min(5, a - 65) : 0;
  const safeMax = 35 + step;
  const cautionMax = 40 + step;
  return {
    safeMax,
    cautionMax,
    zoneForPct: (pct) => (pct <= safeMax ? 'safe' : pct <= cautionMax ? 'caution' : 'danger'),
  };
}

// Compute Equity/Bond/Cash mix for a given year including 5-Yr Pre-Retire Glide, Bond Tent, Reverse Glide Path & Maintain-Until-Age
export function getPortfolioMixForAge(plan, primaryAge, ctx = {}) {
  const pf = plan.portfolio;
  const retireAge = Number(plan.household.primary.retireAge) || 60;
  const maintainUntil = Number(pf.maintainUntilAge) || 80;
  const ssClaimAge = Number(plan.household.primary?.ssClaimAge) || 67;
  const spouseSsAge = plan.household.includeSpouse ? Number(plan.household.spouse?.ssClaimAge) || 67 : ssClaimAge;
  const ageGap = plan.household.includeSpouse
    ? (Number(plan.household.spouse?.dob?.slice(0, 4) || 1979) - Number(plan.household.primary?.dob?.slice(0, 4) || 1977))
    : 0;
  const ssStartOnPrimary = Math.min(ssClaimAge, spouseSsAge + ageGap);

  let eq = Number(pf.currentEquityPct) || 70;
  let bond = Number(pf.currentBondPct) || 25;
  let cash = Number(pf.currentCashPct) || 5;

  const tEq = Number(pf.targetEquityPct) || 60;
  const tBond = Number(pf.targetBondPct) || 35;
  const tCash = Number(pf.targetCashPct) || 5;

  if (pf.preRetireGlide5Yr && primaryAge >= retireAge - 5 && primaryAge < retireAge) {
    const t = Math.max(0, Math.min(1, (primaryAge - (retireAge - 5)) / 5));
    eq = eq + (tEq - eq) * t;
    bond = bond + (tBond - bond) * t;
    cash = cash + (tCash - cash) * t;
  }

  if (primaryAge >= retireAge) {
    eq = tEq;
    bond = tBond;
    cash = tCash;
  }

  // Optional Reverse Glide Path: once guaranteed income floor (SS + Pension) meets threshold, shift equities higher
  let reverseGlideActive = false;
  if (pf.reverseGlideOnFloor && primaryAge >= ssStartOnPrimary) {
    const floorThresh = Number(pf.reverseGlideFloorPct ?? 60);
    const floorMet = ctx.guaranteedFloorPct != null ? ctx.guaranteedFloorPct >= floorThresh : true;
    if (floorMet) {
      const revEq = Math.max(eq, Math.min(90, Number(pf.reverseGlideEquityPct) || 75));
      const bump = revEq - eq;
      if (bump > 0) {
        const bondTake = Math.min(bond, bump);
        eq += bondTake;
        bond -= bondTake;
        reverseGlideActive = true;
      }
    }
  }

  if (primaryAge > maintainUntil && !reverseGlideActive) {
    const postEq = Number(pf.postTargetEquityPct) || 45;
    const diff = eq - postEq;
    eq = postEq;
    bond = Math.max(0, bond + diff);
  }

  // 5-Year Bond Tent around retirement (tapers smoothly +/- tentYears around retireAge)
  if (pf.useBondTent) {
    const span = Math.max(2, Number(pf.bondTentYears) || 5);
    const dist = Math.abs(primaryAge - retireAge);
    if (dist <= span) {
      const weight = 1 - dist / (span + 1);
      const extraBond = (Number(pf.bondTentExtraBondsPct) || 15) * weight;
      const shift = Math.min(eq - 20, extraBond);
      if (shift > 0) {
        eq -= shift;
        bond += shift;
      }
    }
  }

  const sum = Math.max(1, eq + bond + cash);
  return {
    equity: eq / sum,
    bond: bond / sum,
    cash: cash / sum,
    reverseGlideActive,
  };
}

// Annual variance of a portfolio mix under the capital-market assumptions (used for the median-path drag)
export function getPortfolioVariance(mix) {
  const M = MARKET_ASSUMPTIONS;
  const se = M.equity.stdDev;
  const sb = M.bond.stdDev;
  const sc = M.cash.stdDev;
  const e = mix.equity || 0;
  const b = mix.bond || 0;
  const c = mix.cash || 0;
  return (e * se) ** 2 + (b * sb) ** 2 + (c * sc) ** 2 + 2 * e * b * se * sb * (M.corrEqBond || 0);
}

// Median (geometric) annual return of a mix: arithmetic mean - 1/2 variance
export function getMedianPathReturn(mix, returnShift = 0) {
  const M = MARKET_ASSUMPTIONS;
  const arith =
    mix.equity * (M.equity.nominalMean + returnShift) +
    mix.bond * (M.bond.nominalMean + returnShift * 0.4) +
    mix.cash * M.cash.nominalMean;
  return arith - 0.5 * getPortfolioVariance(mix);
}

// Split balances into two owners' ledgers (Primary/Spouse) for 59½, RMD, QCD and rollover rules
function splitByOwner(owner, amount, jointPrimaryShare, hasSpouse) {
  const amt = Math.max(0, Number(amount) || 0);
  if (!hasSpouse) return [amt, 0];
  if (owner === 'Spouse') return [0, amt];
  if (owner === 'Primary' || String(owner || '').startsWith('Dep:')) return [amt, 0];
  return [amt * jointPrimaryShare, amt * (1 - jointPrimaryShare)];
}

// Unified deterministic annual retirement cash-flow, tax, RMD, Roth, and net-worth projection
// Optional overrides:
//   annualReturns: [{ eq, bond, cash, cpi, isAssumption? }] (Monte Carlo trials & historical crash replays)
//   rothPolicyOverride, rothTaxSourceOverride, withdrawalOverride, ltcShockOverride, widowAgeOverride,
//   longevityOverride: { primary, spouse }
export function runProjection(plan, options = {}) {
  const hh = plan.household;
  const p = hh.primary;
  const s = hh.spouse;
  const hasSpouse = !!hh.includeSpouse;
  const pf = plan.portfolio || {};
  const startYear = resolvePlanStartYear(plan);

  const pStartAge = getAgeFromDob(p.dob, startYear);
  const sStartAge = hasSpouse ? getAgeFromDob(s.dob, startYear) : pStartAge;
  const pRetAge = Number(p.retireAge) || 60;
  const sRetAge = hasSpouse ? Number(s.retireAge) || 58 : pRetAge;
  const extraLon = Math.max(-10, Math.min(20, Number(options.longevityExtraYears) || 0));
  const pLon = Math.max(pStartAge + 1, (Number(options.longevityOverride?.primary) || Number(p.longevityAge) || 92) + extraLon);
  const sLon = hasSpouse
    ? Math.max(sStartAge + 1, (Number(options.longevityOverride?.spouse) || Number(s.longevityAge) || 95) + extraLon)
    : pLon;
  const pPlanLon = Math.max(pStartAge + 5, (Number(p.longevityAge) || 92) + Math.max(0, extraLon));
  const sPlanLon = hasSpouse ? Math.max(sStartAge + 5, (Number(s.longevityAge) || 95) + Math.max(0, extraLon)) : pPlanLon;

  const pRmdStart = getRmdStartAge(p.dob);
  const sRmdStart = hasSpouse ? getRmdStartAge(s.dob) : 75;

  // With sampled longevity the horizon covers whichever is longer: the planned ages or the sampled lifetimes
  const horizonYears = options.longevityOverride
    ? Math.max(pPlanLon - pStartAge, pLon - pStartAge, hasSpouse ? Math.max(sPlanLon - sStartAge, sLon - sStartAge) : 0) + 1
    : Math.max(pLon - pStartAge, hasSpouse ? sLon - sStartAge : 0) + 1;
  const inflBase = Number(plan.expenses.inflationRate) || 0.025;
  const inflationShift = Number(options.inflationShift) || 0;
  const healthInflBase = Number(plan.expenses.healthcareInflation) || 0.052;
  const propTaxInflBase =
    plan.expenses.propertyTaxInflation != null && Number.isFinite(Number(plan.expenses.propertyTaxInflation))
      ? Number(plan.expenses.propertyTaxInflation)
      : null;
  const returnShift = Number(pf.returnShift) || 0;
  const assetReturnShift = Number(options.assetReturnShift) || 0;
  const useMedianPath = (pf.projectionBasis || 'median') !== 'average';
  const taxEfficientLocation = pf.assetLocation === 'tax_efficient';
  const divYield = Math.max(0, Number(pf.dividendYield ?? 1.6)) / 100;
  const bondYield = Math.max(0, Number(pf.bondYield ?? 4.0)) / 100;

  const rothPolicy = options.rothPolicyOverride ?? plan.strategy.rothPolicy ?? 'none';
  const rothTaxSource = options.rothTaxSourceOverride ?? plan.strategy.rothTaxSource ?? 'brokerage';
  const wdCfg = resolveWithdrawalConfig(plan, options);
  const { drawdownOrder, threeBucketShield, spendingPolicy } = wdCfg;
  const rbgCfg = normalizeRiskGuardrails(wdCfg.riskGuardrails);
  const simulateLtcShock = options.ltcShockOverride ?? !!plan.strategy.simulateLtcShock;
  const widowAtPrimaryAge = options.widowAgeOverride ?? null;
  const widowWho = options.widowWhoOverride || 'spouse';
  const ssHaircutPct = options.ssCutOverridePct != null
    ? Math.max(0, Math.min(80, Number(options.ssCutOverridePct) || 0)) / 100
    : Math.max(0, Math.min(50, Number(plan.strategy.ssHaircutPct) || 0)) / 100;
  const ssHaircutYear = options.ssCutOverridePct != null
    ? (options.ssCutStartYear != null ? Number(options.ssCutStartYear) : startYear)
    : (Number(plan.strategy.ssHaircutYear) || 2034);
  const taxMult = 1 + Math.max(-0.5, Math.min(2, Number(options.taxIncreasePct) || 0)) / 100;
  const healthMult = 1 + Math.max(-0.5, Math.min(2, Number(options.healthcareIncreasePct) || 0)) / 100;
  const stressCrashPct = Math.max(0, Math.min(65, Number(options.crashShockPct) || 0));
  const stressCrashTiming = options.crashShockTiming === 'retirement' ? 'retirement' : 'immediate';
  const acaBenchmark40 = Number(plan.strategy.acaBenchmark40Monthly) || undefined;
  // Tax-law scenario: 'current' = OBBBA brackets made permanent; 'higher_rates' = +3 pts on every bracket above 10% from 2030
  const taxLawScenario = options.taxLawScenarioOverride ?? plan.strategy.taxLawScenario ?? 'current';
  const taxLawBump = (yr) => (taxLawScenario === 'higher_rates' && yr >= 2030 ? 0.03 : 0);
  const ltcgHarvest = !!plan.strategy.ltcgHarvest;
  let totalHarvestedReal = 0;

  // Build remaining-horizon Risk-Based Guardrails context from fixed-spending baseline when enabled
  let rbgCtx = options._rbgCtx || null;
  if (spendingPolicy === 'risk_based_guardrails' && !rbgCtx && !options._skipGuardrailPrepass) {
    const fixedPrepass = runProjection(plan, {
      ...options,
      spendingPolicyOverride: 'fixed',
      annualReturns: undefined,
      longevityOverride: undefined,
      _skipGuardrailPrepass: true,
    });
    rbgCtx = buildRiskGuardrailContext(plan, fixedPrepass.rows, 140);
  }

  const effAcc = getEffectiveAccounts(plan);
  const jointShare = Math.max(0, Math.min(1, (Number(plan.accounts?.jointSplitPrimaryPct ?? 50) || 0) / 100));
  const rothBasisPct = Math.max(0, Math.min(100, Number(plan.accounts?.rothBasisPct ?? 40))) / 100;

  // Per-owner ledgers: pre-tax (IRA/401k) & Roth with contribution basis + 5-year conversion ledger
  const owners = {
    P: { key: 'P', pre: 0, roth: 0, rothContrib: 0, conv: [] },
    S: { key: 'S', pre: 0, roth: 0, rothContrib: 0, conv: [] },
  };
  {
    const o = plan.accounts?.owners || {};
    const [pp, sp] = splitByOwner(o.preTax || 'Primary', Number(plan.accounts?.preTax) || 0, jointShare, hasSpouse);
    const [pr, sr] = splitByOwner(o.roth || 'Joint', Number(plan.accounts?.roth) || 0, jointShare, hasSpouse);
    owners.P.pre += pp;
    owners.S.pre += sp;
    owners.P.roth += pr;
    owners.S.roth += sr;
    for (const cb of plan.accounts?.customBuckets || []) {
      if (cb.spendable === false) continue;
      const bal = Math.max(0, Number(cb.balance) || 0);
      if (cb.taxType === 'preTax') {
        const [a, b] = splitByOwner(cb.owner || 'Joint', bal, jointShare, hasSpouse);
        owners.P.pre += a;
        owners.S.pre += b;
      } else if (cb.taxType === 'roth') {
        const [a, b] = splitByOwner(cb.owner || 'Joint', bal, jointShare, hasSpouse);
        owners.P.roth += a;
        owners.S.roth += b;
      }
    }
    owners.P.rothContrib = owners.P.roth * rothBasisPct;
    owners.S.rothContrib = owners.S.roth * rothBasisPct;
  }
  const preTotal = () => owners.P.pre + owners.S.pre;
  const rothTotal = () => owners.P.roth + owners.S.roth;

  let brokerage = effAcc.brokerage;
  let brokerageBasis = effAcc.brokerageBasis;
  let cash = effAcc.cash;
  let hsa = effAcc.hsa;
  let earmarked = effAcc.earmarked;

  // Real estate state
  const primHome = plan.realEstate.primary;
  let primVal = Number(primHome.marketValue) || 0;
  let primMort = Number(primHome.mortgageBalance) || 0;
  let primSold = false;
  const primPayoffYear = Number(primHome.mortgagePayoffYear) || 0;
  const primMortRate = (Number(primHome.mortgageRate) || 4) / 100;
  const primMortPI = Number(primHome.expenseBreakdown?.mortgagePI) || 0;

  const rentalsState = (plan.realEstate.rentals || []).map((r) => ({
    ...r,
    curVal: Number(r.marketValue) || 0,
    curMort: Number(r.mortgageBalance) || 0,
    sold: false,
  }));

  // Track historical MAGI for 2-year Medicare IRMAA lookback
  const magiHistory = [];
  const rows = [];
  const inflHist = [];
  const healthHist = [];

  let inflFactor = 1.0;
  let healthInflFactor = 1.0;
  let propTaxInflFactor = 1.0;
  let cumTaxesReal = 0;
  let cumIrmaaReal = 0;
  let cumTaxesNom = 0;
  let cumIrmaaNom = 0;
  let cumFedReal = 0;
  let cumStateReal = 0;
  let cumFedNom = 0;
  let cumStateNom = 0;
  let cumPenaltyReal = 0;
  let cumAcaPremiumReal = 0;
  let irmaaYears = 0;
  let totalRothConvertedReal = 0;
  let shortfallYears = 0;
  let totalShortfallReal = 0;
  let depletedAge = null;
  let depletedSpouseAge = null;
  let spouseDeathYear = null;
  let primaryDeathYear = null;
  let prevPAlive = true;
  let prevSAlive = hasSpouse;

  // Dynamic spending guardrail trackers (Guyton-Klinger & Risk-Based Guardrails)
  let gkInitialRate = null;
  let gkSpendingMult = 1.0;
  let rbgSpendMult = 1.0;

  // Manish blog feature trackers (SS COLA, Bucket-1 Shortfall Guardrails, HSA Shoebox, HELOC ACA Bridge)
  const wdRes = resolveWithdrawalConfig(plan, options);
  const rebalanceMode = wdRes.rebalanceMode || 'fixed_mix';
  const helocAcaBridge = Boolean(wdRes.helocAcaBridge);
  const helocRate = Math.max(0, Number(plan.strategy?.helocRate) || 0.075);
  const shortfallLowerYrs = Math.max(2, Number(plan.portfolio?.shortfallLowerYrs) || 5);
  const shortfallUpperYrs = Math.max(shortfallLowerYrs + 1, Number(plan.portfolio?.shortfallUpperYrs) || 8);
  const shortfallRefillYrs = Math.max(shortfallLowerYrs, Math.min(shortfallUpperYrs, Number(plan.portfolio?.shortfallRefillYrs) || 7));
  const shortfallTrimYrs = Math.max(shortfallLowerYrs, Math.min(shortfallUpperYrs, Number(plan.portfolio?.shortfallTrimYrs) || 6));
  const ssColaMode = plan.strategy?.ssColaMode || 'cpi';
  const ssColaRate = Number(plan.strategy?.ssColaRate);
  let pSsColaFactor = 1.0;
  let sSsColaFactor = 1.0;
  let hsaShoebox = Math.max(0, Number(plan.accounts?.hsaShoeboxReceipts) || 0);
  let cumHsaShoeboxReal = 0;
  let helocBalance = 0;
  let helocTotalBorrowedReal = 0;
  let helocTotalInterestReal = 0;
  let bucket1Dollars = null;

  // Pre-compute Social Security annual real base benefits
  const pSsOwnReal = getAnnualSsBenefit(p.ssFraMonthly, p.ssClaimAge);
  const sSsOwnReal = hasSpouse ? getAnnualSsBenefit(s.ssFraMonthly, s.ssClaimAge) : 0;
  const pSpousalBoostReal = hasSpouse
    ? Math.max(0, s.ssFraMonthly * 0.5 - p.ssFraMonthly) * 12 * getSpousalAdjustmentFactor(p.ssClaimAge)
    : 0;
  const sSpousalBoostReal = hasSpouse
    ? Math.max(0, p.ssFraMonthly * 0.5 - s.ssFraMonthly) * 12 * getSpousalAdjustmentFactor(s.ssClaimAge)
    : 0;

  // Index factor that converts a table published for `tableYear` into the current row's dollars
  const idxFor = (hist, base, tableYear, curFactor, i) => {
    const off = tableYear - startYear;
    if (off >= 0 && off <= i) return curFactor / hist[off];
    if (off < 0) return curFactor * Math.pow(1 + base, -off);
    return curFactor;
  };

  for (let i = 0; i < horizonYears; i++) {
    const year = startYear + i;
    const pAge = pStartAge + i;
    const sAge = sStartAge + i;
    const pAlive = pAge <= pLon && (widowAtPrimaryAge === null || widowWho !== 'primary' || pAge < widowAtPrimaryAge);
    const sAlive = hasSpouse && sAge <= sLon && (widowAtPrimaryAge === null || widowWho !== 'spouse' || pAge < widowAtPrimaryAge);
    if (!pAlive && !sAlive) break;

    const customRet = options.annualReturns?.[i];
    // Deterministic historical-crash replay also replays that era's inflation (stagflation hurts via CPI, not just returns)
    let crashYr = null;
    if (!customRet && plan.strategy.crashOverride && !(Number(plan.strategy.crashPctAtRetirement) > 0)) {
      const crashObj = HISTORICAL_CRASHES.find((c) => c.id === plan.strategy.crashOverride);
      const cIdx = pAge - pRetAge;
      if (crashObj && cIdx >= 0 && cIdx < (crashObj.years || []).length) crashYr = crashObj.years[cIdx];
    }
    const yrCpi = Math.max(
      -0.02,
      (customRet ? customRet.cpi : crashYr && crashYr.cpi != null ? crashYr.cpi : inflBase) + inflationShift
    );
    if (i > 0) {
      inflFactor *= 1 + yrCpi;
      healthInflFactor *= 1 + (yrCpi + Math.max(0, healthInflBase - inflBase));
      propTaxInflFactor *= 1 + (propTaxInflBase != null ? Math.max(-0.02, propTaxInflBase + inflationShift) : yrCpi);
      const cRate = Number.isFinite(ssColaRate) ? ssColaRate : yrCpi;
      pSsColaFactor *= 1 + (ssColaMode === 'custom' && pAge > p.ssClaimAge ? cRate : yrCpi);
      sSsColaFactor *= 1 + (ssColaMode === 'custom' && sAge > s.ssClaimAge ? cRate : yrCpi);
    }
    inflHist.push(inflFactor);
    healthHist.push(healthInflFactor);

    const taxYear = getTaxTableYear(year);
    const taxIdx = idxFor(inflHist, inflBase, taxYear, inflFactor, i);
    const healthIdx = idxFor(healthHist, healthInflBase, taxYear, healthInflFactor, i);
    const fplAnchor = getTaxTable(taxYear).acaFplYear + 1;
    const fplIdx = idxFor(inflHist, inflBase, Math.min(fplAnchor, getLatestTaxYear()), inflFactor, i);
    const tbl = getTaxTable(taxYear);

    // Spousal rollover at first death: survivor treats the decedent's IRA/Roth as their own
    if (prevSAlive && !sAlive && hasSpouse) {
      spouseDeathYear = year - 1;
      owners.P.pre += owners.S.pre;
      owners.P.roth += owners.S.roth;
      owners.P.rothContrib += owners.S.rothContrib;
      owners.P.conv.push(...owners.S.conv);
      owners.S.pre = 0;
      owners.S.roth = 0;
      owners.S.rothContrib = 0;
      owners.S.conv = [];
    }
    if (prevPAlive && !pAlive) {
      primaryDeathYear = year - 1;
      owners.S.pre += owners.P.pre;
      owners.S.roth += owners.P.roth;
      owners.S.rothContrib += owners.P.rothContrib;
      owners.S.conv.push(...owners.P.conv);
      owners.P.pre = 0;
      owners.P.roth = 0;
      owners.P.rothContrib = 0;
      owners.P.conv = [];
    }
    prevPAlive = pAlive;
    prevSAlive = sAlive;

    // Qualifying Surviving Spouse: MFJ brackets for 2 years after death when a dependent child remains
    let activeDependentsCount = 0;
    for (const dep of hh.dependents || []) {
      const depAge = (Number(dep.age) || 0) + i;
      if (depAge < (Number(dep.supportUntilAge) || 22)) activeDependentsCount++;
    }
    const deathYear = spouseDeathYear ?? primaryDeathYear;
    const qss = hh.filingStatus === 'mfj' && deathYear != null && year - deathYear <= 2 && activeDependentsCount > 0;
    const filingStatus = (pAlive && sAlive && hh.filingStatus === 'mfj') || qss ? 'mfj' : 'single';
    const isRetired = (!pAlive || pAge >= pRetAge) && (!sAlive || sAge >= sRetAge);
    const yearsInRet = Math.max(0, pAge - pRetAge);
    const activeState = isRetired ? (hh.retirementState || hh.state) : hh.state;
    const stInfo = getStateInfo(activeState, taxYear);
    const stateIdx = idxFor(inflHist, inflBase, getStateScheduleBaseYear(taxYear, activeState), inflFactor, i);

    // Owner meta for 59½ / Rule of 55 / 72(t)
    const ownerMeta = {
      P: { alive: pAlive, age: pAge, dob: p.dob, retAge: pRetAge, person: p },
      S: { alive: sAlive, age: sAge, dob: s.dob, retAge: sRetAge, person: s },
    };
    const is595 = (k) => reaches595InYear(ownerMeta[k].age, ownerMeta[k].dob);
    const ruleOf55 = (k) => {
      const m = ownerMeta[k];
      return Boolean(m.person?.ruleOf55) && m.retAge >= 55 && m.age >= m.retAge;
    };
    const preTaxPenaltyFree = (k) => is595(k) || ruleOf55(k);

    // 1. Salaries & pre-retirement contributions
    const pWorking = pAlive && pAge < pRetAge;
    const sWorking = sAlive && sAge < sRetAge;
    const pSalary = pWorking ? (Number(p.salary) || 0) * Math.pow(1 + (Number(p.salaryGrowth) || 0.03), i) : 0;
    const sSalary = sWorking ? (Number(s.salary) || 0) * Math.pow(1 + (Number(s.salaryGrowth) || 0.03), i) : 0;
    const salaries = pSalary + sSalary;

    let preTaxContrib = 0;
    let rothContrib = 0;
    let brokContrib = 0;
    let hsaContrib = 0;
    let cashContrib = 0;
    let earmarkedContrib = 0;
    let empMatch = 0;
    const ownerContrib = { P: { pre: 0, roth: 0 }, S: { pre: 0, roth: 0 } };

    if (pWorking) {
      const pre = (Number(p.contribPreTax) || 0) * inflFactor;
      const match = (Number(p.employerMatch) || 0) * inflFactor;
      const r = (Number(p.contribRoth) || 0) * inflFactor;
      preTaxContrib += pre;
      empMatch += match;
      rothContrib += r;
      ownerContrib.P.pre += pre + match;
      ownerContrib.P.roth += r;
      brokContrib += (Number(p.contribBrokerage) || 0) * inflFactor;
      if (pAge < 65) hsaContrib += (Number(p.contribHsa) || 0) * inflFactor;
    }
    if (sWorking) {
      const pre = (Number(s.contribPreTax) || 0) * inflFactor;
      const match = (Number(s.employerMatch) || 0) * inflFactor;
      const r = (Number(s.contribRoth) || 0) * inflFactor;
      preTaxContrib += pre;
      empMatch += match;
      rothContrib += r;
      ownerContrib.S.pre += pre + match;
      ownerContrib.S.roth += r;
      brokContrib += (Number(s.contribBrokerage) || 0) * inflFactor;
      if (sAge < 65) hsaContrib += (Number(s.contribHsa) || 0) * inflFactor;
    }
    if (!isRetired) {
      preTaxContrib += effAcc.extraContrib.preTax * inflFactor;
      rothContrib += effAcc.extraContrib.roth * inflFactor;
      ownerContrib.P.pre += effAcc.extraContrib.preTax * inflFactor;
      ownerContrib.P.roth += effAcc.extraContrib.roth * inflFactor;
      brokContrib += effAcc.extraContrib.brokerage * inflFactor;
      cashContrib += effAcc.extraContrib.cash * inflFactor;
      hsaContrib += effAcc.extraContrib.hsa * inflFactor;
      earmarkedContrib += effAcc.extraContrib.earmarked * inflFactor;
    }

    // 2. Social Security (COLA-indexed; spousal top-up; survivor max; earnings test; optional trust-fund haircut)
    let pSsGross = 0;
    let sSsGross = 0;
    if (pAlive && sAlive) {
      const pClaim = pAge >= p.ssClaimAge;
      const sClaim = sAge >= s.ssClaimAge;
      if (pClaim) pSsGross = (pSsOwnReal + (sClaim ? pSpousalBoostReal : 0)) * pSsColaFactor;
      if (sClaim) sSsGross = (sSsOwnReal + (pClaim ? sSpousalBoostReal : 0)) * sSsColaFactor;
    } else if (pAlive) {
      if (pAge >= p.ssClaimAge) {
        pSsGross = (hasSpouse ? Math.max(pSsOwnReal, sSsOwnReal) : pSsOwnReal) * pSsColaFactor;
      }
    } else if (sAlive) {
      if (sAge >= s.ssClaimAge) {
        sSsGross = Math.max(pSsOwnReal, sSsOwnReal) * sSsColaFactor;
      }
    }
    // Retirement earnings test: $1 withheld per $2 of wages above the threshold while under FRA (67)
    let ssEarningsTestWithheld = 0;
    const etThresh = (tbl.ssEarningsTest?.underFra || 24480) * taxIdx;
    if (pSsGross > 0 && pAge < 67 && pSalary > etThresh) {
      const w = Math.min(pSsGross, (pSalary - etThresh) / 2);
      pSsGross -= w;
      ssEarningsTestWithheld += w;
    }
    if (sSsGross > 0 && sAge < 67 && sSalary > etThresh) {
      const w = Math.min(sSsGross, (sSalary - etThresh) / 2);
      sSsGross -= w;
      ssEarningsTestWithheld += w;
    }
    if (ssHaircutPct > 0 && year >= ssHaircutYear) {
      pSsGross *= 1 - ssHaircutPct;
      sSsGross *= 1 - ssHaircutPct;
    }
    const ssGross = pSsGross + sSsGross;

    // 3. Rental properties: gross rent, operating expenses, mortgage amortization, optional sale
    let netRentalCashFlow = 0;
    let taxableRentalIncome = 0;
    let realEstateSaleLtcg = 0;
    let realEstateSaleNetProceeds = 0;
    let depreciationRecapture = 0;
    let totalRentalEquity = 0;

    for (const r of rentalsState) {
      if (r.sold) continue;
      if (i > 0) {
        const appr = r.appreciationRate != null && Number.isFinite(Number(r.appreciationRate))
          ? Number(r.appreciationRate)
          : 0.03;
        r.curVal *= 1 + appr;
      }
      const annualDepr = (Number(r.purchasePrice) || 0) * 0.78 / 27.5;
      const yrsHeld = Math.max(0, year - (Number(r.yearPurchased) || year));

      // Check optional rental sale age
      if (r.sellAge > 0 && pAge === Number(r.sellAge)) {
        const sellingCosts = r.curVal * 0.06;
        const accumulatedDepr = annualDepr * Math.min(27.5, yrsHeld);
        const totalGain = Math.max(0, r.curVal - sellingCosts - ((Number(r.purchasePrice) || r.curVal) - accumulatedDepr));
        const recapture = Math.min(accumulatedDepr, totalGain); // unrecaptured §1250 gain (ordinary, max 25%)
        const netProceeds = Math.max(0, r.curVal - sellingCosts - r.curMort);
        realEstateSaleLtcg += totalGain - recapture;
        depreciationRecapture += recapture;
        realEstateSaleNetProceeds += netProceeds;
        r.curVal = 0;
        r.curMort = 0;
        r.sold = true;
        continue;
      }

      const rentGrowth =
        r.rentGrowthRate != null && Number.isFinite(Number(r.rentGrowthRate))
          ? Number(r.rentGrowthRate)
          : 0;
      const grossRent = (Number(r.grossMonthlyRent) || 0) * 12 * Math.pow(1 + rentGrowth, i);
      const opex = getOperatingExpenseTotal(r.expenseBreakdown) * inflFactor;
      const hasMort = r.curMort > 0 && year <= (Number(r.mortgagePayoffYear) || 0);
      const mortPI = hasMort ? (Number(r.expenseBreakdown?.mortgagePI) || 0) : 0;
      let interestPaid = 0;
      if (hasMort) {
        const rate = (Number(r.mortgageRate) || 4.5) / 100;
        interestPaid = r.curMort * rate;
        const principalPaid = Math.max(0, mortPI - interestPaid);
        r.curMort = Math.max(0, r.curMort - principalPaid);
        if (year === Number(r.mortgagePayoffYear)) r.curMort = 0;
      }

      const cashFlow = grossRent - opex - mortPI;
      netRentalCashFlow += cashFlow;
      // Depreciation only for the 27.5-year recovery period; passive losses are not deducted against ordinary income
      const deprThisYear = yrsHeld < 27.5 ? annualDepr : 0;
      const netTaxable = Math.max(0, grossRent - opex - interestPaid - deprThisYear);
      taxableRentalIncome += netTaxable;
      totalRentalEquity += Math.max(0, r.curVal - r.curMort);
    }

    // Primary home (and any replacement home after downsizing) appreciation, mortgage amortization, optional downsize
    if (i > 0 && primVal > 0) {
      primVal *= 1 + (Number(primHome.appreciationRate) || 0.03);
    }
    let primMortgageOutflow = 0;
    if (!primSold && primMort > 0 && year <= primPayoffYear) {
      primMortgageOutflow = primMortPI;
      const interest = primMort * primMortRate;
      const principal = Math.max(0, primMortPI - interest);
      primMort = Math.max(0, primMort - principal);
      if (year === primPayoffYear) primMort = 0;
    }
    if (!primSold && primHome.planDownsize && pAge === Number(primHome.downsizeAge)) {
      const exclusion = PRIMARY_HOME_CG_EXCLUSION[filingStatus] || 500000;
      const rawGain = Math.max(0, primVal * 0.94 - (Number(primHome.purchasePrice) || primVal));
      const taxableGain = Math.max(0, rawGain - exclusion);
      realEstateSaleLtcg += taxableGain;
      const proceeds = Number(primHome.downsizeNetProceeds) || Math.max(0, primVal - primMort) * 0.35;
      realEstateSaleNetProceeds += proceeds;
      primVal = Math.max(0, primVal - proceeds - primMort);
      primMort = 0;
      primSold = true;
    }
    let helocIntThisYr = 0;
    if (helocBalance > 0) {
      helocIntThisYr = helocBalance * helocRate;
      helocBalance += helocIntThisYr;
      helocTotalInterestReal += helocIntThisYr / inflFactor;
    }
    let primaryEquity = Math.max(0, primVal - primMort - helocBalance);

    // 4. Other Passive / Retirement Income Streams
    let passiveOrdinary = 0;
    let passiveLtcg = 0;
    let passiveTaxFree = 0;
    for (const inc of plan.otherIncome || []) {
      const startA = Number(inc.startAge) || 60;
      const endA = Number(inc.endAge) || 95;
      if (pAge >= startA && pAge <= endA) {
        const yrs = Math.max(0, pAge - startA);
        const amt = (Number(inc.annual) || 0) * Math.pow(1 + (Number(inc.growthRate) || 0.02), yrs) * (startA > pStartAge ? inflFactor / Math.pow(1 + inflBase, startA - pStartAge) : 1);
        if (inc.taxType === 'ltcg') passiveLtcg += amt;
        else if (inc.taxType === 'taxFree') passiveTaxFree += amt;
        else passiveOrdinary += amt;
      }
    }
    // 4a. Guaranteed income floors: SPIA / pension (with survivor %) / TIPS ladder
    //   annual = first-year payment in today's $ (indexed to start); cola = yearly raise (number, or 'cpi');
    //   taxablePct = taxable share (pension/qualified SPIA 100%, non-qualified SPIA exclusion ratio, TIPS ≈ interest share)
    //   purchasePrice is taken from fundFrom ('preTax' rollover = no tax | 'cash' | 'brokerage' realizes gains) at purchaseAge
    let annuityIncome = 0;
    let annuityExcluded = 0;
    for (const a of plan.annuities || []) {
      const isSpouseOwner = a.owner === 'Spouse' && hasSpouse;
      const ownerAge = isSpouseOwner ? sAge : pAge;
      const ownerAlive = isSpouseOwner ? sAlive : pAlive;
      const otherAlive = isSpouseOwner ? pAlive : sAlive;
      const startA = Number(a.startAge) || 65;
      const purchaseA = Number(a.purchaseAge) || startA;
      const price = Math.max(0, Number(a.purchasePrice) || 0);
      if (price > 0 && ownerAge === purchaseA && ownerAlive) {
        const priceNom = price * inflFactor;
        const src = a.fundFrom || 'cash';
        if (src === 'preTax') {
          const k = isSpouseOwner ? 'S' : 'P';
          const take = Math.min(owners[k].pre, priceNom);
          owners[k].pre -= take;
        } else if (src === 'brokerage') {
          const take = Math.min(brokerage, priceNom);
          const ratio = brokerage > 0 ? Math.min(1, brokerageBasis / brokerage) : 1;
          realEstateSaleLtcg += take * (1 - ratio); // realized gain on the shares sold to buy the annuity
          brokerageBasis = Math.max(0, brokerageBasis - take * ratio);
          brokerage -= take;
        } else {
          cash = Math.max(0, cash - priceNom);
        }
      }
      const endA = Number(a.endAge) || 200;
      if (ownerAge < startA || ownerAge > endA) continue;
      let factor = 0;
      if (ownerAlive) factor = 1;
      else if (otherAlive) factor = Math.max(0, Math.min(100, Number(a.survivorPct) || 0)) / 100;
      if (factor <= 0) continue;
      const yrsSinceStart = Math.max(0, ownerAge - startA);
      const startInfl = startA > (isSpouseOwner ? sStartAge : pStartAge)
        ? Math.pow(1 + inflBase, startA - (isSpouseOwner ? sStartAge : pStartAge))
        : 1;
      const cola = a.cola === 'cpi' ? null : Number(a.cola) || 0;
      // Nominal first payment fixed at start (today's $ × assumed inflation to start); CPI-linked tracks actual CPI
      let amt = (Number(a.annual) || 0) * startInfl;
      if (cola === null) amt = (Number(a.annual) || 0) * inflFactor;
      else amt *= Math.pow(1 + cola, yrsSinceStart);
      amt *= factor;
      const taxablePct = Math.max(0, Math.min(100, Number(a.taxablePct ?? 100))) / 100;
      annuityIncome += amt;
      annuityExcluded += amt * (1 - taxablePct);
      passiveOrdinary += amt * taxablePct;
    }
    const totalPassiveIncome = passiveOrdinary + passiveLtcg + passiveTaxFree + annuityExcluded;

    // 4b. Portfolio income (taxed every year): qualified dividends, bond interest, cash/money-market interest
    const smileMult = isRetired ? getSpendingSmileMultiplier(pAge, plan.expenses.curve, plan.expenses) : 1.0;
    let estSpendNom = 0;
    for (const b of plan.expenses.buckets || []) {
      const isHousing = b.syncedToPrimary || b.id === 'exp_housing';
      const baseVal = isHousing && primHome.syncToHousingBucket
        ? getOperatingExpenseTotal(primHome.expenseBreakdown)
        : (Number(b.annual) || 0);
      if (b.id === 'exp_health' || /health|medical|dental/i.test(b.name)) estSpendNom += baseVal * healthInflFactor;
      else if (b.essential) estSpendNom += baseVal * inflFactor;
      else estSpendNom += baseVal * inflFactor * smileMult;
    }
    const guaranteedIncomeNom = ssGross + annuityIncome + Math.max(0, netRentalCashFlow) + totalPassiveIncome;
    const guaranteedFloorPct = estSpendNom > 0 ? Math.round((guaranteedIncomeNom / estSpendNom) * 100) : 0;

    const baseMix = getPortfolioMixForAge(plan, pAge, { guaranteedFloorPct });
    const startPre = preTotal();
    const startRoth = rothTotal();
    const startTotalPort = startPre + startRoth + hsa + brokerage + cash;
    let mix = baseMix;
    if (rebalanceMode === 'shortfall_guardrails' && isRetired && bucket1Dollars !== null && startTotalPort > 0) {
      const safeFrac = Math.min(0.65, Math.max(0.08, bucket1Dollars / startTotalPort));
      const cashFrac = Math.min(safeFrac, Math.max(baseMix.cash, cash / startTotalPort));
      mix = {
        equity: Math.max(0, 1 - safeFrac),
        bond: Math.max(0, safeFrac - cashFrac),
        cash: cashFrac,
      };
    }
    const nonCash = Math.max(1e-9, mix.equity + mix.bond);
    // Asset location: tax-efficient places equity in Roth/HSA first, then brokerage, bonds in pre-tax first
    let wRothEq = mix.equity;
    let wBrokEq = mix.equity;
    let wPreEq = mix.equity;
    if (taxEfficientLocation) {
      const investedNonCash = (startPre + startRoth + hsa + brokerage) * (1 - mix.cash);
      let eqDollars = investedNonCash * (mix.equity / nonCash);
      const rothCap = (startRoth + hsa) * (1 - mix.cash);
      const rothEq = Math.min(rothCap, eqDollars);
      eqDollars -= rothEq;
      const brokCap = brokerage * (1 - mix.cash);
      const brokEq = Math.min(brokCap, eqDollars);
      eqDollars -= brokEq;
      const preCap = startPre * (1 - mix.cash);
      const preEq = Math.min(preCap, eqDollars);
      wRothEq = startRoth + hsa > 0 ? rothEq / (startRoth + hsa) : mix.equity;
      wBrokEq = brokerage > 0 ? brokEq / brokerage : mix.equity;
      wPreEq = startPre > 0 ? preEq / startPre : mix.equity;
    }
    const bucketMix = (wEq) => ({ equity: wEq, bond: Math.max(0, 1 - mix.cash - wEq), cash: mix.cash });
    const mixRoth = bucketMix(wRothEq);
    const mixBrok = bucketMix(wBrokEq);
    const mixPre = bucketMix(wPreEq);

    const qualifiedDividends = brokerage * mixBrok.equity * divYield;
    const bondInterest = brokerage * mixBrok.bond * bondYield;
    const cashRetAssumed = customRet ? customRet.cash : MARKET_ASSUMPTIONS.cash.nominalMean;
    const cashInterest = cash * Math.max(0, cashRetAssumed) + brokerage * mixBrok.cash * Math.max(0, cashRetAssumed);
    const interestIncome = bondInterest + cashInterest;
    // CA/NJ do not recognize HSAs: contributions and HSA income are state-taxable
    const hsaStateAddBack =
      stInfo.hsaDeductible === false ? hsaContrib + hsa * (mixRoth.equity * divYield + mixRoth.bond * bondYield) : 0;

    // 5. Living Expenses (Essential + Discretionary with Spending Smile + Dependents + Lump-Sum & Multi-Year Milestones)
    let essentialBase = 0;
    let discretionaryBase = 0;
    let baselineHealthBase = 0;

    for (const b of plan.expenses.buckets || []) {
      const isHousing = b.syncedToPrimary || b.id === 'exp_housing';
      if (isHousing && primHome.syncToHousingBucket && propTaxInflBase != null) {
        const pt = Math.max(0, Number(primHome.expenseBreakdown?.propertyTax) || 0);
        const nonPt = Math.max(0, getOperatingExpenseTotal(primHome.expenseBreakdown) - pt);
        essentialBase += nonPt * inflFactor + pt * propTaxInflFactor;
        continue;
      }
      const baseVal = isHousing && primHome.syncToHousingBucket
        ? getOperatingExpenseTotal(primHome.expenseBreakdown)
        : (Number(b.annual) || 0);
      if (b.id === 'exp_health' || /health|medical|dental/i.test(b.name)) {
        baselineHealthBase += baseVal * healthInflFactor;
      } else if (propTaxInflBase != null && (b.inflType === 'propTax' || /property tax/i.test(b.name || ''))) {
        if (b.essential) essentialBase += baseVal * propTaxInflFactor;
        else discretionaryBase += baseVal * propTaxInflFactor * smileMult;
      } else if (b.essential) {
        essentialBase += baseVal * inflFactor;
      } else {
        discretionaryBase += baseVal * inflFactor * smileMult;
      }
    }

    // Active dependents support cost
    let dependentCost = 0;
    for (const dep of hh.dependents || []) {
      const depAge = (Number(dep.age) || 0) + i;
      if (depAge < (Number(dep.supportUntilAge) || 22)) {
        dependentCost += (Number(dep.annualCost) || 0) * inflFactor;
      }
    }

    // Lump-sum & multi-year planned milestones (spread Total evenly across Years starting at Start Age)
    let oneTimeCost = 0;
    for (const evt of plan.expenses.oneTimeEvents || []) {
      const startAge = Number(evt.age) || 0;
      const yrs = Math.max(1, Math.round(Number(evt.years) || 1));
      if (pAge >= startAge && pAge < startAge + yrs) {
        oneTimeCost += ((Number(evt.amount) || 0) / yrs) * inflFactor;
      }
    }

    // Long-Term Care shock (3 years by default, offsets regular living expenses by ltcLivingOffsetPct%)
    const ltcStartAge = Number(plan.strategy.ltcShockAge) || 84;
    const ltcYears = Number(plan.strategy.ltcShockYears) || 3;
    const inLtcShock = simulateLtcShock && pAge >= ltcStartAge && pAge < ltcStartAge + ltcYears;
    let ltcExpense = 0;
    if (inLtcShock) {
      const rawNursing = (stInfo.nursingCost || 120000) * healthInflFactor;
      const ltcStrat = plan.strategy.ltcStrategy || 'self_insure';
      const coveredFrac = ltcStrat === 'traditional' ? 0.72 : ltcStrat === 'hybrid' ? 0.65 : 0;
      ltcExpense = rawNursing * (1 - coveredFrac);
      const offsetFrac = (Number(plan.strategy.ltcLivingOffsetPct) || 35) / 100;
      essentialBase *= 1 - offsetFrac * 0.5;
      discretionaryBase *= 1 - offsetFrac;
    }

    // LTC insurance premiums (if Hybrid or Traditional chosen, ages 55-80 before care)
    let ltcPremium = 0;
    if (!inLtcShock && pAge >= 55 && pAge < ltcStartAge) {
      if (plan.strategy.ltcStrategy === 'traditional') {
        ltcPremium = (hasSpouse && sAlive ? 5800 : 3200) * inflFactor;
      } else if (plan.strategy.ltcStrategy === 'hybrid' && pAge < 65) {
        ltcPremium = (hasSpouse && sAlive ? 12000 : 7500); // 10-pay fixed nominal
      }
    }

    // Apply Dynamic Spending Guardrail adjustments (Guyton-Klinger OR Risk-Based Guardrails)
    const startPortfolio = startPre + startRoth + brokerage + cash + hsa;
    let guardrailAction = 'hold';
    let guardrailSuccessPct = null;
    if (spendingPolicy === 'guyton_klinger' && isRetired && startPortfolio > 0) {
      const rawNeed = Math.max(
        0,
        essentialBase + discretionaryBase + baselineHealthBase + primMortgageOutflow - ssGross - Math.max(0, netRentalCashFlow) - totalPassiveIncome
      );
      const curRate = rawNeed / startPortfolio;
      if (gkInitialRate === null) {
        gkInitialRate = Math.max(0.025, Math.min(0.06, curRate));
      } else if (curRate > gkInitialRate * 1.2) {
        // Capital Preservation Rule: trim discretionary 10%
        gkSpendingMult = Math.max(0.75, gkSpendingMult * 0.9);
        guardrailAction = 'trim';
      } else if (curRate < gkInitialRate * 0.8) {
        // Prosperity Rule: allow +10% discretionary boost
        gkSpendingMult = Math.min(1.2, gkSpendingMult * 1.1);
        guardrailAction = 'raise';
      }
      discretionaryBase *= gkSpendingMult;
    } else if (spendingPolicy === 'risk_based_guardrails' && isRetired && startPortfolio > 0 && rbgCtx) {
      const curProb = evaluateRemainingRisk(
        rbgCtx,
        i,
        startPortfolio / inflFactor,
        rbgSpendMult,
        rbgCfg.floorAtEssential
      );
      guardrailSuccessPct = Math.round(curProb);
      const stepCap = (rbgCfg.maxAnnualChangePct || 10) / 100;
      if (curProb < rbgCfg.lowerSuccess) {
        const targetMult = solveSpendingMultForTargetRisk(
          rbgCtx,
          i,
          startPortfolio / inflFactor,
          rbgCfg.targetSuccess,
          rbgCfg.floorAtEssential
        );
        const minStep = rbgSpendMult * (1 - stepCap);
        rbgSpendMult = Math.max(0.55, Math.max(minStep, Math.min(rbgSpendMult, targetMult)));
        guardrailAction = 'trim';
      } else if (curProb > rbgCfg.upperSuccess) {
        const targetMult = solveSpendingMultForTargetRisk(
          rbgCtx,
          i,
          startPortfolio / inflFactor,
          rbgCfg.targetSuccess,
          rbgCfg.floorAtEssential
        );
        const maxStep = rbgSpendMult * (1 + stepCap * 0.6);
        rbgSpendMult = Math.min(1.35, Math.min(maxStep, Math.max(rbgSpendMult, targetMult)));
        guardrailAction = 'raise';
      }
      const plannedLiving = essentialBase + discretionaryBase;
      let adjustedLiving = plannedLiving * rbgSpendMult;
      if (rbgCfg.floorAtEssential && adjustedLiving < essentialBase) {
        adjustedLiving = essentialBase;
      }
      const newDisc = Math.max(0, adjustedLiving - essentialBase);
      if (adjustedLiving < essentialBase) {
        essentialBase = adjustedLiving;
        discretionaryBase = 0;
      } else {
        discretionaryBase = newDisc;
      }
    }

    // 6. Healthcare: Pre-65 Medicare Bridge vs 65+ Medicare + 2-Year IRMAA Lookback
    const lookbackMagi = magiHistory.length >= 2 ? magiHistory[magiHistory.length - 2] : (magiHistory[0] || salaries);
    const pOnMedicare = pAlive && pAge >= 65;
    const sOnMedicare = sAlive && sAge >= 65;
    const medicareCount = (pOnMedicare ? 1 : 0) + (sOnMedicare ? 1 : 0);

    const irmaaRes = calcIrmaa(lookbackMagi, filingStatus, medicareCount, taxIdx, taxYear, healthIdx);
    const mb = getMedicareBaseAnnual(taxYear);
    const medicareBase = medicareCount * (mb.partB + mb.partD + mb.medigap) * healthIdx;

    const pNeedsBridge = pAlive && !pWorking && !pOnMedicare;
    const sNeedsBridge = sAlive && !sWorking && !sOnMedicare;
    const bridgeAdults = (pNeedsBridge ? 1 : 0) + (sNeedsBridge ? 1 : 0);
    const bridgeAges = [pNeedsBridge ? pAge : null, sNeedsBridge ? sAge : null].filter((a) => a != null);
    const acaHouseholdSize = (pAlive ? 1 : 0) + (sAlive ? 1 : 0) + activeDependentsCount;
    const acaBridgeType = plan.strategy.medicareBridge || 'aca_bronze_hsa';
    const isAcaMarketplaceYear =
      bridgeAdults > 0 &&
      (acaBridgeType === 'aca_bronze_hsa' ||
        acaBridgeType === 'aca_silver' ||
        (acaBridgeType === 'cobra' && yearsInRet >= 2));
    const acaArgs = {
      householdSize: acaHouseholdSize,
      adultsCovered: bridgeAdults,
      adultAges: bridgeAges,
      bridgeType: acaBridgeType,
      premiumIdx: healthInflFactor,
      fplIdx,
      year: taxYear,
      gapYearIndex: yearsInRet,
      stateCode: activeState,
      benchmark40Monthly: acaBenchmark40,
    };

    // Initial pre-conversion ACA estimate on ACA MAGI (full SS counts); recomputed on final MAGI below
    const estPreBridgeMagi = Math.max(
      0,
      salaries - preTaxContrib - hsaContrib + taxableRentalIncome + passiveOrdinary + passiveLtcg + passiveTaxFree +
        ssGross + qualifiedDividends + interestIncome
    );
    let acaRes = calcAcaAnnualCost({ ...acaArgs, magi: estPreBridgeMagi });

    let healthcareTotal = (baselineHealthBase + medicareBase + acaRes.premium + ltcExpense + ltcPremium) * healthMult;
    const irmaaCost = irmaaRes.surcharge;

    // 7. SECURE 2.0 RMDs per owner (Uniform Lifetime Table, own age) & age-70½ QCDs (per-person limit)
    let rmdRequired = 0;
    const rmdByOwner = { P: 0, S: 0 };
    if (pAlive && pAge >= pRmdStart && owners.P.pre > 0) {
      const d = getRmdDivisor(pAge);
      if (d) rmdByOwner.P = owners.P.pre / d;
    }
    if (sAlive && sAge >= sRmdStart && owners.S.pre > 0) {
      const d = getRmdDivisor(sAge);
      if (d) rmdByOwner.S = owners.S.pre / d;
    }
    rmdRequired = rmdByOwner.P + rmdByOwner.S;

    let qcdAmount = 0;
    const qcdByOwner = { P: 0, S: 0 };
    const qcdWanted = (Number(plan.strategy.qcdAnnual) || 0) * inflFactor;
    if (qcdWanted > 0) {
      const qcdStart = Math.max(71, Number(plan.strategy.qcdStartAge) || 71);
      const eligible = ['P', 'S'].filter((k) => ownerMeta[k].alive && ownerMeta[k].age >= (k === 'P' ? qcdStart : 71) && owners[k].pre > 0);
      const perLimit = tbl.qcdLimit * taxIdx;
      let remaining = qcdWanted;
      for (const k of eligible) {
        const share = remaining / Math.max(1, eligible.length - eligible.indexOf(k));
        const take = Math.min(owners[k].pre, perLimit, share);
        qcdByOwner[k] = take;
        remaining -= take;
      }
      qcdAmount = qcdByOwner.P + qcdByOwner.S;
    }

    // 72(t) SEPP: fixed annual distribution (penalty-free) until the later of 5 years or age 59½
    const seppByOwner = { P: 0, S: 0 };
    for (const k of ['P', 'S']) {
      const m = ownerMeta[k];
      const amt = Number(m.person?.sepp72tAnnual) || 0;
      if (!m.alive || amt <= 0 || owners[k].pre <= 0) continue;
      const startAge = Math.max(m.retAge, m.age - i);
      if (startAge >= 60) continue; // SEPP is only useful before 59½
      const endAge = Math.max(startAge + 5, 60);
      if (m.age >= startAge && m.age < endAge) seppByOwner[k] = Math.min(owners[k].pre, amt);
    }

    // Withdraw RMD (net of QCD) + QCD + SEPP from each owner's Pre-Tax
    let actualTaxableRmd = 0;
    let seppAmount = 0;
    for (const k of ['P', 'S']) {
      const out = Math.min(owners[k].pre, Math.max(rmdByOwner[k], qcdByOwner[k]) + seppByOwner[k]);
      owners[k].pre -= out;
      const taxable = Math.max(0, out - qcdByOwner[k]);
      const sepp = Math.min(taxable, seppByOwner[k]);
      seppAmount += sepp;
      actualTaxableRmd += taxable - sepp;
    }
    const taxableRmd = Math.max(0, rmdRequired - qcdAmount);

    // 8. Roth Conversion (within configured start/end ages, with optional ACA 400% FPL Cliff Guard)
    let rothConversion = 0;
    let convPenaltyIncome = 0;
    let rothAudit = { recommendedConversion: 0, bracketRoom: 0, irmaaRoom: null, acaRoom: null, limiter: 'Outside Window' };
    const inRothWindow =
      pAge >= (Number(plan.strategy.rothStartAge) || pRetAge) &&
      pAge <= (Number(plan.strategy.rothEndAge) || 74);

    if (inRothWindow && preTotal() > 0 && rothPolicy !== 'none') {
      const baseOrd = Math.max(0, salaries - preTaxContrib - hsaContrib) + taxableRentalIncome + passiveOrdinary +
        actualTaxableRmd + seppAmount + interestIncome + depreciationRecapture;
      const acaCliffCap =
        plan.strategy.acaCliffGuard && isAcaMarketplaceYear
          ? Math.max(0, acaRes.fpl400 - (Number(plan.strategy.acaBuffer) || 2000) * inflFactor)
          : Infinity;
      const estLadderShortfall = Math.max(
        0,
        essentialBase + discretionaryBase + dependentCost + baselineHealthBase + acaRes.premium + primMortgageOutflow -
          (isRetired ? salaries : 0) - ssGross - Math.max(0, netRentalCashFlow) - totalPassiveIncome
      );
      const ladderTargetNeed = rothPolicy === 'roth_ladder' && pAge < 59 ? estLadderShortfall : Infinity;
      const floorReserveNominal = plan.strategy.preservePreTaxFloor
        ? Math.max(0, Number(plan.strategy.targetPreTaxAt75 ?? 200000)) * inflFactor
        : 0;
      const preConvertible = Math.max(0, preTotal() - floorReserveNominal);
      rothAudit = computeRothHeadroom({
        policy: rothPolicy,
        filingStatus,
        primaryAge: pAlive ? pAge : sAge,
        spouseAge: sAge,
        spouseAlive: pAlive && sAlive,
        inflFactor: taxIdx,
        year: taxYear,
        baselineOrdinary: baseOrd,
        ltcgIncome: passiveLtcg + realEstateSaleLtcg + qualifiedDividends,
        ssGross,
        taxExemptIncome: passiveTaxFree,
        irmaaBuffer: ((Number(plan.strategy.irmaaBuffer) || 4000) * inflFactor) / Math.max(1e-9, taxIdx),
        acaCliffCap,
        preTaxAvailable: preConvertible,
        ladderTargetNeed,
      });
      rothConversion = Math.min(preConvertible, rothAudit.recommendedConversion);
      const tot = preTotal();
      for (const k of ['P', 'S']) {
        const part = tot > 0 ? rothConversion * (owners[k].pre / tot) : 0;
        if (part <= 0) continue;
        owners[k].pre -= part;
        owners[k].roth += part;
        owners[k].conv.push({ year, amt: part });
      }
      totalRothConvertedReal += rothConversion / inflFactor;
    }

    // 9. Cash-flow balance & Tax-Smart Withdrawals
    let helocPaydown = 0;
    if (!isAcaMarketplaceYear && isRetired && helocBalance > 0) {
      const yrsTo70 = Math.max(1, 70 - pAge);
      helocPaydown = helocBalance < 1000 ? helocBalance : Math.min(helocBalance, Math.max(helocBalance * 0.25, helocBalance / yrsTo70));
      helocBalance = Math.max(0, helocBalance - helocPaydown);
      primaryEquity = Math.max(0, primVal - primMort - helocBalance);
    }
    let totalLivingOutflow =
      essentialBase +
      discretionaryBase +
      dependentCost +
      oneTimeCost +
      primMortgageOutflow +
      helocPaydown +
      healthcareTotal +
      irmaaCost;

    // Add real estate sale proceeds into brokerage
    if (realEstateSaleNetProceeds > 0) {
      brokerage += realEstateSaleNetProceeds;
      brokerageBasis += realEstateSaleNetProceeds;
    }

    // Add working-year contributions (per owner)
    if (!isRetired) {
      for (const k of ['P', 'S']) {
        owners[k].pre += ownerContrib[k].pre;
        owners[k].roth += ownerContrib[k].roth;
        owners[k].rothContrib += ownerContrib[k].roth;
      }
      brokerage += brokContrib;
      brokerageBasis += brokContrib;
      cash += cashContrib;
      hsa += hsaContrib;
      earmarked += earmarkedContrib;
    }

    // Market returns for the year (+ optional NL crash shock / historical replay / Stress Lab shift)
    let eqRet = (customRet ? customRet.eq : MARKET_ASSUMPTIONS.equity.nominalMean) + returnShift;
    let bondRet = (customRet ? customRet.bond : MARKET_ASSUMPTIONS.bond.nominalMean) + returnShift * 0.4;
    let cashRet = customRet ? customRet.cash : MARKET_ASSUMPTIONS.cash.nominalMean;
    let isReplayYear = Boolean(customRet && !customRet.isAssumption);

    if (!customRet && stressCrashPct > 0) {
      const targetCrashAge = stressCrashTiming === 'retirement' ? pRetAge : pStartAge;
      if (pAge === targetCrashAge) {
        eqRet = -stressCrashPct / 100;
        bondRet = Math.min(bondRet, 0.01);
        isReplayYear = true;
      }
    }

    if (!customRet && pAge >= pRetAge) {
      const crashPct = Number(plan.strategy.crashPctAtRetirement) || 0;
      const crashAge = Number(plan.strategy.crashAge) || pRetAge;
      if (crashPct > 0 && pAge === crashAge) {
        eqRet = -Math.min(0.65, crashPct / 100);
        bondRet = Math.min(bondRet, 0.01);
        isReplayYear = true;
      } else if (plan.strategy.crashOverride) {
        const crashObj = HISTORICAL_CRASHES.find((c) => c.id === plan.strategy.crashOverride);
        const cIdx = pAge - pRetAge;
        const seq = crashObj?.years || [];
        if (crashObj && cIdx >= 0 && cIdx < seq.length) {
          eqRet = seq[cIdx].eq + returnShift;
          bondRet = seq[cIdx].bond + returnShift * 0.4;
          cashRet = seq[cIdx].cash ?? cashRet;
          isReplayYear = true;
        }
      }
    }

    if (assetReturnShift !== 0) {
      eqRet += assetReturnShift;
      bondRet += assetReturnShift;
      cashRet += assetReturnShift;
    }

    // Median-path drag (deterministic assumption years only): geometric = arithmetic - ½σ²
    const applyDrag = useMedianPath && !isReplayYear && (!customRet || customRet.isAssumption);
    const bucketRet = (m) =>
      m.equity * eqRet + m.bond * bondRet + m.cash * cashRet - (applyDrag ? 0.5 * getPortfolioVariance(m) : 0);
    const blendedRet = bucketRet(mix);
    const preRet = bucketRet(mixPre);
    const rothHsaRet = bucketRet(mixRoth);
    const brokRet = bucketRet(mixBrok);
    const cashBucketRet = cashRet;
    const isDownMarket = eqRet < -0.05;

    // Initial tax estimate before discretionary withdrawals
    let wdPreTax = 0;
    let wdPreTaxPenalized = 0;
    let wdBrokerage = 0;
    let wdCash = 0;
    let wdRoth = 0;
    let rothEarningsTaxable = 0;
    let rothPenaltyIncome = 0;
    let wdHsa = 0;
    let wdHsaQualified = 0;
    let hsaNonQualified = 0;
    let hsaNonQualifiedUnder65 = 0;
    let realizedBrokLtcg = 0;

    // Use HSA tax-free first for qualified healthcare/LTC in retirement (preserving HSA early if preferred)
    if (isRetired && hsa > 0 && (inLtcShock || pAge >= 70)) {
      const hsaPull = Math.min(hsa, healthcareTotal + irmaaCost);
      hsa -= hsaPull;
      wdHsa += hsaPull;
      wdHsaQualified += hsaPull;
    }

    const hsaEarly = wdHsa;
    const baseCashIn =
      salaries -
      (preTaxContrib + rothContrib + brokContrib + cashContrib + hsaContrib + earmarkedContrib) +
      ssGross +
      netRentalCashFlow +
      totalPassiveIncome +
      actualTaxableRmd +
      seppAmount +
      wdHsa;

    const investOrdinary = interestIncome;
    const ordinaryBase = () =>
      Math.max(0, salaries - preTaxContrib - hsaContrib) + taxableRentalIncome + passiveOrdinary + investOrdinary +
      depreciationRecapture + hsaNonQualified;
    const iraBase = () => actualTaxableRmd + seppAmount + rothConversion + wdPreTax + rothEarningsTaxable;
    const ltcgBase = () => passiveLtcg + realEstateSaleLtcg + realizedBrokLtcg + qualifiedDividends;
    const taxArgs = () => ({
      filingStatus,
      stateCode: activeState,
      primaryAge: pAlive ? pAge : sAge,
      spouseAge: sAge,
      spouseAlive: pAlive && sAlive,
      dependentsCount: activeDependentsCount,
      inflFactor: taxIdx,
      stateInflFactor: stateIdx,
      year: taxYear,
      wagesAndOrdinary: ordinaryBase(),
      iraAndRothConv: iraBase(),
      ltcgIncome: ltcgBase(),
      ssGross,
      taxExemptIncome: passiveTaxFree,
      netInvestmentOrdinary: investOrdinary + taxableRentalIncome + depreciationRecapture,
      penaltyIncome: wdPreTaxPenalized + rothPenaltyIncome + convPenaltyIncome,
      hsaPenaltyIncome: hsaNonQualifiedUnder65,
      hsaStateAddBack,
      federalRateBump: taxLawBump(year),
    });

    const runAnnualTaxes = () => {
      const res = computeAnnualTaxes(taxArgs());
      if (taxMult === 1) return res;
      const fedOrd = res.federalOrdinaryTax * taxMult;
      const ltcgTax = res.ltcgTax * taxMult;
      const niit = res.niit * taxMult;
      const early = (res.earlyWdPenalty || 0) * taxMult;
      const fed = res.federalTax * taxMult;
      const st = res.stateTax * taxMult;
      const tot = res.totalTax * taxMult;
      return {
        ...res,
        federalOrdinaryTax: fedOrd,
        ltcgTax,
        niit,
        earlyWdPenalty: early,
        federalTax: fed,
        stateTax: st,
        totalTax: tot,
        effectiveRate: res.magi > 0 ? tot / res.magi : 0,
      };
    };

    let taxRes = runAnnualTaxes();

    // Update ACA premium right away for any Roth conversions before solving withdrawals
    acaRes = calcAcaAnnualCost({ ...acaArgs, magi: taxRes.acaMagi });
    healthcareTotal = (baselineHealthBase + medicareBase + acaRes.premium + ltcExpense + ltcPremium) * healthMult;
    totalLivingOutflow =
      essentialBase +
      discretionaryBase +
      dependentCost +
      oneTimeCost +
      primMortgageOutflow +
      healthcareTotal +
      irmaaCost;

    // If rothTaxSource === 'ira', withhold conversion tax from the converted amount (never reaches the Roth).
    // Withheld dollars are a distribution: 10% penalty applies when the owner is under 59½.
    if (rothConversion > 0 && rothTaxSource === 'ira') {
      const stateMarg = stInfo.iraExempt ? 0 : (taxRes.stateMarginalRate || stInfo.rate);
      const estConvTax = rothConversion * Math.max(0.12, taxRes.marginalRate + stateMarg);
      const withheld = Math.min(rothTotal(), estConvTax);
      const rt = rothConversion;
      for (const k of ['P', 'S']) {
        const lastConv = owners[k].conv[owners[k].conv.length - 1];
        if (!lastConv || lastConv.year !== year) continue;
        const part = withheld * (lastConv.amt / rt);
        lastConv.amt -= part;
        owners[k].roth -= part;
        if (!is595(k)) convPenaltyIncome += part;
      }
      cash += withheld;
      taxRes = runAnnualTaxes();
    }

    let netNeed = totalLivingOutflow + taxRes.totalTax - baseCashIn;

    const pullFromBrokerage = (amt) => {
      if (amt <= 0 || brokerage <= 0) return 0;
      const pull = Math.min(brokerage, amt);
      const basisRatio = brokerage > 0 ? Math.min(1, Math.max(0, brokerageBasis / brokerage)) : 0.6;
      const gain = pull * (1 - basisRatio);
      brokerage -= pull;
      brokerageBasis = Math.max(0, brokerageBasis - pull * basisRatio);
      wdBrokerage += pull;
      realizedBrokLtcg += gain;
      return pull;
    };
    const pullFromCash = (amt) => {
      if (amt <= 0 || cash <= 0) return 0;
      const pull = Math.min(cash, amt);
      cash -= pull;
      wdCash += pull;
      return pull;
    };
    const preTaxAvailable = (allowPenalty) =>
      ['P', 'S'].reduce((sum, k) => sum + (allowPenalty || preTaxPenaltyFree(k) ? owners[k].pre : 0), 0);
    // Pre-tax: penalty-free owners first (59½ / Rule of 55); allowPenalty taps the rest (+10% additional tax)
    const pullFromPreTax = (amt, allowPenalty = false) => {
      if (amt <= 0) return 0;
      let got = 0;
      const free = ['P', 'S'].filter((k) => preTaxPenaltyFree(k) && owners[k].pre > 0);
      const freeTot = free.reduce((s2, k) => s2 + owners[k].pre, 0);
      if (freeTot > 0) {
        const take = Math.min(freeTot, amt);
        for (const k of free) {
          const part = take * (owners[k].pre / freeTot);
          owners[k].pre -= part;
        }
        got += take;
        wdPreTax += take;
      }
      if (allowPenalty && got < amt) {
        const pen = ['P', 'S'].filter((k) => !preTaxPenaltyFree(k) && owners[k].pre > 0);
        const penTot = pen.reduce((s2, k) => s2 + owners[k].pre, 0);
        if (penTot > 0) {
          const take = Math.min(penTot, amt - got);
          for (const k of pen) owners[k].pre -= take * (owners[k].pre / penTot);
          got += take;
          wdPreTax += take;
          wdPreTaxPenalized += take;
        }
      }
      return got;
    };
    const seasonedConv = (k) => owners[k].conv.reduce((s2, c) => s2 + (year - c.year >= 5 ? c.amt : 0), 0);
    const totalConv = (k) => owners[k].conv.reduce((s2, c) => s2 + c.amt, 0);
    const rothFree = (k) =>
      is595(k) ? owners[k].roth : Math.min(owners[k].roth, owners[k].rothContrib + seasonedConv(k));
    const reduceConv = (k, amt, seasonedOnly) => {
      let rem = amt;
      for (const c of owners[k].conv) {
        if (rem <= 0) break;
        if (seasonedOnly && year - c.year < 5) continue;
        const t = Math.min(c.amt, rem);
        c.amt -= t;
        rem -= t;
      }
      owners[k].conv = owners[k].conv.filter((c) => c.amt > 0.5);
      return amt - rem;
    };
    // Roth ordering rules: contributions -> conversions (FIFO) -> earnings
    const takeRoth = (k, amt, allowPenalty) => {
      const o = owners[k];
      let rem = Math.min(amt, o.roth);
      let got = 0;
      const old = is595(k);
      const fromContrib = Math.min(rem, o.rothContrib);
      o.rothContrib -= fromContrib;
      rem -= fromContrib;
      got += fromContrib;
      if (rem > 0) {
        const fromSeasoned = reduceConv(k, Math.min(rem, seasonedConv(k)), true);
        rem -= fromSeasoned;
        got += fromSeasoned;
      }
      if (rem > 0 && (old || allowPenalty)) {
        const fromUnseasoned = reduceConv(k, Math.min(rem, totalConv(k)), false);
        if (!old) rothPenaltyIncome += fromUnseasoned;
        rem -= fromUnseasoned;
        got += fromUnseasoned;
        const earnings = Math.max(0, o.roth - got - o.rothContrib - totalConv(k));
        const fromEarn = Math.min(rem, earnings);
        if (!old && fromEarn > 0) {
          rothEarningsTaxable += fromEarn;
          rothPenaltyIncome += fromEarn;
        }
        rem -= fromEarn;
        got += fromEarn;
      }
      o.roth -= got;
      wdRoth += got;
      return got;
    };
    const pullFromRoth = (amt, allowPenalty = false) => {
      if (amt <= 0) return 0;
      let got = 0;
      const ks = ['P', 'S'].filter((k) => owners[k].roth > 0);
      // Penalty/tax-free portions first across owners
      const freeTot = ks.reduce((s2, k) => s2 + rothFree(k), 0);
      if (freeTot > 0) {
        const take = Math.min(freeTot, amt);
        for (const k of ks) {
          const f = rothFree(k);
          if (f > 0) got += takeRoth(k, take * (f / freeTot), false);
        }
      }
      if (allowPenalty && got < amt) {
        for (const k of ks) {
          if (got >= amt) break;
          got += takeRoth(k, amt - got, true);
        }
      }
      return got;
    };
    let wdHsaShoebox = 0;
    let wdHeloc = 0;
    const helocMaxRoom = Math.max(0, Math.max(0, primVal - primMort) * 0.7 - helocBalance);
    const pullFromHsa = (amt) => {
      if (amt <= 0 || hsa <= 0) return 0;
      const pull = Math.min(hsa, amt);
      const curYrRoom = Math.max(0, healthcareTotal + irmaaCost - wdHsaQualified);
      const fromCurYr = Math.min(pull, curYrRoom);
      const fromShoebox = Math.min(pull - fromCurYr, hsaShoebox);
      hsaShoebox -= fromShoebox;
      wdHsaShoebox += fromShoebox;
      cumHsaShoeboxReal += fromShoebox / inflFactor;
      const q = fromCurYr + fromShoebox;
      const nq = pull - q;
      hsa -= pull;
      wdHsa += pull;
      wdHsaQualified += q;
      if (nq > 0) {
        hsaNonQualified += nq;
        const youngest = Math.min(pAlive ? pAge : 999, sAlive ? sAge : 999);
        if (youngest < 65) hsaNonQualifiedUnder65 += nq;
      }
      return pull;
    };

    for (let pass = 0; pass < 10; pass++) {
      if (netNeed > 1) {
        let rem = netNeed;

        // Independent Layer 2: 3-Bucket Downturn Shield taps Cash first during bear markets (>5% equity drop)
        if (threeBucketShield && isDownMarket) {
          rem -= pullFromCash(rem);
        }

        // Independent Layer 1: Account Drawdown Order (WHERE to pull from) — penalty-free sources only
        if (rem > 1) {
          const pullShoebox = () => {
            if (hsaShoebox <= 0 || hsa <= 0) return 0;
            const avail = Math.min(rem, hsa, hsaShoebox + Math.max(0, healthcareTotal + irmaaCost - wdHsaQualified));
            return pullFromHsa(avail);
          };

          if (helocAcaBridge && isAcaMarketplaceYear) {
            // HELOC ACA-Cliff Arbitrage: exhaust $0-MAGI sources & within-cliff brokerage room, then borrow HELOC before breaching 400% FPL
            const acaCliffTarget = Math.max(0, acaRes.fpl400 - (Number(plan.strategy.acaBuffer) || 2000) * inflFactor);
            const magiRoom = Math.max(0, acaCliffTarget - taxRes.acaMagi);
            const brokGainRatio = brokerage > 0 ? Math.max(0, 1 - Math.min(1, brokerageBasis / brokerage)) : 0.4;
            const maxBrokBelowCliff = brokGainRatio > 0.01 ? magiRoom / brokGainRatio : rem;
            rem -= pullFromCash(rem);
            rem -= pullShoebox();
            rem -= pullFromRoth(rem);
            if (rem > 1 && maxBrokBelowCliff > 1) {
              rem -= pullFromBrokerage(Math.min(rem, maxBrokBelowCliff));
            }
            if (rem > 1 && helocMaxRoom - wdHeloc > 1) {
              const borrow = Math.min(rem, helocMaxRoom - wdHeloc);
              wdHeloc += borrow;
              helocBalance += borrow;
              primaryEquity = Math.max(0, primVal - primMort - helocBalance);
              rem -= borrow;
            }
            // Fallbacks only if HELOC borrowing room is exhausted
            rem -= pullFromBrokerage(rem);
            rem -= pullFromPreTax(rem);
          } else if (drawdownOrder === 'aca_aware' && isAcaMarketplaceYear) {
            // Pre-65 ACA MAGI minimization: Cash (0 MAGI) -> HSA Shoebox (0 MAGI) -> Brokerage (only gain hits MAGI) -> Roth basis (0 MAGI) -> Pre-Tax last
            rem -= pullFromCash(rem);
            rem -= pullShoebox();
            rem -= pullFromBrokerage(rem);
            rem -= pullFromRoth(rem);
            rem -= pullFromPreTax(rem);
          } else if (drawdownOrder === 'bracket_fill' || (drawdownOrder === 'aca_aware' && !isAcaMarketplaceYear)) {
            // Bracket-Fill: pull Pre-Tax up to the 12% federal bracket ceiling before tapping Brokerage/Roth
            const room12 = Math.max(
              0,
              getBracketCeiling(0.12, filingStatus, taxIdx, taxYear) +
                taxRes.stdDed -
                (ordinaryBase() + iraBase() + taxRes.taxableSs)
            );
            rem -= pullFromPreTax(Math.min(rem, room12));
            rem -= pullFromBrokerage(rem);
            rem -= pullFromCash(rem);
            if (isAcaMarketplaceYear) rem -= pullShoebox();
            rem -= pullFromPreTax(rem);
            rem -= pullFromRoth(rem);
          } else if (drawdownOrder === 'pro_rata') {
            // Pro-Rata Blended: split proportionally across Taxable Brokerage & Pre-Tax to smooth RMD spikes
            const freePre = preTaxAvailable(false);
            const comb = brokerage + freePre;
            if (comb > 1) {
              const brokShare = brokerage / comb;
              const wantBrok = rem * brokShare;
              const wantPre = rem - wantBrok;
              rem -= pullFromBrokerage(wantBrok);
              rem -= pullFromPreTax(wantPre);
            }
            rem -= pullFromBrokerage(rem);
            rem -= pullFromCash(rem);
            if (isAcaMarketplaceYear) rem -= pullShoebox();
            rem -= pullFromPreTax(rem);
            rem -= pullFromRoth(rem);
          } else {
            // Standard Sequential: Taxable Brokerage -> Cash -> Pre-Tax -> Roth
            rem -= pullFromBrokerage(rem);
            rem -= pullFromCash(rem);
            if (isAcaMarketplaceYear) rem -= pullShoebox();
            rem -= pullFromPreTax(rem);
            rem -= pullFromRoth(rem);
          }
        }

        // Last resorts (early-withdrawal penalty aware): qualified HSA (incl. shoebox) -> penalized Pre-Tax -> Roth earnings -> non-qualified HSA
        if (rem > 1 && hsa > 0) {
          const qualifiedRoom = Math.max(0, healthcareTotal + irmaaCost - wdHsaQualified) + hsaShoebox;
          rem -= pullFromHsa(Math.min(rem, qualifiedRoom));
        }
        if (rem > 1) rem -= pullFromPreTax(rem, true);
        if (rem > 1) rem -= pullFromRoth(rem, true);
        if (rem > 1) rem -= pullFromHsa(rem);
      }

      const prevTax = taxRes.totalTax;
      const prevAcaPrem = acaRes.premium;
      taxRes = runAnnualTaxes();

      // Re-evaluate ACA 400% FPL Cliff & Subsidy on TRUE FINAL ACA MAGI (incl. conversions, IRA pulls, gains, untaxed SS)
      acaRes = calcAcaAnnualCost({ ...acaArgs, magi: taxRes.acaMagi });
      healthcareTotal = (baselineHealthBase + medicareBase + acaRes.premium + ltcExpense + ltcPremium) * healthMult;
      totalLivingOutflow =
        essentialBase +
        discretionaryBase +
        dependentCost +
        oneTimeCost +
        primMortgageOutflow +
        helocPaydown +
        healthcareTotal +
        irmaaCost;

      // baseCashIn already contains HSA pulled before the loop; add only HSA pulled inside the loop & any HELOC bridge
      const totalCashProvided = baseCashIn + wdBrokerage + wdCash + wdPreTax + wdRoth + (wdHsa - hsaEarly) + wdHeloc;
      netNeed = totalLivingOutflow + taxRes.totalTax - totalCashProvided;
      const spendableLeft = preTotal() + rothTotal() + brokerage + cash + hsa;
      if (
        (Math.abs(taxRes.totalTax - prevTax) < 25 && Math.abs(acaRes.premium - prevAcaPrem) < 25 && netNeed <= 25) ||
        spendableLeft <= 1
      ) {
        break;
      }
    }
    if (wdHeloc > 0) helocTotalBorrowedReal += wdHeloc / inflFactor;

    // 9b. Tax-gain harvesting in the 0% federal LTCG bracket: sell & rebuy appreciated shares to reset basis.
    //     Skipped while pre-65 retirees rely on ACA subsidies; capped below the IRMAA Tier-1 cliff from age 63.
    //     State tax on the harvested gain (if any) is paid from Cash/Brokerage.
    let harvestedGain = 0;
    let harvestStateTax = 0;
    const acaSensitive = isRetired && ((pAlive && pAge < 65) || (sAlive && sAge < 65));
    if (ltcgHarvest && !acaSensitive && brokerage > brokerageBasis + 500) {
      const ltcgBr = tbl.ltcgBrackets[filingStatus] || tbl.ltcgBrackets.mfj;
      const zeroCeil = ltcgBr[0].max * taxIdx;
      let room = zeroCeil - taxRes.taxableOrdinary - taxRes.taxableLtcg;
      if ((pAlive && pAge >= 63) || (sAlive && sAge >= 63)) {
        const tiers = tbl.irmaa[filingStatus] || tbl.irmaa.mfj;
        room = Math.min(room, tiers[0].max * taxIdx - taxRes.magi - (Number(plan.strategy.irmaaBuffer) || 4000));
      }
      harvestedGain = Math.max(0, Math.min(room, brokerage - brokerageBasis));
      if (harvestedGain > 500) {
        brokerageBasis += harvestedGain;
        harvestStateTax = harvestedGain * (taxRes.stateMarginalRate || 0) * taxMult;
        taxRes = {
          ...taxRes,
          agi: taxRes.agi + harvestedGain,
          magi: taxRes.magi + harvestedGain,
          acaMagi: taxRes.acaMagi + harvestedGain,
          taxableLtcg: taxRes.taxableLtcg + harvestedGain,
          stateTax: taxRes.stateTax + harvestStateTax,
          totalTax: taxRes.totalTax + harvestStateTax,
        };
        const fromCash = Math.min(cash, harvestStateTax);
        cash -= fromCash;
        brokerage = Math.max(0, brokerage - (harvestStateTax - fromCash));
        totalHarvestedReal += harvestedGain / inflFactor;
      } else {
        harvestedGain = 0;
      }
    }

    // Reinvest surplus into brokerage (or top up Cash bucket in good years for 3-Bucket Shield)
    let surplusReinvested = 0;
    let shortfall = 0;
    if (netNeed < -1) {
      surplusReinvested = -netNeed;
      if (threeBucketShield && !isDownMarket && cash < totalLivingOutflow * 2.0) {
        const toCash = Math.min(surplusReinvested, totalLivingOutflow * 2.0 - cash);
        cash += toCash;
        const remSurplus = surplusReinvested - toCash;
        brokerage += remSurplus;
        brokerageBasis += remSurplus;
      } else {
        brokerage += surplusReinvested;
        brokerageBasis += surplusReinvested;
      }
    } else if (netNeed > 100 && preTotal() + rothTotal() + brokerage + cash + hsa < 100) {
      shortfall = netNeed;
      shortfallYears++;
      totalShortfallReal += shortfall / inflFactor;
      if (depletedAge === null) {
        depletedAge = pAge;
        depletedSpouseAge = hasSpouse ? sAge : null;
      }
    }

    // Exact net spendable cash flow before market return (captures working contribs, match, real estate proceeds, surplus, minus all withdrawals/RMDs/QCDs)
    const preReturnSpendable = preTotal() + rothTotal() + brokerage + cash + hsa;
    const spendableNetFlowNom = preReturnSpendable - startPortfolio;

    // 10. Compound investment buckets for the year (dividends/interest are part of total return and taxed above)
    for (const k of ['P', 'S']) {
      owners[k].pre = Math.max(0, owners[k].pre * (1 + preRet));
      owners[k].roth = Math.max(0, owners[k].roth * (1 + rothHsaRet));
    }
    hsa = Math.max(0, hsa * (1 + rothHsaRet));
    const brokIncomeReinvested = Math.max(0, brokerage) * (mixBrok.equity * divYield + mixBrok.bond * bondYield + mixBrok.cash * Math.max(0, cashRet));
    brokerage = Math.max(0, brokerage * (1 + brokRet));
    brokerageBasis += brokIncomeReinvested; // reinvested (already-taxed) dividends & interest add to basis
    brokerageBasis = Math.min(brokerageBasis, brokerage * 1.5 + 1);
    cash = Math.max(0, cash * (1 + cashBucketRet));
    earmarked = Math.max(0, earmarked * (1 + blendedRet));

    // Rebalance Cash reserve during strong equity years for 3-Bucket Shield
    if (threeBucketShield && isRetired && !isDownMarket && eqRet > 0.06) {
      const targetCash = Math.min(brokerage * 0.35, totalLivingOutflow * 1.8);
      if (cash < targetCash && brokerage > 0) {
        const refill = Math.min(brokerage * 0.12, targetCash - cash);
        brokerage -= refill;
        brokerageBasis = Math.max(0, brokerageBasis * (brokerage / Math.max(1, brokerage + refill)));
        cash += refill;
      }
    }

    const preTax = preTotal();
    const roth = rothTotal();
    magiHistory.push(taxRes.magi);
    cumTaxesReal += taxRes.totalTax / inflFactor;
    cumIrmaaReal += irmaaCost / inflFactor;
    cumTaxesNom += taxRes.totalTax;
    cumIrmaaNom += irmaaCost;
    cumFedReal += taxRes.federalTax / inflFactor;
    cumStateReal += taxRes.stateTax / inflFactor;
    cumFedNom += taxRes.federalTax;
    cumStateNom += taxRes.stateTax;
    cumPenaltyReal += (taxRes.earlyWdPenalty || 0) / inflFactor;
    cumAcaPremiumReal += (acaRes.premium || 0) / healthInflFactor;
    if (irmaaRes.tier > 0) irmaaYears++;

    const endSpendable = preTax + roth + brokerage + cash + hsa;
    const endNetWorth = endSpendable + earmarked + primaryEquity + totalRentalEquity;

    // Bucket-1 (Bonds + Cash) Years-of-Shortfall & Opportunistic 5-8 Yr Rebalancing Guardrails
    const nonPortIncome = salaries + ssGross + Math.max(0, netRentalCashFlow) + totalPassiveIncome;
    const annualPortfolioShortfall = Math.max(0, totalLivingOutflow + taxRes.totalTax - nonPortIncome);
    const netPortfolioDraw = Math.max(
      0,
      wdBrokerage + wdCash + wdPreTax + wdRoth + wdHsa + actualTaxableRmd + seppAmount - surplusReinvested
    );
    let rebalanceAction = 'hold';
    if (rebalanceMode === 'shortfall_guardrails' && isRetired && endSpendable > 0) {
      const prevSafeDollars = bucket1Dollars !== null ? bucket1Dollars : startPortfolio * (mix.bond + mix.cash);
      const safeBlendDenom = Math.max(1e-6, mix.bond + mix.cash);
      const safeRet = (mix.bond * bondRet + mix.cash * cashRet) / safeBlendDenom;
      let nextSafe =
        eqRet < 0.04
          ? Math.max(0, prevSafeDollars * (1 + safeRet) - netPortfolioDraw)
          : Math.max(0, prevSafeDollars * (1 + safeRet) - netPortfolioDraw * (mix.bond + mix.cash));
      if (annualPortfolioShortfall > 100) {
        const yrsCovered = nextSafe / annualPortfolioShortfall;
        if (yrsCovered <= shortfallLowerYrs) {
          if (eqRet >= 0.04) {
            nextSafe = Math.min(endSpendable * 0.60, shortfallRefillYrs * annualPortfolioShortfall);
            rebalanceAction = 'refill_to_7yr';
          } else {
            rebalanceAction = 'hold_crash';
          }
        } else if (yrsCovered >= shortfallUpperYrs) {
          nextSafe = Math.max(endSpendable * 0.08, shortfallTrimYrs * annualPortfolioShortfall);
          rebalanceAction = 'trim_to_6yr';
        }
        bucket1Dollars = Math.min(endSpendable * 0.65, Math.max(endSpendable * 0.05, nextSafe));
      } else {
        bucket1Dollars = endSpendable * (baseMix.bond + baseMix.cash);
      }
    }
    const bucket1Pct = Math.round((mix.bond + mix.cash) * 1000) / 10;
    const bucket1Years =
      annualPortfolioShortfall > 100
        ? Math.min(99, Math.round(((endSpendable * (mix.bond + mix.cash)) / annualPortfolioShortfall) * 10) / 10)
        : 99;
    const bucket1Zone = getBucket1ZoneThresholds(pAge).zoneForPct(bucket1Pct);

    rows.push({
      year,
      taxYear,
      age: pAge,
      spouseAge: hasSpouse ? sAge : null,
      primaryAlive: pAlive,
      spouseAlive: sAlive,
      inflFactor,
      filingStatus,
      state: activeState,
      isRetired,
      startSpendable: startPortfolio,
      spendableNetFlowNom,
      // Income sources (nominal)
      salaries,
      primarySalary: pSalary,
      spouseSalary: sSalary,
      ssGross,
      primarySsGross: pSsGross,
      spouseSsGross: sSsGross,
      ssEarningsTestWithheld,
      netRentalCashFlow,
      passiveIncome: totalPassiveIncome,
      annuityIncome,
      harvestedGain,
      qualifiedDividends,
      interestIncome,
      wdPreTax: actualTaxableRmd + seppAmount + wdPreTax,
      wdPreTaxPenalized,
      rmdRequired,
      taxableRmd,
      seppAmount,
      qcdAmount,
      wdBrokerage,
      realizedBrokLtcg,
      wdCash,
      wdRoth,
      rothEarningsTaxable,
      wdHsa,
      hsaNonQualified,
      rothConversion,
      rothAudit,
      depreciationRecapture,
      // Outflows (nominal)
      essentialSpending: essentialBase + dependentCost + primMortgageOutflow,
      discretionarySpending: discretionaryBase + oneTimeCost,
      healthcareTotal,
      baselineHealthBase,
      medicareBase,
      acaCoveredAdults: bridgeAdults,
      medicareEnrolledCount: medicareCount,
      irmaaCost,
      irmaaTier: irmaaRes.tier,
      irmaaNextCliff: irmaaRes.nextCliff,
      federalTax: taxRes.federalTax,
      stateTax: taxRes.stateTax,
      earlyWdPenalty: taxRes.earlyWdPenalty,
      seniorBonusDeduction: taxRes.seniorBonusDeduction,
      stdDed: taxRes.stdDed,
      taxableOrdinary: taxRes.taxableOrdinary,
      agi: taxRes.agi,
      niit: taxRes.niit,
      stateRetirementExclusion: taxRes.stateRetirementExclusion,
      stateMarginalRate: taxRes.stateMarginalRate,
      stateEffectiveRate: taxRes.stateEffectiveRate,
      combinedMarginalRate: taxRes.combinedMarginalRate,
      ltcgMarginalRate: taxRes.ltcgMarginalRate,
      totalTax: taxRes.totalTax,
      cumTaxPlusIrmaaReal: cumTaxesReal + cumIrmaaReal,
      cumTaxPlusIrmaaNom: cumTaxesNom + cumIrmaaNom,
      annualTaxPlusIrmaaReal: (taxRes.totalTax + irmaaCost) / inflFactor,
      annualTaxPlusIrmaaNom: taxRes.totalTax + irmaaCost,
      marginalRate: taxRes.marginalRate,
      effectiveRate: taxRes.effectiveRate,
      magi: taxRes.magi,
      acaMagi: taxRes.acaMagi,
      acaHouseholdSize: acaRes.householdSize,
      acaFpl400: acaRes.fpl400,
      acaFplPct: acaRes.fplPct,
      acaOverCliff: acaRes.overCliff,
      acaSubsidy: acaRes.subsidy,
      acaPremium: acaRes.premium,
      acaBenchmark: acaRes.benchmark,
      isAcaMarketplaceYear,
      guardrailAction,
      guardrailSpendMult: spendingPolicy === 'risk_based_guardrails' ? rbgSpendMult : gkSpendingMult,
      guardrailSuccessPct,
      surplusReinvested,
      shortfall,
      inLtcShock,
      // Ending Balances (nominal)
      preTax,
      preTaxPrimary: owners.P.pre,
      preTaxSpouse: owners.S.pre,
      roth,
      rothPrimary: owners.P.roth,
      rothSpouse: owners.S.roth,
      rothBasisRemaining: owners.P.rothContrib + owners.S.rothContrib + totalConv('P') + totalConv('S'),
      brokerage,
      brokerageBasis,
      cash,
      hsa,
      earmarked,
      endSpendable,
      primaryEquity,
      totalRentalEquity,
      endNetWorth,
      mix,
      ssColaAppliedRate: ssColaMode === 'custom' ? (Number.isFinite(ssColaRate) ? ssColaRate : yrCpi) : yrCpi,
      wdHsaShoebox,
      wdHeloc,
      helocBalance,
      helocPaydown,
      portfolioShortfall: annualPortfolioShortfall,
      bucket1Pct,
      bucket1Years,
      bucket1Zone,
      rebalanceAction,
      returns: { eq: eqRet, bond: bondRet, cash: cashRet, blended: blendedRet },
    });
  }

  const last = rows[rows.length - 1] || {
    inflFactor: 1,
    preTax: 0,
    roth: 0,
    brokerage: 0,
    cash: 0,
    hsa: 0,
    earmarked: 0,
    endSpendable: 0,
    primaryEquity: 0,
    totalRentalEquity: 0,
    endNetWorth: 0,
    state: hh.retirementState || hh.state,
    year: startYear,
    taxYear: getTaxTableYear(startYear),
  };

  // Estate taxes at second death: federal 40% above the (portable) exemption, plus state estate/inheritance tax
  const lastTaxYear = last.taxYear || getTaxTableYear(last.year ?? startYear);
  const lastTbl = getTaxTable(lastTaxYear);
  const exemptionPerPerson =
    (Number(lastTbl?.estateExemptionPerPerson) || 15000000) *
    idxFor(inflHist, inflBase, lastTaxYear, last.inflFactor, Math.max(0, rows.length - 1));
  const fedExemption = exemptionPerPerson * (hasSpouse ? 2 : 1);
  const grossEstate = Math.max(0, last.endNetWorth);
  const federalEstateTax = Math.max(0, grossEstate - fedExemption) * 0.4;
  const stateEstateIdx = idxFor(
    inflHist,
    inflBase,
    getStateScheduleBaseYear(lastTaxYear, last.state),
    last.inflFactor,
    Math.max(0, rows.length - 1)
  );
  const stateEstateTax = calcStateEstateTax(last.state, grossEstate, stateEstateIdx, lastTaxYear);
  const estateTaxTotal = federalEstateTax + stateEstateTax;

  // SECURE 2.0 10-Year Rule Heir After-Tax Inheritance Valuation
  const heirRate = Number(hh.heirMarginalRate) || 0.32;
  const heirPreTaxAfterTax = last.preTax * (1 - heirRate);
  // Roth (10 yrs tax-free), Brokerage & Real Estate (step-up in basis), Cash, Earmarked
  // HSA inherited by non-spouse is taxable at heir marginal rate
  const heirHsaAfterTax = last.hsa * (1 - heirRate);
  const heirTaxFreeOrSteppedUp =
    last.roth + last.brokerage + last.cash + last.earmarked + last.primaryEquity + last.totalRentalEquity;
  const heirAfterTaxNominal = Math.max(0, heirPreTaxAfterTax + heirHsaAfterTax + heirTaxFreeOrSteppedUp - estateTaxTotal);
  const heirAfterTaxReal = heirAfterTaxNominal / last.inflFactor;
  const heirTaxFreeSharePct =
    heirAfterTaxNominal > 0 ? Math.min(100, Math.round((Math.max(0, heirTaxFreeOrSteppedUp - estateTaxTotal) / heirAfterTaxNominal) * 100)) : 100;

  const rowAt75 = rows.find((r) => r.age >= 75) || last;
  const preTaxAt75Real = Math.round((Number(rowAt75?.preTax) || 0) / Math.max(0.1, Number(rowAt75?.inflFactor) || 1));

  return {
    rows,
    summary: {
      survived: shortfallYears === 0,
      shortfallYears,
      depletedAge,
      depletedSpouseAge,
      finalAge: last.age ?? pLon,
      finalYear: last.year ?? startYear,
      baseYear: startYear,
      projectionBasis: useMedianPath ? 'median' : 'average',
      totalShortfallReal: Math.round(totalShortfallReal),
      preTaxAt75Real,
      endingPortfolioNominal: Math.round(last.endSpendable),
      endingPortfolioReal: Math.round(last.endSpendable / last.inflFactor),
      endingNetWorthNominal: Math.round(last.endNetWorth),
      endingNetWorthReal: Math.round(last.endNetWorth / last.inflFactor),
      endingPreTaxReal: Math.round(last.preTax / last.inflFactor),
      endingRothReal: Math.round(last.roth / last.inflFactor),
      endingBrokerageReal: Math.round(last.brokerage / last.inflFactor),
      endingCashReal: Math.round(last.cash / last.inflFactor),
      endingHsaReal: Math.round(last.hsa / last.inflFactor),
      endingEarmarkedReal: Math.round(last.earmarked / last.inflFactor),
      endingPrimaryEquityReal: Math.round(last.primaryEquity / last.inflFactor),
      endingRentalEquityReal: Math.round(last.totalRentalEquity / last.inflFactor),
      heirTaxRatePct: Math.round(heirRate * 100),
      heirPreTaxAfterTaxReal: Math.round(heirPreTaxAfterTax / last.inflFactor),
      heirPreTaxTaxPaidReal: Math.round((last.preTax * heirRate) / last.inflFactor),
      heirHsaAfterTaxReal: Math.round(heirHsaAfterTax / last.inflFactor),
      heirHsaTaxPaidReal: Math.round((last.hsa * heirRate) / last.inflFactor),
      federalEstateTaxReal: Math.round(federalEstateTax / last.inflFactor),
      stateEstateTaxReal: Math.round(stateEstateTax / last.inflFactor),
      estateTaxReal: Math.round(estateTaxTotal / last.inflFactor),
      lifetimeTaxesReal: Math.round(cumTaxesReal),
      lifetimeFedTaxReal: Math.round(cumFedReal),
      lifetimeStateTaxReal: Math.round(cumStateReal),
      lifetimeIrmaaReal: Math.round(cumIrmaaReal),
      lifetimePenaltyReal: Math.round(cumPenaltyReal),
      lifetimeAcaPremiumReal: Math.round(cumAcaPremiumReal),
      lifetimeTaxPlusIrmaaReal: Math.round(cumTaxesReal + cumIrmaaReal),
      lifetimeFedTaxNominal: Math.round(cumFedNom),
      lifetimeStateTaxNominal: Math.round(cumStateNom),
      lifetimeIrmaaNominal: Math.round(cumIrmaaNom),
      lifetimeTaxPlusIrmaaNominal: Math.round(cumTaxesNom + cumIrmaaNom),
      irmaaYears,
      totalRothConvertedReal: Math.round(totalRothConvertedReal),
      totalHarvestedGainReal: Math.round(totalHarvestedReal),
      totalHsaShoeboxReal: Math.round(cumHsaShoeboxReal),
      totalHelocBorrowedReal: Math.round(helocTotalBorrowedReal),
      totalHelocInterestReal: Math.round(helocTotalInterestReal),
      endingHelocBalanceReal: Math.round((last.helocBalance || 0) / last.inflFactor),
      ssColaMode,
      taxLawScenario,
      heirAfterTaxNominal: Math.round(heirAfterTaxNominal),
      heirAfterTaxReal: Math.round(heirAfterTaxReal),
      heirTaxFreeSharePct,
      finalInflFactor: last.inflFactor,
    },
  };
}
