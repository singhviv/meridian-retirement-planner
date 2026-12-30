// Chronological Retirement Phases Engine & 5-8 Year Shortfall Guardrail Table
// Translates multi-decade projections into distinct, plain-English life phases
// (staggered retirement, Pre-65 ACA bridge & conversion/subsidy fork, Medicare & Pre-SS gap,
// Reverse Glide Path after Social Security, and Age-75 RMD Safety Target).

import { getAgeFromDob, resolvePlanStartYear } from '../data/taxTables2026.js';
import { getPortfolioMixForAge } from './simulation.js';

export function computeShortfallGuardrailSchedule(plan, rows = []) {
  const realRows = rows.filter((r) => r.isRetired || r.age >= (Number(plan?.household?.primary?.retireAge) || 60));
  const out = [];
  for (let i = 0; i < realRows.length; i++) {
    const r = realRows[i];
    const infl = Math.max(0.1, Number(r.inflFactor) || 1);
    const outflowReal =
      (Number(r.essentialSpending) +
        Number(r.discretionarySpending) +
        Number(r.healthcareTotal) +
        Number(r.irmaaCost) +
        Number(r.totalTax)) /
      infl;
    const guaranteedReal =
      (Number(r.ssGross) +
        Number(r.annuityIncome) +
        Math.max(0, Number(r.netRentalCashFlow)) +
        Number(r.passiveIncome) +
        Number(r.qualifiedDividends) +
        Number(r.interestIncome)) /
      infl;
    const shortfallReal = Math.max(0, outflowReal - guaranteedReal);

    const sumNext = (yrs) => {
      let s = 0;
      for (let k = 0; k < yrs; k++) {
        const rowK = realRows[i + k];
        if (!rowK) break;
        const ik = Math.max(0.1, Number(rowK.inflFactor) || 1);
        const ok =
          (Number(rowK.essentialSpending) +
            Number(rowK.discretionarySpending) +
            Number(rowK.healthcareTotal) +
            Number(rowK.irmaaCost) +
            Number(rowK.totalTax)) /
          ik;
        const gk =
          (Number(rowK.ssGross) +
            Number(rowK.annuityIncome) +
            Math.max(0, Number(rowK.netRentalCashFlow)) +
            Number(rowK.passiveIncome) +
            Number(rowK.qualifiedDividends) +
            Number(rowK.interestIncome)) /
          ik;
        s += Math.max(0, ok - gk);
      }
      return Math.round(s);
    };

    const g5 = sumNext(5);
    const g6 = sumNext(6);
    const g7 = sumNext(7);
    const g8 = sumNext(8);
    const portReal = Math.max(0, (Number(r.endSpendable) || Number(r.startSpendable) || 0) / infl);
    const recBondCashPct = portReal > 0 ? Math.min(60, Math.max(5, Math.round((g8 / portReal) * 100))) : 30;
    const recEquityPct = 100 - recBondCashPct;
    const drawPct = portReal > 0 ? Math.round((shortfallReal / portReal) * 1000) / 10 : 0;

    out.push({
      year: r.year,
      age: r.age,
      spouseAge: r.spouseAge,
      outflowReal: Math.round(outflowReal),
      guaranteedReal: Math.round(guaranteedReal),
      shortfallReal: Math.round(shortfallReal),
      guardrail5Yr: g5,
      guardrail6Yr: g6,
      guardrail7Yr: g7,
      guardrail8Yr: g8,
      portfolioReal: Math.round(portReal),
      recEquityPct,
      recBondCashPct,
      drawPct,
    });
  }
  return out;
}

export function analyzeRetirementPhases(plan, proj, mc = null) {
  const rows = proj?.rows || [];
  const hh = plan?.household || {};
  const hasSpouse = Boolean(hh.includeSpouse);
  const startYear = resolvePlanStartYear(plan);
  const pAgeNow = getAgeFromDob(hh.primary?.dob, startYear);
  const pRet = Number(hh.primary?.retireAge) || 60;
  const sRet = hasSpouse ? Number(hh.spouse?.retireAge) || pRet : pRet;
  const pSsAge = Number(hh.primary?.ssClaimAge) || 67;
  const sSsAge = hasSpouse ? Number(hh.spouse?.ssClaimAge) || 67 : pSsAge;
  const targetPreTaxAt75 = Math.max(0, Number(plan?.strategy?.targetPreTaxAt75 ?? 200000));
  const rowAt75 = rows.find((r) => r.age >= 75) || rows[rows.length - 1];
  const preTaxAt75Real = rowAt75 ? Math.round((Number(rowAt75.preTax) || 0) / Math.max(0.1, Number(rowAt75.inflFactor) || 1)) : 0;

  const avg = (arr, fn) => (arr.length ? arr.reduce((s, r) => s + fn(r), 0) / arr.length : 0);

  // Partition projection rows into human-readable chronological retirement phases
  const classifyRow = (r) => {
    const pWorking = r.primaryAlive && r.age < pRet;
    const sWorking = hasSpouse && r.spouseAlive && r.spouseAge < sRet;
    if (pWorking && (!hasSpouse || sWorking)) return 'working';
    if (pWorking !== sWorking) return 'staggered_transition';
    const anyOnAca = r.acaCoveredAdults > 0;
    const anyClaimedSs = (r.age >= pSsAge) || (hasSpouse && r.spouseAge >= sSsAge);
    if (anyOnAca && !anyClaimedSs) return 'aca_bridge';
    if (!anyClaimedSs && r.age < 73) return 'pre_ss_medicare_gap';
    if (r.age < 75) return 'ss_reverse_glide';
    return 'rmd_legacy';
  };

  const buckets = new Map();
  for (const r of rows) {
    const code = classifyRow(r);
    if (!buckets.has(code)) buckets.set(code, []);
    buckets.get(code).push(r);
  }

  const phases = [];
  const pName = hh.primary?.name || 'Primary';
  const sName = hh.spouse?.name || 'Spouse';

  if (buckets.has('staggered_transition')) {
    const slice = buckets.get('staggered_transition');
    const first = slice[0];
    const last = slice[slice.length - 1];
    const workingSpouse = first.age < pRet ? pName : sName;
    const retiredSpouse = workingSpouse === pName ? sName : pName;
    const avgSalaryReal = Math.round(avg(slice, (r) => r.salaries / r.inflFactor));
    const avgConvReal = Math.round(avg(slice, (r) => r.rothConversion / r.inflFactor));
    phases.push({
      id: 'staggered_transition',
      kicker: `${first.year}–${last.year} · Ages ${first.age}–${last.age}`,
      title: `${retiredSpouse} Retired · ${workingSpouse} Working`,
      statusTag: 'Uncapped Healthcare Window',
      badgeCls: 'badge-green',
      situation: `${workingSpouse}'s income (~${fmtUsd(avgSalaryReal)}/yr) and employer health plan cover health insurance without ACA cliff risk.`,
      decision: preTaxAt75Real > targetPreTaxAt75
        ? `Prime window to run aggressive Roth conversions (~${fmtUsd(avgConvReal)}/yr) before ${workingSpouse} retires and ACA income limits begin.`
        : `Your Age-75 Pre-Tax projection (${fmtUsd(preTaxAt75Real)}) is already near/below your ${fmtUsd(targetPreTaxAt75)} target — lock moderate conversions only up to low brackets.`,
      ctaLabel: 'Tune Conversions →',
      ctaView: 'optimize',
      ctaTab: 'roth',
    });
  }

  if (buckets.has('aca_bridge')) {
    const slice = buckets.get('aca_bridge');
    const first = slice[0];
    const last = slice[slice.length - 1];
    const avgSubReal = Math.round(avg(slice, (r) => (r.acaSubsidy || 0) / r.inflFactor));
    const avgFplCliff = Math.round(avg(slice, (r) => (r.acaFpl400 || 0) / r.inflFactor));
    const avgConvReal = Math.round(avg(slice, (r) => (r.rothConversion || 0) / r.inflFactor));
    const overCliffYrs = slice.filter((r) => r.acaOverCliff).length;
    const bothAca = slice.filter((r) => r.acaCoveredAdults >= 2).length;
    const splitAca = slice.filter((r) => r.acaCoveredAdults === 1 && r.medicareEnrolledCount >= 1).length;
    const favorConversions = preTaxAt75Real > targetPreTaxAt75 * 1.75;

    phases.push({
      id: 'aca_bridge',
      kicker: `${first.year}–${last.year} · Ages ${first.age}–${last.age}`,
      title: splitAca > 0 && bothAca > 0
        ? 'Both Retired · ACA Marketplace → Split Medicare'
        : 'Both Retired · Pre-Medicare ACA Bridge',
      statusTag: favorConversions ? 'Decision Fork: Convert vs. Subsidy' : 'Capture ACA Subsidy Window',
      badgeCls: favorConversions ? 'badge-amber' : 'badge-green',
      situation: `Before age 65 Medicare (${splitAca ? `${bothAca} yrs both on ACA, then ${splitAca} yrs split ACA + Medicare` : `${slice.length} yrs on ACA`}). Staying under ~${fmtUsd(avgFplCliff)} MAGI (400% FPL) unlocks ~${fmtUsd(Math.max(avgSubReal, 12000))}/yr in ACA subsidies.`,
      decision: favorConversions
        ? `KEY DECISION FORK: Projected Age-75 401(k)/IRA is ${fmtUsd(preTaxAt75Real)} vs. ${fmtUsd(targetPreTaxAt75)} target. Decide whether to (A) Forego ACA subsidies & pay full premiums to push larger Roth conversions now (${fmtUsd(avgConvReal)}/yr active), OR (B) Enable ACA 400% FPL Guard and bridge spending with Roth basis / Cash / HSA Shoebox.`
        : `KEY DECISION FORK: Age-75 401(k) (${fmtUsd(preTaxAt75Real)}) is manageable — keeping ACA 400% FPL Guard ON preserves ~$${Math.round(Math.max(avgSubReal, 12000) / 1000)}k/yr in tax-free subsidies while bridging living costs with Cash, HSA receipts & low-gain Brokerage.`,
      ctaLabel: 'Compare ACA vs. Roth Fork →',
      ctaView: 'optimize',
      ctaTab: 'medicare',
    });
  }

  if (buckets.has('pre_ss_medicare_gap')) {
    const slice = buckets.get('pre_ss_medicare_gap');
    const first = slice[0];
    const last = slice[slice.length - 1];
    const avgConvReal = Math.round(avg(slice, (r) => r.rothConversion / r.inflFactor));
    const irmaaLookbackStart = Math.max(first.age, 63);
    phases.push({
      id: 'pre_ss_medicare_gap',
      kicker: `${first.year}–${last.year} · Ages ${first.age}–${last.age}`,
      title: 'Medicare Gap Before Social Security Starts',
      statusTag: `Age-75 Goal: ${fmtUsd(targetPreTaxAt75)}`,
      badgeCls: preTaxAt75Real <= targetPreTaxAt75 ? 'badge-green' : 'badge-blue',
      situation: `Medicare covers health costs and Social Security hasn't started yet — leaving wide low-tax-bracket room (watch Age ${irmaaLookbackStart}+ 2-year Medicare IRMAA lookback!).`,
      decision: `3-Pronged 401(k) Attack: draw living expenses, keep bonds/slow-growth assets inside 401(k), and convert ~${fmtUsd(avgConvReal)}/yr to shrink 401(k) toward ${fmtUsd(targetPreTaxAt75)} by Age 75.`,
      ctaLabel: 'Optimize Withdrawals & Guardrails →',
      ctaView: 'optimize',
      ctaTab: 'withdrawals',
    });
  }

  if (buckets.has('ss_reverse_glide') || buckets.has('rmd_legacy')) {
    const postSlice = [...(buckets.get('ss_reverse_glide') || []), ...(buckets.get('rmd_legacy') || [])];
    const first = postSlice[0];
    const last = postSlice[postSlice.length - 1];
    const avgFloorPct = Math.round(
      avg(postSlice, (r) => {
        const out = Math.max(1, r.essentialSpending + r.discretionarySpending + r.healthcareTotal + r.irmaaCost + r.totalTax);
        const floor = r.ssGross + r.annuityIncome + Math.max(0, r.netRentalCashFlow);
        return Math.min(150, (floor / out) * 100);
      })
    );
    const reverseOn = Boolean(plan?.portfolio?.reverseGlideOnFloor);
    const startMix = getPortfolioMixForAge(plan, pRet);
    const lateMix = getPortfolioMixForAge(plan, Math.max(pSsAge, 75), { guaranteedFloorPct: avgFloorPct });

    phases.push({
      id: 'ss_reverse_glide',
      kicker: `${first.year}–${last.year} · Ages ${first.age}–${last.age}`,
      title: 'Social Security Active · Income Floor & RMD Horizon',
      statusTag: reverseOn ? `Reverse Glide Active (${Math.round(lateMix.equity * 100)}% Eq)` : `${avgFloorPct}% Floor Covered`,
      badgeCls: avgFloorPct >= 55 ? 'badge-green' : 'badge-blue',
      situation: `Social Security, pensions & rentals cover ~${avgFloorPct}% of retirement spending (${preTaxAt75Real <= targetPreTaxAt75 ? `Age-75 Pre-Tax ${fmtUsd(preTaxAt75Real)} meets ≤${fmtUsd(targetPreTaxAt75)} RMD target` : `Age-75 Pre-Tax projected at ${fmtUsd(preTaxAt75Real)} vs. ${fmtUsd(targetPreTaxAt75)} target`}).`,
      decision: reverseOn
        ? `Reverse Glide Path steps equities from ${Math.round(startMix.equity * 100)}% → ${Math.round(lateMix.equity * 100)}% once SS/pension income absorbs daily living pressure, plus Age 70½+ QCDs offset RMDs.`
        : avgFloorPct >= 50
          ? `Because guaranteed income covers ~${avgFloorPct}% of expenses, consider enabling Reverse Glide Path in Withdrawals & Mix so excess portfolio compounds for growth & inflation.`
          : `Pair Risk-Based Guardrails with Age 70½+ QCDs to protect against late-life healthcare & Widow's Single-filer bracket compression.`,
      ctaLabel: reverseOn ? 'Inspect Mix Chart →' : 'Review Reverse Glide Path →',
      ctaView: 'optimize',
      ctaTab: 'withdrawals',
    });
  }

  const succ = mc?.successRate ?? (proj?.summary?.survived ? 95 : 50);
  const spendingPolicy = plan?.strategy?.spendingPolicy || 'fixed';
  const mcExplainer =
    succ >= 95
      ? `Your plan succeeds in ${succ}% of historical market scenarios — meaning you may actually have upside room to spend slightly more, gift earlier, or skip sacrifices.`
      : succ >= 80
        ? `Your ${succ}% success score sits right inside the institutional sweet spot (80%–92%): ${spendingPolicy === 'risk_based_guardrails' ? 'Risk-Based Guardrails will automatically make tiny trims if a bad bear market hits, rather than forcing you to live frugally unnecessarily.' : 'consider Risk-Based Guardrails so temporary market dips never derail your lifestyle.'}`
        : `Your ${succ}% score flags tightening needed — review the phase decisions below (retirement timing, Risk-Based Guardrails, or Pre-65 spending bridge).`;

  return {
    headlinePlainEnglish: mcExplainer,
    phaseCount: phases.length,
    phases,
    preTaxAt75Real,
    targetPreTaxAt75,
    rmdTargetMet: preTaxAt75Real <= targetPreTaxAt75,
  };
}

function fmtUsd(n) {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 10_000) return `$${Math.round(v / 1000)}k`;
  return `$${v.toLocaleString()}`;
}
