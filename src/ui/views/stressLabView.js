import { esc, fmtCompact, displayAmount } from '../format.js';
import {
  DEFAULT_STRESS_CONFIG,
  STRESS_PRESETS,
  normalizeStressConfig,
  buildStressActionItems,
} from '../../engine/stressLab.js';
import { renderStressLabChart } from '../../charts/svgCharts.js';
import { deepClone } from '../../data/defaults.js';

const STRESS_STORAGE_KEY = 'meridian_stress_lab_cfg_v1';

let stressCfg = (() => {
  try {
    const raw = localStorage.getItem(STRESS_STORAGE_KEY);
    return normalizeStressConfig(raw ? JSON.parse(raw) : DEFAULT_STRESS_CONFIG);
  } catch {
    return { ...DEFAULT_STRESS_CONFIG };
  }
})();

let activePresetId = 'rc_standard';
let metricMode = 'success'; // 'success' | 'p10' | 'median'
let selectedScenarioId = null;
let autoRefreshOnRelease = true;

function persistStressCfg() {
  try {
    localStorage.setItem(STRESS_STORAGE_KEY, JSON.stringify(stressCfg));
  } catch {
    // Ignore private storage quota restrictions
  }
}

export function getStressLabState() {
  return { ...stressCfg, metricMode, activePresetId };
}

function fmtDelta(val, unit = 'pts') {
  const num = Math.round(val * 10) / 10;
  if (Math.abs(num) < 0.05) return `0 ${unit}`;
  return `${num > 0 ? '+' : ''}${num.toFixed(1)} ${unit}`;
}

export function renderStressLabView(root, store) {
  const scenarios = store.scenarios || [];
  if (!selectedScenarioId || !scenarios.some((s) => s.id === selectedScenarioId)) {
    selectedScenarioId = store.activePlanId || scenarios[0]?.id || null;
  }
  const targetSc = scenarios.find((s) => s.id === selectedScenarioId) || store.activeScenario;
  const plan = targetSc?.plan || store.activePlan;
  const dm = store.dollarMode;
  const suite = store.getCachedStressSuite(targetSc, stressCfg);
  const bars = suite?.bars || [];
  const base = suite?.baseline;
  const combined = suite?.combined;
  const biggest = suite?.biggestRisk;
  const actionItems = buildStressActionItems(plan, suite);

  const sliderRow = (key, label, min, max, step, valText, color = '#4f46e5', hint = '') => `
    <div class="stress-slider-row">
      <div class="stress-slider-meta">
        <label class="stress-slider-label" for="sl-${key}">${esc(label)}</label>
        ${hint ? `<span class="muted-sm">${esc(hint)}</span>` : ''}
      </div>
      <div class="stress-slider-ctrl">
        <input
          type="range"
          id="sl-${key}"
          data-sl-key="${key}"
          min="${min}"
          max="${max}"
          step="${step}"
          value="${stressCfg[key]}"
          style="accent-color:${color}"
        />
        <span class="stress-slider-val" id="sl-val-${key}">${esc(valText)}</span>
      </div>
    </div>
  `;

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Stress Test Lab</h1>
        <p class="view-subtitle">
          Adjust market, tax, Social Security, longevity, inflation, healthcare &amp; return shocks interactively — see single-factor and compound survival in real time (${dm === 'today' ? "Today's $" : 'Future $'}).
        </p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-secondary" id="btn-sl-reset">Reset Defaults</button>
        <button type="button" class="btn btn-primary" id="btn-sl-refresh">
          ${suite?.updating ? 'Computing…' : '↻ Refresh Stress Test'}
        </button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Baseline Readiness</div>
        <div class="kpi-value ${base?.successRate >= 85 ? 'good' : base?.successRate >= 75 ? 'warn' : 'bad'}">${base?.successRate ?? '—'}%</div>
        <div class="kpi-sub">${suite?.trials || stressCfg.trials} Monte Carlo trials · ${suite?.updating ? 'Refining…' : 'Converged'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">#1 Vulnerability</div>
        <div class="kpi-value ${biggest?.deltaSuccess <= -8 ? 'bad' : biggest?.deltaSuccess < 0 ? 'warn' : 'good'}" style="font-size:21px">
          ${esc(biggest?.label || 'None')}
        </div>
        <div class="kpi-sub">${esc(biggest?.detail || '')} (${fmtDelta(biggest?.deltaSuccess || 0)})</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Combined Compound Shock</div>
        <div class="kpi-value ${combined?.successRate >= 80 ? 'good' : combined?.successRate >= 65 ? 'warn' : 'bad'}">${combined?.successRate ?? '—'}%</div>
        <div class="kpi-sub">${fmtDelta(combined?.deltaSuccess || 0)} vs baseline if all hit at once</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Combined P10 Floor</div>
        <div class="kpi-value">${fmtCompact(displayAmount(combined?.p10EndingReal || 0, combined?.inflEnd || 1, dm))}</div>
        <div class="kpi-sub">Bottom-10% outcome under simultaneous shocks</div>
      </div>
    </div>

    <div class="card" data-help="card-stress-chart">
      <div class="card-header">
        <div>
          <h2 class="card-title">Stress Test Comparison — Probability, Floor &amp; Compound Risk <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Each bar tests one stress independently (matching Right Capital), while the red final bar compounds all active shocks simultaneously through Meridian's full IRS/state tax engine.</p>
        </div>
        <div class="btn-row" style="gap:8px;align-items:center">
          <div class="pill-toggle" role="group" aria-label="Chart metric">
            <button type="button" class="pill-btn ${metricMode === 'success' ? 'active' : ''}" data-sl-metric="success">Success %</button>
            <button type="button" class="pill-btn ${metricMode === 'p10' ? 'active' : ''}" data-sl-metric="p10">P10 Floor</button>
            <button type="button" class="pill-btn ${metricMode === 'median' ? 'active' : ''}" data-sl-metric="median">Median P50</button>
          </div>
          <select id="sl-scenario-select" class="input-inline" aria-label="Tested scenario" style="max-width:220px">
            ${scenarios
              .map((s) => `<option value="${esc(s.id)}" ${s.id === targetSc?.id ? 'selected' : ''}>${esc(s.name)}</option>`)
              .join('')}
          </select>
        </div>
      </div>

      ${renderStressLabChart(bars, metricMode, dm)}

      <div class="stress-chart-footer">
        <div class="muted-sm">
          Hover or tap any bar for full 95% confidence interval, P10/P50 balances, and lifetime tax impact. Dashed line marks Baseline (${base?.successRate ?? '—'}%).
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-sl-scroll-actions">
          Action Items (${actionItems.length}) ↓
        </button>
      </div>
    </div>

    <div class="card" data-help="card-stress-sliders">
      <div class="card-header">
        <div>
          <h2 class="card-title">Stress Shocks &amp; Real-World Presets <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Load a preset or fine-tune any slider below. Runs ${stressCfg.trials} tax-aware MC trials per bar inside a background Web Worker.</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div class="pill-toggle" role="group" aria-label="Market drop timing">
            <button type="button" class="pill-btn ${stressCfg.crashTiming === 'immediate' ? 'active' : ''}" data-sl-timing="immediate">Immediate (Year 0)</button>
            <button type="button" class="pill-btn ${stressCfg.crashTiming === 'retirement' ? 'active' : ''}" data-sl-timing="retirement">At Retirement</button>
          </div>
          <select id="sl-trials-select" class="input-inline" title="Monte Carlo precision per bar">
            <option value="150" ${stressCfg.trials === 150 ? 'selected' : ''}>150 trials (Fast)</option>
            <option value="250" ${stressCfg.trials === 250 ? 'selected' : ''}>250 trials (Standard)</option>
            <option value="500" ${stressCfg.trials === 500 ? 'selected' : ''}>500 trials (Deep)</option>
          </select>
        </div>
      </div>

      <div class="preset-row" style="margin-bottom:14px">
        ${STRESS_PRESETS.map(
          (pr) => `
          <button
            type="button"
            class="btn btn-sm ${activePresetId === pr.id ? 'btn-primary' : 'btn-secondary'}"
            data-sl-preset="${pr.id}"
            title="${esc(pr.description)}"
          >${esc(pr.name)}</button>`
        ).join('')}
      </div>

      <div class="stress-slider-grid">
        ${sliderRow(
          'crashPct',
          stressCfg.crashTiming === 'retirement' ? 'Equity markets drop at retirement by' : 'Equity markets drop immediately by',
          0, 60, 5, `-${stressCfg.crashPct}%`, '#2563eb',
          'Single-year stock shock (bonds capped at +1%)'
        )}
        ${sliderRow(
          'taxIncreasePct',
          'Tax expense will be higher by',
          0, 50, 5, `+${stressCfg.taxIncreasePct}%`, '#0891b2',
          'Scales Federal, LTCG, NIIT & State tax rates'
        )}
        ${sliderRow(
          'ssCutPct',
          'Social Security will be reduced by',
          0, 50, 5, `-${stressCfg.ssCutPct}%`, '#16a34a',
          'Immediate benefit reduction across both spouses'
        )}
        ${sliderRow(
          'longevityExtraYears',
          'You (and spouse) will live longer by',
          0, 12, 1, `+${stressCfg.longevityExtraYears} yrs`, '#0d9488',
          'Extends fixed & Gompertz mortality horizons'
        )}
        ${sliderRow(
          'inflationShiftPct',
          'Inflation will be higher by',
          0, 4.0, 0.5, `+${stressCfg.inflationShiftPct.toFixed(1)}%/yr`, '#d97706',
          'Raises CPI every projection year'
        )}
        ${sliderRow(
          'healthcareIncreasePct',
          'Health care cost will be higher by',
          0, 60, 5, `+${stressCfg.healthcareIncreasePct}%`, '#dc2626',
          'Scales Medicare, ACA premiums & LTC expenses'
        )}
        ${sliderRow(
          'assetReturnDropPct',
          'Asset return will be lower by',
          0, 4.0, 0.5, `-${stressCfg.assetReturnDropPct.toFixed(1)}%/yr`, '#9333ea',
          'Uniform annual return drag across equities, bonds & cash'
        )}
      </div>

      <div class="stress-controls-bar">
        <label class="check-row" style="font-size:12.5px">
          <input type="checkbox" id="sl-auto-refresh" ${autoRefreshOnRelease ? 'checked' : ''} />
          <span>Auto-recalculate on slider release</span>
        </label>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-sl-clone">
            + Save Combined Stress to Scenarios
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-sl-refresh-2">
            ↻ Refresh Chart
          </button>
        </div>
      </div>
    </div>

    <div class="card" id="stress-action-items-card" data-help="card-stress-actions">
      <div class="card-header">
        <div>
          <h2 class="card-title">Stress Impact Breakdown &amp; Mitigation Action Items <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Exact numerical impact per shock plus Meridian mitigations tailored to ${esc(targetSc?.name || 'your plan')}.</p>
        </div>
      </div>

      <div class="stress-actions-grid">
        ${actionItems
          .map(
            (item) => `
          <div class="callout ${item.severity === 'high' ? 'callout-red' : item.severity === 'med' ? 'callout-amber' : 'callout-green'}" style="margin:0;display:flex;flex-direction:column;justify-content:space-between;gap:8px">
            <div>
              <div style="font-weight:700;font-size:13.5px;margin-bottom:4px">${esc(item.title)}</div>
              <div style="font-size:12.5px;line-height:1.45">${esc(item.impact)}</div>
            </div>
            <div>
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                data-sl-action="${esc(item.applyType)}"
                data-sl-view="${esc(item.view)}"
              >${esc(item.actionLabel)}</button>
            </div>
          </div>`
          )
          .join('')}
      </div>

      <div class="table-wrap" style="margin-top:16px">
        <table class="data-table">
          <thead>
            <tr>
              <th>Stress Scenario</th>
              <th>Assumption Applied</th>
              <th class="num">Success %</th>
              <th class="num">Δ vs Base</th>
              <th class="num">P10 Stress Floor</th>
              <th class="num">Median Ending (P50)</th>
              <th class="num">Lifetime Tax + IRMAA</th>
            </tr>
          </thead>
          <tbody>
            ${bars
              .map((b) => {
                const p10 = displayAmount(b.p10EndingReal || 0, b.inflEnd || 1, dm);
                const p50 = displayAmount(b.medianEndingReal || 0, b.inflEnd || 1, dm);
                const tx = dm === 'today' ? b.lifetimeTaxReal : b.lifetimeTaxReal * (b.inflEnd || 1);
                return `
                  <tr class="${b.isCombined ? 'row-highlight' : ''}">
                    <td>
                      <span class="legend-swatch" style="background:${b.color};display:inline-block;vertical-align:middle;margin-right:6px"></span>
                      <strong>${esc(b.label)}</strong>
                    </td>
                    <td class="muted-sm">${esc(b.detail)}</td>
                    <td class="num"><strong>${b.successRate}%</strong></td>
                    <td class="num"><span class="badge ${b.isBaseline ? '' : b.deltaSuccess <= -4 ? 'badge-red' : b.deltaSuccess < 0 ? 'badge-amber' : 'badge-green'}">${b.isBaseline ? 'Baseline' : esc(fmtDelta(b.deltaSuccess))}</span></td>
                    <td class="num">${esc(fmtCompact(p10))}</td>
                    <td class="num">${esc(fmtCompact(p50))}</td>
                    <td class="num">${esc(fmtCompact(tx))}</td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Wire controls
  root.querySelector('#sl-scenario-select')?.addEventListener('change', (e) => {
    selectedScenarioId = e.target.value;
    renderStressLabView(root, store);
  });

  root.querySelectorAll('[data-sl-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      metricMode = btn.getAttribute('data-sl-metric');
      renderStressLabView(root, store);
    });
  });

  root.querySelectorAll('[data-sl-timing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stressCfg = normalizeStressConfig({ ...stressCfg, crashTiming: btn.getAttribute('data-sl-timing') });
      activePresetId = 'custom';
      persistStressCfg();
      store.invalidateStressCache();
      renderStressLabView(root, store);
    });
  });

  root.querySelector('#sl-trials-select')?.addEventListener('change', (e) => {
    stressCfg = normalizeStressConfig({ ...stressCfg, trials: Number(e.target.value) });
    persistStressCfg();
    store.invalidateStressCache();
    renderStressLabView(root, store);
  });

  root.querySelectorAll('[data-sl-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = STRESS_PRESETS.find((x) => x.id === btn.getAttribute('data-sl-preset'));
      if (!p) return;
      activePresetId = p.id;
      stressCfg = normalizeStressConfig({ ...p.config, trials: stressCfg.trials });
      persistStressCfg();
      store.invalidateStressCache();
      renderStressLabView(root, store);
    });
  });

  const formatSliderValue = (key, rawVal) => {
    const v = Number(rawVal);
    if (key === 'crashPct') return `-${v}%`;
    if (key === 'taxIncreasePct' || key === 'healthcareIncreasePct') return `+${v}%`;
    if (key === 'ssCutPct') return `-${v}%`;
    if (key === 'longevityExtraYears') return `+${v} yrs`;
    if (key === 'inflationShiftPct') return `+${v.toFixed(1)}%/yr`;
    if (key === 'assetReturnDropPct') return `-${v.toFixed(1)}%/yr`;
    return String(v);
  };

  root.querySelectorAll('[data-sl-key]').forEach((input) => {
    const key = input.getAttribute('data-sl-key');
    input.addEventListener('input', () => {
      stressCfg = normalizeStressConfig({ ...stressCfg, [key]: Number(input.value) });
      activePresetId = 'custom';
      const valEl = root.querySelector(`#sl-val-${key}`);
      if (valEl) valEl.textContent = formatSliderValue(key, stressCfg[key]);
      persistStressCfg();
    });
    input.addEventListener('change', () => {
      if (autoRefreshOnRelease) {
        store.invalidateStressCache();
        renderStressLabView(root, store);
      }
    });
  });

  root.querySelector('#sl-auto-refresh')?.addEventListener('change', (e) => {
    autoRefreshOnRelease = e.target.checked;
  });

  const triggerRefresh = () => {
    store.invalidateStressCache();
    renderStressLabView(root, store);
  };
  root.querySelector('#btn-sl-refresh')?.addEventListener('click', triggerRefresh);
  root.querySelector('#btn-sl-refresh-2')?.addEventListener('click', triggerRefresh);

  root.querySelector('#btn-sl-reset')?.addEventListener('click', () => {
    activePresetId = 'rc_standard';
    stressCfg = { ...DEFAULT_STRESS_CONFIG };
    persistStressCfg();
    store.invalidateStressCache();
    renderStressLabView(root, store);
  });

  root.querySelector('#btn-sl-scroll-actions')?.addEventListener('click', () => {
    root.querySelector('#stress-action-items-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const cloneStressedScenario = async () => {
    if (!store.canEdit) {
      alert('Cloning a scenario requires editing permission.');
      return;
    }
    const basePlan = deepClone(plan);
    basePlan.strategy.crashPctAtRetirement = stressCfg.crashPct;
    basePlan.strategy.crashAge =
      stressCfg.crashTiming === 'retirement'
        ? Number(basePlan.household?.primary?.retireAge) || 60
        : undefined;
    basePlan.strategy.ssHaircutPct = stressCfg.ssCutPct;
    basePlan.strategy.ssHaircutYear = new Date().getFullYear();
    basePlan.household.primary.longevityAge =
      (Number(basePlan.household.primary.longevityAge) || 92) + stressCfg.longevityExtraYears;
    if (basePlan.household.includeSpouse && basePlan.household.spouse) {
      basePlan.household.spouse.longevityAge =
        (Number(basePlan.household.spouse.longevityAge) || 95) + stressCfg.longevityExtraYears;
    }
    basePlan.expenses.inflationRate =
      (Number(basePlan.expenses.inflationRate) || 0.025) + stressCfg.inflationShiftPct / 100;
    basePlan.portfolio.returnShift =
      (Number(basePlan.portfolio.returnShift) || 0) - stressCfg.assetReturnDropPct / 100;
    if (stressCfg.taxIncreasePct >= 15) basePlan.strategy.taxLawScenario = 'higher_rates';
    await store.addScenario(`Stress Test: ${targetSc?.name || 'Plan'}`, basePlan);
    store.setActiveView('scenarios');
  };

  root.querySelector('#btn-sl-clone')?.addEventListener('click', cloneStressedScenario);

  root.querySelectorAll('[data-sl-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.getAttribute('data-sl-action');
      const targetView = btn.getAttribute('data-sl-view');
      if (act === 'clone_stressed') {
        await cloneStressedScenario();
        return;
      }
      if ((act === 'enable_rbg' || act === 'enable_3bucket') && store.canEdit) {
        if (targetSc && targetSc.id !== store.activePlanId) {
          store.setActiveScenario(targetSc.id);
        }
        store.mutateActivePlan((p) => {
          if (act === 'enable_rbg') {
            p.strategy.spendingPolicy = 'risk_based_guardrails';
            p.strategy.withdrawalStrategy = 'risk_based_guardrails';
          }
          if (act === 'enable_3bucket') {
            p.strategy.threeBucketShield = true;
          }
        }, { immediate: true });
        store.invalidateStressCache();
        return;
      }
      if (targetView) store.setActiveView(targetView);
    });
  });
}
