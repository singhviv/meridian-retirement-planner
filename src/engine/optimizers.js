import { runProjection, getBucket1ZoneThresholds } from './simulation.js';
import { runMonteCarlo, runHistoricalCrashStressTests } from './monteCarlo.js';
import { getStateInfo } from '../data/stateData.js';
import { getEffectiveAccounts } from '../data/defaults.js';
import { getAgeFromDob, getRmdStartAge, getTaxTable, resolvePlanStartYear } from '../data/taxTables2026.js';

export const ROTH_POLICIES = [
  { id: 'none', name: 'No Conversions (Baseline)', short: 'No Conversions' },
  { id: 'fill12', name: 'Fill 12% Federal Bracket', short: 'Fill 12%' },
  { id: 'roth_ladder', name: 'Pre-59½ Roth Conversion Ladder (5-Yr Bridge)', short: 'Roth Ladder' },
  { id: 'fill22_irmaa1', name: 'Fill 22% (Cap Under IRMAA Tier 1)', short: 'Fill 22% + IRMAA Cap' },
  { id: 'fill22_full', name: 'Fill 22% Federal Bracket (Full)', short: 'Fill 22% Full' },
  { id: 'fill24_irmaa2', name: 'Fill 24% (Cap Under IRMAA Tier 2)', short: 'Fill 24% + IRMAA 2' },
  { id: 'fill24_full', name: 'Fill 24% Federal Bracket (Full)', short: 'Fill 24% Full' },
];

// Layer 1: Account Drawdown Order (WHERE you pull cash from to minimize lifetime tax)
export const DRAWDOWN_ORDERS = [
  {
    id: 'standard',
    name: 'Standard Sequential',
    tagline: 'Taxable Brokerage → Cash → Pre-Tax → Roth',
    detail: 'Maximizes tax-deferred compounding early, though can create larger RMDs at age 73–75.',
  },
  {
    id: 'bracket_fill',
    name: 'Bracket-Fill Pre-Tax',
    tagline: 'Fill 12% bracket from Pre-Tax before Brokerage',
    detail: 'Smooths lifetime marginal tax brackets and trims future RMD spikes without aggressive Roth conversions.',
  },
  {
    id: 'pro_rata',
    name: 'Pro-Rata Blended',
    tagline: 'Proportional pulls across Brokerage & Pre-Tax',
    detail: 'Draws proportionally from Taxable and Pre-Tax accounts to keep effective tax rates steady and moderate RMDs.',
  },
  {
    id: 'aca_aware',
    name: 'ACA-Aware Pre-65',
    tagline: 'Cash → Brokerage → Roth pre-65, Bracket-Fill 65+',
    detail: 'Prioritizes low-MAGI sources during pre-Medicare bridge years to preserve ACA subsidies under 400% FPL.',
  },
];

// Layer 3: Dynamic Spending / Safe Withdrawal Rate Policy (HOW MUCH you spend each year)
export const SPENDING_POLICIES = [
  {
    id: 'fixed',
    name: 'Fixed Real Spending',
    tagline: 'Inflation-adjusted Spending Smile (constant real path)',
    detail: 'Follows your Go-Go / Slow-Go / No-Go budget steadily regardless of market swings — simple, but requires higher reserves.',
  },
  {
    id: 'guyton_klinger',
    name: 'Guyton-Klinger Guardrails',
    tagline: '±10% discretionary flex on ±20% withdrawal-rate shifts',
    detail: 'Classic withdrawal-rate corridor rule. Useful for steady retirees, though ignores future Social Security jumps.',
  },
  {
    id: 'risk_based_guardrails',
    name: 'Risk-Based Guardrails',
    tagline: 'Income Lab / Total-Risk triggers anchored to live probability of success',
    detail: 'Adjusts spending only when remaining-horizon success rate crosses Upper (95%) or Lower (60%) guardrails — accounts for future SS, rentals & mortgages.',
    featured: true,
  },
];

// Legacy export kept for backwards compatibility
export const WITHDRAWAL_METHODS = DRAWDOWN_ORDERS;

// 1. Compare all 6 multi-year Roth conversion policies + Brokerage vs IRA tax funding
export function compareRothPolicies(plan) {
  const results = ROTH_POLICIES.map((pol) => {
    const proj = runProjection(plan, { rothPolicyOverride: pol.id });
    return {
      ...pol,
      totalConvertedReal: proj.summary.totalRothConvertedReal,
      lifetimeTaxesReal: proj.summary.lifetimeTaxesReal,
      lifetimeIrmaaReal: proj.summary.lifetimeIrmaaReal,
      irmaaYears: proj.summary.irmaaYears,
      heirLegacyReal: proj.summary.heirAfterTaxReal,
      heirTaxFreeSharePct: proj.summary.heirTaxFreeSharePct,
      endingPortfolioReal: proj.summary.endingPortfolioReal,
      rows: proj.rows,
    };
  });

  const baseline = results[0];
  let best = results[0];
  for (const r of results) {
    r.netGainVsNone = r.heirLegacyReal - baseline.heirLegacyReal;
    r.taxDeltaVsNone = r.lifetimeTaxesReal - baseline.lifetimeTaxesReal;
    // Composite score favors heir after-tax wealth while penalizing excessive IRMAA surcharges
    const score = r.heirLegacyReal - r.lifetimeIrmaaReal * 0.6;
    const bestScore = best.heirLegacyReal - best.lifetimeIrmaaReal * 0.6;
    if (score > bestScore) best = r;
  }

  for (const r of results) {
    r.overConverts =
      r.id !== 'none' &&
      r.id !== best.id &&
      (r.netGainVsNone < -10000 || (r.totalConvertedReal > best.totalConvertedReal + 50000 && best.netGainVsNone - r.netGainVsNone > 25000));
  }

  const activePolicyId = plan.strategy.rothPolicy || 'none';
  const activeObj = results.find((r) => r.id === activePolicyId) || baseline;
  const activeConvRows = (activeObj.rows || []).filter((rw) => (rw.rothConversion || 0) > 500);
  const recConvRows = (best.rows || []).filter((rw) => (rw.rothConversion || 0) > 500);
  const rateSample = activeConvRows.length ? activeConvRows : recConvRows;
  const avgConvFedPct = rateSample.length
    ? Math.round((rateSample.reduce((s, rw) => s + (Number(rw.marginalRate) || 0), 0) / rateSample.length) * 100)
    : Math.round((Number(baseline.rows?.[0]?.marginalRate) || 0.22) * 100);
  const rmdRows = (baseline.rows || []).filter((rw) => rw.age >= 75);
  const avgRmdFedPct = rmdRows.length
    ? Math.round((rmdRows.reduce((s, rw) => s + (Number(rw.marginalRate) || 0), 0) / rmdRows.length) * 100)
    : avgConvFedPct;

  const startYr = resolvePlanStartYear(plan);
  const pAgeNow = getAgeFromDob(plan.household?.primary?.dob, startYr);
  const rmdAge = getRmdStartAge(plan.household?.primary?.dob);
  const runwayYears = Math.max(0, rmdAge - pAgeNow);
  const effAcc = getEffectiveAccounts(plan);
  const preTaxNow = (effAcc.preTax || 0) + (effAcc.preTaxSpouse || 0);
  const isLargeIra = preTaxNow >= 1500000 && best.totalConvertedReal < preTaxNow * 0.7;
  const heirRatePct = Math.round((Number(plan.household?.heirMarginalRate) || 0.32) * 100);
  const overConvLossVsRecReal = Math.round(best.netGainVsNone - activeObj.netGainVsNone);
  const overConversionWarn =
    activePolicyId !== 'none' &&
    activePolicyId !== best.id &&
    (activeObj.netGainVsNone < -10000 || (activeObj.totalConvertedReal > best.totalConvertedReal + 50000 && overConvLossVsRecReal > 25000));

  // Brokerage vs IRA withholding comparison on active or recommended policy
  const testPol = plan.strategy.rothPolicy === 'none' ? best.id : plan.strategy.rothPolicy;
  const brokFunded = runProjection(plan, { rothPolicyOverride: testPol, rothTaxSourceOverride: 'brokerage' });
  const iraFunded = runProjection(plan, { rothPolicyOverride: testPol, rothTaxSourceOverride: 'ira' });

  return {
    policies: results,
    recommended: best,
    diagnostics: {
      avgConvFedPct,
      avgRmdFedPct,
      pAgeNow,
      rmdAge,
      runwayYears,
      preTaxNow,
      isLargeIra,
      heirRatePct,
      heirCentsOnDollar: Math.max(0, 100 - heirRatePct),
      overConversionWarn,
      overConvLossVsRecReal,
      activePolicyName: activeObj.name,
      bestPolicyName: best.name,
    },
    fundingComparison: {
      policyName: ROTH_POLICIES.find((p) => p.id === testPol)?.name || testPol,
      brokerageHeirReal: brokFunded.summary.heirAfterTaxReal,
      iraHeirReal: iraFunded.summary.heirAfterTaxReal,
      brokerageAdvantageReal: brokFunded.summary.heirAfterTaxReal - iraFunded.summary.heirAfterTaxReal,
    },
  };
}

// 1b. Roth Conversion Tax Funding Planner & Tax-Minimizing Cash-Sourcing Strategies
export function analyzeRothTaxFundingStrategies(plan, rothCmp = null) {
  const cmp = rothCmp || compareRothPolicies(plan);
  const acc = getEffectiveAccounts(plan);
  const hh = plan.household;
  const startYear = resolvePlanStartYear(plan);
  const pAgeNow = getAgeFromDob(hh.primary.dob, startYear);
  const stdDed = getTaxTable(startYear).standardDeduction;
  const startAge = Number(plan.strategy.rothStartAge) || Number(hh.primary.retireAge) || 60;
  const endAge = Math.max(startAge, Number(plan.strategy.rothEndAge) || 74);
  const activePolId = plan.strategy.rothPolicy === 'none' ? cmp.recommended.id : plan.strategy.rothPolicy;
  const targetPol = cmp.policies.find((p) => p.id === activePolId) || cmp.recommended;
  const rows = targetPol?.rows || [];

  const convRows = rows.filter((r) => (r.rothConversion || 0) > 500);
  const windowYears = Math.max(1, convRows.length || Math.max(1, endAge - startAge + 1));
  let totalConvReal = 0;
  let totalEstConvTaxReal = 0;
  let peakAnnualTaxReal = 0;
  let totalRentalPassiveInWindowReal = 0;

  for (const r of convRows) {
    const convReal = r.rothConversion / (r.inflFactor || 1);
    const marg = Math.max(0.12, Number(r.marginalRate) || 0.22);
    const stInfo = getStateInfo(r.state || hh.retirementState || hh.state);
    const stMarg = stInfo.iraExempt ? 0 : (Number(r.stateMarginalRate) || stInfo.rate);
    const estTaxReal = convReal * (marg + stMarg);
    totalConvReal += convReal;
    totalEstConvTaxReal += estTaxReal;
    if (estTaxReal > peakAnnualTaxReal) peakAnnualTaxReal = estTaxReal;
    const rentPassReal = (Math.max(0, r.netRentalCashFlow || 0) + (r.passiveIncome || 0)) / (r.inflFactor || 1);
    totalRentalPassiveInWindowReal += rentPassReal;
  }

  const avgAnnualTaxReal = convRows.length ? totalEstConvTaxReal / convRows.length : 0;
  const avgAnnualRentalPassiveReal = convRows.length ? totalRentalPassiveInWindowReal / convRows.length : 0;

  // Outside liquidity audit
  const cashAvail = Math.max(0, acc.cash || 0);
  const brokerageAvail = Math.max(0, acc.brokerage || 0);
  const basisRatio = brokerageAvail > 0 ? Math.min(1, Math.max(0.15, (acc.brokerageBasis || 0) / brokerageAvail)) : 0.6;
  const embeddedGainPct = Math.round((1 - basisRatio) * 100);
  const yearsUntilWindow = Math.max(0, startAge - pAgeNow);

  // Personalized 4-Step Tax-Minimizing Cash-Funding Waterfall
  let remTax = totalEstConvTaxReal;
  // Step 1: Dedicated Cash reserve (keep 25% emergency buffer, use up to 75% for tax funding at 0% extra tax)
  const cashUsable = Math.round(cashAvail * 0.75);
  const fromCash = Math.min(remTax, cashUsable);
  remTax -= fromCash;

  // Step 2: Redirect up to 40% of net rental & passive cash flow during conversion years to quarterly estimated taxes (Form 1040-ES)
  const rentalUsable = Math.round(totalRentalPassiveInWindowReal * 0.4);
  const fromRental = Math.min(remTax, rentalUsable);
  remTax -= fromRental;

  // Step 3: High-basis / Specific-ID Taxable Brokerage lots (tax-loss harvest losers + sell highest-basis lots first)
  const fromBrokerage = Math.min(remTax, brokerageAvail);
  remTax -= fromBrokerage;
  // Assume Specific-ID selection cuts realized gain ratio roughly in half vs average portfolio gain
  const specificIdGainShare = Math.max(0.05, (1 - basisRatio) * 0.5);
  const estBrokLtcgDragReal = Math.round(fromBrokerage * specificIdGainShare * 0.188); // 15% LTCG + potential NIIT

  // Step 4: Remaining funding gap -> build a pre-retirement Cash War Chest or cap conversions
  const fundingGapReal = Math.max(0, Math.round(remTax));
  const warChestAnnualSave = yearsUntilWindow > 0 ? Math.round(fundingGapReal / yearsUntilWindow) : 0;
  const coveragePct = totalEstConvTaxReal > 0 ? Math.min(100, Math.round(((totalEstConvTaxReal - fundingGapReal) / totalEstConvTaxReal) * 100)) : 100;

  const waterfall = [
    {
      step: 1,
      source: 'Cash / HYSA / T-Bill Reserves',
      allocatedReal: Math.round(fromCash),
      extraTaxDrag: '0% extra tax',
      detail: `Uses up to 75% of your ${fmtCompactSimple(cashAvail)} Cash bucket (keeping 25% emergency reserve) with zero capital gains or IRMAA impact.`,
    },
    {
      step: 2,
      source: 'Net Rental, Dividend & Passive Cash Flow',
      allocatedReal: Math.round(fromRental),
      extraTaxDrag: '0% forced sales',
      detail:
        avgAnnualRentalPassiveReal > 500
          ? `Redirects ~40% of your ${fmtCompactSimple(avgAnnualRentalPassiveReal)}/yr net rental & passive cash flow directly into Form 1040-ES quarterly tax payments.`
          : 'Turn off automatic dividend reinvestment (DRIP) in taxable brokerage and route dividends/interest directly to your tax cash bucket.',
    },
    {
      step: 3,
      source: 'High-Basis / Specific-ID Brokerage Lots',
      allocatedReal: Math.round(fromBrokerage),
      extraTaxDrag: estBrokLtcgDragReal > 500 ? `~${fmtCompactSimple(estBrokLtcgDragReal)} est. LTCG` : 'Minimal LTCG',
      detail: `Sells highest-cost-basis lots (Specific-ID) and tax-loss harvested positions from your ${fmtCompactSimple(brokerageAvail)} brokerage (${embeddedGainPct}% avg embedded gain) to minimize LTCG & 3.8% NIIT stacking.`,
    },
    {
      step: 4,
      source: fundingGapReal > 0 ? 'Pre-Retirement Roth Tax War Chest' : 'Surplus Outside Liquidity Buffer',
      allocatedReal: fundingGapReal,
      extraTaxDrag: fundingGapReal > 0 ? '0% if pre-built' : 'Fully covered',
      detail:
        fundingGapReal > 0
          ? yearsUntilWindow > 0
            ? `Redirect ${fmtCompactSimple(warChestAnnualSave)}/yr over the next ${yearsUntilWindow} working yrs into a T-Bill/HYSA war chest to close the remaining gap tax-free.`
            : 'Since conversion window is active now, cap annual conversions to match available cash/brokerage rather than withholding from the IRA.'
          : `Your outside Cash + Brokerage (${fmtCompactSimple(cashAvail + brokerageAvail)}) fully covers the estimated ${fmtCompactSimple(totalEstConvTaxReal)} conversion tax bill without touching the IRA.`,
    },
  ];

  const strategies = [
    {
      id: 'cash_tbills',
      name: '1. Cash, HYSA & T-Bill Ladder',
      badge: '0% Extra Tax',
      badgeTone: 'green',
      fit: `Available today: ${fmtCompactSimple(cashAvail)}`,
      how: 'Pay quarterly estimated taxes (Form 1040-ES) directly from Cash, HYSA, or maturing Treasury Bills timed to April/June/Sept/Jan tax deadlines.',
      taxBenefit: 'Triggers $0 capital gains, adds $0 to MAGI, and never pushes you across a Medicare IRMAA or 3.8% NIIT cliff.',
      watchOut: 'Keep at least 6–12 months of core living expenses untouched as your emergency/downturn reserve.',
    },
    {
      id: 'specific_id_tlh',
      name: '2. Specific-ID High-Basis Lots & Tax-Loss Harvesting',
      badge: 'Low LTCG Drag',
      badgeTone: 'green',
      fit: `Brokerage: ${fmtCompactSimple(brokerageAvail)} (~${embeddedGainPct}% gain)`,
      how: 'Elect Specific Identification (SpecID) at your custodian instead of FIFO; sell your highest-cost-basis shares or pair appreciated lots with harvested losses to raise cash nearly tax-free.',
      taxBenefit: 'Prevents capital gains from stacking on top of Roth conversion ordinary income, avoiding 15%/20% LTCG and the 3.8% NIIT surtax.',
      watchOut: 'Respect the 30-day IRS wash-sale rule when harvesting losses; verify lot basis before placing trades.',
    },
    {
      id: 'rental_dividends',
      name: '3. Redirect Net Rental Cash Flow, Dividends & Consulting',
      badge: 'Zero Asset Sales',
      badgeTone: 'green',
      fit: avgAnnualRentalPassiveReal > 500 ? `~${fmtCompactSimple(avgAnnualRentalPassiveReal)}/yr in window` : 'Turn off DRIP in Brokerage',
      how: 'Turn off automatic dividend reinvestment (DRIP) in taxable accounts and route net rental cash flow, bond interest, or part-time consulting cash directly into a tax-reserve sweep account.',
      taxBenefit: 'Since dividends and net rental income are already taxed in the year earned, using that cash for Roth tax payments incurs zero additional tax.',
      watchOut: 'Align cash accumulation with safe-harbor quarterly estimated tax dates (100%/110% of prior-year tax) to avoid underpayment penalties.',
    },
    {
      id: 'war_chest',
      name: '4. Build a Pre-Retirement "Roth Tax War Chest"',
      badge: 'Best 1–3 Yrs Out',
      badgeTone: 'blue',
      fit: yearsUntilWindow > 0 ? `${yearsUntilWindow} yrs before Age ${startAge}` : 'Use during final working yrs',
      how: 'In your final 1–3 high-earning years before retirement, funnel RSU vests, annual bonuses, or excess taxable savings directly into short-term T-Bills or Money Market funds.',
      taxBenefit: 'T-Bill interest is state-tax-exempt (huge win in high-tax states like CA/NY) and guarantees day-1 tax cash without selling equities during a downturn.',
      watchOut: 'Avoid over-hoarding cash more than 3–4 years ahead to limit bull-market opportunity cost.',
    },
    {
      id: 'daf_qcd_offset',
      name: '5. Bunch Charitable Gifts (DAF) & Age 70½ QCDs',
      badge: 'Cuts Tax Bill Directly',
      badgeTone: 'blue',
      fit: 'Pairs with big conversion yrs',
      how: 'Donate highly appreciated brokerage shares to a Donor-Advised Fund (DAF) in a peak Roth conversion year to itemize a large deduction — and use Qualified Charitable Distributions (QCDs) at 70½+.',
      taxBenefit: 'Eliminates embedded capital gains on donated shares AND directly offsets ordinary income from the Roth conversion (lowering both tax and cash needed!).',
      watchOut: `Works best when bunched charitable deductions exceed the ${startYear} standard deduction (${fmtCompactSimple(stdDed.mfj)} MFJ / ${fmtCompactSimple(stdDed.single)} Single).`,
    },
    {
      id: 'ira_withholding_bridge',
      name: '6. Last Resort: Margin/PAL Bridge vs. IRA Withholding',
      badge: startAge < 60 ? 'Avoid IRA <59½' : 'Last Resort Only',
      badgeTone: 'amber',
      fit: `Outside pay beats IRA by +${fmtCompactSimple(Math.max(0, cmp.fundingComparison.brokerageAdvantageReal))}`,
      how: 'Only if liquidating highly appreciated stock would trigger a massive 20% LTCG + NIIT + IRMAA spike, consider a brief Pledged Asset Line (PAL) repaid in a lower-tax year — or scale conversions down instead of withholding from the IRA.',
      taxBenefit: 'Every $1 withheld from the IRA permanently shrinks tax-free Roth compounding; paying outside preserves 100% of converted dollars.',
      watchOut: startAge < 60
        ? 'CRITICAL: Withholding tax from an IRA conversion before age 59½ triggers a 10% IRS early-withdrawal penalty on the withheld amount!'
        : 'Margin/PAL interest rates are variable — never carry long-term leverage solely to fund conversions.',
    },
  ];

  return {
    policyName: targetPol?.name || activePolId,
    isFallbackToRec: plan.strategy.rothPolicy === 'none',
    conversionYears: convRows.length,
    windowLabel: `Age ${startAge}–${endAge}`,
    totalConvReal: Math.round(totalConvReal),
    totalEstConvTaxReal: Math.round(totalEstConvTaxReal),
    avgAnnualTaxReal: Math.round(avgAnnualTaxReal),
    peakAnnualTaxReal: Math.round(peakAnnualTaxReal),
    outsideLiquidityReal: Math.round(cashAvail + brokerageAvail),
    cashAvail: Math.round(cashAvail),
    brokerageAvail: Math.round(brokerageAvail),
    embeddedGainPct,
    fundingGapReal,
    coveragePct,
    brokerageAdvantageReal: Math.max(0, cmp.fundingComparison.brokerageAdvantageReal),
    waterfall,
    strategies,
  };
}

function fmtCompactSimple(val) {
  const n = Number(val) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${Math.round(abs / 1e3)}k`;
  return `${sign}$${Math.round(abs)}`;
}

// 2a. Compare all 4 Account Drawdown Orders (WHERE to pull from — keeps active Spending Policy & 3-Bucket constant)
// Full-engine MC is heavier than the old flow replay → memoize per plan and use common random numbers
// (same seed for every option) with 150 trials so option-vs-option differences are not sampling noise.
const _cmpMemo = new Map();
function memoCompare(tag, plan, fn) {
  const key = tag + JSON.stringify(plan);
  if (_cmpMemo.has(key)) return _cmpMemo.get(key);
  if (_cmpMemo.size > 12) _cmpMemo.clear();
  const v = fn();
  _cmpMemo.set(key, v);
  return v;
}

export function compareDrawdownOrders(plan) {
  return memoCompare('dd', plan, () => DRAWDOWN_ORDERS.map((m) => {
    const mc = runMonteCarlo(plan, { drawdownOrderOverride: m.id, trials: 150 });
    const crashes = runHistoricalCrashStressTests(plan, { drawdownOrderOverride: m.id });
    const c2000 = crashes.find((c) => c.id === '2000_lost_decade');
    const c1966 = crashes.find((c) => c.id === '1966_stagflation');
    return {
      ...m,
      successRate: mc.successRate,
      medianEndingReal: mc.medianEndingReal,
      p10EndingReal: mc.p10EndingReal,
      lifetimeTaxesReal: mc.base.summary.lifetimeTaxPlusIrmaaReal,
      heirLegacyReal: mc.base.summary.heirAfterTaxReal,
      survives2000: c2000?.survived ?? true,
      survives1966: c1966?.survived ?? true,
      end2000Real: c2000?.endingPortfolioReal ?? 0,
      end1966Real: c1966?.endingPortfolioReal ?? 0,
    };
  }));
}

// 2b. Compare all 3 Dynamic Spending Policies (HOW MUCH to spend — Fixed vs Guyton-Klinger vs Risk-Based Guardrails)
export function compareSpendingPolicies(plan) {
  return memoCompare('sp', plan, () => SPENDING_POLICIES.map((pol) => {
    const mc = runMonteCarlo(plan, { spendingPolicyOverride: pol.id, trials: 150 });
    const crashes = runHistoricalCrashStressTests(plan, { spendingPolicyOverride: pol.id });
    const c2000 = crashes.find((c) => c.id === '2000_lost_decade');
    const c1966 = crashes.find((c) => c.id === '1966_stagflation');
    return {
      ...pol,
      successRate: mc.successRate,
      medianEndingReal: mc.medianEndingReal,
      p10EndingReal: mc.p10EndingReal,
      lifetimeTaxesReal: mc.base.summary.lifetimeTaxPlusIrmaaReal,
      survives2000: c2000?.survived ?? true,
      survives1966: c1966?.survived ?? true,
      end2000Real: c2000?.endingPortfolioReal ?? 0,
      end1966Real: c1966?.endingPortfolioReal ?? 0,
    };
  }));
}

// Legacy alias kept for compatibility
export function compareWithdrawalStrategies(plan) {
  return compareDrawdownOrders(plan);
}

// 3. Asset Location Advisor (maps target equities/bonds/cash across tax buckets + tax-alpha estimate)
export function analyzeAssetLocation(plan) {
  const acc = getEffectiveAccounts(plan);
  const total = Math.max(1, acc.spendableTotal);
  const targetEq = (Number(plan.portfolio.targetEquityPct) || 60) / 100;
  const targetBond = (Number(plan.portfolio.targetBondPct) || 35) / 100;
  const targetCash = (Number(plan.portfolio.targetCashPct) || 5) / 100;

  let needEq = total * targetEq;
  let needBond = total * targetBond;
  let needCash = total * targetCash;

  // Step 1: Cash bucket holds Cash first
  const cashInCash = Math.min(acc.cash, needCash);
  needCash -= cashInCash;

  // Step 2: Roth & HSA hold highest-growth Equities (0% tax on compounding & withdrawal)
  const eqInRoth = Math.min(acc.roth, needEq);
  needEq -= eqInRoth;
  const bondInRoth = Math.max(0, acc.roth - eqInRoth);
  needBond = Math.max(0, needBond - bondInRoth);

  const eqInHsa = Math.min(acc.hsa, needEq);
  needEq -= eqInHsa;
  const bondInHsa = Math.max(0, acc.hsa - eqInHsa);
  needBond = Math.max(0, needBond - bondInHsa);

  // Step 3: Pre-Tax IRA/401k shelters tax-inefficient Bonds (ordinary-income interest sheltered)
  const bondInPreTax = Math.min(acc.preTax, needBond);
  needBond -= bondInPreTax;
  const eqInPreTax = Math.max(0, acc.preTax - bondInPreTax);
  needEq = Math.max(0, needEq - eqInPreTax);

  // Step 4: Taxable Brokerage holds tax-efficient Total Market Index ETFs (qualified dividends + LTCG + step-up)
  const eqInBrok = Math.min(acc.brokerage, needEq);
  const bondInBrok = Math.max(0, acc.brokerage - eqInBrok);

  // Annual tax-alpha estimate (~0.25%–0.45% on relocated bond/equity assets)
  const shelteredBonds = bondInPreTax;
  const taxFreeEquities = eqInRoth + eqInHsa;
  const estimatedAnnualTaxAlpha = Math.round(shelteredBonds * 0.0042 + taxFreeEquities * 0.0022);

  return {
    estimatedAnnualTaxAlpha,
    tenYearCompoundedAlpha: Math.round(estimatedAnnualTaxAlpha * 13.5),
    buckets: [
      {
        name: 'Pre-Tax (401k / Trad IRA)',
        balance: acc.preTax,
        recEquities: eqInPreTax,
        recBonds: bondInPreTax,
        recCash: 0,
        rationale: 'Shelter high-yield taxable bonds & TIPS here to avoid annual ordinary-income tax drag and dampen RMD growth.',
      },
      {
        name: 'Tax-Free (Roth IRA / 401k)',
        balance: acc.roth,
        recEquities: eqInRoth,
        recBonds: bondInRoth,
        recCash: 0,
        rationale: 'Hold highest-expected-return equities (US/Intl growth & broad index) for 100% tax-free compounding and heir legacy.',
      },
      {
        name: 'Triple Tax-Free HSA',
        balance: acc.hsa,
        recEquities: eqInHsa,
        recBonds: bondInHsa,
        recCash: 0,
        rationale: 'Invest aggressively in equities and preserve receipts to fund late-life Medicare & LTC completely tax-free.',
      },
      {
        name: 'Taxable Brokerage',
        balance: acc.brokerage,
        recEquities: eqInBrok,
        recBonds: bondInBrok,
        recCash: 0,
        rationale: 'Hold low-turnover index ETFs (0%/15% LTCG, foreign tax credit, and step-up in basis for heirs) or muni bonds if bonds overflow.',
      },
      {
        name: 'Cash / HYSA / T-Bills',
        balance: acc.cash,
        recEquities: 0,
        recBonds: 0,
        recCash: acc.cash,
        rationale: 'Dedicated 1.5–2.5 year Downturn Shield reserve so you never sell equities during a bear market.',
      },
    ],
  };
}

// 4. Pre-65 Medicare Bridge Analyzer + 400% FPL Cliff Audit
export function analyzeMedicareBridge(plan, baseProj) {
  const p = plan.household.primary;
  const s = plan.household.spouse;
  const hasSpouse = !!plan.household.includeSpouse;
  const pGap = Math.max(0, 65 - Number(p.retireAge));
  const sGap = hasSpouse ? Math.max(0, 65 - Number(s.retireAge)) : 0;
  const maxGapYears = Math.max(pGap, sGap);

  const gapRows = (baseProj?.rows || []).filter(
    (r) => (r.age >= Number(p.retireAge) && r.age < 65) || (hasSpouse && r.spouseAge >= Number(s.retireAge) && r.spouseAge < 65)
  );

  const options = [
    {
      id: 'aca_bronze_hsa',
      name: 'ACA Bronze HDHP + HSA Max-Out',
      bestFor: 'Healthy early retirees managing MAGI under 400% FPL',
      notes: 'Lowest premiums + lets you keep contributing to your triple-tax-free HSA (reducing MAGI) until 6 months before Medicare (age 64.5).',
    },
    {
      id: 'aca_silver',
      name: 'ACA Silver (Subsidy-Sensitive)',
      bestFor: 'Households with moderate ongoing healthcare utilization',
      notes: 'Balances deductible protection with ACA Premium Tax Credits when MAGI stays under 400% FPL (avoid big IRA pulls during gap).',
    },
    {
      id: 'cobra',
      name: 'Employer COBRA (18-Month Cap)',
      bestFor: 'Short gaps (<=18 months) or keeping existing specialists',
      notes: 'Full employer + employee cost (~$10.8k/adult/yr) with zero income testing, allowing large Roth conversions in Year 1 without ACA cliff loss.',
    },
    {
      id: 'spouse_plan',
      name: 'Spouse Employer Coverage',
      bestFor: 'Staggered retirement when one spouse stays employed',
      notes: 'Most cost-effective bridge if one spouse remains on an employer group plan until the other reaches age 65.',
    },
  ].map((opt) => {
    const test = runProjection({ ...plan, strategy: { ...plan.strategy, medicareBridge: opt.id } });
    const bridgeCostReal = test.rows
      .filter((r) => (r.age >= Number(p.retireAge) && r.age < 65) || (hasSpouse && r.spouseAge >= Number(s.retireAge) && r.spouseAge < 65))
      .reduce((sum, r) => sum + r.healthcareTotal / r.inflFactor, 0);
    return { ...opt, totalGapHealthcareReal: Math.round(bridgeCostReal) };
  });

  const recommended =
    maxGapYears === 0
      ? null
      : maxGapYears <= 2 && plan.strategy.rothPolicy !== 'none'
      ? options.find((o) => o.id === 'cobra')
      : options.find((o) => o.id === 'aca_bronze_hsa');

  // Compare HELOC ACA-Cliff Arbitrage vs standard draws across pre-65 gap years
  const isGapRow = (r) =>
    (r.age >= Number(p.retireAge) && r.age < 65) || (hasSpouse && r.spouseAge >= Number(s.retireAge) && r.spouseAge < 65);
  const noHelocProj = !plan.strategy?.helocAcaBridge && baseProj ? baseProj : runProjection(plan, { helocAcaBridgeOverride: false });
  const withHelocProj = plan.strategy?.helocAcaBridge && baseProj ? baseProj : runProjection(plan, { helocAcaBridgeOverride: true });
  const noHelocGap = noHelocProj.rows.filter(isGapRow);
  const withHelocGap = withHelocProj.rows.filter(isGapRow);
  const noHelocGapHealthReal = noHelocGap.reduce((sum, r) => sum + r.healthcareTotal / r.inflFactor, 0);
  const withHelocGapHealthReal = withHelocGap.reduce((sum, r) => sum + r.healthcareTotal / r.inflFactor, 0);
  const gapHealthSavedReal = Math.round(noHelocGapHealthReal - withHelocGapHealthReal);
  const totalHelocBorrowedReal = withHelocProj.summary.totalHelocBorrowedReal || 0;
  const totalHelocInterestReal = withHelocProj.summary.totalHelocInterestReal || 0;
  const netArbitrageReal = Math.round(gapHealthSavedReal - totalHelocInterestReal);
  const helocComparison = {
    overCliffYearsNoHeloc: noHelocGap.filter((r) => r.acaOverCliff).length,
    overCliffYearsWithHeloc: withHelocGap.filter((r) => r.acaOverCliff).length,
    gapHealthSavedReal,
    totalHelocBorrowedReal,
    totalHelocInterestReal,
    netArbitrageReal,
    worthConsidering: totalHelocBorrowedReal > 0 && netArbitrageReal > 1000,
  };

  return {
    pGap,
    sGap,
    maxGapYears,
    gapRows,
    options,
    recommended,
    helocComparison,
  };
}

// 4b. Bucket-1 Years-of-Shortfall Readiness & Safe/Caution/Danger Zone Diagnostics (Manish Post #2)
export function analyzeBucket1Readiness(plan, baseProj) {
  const proj = baseProj || runProjection(plan);
  const rows = proj.rows || [];
  const anchorRow = rows.find((r) => r.isRetired) || rows[0];
  if (!anchorRow) return null;

  const thresh = getBucket1ZoneThresholds(anchorRow.age);
  const bucket1Pct = Number(anchorRow.bucket1Pct) || 0;
  const bucket1Years = Number(anchorRow.bucket1Years) || 0;
  const shortfallReal = Math.round((anchorRow.portfolioShortfall || 0) / (anchorRow.inflFactor || 1));
  const zone = anchorRow.bucket1Zone || thresh.zoneForPct(bucket1Pct);

  const fixedProj =
    (plan.portfolio?.rebalanceMode || 'fixed_mix') === 'fixed_mix' && baseProj
      ? baseProj
      : runProjection(plan, { rebalanceModeOverride: 'fixed_mix' });
  const guardProj =
    (plan.portfolio?.rebalanceMode || 'fixed_mix') === 'shortfall_guardrails' && baseProj
      ? baseProj
      : runProjection(plan, { rebalanceModeOverride: 'shortfall_guardrails' });

  const gRows = guardProj.rows || [];
  const refills = gRows.filter((r) => r.rebalanceAction === 'refill_to_7yr').length;
  const trims = gRows.filter((r) => r.rebalanceAction === 'trim_to_6yr').length;
  const crashHolds = gRows.filter((r) => r.rebalanceAction === 'hold_crash').length;

  return {
    anchorAge: anchorRow.age,
    bucket1Pct,
    bucket1Years,
    shortfallReal,
    zone,
    safeMax: thresh.safeMax,
    cautionMax: thresh.cautionMax,
    fixedEndingReal: fixedProj.summary.endingPortfolioReal,
    guardrailEndingReal: guardProj.summary.endingPortfolioReal,
    guardrailHeirReal: guardProj.summary.heirAfterTaxReal,
    fixedHeirReal: fixedProj.summary.heirAfterTaxReal,
    refills,
    trims,
    crashHolds,
  };
}

// 5. Long-Term Care (LTC) Strategy Recommender + 3-Year Care Shock Survival
export function analyzeLtcOptions(plan) {
  const activeState = plan.household.retirementState || plan.household.state;
  const st = getStateInfo(activeState);

  const noShock = runProjection(plan, { ltcShockOverride: false });
  const withShock = runProjection(plan, { ltcShockOverride: true });

  const strategies = [
    {
      id: 'self_insure',
      name: 'Self-Insure + HSA & Home Equity Reserve',
      upfrontCost: '$0 premiums',
      detail: 'Preserve HSA and primary home equity as a dedicated late-life care reserve. Best when net worth easily survives a 3-year shock.',
    },
    {
      id: 'hybrid',
      name: 'Hybrid Life + LTC (10-Pay)',
      upfrontCost: '~$12k/yr (ages 55–64)',
      detail: 'Locks in guaranteed tax-free LTC pool (~65% care offset) while paying a death benefit to heirs if LTC is never needed.',
    },
    {
      id: 'traditional',
      name: 'Traditional LTC Insurance',
      upfrontCost: '~$5.8k/yr ongoing',
      detail: 'Highest leverage per premium dollar (~72% care offset), though subject to future carrier rate increases.',
    },
    {
      id: 'medicaid_trust',
      name: 'Irrevocable Asset-Protection Trust',
      upfrontCost: 'Legal setup (5-yr lookback)',
      detail: 'Estate-attorney Medicaid planning trust established 5+ years before care to shield primary residence and legacy.',
    },
  ].map((s) => {
    const res = runProjection(
      { ...plan, strategy: { ...plan.strategy, ltcStrategy: s.id } },
      { ltcShockOverride: true }
    );
    return {
      ...s,
      survivesShock: res.summary.survived,
      endingUnderShockReal: res.summary.endingPortfolioReal,
      heirUnderShockReal: res.summary.heirAfterTaxReal,
    };
  });

  const recommended = strategies.find((s) => s.id === 'self_insure')?.survivesShock && withShock.summary.endingPortfolioReal > 600000
    ? strategies[0]
    : strategies[1];

  return {
    stateName: st.name,
    nursingCost: st.nursingCost,
    assistedCost: st.assistedCost,
    homeAideCost: st.homeAideCost,
    threeYearNursingTotal: st.nursingCost * 3,
    baselineEndingReal: noShock.summary.endingPortfolioReal,
    shockEndingReal: withShock.summary.endingPortfolioReal,
    shockImpactReal: noShock.summary.endingPortfolioReal - withShock.summary.endingPortfolioReal,
    survivesShock: withShock.summary.survived,
    strategies,
    recommended,
  };
}

// 6. Widow's Tax Trap Survivor Stress Test (spouse passes early -> MFJ shifts to Single)
export function analyzeWidowTaxTrap(plan, baseProj) {
  if (!plan.household.includeSpouse) {
    return { applicable: false };
  }
  const pAgeNow = getAgeFromDob(plan.household.primary.dob, resolvePlanStartYear(plan));
  const stressAge = Math.max(pAgeNow + 10, Math.min(78, (Number(plan.household.primary.retireAge) || 60) + 14));
  const widowProj = runProjection(plan, { widowAgeOverride: stressAge });
  const base = baseProj || runProjection(plan);

  return {
    applicable: true,
    stressAge,
    spouseName: plan.household.spouse.name || 'Spouse',
    primaryName: plan.household.primary.name || 'Primary',
    survives: widowProj.summary.survived,
    baseTaxesReal: base.summary.lifetimeTaxPlusIrmaaReal,
    widowTaxesReal: widowProj.summary.lifetimeTaxPlusIrmaaReal,
    taxDeltaReal: widowProj.summary.lifetimeTaxPlusIrmaaReal - base.summary.lifetimeTaxPlusIrmaaReal,
    baseIrmaaReal: base.summary.lifetimeIrmaaReal,
    widowIrmaaReal: widowProj.summary.lifetimeIrmaaReal,
    widowEndingReal: widowProj.summary.endingPortfolioReal,
    baseEndingReal: base.summary.endingPortfolioReal,
  };
}
