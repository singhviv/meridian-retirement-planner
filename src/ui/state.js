import {
  collection,
  doc,
  query,
  where,
  onSnapshot,
  setDoc,
  deleteDoc,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase.js';
import {
  createDemoPlan,
  createBlankPlan,
  migratePlanSchema,
  deepClone,
  CURRENT_SCHEMA_VERSION,
  getEffectiveAccounts,
} from '../data/defaults.js';
import { runMonteCarlo } from '../engine/monteCarlo.js';
import { runStressSuite, normalizeStressConfig } from '../engine/stressLab.js';
import { exportRuntimeTaxPacks, getAvailableTaxYears, getTaxTable } from '../data/taxTables2026.js';
import { autoVersion } from './versions.js';

const SAVE_DEBOUNCE_MS = 2500;
const DRAFT_STORAGE_KEY = 'meridian_autosave_drafts_v1';
const NAV_STORAGE_KEY = 'meridian_nav_state_v1';

function isActivelyEditingForm() {
  const el = document.activeElement;
  if (!el) return false;
  const viewRoot = document.getElementById('view-root');
  if (!viewRoot || !viewRoot.contains(el)) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(type);
  }
  return false;
}

function readJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or private browsing fallback — Cloud Firestore still persists
  }
}

export function hasWizardUrlTrigger() {
  try {
    const qs = new URLSearchParams(window.location.search);
    const wq = (qs.get('wizard') || '').toLowerCase();
    const oq = (qs.get('onboarding') || '').toLowerCase();
    const mq = (qs.get('mode') || '').toLowerCase();
    const rq = (qs.get('reset') || '').toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();
    return (
      ['1', 'true', 'yes'].includes(wq) ||
      ['1', 'true', 'yes'].includes(oq) ||
      mq === 'wizard' ||
      rq === 'wizard' ||
      ['#wizard', '#/wizard', '#onboarding', '#/onboarding'].includes(hash)
    );
  } catch {
    return false;
  }
}

function clearWizardUrlTrigger() {
  try {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    const url = new URL(window.location.href);
    let changed = false;
    for (const k of ['wizard', 'onboarding', 'mode', 'reset']) {
      if (url.searchParams.has(k)) {
        url.searchParams.delete(k);
        changed = true;
      }
    }
    if (['#wizard', '#/wizard', '#onboarding', '#/onboarding'].includes((url.hash || '').toLowerCase())) {
      url.hash = '';
      changed = true;
    }
    if (changed) {
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {}
}

export class MeridianStore {
  constructor() {
    this.user = null;
    this.userRole = null; // 'owner' | 'admin' | 'user'
    this.authorizedUsers = []; // [{ id, email, displayName, role, addedBy, createdAt, updatedAt }]
    this.scenarios = [];
    this.activePlanId = null;
    this.dollarMode = 'today';
    this.theme = 'light';
    this.hoverHelp = false;
    try {
      this.calcHelp = localStorage.getItem('meridian_calc_help') === '1';
      if (this.calcHelp) this.hoverHelp = false;
    } catch {
      this.calcHelp = false;
    }
    const forceWizard = hasWizardUrlTrigger();
    let stage = 0;
    try {
      if (forceWizard) {
        localStorage.removeItem('meridian_v2_onboarded_v1');
        localStorage.removeItem('meridian_v2_unlock_stage_v1');
      } else {
        const storedStage = parseInt(localStorage.getItem('meridian_v2_unlock_stage_v1') || '0', 10);
        const oldDone = localStorage.getItem('meridian_v2_onboarded_v1') === '1';
        if (Number.isFinite(storedStage) && storedStage > 0) {
          stage = Math.max(0, Math.min(4, storedStage));
        } else if (oldDone) {
          stage = 1;
        }
      }
    } catch {
      stage = 0;
    }
    this.unlockStage = stage; // 0=wizard, 1=Overview+MyPlan, 2=+Optimize, 3=+Explore&Stress, 4=+ActionCenter(All)
    this.onboardingCompleted = stage >= 1;
    this.onboardingStep = 0;
    this.justUnlockedOverview = false;
    this.justUnlockedStage = null;
    this.activeView = this.onboardingCompleted ? 'overview' : 'onboarding';
    this.activePlanTab = 'household';
    this.activeOptimizeTab = 'roth';
    this.activeExploreTab = 'cashflow';
    this.activeActionTab = 'todo';
    this.activeWithdrawalsTab = 'guardrails';
    this.activeDemoTab = 'goals';
    this.selectedGoalKey = 'goal_heir_legacy';
    this.fanChartMode = 'spendable';
    this.demoBannerDismissed = false;
    this.whatIfDraftPlan = null;
    try {
      this.uxMode = localStorage.getItem('meridian_ux_mode_v1') === 'classic' ? 'classic' : 'streamlined';
      this.detailLevel = localStorage.getItem('meridian_detail_level_v1') === 'advanced' ? 'advanced' : 'simple';
    } catch {
      this.uxMode = 'streamlined';
      this.detailLevel = 'simple';
    }
    if (this.uxMode === 'classic' && this.onboardingCompleted && this.unlockStage < 4) {
      this.unlockStage = 4;
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.ux = this.uxMode;
      document.body.dataset.onboarded = this.onboardingCompleted ? 'true' : 'false';
      document.body.dataset.unlockStage = String(this.unlockStage);
    }
    this.saveState = 'synced'; // 'synced' | 'unsaved' | 'saving' | 'recovered' | 'error'
    this.saveError = null;
    this.lastSavedAt = null;
    this.initialized = false;

    this._unsubPlans = null;
    this._unsubSettings = null;
    this._unsubUsers = null;
    this._unsubSelfRole = null;
    this._saveTimer = null;
    this._pendingPlanIds = new Set();
    this._lastLocalWriteStamps = new Map();
    this._deferredRender = false;
    this._inflightFlush = null;
    this._listeners = new Set();
    this._saveStatusListeners = new Set();
    this._mcCache = new Map();
    this._stressCache = new Map();
    this._stressProvisional = new Map();
    this._seeding = false;
    this._onAccessRevoked = null;
    this._restoredNav = false;

    // When focus leaves all text inputs (e.g. clicking outside form fields), apply any deferred summary/remote refresh
    document.addEventListener('focusout', () => {
      if (!this._deferredRender) return;
      setTimeout(() => {
        if (this._deferredRender && !isActivelyEditingForm()) {
          this._deferredRender = false;
          this.emit();
        }
      }, 0);
    });

    window.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flushPendingSaves();
    });
    window.addEventListener('pagehide', () => {
      this._persistAllPendingDraftsLocally();
      this.flushPendingSaves();
    });
    window.addEventListener('beforeunload', (e) => {
      if (this.canEdit && this._pendingPlanIds.size > 0) {
        this._persistAllPendingDraftsLocally();
        this.flushPendingSaves();
        e.preventDefault();
        e.returnValue = '';
      }
    });
    window.addEventListener('online', () => {
      if (this.canEdit && this._pendingPlanIds.size > 0) {
        this.flushPendingSaves();
      }
    });
  }

  markDeferredRender() {
    this._deferredRender = true;
  }

  get isOwner() {
    return this.userRole === 'owner';
  }

  get canEdit() {
    return this.userRole === 'owner' || this.userRole === 'admin';
  }

  get isReadOnly() {
    return this.userRole === 'user';
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  onSaveStatusChange(fn) {
    this._saveStatusListeners.add(fn);
    return () => this._saveStatusListeners.delete(fn);
  }

  emit() {
    for (const fn of this._listeners) fn(this);
  }

  _emitSaveStatus() {
    for (const fn of this._saveStatusListeners) fn(this);
  }

  get activeScenario() {
    return this.scenarios.find((s) => s.id === this.activePlanId) || this.scenarios[0] || null;
  }

  get activePlan() {
    return this.activeScenario?.plan || createDemoPlan();
  }

  invalidateMcAndEmit() {
    this._mcCache?.clear();
    this._mcProvisional?.clear();
    this._stressCache?.clear();
    this._stressProvisional?.clear();
    this.emit();
  }

  invalidateStressCache() {
    this._stressCache?.clear();
    this._stressProvisional?.clear();
  }

  // Full tax-aware Monte Carlo (every trial re-runs the whole engine) executes in a Web Worker.
  // Until the worker answers, callers receive a quick provisional estimate flagged `provisional: true`.
  getCachedMc(scenario) {
    const sc = scenario || this.activeScenario;
    if (!sc) return null;
    const taxSig = getAvailableTaxYears()
      .map((y) => `${y}:${getTaxTable(y)?.verifiedOn || ''}`)
      .join(',');
    const key = `${sc.id}:${taxSig}:${JSON.stringify(sc.plan)}`;
    if (this._mcCache.has(key)) return this._mcCache.get(key);
    const trials = Math.max(100, Math.min(2000, Number(sc.plan?.portfolio?.mcTrials) || 500));
    const worker = this._getMcWorker();
    if (!worker) {
      if (this._mcCache.size > 16) this._mcCache.clear();
      this._mcCache.set(key, runMonteCarlo(sc.plan, { trials }));
      return this._mcCache.get(key);
    }
    if (!this._mcProvisional) this._mcProvisional = new Map();
    if (!this._mcProvisional.has(key)) {
      if (this._mcProvisional.size > 16) this._mcProvisional.clear();
      const quick = runMonteCarlo(sc.plan, { trials: 60 });
      this._mcProvisional.set(key, { ...quick, provisional: true });
      this._postMcJob(key, sc.plan, { trials });
    }
    return this._mcProvisional.get(key);
  }

  _getMcWorker() {
    if (this._mcWorker !== undefined) return this._mcWorker;
    try {
      if (typeof Worker === 'undefined') throw new Error('no worker');
      this._mcWorker = new Worker(new URL('../engine/mcWorker.js', import.meta.url), { type: 'module' });
      this._mcJobs = new Map();
      this._mcWorker.onmessage = (e) => {
        const { id, result, error } = e.data || {};
        const job = this._mcJobs.get(id);
        this._mcJobs.delete(id);
        this._mcBusy = false;
        this._pumpMcQueue();
        if (!job) return;
        if (error) {
          console.warn('Monte Carlo worker error', error);
          return;
        }
        if (this._mcCache.size > 16) this._mcCache.clear();
        this._mcCache.set(job.key, result);
        clearTimeout(this._mcEmitTimer);
        this._mcEmitTimer = setTimeout(() => this.emit(), 30);
      };
      this._mcWorker.onerror = () => {
        this._mcWorker = null;
      };
    } catch {
      this._mcWorker = null;
    }
    return this._mcWorker;
  }

  _postMcJob(key, plan, options) {
    // Latest-wins queue per scenario: stale jobs for older edits are dropped before they reach the worker
    if (!this._mcQueue) this._mcQueue = new Map();
    const scenarioId = key.slice(0, key.indexOf(':'));
    this._mcQueue.set(scenarioId, { key, plan: JSON.parse(JSON.stringify(plan)), options });
    this._pumpMcQueue();
  }

  _pumpMcQueue() {
    if (this._mcBusy || !this._mcQueue?.size || !this._mcWorker) return;
    const [scenarioId, job] = this._mcQueue.entries().next().value;
    this._mcQueue.delete(scenarioId);
    this._mcJobSeq = (this._mcJobSeq || 0) + 1;
    const id = this._mcJobSeq;
    this._mcJobs.set(id, { key: job.key });
    this._mcBusy = true;
    this._mcWorker.postMessage({
      id,
      plan: job.plan,
      options: job.options,
      runtimePacks: exportRuntimeTaxPacks(),
    });
  }

  getCachedStressSuite(scenario, rawStressCfg) {
    const sc = scenario || this.activeScenario;
    if (!sc) return null;
    const cfg = normalizeStressConfig(rawStressCfg);
    const taxSig = getAvailableTaxYears()
      .map((y) => `${y}:${getTaxTable(y)?.verifiedOn || ''}`)
      .join(',');
    const key = `${sc.id}:${taxSig}:${JSON.stringify(cfg)}:${JSON.stringify(sc.plan)}`;
    if (!this._stressCache) this._stressCache = new Map();
    if (this._stressCache.has(key)) return this._stressCache.get(key);

    const worker = this._getStressWorker();
    if (!worker) {
      if (this._stressCache.size > 8) this._stressCache.clear();
      const full = runStressSuite(sc.plan, cfg);
      this._stressCache.set(key, full);
      return full;
    }

    if (!this._stressProvisional) this._stressProvisional = new Map();
    if (!this._stressProvisional.has(key)) {
      if (this._stressProvisional.size > 8) this._stressProvisional.clear();
      const quick = runStressSuite(sc.plan, cfg, { trials: 60 });
      this._stressProvisional.set(key, { ...quick, updating: true });
      const cachedBase = this._mcCache?.get(`${sc.id}:${taxSig}:${JSON.stringify(sc.plan)}`);
      const matchingBase = cachedBase && cachedBase.trials === cfg.trials ? cachedBase : null;
      this._postStressJob(key, sc.id, sc.plan, cfg, matchingBase);
    }
    return this._stressProvisional.get(key);
  }

  _getStressWorker() {
    if (this._stressWorker !== undefined) return this._stressWorker;
    try {
      if (typeof Worker === 'undefined') throw new Error('no worker');
      this._stressWorker = new Worker(new URL('../engine/mcWorker.js', import.meta.url), { type: 'module' });
      this._stressJobs = new Map();
      this._stressWorker.onmessage = (e) => {
        const { id, result, error } = e.data || {};
        const job = this._stressJobs.get(id);
        this._stressJobs.delete(id);
        this._stressBusy = false;
        this._pumpStressQueue();
        if (!job) return;
        if (error) {
          console.warn('Stress Lab worker error', error);
          return;
        }
        if (this._stressCache.size > 8) this._stressCache.clear();
        this._stressCache.set(job.key, { ...result, updating: false });
        clearTimeout(this._stressEmitTimer);
        this._stressEmitTimer = setTimeout(() => this.emit(), 30);
      };
      this._stressWorker.onerror = () => {
        this._stressWorker = null;
      };
    } catch {
      this._stressWorker = null;
    }
    return this._stressWorker;
  }

  _postStressJob(key, scenarioId, plan, stressConfig, baseMc = null) {
    if (!this._stressQueue) this._stressQueue = new Map();
    this._stressQueue.set(scenarioId, {
      key,
      plan: JSON.parse(JSON.stringify(plan)),
      stressConfig,
      baseMc,
    });
    this._pumpStressQueue();
  }

  _pumpStressQueue() {
    if (this._stressBusy || !this._stressQueue?.size || !this._stressWorker) return;
    const [scenarioId, job] = this._stressQueue.entries().next().value;
    this._stressQueue.delete(scenarioId);
    this._stressJobSeq = (this._stressJobSeq || 0) + 1;
    const id = this._stressJobSeq;
    this._stressJobs.set(id, { key: job.key });
    this._stressBusy = true;
    this._stressWorker.postMessage({
      id,
      type: 'stress_suite',
      plan: job.plan,
      stressConfig: job.stressConfig,
      options: { trials: job.stressConfig.trials },
      baseMc: job.baseMc,
      runtimePacks: exportRuntimeTaxPacks(),
    });
  }

  // --- Layer A: Synchronous Crash-Recovery Local Write-Ahead Drafts ---
  _getAllLocalDrafts() {
    return readJsonStorage(DRAFT_STORAGE_KEY, {});
  }

  _persistDraftLocally(sc, isNew = false) {
    if (!sc || !sc.id || !this.canEdit) return;
    const drafts = this._getAllLocalDrafts();
    drafts[sc.id] = {
      id: sc.id,
      name: sc.name,
      isDemo: Boolean(sc.isDemo),
      ownerId: sc.ownerId || this.user?.uid || '',
      ownerEmail: (sc.ownerEmail || this.user?.email || '').trim().toLowerCase(),
      plan: sc.plan,
      createdAt: sc.createdAt || new Date().toISOString(),
      updatedAt: sc.updatedAt || new Date().toISOString(),
      dirty: true,
      isNew: Boolean(isNew),
      savedBy: (this.user?.email || '').trim().toLowerCase(),
    };
    writeJsonStorage(DRAFT_STORAGE_KEY, drafts);
  }

  _persistAllPendingDraftsLocally() {
    for (const id of this._pendingPlanIds) {
      const sc = this.scenarios.find((s) => s.id === id);
      if (sc) this._persistDraftLocally(sc);
    }
  }

  _clearLocalDraft(planId) {
    if (!planId) return;
    const drafts = this._getAllLocalDrafts();
    if (planId in drafts) {
      delete drafts[planId];
      writeJsonStorage(DRAFT_STORAGE_KEY, drafts);
    }
  }

  _saveNavState() {
    if (!this.user?.email) return;
    const key = `${NAV_STORAGE_KEY}:${this.user.email.trim().toLowerCase()}`;
    writeJsonStorage(key, {
      activeView: this.activeView,
      activePlanTab: this.activePlanTab,
      activeOptimizeTab: this.activeOptimizeTab,
      activeExploreTab: this.activeExploreTab,
      activeActionTab: this.activeActionTab,
      activePlanId: this.activePlanId,
    });
  }

  _restoreNavState() {
    if (this._restoredNav || !this.user?.email) return;
    this._restoredNav = true;
    const key = `${NAV_STORAGE_KEY}:${this.user.email.trim().toLowerCase()}`;
    const saved = readJsonStorage(key, null);
    if (!saved) return;
    const validViews = new Set([
      'onboarding', 'overview', 'plan', 'optimize', 'explore', 'action_center',
      'cashflow', 'assumptions', 'roth', 'withdrawals',
      'medicare', 'insights', 'action', 'alerts', 'scenarios', 'stress', 'demos', 'accounts',
    ]);
    const validTabs = new Set(['household', 'income', 'expenses', 'accounts', 'realestate', 'assumptions']);
    if (saved.activeOptimizeTab) this.activeOptimizeTab = saved.activeOptimizeTab;
    if (saved.activeExploreTab) this.activeExploreTab = saved.activeExploreTab;
    if (saved.activeActionTab) this.activeActionTab = saved.activeActionTab;
    if (saved.activePlanTab && validTabs.has(saved.activePlanTab)) {
      this.activePlanTab = saved.activePlanTab;
    }
    if (!this.onboardingCompleted) {
      this.activeView = 'onboarding';
    } else if (saved.activeView && validViews.has(saved.activeView)) {
      if (saved.activeView !== 'accounts' || this.isOwner) {
        this._applyRouteForUxMode(saved.activeView);
      }
    }
    if (saved.activePlanId) {
      this.activePlanId = saved.activePlanId;
    }
  }

  // Attach Firestore listeners strictly after allowlist verification

  initLocalFirstMode() {
    this.user = null;
    this.userRole = 'owner';
    this.initialized = true;
    this.syncError = null;
    const now = new Date().toISOString();
    try {
      const saved = JSON.parse(localStorage.getItem('meridian_public_scenarios_v1') || 'null');
      if (Array.isArray(saved) && saved.length) {
        this.scenarios = saved.map((s) => ({ ...s, plan: migratePlanSchema(s.plan) }));
        this.activePlanId = this.scenarios[0].id;
      } else {
        this.scenarios = [{ id: 'demo_local', name: 'Sample Plan (Alex & Maya)', isDemo: true, schemaVersion: CURRENT_SCHEMA_VERSION, plan: createDemoPlan(), createdAt: now, updatedAt: now }];
        this.activePlanId = 'demo_local';
      }
      const prefs = JSON.parse(localStorage.getItem('meridian_public_prefs_v1') || '{}');
      if (prefs.theme === 'dark' || prefs.theme === 'light') this.theme = prefs.theme;
      if (prefs.dollarMode === 'today' || prefs.dollarMode === 'future') this.dollarMode = prefs.dollarMode;
    } catch {
      this.scenarios = [{ id: 'demo_local', name: 'Sample Plan (Alex & Maya)', isDemo: true, schemaVersion: CURRENT_SCHEMA_VERSION, plan: createDemoPlan(), createdAt: now, updatedAt: now }];
      this.activePlanId = 'demo_local';
    }
    this.activeView = this.onboardingCompleted ? (this.activeView === 'onboarding' ? 'overview' : this.activeView) : 'onboarding';
    this.saveState = 'saved';
    this.emit();
  }

  connectUser(user, role, onAccessRevoked) {
    this.disconnectUser();
    this.user = user;
    this.userRole = role;
    this._onAccessRevoked = onAccessRevoked || null;
    this.initialized = false;
    this.saveError = null;
    this._restoredNav = false;
    this._restoreNavState();

    // 1. Live subscription to this user's own retirementPlans (strict per-UID multi-tenant isolation)
    this._unsubPlans = onSnapshot(
      query(collection(db, 'retirementPlans'), where('ownerId', '==', user.uid)),
      async (snap) => {
        const loaded = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          let parsed = null;
          try {
            parsed = JSON.parse(data.planData || '{}');
          } catch {
            parsed = createDemoPlan();
          }
          loaded.push({
            id: docSnap.id,
            name: data.name || 'Retirement Plan',
            isDemo: Boolean(data.isDemo),
            ownerId: data.ownerId || user.uid,
            ownerEmail: data.ownerEmail || user.email,
            plan: migratePlanSchema(parsed),
            summary: data.summary || null,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
          });
        });

        loaded.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

        // First-time seed only by an editor (owner/admin)
        if (loaded.length === 0 && this.canEdit && !this._seeding) {
          this._seeding = true;
          try {
            await this.createScenario('Base Retirement Plan', createDemoPlan(), true);
          } finally {
            this._seeding = false;
          }
          return;
        }

        // Crash / refresh recovery: restore any unsynced local drafts that are newer than Firestore
        let recoveredAny = false;
        const localDrafts = this.canEdit ? this._getAllLocalDrafts() : {};
        const currentEmail = (user.email || '').trim().toLowerCase();

        const merged = loaded.map((remote) => {
          // Preserve active in-memory edits currently waiting to flush
          if (this._pendingPlanIds.has(remote.id) && this.canEdit) {
            const inMem = this.scenarios.find((s) => s.id === remote.id);
            if (inMem) return inMem;
          }
          // Check synchronous localStorage crash-recovery journal
          const draft = localDrafts[remote.id];
          if (
            draft &&
            draft.dirty &&
            (!draft.savedBy || draft.savedBy === currentEmail) &&
            String(draft.updatedAt || '') > String(remote.updatedAt || '')
          ) {
            recoveredAny = true;
            this._pendingPlanIds.add(remote.id);
            return {
              ...remote,
              name: draft.name || remote.name,
              isDemo: Boolean(draft.isDemo),
              plan: migratePlanSchema(draft.plan),
              updatedAt: draft.updatedAt,
            };
          } else if (draft && String(remote.updatedAt || '') >= String(draft.updatedAt || '')) {
            // Remote already has this or a newer edit — clean up obsolete draft
            this._clearLocalDraft(remote.id);
          }
          return remote;
        });

        // Also recover any brand-new scenario created right before a crash that never reached Firestore
        if (this.canEdit) {
          const loadedIds = new Set(merged.map((s) => s.id));
          for (const [draftId, draft] of Object.entries(localDrafts)) {
            if (
              !loadedIds.has(draftId) &&
              draft &&
              draft.dirty &&
              draft.isNew &&
              (!draft.savedBy || draft.savedBy === currentEmail)
            ) {
              recoveredAny = true;
              this._pendingPlanIds.add(draftId);
              merged.push({
                id: draftId,
                name: draft.name || 'Recovered Scenario',
                isDemo: Boolean(draft.isDemo),
                ownerId: draft.ownerId || user.uid,
                ownerEmail: draft.ownerEmail || currentEmail,
                plan: migratePlanSchema(draft.plan),
                summary: null,
                createdAt: draft.createdAt || new Date().toISOString(),
                updatedAt: draft.updatedAt || new Date().toISOString(),
              });
            }
          }
        }

        const wasInitialized = this.initialized;
        const prevMap = new Map(this.scenarios.map((s) => [s.id, s]));
        let hasExternalChange = !wasInitialized || merged.length !== this.scenarios.length;
        if (!hasExternalChange) {
          for (const nextSc of merged) {
            const prevSc = prevMap.get(nextSc.id);
            if (!prevSc) {
              hasExternalChange = true;
              break;
            }
            if (prevSc.updatedAt !== nextSc.updatedAt || prevSc.name !== nextSc.name) {
              const ownStamp = this._lastLocalWriteStamps.get(nextSc.id);
              const isOwn =
                this._pendingPlanIds.has(nextSc.id) ||
                (ownStamp && ownStamp === nextSc.updatedAt);
              if (!isOwn) {
                hasExternalChange = true;
                break;
              }
            }
          }
        }

        this.scenarios = merged;

        if (!this.activePlanId || !this.scenarios.some((s) => s.id === this.activePlanId)) {
          this.activePlanId = this.scenarios[0]?.id || null;
        }
        this.initialized = true;

        if (recoveredAny) {
          this.saveState = 'recovered';
          if (isActivelyEditingForm()) {
            this._deferredRender = true;
            this._emitSaveStatus();
          } else {
            this.emit();
          }
          this.flushPendingSaves();
        } else if (!wasInitialized) {
          this.emit();
        } else if (hasExternalChange) {
          if (isActivelyEditingForm()) {
            this._deferredRender = true;
            this._emitSaveStatus();
          } else {
            this.emit();
          }
        } else {
          // Pure self-write echo from our own background auto-save — NEVER interrupt the user's cursor!
          this._emitSaveStatus();
        }
      },
      (err) => {
        this.saveState = 'error';
        this.saveError = err.message;
        this._emitSaveStatus();
        handleFirestoreError(err, OperationType.LIST, 'retirementPlans');
      }
    );

    // 2. Per-user UI settings (scoped to own UID)
    const settingsRef = doc(db, 'userSettings', user.uid);
    this._unsubSettings = onSnapshot(
      settingsRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const d = docSnap.data();
          let changed = false;
          if ((d.dollarMode === 'today' || d.dollarMode === 'future') && d.dollarMode !== this.dollarMode) {
            this.dollarMode = d.dollarMode;
            changed = true;
          }
          if ((d.theme === 'light' || d.theme === 'dark') && d.theme !== this.theme) {
            this.theme = d.theme;
            document.documentElement.setAttribute('data-theme', this.theme);
            changed = true;
          }
          if (typeof d.hoverHelp === 'boolean' && d.hoverHelp !== this.hoverHelp) {
            this.hoverHelp = d.hoverHelp;
            changed = true;
          }
          if (d.activePlanId && d.activePlanId !== this.activePlanId && this.scenarios.some((s) => s.id === d.activePlanId)) {
            this.activePlanId = d.activePlanId;
            changed = true;
          }
          if (changed) {
            if (isActivelyEditingForm()) this._deferredRender = true;
            else this.emit();
          }
        } else {
          this.saveUserSettings().catch(() => {});
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `userSettings/${user.uid}`);
      }
    );
  }

  disconnectUser() {
    this._persistAllPendingDraftsLocally();
    this.flushPendingSaves();
    for (const unsub of [this._unsubPlans, this._unsubSettings]) {
      if (unsub) unsub();
    }
    this._unsubPlans = null;
    this._unsubSettings = null;
    this.user = null;
    this.userRole = null;
    this.authorizedUsers = [];
    this.scenarios = [];
    this.activePlanId = null;
    this.initialized = false;
    this._mcCache.clear();
  }

  async saveUserSettings() {
    if (!this.user) return;
    const payload = {
      ownerId: this.user.uid,
      ownerEmail: this.user.email.trim().toLowerCase(),
      dollarMode: this.dollarMode,
      theme: this.theme,
      activePlanId: this.activePlanId || '',
      hoverHelp: Boolean(this.hoverHelp),
      updatedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'userSettings', this.user.uid), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `userSettings/${this.user.uid}`);
    }
  }

  setDollarMode(mode) {
    this.dollarMode = mode === 'future' ? 'future' : 'today';
    this.emit();
    this.saveUserSettings().catch(() => {});
  }

  toggleTheme() {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', this.theme);
    this.emit();
    this.saveUserSettings().catch(() => {});
  }

  toggleHoverHelp() {
    this.hoverHelp = !this.hoverHelp;
    if (this.hoverHelp && this.calcHelp) {
      this.calcHelp = false;
      try { localStorage.setItem('meridian_calc_help', '0'); } catch {}
    }
    this.emit();
    this.saveUserSettings().catch(() => {});
  }

  toggleCalcHelp() {
    this.calcHelp = !this.calcHelp;
    try { localStorage.setItem('meridian_calc_help', this.calcHelp ? '1' : '0'); } catch {}
    if (this.calcHelp && this.hoverHelp) {
      this.hoverHelp = false;
      this.saveUserSettings().catch(() => {});
    }
    this.emit();
  }

  _applyRouteForUxMode(view) {
    if (this.uxMode === 'classic') {
      if (view === 'optimize') {
        this.activeView = this.activeOptimizeTab || 'roth';
      } else if (view === 'explore') {
        this.activeView = this.activeExploreTab || 'cashflow';
      } else if (view === 'action_center') {
        this.activeView = this.activeActionTab === 'todo' ? 'action' : this.activeActionTab || 'action';
      } else if (view === 'plan' && this.activePlanTab === 'assumptions') {
        this.activePlanTab = 'household';
        this.activeView = 'assumptions';
      } else {
        this.activeView = view;
      }
      return;
    }
    if (['roth', 'withdrawals', 'medicare', 'insights'].includes(view)) {
      this.activeOptimizeTab = view;
      this.activeView = 'optimize';
    } else if (['cashflow', 'stress', 'scenarios'].includes(view)) {
      this.activeExploreTab = view;
      this.activeView = 'explore';
    } else if (['action', 'alerts', 'demos'].includes(view)) {
      this.activeActionTab = view === 'action' ? 'todo' : view;
      this.activeView = 'action_center';
    } else if (view === 'assumptions') {
      this.activePlanTab = 'assumptions';
      this.activeView = 'plan';
    } else {
      this.activeView = view;
    }
  }

  setUxMode(mode) {
    const next = mode === 'classic' ? 'classic' : 'streamlined';
    if (next === this.uxMode) return;
    this.uxMode = next;
    try {
      localStorage.setItem('meridian_ux_mode_v1', next);
    } catch {}
    if (next === 'classic' && this.onboardingCompleted && this.unlockStage < 4) {
      this.unlockStage = 4;
      try { localStorage.setItem('meridian_v2_unlock_stage_v1', '4'); } catch {}
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.ux = next;
      document.body.dataset.unlockStage = String(this.unlockStage);
    }
    this._applyRouteForUxMode(this.activeView);
    if (next === 'classic') this.whatIfDraftPlan = null;
    this._saveNavState();
    this.emit();
  }

  setDetailLevel(level) {
    const next = level === 'advanced' ? 'advanced' : 'simple';
    this.detailLevel = next;
    try {
      localStorage.setItem('meridian_detail_level_v1', next);
    } catch {}
    this.emit();
  }

  _minStageForView(view) {
    if (['optimize', 'roth', 'withdrawals', 'medicare', 'insights'].includes(view)) return 2;
    if (['explore', 'cashflow', 'stress', 'scenarios'].includes(view)) return 3;
    if (['action_center', 'action', 'alerts', 'demos'].includes(view)) return 4;
    return 1;
  }

  setActiveView(view) {
    if (view === 'accounts' && !this.isOwner) return;
    if (this._pendingPlanIds.size > 0) this.flushPendingSaves();
    if (view === 'onboarding') {
      this.activeView = 'onboarding';
      this.emit();
      return;
    }
    const reqStage = this._minStageForView(view);
    if (!this.onboardingCompleted || this.unlockStage < reqStage) {
      this.advanceUnlockStage(reqStage, { goToView: view, showUnlockBanner: reqStage === 1 });
      return;
    }
    this._applyRouteForUxMode(view);
    this._saveNavState();
    this.emit();
  }

  setOnboardingStep(step) {
    const next = Math.max(0, Math.min(4, Math.round(Number(step) || 0)));
    this.onboardingStep = next;
    this.emit();
  }

  completeOnboarding({ goToView = 'overview', showUnlockBanner = true, stage = 1 } = {}) {
    clearWizardUrlTrigger();
    const nextStage = Math.max(this.unlockStage || 0, Math.min(4, stage));
    const wasOnboarded = this.onboardingCompleted;
    this.unlockStage = nextStage;
    this.onboardingCompleted = true;
    this.justUnlockedOverview = Boolean(showUnlockBanner);
    this.justUnlockedStage = nextStage;
    this.demoBannerDismissed = true;
    this._justPoppedNav = !wasOnboarded;
    try {
      localStorage.setItem('meridian_v2_onboarded_v1', '1');
      localStorage.setItem('meridian_v2_unlock_stage_v1', String(nextStage));
    } catch {}
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.onboarded = 'true';
      document.body.dataset.unlockStage = String(nextStage);
    }
    this._applyRouteForUxMode(goToView || 'overview');
    this._saveNavState();
    this.emit();
  }

  advanceUnlockStage(targetStage, { goToView = null, showUnlockBanner = false } = {}) {
    clearWizardUrlTrigger();
    const nextStage = Math.max(1, Math.min(4, Math.max(this.unlockStage || 0, Number(targetStage) || 1)));
    const expanded = nextStage > (this.unlockStage || 0);
    this.unlockStage = nextStage;
    this.onboardingCompleted = true;
    this.demoBannerDismissed = true;
    if (showUnlockBanner || nextStage === 1) {
      this.justUnlockedOverview = true;
    }
    if (expanded) {
      this._justPoppedNav = true;
      this.justUnlockedStage = nextStage;
    }
    try {
      localStorage.setItem('meridian_v2_onboarded_v1', '1');
      localStorage.setItem('meridian_v2_unlock_stage_v1', String(nextStage));
    } catch {}
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.onboarded = 'true';
      document.body.dataset.unlockStage = String(nextStage);
    }
    const defaultView =
      nextStage === 2 ? 'optimize' : nextStage === 3 ? 'explore' : nextStage === 4 ? 'action_center' : 'overview';
    this._applyRouteForUxMode(goToView || defaultView);
    this._saveNavState();
    this.emit();
  }

  async restartOnboarding({ startBlank = false, step = 0 } = {}) {
    if (startBlank && this.canEdit) {
      await this.resetActiveToBlank();
    }
    this.unlockStage = 0;
    this.onboardingCompleted = false;
    this.justUnlockedOverview = false;
    this.justUnlockedStage = null;
    this.onboardingStep = Math.max(0, Math.min(4, step));
    this.activeView = 'onboarding';
    try {
      localStorage.removeItem('meridian_v2_onboarded_v1');
      localStorage.removeItem('meridian_v2_unlock_stage_v1');
    } catch {}
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.onboarded = 'false';
      document.body.dataset.unlockStage = '0';
    }
    this.emit();
  }

  dismissUnlockBanner() {
    this.justUnlockedOverview = false;
    this.justUnlockedStage = null;
    this.emit();
  }

  setActivePlanTab(tab) {
    if (this._pendingPlanIds.size > 0) this.flushPendingSaves();
    this.activePlanTab = tab;
    this._saveNavState();
    this.emit();
  }

  setActiveOptimizeTab(tab) {
    this.activeOptimizeTab = tab;
    this._saveNavState();
    this.emit();
  }

  setActiveExploreTab(tab) {
    this.activeExploreTab = tab;
    this._saveNavState();
    this.emit();
  }

  setActiveActionTab(tab) {
    this.activeActionTab = tab;
    this._saveNavState();
    this.emit();
  }

  setActiveWithdrawalsTab(tab) {
    this.activeWithdrawalsTab = tab;
    this.emit();
  }

  get hasWhatIfDraft() {
    return Boolean(this.whatIfDraftPlan);
  }

  getDisplayPlan() {
    return this.whatIfDraftPlan || this.activePlan;
  }

  getDraftMc() {
    if (!this.whatIfDraftPlan) return null;
    const sc = this.activeScenario;
    return this.getCachedMc({ id: `${sc?.id || 'base'}_draft`, plan: this.whatIfDraftPlan });
  }

  updateWhatIfDraft(mutatorFn) {
    const draft = deepClone(this.whatIfDraftPlan || this.activePlan);
    mutatorFn(draft);
    this.whatIfDraftPlan = draft;
    this.emit();
  }

  commitWhatIfDraft() {
    if (!this.whatIfDraftPlan || !this.canEdit) return;
    const draft = deepClone(this.whatIfDraftPlan);
    this.whatIfDraftPlan = null;
    this.mutateActivePlan((p) => {
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, draft);
    }, { immediate: true });
  }

  async saveWhatIfDraftAsScenario(name = 'What-If Draft') {
    if (!this.whatIfDraftPlan || !this.canEdit) return null;
    const draft = deepClone(this.whatIfDraftPlan);
    this.whatIfDraftPlan = null;
    const created = await this.createScenario(name, draft, false);
    this.emit();
    return created;
  }

  discardWhatIfDraft() {
    if (!this.whatIfDraftPlan) return;
    this.whatIfDraftPlan = null;
    this.emit();
  }

  setActiveScenario(planId) {
    if (this.scenarios.some((s) => s.id === planId)) {
      if (this._pendingPlanIds.size > 0) this.flushPendingSaves();
      this.whatIfDraftPlan = null;
      this.activePlanId = planId;
      this._saveNavState();
      this.emit();
      this.saveUserSettings().catch(() => {});
    }
  }

  // options:
  //   silent: true -> mutate + synchronous localStorage crash-recovery + debounced cloud save WITHOUT re-rendering view DOM (preserves typing focus)
  //   immediate: true -> flush to Cloud Firestore right away (used on blur/change/click)
  //   markPersonal: false -> keep isDemo flag unchanged
  mutateActivePlan(mutatorFn, options = {}) {
    if (!this.canEdit) return;
    const sc = this.activeScenario;
    if (!sc) return;
    if (!options.keepDraft) this.whatIfDraftPlan = null;
    if (!options.skipVersion) autoVersion(sc.id, sc.plan);
    mutatorFn(sc.plan);
    if (options.markPersonal !== false && sc.isDemo) {
      sc.isDemo = false;
    }
    sc.updatedAt = new Date().toISOString();
    this._pendingPlanIds.add(sc.id);
    this.saveState = 'unsaved';
    this.saveError = null;
    this._mcCache.clear();

    // Layer A: synchronous crash/refresh write-ahead draft on EVERY mutation & keystroke
    if (!this.user) {
      this._saveLocalPublicScenarios();
      this.saveState = 'synced';
      this.lastSavedAt = sc.updatedAt;
      if (options.silent) this._emitSaveStatus();
      else this.emit();
      return;
    }
    this._persistDraftLocally(sc);

    if (options.silent) {
      this._emitSaveStatus();
    } else {
      this.emit();
    }

    if (this._saveTimer) clearTimeout(this._saveTimer);
    if (options.immediate) {
      this._saveTimer = null;
      this.flushPendingSaves();
    } else {
      this._saveTimer = setTimeout(() => {
        this.flushPendingSaves();
      }, SAVE_DEBOUNCE_MS);
    }
  }

  async flushPendingSaves() {
    if (!this.user || !this.canEdit || this._pendingPlanIds.size === 0) return;
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    if (this._inflightFlush) {
      return this._inflightFlush;
    }

    this._inflightFlush = (async () => {
      while (this._pendingPlanIds.size > 0 && this.user && this.canEdit) {
        const ids = Array.from(this._pendingPlanIds);
        this.saveState = 'saving';
        this._emitSaveStatus();

        try {
          for (const id of ids) {
            const sc = this.scenarios.find((s) => s.id === id);
            if (!sc) {
              this._pendingPlanIds.delete(id);
              this._clearLocalDraft(id);
              continue;
            }
            const writeStamp = sc.updatedAt;
            await this._writeScenarioDoc(sc);
            // Only mark clean if no newer keystroke mutated this plan while setDoc was in flight
            if (sc.updatedAt === writeStamp) {
              this._pendingPlanIds.delete(id);
              this._clearLocalDraft(id);
            }
          }
          if (this._pendingPlanIds.size === 0) {
            this.saveState = 'synced';
            this.saveError = null;
            this.lastSavedAt = new Date().toISOString();
          }
        } catch (err) {
          this.saveState = 'error';
          this.saveError = err.message;
          break;
        }
      }
      this._emitSaveStatus();
    })();

    try {
      await this._inflightFlush;
    } finally {
      this._inflightFlush = null;
    }
  }

  async _writeScenarioDoc(sc) {
    if (!this.user || !this.canEdit) return;
    const mc = this.getCachedMc(sc);
    const acc = getEffectiveAccounts(sc.plan);
    const serialized = JSON.stringify(sc.plan);
    const payload = {
      ownerId: sc.ownerId || this.user.uid,
      ownerEmail: (sc.ownerEmail || this.user.email).trim().toLowerCase(),
      lastEditedByEmail: this.user.email.trim().toLowerCase(),
      name: String(sc.name || 'Retirement Plan').slice(0, 120),
      isDemo: Boolean(sc.isDemo),
      schemaVersion: CURRENT_SCHEMA_VERSION,
      planData: serialized,
      summary: {
        successRate: mc?.successRate ?? 0,
        medianEnding: mc?.medianEndingReal ?? 0,
        p10Ending: mc?.p10EndingReal ?? 0,
        lifetimeTaxes: mc?.base?.summary?.lifetimeTaxPlusIrmaaReal ?? 0,
        heirLegacy: mc?.base?.summary?.heirAfterTaxReal ?? 0,
        portfolioTotal: Math.round(acc.totalInvestable),
      },
      createdAt: sc.createdAt || new Date().toISOString(),
      updatedAt: sc.updatedAt || new Date().toISOString(),
    };
    this._lastLocalWriteStamps.set(sc.id, payload.updatedAt);
    try {
      await setDoc(doc(db, 'retirementPlans', sc.id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `retirementPlans/${sc.id}`);
    }
  }

  _saveLocalPublicScenarios() {
    if (this.user) return;
    writeJsonStorage('meridian_public_scenarios_v1', this.scenarios);
  }

  async createScenario(name, planObj, isDemo = false) {
    if (!this.canEdit) return null;
    const id = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();
    const sc = {
      id,
      ownerId: this.user?.uid || 'local',
      ownerEmail: (this.user?.email || 'local@meridian.app').trim().toLowerCase(),
      name: String(name || 'New Scenario').slice(0, 120),
      isDemo: Boolean(isDemo),
      plan: migratePlanSchema(planObj),
      createdAt: now,
      updatedAt: now,
    };
    this.scenarios.push(sc);
    this.activePlanId = id;
    this._saveNavState();
    if (!this.user) {
      this._saveLocalPublicScenarios();
      this.saveState = 'synced';
      this.lastSavedAt = now;
      this.emit();
      return sc;
    }
    this._persistDraftLocally(sc, true);
    this.saveState = 'saving';
    this.emit();
    await this._writeScenarioDoc(sc);
    this._clearLocalDraft(id);
    this.saveState = 'synced';
    this.lastSavedAt = new Date().toISOString();
    await this.saveUserSettings();
    this.emit();
    return sc;
  }

  async renameScenario(planId, newName) {
    if (!this.canEdit) return;
    const sc = this.scenarios.find((s) => s.id === planId);
    if (!sc || !newName?.trim()) return;
    sc.name = newName.trim().slice(0, 120);
    sc.updatedAt = new Date().toISOString();
    if (!this.user) {
      this._saveLocalPublicScenarios();
      this.saveState = 'synced';
      this.lastSavedAt = sc.updatedAt;
      this.emit();
      return;
    }
    this._persistDraftLocally(sc);
    this.saveState = 'saving';
    this.emit();
    await this._writeScenarioDoc(sc);
    this._clearLocalDraft(planId);
    this.saveState = 'synced';
    this.lastSavedAt = new Date().toISOString();
    this.emit();
  }

  async deleteScenario(planId) {
    if (!this.canEdit || this.scenarios.length <= 1) return;
    this._pendingPlanIds.delete(planId);
    this._clearLocalDraft(planId);
    this.scenarios = this.scenarios.filter((s) => s.id !== planId);
    if (this.activePlanId === planId) {
      this.activePlanId = this.scenarios[0]?.id || null;
      this._saveNavState();
    }
    if (!this.user) {
      this._saveLocalPublicScenarios();
      this.emit();
      return;
    }
    this.emit();
    try {
      await deleteDoc(doc(db, 'retirementPlans', planId));
      await this.saveUserSettings();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `retirementPlans/${planId}`);
    }
  }

  async resetActiveToBlank() {
    if (!this.canEdit) return;
    const sc = this.activeScenario;
    if (!sc) return;
    sc.plan = createBlankPlan();
    sc.isDemo = false;
    sc.name = 'My Retirement Plan';
    sc.updatedAt = new Date().toISOString();
    this._mcCache.clear();
    if (!this.user) {
      this._saveLocalPublicScenarios();
      this.saveState = 'synced';
      this.lastSavedAt = sc.updatedAt;
      this.emit();
      return;
    }
    this._persistDraftLocally(sc);
    this.saveState = 'saving';
    this.emit();
    await this._writeScenarioDoc(sc);
    this._clearLocalDraft(sc.id);
    this.saveState = 'synced';
    this.lastSavedAt = new Date().toISOString();
    this.emit();
  }

  exportJsonBackup() {
    return JSON.stringify(
      {
        app: 'Meridian Retirement Planner',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        dollarMode: this.dollarMode,
        scenarios: this.scenarios.map((s) => ({
          name: s.name,
          isDemo: s.isDemo,
          plan: s.plan,
        })),
      },
      null,
      2
    );
  }

  async importJsonBackup(jsonText) {
    if (!this.canEdit) throw new Error('Read-only users cannot import or modify plans.');
    const parsed = JSON.parse(jsonText);
    const list = Array.isArray(parsed.scenarios)
      ? parsed.scenarios
      : parsed.household
      ? [{ name: 'Imported Plan', isDemo: false, plan: parsed }]
      : [];
    if (!list.length) throw new Error('No valid Meridian scenarios found in JSON.');
    let lastCreated = null;
    for (const item of list) {
      lastCreated = await this.createScenario(
        item.name || 'Imported Scenario',
        migratePlanSchema(deepClone(item.plan || item)),
        false
      );
    }
    return lastCreated;
  }
}
