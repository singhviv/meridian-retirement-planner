import {
  BASE_YEAR,
  MEDICARE_BASE_ANNUAL_2026,
  PRIMARY_HOME_CG_EXCLUSION,
  QCD_ANNUAL_LIMIT_2026,
  getAgeFromDob,
  getFpl2026,
  getRmdDivisor,
  getRmdStartAge,
} from '../data/taxTables2026.js';
import { getStateInfo } from '../data/stateData.js';
import { MARKET_ASSUMPTIONS, HISTORICAL_CRASHES } from '../data/historicalReturns.js';
import { getEffectiveAccounts, getOperatingExpenseTotal, resolveWithdrawalConfig } from '../data/defaults.js';
import { getAnnualSsBenefit, getSsAdjustmentFactor } from './socialSecurity.js';
import {
  computeAnnualTaxes,
  computeRothHeadroom,
  calcIrmaa,
  calcAcaAnnualCost,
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

// Compute Equity/Bond/Cash mix for a given year including Bond Tent & Maintain-Until-Age
export function getPortfolioMixForAge(plan, primaryAge) {
  const pf = plan.portfolio;
  const retireAge = Number(plan.household.primary.retireAge) || 60;
  const maintainUntil = Number(pf.maintainUntilAge) || 80;

  let eq = Number(pf.currentEquityPct) || 70;
  let bond = Number(pf.currentBondPct) || 25;
  let cash = Number(pf.currentCashPct) || 5;

  if (primaryAge >= retireAge) {
    eq = Number(pf.targetEquityPct) || 60;
    bond = Number(pf.targetBondPct) || 35;
    cash = Number(pf.targetCashPct) || 5;
  }

  if (primaryAge > maintainUntil) {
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
  };
}

// Unified deterministic annual retirement cash-flow, tax, RMD, Roth, and net-worth projection
// Optional overrides:
//   annualReturns: [{ eq, bond, cash, cpi }] (used by Monte Carlo and Historical Crash Replays)
//   rothPolicyOverride, rothTaxSourceOverride, withdrawalOverride, ltcShockOverride, widowAgeOverride
export function runProjection(plan, options = {}) {
  const hh = plan.household;
  const p = hh.primary;
  const s = hh.spouse;
  const hasSpouse = !!hh.includeSpouse;

  const pStartAge = getAgeFromDob(p.dob, BASE_YEAR);
  const sStartAge = hasSpouse ? getAgeFromDob(s.dob, BASE_YEAR) : pStartAge;
  const pRetAge = Number(p.retireAge) || 60;
  const sRetAge = hasSpouse ? Number(s.retireAge) || 58 : pRetAge;
  const pLon = Math.max(pStartAge + 5, Number(p.longevityAge) || 92);
  const sLon = hasSpouse ? Math.max(sStartAge + 5, Number(s.longevityAge) || 95) : pLon;

  const pRmdStart = getRmdStartAge(p.dob);
  const sRmdStart = hasSpouse ? getRmdStartAge(s.dob) : 75;

  const horizonYears = Math.max(pLon - pStartAge, hasSpouse ? sLon - sStartAge : 0) + 1;
  const inflBase = Number(plan.expenses.inflationRate) || 0.025;
  const healthInflBase = Number(plan.expenses.healthcareInflation) || 0.052;
  const returnShift = Number(plan.portfolio.returnShift) || 0;

  const rothPolicy = options.rothPolicyOverride ?? plan.strategy.rothPolicy ?? 'none';
  const rothTaxSource = options.rothTaxSourceOverride ?? plan.strategy.rothTaxSource ?? 'brokerage';
  const wdCfg = resolveWithdrawalConfig(plan, options);
  const { drawdownOrder, threeBucketShield, spendingPolicy } = wdCfg;
  const rbgCfg = normalizeRiskGuardrails(wdCfg.riskGuardrails);
  const simulateLtcShock = options.ltcShockOverride ?? !!plan.strategy.simulateLtcShock;
  const widowAtPrimaryAge = options.widowAgeOverride ?? null;

  // Build remaining-horizon Risk-Based Guardrails context from fixed-spending baseline when enabled
  let rbgCtx = options._rbgCtx || null;
  if (spendingPolicy === 'risk_based_guardrails' && !rbgCtx && !options._skipGuardrailPrepass) {
    const fixedPrepass = runProjection(plan, {
      ...options,
      spendingPolicyOverride: 'fixed',
      annualReturns: undefined,
      _skipGuardrailPrepass: true,
    });
    rbgCtx = buildRiskGuardrailContext(plan, fixedPrepass.rows, 140);
  }

  const effAcc = getEffectiveAccounts(plan);
  let preTax = effAcc.preTax;
  let roth = effAcc.roth;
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

  let inflFactor = 1.0;
  let healthInflFactor = 1.0;
  let cumTaxesReal = 0;
  let cumIrmaaReal = 0;
  let cumTaxesNom = 0;
  let cumIrmaaNom = 0;
  let cumFedReal = 0;
  let cumStateReal = 0;
  let cumFedNom = 0;
  let cumStateNom = 0;
  let irmaaYears = 0;
  let totalRothConvertedReal = 0;
  let shortfallYears = 0;
  let totalShortfallReal = 0;
  let depletedAge = null;
  let depletedSpouseAge = null;

  // Dynamic spending guardrail trackers (Guyton-Klinger & Risk-Based Guardrails)
  let gkInitialRate = null;
  let gkSpendingMult = 1.0;
  let rbgSpendMult = 1.0;

  // Pre-compute Social Security annual real base benefits
  const pSsOwnReal = getAnnualSsBenefit(p.ssFraMonthly, p.ssClaimAge);
  const sSsOwnReal = hasSpouse ? getAnnualSsBenefit(s.ssFraMonthly, s.ssClaimAge) : 0;
  const pSpousalBoostReal = hasSpouse
    ? Math.max(0, s.ssFraMonthly * 0.5 - p.ssFraMonthly) * 12 * Math.min(1, getSsAdjustmentFactor(p.ssClaimAge))
    : 0;
  const sSpousalBoostReal = hasSpouse
    ? Math.max(0, p.ssFraMonthly * 0.5 - s.ssFraMonthly) * 12 * Math.min(1, getSsAdjustmentFactor(s.ssClaimAge))
    : 0;

  for (let i = 0; i < horizonYears; i++) {
    const year = BASE_YEAR + i;
    const pAge = pStartAge + i;
    const sAge = sStartAge + i;
    const pAlive = pAge <= pLon;
    const sAlive = hasSpouse && sAge <= sLon && (widowAtPrimaryAge === null || pAge < widowAtPrimaryAge);
    if (!pAlive && !sAlive) break;

    const customRet = options.annualReturns?.[i];
    const yrCpi = customRet ? customRet.cpi : inflBase;
    if (i > 0) {
      inflFactor *= 1 + yrCpi;
      healthInflFactor *= 1 + (yrCpi + Math.max(0, healthInflBase - inflBase));
    }

    const filingStatus = pAlive && sAlive && hh.filingStatus === 'mfj' ? 'mfj' : 'single';
    const isRetired = (!pAlive || pAge >= pRetAge) && (!sAlive || sAge >= sRetAge);
    const yearsInRet = Math.max(0, pAge - pRetAge);
    const activeState = isRetired ? (hh.retirementState || hh.state) : hh.state;
    const stInfo = getStateInfo(activeState);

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

    if (pWorking) {
      preTaxContrib += (Number(p.contribPreTax) || 0) * inflFactor;
      empMatch += (Number(p.employerMatch) || 0) * inflFactor;
      rothContrib += (Number(p.contribRoth) || 0) * inflFactor;
      brokContrib += (Number(p.contribBrokerage) || 0) * inflFactor;
      if (pAge < 65) hsaContrib += (Number(p.contribHsa) || 0) * inflFactor;
    }
    if (sWorking) {
      preTaxContrib += (Number(s.contribPreTax) || 0) * inflFactor;
      empMatch += (Number(s.employerMatch) || 0) * inflFactor;
      rothContrib += (Number(s.contribRoth) || 0) * inflFactor;
      brokContrib += (Number(s.contribBrokerage) || 0) * inflFactor;
      if (sAge < 65) hsaContrib += (Number(s.contribHsa) || 0) * inflFactor;
    }
    if (!isRetired) {
      preTaxContrib += effAcc.extraContrib.preTax * inflFactor;
      rothContrib += effAcc.extraContrib.roth * inflFactor;
      brokContrib += effAcc.extraContrib.brokerage * inflFactor;
      cashContrib += effAcc.extraContrib.cash * inflFactor;
      hsaContrib += effAcc.extraContrib.hsa * inflFactor;
      earmarkedContrib += effAcc.extraContrib.earmarked * inflFactor;
    }

    // 2. Social Security (inflation-indexed COLA — tracked individually & combined)
    let pSsGross = 0;
    let sSsGross = 0;
    if (pAlive && sAlive) {
      const pClaim = pAge >= p.ssClaimAge;
      const sClaim = sAge >= s.ssClaimAge;
      if (pClaim) pSsGross = (pSsOwnReal + (sClaim ? pSpousalBoostReal : 0)) * inflFactor;
      if (sClaim) sSsGross = (sSsOwnReal + (pClaim ? sSpousalBoostReal : 0)) * inflFactor;
    } else if (pAlive) {
      if (pAge >= p.ssClaimAge) {
        pSsGross = (hasSpouse ? Math.max(pSsOwnReal, sSsOwnReal) : pSsOwnReal) * inflFactor;
      }
    } else if (sAlive) {
      if (sAge >= s.ssClaimAge) {
        sSsGross = Math.max(pSsOwnReal, sSsOwnReal) * inflFactor;
      }
    }
    const ssGross = pSsGross + sSsGross;

    // 3. Rental properties: gross rent, operating expenses, mortgage amortization, optional sale
    let netRentalCashFlow = 0;
    let taxableRentalIncome = 0;
    let realEstateSaleLtcg = 0;
    let realEstateSaleNetProceeds = 0;
    let totalRentalEquity = 0;

    for (const r of rentalsState) {
      if (r.sold) continue;
      if (i > 0) {
        r.curVal *= 1 + (Number(r.appreciationRate) || 0.03);
      }

      // Check optional rental sale age
      if (r.sellAge > 0 && pAge === Number(r.sellAge)) {
        const sellingCosts = r.curVal * 0.06;
        const gain = Math.max(0, r.curVal - sellingCosts - (Number(r.purchasePrice) || r.curVal));
        const netProceeds = Math.max(0, r.curVal - sellingCosts - r.curMort);
        realEstateSaleLtcg += gain;
        realEstateSaleNetProceeds += netProceeds;
        r.curVal = 0;
        r.curMort = 0;
        r.sold = true;
        continue;
      }

      const grossRent = (Number(r.grossMonthlyRent) || 0) * 12 * Math.pow(1 + (Number(r.rentGrowthRate) || 0.03), i);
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
      // Only positive net taxable rental income increases ordinary income (passive loss limits prevent invalid ordinary deductions)
      const approxDepr = (Number(r.purchasePrice) || 0) * 0.78 / 27.5;
      const netTaxable = Math.max(0, grossRent - opex - interestPaid - approxDepr);
      taxableRentalIncome += netTaxable;
      totalRentalEquity += Math.max(0, r.curVal - r.curMort);
    }

    // Primary home appreciation, mortgage amortization, and optional downsize
    if (!primSold && i > 0) {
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
    const primaryEquity = Math.max(0, primVal - primMort);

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
    const totalPassiveIncome = passiveOrdinary + passiveLtcg + passiveTaxFree;

    // 5. Living Expenses (Essential + Discretionary with Spending Smile + Dependents + Lump-Sum & Multi-Year Milestones)
    const smileMult = isRetired ? getSpendingSmileMultiplier(pAge, plan.expenses.curve, plan.expenses) : 1.0;
    let essentialBase = 0;
    let discretionaryBase = 0;
    let baselineHealthBase = 0;

    for (const b of plan.expenses.buckets || []) {
      const isHousing = b.syncedToPrimary || b.id === 'exp_housing';
      const baseVal = isHousing && primHome.syncToHousingBucket
        ? getOperatingExpenseTotal(primHome.expenseBreakdown)
        : (Number(b.annual) || 0);
      if (b.id === 'exp_health' || /health|medical|dental/i.test(b.name)) {
        baselineHealthBase += baseVal * healthInflFactor;
      } else if (b.essential) {
        essentialBase += baseVal * inflFactor;
      } else {
        discretionaryBase += baseVal * inflFactor * smileMult;
      }
    }

    // Active dependents support cost
    let dependentCost = 0;
    let activeDependentsCount = 0;
    for (const dep of hh.dependents || []) {
      const depAge = (Number(dep.age) || 0) + i;
      if (depAge < (Number(dep.supportUntilAge) || 22)) {
        dependentCost += (Number(dep.annualCost) || 0) * inflFactor;
        activeDependentsCount++;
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
    const startPortfolio = preTax + roth + brokerage + cash + hsa;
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

    const irmaaRes = calcIrmaa(lookbackMagi, filingStatus, medicareCount, inflFactor);
    const medicareBase =
      medicareCount *
      (MEDICARE_BASE_ANNUAL_2026.partB + MEDICARE_BASE_ANNUAL_2026.partD + MEDICARE_BASE_ANNUAL_2026.medigap) *
      healthInflFactor;

    const pNeedsBridge = pAlive && !pWorking && !pOnMedicare;
    const sNeedsBridge = sAlive && !sWorking && !sOnMedicare;
    const bridgeAdults = (pNeedsBridge ? 1 : 0) + (sNeedsBridge ? 1 : 0);
    const acaHouseholdSize = (pAlive ? 1 : 0) + (sAlive ? 1 : 0) + activeDependentsCount;
    const acaBridgeType = plan.strategy.medicareBridge || 'aca_bronze_hsa';
    const isAcaMarketplaceYear =
      bridgeAdults > 0 &&
      (acaBridgeType === 'aca_bronze_hsa' ||
        acaBridgeType === 'aca_silver' ||
        (acaBridgeType === 'cobra' && yearsInRet >= 2));

    // Initial pre-conversion ACA estimate (recomputed on TRUE final MAGI inside convergence loop below!)
    const estPreBridgeMagi = Math.max(
      0,
      salaries - preTaxContrib - hsaContrib + taxableRentalIncome + passiveOrdinary + passiveLtcg + ssGross * 0.85
    );
    let acaRes = calcAcaAnnualCost({
      magi: estPreBridgeMagi,
      householdSize: acaHouseholdSize,
      adultsCovered: bridgeAdults,
      bridgeType: acaBridgeType,
      inflFactor,
      gapYearIndex: yearsInRet,
      stateCode: activeState,
    });

    let healthcareTotal = baselineHealthBase + medicareBase + acaRes.premium + ltcExpense + ltcPremium;
    const irmaaCost = irmaaRes.surcharge;

    // 7. SECURE 2.0 RMDs & Age 70.5+ QCDs
    let rmdRequired = 0;
    const pNeedsRmd = pAlive && pAge >= pRmdStart;
    const sNeedsRmd = sAlive && sAge >= sRmdStart;
    if (preTax > 0 && (pNeedsRmd || sNeedsRmd)) {
      const div = pNeedsRmd ? getRmdDivisor(pAge) : getRmdDivisor(sAge);
      if (div) rmdRequired = preTax / div;
    }

    let qcdAmount = 0;
    const qcdEligible = (pAlive && pAge >= (Number(plan.strategy.qcdStartAge) || 71) && pAge >= 71) || (sAlive && sAge >= 71);
    if (qcdEligible && preTax > 0 && Number(plan.strategy.qcdAnnual) > 0) {
      qcdAmount = Math.min(preTax, Number(plan.strategy.qcdAnnual) * inflFactor, QCD_ANNUAL_LIMIT_2026 * inflFactor);
    }
    const taxableRmd = Math.max(0, rmdRequired - qcdAmount);

    // Withdraw RMD + QCD from Pre-Tax
    const mandatoryPreTaxOut = Math.min(preTax, taxableRmd + qcdAmount);
    preTax = Math.max(0, preTax - mandatoryPreTaxOut);
    const actualTaxableRmd = Math.max(0, mandatoryPreTaxOut - qcdAmount);

    // 8. Roth Conversion (within configured start/end ages, with optional ACA 400% FPL Cliff Guard)
    let rothConversion = 0;
    let rothAudit = { recommendedConversion: 0, bracketRoom: 0, irmaaRoom: null, acaRoom: null, limiter: 'Outside Window' };
    const inRothWindow =
      pAge >= (Number(plan.strategy.rothStartAge) || pRetAge) &&
      pAge <= (Number(plan.strategy.rothEndAge) || 74);

    if (inRothWindow && preTax > 0 && rothPolicy !== 'none') {
      const baseOrd = Math.max(0, salaries - preTaxContrib - hsaContrib) + taxableRentalIncome + passiveOrdinary + actualTaxableRmd;
      const acaCliffCap =
        plan.strategy.acaCliffGuard && isAcaMarketplaceYear
          ? Math.max(0, getFpl2026(acaHouseholdSize, activeState) * 4 * inflFactor - (Number(plan.strategy.acaBuffer) || 2000) * inflFactor)
          : Infinity;
      rothAudit = computeRothHeadroom({
        policy: rothPolicy,
        filingStatus,
        primaryAge: pAge,
        spouseAge: sAge,
        spouseAlive: sAlive,
        inflFactor,
        baselineOrdinary: baseOrd,
        ltcgIncome: passiveLtcg + realEstateSaleLtcg,
        ssGross,
        irmaaBuffer: Number(plan.strategy.irmaaBuffer) || 4000,
        acaCliffCap,
        preTaxAvailable: preTax,
      });
      rothConversion = Math.min(preTax, rothAudit.recommendedConversion);
      preTax -= rothConversion;
      roth += rothConversion;
      totalRothConvertedReal += rothConversion / inflFactor;
    }

    // 9. Cash-flow balance & Tax-Smart Withdrawals
    let totalLivingOutflow =
      essentialBase +
      discretionaryBase +
      dependentCost +
      oneTimeCost +
      primMortgageOutflow +
      healthcareTotal +
      irmaaCost;

    // Add real estate sale proceeds into brokerage
    if (realEstateSaleNetProceeds > 0) {
      brokerage += realEstateSaleNetProceeds;
      brokerageBasis += realEstateSaleNetProceeds;
    }

    // Add working-year contributions
    if (!isRetired) {
      preTax += preTaxContrib + empMatch;
      roth += rothContrib;
      brokerage += brokContrib;
      brokerageBasis += brokContrib;
      cash += cashContrib;
      hsa += hsaContrib;
      earmarked += earmarkedContrib;
    }

    // Market return check for 3-Bucket Downturn Shield (+ optional NL crash shock / historical replay)
    const mix = getPortfolioMixForAge(plan, pAge);
    let eqRet = (customRet ? customRet.eq : MARKET_ASSUMPTIONS.equity.nominalMean) + returnShift;
    let bondRet = (customRet ? customRet.bond : MARKET_ASSUMPTIONS.bond.nominalMean) + returnShift * 0.4;
    let cashRet = customRet ? customRet.cash : MARKET_ASSUMPTIONS.cash.nominalMean;

    if (!customRet && pAge >= pRetAge) {
      const crashPct = Number(plan.strategy.crashPctAtRetirement) || 0;
      const crashAge = Number(plan.strategy.crashAge) || pRetAge;
      if (crashPct > 0 && pAge === crashAge) {
        eqRet = -Math.min(0.65, crashPct / 100);
        bondRet = Math.min(bondRet, 0.01);
      } else if (plan.strategy.crashOverride) {
        const crashObj = HISTORICAL_CRASHES.find((c) => c.id === plan.strategy.crashOverride);
        const cIdx = pAge - pRetAge;
        if (crashObj && cIdx >= 0 && cIdx < crashObj.series.length) {
          eqRet = crashObj.series[cIdx].eq + returnShift;
          bondRet = crashObj.series[cIdx].bond + returnShift * 0.4;
        }
      }
    }

    const blendedRet = mix.equity * eqRet + mix.bond * bondRet + mix.cash * cashRet;
    const isDownMarket = eqRet < -0.05;

    // Initial tax estimate before discretionary withdrawals
    let wdPreTax = 0;
    let wdBrokerage = 0;
    let wdCash = 0;
    let wdRoth = 0;
    let wdHsa = 0;
    let realizedBrokLtcg = 0;

    // Use HSA tax-free first for qualified healthcare/LTC in retirement (preserving HSA early if preferred)
    if (isRetired && hsa > 0 && (inLtcShock || pAge >= 70)) {
      const hsaPull = Math.min(hsa, healthcareTotal + irmaaCost);
      hsa -= hsaPull;
      wdHsa += hsaPull;
    }

    const baseCashIn =
      salaries -
      (preTaxContrib + rothContrib + brokContrib + cashContrib + hsaContrib + earmarkedContrib) +
      ssGross +
      netRentalCashFlow +
      totalPassiveIncome +
      actualTaxableRmd +
      wdHsa;

    let taxRes = computeAnnualTaxes({
      filingStatus,
      stateCode: activeState,
      primaryAge: pAge,
      spouseAge: sAge,
      spouseAlive: sAlive,
      dependentsCount: activeDependentsCount,
      inflFactor,
      wagesAndOrdinary: Math.max(0, salaries - preTaxContrib - hsaContrib) + taxableRentalIncome + passiveOrdinary,
      iraAndRothConv: actualTaxableRmd + rothConversion,
      ltcgIncome: passiveLtcg + realEstateSaleLtcg,
      ssGross,
      taxExemptIncome: passiveTaxFree,
    });

    // Update ACA premium right away for any Roth conversions before solving withdrawals
    acaRes = calcAcaAnnualCost({
      magi: taxRes.magi,
      householdSize: acaHouseholdSize,
      adultsCovered: bridgeAdults,
      bridgeType: acaBridgeType,
      inflFactor,
      gapYearIndex: yearsInRet,
      stateCode: activeState,
    });
    healthcareTotal = baselineHealthBase + medicareBase + acaRes.premium + ltcExpense + ltcPremium;
    totalLivingOutflow =
      essentialBase +
      discretionaryBase +
      dependentCost +
      oneTimeCost +
      primMortgageOutflow +
      healthcareTotal +
      irmaaCost;

    // If rothTaxSource === 'ira', withhold conversion tax out of the converted amount (reduces Roth compounding)
    if (rothConversion > 0 && rothTaxSource === 'ira') {
      const stateMarg = stInfo.iraExempt ? 0 : (taxRes.stateMarginalRate || stInfo.rate);
      const estConvTax = rothConversion * Math.max(0.12, taxRes.marginalRate + stateMarg);
      const withheld = Math.min(roth, estConvTax);
      roth -= withheld;
      cash += withheld;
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
    const pullFromPreTax = (amt) => {
      if (amt <= 0 || preTax <= 0) return 0;
      const pull = Math.min(preTax, amt);
      preTax -= pull;
      wdPreTax += pull;
      return pull;
    };
    const pullFromRoth = (amt) => {
      if (amt <= 0 || roth <= 0) return 0;
      const pull = Math.min(roth, amt);
      roth -= pull;
      wdRoth += pull;
      return pull;
    };

    for (let pass = 0; pass < 10; pass++) {
      if (netNeed > 1) {
        let rem = netNeed;

        // Independent Layer 2: 3-Bucket Downturn Shield taps Cash first during bear markets (>5% equity drop)
        if (threeBucketShield && isDownMarket) {
          rem -= pullFromCash(rem);
        }

        // Independent Layer 1: Account Drawdown Order (WHERE to pull from)
        if (rem > 1) {
          if (drawdownOrder === 'aca_aware' && isAcaMarketplaceYear) {
            // Pre-65 ACA MAGI minimization: Cash (0 MAGI) -> Brokerage (only gain hits MAGI) -> Roth (0 MAGI) -> Pre-Tax last
            rem -= pullFromCash(rem);
            rem -= pullFromBrokerage(rem);
            rem -= pullFromRoth(rem);
            rem -= pullFromPreTax(rem);
          } else if (drawdownOrder === 'bracket_fill' || (drawdownOrder === 'aca_aware' && !isAcaMarketplaceYear)) {
            // Bracket-Fill: pull Pre-Tax up to 12% federal bracket ceiling before tapping Brokerage/Roth
            const room12 = Math.max(
              0,
              100800 * (filingStatus === 'mfj' ? 1 : 0.5) * inflFactor +
                taxRes.stdDed -
                (Math.max(0, salaries - preTaxContrib - hsaContrib) + taxableRentalIncome + passiveOrdinary + actualTaxableRmd + rothConversion + wdPreTax)
            );
            rem -= pullFromPreTax(Math.min(rem, room12));
            rem -= pullFromBrokerage(rem);
            rem -= pullFromCash(rem);
            rem -= pullFromPreTax(rem);
            rem -= pullFromRoth(rem);
          } else if (drawdownOrder === 'pro_rata') {
            // Pro-Rata Blended: split proportionally across Taxable Brokerage & Pre-Tax to smooth RMD spikes
            const comb = brokerage + preTax;
            if (comb > 1) {
              const brokShare = brokerage / comb;
              const wantBrok = rem * brokShare;
              const wantPre = rem - wantBrok;
              rem -= pullFromBrokerage(wantBrok);
              rem -= pullFromPreTax(wantPre);
            }
            rem -= pullFromBrokerage(rem);
            rem -= pullFromCash(rem);
            rem -= pullFromPreTax(rem);
            rem -= pullFromRoth(rem);
          } else {
            // Standard Sequential: Taxable Brokerage -> Cash -> Pre-Tax -> Roth
            rem -= pullFromBrokerage(rem);
            rem -= pullFromCash(rem);
            rem -= pullFromPreTax(rem);
            rem -= pullFromRoth(rem);
          }
        }

        // Final fallback: HSA for remaining medical expenses
        if (rem > 1 && hsa > 0) {
          const pull = Math.min(hsa, rem);
          hsa -= pull;
          wdHsa += pull;
          rem -= pull;
        }
      }

      const prevTax = taxRes.totalTax;
      const prevAcaPrem = acaRes.premium;
      taxRes = computeAnnualTaxes({
        filingStatus,
        stateCode: activeState,
        primaryAge: pAge,
        spouseAge: sAge,
        spouseAlive: sAlive,
        dependentsCount: activeDependentsCount,
        inflFactor,
        wagesAndOrdinary: Math.max(0, salaries - preTaxContrib - hsaContrib) + taxableRentalIncome + passiveOrdinary,
        iraAndRothConv: actualTaxableRmd + rothConversion + wdPreTax,
        ltcgIncome: passiveLtcg + realEstateSaleLtcg + realizedBrokLtcg,
        ssGross,
        taxExemptIncome: passiveTaxFree,
      });

      // Re-evaluate ACA 400% FPL Cliff & Subsidy on TRUE FINAL MAGI (including Roth conversions, IRA pulls & Brokerage LTCG!)
      acaRes = calcAcaAnnualCost({
        magi: taxRes.magi,
        householdSize: acaHouseholdSize,
        adultsCovered: bridgeAdults,
        bridgeType: acaBridgeType,
        inflFactor,
        gapYearIndex: yearsInRet,
        stateCode: activeState,
      });
      healthcareTotal = baselineHealthBase + medicareBase + acaRes.premium + ltcExpense + ltcPremium;
      totalLivingOutflow =
        essentialBase +
        discretionaryBase +
        dependentCost +
        oneTimeCost +
        primMortgageOutflow +
        healthcareTotal +
        irmaaCost;

      const totalCashProvided = baseCashIn + wdBrokerage + wdCash + wdPreTax + wdRoth + wdHsa;
      netNeed = totalLivingOutflow + taxRes.totalTax - totalCashProvided;
      const spendableLeft = preTax + roth + brokerage + cash + hsa;
      if (
        (Math.abs(taxRes.totalTax - prevTax) < 25 && Math.abs(acaRes.premium - prevAcaPrem) < 25 && netNeed <= 25) ||
        spendableLeft <= 1
      ) {
        break;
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
    } else if (netNeed > 100 && preTax + roth + brokerage + cash + hsa < 100) {
      shortfall = netNeed;
      shortfallYears++;
      totalShortfallReal += shortfall / inflFactor;
      if (depletedAge === null) {
        depletedAge = pAge;
        depletedSpouseAge = hasSpouse ? sAge : null;
      }
    }

    // Exact net spendable cash flow before market return (captures working contribs, match, real estate proceeds, surplus, minus all withdrawals/RMDs/QCDs)
    const preReturnSpendable = preTax + roth + brokerage + cash + hsa;
    const spendableNetFlowNom = preReturnSpendable - startPortfolio;

    // 10. Compound investment buckets for the year
    const rothHsaRet = Math.min(eqRet, blendedRet + 0.004);
    const brokTaxDrag = Math.max(0, mix.bond * 0.008 + mix.equity * 0.003);
    preTax = Math.max(0, preTax * (1 + blendedRet));
    roth = Math.max(0, roth * (1 + rothHsaRet));
    hsa = Math.max(0, hsa * (1 + rothHsaRet));
    brokerage = Math.max(0, brokerage * (1 + blendedRet - brokTaxDrag));
    cash = Math.max(0, cash * (1 + cashRet));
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

    magiHistory.push(taxRes.magi);
    cumTaxesReal += taxRes.totalTax / inflFactor;
    cumIrmaaReal += irmaaCost / inflFactor;
    cumTaxesNom += taxRes.totalTax;
    cumIrmaaNom += irmaaCost;
    cumFedReal += taxRes.federalTax / inflFactor;
    cumStateReal += taxRes.stateTax / inflFactor;
    cumFedNom += taxRes.federalTax;
    cumStateNom += taxRes.stateTax;
    if (irmaaRes.tier > 0) irmaaYears++;

    const endSpendable = preTax + roth + brokerage + cash + hsa;
    const endNetWorth = endSpendable + earmarked + primaryEquity + totalRentalEquity;

    rows.push({
      year,
      age: pAge,
      spouseAge: hasSpouse ? sAge : null,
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
      netRentalCashFlow,
      passiveIncome: totalPassiveIncome,
      wdPreTax: actualTaxableRmd + wdPreTax,
      qcdAmount,
      wdBrokerage,
      wdCash,
      wdRoth,
      wdHsa,
      rothConversion,
      rothAudit,
      // Outflows (nominal)
      essentialSpending: essentialBase + dependentCost + primMortgageOutflow,
      discretionarySpending: discretionaryBase + oneTimeCost,
      healthcareTotal,
      irmaaCost,
      irmaaTier: irmaaRes.tier,
      federalTax: taxRes.federalTax,
      stateTax: taxRes.stateTax,
      stateMarginalRate: taxRes.stateMarginalRate,
      stateEffectiveRate: taxRes.stateEffectiveRate,
      combinedMarginalRate: taxRes.combinedMarginalRate,
      totalTax: taxRes.totalTax,
      cumTaxPlusIrmaaReal: cumTaxesReal + cumIrmaaReal,
      cumTaxPlusIrmaaNom: cumTaxesNom + cumIrmaaNom,
      annualTaxPlusIrmaaReal: (taxRes.totalTax + irmaaCost) / inflFactor,
      annualTaxPlusIrmaaNom: taxRes.totalTax + irmaaCost,
      marginalRate: taxRes.marginalRate,
      effectiveRate: taxRes.effectiveRate,
      magi: taxRes.magi,
      acaHouseholdSize: acaRes.householdSize,
      acaFpl400: acaRes.fpl400,
      acaFplPct: acaRes.fplPct,
      acaOverCliff: acaRes.overCliff,
      acaSubsidy: acaRes.subsidy,
      acaPremium: acaRes.premium,
      guardrailAction,
      guardrailSpendMult: spendingPolicy === 'risk_based_guardrails' ? rbgSpendMult : gkSpendingMult,
      guardrailSuccessPct,
      surplusReinvested,
      shortfall,
      inLtcShock,
      // Ending Balances (nominal)
      preTax,
      roth,
      brokerage,
      cash,
      hsa,
      earmarked,
      endSpendable,
      primaryEquity,
      totalRentalEquity,
      endNetWorth,
      mix,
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
  };

  // SECURE 2.0 10-Year Rule Heir After-Tax Inheritance Valuation
  const heirRate = Number(hh.heirMarginalRate) || 0.32;
  const heirPreTaxAfterTax = last.preTax * (1 - heirRate);
  // Roth (10 yrs tax-free), Brokerage & Real Estate (step-up in basis), Cash, Earmarked
  // HSA inherited by non-spouse is taxable at heir marginal rate
  const heirHsaAfterTax = last.hsa * (1 - heirRate);
  const heirTaxFreeOrSteppedUp =
    last.roth + last.brokerage + last.cash + last.earmarked + last.primaryEquity + last.totalRentalEquity;
  const heirAfterTaxNominal = heirPreTaxAfterTax + heirHsaAfterTax + heirTaxFreeOrSteppedUp;
  const heirAfterTaxReal = heirAfterTaxNominal / last.inflFactor;
  const heirTaxFreeSharePct =
    heirAfterTaxNominal > 0 ? Math.round((heirTaxFreeOrSteppedUp / heirAfterTaxNominal) * 100) : 100;

  return {
    rows,
    summary: {
      survived: shortfallYears === 0,
      shortfallYears,
      depletedAge,
      depletedSpouseAge,
      finalAge: last.age ?? pLon,
      finalYear: last.year ?? BASE_YEAR,
      totalShortfallReal: Math.round(totalShortfallReal),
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
      lifetimeTaxesReal: Math.round(cumTaxesReal),
      lifetimeFedTaxReal: Math.round(cumFedReal),
      lifetimeStateTaxReal: Math.round(cumStateReal),
      lifetimeIrmaaReal: Math.round(cumIrmaaReal),
      lifetimeTaxPlusIrmaaReal: Math.round(cumTaxesReal + cumIrmaaReal),
      lifetimeFedTaxNominal: Math.round(cumFedNom),
      lifetimeStateTaxNominal: Math.round(cumStateNom),
      lifetimeIrmaaNominal: Math.round(cumIrmaaNom),
      lifetimeTaxPlusIrmaaNominal: Math.round(cumTaxesNom + cumIrmaaNom),
      irmaaYears,
      totalRothConvertedReal: Math.round(totalRothConvertedReal),
      heirAfterTaxNominal: Math.round(heirAfterTaxNominal),
      heirAfterTaxReal: Math.round(heirAfterTaxReal),
      heirTaxFreeSharePct,
      finalInflFactor: last.inflFactor,
    },
  };
}
