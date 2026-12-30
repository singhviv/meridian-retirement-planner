import { esc, fmtCompact } from './format.js';
import { deepClone, createBlankPlan } from '../data/defaults.js';
import { STATE_CODES, STATE_DATA } from '../data/stateData.js';
import { runMonteCarlo } from '../engine/monteCarlo.js';
import { runProjection } from '../engine/simulation.js';
import { analyzeRetirementPhases } from '../engine/retirementPhases.js';
import { ROTH_POLICIES } from '../engine/optimizers.js';

const STEPS = [
  { title: 'You & Retirement', sub: 'Ages, partner & tax state' },
  { title: 'Savings Today', sub: 'Pre-tax, Roth, taxable & cash' },
  { title: 'Income & Spending', sub: 'Salaries, raise, pension, SS & budget' },
  { title: 'Phases & Strategy', sub: 'Detected phases, 401k target & guardrails' },
];

export function openQuickSetupWizard(store, { startBlank = false } = {}) {
  const modal = document.getElementById('wizard-modal');
  const body = document.getElementById('wizard-body');
  if (!modal || !body) return;

  let step = 0;
  const draft = startBlank ? createBlankPlan() : deepClone(store.activePlan);
  if (startBlank) {
    draft.household.primary.name = 'Primary';
    draft.household.spouse.name = 'Spouse';
  }

  const readSpendTotal = () =>
    (draft.expenses?.buckets || []).reduce((s, b) => s + (Number(b.annual) || 0), 0);

  const firstPension = () => (draft.annuities || []).find((a) => a.type === 'pension') || null;

  const computeLiveScore = () => {
    try {
      const quick = runMonteCarlo(draft, { trials: 70 });
      return quick?.successRate ?? 0;
    } catch {
      return 0;
    }
  };

  const stateOpts = (sel) =>
    STATE_CODES.map(
      (c) => `<option value="${c}" ${sel === c ? 'selected' : ''}>${esc(STATE_DATA[c].name)} (${(STATE_DATA[c].rate * 100).toFixed(1)}%)</option>`
    ).join('');

  const persistCurrentStepInputs = () => {
    if (step === 0) {
      draft.household.primary.name = body.querySelector('#wz-p-name')?.value.trim() || 'Primary';
      draft.household.primary.dob = body.querySelector('#wz-p-dob')?.value || draft.household.primary.dob;
      draft.household.primary.retireAge = Math.max(40, Math.min(80, Number(body.querySelector('#wz-p-ret')?.value) || 60));
      draft.household.includeSpouse = Boolean(body.querySelector('#wz-inc-spouse')?.checked);
      if (draft.household.includeSpouse) {
        draft.household.spouse.name = body.querySelector('#wz-s-name')?.value.trim() || 'Spouse';
        draft.household.spouse.dob = body.querySelector('#wz-s-dob')?.value || draft.household.spouse.dob;
        draft.household.spouse.retireAge = Math.max(40, Math.min(80, Number(body.querySelector('#wz-s-ret')?.value) || 60));
      }
      draft.household.state = body.querySelector('#wz-cur-state')?.value || draft.household.state;
      draft.household.retirementState = body.querySelector('#wz-ret-state')?.value || draft.household.state;
      draft.household.filingStatus = body.querySelector('#wz-filing')?.value || 'mfj';
    } else if (step === 1) {
      draft.accounts.useItemized = false;
      draft.accounts.preTax = Math.max(0, Number(body.querySelector('#wz-pretax')?.value) || 0);
      draft.accounts.roth = Math.max(0, Number(body.querySelector('#wz-roth')?.value) || 0);
      draft.accounts.brokerage = Math.max(0, Number(body.querySelector('#wz-brok')?.value) || 0);
      const basisPct = Math.max(10, Math.min(100, Number(body.querySelector('#wz-basis-pct')?.value) || 60));
      draft.accounts.brokerageBasis = Math.round(draft.accounts.brokerage * (basisPct / 100));
      draft.accounts.cash = Math.max(0, Number(body.querySelector('#wz-cash')?.value) || 0);
      draft.accounts.hsa = Math.max(0, Number(body.querySelector('#wz-hsa')?.value) || 0);
    } else if (step === 2) {
      draft.household.primary.salary = Math.max(0, Number(body.querySelector('#wz-p-sal')?.value) || 0);
      draft.household.primary.ssFraMonthly = Math.max(0, Number(body.querySelector('#wz-p-ss')?.value) || 0);
      const raiseRate = Math.max(0, Math.min(12, Number(body.querySelector('#wz-sal-growth')?.value) ?? 3)) / 100;
      draft.household.primary.salaryGrowth = raiseRate;
      if (draft.household.includeSpouse) {
        draft.household.spouse.salary = Math.max(0, Number(body.querySelector('#wz-s-sal')?.value) || 0);
        draft.household.spouse.ssFraMonthly = Math.max(0, Number(body.querySelector('#wz-s-ss')?.value) || 0);
        draft.household.spouse.salaryGrowth = raiseRate;
      }
      const penAmt = Math.max(0, Number(body.querySelector('#wz-pension-amt')?.value) || 0);
      const penAge = Math.max(45, Math.min(80, Number(body.querySelector('#wz-pension-age')?.value) || 62));
      const penOwner = body.querySelector('#wz-pension-owner')?.value || 'Primary';
      draft.annuities = (draft.annuities || []).filter((a) => a.id !== 'wz_pension');
      if (penAmt > 0) {
        const idx = (draft.annuities || []).findIndex((a) => a.type === 'pension');
        if (idx >= 0) {
          draft.annuities[idx].annual = penAmt;
          draft.annuities[idx].startAge = penAge;
          draft.annuities[idx].owner = penOwner;
        } else {
          draft.annuities.push({
            id: 'wz_pension',
            name: 'Employer / State Pension',
            type: 'pension',
            owner: penOwner,
            annual: penAmt,
            startAge: penAge,
            endAge: 0,
            cola: '0.015',
            survivorPct: 50,
            taxablePct: 100,
            purchasePrice: 0,
            fundFrom: 'cash',
          });
        }
      }
      const totalSpend = Math.max(12000, Number(body.querySelector('#wz-spend')?.value) || 80000);
      const essRatio = Math.max(0.3, Math.min(0.95, (Number(body.querySelector('#wz-ess-pct')?.value) || 65) / 100));
      const essAmt = Math.round(totalSpend * essRatio);
      const discAmt = Math.max(0, totalSpend - essAmt);
      draft.realEstate.primary.syncToHousingBucket = false;
      draft.expenses.buckets = [
        { id: 'wz_ess', name: 'Core Living & Healthcare', annual: essAmt, essential: true, type: 'core', startAge: null, endAge: null },
        { id: 'wz_disc', name: 'Travel, Hobbies & Lifestyle', annual: discAmt, essential: false, type: 'core', startAge: null, endAge: null },
      ];
    } else if (step === 3) {
      const hv = Math.max(0, Number(body.querySelector('#wz-home-val')?.value) || 0);
      const hm = Math.max(0, Number(body.querySelector('#wz-home-debt')?.value) || 0);
      draft.realEstate.primary.marketValue = hv;
      draft.realEstate.primary.mortgageBalance = hm;
      draft.strategy.spendingPolicy = body.querySelector('#wz-guardrails')?.checked ? 'risk_based_guardrails' : 'fixed_real';
      draft.strategy.acaCliffGuard = Boolean(body.querySelector('#wz-aca-guard')?.checked);
      draft.strategy.rothPolicy = body.querySelector('#wz-roth-pol')?.value || draft.strategy.rothPolicy;
      draft.strategy.rothTaxSource = body.querySelector('#wz-roth-src')?.value || draft.strategy.rothTaxSource || 'brokerage';
      draft.strategy.targetPreTaxAt75 = Math.max(0, Number(body.querySelector('#wz-target75')?.value) ?? 200000);
    }
  };

  const render = () => {
    const score = computeLiveScore();
    const scoreCls = score >= 85 ? 'badge-green' : score >= 70 ? 'badge-amber' : 'badge-red';
    const hh = draft.household;
    const acc = draft.accounts;
    const totalInvestable =
      (Number(acc.preTax) || 0) +
      (Number(acc.roth) || 0) +
      (Number(acc.brokerage) || 0) +
      (Number(acc.cash) || 0) +
      (Number(acc.hsa) || 0);
    const basisPct = Number(acc.brokerage) > 0
      ? Math.round(((Number(acc.brokerageBasis) || 0) / Number(acc.brokerage)) * 100)
      : 60;
    const spendTotal = readSpendTotal() || 80000;
    const essSum = (draft.expenses?.buckets || []).filter((b) => b.essential !== false).reduce((s, b) => s + (Number(b.annual) || 0), 0);
    const essPct = Math.round((essSum / Math.max(1, spendTotal)) * 100);
    const salRaisePct = ((Number(hh.primary.salaryGrowth ?? 0.03)) * 100).toFixed(1);
    const pen = firstPension();

    let stepHtml = '';
    if (step === 0) {
      stepHtml = `
        <div class="form-grid-2">
          <div class="field"><label for="wz-p-name">Your First Name</label><input id="wz-p-name" type="text" value="${esc(hh.primary.name)}" /></div>
          <div class="field"><label for="wz-p-dob">Date of Birth</label><input id="wz-p-dob" type="date" value="${esc(hh.primary.dob)}" /></div>
          <div class="field"><label for="wz-p-ret">Target Retirement Age</label><input id="wz-p-ret" type="number" min="40" max="80" value="${hh.primary.retireAge}" /></div>
          <div class="field"><label for="wz-filing">Tax Filing Status</label>
            <select id="wz-filing">
              <option value="mfj" ${hh.filingStatus === 'mfj' ? 'selected' : ''}>Married Filing Jointly</option>
              <option value="single" ${hh.filingStatus === 'single' ? 'selected' : ''}>Single</option>
            </select>
          </div>
          <div class="field"><label for="wz-cur-state">Current State</label><select id="wz-cur-state">${stateOpts(hh.state)}</select></div>
          <div class="field"><label for="wz-ret-state">Retirement State</label><select id="wz-ret-state">${stateOpts(hh.retirementState || hh.state)}</select></div>
        </div>
        <label class="check-row" style="margin-top:12px">
          <input id="wz-inc-spouse" type="checkbox" ${hh.includeSpouse ? 'checked' : ''} />
          <span><strong>Include Spouse / Partner</strong> in household plan</span>
        </label>
        <div id="wz-spouse-fields" class="form-grid-3" style="margin-top:10px;${hh.includeSpouse ? '' : 'display:none'}">
          <div class="field"><label for="wz-s-name">Spouse Name</label><input id="wz-s-name" type="text" value="${esc(hh.spouse?.name || 'Spouse')}" /></div>
          <div class="field"><label for="wz-s-dob">Spouse DOB</label><input id="wz-s-dob" type="date" value="${esc(hh.spouse?.dob || '1975-06-15')}" /></div>
          <div class="field"><label for="wz-s-ret">Spouse Retire Age</label><input id="wz-s-ret" type="number" min="40" max="80" value="${hh.spouse?.retireAge || 60}" /></div>
        </div>
      `;
    } else if (step === 1) {
      stepHtml = `
        <p class="muted-sm" style="margin-top:0">Enter lump-sum balances below (zero bank logins needed), or download/upload our air-gapped <strong>Holdings Template (.csv)</strong> inside <strong>My Plan → Accounts</strong>. Current spendable total: <strong>${esc(fmtCompact(totalInvestable))}</strong></p>
        <div class="form-grid-2">
          <div class="field"><label for="wz-pretax">Pre-Tax 401(k) / Traditional IRA ($)</label><input id="wz-pretax" type="number" step="5000" min="0" value="${Math.round(acc.preTax || 0)}" /></div>
          <div class="field"><label for="wz-roth">Roth IRA / Roth 401(k) ($)</label><input id="wz-roth" type="number" step="5000" min="0" value="${Math.round(acc.roth || 0)}" /></div>
          <div class="field"><label for="wz-brok">Taxable Brokerage ($)</label><input id="wz-brok" type="number" step="5000" min="0" value="${Math.round(acc.brokerage || 0)}" /></div>
          <div class="field"><label for="wz-basis-pct">Brokerage Cost Basis (%)</label><input id="wz-basis-pct" type="number" min="10" max="100" value="${basisPct}" /><span class="field-hint">Share of brokerage that was already taxed principal (e.g. 60%).</span></div>
          <div class="field"><label for="wz-cash">Cash / HYSA / T-Bills ($)</label><input id="wz-cash" type="number" step="5000" min="0" value="${Math.round(acc.cash || 0)}" /></div>
          <div class="field"><label for="wz-hsa">Health Savings Account (HSA) ($)</label><input id="wz-hsa" type="number" step="1000" min="0" value="${Math.round(acc.hsa || 0)}" /></div>
        </div>
      `;
    } else if (step === 2) {
      stepHtml = `
        <div class="form-grid-2">
          <div class="field"><label for="wz-p-sal">${esc(hh.primary.name)}'s Current Salary ($/yr)</label><input id="wz-p-sal" type="number" step="5000" min="0" value="${Math.round(hh.primary.salary || 0)}" /></div>
          <div class="field"><label for="wz-p-ss">${esc(hh.primary.name)} Est. Social Security at 67 ($/mo)</label><input id="wz-p-ss" type="number" step="100" min="0" value="${Math.round(hh.primary.ssFraMonthly || 0)}" /></div>
          ${hh.includeSpouse ? `
          <div class="field"><label for="wz-s-sal">${esc(hh.spouse.name)}'s Current Salary ($/yr)</label><input id="wz-s-sal" type="number" step="5000" min="0" value="${Math.round(hh.spouse.salary || 0)}" /></div>
          <div class="field"><label for="wz-s-ss">${esc(hh.spouse.name)} Est. Social Security at 67 ($/mo)</label><input id="wz-s-ss" type="number" step="100" min="0" value="${Math.round(hh.spouse.ssFraMonthly || 0)}" /></div>` : ''}
          <div class="field"><label for="wz-sal-growth">Expected Annual Wage Growth (%)</label><input id="wz-sal-growth" type="number" step="0.5" min="0" max="12" value="${salRaisePct}" /><span class="field-hint">Annual raise while still working (e.g. match CPI or company average).</span></div>
          <div class="field"><label for="wz-pension-amt">Employer / State Pension ($/yr, 0 if none)</label><input id="wz-pension-amt" type="number" step="1000" min="0" value="${Math.round(pen?.annual || 0)}" /></div>
          <div class="field"><label for="wz-pension-age">Pension Start Age</label><input id="wz-pension-age" type="number" min="45" max="80" value="${Math.round(pen?.startAge || 62)}" /></div>
          ${hh.includeSpouse ? `<div class="field"><label for="wz-pension-owner">Pension Owner</label><select id="wz-pension-owner"><option value="Primary" ${pen?.owner !== 'Spouse' ? 'selected' : ''}>${esc(hh.primary.name)}</option><option value="Spouse" ${pen?.owner === 'Spouse' ? 'selected' : ''}>${esc(hh.spouse.name)}</option></select></div>` : ''}
          <div class="field"><label for="wz-spend">Target Retirement Spending ($/yr, Today's $)</label><input id="wz-spend" type="number" step="2000" min="12000" value="${Math.round(spendTotal)}" /><span class="field-hint">Excludes income taxes &amp; ACA premiums (Meridian adds those automatically).</span></div>
          <div class="field"><label for="wz-ess-pct">Essential Share of Spending (%)</label><input id="wz-ess-pct" type="number" min="30" max="95" value="${essPct}" /><span class="field-hint">Core bills/housing vs. flexible travel &amp; discretionary spending.</span></div>
        </div>
        <div class="callout" style="margin-top:10px;font-size:12px">
          <strong>Where to get your SS number:</strong> Visit <a href="https://www.ssa.gov/myaccount/" target="_blank" rel="noopener noreferrer">ssa.gov/myaccount ↗</a> → view your statement’s <em>Full Retirement Age (67)</em> monthly estimate (for early retirees, you can also adjust for zero-earning years using the 35-Yr AIME tool inside <strong>My Plan → Income &amp; SS</strong>).
        </div>
      `;
    } else {
      const previewProj = runProjection(draft);
      const previewPhases = analyzeRetirementPhases(draft, previewProj, { successRate: score });
      stepHtml = `
        <div class="form-grid-2">
          <div class="field"><label for="wz-home-val">Primary Home Market Value ($)</label><input id="wz-home-val" type="number" step="10000" min="0" value="${Math.round(draft.realEstate?.primary?.marketValue || 0)}" /></div>
          <div class="field"><label for="wz-home-debt">Primary Mortgage Remaining ($)</label><input id="wz-home-debt" type="number" step="5000" min="0" value="${Math.round(draft.realEstate?.primary?.mortgageBalance || 0)}" /></div>
          <div class="field">
            <label for="wz-roth-pol">Roth Conversion Strategy</label>
            <select id="wz-roth-pol">
              ${ROTH_POLICIES.map((p) => `<option value="${p.id}" ${draft.strategy.rothPolicy === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="wz-roth-src">Pay Conversion Tax From</label>
            <select id="wz-roth-src">
              <option value="brokerage" ${draft.strategy.rothTaxSource === 'brokerage' ? 'selected' : ''}>Taxable Brokerage / Cash (Max Roth)</option>
              <option value="ira" ${draft.strategy.rothTaxSource === 'ira' ? 'selected' : ''}>Pre-Tax 401(k) / IRA (Shrink RMDs Faster)</option>
            </select>
          </div>
          <div class="field">
            <label for="wz-target75">Target Age-75 401(k)/IRA Balance ($)</label>
            <input id="wz-target75" type="number" step="25000" min="0" value="${Math.round(draft.strategy.targetPreTaxAt75 ?? 200000)}" />
          </div>
        </div>
        <label class="check-row" style="margin-top:8px">
          <input id="wz-guardrails" type="checkbox" ${(draft.strategy.spendingPolicy || 'risk_based_guardrails') === 'risk_based_guardrails' ? 'checked' : ''} />
          <span><strong>Enable Risk-Based Spending Guardrails</strong> (adjusts budget dynamically if needed)</span>
        </label>
        <label class="check-row" style="margin-top:6px">
          <input id="wz-aca-guard" type="checkbox" ${draft.strategy.acaCliffGuard ? 'checked' : ''} />
          <span><strong>Protect Pre-65 ACA Subsidies</strong> (cap conversions below 400% FPL)</span>
        </label>
        <div class="callout callout-blue" style="margin-top:10px;font-size:12px">
          <strong>Your ${previewPhases.phases.length} Detected Retirement Phases:</strong>
          ${previewPhases.phases.map((ph, i) => `<div>• <strong>Phase ${i + 1} (${esc(ph.title)}):</strong> ${esc(ph.statusTag)}</div>`).join('')}
        </div>
      `;
    }

    body.innerHTML = `
      <div class="wizard-top">
        <div class="wizard-stepper">
          ${STEPS.map((st, idx) => `
            <div class="wizard-step ${idx === step ? 'active' : idx < step ? 'done' : ''}">
              <span class="wizard-num">${idx < step ? '✓' : idx + 1}</span>
              <div><strong>${esc(st.title)}</strong><div class="muted-sm">${esc(st.sub)}</div></div>
            </div>
          `).join('')}
        </div>
        <div class="wizard-score-box">
          <div class="muted-sm">Live Plan Success</div>
          <span class="badge ${scoreCls}" style="font-size:14px;padding:4px 10px">${score}%</span>
        </div>
      </div>
      <div class="wizard-panel">${stepHtml}</div>
      <div class="wizard-footer">
        <button type="button" class="btn btn-secondary" id="wz-prev" ${step === 0 ? 'disabled' : ''}>← Back</button>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost" id="wz-open-full">Skip to Full Form</button>
          ${
            step < STEPS.length - 1
              ? '<button type="button" class="btn btn-primary" id="wz-next">Next Step →</button>'
              : '<button type="button" class="btn btn-primary" id="wz-finish">Save &amp; View Phases Roadmap ✓</button>'
          }
        </div>
      </div>
    `;

    body.querySelector('#wz-inc-spouse')?.addEventListener('change', (e) => {
      const box = body.querySelector('#wz-spouse-fields');
      if (box) box.style.display = e.target.checked ? '' : 'none';
    });
    body.querySelector('#wz-prev')?.addEventListener('click', () => {
      persistCurrentStepInputs();
      step = Math.max(0, step - 1);
      render();
    });
    body.querySelector('#wz-next')?.addEventListener('click', () => {
      persistCurrentStepInputs();
      step = Math.min(STEPS.length - 1, step + 1);
      render();
    });
    body.querySelector('#wz-open-full')?.addEventListener('click', () => {
      modal.hidden = true;
      store.setActiveView('plan');
    });
    body.querySelector('#wz-finish')?.addEventListener('click', () => {
      persistCurrentStepInputs();
      if (store.canEdit) {
        store.mutateActivePlan((p) => {
          for (const k of Object.keys(p)) delete p[k];
          Object.assign(p, draft);
        }, { immediate: true });
      }
      store.demoBannerDismissed = true;
      modal.hidden = true;
      store.setActiveView('overview');
    });
  };

  render();
  modal.hidden = false;
}
