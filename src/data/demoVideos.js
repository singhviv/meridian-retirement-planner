export const SHORT_APP_URL = '';
export const USER_GUIDE_DOC_URL = '';
export const BALANCES_SNAPSHOT_SHEET_URL = '';

// Upgraded 1080p HD Step-by-Step Laser-Pointer Page Tutorials (zero personal data)
export const PAGE_DEMO_LIST = [
  {
    key: 'overview',
    kind: 'page',
    short: '1. Overview',
    title: '1. Overview — KPIs (95% CI), What-If Drafts, Tour & Help',
    subtitle: 'Step-by-step laser walkthrough of 95% CI Monte Carlo bands, cumulative tax curve, non-destructive What-If Drafts (dashed Baseline vs. solid Draft), Ask or Jump (⌘K), Crash Tester & Help (fx).',
    duration: '1:24',
    targetView: 'overview',
    url: './demos/overview.mp4',
    highlights: [
      '4 KPI cards (with 95% Wilson CI) + Today\'s $ vs Future $ + Quick Tour strip',
      'Median-path P10–P90 Confidence Bands + Baseline vs. Draft comparison curves',
      'Non-destructive What-If Draft sliders (Apply / Save Scenario / Reset)',
      'Ask or Jump (⌘K), Help ▾ (Classic 13-Tab Revert), Hover Help (?) & Calc Help (fx)',
    ],
  },
  {
    key: 'plan',
    kind: 'page',
    short: '2. My Plan',
    title: '2. My Plan — 6 Setup Tabs, Quick Wizard & Model Settings',
    subtitle: 'Step-by-step walkthrough across Household, Income, Expenses, Accounts, Real Estate, and Model & Tax Rules—plus the 3-minute Quick Setup Wizard.',
    duration: '1:11',
    targetView: 'plan',
    url: './demos/plan.mp4',
    highlights: [
      '3-Minute Quick Setup Wizard + Household filing status & 2026/2027 state brackets',
      'Income, Social Security PIA/COLA & Expenses (Blanchett Spending Smile)',
      'Per-owner accounts (Pre-Tax, Roth, Brokerage, Cash, HSA) & Real Estate (0% rent default)',
      'Embedded Tab 6: Model & Tax Rules with Simple | Advanced progressive drawers',
    ],
  },
  {
    key: 'cashflow',
    kind: 'page',
    short: '3. Cash Flow',
    title: '3. Cash Flow Sankey & Full-Lifetime Annual Tax Ledger',
    subtitle: 'Inspect every dollar of income, conversions, withdrawals, federal/state taxes, IRMAA, and surplus for any retirement age.',
    duration: '0:43',
    targetView: 'cashflow',
    url: './demos/cashflow.mp4',
    highlights: [
      'Interactive Age Slider to scrub across working, gap, and RMD years',
      'Joint / Primary / Spouse Person Filter dropdown',
      'Sankey inflow-to-outflow diagram (SS, IRA, Roth Conv, Taxes, Spending)',
      'Full-Lifetime Ledger table + 1-click CSV Export',
    ],
  },
  {
    key: 'roth',
    kind: 'page',
    short: '4. Roth & Tax',
    title: '4. Roth Conversion Explorer, ACA Cliff Guard & Cash Funding',
    subtitle: 'Compare 7 conversion policies, audit bracket & IRMAA headroom in collapsible drawers, cap pre-65 conversions under 400% FPL, and fund conversion taxes cleanly.',
    duration: '0:57',
    targetView: 'roth',
    url: './demos/roth.mp4',
    highlights: [
      '7 Roth Conversion Policies (None through Legacy Maximize) + Simple/Advanced drawers',
      'Tax-Free Roth Ratio, Bracket Headroom Audit & Age 70½ QCD modeling',
      '1-Click ACA 400% FPL Cliff Guard for early retirees',
      'Funding Roth Conversions: 4-Step Cash Waterfall & 6 Low-Tax Strategies',
    ],
  },
  {
    key: 'withdrawals',
    kind: 'page',
    short: '5. Guardrails',
    title: '5. Risk-Based Guardrails, Drawdown Orders, Buffers & 9×9 SS Heatmap',
    subtitle: 'Master the 3 calm sub-tabs covering Risk-Based Guardrails, Where to Withdraw First, Buffers, Asset Location, and the 9×9 Social Security heatmap.',
    duration: '1:02',
    targetView: 'withdrawals',
    url: './demos/withdrawals.mp4',
    highlights: [
      'Sub-tab 1: Risk-Based Guardrails Comfort Gauge + exact Raise/Trim dollar triggers',
      'Sub-tab 2: Where to Withdraw First (Standard, Bracket-Fill, Pro-Rata, ACA-Aware)',
      'Sub-tab 3: 3-Bucket Cash Shield, 5-Year Bond Tent, Asset Location & 9×9 SS Heatmap',
      'Switch Simple -> Advanced anytime to view all three strategy layers stacked together',
    ],
  },
  {
    key: 'medicare',
    kind: 'page',
    short: '6. Medicare/ACA',
    title: '6. Pre-65 ACA 400% FPL Cliff Audit, IRMAA & 3-Year LTC Stress Test',
    subtitle: 'Model pre-65 ACA health bridge costs against true final MAGI, inspect the 2-year Medicare IRMAA lookback, and shock-test late-life care.',
    duration: '0:56',
    targetView: 'medicare',
    url: './demos/medicare.mp4',
    highlights: [
      'Pre-65 Healthcare Bridge selector (ACA Silver, Bronze HDHP + HSA, COBRA)',
      '2026 HHS 400% FPL Cliff Table ($132k for family of 4) on true final MAGI',
      '1-Click Cap Pre-65 Roth Conversions Under 400% FPL toggle',
      'State-specific 3-Year Long-Term Care (LTC) stress test controls',
    ],
  },
  {
    key: 'alerts',
    kind: 'page',
    short: '7. Alerts',
    title: '7. Statutory Milestones Timeline & Universal .ics Calendar Export',
    subtitle: 'Filter upcoming IRS & Medicare deadlines (50, 55, 59½, 62, 63, 65, 70½, 73/75) and export reminders to Google, Apple, or Outlook Calendar.',
    duration: '0:38',
    targetView: 'alerts',
    url: './demos/alerts.mp4',
    highlights: [
      'Category filter pills (All, Tax & Roth, Healthcare, Social Security, Catch-Up)',
      'Exact statutory dates computed from your household birth years',
      'Critical Age 63 IRMAA 2-year lookback & Age 73/75 RMD start alerts',
      '1-click .ics Calendar Export for Google, Apple & Outlook Calendar',
    ],
  },
  {
    key: 'scenarios',
    kind: 'page',
    short: '8. Scenarios',
    title: '8. Natural-Language What-If Sandbox & Side-by-Side Comparison Matrix',
    subtitle: 'Type plain-English retirement scenarios across 18 levers and compare success rate, lifetime taxes, and after-tax heir legacy side by side.',
    duration: '0:46',
    targetView: 'scenarios',
    url: './demos/scenarios.mp4',
    highlights: [
      '1-Click What-If Scenario Templates (Retire Earlier, 0% State, Downsize, LTC)',
      '100% local Natural-Language 18-lever prompt builder with live parsed chips',
      'Side-by-Side Comparison Matrix using identical 500-trial market paths',
      'Compare Readiness %, Median Ending Balance, Lifetime Taxes & Heir Legacy',
    ],
  },
  {
    key: 'assumptions',
    kind: 'page',
    short: '9. Model & Rules',
    title: '9. Model & Tax Rules (My Plan Tab 6), Annuities & CSV Import',
    subtitle: 'Configure Median vs Average paths, Normal/Fat-Tail/Bootstrap Monte Carlo, Tax-Year Auto-Detection, pensions/SPIAs, CSV import & progressive Advanced drawers.',
    duration: '1:01',
    targetView: 'assumptions',
    url: './demos/assumptions.mp4',
    highlights: [
      'Median-path vs Average-path growth + Normal, Fat-Tail & Historical Bootstrap MC',
      'Dynamic Tax-Year Auto-Detection (2026/2027+) & Stochastic Gompertz longevity',
      'Collapsible Advanced drawers for return overrides, Rule of 55 / 72(t) & Limitations',
      'Pensions, SPIAs, TIPS Ladders & Brokerage CSV Account Import',
    ],
  },
  {
    key: 'insights',
    kind: 'page',
    short: '10. Insights',
    title: '10. Sensitivity Tornado, Roth Optimizer & Survivor Risk',
    subtitle: 'Identify which assumptions swing your plan most, search 60+ Roth strategies with Monte Carlo top-3 confirmation, and stress-test widow(er) and tax-law risk.',
    duration: '0:55',
    targetView: 'insights',
    url: './demos/insights.mp4',
    highlights: [
      'Tornado Sensitivity Chart across 8 key return, spending, tax & longevity drivers',
      '60+ Strategy Roth Conversion Grid Search with Monte Carlo top-3 validation',
      'Widow(er)\'s Tax Penalty analyzer modeling single-filer brackets & IRMAA cliffs',
      '2030+ Tax-Law Change Risk stress test (+3% brackets across all conversion policies)',
    ],
  },
  {
    key: 'action',
    kind: 'page',
    short: '11. Action Plan',
    title: '11. Action Plan, Versions, Waterfall & Execution Blueprint',
    subtitle: 'Audit IRS limits, save & restore plan versions, trace variance via waterfall, and generate a step-by-step PDF/Google Doc Execution Blueprint.',
    duration: '0:55',
    targetView: 'action',
    url: './demos/action.mp4',
    highlights: [
      'Plan Validation Audit flagging IRS contribution caps, ages & asset allocation checks',
      'Dated Current-Year To-Do List + IRS Safe-Harbor Quarterly Estimated Tax Snapshot',
      'Auto-Snapshots & Named Version History with 1-click Save and Restore',
      'What Changed Waterfall attribution + Full Execution Blueprint (PDF / Google Doc)',
    ],
  },
];

// Alias kept for backwards compatibility
export const PUBLIC_DEMO_LIST = PAGE_DEMO_LIST;

// Goal-Specific 2-Part Guided Demos (Part 1: Strategy Blueprint + Part 2: Step-by-Step Laser-Pointer App Simulation)
export const GOAL_DEMO_LIST = [
  {
    key: 'goal_heir_legacy',
    kind: 'goal',
    category: 'Estate & Legacy',
    icon: '🏛️',
    short: 'Tax-Free Legacy',
    title: 'Maximize Tax-Free Inheritance for Heirs',
    subtitle: 'Beat the SECURE 2.0 10-year inherited IRA tax bomb with Roth conversions, outside-cash tax funding, Asset Location, and Step-Up in Basis.',
    duration: '1:34',
    targetView: 'roth',
    url: './demos/goal_heir_legacy.mp4',
    simulateName: 'Goal: Maximize Tax-Free Heir Legacy',
    strategySummary:
      'Under SECURE 2.0, non-spouse heirs must empty inherited Pre-Tax IRAs within 10 years—often during their peak earning brackets (32%–37%+). Roth IRAs grow tax-free for those 10 years and come out at 0% tax, while Brokerage and Real Estate receive a full Step-Up in Basis at death.',
    strategyBullets: [
      'Shift Pre-Tax IRA balances into Roth during your lower-bracket retirement gap years (fill the 22% or 24% bracket before RMDs hit).',
      'Pay Roth conversion taxes strictly from outside Brokerage/Cash—never withhold tax from the IRA itself—to maximize tax-free dollars.',
      'Place highest-growth equities in Roth & HSA and bonds in Pre-Tax (Asset Location) so compounding happens inside tax-free buckets.',
      'Hold highly appreciated Brokerage shares and Real Estate for the 100% Step-Up in Basis rather than liquidating them unnecessarily.',
    ],
    appSteps: [
      'Go to Roth & Tax Map and select "Fill 24% Bracket (IRMAA-Safe)" or "Legacy Maximize" policy.',
      'Confirm "Pay Conversion Tax From Outside Cash/Brokerage" in the Funding Roth Conversions playbook.',
      'Open Withdrawals & Mix → Asset Location Optimizer to align growth equities in Roth and fixed income in Pre-Tax.',
      'Open Scenarios → Side-by-Side Comparison Matrix and compare the "Heir After-Tax Legacy" column against your Baseline.',
    ],
    applyGoalPlan(plan) {
      plan.strategy.rothPolicy = 'fill24_irmaa2';
      plan.strategy.rothStartAge = Math.min(plan.household.primary.retireAge, 60);
      plan.strategy.rothEndAge = 74;
      plan.strategy.qcdAnnual = Math.max(plan.strategy.qcdAnnual || 0, 10000);
      plan.strategy.drawdownOrder = 'bracket_fill';
    },
  },
  {
    key: 'goal_early_aca',
    kind: 'goal',
    category: 'Early Retirement',
    icon: '🩺',
    short: 'Early Retire & ACA',
    title: 'Retire Early (Before 65) & Capture ACA Subsidies',
    subtitle: 'Solve the Pre-65 "Tax Valley Dilemma" by keeping true final MAGI safely below the 2026 400% FPL cliff ($132k family of 4 / $86.5k couple).',
    duration: '1:25',
    targetView: 'medicare',
    url: './demos/goal_early_aca.mp4',
    simulateName: 'Goal: Early Retire + ACA Cliff Guard',
    strategySummary:
      'With enhanced ACA subsidies expired in 2026, earning just $1 above 400% of the Federal Poverty Level ($132,000 for a family of 4; $86,560 for a couple) can trigger a $12,000–$22,000/yr premium cliff. Strategic withdrawals + MAGI control protect thousands in annual healthcare credits.',
    strategyBullets: [
      'Select ACA-Aware Pre-65 drawdown so spending pulls from low-MAGI Cash & high-basis Brokerage lots before touching Pre-Tax IRAs.',
      'Enable the 1-Click ACA 400% FPL Cliff Guard so Roth conversions automatically trim themselves to keep final MAGI safely under the cliff.',
      'Compare ACA Bronze HDHP + HSA (adds an above-the-line HSA deduction!) versus ACA Silver benchmark coverage.',
      'Verify in Scenarios whether taking ACA subsidies now beats converting more Pre-Tax IRA early before Medicare starts at 65.',
    ],
    appSteps: [
      'Go to Medicare & LTC and choose "ACA Bronze HDHP + HSA" (or Silver) for your Pre-65 Healthcare Bridge.',
      'Inspect the Pre-65 ACA 400% FPL Cliff Audit table to spot any red "Cliff Breach" years on true final MAGI.',
      'Click the 1-Click "Cap Pre-65 Roth Conversions Under 400% FPL" toggle (ACA Cliff Guard).',
      'Go to Withdrawals & Mix and set Layer 2 Account Drawdown Order to "ACA-Aware Pre-65", then compare lifetime taxes in Scenarios.',
    ],
    applyGoalPlan(plan) {
      plan.household.primary.retireAge = Math.min(plan.household.primary.retireAge, 56);
      if (plan.household.includeSpouse && plan.household.spouse) {
        plan.household.spouse.retireAge = Math.min(plan.household.spouse.retireAge, 56);
      }
      plan.strategy.medicareBridge = 'aca_bronze_hsa';
      plan.strategy.acaCliffGuard = true;
      plan.strategy.drawdownOrder = 'aca_aware';
      plan.strategy.rothPolicy = 'fill22_irmaa1';
    },
  },
  {
    key: 'goal_rmd_irmaa',
    kind: 'goal',
    category: 'Tax Optimization',
    icon: '📉',
    short: 'Defuse RMD & IRMAA',
    title: 'Defuse the RMD Tax Bomb & Avoid Medicare IRMAA Cliffs',
    subtitle: 'Shrink oversized Pre-Tax IRAs during your retirement gap years with IRMAA-safe Roth conversions and Age 70½ Qualified Charitable Distributions.',
    duration: '1:17',
    targetView: 'roth',
    url: './demos/goal_rmd_irmaa.mp4',
    simulateName: 'Goal: Defuse RMD & IRMAA Cliffs',
    strategySummary:
      'Large Pre-Tax 401(k)/IRA balances compound into huge Required Minimum Distributions (RMDs) at age 73–75, pushing couples into 24%–32%+ brackets and triggering costly 2-year lookback Medicare IRMAA surcharges (starting at $218,000 MFJ MAGI from age 63 onward).',
    strategyBullets: [
      'Use the low-tax "Gap Years" between retirement and RMD start age (73/75) to convert Pre-Tax funds at 12%–22% instead of 24%–32%+ later.',
      'Respect the 2-year Medicare IRMAA lookback starting at Age 63 with an automatic $4,000 safety buffer below the Tier 1 cliff.',
      'Layer Qualified Charitable Distributions (QCDs) starting at Age 70½ to satisfy RMDs directly to charity with $0 added to MAGI.',
      'Monitor the Cumulative Lifetime Tax line on Overview to confirm total lifetime tax + IRMAA drops.',
    ],
    appSteps: [
      'Open Overview and note your Baseline Lifetime Taxes + IRMAA KPI and the red Cumulative Tax curve.',
      'Open Roth & Tax Map and switch to "Fill 22% Bracket (IRMAA-Safe)" and set Age 70½ QCD giving if you donate to charity.',
      'Audit the Year-by-Year Conversion & Headroom table to confirm zero red IRMAA surcharge triggers after Age 63.',
      'Open Alerts & Dates to export your Age 63 IRMAA Lookback and Age 73/75 RMD statutory reminders.',
    ],
    applyGoalPlan(plan) {
      plan.strategy.rothPolicy = 'fill22_irmaa1';
      plan.strategy.irmaaBuffer = 4000;
      plan.strategy.qcdAnnual = Math.max(plan.strategy.qcdAnnual || 0, 15000);
      plan.strategy.drawdownOrder = 'bracket_fill';
    },
  },
  {
    key: 'goal_risk_guardrails',
    kind: 'goal',
    category: 'Income & Spending',
    icon: '🛡️',
    short: 'Risk Guardrails',
    title: 'Spend More Safely with Risk-Based Guardrails',
    subtitle: 'Replace the overly rigid 4% rule with live probability-of-success guardrails that tell you exact dollar portfolio triggers to raise or trim spending.',
    duration: '1:13',
    targetView: 'withdrawals',
    url: './demos/goal_risk_guardrails.mp4',
    simulateName: 'Goal: Risk-Based Guardrails Spending',
    strategySummary:
      'Fixed inflation-adjusted spending forces you to under-spend in 80%+ of market outcomes just to survive the worst 10%. Risk-Based Guardrails (80% target / 95% Prosperity Raise / 60% Preservation Trim) let you enjoy higher initial spending while protecting your Essential Floor.',
    strategyBullets: [
      'Target an 80% ongoing probability of success—knowing small, pre-planned discretionary trims protect you if a severe bear market hits.',
      'See exact dollar portfolio triggers: when your balance rises above the Upper Prosperity trigger (95%), give yourself a raise.',
      'If markets drop below the Lower Preservation trigger (60%), trim only discretionary spending—never your Essential Floor.',
      'Watch how required portfolio triggers automatically drop once Social Security kicks in, unlocking higher safe spending.',
    ],
    appSteps: [
      'Open Your Plan → Expenses and make sure Essential vs Discretionary categories are accurately tagged.',
      'Go to Withdrawals & Mix → Layer 1 Dynamic Spending Policy and select "Risk-Based Guardrails".',
      'Inspect the Live Risk-Based Guardrails Comfort Gauge and your exact Upper Raise & Lower Trim dollar triggers.',
      'Review the 5-Year Trigger Evolution Schedule and compare Readiness % on Overview against Fixed Spending.',
    ],
    applyGoalPlan(plan) {
      plan.strategy.spendingPolicy = 'risk_based_guardrails';
      plan.strategy.riskGuardrails = {
        ...(plan.strategy.riskGuardrails || {}),
        targetSuccess: 80,
        upperSuccess: 95,
        lowerSuccess: 60,
        floorAtEssential: true,
      };
    },
  },
  {
    key: 'goal_crash_proof',
    kind: 'goal',
    category: 'Risk Defense',
    icon: '⛈️',
    short: 'Crash-Proof 5 Yrs',
    title: 'Crash-Proof Your First 5 Years (Defeat Sequence Risk)',
    subtitle: 'Shield early retirement from a 1966 Stagflation, 2000 Dot-Com, or 30% day-1 market crash using a Bond Tent, 3-Bucket Shield, and Guardrails.',
    duration: '1:16',
    targetView: 'withdrawals',
    url: './demos/goal_crash_proof.mp4',
    simulateName: 'Goal: Crash-Proof 5-Year Defense',
    strategySummary:
      'The single biggest threat to a new retiree is Sequence-of-Returns Risk: selling depressed stocks during the first 5 years of retirement permanently impairs recovery. Layering independent downside buffers lets you ride out multi-year bear markets without selling equities at the bottom.',
    strategyBullets: [
      'Turn on the 5-Year Bond Tent to temporarily glide equities down around your retirement date and gradually re-risk once the danger zone passes.',
      'Enable the independent 3-Bucket Cash Shield (2 years of spending in cash/T-bills) so down years pull cash instead of depressed equities.',
      'Pair with Risk-Based Guardrails to trim discretionary travel/luxuries automatically during severe downturns.',
      'Stress-test the result on the hoverable Historical Crash Chart (1929, 1966, 2000–2009 Lost Decade) and with a 30% Day-1 Crash scenario.',
    ],
    appSteps: [
      'Go to Withdrawals & Mix → Layer 3 Independent Downside Buffers and enable both "3-Bucket Cash Shield" and "5-Year Bond Tent".',
      'Select "Risk-Based Guardrails" in Layer 1 for automatic discretionary protection during recessions.',
      'Return to Overview and hover across the Historical Crash Stress Tester (1929, 1966, 2000–2009 Lost Decade) to inspect bottom-cycle balances.',
      'In Scenarios, test a natural-language "30% market crash in year 1" stress scenario to verify resilience.',
    ],
    applyGoalPlan(plan) {
      plan.strategy.spendingPolicy = 'risk_based_guardrails';
      plan.strategy.threeBucketShield = true;
      plan.portfolio.useBondTent = true;
      plan.portfolio.targetEquityPct = Math.min(plan.portfolio.targetEquityPct || 65, 60);
    },
  },
  {
    key: 'goal_social_security',
    kind: 'goal',
    category: 'Social Security',
    icon: '🏛',
    short: 'Social Security 9×9',
    title: 'Maximize Couple Social Security & 100% Survivor Protection',
    subtitle: 'Coordinate spousal claiming ages using the 9×9 Heatmap to lock in +24% delayed credits and protect the surviving spouse from the Widow\'s Tax Trap.',
    duration: '1:04',
    targetView: 'withdrawals',
    url: './demos/goal_social_security.mp4',
    simulateName: 'Goal: Optimal Couple SS (Delay to 70)',
    strategySummary:
      'For married couples, delaying the higher earner\'s Social Security to age 70 delivers an 8%/year guaranteed inflation-adjusted boost (+24% above age 67)—AND locks in the maximum 100% lifetime survivor benefit for whichever spouse lives longest.',
    strategyBullets: [
      'Delay the higher earner to Age 70 to maximize both lifetime joint payouts and the survivor\'s inflation-protected income floor.',
      'Test having the lower earner claim earlier (age 62–67) to reduce early portfolio withdrawals while the higher benefit compounds.',
      'Use those bridge years before Age 70 to execute low-bracket Roth conversions before SS income adds up to 85% taxable income.',
      'Check the Widow\'s Tax Trap analyzer so the surviving spouse isn\'t hit with Single-filer tax brackets on high RMDs.',
    ],
    appSteps: [
      'Open Withdrawals & Mix and scroll to the 9×9 Couple Social Security Claiming Heatmap (Ages 62–70).',
      'Locate the highlighted optimal cell (typically Higher Earner = 70) and inspect the lifetime break-even advantage.',
      'Go to Your Plan → Income & SS and update the claiming ages to match the optimal pair.',
      'Check Overview → Widow\'s Tax Trap & Readiness % to confirm stronger late-life longevity protection.',
    ],
    applyGoalPlan(plan) {
      const pPia = plan.household.primary?.ssFraMonthly || 0;
      const sPia = plan.household.spouse?.ssFraMonthly || 0;
      if (plan.household.includeSpouse && plan.household.spouse) {
        if (pPia >= sPia) {
          plan.household.primary.ssClaimAge = 70;
          plan.household.spouse.ssClaimAge = 67;
        } else {
          plan.household.spouse.ssClaimAge = 70;
          plan.household.primary.ssClaimAge = 67;
        }
      } else if (plan.household.primary) {
        plan.household.primary.ssClaimAge = 70;
      }
    },
  },
  {
    key: 'goal_state_relocation',
    kind: 'goal',
    category: 'State Tax & Housing',
    icon: '🗺️',
    short: 'Relocate / Downsize',
    title: 'Cut State Taxes via Relocation or Downsizing (e.g., CA → FL/TX)',
    subtitle: 'Quantify escaping progressive high-tax states (CA 9.3%–13.3%, NY, NJ) and unlocking $500k tax-free primary home equity in retirement.',
    duration: '1:08',
    targetView: 'scenarios',
    url: './demos/goal_state_relocation.mp4',
    simulateName: 'Goal: Relocate to 0% Tax State (FL)',
    strategySummary:
      'High-tax states like California tax retirement IRA withdrawals, Roth conversions, AND capital gains as ordinary income up to 13.3% (9.3% starting at $150k MFJ). Establishing domicile in a 0% income-tax state before major Roth conversions or downsizing can save hundreds of thousands of dollars.',
    strategyBullets: [
      'Model keeping your Current Working State (e.g., CA) while switching your Retirement State to a 0% state (FL, TX, NV, WA, TN).',
      'Time your largest Roth conversions AFTER establishing new state residency to avoid paying 9.3%–12.3% state tax on conversions.',
      'Test downsizing your primary residence using the $500,000 MFJ ($250k Single) Section 121 capital-gains exclusion to inject tax-free cash.',
      'Compare Lifetime Taxes, Median Ending Balance, and Readiness % side by side in the Scenarios Matrix.',
    ],
    appSteps: [
      'Open Your Plan → Household & Taxes to review your Current State vs Retirement State progressive 2026 tax schedules.',
      'Go to Scenarios and click "+ Relocate to 0% Tax State (FL/TX)"—or type a custom Natural-Language prompt like "Move to Florida and downsize home at age 70".',
      'Verify the parsed green chips and click "+ Create & Compare".',
      'Inspect the Side-by-Side Comparison Matrix to see exact Lifetime Tax savings and Ending Portfolio lift.',
    ],
    applyGoalPlan(plan) {
      plan.household.retirementState = 'FL';
      plan.strategy.rothPolicy = 'fill24_irmaa2';
    },
  },
  {
    key: 'goal_fund_roth_tax',
    kind: 'goal',
    category: 'Roth Cash Funding',
    icon: '💵',
    short: 'Fund Roth Taxes',
    title: 'Fund Roth Conversion Taxes Without Extra Taxes or Penalties',
    subtitle: 'Use the 4-Step Lowest-Tax-Drag Cash Waterfall, Specific-ID high-basis lots, Tax-Loss Harvesting, and pre-retirement T-Bill war chests.',
    duration: '1:15',
    targetView: 'roth',
    url: './demos/goal_fund_roth_tax.mp4',
    simulateName: 'Goal: Low-Tax Roth Conversion Funding',
    strategySummary:
      'Executing large Roth conversions creates a real cash tax bill each April. Paying that tax from the IRA itself shrinks your tax-free compounding (and triggers a 10% IRS early-withdrawal penalty if you are under 59½!). Sourcing the cash cleanly protects both compounding and your tax bracket.',
    strategyBullets: [
      'Step 1: Spend Excess Cash, HYSA, or maturing Treasury Bills first (0% capital gain drag, zero bracket creep).',
      'Step 2: Turn OFF dividend reinvestment (DRIP) and route Brokerage dividends + net Rental Cash Flow straight into a Roth Tax Reserve.',
      'Step 3: Sell Specific-ID High-Basis Brokerage lots paired with Tax-Loss Harvesting so realized gains stay near $0 (avoiding LTCG stacking).',
      'Step 4: Build a 2–3 year Pre-Retirement T-Bill War Chest before leaving work, and consider Donor-Advised Fund (DAF) bunching in peak conversion years.',
    ],
    appSteps: [
      'Open Roth & Tax Map and select your target conversion policy (e.g., Fill 22% or Fill 24% IRMAA-Safe).',
      'Scroll to the "Funding Roth Conversions — Lowest-Tax-Drag Cash Sourcing Playbook" panel.',
      'Review your Peak-Year Tax Bill, Cumulative Tax Needed, and the auto-computed 4-Step Cash Waterfall coverage.',
      'Inspect the 6 actionable tax-minimizing strategies (DRIP off, Specific-ID lots, 0% LTCG, DAF Bunching, QCDs, and under-59½ penalty avoidance).',
    ],
    applyGoalPlan(plan) {
      plan.strategy.rothPolicy = 'fill22_irmaa1';
      plan.strategy.rothStartAge = plan.household.primary.retireAge;
      plan.strategy.rothEndAge = 72;
    },
  },
];

export const ALL_DEMOS = [...PAGE_DEMO_LIST, ...GOAL_DEMO_LIST];

const BY_KEY = Object.fromEntries(ALL_DEMOS.map((d) => [d.key, d]));

export const DEMO_VIDEOS = {
  onboarding: BY_KEY.plan,
  overview: BY_KEY.overview,
  plan: BY_KEY.plan,
  plan_setup: BY_KEY.plan,
  plan_accounts: BY_KEY.plan,
  plan_realestate: BY_KEY.plan,
  plan_real_estate: BY_KEY.plan,
  plan_assumptions: BY_KEY.assumptions,
  optimize: BY_KEY.roth,
  explore: BY_KEY.cashflow,
  action_center: BY_KEY.action,
  cashflow: BY_KEY.cashflow,
  roth: BY_KEY.roth,
  withdrawals: BY_KEY.withdrawals,
  medicare: BY_KEY.medicare,
  alerts: BY_KEY.alerts,
  scenarios: BY_KEY.scenarios,
  stress: BY_KEY.scenarios,
  assumptions: BY_KEY.assumptions,
  insights: BY_KEY.insights,
  action: BY_KEY.action,
  demos: BY_KEY.goal_heir_legacy,
};

export function getDemoVideoByKey(key) {
  return BY_KEY[key] || BY_KEY.overview;
}

export function getDemoVideoForView(view, planTab = 'household') {
  if (view === 'onboarding') return BY_KEY.plan;
  if (view === 'plan' && planTab === 'assumptions') return BY_KEY.assumptions;
  if (view === 'plan') return BY_KEY.plan;
  return DEMO_VIDEOS[view] || BY_KEY.overview;
}
