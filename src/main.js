import './styles.css';
import {
  isCloudConfigured,
  isEmbeddedIframe,
  isIosDevice,
  isStandalonePwa,
  isIosInAppBrowser,
  normalizeLocalhostOrReturnUrl,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  createExecutionBlueprintGoogleDoc,
} from './firebase.js';
import { MeridianStore, hasWizardUrlTrigger } from './ui/state.js';
import { initHoverHelp } from './ui/hoverHelp.js';
import { initCalcHelp } from './ui/calcHelp.js';
import { initChoiceAdvisorGlobalListeners, hideChoiceAdvisor, isChoiceAdvisorEnabled, setChoiceAdvisorEnabled } from './ui/choiceAdvisor.js';
import { esc, downloadTextFile } from './ui/format.js';
import { computeMilestones } from './engine/milestones.js';
import { searchOverviewAssistant } from './engine/assistantGuide.js';
import {
  buildExecutionBlueprint,
  renderBlueprintHtml,
  buildBlueprintDocumentHtml,
  buildBlueprintMarkdown,
} from './engine/executionBlueprint.js';
import { hydrateCachedTaxPacks, fetchRuntimeTaxPacks } from './data/taxPackLoader.js';
import { createDemoPlan, CURRENT_SCHEMA_VERSION } from './data/defaults.js';
import { PAGE_DEMO_LIST, GOAL_DEMO_LIST, ALL_DEMOS, getDemoVideoByKey, getDemoVideoForView } from './data/demoVideos.js';
import { renderOverviewView } from './ui/views/overviewView.js';
import { renderPlanView } from './ui/views/planView.js';
import { renderCashFlowView } from './ui/views/cashFlowView.js';
import { renderRothView } from './ui/views/rothView.js';
import { renderWithdrawalsView } from './ui/views/withdrawalsView.js';
import { renderMedicareLtcView } from './ui/views/medicareLtcView.js';
import { renderAlertsView } from './ui/views/alertsView.js';
import { renderScenariosView } from './ui/views/scenariosView.js';
import { renderStressLabView } from './ui/views/stressLabView.js';
import { renderGoalsDemosView } from './ui/views/goalsDemosView.js';
import { renderAssumptionsView } from './ui/views/assumptionsView.js';
import { renderActionPlanView } from './ui/views/actionPlanView.js';
import { renderInsightsView } from './ui/views/insightsView.js';
import { renderSnapshotBody } from './ui/views/snapshotView.js';
import {
  renderOptimizePillarView,
  renderExplorePillarView,
  renderActionCenterPillarView,
} from './ui/views/pillarViews.js';
import { renderOnboardingView } from './ui/views/onboardingView.js';
import { openQuickSetupWizard } from './ui/quickWizard.js';

const { redirected, standaloneUrl } = normalizeLocalhostOrReturnUrl();
if (!redirected) {
  bootstrap();
}

function isLocalDemoCapture() {
  const params = new URLSearchParams(window.location.search);
  return (
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    params.get('capture') === 'demo'
  );
}

function bootstrap() {
  hydrateCachedTaxPacks();
  const store = new MeridianStore();
  store.refreshTaxPacks = async (force = true) => {
    const res = await fetchRuntimeTaxPacks({ force });
    if (res.updated || force) {
      store.invalidateMcAndEmit();
    }
    return res;
  };
  initHoverHelp(store);
  initCalcHelp(store);
  initChoiceAdvisorGlobalListeners();
  setupChartTooltips();
  registerServiceWorker();
  fetchRuntimeTaxPacks().then((res) => {
    if (res.updated) store.invalidateMcAndEmit();
  });

  const authGate = document.getElementById('auth-gate');
  const appShell = document.getElementById('app-shell');
  const authError = document.getElementById('auth-error');
  const btnSignIn = document.getElementById('btn-google-signin');
  const btnLoginNew = document.getElementById('btn-google-login-new');
  const btnOpenBrowser = document.getElementById('btn-open-browser');

  if (isEmbeddedIframe() && btnOpenBrowser) {
    btnOpenBrowser.href = standaloneUrl.toString();
    btnOpenBrowser.hidden = false;
  }

  const openIosInstallModal = () => {
    const modal = document.getElementById('ios-install-modal');
    const warn = document.getElementById('ios-inapp-warning');
    const statusBadge = document.getElementById('ios-install-status-badge');
    if (warn) warn.hidden = !isIosInAppBrowser();
    if (statusBadge) {
      statusBadge.textContent = isStandalonePwa()
        ? 'Running as installed iPhone Demo App ✓ · Sample data stored locally'
        : 'Chromeless Safari Home-Screen app · Local sample data';
    }
    if (modal) modal.hidden = false;
  };

  const demoIosBtn = document.getElementById('btn-demo-ios-install');
  if (demoIosBtn && isIosDevice() && !isStandalonePwa()) {
    demoIosBtn.hidden = false;
  }
  demoIosBtn?.addEventListener('click', openIosInstallModal);
  document.getElementById('mobile-install-ios')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    openIosInstallModal();
  });

  const showAuthError = (msg, showBrowserFallback = false) => {
    authError.textContent = msg;
    authError.hidden = false;
    if (showBrowserFallback && btnOpenBrowser) {
      btnOpenBrowser.href = standaloneUrl.toString();
      btnOpenBrowser.hidden = false;
    }
  };

  const enterLocalMode = () => {
    authError.hidden = true;
    authGate.hidden = true;
    appShell.hidden = false;
    const ownerLabel = document.getElementById('sidebar-owner-label');
    if (ownerLabel) ownerLabel.textContent = 'Alex & Maya (Local)';
    const signOutBtn = document.getElementById('btn-signout');
    if (signOutBtn) signOutBtn.textContent = isCloudConfigured ? 'Sign In' : 'Reset Demo';
    window.__meridianStore = store;
    store.initLocalFirstMode();
  };

  const handleGoogleLogin = async () => {
    if (!isCloudConfigured) {
      enterLocalMode();
      return;
    }
    authError.hidden = true;
    if (btnSignIn) btnSignIn.disabled = true;
    if (btnLoginNew) btnLoginNew.disabled = true;
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = err?.code || '';
      const popupIssue = [
        'auth/popup-blocked',
        'auth/popup-closed-by-user',
        'auth/cancelled-popup-request',
        'auth/unauthorized-domain',
      ].includes(code);
      showAuthError(
        err?.message || 'Unable to sign in with Google. Please try again.',
        popupIssue || isEmbeddedIframe()
      );
    } finally {
      if (btnSignIn) btnSignIn.disabled = false;
      if (btnLoginNew) btnLoginNew.disabled = false;
    }
  };

  btnSignIn?.addEventListener('click', handleGoogleLogin);
  btnLoginNew?.addEventListener('click', enterLocalMode);

  if (isLocalDemoCapture() || !isCloudConfigured) {
    enterLocalMode();
  } else {
    subscribeAuth(async (user) => {
      if (!user) {
        store.disconnectUser();
        appShell.hidden = true;
        authGate.hidden = false;
        return;
      }
      authError.hidden = true;
      authGate.hidden = true;
      appShell.hidden = false;
      const ownerLabel = document.getElementById('sidebar-owner-label');
      if (ownerLabel) ownerLabel.textContent = user.email;
      const signOutBtn = document.getElementById('btn-signout');
      if (signOutBtn) signOutBtn.textContent = 'Sign Out';
      store.connectUser(user, 'owner');
    });
  }

  // Wire global shell controls
  document.getElementById('sidebar-nav')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn) { hideChoiceAdvisor(); store.setActiveView(btn.getAttribute('data-view')); }
  });

  document.getElementById('mobile-tabbar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn) { hideChoiceAdvisor(); store.setActiveView(btn.getAttribute('data-view')); }
  });

  document.getElementById('btn-mobile-more')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = false;
  });

  document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideChoiceAdvisor(); store.setActiveView(btn.getAttribute('data-mobile-view'));
      document.getElementById('mobile-drawer').hidden = true;
    });
  });

  document.getElementById('scenario-select')?.addEventListener('change', (e) => {
    store.setActiveScenario(e.target.value);
  });

  document.querySelectorAll('[data-dollar]').forEach((btn) => {
    btn.addEventListener('click', () => store.setDollarMode(btn.getAttribute('data-dollar')));
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => store.toggleTheme());
  document.getElementById('btn-hover-help')?.addEventListener('click', () => store.toggleHoverHelp());
  document.getElementById('btn-turn-off-help')?.addEventListener('click', () => {
    if (store.hoverHelp) store.toggleHoverHelp();
  });
  document.getElementById('btn-calc-help')?.addEventListener('click', () => store.toggleCalcHelp());
  document.getElementById('btn-turn-off-calc-help')?.addEventListener('click', () => {
    if (store.calcHelp) store.toggleCalcHelp();
  });
  document.getElementById('mobile-toggle-help')?.addEventListener('click', () => {
    store.toggleHoverHelp();
    document.getElementById('mobile-drawer').hidden = true;
  });
  document.getElementById('mobile-toggle-calc-help')?.addEventListener('click', () => {
    store.toggleCalcHelp();
    document.getElementById('mobile-drawer').hidden = true;
  });
  document.getElementById('save-status')?.addEventListener('click', () => {
    if (store.canEdit) store.flushPendingSaves();
  });

  // Sign out buttons
  const doSignOut = async () => {
    await store.flushPendingSaves();
    await signOutUser();
  };
  document.getElementById('sidebar-signout')?.addEventListener('click', doSignOut);
  document.getElementById('mobile-signout')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    doSignOut();
  });

  // Demo banner & Guided Onboarding Wizard buttons
  const launchWizard = ({ startBlank = false } = {}) => {
    if (store.uxMode === 'streamlined') {
      store.restartOnboarding({ startBlank: Boolean(startBlank), step: 0 });
    } else {
      openQuickSetupWizard(store, { startBlank });
    }
  };
  window.addEventListener('meridian:open-wizard', (e) => launchWizard(e?.detail || {}));

  document.getElementById('sidebar-skip-onboarding')?.addEventListener('click', () => {
    store.completeOnboarding({ goToView: 'overview', showUnlockBanner: true, stage: 1 });
  });
  document.getElementById('sidebar-unlock-all')?.addEventListener('click', () => {
    const dest = store.activeView === 'onboarding' ? 'overview' : store.activeView;
    store.advanceUnlockStage(4, { goToView: dest, showUnlockBanner: dest === 'overview' });
  });
  document.getElementById('sidebar-replay-wizard')?.addEventListener('click', () => {
    store.restartOnboarding({ startBlank: false, step: 0 });
  });
  const checkUrlWizardTrigger = () => {
    if (hasWizardUrlTrigger()) {
      store.restartOnboarding({ startBlank: false, step: 0 });
    }
  };
  window.addEventListener('hashchange', checkUrlWizardTrigger);
  window.addEventListener('popstate', checkUrlWizardTrigger);
  document.getElementById('sidebar-ob-steps')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ob-side-step]');
    if (!btn) return;
    store.setActiveView('onboarding');
    store.setOnboardingStep(parseInt(btn.getAttribute('data-ob-side-step'), 10));
  });

  document.getElementById('btn-enter-my-numbers')?.addEventListener('click', () => {
    store.demoBannerDismissed = true;
    launchWizard({ startBlank: false });
  });
  document.getElementById('btn-start-blank')?.addEventListener('click', async () => {
    if (!store.canEdit) return;
    if (window.confirm('Replace the sample household with a clean blank starter plan?')) {
      if (store.uxMode === 'streamlined') {
        await store.restartOnboarding({ startBlank: true, step: 0 });
      } else {
        await store.resetActiveToBlank();
        store.setActiveView('plan');
      }
    }
  });
  document.getElementById('btn-dismiss-demo')?.addEventListener('click', () => {
    store.demoBannerDismissed = true;
    store.emit();
  });

  // Topbar unified Help & Export menus + ⌘K quick guide + UX layout revert switches
  const helpPop = document.getElementById('help-menu-popover');
  const exportPop = document.getElementById('export-menu-popover');
  const closePopovers = () => {
    if (helpPop) helpPop.hidden = true;
    if (exportPop) exportPop.hidden = true;
    document.getElementById('btn-help-menu')?.setAttribute('aria-expanded', 'false');
    document.getElementById('btn-export-menu')?.setAttribute('aria-expanded', 'false');
  };
  document.getElementById('btn-help-menu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextOpen = helpPop?.hidden ?? false;
    closePopovers();
    if (helpPop) helpPop.hidden = !nextOpen;
    e.currentTarget.setAttribute('aria-expanded', String(nextOpen));
  });
  document.getElementById('btn-export-menu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextOpen = exportPop?.hidden ?? false;
    closePopovers();
    if (exportPop) exportPop.hidden = !nextOpen;
    e.currentTarget.setAttribute('aria-expanded', String(nextOpen));
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.topbar-menu-wrap')) closePopovers();
  });

  document.getElementById('menu-hover-help')?.addEventListener('click', () => {
    closePopovers();
    store.toggleHoverHelp();
  });
  document.getElementById('menu-calc-help')?.addEventListener('click', () => {
    closePopovers();
    store.toggleCalcHelp();
  });
  document.getElementById('menu-choice-advisor')?.addEventListener('click', () => {
    closePopovers();
    setChoiceAdvisorEnabled(!isChoiceAdvisorEnabled());
    store.emit();
  });
  document.getElementById('menu-watch-demo')?.addEventListener('click', () => {
    closePopovers();
    let v = store.activeView;
    if (v === 'optimize') v = store.activeOptimizeTab || 'roth';
    else if (v === 'explore') v = store.activeExploreTab || 'cashflow';
    else if (v === 'action_center') v = store.activeActionTab === 'todo' ? 'action' : (store.activeActionTab || 'action');
    const demo = getDemoVideoForView(v, store.activePlanTab);
    if (demo) window.__openDemoVideoModal?.(demo);
    else store.setActiveView('demos');
  });
  document.getElementById('menu-quick-wizard')?.addEventListener('click', () => {
    closePopovers();
    launchWizard({ startBlank: false });
  });
  document.getElementById('mobile-quick-wizard')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    launchWizard({ startBlank: false });
  });

  const toggleUxMode = () => {
    closePopovers();
    store.setUxMode(store.uxMode === 'streamlined' ? 'classic' : 'streamlined');
  };
  document.getElementById('menu-toggle-ux')?.addEventListener('click', toggleUxMode);
  document.getElementById('sidebar-toggle-ux')?.addEventListener('click', toggleUxMode);
  document.getElementById('mobile-toggle-ux')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    toggleUxMode();
  });

  document.getElementById('btn-cmd-search')?.addEventListener('click', () => {
    window.__openAssistantPopup?.('');
    setTimeout(() => document.getElementById('assistant-modal-input')?.focus(), 50);
  });

  // Snapshot modal
  const openSnapshot = () => {
    const modal = document.getElementById('snapshot-modal');
    const body = document.getElementById('snapshot-body');
    renderSnapshotBody(body, store);
    modal.hidden = false;
  };
  document.getElementById('btn-snapshot')?.addEventListener('click', openSnapshot);
  document.getElementById('menu-open-snapshot')?.addEventListener('click', () => {
    closePopovers();
    openSnapshot();
  });
  document.getElementById('menu-open-blueprint')?.addEventListener('click', () => {
    closePopovers();
    window.dispatchEvent(new CustomEvent('meridian:open-blueprint'));
  });
  document.getElementById('menu-open-saveload')?.addEventListener('click', () => {
    closePopovers();
    document.getElementById('btn-saveload')?.click();
  });
  document.getElementById('mobile-snapshot')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    openSnapshot();
  });
  document.getElementById('btn-print-snapshot')?.addEventListener('click', () => window.print());

  // Full Execution Blueprint (Action Plan PDF / Google Doc) Modal
  let lastBlueprint = null;
  const setBlueprintStatus = (kind, html) => {
    const box = document.getElementById('blueprint-export-status');
    if (!box) return;
    if (!html) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.className = `no-print callout ${kind === 'ok' ? 'callout-green' : kind === 'err' ? 'callout-amber' : ''}`;
    box.innerHTML = html;
    box.hidden = false;
  };
  const openBlueprint = () => {
    const modal = document.getElementById('blueprint-modal');
    const body = document.getElementById('blueprint-body');
    if (!modal || !body || !store.activePlan) return;
    setBlueprintStatus('', '');
    const mc = store.getCachedMc();
    lastBlueprint = buildExecutionBlueprint(store.activePlan, mc, {
      dollarMode: store.dollarMode,
      scenarioName: store.activeScenario?.name || store.activePlan.name,
    });
    body.innerHTML = renderBlueprintHtml(lastBlueprint);
    modal.hidden = false;
  };
  window.addEventListener('meridian:open-blueprint', openBlueprint);
  document.getElementById('btn-blueprint')?.addEventListener('click', openBlueprint);
  document.getElementById('mobile-blueprint')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    openBlueprint();
  });
  document.getElementById('btn-print-blueprint')?.addEventListener('click', () => {
    document.body.classList.add('print-blueprint');
    const cleanup = () => {
      document.body.classList.remove('print-blueprint');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  });
  document.getElementById('btn-md-blueprint')?.addEventListener('click', () => {
    if (!lastBlueprint) openBlueprint();
    const slug = (lastBlueprint.scenarioName || 'meridian-plan').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadTextFile(`${slug}-action-blueprint.md`, buildBlueprintMarkdown(lastBlueprint), 'text/markdown;charset=utf-8');
  });
  document.getElementById('btn-html-blueprint')?.addEventListener('click', () => {
    if (!lastBlueprint) openBlueprint();
    const slug = (lastBlueprint.scenarioName || 'meridian-plan').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadTextFile(`${slug}-action-blueprint.html`, buildBlueprintDocumentHtml(lastBlueprint), 'text/html;charset=utf-8');
  });
  document.getElementById('btn-gdoc-blueprint')?.addEventListener('click', async (e) => {
    if (!lastBlueprint) openBlueprint();
    const btn = e.currentTarget;
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Preparing Google Doc…';
    setBlueprintStatus('', '');
    const htmlDoc = buildBlueprintDocumentHtml(lastBlueprint);
    const mdDoc = buildBlueprintMarkdown(lastBlueprint);
    try {
      const title = `${lastBlueprint.scenarioName} — Meridian Retirement Action Blueprint (${lastBlueprint.generatedDate})`;
      const res = await createExecutionBlueprintGoogleDoc({ title, htmlContent: htmlDoc });
      if (res?.fallbackLocalExport) {
        try {
          if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
            await navigator.clipboard.write([
              new ClipboardItem({
                'text/html': new Blob([htmlDoc], { type: 'text/html' }),
                'text/plain': new Blob([mdDoc], { type: 'text/plain' }),
              }),
            ]);
          } else {
            await navigator.clipboard?.writeText(mdDoc);
          }
        } catch {
          // Clipboard permission may be restricted; user still gets Docs link + download buttons
        }
        setBlueprintStatus(
          'ok',
          `<strong>Formatted Blueprint Copied!</strong> <a class="btn btn-xs btn-primary" href="https://docs.new" target="_blank" rel="noopener noreferrer" style="margin-left:8px">Open Blank Google Doc &amp; Paste (Cmd/Ctrl+V) ↗</a> <span class="muted-sm" style="margin-left:8px">${esc(res.reason)}</span>`
        );
      } else if (res?.docUrl && /^https?:\/\//i.test(res.docUrl)) {
        setBlueprintStatus(
          'ok',
          `<strong>Google Doc Created in Your Drive:</strong> <a class="btn btn-xs btn-primary" href="${esc(res.docUrl)}" target="_blank" rel="noopener noreferrer" style="margin-left:8px">Open Google Doc ↗</a> <span class="muted-sm" style="margin-left:8px">${esc(res.docName)}</span>`
        );
      }
    } catch (err) {
      setBlueprintStatus(
        'err',
        `<strong>Could not create Google Doc automatically:</strong> ${esc(err?.message || 'Popup closed or Drive consent skipped.')} You can still use <strong>Save / Print PDF</strong>, <strong>Markdown (.md)</strong>, or <strong>HTML</strong>.`
      );
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  });

  // Backup / Restore modal
  const openBackup = () => {
    document.getElementById('backup-msg').textContent = '';
    const restoreSec = document.getElementById('backup-restore-section');
    if (restoreSec) restoreSec.hidden = !store.canEdit;
    document.getElementById('backup-modal').hidden = false;
  };
  document.getElementById('btn-saveload')?.addEventListener('click', openBackup);
  document.getElementById('sidebar-saveload')?.addEventListener('click', openBackup);
  document.getElementById('mobile-backup')?.addEventListener('click', () => {
    document.getElementById('mobile-drawer').hidden = true;
    openBackup();
  });

  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`meridian-backup-${stamp}.json`, store.exportJsonBackup(), 'application/json');
  });

  document.getElementById('btn-copy-json')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(store.exportJsonBackup());
      document.getElementById('backup-msg').textContent = 'Copied full JSON backup to clipboard.';
    } catch {
      document.getElementById('backup-msg').textContent = 'Clipboard unavailable — use Download JSON Backup instead.';
    }
  });

  document.getElementById('import-json-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !store.canEdit) return;
    try {
      const text = await file.text();
      await store.importJsonBackup(text);
      document.getElementById('backup-msg').textContent = 'Backup restored into your private scenarios.';
    } catch (err) {
      document.getElementById('backup-msg').textContent = `Restore failed: ${err.message}`;
    }
  });

  document.getElementById('btn-import-json-text')?.addEventListener('click', async () => {
    const text = document.getElementById('import-json-text').value.trim();
    if (!text || !store.canEdit) return;
    try {
      await store.importJsonBackup(text);
      document.getElementById('import-json-text').value = '';
      document.getElementById('backup-msg').textContent = 'Pasted JSON restored successfully.';
    } catch (err) {
      document.getElementById('backup-msg').textContent = `Restore failed: ${err.message}`;
    }
  });

  // Built-in Narrated Laser-Pointer Demo Video Player Modal (handles all 8 Page Tutorials & 8 Goal Demos)
  const demoModal = document.getElementById('demo-video-modal');
  const demoVideoEl = document.getElementById('demo-video-player');
  const demoTitleEl = document.getElementById('demo-video-title');
  const demoSubEl = document.getElementById('demo-video-sub');
  const demoRawLink = document.getElementById('demo-video-open-raw');
  const demoChapBar = document.getElementById('demo-chapter-bar');
  const demoTabsBar = document.getElementById('demo-modal-tabs');
  let activeModalDemo = PAGE_DEMO_LIST[0];

  const stopDemoVideo = () => {
    if (demoVideoEl) {
      demoVideoEl.pause();
    }
  };

  const renderDemoChapters = (kind, activeKey) => {
    if (demoTabsBar) {
      demoTabsBar.querySelectorAll('[data-demo-kind]').forEach((tab) => {
        tab.classList.toggle('active', tab.getAttribute('data-demo-kind') === kind);
      });
    }
    if (!demoChapBar) return;
    const list = kind === 'goal' ? GOAL_DEMO_LIST : PAGE_DEMO_LIST;
    demoChapBar.innerHTML = list
      .map(
        (d) =>
          `<button type="button" class="demo-chap-btn ${d.key === activeKey ? 'active' : ''}" data-demo-key="${d.key}">${esc(d.short)}</button>`
      )
      .join('');
    demoChapBar.querySelectorAll('[data-demo-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = getDemoVideoByKey(btn.getAttribute('data-demo-key'));
        if (picked) openDemoByItem(picked);
      });
    });
  };

  const openDemoByItem = (matched) => {
    if (!demoModal || !demoVideoEl || !matched) return;
    activeModalDemo = matched;
    if (demoTitleEl) demoTitleEl.textContent = matched.title;
    if (demoSubEl) demoSubEl.textContent = matched.subtitle || '';
    if (demoRawLink) demoRawLink.href = matched.url;

    renderDemoChapters(matched.kind === 'goal' ? 'goal' : 'page', matched.key);

    if (demoVideoEl.getAttribute('data-src') !== matched.url) {
      demoVideoEl.setAttribute('data-src', matched.url);
      demoVideoEl.src = matched.url;
      demoVideoEl.load();
    } else {
      demoVideoEl.currentTime = 0;
    }
    demoModal.hidden = false;
    demoVideoEl.play().catch(() => {});
  };

  const openDemoByUrlOrKey = (href, key) => {
    const matched =
      (key && ALL_DEMOS.find((d) => d.key === key)) ||
      ALL_DEMOS.find((d) => href && (href.endsWith(d.url.replace('./', '')) || href === d.url)) ||
      getDemoVideoForView(store.activeView, store.activePlanTab);
    openDemoByItem(matched);
  };

  demoTabsBar?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-demo-kind]');
    if (!tab) return;
    const kind = tab.getAttribute('data-demo-kind');
    renderDemoChapters(kind, activeModalDemo?.key);
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a.watch-demo-btn, a.hh-demo-btn');
    if (!link) return;
    const href = link.getAttribute('href') || '';
    const key = link.getAttribute('data-demo-key') || '';
    if (key || href.includes('demos/') || href === '' || href.endsWith('.mp4')) {
      e.preventDefault();
      openDemoByUrlOrKey(href, key);
    }
  });

  // Interactive Command & Voice Assistant Pop-Up (100% local, zero backend)
  const assistantModal = document.getElementById('assistant-guide-modal');
  const assistantModalInput = document.getElementById('assistant-modal-input');
  const assistantModalForm = document.getElementById('assistant-modal-form');
  const assistantModalMic = document.getElementById('assistant-modal-mic');
  const assistantModalVoiceStatus = document.getElementById('assistant-modal-voice-status');
  const assistantModalBody = document.getElementById('assistant-modal-body');

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let activeRecognizer = null;
  let activeMicCleanup = null;

  const stopVoiceInput = () => {
    if (activeRecognizer) {
      try { activeRecognizer.stop(); } catch {}
      activeRecognizer = null;
    }
    if (activeMicCleanup) {
      activeMicCleanup();
      activeMicCleanup = null;
    }
  };

  window.__meridianStartVoice = ({ inputEl, micBtn, statusEl, onResultSubmit }) => {
    if (activeRecognizer) {
      stopVoiceInput();
      return;
    }
    if (!SpeechRec) {
      if (statusEl) {
        statusEl.textContent = 'Browser speech recognition is unavailable here (e.g. Firefox or HTTP). Type above or tap your iPhone keyboard mic.';
        statusEl.hidden = false;
      }
      inputEl?.focus();
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    activeRecognizer = rec;

    let finalTranscript = '';
    const resetUi = () => {
      micBtn?.classList.remove('listening');
      const lbl = micBtn?.querySelector('.mic-lbl');
      if (lbl) lbl.textContent = 'Speak';
      if (activeRecognizer === rec) activeRecognizer = null;
    };
    activeMicCleanup = resetUi;

    micBtn?.classList.add('listening');
    const lbl = micBtn?.querySelector('.mic-lbl');
    if (lbl) lbl.textContent = 'Listening…';
    if (statusEl) {
      statusEl.textContent = 'Listening… Speak what you want to do (e.g. "avoid IRMAA" or "retire at 58 and move to Florida").';
      statusEl.hidden = false;
    }

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) finalTranscript += `${chunk} `;
        else interim += chunk;
      }
      const combined = `${finalTranscript}${interim}`.trim();
      if (inputEl && combined) inputEl.value = combined;
      if (finalTranscript.trim()) {
        const doneText = finalTranscript.trim();
        stopVoiceInput();
        if (statusEl) statusEl.hidden = true;
        onResultSubmit?.(doneText);
      }
    };

    rec.onerror = (event) => {
      const code = event?.error || 'error';
      resetUi();
      if (!statusEl) return;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        statusEl.textContent = 'Microphone access denied — allow mic permission in browser settings, or type / use keyboard dictation.';
      } else if (code === 'no-speech') {
        statusEl.textContent = 'No speech heard — tap Speak and try again.';
      } else {
        statusEl.textContent = `Voice input unavailable (${code}) — type above instead.`;
      }
      statusEl.hidden = false;
    };

    rec.onend = () => {
      const leftText = (inputEl?.value || '').trim();
      const wasListening = activeRecognizer === rec;
      resetUi();
      if (wasListening && leftText && statusEl) {
        statusEl.hidden = true;
        onResultSubmit?.(leftText);
      }
    };

    try {
      rec.start();
    } catch {
      resetUi();
      if (statusEl) {
        statusEl.textContent = 'Unable to start microphone right now — type your question above.';
        statusEl.hidden = false;
      }
    }
  };

  const navigateAndHighlight = ({ view, planTab, selector, openCalc = false }) => {
    stopVoiceInput();
    if (assistantModal) assistantModal.hidden = true;
    hideChoiceAdvisor();
    const isTermTarget = Boolean(selector && selector.includes('data-term-help'));
    if (openCalc && !isTermTarget && !store.calcHelp) store.calcHelp = true;
    if (planTab) store.activePlanTab = planTab;
    store.setActiveView(view || 'overview');

    window.setTimeout(() => {
      const rootEl = document.getElementById('view-root');
      const target = selector ? rootEl?.querySelector(selector) : null;
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.remove('assistant-spotlight');
        void target.offsetWidth;
        target.classList.add('assistant-spotlight');
        window.setTimeout(() => target.classList.remove('assistant-spotlight'), 3200);
        if (openCalc) {
          const termNode = isTermTarget
            ? (target.matches('[data-term-help]') ? target : target.querySelector('[data-term-help]'))
            : null;
          if (termNode) {
            termNode.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
          } else {
            const calcNode = target.matches('[data-help], [data-calc]')
              ? target
              : target.querySelector('[data-help], [data-calc]') || target;
            const evType = window.innerWidth <= 780 ? 'click' : 'mouseover';
            calcNode.dispatchEvent(new MouseEvent(evType, { bubbles: true }));
          }
        }
      }
    }, 120);
  };

  const renderAssistantModal = (query, forcedPrimaryId = null) => {
    if (!assistantModal || !assistantModalBody) return;
    const mc = store.getCachedMc();
    const res = searchOverviewAssistant(query, store.activePlan, mc);
    const allItems = [res.primary, ...(res.alternatives || [])].filter(Boolean);
    let primary = res.primary;
    let alts = res.alternatives || [];
    if (forcedPrimaryId) {
      const found = allItems.find((x) => x.id === forcedPrimaryId);
      if (found) {
        primary = found;
        alts = allItems.filter((x) => x.id !== found.id);
      }
    }

    if (assistantModalInput && query !== undefined) {
      assistantModalInput.value = query;
    }

    const nlChipsHtml = primary?.nlParsed?.changes?.length
      ? `<div class="assistant-nl-chips">
          ${primary.nlParsed.changes.map((c) => `<span class="badge badge-green">✓ ${esc(c)}</span>`).join('')}
        </div>`
      : '';

    const stepsHtml = (primary?.steps || []).length
      ? `<div class="assistant-steps-wrap">
          <div class="assistant-steps-title">Where to Go &amp; What to Do</div>
          <ol class="assistant-steps">
            ${primary.steps.map((st) => `<li>${esc(st)}</li>`).join('')}
          </ol>
        </div>`
      : '';

    const demoBtnHtml = primary?.demoKey
      ? `<button type="button" class="btn btn-secondary" id="assistant-btn-demo" data-demo-key="${esc(primary.demoKey)}">▶ Watch Demo</button>`
      : '';

    const calcBtnHtml = primary?.calcKey
      ? `<button type="button" class="btn btn-secondary" id="assistant-btn-calc">🧮 Open Formula (fx)</button>`
      : '';

    const simBtnHtml =
      primary?.nlParsed?.changes?.length && store.canEdit
        ? `<button type="button" class="btn btn-primary" id="assistant-btn-simulate">⚡ Simulate &amp; Compare in Scenarios</button>`
        : '';

    const goBtnLabel = simBtnHtml ? 'Open Scenarios Sandbox →' : '📍 Take Me There & Highlight →';
    const goBtnClass = simBtnHtml ? 'btn btn-secondary' : 'btn btn-primary';

    const altsHtml = alts.length
      ? `<div class="assistant-alt-wrap">
          <div class="assistant-steps-title">Also Related</div>
          <div class="assistant-alt-grid">
            ${alts
              .map(
                (a) => `
              <button type="button" class="assistant-alt-card" data-alt-id="${esc(a.id)}">
                <span class="assistant-alt-head">${esc(a.icon || '→')} <strong>${esc(a.title)}</strong></span>
                <span class="muted-sm">${esc(a.badge || 'Guide')}</span>
              </button>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    assistantModalBody.innerHTML = `
      <div class="assistant-primary-card">
        <div class="assistant-primary-meta">
          <span class="badge badge-green">${esc(primary.icon || '🧭')} ${esc(primary.badge || 'Guide')}</span>
          ${primary.contextNote ? `<span class="badge">${esc(primary.contextNote)}</span>` : ''}
        </div>
        <h3 class="assistant-primary-title">${esc(primary.title)}</h3>
        <p class="assistant-primary-summary">${esc(primary.summary)}</p>
        ${nlChipsHtml}
        ${stepsHtml}
        <div class="btn-row assistant-cta-row">
          ${simBtnHtml}
          <button type="button" class="${goBtnClass}" id="assistant-btn-go">${goBtnLabel}</button>
          ${calcBtnHtml}
          ${demoBtnHtml}
        </div>
      </div>
      ${altsHtml}
    `;

    assistantModalBody.querySelector('#assistant-btn-go')?.addEventListener('click', () => {
      navigateAndHighlight({
        view: primary.view || 'overview',
        planTab: primary.planTab || null,
        selector: primary.highlightSelector || null,
        openCalc: false,
      });
    });

    assistantModalBody.querySelector('#assistant-btn-calc')?.addEventListener('click', () => {
      navigateAndHighlight({
        view: primary.view || 'overview',
        planTab: primary.planTab || null,
        selector: primary.highlightSelector || `[data-help="${primary.calcKey}"]`,
        openCalc: true,
      });
    });

    assistantModalBody.querySelector('#assistant-btn-demo')?.addEventListener('click', () => {
      assistantModal.hidden = true;
      const picked = getDemoVideoByKey(primary.demoKey);
      if (picked) openDemoByItem(picked);
    });

    assistantModalBody.querySelector('#assistant-btn-simulate')?.addEventListener('click', async () => {
      if (!store.canEdit || !primary?.nlParsed?.plan) return;
      const btn = assistantModalBody.querySelector('#assistant-btn-simulate');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Creating scenario…';
      }
      await store.createScenario(primary.nlParsed.name, primary.nlParsed.plan, false);
      navigateAndHighlight({ view: 'scenarios', selector: '[data-help="card-nl-builder"]' });
    });

    assistantModalBody.querySelectorAll('[data-alt-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        renderAssistantModal(query, btn.getAttribute('data-alt-id'));
      });
    });

    assistantModal.hidden = false;
  };

  window.__openAssistantPopup = (queryText) => {
    if (assistantModalVoiceStatus) assistantModalVoiceStatus.hidden = true;
    renderAssistantModal(queryText);
  };

  assistantModalForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    stopVoiceInput();
    if (assistantModalVoiceStatus) assistantModalVoiceStatus.hidden = true;
    renderAssistantModal(assistantModalInput?.value || '');
  });

  assistantModalMic?.addEventListener('click', () => {
    window.__meridianStartVoice({
      inputEl: assistantModalInput,
      micBtn: assistantModalMic,
      statusEl: assistantModalVoiceStatus,
      onResultSubmit: (text) => renderAssistantModal(text),
    });
  });

  // Modal close handlers + Escape key (also pause video & stop voice input cleanly)
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-modal');
      if (id === 'demo-video-modal') stopDemoVideo();
      if (id === 'assistant-guide-modal') stopVoiceInput();
      document.getElementById(id).hidden = true;
    });
  });
  demoModal?.addEventListener('click', (e) => {
    if (e.target === demoModal) {
      stopDemoVideo();
      demoModal.hidden = true;
    }
  });
  assistantModal?.addEventListener('click', (e) => {
    if (e.target === assistantModal) {
      stopVoiceInput();
      assistantModal.hidden = true;
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      window.__openAssistantPopup?.('');
      setTimeout(() => document.getElementById('assistant-modal-input')?.focus(), 50);
      return;
    }
    if (e.key === 'Escape') {
      closePopovers();
      stopDemoVideo();
      stopVoiceInput();
      document.querySelectorAll('.modal-backdrop').forEach((m) => { m.hidden = true; });
    }
  });

  store.subscribe(() => renderApp(store));
  store.onSaveStatusChange(() => updateSaveStatusUi(store));
  if (store.initialized) {
    renderApp(store);
    updateSaveStatusUi(store);
  }
}

function updateSaveStatusUi(store) {
  const savePill = document.getElementById('save-status');
  if (savePill) {
    savePill.className = 'save-pill';
    if (store.isReadOnly) {
      savePill.textContent = 'View Only';
    } else if (store.saveState === 'saving') {
      savePill.classList.add('saving');
      savePill.textContent = 'Auto-saving…';
    } else if (store.saveState === 'unsaved') {
      savePill.classList.add('saving');
      savePill.textContent = 'Draft saved locally';
    } else if (store.saveState === 'recovered') {
      savePill.classList.add('saving');
      savePill.textContent = 'Recovered edits · Syncing…';
    } else if (store.saveState === 'error') {
      savePill.classList.add('error');
      savePill.textContent = 'Saved locally (Retry)';
    } else {
      const stamp = store.lastSavedAt
        ? ` · ${new Date(store.lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : '';
      savePill.textContent = `Auto-saved${stamp}`;
    }
  }

  const errBanner = document.getElementById('sync-error-banner');
  if (errBanner) {
    if (store.saveError) {
      errBanner.textContent = `Sync notice (edits are safely preserved locally and will auto-retry): ${store.saveError}`;
      errBanner.hidden = false;
    } else {
      errBanner.hidden = true;
    }
  }
}

// Enforce strict UI read-only lock for Regular Users (role === 'user') while preserving pure inspection controls
function applyReadOnlyUiLock(root, isReadOnly) {
  root.classList.toggle('readonly-mode', isReadOnly);
  if (!isReadOnly) return;

  const allowedReadControls = new Set([
    'cf-age-slider',
    'cf-person-filter',
    'goal-demo-select',
    'btn-export-csv',
    'btn-export-ics',
    'ov-go-plan',
    'ov-open-snapshot',
    'ov-assistant-input',
    'ov-assistant-mic',
    'ov-assistant-go',
    'btn-jump-tab5',
    'btn-edit-housing-breakdown',
    'btn-manage-income',
  ]);

  root.querySelectorAll('input, select, textarea, button').forEach((el) => {
    if (allowedReadControls.has(el.id)) return;
    if (
      el.hasAttribute('data-plan-tab') ||
      el.hasAttribute('data-alert-cat') ||
      el.hasAttribute('data-open-sc') ||
      el.hasAttribute('data-pick-age') ||
      el.hasAttribute('data-demo-subtab') ||
      el.hasAttribute('data-select-goal') ||
      el.hasAttribute('data-jump-view') ||
      el.hasAttribute('data-fan-mode') ||
      el.hasAttribute('data-assistant-chip') ||
      el.classList.contains('watch-demo-btn')
    ) {
      return;
    }
    el.disabled = true;
    el.setAttribute('title', 'Read-only access — ask the account owner for Admin access to edit.');
  });
}

function renderApp(store) {
  if (!store.initialized) {
    document.getElementById('view-root').innerHTML =
      '<div class="card"><p class="muted-sm">Loading your private retirement workspace…</p></div>';
    return;
  }

  document.body.dataset.ux = store.uxMode || 'streamlined';
  document.body.dataset.onboarded = store.onboardingCompleted ? 'true' : 'false';
  document.body.dataset.unlockStage = String(store.unlockStage ?? 0);
  if (store._justPoppedNav) {
    store._justPoppedNav = false;
    const navEl = document.getElementById('sidebar-nav');
    const mobBar = document.getElementById('mobile-tabbar');
    navEl?.classList.add('nav-just-unlocked');
    mobBar?.classList.add('nav-just-unlocked');
    setTimeout(() => {
      navEl?.classList.remove('nav-just-unlocked');
      mobBar?.classList.remove('nav-just-unlocked');
    }, 1500);
  }
  const sideObSteps = document.getElementById('sidebar-ob-steps');
  if (sideObSteps && !store.onboardingCompleted) {
    const labels = ['Household & Timeline', 'Savings Today', 'Income, Pensions & SS', 'Spending & Home', 'Phases & Unlock'];
    const cur = Math.max(0, Math.min(4, Number(store.onboardingStep) || 0));
    sideObSteps.innerHTML = labels
      .map(
        (lbl, i) => `
      <button type="button" class="sidebar-ob-step ${i === cur ? 'active' : i < cur ? 'done' : ''}" data-ob-side-step="${i}">
        <span>${i < cur ? '✓' : i + 1}</span>
        <span>${esc(lbl)}</span>
      </button>`
      )
      .join('');
  }
  const isClassic = store.uxMode === 'classic';
  const sideUxBtn = document.getElementById('sidebar-toggle-ux');
  if (sideUxBtn) sideUxBtn.textContent = isClassic ? '✨ Streamlined UI' : '↺ Classic 13-Tab UI';
  const menuUxBtn = document.getElementById('menu-toggle-ux');
  if (menuUxBtn) menuUxBtn.innerHTML = isClassic ? '<span>✨ Switch to Streamlined 5-Pillar UI</span>' : '<span>↺ Revert to Classic 13-Tab UI</span>';
  const mobUxBtn = document.getElementById('mobile-toggle-ux');
  if (mobUxBtn) mobUxBtn.textContent = isClassic ? '✨ Switch to Streamlined 5-Pillar UI' : '↺ Switch to Classic 13-Tab UI';

  // Owner-only Account Management nav visibility
  const navAccounts = document.getElementById('nav-accounts');
  const mobileAccounts = document.getElementById('mobile-nav-accounts');
  if (navAccounts) navAccounts.hidden = !store.isOwner;
  if (mobileAccounts) mobileAccounts.hidden = !store.isOwner;
  if (store.activeView === 'accounts' && !store.isOwner) {
    store.activeView = 'overview';
  }

  // Role badge & Read-only banner
  const rolePill = document.getElementById('role-pill');
  const roBanner = document.getElementById('readonly-banner');
  if (rolePill) {
    if (store.isReadOnly) {
      rolePill.className = 'badge badge-blue';
      rolePill.textContent = 'Read-Only';
      rolePill.hidden = false;
    } else if (store.userRole === 'admin') {
      rolePill.className = 'badge badge-green';
      rolePill.textContent = 'Admin';
      rolePill.hidden = false;
    } else {
      rolePill.hidden = true;
    }
  }
  if (roBanner) roBanner.hidden = !store.isReadOnly;

  // Sync iOS status bar theme-color meta with light/dark theme
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute(
      'content',
      document.documentElement.getAttribute('data-theme') === 'dark' ? '#162130' : '#ffffff'
    );
  }

  // Hover Help body flag, toggle button, & active banner
  document.body.classList.toggle('hover-help-on', store.hoverHelp);
  const hhBtn = document.getElementById('btn-hover-help');
  const hhLbl = document.getElementById('hover-help-label');
  const hhBanner = document.getElementById('hover-help-banner');
  const mHhBtn = document.getElementById('mobile-toggle-help');
  const menuHh = document.getElementById('menu-hh-state');
  if (hhBtn) hhBtn.classList.toggle('active', store.hoverHelp);
  if (hhLbl) hhLbl.textContent = store.hoverHelp ? 'Hover Help: ON' : 'Hover Help: OFF';
  if (menuHh) {
    menuHh.textContent = store.hoverHelp ? 'ON' : 'OFF';
    menuHh.classList.toggle('on', store.hoverHelp);
  }
  if (mHhBtn) mHhBtn.textContent = store.hoverHelp ? '💡 Hover Help: ON (Tap to turn OFF)' : '💡 Toggle Hover Help';
  if (hhBanner) hhBanner.hidden = !store.hoverHelp;
  if (!store.hoverHelp) {
    const hhCard = document.getElementById('hover-help-card');
    if (hhCard && hhCard.dataset.termPinned !== 'true') {
      hhCard.hidden = true;
      document.querySelectorAll('.hh-hovered').forEach((el) => el.classList.remove('hh-hovered'));
    }
  }

  // Calculation Help body flag, toggle button, & active banner
  document.body.classList.toggle('calc-help-on', Boolean(store.calcHelp));
  const chBtn = document.getElementById('btn-calc-help');
  const chLbl = document.getElementById('calc-help-label');
  const chBanner = document.getElementById('calc-help-banner');
  const mChBtn = document.getElementById('mobile-toggle-calc-help');
  const menuCh = document.getElementById('menu-ch-state');
  if (chBtn) chBtn.classList.toggle('active', Boolean(store.calcHelp));
  if (chLbl) chLbl.textContent = store.calcHelp ? 'Calculation Help: ON' : 'Calculation Help: OFF';
  if (menuCh) {
    menuCh.textContent = store.calcHelp ? 'ON' : 'OFF';
    menuCh.classList.toggle('on', Boolean(store.calcHelp));
  }
  if (mChBtn) mChBtn.textContent = store.calcHelp ? '🧮 Calculation Help: ON (Tap to turn OFF)' : '🧮 Toggle Calculation Help (fx)';
  if (chBanner) chBanner.hidden = !store.calcHelp;
  if (!store.calcHelp) {
    const chCard = document.getElementById('calc-help-card');
    if (chCard) chCard.hidden = true;
    document.querySelectorAll('.ch-hovered').forEach((el) => el.classList.remove('ch-hovered'));
  }

  const menuCa = document.getElementById('menu-ca-state');
  if (menuCa) {
    const caOn = isChoiceAdvisorEnabled();
    menuCa.textContent = caOn ? 'ON' : 'OFF';
    menuCa.classList.toggle('on', caOn);
  }
  const helpMenuBtn = document.getElementById('btn-help-menu');
  if (helpMenuBtn) helpMenuBtn.classList.toggle('active', Boolean(store.hoverHelp || store.calcHelp));

  // Scenario selector
  const sel = document.getElementById('scenario-select');
  if (sel) {
    sel.innerHTML = store.scenarios
      .map((s) => `<option value="${esc(s.id)}" ${s.id === store.activePlanId ? 'selected' : ''}>${esc(s.name)}</option>`)
      .join('');
  }

  // Demo pill & banner (hide edit prompts for read-only users)
  const isDemo = Boolean(store.activeScenario?.isDemo);
  const demoPill = document.getElementById('demo-pill');
  const demoBanner = document.getElementById('demo-banner');
  if (demoPill) demoPill.hidden = !isDemo;
  if (demoBanner) demoBanner.hidden = !isDemo || store.demoBannerDismissed || store.isReadOnly;

  // Save pill & sync status banner
  updateSaveStatusUi(store);

  // Dollar mode toggle buttons
  document.querySelectorAll('[data-dollar]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-dollar') === store.dollarMode);
  });

  // Active nav highlighting
  document.querySelectorAll('#sidebar-nav [data-view], #mobile-tabbar [data-view], [data-mobile-view]').forEach((el) => {
    const key = el.getAttribute('data-view') || el.getAttribute('data-mobile-view');
    el.classList.toggle('active', key === store.activeView);
  });
  const moreBtn = document.getElementById('btn-mobile-more');
  if (moreBtn) {
    const primaryMobile = isClassic
      ? new Set(['overview', 'plan', 'cashflow', 'roth'])
      : new Set(['overview', 'plan', 'optimize', 'explore']);
    moreBtn.classList.toggle('active', !primaryMobile.has(store.activeView));
  }

  // Upcoming 2-year alerts badge
  const today = new Date().toISOString().slice(0, 10);
  const twoYrsOut = `${new Date().getFullYear() + 2}-12-31`;
  const soonCount = computeMilestones(store.activePlan).filter((m) => m.date >= today && m.date <= twoYrsOut).length;
  const badge = document.getElementById('nav-alerts-badge');
  if (badge) badge.textContent = String(soonCount);
  const badgeStr = document.getElementById('nav-alerts-badge-streamlined');
  if (badgeStr) badgeStr.textContent = String(soonCount);
  const mobileBadge = document.getElementById('mobile-alerts-badge');
  if (mobileBadge) mobileBadge.textContent = String(soonCount);
  const mobileBadgeStr = document.getElementById('mobile-alerts-badge-streamlined');
  if (mobileBadgeStr) mobileBadgeStr.textContent = String(soonCount);

  // Render active view
  const root = document.getElementById('view-root');
  if (store.activeView === 'onboarding') renderOnboardingView(root, store);
  else if (store.activeView === 'overview') renderOverviewView(root, store);
  else if (store.activeView === 'plan') renderPlanView(root, store);
  else if (store.activeView === 'optimize') renderOptimizePillarView(root, store);
  else if (store.activeView === 'explore') renderExplorePillarView(root, store);
  else if (store.activeView === 'action_center') renderActionCenterPillarView(root, store);
  else if (store.activeView === 'cashflow') renderCashFlowView(root, store);
  else if (store.activeView === 'roth') renderRothView(root, store);
  else if (store.activeView === 'withdrawals') renderWithdrawalsView(root, store);
  else if (store.activeView === 'medicare') renderMedicareLtcView(root, store);
  else if (store.activeView === 'alerts') renderAlertsView(root, store);
  else if (store.activeView === 'scenarios') renderScenariosView(root, store);
  else if (store.activeView === 'stress') renderStressLabView(root, store);
  else if (store.activeView === 'demos') renderGoalsDemosView(root, store);
  else if (store.activeView === 'assumptions') renderAssumptionsView(root, store);
  else if (store.activeView === 'action') renderActionPlanView(root, store);
  else if (store.activeView === 'insights') renderInsightsView(root, store);

  applyReadOnlyUiLock(root, store.isReadOnly);
}

function setupChartTooltips() {
  const tipEl = document.getElementById('chart-tooltip');
  if (!tipEl) return;
  let activeGuide = null;

  const hideGuide = () => {
    if (activeGuide) {
      activeGuide.style.opacity = '0';
      activeGuide = null;
    }
  };

  const showTipForTarget = (target, clientX, clientY) => {
    const raw = target.getAttribute('data-tip') || '';
    tipEl.innerHTML = raw.split('|').map((line, i) => (i === 0 ? `<strong>${esc(line)}</strong>` : `<div>${esc(line)}</div>`)).join('');
    tipEl.hidden = false;
    const tipW = tipEl.offsetWidth || 260;
    const tipH = tipEl.offsetHeight || 120;
    const x = clientX + 16 + tipW > window.innerWidth - 10 ? clientX - tipW - 14 : clientX + 14;
    const y = clientY + 16 + tipH > window.innerHeight - 10 ? clientY - tipH - 14 : clientY + 14;
    tipEl.style.left = `${Math.max(10, x)}px`;
    tipEl.style.top = `${Math.max(10, y)}px`;

    // Drive active SVG hover crosshair & coordinate dots when present
    const xAttr = target.getAttribute('data-x');
    const svg = target.closest('svg');
    const guide = svg?.querySelector('.chart-hover-guide');
    if (guide && xAttr !== null) {
      if (activeGuide && activeGuide !== guide) activeGuide.style.opacity = '0';
      activeGuide = guide;
      const line = guide.querySelector('.hover-crosshair');
      if (line) {
        line.setAttribute('x1', xAttr);
        line.setAttribute('x2', xAttr);
      }
      const dotsAttr = target.getAttribute('data-dots');
      if (dotsAttr) {
        const yVals = dotsAttr.split(',');
        const circles = guide.querySelectorAll('.hover-dot');
        circles.forEach((c, idx) => {
          const yv = yVals[idx];
          if (yv !== undefined && yv !== '') {
            c.setAttribute('cx', xAttr);
            c.setAttribute('cy', yv);
            c.style.display = '';
          } else {
            c.style.display = 'none';
          }
        });
      }
      guide.style.opacity = '1';
    } else {
      hideGuide();
    }
  };

  document.addEventListener('mousemove', (e) => {
    const target = e.target.closest('[data-tip]');
    if (!target) {
      tipEl.hidden = true;
      hideGuide();
      return;
    }
    showTipForTarget(target, e.clientX, e.clientY);
  });

  // Tap-to-inspect charts on iPhone / touch devices
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-tip]');
    if (!target) {
      if (!tipEl.hidden) {
        tipEl.hidden = true;
        hideGuide();
      }
      return;
    }
    const r = target.getBoundingClientRect();
    const cx = e.clientX || (r.left + r.width / 2);
    const cy = e.clientY || (r.top + r.height / 2);
    showTipForTarget(target, cx, cy);
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }
}
