import { esc, fmtCompact, fmtMoney, displayAmount } from './format.js';
import { getDemoVideoForView, DEMO_VIDEOS } from '../data/demoVideos.js';
import { getOperatingExpenseTotal, resolveWithdrawalConfig } from '../data/defaults.js';
import { runHistoricalCrashStressTests } from '../engine/monteCarlo.js';
import { analyzeWidowTaxTrap, ROTH_POLICIES, DRAWDOWN_ORDERS, SPENDING_POLICIES } from '../engine/optimizers.js';
import { TERM_GLOSSARY, matchGlossaryTerm } from './termGlossary.js';

function hhAmt(realVal, inflFactor, dm) {
  return displayAmount(realVal || 0, inflFactor || 1, dm || 'today');
}

function hhBaseSpend(plan) {
  return (plan?.expenses?.buckets || []).reduce((acc, b) => {
    const val =
      b.syncedToPrimary && plan?.realEstate?.primary?.syncToPrimary !== false && plan?.realEstate?.primary?.syncToHousingBucket
        ? getOperatingExpenseTotal(plan.realEstate.primary.expenseBreakdown)
        : Number(b.annual) || 0;
    return acc + val;
  }, 0);
}

// Universal 5-Layer Hover Help Engine covering every tab, KPI, chart, topbar control, sidebar item,
// plus intelligent contextual fallback for ANY form field, slider, table, or card across all tabs.
const HELP_CATALOG = {
  'kpi-success': {
    title: 'Monte Carlo Readiness',
    category: 'Monte Carlo',
    tldr: 'Share of Monte Carlo trials (500 by default) in which your spendable portfolio lasts through your longevity age. Every trial runs the full tax engine: RMDs, IRMAA, ACA, Roth conversions and guardrails.',
    meaning: 'Each trial replays a different random sequence of returns and inflation (normal, fat-tailed or historical bootstrap; set it under Assumptions & Model) through the same year-by-year tax and withdrawal engine as the main projection. The 95% confidence interval shows how much the number could move just from sampling noise. "Refining…" means a quick 60-trial estimate is on screen while the full run finishes in the background.',
    rules: 'Healthy target is 85%–95%. Below 80% suggests testing 1–2 extra working years, Risk-Based or Guyton-Klinger Guardrails, or lower discretionary spending. Treat differences inside the confidence interval as noise.',
    basis: 'runMonteCarlo() in a Web Worker · monteCarlo.js / mcWorker.js',
    demoKey: 'overview',
    status(ctx) {
      const rate = ctx.mc?.successRate ?? 0;
      if (rate >= 90) return { level: 'green', label: `${rate}% Strong`, why: 'Your plan survives ≥90% of simulated market sequences with healthy margin.' };
      if (rate >= 75) return { level: 'amber', label: `${rate}% Watch`, why: 'Succeeds in most paths but stays sensitive to early bear markets or stagflation.' };
      return { level: 'red', label: `${rate}% High Risk`, why: 'Significant depletion risk — drag Quick What-If sliders to improve resilience.' };
    },
    breakdown(ctx) {
      const mc = ctx.mc;
      const plan = ctx.plan;
      const sum = mc?.base?.summary;
      if (!mc || !plan || !sum) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = sum.finalInflFactor || 1;
      const passed = Math.round(((mc.successRate || 0) / 100) * (mc.trials || 500));
      const p = plan.household.primary;
      const s = plan.household.spouse;
      const retStr = plan.household.includeSpouse
        ? `${p.name || 'Primary'} ${p.retireAge} / ${s?.name || 'Spouse'} ${s?.retireAge}`
        : `Age ${p.retireAge}`;
      const rothName = ROTH_POLICIES.find((r) => r.id === plan.strategy.rothPolicy)?.name || plan.strategy.rothPolicy;
      const wdCfg = resolveWithdrawalConfig(plan);
      const spendName = SPENDING_POLICIES.find((s) => s.id === wdCfg.spendingPolicy)?.name || wdCfg.spendingPolicy;
      const orderName = DRAWDOWN_ORDERS.find((w) => w.id === wdCfg.drawdownOrder)?.name || wdCfg.drawdownOrder;
      return {
        tag: `${mc.trials || 500} Trials · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: `Surviving Trials (to Age ${sum.finalAge})`, value: `${passed} / ${mc.trials || 500} (${mc.successRate}%)` },
          { label: 'Retirement Ages', value: retStr },
          { label: 'Annual Base Spending', value: `${fmtMoney(hhBaseSpend(plan))}/yr` },
          { label: 'Target Retirement Equities', value: `${plan.portfolio.targetEquityPct}%` },
          { label: 'Spending / Drawdown Policy', value: `${spendName.split(' ')[0]} · ${orderName.split(' ')[0]}${wdCfg.threeBucketShield ? ' + 3B' : ''}`, cls: 'sub' },
          { label: 'Roth Conversion Policy', value: rothName.split('(')[0].trim(), cls: 'sub' },
          { label: 'P10 Stress Floor (Bottom 10%)', value: fmtCompact(hhAmt(mc.p10EndingReal, inflEnd, dm)), cls: 'total' },
        ],
        notes: [
          { text: 'Measures spendable financial accounts only (Pre-Tax, Roth, Brokerage, Cash, HSA) — excludes home & rental equity.', ok: false },
        ],
      };
    },
  },
  'kpi-ending': {
    title: 'Median Ending Portfolio & P10 Floor',
    category: 'Monte Carlo',
    tldr: 'Projected investable balance remaining at your longevity age in median (P50) and bottom-decile stress (P10) markets.',
    meaning: 'P50 shows your middle trajectory across 500 volatile trials; P10 shows what remains under bottom-10% bad market luck.',
    rules: 'Healthy plan: P10 (lower edge) stays comfortably above $0 through your full longevity horizon.',
    basis: 'runMonteCarlo() · monteCarlo.js',
    demoKey: 'overview',
    status(ctx) {
      const p10 = ctx.mc?.p10EndingReal ?? 0;
      if (p10 >= 500000) return { level: 'green', label: 'Resilient Floor', why: `Even at the 10th percentile, ${fmtCompact(p10)} remains.` };
      if (p10 > 0) return { level: 'amber', label: 'Modest Cushion', why: `P10 stays positive (${fmtCompact(p10)}), offering limited late-life LTC buffer.` };
      return { level: 'red', label: 'P10 Floor $0', why: 'Bottom-decile market paths exhaust spendable portfolio before final age.' };
    },
    breakdown(ctx) {
      const mc = ctx.mc;
      const sum = mc?.base?.summary;
      if (!mc || !sum) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = sum.finalInflFactor || 1;
      const nonSpendableReal = (sum.endingPrimaryEquityReal || 0) + (sum.endingRentalEquityReal || 0) + (sum.endingEarmarkedReal || 0);
      const lifeTax = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal;
      return {
        tag: `Age ${sum.finalAge} (${sum.finalYear}) · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'P90 Optimistic (Top 10% Markets)', value: fmtCompact(hhAmt(mc.p90EndingReal, inflEnd, dm)) },
          { label: 'P50 Median Ending (Spendable)', value: fmtCompact(hhAmt(mc.medianEndingReal, inflEnd, dm)), cls: 'total' },
          { label: 'P10 Stress Floor (Bottom 10%)', value: fmtCompact(hhAmt(mc.p10EndingReal, inflEnd, dm)) },
          { label: 'Deterministic Base Spendable', value: fmtCompact(hhAmt(sum.endingPortfolioReal, inflEnd, dm)), cls: 'sub' },
          { label: 'Excluded Real Estate + Earmarked', value: fmtCompact(hhAmt(nonSpendableReal, inflEnd, dm)), cls: 'sub' },
        ],
        notes: [
          { text: `✓ Already net of all living expenses, healthcare, and ${fmtCompact(lifeTax)} in lifetime taxes + IRMAA.`, ok: true },
          { text: 'ℹ Volatility drag lowers the Monte Carlo P50 median relative to smooth deterministic base compounding.', ok: false },
        ],
      };
    },
  },
  'kpi-taxes': {
    title: 'Lifetime Taxes & Medicare IRMAA',
    category: '2026 IRS Tax',
    tldr: 'Cumulative federal ordinary tax, stacked LTCG, 3.8% NIIT, state income tax, and 2-year lookback Medicare IRMAA surcharges.',
    meaning: 'Large Pre-Tax IRAs can trigger RMDs at age 73–75 that push MAGI into higher brackets and steep Medicare IRMAA cliffs.',
    rules: '2026 MFJ Tier 1 IRMAA cliff begins at $218,000 MAGI ($109,000 Single) using MAGI from 2 years prior (starting at age 63).',
    basis: 'computeAnnualTaxes() · taxEngine.js',
    demoKey: 'roth',
    status(ctx) {
      const yrs = ctx.mc?.base?.summary?.irmaaYears ?? 0;
      if (yrs <= 2) return { level: 'green', label: `${yrs} IRMAA Yrs`, why: 'Minimal or zero Medicare IRMAA surcharge exposure across your retirement.' };
      if (yrs <= 10) return { level: 'amber', label: `${yrs} IRMAA Yrs`, why: 'Moderate IRMAA exposure — test capping Roth conversions under Tier 1.' };
      return { level: 'red', label: `${yrs} IRMAA Yrs`, why: 'Frequent IRMAA cliffs triggered. Consider early-gap Roth conversions or QCDs at 70½.' };
    },
    breakdown(ctx) {
      const sum = ctx.mc?.base?.summary;
      if (!sum) return null;
      const dm = ctx.dollarMode || 'today';
      const fed = dm === 'today' ? sum.lifetimeFedTaxReal : sum.lifetimeFedTaxNominal;
      const st = dm === 'today' ? sum.lifetimeStateTaxReal : sum.lifetimeStateTaxNominal;
      const irmaa = dm === 'today' ? sum.lifetimeIrmaaReal : sum.lifetimeIrmaaNominal;
      const tot = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal;
      const rothConv = hhAmt(sum.totalRothConvertedReal, (sum.finalInflFactor || 1) * 0.55, dm);
      return {
        tag: `Through Age ${sum.finalAge} · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'Federal Income, LTCG & NIIT', value: fmtCompact(fed) },
          { label: 'State Income Tax', value: fmtCompact(st) },
          { label: `Medicare IRMAA Surcharges (${sum.irmaaYears} yrs)`, value: fmtCompact(irmaa) },
          { label: 'Total Lifetime Taxes + IRMAA', value: fmtCompact(tot), cls: 'total' },
          { label: 'Cumulative Roth Conversions Executed', value: fmtCompact(rothConv), cls: 'sub' },
        ],
        notes: [
          { text: '✓ Deducted year-by-year from income & portfolio before computing Ending Portfolio and Heir After-Tax Legacy.', ok: true },
          { text: 'Matches the endpoint of the red Cumulative Taxes + IRMAA curve on the Fan Chart.', ok: false },
        ],
      };
    },
  },
  'kpi-legacy': {
    title: 'Heir After-Tax Legacy (SECURE 2.0)',
    category: 'Estate & Legacy',
    tldr: 'What dependents actually keep after taxes under the SECURE 2.0 10-year inherited IRA rule and step-up in basis.',
    meaning: 'Non-spouse heirs must drain Pre-Tax IRAs within 10 years at their marginal rate, while Roth grows 10 years tax-free and Brokerage/Real Estate step up in cost basis.',
    rules: 'SECURE 2.0 10-year rule applies to inherited Pre-Tax IRAs & HSAs; Roth IRAs remain 100% federal tax-free.',
    basis: (ctx) =>
      `heirAfterTax · ${Math.round((ctx.plan?.household?.heirMarginalRate || 0.32) * 100)}% heir rate · simulation.js`,
    demoKey: 'roth',
    status(ctx) {
      const pct = ctx.mc?.medianHeirTaxFreeSharePct ?? ctx.mc?.base?.summary?.heirTaxFreeSharePct ?? 0;
      if (pct >= 75) return { level: 'green', label: `${pct}% Tax-Free`, why: 'Most of your estate transfers tax-free or with stepped-up cost basis.' };
      if (pct >= 50) return { level: 'amber', label: `${pct}% Tax-Free`, why: 'Meaningful Pre-Tax IRA balance remains — Roth conversions can boost heir wealth.' };
      return { level: 'red', label: `${pct}% Tax-Free`, why: 'Heavy Pre-Tax IRA share exposes heirs to large SECURE 2.0 taxes.' };
    },
    breakdown(ctx) {
      const mc = ctx.mc;
      const sum = mc?.base?.summary;
      if (!mc || !sum) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = sum.finalInflFactor || 1;
      const ratePct = sum.heirTaxRatePct ?? Math.round((ctx.plan?.household?.heirMarginalRate || 0.32) * 100);
      const b = mc.medianHeirBuckets;
      const roth = hhAmt(b ? b.rothReal : sum.endingRothReal, inflEnd, dm);
      const brokCash = hhAmt(b ? b.brokCashReal : ((sum.endingBrokerageReal || 0) + (sum.endingCashReal || 0)), inflEnd, dm);
      const preTaxNet = hhAmt(b ? b.preTaxAfterTaxReal : sum.heirPreTaxAfterTaxReal, inflEnd, dm);
      const preTaxTax = hhAmt(b ? b.preTaxTaxPaidReal : sum.heirPreTaxTaxPaidReal, inflEnd, dm);
      const preTaxGross = preTaxNet + preTaxTax;
      const hsaNet = hhAmt(b ? b.hsaAfterTaxReal : sum.heirHsaAfterTaxReal, inflEnd, dm);
      const hsaTax = hhAmt(b ? b.hsaTaxPaidReal : sum.heirHsaTaxPaidReal, inflEnd, dm);
      const hsaGross = hsaNet + hsaTax;
      const earmarked = hhAmt(b ? b.earmarkedReal : sum.endingEarmarkedReal, inflEnd, dm);
      const primEq = hhAmt(b ? b.primaryEquityReal : sum.endingPrimaryEquityReal, inflEnd, dm);
      const rentEq = hhAmt(b ? b.rentalEquityReal : sum.endingRentalEquityReal, inflEnd, dm);
      const totalHeir = hhAmt(mc.medianHeirLegacyReal ?? sum.heirAfterTaxReal, inflEnd, dm);
      const mcP50 = hhAmt(mc.medianEndingReal, inflEnd, dm);
      const nonSpend = primEq + rentEq + earmarked;
      const detHeir = hhAmt(sum.heirAfterTaxReal, inflEnd, dm);
      const lifeTax = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal;
      const lifeIrmaa = dm === 'today' ? sum.lifetimeIrmaaReal : sum.lifetimeIrmaaNominal;

      const rows = [
        { label: 'Roth IRA — Spendable (100% federal tax-free)', value: fmtCompact(roth) },
        { label: 'Brokerage & Cash — Spendable (stepped-up)', value: fmtCompact(brokCash) },
      ];
      if (preTaxGross > 0) {
        rows.push({
          label: `Pre-Tax IRA — Spendable (net of ${ratePct}% heir tax: −${fmtCompact(preTaxTax)})`,
          value: fmtCompact(preTaxNet),
        });
      } else {
        rows.push({ label: `Pre-Tax IRA (drained · $0 heir tax @ ${ratePct}%)`, value: '$0', cls: 'sub' });
      }
      if (hsaGross > 0) {
        rows.push({ label: `HSA — Spendable (net of ${ratePct}% heir tax)`, value: fmtCompact(hsaNet) });
      }
      if (earmarked > 0) {
        rows.push({ label: 'Earmarked / 529 Accounts (non-spendable)', value: fmtCompact(earmarked) });
      }
      if (primEq > 0) {
        rows.push({ label: 'Primary Home Equity (stepped-up basis)', value: fmtCompact(primEq) });
      }
      if (rentEq > 0) {
        rows.push({ label: 'Rental Properties Equity (stepped-up basis)', value: fmtCompact(rentEq) });
      }
      rows.push({ label: `Heir After-Tax Legacy (P50 · Age ${sum.finalAge})`, value: fmtCompact(totalHeir), cls: 'total' });

      return {
        tag: `P50 Median · Age ${sum.finalAge} (${sum.finalYear}) · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows,
        notes: [
          {
            text: `✓ Reconciles directly to your ${fmtCompact(mcP50)} Median Ending Portfolio (Spendable) + ${fmtCompact(nonSpend)} Real Estate/Earmarked${preTaxTax + hsaTax > 0 ? ` − ${fmtCompact(preTaxTax + hsaTax)} heir tax` : ''}.`,
            ok: true,
          },
          {
            text: `✓ Fully after paying ${fmtCompact(lifeTax)} in lifetime taxes + IRMAA (incl. ${fmtCompact(lifeIrmaa)} IRMAA) during retirement.`,
            ok: true,
          },
          {
            text: `ℹ Smooth-return deterministic base legacy (without volatility drag): ${fmtCompact(detHeir)}. Toggle "+ Heir Legacy & Real Estate" on the chart to view this curve.`,
            ok: false,
          },
        ],
      };
    },
  },
  'chart-fan': {
    title: 'Monte Carlo Percentile Fan Chart & Lifetime Taxes',
    category: 'Monte Carlo',
    tldr: 'Visualizes 500 correlated futures (P10–P90), dual spouse retirement markers, and a dynamic red Cumulative Lifetime Taxes + IRMAA trajectory.',
    meaning: 'The green central line tracks median portfolio wealth (P50), while the red curve shows cumulative federal/state taxes + IRMAA reacting in real time to Roth conversion, withdrawal, retirement age, and relocation choices.',
    rules: 'Healthy plan: P10 (lower dashed edge) stays comfortably above $0 through longevity while Roth conversions bend the red cumulative tax line downward in later RMD years.',
    basis: 'renderFanChart() · monteCarlo.js',
    demoKey: 'overview',
    breakdown(ctx) {
      const mc = ctx.mc;
      const sum = mc?.base?.summary;
      if (!mc || !sum) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = sum.finalInflFactor || 1;
      const lifeTax = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal;
      return {
        tag: `${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'Starting Spendable Portfolio', value: fmtCompact(mc.startSpendable || 0) },
          { label: `P50 Median at Age ${sum.finalAge}`, value: fmtCompact(hhAmt(mc.medianEndingReal, inflEnd, dm)) },
          { label: `P10 Stress Floor at Age ${sum.finalAge}`, value: fmtCompact(hhAmt(mc.p10EndingReal, inflEnd, dm)) },
          { label: 'Red Line (Cumulative Taxes + IRMAA)', value: fmtCompact(lifeTax), cls: 'total' },
        ],
      };
    },
  },
  'card-whatif': {
    title: 'Quick What-If Sandbox',
    category: 'Interactive Levers',
    tldr: 'Drag independent primary and spouse retirement ages, base spending, equity mix, Roth policy, or withdrawal rules for instant Monte Carlo feedback.',
    meaning: 'Each spouse’s retirement age knob updates independently and immediately recalculates salaries, contributions, dual chart markers, cumulative lifetime taxes, all 500 trials, and crash stress tests.',
    rules: 'Use Scenarios to clone a branch before testing aggressive changes you want to compare side by side.',
    basis: 'mutateActivePlan() · overviewView.js',
    demoKey: 'overview',
  },
  'card-getting-started': {
    title: 'Getting Started 4-Step Workflow',
    category: 'Quick Start',
    tldr: 'A clickable roadmap showing where to enter your numbers first (Step 1: Your Plan) and how to review, optimize, stress test, and act next.',
    meaning: 'Meridian pre-loads Alex & Maya as a live demo household. Click any Step 1 pill to replace their ages, income, spending, accounts, or home with yours, then follow Steps 2–4 to optimize taxes, withdrawals, and risk.',
    rules: 'Use "Hide Guide" anytime once you know your way around — your choice is remembered in this browser.',
    basis: 'renderOverviewView() · overviewView.js',
    demoKey: 'overview',
  },
  'card-crashes': {
    title: 'Historical Crash Stress Tester',
    category: 'Sequence Risk',
    tldr: 'Interactive replay of retirement day 1 directly into 1929 Great Depression, 1966 Stagflation, 2000 Lost Decade, and 2022 Dual Drawdown.',
    meaning: 'Hover any year along the chart to see a live crosshair, highlighted curve markers, and exact portfolio balances for all four bear-market eras side by side.',
    rules: '1966–1981 Stagflation is historically the deadliest sequence for retirees due to compounding inflation on flat real returns.',
    basis: 'runHistoricalCrashStressTests() · renderHistoricalCrashChart()',
    demoKey: 'overview',
    breakdown(ctx) {
      if (!ctx.plan || !ctx.mc?.base?.summary) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = ctx.mc.base.summary.finalInflFactor || 1;
      const pName = (ctx.plan.household.primary?.name || 'Primary').trim();
      const hasSpouse = !!ctx.plan.household.includeSpouse;
      const sName = (ctx.plan.household.spouse?.name || 'Spouse').trim();
      const crashes = runHistoricalCrashStressTests(ctx.plan);
      const survivedCount = crashes.filter((c) => c.survived).length;
      return {
        tag: `${survivedCount} / 4 Survive · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: crashes.map((c) => {
          const depLbl =
            hasSpouse && c.depletedSpouseAge != null
              ? `${pName} ${c.depletedAge} / ${sName} ${c.depletedSpouseAge}`
              : `${pName} ${c.depletedAge}`;
          return {
            label: c.name,
            value: c.survived
              ? `Survives (${fmtCompact(hhAmt(c.endingPortfolioReal, inflEnd, dm))})`
              : `Depletes @ ${depLbl}`,
          };
        }),
      };
    },
  },
  'card-widow': {
    title: "Widow's Tax Trap Stress Test",
    category: 'Survivor Planning',
    tldr: 'Models early loss of one spouse shifting filing status from MFJ to Single while RMDs persist and smaller SS ends.',
    meaning: 'Single tax brackets and Medicare IRMAA thresholds are cut in half, often spiking taxes dramatically on surviving spouses.',
    rules: 'Proactive MFJ Roth conversions during early retirement reduce Pre-Tax balances while brackets are twice as wide.',
    basis: 'analyzeWidowTaxTrap() · optimizers.js',
    demoKey: 'overview',
    breakdown(ctx) {
      if (!ctx.plan || !ctx.mc?.base) return null;
      const w = analyzeWidowTaxTrap(ctx.plan, ctx.mc.base);
      if (!w.applicable) return null;
      return {
        tag: `Stress @ ${w.primaryName} Age ${w.stressAge} · Today's $`,
        rows: [
          { label: 'Baseline Couple Taxes + IRMAA', value: fmtCompact(w.baseTaxesReal) },
          { label: 'Survivor Taxes + IRMAA', value: fmtCompact(w.widowTaxesReal) },
          { label: "Widow's Tax Trap Impact", value: `${w.taxDeltaReal >= 0 ? '+' : ''}${fmtCompact(w.taxDeltaReal)}`, cls: 'total' },
          { label: 'Survivor Ending Portfolio', value: fmtCompact(w.widowEndingReal) },
        ],
      };
    },
  },
  'topbar-scenario': {
    title: 'Active Scenario Selector',
    category: 'Scenarios',
    tldr: 'Switch instantly between your base plan and parallel what-if branches from any screen.',
    meaning: 'All charts, optimizers, Sankey flows, and Snapshot summaries immediately reflect whichever scenario is selected here.',
    rules: 'Every scenario is auto-saved privately to your cloud vault.',
    basis: 'setActiveScenario() · state.js',
    demoKey: 'scenarios',
  },
  'topbar-shortlink': {
    title: 'Meridian App Short Link',
    category: 'Quick Access',
    tldr: 'Quick bookmark link for your Meridian Retirement Planner workspace.',
    meaning: 'Bookmark this link on desktop or open it in iPhone Safari → Share → Add to Home Screen for full-screen mobile PWA access.',
    rules: 'Always requires your owner-only Google Sign-In before any financial data loads.',
    basis: 'SHORT_APP_URL · demoVideos.js',
    demoKey: 'overview',
  },
  'topbar-save': {
    title: 'Private Cloud Auto-Save',
    category: 'Privacy & Sync',
    tldr: 'Backs up every keystroke locally for instant crash recovery and syncs silently to Firestore after 2.5 seconds of inactivity.',
    meaning: 'Your scenarios sync live between desktop and iPhone PWA with zero bank account linking and zero cursor interruption.',
    rules: 'Locked exclusively to your owner & invited admin Google accounts via strict Firestore RBAC rules.',
    basis: 'flushPendingSaves() · state.js',
    demoKey: 'overview',
  },
  'topbar-dollars': {
    title: "Today's $ vs. Future $ Toggle",
    category: 'Currency Basis',
    tldr: "Switch every dollar figure between inflation-adjusted purchasing power (Today's $) and future nominal dollars (Future $).",
    meaning: "Today's $ shows future wealth in familiar 2026 purchasing power; Future $ matches actual future bank and tax return figures.",
    rules: 'Federal brackets & IRMAA index with CPI; NIIT ($250k) and SS provisional tiers ($32k/$44k) remain statutorily unindexed.',
    basis: 'displayAmount() · format.js',
    demoKey: 'cashflow',
  },
  'topbar-hoverhelp': {
    title: '5-Layer Hover Help Mode',
    category: 'Explainability',
    tldr: 'Toggle universal contextual help across every KPI, chart, tab, form field, and optimizer (shortcut: press ?).',
    meaning: 'Highlights every explainable element with a ? badge and reveals TL;DR, live status, IRS rules, model basis, and narrated demo links.',
    rules: 'Move your cursor directly into any tooltip within 220ms to click its Watch Narrated Demo button.',
    basis: 'initHoverHelp() · hoverHelp.js',
    demoKey: 'overview',
  },
  'topbar-calchelp': {
    title: 'Calculation Help Mode (Formulas & Assumptions)',
    category: 'Transparency',
    tldr: 'Toggle interactive formula inspection across every calculation in the app (shortcut: press c).',
    meaning: 'Point at any KPI, chart, tax table, Roth strategy, guardrail, slider, or input marked with fx to see exact math steps with your live numbers, why it is modeled that way, and assumptions made.',
    rules: 'Automatically pauses Hover Help while active so tooltips never overlap.',
    basis: 'initCalcHelp() · calcHelp.js',
    demoKey: 'overview',
  },
  'topbar-backup': {
    title: 'Save / Load JSON Backup',
    category: 'Portability',
    tldr: 'Export a portable offline JSON snapshot of all your scenarios or restore from a previous backup anytime.',
    meaning: 'Gives you full data ownership in addition to automatic private cloud syncing.',
    rules: 'JSON exports stay strictly on your local device unless you choose to move them.',
    basis: 'exportJsonBackup() · state.js',
    demoKey: 'overview',
  },
  'topbar-snapshot': {
    title: 'One-Page Executive Snapshot',
    category: 'Reporting',
    tldr: 'Generates a print-ready 1-page executive summary of readiness, tax buckets, strategic recommendations, and next 5 dates.',
    meaning: 'Ideal for saving a crisp PDF archive or sharing a summary with your spouse, CPA, or fee-only planner.',
    rules: 'Formatted with dedicated print styles to fit cleanly on a single page.',
    basis: 'renderSnapshotBody() · snapshotView.js',
    demoKey: 'overview',
  },
  'topbar-blueprint': {
    title: 'Step-by-Step Retirement Execution Blueprint (Action Plan)',
    category: 'Executable Plan',
    tldr: 'Generates a full multi-section Action Plan (PDF, Google Doc, Markdown, or HTML) tailored to your live knobs and holdings.',
    meaning: 'Synthesizes portfolio rebalancing & Asset Location trades, exact Roth conversion tax-cash funding steps, rental Hold vs. Sell analysis, withdrawal guardrails, and dated milestones.',
    rules: 'Click after finalizing your scenarios & knobs to get a concrete blueprint you can print to PDF or save straight to Google Docs.',
    basis: 'buildExecutionBlueprint() · executionBlueprint.js',
    demoKey: 'action',
  },
  'topbar-theme': {
    title: 'Light & Dark Theme Toggle',
    category: 'Workspace',
    tldr: 'Switch between warm alabaster light mode and calm slate dark mode; preference syncs to your account.',
    meaning: 'Every SVG chart, table, and Hover Help card adapts automatically for comfortable reading day or night.',
    rules: 'Saved to your private userSettings document.',
    basis: 'toggleTheme() · state.js',
    demoKey: 'overview',
  },
  'nav-overview': {
    title: 'Overview Dashboard',
    category: 'Plan & Forecast',
    tldr: 'Executive summary of Monte Carlo readiness, P10–P90 fan chart, quick what-if sliders, crash stress tests, and Widow Tax Trap.',
    meaning: 'Your command center to check overall plan health and test high-level levers in real time.',
    rules: 'Combines tax-aware Monte Carlo trials (full engine per trial) with 4 historical bear-market replays.',
    basis: 'renderOverviewView() · overviewView.js',
    demoKey: 'overview',
  },
  'nav-plan': {
    title: 'Your Financial Plan (5 Tabs)',
    category: 'Plan Inputs',
    tldr: 'Enter household ages, state relocation, synced rental/passive income, expense smile, core + custom investment buckets, and real estate.',
    meaning: 'All personal inputs live in 5 progressive tabs with zero bank account linking required.',
    rules: 'DOB automatically sets SECURE 2.0 RMD age (73 or 75) and Medicare/SS statutory milestones.',
    basis: 'renderPlanView() · planView.js',
    demoKey: 'plan_setup',
  },
  'nav-cashflow': {
    title: 'Cash Flow & Tax Ledger',
    category: 'Cash Flow',
    tldr: 'Slide any future age to inspect exact dollar flows in the Sankey diagram, lifetime stacked bars, and CSV tax ledger.',
    meaning: 'Traces every inflow (Salaries, Net Rental, Passive, SS, Pre-Tax/RMD, Brokerage, Roth/HSA) into spending, healthcare, IRMAA, and taxes.',
    rules: 'Click any row in the ledger table to jump the Sankey diagram directly to that year.',
    basis: 'renderCashFlowView() · cashFlowView.js',
    demoKey: 'cashflow',
  },
  'nav-roth': {
    title: 'Roth Conversion & Tax Map',
    category: 'Roth Strategy',
    tldr: 'Compare 7 multi-year Roth strategies (including the Pre-59½ Roth Ladder) across taxes, IRMAA cliffs, and SECURE 2.0 heir wealth.',
    meaning: 'Runs the 3-step conversion headroom audit and compares paying taxes from Taxable Brokerage vs. IRA withholding.',
    rules: 'Paying conversion tax from Brokerage compounds significantly more tax-free wealth inside Roth.',
    basis: 'compareRothPolicies() · rothView.js',
    demoKey: 'roth',
  },
  'nav-withdrawals': {
    title: 'Withdrawals, Mix & Social Security',
    category: 'Portfolio & SS',
    tldr: 'Compare 4 downturn-resilient withdrawal rules, Asset Location tax-alpha, Bond Tent glide path, and 9×9 SS claiming heatmap.',
    meaning: 'Coordinates tax-smart withdrawals, optimal bond/equity placement across buckets, and couple Social Security timing.',
    rules: 'Delaying Social Security from 67 to 70 earns +8%/yr (+24% permanently) and maximizes the 100% survivor benefit.',
    basis: 'renderWithdrawalsView() · withdrawalsView.js',
    demoKey: 'withdrawals',
  },
  'nav-medicare': {
    title: 'Medicare Bridge & Long-Term Care',
    category: 'Healthcare & LTC',
    tldr: 'Compare pre-65 ACA, COBRA, and spouse plans against the 400% FPL cliff and stress-test a 3-year state-adjusted LTC shock.',
    meaning: 'Covers early-retirement healthcare gaps before age 65 and late-life nursing care risk with a 35% living-expense offset.',
    rules: 'Official 2026 HHS FPL is $15,960 + $5,680/person ($33,000 for 4 → $132,000 at 400% cliff; higher in AK/HI). Stop HSA contributions 6 months prior to Medicare Part A (age 64.5).',
    basis: 'renderMedicareLtcView() · medicareLtcView.js',
    demoKey: 'medicare',
  },
  'nav-alerts': {
    title: 'Alerts & Key Retirement Dates',
    category: 'Milestones',
    tldr: 'Auto-computed statutory deadlines (Medicare IEP, IRMAA age 63, HSA cutoff, QCDs, RMDs, mortgage payoffs) with .ics export.',
    meaning: 'Exports standard RFC 5545 calendar events pre-loaded with 90-day and 30-day reminders for Apple and Google Calendar.',
    rules: 'Every financed primary or rental property automatically adds a mortgage payoff milestone.',
    basis: 'computeMilestones() · milestones.js',
    demoKey: 'alerts',
  },
  'nav-scenarios': {
    title: 'Multi-Scenario Sandbox',
    category: 'Scenarios',
    tldr: 'Branch parallel what-if plans via 1-click templates or plain English prompts and compare all metrics side by side.',
    meaning: 'Includes a 100% local Natural-Language parser across 18 retirement, state-tax, spending, Roth, real estate, and LTC levers.',
    rules: 'Clone your plan freely without risking changes to your Base Retirement Plan.',
    basis: 'parseNaturalLanguageScenario() · scenariosView.js',
    demoKey: 'scenarios',
  },
  'nav-stress': {
    title: 'Interactive Stress Test Lab',
    category: 'Stress Testing',
    tldr: 'Dial in market crashes, higher taxes, Social Security cuts, longer longevity, higher inflation, healthcare hikes, and lower asset returns.',
    meaning: 'Compares Baseline, all 7 individual shocks, and a Combined Compound Shock side by side using tax-aware Monte Carlo.',
    rules: 'Runs in a dedicated Web Worker with zero data leaving your browser; supports 1-click mitigations (Guardrails, 3-Bucket Shield) and Scenario cloning.',
    basis: 'runStressSuite() · stressLab.js + mcWorker.js',
    demoKey: 'overview',
  },
  'card-stress-chart': {
    title: '9-Bar Stress Comparison Chart',
    category: 'Stress Testing',
    tldr: 'Visualizes how each individual shock and the simultaneous Combined Shock impact Success %, P10 Floor, or Median Ending balance.',
    meaning: 'All 9 runs share the exact same Monte Carlo random seed so every difference reflects pure policy/market sensitivity rather than RNG noise.',
    rules: 'Bars falling more than 4 percentage points or below 80% success merit reviewing the Action Items below.',
    basis: 'renderStressLabChart() · svgCharts.js',
    demoKey: 'overview',
  },
  'card-stress-sliders': {
    title: 'Adjustable Shock Sliders & Real-World Presets',
    category: 'Stress Testing',
    tldr: 'Manually adjust the 7 core retirement risk parameters or apply presets like 1970s/2022 Stagflation or Tax Hike + SS Shortfall.',
    meaning: 'Toggle Immediate (Year 0) vs Retirement Day-1 market crash timing and pick 150, 250, or 500 trials per bar.',
    rules: 'Dragging updates readouts immediately without overwriting your saved plan unless you click Save Combined Stress to Scenarios.',
    basis: 'DEFAULT_STRESS_CONFIG · stressLab.js',
    demoKey: 'overview',
  },
  'card-stress-actions': {
    title: 'Prioritized Stress Impact & Mitigation Actions',
    category: 'Risk Mitigation',
    tldr: 'Ranks your #1 vulnerability and suggests concrete 1-click Meridian upgrades (Risk-Based Guardrails, 3-Bucket Cash Shield, Roth hedging).',
    meaning: 'Each Action Item reflects actual trial survival drops and P10 balance shifts computed on your household.',
    rules: 'Review both % success change and P10 Floor change — guardrails often stabilize % success even during severe stagflation.',
    basis: 'buildStressActionItems() · stressLab.js',
    demoKey: 'withdrawals',
  },
  'nav-demos': {
    title: 'Guided Goals & Laser-Pointer Demos',
    category: 'Learn & Playbooks',
    tldr: 'Dedicated library of 8 goal-specific retirement playbooks and 8 step-by-step laser-pointer page tutorials.',
    meaning: 'Pick any retirement goal (like maximizing tax-free inheritance, retiring early with ACA subsidies, or defusing RMD/IRMAA bombs) for a 2-part Strategy + App Walkthrough video and 1-click live simulation.',
    rules: 'Every demo uses live red laser-pointer highlighting synced to narrated voiceover so you see exact knobs and dropdowns.',
    basis: 'renderGoalsDemosView() · goalsDemosView.js',
    demoKey: 'demos',
  },
  'card-goal-demos': {
    title: 'Goal-Specific Playbook & Live Simulator',
    category: 'Learn & Playbooks',
    tldr: 'Select a common retiree goal from the dropdown (or click any goal card) to study the strategy, watch the laser walkthrough, or simulate it live.',
    meaning: 'Part 1 explains the IRS/financial strategy behind the goal; Part 2 walks click-by-click through the exact screens and knobs in Meridian.',
    rules: 'Clicking "Simulate This Goal Live" clones your active plan safely as a new Scenario so your baseline stays untouched.',
    basis: 'GOAL_DEMO_LIST · demoVideos.js',
    demoKey: 'demos',
  },
  // Plan Tab Specific Help
  'tab-household': {
    title: 'Tab 1: Household & Location',
    category: 'Plan Setup',
    tldr: 'Configure current & retirement US state, filing status, dates of birth, retirement/longevity ages, and dependents.',
    meaning: 'Drives 50-state tax exemptions, retirement relocation savings, SECURE 2.0 RMD start ages, and ACA household size.',
    rules: 'Born 1960 or later → RMD age 75; born 1951–1959 → RMD age 73.',
    basis: 'renderHouseholdTab() · planView.js',
    demoKey: 'plan_setup',
  },
  'tab-income': {
    title: 'Tab 2: Income & Social Security',
    category: 'Income & SS',
    tldr: 'Manage two-way synced rental income, custom passive streams (Ordinary/LTCG/Tax-Free), salaries, savings, and Social Security.',
    meaning: 'Rental rows stay locked with Tab 5 so rent and carrying costs are never double-counted.',
    rules: 'Social Security FRA benefits adjust automatically from -30% at age 62 to +24% at age 70.',
    basis: 'renderIncomeTab() · planView.js',
    demoKey: 'plan_setup',
  },
  'tab-expenses': {
    title: 'Tab 3: Expenses & Aging',
    category: 'Spending',
    tldr: 'Customize Essential vs. Discretionary spending buckets, Spending Smile aging curve, inflation rates, and one-time events.',
    meaning: 'Housing syncs automatically to Tab 5 Primary Residence operating costs while Mortgage P&I amortizes separately until payoff.',
    rules: 'Spending Smile models higher early Go-Go travel (1.05×) tapering to 0.86× mid/late retirement while healthcare inflates separately.',
    basis: 'renderExpensesTab() · planView.js',
    demoKey: 'plan_setup',
  },
  'tab-accounts': {
    title: 'Tab 4: Accounts, Custom Buckets & Mix',
    category: 'Investments',
    tldr: 'Enter 5 core lump-sum tax buckets, add custom buckets (529, RSUs, NQDC, Crypto, I-Bonds), assign owners, and set Bond Tent.',
    meaning: 'Spendable custom buckets join Monte Carlo & Roth optimizers; Earmarked buckets (like 529s) compound in Net Worth without being spent.',
    rules: '5-Year Bond Tent temporarily shifts +15% into bonds around retirement to defend against sequence-of-returns crashes.',
    basis: 'getEffectiveAccounts() · defaults.js',
    demoKey: 'plan_accounts',
  },
  'tab-realestate': {
    title: 'Tab 5: Home & Rental Properties',
    category: 'Real Estate',
    tldr: 'Track Primary Residence and multiple rentals with live Zillow Zestimate lookup, purchase basis, and 7-line itemized expenses.',
    meaning: 'Fixed nominal Mortgage P&I drops to $0 at payoff year; optional downsize or rental sale models capital gains from purchase price.',
    rules: 'Primary home exclusion shields up to $500k MFJ ($250k Single) of capital gain on downsizing.',
    basis: 'getRentalNetCashFlow() · defaults.js',
    demoKey: 'plan_realestate',
  },
  // Sub-section cards across views
  'card-sankey': {
    title: 'Interactive Single-Year Sankey',
    category: 'Cash Flow',
    tldr: 'Drag the age slider to trace every dollar from income & account withdrawals into spending, healthcare, IRMAA, and taxes.',
    meaning: 'Hover any ribbon to see its exact dollar value and percentage share of that year’s household cash pool.',
    rules: 'Highlights marginal federal bracket, active IRMAA tier, and planned Roth conversion for the selected age.',
    basis: 'renderSankeyChart() · svgCharts.js',
    demoKey: 'cashflow',
  },
  'card-stacked-cf': {
    title: 'Lifetime Income & Withdrawal Mix',
    category: 'Cash Flow',
    tldr: 'Visualizes how Salaries, Rental/Passive, Social Security, Pre-Tax/RMD, Brokerage, and Roth fund every year of life.',
    meaning: 'The dashed line tracks total living outflows plus taxes so you can spot surplus working years and RMD peaks.',
    rules: 'Rental & Passive income is displayed as its own dedicated series for clear retirement coverage visibility.',
    basis: 'renderStackedCashFlowChart() · svgCharts.js',
    demoKey: 'cashflow',
  },
  'card-roth-3r': {
    title: 'Rate · Runway · Recipient Checkup',
    category: 'Roth Strategy',
    tldr: 'Three-part test before converting: compare Rate (now vs future RMDs/Widow), Runway (years before RMDs), and Recipient (heirs’ 10-year tax bracket).',
    meaning: 'Zeroing out a large Traditional IRA often leaves families poorer than measured 12%–22% conversions plus Age 70½+ QCDs and Standard Deduction headroom.',
    rules: 'Adjust Heirs’ Marginal Bracket directly here to test how the SECURE 2.0 10-year inherited-IRA haircut flips whether higher-bracket conversions pay off.',
    basis: 'compareRothPolicies().diagnostics · optimizers.js',
    demoKey: 'roth',
  },
  'card-roth-table': {
    title: '7-Policy Roth Conversion Comparison',
    category: 'Roth Strategy',
    tldr: 'Compares No Conversions, Fill 12%, Pre-59½ Roth Ladder, Fill 22% (IRMAA Tier 1 Cap & Full), and Fill 24% (IRMAA Tier 2 Cap & Full).',
    meaning: 'Balances lifetime tax drag, Medicare IRMAA surcharge years, and SECURE 2.0 heir after-tax legacy.',
    rules: 'Click Apply Recommended or Select on any row to adopt that policy across your entire plan.',
    basis: 'compareRothPolicies() · optimizers.js',
    demoKey: 'roth',
    breakdown(ctx) {
      const sum = ctx.mc?.base?.summary;
      const plan = ctx.plan;
      if (!sum || !plan) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = sum.finalInflFactor || 1;
      const rothName = ROTH_POLICIES.find((r) => r.id === plan.strategy.rothPolicy)?.name || plan.strategy.rothPolicy;
      const lifeTax = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal;
      return {
        tag: `Active Policy · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'Selected Policy', value: rothName.split('(')[0].trim() },
          { label: 'Total Roth Converted', value: fmtCompact(hhAmt(sum.totalRothConvertedReal, inflEnd * 0.55, dm)) },
          { label: `Ending Roth / Pre-Tax (Age ${sum.finalAge})`, value: `${fmtCompact(hhAmt(sum.endingRothReal, inflEnd, dm))} / ${fmtCompact(hhAmt(sum.endingPreTaxReal, inflEnd, dm))}` },
          { label: 'Lifetime Taxes + IRMAA', value: fmtCompact(lifeTax) },
          { label: 'Heir After-Tax Legacy', value: fmtCompact(hhAmt(sum.heirAfterTaxReal, inflEnd, dm)), cls: 'total' },
        ],
      };
    },
  },
  'card-roth-funding': {
    title: 'Brokerage vs. IRA Tax Funding',
    category: 'Roth Strategy',
    tldr: 'Quantifies the compounding advantage of paying conversion taxes from Taxable Brokerage rather than IRA withholding.',
    meaning: 'Withholding taxes from the IRA shrinks the dollars entering your tax-free Roth account forever.',
    rules: 'The Retirement Nerds rule: always pay Roth conversion taxes from outside taxable funds when available.',
    basis: 'compareRothPolicies() · optimizers.js',
    demoKey: 'roth',
  },
  'card-roth-cash-strategies': {
    title: 'Roth Conversion Tax Funding & Cash-Sourcing Playbook',
    category: 'Tax Minimization',
    tldr: 'Personalized 4-step cash-sourcing waterfall and 6 strategies to pay Roth conversion taxes with minimal extra capital gains, NIIT, or IRMAA.',
    meaning: 'Prioritizes 0%-tax cash/T-Bill reserves and ongoing rental/dividend cash flow before Specific-ID high-basis brokerage sales, pre-retirement war chests, or charitable DAF offsets.',
    rules: 'Pay quarterly estimated taxes (Form 1040-ES) under safe-harbor rules; never withhold from an IRA conversion before age 59½ (10% early-withdrawal penalty).',
    basis: 'analyzeRothTaxFundingStrategies() · optimizers.js',
    demoKey: 'roth',
  },
  'card-roth-audit': {
    title: 'Annual Headroom Audit (Bracket, IRMAA & ACA)',
    category: 'Roth Strategy',
    tldr: 'Shows exact yearly bracket room, 2-year IRMAA cliff room, pre-65 ACA Room (<65), binding limiter, and planned conversion dollar amount.',
    meaning: 'Iteratively accounts for the Social Security provisional-income torpedo and optional ACA 400% FPL Cliff Guard so conversions never accidentally breach a cliff.',
    rules: 'Applies your IRMAA safety buffer (default $4,000) below Tier 1/2 cliffs and, when ACA Cliff Guard is ON, caps pre-65 conversions below 400% FPL minus your ACA buffer ($2,000 default).',
    basis: 'computeRothHeadroom() · taxEngine.js',
    demoKey: 'roth',
  },
  'card-spending-policy': {
    title: 'Dynamic Spending Policy (HOW MUCH to Spend)',
    category: 'Spending Policy',
    tldr: 'Compares Fixed Real Spending, Guyton-Klinger Guardrails, and Risk-Based Guardrails (Income Lab / Total-Risk framework).',
    meaning: 'Separates how much you safely spend each year from which tax bucket you pull from — combine freely with any Drawdown Order and 3-Bucket Cash Shield.',
    rules: 'Risk-Based Guardrails anchor spending to remaining-horizon probability of success, properly crediting future Social Security & mortgage payoffs for early retirees.',
    basis: 'compareSpendingPolicies() · optimizers.js',
    demoKey: 'withdrawals',
  },
  'card-risk-guardrails': {
    title: 'Live Risk-Based Guardrail Dollar Triggers',
    category: 'Total-Risk Guardrails',
    tldr: 'Translates remaining-horizon Monte Carlo probability of success into exact portfolio dollar triggers for raises and trims.',
    meaning: 'Instead of watching a static withdrawal rate, you only adjust spending if your portfolio crosses the Upper Prosperity Trigger (95% success) or Lower Preservation Trigger (60% success).',
    rules: 'Essential Living Floor Protection ensures trims only touch discretionary travel/extras and never cut core essentials or healthcare.',
    basis: 'analyzeRiskBasedGuardrails() · riskGuardrails.js',
    demoKey: 'withdrawals',
  },
  'card-wd-compare': {
    title: 'Account Drawdown Order (WHERE to Pull From)',
    category: 'Tax Sequencing',
    tldr: 'Tests Standard Sequential, Bracket-Fill Pre-Tax, Pro-Rata Blended, and ACA-Aware Pre-65 account ordering.',
    meaning: 'Optimizes which tax bucket funds your annual spending to cut lifetime taxes & RMDs while keeping your Spending Policy and 3-Bucket Cash Shield independent.',
    rules: 'ACA-Aware Pre-65 prioritizes Cash → High-Basis Brokerage → Roth before age 65 to stay under 400% FPL, then switches to Bracket-Fill at 65+.',
    basis: 'compareDrawdownOrders() · optimizers.js',
    demoKey: 'withdrawals',
    breakdown(ctx) {
      const mc = ctx.mc;
      const sum = mc?.base?.summary;
      const plan = ctx.plan;
      if (!mc || !sum || !plan) return null;
      const dm = ctx.dollarMode || 'today';
      const inflEnd = sum.finalInflFactor || 1;
      const wdCfg = resolveWithdrawalConfig(plan);
      const orderName = DRAWDOWN_ORDERS.find((w) => w.id === wdCfg.drawdownOrder)?.name || wdCfg.drawdownOrder;
      const spendName = SPENDING_POLICIES.find((s) => s.id === wdCfg.spendingPolicy)?.name || wdCfg.spendingPolicy;
      return {
        tag: `Active Strategy · ${dm === 'today' ? "Today's $" : 'Future $'}`,
        rows: [
          { label: 'Spending Policy', value: spendName },
          { label: 'Account Drawdown Order', value: orderName },
          { label: '3-Bucket Cash Shield', value: wdCfg.threeBucketShield ? 'Enabled (2-Yr Cash)' : 'Off' },
          { label: 'Monte Carlo Readiness', value: `${mc.successRate}%` },
          { label: 'P10 Stress Floor', value: fmtCompact(hhAmt(mc.p10EndingReal, inflEnd, dm)), cls: 'total' },
        ],
      };
    },
  },
  'card-glidepath': {
    title: 'Portfolio Glide Path, Bucket-1 Guardrails & Cash Shield',
    category: 'Portfolio Mix',
    tldr: 'Charts your equity/bond/cash glide path with 5-Yr Pre-Retire Glide, Bond Tent, 3-Bucket Cash Shield, and Bucket-1 Shortfall Guardrails (5–8 yr band).',
    meaning: 'Scores safe Bonds+Cash share against age-stepped Safe/Caution/Danger limits (≤35% pre-65 stepping to ≤40% at 70) and avoids selling equities during crashes.',
    rules: 'Combine 5-Yr Pre-Retire Glide, Bond Tent, 3-Bucket Cash Shield, and Bucket-1 Shortfall Guardrails freely.',
    basis: 'renderGlidePathChart() & analyzeBucket1Readiness() · simulation.js',
    demoKey: 'withdrawals',
  },
  'card-asset-loc': {
    title: 'Asset Location Tax-Alpha Advisor',
    category: 'Asset Location',
    tldr: 'Assigns bonds to Pre-Tax, high-growth equities to Roth & HSA, and tax-efficient ETFs to Taxable Brokerage.',
    meaning: 'Reduces annual dividend/interest tax drag and increases tax-free compounding without changing overall risk.',
    rules: 'Typically adds +0.25% to +0.45% annual tax-alpha across multi-bucket portfolios.',
    basis: 'analyzeAssetLocation() · optimizers.js',
    demoKey: 'withdrawals',
  },
  'card-ss-heatmap': {
    title: '9×9 Social Security Claiming Heatmap',
    category: 'Social Security',
    tldr: 'Evaluates all 81 claiming-age combinations (62–70 × 62–70) for cumulative real payout and survivor income.',
    meaning: 'Rows show Primary’s claiming age and columns show Spouse’s claiming age. Current ages have a solid outline; the highest-payout pair has a green outline. Click any cell to test.',
    rules: 'Models early reductions, +8%/yr delayed credits, 50% spousal top-up, and 100% surviving-spouse benefit retention (with CPI COLA).',
    basis: 'buildSocialSecurityHeatmap() · socialSecurity.js',
    demoKey: 'withdrawals',
  },
  'card-medicare-bridge': {
    title: 'Pre-65 Medicare Bridge, HSA Shoebox & HELOC Arbitrage',
    category: 'Healthcare',
    tldr: 'Compares ACA Bronze+HSA, ACA Silver, COBRA, Spouse Plan, HSA Receipt Shoebox ($0 MAGI + Google Drive folder), and HELOC ACA-Cliff Arbitrage.',
    meaning: 'Audits every pre-65 year’s TRUE final MAGI & Roth Conversions against the 2026 HHS 400% FPL cliff ($132,000 for family of 4) and lets you create/link an admin-owned Google Drive folder for HSA medical receipts.',
    rules: 'ACA Cliff Guard caps voluntary Roth conversions (shown in Roth Conv. & Roth Tax Map → ACA Room (<65)), while baseline income/draws still apply. Enter saved HSA receipts or enable the HELOC Bridge to preserve subsidies.',
    basis: 'calcAcaAnnualCost() & analyzeMedicareBridge() · simulation.js',
    demoKey: 'medicare',
  },
  'card-ltc': {
    title: 'Long-Term Care Recommender & 3-Yr Shock',
    category: 'Long-Term Care',
    tldr: 'Stress-tests a 3-year late-life nursing home stay using 2026 state-adjusted care costs and a 35% living-expense offset.',
    meaning: 'Compares Self-Insure + HSA/Home Equity, Hybrid Life+LTC, Traditional LTC, and Irrevocable Medicaid Trust.',
    rules: 'Toggle Simulate 3-Year Nursing Care Shock ON to see immediate portfolio & heir legacy impact.',
    basis: 'analyzeLtcOptions() · optimizers.js',
    demoKey: 'medicare',
  },
  'nav-action': {
    title: "This Year's Action Plan",
    category: 'Action & Scenarios',
    tldr: 'Dated to-do list for the current tax year: Roth conversion amount, RMD/QCD, gain harvesting, IRMAA/ACA headroom, quarterly estimated taxes and guardrail triggers.',
    meaning: 'Also checks your inputs against published limits, keeps a version history you can restore, explains what changed between versions, and prints a PDF report.',
    rules: 'Conversions, RMDs, QCDs and harvesting must settle by Dec 31; estimated taxes are due Apr 15, Jun 15, Sep 15 and Jan 15.',
    basis: 'buildActionPlan() · validatePlan() · attributeChanges() · insights.js',
    demoKey: 'action',
  },
  'nav-insights': {
    title: 'Insights: Sensitivity, Roth Optimizer & Survivor Risk',
    category: 'Optimizers',
    tldr: 'Tornado chart of the assumptions that move your outcome most, a Roth conversion optimizer that searches ~60 strategies, the widow(er) tax penalty and tax-law-change risk.',
    meaning: 'Use it to decide where you need safety margin and which conversion strategy is robust.',
    rules: 'All analyses re-run the full tax engine; the optimizer confirms its top 3 with Monte Carlo.',
    basis: 'buildSensitivityTornado() · optimizeRothConversions() · analyzeWidowPenalty() · insights.js',
    demoKey: 'insights',
  },
  'nav-assumptions': {
    title: 'Assumptions & Model Settings',
    category: 'Plan & Forecast',
    tldr: 'Choose the return model, longevity model, tax-law scenario, Social Security cut, ACA benchmark, early-access rules, pensions/annuities — and read exactly what is and is not modeled.',
    meaning: 'Every result depends on these settings. The Limitations panel lists data sources and simplifications.',
    rules: 'Median-path projections and tax-aware Monte Carlo are the defaults.',
    basis: 'renderAssumptionsView() · assumptionsView.js',
    demoKey: 'assumptions',
  },
  'card-model-settings': {
    title: 'Projection & Monte Carlo Model',
    category: 'Assumptions',
    tldr: 'Median path = typical compound growth; Average path overstates typical outcomes because of volatility drag. Monte Carlo re-runs the full tax engine on every trial.',
    meaning: 'Normal = correlated bell-curve returns; Fat-tail = more frequent crashes; Bootstrap = real US years 1928–2025 in 5-year blocks (re-centred on forward-looking averages).',
    rules: 'Success rate is shown with a 95% confidence interval (Wilson). Stochastic longevity samples death ages from a Gompertz curve where ~25% outlive the planned age.',
    basis: 'runMonteCarlo() · generateReturnPath() · monteCarlo.js',
    demoKey: 'assumptions',
  },
  'card-tax-rules': {
    title: 'Tax, Social Security & Healthcare Rules',
    category: 'Assumptions',
    tldr: 'Policy-risk levers: future tax rates, Social Security trust-fund cut, ACA benchmark premium, Roth contribution basis, early-access rules and 0% gain harvesting.',
    meaning: 'Rule of 55 lets you tap the 401(k) from the employer you left at 55+ without the 10% penalty; 72(t) SEPP payments are penalty-free if kept up for 5 years / until 59½.',
    rules: 'Gain harvesting is skipped while relying on ACA subsidies and stays under the IRMAA Tier-1 cliff from age 63.',
    basis: 'simulation.js · taxEngine.js',
    demoKey: 'assumptions',
  },
  'card-annuities': {
    title: 'Pensions, SPIAs & TIPS Ladders',
    category: 'Assumptions',
    tldr: 'Guaranteed lifetime (or fixed-term) income that keeps paying regardless of markets.',
    meaning: 'Enter the first-year payment in today\'s dollars, start age, COLA, survivor %, taxable share, and optional purchase price/source.',
    rules: 'Survivor % continues after the owner dies if the spouse is alive. Qualified (IRA-funded) annuities are 100% taxable.',
    basis: 'simulation.js § 4a',
    demoKey: 'assumptions',
  },
  'card-csv-import': {
    title: 'Brokerage CSV Import',
    category: 'Assumptions',
    tldr: 'Upload an account summary CSV; rows are classified into Pre-Tax, Roth, Brokerage, Cash and HSA by name/type.',
    meaning: 'Preview before applying. Processing happens entirely in your browser.',
    rules: 'Keywords: IRA/401k/403b/457/TSP → Pre-Tax; Roth → Roth; HSA → HSA; checking/savings/money market → Cash; everything else → Brokerage.',
    basis: 'parseAccountsCsv() · insights.js',
    demoKey: 'assumptions',
  },
  'card-limitations': {
    title: 'Assumptions & Limitations',
    category: 'Assumptions',
    tldr: 'Exactly which rules are modeled, which are simplified, and where the tax tables and return data come from.',
    meaning: 'Read this before relying on a result for an irreversible decision.',
    rules: 'Educational planning tool — not tax, legal or investment advice.',
    basis: 'getTablesMeta() · taxTables2026.js',
    demoKey: 'assumptions',
  },
  'card-action-plan': {
    title: 'To-do list for this year',
    category: 'Action Plan',
    tldr: 'Prioritized, dated actions computed from the first projection year.',
    meaning: 'Estimated-tax guidance covers income not handled by paycheck withholding (conversions, IRA withdrawals, dividends, gains).',
    rules: 'Safe harbor: 110% of last year\'s tax if AGI > $150k (100% otherwise). IRA withholding counts as paid evenly through the year.',
    basis: 'buildActionPlan() · insights.js',
    demoKey: 'action',
  },
  'card-validation': {
    title: 'Input checks',
    category: 'Action Plan',
    tldr: 'Flags contributions above IRS limits, impossible ages, allocations not summing to 100% and optimistic assumptions.',
    meaning: 'Errors can invalidate every downstream number — fix them first.',
    rules: 'Limits come from the current year\'s published tables (incl. age-50 and age-60–63 catch-ups).',
    basis: 'validatePlan() · insights.js',
    demoKey: 'action',
  },
  'card-versions': {
    title: 'Plan version history',
    category: 'Action Plan',
    tldr: 'Automatic snapshot before edits (at most every 12 hours) plus labeled manual saves; restore any version.',
    meaning: 'Versions are stored in this browser. Use JSON export for a permanent backup.',
    rules: 'Up to 30 versions per scenario are kept.',
    basis: 'versions.js',
    demoKey: 'action',
  },
  'card-attribution': {
    title: 'What changed my results?',
    category: 'Action Plan',
    tldr: 'Waterfall that applies each changed plan section one at a time and measures how much it moved the chosen metric.',
    meaning: 'Order matters slightly when changes interact; any leftover is shown as interaction.',
    rules: 'Uses the deterministic projection for speed and exact reproducibility.',
    basis: 'attributeChanges() · insights.js',
    demoKey: 'action',
  },
  'card-tornado': {
    title: 'Sensitivity tornado',
    category: 'Insights',
    tldr: 'Shows which single assumption change moves your result the most.',
    meaning: 'Returns ±1%, inflation ±0.75%, spending ±10%, retiring 2 years earlier/later, healthcare inflation ±1%, Social Security cut, longevity ±5 years and higher future tax rates.',
    rules: 'Inflation changes keep nominal returns fixed, so higher inflation lowers real returns.',
    basis: 'buildSensitivityTornado() · insights.js',
    demoKey: 'insights',
  },
  'card-roth-optimizer': {
    title: 'Roth conversion optimizer',
    category: 'Insights',
    tldr: 'Grid search over 6 conversion policies × start ages × end ages × tax-payment source with the full engine.',
    meaning: 'Pick an objective (heirs or lifetime taxes); click Apply to adopt a strategy.',
    rules: 'Top 3 are re-checked with Monte Carlo so you don\'t trade safety for legacy.',
    basis: 'optimizeRothConversions() · insights.js',
    demoKey: 'insights',
  },
  'card-widow-penalty': {
    title: "Widow(er)'s tax penalty",
    category: 'Insights',
    tldr: 'After a spouse dies the survivor files Single — roughly half the bracket widths and IRMAA thresholds on similar income.',
    meaning: 'Compares survivor marginal rates, IRMAA years and heirs under each conversion policy.',
    rules: 'Qualifying-surviving-spouse status (joint brackets) applies for 2 years only with a dependent child.',
    basis: 'analyzeWidowPenalty() · insights.js',
    demoKey: 'insights',
  },
  'card-tax-law': {
    title: 'Tax-law change risk',
    category: 'Insights',
    tldr: 'Re-runs each conversion policy assuming every bracket above 10% rises 3 points from 2030.',
    meaning: 'A small loss means the strategy is robust to future tax increases.',
    rules: 'Current law = OBBBA (P.L. 119-21) brackets made permanent.',
    basis: 'compareTaxLawScenarios() · insights.js',
    demoKey: 'insights',
  },
  'card-milestones': {
    title: 'Statutory Milestones & .ics Calendar',
    category: 'Alerts & Dates',
    tldr: 'Auto-calculates every IRS, Medicare, Social Security, and mortgage payoff date with 90-day and 30-day calendar alerts.',
    meaning: 'Filter by category or add custom reminders, then click Export (.ics) to import into Apple or Google Calendar.',
    rules: 'Includes Age 63 IRMAA lookback start, Age 64.5 HSA cutoff, Age 64+9m Medicare IEP, and Age 73/75 RMDs.',
    basis: 'buildIcsCalendar() · milestones.js',
    demoKey: 'alerts',
  },
  'card-nl-builder': {
    title: 'Natural-Language What-If Builder',
    category: 'Scenarios',
    tldr: 'Type plain-English multi-clause prompts to branch scenarios locally across 16 financial levers with instant preview.',
    meaning: 'Example: "Retire at 57, move to Florida, cut spending 10%, fill 22% IRMAA Roth, and simulate 3-year LTC shock."',
    rules: 'Runs 100% locally in your browser with zero external AI calls or data sharing.',
    basis: 'parseNaturalLanguageScenario() · nlScenarioParser.js',
    demoKey: 'scenarios',
  },
  'nav-accounts': {
    title: 'Account Management & Access Control',
    category: 'Security & RBAC',
    tldr: 'Owner-only console to invite Gmail users and assign Regular (Read-Only) or Admin (Full Edit) roles.',
    meaning: 'New users cannot log in unless their Gmail address is explicitly added here first.',
    rules: 'Enforced both in the UI and server-side in Firestore Security Rules; revoking a user signs them out immediately.',
    basis: 'renderAccountsView() · accountsView.js',
    demoKey: 'overview',
  },
  'card-accounts-list': {
    title: 'Authorized Gmail Allowlist',
    category: 'Security & RBAC',
    tldr: 'Live list of every Google account permitted to log into Meridian, with instant role switching and access revocation.',
    meaning: 'Switch any user between Regular User (Read-Only) and Admin User (Full Edit) or click Revoke to terminate access immediately.',
    rules: 'Only the primary owner can view, add, modify, or revoke authorized accounts.',
    basis: '/authorizedUsers/{email} · firestore.rules',
    demoKey: 'overview',
  },
  'card-accounts-add': {
    title: 'Add Authorized Gmail User',
    category: 'Security & RBAC',
    tldr: 'Add a family member, spouse, or advisor by Gmail address before they click "Login with Google".',
    meaning: 'Regular Users can inspect all tabs, Sankey charts, Hover Help, and Snapshot PDFs without changing numbers; Admins can edit plans and scenarios.',
    rules: 'Email matching requires verified Google accounts (email_verified == true).',
    basis: 'upsertAuthorizedUser() · state.js',
    demoKey: 'overview',
  },
  // Guided Setup Wizard (Stage 0) Beginner-Friendly Hover Help
  'wizard-guide': {
    title: 'How the 5-Step Setup Wizard Works',
    category: 'Guided Setup',
    tldr: 'Enter just the essentials across 5 short steps — secondary dashboards stay hidden until you finish so nothing feels overwhelming.',
    meaning: 'Step 5 summarizes your Retirement Phases and reveals Overview + My Plan first, then lets you unfold Optimize, Explore & Stress, and Action Center one stage at a time.',
    rules: 'Toggle 💡 Hover Help ON above to point at any field box for an explanation, or click any ? pill directly anytime.',
    basis: 'renderOnboardingView() · onboardingView.js',
    demoKey: 'plan_setup',
  },
  'wizard-household': {
    title: 'Dates of Birth & Target Retirement Age',
    category: 'Step 1 · Timeline',
    tldr: 'Your birth year automatically sets Medicare eligibility (65) and IRS Required Minimum Distribution age (73 or 75).',
    meaning: 'Your retirement age marks when work salary & 401(k) contributions stop and portfolio withdrawals or early-retirement health coverage begin.',
    rules: 'Born 1960+ → RMDs begin at Age 75 under SECURE 2.0 (born 1951–1959 → Age 73). Adding a spouse models staggered working dates too.',
    basis: 'SEC 2.0 & Household Timeline · defaults.js',
    demoKey: 'plan_setup',
  },
  'wizard-filing': {
    title: 'Tax Filing Status & Relocation States',
    category: 'Step 1 · Taxes',
    tldr: 'Married Filing Jointly gives roughly double the low tax bracket room of Single; moving to a 0%-tax state saves tax on later withdrawals & Roth conversions.',
    meaning: 'Current Tax State applies while working; Retirement Tax State applies starting at retirement (e.g. working in CA at 9.3% and retiring in FL/TX/NV at 0%).',
    rules: 'If one spouse passes away earlier in retirement, brackets tighten back to Single ("Widow’s Tax Trap").',
    basis: 'STATE_DATA & taxEngine.js',
    demoKey: 'plan_setup',
  },
  'wizard-dependents': {
    title: 'Dependents / Kids & ACA Sizing',
    category: 'Step 1 · Family',
    tldr: 'Adding children tracks annual support costs (like college years) and raises your pre-65 ACA healthcare subsidy threshold.',
    meaning: 'Under the ACA, a household of 4 qualifies for subsidies up to ~400% FPL (~$132k MAGI), much higher than a couple of 2 (~$86k).',
    rules: 'Meridian automatically counts dependents until their Support Until Age in yearly cash flows and ACA cliff checks.',
    basis: 'HHS FPL & household expenses · simulation.js',
    demoKey: 'medicare',
  },
  'wizard-pretax': {
    title: 'Pre-Tax 401(k) / Traditional IRA',
    category: 'Step 2 · Savings',
    tldr: 'Money contributed before income tax — you owe ordinary income tax later when withdrawing or converting, and must take RMDs starting at age 73/75.',
    meaning: 'Include Traditional 401(k), 403(b), Rollover IRA, and SEP/Traditional IRA balances combined.',
    rules: 'Early withdrawals before age 59½ usually carry a 10% penalty unless using Roth conversion ladders, Rule of 55, or 72(t).',
    basis: 'IRS Pre-Tax Bucket · simulation.js',
    demoKey: 'plan_setup',
  },
  'wizard-roth': {
    title: 'Roth IRA / Roth 401(k) (Tax-Free)',
    category: 'Step 2 · Savings',
    tldr: 'Money that grows and comes out 100% tax-free in retirement, has zero lifetime RMDs, and passes tax-free to heirs.',
    meaning: 'Roth withdrawals also do NOT raise your taxable income or trigger higher Medicare IRMAA surcharges.',
    rules: 'In Meridian’s drawdown order, Roth is usually preserved longest for tax-free growth unless needed to avoid bracket spikes.',
    basis: 'Tax-Free Roth Bucket · simulation.js',
    demoKey: 'roth',
  },
  'wizard-brokerage': {
    title: 'Taxable Brokerage & Cost Basis %',
    category: 'Step 2 · Savings',
    tldr: 'Regular investment account with no age restrictions. Cost Basis % is the share you already paid from after-tax paychecks (withdrawn tax-free!).',
    meaning: 'Example: If you have $100,000 in brokerage with 60% Cost Basis ($60k original deposits + $40k gains), only the 40% gain portion triggers Capital Gains tax when sold.',
    rules: 'Long-term capital gains enjoy lower federal rates (0% / 15% / 20%) and zero 10% early-retirement penalty before age 59½.',
    basis: 'Taxable Brokerage & LTCG · taxEngine.js',
    demoKey: 'plan_setup',
  },
  'wizard-cash-hsa': {
    title: 'Cash Reserves & HSA (Health Savings)',
    category: 'Step 2 · Savings',
    tldr: 'Cash / HYSA / T-Bills fund immediate spending or downturn protection; HSA is triple-tax-free for medical expenses.',
    meaning: 'An HSA goes in tax-deductible, grows tax-free, and comes out tax-free for healthcare (and like a Traditional IRA after age 65 for non-medical spending).',
    rules: 'Keep saved medical receipts ("HSA Shoebox") to reimburse yourself tax- & MAGI-free anytime before age 65.',
    basis: 'Cash Buffer & HSA Modeling · simulation.js',
    demoKey: 'medicare',
  },
  'wizard-csv': {
    title: 'Security-First Holdings Import (Google Sheets / Excel → Auto-Apply)',
    category: 'Step 2 · Security',
    tldr: 'Step 1: Make a private Google Sheet copy or download Excel. Step 2: Press Ctrl+A → Ctrl+C and paste directly (applies automatically with zero file downloads), or upload .xlsx / .csv.',
    meaning: 'Zero brokerage logins, zero Plaid connections, and zero external password sharing — your Google Sheet stays private, and parsing runs strictly in your browser.',
    rules: 'Handles currency commas ($280,000), Row-1 title banners, and .xlsx workbooks automatically, then infers return, volatility, and tax-location tips.',
    basis: 'parseHoldingsCsv() & parseHoldingsXlsxBuffer() · holdingsTemplate.js',
    demoKey: 'plan_setup',
  },
  'wizard-salary-growth': {
    title: 'Current Salary & Expected Wage Growth %',
    category: 'Step 3 · Income',
    tldr: 'While you are still working, salary funds living costs, 401(k) contributions, and grows yearly by your Wage Growth %.',
    meaning: 'Pre-retirement payroll taxes (FICA: Social Security & Medicare) are deducted automatically only during years before your Target Retire Age.',
    rules: 'Matching inflation (2.5%–3.5%) models steady real income; setting 0% models flat nominal pay.',
    basis: 'Working Years Income · simulation.js',
    demoKey: 'plan_setup',
  },
  'wizard-ss': {
    title: 'Social Security at Age 67 & Early-Retiree Tip',
    category: 'Step 3 · Income',
    tldr: 'Enter your monthly Full Retirement Age (67) estimate — Meridian scales it if you claim early (62) or delay (70) and applies annual CPI COLA.',
    meaning: 'Caution for early retirees: ssa.gov’s default figure assumes you keep working until 67. Expand the guide below to set Future Salary to $0 on ssa.gov or estimate via the 35-Year AIME bend-point calculator.',
    rules: 'Claiming at 62 cuts benefits ~30%; delaying to 70 adds +24% permanently (+8%/yr) plus inflation compounding.',
    basis: 'estimateEarlyRetirementPia() · socialSecurity.js',
    demoKey: 'withdrawals',
  },
  'wizard-pension': {
    title: 'Employer / State Defined-Benefit Pension',
    category: 'Step 3 · Income',
    tldr: 'Guaranteed lifetime annual pension checks separate from 401(k) savings or temporary consulting.',
    meaning: 'Lifetime pensions lower how much your portfolio must withdraw every year and count directly toward the Reverse Glide Path safety floor.',
    rules: 'Leave at $0 if neither spouse has a pension; you can add multiple pensions anytime inside My Plan → Income.',
    basis: 'Annuity & Pension Floor · simulation.js',
    demoKey: 'plan_setup',
  },
  'wizard-spending': {
    title: 'Annual Spending & Essential Share %',
    category: 'Step 4 · Spending',
    tldr: 'Enter what you spend on day-to-day living (excluding income taxes & Medicare/ACA, which Meridian calculates accurately on top).',
    meaning: 'Splitting Essential bills (housing, utilities, groceries) vs. Discretionary (travel, hobbies) lets Risk-Based Guardrails trim flexible travel first if markets drop.',
    rules: 'Most retirees fall around 60%–75% Essential; adjust exact line-item categories later inside My Plan → Expenses.',
    basis: 'Spending Buckets & Smile · defaults.js',
    demoKey: 'plan_setup',
  },
  'wizard-prop-tax': {
    title: 'General CPI, Healthcare & Property Tax Inflation',
    category: 'Step 4 · Inflation',
    tldr: 'Medical costs historically rise faster than general CPI (~5.2%), while property taxes in states like California (Prop-13) cap around ~2%/yr.',
    meaning: 'Leave Property Tax Inflation blank to inflate property tax at general CPI, or enter 2.0% to model CA Prop-13 protection accurately.',
    rules: 'All results on Overview can be toggled between Today’s $ (purchasing power) and Future $ (actual future nominal dollars).',
    basis: 'propTaxInflBase · simulation.js',
    demoKey: 'plan_setup',
  },
  'wizard-roth-source': {
    title: 'Pay Conversion Tax From: Brokerage vs 401(k)/IRA',
    category: 'Step 5 · Strategy',
    tldr: 'Choose whether April taxes on Roth conversions come out of Taxable Brokerage/Cash OR are withheld directly from your Pre-Tax 401(k)/IRA.',
    meaning: 'Paying from Brokerage leaves every converted dollar inside tax-free Roth. Withholding from 401(k)/IRA avoids sitting in idle low-yield cash and shrinks your pre-tax balance & future RMDs even faster (penalty-free at age 59½+).',
    rules: 'Under age 59½ without a 72(t)/55 exception, taxes withheld from IRA count as an early distribution; test both options in Optimize → Roth.',
    basis: 'rothTaxSource · simulation.js',
    demoKey: 'roth',
  },
  'wizard-target75': {
    title: 'Target Pre-Tax 401(k)/IRA @ Age 75',
    category: 'Step 5 · Strategy',
    tldr: 'Default $200,000 target keeps age-75 Required Minimum Distributions modest (~$8k/yr) so RMDs don’t spike tax brackets or Medicare IRMAA.',
    meaning: 'Think of this as your "3-Pronged 401(k) Attack": drawing living expenses + putting slow-growth/income assets in 401(k) + Roth conversions to shrink pre-tax balances before RMD age.',
    rules: 'Set lower ($0–$150k) to eliminate Widow’s Tax Trap risk completely, or higher if planning Qualified Charitable Distributions (QCDs).',
    basis: 'targetPreTaxAt75 · retirementPhases.js',
    demoKey: 'roth',
  },
  'wizard-guardrails-glide': {
    title: 'Guardrails, ACA 400% Cliff & Reverse Glide Path',
    category: 'Step 5 · Protection',
    tldr: 'Three smart protections: dynamic spending Guardrails, capping income to keep pre-65 ACA healthcare subsidies, and Reverse Glide Path.',
    meaning: 'Reverse Glide Path shifts your stock allocation UP once guaranteed income (Social Security + Pensions) safely covers most of your living expenses.',
    rules: 'You can inspect exact dollar guardrail thresholds, ACA cliff tables, and Reverse Glide schedules inside Optimize after Step 5.',
    basis: 'riskGuardrails & getPortfolioMixForAge · simulation.js',
    demoKey: 'withdrawals',
  },
  ...TERM_GLOSSARY,
};

// Contextual fallback when hovering over ANY form field, checkbox, table header, slider, or card in Hover Help Mode
function buildContextualFallback(el, store) {
  const view = store.activeView || 'overview';
  const planTab = store.activePlanTab || 'household';
  const demo = getDemoVideoForView(view, planTab);

  // 0. Check table header / badge directly against financial term glossary
  if (el.matches('th, .badge')) {
    const rawTxt = el.textContent?.trim() || '';
    const gTerm = matchGlossaryTerm(rawTxt, el.id || '');
    if (gTerm) return gTerm;
    return null;
  }

  // 0b. Checkbox rows (.check-row)
  const checkRow = el.closest('.check-row');
  if (checkRow && !checkRow.closest('.field')) {
    const rawTxt = checkRow.textContent?.trim() || '';
    const idHint = checkRow.querySelector('input')?.id || '';
    const gTerm = matchGlossaryTerm(rawTxt, idHint);
    if (gTerm) return gTerm;
  }

  // 1. Form field (.field)
  const field = el.closest('.field');
  if (field) {
    const label = field.querySelector('label')?.textContent?.trim() || 'Plan Input';
    const hint = field.querySelector('.field-hint')?.textContent?.trim() || '';
    const idHint = field.querySelector('input, select')?.id || field.querySelector('[data-bind-num],[data-path]')?.getAttribute('data-bind-num') || '';
    const gTerm = matchGlossaryTerm(`${label} ${hint}`, idHint);
    if (gTerm) return gTerm;
    const cardTitle = field.closest('.card')?.querySelector('.card-title')?.textContent?.trim() || 'Your Plan';
    return {
      title: label,
      category: cardTitle.slice(0, 26),
      tldr: hint || `Controls "${label}" inside ${cardTitle} and updates all live projections immediately.`,
      meaning: `Edits to "${label}" flow into the unified annual cash-flow, tax, RMD, and 500-trial Monte Carlo engine and auto-save privately.`,
      rules: 'All changes recalculate immediately in Today’s $ and Future $ without reloading the page.',
      basis: `${cardTitle} · planView.js`,
      demoUrl: demo.url,
    };
  }

  // 2. Slider group (.slider-group)
  const slider = el.closest('.slider-group');
  if (slider) {
    const label = slider.querySelector('.slider-header span')?.textContent?.trim() || 'Interactive Lever';
    const gTerm = matchGlossaryTerm(label, slider.querySelector('input')?.id || '');
    if (gTerm) return gTerm;
    const val = slider.querySelector('.slider-header strong')?.textContent?.trim() || '';
    return {
      title: `${label}${val ? ` (${val})` : ''}`,
      category: 'Live Control',
      tldr: `Drag to test how "${label}" reshapes your retirement readiness, taxes, and cash flows in real time.`,
      meaning: 'Immediately updates your active scenario and recalculates charts and KPIs.',
      rules: 'Use Scenarios to create a comparison branch before making permanent strategy shifts.',
      basis: 'Interactive Slider · state.js',
      demoUrl: demo.url,
    };
  }

  // 3. Any card (.card) or strategy-card
  const card = el.closest('.strategy-card, .card');
  if (card) {
    const title = card.querySelector('.card-title, h4, h3')?.textContent?.trim() || 'Workspace Panel';
    const sub = card.querySelector('.card-subtitle, .muted-sm')?.textContent?.trim() || '';
    const gTerm = matchGlossaryTerm(`${title} ${sub}`, card.id || '');
    if (gTerm) return gTerm;
    return {
      title,
      category: view.toUpperCase(),
      tldr: sub || `Interactive analysis panel inside ${view}.`,
      meaning: 'Driven by your live inputs across household, income, expenses, investment buckets, and real estate.',
      rules: 'Toggle Today’s $ vs. Future $ in the top bar to view figures in real or nominal dollars.',
      basis: `Meridian Engine · ${view}View.js`,
      demoUrl: demo.url,
    };
  }

  return null;
}

export function initHoverHelp(store) {
  const card = document.getElementById('hover-help-card');
  if (!card) return;
  let hideTimer = null;
  let activeHoverEl = null;
  let pinnedByClick = false;

  const clearHighlight = () => {
    if (activeHoverEl) {
      activeHoverEl.classList.remove('hh-hovered');
      activeHoverEl = null;
    }
  };

  const closeCard = () => {
    clearTimeout(hideTimer);
    pinnedByClick = false;
    card.dataset.termPinned = '';
    card.hidden = true;
    clearHighlight();
  };

  const renderTooltip = (targetEl, entry) => {
    clearTimeout(hideTimer);
    if (activeHoverEl && activeHoverEl !== targetEl) {
      activeHoverEl.classList.remove('hh-hovered');
    }
    activeHoverEl = targetEl;
    activeHoverEl.classList.add('hh-hovered');

    const ctx = { plan: store.activePlan, mc: store.getCachedMc(), dollarMode: store.dollarMode };
    const st = entry.status ? entry.status(ctx) : null;
    const bk = entry.breakdown ? entry.breakdown(ctx) : null;
    const basisText = typeof entry.basis === 'function' ? entry.basis(ctx) : entry.basis;
    const demoUrl =
      entry.demoUrl ||
      (entry.demoKey && DEMO_VIDEOS[entry.demoKey]?.url) ||
      getDemoVideoForView(store.activeView, store.activePlanTab).url;

    const bkHtml = bk
      ? `<div class="hh-breakdown">
          <div class="hh-bk-header">
            <span>Your Plan Numbers</span>
            ${bk.tag ? `<span>${esc(bk.tag)}</span>` : ''}
          </div>
          ${(bk.rows || [])
            .map(
              (r) =>
                `<div class="hh-bk-row${r.cls ? ` ${r.cls}` : ''}"><span>${esc(r.label)}</span><strong>${esc(r.value)}</strong></div>`
            )
            .join('')}
          ${
            bk.notes && bk.notes.length
              ? `<div class="hh-bk-notes">${bk.notes
                  .map((n) => `<div class="${n.ok ? 'hh-bk-note-ok' : ''}">${esc(n.text)}</div>`)
                  .join('')}</div>`
              : ''
          }
        </div>`
      : '';

    card.innerHTML = `
      <div class="hh-header">
        <span class="hh-title"><span>💡</span><span>${esc(entry.title)}</span></span>
        <div class="help-header-right">
          <span class="hh-cat">${esc(entry.category || 'Explainability')}</span>
          <button type="button" class="help-close-btn" aria-label="Close">✕</button>
        </div>
      </div>
      <div class="hh-tldr-box">
        <span class="hh-tldr-tag">⚡ TL;DR</span>${esc(entry.tldr)}
      </div>
      ${
        st
          ? `<div class="hh-status-row">
              <span class="hh-status ${st.level}">${esc(st.label)}</span>
              <span>${esc(st.why)}</span>
            </div>`
          : ''
      }
      ${bkHtml}
      <div class="hh-layer">
        <div class="hh-layer-label">What It Means</div>
        <div>${esc(entry.meaning)}</div>
      </div>
      <div class="hh-layer">
        <div class="hh-layer-label">Rules &amp; Benchmarks</div>
        <div>${esc(entry.rules)}</div>
      </div>
      <div class="hh-layer">
        <div class="hh-layer-label">Model Basis</div>
        <span class="hh-basis-code">${esc(basisText)}</span>
      </div>
      <a class="hh-demo-btn" href="${esc(demoUrl)}" target="_blank" rel="noopener noreferrer">
        ▶ Watch Narrated Demo ↗
      </a>
    `;

    card.querySelector('.help-close-btn')?.addEventListener('click', closeCard);

    card.style.maxHeight = '';
    card.dataset.termPinned = pinnedByClick && targetEl?.hasAttribute?.('data-term-help') ? 'true' : '';
    card.hidden = false;

    if (window.innerWidth <= 780) {
      card.classList.add('mobile-docked');
      card.style.left = '';
      card.style.top = '';
      return;
    }
    card.classList.remove('mobile-docked');

    const rect = targetEl.getBoundingClientRect();
    const cardW = 440;
    let left = rect.left + Math.min(40, rect.width * 0.2);
    if (left + cardW > window.innerWidth - 14) left = window.innerWidth - cardW - 14;
    if (left < 14) left = 14;

    const naturalH = card.offsetHeight || 340;
    const spaceBelow = window.innerHeight - rect.bottom - 24;
    const spaceAbove = rect.top - 24;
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

  const inspectEl = (target) => {
    const termBtn = target.closest('[data-term-help]');
    if (termBtn) {
      const key = termBtn.getAttribute('data-term-help');
      const entry = HELP_CATALOG[key];
      if (entry) {
        renderTooltip(termBtn, entry);
        return true;
      }
    }
    const explicit = target.closest('[data-help]');
    if (explicit) {
      const key = explicit.getAttribute('data-help');
      const entry = HELP_CATALOG[key];
      if (entry) {
        renderTooltip(explicit, entry);
        return true;
      }
    }
    const fallbackTarget = target.closest('.field, .check-row, th, .badge, .slider-group, .strategy-card, .card');
    if (fallbackTarget) {
      const fb = buildContextualFallback(fallbackTarget, store);
      if (fb) {
        renderTooltip(fallbackTarget, fb);
        return true;
      }
    }
    return false;
  };

  const scheduleHide = () => {
    if (pinnedByClick) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      card.hidden = true;
      clearHighlight();
    }, 220);
  };

  document.addEventListener('mouseover', (e) => {
    if (window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches) return;
    if (card.contains(e.target)) return;
    const termBtn = e.target.closest('[data-term-help]');
    if (termBtn) {
      const entry = HELP_CATALOG[termBtn.getAttribute('data-term-help')];
      if (entry) {
        pinnedByClick = false;
        renderTooltip(termBtn, entry);
      }
      return;
    }
    if (!store.hoverHelp) return;
    inspectEl(e.target);
  });

  // Always-on click/tap for inline ⓘ financial term badges + Tap-to-inspect on iPhone in Hover Help mode
  document.addEventListener('click', (e) => {
    const termBtn = e.target.closest('[data-term-help]');
    if (termBtn) {
      e.preventDefault();
      e.stopPropagation();
      const entry = HELP_CATALOG[termBtn.getAttribute('data-term-help')];
      if (entry) {
        if (!card.hidden && activeHoverEl === termBtn && pinnedByClick) {
          closeCard();
        } else {
          pinnedByClick = true;
          renderTooltip(termBtn, entry);
        }
      }
      return;
    }
    if (card.contains(e.target)) return;
    if (pinnedByClick && !card.hidden) {
      closeCard();
      return;
    }
    if (!store.hoverHelp) return;
    const isTouchCtx = window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches;
    if (!isTouchCtx) return;
    if (e.target.closest('.topbar, .mobile-tabbar, .sidebar, .tabs, .watch-demo-btn, a[href], #hover-help-banner')) return;
    const root = document.getElementById('view-root');
    if (!root || !root.contains(e.target)) return;
    if (inspectEl(e.target)) {
      e.preventDefault();
    } else {
      closeCard();
    }
  });

  document.addEventListener('mouseout', (e) => {
    if (window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches) return;
    const next = e.relatedTarget;
    if (next && card.contains(next)) return;
    if (activeHoverEl && next && activeHoverEl.contains(next)) return;
    if (!store.hoverHelp && !activeHoverEl?.hasAttribute?.('data-term-help')) return;
    scheduleHide();
  });

  card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  card.addEventListener('mouseleave', () => {
    if (window.innerWidth <= 780 || window.matchMedia?.('(hover: none)')?.matches) return;
    scheduleHide();
  });

  // '?' keyboard shortcut to toggle Hover Help mode; Escape closes pinned glossary card
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !card.hidden) {
      closeCard();
      return;
    }
    if (e.key === '?' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      store.toggleHoverHelp();
    }
  });
}
