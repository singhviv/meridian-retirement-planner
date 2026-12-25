import { esc } from '../format.js';
import { deepClone } from '../../data/defaults.js';
import { PAGE_DEMO_LIST, GOAL_DEMO_LIST, getDemoVideoByKey } from '../../data/demoVideos.js';

export function renderGoalsDemosView(root, store) {
  const activeSubtab = store.activeDemoTab === 'pages' ? 'pages' : 'goals';
  const selectedGoal =
    GOAL_DEMO_LIST.find((g) => g.key === store.selectedGoalKey) || GOAL_DEMO_LIST[0];

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Guided Goals &amp; Laser-Pointer Demos</h1>
        <p class="view-subtitle">Step-by-step 1080p HD voiceover walkthroughs with live laser-pointer highlighting — choose a common retirement goal playbook or explore any page feature by feature.</p>
      </div>
      <div class="btn-row">
        <a class="btn btn-primary watch-demo-btn" href="${esc(selectedGoal.url)}" data-demo-key="${esc(selectedGoal.key)}">▶ Watch Featured Goal</a>
      </div>
    </div>

    <div class="tabs" role="tablist" aria-label="Demo Library Subtabs" style="margin-bottom:16px">
      <button type="button" class="tab-btn ${activeSubtab === 'goals' ? 'active' : ''}" data-demo-subtab="goals" role="tab" aria-selected="${activeSubtab === 'goals'}">
        🎯 Goal-Specific Guided Demos (${GOAL_DEMO_LIST.length})
      </button>
      <button type="button" class="tab-btn ${activeSubtab === 'pages' ? 'active' : ''}" data-demo-subtab="pages" role="tab" aria-selected="${activeSubtab === 'pages'}">
        🧭 Page-by-Page Laser Tutorials (${PAGE_DEMO_LIST.length})
      </button>
    </div>

    ${activeSubtab === 'goals' ? renderGoalsSubtab(selectedGoal, store) : renderPagesSubtab()}
  `;

  // Wire subtab switches
  root.querySelectorAll('[data-demo-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.activeDemoTab = btn.getAttribute('data-demo-subtab');
      store.emit();
    });
  });

  // Wire top Goal Selector Dropdown
  const goalSelect = root.querySelector('#goal-demo-select');
  goalSelect?.addEventListener('change', (e) => {
    store.selectedGoalKey = e.target.value;
    store.emit();
  });

  // Wire clicking any Goal Card to spotlight it
  root.querySelectorAll('[data-select-goal]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      store.selectedGoalKey = el.getAttribute('data-select-goal');
      store.emit();
    });
  });

  // Wire "Jump to Workspace" buttons
  root.querySelectorAll('[data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-jump-view');
      if (target) store.setActiveView(target);
    });
  });

  // Wire "Simulate This Goal Live" buttons (creates a branched What-If Scenario and opens target workspace!)
  root.querySelectorAll('[data-simulate-goal]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!store.canEdit) return;
      const key = btn.getAttribute('data-simulate-goal');
      const goal = getDemoVideoByKey(key);
      if (!goal || typeof goal.applyGoalPlan !== 'function') return;

      const cloned = deepClone(store.activePlan);
      goal.applyGoalPlan(cloned);
      const created = await store.createScenario(goal.simulateName || `Goal: ${goal.short}`, cloned, false);
      if (created) {
        store.setActiveView(goal.targetView || 'scenarios');
      }
    });
  });
}

function renderGoalsSubtab(selectedGoal, store) {
  return `
    <div class="card goal-selector-card" data-help="card-goal-demos" data-no-calc>
      <div class="goal-selector-top">
        <div class="goal-selector-picker">
          <label class="field-label" for="goal-demo-select">Select a Retirement Planning Goal</label>
          <select id="goal-demo-select" class="input goal-select-input">
            ${GOAL_DEMO_LIST.map(
              (g, idx) =>
                `<option value="${esc(g.key)}" ${g.key === selectedGoal.key ? 'selected' : ''}>${idx + 1}. ${esc(g.title)} (${esc(g.category)})</option>`
            ).join('')}
          </select>
        </div>
        <div class="goal-selector-actions">
          <a class="btn btn-primary watch-demo-btn" href="${esc(selectedGoal.url)}" data-demo-key="${esc(selectedGoal.key)}">
            ▶ Watch Guided Demo (${esc(selectedGoal.duration)})
          </a>
          <button type="button" class="btn btn-secondary" data-simulate-goal="${esc(selectedGoal.key)}" ${store.isReadOnly ? 'disabled' : ''}>
            ✨ Simulate This Goal Live
          </button>
          <button type="button" class="btn btn-ghost" data-jump-view="${esc(selectedGoal.targetView)}">
            ↗ Open ${esc(viewLabel(selectedGoal.targetView))}
          </button>
        </div>
      </div>

      <div class="goal-spotlight-grid">
        <div class="goal-part-box">
          <div class="goal-part-kicker">Part 1 · Strategy Blueprint (What to Do &amp; Why)</div>
          <h2 class="goal-part-title">${selectedGoal.icon} ${esc(selectedGoal.title)}</h2>
          <p class="goal-part-summary">${esc(selectedGoal.strategySummary)}</p>
          <ul class="goal-bullet-list">
            ${selectedGoal.strategyBullets.map((b) => `<li>${esc(b)}</li>`).join('')}
          </ul>
        </div>

        <div class="goal-part-box goal-part-steps">
          <div class="goal-part-kicker">Part 2 · Step-by-Step App Walkthrough (Laser-Pointer Demo)</div>
          <h3 class="goal-steps-heading">Exact Clicks &amp; Levers in Meridian</h3>
          <ol class="goal-step-list">
            ${selectedGoal.appSteps.map((s) => `<li>${esc(s)}</li>`).join('')}
          </ol>
          <div class="goal-part-cta-note">
            <strong>Tip:</strong> Watch the narrated laser-pointer demo first, or click <em>✨ Simulate This Goal Live</em> to clone your active plan with these exact settings and compare results in <strong>Scenarios</strong>.
          </div>
        </div>
      </div>
    </div>

    <div class="section-label-row">
      <h2 class="card-title">All ${GOAL_DEMO_LIST.length} Common Retiree Goal Playbooks</h2>
      <span class="muted-sm">Click any card to inspect its 2-part blueprint or launch its narrated laser-pointer walkthrough directly.</span>
    </div>

    <div class="goal-cards-grid">
      ${GOAL_DEMO_LIST.map((g, idx) => {
        const isSelected = g.key === selectedGoal.key;
        return `
          <article class="goal-card ${isSelected ? 'selected' : ''}" data-select-goal="${esc(g.key)}">
            <div class="goal-card-top">
              <span class="badge ${isSelected ? 'badge-green' : 'badge-blue'}">${esc(g.category)}</span>
              <span class="goal-duration-pill">⏱ ${esc(g.duration)}</span>
            </div>
            <h3 class="goal-card-title">${g.icon} ${idx + 1}. ${esc(g.title)}</h3>
            <p class="goal-card-sub">${esc(g.subtitle)}</p>
            <div class="goal-card-actions">
              <a class="btn btn-sm btn-primary watch-demo-btn" href="${esc(g.url)}" data-demo-key="${esc(g.key)}">▶ Watch Demo</a>
              <button type="button" class="btn btn-sm btn-secondary" data-simulate-goal="${esc(g.key)}" ${store.isReadOnly ? 'disabled' : ''}>✨ Try Live</button>
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function renderPagesSubtab() {
  return `
    <div class="card" style="margin-bottom:16px">
      <div class="card-header" style="margin-bottom:0">
        <div>
          <h2 class="card-title">Page-by-Page Step-Through Tutorials (Laser-Pointer Guided)</h2>
          <p class="card-subtitle">Every page walkthrough highlights each KPI, chart, control knob, and dropdown with a live red laser pointer synced to voiceover narration.</p>
        </div>
      </div>
    </div>

    <div class="goal-cards-grid">
      ${PAGE_DEMO_LIST.map(
        (d) => `
          <article class="goal-card page-demo-card">
            <div class="goal-card-top">
              <span class="badge badge-green">${esc(d.short)}</span>
              <span class="goal-duration-pill">⏱ ${esc(d.duration)}</span>
            </div>
            <h3 class="goal-card-title">${esc(d.title)}</h3>
            <p class="goal-card-sub">${esc(d.subtitle)}</p>
            <ul class="page-demo-highlights">
              ${(d.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}
            </ul>
            <div class="goal-card-actions">
              <a class="btn btn-sm btn-primary watch-demo-btn" href="${esc(d.url)}" data-demo-key="${esc(d.key)}">▶ Watch Laser Demo</a>
              <button type="button" class="btn btn-sm btn-secondary" data-jump-view="${esc(d.targetView)}">↗ Open ${esc(viewLabel(d.targetView))}</button>
            </div>
          </article>
        `
      ).join('')}
    </div>
  `;
}

function viewLabel(view) {
  const map = {
    overview: 'Overview',
    plan: 'Your Plan',
    cashflow: 'Cash Flow',
    roth: 'Roth & Tax Map',
    withdrawals: 'Withdrawals & Mix',
    medicare: 'Medicare & LTC',
    alerts: 'Alerts & Dates',
    scenarios: 'Scenarios',
    assumptions: 'Assumptions',
    insights: 'Insights',
    action: 'Action Plan',
  };
  return map[view] || 'Workspace';
}
