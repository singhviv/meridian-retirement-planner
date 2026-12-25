// Web Worker: runs the tax-aware Monte Carlo and Stress Test Lab batches off the UI thread
import { runMonteCarlo } from './monteCarlo.js';
import { runStressSuite } from './stressLab.js';
import { hydrateRuntimeTaxPacks } from '../data/taxTables2026.js';

self.onmessage = (e) => {
  const { id, type, plan, options, stressConfig, baseMc, runtimePacks } = e.data || {};
  try {
    if (Array.isArray(runtimePacks) && runtimePacks.length) {
      hydrateRuntimeTaxPacks(runtimePacks, { source: 'worker-sync' });
    }
    if (type === 'stress_suite') {
      const result = runStressSuite(plan, stressConfig || {}, {
        ...(options || {}),
        baseMc,
      });
      self.postMessage({ id, type: 'stress_suite', result });
      return;
    }
    const result = runMonteCarlo(plan, options || {});
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, type, error: String(err?.stack || err) });
  }
};
