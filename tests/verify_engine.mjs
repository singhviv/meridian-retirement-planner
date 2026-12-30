import './_pinYear.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDemoPlan, createBlankPlan, getEffectiveAccounts, getRentalNetCashFlow, migratePlanSchema, CUSTOM_BUCKET_PRESETS } from '../src/data/defaults.js';
import { computeAnnualTaxes, calcIrmaa, computeRothHeadroom, calcAcaAnnualCost, calcStateTaxDetailed } from '../src/engine/taxEngine.js';
import { BUNDLED_TAX_PACKS } from '../src/data/taxYears/bundled.js';
import {
  validateTaxPack,
  registerRuntimeTaxPack,
  resolvePlanStartYear,
  getSaltCapForYear,
  getTaxTable,
} from '../src/data/taxTables2026.js';
import { buildSocialSecurityHeatmap, getSsAdjustmentFactor } from '../src/engine/socialSecurity.js';
import { runProjection, getPortfolioMixForAge, getBucket1ZoneThresholds } from '../src/engine/simulation.js';
import { runMonteCarlo, runHistoricalCrashStressTests, wilsonInterval, calibrateGompertzMode } from '../src/engine/monteCarlo.js';
import { compareRothPolicies, compareWithdrawalStrategies, analyzeAssetLocation, analyzeMedicareBridge, analyzeLtcOptions, analyzeWidowTaxTrap, analyzeBucket1Readiness } from '../src/engine/optimizers.js';
import { computeMilestones, buildIcsCalendar } from '../src/engine/milestones.js';
import { parseNaturalLanguageScenario } from '../src/engine/nlScenarioParser.js';
import { searchOverviewAssistant } from '../src/engine/assistantGuide.js';
import { runStressSuite, buildStressActionItems, STRESS_PRESETS } from '../src/engine/stressLab.js';
import { validatePlan } from '../src/engine/insights.js';
import {
  buildExecutionBlueprint,
  renderBlueprintHtml,
  buildBlueprintDocumentHtml,
  buildBlueprintMarkdown,
} from '../src/engine/executionBlueprint.js';

const plan = createDemoPlan();

// 1. Tax engine: 2026 MFJ brackets + SS torpedo + IRMAA
const t1 = computeAnnualTaxes({
  filingStatus: 'mfj', stateCode: 'CA', primaryAge: 68, spouseAge: 66, spouseAlive: true,
  inflFactor: 1, wagesAndOrdinary: 60000, iraAndRothConv: 40000, ltcgIncome: 20000, ssGross: 50000,
});
assert.ok(t1.taxableSs > 0 && t1.taxableSs <= 50000 * 0.85, 'SS provisional taxation active');
assert.ok(t1.federalTax > 0 && t1.stateTax > 0, 'CA federal and state tax positive');

const tFl = computeAnnualTaxes({
  filingStatus: 'mfj', stateCode: 'FL', primaryAge: 68, spouseAge: 66, spouseAlive: true,
  inflFactor: 1, wagesAndOrdinary: 60000, iraAndRothConv: 40000, ltcgIncome: 20000, ssGross: 50000,
});
assert.equal(tFl.stateTax, 0, 'Florida 0% state tax');

const irmaa0 = calcIrmaa(210000, 'mfj', 2, 1);
const irmaa1 = calcIrmaa(225000, 'mfj', 2, 1);
assert.equal(irmaa0.tier, 0);
assert.equal(irmaa1.tier, 1);
assert.ok(irmaa1.surcharge > 2000, 'IRMAA Tier 1 applies to both spouses');

// 2. Roth 3-step headroom respects IRMAA cliff buffer
const hr = computeRothHeadroom({
  policy: 'fill22_irmaa1', filingStatus: 'mfj', primaryAge: 64, spouseAge: 62, spouseAlive: true,
  inflFactor: 1, baselineOrdinary: 40000, ltcgIncome: 10000, ssGross: 0, irmaaBuffer: 4000, preTaxAvailable: 500000,
});
assert.ok(hr.recommendedConversion > 0 && hr.recommendedConversion <= 218000 - 4000 - 50000, 'Roth headroom capped below IRMAA Tier 1 minus buffer');

// 3. Social Security adjustments & 9x9 heatmap
assert.ok(Math.abs(getSsAdjustmentFactor(67) - 1.0) < 0.001);
assert.ok(Math.abs(getSsAdjustmentFactor(70) - 1.24) < 0.001);
assert.ok(Math.abs(getSsAdjustmentFactor(62) - 0.70) < 0.005);
const ssMap = buildSocialSecurityHeatmap(plan);
assert.equal(ssMap.grid.length, 9);
assert.equal(ssMap.grid[0].length, 9);
assert.ok(ssMap.best.cumulativeReal > 1000000);

// 4. Unified projection & rental payoff jump
const proj = runProjection(plan);
assert.ok(proj.rows.length > 35, 'Full longevity horizon simulated');
assert.ok(proj.summary.heirAfterTaxReal > 0, 'Heir legacy computed');
const rCf = getRentalNetCashFlow(plan.realEstate.rentals[0], 2026);
assert.ok(rCf.netPostPayoff > rCf.netNow, 'Rental cash flow jumps after mortgage payoff');

// 5. Custom buckets: spendable vs earmarked + ownership
const planWithCb = createDemoPlan();
planWithCb.accounts.customBuckets.push({ ...CUSTOM_BUCKET_PRESETS[0], id: 'cb_529' }); // 529 earmarked
planWithCb.accounts.customBuckets.push({ ...CUSTOM_BUCKET_PRESETS[1], id: 'cb_rsu' }); // RSU spendable
const eff = getEffectiveAccounts(planWithCb);
assert.equal(eff.earmarked, 95000, 'Earmarked 529 separated');
assert.ok(eff.brokerage > plan.accounts.brokerage, 'Spendable RSU merged into brokerage');
assert.ok(Object.keys(eff.byOwner).length >= 2, 'By-owner breakdown populated');

// 6. Monte Carlo + 4 historical crashes
const mc = runMonteCarlo(plan, { trials: 500 });
assert.ok(mc.successRate >= 0 && mc.successRate <= 100);
assert.equal(mc.bands.length, proj.rows.length);
const crashes = runHistoricalCrashStressTests(plan);
assert.equal(crashes.length, 4, 'All 4 historical crash eras replayed');

// 7. Optimizers
const rothCmp = compareRothPolicies(plan);
assert.equal(rothCmp.policies.length, 7, 'All 7 Roth policies compared');
const wdCmp = compareWithdrawalStrategies(plan);
assert.equal(wdCmp.length, 4, 'All 4 withdrawal strategies compared');
const loc = analyzeAssetLocation(plan);
assert.ok(loc.estimatedAnnualTaxAlpha > 0);
const bridge = analyzeMedicareBridge(plan, proj);
assert.ok(bridge.maxGapYears > 0);
const ltc = analyzeLtcOptions(plan);
assert.equal(ltc.strategies.length, 4);
const widow = analyzeWidowTaxTrap(plan, proj);
assert.equal(widow.applicable, true);

// 8. Milestones + RFC 5545 .ics export
const ms = computeMilestones(plan);
assert.ok(ms.some((m) => m.title.includes('Medicare Initial Enrollment')));
assert.ok(ms.some((m) => m.title.includes('Rental Mortgage Paid Off')));
const ics = buildIcsCalendar(ms);
assert.ok(ics.includes('BEGIN:VCALENDAR') && ics.includes('TRIGGER:-P90D') && ics.includes('TRIGGER:-P30D'));

// 9. Natural-Language What-If Parser (all 6 example prompts + crash simulation)
const nl1 = parseNaturalLanguageScenario('Retire 3 years earlier, move to Florida, and cut spending by 10%', plan);
assert.equal(nl1.plan.household.primary.retireAge, 57);
assert.equal(nl1.plan.household.retirementState, 'FL');
assert.ok(nl1.changes.length >= 3);

const nl2 = parseNaturalLanguageScenario('Retire at 58, claim Social Security at 70, and fill 24% Roth bracket', plan);
assert.equal(nl2.plan.household.primary.retireAge, 58);
assert.equal(nl2.plan.household.primary.ssClaimAge, 70);
assert.equal(nl2.plan.strategy.rothPolicy, 'fill24_full');
assert.equal(nl2.plan.meta.nlPrompt, 'Retire at 58, claim Social Security at 70, and fill 24% Roth bracket');

const nl3 = parseNaturalLanguageScenario('Downsize home at 70 for $400k and sell rental 1 at age 65', plan);
assert.equal(nl3.plan.realEstate.primary.planDownsize, true);
assert.equal(nl3.plan.realEstate.primary.downsizeAge, 70);
assert.equal(nl3.plan.realEstate.primary.downsizeNetProceeds, 400000);
assert.equal(nl3.plan.realEstate.rentals[0].sellAge, 65);

const nl4 = parseNaturalLanguageScenario('30% market crash at retirement with Guyton-Klinger guardrails and 3-year LTC shock', plan);
assert.equal(nl4.plan.strategy.crashPctAtRetirement, 30);
assert.equal(nl4.plan.strategy.withdrawalMethod, 'guardrails');
assert.equal(nl4.plan.strategy.simulateLtcShock, true);
const mcCrash = runMonteCarlo(nl4.plan, { trials: 200 });
assert.ok(mcCrash.medianEndingReal < mc.medianEndingReal, '30% market crash + LTC shock lowers median ending portfolio');

const nl5 = parseNaturalLanguageScenario('Add $35k/yr consulting income from age 60 to 65 and live to 98', plan);
assert.ok(nl5.plan.otherIncome.some((x) => x.annual === 35000 && x.startAge === 60 && x.endAge === 65));
assert.equal(nl5.plan.household.primary.longevityAge, 98);

const nl6 = parseNaturalLanguageScenario('Move to Texas, shift to 70% equities, and add $150k one-time gift at age 68', plan);
assert.equal(nl6.plan.household.retirementState, 'TX');
assert.equal(nl6.plan.portfolio.targetEquityPct, 70);
assert.ok(nl6.plan.expenses.oneTimeEvents.some((e) => e.amount === 150000 && e.age === 68));

// 10. Blank plan, schema migration, Spending Smile phases & multi-year milestones
const blank = migratePlanSchema(createBlankPlan());
assert.equal(blank.realEstate.rentals.length, 0);
assert.equal(blank.expenses.goGoPct, 105);
assert.equal(blank.expenses.slowGoPct, 88);
assert.equal(blank.expenses.noGoPct, 78);

const multiPlan = migratePlanSchema(createDemoPlan());
multiPlan.expenses.goGoPct = 110;
multiPlan.expenses.slowGoPct = 85;
multiPlan.expenses.noGoPct = 70;
multiPlan.expenses.oneTimeEvents = [
  { id: 'evt_tuition', name: 'College Tuition Support', age: 54, amount: 120000, years: 6 },
];
const multiProj = runProjection(multiPlan);
const r53 = multiProj.rows.find((r) => r.age === 53);
const r54 = multiProj.rows.find((r) => r.age === 54);
const r59 = multiProj.rows.find((r) => r.age === 59);
const r60 = multiProj.rows.find((r) => r.age === 60);
assert.ok(r54 && r59 && r54.discretionarySpending / r54.inflFactor > r53.discretionarySpending / r53.inflFactor + 18000, 'Multi-year milestone adds $20k/yr real at start age 54');
assert.ok(r59.discretionarySpending / r59.inflFactor > r53.discretionarySpending / r53.inflFactor + 18000, 'Multi-year milestone still active in year 6 (age 59)');
assert.ok(r60, 'Simulation continues past multi-year milestone');
assert.ok(Math.abs((proj.rows[0].primarySalary + proj.rows[0].spouseSalary) - proj.rows[0].salaries) < 1, 'Primary + Spouse salary equals Joint salaries');
const r72 = proj.rows.find((r) => r.age === 72);
assert.ok(r72 && Math.abs((r72.primarySsGross + r72.spouseSsGross) - r72.ssGross) < 1, 'Primary + Spouse SS equals Joint SS');
assert.ok(Number.isFinite(mc.bands[0].spouseAge), 'Monte Carlo bands expose spouseAge for dual chart markers');
const spouseLaterPlan = migratePlanSchema(createDemoPlan());
spouseLaterPlan.household.spouse.retireAge = 65;
const spouseLaterMc = runMonteCarlo(spouseLaterPlan, { trials: 200 });
assert.ok(spouseLaterMc.medianEndingReal > mc.medianEndingReal, 'Delaying spouse retirement independently improves median ending portfolio');
const lastBand = mc.bands[mc.bands.length - 1];
assert.ok(Math.abs(lastBand.cumTaxPlusIrmaaReal - mc.base.summary.lifetimeTaxPlusIrmaaReal) <= 2, 'Final cumulative tax band matches summary Lifetime Taxes + IRMAA');
const noRothPlan = migratePlanSchema(createDemoPlan());
noRothPlan.strategy.rothPolicy = 'none';
const fill24Plan = migratePlanSchema(createDemoPlan());
fill24Plan.strategy.rothPolicy = 'fill24_full';
const mcNoRoth = runMonteCarlo(noRothPlan, { trials: 100 });
const mcFill24 = runMonteCarlo(fill24Plan, { trials: 100 });
assert.notEqual(
  mcNoRoth.bands[mcNoRoth.bands.length - 1].cumTaxPlusIrmaaReal,
  mcFill24.bands[mcFill24.bands.length - 1].cumTaxPlusIrmaaReal,
  'Lifetime tax line dynamically changes when Roth conversion policy changes'
);
const s = proj.summary;
const legacyParts =
  s.endingRothReal +
  s.endingBrokerageReal +
  s.endingCashReal +
  s.heirPreTaxAfterTaxReal +
  s.heirHsaAfterTaxReal +
  s.endingEarmarkedReal +
  s.endingPrimaryEquityReal +
  s.endingRentalEquityReal;
assert.ok(Math.abs(legacyParts - s.heirAfterTaxReal) <= 5, 'Itemized Heir After-Tax Legacy components sum exactly to heirAfterTaxReal');
assert.ok(
  Math.abs(s.lifetimeFedTaxReal + s.lifetimeStateTaxReal + s.lifetimeIrmaaReal - s.lifetimeTaxPlusIrmaaReal) <= 3,
  'Federal + State + IRMAA taxes sum exactly to lifetimeTaxPlusIrmaaReal'
);
assert.ok(
  crashes.every((c) => c.survived && c.depletedAge === null),
  'Well-funded demo plan survives all 4 historical crashes without false tax-convergence depletion'
);
const stressedPlan = migratePlanSchema(createDemoPlan());
stressedPlan.expenses.buckets[1].annual = 260000;
const stressedCrashes = runHistoricalCrashStressTests(stressedPlan);
const depCrash = stressedCrashes.find((c) => !c.survived);
assert.ok(
  depCrash && Number.isFinite(depCrash.depletedAge) && Number.isFinite(depCrash.depletedSpouseAge),
  'Genuinely depleted crash replay reports both primary depletedAge and spouse depletedSpouseAge'
);
const { analyzeRothTaxFundingStrategies, compareDrawdownOrders, compareSpendingPolicies } = await import('../src/engine/optimizers.js');
const { getFpl2026 } = await import('../src/data/taxTables2026.js');
const { analyzeRiskBasedGuardrails } = await import('../src/engine/riskGuardrails.js');

const fundPlan = analyzeRothTaxFundingStrategies(plan);
assert.ok(fundPlan.waterfall.length === 4 && fundPlan.strategies.length === 6, 'Roth tax funding waterfall (4 steps) and playbook (6 strategies) compute cleanly');
assert.ok(fundPlan.totalEstConvTaxReal > 0 && fundPlan.coveragePct >= 0 && fundPlan.coveragePct <= 100, 'Roth tax funding computes valid tax cash requirements and coverage');

// 11. Progressive 2026 State Tax (CA 9.3%), Official 2026 ACA 400% FPL ($132k/4), Decoupled Withdrawals & Risk-Based Guardrails
const caMid = computeAnnualTaxes({
  filingStatus: 'mfj',
  stateCode: 'CA',
  primaryAge: 55,
  spouseAge: 53,
  spouseAlive: true,
  dependentsCount: 2,
  inflFactor: 1,
  wagesAndOrdinary: 300000,
  iraAndRothConv: 0,
  ltcgIncome: 0,
  ssGross: 0,
});
assert.ok(Math.abs(caMid.stateMarginalRate - 0.093) < 0.0005, `CA MFJ $300k hits exact 9.3% marginal bracket (got ${caMid.stateMarginalRate})`);
const caLean = computeAnnualTaxes({
  filingStatus: 'mfj',
  stateCode: 'CA',
  primaryAge: 55,
  spouseAge: 53,
  spouseAlive: true,
  dependentsCount: 2,
  inflFactor: 1,
  wagesAndOrdinary: 100000,
  iraAndRothConv: 0,
  ltcgIncome: 0,
  ssGross: 0,
});
assert.ok(caLean.stateEffectiveRate < 0.045, `CA MFJ $100k has progressive effective rate <4.5% (got ${(caLean.stateEffectiveRate * 100).toFixed(2)}%)`);
const caHigh = computeAnnualTaxes({
  filingStatus: 'mfj',
  stateCode: 'CA',
  primaryAge: 55,
  spouseAge: 53,
  spouseAlive: true,
  inflFactor: 1,
  wagesAndOrdinary: 1200000,
  iraAndRothConv: 0,
  ltcgIncome: 0,
  ssGross: 0,
});
assert.ok(caHigh.stateMarginalRate >= 0.123, `CA MFJ $1.2M triggers 1% Prop 63/1 surtax (got ${caHigh.stateMarginalRate})`);

// Official 2026 HHS FPL: Family of 4 = $33,000 -> 400% FPL = $132,000
assert.equal(getFpl2026(4), 33000, '2026 HHS FPL for family of 4 is $33,000');
assert.equal(getFpl2026(4) * 4, 132000, '400% FPL for family of 4 is $132,000');
assert.ok(getFpl2026(4, 'AK') > 33000 && getFpl2026(4, 'HI') > 33000, 'AK and HI use higher 2026 HHS FPL tables');

// True Post-Conversion ACA MAGI Cliff Bug Regression Test:
// Early retiree in CA doing Fill 24% Full Roth conversions must trigger Over 400% Cliff ($0 subsidy)
const acaPlan = migratePlanSchema(createDemoPlan());
acaPlan.household.primary.retireAge = 55;
acaPlan.household.spouse.retireAge = 53;
acaPlan.strategy.rothStartAge = 55;
acaPlan.strategy.rothPolicy = 'fill24_full';
acaPlan.strategy.acaCliffGuard = false;
const acaProj = runProjection(acaPlan);
const gapYear = acaProj.rows.find((r) => r.age >= 55 && r.age < 65 && r.magi > r.acaFpl400);
assert.ok(gapYear, 'Pre-65 gap year with Fill 24% Roth conversions exceeds 400% FPL');
assert.ok(gapYear.acaOverCliff === true && gapYear.acaSubsidy === 0 && gapYear.acaFplPct > 400, 'High-MAGI pre-65 Roth conversion year accurately triggers hard 400% FPL cliff ($0 subsidy)');

// With ACA Cliff Guard ON + ACA-Aware drawdown, pre-65 Roth conversions are capped below 400% FPL
acaPlan.strategy.acaCliffGuard = true;
acaPlan.strategy.drawdownOrder = 'aca_aware';
const guardedProj = runProjection(acaPlan);
const guardedGap = guardedProj.rows.find((r) => r.age === gapYear.age);
assert.ok(guardedGap.rothConversion < gapYear.rothConversion, 'ACA Cliff Guard reduces pre-65 Roth conversions to stay under 400% FPL');

// Decoupled Withdrawal Layers + Risk-Based Guardrails verification
const rbgPlan = migratePlanSchema(createDemoPlan());
rbgPlan.strategy.drawdownOrder = 'bracket_fill';
rbgPlan.strategy.threeBucketShield = true;
rbgPlan.strategy.spendingPolicy = 'risk_based_guardrails';
const rbgProj = runProjection(rbgPlan);
const rbgAnalysis = analyzeRiskBasedGuardrails(rbgPlan, proj.rows);
assert.ok(rbgAnalysis && rbgAnalysis.lowerPortfolioReal < rbgAnalysis.anchorPortfolioReal && rbgAnalysis.anchorPortfolioReal < rbgAnalysis.upperPortfolioReal, 'Risk-Based Guardrails computes intuitive Lower < Start Portfolio < Upper triggers');
assert.ok(rbgAnalysis.lowerTrimmedSpendReal >= rbgAnalysis.essentialFloorReal, 'Risk-Based Guardrails protects Essential Living floor');
assert.ok(rbgAnalysis.schedule.length >= 3, 'Risk-Based Guardrails produces multi-decade retirement trigger schedule');
const rbgMc = runMonteCarlo(rbgPlan, { trials: 150 });
assert.ok(rbgMc.successRate >= 90 && rbgMc.medianEndingReal > 1000000 && rbgProj.rows.length > 0, `Risk-Based Guardrails preserves strong readiness & ending wealth (got ${rbgMc.successRate}%, med $${rbgMc.medianEndingReal})`);
const ddCmp = compareDrawdownOrders(plan);
const spCmp = compareSpendingPolicies(plan);
assert.ok(ddCmp.length === 4 && spCmp.length === 3, 'Decoupled compareDrawdownOrders (4) and compareSpendingPolicies (3) run cleanly');


// 12. Projection basis: median (geometric) path must be more conservative than the arithmetic average path
{
  const avgPlan = createDemoPlan();
  avgPlan.portfolio.projectionBasis = 'average';
  const med = runProjection(createDemoPlan()).summary;
  const avg = runProjection(avgPlan).summary;
  assert.equal(med.projectionBasis, 'median');
  assert.ok(med.endingPortfolioReal < avg.endingPortfolioReal, 'median path below average path');
  assert.equal(med.baseYear, 2026);
}

// 13. Every historical crash replays without errors (deterministic override + stress-test API) & stagflation hurts
{
  const ids = ['1929_depression', '1966_stagflation', '2000_lost_decade', '2022_dual_drawdown'];
  const base = runProjection(createDemoPlan()).summary.endingPortfolioReal;
  for (const id of ids) {
    const p = createDemoPlan();
    p.strategy.crashOverride = id;
    const r = runProjection(p);
    assert.ok(r.rows.length > 30, `crash ${id} projects full horizon`);
    const mc = runMonteCarlo(p, { trials: 40 });
    assert.ok(mc.successRate >= 0 && mc.successRate <= 100, `MC with crash ${id}`);
  }
  const p66 = createDemoPlan();
  p66.strategy.crashOverride = '1966_stagflation';
  assert.ok(runProjection(p66).summary.endingPortfolioReal < base, '1966 stagflation replay (incl. CPI) lowers ending wealth');
  const st = runHistoricalCrashStressTests(createDemoPlan());
  assert.equal(st.length, 4);
}

// 14. Early-access rules: penalties when tapping pre-tax before 59½; Rule of 55 / 72(t) avoid them
{
  const early = createDemoPlan();
  early.household.includeSpouse = false;
  early.household.primary.retireAge = 50;
  early.accounts.brokerage = 0; early.accounts.cash = 20000; early.accounts.roth = 0; early.accounts.hsa = 0;
  early.accounts.preTax = 2500000; early.household.primary.contribBrokerage = 0; early.household.primary.contribRoth = 0;
  early.strategy.rothPolicy = 'none';
  const pen = runProjection(early).summary.lifetimePenaltyReal;
  assert.ok(pen > 0, 'pre-59½ pre-tax withdrawals incur the 10% penalty');
  const r55 = JSON.parse(JSON.stringify(early)); r55.household.primary.retireAge = 55; r55.household.primary.ruleOf55 = true;
  const noR55 = JSON.parse(JSON.stringify(early)); noR55.household.primary.retireAge = 55;
  assert.ok(runProjection(r55).summary.lifetimePenaltyReal < runProjection(noR55).summary.lifetimePenaltyReal, 'Rule of 55 reduces penalties');
  const sepp = JSON.parse(JSON.stringify(early)); sepp.household.primary.sepp72tAnnual = 90000;
  assert.ok(runProjection(sepp).summary.lifetimePenaltyReal < pen, '72(t) SEPP payments are penalty-free');
}

// 15. Per-owner RMDs start at each owner's own SECURE 2.0 age; spousal rollover at first death
{
  const p = createDemoPlan();
  p.strategy.rothPolicy = 'none';
  p.accounts.owners.preTax = 'Spouse';
  const rows = runProjection(p).rows;
  const first = rows.find((r) => r.rmdRequired > 0);
  assert.equal(first.age, 75, 'primary (born 1977) RMDs begin at his own age 75');
  const s74 = rows.find((r) => r.spouseAge === 74);
  const s75 = rows.find((r) => r.spouseAge === 75);
  assert.ok(s75.rmdRequired > s74.rmdRequired * 3, 'spouse-owned IRA RMDs begin at spouse age 75 (born 1979), not at primary age');
}

// 16. Tax-aware Monte Carlo: all return models, confidence interval, stochastic longevity, reproducible
{
  for (const model of ['normal', 'fat_tail', 'bootstrap']) {
    const p = createDemoPlan(); p.portfolio.mcReturnModel = model;
    const mc = runMonteCarlo(p, { trials: 60 });
    assert.equal(mc.model, model);
    assert.ok(mc.successCi95[0] <= mc.successRate && mc.successRate <= mc.successCi95[1], `${model} CI brackets success rate`);
    assert.ok(mc.bands.length === mc.base.rows.length);
    assert.ok(mc.medianHeirBuckets.rothReal >= 0);
  }
  const a = runMonteCarlo(createDemoPlan(), { trials: 50 });
  const b = runMonteCarlo(createDemoPlan(), { trials: 50 });
  assert.equal(a.medianEndingReal, b.medianEndingReal, 'seeded MC is reproducible');
  const [lo, hi] = wilsonInterval(450, 500);
  assert.ok(lo > 86 && lo < 88 && hi > 92 && hi < 93, 'Wilson 95% CI for 90% of 500');
  const m = calibrateGompertzMode(50, 92);
  assert.ok(m > 80 && m < 95, 'Gompertz modal age calibrated');
  const sp = createDemoPlan(); sp.household.longevityMode = 'stochastic';
  assert.equal(runMonteCarlo(sp, { trials: 40 }).stochasticLongevity, true);
}

// 17. Annuity / pension income floor with survivor benefit, 0% LTCG harvesting, tax-law scenario
{
  const p = createDemoPlan();
  p.annuities = [{ id: 'a1', name: 'Pension', type: 'pension', owner: 'Primary', annual: 24000, startAge: 65, cola: 0, survivorPct: 50, taxablePct: 100 }];
  const rows = runProjection(p).rows;
  const alive = rows.find((r) => r.age === 70);
  const widow = rows.find((r) => !r.primaryAlive && r.spouseAlive);
  assert.ok(alive.annuityIncome > 24000, 'pension paid (nominal)');
  assert.ok(widow && Math.abs(widow.annuityIncome - alive.annuityIncome * 0.5) < 1, '50% survivor benefit');
  const hi = createDemoPlan(); hi.strategy.taxLawScenario = 'higher_rates';
  assert.ok(runProjection(hi).summary.lifetimeTaxesReal > runProjection(createDemoPlan()).summary.lifetimeTaxesReal, 'higher-rate scenario raises taxes');
}

// 18. Local Overview Assistant intent routing, formula matching & NL scenario dispatch
{
  const demoPlan = createDemoPlan();
  const demoMc = runMonteCarlo(demoPlan, { trials: 40 });

  const rLegacy = searchOverviewAssistant('How do I maximize tax-free inheritance for heirs?', demoPlan, demoMc);
  assert.equal(rLegacy.matched, true);
  assert.equal(rLegacy.primary.view, 'roth');
  assert.ok(rLegacy.primary.steps.length >= 3);

  const rAca = searchOverviewAssistant('Avoid ACA 400% FPL subsidy cliff', demoPlan, demoMc);
  assert.equal(rAca.matched, true);
  assert.equal(rAca.primary.view, 'medicare');

  const rRbg = searchOverviewAssistant('Set up Risk-Based Guardrails', demoPlan, demoMc);
  assert.equal(rRbg.matched, true);
  assert.equal(rRbg.primary.view, 'withdrawals');

  const rMc = searchOverviewAssistant('How is Monte Carlo readiness calculated?', demoPlan, demoMc);
  assert.equal(rMc.matched, true);
  assert.equal(rMc.primary.calcKey, 'kpi-success');

  const rCsv = searchOverviewAssistant('Import brokerage accounts from Fidelity CSV', demoPlan, demoMc);
  assert.equal(rCsv.matched, true);
  assert.equal(rCsv.primary.view, 'assumptions');

  const rNl = searchOverviewAssistant('Retire at 58 and move to Florida', demoPlan, demoMc);
  assert.equal(rNl.matched, true);
  assert.equal(rNl.primary.kind, 'whatif');
  assert.ok(rNl.primary.nlParsed.changes.length >= 2);

  const rMiss = searchOverviewAssistant('xyzzy qwerty nothing', demoPlan, demoMc);
  assert.equal(rMiss.matched, false);
  assert.ok(rMiss.alternatives.length >= 3);
}

// 19. Option B runtime tax-rule packs, JSON/bundled parity, ACA flags, state overrides & SALT sunset
{
  const taxDir = path.resolve(process.cwd(), 'public/tax-rules');
  const idxJson = JSON.parse(fs.readFileSync(path.join(taxDir, 'index.json'), 'utf8'));
  const idxYears = (idxJson.packs || []).map((p) => p.year);
  assert.ok(idxYears.includes(2026) && idxYears.includes(2027), 'index.json lists 2026 & 2027');

  for (const yr of [2026, 2027]) {
    const rawJson = JSON.parse(fs.readFileSync(path.join(taxDir, `${yr}.json`), 'utf8'));
    assert.deepEqual(rawJson, BUNDLED_TAX_PACKS[yr], `${yr}.json matches generated bundled.js`);
    assert.equal(validateTaxPack(rawJson), null);
  }

  assert.equal(typeof validateTaxPack({ year: 2028 }), 'string');

  // SALT cap: pre-sunset (2028) vs post-sunset (2030 > sunsetAfterYear 2029)
  const salt28 = getSaltCapForYear(2028, 1);
  const salt30 = getSaltCapForYear(2030, 1);
  assert.equal(salt28.sunsetApplied, false);
  assert.ok(salt28.cap >= 40000);
  assert.equal(salt30.sunsetApplied, true);
  assert.equal(salt30.cap, 10000);

  // Synthetic 2028 runtime pack: enhanced ACA PTC (no 400% cliff) + FL/CA override
  const base27 = JSON.parse(JSON.stringify(BUNDLED_TAX_PACKS[2027]));
  base27.year = 2028;
  base27.verifiedOn = '2028-01-01';
  base27.standardDeduction = { mfj: 34200, single: 17100 };
  base27.rules = {
    ...base27.rules,
    acaEnhancedPtc: true,
    stateOverrides: {
      stateSchedules: {
        CA: {
          brackets: {
            single: [{ rate: 0.04, max: 50000 }, { rate: 0.09, max: null }],
            mfj: [{ rate: 0.04, max: 100000 }, { rate: 0.09, max: null }],
          },
        },
      },
    },
  };
  const reg = registerRuntimeTaxPack(base27, { source: 'network', checkedAt: '2028-01-01T00:00:00Z' });
  assert.equal(reg.year, 2028);
  assert.equal(getTaxTable(2028).standardDeduction.mfj, 34200);

  // ACA at 450% FPL: 2026 hits hard 400% cliff, 2028 enhanced PTC caps at 8.5% MAGI
  const aca26 = calcAcaAnnualCost({
    magi: 110000, householdSize: 2, adultsCovered: 2, adultAges: [60, 60],
    bridgeType: 'aca_silver', benchmark40Monthly: 650, premiumIdx: 1, fplIdx: 1, year: 2026,
  });
  const aca28 = calcAcaAnnualCost({
    magi: 110000, householdSize: 2, adultsCovered: 2, adultAges: [60, 60],
    bridgeType: 'aca_silver', benchmark40Monthly: 650, premiumIdx: 1, fplIdx: 1, year: 2028,
  });
  assert.equal(aca26.overCliff, true);
  assert.equal(aca28.overCliff, false);
  assert.ok(aca28.premium < aca26.premium, 'enhanced ACA rule avoids 400% FPL cliff in 2028');

  // State override active in 2028 vs default 2026
  const st26 = calcStateTaxDetailed({ stateCode: 'CA', filingStatus: 'single', primaryAge: 50, ordinaryExclIraAndSs: 90000, year: 2026, inflFactor: 1 });
  const st28 = calcStateTaxDetailed({ stateCode: 'CA', filingStatus: 'single', primaryAge: 50, ordinaryExclIraAndSs: 90000, year: 2028, inflFactor: 1 });
  assert.ok(st26.tax > 0 && st28.tax > 0);
  assert.notEqual(st28.tax, st26.tax, '2028 CA state override changes computed state tax');

  // Explicit vs auto taxYearMode drives simulation start year
  const p28 = createDemoPlan();
  p28.strategy.taxYearMode = '2028';
  assert.equal(resolvePlanStartYear(p28), 2028);
  const proj28 = runProjection(p28);
  assert.equal(proj28.summary.baseYear, 2028);
  assert.equal(proj28.rows[0].year, 2028);
}

// 20. Interactive Stress Test Lab: individual shock parameters, 9-bar suite & Action Items
{
  const p = createDemoPlan();
  const baseProj = runProjection(p);
  const taxProj = runProjection(p, { taxIncreasePct: 20 });
  const hcProj = runProjection(p, { healthcareIncreasePct: 25 });
  const ssProj = runProjection(p, { ssCutOverridePct: 25 });
  const lonProj = runProjection(p, { longevityExtraYears: 6 });
  const infProj = runProjection(p, { inflationShift: 0.02 });
  const retProj = runProjection(p, { assetReturnShift: -0.02 });
  const crashProj = runProjection(p, { crashShockPct: 30, crashShockTiming: 'immediate' });

  assert.ok(taxProj.summary.lifetimeTaxesReal > baseProj.summary.lifetimeTaxesReal, '+20% tax shock raises lifetime taxes');
  assert.ok(hcProj.rows[5].healthcareTotal > baseProj.rows[5].healthcareTotal, '+25% healthcare shock raises healthcare costs');
  assert.ok(ssProj.rows.find((r) => r.ssGross > 0).ssGross < baseProj.rows.find((r) => r.ssGross > 0).ssGross, 'SS cut lowers Social Security benefit');
  assert.equal(lonProj.rows.length, baseProj.rows.length + 6, '+6 yrs longevity extends simulation horizon by 6 years');
  assert.ok(infProj.summary.finalInflFactor > baseProj.summary.finalInflFactor, 'higher inflation compounds terminal CPI');
  assert.ok(retProj.summary.endingPortfolioReal < baseProj.summary.endingPortfolioReal, 'lower asset return reduces ending portfolio');
  assert.ok(crashProj.rows[0].endSpendable < baseProj.rows[0].endSpendable, 'immediate year-0 crash drops year-0 ending balance');

  assert.ok(STRESS_PRESETS.length >= 4, 'Stress presets available');
  const suite = runStressSuite(p, {
    crashPct: 20,
    crashTiming: 'immediate',
    taxIncreasePct: 20,
    ssCutPct: 20,
    longevityExtraYears: 5,
    inflationShiftPct: 1.5,
    healthcareIncreasePct: 25,
    assetReturnDropPct: 1.5,
  }, { trials: 40 });

  assert.equal(suite.bars.length, 9, '9 comparison bars: Baseline + 7 shocks + Combined');
  assert.equal(suite.baseline.id, 'baseline');
  assert.equal(suite.combined.id, 'combined');
  assert.ok(suite.combined.p10EndingReal <= suite.baseline.p10EndingReal, 'Combined compound shock hits P10 floor <= baseline');

  const actions = buildStressActionItems(p, suite);
  assert.ok(Array.isArray(actions) && actions.length >= 1, 'Mitigation action items generated');
}

// 21. Manish Early-Retiree Upgrades (Features 1-5) & Social Security CPI COLA
{
  // 21a. Social Security COLA: CPI mode keeps real SS flat and nominal SS rising with CPI; custom 0% COLA shrinks real SS
  const pCpi = createDemoPlan();
  const rCpi = runProjection(pCpi);
  const ssClaimed = rCpi.rows.filter((r) => r.age >= 70 && r.spouseAlive && r.primaryAlive);
  assert.ok(ssClaimed.length >= 10);
  const realFirst = ssClaimed[0].ssGross / ssClaimed[0].inflFactor;
  const realLast = ssClaimed[ssClaimed.length - 1].ssGross / ssClaimed[ssClaimed.length - 1].inflFactor;
  assert.ok(Math.abs(realFirst - realLast) < 5, 'CPI-indexed SS stays constant in Today’s $');
  assert.ok(ssClaimed[ssClaimed.length - 1].ssGross > ssClaimed[0].ssGross * 1.2, 'Nominal SS grows every year with CPI COLA');

  const pZeroCola = createDemoPlan();
  pZeroCola.strategy.ssColaMode = 'custom';
  pZeroCola.strategy.ssColaRate = 0;
  const rZero = runProjection(pZeroCola);
  const ssZeroClaimed = rZero.rows.filter((r) => r.age >= 70 && r.spouseAlive && r.primaryAlive);
  const zeroRealLast = ssZeroClaimed[ssZeroClaimed.length - 1].ssGross / ssZeroClaimed[ssZeroClaimed.length - 1].inflFactor;
  assert.ok(zeroRealLast < realLast * 0.75, '0% custom COLA erodes purchasing power vs CPI COLA');

  // 21b. Feature 1: Bucket-1 age-stepped thresholds & shortfall guardrail rebalancing
  const z60 = getBucket1ZoneThresholds(60);
  assert.equal(z60.safeMax, 35);
  assert.equal(z60.zoneForPct(35), 'safe');
  assert.equal(z60.zoneForPct(38), 'caution');
  assert.equal(z60.zoneForPct(42), 'danger');
  const z70 = getBucket1ZoneThresholds(70);
  assert.equal(z70.safeMax, 40);
  assert.equal(z70.cautionMax, 45);
  assert.equal(z70.zoneForPct(40), 'safe');

  const pB1 = createDemoPlan();
  pB1.portfolio.rebalanceMode = 'shortfall_guardrails';
  const rB1 = runProjection(pB1);
  assert.ok(rB1.rows.some((r) => r.isRetired && r.bucket1Years > 0 && r.bucket1Pct > 0), 'Bucket-1 diagnostics populated');
  const b1 = analyzeBucket1Readiness(pB1, rB1);
  assert.ok(b1 && b1.safeMax >= 35 && b1.shortfallReal > 0, 'Bucket-1 readiness summary returned');

  // 21c. Feature 2: 5-year pre-retirement linear glide
  const pGlide = createDemoPlan();
  pGlide.portfolio.useBondTent = false;
  pGlide.portfolio.currentEquityPct = 80;
  pGlide.portfolio.currentBondPct = 15;
  pGlide.portfolio.currentCashPct = 5;
  pGlide.portfolio.targetEquityPct = 60;
  pGlide.portfolio.targetBondPct = 35;
  pGlide.portfolio.targetCashPct = 5;
  pGlide.portfolio.preRetireGlide5Yr = true;
  const mix55 = getPortfolioMixForAge(pGlide, 55); // retireAge 60 -> t = 0
  const mix57 = getPortfolioMixForAge(pGlide, 57); // t = 0.4 -> eq = 72%
  const mix60 = getPortfolioMixForAge(pGlide, 60); // retired -> 60%
  assert.ok(Math.abs(mix55.equity - 0.80) < 0.005);
  assert.ok(Math.abs(mix57.equity - 0.72) < 0.005, 'Pre-retirement 5-yr glide interpolates smoothly');
  assert.ok(Math.abs(mix60.equity - 0.60) < 0.005);

  // 21d. Feature 3: Pre-59.5 Roth Conversion Ladder + 401(k)/Rule of 55 checks
  const pLad = createDemoPlan();
  pLad.household.primary.retireAge = 55;
  pLad.household.spouse.retireAge = 55;
  pLad.household.primary.ruleOf55 = true;
  pLad.strategy.rothStartAge = 55;
  pLad.strategy.rothPolicy = 'roth_ladder';
  const rLad = runProjection(pLad);
  assert.ok(rLad.summary.totalRothConvertedReal > 0, 'Roth ladder policy converts pre-tax dollars');
  const valMsgs = validatePlan(pLad).map((v) => v.msg).join(' ');
  assert.ok(/Rule of 55 applies only/i.test(valMsgs), 'Rule of 55 prior-401k warning present');
  assert.ok(/Roth 401\(k\)/i.test(valMsgs), 'Roth 401k -> Roth IRA rollover warning present');

  // 21e. Feature 4: HSA Receipt Shoebox provides tax- & penalty-free pre-65 bridge liquidity
  const pShoe = createDemoPlan();
  pShoe.household.primary.retireAge = 56;
  pShoe.household.spouse.retireAge = 56;
  pShoe.accounts.cash = 0;
  pShoe.accounts.brokerage = 0;
  pShoe.accounts.roth = 0;
  pShoe.accounts.hsa = 120000;
  pShoe.accounts.hsaShoeboxReceipts = 45000;
  pShoe.strategy.drawdownOrder = 'aca_aware';
  const rShoe = runProjection(pShoe);
  assert.ok(rShoe.summary.totalHsaShoeboxReal > 0, 'HSA shoebox reimbursed during pre-65 gap');

  // 21f. Feature 5: HELOC ACA-Cliff Bridge avoids over-cliff MAGI and repays post-65
  const pHeloc = createDemoPlan();
  pHeloc.household.dependents = [];
  pHeloc.household.primary.retireAge = 49;
  pHeloc.household.spouse.retireAge = 47;
  pHeloc.accounts.cash = 0;
  pHeloc.accounts.roth = 0;
  pHeloc.accounts.brokerage = 300000;
  pHeloc.accounts.brokerageBasisPct = 10; // heavy gain -> selling breaches couple $84,600 400% FPL
  pHeloc.strategy.drawdownOrder = 'aca_aware';
  pHeloc.strategy.rothPolicy = 'none';
  pHeloc.strategy.helocAcaBridge = true;
  const rHeloc = runProjection(pHeloc);
  assert.ok(rHeloc.summary.totalHelocBorrowedReal > 0, 'HELOC bridge tapped to avoid ACA cliff');
  assert.equal(rHeloc.summary.endingHelocBalanceReal, 0, 'HELOC bridge repaid post-65');
  const brHeloc = analyzeMedicareBridge(pHeloc, rHeloc);
  assert.ok(brHeloc.helocComparison.overCliffYearsNoHeloc > brHeloc.helocComparison.overCliffYearsWithHeloc, 'HELOC eliminates ACA cliff breaches');
  assert.ok(brHeloc.helocComparison.gapHealthSavedReal > 0, 'HELOC preserves ACA subsidies');
}

// 22. Explicit 0% rental rentGrowthRate preservation (no falsy 3% fallback)
{
  const pRent0 = createDemoPlan();
  assert.equal(pRent0.realEstate.rentals[0].rentGrowthRate, 0, 'Demo rental defaults to 0% rent growth');
  pRent0.realEstate.rentals = [
    {
      ...pRent0.realEstate.rentals[0],
      grossMonthlyRent: 3000,
      rentGrowthRate: 0,
      mortgageBalance: 0,
      expenseBreakdown: { mortgagePI: 0, propertyTax: 0, insurance: 0, hoa: 0, repairs: 0, management: 0, utilities: 0 },
    },
  ];
  const migrated = migratePlanSchema(pRent0);
  assert.equal(migrated.realEstate.rentals[0].rentGrowthRate, 0, 'migratePlanSchema preserves 0% rentGrowthRate');
  const res0 = runProjection(migrated);
  assert.equal(Math.round(res0.rows[0].netRentalCashFlow), 36000, 'Year 0 nominal rent = $36k');
  assert.equal(Math.round(res0.rows[5].netRentalCashFlow), 36000, 'Year 5 nominal rent stays $36k at 0% growth');

  const pRent3 = createDemoPlan();
  pRent3.realEstate.rentals = [{ ...migrated.realEstate.rentals[0], rentGrowthRate: 0.03 }];
  const res3 = runProjection(pRent3);
  assert.equal(Math.round(res3.rows[5].netRentalCashFlow), Math.round(36000 * Math.pow(1.03, 5)), '3% rentGrowthRate compounds when explicitly set');
}

// =====================================================================
// 23. Execution Blueprint Engine (Hold vs Sell, Tax Funding & Exporters)
// =====================================================================
{
  const p = createDemoPlan();
  p.strategy.rothPolicy = 'bracket_22';
  p.strategy.rothTaxSource = 'brokerage';
  p.strategy.spendingPolicy = 'risk_based_guardrails';
  p.realEstate.rentals = [
    {
      name: 'Austin <Rental> #1',
      address: '100 Congress Ave',
      marketValue: 550000,
      purchasePrice: 380000,
      yearPurchased: 2018,
      mortgageBalance: 180000,
      mortgagePayoffYear: 2034,
      grossMonthlyRent: 3200,
      rentGrowthRate: 0,
      sellAge: 0,
      expenseBreakdown: { mortgagePI: 1200, propertyTax: 550, insurance: 180, hoa: 50, repairs: 150, management: 0, utilities: 0 },
    },
  ];

  const base = runProjection(p);
  const bp = buildExecutionBlueprint(p, { base, successRate: 94, medianEndingReal: base.summary.endingPortfolioReal }, {
    dollarMode: 'today',
    scenarioName: 'Test <Blueprint> & Strategy',
  });

  assert.equal(bp.kpis.mcSuccessRate, 94, 'Blueprint captures MC success rate');
  assert.ok(bp.portfolio.eqDeltaDol !== undefined && bp.portfolio.assetLoc, 'Blueprint computes rebalancing deltas & asset location');
  assert.ok(bp.roth.schedule.length > 0, 'Blueprint produces year-by-year Roth conversion schedule');
  assert.ok(bp.roth.schedule[0].quarterlyEst > 0 && bp.roth.schedule[0].sourceHint.length > 0, 'Blueprint computes quarterly Form 1040-ES & funding source');
  assert.ok(bp.roth.funding && Array.isArray(bp.roth.funding.strategies), 'Blueprint includes Roth tax-funding waterfall');
  assert.equal(bp.realEstate.rentals.length, 1, 'Blueprint analyzes rental properties');
  assert.ok(bp.realEstate.rentals[0].candidates.length >= 2, 'Rental Hold vs Sell compares Hold and Sell scenarios');
  assert.ok(bp.realEstate.rentals[0].recommendation.length > 20, 'Rental recommendation is populated');
  assert.ok(bp.withdrawals.guardrails, 'Blueprint includes Risk-Based Guardrails when active');
  assert.ok(Array.isArray(bp.milestones) && bp.milestones.length > 0, 'Blueprint includes upcoming milestones');

  const modalHtml = renderBlueprintHtml(bp);
  assert.ok(modalHtml.includes('Austin &lt;Rental&gt; #1'), 'renderBlueprintHtml escapes rental name');
  assert.ok(!modalHtml.includes('<script>'), 'renderBlueprintHtml has no unescaped script tags');
  assert.ok(modalHtml.includes('Portfolio Rebalancing') && modalHtml.includes('Hold vs. Sell'), 'renderBlueprintHtml includes core sections');
  assert.equal(bp.roth.scheduleTotals.totalConversion, bp.roth.schedule.reduce((s, r) => s + r.conversion, 0), 'scheduleTotals.totalConversion sums conversion column');
  assert.equal(bp.roth.scheduleTotals.totalEstTax, bp.roth.schedule.reduce((s, r) => s + r.estTax, 0), 'scheduleTotals.totalEstTax sums Est. Conv. Tax column');
  assert.equal(bp.portfolio.assetLocTotals.balance, bp.portfolio.assetLoc.buckets.reduce((s, b) => s + b.balance, 0), 'assetLocTotals.balance sums bucket balances');
  assert.equal(bp.realEstate.rentalsSummary.equityNow, 370000, 'rentalsSummary aggregates rental equity');
  assert.ok(modalHtml.includes('Total Portfolio') && modalHtml.includes(`Total (${bp.roth.schedule.length} yrs)`) && modalHtml.includes('Total (1 Property)'), 'renderBlueprintHtml includes Totals footer rows for all additive tables');

  const docHtml = buildBlueprintDocumentHtml(bp);
  assert.ok(docHtml.includes('<!DOCTYPE html>') && docHtml.includes('Test &lt;Blueprint&gt; &amp; Strategy'), 'buildBlueprintDocumentHtml produces complete escaped standalone HTML');

  const md = buildBlueprintMarkdown(bp);
  assert.ok(md.includes('Meridian Retirement Execution Blueprint') && md.includes('## 2. Roth Conversion'), 'buildBlueprintMarkdown generates structured Markdown');
  assert.ok(md.includes('**Total Portfolio**') && md.includes(`**Total (${bp.roth.schedule.length} yrs)**`) && md.includes('**Total (1 Property)**'), 'buildBlueprintMarkdown includes Totals rows');
}

// =====================================================================
// 24. Streamlined UX Assistant Guide & Search Routing
// =====================================================================
{
  const { searchOverviewAssistant } = await import('../src/engine/assistantGuide.js');
  const p = createDemoPlan();
  const rWiz = searchOverviewAssistant('quick setup wizard', p, { successRate: 92, trials: 500 });
  assert.equal(rWiz.primary?.view, 'plan', 'Quick setup wizard routes to My Plan');

  const rClassic = searchOverviewAssistant('revert classic ui', p, { successRate: 92, trials: 500 });
  assert.equal(rClassic.primary?.id, 'wf-getting-started', 'Classic UI revert query matches onboarding/layout guide');

  const rRbg = searchOverviewAssistant('risk-based guardrails', p, { successRate: 92, trials: 500 });
  assert.equal(rRbg.primary?.view, 'withdrawals', 'Risk-based guardrails query routes to withdrawals view');
}

// =====================================================================
// 25. Meridian v2 Manish Review Upgrades (Phases, Holdings CSV, Reverse Glide, AIME, Widow Slider)
// =====================================================================
{
  const { analyzeRetirementPhases, computeShortfallGuardrailSchedule } = await import('../src/engine/retirementPhases.js');
  const { buildHoldingsTemplateCsv, parseHoldingsCsv } = await import('../src/engine/holdingsTemplate.js');
  const { estimateEarlyRetirementPia } = await import('../src/engine/socialSecurity.js');
  const { getPortfolioMixForAge } = await import('../src/engine/simulation.js');
  const { analyzeWidowPenalty } = await import('../src/engine/insights.js');

  const p = createDemoPlan();
  p.household.primary.retireAge = 58;
  p.household.spouse.retireAge = 62; // Staggered retirement
  const proj = runProjection(p);
  assert.ok(Number.isFinite(proj.summary.preTaxAt75Real), 'preTaxAt75Real exposed in summary');

  const phases = analyzeRetirementPhases(p, proj, { successRate: 92 });
  assert.ok(phases.phases.some((ph) => ph.id === 'staggered_transition'), 'Detects staggered spouse working phase');
  assert.ok(phases.phases.some((ph) => ph.id === 'aca_bridge'), 'Detects Pre-65 ACA bridge & conversion fork');
  assert.ok(phases.phases.some((ph) => ph.id === 'ss_reverse_glide'), 'Detects SS & income floor horizon');

  const gSched = computeShortfallGuardrailSchedule(p, proj.rows);
  assert.ok(gSched.length >= 20 && gSched[0].guardrail8Yr >= gSched[0].guardrail5Yr, '5-8 year shortfall guardrail totals computed accurately');

  // Holdings template download -> batch parse round-trip
  const csv = buildHoldingsTemplateCsv(p);
  const parsed = parseHoldingsCsv(csv);
  assert.ok(parsed.holdings.length >= 8, 'Parses all template holdings rows');
  assert.ok(parsed.summary.totals.preTax > 1000000 && parsed.summary.totals.roth > 300000, 'Rolls up template holdings by tax treatment');
  assert.ok(parsed.summary.impliedNominalReturnPct > 5 && parsed.summary.impliedVolatilityPct > 8, 'Computes ticker-weighted return and volatility');

  // Google Sheet ("Family Assets Snapshot") export format: Row 1 merged banner + Row 2 headers
  const gsheetCsv = [
    'Investments and Savings,,,,,,,,,',
    'Account Owner,Account Type,Account Name,Tax Treatment,Ticker Symbol,Asset Type,# Of Shares,Price ($) - Computed,Total Balance ($) - Computed,Cost Basis ($)',
    'Primary,Tranditional IRA,Rollover IRA,Pre-Tax,VTI,Equity ETF,1000,280,280000,150000',
    'Spouse,Roth IRA,Spouse Roth,Tax-Free,VXUS,Equity ETF,500,64,32000,24000',
    ',401K,,,,,,,,',
  ].join('\n');
  const gsParsed = parseHoldingsCsv(gsheetCsv);
  assert.equal(gsParsed.holdings.length, 2, 'Skips Row-1 title banner and blank template rows');
  assert.equal(gsParsed.summary.totals.preTax, 280000, 'Classifies Tranditional IRA into preTax');
  assert.equal(gsParsed.summary.totals.roth, 32000, 'Classifies Roth IRA into roth');

  // Direct Google Sheets Ctrl+C / Ctrl+V TSV paste containing formatted currency commas ($280,000)
  const { parseHoldingsXlsxBuffer } = await import('../src/engine/holdingsTemplate.js');
  const tsvPaste = [
    'Investments and Savings\t\t\t\t\t\t\t\t\t',
    'Account Owner\tAccount Type\tAccount Name\tTax Treatment\tTicker Symbol\tAsset Type\t# Of Shares\tPrice ($) - Computed\tTotal Balance ($) - Computed\tCost Basis ($)',
    'Primary\tBrokerage\tJoint Taxable\tTaxable\tVTI\tEquity ETF\t1,000\t$280.00\t$280,000\t$150,000',
  ].join('\n');
  const tsvParsed = parseHoldingsCsv(tsvPaste);
  assert.equal(tsvParsed.holdings.length, 1, 'Parses TSV clipboard paste from Google Sheets');
  assert.equal(tsvParsed.summary.totals.brokerage, 280000, 'Preserves formatted $280,000 comma numbers in TSV paste');
  assert.equal(tsvParsed.holdings[0].costBasis, 150000, 'Preserves formatted $150,000 cost basis in TSV paste');

  // Real XLSX (ZIP + XML) reader check using zlib/DecompressionStream
  const fsSync = await import('node:fs');
  const xlsxSamplePath = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/ede6526a-a433-4257-935d-1f10a2c1d0f7/scratch/holdings_sheet.xlsx';
  if (fsSync.existsSync(xlsxSamplePath)) {
    const ab = fsSync.readFileSync(xlsxSamplePath);
    const xOut = await parseHoldingsXlsxBuffer(ab);
    assert.ok(xOut && typeof xOut.csvText === 'string' && xOut.csvText.includes('Account Owner'), 'Reads real Google Sheet .xlsx sharedStrings & worksheet headers');
  }

  // Reverse Glide Path steps equity UP once SS activates
  p.portfolio.targetEquityPct = 55;
  p.portfolio.targetBondPct = 40;
  p.portfolio.targetCashPct = 5;
  p.portfolio.useBondTent = false;
  p.portfolio.reverseGlideOnFloor = true;
  p.portfolio.reverseGlideFloorPct = 50;
  p.portfolio.reverseGlideEquityPct = 78;
  const mixPreSs = getPortfolioMixForAge(p, 64, { guaranteedFloorPct: 30 });
  const mixPostSs = getPortfolioMixForAge(p, 72, { guaranteedFloorPct: 75 });
  assert.ok(mixPostSs.reverseGlideActive && mixPostSs.equity > mixPreSs.equity + 0.15, 'Reverse Glide Path shifts equity higher post-SS when floor met');

  // Property Tax separate inflation (e.g. CA Prop-13 2% vs 3.5% CPI)
  const pProp = createDemoPlan();
  pProp.expenses.inflationRate = 0.035;
  pProp.expenses.propertyTaxInflation = null;
  const baseProp = runProjection(pProp);
  pProp.expenses.propertyTaxInflation = 0.015;
  const cappedProp = runProjection(pProp);
  assert.ok(cappedProp.summary.endingPortfolioReal > baseProp.summary.endingPortfolioReal, 'Lower property-tax inflation preserves ending portfolio');

  // Early-retirement 35-Yr AIME / Bend-Point Estimator
  const pia35 = estimateEarlyRetirementPia({ avgIndexedSalaryAnnual: 150000, workingYears: 35 });
  const pia22 = estimateEarlyRetirementPia({ avgIndexedSalaryAnnual: 150000, workingYears: 22 });
  assert.ok(pia22.zeroYears === 13 && pia22.fraMonthlyPia < pia35.fraMonthlyPia, '35-year AIME formula penalizes zero-earning years cleanly');

  // Interactive Widow Death Age + Deceased Selector
  const wPrimary68 = analyzeWidowPenalty(p, { deathAge: 68, deceased: 'primary' });
  assert.equal(wPrimary68.deceased, 'primary');
  assert.equal(wPrimary68.deathAge, 68);

  // Preserve Pre-Tax Floor + Rate-Runway-Recipient Large-IRA Over-Conversion Check
  const { compareRothPolicies } = await import('../src/engine/optimizers.js');
  const pFloor = createDemoPlan();
  pFloor.accounts.preTax = 450000;
  pFloor.accounts.preTaxSpouse = 0;
  pFloor.strategy.rothPolicy = 'fill24_full';
  pFloor.strategy.targetPreTaxAt75 = 200000;
  pFloor.strategy.preservePreTaxFloor = true;
  const withFloor = runProjection(pFloor);
  pFloor.strategy.preservePreTaxFloor = false;
  const noFloor = runProjection(pFloor);
  assert.ok(
    withFloor.summary.preTaxAt75Real > 150000 && noFloor.summary.preTaxAt75Real === 0 && withFloor.summary.totalRothConvertedReal < noFloor.summary.totalRothConvertedReal,
    'preservePreTaxFloor stops conversions before zeroing Pre-Tax at Age 75'
  );

  const pLarge = createDemoPlan();
  pLarge.household.primary = { ...pLarge.household.primary, dob: '1960-06-01', retireAge: 66, longevityAge: 92, salary: 0, ssFraMonthly: 3500, ssClaimAge: 67 };
  pLarge.household.spouse = { ...pLarge.household.spouse, dob: '1960-06-01', retireAge: 66, longevityAge: 92, salary: 0, ssFraMonthly: 2500, ssClaimAge: 67 };
  pLarge.accounts = { preTax: 3000000, preTaxSpouse: 0, roth: 0, rothSpouse: 0, brokerage: 500000, cash: 0, hsa: 0, brokerageBasisPct: 70, rothBasisPct: 40, customBuckets: [] };
  pLarge.realEstate.primary.marketValue = 0; pLarge.realEstate.primary.mortgageBalance = 0; pLarge.realEstate.rentals = [];
  pLarge.otherIncome = []; pLarge.pensions = [];
  pLarge.expenses.buckets = [{ id: 'base', name: 'Spending', annual: 132000, essential: true, inflationCat: 'general' }];
  pLarge.strategy.rothStartAge = 66; pLarge.strategy.rothEndAge = 74;
  pLarge.strategy.rothPolicy = 'fill24_full';
  const largeCmp = compareRothPolicies(pLarge);
  assert.ok(largeCmp.diagnostics.isLargeIra, 'Detects large IRA runway');
  assert.ok(largeCmp.diagnostics.overConversionWarn, 'Flags fill24_full over-conversion vs measured plan');
}

console.log('ALL MERIDIAN ENGINE VERIFICATION TESTS PASSED (25/25 suites)');
