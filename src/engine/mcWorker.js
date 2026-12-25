// Web Worker: runs the tax-aware Monte Carlo off the UI thread so the app stays responsive
import { runMonteCarlo } from './monteCarlo.js';
import { hydrateRuntimeTaxPacks } from '../data/taxTables2026.js';

self.onmessage = (e) => {
  const { id, plan, options, runtimePacks } = e.data || {};
  try {
    if (Array.isArray(runtimePacks) && runtimePacks.length) {
      hydrateRuntimeTaxPacks(runtimePacks, { source: 'worker-sync' });
    }
    const result = runMonteCarlo(plan, options || {});
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.stack || err) });
  }
};
