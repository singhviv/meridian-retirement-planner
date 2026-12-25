import { esc, fmtCompact, displayAmount } from '../format.js';
import { deepClone, resolveWithdrawalConfig } from '../../data/defaults.js';
import { parseNaturalLanguageScenario, NL_EXAMPLE_PROMPTS } from '../../engine/nlScenarioParser.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';

function formatRetireAges(plan) {
  const hh = plan?.household;
  if (!hh) return '—';
  const pAge = hh.primary?.retireAge ?? '—';
  if (hh.includeSpouse && hh.spouse?.retireAge != null) {
    return `${pAge} / ${hh.spouse.retireAge}`;
  }
  return String(pAge);
}

function formatStrategyShort(plan) {
  const roth = plan?.strategy?.rothPolicy || 'none';
  const cfg = resolveWithdrawalConfig(plan);
  const spendShort =
    cfg.spendingPolicy === 'risk_based_guardrails' ? 'Risk Guardrails' :
    cfg.spendingPolicy === 'guyton_klinger' ? 'GK Guardrails' : 'Fixed';
  const orderShort =
    cfg.drawdownOrder === 'aca_aware' ? 'ACA-Aware' :
    cfg.drawdownOrder === 'bracket_fill' ? 'Bracket' :
    cfg.drawdownOrder === 'pro_rata' ? 'Pro-Rata' : 'Std';
  return `${roth} · ${spendShort} · ${orderShort}${cfg.threeBucketShield ? ' + 3B' : ''}`;
}

export function renderScenariosView(root, store) {
  const dm = store.dollarMode;
  const activeId = store.activePlanId;
  const activeName = store.activeScenario?.name || 'Base Retirement Plan';
  const demo = getDemoVideoForView('scenarios');

  const rows = store.scenarios.map((sc) => {
    const mc = store.getCachedMc(sc);
    const sum = mc.base.summary;
    const inflEnd = sum.finalInflFactor || 1;
    return {
      sc,
      retireAgeLabel: formatRetireAges(sc.plan),
      stateCode: sc.plan?.household?.retirementState || sc.plan?.household?.state || '—',
      strategyLabel: formatStrategyShort(sc.plan),
      nlPrompt: sc.plan?.meta?.nlPrompt || '',
      successRate: mc.successRate,
      medianEnd: displayAmount(mc.medianEndingReal, inflEnd, dm),
      lifeTax: (dm === "today" ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal),
      heirLeg: displayAmount(mc.medianHeirLegacyReal ?? sum.heirAfterTaxReal, inflEnd, dm),
    };
  });

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Scenario Sandbox &amp; Side-by-Side Comparison</h1>
        <p class="view-subtitle">Clone your active plan to test retiring earlier, relocating to a 0% tax state, downsizing, or LTC shocks.</p>
      </div>
      <div class="btn-row">
        <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
        <button type="button" class="btn btn-primary" id="sc-dup-active">+ Duplicate Active Plan</button>
      </div>
    </div>

    <div class="card" data-calc="card-sc-templates">
      <div class="card-header" style="margin-bottom:10px">
        <div>
          <h2 class="card-title">1-Click "What-If" Scenario Templates</h2>
          <p class="card-subtitle">Instantly create a branched copy of <strong>${esc(activeName)}</strong> with one strategic change.</p>
        </div>
      </div>
      <div class="preset-row" style="margin-bottom:16px">
        <button type="button" class="btn btn-sm btn-secondary" data-tpl="retire2">+ Retire 2 Years Earlier</button>
        <button type="button" class="btn btn-sm btn-secondary" data-tpl="zero_tax">+ Relocate to 0% Tax State (FL/TX)</button>
        <button type="button" class="btn btn-sm btn-secondary" data-tpl="gk_irmaa">+ Guyton-Klinger Guardrails + IRMAA Roth</button>
        <button type="button" class="btn btn-sm btn-secondary" data-tpl="downsize">+ Downsize Home at Age 72</button>
        <button type="button" class="btn btn-sm btn-secondary" data-tpl="ltc_shock">+ Stress Test: 3-Year LTC Shock</button>
      </div>

      <div class="nl-builder-panel" data-help="card-nl-builder">
        <div class="nl-builder-head">
          <span class="nl-builder-title">✨ Create a What-If Scenario in Natural Language <span class="hh-q">?</span></span>
          <span class="nl-builder-sub">100% local &amp; private — combine retirement age, state move, spending, SS age, Roth, rentals, LTC, crashes, windfalls, or consulting income.</span>
        </div>

        <div class="nl-input-row">
          <input
            id="nl-input"
            type="text"
            class="nl-input"
            autocomplete="off"
            placeholder="E.g., Retire at 58, move to Florida, cut spending by 10%, and fill 24% Roth bracket..."
          />
          <button type="button" class="btn btn-primary" id="btn-nl-create" disabled>+ Create &amp; Compare</button>
        </div>

        <div id="nl-preview" class="summary-chips nl-preview-row" hidden></div>

        <div class="nl-try-row">
          <span class="nl-try-label">Try:</span>
          ${NL_EXAMPLE_PROMPTS.map(
            (prompt, idx) =>
              `<button type="button" class="nl-example-chip" data-nl-example="${idx}">${esc(prompt)}</button>`
          ).join('')}
        </div>
      </div>
    </div>

    <div class="card" data-calc="card-sc-compare">
      <div class="card-header">
        <div>
          <h2 class="card-title">Saved Scenarios Comparison (${dm === 'today' ? "Today's Dollars" : "Future Dollars"})</h2>
          <p class="card-subtitle">All scenarios evaluated with identical 500-trial correlated Monte Carlo market paths for an apples-to-apples test.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Retire Age</th>
              <th>State</th>
              <th>Roth / Withdrawal</th>
              <th class="num">MC Success</th>
              <th class="num">Median End Port.</th>
              <th class="num">Lifetime Tax+IRMAA</th>
              <th class="num">Heir After-Tax</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr class="${r.sc.id === activeId ? 'row-active' : ''}">
                <td style="min-width:210px">
                  <div class="sc-name-row">
                    <strong>${esc(r.sc.name)}</strong>
                    ${r.sc.id === activeId ? '<span class="badge badge-blue">Active</span>' : ''}
                  </div>
                  ${r.nlPrompt ? `<div class="sc-prompt-quote">"${esc(r.nlPrompt)}"</div>` : ''}
                </td>
                <td class="mono">${esc(r.retireAgeLabel)}</td>
                <td><strong>${esc(r.stateCode)}</strong></td>
                <td class="muted-sm mono">${esc(r.strategyLabel)}</td>
                <td class="num"><span class="badge ${r.successRate >= 90 ? 'badge-green' : r.successRate >= 75 ? 'badge-amber' : 'badge-red'}">${r.successRate}%</span></td>
                <td class="num"><strong>${esc(fmtCompact(r.medianEnd))}</strong></td>
                <td class="num">${esc(fmtCompact(r.lifeTax))}</td>
                <td class="num" style="color:var(--accent)"><strong>${esc(fmtCompact(r.heirLeg))}</strong></td>
                <td>
                  <div class="btn-row">
                    ${r.sc.id !== activeId ? `<button type="button" class="btn btn-xs btn-secondary" data-open-sc="${esc(r.sc.id)}">Open</button>` : ''}
                    <button type="button" class="btn btn-xs btn-secondary" data-rename-sc="${esc(r.sc.id)}">Rename</button>
                    ${store.scenarios.length > 1 ? `<button type="button" class="btn btn-xs btn-danger-soft" data-del-sc="${esc(r.sc.id)}">Delete</button>` : ''}
                  </div>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Natural-language preview, example chips, Enter submission, & creation
  const nlInput = root.querySelector('#nl-input');
  const nlPreview = root.querySelector('#nl-preview');
  const nlBtn = root.querySelector('#btn-nl-create');
  let lastParsed = null;

  const updateNlPreview = () => {
    const val = nlInput?.value || '';
    lastParsed = parseNaturalLanguageScenario(val, store.activePlan);
    if (lastParsed.changes.length > 0) {
      nlPreview.hidden = false;
      nlPreview.innerHTML = lastParsed.changes
        .map((c) => `<span class="badge badge-green">✓ ${esc(c)}</span>`)
        .join('');
      if (nlBtn) nlBtn.disabled = !store.canEdit;
    } else if (val.trim()) {
      nlPreview.hidden = false;
      nlPreview.innerHTML =
        '<span class="muted-sm">No recognized levers yet — try phrases like "retire at 58", "move to Texas", "cut spending by 10%", "fill 24% Roth", "downsize at 70 for $400k", "30% market crash", or "add $150k gift at age 68".</span>';
      if (nlBtn) nlBtn.disabled = true;
    } else {
      nlPreview.hidden = true;
      nlPreview.innerHTML = '';
      if (nlBtn) nlBtn.disabled = true;
    }
  };

  const submitNlScenario = async () => {
    if (!store.canEdit || !lastParsed || !lastParsed.changes.length) return;
    if (nlBtn) {
      nlBtn.disabled = true;
      nlBtn.textContent = 'Creating…';
    }
    try {
      await store.createScenario(lastParsed.name, lastParsed.plan, false);
    } finally {
      // View re-renders via store.emit() showing the new scenario side-by-side in the table below
    }
  };

  nlInput?.addEventListener('input', updateNlPreview);
  nlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitNlScenario();
    }
  });
  nlBtn?.addEventListener('click', submitNlScenario);

  root.querySelectorAll('[data-nl-example]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const idx = parseInt(chip.getAttribute('data-nl-example'), 10);
      const example = NL_EXAMPLE_PROMPTS[idx];
      if (!example || !nlInput) return;
      nlInput.value = example;
      updateNlPreview();
      nlInput.focus();
    });
  });

  root.querySelector('#sc-dup-active')?.addEventListener('click', async () => {
    if (!store.canEdit) return;
    await store.createScenario(`${store.activeScenario.name} (Copy)`, deepClone(store.activePlan), false);
  });

  root.querySelectorAll('[data-tpl]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!store.canEdit) return;
      const tpl = btn.getAttribute('data-tpl');
      const copy = deepClone(store.activePlan);
      if (copy.meta) delete copy.meta.nlPrompt;
      let name = 'What-If Scenario';
      if (tpl === 'retire2') {
        name = 'Retire 2 Years Earlier';
        copy.household.primary.retireAge = Math.max(48, copy.household.primary.retireAge - 2);
        if (copy.household.includeSpouse) copy.household.spouse.retireAge = Math.max(48, copy.household.spouse.retireAge - 2);
        copy.strategy.rothStartAge = copy.household.primary.retireAge;
      } else if (tpl === 'zero_tax') {
        name = 'Relocate to 0% Tax State (FL)';
        copy.household.retirementState = 'FL';
      } else if (tpl === 'gk_irmaa') {
        name = 'Risk-Based Guardrails + IRMAA Roth';
        copy.strategy.spendingPolicy = 'risk_based_guardrails';
        copy.strategy.rothPolicy = 'fill22_irmaa1';
      } else if (tpl === 'downsize') {
        name = 'Downsize Home at Age 72';
        copy.realEstate.primary.planDownsize = true;
        copy.realEstate.primary.downsizeAge = 72;
      } else if (tpl === 'ltc_shock') {
        name = 'Stress Test: 3-Year LTC Shock';
        copy.strategy.simulateLtcShock = true;
      }
      await store.createScenario(name, copy, false);
    });
  });

  root.querySelectorAll('[data-open-sc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setActiveScenario(btn.getAttribute('data-open-sc'));
    });
  });

  root.querySelectorAll('[data-rename-sc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!store.canEdit) return;
      const id = btn.getAttribute('data-rename-sc');
      const sc = store.scenarios.find((s) => s.id === id);
      const nextName = window.prompt('Rename scenario:', sc?.name || '');
      if (nextName && nextName.trim()) {
        await store.renameScenario(id, nextName.trim());
      }
    });
  });

  root.querySelectorAll('[data-del-sc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!store.canEdit) return;
      const id = btn.getAttribute('data-del-sc');
      if (window.confirm('Delete this scenario permanently?')) {
        await store.deleteScenario(id);
      }
    });
  });
}
