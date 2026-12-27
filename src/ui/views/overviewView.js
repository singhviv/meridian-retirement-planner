import { esc, fmtCompact, fmtMoney, displayAmount } from '../format.js';
import { renderFanChart, renderHistoricalCrashChart } from '../../charts/svgCharts.js';
import { runHistoricalCrashStressTests } from '../../engine/monteCarlo.js';
import { analyzeWidowTaxTrap, ROTH_POLICIES, DRAWDOWN_ORDERS, SPENDING_POLICIES } from '../../engine/optimizers.js';
import { getOperatingExpenseTotal, resolveWithdrawalConfig } from '../../data/defaults.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { resolvePlanStartYear } from '../../data/taxTables2026.js';
import { ASSISTANT_QUICK_CHIPS } from '../../engine/assistantGuide.js';
import {
  captureAdvisorSnapshot,
  isChoiceAdvisorEnabled,
  setChoiceAdvisorEnabled,
  showChoiceAdvisor,
  ROTH_POLICY_HINTS,
  DRAWDOWN_ORDER_HINTS,
  SPENDING_POLICY_HINTS,
} from '../choiceAdvisor.js';

export function renderOverviewView(root, store) {
  const plan = store.activePlan;
  const wdCfg = resolveWithdrawalConfig(plan);
  const dm = store.dollarMode;
  const mc = store.getCachedMc();
  const base = mc.base;
  const sum = base.summary;
  const inflEnd = sum.finalInflFactor || 1;
  const demo = getDemoVideoForView('overview');

  const medEnd = displayAmount(mc.medianEndingReal, inflEnd, dm);
  const p10End = displayAmount(mc.p10EndingReal, inflEnd, dm);
  const lifeTax = dm === 'today' ? sum.lifetimeTaxPlusIrmaaReal : (sum.lifetimeTaxPlusIrmaaNominal ?? 0);
  const lifeIrmaa = dm === 'today' ? sum.lifetimeIrmaaReal : (sum.lifetimeIrmaaNominal ?? 0);
  const heirLegReal = mc.medianHeirLegacyReal ?? sum.heirAfterTaxReal;
  const heirTaxFreePct = mc.medianHeirTaxFreeSharePct ?? sum.heirTaxFreeSharePct;
  const heirLeg = displayAmount(heirLegReal, inflEnd, dm);
  const showNetWorth = store.fanChartMode === 'networth';

  const crashes = runHistoricalCrashStressTests(plan);
  const widow = analyzeWidowTaxTrap(plan, base);

  const baseAnnualSpend = (plan.expenses.buckets || []).reduce((acc, b) => {
    const val = b.syncedToPrimary && plan.realEstate.primary.syncToHousingBucket
      ? getOperatingExpenseTotal(plan.realEstate.primary.expenseBreakdown)
      : Number(b.annual) || 0;
    return acc + val;
  }, 0);

  const successClass = mc.successRate >= 90 ? 'good' : mc.successRate >= 75 ? 'warn' : 'bad';
  const hasSpouse = !!plan.household.includeSpouse;
  const pName = (plan.household.primary.name || 'Primary').trim();
  const sName = (plan.household.spouse?.name || 'Spouse').trim();
  const pRetAge = Number(plan.household.primary.retireAge) || 60;
  const sRetAge = hasSpouse ? Number(plan.household.spouse?.retireAge) || 58 : null;
  const advisorOn = isChoiceAdvisorEnabled();
  const surviveCount = crashes.filter((c) => c.survived).length;

  // Plain-English Plan Health Takeaway
  let takeawayTitle = 'On Solid Footing:';
  let takeawayText = `Your spendable accounts last through Age ${sum.finalAge} in ${mc.successRate}% of market futures (${surviveCount}/4 historical crashes survive). Drag any knob below to test trade-offs live.`;
  if (mc.successRate < 75) {
    takeawayTitle = 'Action Recommended:';
    takeawayText = `${mc.successRate}% readiness is below the 85% safety target (${surviveCount}/4 historical crashes survive). Try nudging either retirement age +1–2 yrs, switching to Guardrails or 3-Bucket Shield, or trimming annual spending — each change pops up Pros & Cons.`;
  } else if (mc.successRate < 85) {
    takeawayTitle = 'Watch Margin:';
    takeawayText = `${mc.successRate}% readiness works in most paths (${surviveCount}/4 historical crashes survive), but a small tweak — like +1 working year, Guardrails, or capping Roth below IRMAA — can push you past 85%+.`;
  }

  const fmtCrashOutcome = (c) => {
    if (c.survived) return 'Survives';
    const pTag = `${pName} ${c.depletedAge}`;
    const sTag = hasSpouse && c.depletedSpouseAge != null ? ` (${sName} ${c.depletedSpouseAge})` : '';
    return `Depletes @ ${pTag}${sTag}`;
  };

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Retirement Overview</h1>
        <p class="view-subtitle">Live 500-trial Monte Carlo forecast (${resolvePlanStartYear(plan)} tax rules), historical crash stress tests, and quick what-if levers (${dm === 'today' ? "Today's $" : "Future $"}).</p>
      </div>
      <div class="btn-row">
        <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
        <button type="button" class="btn btn-secondary" id="ov-open-snapshot">Executive Snapshot</button>
        <button type="button" class="btn btn-secondary" id="ov-open-blueprint">📋 Action Plan</button>
        <button type="button" class="btn btn-primary" id="ov-go-plan">Edit Plan Inputs</button>
      </div>
    </div>

    <section class="assistant-hero-card" aria-label="Ask Meridian Assistant">
      <div class="assistant-hero-head">
        <div class="assistant-hero-title">
          <span aria-hidden="true">🧭</span>
          <strong>What would you like to do today?</strong>
        </div>
        <span class="assistant-hero-badge">100% Local · Instant · Voice-Ready</span>
      </div>
      <form id="ov-assistant-form" class="assistant-bar">
        <input
          id="ov-assistant-input"
          type="search"
          class="assistant-input"
          placeholder="Ask where to go, how a number is calculated, or try 'Retire at 58 and move to Florida'…"
          autocomplete="off"
        />
        <button type="button" id="ov-assistant-mic" class="btn btn-secondary assistant-mic-btn" title="Speak what you want to do" aria-label="Voice input">
          <span class="mic-dot" aria-hidden="true">🎙️</span><span class="mic-lbl">Speak</span>
        </button>
        <button type="submit" id="ov-assistant-go" class="btn btn-primary">Show Guide</button>
      </form>
      <div id="ov-assistant-voice-msg" class="assistant-voice-msg" hidden></div>
      <div class="assistant-chips">
        ${ASSISTANT_QUICK_CHIPS.map(
          (c) => `<button type="button" class="assistant-chip" data-assistant-chip="${esc(c.query)}">${esc(c.label)}</button>`
        ).join('')}
      </div>
    </section>

    ${(() => {
      let flowCollapsed = false;
      try {
        flowCollapsed = localStorage.getItem('meridian_overview_flow_collapsed') === '1';
      } catch {}
      return `
      <section class="card flow-guide-card" data-help="card-getting-started" data-no-calc aria-label="Getting Started Flow Chart">
        <div class="card-header" style="margin-bottom:${flowCollapsed ? '0' : '12px'}">
          <div>
            <h2 class="card-title">🗺️ Where to Start &amp; What You Can Do Next <span class="hh-q">?</span></h2>
            <p class="card-subtitle">New to Meridian? Follow this 4-step flow — click any box or chip below to jump straight to that screen.</p>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-xs btn-secondary" id="ov-toggle-flow">${flowCollapsed ? 'Show Flow Chart ▾' : 'Hide Guide ▴'}</button>
          </div>
        </div>
        ${flowCollapsed ? '' : `
        <div class="flow-board">
          <div class="flow-step flow-step-start">
            <div class="flow-step-head">
              <span class="flow-num">1</span>
              <div>
                <div class="flow-step-tag">START HERE · ~3 MIN</div>
                <div class="flow-step-title">Enter Your Inputs</div>
              </div>
            </div>
            <p class="flow-step-desc">Replace the Alex &amp; Maya sample with your household across 5 tabs:</p>
            <div class="flow-links">
              <button type="button" class="flow-chip" data-flow-view="plan" data-flow-tab="household">Ages, Filing &amp; States</button>
              <button type="button" class="flow-chip" data-flow-view="plan" data-flow-tab="income">Salaries, SS &amp; Pensions</button>
              <button type="button" class="flow-chip" data-flow-view="plan" data-flow-tab="expenses">Annual Spending</button>
              <button type="button" class="flow-chip" data-flow-view="plan" data-flow-tab="accounts">IRA, Roth &amp; Brokerage</button>
              <button type="button" class="flow-chip" data-flow-view="plan" data-flow-tab="realestate">Home &amp; Rentals</button>
            </div>
            <button type="button" class="btn btn-primary btn-xs flow-cta" data-flow-view="plan" data-flow-tab="household">Start Step 1: Your Plan →</button>
          </div>

          <div class="flow-arrow" aria-hidden="true">→</div>

          <div class="flow-step">
            <div class="flow-step-head">
              <span class="flow-num">2</span>
              <div>
                <div class="flow-step-tag">CHECK BASELINE</div>
                <div class="flow-step-title">Review Forecast &amp; Taxes</div>
              </div>
            </div>
            <p class="flow-step-desc">See if your plan survives 500 trials &amp; inspect every year’s IRS/state math:</p>
            <div class="flow-links">
              <button type="button" class="flow-chip" data-flow-scroll="#ov-kpi-row">Readiness KPIs &amp; Bands</button>
              <button type="button" class="flow-chip" data-flow-view="cashflow">Cash Flow &amp; Tax Ledger</button>
              <button type="button" class="flow-chip" data-flow-view="assumptions">Return Model &amp; CSV Import</button>
              <button type="button" class="flow-chip" data-flow-view="alerts">Key Dates (.ics Alerts)</button>
            </div>
          </div>

          <div class="flow-arrow" aria-hidden="true">→</div>

          <div class="flow-step">
            <div class="flow-step-head">
              <span class="flow-num">3</span>
              <div>
                <div class="flow-step-tag">OPTIMIZE</div>
                <div class="flow-step-title">Cut Taxes &amp; Protect Income</div>
              </div>
            </div>
            <p class="flow-step-desc">Test Roth conversions, guardrails, Social Security timing &amp; ACA subsidies:</p>
            <div class="flow-links">
              <button type="button" class="flow-chip" data-flow-view="roth">Roth Conversions &amp; IRMAA</button>
              <button type="button" class="flow-chip" data-flow-view="withdrawals">Guardrails &amp; 9×9 SS Grid</button>
              <button type="button" class="flow-chip" data-flow-view="medicare">ACA 400% Cliff &amp; LTC</button>
              <button type="button" class="flow-chip" data-flow-view="insights">Tornado &amp; Auto-Optimizer</button>
            </div>
          </div>

          <div class="flow-arrow" aria-hidden="true">→</div>

          <div class="flow-step">
            <div class="flow-step-head">
              <span class="flow-num">4</span>
              <div>
                <div class="flow-step-tag">STRESS TEST &amp; ACT</div>
                <div class="flow-step-title">Stress Test, Compare &amp; Execute</div>
              </div>
            </div>
            <p class="flow-step-desc">Pressure-test shocks, clone what-ifs, and export your checklist:</p>
            <div class="flow-links">
              <button type="button" class="flow-chip" data-flow-view="stress">⚡ Stress Test Lab</button>
              <button type="button" class="flow-chip" data-flow-view="scenarios">Side-by-Side Scenarios</button>
              <button type="button" class="flow-chip" data-flow-view="action">Action Plan &amp; Diffs</button>
              <button type="button" class="flow-chip" data-flow-view="demos">🎯 Video Goal Playbooks</button>
            </div>
          </div>
        </div>
        `}
      </section>`;
    })()}

    <div class="grid-4" id="ov-kpi-row">
      <div class="kpi-card" data-help="kpi-success">
        <div class="kpi-label">Monte Carlo Readiness <span class="hh-q">?</span></div>
        <div class="kpi-value ${successClass}">${mc.successRate}%${mc.provisional ? '<span class="mc-refining">refining…</span>' : ''}</div>
        <div class="kpi-sub">${mc.successCi95 ? `<span class="mc-ci">95% CI ${mc.successCi95[0]}–${mc.successCi95[1]}%</span> · ` : ''}${mc.trials || 500} tax-aware trials (${esc(mc.model || 'normal')}${mc.stochasticLongevity ? ', random lifespan' : ''}) · Retire @ ${hasSpouse ? `${esc(pName)} ${pRetAge} / ${esc(sName)} ${sRetAge}` : pRetAge}</div>
      </div>
      <div class="kpi-card" data-help="kpi-ending">
        <div class="kpi-label">Median Ending Portfolio <span class="hh-q">?</span></div>
        <div class="kpi-value">${esc(fmtCompact(medEnd))}</div>
        <div class="kpi-sub">Spendable accounts only (P50) · P10 Floor: <strong>${esc(fmtCompact(p10End))}</strong></div>
      </div>
      <div class="kpi-card" data-help="kpi-taxes">
        <div class="kpi-label">Lifetime Taxes + IRMAA <span class="hh-q">?</span></div>
        <div class="kpi-value">${esc(fmtCompact(lifeTax))}</div>
        <div class="kpi-sub">IRMAA: ${esc(fmtCompact(lifeIrmaa))} (${sum.irmaaYears} yrs)</div>
      </div>
      <div class="kpi-card" data-help="kpi-legacy">
        <div class="kpi-label">Heir After-Tax Legacy <span class="hh-q">?</span></div>
        <div class="kpi-value good">${esc(fmtCompact(heirLeg))}</div>
        <div class="kpi-sub">P50 Spendable + Real Estate · ${heirTaxFreePct}% tax-free / stepped-up</div>
      </div>
    </div>

    <div class="plan-summary-strip ${successClass}">
      <div class="plan-summary-main">
        <strong>${esc(takeawayTitle)}</strong>
        <span>${esc(takeawayText)}</span>
      </div>
      <span class="plan-summary-note">Tip: Press <strong>?</strong> for live number breakdowns on any card</span>
    </div>

    <div class="grid-2-1">
      <div class="card" data-help="chart-fan">
        <div class="card-header">
          <div>
            <h2 class="card-title">Portfolio Projection &amp; Confidence Bands <span class="hh-q">?</span></h2>
            <p class="card-subtitle">${
              showNetWorth
                ? 'Showing liquid spendable bands (P10–P90) plus the purple P50 Heir After-Tax Legacy line (incl. Real Estate &amp; Earmarked).'
                : 'Showing liquid spendable accounts only (P10–P90) + Cumulative Taxes — toggle + Heir Legacy to include Real Estate.'
            }</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div class="segmented" role="group" aria-label="Chart scope">
              <button type="button" class="seg-btn ${!showNetWorth ? 'active' : ''}" data-fan-mode="spendable">Spendable Only</button>
              <button type="button" class="seg-btn ${showNetWorth ? 'active' : ''}" data-fan-mode="networth">+ Heir Legacy &amp; Real Estate</button>
            </div>
            <span class="badge badge-green">${dm === 'today' ? "Today's $" : "Future Nominal $"}</span>
          </div>
        </div>
        ${renderFanChart(mc.bands, pRetAge, dm, {
          primaryName: pName,
          spouseRetireAge: sRetAge,
          spouseName: sName,
          showNetWorth,
        })}
      </div>

      <div class="card" data-help="card-whatif">
        <div class="card-header">
          <div>
            <h2 class="card-title">Quick What-If Sandbox <span class="hh-q">?</span></h2>
            <p class="card-subtitle">Adjust any knob for live feedback + Pros &amp; Cons.</p>
          </div>
          <button type="button" id="ov-toggle-advisor" class="advisor-toggle-pill ${advisorOn ? 'active' : ''}" title="Toggle live Pros & Cons popup when changing control knobs">
            ⚖️ Trade-Off Tips: ${advisorOn ? 'ON' : 'OFF'}
          </button>
        </div>

        <div class="slider-group">
          <div class="slider-header">
            <span class="slider-label-with-dot">${hasSpouse ? '<span class="slider-dot" style="background:var(--amber)"></span>' : ''}${esc(pName)} Retirement Age</span>
            <strong id="ov-ret-val"${hasSpouse ? ' style="color:var(--amber)"' : ''}>Age ${pRetAge}</strong>
          </div>
          <input type="range" id="ov-ret-slider"${hasSpouse ? ' class="slider-amber"' : ''} min="45" max="75" step="1" value="${pRetAge}" />
        </div>

        ${
          hasSpouse
            ? `
        <div class="slider-group">
          <div class="slider-header">
            <span class="slider-label-with-dot"><span class="slider-dot" style="background:var(--blue)"></span>${esc(sName)} Retirement Age</span>
            <strong id="ov-spouse-ret-val" style="color:var(--blue)">Age ${sRetAge}</strong>
          </div>
          <input type="range" id="ov-spouse-ret-slider" class="slider-blue" min="45" max="75" step="1" value="${sRetAge}" />
        </div>`
            : ''
        }

        <div class="slider-group">
          <div class="slider-header">
            <span>Annual Base Spending</span>
            <strong id="ov-spend-val">${esc(fmtMoney(baseAnnualSpend))}/yr</strong>
          </div>
          <input type="range" id="ov-spend-slider" min="40000" max="300000" step="2000" value="${Math.min(300000, Math.max(40000, Math.round(baseAnnualSpend)))}" />
        </div>

        <div class="slider-group">
          <div class="slider-header">
            <span>Retirement Target Equities</span>
            <strong id="ov-eq-val">${plan.portfolio.targetEquityPct}% Equities</strong>
          </div>
          <input type="range" id="ov-eq-slider" min="25" max="90" step="5" value="${plan.portfolio.targetEquityPct}" />
        </div>

        <div class="field" style="margin-bottom:12px">
          <label for="ov-roth-select">Roth Conversion Policy</label>
          <select id="ov-roth-select">
            ${ROTH_POLICIES.map(
              (p) => `<option value="${p.id}" ${plan.strategy.rothPolicy === p.id ? 'selected' : ''}>${esc(p.name)}</option>`
            ).join('')}
          </select>
          <div class="field-hint">${esc(ROTH_POLICY_HINTS[plan.strategy.rothPolicy] || '')}</div>
        </div>

        <div class="field" style="margin-bottom:10px">
          <label for="ov-spend-policy-select">Dynamic Spending Policy</label>
          <select id="ov-spend-policy-select">
            ${SPENDING_POLICIES.map(
              (s) => `<option value="${s.id}" ${wdCfg.spendingPolicy === s.id ? 'selected' : ''}>${esc(s.name)}</option>`
            ).join('')}
          </select>
          <div class="field-hint">${esc(SPENDING_POLICY_HINTS[wdCfg.spendingPolicy] || '')}</div>
        </div>

        <div class="field" style="margin-bottom:8px">
          <label for="ov-wd-select">Account Drawdown Order</label>
          <select id="ov-wd-select">
            ${DRAWDOWN_ORDERS.map(
              (w) => `<option value="${w.id}" ${wdCfg.drawdownOrder === w.id ? 'selected' : ''}>${esc(w.name)}</option>`
            ).join('')}
          </select>
          <div class="field-hint">${esc(DRAWDOWN_ORDER_HINTS[wdCfg.drawdownOrder] || '')}</div>
        </div>

        <label class="check-row" style="font-size:12px;margin-top:4px">
          <input type="checkbox" id="ov-3bucket-toggle" ${wdCfg.threeBucketShield ? 'checked' : ''} />
          <span><strong>3-Bucket Cash Shield</strong> (2-yr cash buffer during equity crashes)</span>
        </label>
      </div>
    </div>

    <div class="grid-2">
      <div class="card" data-help="card-crashes">
        <div class="card-header">
          <div>
            <h2 class="card-title">Historical Crash Stress Tester <span class="hh-q">?</span></h2>
            <p class="card-subtitle">Replays retirement day 1 into history's four worst bear markets. Hover any year to inspect exact portfolio values.</p>
          </div>
          <span class="badge ${crashes.every((c) => c.survived) ? 'badge-green' : 'badge-amber'}">
            ${surviveCount} / 4 Survive
          </span>
        </div>
        ${renderHistoricalCrashChart(crashes, dm, {
          primaryName: pName,
          spouseName: hasSpouse ? sName : null,
        })}
        <div class="table-wrap" style="margin-top:12px">
          <table class="data-table">
            <thead>
              <tr><th>Historical Era</th><th>Outcome</th><th class="num">Ending Portfolio</th></tr>
            </thead>
            <tbody>
              ${crashes
                .map(
                  (c) => `
                  <tr>
                    <td><strong>${esc(c.name)}</strong><div class="muted-sm">${esc(c.summary)}</div></td>
                    <td><span class="badge ${c.survived ? 'badge-green' : 'badge-red'}">${esc(fmtCrashOutcome(c))}</span></td>
                    <td class="num"><strong>${esc(fmtCompact(displayAmount(c.endingPortfolioReal, inflEnd, dm)))}</strong></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" data-help="card-widow">
        <div class="card-header">
          <div>
            <h2 class="card-title">Widow's Tax Trap &amp; Survivor Stress Test <span class="hh-q">?</span></h2>
            <p class="card-subtitle">Models early loss of one spouse shifting MFJ → Single (halving brackets &amp; IRMAA cliffs).</p>
          </div>
          ${
            widow.applicable
              ? `<span class="badge ${widow.survives ? 'badge-green' : 'badge-red'}">${widow.survives ? 'Survivor Funded' : 'Shortfall Risk'}</span>`
              : '<span class="badge">Single Plan</span>'
          }
        </div>
        ${
          widow.applicable
            ? `
            <div class="callout ${widow.taxDeltaReal > 50000 ? 'callout-amber' : 'callout-green'}">
              If <strong>${esc(widow.spouseName)}</strong> passes when <strong>${esc(widow.primaryName)}</strong> is <strong>Age ${widow.stressAge}</strong>, filing status drops to Single, the smaller Social Security check ends, and RMDs persist on the full Pre-Tax IRA.
            </div>
            <div class="snapshot-kv-row"><span>Baseline Couple Taxes + IRMAA</span><strong class="num">${esc(fmtMoney(widow.baseTaxesReal))}</strong></div>
            <div class="snapshot-kv-row"><span>Survivor Scenario Taxes + IRMAA</span><strong class="num">${esc(fmtMoney(widow.widowTaxesReal))}</strong></div>
            <div class="snapshot-kv-row"><span>Widow's Tax Trap Impact</span><strong class="num" style="color:${widow.taxDeltaReal > 0 ? 'var(--red)' : 'var(--accent)'}">${widow.taxDeltaReal >= 0 ? '+' : ''}${esc(fmtMoney(widow.taxDeltaReal))}</strong></div>
            <div class="snapshot-kv-row"><span>Survivor IRMAA Exposure</span><strong class="num">${esc(fmtMoney(widow.widowIrmaaReal))} (vs ${esc(fmtMoney(widow.baseIrmaaReal))})</strong></div>
            <div class="snapshot-kv-row"><span>Survivor Ending Portfolio</span><strong class="num">${esc(fmtCompact(widow.widowEndingReal))}</strong></div>
            <p class="muted-sm" style="margin-top:12px">Tip: Proactive MFJ Roth conversions in the early-retirement window shrink Pre-Tax IRAs while both spouses are alive and MFJ brackets are twice as wide.</p>
          `
            : `<p class="muted-sm">Enable "Include Spouse" in Your Plan → Tab 1 to run the couple-to-survivor Widow's Tax Trap stress test.</p>`
        }
      </div>
    </div>
  `;

  root.querySelector('#ov-go-plan')?.addEventListener('click', () => store.setActiveView('plan'));
  root.querySelector('#ov-toggle-flow')?.addEventListener('click', () => {
    try {
      const cur = localStorage.getItem('meridian_overview_flow_collapsed') === '1';
      localStorage.setItem('meridian_overview_flow_collapsed', cur ? '0' : '1');
    } catch {}
    renderOverviewView(root, store);
  });
  root.querySelectorAll('[data-flow-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.getAttribute('data-flow-view');
      const tab = btn.getAttribute('data-flow-tab');
      if (tab) store.activePlanTab = tab;
      if (v) store.setActiveView(v);
    });
  });
  root.querySelectorAll('[data-flow-scroll]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sel = btn.getAttribute('data-flow-scroll');
      const target = sel ? root.querySelector(sel) : null;
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  root.querySelector('#ov-open-snapshot')?.addEventListener('click', () => {
    document.getElementById('btn-snapshot')?.click();
  });
  root.querySelector('#ov-open-blueprint')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('meridian:open-blueprint'));
  });

  const ovForm = root.querySelector('#ov-assistant-form');
  const ovInput = root.querySelector('#ov-assistant-input');
  const ovMic = root.querySelector('#ov-assistant-mic');
  const ovVoiceMsg = root.querySelector('#ov-assistant-voice-msg');

  ovForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (ovVoiceMsg) ovVoiceMsg.hidden = true;
    window.__openAssistantPopup?.(ovInput?.value || '');
  });

  ovMic?.addEventListener('click', () => {
    window.__meridianStartVoice?.({
      inputEl: ovInput,
      micBtn: ovMic,
      statusEl: ovVoiceMsg,
      onResultSubmit: (text) => window.__openAssistantPopup?.(text),
    });
  });

  root.querySelectorAll('[data-assistant-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const q = chip.getAttribute('data-assistant-chip') || '';
      if (ovInput) ovInput.value = q;
      if (ovVoiceMsg) ovVoiceMsg.hidden = true;
      window.__openAssistantPopup?.(q);
    });
  });
  root.querySelector('#ov-toggle-advisor')?.addEventListener('click', (e) => {
    const next = !isChoiceAdvisorEnabled();
    setChoiceAdvisorEnabled(next);
    e.currentTarget.classList.toggle('active', next);
    e.currentTarget.textContent = `⚖️ Trade-Off Tips: ${next ? 'ON' : 'OFF'}`;
  });

  // Live Quick What-If bindings with before/after Pros & Cons Advisor popup + 1-click Undo
  const retSlider = root.querySelector('#ov-ret-slider');
  const retValEl = root.querySelector('#ov-ret-val');
  retSlider?.addEventListener('input', (e) => {
    if (retValEl) retValEl.textContent = `Age ${e.target.value}`;
  });
  retSlider?.addEventListener('change', (e) => {
    const newAge = parseInt(e.target.value, 10);
    const oldAge = Number(store.activePlan.household.primary.retireAge);
    const oldRothStart = store.activePlan.strategy.rothStartAge;
    if (newAge === oldAge) return;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.household.primary.retireAge = newAge;
      if (p.strategy.rothStartAge === oldAge) p.strategy.rothStartAge = newAge;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'retireAge',
      params: { personName: pName, oldAge, newAge },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.household.primary.retireAge = oldAge;
          p.strategy.rothStartAge = oldRothStart;
        });
      },
    });
  });

  const spouseRetSlider = root.querySelector('#ov-spouse-ret-slider');
  const spouseRetValEl = root.querySelector('#ov-spouse-ret-val');
  spouseRetSlider?.addEventListener('input', (e) => {
    if (spouseRetValEl) spouseRetValEl.textContent = `Age ${e.target.value}`;
  });
  spouseRetSlider?.addEventListener('change', (e) => {
    const newAge = parseInt(e.target.value, 10);
    const oldAge = Number(store.activePlan.household.spouse?.retireAge);
    if (newAge === oldAge) return;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      if (p.household.spouse) p.household.spouse.retireAge = newAge;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'retireAge',
      params: { personName: sName, oldAge, newAge },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          if (p.household.spouse) p.household.spouse.retireAge = oldAge;
        });
      },
    });
  });

  const spendSlider = root.querySelector('#ov-spend-slider');
  const spendValEl = root.querySelector('#ov-spend-val');
  spendSlider?.addEventListener('input', (e) => {
    if (spendValEl) spendValEl.textContent = `${fmtMoney(parseInt(e.target.value, 10))}/yr`;
  });
  spendSlider?.addEventListener('change', (e) => {
    const targetTotal = parseInt(e.target.value, 10);
    const oldTotal = Math.round(baseAnnualSpend);
    if (Math.abs(targetTotal - oldTotal) < 500) return;
    const prevBuckets = JSON.parse(JSON.stringify(store.activePlan.expenses.buckets));
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      const current = p.expenses.buckets.reduce((s, b) => s + (Number(b.annual) || 0), 0);
      const diff = targetTotal - current;
      const disc = p.expenses.buckets.find((b) => !b.essential) || p.expenses.buckets[p.expenses.buckets.length - 1];
      if (disc) disc.annual = Math.max(2000, Math.round((Number(disc.annual) || 0) + diff));
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'spending',
      params: { oldVal: oldTotal, newVal: targetTotal },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.expenses.buckets = prevBuckets;
        });
      },
    });
  });

  const eqSlider = root.querySelector('#ov-eq-slider');
  const eqValEl = root.querySelector('#ov-eq-val');
  eqSlider?.addEventListener('input', (e) => {
    if (eqValEl) eqValEl.textContent = `${e.target.value}% Equities`;
  });
  eqSlider?.addEventListener('change', (e) => {
    const eq = parseInt(e.target.value, 10);
    const oldEq = Number(store.activePlan.portfolio.targetEquityPct);
    const oldBond = Number(store.activePlan.portfolio.targetBondPct);
    const oldCash = Number(store.activePlan.portfolio.targetCashPct);
    if (eq === oldEq) return;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.portfolio.targetEquityPct = eq;
      p.portfolio.targetBondPct = Math.max(0, 95 - eq);
      p.portfolio.targetCashPct = 5;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'equities',
      params: { oldVal: oldEq, newVal: eq },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.portfolio.targetEquityPct = oldEq;
          p.portfolio.targetBondPct = oldBond;
          p.portfolio.targetCashPct = oldCash;
        });
      },
    });
  });

  root.querySelector('#ov-roth-select')?.addEventListener('change', (e) => {
    const newPolicy = e.target.value;
    const oldPolicy = store.activePlan.strategy.rothPolicy;
    if (newPolicy === oldPolicy) return;
    const policyName = ROTH_POLICIES.find((p) => p.id === newPolicy)?.name || newPolicy;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.strategy.rothPolicy = newPolicy;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'rothPolicy',
      params: { newPolicy, policyName },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.strategy.rothPolicy = oldPolicy;
        });
      },
    });
  });

  root.querySelector('#ov-spend-policy-select')?.addEventListener('change', (e) => {
    const newPolicy = e.target.value;
    const oldPolicy = resolveWithdrawalConfig(store.activePlan).spendingPolicy;
    if (newPolicy === oldPolicy) return;
    const policyName = SPENDING_POLICIES.find((s) => s.id === newPolicy)?.name || newPolicy;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.strategy.spendingPolicy = newPolicy;
      if (newPolicy === 'guyton_klinger') p.strategy.withdrawalMethod = 'guardrails';
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'spendingPolicy',
      params: { newPolicy, policyName },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.strategy.spendingPolicy = oldPolicy;
        });
      },
    });
  });

  root.querySelector('#ov-wd-select')?.addEventListener('change', (e) => {
    const newOrder = e.target.value;
    const oldOrder = resolveWithdrawalConfig(store.activePlan).drawdownOrder;
    if (newOrder === oldOrder) return;
    const orderName = DRAWDOWN_ORDERS.find((w) => w.id === newOrder)?.name || newOrder;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.strategy.drawdownOrder = newOrder;
      p.strategy.withdrawalMethod = newOrder;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'drawdownOrder',
      params: { newOrder, orderName },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.strategy.drawdownOrder = oldOrder;
          p.strategy.withdrawalMethod = oldOrder;
        });
      },
    });
  });

  root.querySelectorAll('[data-fan-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.fanChartMode = btn.getAttribute('data-fan-mode') === 'networth' ? 'networth' : 'spendable';
      store.emit();
    });
  });

  root.querySelector('#ov-3bucket-toggle')?.addEventListener('change', (e) => {
    const enabled = e.target.checked;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.strategy.threeBucketShield = enabled;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'threeBucketShield',
      params: { enabled },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.strategy.threeBucketShield = !enabled;
        });
      },
    });
  });
}
