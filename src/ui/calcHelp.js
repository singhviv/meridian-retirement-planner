import { esc, fmtCompact, fmtMoney, displayAmount } from './format.js';
import {
  BASE_YEAR,
  LATEST_TAX_YEAR,
  NIIT_THRESHOLD,
  SS_PROVISIONAL_THRESHOLDS,
  OBBBA_SENIOR_DEDUCTION,
  getTaxTable,
  getAgeFromDob,
  getRmdStartAge,
  getAcaFpl,
} from '../data/taxTables2026.js';
import { MARKET_ASSUMPTIONS } from '../data/historicalReturns.js';
import { getStateInfo, getStateRetirementExclusion, STATE_ESTATE_TAX } from '../data/stateData.js';
import { getEffectiveAccounts, getOperatingExpenseTotal, resolveWithdrawalConfig } from '../data/defaults.js';
import { runHistoricalCrashStressTests } from '../engine/monteCarlo.js';
import { getMedianPathReturn, getPortfolioMixForAge } from '../engine/simulation.js';
import {
  analyzeWidowTaxTrap,
  ROTH_POLICIES,
  DRAWDOWN_ORDERS,
  SPENDING_POLICIES,
} from '../engine/optimizers.js';
import { analyzeRiskBasedGuardrails } from '../engine/riskGuardrails.js';

function chAmt(realVal, inflFactor, dm) {
  return displayAmount(realVal || 0, inflFactor || 1, dm || 'today');
}

function pct(x, digits = 1) {
  return `${((Number(x) || 0) * 100).toFixed(digits)}%`;
}

// Keys in [data-help] that are pure UI chrome (not calculations) so Calculation Help skips them.
export const NON_CALC_HELP_KEYS = new Set([
  'topbar-scenario',
  'topbar-shortlink',
  'topbar-save',
  'topbar-hoverhelp',
  'topbar-calchelp',
  'topbar-backup',
  'topbar-theme',
  'nav-demos',
  'nav-accounts',
  'card-accounts-list',
  'card-accounts-add',
  'card-versions',
  'card-goal-demos',
  'card-getting-started',
]);

// Comprehensive Calculation Help catalog:
//   - how: exact formula & step-by-step algorithm used by the engine
//   - why: financial/IRS/actuarial rationale for modeling it this way
//   - assumptions: explicit constants, simplifications, and limitations
//   - source: exact file & function name in src/
//   - trace(ctx, el): live formula trace populated with the active household's actual numbers
const CALC_CATALOG = {
  'kpi-success': {
    title: 'Monte Carlo Readiness & 95% CI',
    category: 'Monte Carlo',
    source: 'runMonteCarlo() · monteCarlo.js / mcWorker.js',
    how: 'Runs N independent trials (500 default) through the FULL deterministic projection engine (taxes, RMDs, IRMAA, ACA, penalties, Roth conversions, guardrails) using deterministic Mulberry32 PRNG seed 20260415. Success = 0 shortfall years across the household’s full survival horizon. Confidence interval uses the binomial Wilson score formula: (p̂ + z²/2n ± z√(p̂(1−p̂)/n + z²/4n²)) / (1 + z²/n) with z = 1.96.',
    why: 'Taxes, ACA cliffs, RMDs, and guardrails react nonlinearly to market crashes and high inflation. Running the full engine per trial (inside a background Web Worker) captures tax-drag compounding and bracket creep that simple cash-flow replay misses. Wilson CI prevents false precision (e.g., ±1.6% at 85% across 500 trials).',
    assumptions: 'Normal model: Cholesky-correlated equity/bond/inflation (ρ_eb=0.12, ρ_ei=−0.18, ρ_bi=−0.35), capped at eq ≥ −60%, bond ≥ −25%, CPI ∈ [−3%, +14%]. Fat-tail uses Student-t (df=5) equity shocks. Bootstrap samples 5-year blocks from 1928–2025 US history re-centred on forward CMAs. Survival checks spendable accounts only (excludes home equity). Quick 60-trial estimate renders immediately ("refining…") while full run completes.',
    trace(ctx) {
      const mc = ctx.mc;
      const plan = ctx.plan;
      if (!mc || !plan) return null;
      const n = mc.trials || 500;
      const passed = Math.round(((mc.successRateExact ?? mc.successRate) / 100) * n);
      const model = mc.model || plan.portfolio?.mcReturnModel || 'normal';
      const lon = mc.stochasticLongevity ? 'Gompertz (25% outlive plan age, cap 105)' : `Fixed (${plan.household.primary.longevityAge}${plan.household.includeSpouse ? `/${plan.household.spouse.longevityAge}` : ''})`;
      return {
        tag: `${n} Trials · Seed 20260415`,
        rows: [
          { label: 'Passing Trials / Total', value: `${passed} / ${n} = ${(mc.successRateExact ?? mc.successRate).toFixed(1)}%` },
          { label: '95% Wilson CI', value: mc.successCi95 ? `${mc.successCi95[0]}% – ${mc.successCi95[1]}%` : 'n/a' },
          { label: 'Return Model / Longevity', value: `${model} · ${lon}` },
          { label: 'CMAs (Eq / Bond / Cash / CPI)', value: `7.8% (σ16.5%) / 4.4% (σ6.2%) / 3.2% / ${pct(plan.expenses?.inflationRate || 0.025)}` },
          { label: 'Avg Shortfall Yrs / Cut Odds', value: `${(mc.avgShortfallYears || 0).toFixed(2)} yrs · ${mc.spendingCutProbabilityPct || 0}% cut risk`, cls: 'sub' },
        ],
      };
    },
  },
  'kpi-ending': {
    title: 'Median Ending Portfolio & P10/P90',
    category: 'Projection & Volatility',
    source: 'runProjection() + runMonteCarlo() · simulation.js',
    how: 'Headline P50/P10/P90 come from sorting ending real spendable balances (Pre-Tax + Roth + Brokerage + Cash + HSA, deflated by each trial’s cumulative CPI) across all MC trials. Deterministic tables default to the median (geometric) return: r_med = Σ(w_i·μ_i) − ½σ²_portfolio, where σ² includes stock-bond covariance (2·w_e·w_b·σ_e·σ_b·ρ_eb).',
    why: 'Compounding at the arithmetic mean every year overstates typical terminal wealth by exp(+½σ²T) (~25–35% over 45 years) because losses hurt more than equal gains help. Subtracting ½σ² aligns the year-by-year deterministic ledger with the 50th percentile of lognormal compounding.',
    assumptions: 'Today’s $ divides nominal ending dollars by finalInflFactor (Π(1+cpi_t)). Does not include primary home equity, rental equity, or earmarked 529 balances (shown separately as excluded net worth). Rebalancing to target mix is frictionless each year without capital-gains tax inside Brokerage.',
    trace(ctx) {
      const mc = ctx.mc;
      const sum = mc?.base?.summary;
      const plan = ctx.plan;
      if (!mc || !sum || !plan) return null;
      const dm = ctx.dollarMode;
      const inflEnd = sum.finalInflFactor || 1;
      const pAge = getAgeFromDob(plan.household.primary.dob, BASE_YEAR);
      const mix = getPortfolioMixForAge(plan, Math.max(pAge, Number(plan.household.primary.retireAge) || 60));
      const medRet = getMedianPathReturn(mix, Number(plan.portfolio?.returnShift) || 0);
      const nonSpendReal = (sum.endingPrimaryEquityReal || 0) + (sum.endingRentalEquityReal || 0) + (sum.endingEarmarkedReal || 0);
      return {
        tag: `Age ${sum.finalAge} · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'Target Mix Geom. Return (μ − ½σ²)', value: `${pct(medRet, 2)}/yr (${Math.round(mix.equity * 100)}/${Math.round(mix.bond * 100)}/${Math.round(mix.cash * 100)})` },
          { label: 'Deterministic Base Ending', value: fmtCompact(chAmt(sum.endingPortfolioReal, inflEnd, dm)) },
          { label: 'MC P10 / P50 / P90 (Spendable)', value: `${fmtCompact(chAmt(mc.p10EndingReal, inflEnd, dm))} / ${fmtCompact(chAmt(mc.medianEndingReal, inflEnd, dm))} / ${fmtCompact(chAmt(mc.p90EndingReal, inflEnd, dm))}`, cls: 'total' },
          { label: 'Excluded Non-Spendable Equity', value: fmtCompact(chAmt(nonSpendReal, inflEnd, dm)), cls: 'sub' },
        ],
      };
    },
  },
  'kpi-taxes': {
    title: 'Lifetime Taxes & Medicare IRMAA',
    category: 'Federal, State & IRMAA',
    source: 'computeAnnualTaxes() + calcIrmaa() · taxEngine.js',
    how: 'Sums every year’s Federal Ordinary Tax + Stacked LTCG (0/15/20%) + 3.8% NIIT + Early-Withdrawal Penalties (10% fed + 2.5% CA) + State Tax + 2-Year Lookback Medicare IRMAA Part B+D Surcharge. In Today’s $, each year’s nominal tax + IRMAA is deflated by that year’s inflFactor before summing (real sum); in Future $, nominal dollars are summed directly.',
    why: 'Uses exact annual real deflation (Σ tax_t / infl_t) instead of a final-year multiplier hack because taxes happen throughout working, Roth conversion, and RMD decades. Tracks AGI, IRMAA MAGI (AGI + tax-exempt interest), and ACA MAGI (IRMAA MAGI + untaxed SS) separately per IRS rules.',
    assumptions: 'Standard deduction (plus age-65+ add-on and 2025–2028 OBBBA $6,000/person senior bonus with 6% phase-out above $150k MFJ / $75k Single) assumed every year (itemized SALT/mortgage interest not modeled). NIIT ($250k/$200k) and SS provisional thresholds ($32k/$44k MFJ, $25k/$34k Single) stay unindexed per statute; brackets & IRMAA use 2026–2027 published tables then index by CPI. Local/city taxes (e.g., NYC) & AMT not modeled.',
    trace(ctx) {
      const sum = ctx.mc?.base?.summary;
      if (!sum) return null;
      const dm = ctx.dollarMode;
      const fed = dm === 'today' ? sum.lifetimeFedTaxReal : sum.lifetimeFedTaxNominal;
      const st = dm === 'today' ? sum.lifetimeStateTaxReal : sum.lifetimeStateTaxNominal;
      const ir = dm === 'today' ? sum.lifetimeIrmaaReal : sum.lifetimeIrmaaNominal;
      const tot = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal;
      return {
        tag: `Cumulative Real Sum · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'Federal (Ord + LTCG + NIIT + Pen)', value: fmtCompact(fed) },
          { label: 'State Income Tax', value: fmtCompact(st) },
          { label: `Medicare IRMAA (${sum.irmaaYears} yrs)`, value: fmtCompact(ir) },
          { label: 'Total Lifetime Taxes + IRMAA', value: fmtCompact(tot), cls: 'total' },
          ...(sum.lifetimePenaltyReal > 0 ? [{ label: "Early-WD Penalties Included (Today's $)", value: fmtCompact(sum.lifetimePenaltyReal), cls: 'sub' }] : []),
        ],
      };
    },
  },
  'kpi-legacy': {
    title: 'Heir After-Tax Legacy & Estate Tax',
    category: 'SECURE 2.0 & Estate',
    source: 'runProjection() estate block · simulation.js & monteCarlo.js',
    how: 'At second death (representative median MC trial): Roth×1.0 + (Brokerage + Cash + Earmarked + Primary Equity + Rental Equity)×1.0 + (Pre-Tax + HSA)×(1 − heirMarginalRate) − Federal Estate Tax (40% above indexed/portable $15M/person) − State Estate/Inheritance Tax. Tax-Free Share = (Roth + Stepped-up Assets − Estate Tax) / After-Tax Legacy.',
    why: 'Under SECURE 2.0, non-spouse heirs must empty inherited Pre-Tax IRAs within 10 years at their own marginal rate (and pay ordinary tax on inherited HSAs), whereas Roth grows 10 years tax-free and Taxable Brokerage + Real Estate receive a step-up in cost basis to fair market value at death.',
    assumptions: 'Headline card comes from the actual median-ending MC trial so buckets reconcile identically. Assumes full §1014 basis step-up on brokerage and real estate, full federal exemption portability ($30M MFJ in 2026 indexed by CPI; 2027 estate figure unverified), no state estate portability, and flat heirMarginalRate on Pre-Tax/HSA balances (10-yr growth during heir’s window vs discount rate roughly cancels in real terms).',
    trace(ctx) {
      const mc = ctx.mc;
      const sum = mc?.base?.summary;
      if (!mc || !sum) return null;
      const dm = ctx.dollarMode;
      const inflEnd = sum.finalInflFactor || 1;
      const b = mc.medianHeirBuckets || {};
      const hr = sum.heirTaxRatePct ?? Math.round((ctx.plan?.household?.heirMarginalRate || 0.32) * 100);
      return {
        tag: `Representative P50 Trial · ${hr}% Heir Rate`,
        rows: [
          { label: 'Roth (100% Tax-Free)', value: fmtCompact(chAmt(b.rothReal ?? sum.endingRothReal, inflEnd, dm)) },
          { label: 'Brokerage, Cash & Real Estate (Step-Up)', value: fmtCompact(chAmt((b.brokCashReal ?? 0) + (b.totalNonSpendableReal ?? 0), inflEnd, dm)) },
          { label: `Pre-Tax + HSA After ${hr}% Tax`, value: fmtCompact(chAmt((b.preTaxAfterTaxReal ?? sum.heirPreTaxAfterTaxReal) + (b.hsaAfterTaxReal ?? 0), inflEnd, dm)) },
          { label: 'Federal + State Estate Tax', value: `−${fmtCompact(chAmt(b.estateTaxReal ?? sum.estateTaxReal ?? 0, inflEnd, dm))}` },
          { label: 'Heir After-Tax Total', value: fmtCompact(chAmt(mc.medianHeirLegacyReal ?? sum.heirAfterTaxReal, inflEnd, dm)), cls: 'total' },
        ],
      };
    },
  },
  'chart-fan': {
    title: 'Percentile Fan Chart & Tax Curves',
    category: 'Monte Carlo Visualization',
    source: 'runMonteCarlo() bands · renderFanChart() svgCharts.js',
    how: 'Each annual slice sorts all N MC trials’ real endSpendable and extracts P10, P25, P50, P75, P90. The optional Heir Legacy overlay calculates P50×(1 − taxableHeirShare×heirRate) + nonSpendableReal. The red line plots cumTaxPlusIrmaaReal (or Nominal) from the deterministic median-path base projection.',
    why: 'Pointwise percentiles show the distribution of outcomes across each age without picking a single lucky/unlucky trial, while plotting cumulative taxes on the same dollar axis reveals RMD tax cliffs.',
    assumptions: 'Red tax curve tracks the deterministic median-path run (not averaged across MC trials). In Stochastic Longevity mode, trials that end early hold their ending estate flat in real dollars through the chart horizon so percentiles remain well-defined.',
  },
  'card-whatif': {
    title: 'Quick What-If Sandbox Calculations',
    category: 'Live Sensitivity',
    source: 'overviewView.js → mutateActivePlan()',
    how: 'Mutates the target field directly on the active plan (retireAge, base spending proportionally across expense buckets, targetEquityPct adjusting targetBondPct to keep cash constant, rothPolicy, drawdownOrder, or spendingPolicy), runs a fast synchronous 60-trial MC estimate immediately, and queues a full 500-trial Web Worker recalculation.',
    why: 'Proportional scaling across buckets preserves your essential vs. discretionary ratio and spending-smile weighting without distorting housing or healthcare lines.',
    assumptions: 'Because changing targetEquityPct leaves working years at currentEquityPct, the effect depends on years until retirement. Rebalancing when switching retirement ages happens instantaneously with zero transaction cost.',
  },
  'card-crashes': {
    title: 'Historical Crash Sequence Replay',
    category: 'Sequence Risk',
    source: 'runHistoricalCrashStressTests() · monteCarlo.js',
    how: 'Replaces return assumptions starting on Primary Retirement Day 1 with actual annual nominal stock, bond, cash, and CPI sequences from 1929 Depression (10 yrs), 1966–81 Stagflation (16 yrs), 2000 Lost Decade (10 yrs), or 2022–25 Dual Drawdown (4 yrs). Pre-retirement and post-crash years run at your median-path assumptions; replay years do NOT subtract additional ½σ² variance drag.',
    why: 'Normal i.i.d. models understate multi-year stagflation (1966–81 CPI peaked at 13.3%) and back-to-back equity crashes (2000–09). Replaying both historical returns and historical inflation tests real purchasing-power resilience.',
    assumptions: 'Sequence begins at Primary Retire Age (not today); clears scenario-level crashOverride/crashPct to prevent double-counting crashes; Risk-Based Guardrails share a clean fixed-spending prepass context. Spending Smile, RMDs, and taxes respond dynamically to the crash.',
    trace(ctx) {
      if (!ctx.plan) return null;
      const crashes = runHistoricalCrashStressTests(ctx.plan);
      const dm = ctx.dollarMode;
      const inflEnd = ctx.mc?.base?.summary?.finalInflFactor || 1;
      return {
        tag: `Replay @ Age ${ctx.plan.household.primary.retireAge}`,
        rows: crashes.map((c) => ({
          label: `${c.name} (${c.years?.length || ''} era)`,
          value: c.survived ? `Survives (${fmtCompact(chAmt(c.endingPortfolioReal, inflEnd, dm))})` : `Depletes @ Age ${c.depletedAge}`,
        })),
      };
    },
  },
  'card-widow': {
    title: "Widow(er)'s Tax Trap Stress Test",
    category: 'Survivor Tax Risk',
    source: 'analyzeWidowTaxTrap() · optimizers.js & simulation.js',
    how: 'Re-runs the full projection with widowAgeOverride (default min(78, max(curAge+10, retAge+14))), removing the younger/spouse earner: rolls decedent Pre-Tax & Roth (incl. contribution basis & 5-yr conversion clocks) tax-free to the survivor, sets SS to max(pSs, sSs), grants Qualifying Surviving Spouse (MFJ) for up to 2 years only if a dependent child < supportUntilAge remains, then switches to Single brackets & Single IRMAA.',
    why: 'After first death, household income often drops modestly (1 Social Security ends, RMDs continue on combined IRAs), while Single brackets and IRMAA cliffs drop by 50%—causing sharp marginal rate and surcharge spikes.',
    assumptions: 'Models spouse dying at the stress age with 0 widow/widower transition probate fees or life insurance payout (unless entered as an income/one-time offset). Spousal IRA rollover assumes spouse is sole designated beneficiary.',
    trace(ctx) {
      if (!ctx.plan || !ctx.mc?.base) return null;
      const w = analyzeWidowTaxTrap(ctx.plan, ctx.mc.base);
      if (!w.applicable) return null;
      return {
        tag: `${w.spouseName} dies when ${w.primaryName} is ${w.stressAge}`,
        rows: [
          { label: 'Couple Taxes + IRMAA', value: fmtCompact(w.baseTaxesReal) },
          { label: 'Survivor Taxes + IRMAA', value: fmtCompact(w.widowTaxesReal) },
          { label: 'Net Tax Trap Cost', value: `${w.taxDeltaReal >= 0 ? '+' : ''}${fmtCompact(w.taxDeltaReal)}`, cls: 'total' },
        ],
      };
    },
  },
  'topbar-dollars': {
    title: "Today's $ vs. Future $ Deflation",
    category: 'Inflation & Purchasing Power',
    source: 'displayAmount() / displayFromNominal() · format.js',
    how: "Future $ = nominal dollar values calculated in that calendar year's CPI-inflated currency. Today's $ = Future $ ÷ inflFactor_t, where inflFactor_0 = 1.0 and inflFactor_t = Π_{k=1..t} (1 + cpi_k). Summary lifetime taxes sum each year's deflated real flow individually (not divided by finalInflFactor).",
    why: 'Separates real purchasing power from money illusion over 40–50 year horizons while keeping statutory tax thresholds accurately split between CPI-indexed (brackets, std ded, IRMAA, SALT, QCD) and legally unindexed ($250k NIIT, $32k/$44k SS provisional, $6k OBBBA senior bonus, CA $1M Prop 63 surtax).',
    assumptions: 'Base year inflFactor is 1.0 in BASE_YEAR (2026, or auto-rolled Jan 1). Healthcare grows faster at yrCpi + max(0, healthInflBase − inflBase) (~5.2% default vs 2.5% CPI).',
  },

  // --- Cash Flow & Tax Ledger ---
  'card-sankey': {
    title: 'Single-Year Cash Flow & Tax Reconciliation',
    category: 'Annual Simulation Loop',
    source: 'runProjection() Steps 1–10 · simulation.js',
    how: 'Each year executes deterministically: (1) Salaries & contributions → (2) SS w/ spousal top-up, earnings test & optional haircut → (3) Rental cash flow & 27.5-yr depreciation → (4) Passive income & annuities → (5) Portfolio dividends & bond/cash interest → (6) Spending Smile & guardrails → (7) Per-owner RMDs, QCDs & 72(t) SEPP → (8) Roth conversion headroom → (9) 10-pass iterative solver converging Taxes + ACA MAGI (<$25) while draining accounts per policy → (9b) Optional 0% LTCG harvest → (10) Compound buckets & reinvest surplus.',
    why: '10 iterative passes are necessary because IRA/brokerage withdrawals change taxable SS and LTCG stacking, which change AGI/ACA MAGI, which change the ACA subsidy/healthcare outflow, which changes the net cash needed from accounts.',
    assumptions: 'All cash flows, taxes, conversions, and withdrawals are modeled as annual lump flows before year-end compounding. Shortfall occurs only when all spendable accounts drop below $100 and netNeed > $100.',
  },
  'card-stacked-cf': {
    title: 'Lifetime Income & Outflow Composition',
    category: 'Annual Simulation Loop',
    source: 'renderStackedCashFlowChart() · svgCharts.js',
    how: 'Stacks annual gross cash inflows (Salaries, Net Rental + Passive + Annuities, Social Security, Pre-Tax/RMD/SEPP, Brokerage, Cash, Roth, HSA) per age against dashed total outflow = Essential + Discretionary + Dependents + Milestones + Primary Mortgage P&I + Healthcare + IRMAA + Federal/State Taxes & Penalties.',
    why: 'Shows visually when passive/SS floors exceed spending, where working surpluses build Brokerage/Cash, and whether RMD spikes force unneeded taxable inflows after age 73–75.',
    assumptions: 'Roth conversions are internal Pre-Tax → Roth transfers so they appear in tax outflows (if paid from Brokerage) rather than spendable income.',
  },
  'card-cf-ledger': {
    title: 'Year-by-Year Tax & Cash-Flow Ledger',
    category: 'Tax & Ledger Audit',
    source: 'computeAnnualTaxes() + runProjection() · taxEngine.js / simulation.js',
    how: 'Row values come straight from runProjection().rows: Provisional SS = otherAGI + taxExempt + 0.5×SS → 0%/50%/85% taxable; Federal tax = Ordinary brackets(ordinaryGross − StdDed − SeniorBonus) + LTCG stacked(0/15/20%) + NIIT 3.8%×min(NII, MAGI−Threshold) + 10%/20% Penalties; State tax includes 9 progressive schedules, 14 state retirement exclusions, CA/NJ HSA add-back, and CA 2.5% early penalty; IRMAA looks back to MAGI[t−2].',
    why: 'Exact form-1040 stacking ensures qualified dividends and brokerage gains accurately eat up lower brackets and can push conversions or trigger NIIT.',
    assumptions: 'Ages follow calendar year − birthYear (exact 59½ triggers in year turning 59 if birth month ≤ 6, else 60). In "Person Scope" filter, joint items like shared accounts are split proportionally for display only.',
  },

  // --- Roth Explorer ---
  'card-roth-table': {
    title: '7-Policy Roth Conversion Comparison',
    category: 'Roth Strategy',
    source: 'compareRothPolicies() · optimizers.js',
    how: 'Runs 7 full deterministic projections toggling rothPolicy across None, Fill 12%, Pre-59½ Roth Conversion Ladder, Fill 22% + IRMAA Tier 1 Cap, Fill 22% Full, Fill 24% + IRMAA Tier 2 Cap, and Fill 24% Full. Ranks the Recommended policy via composite score = heirAfterTaxReal − 0.6 × lifetimeIrmaaReal.',
    why: 'Penalizing cumulative IRMAA by 0.6 avoids tiny marginal estate improvements that trigger many years of sharp Medicare Part B/D cliffs.',
    assumptions: 'Comparison uses the deterministic median-path engine (fast & noise-free). Individual policy behavior depends on your conversion start/end age window and tax payment source.',
    trace(ctx) {
      const sum = ctx.mc?.base?.summary;
      const plan = ctx.plan;
      if (!sum || !plan) return null;
      return {
        tag: `Active: ${plan.strategy.rothPolicy} (Ages ${plan.strategy.rothStartAge}–${plan.strategy.rothEndAge})`,
        rows: [
          { label: 'Total Converted (Real)', value: fmtCompact(sum.totalRothConvertedReal) },
          { label: 'Lifetime Tax + IRMAA (Real)', value: fmtCompact(sum.lifetimeTaxPlusIrmaaReal) },
          { label: 'IRMAA Surcharge Years', value: `${sum.irmaaYears} yrs` },
          { label: 'Heir After-Tax Legacy (Real)', value: fmtCompact(sum.heirAfterTaxReal), cls: 'total' },
        ],
      };
    },
  },
  'card-roth-funding': {
    title: 'Brokerage vs. IRA Conversion Tax Withholding',
    category: 'Roth Tax Funding',
    source: 'simulation.js L1084–1099 & optimizers.js',
    how: 'Re-runs active policy with rothTaxSource = "brokerage" vs. "ira". When set to "ira", withholding is estimated as conv × max(12%, fedMarg + stateMarg), deducted directly from the converted Roth dollars, treated as a cash distribution (triggering a 10% fed + 2.5% CA early-withdrawal penalty if that owner is under 59½), while paying from Brokerage leaves 100% inside Roth.',
    why: 'Keeping tax dollars out of Roth preserves every dollar of future tax-free compounding and avoids wasting the 59½ penalty / conversion headroom on taxes.',
    assumptions: 'When Brokerage/Cash cannot cover the conversion tax outside, the withdrawal engine draws from remaining Brokerage/Cash/Pre-Tax/Roth in Step 9. Uses current marginal rate as the withholding approximation.',
  },
  'card-roth-cash-strategies': {
    title: 'Cash-Sourcing Waterfall for Conversion Taxes',
    category: 'Liquidity & LTCG Mitigation',
    source: 'analyzeRothTaxFundingStrategies() · optimizers.js',
    how: 'Estimates total conversion tax = Σ(conv_t × (fedMarg_t + stateMarg_t)) over active conversion years, then allocates tax funding across 4 tiers: (1) 75% of Cash (0% tax), (2) 40% of net Rental/Passive cash flow during conversion window (0% asset sales), (3) Brokerage lots assuming Specific-ID cuts average embedded gain ratio in half (estimated LTCG drag = 18.8% × ½(1 − basisRatio)), (4) Pre-Retirement War Chest target = gap ÷ yearsUntilStart.',
    why: 'Naively selling FIFO brokerage shares stacks capital gains on top of conversions and triggers 15%/20% LTCG + 3.8% NIIT; using cash reserves, DRIP dividends, and Specific-ID high-basis lots eliminates unnecessary stacking.',
    assumptions: 'Specific-ID 50% gain reduction and 18.8% blended LTCG+NIIT rate are planning heuristics; actual lot gain depends on custodian tax-lot history.',
  },
  'card-roth-audit': {
    title: '4-Iteration Annual Headroom Solver',
    category: 'IRS Headroom & Torpedo',
    source: 'computeRothHeadroom() · taxEngine.js',
    how: 'Solves 4 iterations for optimal conversion C: each iteration recomputes Taxable SS(other + C) and OBBBA senior bonus reduction(AGI + ΔSS), then takes C = min(preTaxAvailable, targetBracketCap + StdDed − baseOrd − TaxableSS, irmaaCap − buffer − baseMagi (for ages ≥63), aca400FplCap − buffer − acaMagi (when ACA Guard active, shown in ACA Room (<65))). Also reports ltcgBumped (gains pushed from 0% to 15% LTCG).',
    why: 'A simple subtraction fails whenever Social Security is taxed or OBBBA phase-outs apply, because each $1 converted can pull $0.85 more SS into AGI (up to 1.85× bracket consumption) and phase out $0.06 of senior deduction. Caps voluntary Roth conversions without restricting baseline income or living-expense draws.',
    assumptions: 'Assumes conversion is executed uniformly across Pre-Tax balances of Primary & Spouse in proportion to their Pre-Tax share. IRMAA cliff guard activates starting age 63 (2-year lookback before Medicare at 65).',
  },
  'card-roth-window': {
    title: 'Conversion Age Window & Age 70½ QCDs',
    category: 'Conversions & RMD Offset',
    source: 'simulation.js Steps 7 & 8',
    how: 'Conversions run only when rothStartAge ≤ Primary Age ≤ rothEndAge. Starting at age 70½ (modeled from age 71+), Qualified Charitable Distributions pull up to $111k/person (2026, $114k 2027, indexed) per eligible owner straight from Pre-Tax before counting RMD shortfall: taxableRmd = max(0, rmdRequired − qcdAmount), with $0 added to AGI/MAGI.',
    why: 'Gap years between retirement and RMD start (73/75) offer the lowest lifetime marginal brackets; after 70½, QCDs satisfy RMDs without triggering IRMAA or SS taxation.',
    assumptions: 'Conversion window is keyed to Primary Age. QCDs in excess of RMD still reduce Pre-Tax balances; assumed charitable donations are otherwise un-itemized.',
  },

  // --- Withdrawals, Mix & SS ---
  'card-spending-policy': {
    title: 'Spending Policy Comparison (Fixed / GK / RBG)',
    category: 'Layer 1 — How Much to Spend',
    source: 'compareSpendingPolicies() · optimizers.js',
    how: 'Runs 150-trial Monte Carlo + 2000 & 1966 crash replays across all 3 spending policies while holding Drawdown Order & 3-Bucket Shield fixed, using a shared PRNG seed (20260415) so option differences reflect policy mechanics rather than sampling noise. Guyton-Klinger cuts/raises discretionary spend ±10% when initial-portfolio withdrawal rate drifts ±20% (clamped 0.75–1.20×).',
    why: 'Guyton-Klinger monitors only current withdrawal rate and ignores upcoming Social Security, pensions, mortgage payoffs, or declining horizon—causing unnecessary cuts for early retirees.',
    assumptions: 'Table uses 150-trial MC (memoized per plan for instant switching) vs. 500 trials on the Overview KPI, so minor 1–2 pt differences can appear.',
  },
  'card-risk-guardrails': {
    title: 'Risk-Based Guardrail Dollar Triggers',
    category: 'Total-Risk Guardrails',
    source: 'analyzeRiskBasedGuardrails() · riskGuardrails.js',
    how: 'Builds a 180-trial remaining-horizon cash-flow model from the fixed baseline (including SS, annuities, rentals, mortgage payoffs, healthcare, Spending Smile, and marginal tax gross-up 1/(1−combinedMarginalRate)). Binary-searches: (1) Target Safe Spend at targetSuccess (default 80%), (2) Lower Preservation Portfolio where planned spend hits lowerSuccess (60%), and (3) Upper Prosperity Portfolio where planned spend hits upperSuccess (95%), plus exact $/mo raise & trim amounts.',
    why: 'Translates abstract survival probability into actionable portfolio dollar thresholds ("cut $Y/mo if portfolio < $X; raise $W/mo if > $Z"), accounting for SS starting later so required portfolio drops as you age.',
    assumptions: 'Anchor uses first retirement year (or current year if retired). Trims respect Essential Living + Healthcare Floor protection when enabled. When already outside the 60–95% comfort band, Upper/Lower triggers calibrate around Target Safe Spend so Lower < Current < Upper always holds.',
    trace(ctx) {
      if (!ctx.plan || !ctx.mc?.base?.rows?.length) return null;
      const g = analyzeRiskBasedGuardrails(ctx.plan, ctx.mc.base.rows);
      if (!g) return null;
      return {
        tag: `Anchor Age ${g.anchorAge} · ${g.config.lowerSuccess}%/${g.config.targetSuccess}%/${g.config.upperSuccess}%`,
        rows: [
          { label: `Lower Preservation Trigger (${g.config.lowerSuccess}%)`, value: `${fmtCompact(g.lowerPortfolioReal)} → ${fmtMoney(g.lowerTrimmedMonthlyReal)}/mo` },
          { label: `Target Safe Spend (${g.config.targetSuccess}%)`, value: `${fmtMoney(g.targetSafeMonthlyReal)}/mo on ${fmtCompact(g.anchorPortfolioReal)}` },
          { label: `Upper Prosperity Trigger (${g.config.upperSuccess}%)`, value: `${fmtCompact(g.upperPortfolioReal)} → ${fmtMoney(g.upperRaisedMonthlyReal)}/mo`, cls: 'total' },
        ],
      };
    },
  },
  'card-wd-compare': {
    title: 'Account Drawdown Order & Penalty Engine',
    category: 'Layer 2 — Where to Pull From',
    source: 'compareDrawdownOrders() & simulation.js L1103–1300',
    how: 'Tests 4 penalty-aware drawdown orders with 150-trial common-seed MC: Standard (Brok→Cash→PreTax→Roth), Bracket-Fill (PreTax up to 12% ceiling→Brok→Cash→PreTax→Roth), Pro-Rata (proportional Brok + penalty-free PreTax), and ACA-Aware (Cash→Brok→Roth→PreTax pre-65, then Bracket-Fill 65+). Roth strictly follows IRS ordering: Contributions → Seasoned Conversions (FIFO ≥5 yrs) → Unseasoned Conversions (10% penalty <59½) → Earnings (tax + 10% penalty <59½). Last resorts pull qualified HSA → penalized PreTax → Roth earnings → non-qualified HSA (+20% penalty <65).',
    why: 'Prevents early-retirement plans from accidentally pulling penalized IRA dollars when Roth contribution basis or brokerage shares are available, while isolating tax location from spending level.',
    assumptions: 'Pre-Tax 10% penalty (+2.5% CA) waives at age 59½ (birth-month check), Rule of 55 (if enabled and retired ≥55), or 72(t) SEPP amount. Roth initial basis defaults to accounts.rothBasisPct (40%).',
  },
  'card-glidepath': {
    title: 'Glide Path, 5-Yr Pre-Retire Ramp, Bucket-1 Guardrails & Bond Tent',
    category: 'Layer 3 — Downturn Buffer',
    source: 'getPortfolioMixForAge() + analyzeBucket1Readiness() · simulation.js',
    how: 'Fixed mode shifts Current→Target at Primary retireAge (or linearly over the final 5 working years if 5-Yr Pre-Retire Glide is enabled), overlays optional Bond Tent (+15% bonds tapering ±5 yrs), and steps down after maintainUntilAge. Bucket-1 Shortfall Guardrails mode sizes safe Bonds+Cash in years of portfolio-funded shortfall (outflows − guaranteed income), skipping equity sales during downturns (<4% equity return), refilling ≤5 yrs→7 yrs on recovery, and trimming ≥8 yrs→6 yrs. Readiness zones: Safe ≤35% pre-65 (stepping +1%/yr ages 65–70 to ≤40%), Caution +5%, Danger above.',
    why: 'Reduces equity exposure right around Retirement Day 1, keeps safe assets sized to actual spending shortfall, and avoids selling depressed stocks during crashes.',
    assumptions: 'Bond Tent floors equity at 20% minimum. Bucket-1 shortfall rebalancing bounds safe reserve between 5% and 65% of spendable assets.',
  },
  'card-asset-loc': {
    title: 'Asset Location Optimizer & Tax-Alpha',
    category: 'Tax Efficiency',
    source: 'analyzeAssetLocation() + simulation.js L635–653',
    how: 'Places target Cash in Cash first; target Equities in Roth + HSA first, then Brokerage, then Pre-Tax; target Bonds in Pre-Tax first (sheltering ordinary-income interest), then excess. Estimated Annual Tax-Alpha = 0.42% × bonds sheltered in Pre-Tax + 0.22% × equities sheltered in Roth/HSA (10-yr compounded ≈ 13.5×). When "Tax-Efficient Asset Location" is active in Assumptions, actual yearly bucket returns and dividend/interest tax follow each bucket’s assigned mix.',
    why: 'Interest from bonds inside Taxable Brokerage is taxed at ordinary rates (up to 37% + 3.8% NIIT + state), whereas equities get 0/15/20% LTCG + step-up in basis, and Roth/HSA maximize tax-free growth.',
    assumptions: 'Total portfolio risk across all accounts remains anchored to your overall Equity/Bond/Cash target regardless of asset location toggle. Uniform mode puts the same mix in every bucket.',
  },
  'card-ss-heatmap': {
    title: '9×9 Social Security Claiming Optimizer',
    category: 'SSA Benefit Rules',
    source: 'evaluateSsPair() & buildSocialSecurityHeatmap() · socialSecurity.js',
    how: 'Own benefit: FRA×12 × factor, where early claiming deducts 5/9% per mo (first 36 mos) + 5/12% per mo beyond (70% at 62); delayed credits add +8%/yr (+2/3%/mo) up to 132% at 70 (124% vs FRA 67). Spousal top-up: max(0, 0.5×otherFRA − ownFRA) ×12 × spousalFactor (deducts 25/36%/mo first 36 mos + 5/12%/mo beyond; min 65% at 62, no delayed credits). Survivor receives max(pOwn, sOwn). Break-even = claimAge + p62×(claimAge−62)/(pOwn−p62). Sums real cumulative payout across ages 62–70 × 62–70 (adjusted when custom SS COLA differs from CPI).',
    why: 'Spousal reductions are steeper than own-benefit reductions (35% vs 30% cut at 62), and maximizing the higher earner’s benefit to age 70 permanently lifts the 100% survivor income for whichever spouse lives longest.',
    assumptions: 'Uses FRA = 67 (1960+ birth cohort) and longevity ages from Your Plan. Heatmap compares gross real lifetime payouts (pre-tax & pre-haircut), whereas cash-flow projections apply CPI (or custom) annual COLA, the retirement earnings test ($1/$2 above $24,480 under FRA), optional SS trust-fund haircut, and Pub 915 taxation.',
  },

  // --- Medicare & LTC ---
  'card-medicare-bridge': {
    title: 'Pre-65 ACA Bridge, HSA Shoebox & HELOC Cliff Arbitrage',
    category: 'Healthcare & ACA PTC',
    source: 'calcAcaAnnualCost() & analyzeMedicareBridge() · simulation.js',
    how: 'ACA MAGI = AGI + taxExemptInterest + untaxedSocialSecurity. Household size = living spouses + active dependents. Above 400% FPL: $0 subsidy (hard cliff). Checking Cap Pre-65 Roth Conversions caps voluntary conversions ≤ max(0, 400% FPL − acaBuffer − baselineMagi) shown in Roth Conv. & Roth & Tax Map → ACA Room (<65). Saved HSA Shoebox Receipts reimburse tax-, penalty-, and MAGI-free before 65 (with optional admin-owned Google Drive folder link). HELOC Bridge borrows shortfalls above cash/shoebox/Roth basis up to 70% home equity ($0 MAGI) and repays post-65.',
    why: 'Enhanced ACA subsidies expired after 2025, restoring the cliff where $1 over 400% FPL costs $10k–$25k+ in lost tax credits. Making Roth caps explicit clarifies when baseline income vs. conversions push MAGI over 400% FPL, while HSA Shoebox receipts and HELOC liquidity preserve credits.',
    assumptions: 'National benchmark $625/mo for a 40-yr-old can be customized by county under Assumptions & Model. COBRA automatically transitions to ACA Marketplace after 18 months (gapYearIndex ≥ 2). HELOC debt nets directly against Primary Home equity and repays post-65.',
  },
  'card-ltc': {
    title: 'Long-Term Care Recommender & Shock Math',
    category: 'LTC & Healthcare Risk',
    source: 'analyzeLtcOptions() + simulation.js L703–726',
    how: 'Simulates a late-life care event (default 3 yrs at Primary Age 84): careCost = stateNursingCost × healthInflFactor × (1 − coveredFrac), where Self-Insure covers 0%, Hybrid covers 65%, and Traditional LTC covers 72%. Simultaneously cuts regular expenses by ltcLivingOffsetPct (default 35%: 50% of offset applied to essential, 100% to discretionary). Policy premiums: Hybrid = $12k/yr couple ($7.5k single) ages 55–64; Traditional = $5.8k/yr couple ($3.2k single) indexed ages 55 to shock.',
    why: 'Nursing care replaces travel and a portion of regular living costs; ignoring the living-expense offset would double-count late-life spending.',
    assumptions: 'State nursing, assisted living, and home aide costs use 2026 state medians from stateData.js and escalate at healthcare inflation. Traditional LTC assumes flat CPI-indexed premiums (carrier rate hikes not separately randomized).',
  },
  'kpi-ltc-nursing': { title: 'State Private Nursing Home Cost', category: 'LTC Benchmark', source: 'STATE_DATA · stateData.js', how: 'Reads the 2026 state-adjusted median private-room nursing home annual rate for your retirement state (3-Yr Total = annual × 3 in today’s $).', why: 'Costs vary >3× by state ($86k MO/OK vs $185k+ NY/MA/CT, $340k AK).', assumptions: 'During an active LTC shock year, this figure escalates by healthInflFactor.' },
  'kpi-ltc-assisted': { title: 'State Assisted Living Cost', category: 'LTC Benchmark', source: 'STATE_DATA · stateData.js', how: '2026 state-adjusted median annual assisted-living facility cost for your retirement state.', why: 'Benchmarks lower-acuity residential care relative to full nursing care.', assumptions: 'Informational benchmark; the 3-yr shock stress test models full nursing home rates.' },
  'kpi-ltc-aide': { title: 'In-Home Health Aide Cost', category: 'LTC Benchmark', source: 'STATE_DATA · stateData.js', how: '2026 state-adjusted median home health aide cost based on 44 hours/week.', why: 'Helps calibrate self-insurance reserves for aging-in-place care.', assumptions: 'Informational benchmark.' },
  'kpi-ltc-survival': { title: '3-Year Care Shock Survival', category: 'LTC Stress Test', source: 'analyzeLtcOptions() · optimizers.js', how: 'Clones your plan with simulateLtcShock = true (for your selected LTC strategy) and checks whether summary.survived holds through longevity.', why: 'Shows whether self-insuring exhausts spendable assets or leaves a healthy cushion.', assumptions: 'Primary Home equity is not automatically liquidated inside the spendable portfolio during an LTC shock unless Downsize is configured.' },

  // --- Insights & Optimizer ---
  'card-tornado': {
    title: 'One-At-A-Time Sensitivity Tornado',
    category: 'Sensitivity Analysis',
    source: 'buildSensitivityTornado() · insights.js',
    how: 'Runs 16 deterministic projections toggling one parameter at a time around Base: Returns (±1%/yr), Inflation (±0.75%/yr keeping nominal returns fixed so real returns fall when CPI rises), Spending (±10%), Retire Age (±2 yrs), Healthcare Inflation (±1%/yr), SS Cut (23% from 2034 vs 0%), Longevity (±5 yrs), and Tax Rates (+3 pts from 2030 vs current law). Sorts bars descending by max(|downside|, |upside|).',
    why: 'Identifies the 2–3 levers that truly dominate your outcome so you add safety margin where it matters most.',
    assumptions: 'One-at-a-time sensitivity does not capture multi-factor interactions (unlike Monte Carlo).',
  },
  'card-roth-optimizer': {
    title: 'Grid-Search Roth Conversion Optimizer',
    category: 'Multi-Parameter Search',
    source: 'optimizeRothConversions() · insights.js',
    how: 'Evaluates every combination of 6 Roth policies × Start Ages (retireAge, retireAge+3) × End Ages (70, 74, 77) × Tax Sources (Brokerage, IRA) through the full deterministic engine (~61 combinations). Eliminates plans that run out of money (−1e12 penalty), sorts by chosen objective (maximize Heir After-Tax or minimize Lifetime Tax+IRMAA), then runs an 80-trial full-engine Monte Carlo check on the Top 3.',
    why: 'Evaluating all policies × age windows × tax sources discovers non-obvious winners (e.g. shorter high-bracket fills that stop before RMDs) and confirms you are not sacrificing survival probability for legacy.',
    assumptions: 'End ages search fixed grid [70, 74, 77]; MC confirmation uses 80 trials for speed (~2 seconds total).',
  },
  'card-widow-penalty': {
    title: 'Widow(er) Penalty Across All 6 Policies',
    category: 'Survivor Bracket Compression',
    source: 'analyzeWidowPenalty() · insights.js',
    how: 'For every Roth policy, runs both the couple projection and a survivor projection where the spouse dies at min(80, max(curAge+5, retireAge+15)), then computes survivor average marginal federal rate, survivor IRMAA years, and survivor heir legacy.',
    why: 'Quantifies how aggressive MFJ conversions while both spouses are alive shield the surviving spouse from Single bracket & Single IRMAA compression.',
    assumptions: 'Uses a standardized mid-retirement first-death stress age (applicable to couples only).',
  },
  'card-tax-law': {
    title: 'Tax-Law Sunset / Rate-Hike Sensitivity',
    category: 'Policy Risk',
    source: 'compareTaxLawScenarios() · insights.js & taxEngine.js',
    how: 'Re-runs all 6 Roth policies twice: under Current Law (OBBBA permanent brackets) vs. Higher Rates (+3 percentage points added to every federal ordinary bracket above 10% starting in 2030). Reports Heir Loss = Current − Higher.',
    why: 'Shows whether a conversion strategy protects against future deficit-driven rate hikes (lower loss = greater policy resilience).',
    assumptions: 'Rate bump applies to ordinary income above the 10% bracket ceiling (LTCG brackets held at 0/15/20%).',
  },

  // --- Action Plan ---
  'card-validation': {
    title: 'IRS & Plan Input Validation Checks',
    category: 'Sanity Guardrails',
    source: 'validatePlan() · insights.js',
    how: 'Checks 401(k) contributions against current year limit ($24,500 base + $8,000 catch-up 50+ or $11,250 super catch-up ages 60–63 in 2026; $25,500/$8,500/$11,750 in 2027), IRA limits ($7,500 + $1,100), family HSA cap ($8,750 + $1k/55+ spouse), SS claim age [62–70], allocation sum = 100%, Roth age order, and aggressive longevity/return assumptions.',
    why: 'Silent input typos (e.g. allocations summing to 90% or contributions beyond IRS caps) can distort every downstream projection.',
    assumptions: 'Note: if part of your "Roth contrib" input goes to a Roth 401(k) rather than a Roth IRA, the IRA-cap check raises an informational warning rather than a hard block.',
  },
  'card-action-plan': {
    title: "This Year's Dated Action Plan & Safe Harbor",
    category: 'Annual Execution',
    source: 'buildActionPlan() · insights.js',
    how: 'Reads Year 0 (current tax year) from the deterministic projection: surfaces exact Roth conversion $, RMD/QCD targets, 0% LTCG harvest $, remaining IRMAA/ACA MAGI headroom, Risk-Based Guardrail dollar triggers, and Estimated Tax = (totalTax if retired; else nonWageOrdinary × combMarg + nonWageGains × (ltcgMarg + stateMarg)) ÷ 4 quarters (shown if >$1,000).',
    why: 'Paycheck withholding covers wages, not Roth conversions, IRA withdrawals, or large dividends/capital gains; Form 1040-ES safe harbor avoids underpayment penalties (110% of prior tax if AGI > $150k, else 100%, or IRA withholding which counts as paid evenly all year).',
    assumptions: 'Uses Year-0 projection assuming full-year income & planned conversion amounts occur as configured.',
  },
  'card-tax-snapshot': {
    title: 'Current-Year Tax Snapshot',
    category: 'Tax Return Preview',
    source: 'rows[0] · buildActionPlan() · insights.js',
    how: 'Displays Year-0 AGI, MAGI (AGI + tax-exempt interest), Federal tax, State tax, marginal rate (fed + state), effective rate (totalTax ÷ MAGI), and planned Roth conversion using the active calendar tax table.',
    why: 'Lets you verify this year’s model tax numbers against your recent Form 1040 / state return before acting.',
    assumptions: 'Standard deduction assumed; excludes withholding credits already paid.',
  },
  'card-attribution': {
    title: 'Change Attribution Waterfall',
    category: 'Explainability & Diff',
    source: 'attributeChanges() · insights.js',
    how: 'Takes a saved snapshot (prevPlan) and sequentially replaces each changed plan section (household → expenses → otherIncome → annuities → accounts → portfolio → realEstate → strategy) into a working copy, measuring ΔMetric at each step. Any nonlinear cross-term left over is shown as "Interaction / rounding" so Start + ΣSteps + Interaction ≡ End.',
    why: 'Answers "why did my Heir Legacy or Lifetime Taxes jump?" cleanly by isolating which input edit caused each dollar change.',
    assumptions: 'Because sections interact (e.g., higher return + Roth conversion), attribution step sizes depend slightly on the fixed section order; uses the fast deterministic engine.',
  },

  // --- Assumptions & Model Settings ---
  'card-model-settings': {
    title: 'Projection, Return & Longevity Model Math',
    category: 'Core Model Engines',
    source: 'simulation.js · monteCarlo.js',
    how: 'Median Path: compounds at arithMean − ½σ²_portfolio. Average Path: compounds at raw arithMean (no drag). Tax-Efficient Asset Location assigns Equity to Roth/HSA → Brokerage → Pre-Tax so dividends/interest track actual location; Uniform puts the same mix in all buckets. Dividend yield (1.6%) and Bond yield (4.0%) compute annual taxable brokerage distributions (reinvested into basis). MC Models: Normal, Student-t (df=5), or 5-yr Block Bootstrap (1928–2025, re-centred unless Raw flag set). Stochastic Longevity calibrates Gompertz mode m with b=9.5 so P(survive to plannedAge) = 0.25.',
    why: 'Exposes every core mathematical assumption transparently so you can test model sensitivity (e.g. bootstrap crash blocks or living past age 95) directly.',
    assumptions: 'CMAs assume forward nominal 7.8% stocks (σ16.5%), 4.4% bonds (σ6.2%), 3.2% cash (σ1.2%), and user CPI (2.5% default, σ1.3%). Dividends are assumed 100% qualified.',
  },
  'card-tax-rules': {
    title: 'Tax-Year Rules, Early Access & 0% LTCG Harvesting',
    category: 'IRS Rules & Harvesting',
    source: 'simulation.js · taxEngine.js · taxPackLoader.js',
    how: 'Tax Year Selection: Defaults to Auto (uses your device calendar year, e.g. 2026 or 2027) and loads versioned IRS/CMS/HHS/state tax-rule packs from ./tax-rules/*.json (with bundled offline fallback). Early Access: 10% fed (+2.5% CA) penalty before age 59½ waives for Rule of 55 or 72(t) SEPP. Roth Basis % splits initial Roth into withdrawable-anytime contributions vs earnings. 0% LTCG Harvesting fills remaining room under the 0% LTCG ceiling minus taxableOrdinary & taxableLtcg (capped below IRMAA Tier 1 − buffer from 63; skipped during pre-65 ACA retirement years).',
    why: 'Automatically transitions brackets, deductions, FPL, ACA subsidy rules, and state schedules when a new calendar year begins or when a new JSON tax pack is published, without sacrificing client-side privacy.',
    assumptions: 'Years beyond the latest published JSON pack index brackets and deductions by cumulative CPI (while keeping statutory unindexed rules such as NIIT, SS provisional tiers, and SALT sunset after 2029 intact).',
  },
  'card-annuities': {
    title: 'Pensions, SPIAs & TIPS Ladder Math',
    category: 'Guaranteed Income Floors',
    source: 'runProjection() Step 4a · simulation.js',
    how: 'At purchaseAge (if purchasePrice > 0), deducts price×inflFactor from chosen funding source (Pre-Tax rollover = $0 tax; Brokerage realizes LTCG on (1 − basis/bal); Cash = $0 tax). From startAge to endAge: payment = annual_today × (cpi-indexed or startInfl×(1+cola)^yrs) × (100% if owner alive, else survivorPct if spouse alive). Split into taxablePct → passiveOrdinary and (1−taxablePct) → tax-free cash flow.',
    why: 'Captures pension survivor elections, non-qualified SPIA exclusion ratios, and pre-retirement TIPS/SPIA purchases accurately inside MAGI, IRMAA, ACA, and RBG.',
    assumptions: 'Qualified (Pre-Tax funded) annuities are assumed 100% taxable upon payout; survivor % uses flat percentage.',
  },
  'card-csv-import': {
    title: 'Brokerage CSV Classification Logic',
    category: 'Client-Side Parser',
    source: 'parseAccountsCsv() · insights.js',
    how: 'Splits quoted CSV lines, auto-detects Account/Name, Type, and Balance columns, parses $/(−) values, and classifies rows sequentially: hsa/health savings → HSA; roth → Roth; 401/403/457/tsp/ira/sep/simple/pension → Pre-Tax; checking/savings/money market/cash/cd/t-bill → Cash; everything else → Brokerage.',
    why: 'Avoids manual copy-paste errors across Fidelity/Schwab/Vanguard exports with zero bank credentials or server uploads.',
    assumptions: 'Does not parse per-lot cost basis from CSVs—verify Brokerage Basis % and Roth Contribution % separately.',
  },
  'card-limitations': {
    title: 'Published Tax Tables, Sources & Boundaries',
    category: 'Model Scope',
    source: 'getTablesMeta() · taxTables2026.js · taxPackLoader.js',
    how: 'Selects exact published IRS/CMS/HHS/state tax-rule packs for each available year (e.g., 2026 and 2027), rolling forward automatically on Jan 1 via Auto detection and checking ./tax-rules/index.json for newly published yearly JSON packs (cached locally for offline use). Later years index brackets, standard deduction, IRMAA, SALT, QCD, and FPL by cumulative CPI while preserving statutory unindexed thresholds (NIIT, SS provisional tiers, OBBBA senior bonus 2025–2028, SALT cap sunset after 2029, CA $1M surtax).',
    why: 'Explicitly separates statutory figures, historical data (Damodaran/BLS 1928–2025), modeled rules, and known simplifications so you never over-rely on an unmodeled edge case.',
    assumptions: 'Not modeled: itemized deductions (SALT/mortgage/DAF), AMT, lot-level tax-loss harvesting, state-specific SS taxation nuance beyond exempt/taxable, city taxes, mid-year cash flow timing. Future years beyond the latest loaded pack CPI-index published figures.',
  },

  // --- Plan Tabs & Sub-Cards ---
  'plan-location': {
    title: 'State Tax Schedules, Exclusions & Filing Status',
    category: 'State & Filing Math',
    source: 'calcStateTaxDetailed() · taxEngine.js & stateData.js',
    how: 'Switches from Working State to Retirement State once both spouses are retired. Uses full 2026 progressive brackets + std deductions + credits/surtaxes for CA (incl. 9.3%+1% >$1M), NY (+$20k IRA excl @59½), NJ, OR, MN, HI, DC, MA (+4% >$1.08M), WA (7% LTCG >$270k); 0% for 9 states; flat rate w/ ~40% fed std ded for others; plus 14 age/AGI-tested state retirement exclusions (GA $65k, CO $24k, KY $31.1k, NJ <$150k, etc.).',
    why: 'State taxes on IRA conversions/withdrawals and state estate cliffs (OR $1M, MA $2M, NY 105% cliff) dramatically alter retirement location trade-offs.',
    assumptions: 'State brackets index with CPI from 2026 (CA 1% Prop 63 & NY/state estate cliffs stay fixed/indexed per law). CA & NJ add back HSA contributions + HSA earnings.',
  },
  'plan-person': {
    title: 'Age, 59½ Clock & SECURE 2.0 RMD Start',
    category: 'Owner Demographics',
    source: 'getAgeFromDob(), getRmdStartAge(), reaches595InYear() · taxTables2026.js',
    how: 'Age in calendar year Y = Y − birthYear. 59½ threshold triggers in the year turning 59 if birthMonth ≤ 6, else at age 60. SECURE 2.0 RMD start age: born ≤1950 → 72, 1951–59 → 73, ≥1960 → 75. Divisor looks up IRS Uniform Lifetime Table (e.g. 27.4 @ 72, 26.5 @ 73, 24.6 @ 75, 16.0 @ 85, 8.9 @ 95) on each owner’s own Pre-Tax balance.',
    why: 'Separating Primary and Spouse ledgers fixes overstated RMDs when an older spouse reaches 73/75 first and stops early-withdrawal penalty errors before 59½.',
    assumptions: 'Applies Uniform Lifetime Table (ignores Joint Life Table edge case where spouse is >10 yrs younger). Assumes withdrawals occur after the mid-year 59½ birthday.',
  },
  'plan-dependents': {
    title: 'Dependents, ACA Household Size & QSS',
    category: 'Household Credits & Costs',
    source: 'simulation.js L366–373 & L685–691',
    how: 'Each year where (dep.age + i) < supportUntilAge (default 22): adds annualCost×inflFactor to essential expenses, counts +1 toward ACA household size (+$5,680 FPL = +$22,720 at 400% cliff in 2026), grants CA $491/dependent state credit, and preserves Qualifying Surviving Spouse (MFJ) filing for 2 yrs after spouse death.',
    why: 'Children aging off tax/ACA returns can abruptly shrink the 400% ACA FPL cliff by >$22k/yr.',
    assumptions: 'Assumes dependents remain tax dependents through supportUntilAge and leave the ACA household immediately after.',
  },
  'plan-rental-income': {
    title: 'Synced Rental Income & Depreciation Math',
    category: 'Rental Accounting',
    source: 'simulation.js L486–530',
    how: 'For each unsold rental: Net Cash Flow = grossRent×(1+rentGrowth)^i − opEx×inflFactor − fixedMortgagePI (drops to $0 after payoff year). Net Taxable Income = max(0, grossRent − opEx − interestPaid − annualDepreciation), where annualDepreciation = 78%×purchasePrice ÷ 27.5 yrs (stops at 27.5 yrs held). Taxable rental profit enters ordinary income and NIIT (3.8%).',
    why: '27.5-year residential depreciation shields early rental cash flow from taxes, but once depreciated out—or sold with 25% §1250 recapture—taxable income rises sharply.',
    assumptions: 'Annual Rent Growth defaults to 0% (flat nominal rent) and is editable per property in Tab 2 & Tab 5, while operating expenses scale with CPI and fixed mortgage P&I remains nominal. Assumes 78% building basis (22% land) and $0 floor on passive rental losses.',
  },
  'plan-passive-income': {
    title: 'Other Income Stream Indexing & Tax Types',
    category: 'Income Streams',
    source: 'simulation.js L558–571',
    how: 'Between startAge and endAge, annual stream = annual_today × (1+growth)^(age−start) × (inflFactor / (1+inflBase)^(start−startAge)). Classified into Ordinary (pension/consulting), LTCG (0/15/20%), or Tax-Free (adds to IRMAA MAGI & ACA MAGI without income tax).',
    why: 'Allows modeling pensions, deferred comp, muni bond interest (which still counts toward SS provisional tax, IRMAA & ACA), or consulting phases.',
    assumptions: 'Tax-Free streams (like municipal bond interest) correctly count inside Tax-Exempt Interest for SS taxation, IRMAA MAGI, and ACA MAGI.',
  },
  'plan-salary-ss': {
    title: 'Salary Growth, Pre-Retire Savings & SS COLA Formula',
    category: 'Working & Social Security',
    source: 'simulation.js & socialSecurity.js',
    how: 'While age < retireAge: salary = base×(1+salaryGrowth)^i; contributions (Pre-Tax, Employer Match, Roth, Brokerage, HSA <65) inflate with CPI and credit per owner. SS benefit starts at claimAge (early −5/9% & −5/12%, delayed +8%/yr to 70, spousal max 50% w/ 25/36% reduction), grows each year by CPI COLA (or custom ssColaRate if configured), is reduced $1 per $2 above $24,480 earned pre-FRA (67), and applies any ssHaircutPct from ssHaircutYear.',
    why: 'Separating each spouse’s retirement age, savings, and claiming age captures staggered retirements and asymmetric SS survivor dynamics accurately, while CPI COLA preserves real purchasing power.',
    assumptions: 'Contributions inflate by CPI assuming IRS caps keep pace with inflation; HSA contributions automatically stop at age 65 (Medicare Part A). In Today’s $ display mode, CPI-indexed SS appears steady because inflation is factored out.',
  },
  'plan-expenses': {
    title: 'Essential vs. Discretionary & Healthcare Indexing',
    category: 'Living Outflows',
    source: 'simulation.js L665–701',
    how: 'Healthcare buckets compound at healthInflFactor (~5.2%/yr default); Essential buckets compound at general CPI (inflFactor); Discretionary buckets compound at CPI × Spending Smile multiplier (goGo/slowGo/noGo or Flat); Housing syncs live to Primary Residence operating expenses when linked.',
    why: 'Splitting essential vs. discretionary lets Risk-Based Guardrails protect food, utilities, and medical care while flexing travel/lifestyle during market downturns.',
    assumptions: 'Mortgage P&I is held constant in nominal dollars until payoff year rather than inflating with CPI.',
  },
  'plan-smile': {
    title: 'Spending Smile Retirement Curve',
    category: 'Aging Expenditure Curve',
    source: 'getSpendingSmileMultiplier() · simulation.js',
    how: 'If curve = "smile", multiplies Discretionary retirement spending by goGoPct (default 105%) for Primary Age ≤ 74, slowGoPct (88%) for ages 75–84, and noGoPct (78%) for age 85+. Essential & healthcare buckets are NOT multiplied by the Smile.',
    why: 'Empirical retiree spending studies (Blanchett) show real lifestyle spending declines in mid-to-late retirement even as medical expenses inflate faster.',
    assumptions: 'Transitions occur at exact age thresholds (74→75, 84→85) on Primary Age.',
  },
  'plan-onetime': {
    title: 'Lump-Sum & Multi-Year Milestones',
    category: 'One-Time Cash Flows',
    source: 'simulation.js L694–701',
    how: 'For each event from startAge through startAge + years − 1: adds (totalAmount ÷ years) × inflFactor to discretionary outflows in each active year.',
    why: 'Amortizes multi-year costs (4 years of college, home remodel, sabbatical) smoothly across retirement cash flows while keeping amounts in familiar today’s dollars.',
    assumptions: 'Assumes events index by general CPI until incurred.',
  },
  'plan-accounts': {
    title: 'Per-Owner Ledgers, Custom Buckets & Basis',
    category: 'Account Architecture',
    source: 'getEffectiveAccounts() + simulation.js L197–238',
    how: 'Splits core & spendable custom Pre-Tax/Roth balances into Primary vs. Spouse ledgers (Primary=100% P, Spouse=100% S, Joint=jointSplitPrimaryPct%). Roth Contribution Basis = roth × rothBasisPct (withdrawable tax/penalty-free any age). Brokerage Cost Basis = brokerage × basisPct, incrementing every year by new contributions, downsize/rental proceeds, reinvested after-tax dividends/interest, and 0% LTCG harvests. Saved HSA Receipt Shoebox reimbursements pull tax-, penalty-, and MAGI-free.',
    why: 'Accurately tracks tax basis on Brokerage & Roth, HSA medical receipt reimbursements, and owner-specific clocks on Pre-Tax/Roth.',
    assumptions: 'Spendable custom buckets merge into their tax category’s owner ledger; Earmarked buckets compound at blended portfolio return.',
  },
  'plan-mix': {
    title: 'Glide Path, Bucket-1 Guardrails & Geometric Variance Return',
    category: 'Allocation & Drift',
    source: 'getPortfolioMixForAge() + getPortfolioVariance() · simulation.js',
    how: 'Mix normalizes Equity + Bond + Cash to 100%, shifts from Current to Target at Primary retireAge (or linearly across the final 5 working years if 5-Yr Pre-Retire Glide is checked), applies optional Bond Tent (+15% extra bonds tapering ±5 yrs), and steps to postTargetEquityPct after maintainUntilAge. Bucket-1 Shortfall Guardrails dynamically steer Bonds+Cash between 5 and 8 years of portfolio shortfall without selling equities during downturns. Deterministic return = blendedArith − ½σ²_portfolio.',
    why: 'Higher equity concentration increases both expected return and volatility variance drag (½σ²), ensuring risk/return trade-offs stay mathematically honest.',
    assumptions: 'Variance formula uses forward CMA standard deviations (16.5% eq, 6.2% bond, 1.2% cash) and eq-bond correlation 0.12.',
  },
  'plan-primary-home': {
    title: 'Primary Home Appreciation, Mortgage & Downsize',
    category: 'Real Estate & §121',
    source: 'simulation.js L533–555',
    how: 'Home value grows annually by appreciationRate (including replacement home after downsizing!). Mortgage amortizes each year: interest = bal×rate, principal = max(0, P&I − interest), dropping to $0 after mortgagePayoffYear. At optional downsizeAge: rawGain = 0.94×val − purchasePrice (after 6% selling cost), shields $500k MFJ / $250k Single under IRC §121, taxes excess as LTCG, and adds net proceeds directly into Brokerage (full basis).',
    why: 'Modeling nominal P&I payoff and §121 home-sale exclusion gives early retirees realistic step-down cash flows and downsizing equity unlocks.',
    assumptions: 'Assumes property tax/insurance/maintenance inflate with CPI while fixed-rate P&I stays flat nominal until payoff. Assumes married couple qualifies for the full $500k exclusion (2-of-5 yr ownership/use).',
  },
  'plan-rentals': {
    title: 'Rental Sale, Equity & §1250 Recapture',
    category: 'Investment Property',
    source: 'simulation.js L486–530',
    how: 'If sellAge > 0, at Primary sellAge: sellingCosts = 6%×curVal, accumulatedDepr = 78%×purchasePrice × min(27.5, yrsHeld)/27.5, totalGain = curVal − 6% − (purchasePrice − accumDepr). Recapture = min(accumDepr, totalGain) (taxed as ordinary/§1250); remaining gain enters LTCG; netProceeds (curVal − 6% − mortgage) enter Brokerage with full basis.',
    why: 'Accounts for both the 6% transaction friction and IRS §1250 unrecaptured depreciation tax on property exit.',
    assumptions: '§1250 recapture enters ordinary income (marginal bracket up to statutory 25% cap assumption; state taxes apply normally). Does not model 1031 exchanges.',
  },
  'kpi-rental-value': { title: 'Total Rental Market Value', category: 'Real Estate KPI', source: 'planView.js', how: 'Sum of current marketValue across all listed rental properties.', why: 'Starting gross property valuation before appreciation and debt.', assumptions: 'Appreciates annually at each property’s appreciationRate in projections.' },
  'kpi-rental-equity': { title: 'Total Rental Equity', category: 'Real Estate KPI', source: 'planView.js', how: 'Σ max(0, marketValue − mortgageBalance) across all rentals today.', why: 'Net equity entering starting Net Worth and step-up estate calculations.', assumptions: 'Gross of 6% future selling costs unless sold at an explicit sellAge.' },
  'kpi-rental-net': { title: 'Current Net Rental Cash Flow / Yr', category: 'Real Estate KPI', source: 'getRentalNetCashFlow() · defaults.js', how: 'Σ (grossMonthlyRent×12 − itemizedOperatingExpenses − annualMortgagePI) today.', why: 'Shows actual pre-tax cash contributed to (or drained from) living budget before mortgage payoff.', assumptions: 'Depreciation reduces taxable rental profit in the engine, not cash flow.' },
  'kpi-rental-postpayoff': { title: 'Post-Payoff Net Rental Cash Flow / Yr', category: 'Real Estate KPI', source: 'planView.js', how: 'Σ (grossMonthlyRent×12 − itemizedOperatingExpenses) assuming annualMortgagePI drops to $0.', why: 'Highlights the permanent cash-flow step-up when rental mortgages pay off (reducing portfolio withdrawal pressure).', assumptions: 'Shown in today’s dollars before future rent growth or CPI.' },

  // --- Scenarios, Alerts, Snapshot, Nav ---
  'card-sc-templates': {
    title: '1-Click Branch Scenario Cloning',
    category: 'Scenario Engine',
    source: 'scenariosView.js',
    how: 'Deep-clones the active plan JSON, mutates the targeted lever(s) (e.g. retireAge − 2, retirementState = FL, Guardrails + IRMAA Roth, downsizeAge = 72, simulateLtcShock = true), migrates schema, and saves as a parallel scenario.',
    why: 'Lets you isolate single-decision impact without altering your Base Retirement Plan.',
    assumptions: 'Branches snapshot current balances and do not auto-sync future edits from Base.',
  },
  'card-nl-builder': {
    title: 'Local Natural-Language Scenario Parser',
    category: 'Deterministic NLP',
    source: 'parseNaturalLanguageScenario() · nlScenarioParser.js',
    how: 'Tokenizes plain English locally via regex/pattern matchers across 18 retirement, state relocation, spending %, SS claim age, Roth bracket, withdrawal policy, rental purchase/sale, LTC shock, crash replay, windfall, and consulting rules, outputting structured plan mutations with zero cloud/AI API calls.',
    why: 'Zero-latency, 100% private multi-clause scenario creation.',
    assumptions: 'Recognized crash phrases inject historical replays or day-1 equity shocks cleanly through HISTORICAL_CRASHES (.years).',
  },
  'card-sc-compare': {
    title: 'Apples-to-Apples Scenario Comparison',
    category: 'Monte Carlo Benchmark',
    source: 'scenariosView.js + state.js',
    how: 'Runs the same full tax-aware Monte Carlo (shared seed 20260415 & return draws) and deterministic projection across every saved scenario, reporting MC Success %, Median Ending Portfolio, real/nominal Cumulative Lifetime Taxes + IRMAA, and Heir After-Tax Legacy.',
    why: 'Common random numbers eliminate PRNG noise across scenarios so differences reflect genuine strategy/input effects.',
    assumptions: 'Uses exact cumulative nominal taxes in Future $ mode (zero approximation hacks).',
  },
  'card-milestones': {
    title: 'Statutory Milestones & RFC 5545 .ics Dates',
    category: 'Statutory Calendar',
    source: 'computeMilestones() + buildIcsCalendar() · milestones.js',
    how: 'Calculates exact calendar dates from Primary & Spouse DOBs for Catch-Up 50, Rule of 55 / HSA +$1k, exact +6mo for Age 59½, Super Catch-Up 60–63, SS earliest 62, IRMAA lookback 63, 6-mo pre-Medicare HSA cutoff (64y 6m), Medicare IEP (64y 9m), target SS app (claimAge − 3m), QCDs (70y 6m), SECURE 2.0 RMDs (72/73/75), plus mortgage payoffs & dependent age 18/support end.',
    why: 'Missing IRMAA age-63 MAGI, 6-month Medicare HSA lookback, or first RMD deadlines triggers avoidable IRS penalties.',
    assumptions: 'Mortgage and dependent transition milestones anchor to June/August of their computed target year.',
  },
  'snap-investable': {
    title: 'Investable Portfolio & Real Estate Equity Today',
    category: 'Starting Balance Sheet',
    source: 'getEffectiveAccounts() + snapshotView.js',
    how: 'Spendable = Pre-Tax + Roth + Brokerage + Cash + HSA + spendable Custom Buckets. Total Investable adds Earmarked Custom Buckets (e.g. 529s). Real Estate Equity = max(0, primaryVal − primaryMort) + Σ max(0, rentalVal − rentalMort).',
    why: 'Separates liquid retirement capital tested in Monte Carlo from illiquid home equity and earmarked accounts.',
    assumptions: 'Values represent pre-tax gross balances (Pre-Tax/HSA future taxes are modeled dynamically during withdrawals and heir valuation).',
  },
  'snap-recs': {
    title: 'Core Strategic Recommendations Logic',
    category: 'Snapshot Synthesis',
    source: 'snapshotView.js → compareRothPolicies / analyzeMedicareBridge / analyzeLtcOptions',
    how: 'Synthesizes the highest-scoring Roth conversion policy (heirAfterTax − 0.6×IRMAA), Brokerage vs IRA withholding advantage, lowest-gap-cost Pre-65 Medicare Bridge (favoring COBRA if ≤2 yr gap with Roth conversions, else ACA Bronze+HSA), and Self-Insure vs Hybrid LTC survival recommendation.',
    why: 'Condenses four independent multi-run optimizers into one executive summary page.',
    assumptions: 'Uses active plan household parameters and deterministic optimizer rankings.',
  },

  // --- Nav Summaries ---
  'nav-overview': { title: 'Overview Calculations Summary', category: 'Workspace Math', source: 'overviewView.js', how: 'Combines 500-trial tax-aware Monte Carlo (Web Worker + Wilson 95% CI), median-path deterministic cumulative taxes, SECURE 2.0 heir legacy, 4 historical crash replays, and the Widow Tax Trap stress test.', why: 'Gives a single-screen pulse check across market risk, tax drag, and legacy.', assumptions: 'Spendable success excludes primary residence equity.' },
  'nav-plan': { title: 'Your Plan Inputs → Engine Mapping', category: 'Inputs & Rules', source: 'planView.js + defaults.js', how: 'Feeds DOBs, state tax schedules, salaries, SS FRA adjustments, Spending Smile curves, per-owner account ledgers, brokerage basis, and 27.5-yr rental amortization into the annual engine.', why: 'Single source of truth driving every downstream optimizer and chart.', assumptions: 'Auto-migrates schema to v265 with sensible defaults for new fields.' },
  'nav-cashflow': { title: 'Cash Flow & Tax Engine Loop', category: 'Annual Simulation', source: 'simulation.js + taxEngine.js', how: 'Executes the 10-step annual cash flow and 10-pass Form 1040/540 + ACA convergence loop for every year up to final longevity age.', why: 'Reconciles every inflow, withdrawal, conversion, and tax dollar to the penny.', assumptions: 'Annual lump flows before compounding.' },
  'nav-assumptions': { title: 'Model & Policy Levers', category: 'Assumptions', source: 'assumptionsView.js', how: 'Controls geometric median vs arithmetic path, Normal / Fat-Tail / Bootstrap 1928–2025 MC, Gompertz mortality, dividend/bond yields, asset location, annuities/SPIAs, OBBBA/tax-law sunset, SS haircut, 0% LTCG harvest, and 2026/2027 published tables.', why: 'Full model transparency and sensitivity testing.', assumptions: 'Educational planning model; confirm material decisions with a CPA/CFP.' },
  'nav-roth': { title: 'Roth Conversion & Tax Headroom Math', category: 'Roth Optimization', source: 'optimizers.js + taxEngine.js', how: 'Runs 6-policy comparisons, 4-step cash-sourcing waterfalls, Brokerage vs IRA withholding comparisons, and 4-iteration SS-torpedo headroom audits.', why: 'Avoids triggering accidental IRMAA cliffs, ACA cliff losses, or <59½ withholding penalties.', assumptions: 'Headroom audit locks to Primary Age conversion window.' },
  'nav-withdrawals': { title: '3-Layer Decoupled Withdrawals & SS', category: 'Withdrawals & SS', source: 'riskGuardrails.js + optimizers.js + socialSecurity.js', how: 'Evaluates 150-trial MC across 3 spending policies, 4 penalty-aware drawdown orders, Bond Tent & 3-Bucket Cash Shield, Risk-Based Guardrail dollar triggers, Asset Location tax-alpha, and 81 SS claiming pairs.', why: 'Separates HOW MUCH to spend from WHERE to draw and HOW to buffer crashes.', assumptions: 'Advisor guardrails assume 180-trial remaining-horizon Monte Carlo.' },
  'nav-medicare': { title: 'ACA 400% FPL & LTC Cost Math', category: 'Healthcare & LTC', source: 'taxEngine.js + optimizers.js', how: 'Evaluates age-rated 3:1 ACA Silver/Bronze premiums, prior-year FPL, linear applicable %, hard 400% cliff on ACA MAGI (incl. untaxed SS), 2-yr IRMAA lookback, and state-adjusted 3-yr LTC shock.', why: 'Pre-65 ACA subsidies and late-life LTC represent the two largest retirement healthcare cliffs.', assumptions: 'National $625 age-40 ACA benchmark default (editable under Assumptions).' },
  'nav-insights': { title: 'Sensitivity, Roth Optimizer & Risk Analytics', category: 'Decision Support', source: 'insights.js', how: 'Computes 16-run Sensitivity Tornado, 61-strategy Roth grid search w/ MC confirmation, Widow(er) Penalty across all policies, and +3pt post-2029 Tax-Law sensitivity.', why: 'Answers "what moves the needle most" and finds robust strategies across tax/longevity uncertainty.', assumptions: 'Uses deterministic grid + 80-trial MC confirmation for optimizer speed.' },
  'nav-action': { title: 'Action Plan, Validation & Attribution Math', category: 'Execution & Diff', source: 'insights.js + versions.js', how: 'Generates Year-0 dated tasks, safe-harbor quarterly estimated taxes, remaining IRMAA/ACA room, RBG dollar triggers, IRS limit checks, and sequential version-diff attribution.', why: 'Turns long-term forecasts into exact current-year actions and explains what moved after any edit.', assumptions: 'Version history stores up to 30 snapshots per scenario locally in this browser.' },
  'nav-alerts': { title: 'Statutory Date Calculations', category: 'Milestones', source: 'milestones.js', how: 'Computes exact statutory eligibility dates from DOBs (50, 55, 59½, 60–63, 62, 63, 64.5, 64+9m, 70½, 72/73/75) and mortgage/dependent dates into RFC 5545 .ics alerts.', why: 'Prevents missed IRS/Medicare/HSA deadlines.', assumptions: '90-day and 30-day advance alarms attached to every future event.' },
  'nav-scenarios': { title: 'Scenario Branching & Common-Seed Comparison', category: 'What-If Comparison', source: 'scenariosView.js + nlScenarioParser.js', how: 'Parses 18 NL financial levers locally and runs parallel scenarios through identical seeded MC market sequences.', why: 'Apples-to-apples multi-branch comparison.', assumptions: 'Branches do not sync future Base edits.' },
  'nav-stress': { title: 'Interactive Stress Test Lab Math', category: 'Compound Stress MC', source: 'stressLab.js + simulation.js + monteCarlo.js', how: 'Executes 9 identically seeded Monte Carlo suites (Baseline + 7 isolated shocks + 1 Combined Compound Shock) through the full tax/ACA/IRMAA/guardrail engine via Web Worker.', why: 'Exposes which single risk hurts most AND tests simultaneous stagflation/legislative storms that single-bar tools miss.', assumptions: 'Uses 250 trials/bar by default (selectable 150–500); tax hike scales annual fed+state taxes uniformly.' },
  'card-stress-chart': { title: 'Common-Seed 9-Bar Comparison', category: 'Stress Chart Math', source: 'runStressSuite() · stressLab.js', how: 'Holds RNG seed fixed (20260415) across all 9 bars so deltas in Success %, P10 Floor, and P50 Median isolate shock impact without Monte Carlo sampling variance.', why: 'Eliminates random noise when comparing +20% taxes vs +1% inflation.', assumptions: 'P10 Floor and Median P50 obey the global Today’s $ / Future $ toggle.' },
  'card-stress-sliders': { title: 'How Each Stress Slider Perturbs the Engine', category: 'Stress Parameters', source: 'runProjection() · simulation.js', how: 'Market Drop overrides Year 0 (or retirement Day 1) equity return to −X% and caps bonds at +1%; Tax Hike scales annual federal+state+NIIT taxes by (1+X%); SS Cut applies immediate −X% haircut; Longevity shifts both planned and Gompertz longevity horizons +X yrs; Inflation adds +X%/yr to annual CPI draws (flowing into spending & healthcare); Healthcare scales medical/Medicare/ACA/LTC outlays by (1+X%); Asset Return subtracts X%/yr across equity, bond & cash returns.', why: 'Every shock interacts realistically with brackets, ACA cliffs, RMDs, and guardrails rather than using flat rules of thumb.', assumptions: 'Annual return/inflation shifts apply uniformly across all future years of each stressed run.' },
  'card-stress-actions': { title: 'Mitigation Ranking & Action Engine', category: 'Risk Mitigation', source: 'buildStressActionItems() · stressLab.js', how: 'Sorts single-factor bars by Δ Success % (tie-broken by Δ P10 Floor) to detect top vulnerabilities and checks active spending/shield policies for 1-click upgrades.', why: 'Connects stress diagnostics directly to actionable Risk-Based Guardrails, 3-Bucket Cash Shield, Roth, and SS tools.', assumptions: 'Cloning saves Combined Shock settings into a standalone Scenario copy without altering your Base Plan.' },
  'topbar-snapshot': { title: 'Executive Snapshot Math', category: 'Summary Report', source: 'snapshotView.js', how: 'Aggregates current investable buckets, real estate equity, 500-trial MC P10/P50/CI, cumulative real/nominal lifetime tax+IRMAA, and 3 optimizer recommendations onto 1 print page.', why: 'Single-page CPA/spouse briefing.', assumptions: 'Matches active Today’s $ / Future $ currency toggle.' },
};

// Specific interactive controls ([data-path] or element id) -> granular formula & assumption details
const FIELD_CALC_MAP = {
  'portfolio.projectionBasis': {
    title: 'Deterministic Path: Median vs. Average',
    how: 'Median applies r_med = Σ(w_i·μ_i) − ½σ²_portfolio every assumption year; Average compounds at raw arithmetic mean Σ(w_i·μ_i).',
    why: 'Arithmetic mean ignores volatility drag and overstates typical long-term compounding by ~25–35%.',
    assumptions: 'Applies only to assumption years; historical crash replays and Monte Carlo trials use actual/sampled returns directly without double-counting drag.',
  },
  'portfolio.assetLocation': {
    title: 'Bucket Asset Allocation Mode',
    how: 'Uniform applies the target Eq/Bond/Cash weights equally to every account. Tax-Efficient places Equities in Roth+HSA → Brokerage → Pre-Tax and Bonds in Pre-Tax first.',
    why: 'Reduces ordinary-income bond interest inside Taxable Brokerage while keeping overall household equity risk identical.',
    assumptions: 'Assumes cost-free annual rebalancing across tax buckets.',
  },
  'portfolio.dividendYield': {
    title: 'Brokerage Qualified Dividend Yield',
    how: 'Annual qualified dividends = brokerage × mixBrok.equity × (divYield / 100). Enters LTCG 0/15/20% stack, AGI, MAGI, NIIT (3.8%), IRMAA, ACA MAGI, and increases brokerage cost basis when reinvested.',
    why: 'Previous hidden drag understated MAGI and missed ACA/IRMAA cliff crossings on large brokerage balances.',
    assumptions: 'Treated as 100% qualified dividends taxed at LTCG rates regardless of holding period.',
  },
  'portfolio.bondYield': {
    title: 'Brokerage Taxable Bond Yield',
    how: 'Annual ordinary interest = brokerage × mixBrok.bond × (bondYield / 100). Taxed at ordinary federal + state brackets and added to NIIT NII, AGI, IRMAA MAGI, and ACA MAGI.',
    why: 'Ordinary corporate/Treasury bond coupons create annual tax drag in taxable accounts unless placed in Pre-Tax.',
    assumptions: 'Applies uniform bond yield (Treasury state-tax exemption not subtracted separately from brokerage bond yield).',
  },
  'portfolio.mcReturnModel': {
    title: 'Monte Carlo Return Distribution Model',
    how: 'Normal draws Cholesky-correlated Gaussians around CMAs. Fat-tail uses Student-t(df=5) scaled to identical σ. Historical Bootstrap draws 5-yr contiguous blocks from 1928–2025 US stocks/bonds/cash/CPI, re-centred to CMA means.',
    why: 'Normal distributions underestimate severe multi-year crashes and stagflation streaks; fat tails and historical blocks stress-test realistic regime clustering.',
    assumptions: 'Re-centring shifts 1928–2025 nominal means to forward CMAs while keeping full historical volatility, fat tails, and stock-bond-CPI co-movements intact.',
  },
  'portfolio.mcTrials': {
    title: 'Monte Carlo Sample Size (N)',
    how: 'Controls number of full-engine simulations run per evaluation (20–5,000; 500 default). Binomial standard error scales as √(p(1−p)/N).',
    why: '500 trials yields ~±1.6% standard error at 85% readiness in ~0.8s inside the Web Worker; raising to 2,000 cuts the confidence interval width in half.',
    assumptions: 'First 60 trials always run synchronously on edit for instant UI responsiveness before the worker completes full N.',
  },
  'household.longevityMode': {
    title: 'Fixed vs. Stochastic Gompertz Longevity',
    how: 'Stochastic calibrates Gompertz modal death age m (dispersion b=9.5) via binary search so exactly 25% of simulated lifespans exceed your planned longevity age (capped at 105), sampling Primary & Spouse death ages independently each MC trial.',
    why: 'Planning to a single fixed age misses longevity risk in the top quartile of lifespans (and avoids masking shorter-lifespan trials).',
    assumptions: 'Independent Gompertz mortality between spouses; projection horizon extends to max(planned, sampled) per trial.',
  },
  'portfolio.returnShift': {
    title: 'Annual Expected Return Shift',
    how: 'Adds shift to annual Equity return (eq + shift) and 0.4×shift to Bond return (bond + 0.4×shift) across every deterministic year and Monte Carlo trial.',
    why: 'Lets you test lower future market return regimes (e.g. −0.015 for −1.5%/yr stocks) without rewriting CMA baselines.',
    assumptions: 'Bond return shifts at 40% sensitivity relative to equities.',
  },
  'strategy.taxLawScenario': {
    title: 'Future Tax Law Scenario (Current vs. +3 pts)',
    how: 'Current uses OBBBA (P.L. 119-21) brackets made permanent (senior bonus still expires after 2028). Higher Rates adds +0.03 (+3 percentage points) to every federal ordinary bracket above the 10% bracket starting in year 2030.',
    why: 'Tests whether converting Pre-Tax to Roth now acts as insurance against higher future marginal rates.',
    assumptions: 'Leaves 10% ordinary bracket, LTCG brackets (0/15/20%), and 3.8% NIIT unchanged.',
  },
  'strategy.ssHaircutPct': {
    title: 'Social Security Trust-Fund Haircut (%)',
    how: 'Multiplies both spouses’ gross Social Security benefit by (1 − ssHaircutPct/100) for every calendar year ≥ ssHaircutYear.',
    why: 'SSA Trustees project ~21–23% across-the-board payable benefit cuts around 2033–2034 if Congress does not close the trust-fund shortfall.',
    assumptions: 'Applies linearly to gross benefit before provisional-income taxation and ACA MAGI.',
  },
  'strategy.acaBenchmark40Monthly': {
    title: 'ACA Benchmark Silver (Age-40 Monthly $)',
    how: 'Scales county age-40 benchmark ×12 × (ageFactor(adultAge) / ageFactor(40)) × healthInflFactor across each covered pre-65 retired adult.',
    why: 'Regional ACA premiums vary widely; replacing the $625 national default with your county’s Second-Lowest-Cost Silver Plan from healthcare.gov makes pre-65 subsidy math exact.',
    assumptions: 'Bronze+HSA is modeled at 76% of the Silver benchmark.',
  },
  'accounts.rothBasisPct': {
    title: 'Initial Roth Contribution Basis (%)',
    how: 'Sets starting owners[k].rothContrib = roth × (rothBasisPct/100). IRS ordering withdraws contributions first (tax & penalty-free before 59½), then seasoned conversions (≥5 yrs), before touching penalized unseasoned conversions or earnings.',
    why: 'Crucial for early retirees under 59½ tapping Roth via ACA-Aware order or bridge years.',
    assumptions: 'Subsequent annual Roth contributions add 100% to rothContrib; conversions add timestamped {year, amt} entries for the 5-year clock.',
  },
  'accounts.jointSplitPrimaryPct': {
    title: 'Joint Pre-Tax & Roth Primary Ownership Share (%)',
    how: 'Splits any account labeled "Joint" by jointShare = jointSplitPrimaryPct/100 to Primary and (1−jointShare) to Spouse across their separate ledgers.',
    why: 'IRS accounts are strictly individual; splitting joint entries drives exact per-person RMD start ages and 59½ penalty clocks.',
    assumptions: 'Applies identically to Pre-Tax and Roth accounts labeled "Joint".',
  },
  'strategy.ltcgHarvest': {
    title: '0% Federal LTCG Tax-Gain Harvesting',
    how: 'Each year calculates remaining 0% LTCG room = ltcgZeroCap − taxableOrdinary − taxableLtcg, caps room below IRMAA Tier 1 − irmaaBuffer from age 63, skips completely during ACA-sensitive pre-65 retired years, then steps up brokerageBasis by harvestedGain (and pays state tax on the gain from Cash/Brokerage).',
    why: 'Permanently eliminates future 15%/20% federal capital-gains tax on appreciated shares with zero wash-sale waiting period.',
    assumptions: 'Skipped during pre-65 ACA retirement years to avoid sacrificing 400% FPL subsidies; charges state marginal tax because most states (like CA/NY) tax LTCG as ordinary income.',
  },
};

function buildCalculationFallback(el, store) {
  const plan = store.activePlan;
  const view = store.activeView || 'overview';

  // 1. Specific form control [data-path] or known ID
  const pathEl = el.closest('[data-path]') || el.closest('.field')?.querySelector('[data-path]');
  const path = pathEl?.getAttribute('data-path');
  if (path && FIELD_CALC_MAP[path]) {
    const f = FIELD_CALC_MAP[path];
    return {
      title: f.title,
      category: 'Assumption Control',
      source: 'simulation.js / taxEngine.js',
      how: f.how,
      why: f.why,
      assumptions: f.assumptions,
    };
  }

  // 2. Quick What-If / Age Slider (.slider-group)
  const slider = el.closest('.slider-group');
  if (slider) {
    const label = slider.querySelector('.slider-header span')?.textContent?.trim() || 'Live Parameter Slider';
    const val = slider.querySelector('.slider-header strong')?.textContent?.trim() || '';
    const inp = slider.querySelector('input[type="range"]');
    const id = inp?.id || '';
    let how = `Dragging "${label}" mutates the active scenario live and immediately triggers both a 60-trial MC preview and a full background MC run.`;
    let why = 'Shows real-time sensitivity of survival odds, cumulative taxes, and legacy before you commit.';
    let assumptions = 'Recomputes the entire 45+ year cash flow & tax ledger with zero saved history bloat (rate-limited).';
    if (id.includes('retire')) {
      how = `Adjusting retirement age shifts salary years, 401k/IRA/Roth/HSA contributions, pre-65 ACA gap years, Rule of 55 eligibility, and Bond Tent peak year simultaneously.`;
      why = 'Retiring 1–2 years later adds income, skips withdrawals, and shrinks the healthcare gap—often giving the single biggest readiness boost.';
      assumptions = 'Assumes salary grows at salaryGrowth/yr and contributions grow at CPI through the year before retireAge.';
    } else if (id.includes('spend')) {
      how = `Multiplies every non-housing living expense bucket proportionally so your base spending equals ${val || 'the selected target'} in today's $ while preserving Essential vs. Discretionary shares.`;
      why = 'Shows the exact dollar leverage of spending flexibility on P10 floor and MC readiness.';
      assumptions = 'Synced housing operating expenses and nominal mortgage P&I stay anchored to Real Estate.';
    } else if (id.includes('eq')) {
      how = `Sets targetEquityPct = ${val || 'target'}, shifting targetBondPct = 100 − eq − cash, and recomputing portfolio median return (μ − ½σ²) and Cholesky return covariance.`;
      why = 'Tests the trade-off between higher expected return and larger ½σ² volatility drag / crash drawdowns.';
      assumptions = 'Cash allocation % stays unchanged; rebalancing across buckets is frictionless.';
    } else if (id === 'cf-age-slider') {
      how = `Selects row[${val}] from runProjection().rows so the Sankey diagram displays that single calendar year's converged inflows, taxes, IRMAA, and withdrawals.`;
      why = 'Lets you audit tax brackets, RMD spikes, and withdrawal sources year by year.';
      assumptions = 'Toggled between Today’s $ (÷ inflFactor_t) and Future $ (nominal) via the topbar currency switch.';
    }
    return { title: `${label}${val ? ` (${val})` : ''}`, category: 'Interactive Slider', source: `${view}View.js`, how, why, assumptions };
  }

  // 3. Action item (.action-item)
  const act = el.closest('.action-item');
  if (act) {
    const badge = act.querySelector('.badge')?.textContent?.trim()?.toLowerCase() || '';
    const title = act.querySelector('.action-title')?.textContent?.trim() || 'Action Calculation';
    const byKind = {
      roth: { how: 'Computed via 4-iteration computeRothHeadroom() in Year 0 respecting bracket ceiling, IRMAA cliff − buffer, and ACA cliff if active.', why: 'Conversions must settle by Dec 31 for the current tax year.', assumptions: 'Assumes full-year baseline income & dividends match plan inputs.' },
      rmd: { how: 'Computed per owner as ownerPreTax / IRS_Uniform_Divisor(age) when age ≥ RMD start age (72/73/75), net of any QCDs.', why: 'Missing an RMD incurs a 25% IRS excise penalty (10% if corrected within 2 yrs).', assumptions: 'Applies Uniform Lifetime Table at start-of-year model balance.' },
      harvest: { how: 'Remaining 0% LTCG bracket room minus taxable ordinary & gains (capped below IRMAA Tier 1 − buffer at 63+, skipped if retired pre-65 on ACA), clamped by unrealized brokerage gain.', why: 'Tax-free basis reset cuts future LTCG & NIIT.', assumptions: 'State tax on harvested gain is deducted from Cash/Brokerage.' },
      irmaa: { how: 'Shows max(0, nextIrmaaTierMax − currentMagi) for households age ≥ 63.', why: 'Year t MAGI determines Medicare Part B+D premiums in Year t+2.', assumptions: 'Tier limits index with CPI after 2027.' },
      aca: { how: 'Shows max(0, 400%_FPL − acaMagi) where ACA MAGI includes AGI + tax-exempt interest + untaxed SS.', why: 'Exceeding 400% FPL by $1 forfeits the entire Premium Tax Credit.', assumptions: 'Uses prior-year HHS poverty guideline for the household size.' },
      estimated: { how: 'When retired: totalTax ÷ 4; when working: (nonWageOrd × combinedMarg + nonWageGains × (ltcgMarg + stateMarg)) ÷ 4, shown when > $1,000.', why: 'Covers tax on conversions, dividends, interest, and IRA distributions lacking paycheck withholding.', assumptions: 'Safe harbor is 110% of prior-year tax if AGI > $150k (100% otherwise).' },
      guardrail: { how: 'Remaining-horizon 180-trial binary search for portfolio balances triggering Upper (95%) raise & Lower (60%) trim around Target (80%) Safe Spend.', why: 'Provides objective portfolio dollar triggers anchored to total future income & horizon.', assumptions: 'Measured at first retirement year in today’s $ protecting Essential Floor.' },
    };
    const spec = byKind[badge] || {
      how: 'Generated dynamically from Year-0 runProjection() outputs in buildActionPlan().',
      why: 'Surfaces time-sensitive IRS and cash-flow execution steps.',
      assumptions: 'Updates automatically whenever you edit any plan input.',
    };
    return { title, category: 'Action Plan Math', source: 'buildActionPlan() · insights.js', ...spec };
  }

  // 4. Form field (.field)
  const field = el.closest('.field');
  if (field) {
    const label = field.querySelector('label')?.textContent?.trim() || 'Plan Input';
    const hint = field.querySelector('.field-hint')?.textContent?.trim() || '';
    const card = field.closest('.card');
    const cardKey = card?.getAttribute('data-calc') || card?.getAttribute('data-help');
    const parentEntry = cardKey && CALC_CATALOG[cardKey];
    return {
      title: `Input: ${label}`,
      category: parentEntry ? parentEntry.category : 'Plan Input',
      source: parentEntry ? parentEntry.source : `${view}View.js`,
      how: `Changes to "${label}" flow into every year of runProjection() and all Monte Carlo trials.${hint ? ` (${hint})` : ''}${parentEntry ? ` Card logic: ${parentEntry.how}` : ''}`,
      why: parentEntry ? parentEntry.why : 'Every assumption updates taxes, healthcare, RMDs, and survival odds together.',
      assumptions: parentEntry ? parentEntry.assumptions : 'Recomputes automatically in both Today’s $ and Future $ without page reload.',
    };
  }

  // 5. Any strategy card / KPI / panel
  const panel = el.closest('.strategy-card, .rbg-panel, .nl-builder-panel, .kpi-card, .card');
  if (panel) {
    const parentKey = panel.getAttribute('data-calc') || panel.getAttribute('data-help') || panel.closest('[data-calc],[data-help]')?.getAttribute('data-calc') || panel.closest('[data-calc],[data-help]')?.getAttribute('data-help');
    if (parentKey && CALC_CATALOG[parentKey]) return resolveEntry(parentKey);
    const title = panel.querySelector('.card-title, .kpi-label, h4, h3')?.textContent?.trim() || 'Workspace Calculation';
    return {
      title,
      category: `${view.toUpperCase()} Math`,
      source: `${view}View.js · Meridian Engine`,
      how: 'Computed live from your active scenario through the Meridian year-by-year tax, cash-flow, and Monte Carlo engines.',
      why: 'Maintains complete consistency between charts, tax ledgers, and optimizer recommendations.',
      assumptions: 'Results reflect active Today’s $ / Future $ mode and current tax tables (2026–2027 published, CPI-indexed thereafter).',
    };
  }

  return null;
}

function resolveEntry(key) {
  const e = CALC_CATALOG[key];
  if (!e) return null;
  return e;
}

export function initCalcHelp(store) {
  const card = document.getElementById('calc-help-card');
  if (!card) return;
  let hideTimer = null;
  let activeEl = null;

  const clearHighlight = () => {
    if (activeEl) {
      activeEl.classList.remove('ch-hovered');
      activeEl = null;
    }
  };

  const renderTooltip = (targetEl, entry) => {
    clearTimeout(hideTimer);
    if (activeEl && activeEl !== targetEl) activeEl.classList.remove('ch-hovered');
    activeEl = targetEl;
    activeEl.classList.add('ch-hovered');

    const ctx = { plan: store.activePlan, mc: store.getCachedMc(), dollarMode: store.dollarMode || 'today' };
    const tr = entry.trace ? entry.trace(ctx, targetEl) : null;
    const traceHtml = tr
      ? `<div class="ch-trace">
          <div class="ch-trace-head"><span>Live Formula Trace (Your Numbers)</span>${tr.tag ? `<span>${esc(tr.tag)}</span>` : ''}</div>
          ${(tr.rows || []).map((r) => `<div class="ch-trace-row${r.cls ? ` ${r.cls}` : ''}"><span>${esc(r.label)}</span><strong>${esc(r.value)}</strong></div>`).join('')}
        </div>`
      : '';

    card.innerHTML = `
      <div class="ch-header">
        <span class="ch-title"><span aria-hidden="true">🧮</span><span>${esc(entry.title)}</span></span>
        <div class="help-header-right">
          <span class="ch-cat">${esc(entry.category || 'Calculation')}</span>
          <button type="button" class="help-close-btn" aria-label="Close">✕</button>
        </div>
      </div>
      ${traceHtml}
      <div class="ch-layer">
        <div class="ch-layer-label">How It Is Calculated</div>
        <div class="ch-layer-body">${esc(entry.how)}</div>
      </div>
      <div class="ch-layer">
        <div class="ch-layer-label">Why Modeled This Way</div>
        <div class="ch-layer-body">${esc(entry.why)}</div>
      </div>
      <div class="ch-layer ch-assump">
        <div class="ch-layer-label">Assumptions &amp; Simplifications</div>
        <div class="ch-layer-body">${esc(entry.assumptions)}</div>
      </div>
      <div class="ch-footer">
        <span class="ch-source-code">${esc(entry.source || 'Meridian Engine')}</span>
      </div>
    `;

    card.querySelector('.help-close-btn')?.addEventListener('click', () => hideNow());

    card.style.maxHeight = '';
    card.hidden = false;

    if (window.innerWidth <= 780) {
      card.classList.add('mobile-docked');
      card.style.left = '';
      card.style.top = '';
      return;
    }
    card.classList.remove('mobile-docked');

    const rect = targetEl.getBoundingClientRect();
    const cardW = 500;
    const inSidebar = Boolean(targetEl.closest('.sidebar'));

    if (inSidebar) {
      let left = Math.min(window.innerWidth - cardW - 14, rect.right + 12);
      if (left < 14) left = 14;
      const naturalH = card.offsetHeight || 360;
      let top = Math.max(14, Math.min(rect.top - 8, window.innerHeight - naturalH - 14));
      if (naturalH > window.innerHeight - 28) {
        top = 14;
        card.style.maxHeight = `${window.innerHeight - 28}px`;
      }
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
      return;
    }

    let left = rect.left + Math.min(40, rect.width * 0.2);
    if (rect.left >= 230 && left < 252) left = 252;
    if (left + cardW > window.innerWidth - 14) left = window.innerWidth - cardW - 14;
    if (left < 14) left = 14;

    const naturalH = card.offsetHeight || 360;
    const spaceBelow = window.innerHeight - rect.bottom - 20;
    const spaceAbove = rect.top - 20;
    let top = rect.bottom + 10;

    if (naturalH <= spaceBelow) {
      top = rect.bottom + 10;
    } else if (naturalH <= spaceAbove) {
      top = rect.top - naturalH - 10;
    } else if (spaceBelow >= spaceAbove && spaceBelow >= 220) {
      top = rect.bottom + 10;
      card.style.maxHeight = `${spaceBelow}px`;
    } else if (spaceAbove >= 220) {
      top = 14;
      card.style.maxHeight = `${spaceAbove}px`;
    } else {
      top = 14;
      card.style.maxHeight = `${window.innerHeight - 28}px`;
    }
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };

  const hideNow = () => {
    clearTimeout(hideTimer);
    card.hidden = true;
    clearHighlight();
  };

  const scheduleHide = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideNow, 200);
  };

  const inspectEl = (target) => {
    // Prioritize specific interactive control over enclosing card when inspecting sliders/action items/fields
    const fineTarget = target.closest('[data-path], .slider-group, .action-item');
    if (fineTarget) {
      const fb = buildCalculationFallback(fineTarget, store);
      if (fb) {
        renderTooltip(fineTarget, fb);
        return true;
      }
    }

    const calcEl = target.closest('[data-calc]');
    if (calcEl) {
      const entry = resolveEntry(calcEl.getAttribute('data-calc'));
      if (entry) {
        renderTooltip(calcEl, entry);
        return true;
      }
    }

    const helpEl = target.closest('[data-help]');
    if (helpEl) {
      const k = helpEl.getAttribute('data-help');
      if (!NON_CALC_HELP_KEYS.has(k) && CALC_CATALOG[k]) {
        const field = target.closest('.field');
        if (field && helpEl.contains(field)) {
          const fb = buildCalculationFallback(field, store);
          if (fb) {
            renderTooltip(field, fb);
            return true;
          }
        }
        renderTooltip(helpEl, CALC_CATALOG[k]);
        return true;
      }
    }

    const fbTarget = target.closest('.field, .strategy-card, .kpi-card, .card');
    if (fbTarget) {
      const fb = buildCalculationFallback(fbTarget, store);
      if (fb) {
        renderTooltip(fbTarget, fb);
        return true;
      }
    }
    return false;
  };

  document.addEventListener('mouseover', (e) => {
    if (!store.calcHelp) return;
    if (window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches) return;
    if (card.contains(e.target)) return;
    inspectEl(e.target);
  });

  // Tap-to-inspect on iPhone / touch devices
  document.addEventListener('click', (e) => {
    if (!store.calcHelp) return;
    if (card.contains(e.target)) return;
    const isTouchCtx = window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches;
    if (!isTouchCtx) return;
    if (e.target.closest('.topbar, .mobile-tabbar, .sidebar, .tabs, .watch-demo-btn, a[href], #calc-help-banner')) return;
    const root = document.getElementById('view-root');
    if (!root || !root.contains(e.target)) return;
    if (inspectEl(e.target)) {
      e.preventDefault();
    } else {
      hideNow();
    }
  });

  document.addEventListener('mouseout', (e) => {
    if (!store.calcHelp) return;
    if (window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches) return;
    const next = e.relatedTarget;
    if (next && card.contains(next)) return;
    if (activeEl && next && activeEl.contains(next)) return;
    scheduleHide();
  });

  card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  card.addEventListener('mouseleave', () => {
    if (window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches) return;
    scheduleHide();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    if (store.calcHelp && !card.contains(e.target)) hideNow();
  });

  // 'c' keyboard shortcut to toggle Calculation Help mode (when not typing in an input)
  document.addEventListener('keydown', (e) => {
    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
    ) {
      e.preventDefault();
      store.toggleCalcHelp();
    } else if (e.key === 'Escape' && store.calcHelp) {
      hideNow();
    }
  });
}
