// Plan version history (kept in this browser's localStorage; export JSON backups for long-term storage)
const KEY = 'meridian_plan_versions_v1';
const MAX_PER_SCENARIO = 30;
const AUTO_GAP_MS = 12 * 60 * 60 * 1000;

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function writeAll(all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage full: drop the oldest half of every scenario's history and retry once
    for (const k of Object.keys(all)) all[k] = all[k].slice(-Math.floor(MAX_PER_SCENARIO / 2));
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* give up silently */ }
  }
}

export function listVersions(scenarioId) {
  return (readAll()[scenarioId] || []).slice().reverse();
}

export function saveVersion(scenarioId, plan, label = 'Manual save', auto = false) {
  if (typeof localStorage === 'undefined' || !scenarioId || !plan) return null;
  const all = readAll();
  const list = all[scenarioId] || [];
  const json = JSON.stringify(plan);
  if (list.length && JSON.stringify(list[list.length - 1].plan) === json) return null;
  const v = { id: `v_${Date.now()}`, ts: new Date().toISOString(), label, auto, plan: JSON.parse(json) };
  list.push(v);
  all[scenarioId] = list.slice(-MAX_PER_SCENARIO);
  writeAll(all);
  return v;
}

// Called before a mutation: snapshot the pre-edit plan at most every 12 hours
const lastCheck = {};
export function autoVersion(scenarioId, plan) {
  if (typeof localStorage === 'undefined' || !scenarioId) return;
  // In-memory throttle so keystroke-level mutations don't re-read storage
  if (lastCheck[scenarioId] && Date.now() - lastCheck[scenarioId] < AUTO_GAP_MS) return;
  lastCheck[scenarioId] = Date.now();
  const list = readAll()[scenarioId] || [];
  const last = list[list.length - 1];
  if (!last || Date.now() - Date.parse(last.ts) > AUTO_GAP_MS) saveVersion(scenarioId, plan, 'Auto snapshot (before edits)', true);
}

export function getVersion(scenarioId, versionId) {
  return (readAll()[scenarioId] || []).find((v) => v.id === versionId) || null;
}

export function deleteVersion(scenarioId, versionId) {
  const all = readAll();
  all[scenarioId] = (all[scenarioId] || []).filter((v) => v.id !== versionId);
  writeAll(all);
}
