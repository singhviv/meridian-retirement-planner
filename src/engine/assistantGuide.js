import { parseNaturalLanguageScenario } from './nlScenarioParser.js';
import { ROTH_POLICIES, SPENDING_POLICIES, DRAWDOWN_ORDERS } from './optimizers.js';
import { GOAL_DEMO_LIST } from '../data/demoVideos.js';
import { STATE_DATA } from '../data/stateData.js';
import { resolveWithdrawalConfig } from '../data/defaults.js';
import { getAvailableTaxYears } from '../data/taxTables2026.js';
import { TERM_GLOSSARY } from '../ui/termGlossary.js';

export const ASSISTANT_QUICK_CHIPS = [
  { label: 'Tax-free heir legacy', query: 'How do I maximize tax-free inheritance for heirs?' },
  { label: 'ACA 400% FPL cliff', query: 'Avoid the ACA 400% FPL subsidy cliff' },
  { label: 'Risk-Based Guardrails', query: 'Set up Risk-Based Guardrails spending' },
  { label: 'How MC is calculated', query: 'How is Monte Carlo readiness calculated?' },
  { label: 'Retire 58 & move to FL', query: 'Retire at 58 and move to Florida' },
  { label: 'Import broker CSV', query: 'Import brokerage accounts from Fidelity or Schwab CSV' },
];

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'do', 'does', 'did',
  'i', 'my', 'me', 'we', 'our', 'you', 'your', 'to', 'of', 'in', 'on', 'for',
  'at', 'by', 'with', 'from', 'as', 'and', 'or', 'can', 'could', 'should',
  'would', 'how', 'what', 'where', 'when', 'why', 'which', 'today', 'want',
  'need', 'help', 'show', 'tell', 'find', 'go', 'get', 'see', 'this', 'that',
  'it', 'about', 'make', 'do', 'use', 'using', 'into', 'app', 'page',
]);

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9%$+\s.-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !STOP_WORDS.has(t));
}

function buildCuratedEntries(plan, mc) {
  const wdCfg = plan ? resolveWithdrawalConfig(plan) : { spendingPolicy: 'fixed_real', drawdownOrder: 'standard' };
  const rothName = ROTH_POLICIES.find((p) => p.id === plan?.strategy?.rothPolicy)?.name || plan?.strategy?.rothPolicy || 'Current Policy';
  const spendName = SPENDING_POLICIES.find((s) => s.id === wdCfg.spendingPolicy)?.name || wdCfg.spendingPolicy;
  const orderName = DRAWDOWN_ORDERS.find((w) => w.id === wdCfg.drawdownOrder)?.name || wdCfg.drawdownOrder;
  const curState = plan?.household?.state ? (STATE_DATA[plan.household.state]?.name || plan.household.state) : 'Current State';
  const retState = plan?.household?.retirementState ? (STATE_DATA[plan.household.retirementState]?.name || plan.household.retirementState) : 'Retirement State';

  const entries = [
    // --- Workflow & Setup Guides ---
    {
      id: 'wf-enter-numbers',
      kind: 'workflow',
      icon: '✎',
      badge: 'Setup Guide',
      title: 'Enter or Update Your Household, Income & Portfolio Numbers',
      summary: 'Update birth years, retirement ages, state, W-2 salaries, spending buckets, investment balances, real estate, or model assumptions across My Plan (or run the 3-Min Quick Setup Wizard).',
      view: 'plan',
      planTab: 'household',
      highlightSelector: '.tab-bar',
      demoKey: 'plan',
      contextNote: `Current domicile: ${curState} → Retirement: ${retState}`,
      steps: [
        'Open My Plan from the left sidebar (or click ⚡ Quick Setup on Overview to configure core numbers in 4 quick steps).',
        'Use Tabs 1–6: Household & Location, Income & SS, Expenses & Aging, Accounts & Mix, Home & Rentals, and Model & Tax Rules.',
        'All changes auto-save and immediately recalculate Overview and Cash Flow.',
      ],
      phrases: ['enter my numbers', 'edit plan', 'update income', 'update balances', 'change retirement age', 'add rental', 'update spending', 'household info', 'quick setup', 'wizard'],
      keywords: ['plan', 'inputs', 'numbers', 'household', 'dob', 'age', 'salary', 'income', 'expenses', 'spending', 'accounts', '401k', 'ira', 'brokerage', 'hsa', '529', 'real estate', 'mortgage', 'rental', 'downsize', 'edit', 'wizard'],
    },
    {
      id: 'wf-getting-started',
      kind: 'workflow',
      icon: '🗺️',
      badge: 'Start Here',
      title: 'Where to Begin, Quick Wizard & Layout Switch',
      summary: 'Use the 3-Minute Quick Setup Wizard, test ideas safely with What-If Drafts on Overview, or switch between Streamlined 5-Pillar UI and Classic 13-Tab UI anytime under Help ▾.',
      view: 'overview',
      highlightSelector: '[data-help="card-getting-started"]',
      demoKey: 'plan',
      steps: [
        'Click ⚡ Quick Setup (or My Plan) to enter Ages, State, Income/SS, Spending, Accounts, and Home.',
        'Adjust sliders in Quick What-If Sandbox on Overview to preview a safe Draft curve (dashed Baseline vs. solid Draft) before applying.',
        'Explore Optimize, Explore & Stress, and Action Center—or press ⌘K anytime or click Help ▾ → Revert to Classic 13-Tab UI.',
      ],
      phrases: ['where to start', 'where do i start', 'how to start', 'new user', 'first time', 'what inputs', 'how does this work', 'getting started', 'flowchart', 'classic ui', 'revert ui', 'simple advanced'],
      keywords: ['start', 'begin', 'first', 'new', 'onboarding', 'inputs', 'steps', 'flowchart', 'flow', 'guide', 'overview', 'classic', 'revert', 'streamlined', 'draft'],
    },
    {
      id: 'wf-csv-import',
      kind: 'workflow',
      icon: '📥',
      badge: 'Portfolio Import',
      title: 'Import Holdings & Balances via Brokerage CSV',
      summary: 'Upload exported CSV files from Fidelity, Schwab, Vanguard, Empower, or Monarch directly into your Accounts without linking bank credentials.',
      view: 'assumptions',
      highlightSelector: '[data-help="card-csv-import"]',
      demoKey: 'assumptions',
      steps: [
        'Open My Plan → Tab 6 (Model & Tax Rules) (or Assumptions & Model in Classic UI) and scroll to Import Balances from a Brokerage CSV.',
        'Export a Positions CSV from Fidelity, Schwab, Vanguard, Empower, or Monarch and choose it with the file picker.',
        'Review the auto-classified Pre-Tax, Roth, Brokerage, Cash, and HSA totals before applying them to your plan.',
      ],
      phrases: ['import csv', 'upload csv', 'fidelity csv', 'schwab csv', 'vanguard csv', 'import accounts', 'import portfolio'],
      keywords: ['csv', 'import', 'upload', 'fidelity', 'schwab', 'vanguard', 'empower', 'monarch', 'holdings', 'balances', 'positions', 'brokerage'],
    },
    {
      id: 'wf-roth-conversions',
      kind: 'workflow',
      icon: '◆',
      badge: 'Tax Optimization',
      title: 'Explore Multi-Year Roth Conversions & Cash Funding',
      summary: `Test 7 Roth bracket-fill / Medicare-safe policies (currently "${rothName}"), audit annual tax headroom, and plan outside cash to pay conversion taxes.`,
      view: 'roth',
      highlightSelector: '[data-help="card-roth-table"]',
      demoKey: 'roth',
      calcKey: 'card-roth-table',
      contextNote: `Active Roth Policy: ${rothName}`,
      steps: [
        'Open Optimize → Roth Conversions (toggle Simple / Advanced top-right to expand all 7 conversion policies at once).',
        'Inspect the Funding Roth Conversions Cash Waterfall to verify outside Brokerage/Cash covers peak conversion tax bills without IRA tax withholding penalties.',
        'Open the Year-by-Year Headroom drawer to confirm Pre-65 ACA cliffs and Age 63+ Medicare surcharge cliffs stay green.',
      ],
      phrases: ['roth conversion', 'convert to roth', 'bracket fill', 'tax map', 'fund roth tax', 'roth headroom'],
      keywords: ['roth', 'conversion', 'conversions', 'bracket', 'headroom', 'torpedo', 'funding', 'waterfall', 'drip', 'specific-id', 'tax'],
    },
    {
      id: 'wf-roth-optimizer',
      kind: 'workflow',
      icon: '✦',
      badge: 'Automated Search',
      title: 'Run the 61-Strategy Roth Optimizer, Sensitivity Tornado & Widow Analysis',
      summary: 'Search 61 policy × conversion-age × tax-funding combinations automatically, rank biggest sensitivity drivers, and test 2030 tax hikes / widow traps.',
      view: 'insights',
      highlightSelector: '[data-help="card-roth-optimizer"]',
      demoKey: 'insights',
      calcKey: 'card-roth-optimizer',
      steps: [
        'Open Optimize → Sensitivity & Auto-Opt to inspect the Sensitivity Tornado ranking which assumptions move your ending wealth most.',
        'Click "Run optimizer" inside Roth Conversion Grid Search to evaluate 61 combinations ranked by Heir After-Tax Legacy and apply any winner in 1 click.',
        'Scroll down to check the Widow\'s Tax Trap table (single-filer shock after first death) and Tax-Law Hike robustness (+3% rate hike).',
      ],
      phrases: ['run optimizer', 'best roth strategy', 'sensitivity tornado', 'widow tax trap', 'widow penalty', '2030 sunset', 'tax hike'],
      keywords: ['optimizer', 'optimize', 'tornado', 'sensitivity', 'widow', 'widower', 'survivor', 'sunset', '2030', '61', 'insights', 'grid'],
    },
    {
      id: 'wf-withdrawals-rbg',
      kind: 'workflow',
      icon: '◩',
      badge: 'Withdrawal Architecture',
      title: 'Configure Risk-Based Guardrails, Drawdown Order & 3-Bucket Shield',
      summary: `Manage Spending Guardrails ("${spendName}"), Where to Draw First ("${orderName}"), and 3-Bucket Shield + 5-Yr Bond Tent.`,
      view: 'withdrawals',
      highlightSelector: '[data-help="card-risk-guardrails"]',
      demoKey: 'withdrawals',
      calcKey: 'card-risk-guardrails',
      contextNote: `Layer 1: ${spendName} · Layer 2: ${orderName}`,
      steps: [
        'Open Optimize → Withdrawals & SS and use Sub-tab 1 (Spending & Guardrails) to choose Risk-Based Guardrails for live raise/trim portfolio triggers.',
        'Switch to Sub-tab 2 (Where to Draw First) for account tax sequencing, 3-Bucket Cash Shield, and 5-Year Bond Tent.',
        'Or toggle Advanced top-right to view all withdrawal, Asset Location, and Social Security cards together.',
      ],
      phrases: ['risk based guardrails', 'risk-based guardrails', 'guyton klinger', 'guyton-klinger', '3 bucket', 'three bucket', 'bond tent', 'asset location', 'drawdown order', '0% ltcg', 'gain harvesting'],
      keywords: ['guardrails', 'rbg', 'guyton', 'klinger', 'bucket', 'tent', 'withdrawal', 'withdrawals', 'drawdown', 'spending', 'comfort', 'gauge', 'asset', 'location', 'ltcg', 'harvesting'],
    },
    {
      id: 'wf-ss-heatmap',
      kind: 'workflow',
      icon: '🏛',
      badge: 'Social Security',
      title: 'Optimize Couple Social Security Claiming Ages (9×9 Heatmap)',
      summary: 'Evaluate every claiming-age pair from 62 to 70 for lifetime payout, break-even age, and maximum 100% survivor income protection.',
      view: 'withdrawals',
      highlightSelector: '[data-help="card-ss-heatmap"]',
      demoKey: 'goal_social_security',
      calcKey: 'card-ss-heatmap',
      steps: [
        'Open Optimize → Withdrawals & SS and select Sub-tab 3 (Mix & Social Security).',
        'Compare cells across ages 62–70 (highlighted green cell shows peak joint lifetime real payout) and hover/tap any cell for monthly survivor protection.',
        'Click any cell (or Apply Optimal SS Ages) to update claiming ages and immediately re-run Plan Success.',
      ],
      phrases: ['social security', 'when to claim ss', 'claim age 70', 'spousal benefit', 'survivor benefit', 'ss heatmap'],
      keywords: ['social', 'security', 'ss', 'claiming', 'claim', 'heatmap', '62', '67', '70', 'survivor', 'pia', 'fra', 'spousal'],
    },
    {
      id: 'wf-aca-irmaa-medicare',
      kind: 'workflow',
      icon: '✚',
      badge: 'Healthcare & Cliffs',
      title: 'Manage Pre-65 ACA 400% FPL Subsidies, Medicare IRMAA & LTC Shocks',
      summary: 'Audit Pre-65 true ACA MAGI against the 400% FPL cliff ($132k family of 4 / $86.5k couple), check 2-yr Medicare surcharges from Age 63+, and stress-test late-life LTC.',
      view: 'medicare',
      highlightSelector: '[data-help="card-medicare-bridge"]',
      demoKey: 'medicare',
      calcKey: 'card-medicare-bridge',
      steps: [
        'Open Optimize → Healthcare & LTC to choose your Pre-65 Healthcare Bridge (ACA Bronze HDHP + HSA, ACA Silver, COBRA, or Employer Retiree).',
        'Review the Pre-65 ACA 400% FPL Cliff Audit table and enable Protect Pre-65 Health Subsidies if needed.',
        'Scroll down to configure late-life Long-Term Care shock stress tests (duration, annual cost, LTC insurance offsets).',
      ],
      phrases: ['aca cliff', '400% fpl', 'aca subsidy', 'obamacare', 'medicare irmaa', 'long term care', 'ltc shock', 'irmaa surcharge'],
      keywords: ['aca', 'fpl', '400%', 'subsidy', 'cliff', 'healthcare', 'medicare', 'irmaa', 'cobra', 'hdhp', 'ltc', 'care', 'nursing', 'part b'],
    },
    {
      id: 'wf-cashflow-penalties',
      kind: 'workflow',
      icon: '⇄',
      badge: 'Annual Ledger',
      title: 'Inspect Year-by-Year Income, Taxes, Penalties & Cash Flow Sankey',
      summary: 'Trace every dollar across working, gap, RMD, and legacy years including federal brackets, CA/state progressive tax, 10% <59½ penalties, RMDs, and Sankey flows.',
      view: 'cashflow',
      highlightSelector: '[data-help="card-sankey"]',
      demoKey: 'cashflow',
      calcKey: 'card-sankey',
      steps: [
        'Open Explore & Stress → Cash Flow & Taxes to view the interactive Cash Flow Sankey diagram for any projected year (use the age slider).',
        'Scroll to the Annual Stacked Income & Withdrawal chart to inspect how salaries, SS, pensions, RMDs, and withdrawals cover living expenses + taxes.',
        'Expand the full year-by-year tax ledger table to verify exact AGI, IRMAA MAGI, ACA MAGI, early-withdrawal penalties, and state tax.',
      ],
      phrases: ['cash flow', 'year by year taxes', 'sankey diagram', 'state tax rate', 'california tax', 'early withdrawal penalty', 'rule of 55', '72t sepp'],
      keywords: ['cashflow', 'cash', 'flow', 'sankey', 'ledger', 'taxes', 'state', 'california', 'ca', 'penalty', '59', '55', 'sepp', '72t', 'rmd', 'niit', 'dividends', 'magi'],
    },
    {
      id: 'wf-assumptions-annuities',
      kind: 'workflow',
      icon: '⚙',
      badge: 'Model & Rules',
      title: 'Adjust Return Models, Tax Years, Annuities / TIPS Ladders & Stress Rules',
      summary: 'Switch between Median Path vs. Arithmetic toggle, Normal vs. Fat-Tail vs. 1928–2025 Bootstrap MC, Gompertz longevity, annuities/TIPS, and tax-year packs.',
      view: 'assumptions',
      highlightSelector: '[data-help="card-model-settings"]',
      demoKey: 'assumptions',
      calcKey: 'card-model-settings',
      steps: [
        'Open My Plan → Tab 6 (Model & Tax Rules) (or Assumptions & Model in Classic UI) to set Monte Carlo trials, return distribution, and longevity mode.',
        'Expand the Advanced drawers to adjust Dividend/Bond yields, 2030 Tax-Law Hike (+3% brackets), Social Security Cut, or Early-Access Rule of 55 / 72(t).',
        'Scroll down to Guaranteed Income Floors to add lifetime pensions, SPIAs, or maturing TIPS ladders.',
      ],
      phrases: ['assumptions', 'capital market assumptions', 'bootstrap', 'fat tail', 'stochastic longevity', 'gompertz', 'median path', 'average return', 'annuity', 'spia', 'tips ladder', 'social security cut', 'haircut'],
      keywords: ['assumptions', 'model', 'cma', 'return', 'inflation', 'bootstrap', 'normal', 'fat', 'tail', 'longevity', 'gompertz', 'median', 'arithmetic', 'annuity', 'pension', 'spia', 'tips', 'haircut', 'limitations'],
    },
    {
      id: 'wf-scenarios-sandbox',
      kind: 'workflow',
      icon: '⊞',
      badge: 'Scenario Compare',
      title: 'Clone, Build Natural-Language What-Ifs & Compare Side by Side',
      summary: 'Use safe Overview What-If Drafts, 1-click What-If templates, or plain English across 18 levers to compare Retire Age, State, Plan Success, Lifetime Tax, and Heir Legacy.',
      view: 'scenarios',
      highlightSelector: '[data-help="card-nl-builder"]',
      demoKey: 'scenarios',
      steps: [
        'Open Explore & Stress → Compare Scenarios from the sidebar (or More menu on mobile).',
        'Type any combination of changes into the Natural-Language What-If bar (or click one of the 1-click relocation & market-crash templates).',
        'Review the live comparison table to contrast Plan Success %, P50 Ending Balance, Lifetime Taxes, and Heir After-Tax Legacy side by side.',
      ],
      phrases: ['compare scenarios', 'what if', 'natural language scenario', 'clone plan', 'relocate state', 'market crash scenario'],
      keywords: ['scenarios', 'scenario', 'compare', 'comparison', 'what-if', 'whatif', 'clone', 'duplicate', 'matrix', 'sandbox'],
    },
    {
      id: 'wf-stress-lab',
      kind: 'workflow',
      icon: '⚡',
      badge: 'Stress Testing',
      title: 'Run Interactive Stress Tests (Market, Tax, SS, Inflation, Longevity, Care)',
      summary: 'Adjust 7 risk sliders and compare Baseline, 7 isolated shocks, and Combined Compound Stress side by side with 1-click mitigations.',
      view: 'stress',
      highlightSelector: '[data-help="card-stress-chart"]',
      calcKey: 'card-stress-sliders',
      steps: [
        'Open Explore & Stress → Stress Test Lab from the sidebar (or Explore on mobile).',
        'Drag sliders or choose a real-world preset (1970s/2022 Stagflation, Tax Hike + SS Shortfall, Severe Early Bear) and switch between Success %, P10 Floor, and Median P50.',
        'Inspect Ranked Vulnerabilities & Action Items below the chart to turn on Risk-Based Guardrails, enable the 3-Bucket Cash Shield, or clone a stressed scenario.',
      ],
      phrases: ['stress test', 'stress lab', 'right capital', 'market drop immediately', 'higher inflation', 'higher taxes', 'lower returns', 'combined shock'],
      keywords: ['stress', 'lab', 'crash', 'stagflation', 'shock', 'inflation', 'longevity', 'cut', 'drop', 'vulnerability', 'mitigation'],
    },
    {
      id: 'wf-action-versions',
      kind: 'workflow',
      icon: '☑',
      badge: 'Action Plan & Execution Blueprint',
      title: 'Generate Step-by-Step Full Blueprint (PDF / Google Doc) & Checklist',
      summary: 'Click Full Blueprint in the top bar (or Execution Blueprint inside Action Center) to generate a complete PDF/Google Doc playbook covering rebalancing, Roth tax-funding cash steps, rental Hold vs. Sell, and milestones.',
      view: 'action',
      highlightSelector: '#btn-blueprint',
      demoKey: 'action',
      steps: [
        'Click the top-bar Full Blueprint button (or open Action Center → To-Do & Blueprint) once your inputs & knobs match your desired strategy.',
        'Inspect Portfolio Rebalancing, Roth Tax-Funding Waterfall, Rental Hold vs. Sell comparisons, Guardrails, and Milestones inside the preview.',
        'Click "Save / Print PDF", "Copy / Open Google Doc", "Markdown (.md)", or "HTML" to export your actionable playbook.',
      ],
      phrases: ['action plan', 'blueprint', 'execution plan', 'pdf', 'google doc', 'checklist', 'what changed', 'waterfall', 'version history', 'undo', 'rollback', 'estimated tax'],
      keywords: ['action', 'blueprint', 'execution', 'playbook', 'pdf', 'google', 'doc', 'export', 'checklist', 'validation', 'estimated', 'waterfall', 'version', 'restore', 'undo'],
    },
    {
      id: 'wf-alerts-calendar',
      kind: 'workflow',
      icon: '◷',
      badge: 'Dates & Reminders',
      title: 'Track IRS/Medicare Deadlines & Export Calendar (.ics) Reminders',
      summary: 'Inspect auto-computed statutory dates (Age 50/60–63 catch-ups, Age 63 IRMAA lookback, Age 64+9m Medicare IEP, Age 70½ QCD, Age 73/75 RMDs) and download .ics reminders.',
      view: 'alerts',
      highlightSelector: '[data-help="card-milestones"]',
      demoKey: 'alerts',
      steps: [
        'Open Action Center → Alerts & Key Dates (shows upcoming 2-year badge count).',
        'Filter statutory deadlines or add your own custom retirement milestones on the right.',
        'Click Export to Apple / Google Calendar (.ics) to add events with automatic 90-day and 30-day reminders.',
      ],
      phrases: ['alerts', 'deadlines', 'calendar', 'ics export', 'medicare enrollment', 'rmd deadline', 'important dates'],
      keywords: ['alerts', 'dates', 'calendar', 'ics', 'reminders', 'milestones', 'deadline', 'enrollment', 'catch-up'],
    },
    {
      id: 'wf-demos-learn',
      kind: 'workflow',
      icon: '🎯',
      badge: 'Video Walkthroughs',
      title: 'Watch 19 Narrated Laser-Pointer HD Page & Goal Demos',
      summary: 'Open Action Center → Guided Video Demos to browse 8 retiree goal playbooks (with 1-click Live Simulate) and 11 page-by-page laser tutorials.',
      view: 'demos',
      highlightSelector: '[data-help="card-goal-demos"]',
      demoKey: 'goal_heir_legacy',
      steps: [
        'Open Action Center → Guided Video Demos from the sidebar.',
        'Use the Goal Selector dropdown (or switch to the Page Tutorials sub-tab) to read the strategy blueprint and app instructions.',
        'Click Watch Demo for 1080p narrated laser walkthroughs—or click Simulate This Goal Live to generate a ready-to-compare scenario.',
      ],
      phrases: ['watch demo', 'video tutorial', 'guided demos', 'goal playbook', 'learn how to use'],
      keywords: ['demo', 'demos', 'video', 'videos', 'tutorial', 'tutorials', 'walkthrough', 'playbook', 'playbooks', 'laser'],
    },
    // --- Calculation Help Direct Answers ---
    {
      id: 'calc-mc-readiness',
      kind: 'calc',
      icon: '🧮',
      badge: 'Calculation Formula',
      title: 'How Monte Carlo Readiness & 95% Wilson Confidence Intervals Are Calculated',
      summary: `Every trial (${mc?.trials || 500} by default) runs the full year-by-year tax, RMD, IRMAA, ACA, penalty, and guardrail engine; readiness is the % with zero spendable shortfall years plus a binomial Wilson 95% CI.`,
      view: 'overview',
      highlightSelector: '[data-help="kpi-success"]',
      calcKey: 'kpi-success',
      demoKey: 'overview',
      contextNote: mc ? `Current score: ${mc.successRate}% (${mc.successCi95 ? `95% CI ${mc.successCi95[0]}–${mc.successCi95[1]}%` : `${mc.trials} trials`})` : '',
      steps: [
        'Seeded Mulberry32 PRNG generates correlated (Equity, Bond, Cash, CPI) market paths—using Cholesky Normal, Student-t (df=5) Fat-Tail, or 5-yr 1928–2025 Bootstrap blocks.',
        'Each trial executes the complete tax & withdrawal engine (not fixed real flows), capturing sequence-risk tax drag when bear markets force larger IRA withdrawals.',
        'Turn on Calculation Help (🧮 fx / press "c") and inspect the Monte Carlo Readiness KPI to see live trial counts and Wilson CI math.',
      ],
      phrases: ['how is monte carlo calculated', 'monte carlo formula', 'wilson confidence interval', 'readiness score calculated', 'success rate formula'],
      keywords: ['monte', 'carlo', 'mc', 'readiness', 'confidence', 'interval', 'wilson', 'trials', 'cholesky', 'prng', 'calculated', 'formula', 'math'],
    },
    {
      id: 'calc-median-path',
      kind: 'calc',
      icon: '🧮',
      badge: 'Calculation Formula',
      title: 'How Median (Geometric) Return Path Differs From Arithmetic Average',
      summary: 'Deterministic projections default to r_med = Σ(w_i·μ_i) − ½σ²_portfolio (including stock-bond covariance) so smooth tables align with the Monte Carlo 50th percentile instead of overstating by ~25–35%.',
      view: 'assumptions',
      highlightSelector: '[data-help="card-model-settings"]',
      calcKey: 'kpi-ending',
      demoKey: 'assumptions',
      steps: [
        'Go to Assumptions & Model → Projection & Monte Carlo Settings to view baseline CMAs (7.8% Equity σ=16.5%, 4.4% Bond σ=6.2%, 3.2% Cash, ρ_eb=0.12).',
        'Toggle Calculation Help ("c") and inspect Median Ending Portfolio on Overview to see your live target-mix geometric return (μ − ½σ²) vs. deterministic ending balance.',
        'You can switch the Deterministic Return Path dropdown between Median Path (default) and Average Path to observe volatility drag directly.',
      ],
      phrases: ['median path', 'geometric return', 'volatility drag', 'arithmetic vs median', 'how ending portfolio calculated'],
      keywords: ['geometric', 'median', 'arithmetic', 'volatility', 'drag', 'variance', 'ending', 'portfolio', 'p50', 'p10', 'p90', 'calculation'],
    },
    {
      id: 'calc-taxes-aca-irmaa',
      kind: 'calc',
      icon: '🧮',
      badge: 'Calculation Formula',
      title: 'How Federal, State, ACA MAGI, Medicare IRMAA & Heir Legacy Are Calculated',
      summary: `Tracks AGI, IRMAA MAGI (2-yr lookback), and ACA MAGI (incl. untaxed SS + dividends/interest) separately every year using published ${(() => { const y = getAvailableTaxYears(); return y.length > 1 ? `${y[0]}–${y[y.length - 1]}` : String(y[0] || 2026); })()} IRS/CMS/HHS tables and SECURE 2.0 10-year heir rules.`,
      view: 'cashflow',
      highlightSelector: '[data-help="card-stacked-cf"]',
      calcKey: 'kpi-taxes',
      demoKey: 'cashflow',
      steps: [
        'Press "c" (Calculation Help) and hover or tap Lifetime Taxes + IRMAA or Heir After-Tax Legacy on Overview for your live household formula trace.',
        'Open Cash Flow & Taxes to verify every annual tax column: Federal Ordinary, LTCG (0/15/20%), 3.8% NIIT, OBBBA $6k senior deduction, State Progressive Tax, and 2-yr IRMAA.',
        'Check Retirements & Roth under Roth & Tax Map or Medicare & LTC to see how ACA 400% FPL ($132k/4) and 10-yr SECURE 2.0 heir liquidation impact net totals.',
      ],
      phrases: ['how are taxes calculated', 'how is irmaa calculated', 'how is aca magi calculated', 'how is heir legacy calculated', 'methodology', 'calculation help'],
      keywords: ['formula', 'formulas', 'methodology', 'calculate', 'calculated', 'calculations', 'taxable', 'fpl', 'aca', 'irmaa', 'legacy', 'heir', 'secure', 'obbba', 'fx'],
    },
  ];

  // Merge all 8 Goal Playbooks seamlessly so every Goal is searchable directly
  for (const g of GOAL_DEMO_LIST) {
    entries.push({
      id: `goal-${g.key}`,
      kind: 'goal',
      icon: g.icon || '🎯',
      badge: `Goal Playbook · ${g.category}`,
      title: g.title,
      summary: g.strategySummary,
      view: g.targetView || 'demos',
      highlightSelector:
        g.targetView === 'roth'
          ? '[data-help="card-roth-table"]'
          : g.targetView === 'medicare'
          ? '[data-help="card-medicare-bridge"]'
          : g.targetView === 'withdrawals'
          ? '[data-help="card-spending-policy"]'
          : g.targetView === 'scenarios'
          ? '[data-help="card-nl-builder"]'
          : '[data-help="card-goal-demos"]',
      demoKey: g.key,
      goalKey: g.key,
      steps: g.appSteps || g.strategyBullets || [],
      phrases: [g.title.toLowerCase(), g.short.toLowerCase()],
      keywords: [...tokenize(g.title), ...tokenize(g.subtitle), ...tokenize(g.category)],
    });
  }

  const GLOSSARY_NAV = {
    'term-irmaa-buffer': {
      view: 'roth',
      selector: '[data-term-help="term-irmaa-buffer"]',
      phrases: ['irmaa buffer', 'what does irmaa buffer', 'surcharge cushion', '4000 buffer', '$4,000', 'medicare cliff'],
      keywords: ['irmaa', 'buffer', 'cushion', '4000', 'surcharge', 'tier', 'lookback', 'medicare', 'part'],
    },
    'term-aca-cliff': {
      view: 'medicare',
      selector: '[data-term-help="term-aca-cliff"]',
      phrases: ['aca cliff', '400% fpl', 'fpl cliff', 'pre-65 health subsidies'],
      keywords: ['aca', 'fpl', '400%', 'cliff', 'subsidy', 'ptc', 'magi', 'poverty'],
    },
    'term-qcd': {
      view: 'roth',
      selector: '[data-term-help="term-qcd"]',
      phrases: ['qualified charitable distribution', 'age 70.5 qcd', '70½ qcd'],
      keywords: ['qcd', 'charitable', 'charity', 'rmd', '70½', '70.5', 'agi'],
    },
    'term-rbg': {
      view: 'withdrawals',
      selector: '[data-term-help="term-rbg"]',
      phrases: ['risk based guardrails', 'risk-based guardrails', 'prosperity guardrail', 'preservation guardrail'],
      keywords: ['rbg', 'guardrail', 'guardrails', 'prosperity', 'preservation', 'guyton', 'klinger', 'dynamic'],
    },
    'term-three-bucket': {
      view: 'withdrawals',
      selector: '[data-term-help="term-three-bucket"]',
      phrases: ['3-bucket cash shield', 'three bucket', '3 bucket'],
      keywords: ['bucket', '3-bucket', 'shield', 'cash', 'bear', 'sequence', 'downturn'],
    },
    'term-bond-tent': {
      view: 'withdrawals',
      selector: '[data-term-help="term-bond-tent"]',
      phrases: ['bond tent', '5-year bond tent', 'glidepath ramp'],
      keywords: ['bond', 'tent', 'glidepath', 'sequence', 'glide'],
    },
    'term-bucket1': {
      view: 'withdrawals',
      selector: '[data-term-help="term-bucket1"]',
      phrases: ['bucket-1', 'bucket 1', 'shortfall guardrail', 'safe reserve'],
      keywords: ['bucket-1', 'bucket1', 'shortfall', 'reserve', 'rebalance', 'rebalancing'],
    },
    'term-asset-location': {
      view: 'withdrawals',
      selector: '[data-term-help="term-asset-location"]',
      phrases: ['asset location', 'tax alpha'],
      keywords: ['asset', 'location', 'alpha', 'pre-tax', 'roth', 'brokerage', 'placement'],
    },
    'term-ltcg-harvest': {
      view: 'plan',
      planTab: 'accounts',
      selector: '[data-term-help="term-ltcg-harvest"]',
      phrases: ['0% ltcg', 'tax gain harvesting', 'cost basis %', 'gain harvesting'],
      keywords: ['ltcg', 'harvest', 'harvesting', 'basis', 'capital', 'gains', 'step-up'],
    },
    'term-hsa-shoebox': {
      view: 'medicare',
      selector: '[data-term-help="term-hsa-shoebox"]',
      phrases: ['hsa shoebox', 'receipt shoebox', '$0-magi bridge'],
      keywords: ['hsa', 'shoebox', 'receipt', 'receipts', 'reimburse', 'magi'],
    },
    'term-heloc-bridge': {
      view: 'medicare',
      selector: '[data-term-help="term-heloc-bridge"]',
      phrases: ['heloc arbitrage', 'heloc bridge', 'heloc vs aca'],
      keywords: ['heloc', 'arbitrage', 'bridge', 'borrowing', 'equity'],
    },
    'term-rule-55': {
      view: 'assumptions',
      selector: '[data-term-help="term-rule-55"]',
      phrases: ['rule of 55', '401k at 55'],
      keywords: ['rule', '55', '401k', 'early', 'penalty', 'separation'],
    },
    'term-sepp-72t': {
      view: 'assumptions',
      selector: '[data-term-help="term-sepp-72t"]',
      phrases: ['72(t)', '72t', 'sepp', 'substantially equal periodic'],
      keywords: ['72(t)', '72t', 'sepp', 'periodic', 'early', 'ira', 'penalty'],
    },
    'term-roth-basis': {
      view: 'assumptions',
      selector: '[data-term-help="term-roth-basis"]',
      phrases: ['roth contribution basis', 'roth 5-year rule', '5-year conversion'],
      keywords: ['roth', 'basis', 'contributions', '5-year', 'ordering', 'ladder'],
    },
    'term-niit': {
      view: 'cashflow',
      selector: '[data-help="card-stacked-cf"]',
      keywords: ['niit', '3.8%', 'investment', 'surtax', '250k', '200k'],
      phrases: ['net investment income tax', '3.8% niit'],
    },
    'term-ss-torpedo': {
      view: 'cashflow',
      selector: '[data-help="card-stacked-cf"]',
      keywords: ['torpedo', 'provisional', '85%', 'social', 'security'],
      phrases: ['tax torpedo', 'provisional income', 'social security torpedo'],
    },
    'term-sec2-heir': {
      view: 'overview',
      selector: '[data-calc="kpi-heir"]',
      keywords: ['secure', '10-year', 'heir', 'inheritance', 'stretch', 'step-up'],
      phrases: ['secure 2.0', '10-year heir rule', 'heir tax'],
    },
    'term-sec1250': {
      view: 'plan',
      planTab: 'realestate',
      selector: '[data-term-help="term-sec1250"]',
      phrases: ['section 1250', 'depreciation recapture', '§1250', '1250 recapture'],
      keywords: ['1250', 'recapture', 'depreciation', '25%', 'rental', 'sale'],
    },
    'term-spia-tips': {
      view: 'assumptions',
      selector: '[data-help="card-annuities"]',
      phrases: ['spia', 'tips ladder', 'annuity'],
      keywords: ['spia', 'tips', 'annuity', 'annuities', 'floor', 'pension'],
    },
    'term-obbba-senior': {
      view: 'insights',
      selector: '[data-term-help="term-obbba-senior"]',
      phrases: ['obbba', 'senior deduction', '2029 sunset', '$6,000 senior'],
      keywords: ['obbba', 'senior', '6000', 'deduction', '2029', '2030', 'sunset'],
    },
    'term-spending-smile': {
      view: 'plan',
      planTab: 'expenses',
      selector: '[data-term-help="term-spending-smile"]',
      phrases: ['spending smile', 'go-go', 'slow-go', 'no-go', 'blanchett'],
      keywords: ['smile', 'go-go', 'slow-go', 'no-go', 'blanchett', 'aging'],
    },
    'term-widow-trap': {
      view: 'insights',
      selector: '[data-term-help="term-widow-trap"]',
      phrases: ['widow tax trap', "widow's penalty", 'survivor penalty', 'qss'],
      keywords: ['widow', 'widower', 'survivor', 'single', 'qss', 'trap', 'penalty'],
    },
  };

  for (const [key, g] of Object.entries(TERM_GLOSSARY)) {
    const nav = GLOSSARY_NAV[key] || { view: g.demoKey || 'overview', selector: null, phrases: [], keywords: [] };
    let liveSteps = [g.rules, `Engine basis: ${g.basis}`];
    if (typeof g.breakdown === 'function' && plan) {
      try {
        const bd = g.breakdown({ plan, mc });
        if (bd?.rows?.length) {
          liveSteps = [
            ...bd.rows.slice(0, 3).map((r) => `${r.label}: ${r.value}`),
            g.rules,
          ];
        }
      } catch {
        // Keep static rules if plan context is partial
      }
    }
    entries.push({
      id: key,
      kind: 'calc',
      icon: '📖',
      badge: `Term Glossary · ${g.category}`,
      title: g.title,
      summary: `${g.tldr} ${g.meaning}`,
      view: nav.view,
      planTab: nav.planTab || null,
      highlightSelector: nav.selector || `[data-term-help="${key}"]`,
      calcKey: key,
      demoKey: g.demoKey || null,
      steps: liveSteps.filter(Boolean),
      phrases: [g.title.toLowerCase(), ...(nav.phrases || [])],
      keywords: [...new Set([...tokenize(g.title), ...tokenize(g.category), ...(nav.keywords || [])])],
    });
  }

  return entries;
}

export function searchOverviewAssistant(rawQuery, plan, mc) {
  const query = String(rawQuery || '').trim();
  const qLower = query.toLowerCase();
  const qTokens = tokenize(query);
  const entries = buildCuratedEntries(plan, mc);

  // 1. Check if the query also parses as a live Natural-Language What-If Scenario
  const nlParsed = query ? parseNaturalLanguageScenario(query, plan) : { changes: [] };
  const hasNlMatch = Boolean(nlParsed?.changes?.length);

  // 2. Score curated workflows, goals, and calculation guides
  const scored = [];
  for (const item of entries) {
    let score = 0;
    const titleL = item.title.toLowerCase();
    const sumL = item.summary.toLowerCase();
    const kwSet = new Set(item.keywords || []);

    for (const ph of item.phrases || []) {
      if (qLower.includes(ph)) score += 14;
      else if (ph.includes(qLower) && qLower.length >= 4) score += 8;
    }

    for (const tok of qTokens) {
      if (titleL.includes(tok)) score += 5;
      if (kwSet.has(tok)) score += 5;
      else {
        for (const kw of kwSet) {
          if (kw.startsWith(tok) || (tok.length >= 4 && kw.includes(tok))) {
            score += 2.5;
            break;
          }
        }
      }
      if (sumL.includes(tok)) score += 1.5;
    }

    // Prefer workflow/calc over duplicate goal card unless user explicitly searches goal keywords, or vice-versa
    if (item.kind === 'goal' && /\b(goal|playbook|strategy|maximize|defuse|crash|retire early)\b/.test(qLower)) {
      score += 2;
    }
    if (item.kind === 'calc' && /\b(how|calculat|formula|math|method|why|ci|wilson|geometric|median|what does|what is|mean|explain|define|glossary)\b/.test(qLower)) {
      score += 4;
    }
    if (item.id?.startsWith('term-') && /\b(what does|what is|mean|meaning|explain|define|buffer|cliff|torpedo|recapture|sepp|shoebox|obbba|niit|qcd)\b/.test(qLower)) {
      score += 4;
    }

    if (score >= 4) {
      scored.push({ ...item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate entries that point to the exact same title or view+selector when redundant
  const deduped = [];
  const seenKey = new Set();
  for (const m of scored) {
    const sig = `${m.kind}:${m.view}:${m.highlightSelector || ''}`;
    if (seenKey.has(sig) && deduped.length >= 2) continue;
    seenKey.add(sig);
    deduped.push(m);
    if (deduped.length >= 5) break;
  }

  const results = [];
  const nlItem = hasNlMatch
    ? {
        id: 'nl-live-whatif',
        kind: 'whatif',
        icon: '⚡',
        badge: 'Live What-If Scenario',
        title: nlParsed.name || 'Simulate Custom What-If Scenario',
        summary: `Recognized ${nlParsed.changes.length} plan adjustment${nlParsed.changes.length > 1 ? 's' : ''} you can simulate and compare side by side right away.`,
        view: 'scenarios',
        highlightSelector: '[data-help="card-nl-builder"]',
        demoKey: 'scenarios',
        nlParsed,
        steps: [
          'Review the recognized scenario changes below.',
          'Click "Simulate & Compare in Scenarios" to clone your active plan with these adjustments and inspect Readiness %, Lifetime Taxes, and Heir Legacy side by side.',
          'Or edit further in Your Plan or Withdrawals & Mix once created.',
        ],
        score: 100,
      }
    : null;

  const explicitWhatIf =
    nlParsed.changes?.length >= 2 ||
    /\b(what if|simulate|retire at|retire \d|move to|relocate|cut spending|raise spending|boost spending|crash|downsize|sell rental|gift|windfall|consulting|live to)\b/.test(
      qLower
    );

  if (nlItem && (explicitWhatIf || (deduped[0]?.score || 0) < 12)) {
    results.push(nlItem, ...deduped);
  } else if (nlItem && deduped.length > 0) {
    results.push(deduped[0], nlItem, ...deduped.slice(1));
  } else {
    results.push(...deduped);
  }

  // Fallback when empty or unrecognized query
  if (results.length === 0) {
    const fallbackIds = ['wf-enter-numbers', 'wf-roth-conversions', 'wf-withdrawals-rbg', 'calc-mc-readiness'];
    const mapById = Object.fromEntries(entries.map((e) => [e.id, e]));
    return {
      query,
      matched: false,
      primary: {
        id: 'fallback-guide',
        kind: 'fallback',
        icon: '🧭',
        badge: 'Interactive Guide',
        title: query ? `Didn't find an exact match for "${query}"` : 'Where Would You Like to Start Today?',
        summary:
          'Try asking about Roth conversions, IRMAA cliffs, ACA 400% FPL, Risk-Based Guardrails, Social Security claiming ages, Monte Carlo math, CSV import, or a plain-English What-If (e.g. "Retire at 58 and move to Florida").',
        view: 'demos',
        highlightSelector: '[data-help="card-goal-demos"]',
        demoKey: 'overview',
        steps: [
          'Pick one of the suggested workflows below to jump directly to the right workspace and highlight the control.',
          'Or toggle Calculation Help (🧮 fx / press "c") anytime to tap or hover any KPI, chart, or table and inspect live formulas.',
          'Or open Guided Demos for 19 narrated laser-pointer video walkthroughs.',
        ],
      },
      alternatives: fallbackIds.map((id) => mapById[id]).filter(Boolean),
    };
  }

  return {
    query,
    matched: true,
    primary: results[0],
    alternatives: results.slice(1, 4),
  };
}
