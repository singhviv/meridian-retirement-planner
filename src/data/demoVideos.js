export const SHORT_APP_URL = '';
export const USER_GUIDE_DOC_URL = '';
export const BALANCES_SNAPSHOT_SHEET_URL = '';

// Sanitized 1080p HD narrated walkthrough demos bundled with the public edition (zero personal data)
export const PUBLIC_DEMO_LIST = [
  {
    key: 'overview',
    short: '1. Overview',
    title: '1. Overview, Quick What-Ifs & Choice Trade-Offs',
    subtitle: 'Monte Carlo bands, cumulative tax curve, historical crashes & live Pros/Cons advisor.',
    url: './demos/overview.mp4',
  },
  {
    key: 'plan',
    short: '2. Your Plan',
    title: '2. Your Plan — Progressive Taxes, Accounts & Spending Smile',
    subtitle: 'Household setup, progressive 2026 state brackets, tax buckets, Spending Smile & milestones.',
    url: './demos/plan.mp4',
  },
  {
    key: 'cashflow',
    short: '3. Cash Flow',
    title: '3. Interactive Cash Flow Sankey & Full-Lifetime Ledger',
    subtitle: 'Single-year money-flow diagram, Joint/Primary/Spouse filter & CSV export.',
    url: './demos/cashflow.mp4',
  },
  {
    key: 'roth',
    short: '4. Roth & Tax',
    title: '4. Roth Conversion Explorer & Cash-Sourcing Playbook',
    subtitle: '6 conversion policies, 4-step tax-funding waterfall, 6 strategies & ACA Cliff Guard.',
    url: './demos/roth.mp4',
  },
  {
    key: 'withdrawals',
    short: '5. Guardrails',
    title: '5. Risk-Based Guardrails, Drawdown Orders & SS Heatmap',
    subtitle: 'Live Upper/Lower dollar triggers, decoupled drawdown & 3-Bucket Shield, Asset Location & 9x9 SS.',
    url: './demos/withdrawals.mp4',
  },
  {
    key: 'medicare',
    short: '6. Medicare/ACA',
    title: '6. Pre-65 ACA 400% FPL Cliff Audit & 3-Yr LTC Shock',
    subtitle: 'True final MAGI vs. 2026 HHS 400% FPL ($132k/4), 1-click Roth cap & state LTC costs.',
    url: './demos/medicare.mp4',
  },
  {
    key: 'alerts',
    short: '7. Alerts',
    title: '7. Statutory Milestones Timeline & .ics Calendar Export',
    subtitle: 'Age 50/55/59½/62/63/65/70½/73-75 alerts ready for Google, Apple & Outlook Calendar.',
    url: './demos/alerts.mp4',
  },
  {
    key: 'scenarios',
    short: '8. Scenarios',
    title: '8. Natural-Language What-If Sandbox & Comparison Matrix',
    subtitle: '100% local 18-lever English scenario builder & side-by-side plan comparisons.',
    url: './demos/scenarios.mp4',
  },
];

const BY_KEY = Object.fromEntries(PUBLIC_DEMO_LIST.map((d) => [d.key, d]));

export const DEMO_VIDEOS = {
  overview: BY_KEY.overview,
  plan: BY_KEY.plan,
  plan_setup: BY_KEY.plan,
  plan_accounts: BY_KEY.plan,
  plan_real_estate: BY_KEY.plan,
  cashflow: BY_KEY.cashflow,
  roth: BY_KEY.roth,
  withdrawals: BY_KEY.withdrawals,
  medicare: BY_KEY.medicare,
  alerts: BY_KEY.alerts,
  scenarios: BY_KEY.scenarios,
};

export function getDemoVideoForView(view, planTab = 'household') {
  if (view === 'plan') return BY_KEY.plan;
  return DEMO_VIDEOS[view] || BY_KEY.overview;
}
