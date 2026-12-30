import { esc, fmtCompact, fmtMoney } from '../format.js';
import { STATE_CODES, STATE_DATA, getStateInfo } from '../../data/stateData.js';
import { getAgeFromDob, getRmdStartAge, BASE_YEAR } from '../../data/taxTables2026.js';
import {
  CUSTOM_BUCKET_PRESETS,
  buildZillowUrl,
  getBucketOwnerOptions,
  getEffectiveAccounts,
  getOperatingExpenseTotal,
  getRentalNetCashFlow,
  reconcileBreakdownToTotal,
} from '../../data/defaults.js';
import { getAnnualSsBenefit, estimateEarlyRetirementPia } from '../../engine/socialSecurity.js';
import {
  buildHoldingsTemplateCsv,
  parseHoldingsCsv,
  parseHoldingsUpload,
  applyHoldingsSummaryToPlan,
  summarizeHoldings,
  HOLDINGS_TEMPLATE_COPY_URL,
  HOLDINGS_TEMPLATE_DOWNLOAD_XLSX_URL,
} from '../../engine/holdingsTemplate.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { renderAssumptionsView } from './assumptionsView.js';
import { termInfoBtn } from '../termGlossary.js';

const PLAN_TABS = [
  { id: 'household', label: '1. Household & Location', help: 'tab-household' },
  { id: 'income', label: '2. Income & Social Security', help: 'tab-income' },
  { id: 'expenses', label: '3. Expenses & Aging', help: 'tab-expenses' },
  { id: 'accounts', label: '4. Accounts & Mix', help: 'tab-accounts' },
  { id: 'realestate', label: '5. Home & Rental Properties', help: 'tab-realestate' },
];

let _holdingsPasteOpen = false;

export function renderPlanView(root, store) {
  const plan = store.activePlan;
  const isStreamlined = store.uxMode !== 'classic';
  const tabs = isStreamlined
    ? [...PLAN_TABS, { id: 'assumptions', label: '6. Model & Tax Rules', help: 'tab-assumptions' }]
    : PLAN_TABS;
  const rawTab = store.activePlanTab || 'household';
  const activeTab = tabs.some((t) => t.id === rawTab) ? rawTab : 'household';
  const eff = getEffectiveAccounts(plan);
  const demo = getDemoVideoForView('plan', activeTab);

  const rentalNetTotal = (plan.realEstate.rentals || []).reduce(
    (sum, r) => sum + getRentalNetCashFlow(r, BASE_YEAR).netNow,
    0
  );
  const passiveTotal = (plan.otherIncome || []).reduce((sum, inc) => sum + (Number(inc.annual) || 0), 0);
  const baseSpend = (plan.expenses.buckets || []).reduce((sum, b) => {
    const val = b.syncedToPrimary && plan.realEstate.primary.syncToHousingBucket
      ? getOperatingExpenseTotal(plan.realEstate.primary.expenseBreakdown)
      : Number(b.annual) || 0;
    return sum + val;
  }, 0);
  const hasCoreInputs = Boolean(plan.household?.primary?.dob && eff.totalInvestable > 0 && baseSpend > 0);

  let tabHtml = '';
  if (activeTab === 'household') tabHtml = renderHouseholdTab(plan);
  else if (activeTab === 'income') tabHtml = renderIncomeTab(plan);
  else if (activeTab === 'expenses') tabHtml = renderExpensesTab(plan, rentalNetTotal, passiveTotal, baseSpend);
  else if (activeTab === 'accounts') tabHtml = renderAccountsTab(plan, eff);
  else if (activeTab === 'assumptions') tabHtml = '<div id="plan-assumptions-slot"></div>';
  else tabHtml = renderRealEstateTab(plan);

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">${isStreamlined ? 'My Plan' : 'Your Financial Plan'}</h1>
        <p class="view-subtitle">Enter lump-sum figures — zero bank account linking required. Changes auto-save privately to your account.</p>
        <div class="summary-chips">
          <span class="badge badge-green">Portfolio: ${esc(fmtCompact(eff.totalInvestable))}</span>
          <span class="badge badge-blue">Rental &amp; Passive: ${esc(fmtMoney(rentalNetTotal + passiveTotal))}/yr</span>
          <span class="badge">Base Spend: ${esc(fmtMoney(baseSpend))}/yr</span>
          ${isStreamlined ? `<span class="badge ${hasCoreInputs ? 'badge-green' : 'badge-amber'}">${hasCoreInputs ? '✓ Core Inputs Ready' : 'Finish Core Inputs'}</span>` : ''}
        </div>
      </div>
      <div class="btn-row">
        ${isStreamlined ? '<button type="button" class="btn btn-secondary" id="plan-open-wizard">⚡ Quick Setup Wizard</button>' : ''}
        ${demo.url ? `<a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" data-demo-key="${esc(demo.key || 'plan')}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>` : ''}
      </div>
    </div>

    ${
      isStreamlined && store.unlockStage === 1
        ? `
      <div class="ov-tour-strip" id="plan-stage-nudge" style="margin-bottom:12px">
        <span>🧭 <strong>Stage 1 of 4 Unlocked (Overview &amp; My Plan):</strong> Done refining your inputs?</span>
        <div class="btn-row">
          <button type="button" class="btn btn-xs btn-primary" id="plan-unlock-next" data-next-stage="2" data-next-view="optimize">✨ Next: Unfold Optimize (Roth &amp; Guardrails) →</button>
          <button type="button" class="btn btn-xs btn-ghost" id="plan-unlock-all">Unlock All</button>
        </div>
      </div>`
        : ''
    }

    <div class="tab-bar" role="tablist">
      ${tabs.map(
        (t) => `<button type="button" role="tab" class="tab-btn ${activeTab === t.id ? 'active' : ''}" data-plan-tab="${t.id}" data-help="${t.help}">${esc(t.label)}<span class="hh-q">?</span></button>`
      ).join('')}
    </div>

    <div id="plan-tab-content">${tabHtml}</div>
  `;

  root.querySelector('#plan-open-wizard')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('meridian:open-wizard', { detail: { startBlank: false } }));
  });
  root.querySelector('#plan-unlock-next')?.addEventListener('click', () => {
    store.advanceUnlockStage(2, { goToView: 'optimize' });
  });
  root.querySelector('#plan-unlock-all')?.addEventListener('click', () => {
    store.advanceUnlockStage(4, { goToView: 'plan' });
  });

  root.querySelectorAll('[data-plan-tab]').forEach((btn) => {
    btn.addEventListener('click', () => store.setActivePlanTab(btn.getAttribute('data-plan-tab')));
  });

  if (activeTab === 'assumptions') {
    const slot = root.querySelector('#plan-assumptions-slot');
    if (slot) renderAssumptionsView(slot, store, { embedded: true });
    return;
  }

  bindPlanTabEvents(root, store, activeTab);
}

function renderHouseholdTab(plan) {
  const hh = plan.household;
  const curSt = getStateInfo(hh.state);
  const retSt = getStateInfo(hh.retirementState);
  const pAge = getAgeFromDob(hh.primary.dob);
  const sAge = getAgeFromDob(hh.spouse.dob);

  const stateOptions = (selected) =>
    STATE_CODES.map(
      (c) => `<option value="${c}" ${selected === c ? 'selected' : ''}>${esc(STATE_DATA[c].name)} (${(STATE_DATA[c].rate * 100).toFixed(1)}%)</option>`
    ).join('');

  return `
    <div class="card" data-calc="plan-location">
      <div class="card-header">
        <div>
          <h2 class="card-title">Location &amp; Filing Status</h2>
          <p class="card-subtitle">Drives state income tax, Social Security exemptions, ACA poverty lines, and local nursing-home costs.</p>
        </div>
      </div>
      <div class="form-grid-4">
        <div class="field">
          <label for="hh-state">Current US State</label>
          <select id="hh-state">${stateOptions(hh.state)}</select>
          <span class="field-hint">${esc(curSt.notes)}</span>
        </div>
        <div class="field">
          <label for="hh-ret-state">Planned Retirement State</label>
          <select id="hh-ret-state">${stateOptions(hh.retirementState)}</select>
          <span class="field-hint">${hh.retirementState === hh.state ? 'Same as current state (change to model relocation tax savings).' : esc(retSt.notes)}</span>
        </div>
        <div class="field">
          <label for="hh-filing">Tax Filing Status</label>
          <select id="hh-filing">
            <option value="mfj" ${hh.filingStatus === 'mfj' ? 'selected' : ''}>Married Filing Jointly</option>
            <option value="single" ${hh.filingStatus === 'single' ? 'selected' : ''}>Single</option>
          </select>
        </div>
        <div class="field">
          <label for="hh-heir-rate">Dependents' Marginal Tax Rate (Inherited IRA)</label>
          <select id="hh-heir-rate">
            ${[0.12, 0.22, 0.24, 0.32, 0.35, 0.37]
              .map(
                (r) => `<option value="${r}" ${Math.abs(hh.heirMarginalRate - r) < 0.005 ? 'selected' : ''}>${Math.round(r * 100)}% Federal Bracket</option>`
              )
              .join('')}
          </select>
          <span class="field-hint">Used for SECURE 2.0 10-year inherited Pre-Tax IRA valuation.</span>
        </div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card" data-calc="plan-person">
        <div class="card-header">
          <div>
            <h2 class="card-title">Primary Person (${esc(hh.primary.name)})</h2>
            <p class="card-subtitle">Age ${pAge} · SECURE 2.0 RMD starts at Age ${getRmdStartAge(hh.primary.dob)}</p>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field"><label>First Name</label><input type="text" data-bind="household.primary.name" value="${esc(hh.primary.name)}" /></div>
          <div class="field"><label>Date of Birth</label><input type="date" data-bind="household.primary.dob" value="${esc(hh.primary.dob)}" /></div>
          <div class="field"><label>Target Retirement Age</label><input type="number" min="45" max="75" data-bind-num="household.primary.retireAge" value="${hh.primary.retireAge}" /></div>
          <div class="field"><label>Plan Through Age (Longevity)</label><input type="number" min="70" max="105" data-bind-num="household.primary.longevityAge" value="${hh.primary.longevityAge}" /></div>
        </div>
      </div>

      <div class="card" data-calc="plan-person">
        <div class="card-header">
          <div>
            <h2 class="card-title">Spouse / Partner ${hh.includeSpouse ? `(${esc(hh.spouse.name)})` : ''}</h2>
            <p class="card-subtitle">${hh.includeSpouse ? `Age ${sAge} · SECURE 2.0 RMD starts at Age ${getRmdStartAge(hh.spouse.dob)}` : 'Single-person plan active'}</p>
          </div>
          <label class="check-row"><input type="checkbox" id="hh-include-spouse" ${hh.includeSpouse ? 'checked' : ''} /> Include Spouse</label>
        </div>
        ${
          hh.includeSpouse
            ? `
            <div class="form-grid-2">
              <div class="field"><label>First Name</label><input type="text" data-bind="household.spouse.name" value="${esc(hh.spouse.name)}" /></div>
              <div class="field"><label>Date of Birth</label><input type="date" data-bind="household.spouse.dob" value="${esc(hh.spouse.dob)}" /></div>
              <div class="field"><label>Target Retirement Age</label><input type="number" min="45" max="75" data-bind-num="household.spouse.retireAge" value="${hh.spouse.retireAge}" /></div>
              <div class="field"><label>Plan Through Age (Longevity)</label><input type="number" min="70" max="105" data-bind-num="household.spouse.longevityAge" value="${hh.spouse.longevityAge}" /></div>
            </div>
          `
            : `<p class="muted-sm">Toggle "Include Spouse" above to add a partner's ages, salary, Social Security, and Widow's Tax Trap modeling.</p>`
        }
      </div>
    </div>

    <div class="card" data-calc="plan-dependents">
      <div class="card-header">
        <div>
          <h2 class="card-title">Dependents</h2>
          <p class="card-subtitle">Tracks child support costs, ACA household size, and college/support-end milestones.</p>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="btn-add-dep">+ Add Dependent</button>
      </div>
      ${
        hh.dependents.length
          ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Name</th><th>Current Age</th><th>Annual Support ($)</th><th>Support Until Age</th><th></th></tr></thead>
              <tbody>
                ${hh.dependents
                  .map(
                    (d, idx) => `
                  <tr>
                    <td><input class="input-inline" data-dep="${idx}" data-field="name" value="${esc(d.name)}" /></td>
                    <td><input class="input-inline" type="number" min="0" max="40" data-dep="${idx}" data-field="age" value="${d.age}" /></td>
                    <td><input class="input-inline" type="number" min="0" step="500" data-dep="${idx}" data-field="annualCost" value="${d.annualCost}" /></td>
                    <td><input class="input-inline" type="number" min="18" max="35" data-dep="${idx}" data-field="supportUntilAge" value="${d.supportUntilAge}" /></td>
                    <td><button type="button" class="btn btn-xs btn-danger-soft" data-del-dep="${idx}">Remove</button></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total (${hh.dependents.length} dependent${hh.dependents.length === 1 ? '' : 's'})</td>
                  <td>—</td>
                  <td><strong>${esc(fmtMoney(hh.dependents.reduce((s, d) => s + (Number(d.annualCost) || 0), 0)))}/yr</strong></td>
                  <td>—</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>`
          : `<p class="muted-sm">No dependents added yet. Click "+ Add Dependent" to include children or supported family members.</p>`
      }
    </div>
  `;
}

function renderIncomeTab(plan) {
  const hh = plan.household;
  const rentals = plan.realEstate.rentals || [];
  const otherInc = plan.otherIncome || [];
  const pSsYr = getAnnualSsBenefit(hh.primary.ssFraMonthly, hh.primary.ssClaimAge);
  const sSsYr = hh.includeSpouse ? getAnnualSsBenefit(hh.spouse.ssFraMonthly, hh.spouse.ssClaimAge) : 0;

  return `
    <div class="card" data-calc="plan-rental-income">
      <div class="card-header">
        <div>
          <h2 class="card-title">Synced Rental Property Income</h2>
          <p class="card-subtitle">Two-way synced with Tab 5 (Home &amp; Rental Properties) so rental cash flow is never double-counted.</p>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="btn-jump-tab5">Edit Property Details &amp; Zillow →</button>
      </div>
      ${
        rentals.length
          ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Property</th><th>Gross Monthly Rent ($)</th><th>Rent Growth (%/yr)</th><th>Annual OpEx ($)</th><th>Annual Mortgage P&amp;I ($)</th><th class="num">Net Cash Flow Now</th><th class="num">Post-Payoff Net</th></tr></thead>
              <tbody>
                ${rentals
                  .map((r, idx) => {
                    const cf = getRentalNetCashFlow(r, BASE_YEAR);
                    const rentGrowthPct = ((r.rentGrowthRate != null && Number.isFinite(Number(r.rentGrowthRate)) ? Number(r.rentGrowthRate) : 0) * 100).toFixed(1);
                    return `
                      <tr>
                        <td><strong>${esc(r.name)}</strong></td>
                        <td><input class="input-inline" type="number" min="0" step="50" data-rent-sync="${idx}" data-field="grossMonthlyRent" value="${r.grossMonthlyRent}" /></td>
                        <td><input class="input-inline" style="width:76px" type="number" min="-5" max="15" step="0.5" data-rent-sync-pct="${idx}" data-field="rentGrowthRate" value="${rentGrowthPct}" title="Annual gross rent growth % (0 = flat nominal rent)" /></td>
                        <td><input class="input-inline" type="number" min="0" step="200" data-rent-opex="${idx}" value="${Math.round(cf.opex)}" /></td>
                        <td><input class="input-inline" type="number" min="0" step="200" data-rent-mortpi="${idx}" value="${Math.round(Number(r.expenseBreakdown?.mortgagePI) || 0)}" /></td>
                        <td class="num"><strong style="color:${cf.netNow >= 0 ? 'var(--accent)' : 'var(--red)'}">${esc(fmtMoney(cf.netNow))}/yr</strong></td>
                        <td class="num">${esc(fmtMoney(cf.netPostPayoff))}/yr</td>
                      </tr>`;
                  })
                  .join('')}
              </tbody>
              ${(() => {
                let totGrossMo = 0;
                let totOpex = 0;
                let totMortPi = 0;
                let totNetNow = 0;
                let totPost = 0;
                for (const r of rentals) {
                  const cf = getRentalNetCashFlow(r, BASE_YEAR);
                  totGrossMo += Number(r.grossMonthlyRent) || 0;
                  totOpex += Math.round(cf.opex);
                  totMortPi += Math.round(Number(r.expenseBreakdown?.mortgagePI) || 0);
                  totNetNow += cf.netNow;
                  totPost += cf.netPostPayoff;
                }
                return `
              <tfoot>
                <tr>
                  <td>Total (${rentals.length} propert${rentals.length === 1 ? 'y' : 'ies'})</td>
                  <td>${esc(fmtMoney(totGrossMo))}/mo</td>
                  <td>—</td>
                  <td>${esc(fmtMoney(totOpex))}/yr</td>
                  <td>${esc(fmtMoney(totMortPi))}/yr</td>
                  <td class="num">${esc(fmtMoney(totNetNow))}/yr</td>
                  <td class="num">${esc(fmtMoney(totPost))}/yr</td>
                </tr>
              </tfoot>`;
              })()}
            </table>
          </div>`
          : `<p class="muted-sm">No rental properties configured yet. Add them in Tab 5 (Home &amp; Rental Properties).</p>`
      }
    </div>

    <div class="card" data-calc="plan-passive-income">
      <div class="card-header">
        <div>
          <h2 class="card-title">Other Passive &amp; Retirement Income Streams</h2>
          <p class="card-subtitle">Model consulting, advisory retainers, pensions, annuities, or municipal bonds with custom tax treatment.</p>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="btn-add-income">+ Add Income Stream</button>
      </div>
      ${
        otherInc.length
          ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Stream Name</th><th>Annual ($)</th><th>Start Age</th><th>End Age</th><th>Growth (%)</th><th>Tax Treatment</th><th></th></tr></thead>
              <tbody>
                ${otherInc
                  .map(
                    (inc, idx) => `
                  <tr>
                    <td><input class="input-inline" data-inc="${idx}" data-field="name" value="${esc(inc.name)}" /></td>
                    <td><input class="input-inline" type="number" min="0" step="500" data-inc="${idx}" data-field="annual" value="${inc.annual}" /></td>
                    <td><input class="input-inline" type="number" min="30" max="100" data-inc="${idx}" data-field="startAge" value="${inc.startAge}" /></td>
                    <td><input class="input-inline" type="number" min="30" max="105" data-inc="${idx}" data-field="endAge" value="${inc.endAge}" /></td>
                    <td><input class="input-inline" type="number" step="0.5" data-inc-pct="${idx}" value="${((inc.growthRate || 0) * 100).toFixed(1)}" /></td>
                    <td>
                      <select class="input-inline" data-inc="${idx}" data-field="taxType">
                        <option value="ordinary" ${inc.taxType === 'ordinary' ? 'selected' : ''}>Ordinary Income</option>
                        <option value="ltcg" ${inc.taxType === 'ltcg' ? 'selected' : ''}>LTCG / Qual Div</option>
                        <option value="taxFree" ${inc.taxType === 'taxFree' ? 'selected' : ''}>Tax-Free (Muni)</option>
                      </select>
                    </td>
                    <td><button type="button" class="btn btn-xs btn-danger-soft" data-del-inc="${idx}">Remove</button></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total (${otherInc.length} stream${otherInc.length === 1 ? '' : 's'})</td>
                  <td>${esc(fmtMoney(otherInc.reduce((s, inc) => s + (Number(inc.annual) || 0), 0)))}/yr</td>
                  <td>—</td>
                  <td>—</td>
                  <td>—</td>
                  <td>—</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>`
          : `<p class="muted-sm">No non-rental passive income streams yet.</p>`
      }
    </div>

    ${(() => {
      const pensions = (plan.annuities || [])
        .map((a, origIdx) => ({ a, origIdx }))
        .filter((x) => (x.a.type || 'pension') === 'pension');
      const totPen = pensions.reduce((s, x) => s + (Number(x.a.annual) || 0), 0);
      return `
      <div class="card" data-calc="plan-pensions">
        <div class="card-header">
          <div>
            <h2 class="card-title">Employer &amp; State Pensions</h2>
            <p class="card-subtitle">Dedicated defined-benefit pensions (separate from temporary consulting income). Lifetime pensions count toward your guaranteed floor for <strong>Reverse Glide Path</strong> triggers.</p>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-add-pension">+ Add Pension</button>
        </div>
        ${
          pensions.length
            ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Pension Name</th><th>Recipient</th><th>Annual Benefit ($)</th><th>Start Age</th><th>Annual Raise %</th><th>Survivor %</th><th></th></tr></thead>
                <tbody>
                  ${pensions
                    .map(
                      ({ a, origIdx }) => `
                    <tr>
                      <td><input class="input-inline" data-pen="${origIdx}" data-field="name" value="${esc(a.name || 'Employer Pension')}" /></td>
                      <td>
                        <select class="input-inline" data-pen="${origIdx}" data-field="owner">
                          <option value="Primary" ${(a.owner || 'Primary') === 'Primary' ? 'selected' : ''}>${esc(hh.primary.name)}</option>
                          ${hh.includeSpouse ? `<option value="Spouse" ${a.owner === 'Spouse' ? 'selected' : ''}>${esc(hh.spouse.name)}</option>` : ''}
                        </select>
                      </td>
                      <td><input class="input-inline" type="number" min="0" step="500" data-pen="${origIdx}" data-field="annual" value="${Math.round(Number(a.annual) || 0)}" /></td>
                      <td><input class="input-inline" type="number" min="45" max="90" data-pen="${origIdx}" data-field="startAge" value="${Number(a.startAge) || 65}" /></td>
                      <td><input class="input-inline" type="number" min="0" max="8" step="0.5" data-pen-pct="${origIdx}" data-field="cola" value="${((Number(a.cola) || 0) * 100).toFixed(1)}" /></td>
                      <td><input class="input-inline" type="number" min="0" max="100" step="10" data-pen="${origIdx}" data-field="survivorPct" value="${Math.round(Number(a.survivorPct) ?? 100)}" /></td>
                      <td><button type="button" class="btn btn-xs btn-danger-soft" data-del-pen="${origIdx}">Remove</button></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total (${pensions.length} pension${pensions.length === 1 ? '' : 's'})</td>
                    <td>—</td>
                    <td>${esc(fmtMoney(totPen))}/yr</td>
                    <td>—</td>
                    <td>—</td>
                    <td>—</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>`
            : `<p class="muted-sm">No employer or state pensions configured. Click <strong>+ Add Pension</strong> if either spouse receives a defined-benefit pension.</p>`
        }
      </div>`;
    })()}

    <div class="grid-2">
      <div class="card" data-calc="plan-salary-ss">
        <div class="card-header">
          <div>
            <h2 class="card-title">${esc(hh.primary.name)}: Salary, Savings &amp; Social Security</h2>
            <p class="card-subtitle">Estimated SS at Age ${hh.primary.ssClaimAge}: <strong>${esc(fmtMoney(pSsYr / 12))}/mo</strong> (${esc(fmtMoney(pSsYr))}/yr · COLA: ${plan.strategy?.ssColaMode === 'custom' ? `${((Number(plan.strategy.ssColaRate) || 0) * 100).toFixed(1)}%` : 'CPI-indexed'})</p>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field"><label>Current Annual Salary ($)</label><input type="number" step="1000" data-bind-num="household.primary.salary" value="${hh.primary.salary}" /></div>
          <div class="field"><label for="inc-p-wage-growth">Expected Wage Growth (%/yr)</label><input type="number" step="0.5" min="0" max="12" id="inc-p-wage-growth" value="${((Number(hh.primary.salaryGrowth) ?? 0.03) * 100).toFixed(1)}" /></div>
          <div class="field"><label>Pre-Tax 401(k)/IRA Contrib ($/yr)</label><input type="number" step="500" data-bind-num="household.primary.contribPreTax" value="${hh.primary.contribPreTax}" /></div>
          <div class="field"><label>Employer Match ($/yr)</label><input type="number" step="500" data-bind-num="household.primary.employerMatch" value="${hh.primary.employerMatch}" /></div>
          <div class="field"><label>Roth Contrib ($/yr)</label><input type="number" step="500" data-bind-num="household.primary.contribRoth" value="${hh.primary.contribRoth}" /></div>
          <div class="field"><label>Taxable Brokerage Savings ($/yr)</label><input type="number" step="500" data-bind-num="household.primary.contribBrokerage" value="${hh.primary.contribBrokerage}" /></div>
          <div class="field"><label>HSA Contribution ($/yr)</label><input type="number" step="100" data-bind-num="household.primary.contribHsa" value="${hh.primary.contribHsa}" /></div>
          <div class="field"><label>SS Estimate at FRA 67 ($/mo)</label><input type="number" step="50" data-bind-num="household.primary.ssFraMonthly" value="${hh.primary.ssFraMonthly}" /></div>
          <div class="field"><label>Target SS Claiming Age (62–70)</label><input type="number" min="62" max="70" data-bind-num="household.primary.ssClaimAge" value="${hh.primary.ssClaimAge}" /></div>
        </div>
      </div>

      ${
        hh.includeSpouse
          ? `
          <div class="card" data-calc="plan-salary-ss">
            <div class="card-header">
              <div>
                <h2 class="card-title">${esc(hh.spouse.name)}: Salary, Savings &amp; Social Security</h2>
                <p class="card-subtitle">Estimated SS at Age ${hh.spouse.ssClaimAge}: <strong>${esc(fmtMoney(sSsYr / 12))}/mo</strong> (${esc(fmtMoney(sSsYr))}/yr · COLA: ${plan.strategy?.ssColaMode === 'custom' ? `${((Number(plan.strategy.ssColaRate) || 0) * 100).toFixed(1)}%` : 'CPI-indexed'})</p>
              </div>
            </div>
            <div class="form-grid-2">
              <div class="field"><label>Current Annual Salary ($)</label><input type="number" step="1000" data-bind-num="household.spouse.salary" value="${hh.spouse.salary}" /></div>
              <div class="field"><label for="inc-s-wage-growth">Expected Wage Growth (%/yr)</label><input type="number" step="0.5" min="0" max="12" id="inc-s-wage-growth" value="${((Number(hh.spouse.salaryGrowth) ?? 0.03) * 100).toFixed(1)}" /></div>
              <div class="field"><label>Pre-Tax 401(k)/IRA Contrib ($/yr)</label><input type="number" step="500" data-bind-num="household.spouse.contribPreTax" value="${hh.spouse.contribPreTax}" /></div>
              <div class="field"><label>Employer Match ($/yr)</label><input type="number" step="500" data-bind-num="household.spouse.employerMatch" value="${hh.spouse.employerMatch}" /></div>
              <div class="field"><label>Roth Contrib ($/yr)</label><input type="number" step="500" data-bind-num="household.spouse.contribRoth" value="${hh.spouse.contribRoth}" /></div>
              <div class="field"><label>Taxable Brokerage Savings ($/yr)</label><input type="number" step="500" data-bind-num="household.spouse.contribBrokerage" value="${hh.spouse.contribBrokerage}" /></div>
              <div class="field"><label>HSA Contribution ($/yr)</label><input type="number" step="100" data-bind-num="household.spouse.contribHsa" value="${hh.spouse.contribHsa}" /></div>
              <div class="field"><label>SS Estimate at FRA 67 ($/mo)</label><input type="number" step="50" data-bind-num="household.spouse.ssFraMonthly" value="${hh.spouse.ssFraMonthly}" /></div>
              <div class="field"><label>Target SS Claiming Age (62–70)</label><input type="number" min="62" max="70" data-bind-num="household.spouse.ssClaimAge" value="${hh.spouse.ssClaimAge}" /></div>
            </div>
          </div>`
          : ''
      }
    </div>

    <details class="card" id="ss-aime-helper">
      <summary style="cursor:pointer;font-weight:700;font-size:14px">Early-Retirement Social Security Guide: SSA.gov 3-Step Lookup &amp; 35-Year AIME / Bend-Point Estimator</summary>
      <div style="margin-top:12px">
        <div class="callout callout-blue" style="margin-bottom:12px">
          <strong>Why SSA.gov's headline number can be too high for early retirees:</strong> SSA.gov assumes you keep earning your current salary until Age 67.
          <ol style="margin:6px 0 0 18px;padding:0;line-height:1.5">
            <li>Sign in at <strong>ssa.gov/myaccount</strong> and open the Retirement Calculator.</li>
            <li>Set <strong>"Average Future Annual Salary"</strong> to <strong>$0</strong> (stopping work at your early-retirement age).</li>
            <li>Copy the updated <strong>Age 67 (FRA) Monthly Benefit</strong> into the FRA 67 box above (and note that pre-retirement FICA taxes apply only to working years, while CPI COLA applies after benefit start).</li>
          </ol>
        </div>
        ${(() => {
          const defAvg = Math.min(176100, Math.round(Number(hh.primary.salary) || 140000));
          const defYrs = 22;
          const est = estimateEarlyRetirementPia({ avgIndexedSalaryAnnual: defAvg, workingYears: defYrs, claimAge: hh.primary.ssClaimAge });
          return `
          <div class="form-grid-4" style="align-items:end">
            <div class="field"><label for="ss-calc-avg">Avg Indexed Earnings ($/yr, capped ~$176k)</label><input type="number" id="ss-calc-avg" min="0" max="176100" step="2500" value="${defAvg}" /></div>
            <div class="field"><label for="ss-calc-yrs">Total Earning Years (out of 35)</label><input type="number" id="ss-calc-yrs" min="1" max="35" step="1" value="${defYrs}" /></div>
            <div class="field">
              <label>Estimated FRA 67 PIA (90% / 32% / 15% Bend Points)</label>
              <div id="ss-calc-out" style="padding:8px 10px;border-radius:6px;background:var(--surface-2);font-weight:700">${esc(fmtMoney(est.fraMonthlyPia))}/mo <span class="muted-sm">(${est.zeroYears} zero yrs · AIME ${esc(fmtMoney(est.aime))}/mo)</span></div>
            </div>
            <div class="field" style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-sm btn-secondary" id="btn-apply-ss-p">Apply to ${esc(hh.primary.name)}</button>
              ${hh.includeSpouse ? `<button type="button" class="btn btn-sm btn-secondary" id="btn-apply-ss-s">Apply to ${esc(hh.spouse.name)}</button>` : ''}
            </div>
          </div>`;
        })()}
      </div>
    </details>
  `;
}

function renderExpensesTab(plan, rentalNetTotal, passiveTotal, baseSpend) {
  const hh = plan.household;
  const rentalNetDebtFree = (plan.realEstate.rentals || []).reduce(
    (sum, r) => sum + getRentalNetCashFlow(r, BASE_YEAR).netPostPayoff,
    0
  );
  const ssTotal =
    getAnnualSsBenefit(hh.primary.ssFraMonthly, hh.primary.ssClaimAge) +
    (hh.includeSpouse ? getAnnualSsBenefit(hh.spouse.ssFraMonthly, hh.spouse.ssClaimAge) : 0);
  const nonPortfolioIncome = Math.max(0, rentalNetDebtFree) + passiveTotal + ssTotal;
  const coveragePct = baseSpend > 0 ? Math.min(200, Math.round((nonPortfolioIncome / baseSpend) * 100)) : 0;

  const pb = plan.realEstate.primary.expenseBreakdown || {};
  const otherHomeExp = (Number(pb.utilities) || 0) + (Number(pb.management) || 0);
  const cpiPctStr = (plan.expenses.inflationRate * 100).toFixed(1);
  const hcPctStr = (plan.expenses.healthcareInflation * 100).toFixed(1);
  const propTaxPctStr =
    plan.expenses.propertyTaxInflation != null && Number.isFinite(Number(plan.expenses.propertyTaxInflation))
      ? (Number(plan.expenses.propertyTaxInflation) * 100).toFixed(1)
      : null;

  return `
    <div class="callout callout-blue exp-snapshot-card">
      <div>
        <strong>Retirement Income vs. Expenses Snapshot:</strong>
        Rental Net (<strong>${esc(fmtMoney(rentalNetTotal))}/yr</strong> now → <strong>${esc(fmtMoney(rentalNetDebtFree))}/yr</strong> debt-free) + Other Income (<strong>${esc(fmtMoney(passiveTotal))}/yr</strong>) + Est. Social Security (<strong>${esc(fmtMoney(ssTotal))}/yr</strong>) covers <strong>~${coveragePct}%</strong> of your <strong>${esc(fmtMoney(baseSpend))}/yr</strong> baseline spending before portfolio withdrawals.
      </div>
      <div style="margin-top:10px">
        <button type="button" class="btn btn-xs btn-secondary" id="btn-manage-income">Manage Rental &amp; Passive Income →</button>
      </div>
    </div>

    <div class="card" data-calc="plan-expenses">
      <div class="card-header">
        <div>
          <h2 class="card-title">Retirement Expense Buckets (Today's Dollars)</h2>
          <p class="card-subtitle">Total baseline spending: <strong>${esc(fmtMoney(baseSpend))}/yr</strong> (${esc(fmtMoney(Math.round(baseSpend / 12)))}/mo). Medicare &amp; taxes are calculated automatically on top.</p>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="btn-add-exp">+ Add Bucket</button>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <span class="muted-sm">Quick Presets:</span>
        <button type="button" class="btn btn-xs btn-secondary" data-add-exp-preset="Property Tax|9000|true|propTax">+ Property Tax</button>
        <button type="button" class="btn btn-xs btn-secondary" data-add-exp-preset="Cash Services / Help|4800|false|cpi">+ Cash Services / Help</button>
        <button type="button" class="btn btn-xs btn-secondary" data-add-exp-preset="Fun &amp; Travel|12000|false|cpi">+ Fun &amp; Travel</button>
        <button type="button" class="btn btn-xs btn-secondary" data-add-exp-preset="Donations &amp; Gifting|5000|false|cpi">+ Donations</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Expense Bucket</th>
              <th>Annual ($)</th>
              <th>Monthly ($)</th>
              <th>Category</th>
              <th>Custom Inflation</th>
              <th style="width:70px"></th>
            </tr>
          </thead>
          <tbody>
            ${plan.expenses.buckets
              .map((b, idx) => {
                const isSynced = b.syncedToPrimary && plan.realEstate.primary.syncToHousingBucket;
                const val = isSynced ? getOperatingExpenseTotal(plan.realEstate.primary.expenseBreakdown) : (Number(b.annual) || 0);
                const isHealth = b.id === 'exp_health' || /health|medical|dental/i.test(b.name || '');
                const isPropTax = b.inflType === 'propTax' || /property tax/i.test(b.name || '');
                const inflLabel = isHealth
                  ? `${hcPctStr}% (Health)`
                  : propTaxPctStr != null && isPropTax
                    ? `${propTaxPctStr}% (Prop-Tax)`
                    : propTaxPctStr != null && isSynced && (pb.propertyTax || 0) > 0
                      ? `${cpiPctStr}% CPI (${propTaxPctStr}% Tax)`
                      : `${cpiPctStr}% CPI`;
                return `
                  <tr>
                    <td style="min-width:250px">
                      <input class="input-inline" style="width:100%;max-width:280px" data-exp="${idx}" data-field="name" value="${esc(b.name)}" />
                      ${
                        isSynced
                          ? `<div class="exp-sync-note">Synced with Primary Home (Tax ${esc(fmtCompact(pb.propertyTax || 0))} · Ins ${esc(fmtCompact(pb.insurance || 0))} · HOA ${esc(fmtCompact(pb.hoa || 0))} · Repairs ${esc(fmtCompact(pb.repairs || 0))} · Other ${esc(fmtCompact(otherHomeExp))}) · <button type="button" class="link-btn" id="btn-edit-housing-breakdown">Edit breakdown →</button></div>`
                          : isHealth
                            ? `<div class="exp-sync-note">Household out-of-pocket total (${hh.includeSpouse ? 'both spouses combined' : 'total'}) — Medicare &amp; Pre-65 ACA premiums add automatically on top.</div>`
                            : ''
                      }
                    </td>
                    <td>
                      <input class="input-inline" style="width:110px" type="number" min="0" step="500" data-exp="${idx}" data-field="annual" value="${Math.round(val)}" />
                    </td>
                    <td class="mono muted-sm" style="white-space:nowrap">${esc(fmtMoney(Math.round(val / 12)))}/mo</td>
                    <td>
                      <select class="input-inline" style="min-width:128px" data-exp-ess="${idx}">
                        <option value="true" ${b.essential ? 'selected' : ''}>Essential</option>
                        <option value="false" ${!b.essential ? 'selected' : ''}>Discretionary</option>
                      </select>
                    </td>
                    <td class="muted-sm" style="white-space:nowrap">${esc(inflLabel)}</td>
                    <td style="text-align:right">
                      ${
                        plan.expenses.buckets.length > 1
                          ? `<button type="button" class="link-btn-danger" data-del-exp="${idx}">Remove</button>`
                          : ''
                      }
                    </td>
                  </tr>`;
              })
              .join('')}
          </tbody>
          ${(() => {
            const essTotal = plan.expenses.buckets.reduce((s, b) => {
              const isSynced = b.syncedToPrimary && plan.realEstate.primary.syncToHousingBucket;
              const v = isSynced ? getOperatingExpenseTotal(plan.realEstate.primary.expenseBreakdown) : (Number(b.annual) || 0);
              return s + (b.essential ? v : 0);
            }, 0);
            return `
          <tfoot>
            <tr>
              <td>Total Baseline Spending (${plan.expenses.buckets.length} buckets)</td>
              <td>${esc(fmtMoney(Math.round(baseSpend)))}/yr</td>
              <td class="mono">${esc(fmtMoney(Math.round(baseSpend / 12)))}/mo</td>
              <td>${esc(fmtCompact(essTotal))} Ess · ${esc(fmtCompact(Math.max(0, baseSpend - essTotal)))} Disc</td>
              <td>—</td>
              <td></td>
            </tr>
          </tfoot>`;
          })()}
        </table>
      </div>
    </div>

    <div class="grid-2">
      <div class="card" data-calc="plan-smile">
        <div class="card-header">
          <div>
            <h2 class="card-title">How Spending Trends With Age ("Spending Smile") ${termInfoBtn('term-spending-smile', 'Explain Spending Smile')}</h2>
            <p class="card-subtitle">Research by David Blanchett shows real retirement spending rises early (Go-Go travel), dips mid-retirement (Slow-Go), and shifts toward healthcare late in life.</p>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="exp-curve">Spending Curve Model</label>
            <select id="exp-curve">
              <option value="smile" ${plan.expenses.curve === 'smile' ? 'selected' : ''}>Retirement Spending Smile (Recommended)</option>
              <option value="flat" ${plan.expenses.curve === 'flat' ? 'selected' : ''}>Flat Real Spending (CPI Only)</option>
            </select>
          </div>
          <div class="field">
            <label for="exp-cpi">General CPI Inflation (%)</label>
            <input type="number" step="0.1" min="1" max="8" id="exp-cpi" value="${cpiPctStr}" />
          </div>
          <div class="field">
            <label for="exp-hc-cpi">Healthcare Inflation (%)</label>
            <input type="number" step="0.1" min="2" max="10" id="exp-hc-cpi" value="${hcPctStr}" />
          </div>
          <div class="field">
            <label for="exp-prop-cpi">Property Tax Inflation (% · optional e.g. 2.0 CA Prop-13)</label>
            <input type="number" step="0.1" min="0" max="8" id="exp-prop-cpi" placeholder="Same as CPI (${cpiPctStr}%)" value="${propTaxPctStr ?? ''}" />
          </div>
          <div class="field">
            <label>Go-Go Phase (Retire → Age 74) %</label>
            <input type="number" step="1" min="50" max="150" data-bind-num="expenses.goGoPct" value="${Math.round(plan.expenses.goGoPct ?? 105)}" />
          </div>
          <div class="field">
            <label>Slow-Go Phase (→ Age 84) %</label>
            <input type="number" step="1" min="40" max="140" data-bind-num="expenses.slowGoPct" value="${Math.round(plan.expenses.slowGoPct ?? 88)}" />
          </div>
          <div class="field">
            <label>No-Go Phase (Age 85+) %</label>
            <input type="number" step="1" min="40" max="140" data-bind-num="expenses.noGoPct" value="${Math.round(plan.expenses.noGoPct ?? 78)}" />
          </div>
        </div>
      </div>

      <div class="card" data-calc="plan-onetime">
        <div class="card-header">
          <div>
            <h2 class="card-title">Lump-Sum &amp; Multi-Year Milestones</h2>
            <p class="card-subtitle">College tuition, weddings, home renovations, or new cars.</p>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-add-evt">+ Add Event</button>
        </div>
        ${
          plan.expenses.oneTimeEvents.length
            ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Start Age</th>
                    <th>Total ($)</th>
                    <th>Years</th>
                    <th style="width:32px"></th>
                  </tr>
                </thead>
                <tbody>
                  ${plan.expenses.oneTimeEvents
                    .map(
                      (ev, idx) => `
                    <tr>
                      <td><input class="input-inline" style="width:100%;min-width:130px" data-evt="${idx}" data-field="name" value="${esc(ev.name)}" /></td>
                      <td><input class="input-inline" style="width:68px" type="number" min="30" max="100" data-evt="${idx}" data-field="age" value="${ev.age}" /></td>
                      <td><input class="input-inline" style="width:104px" type="number" min="0" step="1000" data-evt="${idx}" data-field="amount" value="${ev.amount}" /></td>
                      <td><input class="input-inline" style="width:58px" type="number" min="1" max="30" data-evt="${idx}" data-field="years" value="${Math.max(1, Math.round(Number(ev.years) || 1))}" /></td>
                      <td style="text-align:center"><button type="button" class="icon-btn-danger" data-del-evt="${idx}" aria-label="Remove milestone">×</button></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total (${plan.expenses.oneTimeEvents.length} milestone${plan.expenses.oneTimeEvents.length === 1 ? '' : 's'})</td>
                    <td>—</td>
                    <td>${esc(fmtMoney(plan.expenses.oneTimeEvents.reduce((s, ev) => s + (Number(ev.amount) || 0), 0)))}</td>
                    <td>—</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>`
            : `<p class="muted-sm">No lump-sum or multi-year milestones configured.</p>`
        }
      </div>
    </div>
  `;
}

function renderAccountsTab(plan, eff) {
  const a = plan.accounts;
  const pf = plan.portfolio;
  const ownerOpts = getBucketOwnerOptions(plan);
  const ownerSelectHtml = (selected, attrs) => `
    <select class="input-inline" ${attrs}>
      ${ownerOpts.map((o) => `<option value="${esc(o.value)}" ${selected === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
    </select>
  `;

  const ownerLabels = new Map(ownerOpts.map((o) => [o.value, o.label]));

  return `
    <div class="card" data-calc="plan-accounts">
      <div class="card-header">
        <div>
          <h2 class="card-title">Investment Buckets by Tax Treatment</h2>
          <p class="card-subtitle">Enter lump-sum totals with no bank linking. Assign ownership and add custom bucket types below.</p>
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="btn-add-custom-bucket">+ Add Bucket Type</button>
      </div>

      <div class="preset-row preset-row-split">
        <div class="preset-group">
          <span class="muted-sm" style="align-self:center;margin-right:4px">Quick presets:</span>
          ${CUSTOM_BUCKET_PRESETS.map(
            (pr) => `<button type="button" class="btn btn-xs btn-secondary" data-add-preset="${pr.id}">${esc(pr.label)}</button>`
          ).join('')}
        </div>
        <div class="snapshot-date-wrap">
          <span class="snapshot-date-label">
            <label for="acc-snapshot-date">Balances Snapshot Date:</label>
          </span>
          <input
            id="acc-snapshot-date"
            type="date"
            class="input-inline snapshot-date-input"
            data-bind="accounts.snapshotDate"
            value="${esc(a.snapshotDate || '')}"
          />
          <button type="button" class="btn btn-xs btn-secondary" id="btn-stamp-snapshot-today" title="Set snapshot date to today">Today</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>Bucket</th><th>Tax Treatment</th><th>Owner</th><th>Balance ($)</th><th>Extra Detail</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Pre-Tax (401k / Traditional IRA)</strong></td>
              <td><span class="badge badge-amber">Ordinary + RMDs</span></td>
              <td>${ownerSelectHtml(a.owners?.preTax || 'Primary', 'data-core-owner="preTax"')}</td>
              <td><input class="input-inline" type="number" min="0" step="any" data-bind-num="accounts.preTax" value="${a.preTax}" /></td>
              <td class="muted-sm">Subject to SECURE 2.0 RMDs &amp; Roth conversion</td>
            </tr>
            <tr>
              <td><strong>Tax-Free (Roth IRA / Roth 401k)</strong></td>
              <td><span class="badge badge-green">0% Tax + Heir Free</span></td>
              <td>${ownerSelectHtml(a.owners?.roth || 'Joint', 'data-core-owner="roth"')}</td>
              <td><input class="input-inline" type="number" min="0" step="any" data-bind-num="accounts.roth" value="${a.roth}" /></td>
              <td class="muted-sm">No RMDs; 10 yrs tax-free for heirs</td>
            </tr>
            <tr>
              <td><strong>After-Tax (Taxable Brokerage)</strong></td>
              <td><span class="badge badge-blue">LTCG + Step-Up</span></td>
              <td>${ownerSelectHtml(a.owners?.brokerage || 'Joint', 'data-core-owner="brokerage"')}</td>
              <td><input class="input-inline" type="number" min="0" step="any" data-bind-num="accounts.brokerage" value="${a.brokerage}" /></td>
              <td>
                <div style="display:flex;align-items:center;gap:6px">
                  <span class="muted-sm">Cost Basis % ${termInfoBtn('term-ltcg-harvest', 'Explain Cost Basis % & 0% LTCG')}</span>
                  <input class="input-inline" style="width:74px" type="number" min="0" max="100" data-bind-num="accounts.brokerageBasisPct" value="${a.brokerageBasisPct}" />
                </div>
              </td>
            </tr>
            <tr>
              <td><strong>Cash (HYSA / CDs / T-Bills)</strong></td>
              <td><span class="badge">Downturn Shield</span></td>
              <td>${ownerSelectHtml(a.owners?.cash || 'Joint', 'data-core-owner="cash"')}</td>
              <td><input class="input-inline" type="number" min="0" step="any" data-bind-num="accounts.cash" value="${a.cash}" /></td>
              <td class="muted-sm">Buffers 3-Bucket bear market spending</td>
            </tr>
            <tr>
              <td><strong>Triple Tax-Advantaged HSA</strong></td>
              <td><span class="badge badge-purple">Medical / LTC Free</span></td>
              <td>${ownerSelectHtml(a.owners?.hsa || 'Primary', 'data-core-owner="hsa"')}</td>
              <td><input class="input-inline" type="number" min="0" step="any" data-bind-num="accounts.hsa" value="${a.hsa}" /></td>
              <td>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap" title="Unreimbursed medical receipts ('shoebox') can be pulled tax- &amp; MAGI-free before age 65">
                  <span class="muted-sm">Receipt Shoebox $</span>
                  <input class="input-inline" style="width:88px" type="number" min="0" step="500" data-bind-num="accounts.hsaShoeboxReceipts" value="${a.hsaShoeboxReceipts || 0}" />
                  ${
                    /^https?:\/\//i.test(String(a.hsaReceiptFolderUrl || '').trim())
                      ? `<a class="btn btn-xs btn-secondary" href="${esc(String(a.hsaReceiptFolderUrl).trim())}" target="_blank" rel="noopener noreferrer" title="Open Google Drive Receipts Folder${a.hsaReceiptFolderOwner ? ` (${esc(a.hsaReceiptFolderOwner)})` : ''}">Receipts Folder ↗</a>`
                      : `<button type="button" class="btn btn-xs btn-secondary" id="btn-plan-hsa-folder" title="Create or link a Google Drive folder for HSA receipts on Medicare &amp; LTC">Drive Folder →</button>`
                  }
                </div>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>Total Core Buckets</td>
              <td>—</td>
              <td>—</td>
              <td>${esc(fmtMoney((Number(a.preTax) || 0) + (Number(a.roth) || 0) + (Number(a.brokerage) || 0) + (Number(a.cash) || 0) + (Number(a.hsa) || 0)))}</td>
              <td class="muted-sm">${(() => {
                const combinedTot = eff.preTax + eff.roth + eff.brokerage + eff.cash + eff.hsa + eff.earmarked;
                return a.customBuckets.length
                  ? `+ ${a.customBuckets.length} custom bucket${a.customBuckets.length === 1 ? '' : 's'} below (Combined: ${esc(fmtCompact(combinedTot))})`
                  : `Total Portfolio: ${esc(fmtCompact(combinedTot))}`;
              })()}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      ${
        a.customBuckets.length
          ? `
          <div class="sub-section">
            <h3 style="margin:0 0 10px;font-size:14px">Custom Investment Buckets</h3>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>Bucket Name</th><th>Tax Treatment</th><th>Owner</th><th>Balance ($)</th><th>Annual Contrib ($)</th><th>Basis %</th><th>Use in Ret.</th><th></th></tr>
                </thead>
                <tbody>
                  ${a.customBuckets
                    .map(
                      (cb, idx) => `
                    <tr>
                      <td><input class="input-inline" data-cb="${idx}" data-field="name" value="${esc(cb.name)}" /></td>
                      <td>
                        <select class="input-inline" data-cb="${idx}" data-field="taxType">
                          <option value="preTax" ${cb.taxType === 'preTax' ? 'selected' : ''}>Pre-Tax</option>
                          <option value="roth" ${cb.taxType === 'roth' ? 'selected' : ''}>Tax-Free</option>
                          <option value="brokerage" ${cb.taxType === 'brokerage' ? 'selected' : ''}>Taxable Brokerage</option>
                          <option value="cash" ${cb.taxType === 'cash' ? 'selected' : ''}>Cash</option>
                          <option value="hsa" ${cb.taxType === 'hsa' ? 'selected' : ''}>HSA</option>
                        </select>
                      </td>
                      <td>${ownerSelectHtml(cb.owner || 'Joint', `data-cb="${idx}" data-field="owner"`)}</td>
                      <td><input class="input-inline" type="number" min="0" step="any" data-cb="${idx}" data-field="balance" value="${cb.balance}" /></td>
                      <td><input class="input-inline" type="number" min="0" step="any" data-cb="${idx}" data-field="annualContrib" value="${cb.annualContrib || 0}" /></td>
                      <td><input class="input-inline" style="width:68px" type="number" min="0" max="100" data-cb="${idx}" data-field="costBasisPct" value="${cb.costBasisPct ?? 75}" ${cb.taxType !== 'brokerage' ? 'disabled' : ''} /></td>
                      <td style="text-align:center">
                        <input type="checkbox" data-cb-spend="${idx}" ${cb.spendable !== false ? 'checked' : ''} title="Checked = Spendable in retirement; Unchecked = Earmarked (e.g. 529)" />
                        <div class="muted-sm">${cb.spendable !== false ? 'Spendable' : 'Earmarked'}</div>
                      </td>
                      <td><button type="button" class="btn btn-xs btn-danger-soft" data-del-cb="${idx}">Remove</button></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total Custom (${a.customBuckets.length})</td>
                    <td>—</td>
                    <td>—</td>
                    <td>${esc(fmtMoney(a.customBuckets.reduce((s, cb) => s + (Number(cb.balance) || 0), 0)))}</td>
                    <td>${esc(fmtMoney(a.customBuckets.reduce((s, cb) => s + (Number(cb.annualContrib) || 0), 0)))}/yr</td>
                    <td>—</td>
                    <td>—</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>`
          : ''
      }

      <div class="owner-strip">
        <strong>By Owner Breakdown:</strong>
        ${Object.entries(eff.byOwner)
          .filter(([, v]) => v > 0)
          .map(
            ([k, v]) => `<span class="badge">${esc(ownerLabels.get(k) || k)}: <strong>${esc(fmtCompact(v))}</strong></span>`
          )
          .join('')}
        ${eff.earmarked > 0 ? `<span class="badge badge-purple">Earmarked (Not Spent): ${esc(fmtCompact(eff.earmarked))}</span>` : ''}
      </div>
    </div>

    <div class="card" data-calc="plan-mix">
      <div class="card-header">
        <div>
          <h2 class="card-title">Portfolio Allocation, Duration &amp; 5-Year Bond Tent</h2>
          <p class="card-subtitle">Specify what portfolio mix you want to maintain, until what age, pre-retirement glide ramp, and rebalancing mode.</p>
        </div>
      </div>
      <div class="form-grid-3">
        <div class="field"><label>Current Equities (%)</label><input type="number" min="0" max="100" data-bind-num="portfolio.currentEquityPct" value="${pf.currentEquityPct}" /></div>
        <div class="field"><label>Current Bonds (%)</label><input type="number" min="0" max="100" data-bind-num="portfolio.currentBondPct" value="${pf.currentBondPct}" /></div>
        <div class="field"><label>Current Cash (%)</label><input type="number" min="0" max="100" data-bind-num="portfolio.currentCashPct" value="${pf.currentCashPct}" /></div>

        <div class="field"><label>Target Retirement Equities (%)</label><input type="number" min="0" max="100" data-bind-num="portfolio.targetEquityPct" value="${pf.targetEquityPct}" /></div>
        <div class="field"><label>Target Retirement Bonds (%)</label><input type="number" min="0" max="100" data-bind-num="portfolio.targetBondPct" value="${pf.targetBondPct}" /></div>
        <div class="field"><label>Target Retirement Cash (%)</label><input type="number" min="0" max="100" data-bind-num="portfolio.targetCashPct" value="${pf.targetCashPct}" /></div>

        <div class="field"><label>Maintain Target Mix Until Age</label><input type="number" min="60" max="100" data-bind-num="portfolio.maintainUntilAge" value="${pf.maintainUntilAge}" /></div>
        <div class="field"><label>Post-Target Equities (%)</label><input type="number" min="15" max="85" data-bind-num="portfolio.postTargetEquityPct" value="${pf.postTargetEquityPct}" /></div>
        <div class="field">
          <label for="pf-rebalance-mode">Rebalancing Mode</label>
          <select id="pf-rebalance-mode">
            <option value="fixed_mix" ${(pf.rebalanceMode || 'fixed_mix') === 'fixed_mix' ? 'selected' : ''}>Fixed % Rebalancing</option>
            <option value="shortfall_guardrails" ${pf.rebalanceMode === 'shortfall_guardrails' ? 'selected' : ''}>Bucket-1 Shortfall Guardrails (5–8 Yr)</option>
          </select>
        </div>
      </div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:10px">
        <label class="check-row"><input type="checkbox" id="pf-bond-tent" ${pf.useBondTent ? 'checked' : ''} /> 5-Yr Bond Tent (+${pf.bondTentExtraBondsPct}% bonds around retirement)</label>
        <label class="check-row"><input type="checkbox" id="pf-glide-5yr" ${pf.preRetireGlide5Yr ? 'checked' : ''} /> 5-Yr Pre-Retire Gradual Glide (linear ramp into target mix)</label>
        <label class="check-row"><input type="checkbox" id="pf-acct-rev-glide" ${pf.reverseGlideOnFloor ? 'checked' : ''} /> Reverse Glide Path (shift to ${Math.round(pf.reverseGlideEquityPct ?? 75)}% equities once SS/Pension cover &ge;${Math.round(pf.reverseGlideFloorPct ?? 60)}% spending)</label>
      </div>
    </div>

    ${(() => {
      const holdings = Array.isArray(pf.holdings) ? pf.holdings : [];
      const hSum = holdings.length ? summarizeHoldings(holdings) : null;
      return `
      <div class="card" id="card-holdings-import" data-calc="plan-holdings-csv">
        <div class="card-header">
          <div>
            <h2 class="card-title">Security-First Holdings Import (Google Sheets / Excel → Auto-Apply)</h2>
            <p class="card-subtitle"><strong>Step 1 — Get a private copy:</strong> Open your own Google Sheet (live <code>=GOOGLEFINANCE</code> prices) or download Excel. <strong>Step 2 — Bring it back (auto-applies):</strong> Press <code>Ctrl+A → Ctrl+C</code> in your sheet and paste below, or upload <code>.xlsx</code> / <code>.csv</code> directly.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <a class="btn btn-sm btn-secondary" id="btn-copy-gsheet-holdings" href="${HOLDINGS_TEMPLATE_COPY_URL}" target="_blank" rel="noopener noreferrer">📑 1. Make Google Sheet Copy ↗</a>
            <a class="btn btn-sm btn-secondary" id="btn-dl-holdings-tpl" href="${HOLDINGS_TEMPLATE_DOWNLOAD_XLSX_URL}" target="_blank" rel="noopener noreferrer" download="Family-Assets-Snapshot-Copy.xlsx">↓ 1. Download Excel Copy (.xlsx)</a>
            <label class="btn btn-sm btn-primary" style="cursor:pointer;margin:0">
              ↑ 2. Upload .xlsx / .csv
              <input type="file" id="holdings-csv-file" accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none" />
            </label>
          </div>
        </div>
        <details id="holdings-paste-box" ${_holdingsPasteOpen || !holdings.length ? 'open' : ''} style="margin-bottom:10px">
          <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--accent)">Or Paste Straight From Google Sheets / Excel (Ctrl+A → Ctrl+C → Ctrl+V Auto-Applies)</summary>
          <div style="margin-top:8px">
            <textarea id="holdings-csv-text" rows="3" style="width:100%;font-family:var(--mono);font-size:12px" placeholder="Fastest (no file export): Copy rows in your Google Sheet or Excel copy (Ctrl+A → Ctrl+C) and paste (Ctrl+V) here — balances &amp; mix apply automatically!"></textarea>
            <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-xs btn-secondary" id="btn-load-sample-holdings">Test Sample Data</button>
              <button type="button" class="btn btn-xs btn-primary" id="btn-parse-holdings-paste">Apply Pasted Rows</button>
            </div>
          </div>
        </details>
        <div id="holdings-import-status" class="muted-sm" style="margin-bottom:8px"></div>
        ${
          hSum && holdings.length
            ? `
            <div class="callout callout-blue" style="margin-bottom:10px">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
                <div>
                  <strong>✓ ${holdings.length} Holdings Applied</strong> (${hSum.recognizedCount} recognized tickers) ·
                  Total: <strong>${esc(fmtMoney(hSum.totalInvestable))}</strong> ·
                  Inferred Mix: <strong>${hSum.allocationPct.equityPct}% Eq / ${hSum.allocationPct.bondPct}% Bond / ${hSum.allocationPct.cashPct}% Cash</strong> ·
                  Implied Return: <strong>${hSum.impliedNominalReturnPct}%</strong> (Vol ${hSum.impliedVolatilityPct}%)
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button type="button" class="btn btn-xs btn-secondary" id="btn-apply-holdings">Re-Sync Balances &amp; Mix</button>
                  <button type="button" class="btn btn-xs btn-danger-soft" id="btn-clear-holdings">Clear Holdings</button>
                </div>
              </div>
            </div>
            ${
              hSum.assetLocationFindings.length
                ? `<div class="callout callout-amber" style="margin-bottom:10px">${hSum.assetLocationFindings.map((f) => `<div>• ${esc(f?.msg || f)}</div>`).join('')}</div>`
                : ''
            }
            <div class="table-wrap" style="max-height:240px;overflow:auto">
              <table class="data-table">
                <thead><tr><th>Owner</th><th>Account</th><th>Tax Bucket</th><th>Ticker</th><th>Asset Type</th><th class="num">Balance ($)</th><th class="num">Cost Basis ($)</th></tr></thead>
                <tbody>
                  ${holdings
                    .map(
                      (h) => `
                    <tr>
                      <td>${esc(h.owner)}</td>
                      <td>${esc(h.accountName || h.accountType)}</td>
                      <td>${esc(h.taxTreatment)}</td>
                      <td class="mono"><strong>${esc(h.ticker)}</strong>${h.recognized ? '' : ' <span class="muted-sm">(est.)</span>'}</td>
                      <td>${esc(h.assetType)}</td>
                      <td class="num">${esc(fmtMoney(h.balance))}</td>
                      <td class="num">${esc(fmtMoney(h.costBasis))}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
            : `<p class="muted-sm">No CSV holdings uploaded yet. Existing manual account balances above remain active until you upload &amp; click <strong>Apply Balances &amp; Mix to Plan</strong>.</p>`
        }
      </div>`;
    })()}
  `;
}

function renderRealEstateTab(plan) {
  const prim = plan.realEstate.primary;
  const pEq = Math.max(0, (Number(prim.marketValue) || 0) - (Number(prim.mortgageBalance) || 0));
  const pApp = (Number(prim.marketValue) || 0) - (Number(prim.purchasePrice) || 0);
  const pOpex = getOperatingExpenseTotal(prim.expenseBreakdown);
  const pMortPI = Number(prim.expenseBreakdown?.mortgagePI) || 0;
  const pCarry = pOpex + pMortPI;

  const rentals = plan.realEstate.rentals || [];
  const totRentVal = rentals.reduce((s, r) => s + (Number(r.marketValue) || 0), 0);
  const totRentEq = rentals.reduce((s, r) => s + Math.max(0, (Number(r.marketValue) || 0) - (Number(r.mortgageBalance) || 0)), 0);
  const totNetNow = rentals.reduce((s, r) => s + getRentalNetCashFlow(r, BASE_YEAR).netNow, 0);
  const totNetPost = rentals.reduce((s, r) => s + getRentalNetCashFlow(r, BASE_YEAR).netPostPayoff, 0);

  return `
    <div class="card" data-calc="plan-primary-home">
      <div class="card-header">
        <div>
          <h2 class="card-title">Primary Residence</h2>
          <p class="card-subtitle">
            Current Equity: <strong style="color:var(--accent)">${esc(fmtMoney(pEq))}</strong>
            · Appreciation since ${prim.yearPurchased}: <strong>${esc(fmtMoney(pApp))}</strong>
            · Carrying Cost: <strong>${esc(fmtMoney(pCarry))}/yr</strong>
          </p>
        </div>
        <a class="btn btn-sm btn-secondary" href="${esc(buildZillowUrl(prim.address, prim.zillowUrl))}" target="_blank" rel="noopener noreferrer">Check Zestimate on Zillow ↗</a>
      </div>

      <div class="form-grid-4">
        <div class="field" style="grid-column:span 2"><label>Property Address</label><input type="text" placeholder="e.g., 123 Oak Ave, San Jose, CA 95125" data-bind="realEstate.primary.address" value="${esc(prim.address)}" /></div>
        <div class="field"><label>Year Purchased</label><input type="number" min="1950" max="2035" data-bind-num="realEstate.primary.yearPurchased" value="${prim.yearPurchased}" /></div>
        <div class="field"><label>Purchase Price ($)</label><input type="number" step="5000" data-bind-num="realEstate.primary.purchasePrice" value="${prim.purchasePrice}" /></div>

        <div class="field"><label>Market Value — Zillow Zestimate ($)</label><input type="number" step="5000" data-bind-num="realEstate.primary.marketValue" value="${prim.marketValue}" /></div>
        <div class="field"><label>Current Mortgage Balance ($)</label><input type="number" step="5000" data-bind-num="realEstate.primary.mortgageBalance" value="${prim.mortgageBalance}" /></div>
        <div class="field"><label>Mortgage Interest Rate (%)</label><input type="number" step="0.125" data-bind-num="realEstate.primary.mortgageRate" value="${prim.mortgageRate}" /></div>
        <div class="field"><label>Mortgage Payoff Year</label><input type="number" min="2026" max="2065" data-bind-num="realEstate.primary.mortgagePayoffYear" value="${prim.mortgagePayoffYear}" /></div>
      </div>

      <div class="sub-section">
        <div class="card-header" style="margin-bottom:10px">
          <div>
            <h3 style="margin:0;font-size:14px">Annual Residence Expense Breakdown</h3>
            <p class="card-subtitle">Mortgage P&amp;I: <strong>${esc(fmtMoney(pMortPI))}/yr</strong> · Operating: <strong>${esc(fmtMoney(pOpex))}/yr</strong> · Total: <strong>${esc(fmtMoney(pCarry))}/yr</strong> (${esc(fmtMoney(pCarry / 12))}/mo)</p>
          </div>
          <label class="check-row"><input type="checkbox" id="prim-sync-housing" ${prim.syncToHousingBucket ? 'checked' : ''} /> Sync Operating Expenses to Tab 3 Housing</label>
        </div>

        <div class="form-grid-4">
          <div class="field"><label>Mortgage P&amp;I / Yr ($)</label><input type="number" step="200" data-prim-exp="mortgagePI" value="${pMortPI}" /><span class="field-hint">${esc(fmtMoney(pMortPI / 12))}/mo · drops to $0 after ${prim.mortgagePayoffYear}</span></div>
          <div class="field"><label>Property Taxes / Yr ($)</label><input type="number" step="200" data-prim-exp="propertyTax" value="${prim.expenseBreakdown.propertyTax}" /><span class="field-hint">${esc(fmtMoney(prim.expenseBreakdown.propertyTax / 12))}/mo</span></div>
          <div class="field"><label>Homeowners Insurance / Yr ($)</label><input type="number" step="100" data-prim-exp="insurance" value="${prim.expenseBreakdown.insurance}" /><span class="field-hint">Hazard, umbrella, quake/flood</span></div>
          <div class="field"><label>HOA / Condo Fees / Yr ($)</label><input type="number" step="100" data-prim-exp="hoa" value="${prim.expenseBreakdown.hoa}" /></div>
          <div class="field"><label>Repairs &amp; Remodels / Yr ($)</label><input type="number" step="200" data-prim-exp="repairs" value="${prim.expenseBreakdown.repairs}" /></div>
          <div class="field"><label>Property Mgmt / Services / Yr ($)</label><input type="number" step="100" data-prim-exp="management" value="${prim.expenseBreakdown.management}" /></div>
          <div class="field"><label>Utilities &amp; Other / Yr ($)</label><input type="number" step="100" data-prim-exp="utilities" value="${prim.expenseBreakdown.utilities}" /></div>
          <div class="field">
            <label>Downsize / LTC Options</label>
            <label class="check-row" style="margin-top:4px"><input type="checkbox" id="prim-downsize" ${prim.planDownsize ? 'checked' : ''} /> Plan Downsize @ Age ${prim.downsizeAge}</label>
            <label class="check-row" style="margin-top:4px"><input type="checkbox" id="prim-ltc-backstop" ${prim.ltcBackstop ? 'checked' : ''} /> Earmark Equity for LTC Backstop</label>
          </div>
        </div>
        ${
          prim.planDownsize
            ? `
            <div class="form-grid-4" style="margin-top:12px">
              <div class="field"><label>Downsize Age</label><input type="number" min="55" max="95" data-bind-num="realEstate.primary.downsizeAge" value="${prim.downsizeAge}" /></div>
              <div class="field"><label>Net Downsize Proceeds ($)</label><input type="number" step="10000" data-bind-num="realEstate.primary.downsizeNetProceeds" value="${prim.downsizeNetProceeds}" /></div>
            </div>`
            : ''
        }
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-card" data-calc="kpi-rental-value"><div class="kpi-label">Rental Market Value</div><div class="kpi-value">${esc(fmtCompact(totRentVal))}</div><div class="kpi-sub">${rentals.length} rental propert${rentals.length === 1 ? 'y' : 'ies'}</div></div>
      <div class="kpi-card" data-calc="kpi-rental-equity"><div class="kpi-label">Total Rental Equity</div><div class="kpi-value good">${esc(fmtCompact(totRentEq))}</div><div class="kpi-sub">Market value minus debt</div></div>
      <div class="kpi-card" data-calc="kpi-rental-net"><div class="kpi-label">Current Net Rent / Yr</div><div class="kpi-value ${totNetNow >= 0 ? 'good' : 'bad'}">${esc(fmtMoney(totNetNow))}</div><div class="kpi-sub">Gross rent − OpEx − P&amp;I</div></div>
      <div class="kpi-card" data-calc="kpi-rental-postpayoff"><div class="kpi-label">Post-Payoff Net Rent / Yr</div><div class="kpi-value good">${esc(fmtMoney(totNetPost))}</div><div class="kpi-sub">Once rental mortgages pay off</div></div>
    </div>

    <div class="card" data-calc="plan-rentals">
      <div class="card-header">
        <div>
          <h2 class="card-title">Rental Properties Portfolio</h2>
          <p class="card-subtitle">Live Zillow lookup, purchase basis for capital gains, itemized carrying costs, and automatic payoff milestones.</p>
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="btn-add-rental">+ Add Rental Property</button>
      </div>
      ${
        rentals.length
          ? rentals
              .map((r, idx) => {
                const cf = getRentalNetCashFlow(r, BASE_YEAR);
                const eq = Math.max(0, (Number(r.marketValue) || 0) - (Number(r.mortgageBalance) || 0));
                const capRate = r.marketValue > 0 ? ((cf.grossAnnual - cf.opex) / r.marketValue) * 100 : 0;
                const mgmtPct = cf.grossAnnual > 0 ? ((Number(r.expenseBreakdown?.management) || 0) / cf.grossAnnual) * 100 : 0;
                const rentGrowthPct = ((r.rentGrowthRate != null && Number.isFinite(Number(r.rentGrowthRate)) ? Number(r.rentGrowthRate) : 0) * 100).toFixed(1);
                return `
                  <div class="card" style="background:var(--surface-soft);margin-bottom:14px">
                    <div class="card-header">
                      <div>
                        <h3 class="card-title">${esc(r.name)}</h3>
                        <p class="card-subtitle">Equity: <strong>${esc(fmtMoney(eq))}</strong> · Cap Rate: <strong>${capRate.toFixed(1)}%</strong> · Gross Rent: <strong>${esc(fmtMoney(cf.grossAnnual))}/yr</strong> (${rentGrowthPct}%/yr growth)</p>
                      </div>
                      <div class="btn-row">
                        <a class="btn btn-xs btn-secondary" href="${esc(buildZillowUrl(r.address, r.zillowUrl))}" target="_blank" rel="noopener noreferrer">Zillow Zestimate ↗</a>
                        <button type="button" class="btn btn-xs btn-danger-soft" data-del-rental="${idx}">Delete</button>
                      </div>
                    </div>

                    <div class="form-grid-4">
                      <div class="field"><label>Nickname</label><input data-rent="${idx}" data-field="name" value="${esc(r.name)}" /></div>
                      <div class="field" style="grid-column:span 2"><label>Street Address</label><input data-rent="${idx}" data-field="address" value="${esc(r.address)}" /></div>
                      <div class="field"><label>Zestimate Checked Date</label><input type="date" data-rent="${idx}" data-field="zestimateDate" value="${esc(r.zestimateDate || '')}" /></div>

                      <div class="field"><label>Market Value ($)</label><input type="number" step="5000" data-rent-num="${idx}" data-field="marketValue" value="${r.marketValue}" /></div>
                      <div class="field"><label>Purchase Year</label><input type="number" data-rent-num="${idx}" data-field="yearPurchased" value="${r.yearPurchased}" /></div>
                      <div class="field"><label>Purchase Price / Basis ($)</label><input type="number" step="5000" data-rent-num="${idx}" data-field="purchasePrice" value="${r.purchasePrice}" /></div>
                      <div class="field"><label>Mortgage Balance ($)</label><input type="number" step="5000" data-rent-num="${idx}" data-field="mortgageBalance" value="${r.mortgageBalance}" /></div>

                      <div class="field"><label>Mortgage Rate (%)</label><input type="number" step="0.125" data-rent-num="${idx}" data-field="mortgageRate" value="${r.mortgageRate}" /></div>
                      <div class="field"><label>Mortgage Payoff Year</label><input type="number" min="2026" max="2065" data-rent-num="${idx}" data-field="mortgagePayoffYear" value="${r.mortgagePayoffYear}" /></div>
                      <div class="field"><label>Gross Monthly Rent ($)</label><input type="number" step="50" data-rent-num="${idx}" data-field="grossMonthlyRent" value="${r.grossMonthlyRent}" /></div>
                      <div class="field"><label>Annual Rent Growth (%)</label><input type="number" min="-5" max="15" step="0.5" data-rent-pct="${idx}" data-field="rentGrowthRate" value="${rentGrowthPct}" /><span class="field-hint">0% = flat nominal rent</span></div>
                    </div>

                    <div class="sub-section">
                      <div class="form-grid-4">
                        <div class="field"><label>Mortgage P&amp;I / Yr ($)</label><input type="number" step="200" data-rent-exp="${idx}" data-field="mortgagePI" value="${r.expenseBreakdown.mortgagePI}" /></div>
                        <div class="field"><label>Property Tax / Yr ($)</label><input type="number" step="200" data-rent-exp="${idx}" data-field="propertyTax" value="${r.expenseBreakdown.propertyTax}" /></div>
                        <div class="field"><label>Landlord Ins / Yr ($)</label><input type="number" step="100" data-rent-exp="${idx}" data-field="insurance" value="${r.expenseBreakdown.insurance}" /></div>
                        <div class="field"><label>HOA Fees / Yr ($)</label><input type="number" step="100" data-rent-exp="${idx}" data-field="hoa" value="${r.expenseBreakdown.hoa}" /></div>
                        <div class="field"><label>Repairs &amp; CapEx / Yr ($)</label><input type="number" step="200" data-rent-exp="${idx}" data-field="repairs" value="${r.expenseBreakdown.repairs}" /></div>
                        <div class="field"><label>Property Mgmt / Yr ($)</label><input type="number" step="100" data-rent-exp="${idx}" data-field="management" value="${r.expenseBreakdown.management}" /><span class="field-hint">${mgmtPct.toFixed(1)}% of gross rent</span></div>
                        <div class="field"><label>Utilities &amp; Other / Yr ($)</label><input type="number" step="100" data-rent-exp="${idx}" data-field="utilities" value="${r.expenseBreakdown.utilities}" /></div>
                        <div class="field"><label>Optional Sell Age (0=Keep)</label><input type="number" min="0" max="100" data-rent-num="${idx}" data-field="sellAge" value="${r.sellAge || 0}" /><span class="field-hint">Triggers §1250 recapture ${termInfoBtn('term-sec1250', 'Explain Section 1250 depreciation recapture')}</span></div>
                        <div class="field" style="grid-column:span 4"><label>Direct Zillow URL (Optional)</label><input placeholder="https://zillow.com/..." data-rent="${idx}" data-field="zillowUrl" value="${esc(r.zillowUrl || '')}" /></div>
                      </div>
                    </div>

                    <div class="callout ${cf.netNow >= 0 ? 'callout-green' : 'callout-amber'}" style="margin-top:12px;margin-bottom:0">
                      <strong>Net Rental Cash Flow:</strong>
                      Gross ${esc(fmtMoney(cf.grossAnnual))} − OpEx ${esc(fmtMoney(cf.opex))} − Mortgage P&amp;I ${esc(fmtMoney(cf.mortgagePI))} =
                      <strong>${esc(fmtMoney(cf.netNow))}/yr now</strong> → <strong>${esc(fmtMoney(cf.netPostPayoff))}/yr after ${r.mortgagePayoffYear} payoff</strong>
                      <span class="muted-sm">(Rent growth: ${rentGrowthPct}%/yr · OpEx scales with CPI · Mortgage P&amp;I fixed nominal)</span>
                    </div>
                  </div>`;
              })
              .join('')
          : `<p class="muted-sm">No rental properties added yet. Click "+ Add Rental Property" above.</p>`
      }
    </div>
  `;
}

function setByPath(obj, path, val) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = val;
}

function bindPlanTabEvents(root, store, activeTab) {
  // Non-interruptive keystroke-level auto-save helper:
  // - For text/number/date inputs: writes synchronously to localStorage on every keystroke and schedules silent
  //   background Cloud Firestore sync after 2.5s of inactivity — NEVER re-renders DOM or steals cursor focus
  //   (not even when pressing Tab between fields). Deferred summary totals refresh automatically once focus leaves inputs.
  // - For selects/checkboxes: flushes immediately and re-renders structural sections cleanly.
  const bindLive = (el, mutatorFactory) => {
    if (!el) return;
    const tag = el.tagName;
    const type = (el.getAttribute('type') || '').toLowerCase();
    const isTextLike =
      tag === 'TEXTAREA' ||
      (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file'].includes(type));
    if (isTextLike) {
      el.addEventListener('input', (e) => {
        store.mutateActivePlan((p) => mutatorFactory(p, e.target), { silent: true });
        store.markDeferredRender();
      });
      el.addEventListener('change', (e) => {
        store.mutateActivePlan((p) => mutatorFactory(p, e.target), { silent: true });
        store.markDeferredRender();
      });
    } else {
      el.addEventListener('change', (e) => {
        store.mutateActivePlan((p) => mutatorFactory(p, e.target), { immediate: true });
      });
    }
  };

  // Generic string/number bindings
  root.querySelectorAll('[data-bind]').forEach((el) => {
    const path = el.getAttribute('data-bind');
    bindLive(el, (p, target) => setByPath(p, path, target.value));
  });

  root.querySelectorAll('[data-bind-num]').forEach((el) => {
    const path = el.getAttribute('data-bind-num');
    bindLive(el, (p, target) => {
      const v = parseFloat(target.value);
      setByPath(p, path, Number.isFinite(v) ? v : 0);
    });
  });

  if (activeTab === 'household') {
    root.querySelector('#hh-state')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => {
        const old = p.household.state;
        p.household.state = e.target.value;
        if (p.household.retirementState === old) p.household.retirementState = e.target.value;
      }, { immediate: true });
    });
    root.querySelector('#hh-ret-state')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.household.retirementState = e.target.value; }, { immediate: true });
    });
    root.querySelector('#hh-filing')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.household.filingStatus = e.target.value; }, { immediate: true });
    });
    root.querySelector('#hh-heir-rate')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.household.heirMarginalRate = parseFloat(e.target.value) || 0.32; }, { immediate: true });
    });
    root.querySelector('#hh-include-spouse')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => {
        p.household.includeSpouse = e.target.checked;
        p.household.filingStatus = e.target.checked ? 'mfj' : 'single';
      }, { immediate: true });
    });
    root.querySelector('#btn-add-dep')?.addEventListener('click', () => {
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
    root.querySelectorAll('[data-dep]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-dep'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        const d = p.household.dependents[idx];
        if (!d) return;
        d[field] = field === 'name' ? target.value : parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-del-dep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-dep'), 10);
        store.mutateActivePlan((p) => { p.household.dependents.splice(idx, 1); }, { immediate: true });
      });
    });
  }

  if (activeTab === 'income') {
    root.querySelector('#btn-jump-tab5')?.addEventListener('click', () => store.setActivePlanTab('realestate'));
    root.querySelectorAll('[data-rent-sync]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-sync'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.realEstate.rentals[idx]) p.realEstate.rentals[idx][field] = parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-rent-sync-pct]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-sync-pct'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.realEstate.rentals[idx]) {
          const pct = Math.max(-5, Math.min(15, parseFloat(target.value) || 0));
          p.realEstate.rentals[idx][field] = pct / 100;
        }
      });
    });
    root.querySelectorAll('[data-rent-opex]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-opex'), 10);
      bindLive(el, (p, target) => {
        const r = p.realEstate.rentals[idx];
        if (r) r.expenseBreakdown = reconcileBreakdownToTotal(r.expenseBreakdown, parseFloat(target.value) || 0);
      });
    });
    root.querySelectorAll('[data-rent-mortpi]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-mortpi'), 10);
      bindLive(el, (p, target) => {
        const r = p.realEstate.rentals[idx];
        if (r) r.expenseBreakdown.mortgagePI = parseFloat(target.value) || 0;
      });
    });
    root.querySelector('#btn-add-income')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.otherIncome.push({
          id: `inc_${Date.now()}`,
          name: 'Consulting / Annuity',
          annual: 15000,
          startAge: p.household.primary.retireAge,
          endAge: p.household.primary.retireAge + 8,
          growthRate: 0.02,
          taxType: 'ordinary',
        });
      }, { immediate: true });
    });
    root.querySelectorAll('[data-inc]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-inc'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        const inc = p.otherIncome[idx];
        if (!inc) return;
        inc[field] = ['name', 'taxType'].includes(field) ? target.value : parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-inc-pct]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-inc-pct'), 10);
      bindLive(el, (p, target) => {
        if (p.otherIncome[idx]) p.otherIncome[idx].growthRate = (parseFloat(target.value) || 0) / 100;
      });
    });
    root.querySelectorAll('[data-del-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-inc'), 10);
        store.mutateActivePlan((p) => { p.otherIncome.splice(idx, 1); }, { immediate: true });
      });
    });

    root.querySelector('#btn-add-pension')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.annuities = Array.isArray(p.annuities) ? p.annuities : [];
        p.annuities.push({
          id: `pen_${Date.now()}`,
          name: 'Employer / State Pension',
          type: 'pension',
          owner: 'Primary',
          annual: 24000,
          startAge: 65,
          endAge: 0,
          cola: 0.02,
          survivorPct: 50,
          taxablePct: 100,
          purchasePrice: 0,
          fundFrom: 'cash',
        });
      }, { immediate: true });
    });
    root.querySelectorAll('[data-pen]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-pen'), 10);
      const field = el.getAttribute('data-field');
      if (['owner'].includes(field)) {
        el.addEventListener('change', (e) => {
          store.mutateActivePlan((p) => {
            if (p.annuities[idx]) p.annuities[idx][field] = e.target.value;
          }, { immediate: true });
        });
      } else {
        bindLive(el, (p, target) => {
          const pen = p.annuities[idx];
          if (!pen) return;
          pen[field] = field === 'name' ? target.value : parseFloat(target.value) || 0;
        });
      }
    });
    root.querySelectorAll('[data-pen-pct]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-pen-pct'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.annuities[idx]) {
          p.annuities[idx][field] = Math.max(0, Math.min(8, parseFloat(target.value) || 0)) / 100;
        }
      });
    });
    root.querySelectorAll('[data-del-pen]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-pen'), 10);
        store.mutateActivePlan((p) => { p.annuities.splice(idx, 1); }, { immediate: true });
      });
    });
    bindLive(root.querySelector('#inc-p-wage-growth'), (p, target) => {
      p.household.primary.salaryGrowth = Math.max(0, Math.min(12, parseFloat(target.value) || 0)) / 100;
    });
    bindLive(root.querySelector('#inc-s-wage-growth'), (p, target) => {
      p.household.spouse.salaryGrowth = Math.max(0, Math.min(12, parseFloat(target.value) || 0)) / 100;
    });

    const updateSsCalcPreview = () => {
      const avg = parseFloat(root.querySelector('#ss-calc-avg')?.value) || 0;
      const yrs = parseFloat(root.querySelector('#ss-calc-yrs')?.value) || 1;
      const out = root.querySelector('#ss-calc-out');
      const est = estimateEarlyRetirementPia({ avgIndexedSalaryAnnual: avg, workingYears: yrs });
      if (out) {
        out.innerHTML = `${esc(fmtMoney(est.fraMonthlyPia))}/mo <span class="muted-sm">(${est.zeroYears} zero yrs · AIME ${esc(fmtMoney(est.aime))}/mo)</span>`;
      }
      return est;
    };
    root.querySelector('#ss-calc-avg')?.addEventListener('input', updateSsCalcPreview);
    root.querySelector('#ss-calc-yrs')?.addEventListener('input', updateSsCalcPreview);
    root.querySelector('#btn-apply-ss-p')?.addEventListener('click', () => {
      const est = updateSsCalcPreview();
      store.mutateActivePlan((p) => {
        p.household.primary.ssFraMonthly = est.fraMonthlyPia;
      }, { immediate: true });
    });
    root.querySelector('#btn-apply-ss-s')?.addEventListener('click', () => {
      const est = updateSsCalcPreview();
      store.mutateActivePlan((p) => {
        p.household.spouse.ssFraMonthly = est.fraMonthlyPia;
      }, { immediate: true });
    });
  }

  if (activeTab === 'expenses') {
    root.querySelector('#btn-manage-income')?.addEventListener('click', () => store.setActivePlanTab('income'));
    root.querySelector('#btn-edit-housing-breakdown')?.addEventListener('click', () => store.setActivePlanTab('realestate'));
    root.querySelector('#btn-add-exp')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.expenses.buckets.push({
          id: `exp_${Date.now()}`,
          name: 'New Expense Category',
          annual: 6000,
          essential: false,
        });
      }, { immediate: true });
    });
    root.querySelectorAll('[data-add-exp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [name, annualStr, essStr, inflType] = (btn.getAttribute('data-add-exp-preset') || '').split('|');
        if (!name) return;
        store.mutateActivePlan((p) => {
          p.expenses.buckets.push({
            id: `exp_${Date.now()}`,
            name,
            annual: Number(annualStr) || 6000,
            essential: essStr === 'true',
            ...(inflType && inflType !== 'cpi' ? { inflType } : {}),
          });
        }, { immediate: true });
      });
    });
    root.querySelectorAll('[data-exp]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-exp'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        const b = p.expenses.buckets[idx];
        if (!b) return;
        if (field === 'annual') {
          const val = parseFloat(target.value) || 0;
          b.annual = val;
          if (b.syncedToPrimary && p.realEstate.primary.syncToHousingBucket) {
            p.realEstate.primary.expenseBreakdown = reconcileBreakdownToTotal(
              p.realEstate.primary.expenseBreakdown,
              val
            );
          }
        } else {
          b[field] = target.value;
        }
      });
    });
    root.querySelectorAll('[data-exp-ess]').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = parseInt(el.getAttribute('data-exp-ess'), 10);
        store.mutateActivePlan((p) => {
          if (p.expenses.buckets[idx]) p.expenses.buckets[idx].essential = e.target.value === 'true';
        }, { immediate: true });
      });
    });
    root.querySelectorAll('[data-del-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-exp'), 10);
        store.mutateActivePlan((p) => { p.expenses.buckets.splice(idx, 1); }, { immediate: true });
      });
    });
    root.querySelector('#exp-curve')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.expenses.curve = e.target.value; }, { immediate: true });
    });
    bindLive(root.querySelector('#exp-cpi'), (p, target) => {
      p.expenses.inflationRate = (parseFloat(target.value) || 2.6) / 100;
    });
    bindLive(root.querySelector('#exp-hc-cpi'), (p, target) => {
      p.expenses.healthcareInflation = (parseFloat(target.value) || 5.2) / 100;
    });
    bindLive(root.querySelector('#exp-prop-cpi'), (p, target) => {
      const raw = target.value.trim();
      if (!raw) {
        p.expenses.propertyTaxInflation = null;
      } else {
        const pct = Math.max(-2, Math.min(10, parseFloat(raw) || 0));
        p.expenses.propertyTaxInflation = pct / 100;
      }
    });
    root.querySelector('#btn-add-evt')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.expenses.oneTimeEvents.push({
          id: `evt_${Date.now()}`,
          name: 'Major Planned Milestone',
          age: p.household.primary.retireAge + 2,
          amount: 50000,
          years: 1,
        });
      }, { immediate: true });
    });
    root.querySelectorAll('[data-evt]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-evt'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        const ev = p.expenses.oneTimeEvents[idx];
        if (!ev) return;
        if (field === 'name') ev.name = target.value;
        else if (field === 'years') ev.years = Math.max(1, Math.round(parseFloat(target.value) || 1));
        else ev[field] = parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-del-evt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-evt'), 10);
        store.mutateActivePlan((p) => { p.expenses.oneTimeEvents.splice(idx, 1); }, { immediate: true });
      });
    });
  }

  if (activeTab === 'accounts') {
    root.querySelector('#btn-plan-hsa-folder')?.addEventListener('click', () => {
      store.setActiveView('medicare');
    });
    root.querySelector('#btn-stamp-snapshot-today')?.addEventListener('click', () => {
      const todayIso = new Date().toISOString().slice(0, 10);
      store.mutateActivePlan((p) => {
        p.accounts.snapshotDate = todayIso;
      }, { immediate: true });
    });
    root.querySelectorAll('[data-core-owner]').forEach((el) => {
      el.addEventListener('change', (e) => {
        const key = el.getAttribute('data-core-owner');
        store.mutateActivePlan((p) => {
          p.accounts.owners = p.accounts.owners || {};
          p.accounts.owners[key] = e.target.value;
        }, { immediate: true });
      });
    });
    root.querySelector('#btn-add-custom-bucket')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.accounts.customBuckets.push({
          id: `cb_${Date.now()}`,
          name: 'Custom Investment Bucket',
          taxType: 'brokerage',
          balance: 50000,
          annualContrib: 0,
          costBasisPct: 75,
          spendable: true,
          owner: 'Joint',
        });
      }, { immediate: true });
    });
    root.querySelectorAll('[data-add-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = CUSTOM_BUCKET_PRESETS.find((x) => x.id === btn.getAttribute('data-add-preset'));
        if (!preset) return;
        store.mutateActivePlan((p) => {
          p.accounts.customBuckets.push({
            id: `cb_${Date.now()}`,
            name: preset.name,
            taxType: preset.taxType,
            balance: preset.balance,
            annualContrib: preset.annualContrib,
            costBasisPct: preset.costBasisPct,
            spendable: preset.spendable,
            owner: preset.owner,
          });
        }, { immediate: true });
      });
    });
    root.querySelectorAll('[data-cb]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-cb'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        const cb = p.accounts.customBuckets[idx];
        if (!cb) return;
        cb[field] = ['name', 'taxType', 'owner'].includes(field) ? target.value : parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-cb-spend]').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = parseInt(el.getAttribute('data-cb-spend'), 10);
        store.mutateActivePlan((p) => {
          if (p.accounts.customBuckets[idx]) p.accounts.customBuckets[idx].spendable = e.target.checked;
        }, { immediate: true });
      });
    });
    root.querySelectorAll('[data-del-cb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-cb'), 10);
        store.mutateActivePlan((p) => { p.accounts.customBuckets.splice(idx, 1); }, { immediate: true });
      });
    });
    root.querySelector('#pf-bond-tent')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.portfolio.useBondTent = e.target.checked; }, { immediate: true });
    });
    root.querySelector('#pf-glide-5yr')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.portfolio.preRetireGlide5Yr = e.target.checked; }, { immediate: true });
    });
    root.querySelector('#pf-acct-rev-glide')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.portfolio.reverseGlideOnFloor = e.target.checked; }, { immediate: true });
    });
    root.querySelector('#pf-rebalance-mode')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.portfolio.rebalanceMode = e.target.value; }, { immediate: true });
    });

    const applyParsedIntoPlan = (parsed) => {
      const statusEl = root.querySelector('#holdings-import-status');
      if (!parsed?.holdings?.length) {
        if (statusEl) statusEl.textContent = 'No valid holding rows with balances > $0 found. Make sure Total Balance ($) or Shares & Price are filled.';
        return;
      }
      store.mutateActivePlan((p) => {
        applyHoldingsSummaryToPlan(p, parsed);
      }, { immediate: true });
    };
    const loadCsvIntoPlan = (csvText) => applyParsedIntoPlan(parseHoldingsCsv(csvText || ''));
    root.querySelector('#btn-dl-holdings-tpl')?.addEventListener('click', () => {
      const statusEl = root.querySelector('#holdings-import-status');
      if (statusEl) statusEl.textContent = 'Downloading your own .xlsx copy. Edit offline, then upload the .xlsx directly (no CSV export needed!).';
    });
    root.querySelector('#btn-copy-gsheet-holdings')?.addEventListener('click', () => {
      const statusEl = root.querySelector('#holdings-import-status');
      if (statusEl) statusEl.textContent = 'Opening Google Sheets "Make a copy". Fill your rows, then press Ctrl+A → Ctrl+C and paste below (auto-applies!).';
    });
    root.querySelector('#holdings-csv-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = await parseHoldingsUpload(file);
        applyParsedIntoPlan(parsed);
      } catch (err) {
        const statusEl = root.querySelector('#holdings-import-status');
        if (statusEl) statusEl.textContent = err?.message || 'Could not read file. Try exporting .csv or pasting from Google Sheets.';
      }
    });
    root.querySelector('#holdings-paste-box')?.addEventListener('toggle', (e) => {
      _holdingsPasteOpen = Boolean(e.currentTarget?.open);
    });
    root.querySelector('#holdings-csv-text')?.addEventListener('paste', () => {
      setTimeout(() => {
        const text = root.querySelector('#holdings-csv-text')?.value || '';
        if (text.trim()) loadCsvIntoPlan(text);
      }, 20);
    });
    root.querySelector('#btn-load-sample-holdings')?.addEventListener('click', () => {
      const ta = root.querySelector('#holdings-csv-text');
      if (ta) ta.value = buildHoldingsTemplateCsv(store.activePlan);
      const statusEl = root.querySelector('#holdings-import-status');
      if (statusEl) statusEl.textContent = 'Sample rows filled — click "Apply Pasted Rows" to test.';
    });
    root.querySelector('#btn-parse-holdings-paste')?.addEventListener('click', () => {
      const text = root.querySelector('#holdings-csv-text')?.value || '';
      loadCsvIntoPlan(text);
    });
    root.querySelector('#btn-apply-holdings')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        applyHoldingsSummaryToPlan(p, { holdings: p.portfolio.holdings || [] });
      }, { immediate: true });
    });
    root.querySelector('#btn-clear-holdings')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.portfolio.holdings = [];
      }, { immediate: true });
    });
  }

  if (activeTab === 'realestate') {
    root.querySelector('#prim-sync-housing')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => {
        p.realEstate.primary.syncToHousingBucket = e.target.checked;
        if (e.target.checked) {
          const h = p.expenses.buckets.find((b) => b.syncedToPrimary || b.id === 'exp_housing');
          if (h) {
            h.syncedToPrimary = true;
            h.annual = getOperatingExpenseTotal(p.realEstate.primary.expenseBreakdown);
          }
        }
      }, { immediate: true });
    });
    root.querySelector('#prim-downsize')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.realEstate.primary.planDownsize = e.target.checked; }, { immediate: true });
    });
    root.querySelector('#prim-ltc-backstop')?.addEventListener('change', (e) => {
      store.mutateActivePlan((p) => { p.realEstate.primary.ltcBackstop = e.target.checked; }, { immediate: true });
    });
    root.querySelectorAll('[data-prim-exp]').forEach((el) => {
      const key = el.getAttribute('data-prim-exp');
      bindLive(el, (p, target) => {
        p.realEstate.primary.expenseBreakdown[key] = parseFloat(target.value) || 0;
        if (p.realEstate.primary.syncToHousingBucket) {
          const h = p.expenses.buckets.find((b) => b.syncedToPrimary || b.id === 'exp_housing');
          if (h) h.annual = getOperatingExpenseTotal(p.realEstate.primary.expenseBreakdown);
        }
      });
    });
    root.querySelector('#btn-add-rental')?.addEventListener('click', () => {
      store.mutateActivePlan((p) => {
        p.realEstate.rentals.push({
          id: `rent_${Date.now()}`,
          name: `Rental Property ${p.realEstate.rentals.length + 1}`,
          address: '',
          zillowUrl: '',
          zestimateDate: new Date().toISOString().slice(0, 10),
          yearPurchased: 2022,
          purchasePrice: 400000,
          marketValue: 450000,
          appreciationRate: 0.032,
          mortgageBalance: 280000,
          mortgageRate: 5.5,
          mortgagePayoffYear: 2052,
          grossMonthlyRent: 2900,
          rentGrowthRate: 0,
          sellAge: 0,
          expenseBreakdown: {
            mortgagePI: 19200,
            propertyTax: 5500,
            insurance: 1800,
            hoa: 0,
            repairs: 3000,
            management: 2800,
            utilities: 600,
          },
        });
      }, { immediate: true });
    });
    root.querySelectorAll('[data-rent]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.realEstate.rentals[idx]) p.realEstate.rentals[idx][field] = target.value;
      });
    });
    root.querySelectorAll('[data-rent-num]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-num'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.realEstate.rentals[idx]) p.realEstate.rentals[idx][field] = parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-rent-pct]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-pct'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.realEstate.rentals[idx]) {
          const pct = Math.max(-5, Math.min(15, parseFloat(target.value) || 0));
          p.realEstate.rentals[idx][field] = pct / 100;
        }
      });
    });
    root.querySelectorAll('[data-rent-exp]').forEach((el) => {
      const idx = parseInt(el.getAttribute('data-rent-exp'), 10);
      const field = el.getAttribute('data-field');
      bindLive(el, (p, target) => {
        if (p.realEstate.rentals[idx]) p.realEstate.rentals[idx].expenseBreakdown[field] = parseFloat(target.value) || 0;
      });
    });
    root.querySelectorAll('[data-del-rental]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-del-rental'), 10);
        store.mutateActivePlan((p) => { p.realEstate.rentals.splice(idx, 1); }, { immediate: true });
      });
    });
  }
}
