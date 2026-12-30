// Decision-support analytics built on the deterministic engine (fast: ~2 ms per projection)
//   - buildActionPlan:       this calendar year's concrete to-do list (conversions, estimated tax, headroom, deadlines)
//   - validatePlan:          input sanity checks against published limits
//   - buildSensitivityTornado: which assumptions move the outcome most
//   - optimizeRothConversions: grid search over conversion policy × end age × tax source
//   - analyzeWidowPenalty:   survivor single-filer tax jump by conversion policy
//   - compareTaxLawScenarios: current law vs higher future rates
//   - attributeChanges:      waterfall explaining what moved the plan between two versions
import { runProjection } from './simulation.js';
import { runMonteCarlo } from './monteCarlo.js';
import { analyzeRiskBasedGuardrails } from './riskGuardrails.js';
import { ROTH_POLICIES } from './optimizers.js';
import { getTaxTable, getAgeFromDob, resolvePlanStartYear } from '../data/taxTables2026.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const outcome = (proj) => ({
  heirReal: proj.summary.heirAfterTaxReal,
  endingReal: proj.summary.endingPortfolioReal,
  taxReal: proj.summary.lifetimeTaxPlusIrmaaReal,
  survived: proj.summary.survived,
});

// ---------------------------------------------------------------------------------------------
// This Year's Action Plan
// ---------------------------------------------------------------------------------------------
export function buildActionPlan(plan, proj = null) {
  const p = proj || runProjection(plan);
  const row = p.rows[0];
  if (!row) return null;
  const year = row.year;
  const items = [];
  const fmt = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

  if (row.rothConversion > 0) {
    items.push({
      kind: 'roth', priority: 1, deadline: `${year}-12-31`,
      title: `Convert ${fmt(row.rothConversion)} from Pre-Tax to Roth`,
      detail: `Limiter: ${row.rothAudit?.limiter || 'bracket'}. Conversions must settle by Dec 31 — there is no April extension and no recharacterization.`,
    });
  }
  if (row.rmdRequired > 0) {
    items.push({
      kind: 'rmd', priority: 1, deadline: `${year}-12-31`,
      title: `Take required minimum distribution of ${fmt(row.rmdRequired)}`,
      detail: row.qcdAmount > 0 ? `Route ${fmt(row.qcdAmount)} directly to charity as a QCD (excluded from AGI/MAGI).` : 'Missing an RMD costs a 25% excise tax (10% if corrected within 2 years).',
    });
  }
  if (row.harvestedGain > 0) {
    items.push({
      kind: 'harvest', priority: 2, deadline: `${year}-12-31`,
      title: `Harvest ${fmt(row.harvestedGain)} of long-term gains at the 0% federal rate`,
      detail: 'Sell and immediately re-buy (wash-sale rules do not apply to gains) to reset cost basis.',
    });
  }

  // Headroom before cliffs (on this year's projected MAGI)
  if (row.irmaaNextCliff && (row.age >= 63 || (row.spouseAlive && row.spouseAge >= 63))) {
    const room = row.irmaaNextCliff - row.magi;
    items.push({
      kind: 'irmaa', priority: room < 5000 ? 1 : 3, deadline: `${year}-12-31`,
      title: `IRMAA headroom: ${fmt(Math.max(0, room))} of MAGI before the next Medicare surcharge tier`,
      detail: `Income this year sets Medicare premiums for ${year + 2} (2-year look-back). Cliff at ${fmt(row.irmaaNextCliff)} MAGI.`,
    });
  }
  if (row.acaFpl400 && row.isRetired && (row.age < 65 || (row.spouseAlive && row.spouseAge < 65)) && !row.acaOverCliff) {
    const room = row.acaFpl400 - (row.acaMagi || row.magi);
    items.push({
      kind: 'aca', priority: room < 5000 ? 1 : 2, deadline: `${year}-12-31`,
      title: `ACA subsidy headroom: ${fmt(Math.max(0, room))} before the 400% FPL cliff`,
      detail: 'ACA MAGI includes Roth conversions, IRA withdrawals, realized gains and ALL Social Security (taxable or not).',
    });
  }

  if (row.wdHsaShoebox > 0) {
    items.push({
      kind: 'aca', priority: 1, deadline: `${year}-12-31`,
      title: `Reimburse ${fmt(row.wdHsaShoebox)} from HSA receipt shoebox ($0 tax, $0 MAGI)`,
      detail: 'Keep dated medical receipts on file to prove qualified tax- & penalty-free reimbursement without raising ACA MAGI.',
    });
  }
  if (row.wdHeloc > 0) {
    items.push({
      kind: 'aca', priority: 1, deadline: `${year}-12-31`,
      title: `Draw ${fmt(row.wdHeloc)} from HELOC bridge to preserve ACA subsidies (<400% FPL)`,
      detail: 'Avoids taxable IRA/LTCG withdrawals that would trigger the ACA subsidy cliff; plan to pay down post-65.',
    });
  }
  if (row.rebalanceAction === 'refill_to_7yr') {
    items.push({
      kind: 'guardrail', priority: 2, deadline: `${year}-12-31`,
      title: 'Bucket-1 guardrail: refill safe Bonds+Cash toward 7 years of shortfall',
      detail: `Safe bucket dipped to ≤5 yrs of portfolio shortfall during a recovery year — rebalance equities into Bonds/Cash.`,
    });
  } else if (row.rebalanceAction === 'trim_to_6yr') {
    items.push({
      kind: 'guardrail', priority: 2, deadline: `${year}-12-31`,
      title: 'Bucket-1 guardrail: trim excess safe assets back to 6 years into equities',
      detail: `Safe bucket exceeded 8 yrs of portfolio shortfall — redeploy surplus safe funds into Bucket-2 growth equities.`,
    });
  }

  // Estimated tax payments (non-wage income isn't covered by paycheck withholding)
  const combMarg = Math.min(0.55, (row.marginalRate || 0.22) + (row.stateMarginalRate || 0));
  const nonWageOrdinary = (row.rothConversion || 0) + (row.wdPreTax || 0) + (row.taxableRmd || 0) + (row.interestIncome || 0) + (row.seppAmount || 0);
  const nonWageGains = (row.qualifiedDividends || 0) + (row.realizedBrokLtcg || 0);
  const estNonWageTax = row.isRetired
    ? row.totalTax
    : nonWageOrdinary * combMarg + nonWageGains * ((row.ltcgMarginalRate ?? 0.15) + (row.stateMarginalRate || 0));
  if (estNonWageTax > 1000) {
    const q = estNonWageTax / 4;
    items.push({
      kind: 'estimated', priority: 2, deadline: `${year}-04-15`,
      title: `Estimated tax: about ${fmt(q)} per quarter (${fmt(estNonWageTax)} for ${year})`,
      detail: `Due Apr 15, Jun 15, Sep 15 ${year} and Jan 15 ${year + 1}. Safe harbor: pay 110% of last year's tax if AGI > $150k (100% otherwise), or withhold extra from an IRA distribution — IRA withholding counts as paid evenly through the year.`,
    });
  }
  if (!row.isRetired) {
    items.push({
      kind: 'contrib', priority: 3, deadline: `${year + 1}-04-15`,
      title: 'Max out tax-advantaged contributions',
      detail: '401(k)/403(b) by Dec 31 (payroll); IRA, Roth IRA and HSA contributions for this year are allowed until the April filing deadline.',
    });
  }

  // Risk-based guardrail dollar triggers
  let guardrails = null;
  if ((plan.strategy?.spendingPolicy || 'fixed') === 'risk_based_guardrails') {
    try {
      const g = analyzeRiskBasedGuardrails(plan, p.rows);
      if (g) {
        guardrails = g;
        items.push({
          kind: 'guardrail', priority: 2, deadline: null,
          title: `Spending guardrails: cut ${fmt(Math.abs(g.lowerTrimDeltaMonthly))}/mo if the portfolio falls below ${fmt(g.lowerPortfolioReal)}; raise ${fmt(g.upperRaiseDeltaMonthly)}/mo if it rises above ${fmt(g.upperPortfolioReal)}`,
          detail: `Measured at the start of retirement (age ${g.anchorAge}) in today's dollars. Current chance of success at planned spending ≈ ${g.currentSuccessPct}%.`,
        });
      }
    } catch {
      guardrails = null;
    }
  }

  items.sort((a, b) => a.priority - b.priority);
  return {
    year,
    taxYear: row.taxYear,
    items,
    guardrails,
    snapshot: {
      agi: row.agi, magi: row.magi, totalTax: row.totalTax, federalTax: row.federalTax, stateTax: row.stateTax,
      marginalRate: row.marginalRate, stateMarginalRate: row.stateMarginalRate, effectiveRate: row.effectiveRate,
      rothConversion: row.rothConversion, irmaaTier: row.irmaaTier,
    },
    deadlines: [
      { date: `${year}-04-15`, label: `Q1 estimated tax; prior-year IRA/HSA contributions; tax filing` },
      { date: `${year}-06-15`, label: 'Q2 estimated tax' },
      { date: `${year}-09-15`, label: 'Q3 estimated tax' },
      { date: `${year}-12-31`, label: 'Roth conversions, RMDs, QCDs, gain/loss harvesting, 401(k) deferrals' },
      { date: `${year + 1}-01-15`, label: 'Q4 estimated tax' },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Validation warnings (published limits for the current tax year)
// ---------------------------------------------------------------------------------------------
export function validatePlan(plan) {
  const out = [];
  const startYear = resolvePlanStartYear(plan);
  const t = getTaxTable(startYear);
  const L = t.contributionLimits;
  const hh = plan.household;
  const people = [['primary', hh.primary]];
  if (hh.includeSpouse) people.push(['spouse', hh.spouse]);
  let hsaTotal = 0;
  for (const [key, person] of people) {
    const name = person.name || key;
    const age = getAgeFromDob(person.dob, startYear);
    if (!Number.isFinite(age) || age < 18 || age > 100) out.push({ level: 'error', msg: `${name}: date of birth looks invalid.` });
    const k401Max = L.k401 + (age >= 60 && age <= 63 ? L.k401CatchUp6063 : age >= 50 ? L.k401CatchUp50 : 0);
    if ((Number(person.contribPreTax) || 0) > k401Max && age < Number(person.retireAge)) {
      out.push({ level: 'warn', msg: `${name}: pre-tax 401(k) contribution $${Number(person.contribPreTax).toLocaleString()} exceeds the ${startYear} limit of $${k401Max.toLocaleString()} (incl. catch-up).` });
    }
    const iraMax = L.ira + (age >= 50 ? L.iraCatchUp50 : 0);
    if ((Number(person.contribRoth) || 0) > iraMax && age < Number(person.retireAge)) {
      out.push({ level: 'warn', msg: `${name}: Roth contribution exceeds the ${startYear} IRA limit of $${iraMax.toLocaleString()} (fine if part of it is Roth 401(k)).` });
    }
    hsaTotal += Number(person.contribHsa) || 0;
    const claim = Number(person.ssClaimAge);
    if (claim < 62 || claim > 70) out.push({ level: 'error', msg: `${name}: Social Security claim age must be between 62 and 70.` });
    if (Number(person.ssFraMonthly) > 4200) out.push({ level: 'warn', msg: `${name}: FRA benefit above the ${startYear} maximum (~$4,152/mo) — check your SSA statement.` });
    if (Number(person.retireAge) < age) out.push({ level: 'info', msg: `${name}: retirement age is below current age — treated as already retired.` });
    if (Number(person.longevityAge) <= Number(person.retireAge)) out.push({ level: 'error', msg: `${name}: longevity age must be after retirement age.` });
    if (Number(person.longevityAge) < 85) out.push({ level: 'info', msg: `${name}: planning to age ${person.longevityAge} is aggressive — a 65-year-old couple has ~50% odds one lives past 92.` });
    if (person.ruleOf55 && Number(person.retireAge) < 55) out.push({ level: 'warn', msg: `${name}: Rule of 55 requires separating from the employer in or after the year you turn 55.` });
    if (person.ruleOf55 || (Number(person.retireAge) >= 55 && Number(person.retireAge) < 60 && Number(plan.accounts?.preTax) > 0)) {
      out.push({
        level: 'info',
        msg: `${name}: Rule of 55 applies only to the 401(k) at the employer you separate from at age 55+ (not IRAs or prior 401(k)s). Roll prior 401(k)s into your current employer plan before retiring, and verify it allows partial withdrawals rather than forcing an IRA lump sum.`,
      });
    }
  }
  const anyEarlyRetire = Number(hh.primary.retireAge) < 60 || (hh.includeSpouse && Number(hh.spouse.retireAge) < 60);
  if (anyEarlyRetire && Number(plan.accounts?.roth) > 0) {
    out.push({
      level: 'info',
      msg: 'Early retirement (<59½) Roth rule: Roth 401(k) pulls are pro-rated across basis & taxable/10%-penalized earnings, whereas Roth IRA pulls take contributions first. Roll Roth 401(k) balances into an established Roth IRA (open ≥5 yrs) before drawing.',
    });
  }
  const hsaMax = L.hsaFamily + (getAgeFromDob(hh.primary.dob, startYear) >= 55 ? L.hsaCatchUp55 : 0) + (hh.includeSpouse && getAgeFromDob(hh.spouse.dob, startYear) >= 55 ? L.hsaCatchUp55 : 0);
  if (hsaTotal > hsaMax) out.push({ level: 'warn', msg: `Household HSA contributions $${hsaTotal.toLocaleString()} exceed the ${startYear} family limit of $${hsaMax.toLocaleString()} (incl. catch-ups).` });
  const pf = plan.portfolio || {};
  const sumNow = (Number(pf.currentEquityPct) || 0) + (Number(pf.currentBondPct) || 0) + (Number(pf.currentCashPct) || 0);
  if (Math.abs(sumNow - 100) > 0.5) out.push({ level: 'error', msg: `Current allocation adds to ${sumNow}% (should be 100%).` });
  const st = plan.strategy || {};
  if (st.rothPolicy !== 'none' && Number(st.rothStartAge) > Number(st.rothEndAge)) out.push({ level: 'error', msg: 'Roth conversion start age is after the end age.' });
  if (st.helocAcaBridge && Math.max(0, (Number(plan.realEstate?.primary?.marketValue) || 0) - (Number(plan.realEstate?.primary?.mortgageBalance) || 0)) < 50000) {
    out.push({ level: 'warn', msg: 'HELOC ACA-Cliff Bridge is enabled, but primary home equity is under $50k — borrowing room may be limited.' });
  }
  if ((Number(pf.returnShift) || 0) > 0.02) out.push({ level: 'warn', msg: 'Return shift above +2%/yr is optimistic — consider stress-testing with a negative shift too.' });
  if ((pf.projectionBasis || 'median') === 'average') out.push({ level: 'info', msg: 'Deterministic projections use the AVERAGE (arithmetic) return path, which overstates typical outcomes. Median path is recommended.' });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Sensitivity tornado
// ---------------------------------------------------------------------------------------------
export function buildSensitivityTornado(plan, metric = 'heirReal') {
  const base = outcome(runProjection(plan));
  const pAge = getAgeFromDob(plan.household.primary.dob, resolvePlanStartYear(plan));
  const tests = [
    { id: 'returns', label: 'Investment returns ±1%/yr', lo: (p) => { p.portfolio.returnShift = (Number(p.portfolio.returnShift) || 0) - 0.01; }, hi: (p) => { p.portfolio.returnShift = (Number(p.portfolio.returnShift) || 0) + 0.01; } },
    { id: 'inflation', label: 'Inflation ±0.75%/yr', lo: (p) => { p.expenses.inflationRate = (Number(p.expenses.inflationRate) || 0.025) + 0.0075; }, hi: (p) => { p.expenses.inflationRate = Math.max(0, (Number(p.expenses.inflationRate) || 0.025) - 0.0075); } },
    { id: 'spending', label: 'Living expenses ±10%', lo: (p) => p.expenses.buckets.forEach((b) => { b.annual *= 1.1; }), hi: (p) => p.expenses.buckets.forEach((b) => { b.annual *= 0.9; }) },
    { id: 'retire', label: 'Retire 2 years earlier / later', lo: (p) => { p.household.primary.retireAge = Math.max(pAge, Number(p.household.primary.retireAge) - 2); if (p.household.includeSpouse) p.household.spouse.retireAge = Number(p.household.spouse.retireAge) - 2; }, hi: (p) => { p.household.primary.retireAge = Number(p.household.primary.retireAge) + 2; if (p.household.includeSpouse) p.household.spouse.retireAge = Number(p.household.spouse.retireAge) + 2; } },
    { id: 'health', label: 'Healthcare inflation ±1%/yr', lo: (p) => { p.expenses.healthcareInflation = (Number(p.expenses.healthcareInflation) || 0.052) + 0.01; }, hi: (p) => { p.expenses.healthcareInflation = (Number(p.expenses.healthcareInflation) || 0.052) - 0.01; } },
    { id: 'ss', label: 'Social Security 23% cut from 2034 / none', lo: (p) => { p.strategy.ssHaircutPct = 23; p.strategy.ssHaircutYear = 2034; }, hi: (p) => { p.strategy.ssHaircutPct = 0; } },
    { id: 'longevity', label: 'Live 5 years longer / shorter', lo: (p) => { p.household.primary.longevityAge = Number(p.household.primary.longevityAge) + 5; if (p.household.includeSpouse) p.household.spouse.longevityAge = Number(p.household.spouse.longevityAge) + 5; }, hi: (p) => { p.household.primary.longevityAge = Number(p.household.primary.longevityAge) - 5; if (p.household.includeSpouse) p.household.spouse.longevityAge = Number(p.household.spouse.longevityAge) - 5; } },
    { id: 'taxlaw', label: 'Tax rates +3 pts from 2030 / current law', lo: (p) => { p.strategy.taxLawScenario = 'higher_rates'; }, hi: (p) => { p.strategy.taxLawScenario = 'current'; } },
  ];
  const bars = tests.map((t) => {
    const a = clone(plan); t.lo(a);
    const b = clone(plan); t.hi(b);
    const lo = outcome(runProjection(a));
    const hi = outcome(runProjection(b));
    return { id: t.id, label: t.label, low: lo[metric] - base[metric], high: hi[metric] - base[metric], lowSurvived: lo.survived, highSurvived: hi.survived };
  });
  bars.sort((x, y) => Math.max(Math.abs(y.low), Math.abs(y.high)) - Math.max(Math.abs(x.low), Math.abs(x.high)));
  return { metric, base: base[metric], bars };
}

// ---------------------------------------------------------------------------------------------
// Roth conversion optimizer (deterministic grid search, then Monte Carlo confirmation of the top 3)
// ---------------------------------------------------------------------------------------------
export function optimizeRothConversions(plan, { objective = 'heir', mcTrials = 80 } = {}) {
  const pAge = getAgeFromDob(plan.household.primary.dob, resolvePlanStartYear(plan));
  const retire = Number(plan.household.primary.retireAge) || 60;
  const startAges = [...new Set([Math.max(pAge, retire), Math.max(pAge, retire + 3)])];
  const endAges = [70, 74, 77];
  const sources = ['brokerage', 'ira'];
  const results = [];
  for (const pol of ROTH_POLICIES) {
    for (const sa of pol.id === 'none' ? [startAges[0]] : startAges) {
      for (const ea of pol.id === 'none' ? [74] : endAges) {
        if (ea <= sa) continue;
        for (const src of pol.id === 'none' ? ['brokerage'] : sources) {
          const p = clone(plan);
          Object.assign(p.strategy, { rothPolicy: pol.id, rothStartAge: sa, rothEndAge: ea, rothTaxSource: src });
          const o = outcome(runProjection(p));
          results.push({ policy: pol.id, policyName: pol.short, startAge: sa, endAge: ea, taxSource: src, ...o, totalConvertedReal: 0 });
        }
      }
    }
  }
  const score = (r) => (objective === 'tax' ? -r.taxReal : r.heirReal) - (r.survived ? 0 : 1e12);
  results.sort((a, b) => score(b) - score(a));
  const top = results.slice(0, 3).map((r) => {
    const p = clone(plan);
    Object.assign(p.strategy, { rothPolicy: r.policy, rothStartAge: r.startAge, rothEndAge: r.endAge, rothTaxSource: r.taxSource });
    const mc = runMonteCarlo(p, { trials: mcTrials });
    return { ...r, mcSuccess: mc.successRate, mcMedianHeirReal: mc.medianHeirLegacyReal };
  });
  const cur = plan.strategy || {};
  const current = outcome(runProjection(plan));
  return { objective, evaluated: results.length, best: top[0], top, all: results, current: { policy: cur.rothPolicy, startAge: cur.rothStartAge, endAge: cur.rothEndAge, taxSource: cur.rothTaxSource, ...current } };
}

// ---------------------------------------------------------------------------------------------
// Widow's penalty analyzer: survivor files Single (after the 2 QSS years if dependents) with ~same income
// ---------------------------------------------------------------------------------------------
export function analyzeWidowPenalty(plan, { deathAge: customDeathAge = null, deceased = 'spouse' } = {}) {
  if (!plan.household.includeSpouse) return { applicable: false };
  const startYr = resolvePlanStartYear(plan);
  const pAgeNow = getAgeFromDob(plan.household.primary.dob, startYr);
  const sAgeNow = getAgeFromDob(plan.household.spouse.dob, startYr);
  const isPrimDec = deceased === 'primary';
  const defaultDeath = Math.max(pAgeNow + 5, Math.min(82, (Number(plan.household.primary.retireAge) || 60) + 15));
  const deathAge = Math.max(pAgeNow + 1, Math.min(92, Number(customDeathAge) || defaultDeath));
  const survivorDeathAge = isPrimDec ? sAgeNow + (deathAge - pAgeNow) : deathAge;
  const rows = ROTH_POLICIES.map((pol) => {
    const p = clone(plan);
    p.strategy.rothPolicy = pol.id;
    const both = runProjection(p);
    const widow = runProjection(p, { widowAgeOverride: deathAge, widowWhoOverride: isPrimDec ? 'primary' : 'spouse' });
    const after = widow.rows.filter((r) => r.age >= deathAge && (isPrimDec ? r.spouseAlive : r.primaryAlive));
    const avgMarg = after.length ? after.reduce((s, r) => s + (r.marginalRate || 0), 0) / after.length : 0;
    const irmaaYrs = after.filter((r) => r.irmaaTier > 0).length;
    return {
      policy: pol.id, policyName: pol.short,
      survivorAvgMarginalPct: Math.round(avgMarg * 100),
      survivorIrmaaYears: irmaaYrs,
      widowLifetimeTaxReal: widow.summary.lifetimeTaxPlusIrmaaReal,
      coupleLifetimeTaxReal: both.summary.lifetimeTaxPlusIrmaaReal,
      widowHeirReal: widow.summary.heirAfterTaxReal,
      widowSurvives: widow.summary.survived,
    };
  });
  const best = [...rows].sort((a, b) => b.widowHeirReal - a.widowHeirReal)[0];
  const current = rows.find((r) => r.policy === (plan.strategy?.rothPolicy || 'none'));
  return {
    applicable: true,
    deceased: isPrimDec ? 'primary' : 'spouse',
    deathAge,
    survivorDeathAge,
    survivorName: isPrimDec ? plan.household.spouse.name : plan.household.primary.name,
    deceasedName: isPrimDec ? plan.household.primary.name : plan.household.spouse.name,
    rows,
    best,
    current,
  };
}

// ---------------------------------------------------------------------------------------------
// Tax-law scenarios: is the conversion strategy robust if rates rise after 2029?
// ---------------------------------------------------------------------------------------------
export function compareTaxLawScenarios(plan) {
  return ROTH_POLICIES.map((pol) => {
    const cur = clone(plan); cur.strategy.rothPolicy = pol.id; cur.strategy.taxLawScenario = 'current';
    const hi = clone(cur); hi.strategy.taxLawScenario = 'higher_rates';
    const a = outcome(runProjection(cur));
    const b = outcome(runProjection(hi));
    return { policy: pol.id, policyName: pol.short, currentHeirReal: a.heirReal, higherHeirReal: b.heirReal, currentTaxReal: a.taxReal, higherTaxReal: b.taxReal, heirLossReal: a.heirReal - b.heirReal };
  });
}

// ---------------------------------------------------------------------------------------------
// Change attribution waterfall between two plan versions
// ---------------------------------------------------------------------------------------------
const SECTION_LABELS = {
  household: 'Household, ages & Social Security',
  expenses: 'Spending & inflation',
  otherIncome: 'Other income',
  annuities: 'Annuities & pensions',
  accounts: 'Account balances',
  portfolio: 'Portfolio & return assumptions',
  realEstate: 'Real estate',
  strategy: 'Strategy (Roth, withdrawals, healthcare)',
};
export function attributeChanges(prevPlan, curPlan, metric = 'heirReal') {
  const sections = Object.keys(SECTION_LABELS);
  const start = outcome(runProjection(prevPlan));
  let working = clone(prevPlan);
  let last = start;
  const steps = [];
  for (const k of sections) {
    if (JSON.stringify(prevPlan[k] ?? null) === JSON.stringify(curPlan[k] ?? null)) continue;
    working = { ...working, [k]: clone(curPlan[k]) };
    const o = outcome(runProjection(working));
    steps.push({ section: k, label: SECTION_LABELS[k], delta: o[metric] - last[metric] });
    last = o;
  }
  const end = outcome(runProjection(curPlan));
  return { metric, start: start[metric], end: end[metric], steps, residual: end[metric] - last[metric] };
}

// ---------------------------------------------------------------------------------------------
// Brokerage / aggregator CSV import → account bucket totals
// ---------------------------------------------------------------------------------------------
export function parseAccountsCsv(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { rows: [], totals: {} };
  const split = (l) => {
    const out = []; let cur = ''; let q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const header = split(lines[0]).map((h) => h.toLowerCase());
  const nameIdx = header.findIndex((h) => /account|name|description/.test(h));
  const typeIdx = header.findIndex((h) => /type|registration|category/.test(h));
  const balIdx = header.findIndex((h) => /balance|value|amount|market/.test(h));
  const hasHeader = balIdx >= 0;
  const body = hasHeader ? lines.slice(1) : lines;
  const classify = (s) => {
    const t = s.toLowerCase();
    if (/hsa|health savings/.test(t)) return 'hsa';
    if (/roth/.test(t)) return 'roth';
    if (/401|403|457|tsp|ira|sep|simple|rollover|traditional|pension/.test(t)) return 'preTax';
    if (/checking|savings|money market|cash|cd\b|treasury bill|t-bill/.test(t)) return 'cash';
    if (/brokerage|individual|joint|taxable|trust|investment/.test(t)) return 'brokerage';
    return 'brokerage';
  };
  const rows = [];
  const totals = { preTax: 0, roth: 0, brokerage: 0, cash: 0, hsa: 0 };
  for (const l of body) {
    const cells = split(l);
    const balRaw = hasHeader ? cells[balIdx] : cells[cells.length - 1];
    const bal = Number(String(balRaw || '').replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1'));
    if (!Number.isFinite(bal) || bal === 0) continue;
    const name = hasHeader && nameIdx >= 0 ? cells[nameIdx] : cells[0];
    const type = hasHeader && typeIdx >= 0 ? cells[typeIdx] : '';
    const bucket = classify(`${type} ${name}`);
    rows.push({ name, type, balance: bal, bucket });
    totals[bucket] += bal;
  }
  return { rows, totals };
}
