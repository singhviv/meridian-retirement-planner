import { esc } from '../format.js';
import { renderRothView } from './rothView.js';
import { renderWithdrawalsView } from './withdrawalsView.js';
import { renderMedicareLtcView } from './medicareLtcView.js';
import { renderInsightsView } from './insightsView.js';
import { renderCashFlowView } from './cashFlowView.js';
import { renderStressLabView } from './stressLabView.js';
import { renderScenariosView } from './scenariosView.js';
import { renderActionPlanView } from './actionPlanView.js';
import { renderAlertsView } from './alertsView.js';
import { renderGoalsDemosView } from './goalsDemosView.js';
import { computeMilestones } from '../../engine/milestones.js';

function renderDetailPill(store) {
  const isAdv = store.detailLevel === 'advanced';
  return `
    <div class="segmented" role="group" aria-label="Detail level" title="Switch between calm Simple summary view and full Advanced comparison tables">
      <button type="button" class="seg-btn ${!isAdv ? 'active' : ''}" data-detail-lvl="simple">Simple</button>
      <button type="button" class="seg-btn ${isAdv ? 'active' : ''}" data-detail-lvl="advanced">Advanced</button>
    </div>
  `;
}

function bindDetailPill(root, store) {
  root.querySelectorAll('[data-detail-lvl]').forEach((btn) => {
    btn.addEventListener('click', () => store.setDetailLevel(btn.getAttribute('data-detail-lvl')));
  });
}

// -----------------------------------------------------------------------------
// Pillar 3: Optimize (Roth Conversions, Withdrawals & SS, Healthcare, Auto-Opt)
// -----------------------------------------------------------------------------
export function renderOptimizePillarView(root, store) {
  const tab = store.activeOptimizeTab || 'roth';
  const tabs = [
    { id: 'roth', label: '◆ Roth Conversions' },
    { id: 'withdrawals', label: '◩ Withdrawals & SS' },
    { id: 'medicare', label: '✚ Healthcare & LTC' },
    { id: 'insights', label: '✦ Sensitivity & Auto-Opt' },
  ];

  root.innerHTML = `
    <div class="pillar-shell">
      <div class="pillar-bar">
        <div class="pillar-tabs" role="tablist" aria-label="Optimization workspaces">
          ${tabs
            .map(
              (t) => `<button type="button" role="tab" class="pillar-tab ${tab === t.id ? 'active' : ''}" data-opt-tab="${t.id}" aria-selected="${tab === t.id}">${esc(t.label)}</button>`
            )
            .join('')}
        </div>
        <div class="pillar-tools">
          ${renderDetailPill(store)}
        </div>
      </div>
      <div id="pillar-subview-root"></div>
    </div>
  `;

  root.querySelectorAll('[data-opt-tab]').forEach((btn) => {
    btn.addEventListener('click', () => store.setActiveOptimizeTab(btn.getAttribute('data-opt-tab')));
  });
  bindDetailPill(root, store);

  const subRoot = root.querySelector('#pillar-subview-root');
  if (tab === 'withdrawals') renderWithdrawalsView(subRoot, store);
  else if (tab === 'medicare') renderMedicareLtcView(subRoot, store);
  else if (tab === 'insights') renderInsightsView(subRoot, store);
  else renderRothView(subRoot, store);
}

// -----------------------------------------------------------------------------
// Pillar 4: Explore & Stress (Cash Flow & Taxes, Stress Test Lab, Scenarios)
// -----------------------------------------------------------------------------
export function renderExplorePillarView(root, store) {
  const tab = store.activeExploreTab || 'cashflow';
  const tabs = [
    { id: 'cashflow', label: '⇄ Cash Flow & Taxes' },
    { id: 'stress', label: '⚡ Stress Test Lab' },
    { id: 'scenarios', label: '⊞ Compare Scenarios' },
  ];

  root.innerHTML = `
    <div class="pillar-shell">
      <div class="pillar-bar">
        <div class="pillar-tabs" role="tablist" aria-label="Exploration and stress tools">
          ${tabs
            .map(
              (t) => `<button type="button" role="tab" class="pillar-tab ${tab === t.id ? 'active' : ''}" data-exp-tab="${t.id}" aria-selected="${tab === t.id}">${esc(t.label)}</button>`
            )
            .join('')}
        </div>
      </div>
      <div id="pillar-subview-root"></div>
    </div>
  `;

  root.querySelectorAll('[data-exp-tab]').forEach((btn) => {
    btn.addEventListener('click', () => store.setActiveExploreTab(btn.getAttribute('data-exp-tab')));
  });

  const subRoot = root.querySelector('#pillar-subview-root');
  if (tab === 'stress') renderStressLabView(subRoot, store);
  else if (tab === 'scenarios') renderScenariosView(subRoot, store);
  else renderCashFlowView(subRoot, store);
}

// -----------------------------------------------------------------------------
// Pillar 5: Action Center (To-Do & Diffs, Alerts & Dates, Guided Demos)
// -----------------------------------------------------------------------------
export function renderActionCenterPillarView(root, store) {
  const tab = store.activeActionTab || 'todo';
  const today = new Date().toISOString().slice(0, 10);
  const twoYrsOut = `${new Date().getFullYear() + 2}-12-31`;
  const soonCount = computeMilestones(store.activePlan).filter((m) => m.date >= today && m.date <= twoYrsOut).length;

  const tabs = [
    { id: 'todo', label: '☑ To-Do & Blueprint' },
    { id: 'alerts', label: `◷ Alerts & Key Dates (${soonCount})` },
    { id: 'demos', label: '🎯 Guided Video Demos' },
  ];

  root.innerHTML = `
    <div class="pillar-shell">
      <div class="pillar-bar">
        <div class="pillar-tabs" role="tablist" aria-label="Action Center">
          ${tabs
            .map(
              (t) => `<button type="button" role="tab" class="pillar-tab ${tab === t.id ? 'active' : ''}" data-act-tab="${t.id}" aria-selected="${tab === t.id}">${esc(t.label)}</button>`
            )
            .join('')}
        </div>
      </div>
      <div id="pillar-subview-root"></div>
    </div>
  `;

  root.querySelectorAll('[data-act-tab]').forEach((btn) => {
    btn.addEventListener('click', () => store.setActiveActionTab(btn.getAttribute('data-act-tab')));
  });

  const subRoot = root.querySelector('#pillar-subview-root');
  if (tab === 'alerts') renderAlertsView(subRoot, store);
  else if (tab === 'demos') renderGoalsDemosView(subRoot, store);
  else renderActionPlanView(subRoot, store);
}
