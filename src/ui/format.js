export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtCompact(val) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1_000)}k`;
  return `${sign}$${Math.round(abs).toLocaleString()}`;
}

export function fmtMoney(val) {
  const n = Math.round(Number(val) || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString()}`;
}

export function fmtPct(val, digits = 0) {
  const n = Number(val) || 0;
  return `${(n * 100).toFixed(digits)}%`;
}

// Convert a Today's $ (real) figure to Future $ (nominal) if dollarMode === 'future'
export function displayAmount(realVal, inflFactor = 1, dollarMode = 'today') {
  return dollarMode === 'future' ? realVal * inflFactor : realVal;
}

// Convert a Future $ (nominal) row figure to Today's $ if dollarMode === 'today'
export function displayFromNominal(nomVal, inflFactor = 1, dollarMode = 'today') {
  return dollarMode === 'today' ? nomVal / Math.max(0.01, inflFactor) : nomVal;
}

export function downloadTextFile(filename, text, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
