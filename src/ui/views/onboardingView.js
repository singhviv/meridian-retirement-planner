import { esc, fmtMoney, fmtCompact } from '../format.js';
import { createBlankPlan, createDemoPlan, getOperatingExpenseTotal } from '../../data/defaults.js';
import { STATE_CODES, STATE_DATA } from '../../data/stateData.js';
import { runProjection } from '../../engine/simulation.js';
import { runMonteCarlo } from '../../engine/monteCarlo.js';
import { analyzeRetirementPhases } from '../../engine/retirementPhases.js';
import { ROTH_POLICIES } from '../../engine/optimizers.js';
import { estimateEarlyRetirementPia } from '../../engine/socialSecurity.js';
import {
  buildHoldingsTemplateCsv,
  parseHoldingsCsv,
  parseHoldingsUpload,
  applyHoldingsSummaryToPlan,
  summarizeHoldings,
  HOLDINGS_TEMPLATE_COPY_URL,
  HOLDINGS_TEMPLATE_DOWNLOAD_XLSX_URL,
} from '../../engine/holdingsTemplate.js';
import { getDemoVideoByKey } from '../../data/demoVideos.js';

const OB_STEPS = [
  { id: 'household', num: 1, title: 'Household & Timeline', sub: 'Ages, partner, dependents & state' },
  { id: 'accounts', num: 2, title: 'Savings Today', sub: 'Balances or air-gapped CSV' },
  { id: 'income', num: 3, title: 'Income, Pensions & SS', sub: 'Paychecks, raises & Social Security' },
  { id: 'expenses', num: 4, title: 'Spending & Home', sub: 'Budget, Prop-13 tax & home equity' },
  { id: 'unlock', num: 5, title: 'Phases & Unlock', sub: 'Strategy, phases & your Overview' },
];

export function renderOnboardingView(root, store) {
  const plan = store.activePlan;
  const step = Math.max(0, Math.min(OB_STEPS.length - 1, Number(store.onboardingStep) || 0));
  const hh = plan.household;
  const acc = plan.accounts;
  const pf = plan.portfolio;
  const prim = plan.realEstate?.primary || {};
  const isDemo = Boolean(store.activeScenario?.isDemo);
  const obTip = (key, aria = 'Explain this input') =>
    `<button type="button" class="ob-tip-btn" data-term-help="${esc(key)}" title="Click or hover for plain-English help" aria-label="${esc(aria)}">?</button>`;

  const stateOpts = (sel) =>
    STATE_CODES.map(
      (c) => `<option value="${c}" ${sel === c ? 'selected' : ''}>${esc(STATE_DATA[c].name)} (${(STATE_DATA[c].rate * 100).toFixed(1)}%)</option>`
    ).join('');

  const totalInvestable =
    (Number(acc.preTax) || 0) +
    (Number(acc.roth) || 0) +
    (Number(acc.brokerage) || 0) +
    (Number(acc.cash) || 0) +
    (Number(acc.hsa) || 0);

  const basisPct =
    acc.brokerageBasisPct != null
      ? Math.round(Number(acc.brokerageBasisPct) || 60)
      : Number(acc.brokerage) > 0
        ? Math.round(((Number(acc.brokerageBasis) || 0) / Number(acc.brokerage)) * 100)
        : 60;

  const baseSpend = (plan.expenses?.buckets || []).reduce((s, b) => {
    const isSynced = b.syncedToPrimary && prim.syncToHousingBucket;
    return s + (isSynced ? getOperatingExpenseTotal(prim.expenseBreakdown) : (Number(b.annual) || 0));
  }, 0);
  const essSum = (plan.expenses?.buckets || []).reduce((s, b) => {
    const isSynced = b.syncedToPrimary && prim.syncToHousingBucket;
    const v = isSynced ? getOperatingExpenseTotal(prim.expenseBreakdown) : (Number(b.annual) || 0);
    return s + (b.essential !== false ? v : 0);
  }, 0);
  const essPct = Math.max(30, Math.min(95, Math.round((essSum / Math.max(1, baseSpend)) * 100) || 65));

  const pensions = (plan.annuities || []).filter((a) => (a.type || 'pension') === 'pension');
  const firstPen = pensions[0] || { annual: 0, startAge: 62, owner: 'Primary', cola: 0.02 };

  const curPct = Math.round(((step + 1) / OB_STEPS.length) * 100);

  let stepBodyHtml = '';
  let nextHintText = '';

  if (step === 0) {
    const isCloudUser = Boolean(store.user);
    stepBodyHtml = `
      <div class="ob-choice-bar">
        <div>
          <strong>${isCloudUser ? (isDemo ? 'Baseline Household Template' : 'Saved Private Plan Active') : (isDemo ? 'Pre-filled with Sample Household (Alex & Maya)' : 'Custom Plan Active')}</strong>
          <div class="muted-sm">${isCloudUser ? 'Review or update your numbers below — changes auto-save privately to your Firestore vault.' : (isDemo ? 'Explore using Alex & Maya’s realistic numbers or clear to enter your own from scratch.' : 'Editing your own personal household numbers — changes auto-save locally.')}</div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-xs ${isDemo ? 'btn-primary' : 'btn-secondary'}" id="ob-use-demo">${isCloudUser ? 'Load Baseline Template' : 'Use Alex &amp; Maya Sample'}</button>
          <button type="button" class="btn btn-xs ${!isDemo ? 'btn-primary' : 'btn-secondary'}" id="ob-start-blank">Start Blank With My Info</button>
        </div>
      </div>

      <div class="form-grid-3" style="margin-top:14px">
        <div class="field" data-help="wizard-household"><label for="ob-p-name">Your First Name</label><input id="ob-p-name" type="text" value="${esc(hh.primary.name)}" /></div>
        <div class="field" data-help="wizard-household"><label for="ob-p-dob">Date of Birth ${obTip('wizard-household')}</label><input id="ob-p-dob" type="date" value="${esc(hh.primary.dob)}" /></div>
        <div class="field" data-help="wizard-household"><label for="ob-p-ret">Target Retire Age ${obTip('wizard-household')}</label><input id="ob-p-ret" type="number" min="40" max="80" value="${hh.primary.retireAge}" /></div>
        <div class="field" data-help="wizard-household"><label for="ob-p-long">Plan Until Age ${obTip('wizard-household')}</label><input id="ob-p-long" type="number" min="75" max="105" value="${hh.primary.longevityAge || 92}" /></div>
        <div class="field" data-help="wizard-filing">
          <label for="ob-filing">Tax Filing Status ${obTip('wizard-filing')}</label>
          <select id="ob-filing">
            <option value="mfj" ${hh.filingStatus === 'mfj' ? 'selected' : ''}>Married Filing Jointly</option>
            <option value="single" ${hh.filingStatus === 'single' ? 'selected' : ''}>Single</option>
          </select>
        </div>
        <div class="field" data-help="wizard-filing"><label for="ob-cur-state">Current Tax State ${obTip('wizard-filing')}</label><select id="ob-cur-state">${stateOpts(hh.state)}</select></div>
        <div class="field" data-help="wizard-filing"><label for="ob-ret-state">Retirement Tax State ${obTip('wizard-filing')}</label><select id="ob-ret-state">${stateOpts(hh.retirementState || hh.state)}</select></div>
      </div>

      <div class="ob-subbox" data-help="wizard-household">
        <label class="check-row">
          <input id="ob-inc-spouse" type="checkbox" ${hh.includeSpouse ? 'checked' : ''} />
          <span><strong>Include Spouse / Partner</strong> (staggered retirement ages, survivor tax protection &amp; combined Social Security)</span>
        </label>
        <div id="ob-spouse-fields" class="form-grid-4" style="margin-top:10px;${hh.includeSpouse ? '' : 'display:none'}">
          <div class="field" data-help="wizard-household"><label for="ob-s-name">Spouse Name</label><input id="ob-s-name" type="text" value="${esc(hh.spouse?.name || 'Spouse')}" /></div>
          <div class="field" data-help="wizard-household"><label for="ob-s-dob">Spouse DOB</label><input id="ob-s-dob" type="date" value="${esc(hh.spouse?.dob || '1979-09-22')}" /></div>
          <div class="field" data-help="wizard-household"><label for="ob-s-ret">Spouse Retire Age</label><input id="ob-s-ret" type="number" min="40" max="80" value="${hh.spouse?.retireAge || 58}" /></div>
          <div class="field" data-help="wizard-household"><label for="ob-s-long">Spouse Plan Age</label><input id="ob-s-long" type="number" min="75" max="105" value="${hh.spouse?.longevityAge || 95}" /></div>
        </div>
      </div>

      <div class="ob-subbox" data-help="wizard-dependents">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div>
            <strong>Dependents / Kids (${(hh.dependents || []).length}) ${obTip('wizard-dependents')}</strong>
            <div class="muted-sm">Includes ACA 400% Federal Poverty Line household sizing &amp; annual support years.</div>
          </div>
          <button type="button" class="btn btn-xs btn-secondary" id="ob-add-dep">+ Add Dependent</button>
        </div>
        ${
          (hh.dependents || []).length
            ? `<div class="ob-dep-list">
                ${hh.dependents
                  .map(
                    (d, i) => `
                  <div class="ob-dep-row">
                    <input class="input-inline" data-ob-dep="${i}" data-field="name" value="${esc(d.name)}" placeholder="Name" />
                    <input class="input-inline" type="number" min="0" max="30" data-ob-dep="${i}" data-field="age" value="${d.age}" title="Current Age" />
                    <input class="input-inline" type="number" min="0" step="1000" data-ob-dep="${i}" data-field="annualCost" value="${d.annualCost || 0}" title="Annual Support ($)" />
                    <input class="input-inline" type="number" min="18" max="30" data-ob-dep="${i}" data-field="supportUntilAge" value="${d.supportUntilAge || 22}" title="Support Until Age" />
                    <button type="button" class="btn btn-xs btn-danger-soft" data-ob-del-dep="${i}">Remove</button>
                  </div>`
                  )
                  .join('')}
               </div>`
            : `<p class="muted-sm" style="margin:6px 0 0">No dependents listed (click + Add Dependent if kids are at home or in college).</p>`
        }
      </div>
    `;
    nextHintText = 'Next (Step 2 of 5): Enter your approximate savings across 401(k), Roth, Taxable Brokerage, Cash & HSA — zero bank logins required.';
  } else if (step === 1) {
    const holdings = Array.isArray(pf.holdings) ? pf.holdings : [];
    const hSum = holdings.length ? summarizeHoldings(holdings) : null;
    stepBodyHtml = `
      <div class="callout callout-blue" style="margin-bottom:14px">
        <strong>Current Total Spendable Nest Egg: ${esc(fmtMoney(totalInvestable))}</strong> · Approximate totals work great here, or expand the Security-First CSV loader below to import ticker-level holdings offline.
      </div>
      <div class="form-grid-3">
        <div class="field" data-help="wizard-pretax"><label for="ob-pretax">Pre-Tax 401(k) / Traditional IRA ($) ${obTip('wizard-pretax')}</label><input id="ob-pretax" type="number" step="5000" min="0" value="${Math.round(acc.preTax || 0)}" /></div>
        <div class="field" data-help="wizard-roth"><label for="ob-roth">Roth IRA / Roth 401(k) ($) ${obTip('wizard-roth')}</label><input id="ob-roth" type="number" step="5000" min="0" value="${Math.round(acc.roth || 0)}" /></div>
        <div class="field" data-help="wizard-brokerage"><label for="ob-brok">Taxable Brokerage ($) ${obTip('wizard-brokerage')}</label><input id="ob-brok" type="number" step="5000" min="0" value="${Math.round(acc.brokerage || 0)}" /></div>
        <div class="field" data-help="wizard-brokerage"><label for="ob-basis-pct">Brokerage Cost Basis (%) ${obTip('wizard-brokerage')}</label><input id="ob-basis-pct" type="number" min="10" max="100" value="${basisPct}" /><span class="field-hint">Already-taxed principal share (e.g., 60%).</span></div>
        <div class="field" data-help="wizard-cash-hsa"><label for="ob-cash">Cash / HYSA / T-Bills ($) ${obTip('wizard-cash-hsa')}</label><input id="ob-cash" type="number" step="5000" min="0" value="${Math.round(acc.cash || 0)}" /></div>
        <div class="field" data-help="wizard-cash-hsa"><label for="ob-hsa">Health Savings Account — HSA ($) ${obTip('wizard-cash-hsa')}</label><input id="ob-hsa" type="number" step="1000" min="0" value="${Math.round(acc.hsa || 0)}" /></div>
      </div>

      <div class="form-grid-3" style="margin-top:12px">
        <div class="field" data-help="plan-mix"><label for="ob-eq-pct">Current Equities (%)</label><input id="ob-eq-pct" type="number" min="0" max="100" value="${Math.round(pf.currentEquityPct ?? 75)}" /></div>
        <div class="field" data-help="plan-mix"><label for="ob-bd-pct">Current Bonds (%)</label><input id="ob-bd-pct" type="number" min="0" max="100" value="${Math.round(pf.currentBondPct ?? 20)}" /></div>
        <div class="field" data-help="plan-mix"><label for="ob-cs-pct">Current Cash (%)</label><input id="ob-cs-pct" type="number" min="0" max="100" value="${Math.round(pf.currentCashPct ?? 5)}" /></div>
      </div>

      <details class="ob-subbox" id="ob-csv-details" data-help="wizard-csv" ${holdings.length ? 'open' : ''}>
        <summary style="cursor:pointer;font-weight:700">🔒 Optional: Import From Google Sheets or Excel (Zero Passwords) ${obTip('wizard-csv')}</summary>
        <p class="muted-sm" style="margin:6px 0 8px"><strong>Step 1 — Get a private copy:</strong> Open your own Google Sheet (live <code>=GOOGLEFINANCE</code> prices) or download Excel.<br/><strong>Step 2 — Bring it back (auto-applies):</strong> Press <code>Ctrl+A → Ctrl+C</code> in your sheet and paste below, or upload <code>.xlsx</code> / <code>.csv</code> directly.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center">
          <a class="btn btn-xs btn-secondary" id="ob-copy-gsheet" href="${HOLDINGS_TEMPLATE_COPY_URL}" target="_blank" rel="noopener noreferrer">📑 1. Make Google Sheet Copy ↗</a>
          <a class="btn btn-xs btn-secondary" id="ob-dl-csv" href="${HOLDINGS_TEMPLATE_DOWNLOAD_XLSX_URL}" target="_blank" rel="noopener noreferrer" download="Family-Assets-Snapshot-Copy.xlsx">↓ 1. Download Excel Copy (.xlsx)</a>
          <label class="btn btn-xs btn-primary" style="cursor:pointer;margin:0">
            ↑ 2. Upload .xlsx / .csv
            <input type="file" id="ob-csv-file" accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none" />
          </label>
          <button type="button" class="btn btn-xs btn-secondary" id="ob-fill-sample-csv">Test Sample</button>
        </div>
        <textarea id="ob-csv-text" rows="3" style="width:100%;font-family:var(--mono);font-size:12px" placeholder="Fastest (no file export): In your Google Sheet or Excel copy, press Ctrl+A → Ctrl+C, then paste (Ctrl+V) here — balances &amp; mix apply automatically!"></textarea>
        <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button type="button" class="btn btn-xs btn-secondary" id="ob-parse-csv">Apply Pasted Rows</button>
          <span id="ob-csv-status" class="muted-sm">${hSum ? `✓ Loaded &amp; applied ${holdings.length} holdings (${hSum.allocationPct.equityPct}% Eq / ${hSum.allocationPct.bondPct}% Bond / ${hSum.allocationPct.cashPct}% Cash · Est. Return ${hSum.impliedNominalReturnPct}%)` : ''}</span>
        </div>
      </details>
    `;
    nextHintText = 'Next (Step 3 of 5): Add your current salaries, annual raises, employer pensions & Social Security benefits. Only 2 steps left until Overview unlocks.';
  } else if (step === 2) {
    const salRaisePct = ((Number(hh.primary.salaryGrowth) ?? 0.03) * 100).toFixed(1);
    const estAime = estimateEarlyRetirementPia({
      avgIndexedSalaryAnnual: Math.min(176100, Math.round(Number(hh.primary.salary) || 140000)),
      workingYears: 22,
      claimAge: hh.primary.ssClaimAge,
    });
    stepBodyHtml = `
      <div class="form-grid-2">
        <div class="field" data-help="wizard-salary-growth"><label for="ob-p-sal">${esc(hh.primary.name)}'s Current Salary ($/yr) ${obTip('wizard-salary-growth')}</label><input id="ob-p-sal" type="number" step="5000" min="0" value="${Math.round(hh.primary.salary || 0)}" /></div>
        <div class="field" data-help="wizard-salary-growth"><label for="ob-sal-growth">Expected Annual Wage Growth (%) ${obTip('wizard-salary-growth')}</label><input id="ob-sal-growth" type="number" step="0.5" min="0" max="12" value="${salRaisePct}" /><span class="field-hint">Annual salary raise while working (pre-retirement FICA only applies during working years).</span></div>
        <div class="field" data-help="wizard-ss"><label for="ob-p-ss">${esc(hh.primary.name)} Social Security at 67 ($/mo) ${obTip('wizard-ss')}</label><input id="ob-p-ss" type="number" step="50" min="0" value="${Math.round(hh.primary.ssFraMonthly || 0)}" /></div>
        <div class="field" data-help="wizard-ss"><label for="ob-p-ss-age">${esc(hh.primary.name)} Target Claim Age (62–70) ${obTip('wizard-ss')}</label><input id="ob-p-ss-age" type="number" min="62" max="70" value="${hh.primary.ssClaimAge || 67}" /></div>
        ${
          hh.includeSpouse
            ? `
            <div class="field" data-help="wizard-salary-growth"><label for="ob-s-sal">${esc(hh.spouse.name)}'s Current Salary ($/yr)</label><input id="ob-s-sal" type="number" step="5000" min="0" value="${Math.round(hh.spouse.salary || 0)}" /></div>
            <div class="field" data-help="wizard-ss"><label for="ob-s-ss">${esc(hh.spouse.name)} Social Security at 67 ($/mo) ${obTip('wizard-ss')}</label><input id="ob-s-ss" type="number" step="50" min="0" value="${Math.round(hh.spouse.ssFraMonthly || 0)}" /></div>
            <div class="field" data-help="wizard-ss"><label for="ob-s-ss-age">${esc(hh.spouse.name)} Target Claim Age (62–70)</label><input id="ob-s-ss-age" type="number" min="62" max="70" value="${hh.spouse.ssClaimAge || 67}" /></div>`
            : ''
        }
      </div>

      <div class="ob-subbox" data-help="wizard-pension">
        <strong>Employer / State Pension (Optional) ${obTip('wizard-pension')}</strong>
        <div class="form-grid-3" style="margin-top:8px">
          <div class="field" data-help="wizard-pension"><label for="ob-pen-amt">Annual Pension ($/yr, 0 if none)</label><input id="ob-pen-amt" type="number" step="1000" min="0" value="${Math.round(firstPen.annual || 0)}" /></div>
          <div class="field" data-help="wizard-pension"><label for="ob-pen-age">Pension Start Age</label><input id="ob-pen-age" type="number" min="45" max="80" value="${Number(firstPen.startAge) || 62}" /></div>
          ${
            hh.includeSpouse
              ? `<div class="field" data-help="wizard-pension"><label for="ob-pen-owner">Recipient</label><select id="ob-pen-owner"><option value="Primary" ${firstPen.owner !== 'Spouse' ? 'selected' : ''}>${esc(hh.primary.name)}</option><option value="Spouse" ${firstPen.owner === 'Spouse' ? 'selected' : ''}>${esc(hh.spouse.name)}</option></select></div>`
              : ''
          }
        </div>
      </div>

      <details class="ob-subbox" data-help="wizard-ss">
        <summary style="cursor:pointer;font-weight:700">How to Get Accurate Early-Retirement SS Numbers (ssa.gov Guide + 35-Yr AIME Tool) ${obTip('wizard-ss')}</summary>
        <p class="muted-sm" style="margin:6px 0">1) Sign in at <a href="https://www.ssa.gov/myaccount/" target="_blank" rel="noopener noreferrer">ssa.gov/myaccount ↗</a> → open the Retirement Calculator → set <strong>Future Annual Salary to $0</strong> after stopping work → copy Age 67 Monthly Benefit above.</p>
        <div class="form-grid-3" style="align-items:end;margin-top:8px">
          <div class="field"><label for="ob-aime-avg">Or Estimate: Avg Indexed Salary ($/yr)</label><input id="ob-aime-avg" type="number" min="0" max="176100" step="2500" value="${Math.min(176100, Math.round(Number(hh.primary.salary) || 140000))}" /></div>
          <div class="field"><label for="ob-aime-yrs">Working Years (out of 35)</label><input id="ob-aime-yrs" type="number" min="1" max="35" step="1" value="22" /></div>
          <div class="field">
            <label>35-Yr Bend-Point PIA Estimate</label>
            <div style="display:flex;gap:8px;align-items:center">
              <strong id="ob-aime-out">${esc(fmtMoney(estAime.fraMonthlyPia))}/mo</strong>
              <button type="button" class="btn btn-xs btn-secondary" id="ob-aime-apply">Apply to ${esc(hh.primary.name)}</button>
            </div>
          </div>
        </div>
      </details>
    `;
    nextHintText = 'Next (Step 4 of 5): Set your annual retirement spending budget, property-tax inflation cap & home equity — only 1 final step left before Overview unlocks!';
  } else if (step === 3) {
    const cpiPctStr = ((plan.expenses?.inflationRate ?? 0.026) * 100).toFixed(1);
    const hcPctStr = ((plan.expenses?.healthcareInflation ?? 0.052) * 100).toFixed(1);
    const propTaxPctStr =
      plan.expenses?.propertyTaxInflation != null && Number.isFinite(Number(plan.expenses.propertyTaxInflation))
        ? (Number(plan.expenses.propertyTaxInflation) * 100).toFixed(1)
        : '';
    const rentals = plan.realEstate?.rentals || [];

    stepBodyHtml = `
      <div class="form-grid-2">
        <div class="field" data-help="wizard-spending"><label for="ob-spend">Annual Retirement Spending ($/yr, Today's $) ${obTip('wizard-spending')}</label><input id="ob-spend" type="number" step="2000" min="12000" value="${Math.round(baseSpend || 100000)}" /><span class="field-hint">Excludes income taxes &amp; ACA/Medicare premiums (Meridian calculates those on top).</span></div>
        <div class="field" data-help="wizard-spending"><label for="ob-ess-pct">Essential Share (% — bills, housing, food) ${obTip('wizard-spending')}</label><input id="ob-ess-pct" type="number" min="30" max="95" value="${essPct}" /><span class="field-hint">Remaining ${100 - essPct}% is flexible travel, dining &amp; gifting.</span></div>
        <div class="field" data-help="wizard-prop-tax"><label for="ob-cpi">General CPI Inflation (%/yr) ${obTip('wizard-prop-tax')}</label><input id="ob-cpi" type="number" step="0.1" min="1" max="8" value="${cpiPctStr}" /></div>
        <div class="field" data-help="wizard-prop-tax"><label for="ob-hc-cpi">Healthcare Inflation (%/yr) ${obTip('wizard-prop-tax')}</label><input id="ob-hc-cpi" type="number" step="0.1" min="2" max="10" value="${hcPctStr}" /></div>
        <div class="field" data-help="wizard-prop-tax"><label for="ob-prop-cpi">Property Tax Inflation (% · optional e.g. 2.0 CA Prop-13) ${obTip('wizard-prop-tax')}</label><input id="ob-prop-cpi" type="number" step="0.1" min="0" max="8" placeholder="Same as CPI (${cpiPctStr}%)" value="${propTaxPctStr}" /></div>
      </div>

      <div class="ob-subbox" data-help="plan-primary-home">
        <strong>Primary Home &amp; Real Estate</strong>
        <div class="form-grid-2" style="margin-top:8px">
          <div class="field"><label for="ob-home-val">Primary Home Market Value ($)</label><input id="ob-home-val" type="number" step="10000" min="0" value="${Math.round(prim.marketValue || 0)}" /></div>
          <div class="field"><label for="ob-home-debt">Remaining Mortgage Balance ($)</label><input id="ob-home-debt" type="number" step="5000" min="0" value="${Math.round(prim.mortgageBalance || 0)}" /></div>
        </div>
        <p class="muted-sm" style="margin:8px 0 0">
          ${rentals.length ? `${rentals.length} rental propert${rentals.length === 1 ? 'y' : 'ies'} currently configured — refine Zillow links, rent growth, &amp; P&amp;I anytime inside <strong>My Plan → Home &amp; Rentals</strong> once unlocked.` : 'You can add rental properties or granular expense categories anytime inside <strong>My Plan</strong> once unlocked.'}
        </p>
      </div>
    `;
    nextHintText = 'Next (Step 5 of 5 — Final Step): Choose how to fund Roth conversions, review your detected Retirement Phases & see what unlocks on Overview!';
  } else {
    const previewProj = runProjection(plan);
    let previewScore = 85;
    try {
      previewScore = runMonteCarlo(plan, { trials: 70 })?.successRate ?? 85;
    } catch {}
    const phRes = analyzeRetirementPhases(plan, previewProj, { successRate: previewScore });
    const scoreCls = previewScore >= 85 ? 'badge-green' : previewScore >= 70 ? 'badge-amber' : 'badge-red';
    const target75 = Math.round(plan.strategy?.targetPreTaxAt75 ?? 200000);

    stepBodyHtml = `
      <div class="form-grid-3">
        <div class="field" data-help="wizard-roth-source">
          <label for="ob-roth-pol">Roth Conversion Strategy ${obTip('wizard-roth-source')}</label>
          <select id="ob-roth-pol">
            ${ROTH_POLICIES.map((p) => `<option value="${p.id}" ${plan.strategy?.rothPolicy === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field" data-help="wizard-roth-source">
          <label for="ob-roth-src">Pay Roth Conversion Tax From ${obTip('wizard-roth-source')}</label>
          <select id="ob-roth-src">
            <option value="brokerage" ${plan.strategy?.rothTaxSource === 'brokerage' ? 'selected' : ''}>Taxable Brokerage / Cash (Maximize Roth)</option>
            <option value="ira" ${plan.strategy?.rothTaxSource === 'ira' ? 'selected' : ''}>Withhold From 401(k)/IRA (Shrink RMDs Faster)</option>
          </select>
        </div>
        <div class="field" data-help="wizard-target75">
          <label for="ob-target75">Target 401(k) @ Age 75 ($) ${obTip('wizard-target75')}</label>
          <input id="ob-target75" type="number" step="25000" min="0" value="${target75}" />
        </div>
      </div>

      <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:10px" data-help="wizard-guardrails-glide">
        <label class="check-row"><input id="ob-guardrails" type="checkbox" ${(plan.strategy?.spendingPolicy || 'risk_based_guardrails') === 'risk_based_guardrails' ? 'checked' : ''} /> <span><strong>Risk-Based Spending Guardrails</strong></span></label>
        <label class="check-row"><input id="ob-aca-guard" type="checkbox" ${plan.strategy?.acaCliffGuard ? 'checked' : ''} /> <span><strong>Protect Pre-65 ACA Subsidies</strong> (400% FPL cap)</span></label>
        <label class="check-row"><input id="ob-rev-glide" type="checkbox" ${pf.reverseGlideOnFloor ? 'checked' : ''} /> <span><strong>Reverse Glide Path</strong> (shift equities up once SS/pension floor met)</span></label>
        ${obTip('wizard-guardrails-glide', 'Explain Guardrails, ACA Cliff & Reverse Glide Path')}
      </div>

      <div class="callout callout-blue" style="margin-top:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
          <strong>Your Initial Plan Score &amp; Detected Retirement Phases</strong>
          <span class="badge ${scoreCls}" style="font-size:13px">${previewScore}% Plan Success · Age-75 Pre-Tax Est: ${esc(fmtCompact(phRes.preTaxAt75Real))}</span>
        </div>
        <div class="muted-sm" style="margin-bottom:8px">${esc(phRes.headlinePlainEnglish)}</div>
        <div class="ob-phases-mini">
          ${phRes.phases
            .map(
              (ph, idx) => `
            <div class="ob-phase-chip">
              <strong>Phase ${idx + 1}: ${esc(ph.title)}</strong> <span>(${esc(ph.kicker)})</span>
              <div class="muted-sm">${esc(ph.decision)}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="ob-unlock-preview">
        <div class="ob-unlock-title">🔓 Step-by-Step Reveal: We’ll Start With Your Overview First</div>
        <p class="muted-sm" style="margin:2px 0 10px">Instead of crowding your screen all at once, we unfold workspaces gradually as you explore:</p>
        <div class="ob-unlock-grid">
          <div class="ob-unlock-tile">
            <strong>1. Now → Overview &amp; My Plan</strong>
            <span>See your Retirement Phases Roadmap, Plan Score &amp; tweak toggles (<strong>Today's $ ↔ Future $</strong>, <strong>Hover Help ?</strong>, <strong>Formula fx</strong>).</span>
          </div>
          <div class="ob-unlock-tile">
            <strong>2. Next → Optimize</strong>
            <span>Unfold when ready to tune Roth 401(k) tax-withholding, Reverse Glide Path, Shortfall Guardrails &amp; Widow’s Trap.</span>
          </div>
          <div class="ob-unlock-tile">
            <strong>3. Then → Explore &amp; Stress</strong>
            <span>Unfold to inspect year-by-year Cash Flow &amp; Taxes and run crash scenarios in Stress Test Lab.</span>
          </div>
          <div class="ob-unlock-tile">
            <strong>4. Finally → Action Center</strong>
            <span>Unfold to export your personalized PDF/Google Doc Blueprint &amp; track upcoming key dates.</span>
          </div>
        </div>
      </div>
    `;
    nextHintText = 'First up: your Overview & Phases Roadmap (you can unfold Optimize, Explore & Action Center one by one from there, or replay anytime via ?wizard=1).';
  }

  const stepDemoKey = step === 4 ? 'roth' : 'plan';
  const stepDemo = getDemoVideoByKey(stepDemoKey);

  root.innerHTML = `
    <div class="ob-shell" id="guided-onboarding-view">
      <div class="ob-head" data-help="wizard-guide">
        <div>
          <span class="badge badge-blue">STEP ${step + 1} OF ${OB_STEPS.length} · GUIDED SETUP</span>
          <h1 class="ob-title">Let’s Build Your Retirement Plan Step by Step</h1>
          <p class="ob-subtitle">Start with plain-English basics first — then we’ll unfold <strong>Overview</strong>, <strong>Optimize</strong>, and deeper tools one stage at a time.</p>
        </div>
        <div class="btn-row" style="flex-wrap:wrap">
          <button type="button" class="btn btn-sm ${store.hoverHelp ? 'btn-primary' : 'btn-secondary'}" id="ob-toggle-hover-help" data-help="wizard-guide" title="Turn on Hover Help to point at any field box for a plain-English explanation">
            💡 Hover Help: ${store.hoverHelp ? 'ON' : 'OFF'}
          </button>
          <a class="btn btn-sm btn-secondary watch-demo-btn" id="ob-watch-demo" href="${esc(stepDemo.url)}" data-demo-key="${esc(stepDemoKey)}" title="Watch a narrated laser-pointer video walkthrough (plus all 19 Page & Goal demos)">
            ▶ Watch Demo
          </a>
          ${
            store.onboardingCompleted
              ? `<button type="button" class="btn btn-sm btn-secondary" id="ob-back-overview">← Back to Overview</button>`
              : `<button type="button" class="btn btn-sm btn-ghost" id="ob-skip">Skip Wizard → Overview</button>`
          }
        </div>
      </div>

      <div class="ob-help-tip-strip" data-help="wizard-guide">
        <span>${store.hoverHelp ? '💡 <strong>Hover Help is ON:</strong> Move your cursor (or tap on phone) over any input box below to inspect what it does and real examples.' : '💬 Unfamiliar with any term? Hover or click any <strong>?</strong> badge, toggle <strong>💡 Hover Help</strong> above, or click <strong>▶ Watch Demo</strong> for a step-by-step narrated walkthrough.'}</span>
      </div>

      <div class="ob-progress-track" aria-hidden="true">
        <div class="ob-progress-fill" style="width:${curPct}%"></div>
      </div>

      <div class="ob-stepper" role="tablist" aria-label="Onboarding Steps">
        ${OB_STEPS.map(
          (st, i) => `
          <button type="button" role="tab" class="ob-step-pill ${i === step ? 'active' : i < step ? 'done' : ''}" data-ob-step="${i}" aria-selected="${i === step}">
            <span class="ob-step-num">${i < step ? '✓' : st.num}</span>
            <div>
              <div class="ob-step-lbl">${esc(st.title)}</div>
              <div class="ob-step-sub">${esc(st.sub)}</div>
            </div>
          </button>`
        ).join('')}
      </div>

      <section class="card ob-card">
        <div class="card-header" style="margin-bottom:10px">
          <div>
            <h2 class="card-title">Step ${step + 1}: ${esc(OB_STEPS[step].title)}</h2>
            <p class="card-subtitle">${esc(OB_STEPS[step].sub)}</p>
          </div>
        </div>
        ${stepBodyHtml}
      </section>

      <div class="ob-footer">
        <div class="ob-next-hint">${esc(nextHintText)}</div>
        <div class="ob-footer-btns">
          <button type="button" class="btn btn-secondary" id="ob-prev" ${step === 0 ? 'disabled' : ''}>← Previous</button>
          ${
            step < OB_STEPS.length - 1
              ? `<button type="button" class="btn btn-primary" id="ob-next">Save &amp; Continue to Step ${step + 2} →</button>`
              : `<button type="button" class="btn btn-ghost btn-sm" id="ob-unlock-all">Unlock All Screens Now</button>
                 <button type="button" class="btn btn-primary btn-lg" id="ob-finish">🚀 Show My Overview →</button>`
          }
        </div>
      </div>
    </div>
  `;

  // Persist inputs from the currently visible step into store.activePlan
  const persistCurrentStep = () => {
    store.mutateActivePlan((p) => {
      if (step === 0) {
        p.household.primary.name = root.querySelector('#ob-p-name')?.value.trim() || 'Primary';
        p.household.primary.dob = root.querySelector('#ob-p-dob')?.value || p.household.primary.dob;
        p.household.primary.retireAge = Math.max(40, Math.min(80, Number(root.querySelector('#ob-p-ret')?.value) || 60));
        p.household.primary.longevityAge = Math.max(75, Math.min(105, Number(root.querySelector('#ob-p-long')?.value) || 92));
        p.household.filingStatus = root.querySelector('#ob-filing')?.value || 'mfj';
        const oldState = p.household.state;
        p.household.state = root.querySelector('#ob-cur-state')?.value || oldState;
        p.household.retirementState = root.querySelector('#ob-ret-state')?.value || p.household.state;
        p.household.includeSpouse = Boolean(root.querySelector('#ob-inc-spouse')?.checked);
        if (p.household.includeSpouse) {
          p.household.spouse.name = root.querySelector('#ob-s-name')?.value.trim() || 'Spouse';
          p.household.spouse.dob = root.querySelector('#ob-s-dob')?.value || p.household.spouse.dob;
          p.household.spouse.retireAge = Math.max(40, Math.min(80, Number(root.querySelector('#ob-s-ret')?.value) || 58));
          p.household.spouse.longevityAge = Math.max(75, Math.min(105, Number(root.querySelector('#ob-s-long')?.value) || 95));
        }
      } else if (step === 1) {
        p.accounts.preTax = Math.max(0, Number(root.querySelector('#ob-pretax')?.value) || 0);
        p.accounts.roth = Math.max(0, Number(root.querySelector('#ob-roth')?.value) || 0);
        p.accounts.brokerage = Math.max(0, Number(root.querySelector('#ob-brok')?.value) || 0);
        const bp = Math.max(10, Math.min(100, Number(root.querySelector('#ob-basis-pct')?.value) || 60));
        p.accounts.brokerageBasisPct = bp;
        p.accounts.brokerageBasis = Math.round(p.accounts.brokerage * (bp / 100));
        p.accounts.cash = Math.max(0, Number(root.querySelector('#ob-cash')?.value) || 0);
        p.accounts.hsa = Math.max(0, Number(root.querySelector('#ob-hsa')?.value) || 0);
        p.portfolio.currentEquityPct = Math.max(0, Math.min(100, Number(root.querySelector('#ob-eq-pct')?.value) ?? 75));
        p.portfolio.currentBondPct = Math.max(0, Math.min(100, Number(root.querySelector('#ob-bd-pct')?.value) ?? 20));
        p.portfolio.currentCashPct = Math.max(0, Math.min(100, Number(root.querySelector('#ob-cs-pct')?.value) ?? 5));
      } else if (step === 2) {
        p.household.primary.salary = Math.max(0, Number(root.querySelector('#ob-p-sal')?.value) || 0);
        const raise = Math.max(0, Math.min(12, Number(root.querySelector('#ob-sal-growth')?.value) ?? 3)) / 100;
        p.household.primary.salaryGrowth = raise;
        p.household.primary.ssFraMonthly = Math.max(0, Number(root.querySelector('#ob-p-ss')?.value) || 0);
        p.household.primary.ssClaimAge = Math.max(62, Math.min(70, Number(root.querySelector('#ob-p-ss-age')?.value) || 67));
        if (p.household.includeSpouse) {
          p.household.spouse.salary = Math.max(0, Number(root.querySelector('#ob-s-sal')?.value) || 0);
          p.household.spouse.salaryGrowth = raise;
          p.household.spouse.ssFraMonthly = Math.max(0, Number(root.querySelector('#ob-s-ss')?.value) || 0);
          p.household.spouse.ssClaimAge = Math.max(62, Math.min(70, Number(root.querySelector('#ob-s-ss-age')?.value) || 67));
        }
        const penAmt = Math.max(0, Number(root.querySelector('#ob-pen-amt')?.value) || 0);
        const penAge = Math.max(45, Math.min(80, Number(root.querySelector('#ob-pen-age')?.value) || 62));
        const penOwner = root.querySelector('#ob-pen-owner')?.value || 'Primary';
        p.annuities = Array.isArray(p.annuities) ? p.annuities : [];
        const penIdx = p.annuities.findIndex((a) => (a.type || 'pension') === 'pension');
        if (penAmt > 0) {
          if (penIdx >= 0) {
            p.annuities[penIdx].annual = penAmt;
            p.annuities[penIdx].startAge = penAge;
            p.annuities[penIdx].owner = penOwner;
          } else {
            p.annuities.push({
              id: `pen_${Date.now()}`,
              name: 'Employer / State Pension',
              type: 'pension',
              owner: penOwner,
              annual: penAmt,
              startAge: penAge,
              endAge: 0,
              cola: 0.02,
              survivorPct: 50,
              taxablePct: 100,
              purchasePrice: 0,
              fundFrom: 'cash',
            });
          }
        } else if (penIdx >= 0) {
          p.annuities.splice(penIdx, 1);
        }
      } else if (step === 3) {
        const totalSpend = Math.max(12000, Number(root.querySelector('#ob-spend')?.value) || 80000);
        const essRatio = Math.max(0.3, Math.min(0.95, (Number(root.querySelector('#ob-ess-pct')?.value) || 65) / 100));
        const oldTotal = (p.expenses?.buckets || []).reduce((s, b) => s + (Number(b.annual) || 0), 0);
        if (Math.abs(totalSpend - oldTotal) > 500 || !(p.expenses?.buckets || []).length) {
          p.realEstate.primary.syncToHousingBucket = false;
          const essAmt = Math.round(totalSpend * essRatio);
          const discAmt = Math.max(0, totalSpend - essAmt);
          p.expenses.buckets = [
            { id: 'ob_ess', name: 'Core Living, Housing & Healthcare', annual: essAmt, essential: true },
            { id: 'ob_disc', name: 'Travel, Dining & Lifestyle', annual: discAmt, essential: false },
          ];
        }
        p.expenses.inflationRate = Math.max(1, Math.min(8, Number(root.querySelector('#ob-cpi')?.value) || 2.6)) / 100;
        p.expenses.healthcareInflation = Math.max(2, Math.min(10, Number(root.querySelector('#ob-hc-cpi')?.value) || 5.2)) / 100;
        const propRaw = (root.querySelector('#ob-prop-cpi')?.value || '').trim();
        p.expenses.propertyTaxInflation = propRaw ? Math.max(-2, Math.min(10, parseFloat(propRaw) || 0)) / 100 : null;
        p.realEstate.primary.marketValue = Math.max(0, Number(root.querySelector('#ob-home-val')?.value) || 0);
        p.realEstate.primary.mortgageBalance = Math.max(0, Number(root.querySelector('#ob-home-debt')?.value) || 0);
      } else if (step === 4) {
        p.strategy.rothPolicy = root.querySelector('#ob-roth-pol')?.value || p.strategy.rothPolicy;
        p.strategy.rothTaxSource = root.querySelector('#ob-roth-src')?.value || p.strategy.rothTaxSource || 'brokerage';
        p.strategy.targetPreTaxAt75 = Math.max(0, Number(root.querySelector('#ob-target75')?.value) ?? 200000);
        p.strategy.spendingPolicy = root.querySelector('#ob-guardrails')?.checked ? 'risk_based_guardrails' : 'fixed';
        p.strategy.acaCliffGuard = Boolean(root.querySelector('#ob-aca-guard')?.checked);
        p.portfolio.reverseGlideOnFloor = Boolean(root.querySelector('#ob-rev-glide')?.checked);
      }
    }, { silent: true });
  };

  // Step 0 helpers
  root.querySelector('#ob-use-demo')?.addEventListener('click', () => {
    const sc = store.activeScenario;
    if (sc) sc.isDemo = true;
    store.mutateActivePlan((p) => {
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, createDemoPlan());
    }, { immediate: true });
  });
  root.querySelector('#ob-start-blank')?.addEventListener('click', async () => {
    if (store.canEdit) {
      await store.resetActiveToBlank();
    }
  });
  root.querySelector('#ob-inc-spouse')?.addEventListener('change', (e) => {
    const box = root.querySelector('#ob-spouse-fields');
    if (box) box.style.display = e.target.checked ? '' : 'none';
  });
  root.querySelector('#ob-add-dep')?.addEventListener('click', () => {
    persistCurrentStep();
    store.mutateActivePlan((p) => {
      p.household.dependents.push({
        id: `dep_${Date.now()}`,
        name: `Child ${p.household.dependents.length + 1}`,
        age: 10,
        annualCost: 12000,
        supportUntilAge: 22,
      });
    }, { immediate: true });
  });
  root.querySelectorAll('[data-ob-dep]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const idx = parseInt(el.getAttribute('data-ob-dep'), 10);
      const field = el.getAttribute('data-field');
      store.mutateActivePlan((p) => {
        const d = p.household.dependents[idx];
        if (!d) return;
        d[field] = field === 'name' ? e.target.value : parseFloat(e.target.value) || 0;
      }, { silent: true });
    });
  });
  root.querySelectorAll('[data-ob-del-dep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.getAttribute('data-ob-del-dep'), 10);
      store.mutateActivePlan((p) => { p.household.dependents.splice(idx, 1); }, { immediate: true });
    });
  });

  // Step 2 CSV / TSV / XLSX helpers
  const applyObParsed = (parsed) => {
    const stEl = root.querySelector('#ob-csv-status');
    if (!parsed?.holdings?.length) {
      if (stEl) stEl.textContent = 'No valid holding rows with balances > $0 found. Make sure Total Balance ($) or Shares & Price are filled.';
      return;
    }
    store.mutateActivePlan((p) => {
      applyHoldingsSummaryToPlan(p, parsed);
    }, { immediate: true });
  };
  const applyObCsv = (csvText) => applyObParsed(parseHoldingsCsv(csvText || ''));
  root.querySelector('#ob-dl-csv')?.addEventListener('click', () => {
    const stEl = root.querySelector('#ob-csv-status');
    if (stEl) stEl.textContent = 'Downloading your own .xlsx copy. Edit offline, then upload the .xlsx directly (no CSV export needed!).';
  });
  root.querySelector('#ob-copy-gsheet')?.addEventListener('click', () => {
    const stEl = root.querySelector('#ob-csv-status');
    if (stEl) stEl.textContent = 'Opening Google Sheets "Make a copy". Fill your rows, then press Ctrl+A → Ctrl+C and paste into the box above (auto-applies!).';
  });
  root.querySelector('#ob-csv-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseHoldingsUpload(file);
      applyObParsed(parsed);
    } catch (err) {
      const stEl = root.querySelector('#ob-csv-status');
      if (stEl) stEl.textContent = err?.message || 'Could not read file. Try exporting .csv or pasting from Google Sheets.';
    }
  });
  root.querySelector('#ob-csv-text')?.addEventListener('paste', () => {
    setTimeout(() => {
      const val = root.querySelector('#ob-csv-text')?.value || '';
      if (val.trim()) applyObCsv(val);
    }, 20);
  });
  root.querySelector('#ob-fill-sample-csv')?.addEventListener('click', () => {
    const ta = root.querySelector('#ob-csv-text');
    if (ta) ta.value = buildHoldingsTemplateCsv(store.activePlan);
    const stEl = root.querySelector('#ob-csv-status');
    if (stEl) stEl.textContent = 'Sample rows filled — click "Apply Pasted Rows" to test.';
  });
  root.querySelector('#ob-parse-csv')?.addEventListener('click', () => {
    applyObCsv(root.querySelector('#ob-csv-text')?.value || '');
  });

  // Step 2 AIME live calc
  const refreshObAime = () => {
    const avg = parseFloat(root.querySelector('#ob-aime-avg')?.value) || 0;
    const yrs = parseFloat(root.querySelector('#ob-aime-yrs')?.value) || 1;
    const est = estimateEarlyRetirementPia({ avgIndexedSalaryAnnual: avg, workingYears: yrs });
    const out = root.querySelector('#ob-aime-out');
    if (out) out.textContent = `${fmtMoney(est.fraMonthlyPia)}/mo`;
    return est;
  };
  root.querySelector('#ob-aime-avg')?.addEventListener('input', refreshObAime);
  root.querySelector('#ob-aime-yrs')?.addEventListener('input', refreshObAime);
  root.querySelector('#ob-aime-apply')?.addEventListener('click', () => {
    const est = refreshObAime();
    const ssInp = root.querySelector('#ob-p-ss');
    if (ssInp) ssInp.value = String(est.fraMonthlyPia);
    store.mutateActivePlan((p) => { p.household.primary.ssFraMonthly = est.fraMonthlyPia; }, { silent: true });
  });

  // Help & Navigation buttons
  root.querySelector('#ob-toggle-hover-help')?.addEventListener('click', () => {
    persistCurrentStep();
    store.toggleHoverHelp();
  });
  root.querySelectorAll('[data-ob-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      persistCurrentStep();
      store.setOnboardingStep(parseInt(btn.getAttribute('data-ob-step'), 10));
    });
  });
  root.querySelector('#ob-prev')?.addEventListener('click', () => {
    persistCurrentStep();
    store.setOnboardingStep(step - 1);
  });
  root.querySelector('#ob-next')?.addEventListener('click', () => {
    persistCurrentStep();
    store.setOnboardingStep(step + 1);
  });
  root.querySelector('#ob-finish')?.addEventListener('click', () => {
    persistCurrentStep();
    store.completeOnboarding({ goToView: 'overview', showUnlockBanner: true, stage: 1 });
  });
  root.querySelector('#ob-unlock-all')?.addEventListener('click', () => {
    persistCurrentStep();
    store.advanceUnlockStage(4, { goToView: 'overview', showUnlockBanner: true });
  });
  root.querySelector('#ob-skip')?.addEventListener('click', () => {
    persistCurrentStep();
    store.completeOnboarding({ goToView: 'overview', showUnlockBanner: true, stage: 1 });
  });
  root.querySelector('#ob-back-overview')?.addEventListener('click', () => {
    persistCurrentStep();
    store.setActiveView('overview');
  });
}
