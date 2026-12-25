// Runtime Tax-Pack Loader (Option B):
// Fetches static public/tax-rules/index.json + <YYYY>.json packs with strict validation,
// offline localStorage caching, and zero user-data egress. Falls back silently to bundled packs.

import {
  registerRuntimeTaxPack,
  hydrateRuntimeTaxPacks,
  getTaxPackStatus,
  setTaxPackStatus,
  getTaxTable,
} from './taxTables2026.js';

const STORAGE_KEY = 'meridian_runtime_tax_packs_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // Re-check at most once every 6 hours unless forced

function resolveRuleUrl(rel) {
  if (typeof window !== 'undefined' && window.location) {
    return new URL(rel, window.location.href).href;
  }
  return rel;
}

function readCachedStore() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedStore(payload) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Private browsing or quota full — bundled/memory state still works
  }
}

// Synchronously restores any previously fetched runtime tax packs before first UI paint
export function hydrateCachedTaxPacks() {
  const cached = readCachedStore();
  if (!cached || !Array.isArray(cached.packs) || !cached.packs.length) {
    return false;
  }
  const changed = hydrateRuntimeTaxPacks(cached.packs, {
    source: 'cache',
    checkedAt: cached.checkedAt || null,
  });
  return changed;
}

export async function fetchRuntimeTaxPacks({ force = false } = {}) {
  if (typeof fetch !== 'function') {
    return { updated: false, status: getTaxPackStatus() };
  }

  const cached = readCachedStore();
  if (!force && cached?.checkedAt) {
    const ageMs = Date.now() - Date.parse(cached.checkedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < CACHE_TTL_MS) {
      return { updated: false, status: getTaxPackStatus(), skippedTtl: true };
    }
  }

  const nowIso = new Date().toISOString();
  const bust = force ? `?t=${Date.now()}` : '';
  try {
    const idxResp = await fetch(resolveRuleUrl(`./tax-rules/index.json${bust}`), {
      cache: force ? 'no-store' : 'no-cache',
    });
    if (!idxResp.ok) throw new Error(`HTTP ${idxResp.status} reading tax-rules/index.json`);
    const manifest = await idxResp.json();
    const entries = Array.isArray(manifest?.packs) ? manifest.packs : [];
    if (!entries.length) {
      setTaxPackStatus({ lastCheckedAt: nowIso, lastError: null });
      return { updated: false, status: getTaxPackStatus() };
    }

    let anyUpdated = false;
    const mergedRaw = new Map();
    for (const p of cached?.packs || []) {
      if (p?.year) mergedRaw.set(Number(p.year), p);
    }

    for (const entry of entries) {
      const y = Number(entry?.year);
      if (!Number.isInteger(y) || y < 2026 || y > 2100) continue;
      const existing = getTaxTable(y);
      const isNewYear = existing?.year !== y;
      const isNewerVerify = entry.verifiedOn && existing?.verifiedOn !== entry.verifiedOn;
      if (!force && !isNewYear && !isNewerVerify) continue;

      const packUrl = entry.url || `./tax-rules/${y}.json`;
      const packResp = await fetch(resolveRuleUrl(`${packUrl}${bust}`), {
        cache: force ? 'no-store' : 'no-cache',
      });
      if (!packResp.ok) continue;
      const packJson = await packResp.json();
      const res = registerRuntimeTaxPack(packJson, {
        source: 'network',
        checkedAt: nowIso,
      });
      mergedRaw.set(y, packJson);
      if (res.changed) anyUpdated = true;
    }

    setTaxPackStatus({
      source: mergedRaw.size ? 'network' : getTaxPackStatus().source,
      lastCheckedAt: nowIso,
      lastError: null,
    });
    writeCachedStore({
      checkedAt: nowIso,
      manifestLatestYear: manifest.latestYear || null,
      packs: Array.from(mergedRaw.values()),
    });

    return { updated: anyUpdated, status: getTaxPackStatus() };
  } catch (err) {
    setTaxPackStatus({
      lastCheckedAt: nowIso,
      lastError: err?.message || 'Offline — using bundled/cached tax rules',
    });
    return { updated: false, error: err?.message, status: getTaxPackStatus() };
  }
}
