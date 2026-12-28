// Comprehensive Step-by-Step Retirement Execution Blueprint Engine & Exporters
// Synthesizes portfolio rebalancing, Asset Location, Roth conversion tax-funding waterfall,
// rental property Hold vs. Sell analysis, income/drawdown sequencing, ACA/IRMAA/LTC defense,
// and chronological execution calendars into printable PDF, HTML, Markdown, and Google Doc outputs.

import { runProjection } from './simulation.js';
import {
  ROTH_POLICIES,
  DRAWDOWN_ORDERS,
  SPENDING_POLICIES,
  compareRothPolicies,
  analyzeRothTaxFundingStrategies,
  analyzeAssetLocation,
  analyzeMedicareBridge,
  analyzeLtcOptions,
  analyzeBucket1Readiness,
  analyzeWidowTaxTrap,
} from './optimizers.js';
import { analyzeRiskBasedGuardrails } from './riskGuardrails.js';
import { buildSocialSecurityHeatmap, getAnnualSsBenefit } from './socialSecurity.js';
import { buildActionPlan, validatePlan } from './insights.js';
import { computeMilestones } from './milestones.js';
import {
  getEffectiveAccounts,
  getRentalNetCashFlow,
  resolveWithdrawalConfig,
} from '../data/defaults.js';
import { resolvePlanStartYear, getAgeFromDob, getRmdStartAge } from '../data/taxTables2026.js';
import { getStateInfo } from '../data/stateData.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fmtM = (n) => {
  const v = Math.round(Number(n) || 0);
  const abs = Math.abs(v).toLocaleString('en-US');
  return v < 0 ? `-$${abs}` : `$${abs}`;
};

const fmtC = (n) => {
  const v = Number(n) || 0;
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3).toLocaleString('en-US')}k`;
  return `${sign}$${Math.round(a).toLocaleString('en-US')}`;
};

function scaleVal(realVal, inflFactor, dm) {
  return dm === 'future' ? (Number(realVal) || 0) * (inflFactor || 1) : Number(realVal) || 0;
}

function analyzeRentalHoldVsSell(plan, baseProj) {
  const rentals = plan.realEstate?.rentals || [];
  if (!rentals.length) return [];
  const startYear = resolvePlanStartYear(plan);
  const pAgeNow = getAgeFromDob(plan.household.primary.dob, startYear);
  const pRetAge = Number(plan.household.primary.retireAge) || 60;
  const baseTaxReal = baseProj.summary.lifetimeTaxPlusIrmaaReal;
  const baseHeirReal = baseProj.summary.heirAfterTaxReal;
  const baseEndReal = baseProj.summary.endingPortfolioReal;

  return rentals.map((r, idx) => {
    const cfNow = getRentalNetCashFlow(r, startYear);
    const val = Number(r.marketValue) || 0;
    const mort = Number(r.mortgageBalance) || 0;
    const purchase = Number(r.purchasePrice) || val;
    const yrsHeld = Math.max(0, startYear - (Number(r.yearPurchased) || startYear));
    const deprRemainingYrs = Math.max(0, 27.5 - yrsHeld);
    const annualDepr = Math.round((purchase * 0.78) / 27.5);
    const accumDeprNow = Math.round(annualDepr * Math.min(27.5, yrsHeld));
    const estSellingCostsNow = Math.round(val * 0.06);
    const estGainNow = Math.max(0, val - estSellingCostsNow - (purchase - accumDeprNow));
    const estRecaptureNow = Math.min(accumDeprNow, estGainNow);
    const estLtcgNow = Math.max(0, estGainNow - estRecaptureNow);
    const estSaleTaxNow = Math.round(estRecaptureNow * 0.24 + estLtcgNow * 0.188);
    const equityNow = Math.max(0, val - mort);
    const capRate = val > 0 ? ((cfNow.grossAnnual - cfNow.opex) / val) * 100 : 0;
    const roePct = equityNow > 0 ? ((cfNow.grossAnnual - cfNow.opex) / equityNow) * 100 : 0;
    const payoffAge = pAgeNow + Math.max(1, (Number(r.mortgagePayoffYear) || startYear) - startYear);
    const sellAtRetAge = Math.max(pAgeNow + 1, pRetAge);

    const runVariant = (sellAgeVal) => {
      const p = clone(plan);
      p.realEstate.rentals[idx].sellAge = sellAgeVal;
      const proj = runProjection(p);
      return {
        sellAge: sellAgeVal,
        taxReal: proj.summary.lifetimeTaxPlusIrmaaReal,
        heirReal: proj.summary.heirAfterTaxReal,
        endingReal: proj.summary.endingPortfolioReal,
        survived: proj.summary.survived,
      };
    };

    const holdRes = Number(r.sellAge) === 0
      ? { sellAge: 0, taxReal: baseTaxReal, heirReal: baseHeirReal, endingReal: baseEndReal, survived: baseProj.summary.survived }
      : runVariant(0);
    const retSellRes = Number(r.sellAge) === sellAtRetAge
      ? { sellAge: sellAtRetAge, taxReal: baseTaxReal, heirReal: baseHeirReal, endingReal: baseEndReal, survived: baseProj.summary.survived }
      : runVariant(sellAtRetAge);
    const payoffSellRes = Number(r.sellAge) === payoffAge
      ? { sellAge: payoffAge, taxReal: baseTaxReal, heirReal: baseHeirReal, endingReal: baseEndReal, survived: baseProj.summary.survived }
      : runVariant(payoffAge);

    const candidates = [
      { key: 'hold', label: 'Hold Until Death (§1014 Step-Up)', ...holdRes },
      { key: 'sell_retire', label: `Sell at Retirement (Age ${sellAtRetAge})`, ...retSellRes },
      ...(payoffAge !== sellAtRetAge && payoffAge < (Number(plan.household.primary.longevityAge) || 92)
        ? [{ key: 'sell_payoff', label: `Sell at Payoff (Age ${payoffAge})`, ...payoffSellRes }]
        : []),
    ];

    const bestHeir = [...candidates]
      .filter((c) => c.survived)
      .sort((a, b) => b.heirReal - a.heirReal)[0] || candidates[0];
    const bestTax = [...candidates]
      .filter((c) => c.survived)
      .sort((a, b) => a.taxReal - b.taxReal)[0] || candidates[0];

    const currentSellAge = Number(r.sellAge) || 0;
    const rentGrowthPct = ((r.rentGrowthRate != null && Number.isFinite(Number(r.rentGrowthRate)) ? Number(r.rentGrowthRate) : 0) * 100).toFixed(1);

    let recommendation = '';
    if (bestHeir.key === 'hold') {
      const gainVsRet = holdRes.heirReal - retSellRes.heirReal;
      recommendation = `Hold through life expectancy: avoids ~${fmtM(estSaleTaxNow)} of immediate §1250 recapture + LTCG tax, preserves ${fmtM(cfNow.netPostPayoff)}/yr post-${r.mortgagePayoffYear} cash flow to help fund living costs & Roth conversion taxes, and grants heirs a full §1014 stepped-up cost basis (+${fmtC(Math.max(0, gainVsRet))} heir legacy vs. selling at ${sellAtRetAge}).`;
    } else {
      const gainOverHold = bestHeir.heirReal - holdRes.heirReal;
      recommendation = `${bestHeir.label} increases after-tax heir legacy by +${fmtC(Math.max(0, gainOverHold))} vs. holding, freeing ${fmtC(Math.max(0, val - estSellingCostsNow - mort))} equity for diversified tax-efficient portfolio growth after depreciation shields taper.`;
    }

    return {
      idx,
      name: r.name || `Rental Property ${idx + 1}`,
      address: r.address || '',
      marketValue: val,
      mortgageBalance: mort,
      equityNow,
      payoffYear: Number(r.mortgagePayoffYear) || 0,
      payoffAge,
      currentSellAge,
      grossAnnual: cfNow.grossAnnual,
      opexAnnual: cfNow.opex,
      mortPIAnnual: cfNow.mortgagePI,
      netNow: cfNow.netNow,
      netPostPayoff: cfNow.netPostPayoff,
      rentGrowthPct,
      capRatePct: capRate.toFixed(1),
      roePct: roePct.toFixed(1),
      deprRemainingYrs: deprRemainingYrs.toFixed(1),
      annualDepr,
      estSaleTaxNow,
      holdRes,
      retSellRes,
      payoffSellRes,
      candidates,
      bestHeir,
      bestTax,
      recommendation,
    };
  });
}

export function buildExecutionBlueprint(plan, mcResult = null, { dollarMode = 'today', scenarioName = '' } = {}) {
  const base = mcResult?.base || runProjection(plan);
  const sum = base.summary;
  const rows = base.rows || [];
  const row0 = rows[0] || {};
  const inflEnd = sum.finalInflFactor || 1;
  const scEnd = (realVal) => scaleVal(realVal, inflEnd, dollarMode);

  const startYear = resolvePlanStartYear(plan);
  const hh = plan.household;
  const hasSpouse = Boolean(hh.includeSpouse);
  const pName = hh.primary?.name || 'Primary';
  const sName = hh.spouse?.name || 'Spouse';
  const pAgeNow = getAgeFromDob(hh.primary?.dob, startYear);
  const sAgeNow = hasSpouse ? getAgeFromDob(hh.spouse?.dob, startYear) : null;
  const pRetAge = Number(hh.primary?.retireAge) || 60;
  const sRetAge = hasSpouse ? Number(hh.spouse?.retireAge) || 60 : null;
  const pRmdAge = getRmdStartAge(hh.primary?.dob);
  const sRmdAge = hasSpouse ? getRmdStartAge(hh.spouse?.dob) : null;
  const curState = getStateInfo(hh.state);
  const retState = getStateInfo(hh.retirementState || hh.state);
  const isRelocating = (hh.retirementState || hh.state) !== hh.state;

  const eff = getEffectiveAccounts(plan);
  const wdCfg = resolveWithdrawalConfig(plan);
  const drawdownMeta = DRAWDOWN_ORDERS.find((d) => d.id === wdCfg.drawdownOrder) || DRAWDOWN_ORDERS[0];
  const spendMeta = SPENDING_POLICIES.find((s) => s.id === wdCfg.spendingPolicy) || SPENDING_POLICIES[0];
  const rothMeta = ROTH_POLICIES.find((r) => r.id === (plan.strategy?.rothPolicy || 'none')) || ROTH_POLICIES[0];

  const pf = plan.portfolio || {};
  const curEq = Number(pf.currentEquityPct) || 0;
  const curBond = Number(pf.currentBondPct) || 0;
  const curCash = Number(pf.currentCashPct) || 0;
  const tgtEq = Number(pf.targetEquityPct) || 60;
  const tgtBond = Number(pf.targetBondPct) || 35;
  const tgtCash = Number(pf.targetCashPct) || 5;
  const eqDeltaDol = Math.round(((tgtEq - curEq) / 100) * eff.spendableTotal);
  const bondDeltaDol = Math.round(((tgtBond - curBond) / 100) * eff.spendableTotal);
  const cashDeltaDol = Math.round(((tgtCash - curCash) / 100) * eff.spendableTotal);
  const assetLoc = analyzeAssetLocation(plan);
  const assetLocTotals = assetLoc.buckets.reduce(
    (acc, b) => ({
      balance: acc.balance + (Number(b.balance) || 0),
      recEquities: acc.recEquities + (Number(b.recEquities) || 0),
      recBonds: acc.recBonds + (Number(b.recBonds) || 0),
      recCash: acc.recCash + (Number(b.recCash) || 0),
    }),
    { balance: 0, recEquities: 0, recBonds: 0, recCash: 0 }
  );
  const bucket1 = analyzeBucket1Readiness(plan, base);

  const rothCmp = compareRothPolicies(plan);
  const rothFunding = analyzeRothTaxFundingStrategies(plan, rothCmp);
  const rothTaxSource = plan.strategy?.rothTaxSource || 'brokerage';
  const convRows = rows
    .filter((r) => (r.rothConversion || 0) > 250)
    .map((r) => {
      const infl = r.inflFactor || 1;
      const disp = (nom) => (dollarMode === 'today' ? nom / infl : nom);
      const stYearInfo = getStateInfo(r.state || hh.retirementState || hh.state);
      const fedMarg = Math.max(0.12, Number(r.marginalRate) || 0.22);
      const stMarg = stYearInfo.iraExempt ? 0 : (Number(r.stateMarginalRate) || stYearInfo.rate);
      const combMarg = Math.min(0.55, fedMarg + stMarg);
      const estTax = r.rothConversion * combMarg;
      const rentAvail = Math.max(0, r.netRentalCashFlow || 0) + (r.passiveIncome || 0);
      let sourceHint = 'IRA Withholding (Sub-optimal)';
      if (rothTaxSource === 'brokerage') {
        if ((r.endCash || 0) > estTax * 2) sourceHint = 'Cash / HYSA + Dividends';
        else if (rentAvail >= estTax * 0.6) sourceHint = 'Rental / Passive Cash + Specific-ID Brok.';
        else sourceHint = 'Specific-ID High-Basis Brokerage Lots';
      }
      return {
        year: r.year,
        ageLabel: hasSpouse && r.spouseAge != null ? `${r.age} / ${r.spouseAge}` : `${r.age}`,
        conversion: Math.round(disp(r.rothConversion)),
        estTax: Math.round(disp(estTax)),
        quarterlyEst: Math.round(disp(estTax / 4)),
        limiter: r.rothAudit?.limiter || 'Bracket',
        irmaaTier: r.irmaaTier || 0,
        sourceHint,
      };
    });
  const totalConversion = convRows.reduce((s, c) => s + c.conversion, 0);
  const totalEstTax = convRows.reduce((s, c) => s + c.estTax, 0);
  const scheduleTotals = {
    years: convRows.length,
    totalConversion,
    totalEstTax,
    avgAnnualConversion: convRows.length ? Math.round(totalConversion / convRows.length) : 0,
    avgAnnualTax: convRows.length ? Math.round(totalEstTax / convRows.length) : 0,
    peakAnnualTax: convRows.length ? Math.max(...convRows.map((c) => c.estTax)) : 0,
    avgQuarterlyEst: convRows.length ? Math.round(totalEstTax / (convRows.length * 4)) : 0,
    effectiveTaxPct: totalConversion > 0 ? ((totalEstTax / totalConversion) * 100).toFixed(1) : '0.0',
  };

  const rentalAnalyses = analyzeRentalHoldVsSell(plan, base);
  const rentalsSummary = rentalAnalyses.reduce(
    (acc, rt) => ({
      count: acc.count + 1,
      marketValue: acc.marketValue + rt.marketValue,
      mortgageBalance: acc.mortgageBalance + rt.mortgageBalance,
      equityNow: acc.equityNow + rt.equityNow,
      grossAnnual: acc.grossAnnual + rt.grossAnnual,
      netNow: acc.netNow + rt.netNow,
      netPostPayoff: acc.netPostPayoff + rt.netPostPayoff,
      annualDepr: acc.annualDepr + rt.annualDepr,
      estSaleTaxNow: acc.estSaleTaxNow + rt.estSaleTaxNow,
    }),
    { count: 0, marketValue: 0, mortgageBalance: 0, equityNow: 0, grossAnnual: 0, netNow: 0, netPostPayoff: 0, annualDepr: 0, estSaleTaxNow: 0 }
  );
  const prim = plan.realEstate?.primary || {};
  const primEquity = Math.max(0, (Number(prim.marketValue) || 0) - (Number(prim.mortgageBalance) || 0));

  const ssMap = buildSocialSecurityHeatmap(plan);
  const pSsMonthly = Math.round(getAnnualSsBenefit(hh.primary?.ssFraMonthly || 0, hh.primary?.ssClaimAge || 67) / 12);
  const sSsMonthly = hasSpouse
    ? Math.round(getAnnualSsBenefit(hh.spouse?.ssFraMonthly || 0, hh.spouse?.ssClaimAge || 67) / 12)
    : 0;
  let guardrails = null;
  if (wdCfg.spendingPolicy === 'risk_based_guardrails') {
    try {
      guardrails = analyzeRiskBasedGuardrails(plan, rows);
    } catch {
      guardrails = null;
    }
  }

  const bridge = analyzeMedicareBridge(plan, base);
  const ltc = analyzeLtcOptions(plan);
  const widow = analyzeWidowTaxTrap(plan, base);

  const actionPlan = buildActionPlan(plan, base);
  const warnings = validatePlan(plan);
  const todayIso = new Date().toISOString().slice(0, 10);
  const milestones = computeMilestones(plan)
    .filter((m) => m.date >= todayIso)
    .slice(0, 10);

  return {
    generatedAt: new Date().toISOString(),
    generatedDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
    scenarioName: scenarioName || plan.name || 'Base Retirement Plan',
    dollarMode,
    dollarLabel: dollarMode === 'today' ? "Today's $" : 'Future $',
    startYear,
    household: {
      names: hasSpouse ? `${pName} & ${sName}` : pName,
      hasSpouse,
      pName,
      sName,
      pAgeNow,
      sAgeNow,
      pRetAge,
      sRetAge,
      pLongevity: Number(hh.primary?.longevityAge) || 92,
      sLongevity: hasSpouse ? Number(hh.spouse?.longevityAge) || 95 : null,
      pRmdAge,
      sRmdAge,
      curStateName: curState.name,
      retStateName: retState.name,
      isRelocating,
      dependentsCount: (hh.dependents || []).length,
    },
    snapshotDate: plan.accounts?.snapshotDate || '',
    kpis: {
      mcSuccessRate: mcResult?.successRate ?? (sum.survived ? 100 : 0),
      mcCi95: mcResult?.successCi95 || null,
      investableToday: eff.totalInvestable,
      spendableToday: eff.spendableTotal,
      earmarkedToday: eff.earmarked,
      realEstateEquityToday: primEquity + rentalAnalyses.reduce((s, r) => s + r.equityNow, 0),
      medianEndingDisplay: Math.round(scEnd(mcResult?.medianEndingReal ?? sum.endingPortfolioReal)),
      p10EndingDisplay: mcResult?.p10EndingReal != null ? Math.round(scEnd(mcResult.p10EndingReal)) : null,
      lifetimeTaxPlusIrmaaDisplay: Math.round(dollarMode === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal),
      lifetimeIrmaaDisplay: Math.round(scEnd(sum.lifetimeIrmaaReal)),
      irmaaYears: sum.irmaaYears || 0,
      heirLegacyDisplay: Math.round(scEnd(mcResult?.medianHeirLegacyReal ?? sum.heirAfterTaxReal)),
      heirTaxFreeSharePct: sum.heirTaxFreeSharePct || 0,
      survived: sum.survived,
      projectionBasis: sum.projectionBasis || 'median',
    },
    accounts: eff,
    portfolio: {
      curEq,
      curBond,
      curCash,
      tgtEq,
      tgtBond,
      tgtCash,
      eqDeltaDol,
      bondDeltaDol,
      cashDeltaDol,
      rebalanceMode: pf.rebalanceMode || 'fixed_mix',
      assetLocationMode: pf.assetLocationMode || 'uniform',
      useBondTent: Boolean(pf.useBondTent),
      preRetireGlide: Boolean(pf.preRetireGlide),
      maintainUntilAge: Number(pf.maintainUntilAge) || 70,
      postMaintainEquityPct: Number(pf.postMaintainEquityPct) || 50,
      assetLoc,
      assetLocTotals,
      bucket1,
    },
    roth: {
      activePolicy: rothMeta,
      startAge: Number(plan.strategy?.rothStartAge) || pRetAge,
      endAge: Number(plan.strategy?.rothEndAge) || 74,
      taxSource: rothTaxSource,
      irmaaBuffer: Number(plan.strategy?.irmaaBuffer) || 4000,
      acaCliffGuard: Boolean(plan.strategy?.acaCliffGuard),
      qcdAnnual: Number(plan.strategy?.qcdAnnual) || 0,
      recommended: rothCmp.recommended,
      fundingComparison: rothCmp.fundingComparison,
      funding: rothFunding,
      schedule: convRows,
      scheduleTotals,
    },
    realEstate: {
      primary: {
        marketValue: Number(prim.marketValue) || 0,
        mortgageBalance: Number(prim.mortgageBalance) || 0,
        equity: primEquity,
        payoffYear: Number(prim.mortgagePayoffYear) || 0,
        downsizeAge: Number(prim.downsizeAge) || 0,
        downsizeNetProceeds: Number(prim.downsizeNetProceeds) || 0,
      },
      rentals: rentalAnalyses,
      rentalsSummary,
    },
    withdrawals: {
      spendMeta,
      drawdownMeta,
      threeBucketShield: wdCfg.threeBucketShield,
      harvestLtcg: Boolean(plan.strategy?.harvestLtcg),
      ss: {
        pClaimAge: Number(hh.primary?.ssClaimAge) || 67,
        sClaimAge: hasSpouse ? Number(hh.spouse?.ssClaimAge) || 67 : null,
        pMonthly: pSsMonthly,
        sMonthly: sSsMonthly,
        colaMode: hh.ssColaMode || 'cpi',
        colaCustomPct: ((Number(hh.ssCustomCola) || 0.025) * 100).toFixed(1),
        bestPair: ssMap.best,
        currentPairP: Number(hh.primary?.ssClaimAge) || 67,
        currentPairS: hasSpouse ? Number(hh.spouse?.ssClaimAge) || 67 : null,
      },
      guardrails,
    },
    healthcareAndLegacy: {
      bridge,
      hsaShoeboxReceipts: Number(plan.accounts?.hsaShoeboxReceipts) || 0,
      hsaReceiptFolderUrl: String(plan.accounts?.hsaReceiptFolderUrl || '').trim(),
      hsaReceiptFolderOwner: String(plan.accounts?.hsaReceiptFolderOwner || '').trim(),
      helocBridge: Boolean(plan.strategy?.helocAcaBridge),
      ltc,
      widow,
    },
    actionPlan,
    warnings,
    milestones,
    year0: {
      isRetired: Boolean(row0.isRetired),
      salaries: Math.round(row0.salaries || 0),
      contribPreTax: Math.round(row0.contribPreTax || 0),
      contribRoth: Math.round(row0.contribRoth || 0),
      contribBrok: Math.round(row0.contribBrok || 0),
      contribHsa: Math.round(row0.contribHsa || 0),
    },
  };
}

export function renderBlueprintHtml(bp) {
  const hh = bp.household;
  const k = bp.kpis;
  const pf = bp.portfolio;
  const r = bp.roth;
  const wd = bp.withdrawals;
  const hl = bp.healthcareAndLegacy;
  const p0 = bp.year0;

  const shiftLabel = (d, label) =>
    d > 1000 ? `+${fmtM(d)} buy ${label}` : d < -1000 ? `${fmtM(d)} trim ${label}` : `On target (${label})`;

  const safeFolder = /^https?:\/\//i.test(hl.hsaReceiptFolderUrl) ? hl.hsaReceiptFolderUrl : '';

  return `
    <div class="bp-doc">
      <div class="bp-cover">
        <div>
          <div class="bp-kicker">MERIDIAN RETIREMENT EXECUTION BLUEPRINT</div>
          <h1 class="bp-title">${esc(bp.scenarioName)} — Step-by-Step Playbook</h1>
          <p class="bp-meta">
            <strong>Household:</strong> ${esc(hh.names)} (Ages ${hh.pAgeNow}${hh.hasSpouse ? ` / ${hh.sAgeNow}` : ''}) ·
            <strong>Retire:</strong> Age ${hh.pRetAge}${hh.hasSpouse ? ` / ${hh.sRetAge}` : ''} ·
            <strong>State:</strong> ${esc(hh.curStateName)}${hh.isRelocating ? ` → ${esc(hh.retStateName)}` : ''} ·
            <strong>Basis:</strong> ${esc(bp.dollarLabel)} (${esc(k.projectionBasis)} path, ${bp.startYear} rules) ·
            <strong>Generated:</strong> ${esc(bp.generatedDate)}${bp.snapshotDate ? ` · Balances as of ${esc(bp.snapshotDate)}` : ''}
          </p>
        </div>
        <div class="bp-readiness">
          <div class="bp-kicker">Plan Readiness</div>
          <div class="bp-big-pct">${k.mcSuccessRate}%</div>
          ${k.mcCi95 ? `<div class="muted-sm">95% CI ${k.mcCi95[0]}–${k.mcCi95[1]}%</div>` : ''}
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:14px">
        <div class="kpi-card">
          <div class="kpi-label">Investable Assets Today</div>
          <div class="kpi-value">${esc(fmtC(k.investableToday))}</div>
          <div class="kpi-sub">Real Estate Eq: ${esc(fmtC(k.realEstateEquityToday))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Median Ending Portfolio</div>
          <div class="kpi-value">${esc(fmtC(k.medianEndingDisplay))}</div>
          <div class="kpi-sub">${k.p10EndingDisplay != null ? `P10 Floor: ${esc(fmtC(k.p10EndingDisplay))}` : (k.survived ? 'Plan Survives' : 'Shortfall Risk')}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Lifetime Taxes + IRMAA</div>
          <div class="kpi-value">${esc(fmtC(k.lifetimeTaxPlusIrmaaDisplay))}</div>
          <div class="kpi-sub">IRMAA: ${esc(fmtC(k.lifetimeIrmaaDisplay))} (${k.irmaaYears} yrs)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Heir After-Tax Legacy</div>
          <div class="kpi-value good">${esc(fmtC(k.heirLegacyDisplay))}</div>
          <div class="kpi-sub">${k.heirTaxFreeSharePct}% tax-free (SECURE 2.0)</div>
        </div>
      </div>

      ${
        bp.warnings.length
          ? `<div class="bp-section bp-callout-warn">
              <h2>0. Input Validation Flags (${bp.warnings.length})</h2>
              <ul>${bp.warnings.map((w) => `<li><strong>[${esc(w.level.toUpperCase())}]</strong> ${esc(w.msg)}</li>`).join('')}</ul>
            </div>`
          : ''
      }

      <div class="bp-section">
        <h2>1. Portfolio Rebalancing &amp; Tax-Smart Asset Location</h2>
        <p class="bp-lead">
          Your plan transitions from <strong>${pf.curEq}% Eq / ${pf.curBond}% Bond / ${pf.curCash}% Cash</strong> today
          to <strong>${pf.tgtEq}% Eq / ${pf.tgtBond}% Bond / ${pf.tgtCash}% Cash</strong> in retirement
          (Mode: <strong>${pf.rebalanceMode === 'shortfall_guardrails' ? 'Bucket-1 Shortfall Guardrails' : 'Fixed Target Mix'}</strong>${pf.preRetireGlide ? ' + 5-Yr Pre-Retirement Glide' : ''}${pf.useBondTent ? ` + 5-Yr Bond Tent (+15% bonds, step down at age ${pf.maintainUntilAge} to ${pf.postMaintainEquityPct}% Eq)` : ''}).
        </p>
        <div class="bp-callout">
          <strong>Rebalancing Trade Summary (Today on ${esc(fmtC(k.spendableToday))} Spendable Portfolio):</strong>
          ${esc(shiftLabel(pf.eqDeltaDol, 'Equities'))} · ${esc(shiftLabel(pf.bondDeltaDol, 'Bonds/TIPS'))} · ${esc(shiftLabel(pf.cashDeltaDol, 'Cash/T-Bills'))}.
          <br/><span class="muted-sm"><strong>Execution Rule:</strong> Execute all bond/equity shifts inside <strong>Pre-Tax 401(k)/IRA</strong> and <strong>Roth/HSA</strong> first ($0 capital gains tax). Inside Taxable Brokerage, steer new savings and un-reinvested dividends to lagging asset classes instead of selling appreciated shares.</span>
        </div>
        ${
          pf.bucket1
            ? `<p class="bp-note"><strong>Bucket-1 Safety Check (Age ${pf.bucket1.anchorAge}):</strong> Target safe Bonds+Cash is <strong>${pf.bucket1.bucket1Pct}%</strong> (${pf.bucket1.bucket1Years.toFixed(1)} yrs of ${esc(fmtM(pf.bucket1.shortfallReal))}/yr portfolio shortfall — Zone: <strong>${esc(pf.bucket1.zone)}</strong>). ${
                pf.rebalanceMode === 'shortfall_guardrails'
                  ? 'During market downturns (&lt;4% equity return), spend strictly from Bucket 1 without selling depressed equities; refill back to 7 yrs on recovery or trim ≥8 yrs back to 6 yrs.'
                  : 'Switching to Bucket-1 Shortfall Guardrails adds automated crash-year equity protection.'
              }</p>`
            : ''
        }
        <table class="data-table compact">
          <thead>
            <tr>
              <th>Account Bucket</th>
              <th class="num">Balance</th>
              <th class="num">Target Equities</th>
              <th class="num">Target Bonds/TIPS</th>
              <th class="num">Target Cash</th>
              <th>Execution Rationale (Est. +${esc(fmtM(pf.assetLoc.estimatedAnnualTaxAlpha))}/yr Tax-Alpha)</th>
            </tr>
          </thead>
          <tbody>
            ${pf.assetLoc.buckets
              .map(
                (b) => `
              <tr>
                <td><strong>${esc(b.name)}</strong></td>
                <td class="num">${esc(fmtM(b.balance))}</td>
                <td class="num">${esc(fmtM(b.recEquities))}</td>
                <td class="num">${esc(fmtM(b.recBonds))}</td>
                <td class="num">${esc(fmtM(b.recCash))}</td>
                <td class="muted-sm">${esc(b.rationale)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr class="bp-total-row">
              <td><strong>Total Portfolio</strong></td>
              <td class="num"><strong>${esc(fmtM(pf.assetLocTotals.balance))}</strong></td>
              <td class="num"><strong>${esc(fmtM(pf.assetLocTotals.recEquities))}</strong></td>
              <td class="num"><strong>${esc(fmtM(pf.assetLocTotals.recBonds))}</strong></td>
              <td class="num"><strong>${esc(fmtM(pf.assetLocTotals.recCash))}</strong></td>
              <td class="muted-sm">Target Mix: ${pf.tgtEq}% Eq / ${pf.tgtBond}% Bond / ${pf.tgtCash}% Cash</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="bp-section">
        <h2>2. Roth Conversion Blueprint &amp; How to Fund Conversion Taxes</h2>
        <p class="bp-lead">
          <strong>Selected Strategy:</strong> ${esc(r.activePolicy.name)} (Ages ${r.startAge}–${r.endAge}) ·
          <strong>Tax Funding:</strong> ${r.taxSource === 'brokerage' ? 'Pay from Taxable Brokerage / Cash (Recommended)' : 'Withhold from Converted IRA'} ·
          <strong>IRMAA Buffer:</strong> ${esc(fmtM(r.irmaaBuffer))} ·
          <strong>ACA 400% FPL Guard:</strong> ${r.acaCliffGuard ? 'ON' : 'OFF'}${r.qcdAnnual > 0 ? ` · <strong>Age 70½+ QCD:</strong> ${esc(fmtM(r.qcdAnnual))}/yr` : ''}.
        </p>
        <div class="bp-callout">
          <strong>How &amp; When to Create Funds for Roth Conversion Taxes:</strong>
          ${
            r.scheduleTotals.totalEstTax > 0
              ? `Across ${r.scheduleTotals.years} active conversion year(s), conversions total <strong>${esc(fmtC(r.scheduleTotals.totalConversion))}</strong> with estimated conversion taxes totaling <strong>${esc(fmtC(r.scheduleTotals.totalEstTax))}</strong> (${esc(bp.dollarLabel)}: avg <strong>${esc(fmtM(r.scheduleTotals.avgAnnualTax))}/yr</strong>, peak <strong>${esc(fmtM(r.scheduleTotals.peakAnnualTax))}/yr</strong>${bp.dollarMode === 'future' ? ` · Today's $ total: <strong>${esc(fmtC(r.funding.totalEstConvTaxReal))}</strong>` : ''}). Paying from outside taxable accounts adds <strong>+${esc(fmtC(Math.max(0, r.fundingComparison.brokerageAdvantageReal)))}</strong> (Today's $) to heir legacy vs. IRA withholding.`
              : 'Your current configuration schedules $0 conversions (either policy is No Conversions or baseline MAGI reaches active caps).'
          }
        </div>
        <ol class="bp-steps">
          ${r.funding.waterfall
            .map(
              (w) => `<li><strong>Step ${w.step} — ${esc(w.source)}</strong> (${esc(fmtC(w.allocatedReal))} · <em>${esc(w.extraTaxDrag)}</em>): ${esc(w.detail)}</li>`
            )
            .join('')}
        </ol>
        <p class="bp-note">
          <strong>Quarterly Execution Timing:</strong> Turn off automatic brokerage DRIP 12–24 months before starting conversions so dividends collect in your settlement money market. Complete each year’s conversion by <strong>December 31</strong> (no April extension), and remit taxes in four <strong>Form 1040-ES</strong> installments (<strong>Apr 15, Jun 15, Sep 15, Jan 15</strong>) — or satisfy safe-harbor withholding (110% of prior-year tax if AGI &gt; $150k).
        </p>
        ${
          r.schedule.length
            ? `<table class="data-table compact">
                <thead>
                  <tr>
                    <th>Year / Ages</th>
                    <th class="num">Convert (${esc(bp.dollarLabel)})</th>
                    <th>Binding Limiter</th>
                    <th class="num">Est. Conv. Tax (${esc(bp.dollarLabel)})</th>
                    <th class="num">Per-Quarter 1040-ES</th>
                    <th>Primary Tax-Cash Source</th>
                  </tr>
                </thead>
                <tbody>
                  ${r.schedule
                    .map(
                      (c) => `
                    <tr>
                      <td><strong>${c.year}</strong> · ${esc(c.ageLabel)}</td>
                      <td class="num"><strong>${esc(fmtM(c.conversion))}</strong></td>
                      <td><span class="badge">${esc(c.limiter)}</span></td>
                      <td class="num">${esc(fmtM(c.estTax))}</td>
                      <td class="num">${esc(fmtM(c.quarterlyEst))}/qtr</td>
                      <td class="muted-sm">${esc(c.sourceHint)}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr class="bp-total-row">
                    <td><strong>Total (${r.scheduleTotals.years} yrs)</strong></td>
                    <td class="num"><strong>${esc(fmtM(r.scheduleTotals.totalConversion))}</strong></td>
                    <td class="muted-sm">—</td>
                    <td class="num"><strong>${esc(fmtM(r.scheduleTotals.totalEstTax))}</strong></td>
                    <td class="num muted-sm">Avg ${esc(fmtM(r.scheduleTotals.avgQuarterlyEst))}/qtr</td>
                    <td class="muted-sm">Eff. conv. tax rate: ${r.scheduleTotals.effectiveTaxPct}%</td>
                  </tr>
                </tfoot>
              </table>`
            : ''
        }
      </div>

      <div class="bp-section">
        <h2>3. Real Estate, Rental Income Management &amp; Hold vs. Sell Analysis</h2>
        ${
          bp.realEstate.rentals.length
            ? `<table class="data-table compact" style="margin-bottom:10px">
                <thead>
                  <tr>
                    <th>Rental Property</th>
                    <th class="num">Market Value</th>
                    <th class="num">Mortgage Debt</th>
                    <th class="num">Equity</th>
                    <th class="num">Net Now / yr</th>
                    <th class="num">Post-Payoff Net / yr</th>
                    <th class="num">Annual Depr.</th>
                    <th class="num">Est. Sale Tax</th>
                  </tr>
                </thead>
                <tbody>
                  ${bp.realEstate.rentals
                    .map(
                      (rt) => `
                    <tr>
                      <td><strong>${esc(rt.name)}</strong></td>
                      <td class="num">${esc(fmtM(rt.marketValue))}</td>
                      <td class="num">${esc(fmtM(rt.mortgageBalance))}</td>
                      <td class="num">${esc(fmtM(rt.equityNow))}</td>
                      <td class="num">${esc(fmtM(rt.netNow))}</td>
                      <td class="num">${esc(fmtM(rt.netPostPayoff))}</td>
                      <td class="num">${esc(fmtM(rt.annualDepr))}</td>
                      <td class="num">${esc(fmtM(rt.estSaleTaxNow))}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr class="bp-total-row">
                    <td><strong>Total (${bp.realEstate.rentalsSummary.count} ${bp.realEstate.rentalsSummary.count === 1 ? 'Property' : 'Properties'})</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.marketValue))}</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.mortgageBalance))}</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.equityNow))}</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.netNow))}</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.netPostPayoff))}</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.annualDepr))}</strong></td>
                    <td class="num"><strong>${esc(fmtM(bp.realEstate.rentalsSummary.estSaleTaxNow))}</strong></td>
                  </tr>
                </tfoot>
              </table>`
            : ''
        }
        ${
          bp.realEstate.rentals.length
            ? bp.realEstate.rentals
                .map(
                  (rt) => `
                <div class="bp-subcard">
                  <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
                    <h3 style="margin:0">${esc(rt.name)} ${rt.address ? `<span class="muted-sm">(${esc(rt.address)})</span>` : ''}</h3>
                    <span class="badge badge-green">Best Heir Outcome: ${esc(rt.bestHeir.label)}</span>
                  </div>
                  <p class="bp-note" style="margin:6px 0">
                    Value: <strong>${esc(fmtM(rt.marketValue))}</strong> · Debt: <strong>${esc(fmtM(rt.mortgageBalance))}</strong> (Payoff ${rt.payoffYear}) ·
                    Current Net Rent: <strong>${esc(fmtM(rt.netNow))}/yr</strong> → Post-Payoff: <strong>${esc(fmtM(rt.netPostPayoff))}/yr</strong> ·
                    Rent Growth: <strong>${rt.rentGrowthPct}%/yr</strong> · ROE: <strong>${rt.roePct}%</strong> · Depreciation Left: <strong>${rt.deprRemainingYrs} yrs</strong> (~${esc(fmtM(rt.annualDepr))}/yr) · Est. Immediate Sale Tax: ~${esc(fmtM(rt.estSaleTaxNow))}.
                  </p>
                  <table class="data-table compact">
                    <thead>
                      <tr>
                        <th>Rental Decision Path</th>
                        <th class="num">Lifetime Taxes + IRMAA (Today's $)</th>
                        <th class="num">Ending Spendable (Today's $)</th>
                        <th class="num">Heir After-Tax Legacy (Today's $)</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${rt.candidates
                        .map(
                          (c) => `
                        <tr class="${c.key === rt.bestHeir.key ? 'row-best' : ''}">
                          <td><strong>${esc(c.label)}</strong>${c.key === rt.bestHeir.key ? ' <span class="badge badge-green">Recommended</span>' : ''}</td>
                          <td class="num">${esc(fmtC(c.taxReal))}</td>
                          <td class="num">${esc(fmtC(c.endingReal))}</td>
                          <td class="num"><strong>${esc(fmtC(c.heirReal))}</strong></td>
                        </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                  <p class="bp-note" style="margin-top:6px"><strong>Action Guidance:</strong> ${esc(rt.recommendation)} Keep rental net cash flow routed into your tax-payment / living-cash bucket before selling appreciated equities, and note that passive depreciation shields drop once 27.5 years elapse.</p>
                </div>`
                )
                .join('')
            : '<p class="bp-lead">No rental properties configured in this plan.</p>'
        }
        <p class="bp-note">
          <strong>Primary Residence:</strong> Value ${esc(fmtM(bp.realEstate.primary.marketValue))} · Mortgage ${esc(fmtM(bp.realEstate.primary.mortgageBalance))} (Payoff ${bp.realEstate.primary.payoffYear || 'None'}).
          ${
            bp.realEstate.primary.downsizeAge > 0
              ? `Planned downsize at age <strong>${bp.realEstate.primary.downsizeAge}</strong> unlocking ~<strong>${esc(fmtM(bp.realEstate.primary.downsizeNetProceeds))}</strong> (uses IRC §121 $500k/$250k gain exclusion and adds proceeds to Brokerage cost basis).`
              : 'Planned to hold through longevity (receives full §1014 step-up in basis for heirs).'
          }
        </p>
      </div>

      <div class="bp-section">
        <h2>4. Income Sequencing, Social Security &amp; Withdrawal Guardrails</h2>
        <ul class="bp-bullets">
          ${
            !p0.isRetired
              ? `<li><strong>Working-Year Tax Sheltering (${bp.startYear}):</strong> On ${esc(fmtM(p0.salaries))} combined salary, contribute ${esc(fmtM(p0.contribPreTax))} Pre-Tax, ${esc(fmtM(p0.contribRoth))} Roth, ${esc(fmtM(p0.contribHsa))} HSA, and ${esc(fmtM(p0.contribBrok))} Taxable Brokerage before retirement.</li>`
              : ''
          }
          <li><strong>Social Security Claiming:</strong> ${esc(hh.pName)} claims at <strong>Age ${wd.ss.pClaimAge}</strong> (${esc(fmtM(wd.ss.pMonthly))}/mo)${hh.hasSpouse ? ` and ${esc(hh.sName)} at <strong>Age ${wd.ss.sClaimAge}</strong> (${esc(fmtM(wd.ss.sMonthly))}/mo)` : ''}, indexing with ${wd.ss.colaMode === 'cpi' ? 'CPI COLA' : `${wd.ss.colaCustomPct}% custom COLA`}.${
            wd.ss.bestPair && (wd.ss.bestPair.pClaimAge !== wd.ss.currentPairP || (hh.hasSpouse && wd.ss.bestPair.sClaimAge !== wd.ss.currentPairS))
              ? ` <em>Note: ${esc(hh.pName)} @ ${wd.ss.bestPair.pClaimAge}${hh.hasSpouse ? ` + ${esc(hh.sName)} @ ${wd.ss.bestPair.sClaimAge}` : ''} maximizes lifetime payout at ${esc(fmtC(wd.ss.bestPair.cumulativeReal))} (Survivor floor ${esc(fmtM(wd.ss.bestPair.survivorMonthly))}/mo).</em>`
              : ` Matches the heatmap-optimal lifetime payout pair (${esc(fmtC(wd.ss.bestPair?.cumulativeReal || 0))}).`
          }</li>
          <li><strong>Layer 1 — Spending Policy:</strong> <strong>${esc(wd.spendMeta.name)}</strong>.${
            wd.guardrails
              ? ` Live Risk-Based Guardrails (Age ${wd.guardrails.anchorAge}): Target safe spend <strong>${esc(fmtM(wd.guardrails.targetSafeMonthlyReal))}/mo</strong>; cut to ${esc(fmtM(wd.guardrails.lowerTrimmedMonthlyReal))}/mo only if portfolio falls below <strong>${esc(fmtC(wd.guardrails.lowerPortfolioReal))}</strong>; give yourself a raise to ${esc(fmtM(wd.guardrails.upperRaisedMonthlyReal))}/mo if portfolio exceeds <strong>${esc(fmtC(wd.guardrails.upperPortfolioReal))}</strong>.`
              : ''
          }</li>
          <li><strong>Layer 2 — Drawdown Order:</strong> <strong>${esc(wd.drawdownMeta.name)}</strong> — ${esc(wd.drawdownMeta.detail)}${wd.harvestLtcg ? ' Also harvest 0%-bracket LTCG gains before year-end (skipped during pre-65 ACA years and capped below IRMAA Tier 1 from age 63).' : ''}</li>
          <li><strong>Layer 3 — Bear-Market Cash Shield:</strong> ${wd.threeBucketShield ? '<strong>3-Bucket Cash Shield ON:</strong> Whenever equities drop &lt; −5%, draw living cash from Cash/HYSA first instead of selling depressed stocks; refill Cash toward 1.8×–2.0× annual outflow in strong years.' : '<strong>3-Bucket Cash Shield OFF</strong> (optional toggle in Withdrawals & Mix).'}</li>
          <li><strong>RMDs &amp; Age 59½ Rules:</strong> ${esc(hh.pName)}’s RMD starts at <strong>Age ${hh.pRmdAge}</strong>${hh.hasSpouse ? ` (${esc(hh.sName)} at <strong>Age ${hh.sRmdAge}</strong>)` : ''}. Before age 59½, draw Cash, Taxable Brokerage, Roth <em>contribution basis</em> (not Roth 401k directly — roll Roth 401k into Roth IRA first), or Rule of 55 / 72(t) SEPP to avoid the 10% early penalty.</li>
        </ul>
      </div>

      <div class="bp-section">
        <h2>5. Pre-65 Healthcare, Medicare IRMAA, LTC &amp; Heir Legacy Protection</h2>
        <ul class="bp-bullets">
          <li><strong>Pre-65 Bridge:</strong> ${hl.bridge.maxGapYears > 0 ? `Recommended <strong>${esc(hl.bridge.recommended?.name || 'ACA Bronze + HSA')}</strong> across ${hl.bridge.maxGapYears} gap year(s). Monitor ACA MAGI against the 400% FPL cliff (ACA MAGI includes untaxed Social Security).` : 'Both spouses reach Medicare age 65 before/at retirement — no pre-65 ACA gap.'}${
            hl.hsaShoeboxReceipts > 0 ? ` <strong>HSA Receipt Shoebox:</strong> ${esc(fmtM(hl.hsaShoeboxReceipts))} saved for $0-tax, $0-MAGI pre-65 pulls.` : ''
          }${safeFolder ? ` Receipt folder: <a href="${esc(safeFolder)}" target="_blank" rel="noopener noreferrer">${esc(safeFolder)}</a>${hl.hsaReceiptFolderOwner ? ` (Owner: ${esc(hl.hsaReceiptFolderOwner)})` : ''}.` : ''}${
            hl.helocBridge ? ' <strong>HELOC ACA Bridge ON:</strong> borrows gap shortfalls above cash/basis to keep MAGI under 400% FPL and repays post-65.' : ''
          }</li>
          <li><strong>Medicare IRMAA Lookback (Age 63+):</strong> MAGI starting at <strong>Age 63</strong> sets Age 65 Part B &amp; D premiums. Keep MAGI below your target IRMAA cliff minus your ${esc(fmtM(r.irmaaBuffer))} buffer.</li>
          <li><strong>Long-Term Care (${esc(hl.ltc.stateName)}):</strong> Median nursing home rate is ${esc(fmtM(hl.ltc.nursingCost))}/yr. Recommended: <strong>${esc(hl.ltc.recommended?.name)}</strong> (${hl.ltc.survivesShock ? 'survives 3-yr care shock' : 'consider Hybrid/Traditional LTC'}).</li>
          ${
            hl.widow?.applicable
              ? `<li><strong>Widow(er)’s Tax Trap &amp; SECURE 2.0 Heirs:</strong> Early transition to Single brackets at age ${hl.widow.stressAge} changes lifetime tax+IRMAA by ${hl.widow.taxDeltaReal >= 0 ? '+' : ''}${esc(fmtM(hl.widow.taxDeltaReal))}. Your plan passes <strong>${k.heirTaxFreeSharePct}%</strong> of heir value tax-free (Roth + HSA + §1014 stepped-up Brokerage &amp; Real Estate), shielding dependents from the SECURE 2.0 10-year inherited-IRA tax bomb.</li>`
              : ''
          }
        </ul>
      </div>

      <div class="bp-section">
        <h2>6. Immediate ${bp.startYear} Action Checklist &amp; Next 10 Key Milestones</h2>
        ${
          bp.actionPlan?.items?.length
            ? `<ol class="bp-steps">${bp.actionPlan.items
                .map(
                  (it) => `<li><strong>${esc(it.title)}</strong>${it.deadline ? ` <em>(Deadline: ${esc(it.deadline)})</em>` : ''}<br/><span class="muted-sm">${esc(it.detail)}</span></li>`
                )
                .join('')}</ol>`
            : '<p class="bp-note">No urgent action items in Year 0 — follow your quarterly calendar and revisit annually.</p>'
        }
        ${
          bp.milestones.length
            ? `<table class="data-table compact" style="margin-top:10px">
                <thead><tr><th>Date</th><th>Milestone</th><th>Execution Step</th></tr></thead>
                <tbody>
                  ${bp.milestones
                    .map(
                      (m) => `<tr><td style="white-space:nowrap"><strong>${esc(m.date)}</strong></td><td>${esc(m.title)}</td><td class="muted-sm">${esc(m.action)}</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : ''
        }
      </div>
    </div>
  `;
}

export function buildBlueprintDocumentHtml(bp) {
  const bodyHtml = renderBlueprintHtml(bp);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(bp.scenarioName)} — Meridian Retirement Execution Blueprint</title>
<style>
  body { font-family: Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #202124; background: #ffffff; margin: 28px 36px; line-height: 1.5; font-size: 11pt; }
  h1 { font-size: 20pt; color: #0b5d44; margin: 4px 0 6px; }
  h2 { font-size: 14pt; color: #1a73e8; border-bottom: 1.5px solid #dadce0; padding-bottom: 4px; margin: 20px 0 8px; }
  h3 { font-size: 12pt; color: #202124; margin: 12px 0 4px; }
  .bp-kicker { font-size: 9pt; letter-spacing: 0.08em; font-weight: 700; color: #0b5d44; text-transform: uppercase; }
  .bp-cover { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0b5d44; padding-bottom: 12px; margin-bottom: 14px; }
  .bp-readiness { text-align: right; background: #e6f4ea; padding: 8px 14px; border-radius: 6px; }
  .bp-big-pct { font-size: 20pt; font-weight: 700; color: #137333; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
  .kpi-card { border: 1px solid #dadce0; border-radius: 6px; padding: 8px 10px; background: #f8f9fa; }
  .kpi-label { font-size: 9pt; color: #5f6368; font-weight: 600; }
  .kpi-value { font-size: 14pt; font-weight: 700; color: #202124; margin: 2px 0; }
  .kpi-sub, .muted-sm { font-size: 9.5pt; color: #5f6368; }
  .bp-callout { background: #e8f0fe; border-left: 4px solid #1a73e8; padding: 10px 12px; margin: 8px 0 10px; }
  .bp-callout-warn { background: #fef7e0; border-left: 4px solid #b06000; padding: 10px 12px; }
  .bp-subcard { border: 1px solid #dadce0; border-radius: 6px; padding: 10px 12px; margin: 8px 0; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.5pt; }
  th { background: #e8f0fe; color: #202124; font-weight: 700; text-align: left; padding: 6px 8px; border: 1px solid #dadce0; }
  td { padding: 5px 8px; border: 1px solid #dadce0; vertical-align: top; }
  tfoot td, .bp-total-row td { font-weight: 700; background: #f1f3f4; border-top: 2px solid #9aa0a6; }
  .num { text-align: right; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 4px; background: #e8eaed; font-size: 8.5pt; font-weight: 600; }
  .badge-green { background: #e6f4ea; color: #137333; }
  .row-best { background: #f1f8f4; }
  ul, ol { margin: 6px 0 10px; padding-left: 20px; }
  li { margin: 4px 0; }
</style>
</head>
<body>
${bodyHtml}
<p class="muted-sm" style="margin-top:20px;border-top:1px solid #dadce0;padding-top:8px">Educational projection generated by Meridian Retirement Planner. Confirm tax, estate, and investment execution with your CPA or fee-only CFP before transacting.</p>
</body>
</html>`;
}

export function buildBlueprintMarkdown(bp) {
  const hh = bp.household;
  const k = bp.kpis;
  const pf = bp.portfolio;
  const r = bp.roth;
  const wd = bp.withdrawals;
  const hl = bp.healthcareAndLegacy;
  const p0 = bp.year0;

  const lines = [
    `# ${bp.scenarioName} — Meridian Retirement Execution Blueprint`,
    `*Household: ${hh.names} (Ages ${hh.pAgeNow}${hh.hasSpouse ? ` / ${hh.sAgeNow}` : ''}) · Retire: ${hh.pRetAge}${hh.hasSpouse ? ` / ${hh.sRetAge}` : ''} · State: ${hh.curStateName}${hh.isRelocating ? ` → ${hh.retStateName}` : ''} · Basis: ${bp.dollarLabel} (${k.projectionBasis} path) · Generated: ${bp.generatedDate}*`,
    '',
    '## Executive Summary',
    `- **Monte Carlo Readiness:** ${k.mcSuccessRate}%${k.mcCi95 ? ` (95% CI ${k.mcCi95[0]}–${k.mcCi95[1]}%)` : ''}`,
    `- **Investable Portfolio Today:** ${fmtC(k.investableToday)} (Real Estate Equity: ${fmtC(k.realEstateEquityToday)})`,
    `- **Median Ending Portfolio:** ${fmtC(k.medianEndingDisplay)}${k.p10EndingDisplay != null ? ` (P10 Stress Floor: ${fmtC(k.p10EndingDisplay)})` : ''}`,
    `- **Lifetime Taxes + Medicare IRMAA:** ${fmtC(k.lifetimeTaxPlusIrmaaDisplay)} (IRMAA: ${fmtC(k.lifetimeIrmaaDisplay)} across ${k.irmaaYears} yrs)`,
    `- **Heir After-Tax Legacy:** ${fmtC(k.heirLegacyDisplay)} (${k.heirTaxFreeSharePct}% tax-free under SECURE 2.0)`,
    '',
    '## 1. Portfolio Rebalancing & Asset Location',
    `- **Target Mix Shift:** ${pf.curEq}/${pf.curBond}/${pf.curCash} → ${pf.tgtEq}/${pf.tgtBond}/${pf.tgtCash} (${pf.rebalanceMode === 'shortfall_guardrails' ? 'Bucket-1 Shortfall Guardrails' : 'Fixed Target Mix'}${pf.useBondTent ? ` + 5-Yr Bond Tent until age ${pf.maintainUntilAge}` : ''})`,
    `- **Net Portfolio Shift:** Equities ${fmtM(pf.eqDeltaDol)} · Bonds ${fmtM(pf.bondDeltaDol)} · Cash ${fmtM(pf.cashDeltaDol)} (execute inside Pre-Tax/Roth/HSA first for $0 capital gains tax).`,
    `- **Estimated Asset Location Tax-Alpha:** +${fmtM(pf.assetLoc.estimatedAnnualTaxAlpha)}/yr`,
    '',
    '| Account Bucket | Balance | Equities | Bonds/TIPS | Cash | Rationale |',
    '|---|---:|---:|---:|---:|---|',
    ...pf.assetLoc.buckets.map((b) => `| ${b.name} | ${fmtM(b.balance)} | ${fmtM(b.recEquities)} | ${fmtM(b.recBonds)} | ${fmtM(b.recCash)} | ${b.rationale} |`),
    `| **Total Portfolio** | **${fmtM(pf.assetLocTotals.balance)}** | **${fmtM(pf.assetLocTotals.recEquities)}** | **${fmtM(pf.assetLocTotals.recBonds)}** | **${fmtM(pf.assetLocTotals.recCash)}** | **Target ${pf.tgtEq}/${pf.tgtBond}/${pf.tgtCash}** |`,
    '',
    '## 2. Roth Conversion & Tax-Funding Playbook',
    `- **Policy:** ${r.activePolicy.name} (Ages ${r.startAge}–${r.endAge}), Tax Funding: ${r.taxSource}, IRMAA Buffer: ${fmtM(r.irmaaBuffer)}, ACA Cliff Guard: ${r.acaCliffGuard ? 'ON' : 'OFF'}`,
    `- **Total Estimated Conversion Tax:** ${fmtC(r.scheduleTotals.totalEstTax)} (${bp.dollarLabel}: Avg ${fmtM(r.scheduleTotals.avgAnnualTax)}/yr, Peak ${fmtM(r.scheduleTotals.peakAnnualTax)}/yr${bp.dollarMode === 'future' ? `; Today's $ total: ${fmtC(r.funding.totalEstConvTaxReal)}` : ''}); Outside Funding Heir Advantage: +${fmtC(Math.max(0, r.fundingComparison.brokerageAdvantageReal))} (Today's $)`,
    '',
    ...r.funding.waterfall.map((w) => `${w.step}. **${w.source}** (${fmtC(w.allocatedReal)} · ${w.extraTaxDrag}): ${w.detail}`),
    '',
  ];

  if (r.schedule.length) {
    lines.push(`| Year / Ages | Convert (${bp.dollarLabel}) | Limiter | Est. Tax (${bp.dollarLabel}) | Quarterly 1040-ES | Cash Source |`);
    lines.push('|---|---:|---|---:|---:|---|');
    for (const c of r.schedule) {
      lines.push(`| ${c.year} (${c.ageLabel}) | ${fmtM(c.conversion)} | ${c.limiter} | ${fmtM(c.estTax)} | ${fmtM(c.quarterlyEst)}/qtr | ${c.sourceHint} |`);
    }
    lines.push(`| **Total (${r.scheduleTotals.years} yrs)** | **${fmtM(r.scheduleTotals.totalConversion)}** | — | **${fmtM(r.scheduleTotals.totalEstTax)}** | **Avg ${fmtM(r.scheduleTotals.avgQuarterlyEst)}/qtr** | **Eff. tax rate: ${r.scheduleTotals.effectiveTaxPct}%** |`);
    lines.push('');
  }

  lines.push('## 3. Real Estate & Rental Hold vs. Sell Analysis');
  if (!bp.realEstate.rentals.length) {
    lines.push('- No rental properties configured.');
  } else {
    lines.push('| Rental Property | Market Value | Mortgage Debt | Equity | Net Now / yr | Post-Payoff Net / yr | Annual Depr. | Est. Sale Tax |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const rt of bp.realEstate.rentals) {
      lines.push(`| ${rt.name} | ${fmtM(rt.marketValue)} | ${fmtM(rt.mortgageBalance)} | ${fmtM(rt.equityNow)} | ${fmtM(rt.netNow)} | ${fmtM(rt.netPostPayoff)} | ${fmtM(rt.annualDepr)} | ${fmtM(rt.estSaleTaxNow)} |`);
    }
    const rs = bp.realEstate.rentalsSummary;
    lines.push(`| **Total (${rs.count} ${rs.count === 1 ? 'Property' : 'Properties'})** | **${fmtM(rs.marketValue)}** | **${fmtM(rs.mortgageBalance)}** | **${fmtM(rs.equityNow)}** | **${fmtM(rs.netNow)}** | **${fmtM(rs.netPostPayoff)}** | **${fmtM(rs.annualDepr)}** | **${fmtM(rs.estSaleTaxNow)}** |`);
    lines.push('');
    for (const rt of bp.realEstate.rentals) {
      lines.push(`### ${rt.name}${rt.address ? ` (${rt.address})` : ''}`);
      lines.push(`- Value: ${fmtM(rt.marketValue)} · Debt: ${fmtM(rt.mortgageBalance)} (Payoff ${rt.payoffYear}) · Net Now: ${fmtM(rt.netNow)}/yr → Post-Payoff: ${fmtM(rt.netPostPayoff)}/yr · Rent Growth: ${rt.rentGrowthPct}%/yr`);
      lines.push(`- **Recommendation (${rt.bestHeir.label}):** ${rt.recommendation}`);
      lines.push("| Decision Path | Lifetime Taxes + IRMAA (Today's $) | Ending Spendable (Today's $) | Heir After-Tax Legacy (Today's $) |");
      lines.push('|---|---:|---:|---:|');
      for (const c of rt.candidates) {
        lines.push(`| ${c.label}${c.key === rt.bestHeir.key ? ' (Recommended)' : ''} | ${fmtC(c.taxReal)} | ${fmtC(c.endingReal)} | ${fmtC(c.heirReal)} |`);
      }
      lines.push('');
    }
  }
  lines.push(`- **Primary Residence:** Value ${fmtM(bp.realEstate.primary.marketValue)}, Debt ${fmtM(bp.realEstate.primary.mortgageBalance)}${bp.realEstate.primary.downsizeAge > 0 ? `, Downsize at age ${bp.realEstate.primary.downsizeAge} (+${fmtM(bp.realEstate.primary.downsizeNetProceeds)})` : ', Hold for §1014 step-up'}.`, '');

  lines.push('## 4. Income, Social Security & Withdrawals');
  if (!p0.isRetired) {
    lines.push(`- **Current Savings (${bp.startYear}):** Pre-Tax ${fmtM(p0.contribPreTax)}, Roth ${fmtM(p0.contribRoth)}, HSA ${fmtM(p0.contribHsa)}, Brokerage ${fmtM(p0.contribBrok)}`);
  }
  lines.push(`- **Social Security:** ${hh.pName} @ Age ${wd.ss.pClaimAge} (${fmtM(wd.ss.pMonthly)}/mo)${hh.hasSpouse ? ` · ${hh.sName} @ Age ${wd.ss.sClaimAge} (${fmtM(wd.ss.sMonthly)}/mo)` : ''}`);
  lines.push(`- **Spending Policy:** ${wd.spendMeta.name}${wd.guardrails ? ` (Target ${fmtM(wd.guardrails.targetSafeMonthlyReal)}/mo; Cut < ${fmtC(wd.guardrails.lowerPortfolioReal)}; Raise > ${fmtC(wd.guardrails.upperPortfolioReal)})` : ''}`);
  lines.push(`- **Drawdown Order:** ${wd.drawdownMeta.name} · **3-Bucket Shield:** ${wd.threeBucketShield ? 'ON' : 'OFF'} · **0% LTCG Harvest:** ${wd.harvestLtcg ? 'ON' : 'OFF'}`, '');

  lines.push('## 5. Healthcare, IRMAA, LTC & Estate');
  lines.push(`- **Pre-65 Medicare Bridge:** ${hl.bridge.maxGapYears > 0 ? `${hl.bridge.recommended?.name} across ${hl.bridge.maxGapYears} gap yr(s)` : 'None (retire ≥65)'}${hl.hsaShoeboxReceipts > 0 ? ` · HSA Shoebox: ${fmtM(hl.hsaShoeboxReceipts)}` : ''}${hl.hsaReceiptFolderUrl ? ` (${hl.hsaReceiptFolderUrl})` : ''}`);
  lines.push(`- **LTC (${hl.ltc.stateName}):** ${hl.ltc.recommended?.name} (${hl.ltc.survivesShock ? 'Survives 3-yr shock' : 'Review LTC insurance'})`, '');

  lines.push(`## 6. ${bp.startYear} Action Checklist & Milestones`);
  for (const it of bp.actionPlan?.items || []) {
    lines.push(`- [ ] **${it.title}**${it.deadline ? ` *(by ${it.deadline})*` : ''} — ${it.detail}`);
  }
  lines.push('', '| Date | Milestone | Action |', '|---|---|---|');
  for (const m of bp.milestones) {
    lines.push(`| ${m.date} | ${m.title} | ${m.action} |`);
  }
  return lines.join('\n');
}
