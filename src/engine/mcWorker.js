// Web Worker: runs the tax-aware Monte Carlo off the UI thread so the app stays responsive
import { runMonteCarlo } from './monteCarlo.js';

self.onmessage = (e) => {
  const { id, plan, options } = e.data || {};
  try {
    const result = runMonteCarlo(plan, options || {});
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.stack || err) });
  }
};
