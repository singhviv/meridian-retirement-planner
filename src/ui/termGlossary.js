import { fmtMoney, fmtCompact } from './format.js';

function getCurrentYear() {
  return new Date().getFullYear();
}

export const TERM_GLOSSARY = {
  'term-irmaa-buffer': {
    title: 'IRMAA Cliff Safety Buffer (Medicare Surcharge Cushion)',
    category: 'Medicare & Taxes',
    tldr: 'Stops Roth conversions and 0% gain harvesting $4,000 (or your chosen cushion) shy of Medicare’s hard $1 MAGI cliffs so surprise December dividends or distributions don’t trigger thousands in surcharges.',
    meaning:
      'Medicare IRMAA (Income-Related Monthly Adjustment Amount) is a $1 cliff—not a marginal bracket. Exceeding a threshold by just $1 triggers the full annual Part B + Part D surcharge for BOTH spouses. In 2026, Tier 1 starts at $218,000 MFJ ($109,000 Single), adding $1,148.40/yr per person ($2,296.80/yr couple); Tier 2 starts at $274,000 MFJ, jumping to $2,884.80/yr per person ($5,769.60/yr couple). A $4,000 buffer keeps a Roth conversion safely below those cliffs so year-end mutual fund distributions or Q4 interest won’t push you over.',
    rules:
      '2-Year Lookback Rule: MAGI at Age 63 sets Age 65 Medicare premiums, so Meridian enforces this cushion starting at Age 63 (either spouse). Adjust higher ($6k–$10k) if holding mutual funds with erratic December distributions, or lower ($1k–$2k) if your brokerage holds predictable T-bills/index ETFs.',
    basis: 'computeRothHeadroom() & ltcgHarvesting · taxEngine.js',
    demoKey: 'roth',
    breakdown(ctx) {
      const p = ctx.plan;
      const buf = Math.max(0, Number(p?.strategy?.irmaaBuffer) || 0);
      const isMfj = Boolean(p?.household?.includeSpouse);
      const t1 = isMfj ? 218000 : 109000;
      const t2 = isMfj ? 274000 : 137000;
      const pAge = Number(p?.household?.primary?.age) || 55;
      const sAge = Number(p?.household?.spouse?.age) || pAge;
      const lookbackAge = isMfj ? Math.max(pAge, sAge) : pAge;
      const yrsTo63 = Math.max(0, 63 - lookbackAge);
      const lookbackYr = getCurrentYear() + yrsTo63;
      return {
        tag: `2026 ${isMfj ? 'MFJ' : 'Single'} · Live Cushion: ${fmtMoney(buf)}`,
        rows: [
          { label: 'Tier 1 IRMAA Cliff (Base)', value: fmtMoney(t1) },
          { label: `Effective Tier 1 Cap (−${fmtMoney(buf)} Buffer)`, value: fmtMoney(Math.max(0, t1 - buf)), cls: 'total' },
          { label: `Tier 2 Cap (−${fmtMoney(buf)} Buffer)`, value: fmtMoney(Math.max(0, t2 - buf)) },
          { label: 'Age 63 Lookback Window Begins', value: yrsTo63 === 0 ? 'Active Now (≥63)' : `${lookbackYr} (in ${yrsTo63} yrs)`, cls: 'sub' },
        ],
        notes: [
          { text: `Crossing Tier 1 by $1 costs ${isMfj ? '$2,297/yr (both spouses)' : '$1,148/yr'}; Tier 2 costs ${isMfj ? '$5,770/yr' : '$2,885/yr'}.`, ok: false },
        ],
      };
    },
  },

  'term-aca-cliff': {
    title: 'ACA 400% FPL Cliff & Subsidy Buffer',
    category: 'Pre-65 Healthcare',
    tldr: 'Under 2026 baseline law (post-enhanced PTC expiration), earning just $1 above 400% of the Federal Poverty Level forfeits 100% of your ACA health insurance subsidy—often costing $12,000–$22,000/yr.',
    meaning:
      'ACA MAGI counts regular AGI plus tax-exempt municipal interest and untaxed Social Security. Below 400% of the prior-year Federal Poverty Level ($84,600 for a 2-person household; $132,000 for 4), Affordable Care Act premiums are capped at ~2.1%–9.96% of income. Above 400%, subsidies drop immediately to $0 and you pay the full unsubsidized age-rated 3:1 premium. Enabling ACA Cliff Guard trims voluntary Roth conversions to stay below 400% FPL minus your ACA safety buffer ($2,000 default).',
    rules:
      'Official 2026 HHS FPL = $15,960 + $5,680/person (higher in AK/HI). ACA Cliff Guard limits voluntary Roth conversions (shown in ACA Room (<65))—it never blocks salaries or required living draws.',
    basis: 'calcAcaAnnualCost() & computeRothHeadroom() · taxEngine.js',
    demoKey: 'medicare',
    breakdown(ctx) {
      const p = ctx.plan;
      const buf = Math.max(0, Number(p?.strategy?.acaBuffer ?? 2000));
      const deps = (p?.household?.dependents || []).length;
      const hhSize = 1 + (p?.household?.includeSpouse ? 1 : 0) + deps;
      const fpl100 = 15960 + Math.max(0, hhSize - 1) * 5680;
      const fpl400 = fpl100 * 4;
      return {
        tag: `HH Size ${hhSize} · 2026 HHS Guidelines`,
        rows: [
          { label: `400% FPL Hard Subsidy Cliff`, value: fmtMoney(fpl400) },
          { label: `Cliff Guard Target (−${fmtMoney(buf)} Buffer)`, value: fmtMoney(Math.max(0, fpl400 - buf)), cls: 'total' },
          { label: 'Pre-65 Roth Conversion Guard', value: p?.strategy?.acaCliffGuard ? 'ON (Capped under cliff)' : 'OFF (Uncapped)', cls: 'sub' },
        ],
      };
    },
  },

  'term-qcd': {
    title: 'Qualified Charitable Distributions (Age 70½ QCDs)',
    category: 'Tax & RMDs',
    tldr: 'Donate directly from your Traditional IRA to qualified 501(c)(3) charities starting at exact age 70½—satisfying RMDs dollar-for-dollar with $0 added to AGI or MAGI.',
    meaning:
      'Normally, taking an IRA distribution and donating cash increases your AGI first (which can push more Social Security into taxation, increase IRMAA surcharges, and waste charitable deductions if you take the Standard Deduction). A QCD bypasses Form 1040 AGI completely, reduces future RMDs, and stacks on top of your Standard Deduction.',
    rules:
      'Must be at least age 70½ on the distribution date (not merely turning 70½ later in the year); annual IRS cap starts at $108,000+ per spouse (indexed for inflation); funds must go directly from custodian to charity (not via a Donor-Advised Fund).',
    basis: 'simulation.js · QCD RMD offset before AGI calculation',
    demoKey: 'roth',
    breakdown(ctx) {
      const qcd = Number(ctx.plan?.strategy?.qcdAnnual) || 0;
      const startAge = Number(ctx.plan?.strategy?.qcdStartAge) || 71;
      return {
        tag: 'IRS IRC §408(d)(8)',
        rows: [
          { label: 'Your Planned Annual QCD', value: qcd > 0 ? `${fmtMoney(qcd)}/yr` : '$0/yr (Inactive)', cls: 'total' },
          { label: 'Starts at Age', value: `Age ${Math.max(71, startAge)} (must be ≥ 70½)` },
          { label: 'MAGI / IRMAA / SS Torpedo Impact', value: '$0 (Excluded from AGI)', cls: 'sub' },
        ],
      };
    },
  },

  'term-rbg': {
    title: 'Risk-Based Guardrails (Total-Risk Spending)',
    category: 'Withdrawal Strategy',
    tldr: 'Replaces rigid 4% rules with live Monte Carlo survival probability triggers: spend more today when your future Social Security & mortgage payoffs improve safety, and trim only discretionary extras if a severe bear hits.',
    meaning:
      'Traditional Guyton-Klinger guardrails look only at your raw withdrawal rate—forcing early retirees to underspend before Social Security starts at 67–70. Risk-Based Guardrails calculate exact portfolio dollar thresholds each year corresponding to an Upper Prosperity trigger (default 95% survival → give yourself a raise) and Lower Preservation trigger (default 60% → trim only discretionary spending while protecting your Essential Floor).',
    rules:
      'Pairs cleanly with any Account Drawdown Order and the 3-Bucket Cash Shield. Essential Living Floor protection ensures core housing, food, utilities, and healthcare are never cut.',
    basis: 'analyzeRiskBasedGuardrails() · riskGuardrails.js',
    demoKey: 'goal_risk_guardrails',
  },

  'term-three-bucket': {
    title: '3-Bucket Downturn Cash Shield',
    category: 'Sequence-of-Returns Defense',
    tldr: 'Holds ~2 years of portfolio shortfalls in safe Cash/T-Bills so whenever stocks drop >5% in a bear market, spending pulls strictly from Cash—never selling equities at a loss.',
    meaning:
      'Sequence-of-Returns Risk occurs when forced equity sales early in retirement permanently shrink your share count right before a market rebound. In down years (< −5% equity return), Meridian pauses stock liquidations, spends from Bucket 1 Cash, and refills Cash back toward 2 years of spending during recovery years.',
    rules:
      'Independent of how much you spend (Fixed or Guardrails) and which tax bucket order you use. Works alongside a 5-Yr Bond Tent.',
    basis: 'simulation.js · 3-Bucket bear-market buffer logic',
    demoKey: 'goal_crash_proof',
  },

  'term-bond-tent': {
    title: '5-Year Retirement Bond Tent',
    category: 'Sequence-of-Returns Defense',
    tldr: 'Temporarily boosts safe Bonds around retirement Day 1 (reducing equity exposure in the fragile 5-year window) and gradually glides back up once you survive early sequence risk.',
    meaning:
      'Your highest lifetime sensitivity to a market crash is the 5 years right before and after retirement ("retirement red zone"). Adding a +10% to +20% Bond Tent during those peak years softens crashes like 1966 or 2000, then slowly re-risks back toward your long-term equity target so late-life inflation doesn’t erode purchasing power.',
    rules:
      'Pairs well with the 5-Yr Pre-Retire Glide ramp and Bucket-1 Shortfall Guardrails.',
    basis: 'getGlideEquityPct() · simulation.js',
    demoKey: 'goal_crash_proof',
  },

  'term-bucket1': {
    title: 'Bucket-1 Shortfall-Years Guardrail (5–8 Yr Buffer)',
    category: 'Portfolio Construction',
    tldr: 'Measures how many years of net portfolio spending your combined Bonds + Cash cover, keeping safe assets in a healthy 5–8 year band rather than over-allocating to low-yield cash.',
    meaning:
      'Too few safe years (<5 yrs) exposes you to selling depressed stocks during prolonged recessions; too many safe years (>8 yrs or exceeding the age-stepped Safe/Caution caps) creates inflation drag. Shortfall-Guardrail Rebalancing refills Bonds+Cash up to 7 yrs after recoveries and trims excess above 8 yrs back into equities.',
    rules:
      'Age-stepped safety caps prevent excessive bond/cash bloat pre-65 (≤35% safe / ≤40% caution) while allowing up to ≤40% safe at age 70+.',
    basis: 'analyzeBucket1Readiness() · optimizers.js',
    demoKey: 'withdrawals',
  },

  'term-asset-location': {
    title: 'Asset Location Tax-Alpha Optimizer',
    category: 'Tax Efficiency',
    tldr: 'Keeps your overall portfolio risk unchanged while placing tax-inefficient ordinary-income bonds inside Pre-Tax IRAs and highest-growth equities inside 0%-tax Roth & HSA accounts.',
    meaning:
      'Taxable brokerage bond interest is taxed every year at high ordinary rates, while Roth and HSA growth compounds 100% tax-free forever. Swapping where each asset class sits typically saves +0.25% to +0.45%/yr in lifetime tax drag without changing your total stock/bond mix.',
    rules:
      'Switch "Asset location" to Tax-efficient in Model & Tax Rules to bake this tax-alpha directly into projections, and view exact bucket dollar targets under Withdrawals → Mix & Social Security.',
    basis: 'analyzeAssetLocation() · optimizers.js',
    demoKey: 'withdrawals',
  },

  'term-ltcg-harvest': {
    title: '0% LTCG Tax-Gain Harvesting & Cost Basis %',
    category: 'Brokerage Tax Strategy',
    tldr: 'In low-income years, intentionally sell appreciated brokerage shares inside your 0% federal capital-gains bracket and immediately rebuy them—resetting cost basis higher with $0 federal tax and zero wash-sale wait.',
    meaning:
      'Unlike tax-loss harvesting (which has a 30-day IRS wash-sale lockout), IRS rules let you sell winning shares and buy the exact same ETF back the same day. That permanently raises your Cost Basis % so future withdrawals, unexpected spending spikes, or Medicare years generate far less taxable capital gain. Remember: most states (like CA/NY) still tax LTCG as ordinary income, and gains count toward ACA/IRMAA MAGI.',
    rules:
      '2026 0% federal LTCG bracket covers taxable income up to ~$98,900 MFJ (~$49,450 Single). Meridian automatically pauses harvesting in pre-65 ACA years and caps below IRMAA Tier 1 − buffer at age 63+.',
    basis: 'harvestBrokerageGains() · taxEngine.js',
    demoKey: 'roth',
  },

  'term-hsa-shoebox': {
    title: 'HSA "Receipt Shoebox" ($0-MAGI Bridge)',
    category: 'Early Retirement & ACA',
    tldr: 'Save out-of-pocket medical receipts paid during working years, keep your HSA invested tax-free, and reimburse yourself years later during pre-65 early retirement with $0 tax, $0 penalty, and $0 ACA MAGI.',
    meaning:
      'Because IRS rules set no time limit on when you reimburse past qualified medical expenses incurred after opening your HSA, banked receipts act like a stealth Roth account before age 65. Pulling $20,000 from an HSA Receipt Shoebox buys groceries or health coverage without adding a single dollar to ACA MAGI or endangering 400% FPL subsidies.',
    rules:
      'Requires keeping organized proof of unreimbursed qualified medical bills (never double-dipped via itemized deductions or FSA). Stop making new HSA contributions 6 months before Medicare Part A begins (typically Age 64.5).',
    basis: 'accounts.hsaShoeboxReceipts · simulation.js',
    demoKey: 'medicare',
  },

  'term-heloc-bridge': {
    title: 'HELOC vs. ACA 400% FPL Cliff Arbitrage',
    category: 'Early Retirement & ACA',
    tldr: 'When drawing from taxable IRAs or selling high-gain stock pre-65 would breach 400% FPL and forfeit $15k+ in ACA subsidies, borrowing briefly via HELOC keeps MAGI under the cliff—then repays post-65.',
    meaning:
      'Paying 7.5% interest for 1–3 years on a small $40,000–$60,000 HELOC bridge ($3,000–$4,500 interest) can preserve $14,000–$22,000/yr in tax-free ACA Premium Tax Credits—a huge net arbitrage win for asset-rich, low-MAGI early retirees.',
    rules:
      'Requires available primary home equity and disciplined payoff once Medicare eligibility starts at age 65. Compare net gap health savings vs. cumulative HELOC interest directly on Medicare & LTC.',
    basis: 'analyzeMedicareBridge().helocComparison · optimizers.js',
    demoKey: 'medicare',
  },

  'term-rule-55': {
    title: 'IRS Rule of 55 (Penalty-Free 401k Access)',
    category: 'Early Retirement Access',
    tldr: 'Allows penalty-free withdrawals from your separating employer’s 401(k)/403(b) if you leave that job during or after the calendar year you turn age 55 (age 50 for qualified public safety).',
    meaning:
      'Normally, Traditional 401(k)/IRA withdrawals before age 59½ trigger a 10% federal early-withdrawal penalty (+2.5% in California). Under IRS §72(t)(2)(A)(v), funds left inside the 401(k) of the employer you separate from at age 55+ bypass that penalty completely—still taxed as ordinary income, just penalty-free.',
    rules:
      'Critical pitfall: Do NOT roll that 401(k) into an Individual IRA before age 59½, or you permanently lose Rule of 55 protection! Only applies to the specific separating employer’s plan (unless old 401(k)s were rolled INTO it before separation).',
    basis: 'earlyWithdrawalPenalty() · taxEngine.js',
    demoKey: 'assumptions',
  },

  'term-sepp-72t': {
    title: 'IRC §72(t) SEPP (Substantially Equal Periodic Payments)',
    category: 'Early Retirement Access',
    tldr: 'Avoids the 10% early-withdrawal penalty on any Traditional IRA before age 59½ by committing to fixed annual distributions computed under an IRS-approved formula.',
    meaning:
      'Useful if you left work before 55 or already rolled your 401(k) into an IRA and need penalty-free access before 59½ without building a 5-year Roth Ladder. You pick one of three IRS calculation methods (RMD, Fixed Amortization, or Fixed Annuitization) and pull that exact amount every year.',
    rules:
      'Strict lock-in rule: Payments MUST continue unchanged for 5 full years OR until you reach age 59½—whichever comes LATER. Modifying the schedule early triggers retroactive 10% penalties plus IRS interest on every prior year!',
    basis: 'household.*.sepp72tAnnual · taxEngine.js',
    demoKey: 'assumptions',
  },

  'term-roth-basis': {
    title: 'Roth Ordering Rules, Basis % & 5-Year Conversion Ladder',
    category: 'Early Retirement Access',
    tldr: 'Direct Roth IRA contributions come out 100% tax- and penalty-free at any age; converted Roth dollars require a 5-calendar-year seasoning clock before age 59½ to avoid the 10% penalty.',
    meaning:
      'Under IRS Roth IRA ordering rules, distributions always pull: (1) Regular contributions first (tax/penalty-free anytime), (2) Converted principal FIFO oldest-first (tax-free anytime; penalty-free once 5 tax years have elapsed since Jan 1 of the conversion year, or after 59½), and (3) Earnings last. By converting Pre-Tax IRA funds 5+ years ahead of needing them, early retirees create a rolling pipeline of penalty-free cash.',
    rules:
      'Important distinction: Roth 401(k) withdrawals before 59½ are pro-rated across contributions and taxable/penalized earnings—always roll Roth 401(k) into a Roth IRA before taking early withdrawals.',
    basis: 'accounts.rothBasisPct & rothPolicy="roth_ladder" · simulation.js',
    demoKey: 'roth',
  },

  'term-niit': {
    title: '3.8% Net Investment Income Tax (NIIT)',
    category: 'IRS Surtax',
    tldr: 'An extra 3.8% federal surtax on dividends, interest, capital gains, and net rental profits once MAGI exceeds $250,000 MFJ ($200,000 Single).',
    meaning:
      'Enacted under the ACA, NIIT applies to the LESSER of your Net Investment Income OR the excess of MAGI over $250,000 MFJ ($200,000 Single). Because those $250k/$200k thresholds are statutorily unindexed for inflation, large late-life RMDs or home/rental sales can unexpectedly trigger an extra 3.8% tax on brokerage capital gains and passive rental profits.',
    rules:
      'Taxable IRA distributions & Roth conversions themselves are exempt from the 3.8% tax, BUT they raise your MAGI—pushing brokerage gains, dividends, and rental income above $250k into NIIT!',
    basis: 'computeAnnualTaxes() · taxEngine.js',
    demoKey: 'cashflow',
  },

  'term-ss-torpedo': {
    title: 'Social Security "Tax Torpedo" & Provisional Income',
    category: 'Social Security Taxes',
    tldr: 'Up to 85% of Social Security is untaxed at low incomes—but once Provisional Income crosses $32,000 MFJ ($25,000 Single), every extra $1 of IRA withdrawal/conversion drags $0.50–$0.85 of SS into taxable income.',
    meaning:
      'Provisional Income = Other AGI + Tax-Exempt Interest + 50% of Social Security. Between $32k and $44k MFJ, 50¢ of SS becomes taxable per dollar; above $44k MFJ, 85¢ of SS becomes taxable per dollar until 85% of SS is taxed. Inside that phase-in "torpedo zone", a nominal 12% or 22% bracket effectively acts like a 22.2% or 40.7% marginal rate! Converting Traditional IRAs BEFORE claiming Social Security avoids this torpedo.',
    rules:
      'Provisional Income thresholds ($32k/$44k MFJ; $25k/$34k Single) have NEVER been indexed for inflation since 1984/1993.',
    basis: 'computeTaxableSocialSecurity() · taxEngine.js',
    demoKey: 'roth',
  },

  'term-sec2-heir': {
    title: 'SECURE 2.0 10-Year Heir Rule & §1014 Step-Up in Basis',
    category: 'Estate & Legacy',
    tldr: 'Adult children inheriting Pre-Tax IRAs must empty them within 10 years (often at 32%–37% peak career brackets), whereas Roth IRAs compound tax-free and Brokerage/Real Estate get a 100% tax-free cost-basis reset.',
    meaning:
      'Under IRC §1014, appreciated Taxable Brokerage shares and Real Estate inherited at death receive a full Step-Up in Basis to fair market value—erasing decades of unrealized capital gains and §1250 rental depreciation recapture completely. Meanwhile, inherited Pre-Tax IRAs carry full ordinary income tax at your heirs’ marginal bracket inside 10 years.',
    rules:
      'Paying Roth conversion taxes out of Brokerage or Cash replaces 100%-taxed heir IRA balances with 0%-taxed Roth IRA balances that also grow tax-free for 10 more years after your death.',
    basis: 'heirAfterTax · simulation.js & executionBlueprint.js',
    demoKey: 'goal_heir_legacy',
  },

  'term-sec1250': {
    title: 'Rental §1250 Depreciation Recapture, ROE & §121 Home Exclusion',
    category: 'Real Estate Taxes',
    tldr: 'Selling a depreciated rental triggers a 25% federal "recapture" tax on prior depreciation before capital gains; holding until death erases it via §1014 step-up. Primary homes enjoy a $500k MFJ (§121) gain exclusion.',
    meaning:
      'IRS rules depreciate residential rental buildings (excluding land) over 27.5 years (~3.636%/yr), shielding rental cash flow while you hold. If you sell during your lifetime, accumulated depreciation is taxed up to 25% (Unrecaptured §1250 Gain) plus LTCG, 3.8% NIIT, and state tax. Conversely, holding a debt-free, positive-cash-flow rental until death steps up its basis to 100% market value for heirs. For your Primary Home, IRC §121 excludes up to $500,000 MFJ ($250,000 Single) of capital gain when downsizing after living there 2 of the last 5 years.',
    rules:
      'Inspect Hold Until Death vs. Sell at Retirement vs. Sell at Mortgage Payoff side-by-side in the Execution Blueprint (Section 3). Return on Equity (ROE) = Net Cash Flow ÷ Current Property Equity.',
    basis: 'computeRentalSaleTax() · executionBlueprint.js',
    demoKey: 'action',
  },

  'term-spia-tips': {
    title: 'SPIAs, Exclusion Ratio, Survivor % & TIPS Ladders',
    category: 'Guaranteed Income',
    tldr: 'Convert a lump sum into market-proof lifetime income (SPIA / Pension) or a maturity-matched inflation-protected US Treasury bond ladder (TIPS) covering your essential living floor.',
    meaning:
      'A non-qualified SPIA (purchased with Cash/Brokerage) uses an IRS "exclusion ratio" so only the interest portion (typically 30%–60%) is taxed as ordinary income until basis is recovered, whereas IRA-funded annuities are 100% taxable. Setting Survivor % (e.g., 50% or 100%) continues income if the primary owner dies first. A TIPS ladder buys Treasury Inflation-Protected Securities maturing each year to lock in CPI-adjusted principal.',
    rules:
      'For TIPS ladders in Meridian, select Cola: CPI-linked, End Age = final rung age, and Taxable ≈ 25%.',
    basis: 'annuities engine · simulation.js',
    demoKey: 'assumptions',
  },

  'term-obbba-senior': {
    title: 'OBBBA $6,000 Senior Bonus Deduction & 2030+ Tax Risk',
    category: 'Tax Law',
    tldr: 'The 2025 One Big Beautiful Bill Act (P.L. 119-21) kept permanent lower brackets AND added a $6,000/person ($12,000 couple) senior bonus deduction for ages 65+ through 2028.',
    meaning:
      'Starting in 2025–2028, taxpayers age 65+ receive an extra $6,000 per eligible spouse on top of the regular Standard Deduction + age-65 add-on—phasing out by 6% per dollar above $150,000 MFJ ($75,000 Single) MAGI. Because future Congresses could raise rates or let provisions lapse, "Future federal tax law: +3 pts from 2030" stress-tests your Roth conversion buffer against higher post-2030 brackets.',
    rules:
      'Because the $6k bonus phases out at 6% above $150k MFJ, staying below $150k MAGI during ages 65–68 captures both the bonus deduction and extra effective marginal savings!',
    basis: 'computeStandardDeduction() · taxEngine.js',
    demoKey: 'assumptions',
  },

  'term-spending-smile': {
    title: 'Blanchett Retirement Spending Smile',
    category: 'Expenses',
    tldr: 'Empirically models how retiree spending starts higher in active Go-Go travel years (e.g. 105%), dips during Slow-Go ages 75–84 (88%), and levels off in No-Go years 85+ before healthcare rises.',
    meaning:
      'Rather than assuming real non-healthcare spending rises blindly with inflation forever, Morningstar researcher David Blanchett found real retiree consumption naturally curves down ~1%–2%/yr through mid-retirement before later-life care expenses offset the decline.',
    rules:
      'Switch between "Retirement Spending Smile" and "Flat Real Spending" anytime under My Plan → Tab 3 (Expenses).',
    basis: 'getSpendingSmileMultiplier() · simulation.js',
    demoKey: 'plan',
  },

  'term-widow-trap': {
    title: "Widow(er)'s Tax Trap",
    category: 'Survivor Risk',
    tldr: 'When one spouse passes away, the surviving spouse keeps filing MFJ for that year only—then drops to Single tax brackets and Single Medicare IRMAA cliffs (half as wide!) on nearly the same RMD and investment income.',
    meaning:
      'While the smaller Social Security check stops, large Pre-Tax IRA RMDs, pensions, and dividends continue almost unchanged. At Single brackets, a couple previously paying 22% with Tier 0 Medicare can suddenly jump to 24%–32% marginal rates plus Tier 2–3 IRMAA surcharges.',
    rules:
      'Proactive MFJ Roth conversions in early retirement shrink Pre-Tax IRAs while both spouses are alive and joint brackets are twice as wide.',
    basis: 'analyzeWidowTaxTrap() · optimizers.js',
    demoKey: 'insights',
  },
};

const MATCH_RULES = [
  { key: 'term-irmaa-buffer', re: /irmaa.*(buffer|cushion|cliff|room)|medicare surcharge cushion/i },
  { key: 'term-aca-cliff', re: /400%\s*fpl|aca.*(cliff|buffer|room|guard)|cap pre-65 roth/i },
  { key: 'term-qcd', re: /\bqcd\b|qualified charitable|70[½.]/i },
  { key: 'term-rbg', re: /risk[- ]based guardrail|upper.*trigger|lower.*trigger|essential floor/i },
  { key: 'term-three-bucket', re: /3[- ]bucket|cash shield/i },
  { key: 'term-bond-tent', re: /bond tent|glide/i },
  { key: 'term-bucket1', re: /bucket[- ]?1|shortfall guardrail/i },
  { key: 'term-asset-location', re: /asset location|tax[- ]alpha/i },
  { key: 'term-ltcg-harvest', re: /0%\s*(?:federal\s*)?ltcg|gain harvest|cost basis\s*%|basis\s*%/i },
  { key: 'term-hsa-shoebox', re: /shoebox|unreimbursed.*receipt/i },
  { key: 'term-heloc-bridge', re: /heloc/i },
  { key: 'term-rule-55', re: /rule of 55/i },
  { key: 'term-sepp-72t', re: /72\(t\)|sepp/i },
  { key: 'term-roth-basis', re: /roth.*(contributions|basis|ladder)|roth 401\(k\)/i },
  { key: 'term-niit', re: /\bniit\b|net investment income/i },
  { key: 'term-ss-torpedo', re: /torpedo|provisional income/i },
  { key: 'term-sec2-heir', re: /secure 2\.0|step[- ]up|§?1014/i },
  { key: 'term-sec1250', re: /§?1250|depreciation|recapture|§?121|downsize/i },
  { key: 'term-spia-tips', re: /spia|tips ladder|survivor %|income floor/i },
  { key: 'term-obbba-senior', re: /obbba|senior.*deduction|future federal tax law|higher rates.*\+3/i },
  { key: 'term-spending-smile', re: /spending smile|go-go|slow-go|no-go/i },
  { key: 'term-widow-trap', re: /widow/i },
];

export function matchGlossaryTerm(text, idHint = '') {
  const hay = `${text || ''} ${idHint || ''}`;
  for (const r of MATCH_RULES) {
    if (r.re.test(hay) && TERM_GLOSSARY[r.key]) return TERM_GLOSSARY[r.key];
  }
  return null;
}

export function termInfoBtn(termKey, label = 'Explain this financial term') {
  return `<button type="button" class="term-info-btn" data-term-help="${termKey}" title="${label}" aria-label="${label}">ⓘ</button>`;
}
