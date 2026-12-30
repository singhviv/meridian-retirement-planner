// Security-First Manual Holdings Template & Batch Portfolio Analyzer
// Supports downloading a standardized CSV template, populating shares/balances offline
// without linking financial credentials, and inferring allocation, expected return,
// and Asset Location opportunities from actual ticker symbols.

export const HOLDINGS_TEMPLATE_COLUMNS = [
  'Owner',
  'Account Type',
  'Account Name',
  'Tax Treatment',
  'Ticker',
  'Asset Type',
  'Shares',
  'Price ($)',
  'Total Balance ($)',
  'Cost Basis ($)',
];

// Curated ticker & asset-class baseline assumptions (annual nominal return, volatility, asset class)
export const TICKER_PROFILES = {
  // Broad Equity ETFs / Index Mutual Funds
  VTI: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.079, stdDev: 0.168, label: 'Total US Stock Market ETF' },
  VTSAX: { assetClass: 'equity', assetType: 'Mutual Fund', expReturn: 0.079, stdDev: 0.168, label: 'Total US Stock Market Index' },
  FSKAX: { assetClass: 'equity', assetType: 'Mutual Fund', expReturn: 0.079, stdDev: 0.168, label: 'Fidelity Total Market Index' },
  VOO: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.078, stdDev: 0.162, label: 'S&P 500 ETF' },
  SPY: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.078, stdDev: 0.162, label: 'S&P 500 ETF' },
  IVV: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.078, stdDev: 0.162, label: 'S&P 500 ETF' },
  VFIAX: { assetClass: 'equity', assetType: 'Mutual Fund', expReturn: 0.078, stdDev: 0.162, label: 'Vanguard 500 Index' },
  FXAIX: { assetClass: 'equity', assetType: 'Mutual Fund', expReturn: 0.078, stdDev: 0.162, label: 'Fidelity 500 Index' },
  QQQ: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.088, stdDev: 0.215, label: 'Nasdaq-100 Growth ETF' },
  VUG: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.085, stdDev: 0.195, label: 'US Growth ETF' },
  VGT: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.090, stdDev: 0.220, label: 'Information Technology ETF' },
  VTV: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.075, stdDev: 0.155, label: 'US Value ETF' },
  SCHD: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.074, stdDev: 0.145, label: 'US Dividend Equity ETF', yield: 0.034 },
  VYM: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.073, stdDev: 0.145, label: 'High Dividend Yield ETF', yield: 0.030 },
  VXUS: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.074, stdDev: 0.175, label: 'Total International Stock ETF' },
  VTIAX: { assetClass: 'equity', assetType: 'Mutual Fund', expReturn: 0.074, stdDev: 0.175, label: 'Total International Index' },
  VT: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.077, stdDev: 0.165, label: 'Total World Stock ETF' },
  VXF: { assetClass: 'equity', assetType: 'Equity ETF', expReturn: 0.081, stdDev: 0.188, label: 'Extended Market / Mid-Small Cap ETF' },

  // REITs & High-Income Equities (Manish slow-growth / ordinary-dividend candidates best placed in 401k/IRA)
  VNQ: { assetClass: 'equity', assetType: 'REIT / Income', expReturn: 0.068, stdDev: 0.185, label: 'Vanguard Real Estate ETF (REIT)', slowGrowthHint: true, yield: 0.041 },
  O: { assetClass: 'equity', assetType: 'REIT / Income', expReturn: 0.066, stdDev: 0.180, label: 'Realty Income REIT', slowGrowthHint: true, yield: 0.052 },
  JEPI: { assetClass: 'equity', assetType: 'REIT / Income', expReturn: 0.064, stdDev: 0.125, label: 'Equity Premium Income ETF', slowGrowthHint: true, yield: 0.072 },

  // Bonds & TIPS (Best located inside Pre-Tax 401k / IRA)
  BND: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.044, stdDev: 0.062, label: 'Total Bond Market ETF', slowGrowthHint: true, yield: 0.042 },
  VBTLX: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.044, stdDev: 0.062, label: 'Total Bond Market Index', slowGrowthHint: true, yield: 0.042 },
  AGG: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.044, stdDev: 0.062, label: 'Core US Aggregate Bond ETF', slowGrowthHint: true, yield: 0.042 },
  VGIT: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.042, stdDev: 0.052, label: 'Intermediate Treasury ETF', slowGrowthHint: true, yield: 0.040 },
  VGSH: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.040, stdDev: 0.025, label: 'Short-Term Treasury ETF', slowGrowthHint: true, yield: 0.041 },
  TIP: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.043, stdDev: 0.058, label: 'TIPS Inflation-Protected ETF', slowGrowthHint: true },
  SCHP: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.043, stdDev: 0.058, label: 'Schwab US TIPS ETF', slowGrowthHint: true },
  MUB: { assetClass: 'bond', assetType: 'Bond ETF', expReturn: 0.038, stdDev: 0.048, label: 'National Muni Bond ETF', muniExempt: true },

  // Cash / Money Market / T-Bills
  VUSXX: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.036, stdDev: 0.008, label: 'Vanguard Treasury Money Market (State-Tax-Exempt)' },
  VMFXX: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.035, stdDev: 0.008, label: 'Vanguard Federal Money Market' },
  SPAXX: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.034, stdDev: 0.008, label: 'Fidelity Government Money Market' },
  SGOV: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.038, stdDev: 0.010, label: '0-3 Month US Treasury Bill ETF' },
  TBILL: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.038, stdDev: 0.010, label: 'US Treasury Bills' },
  HYSA: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.035, stdDev: 0.005, label: 'High-Yield Savings Account' },
  CASH: { assetClass: 'cash', assetType: 'Cash / T-Bill', expReturn: 0.032, stdDev: 0.005, label: 'Cash / Checking / Savings' },
};

export const HOLDINGS_TEMPLATE_SHEET_ID = '12tQ1r71mw1QW37wq_-k2JuuNbz3H_3Te-qEKR2FSB6I';
export const HOLDINGS_TEMPLATE_GID = '1802099180';
export const HOLDINGS_TEMPLATE_COPY_URL = `https://docs.google.com/spreadsheets/d/${HOLDINGS_TEMPLATE_SHEET_ID}/copy?gid=${HOLDINGS_TEMPLATE_GID}`;
export const HOLDINGS_TEMPLATE_DOWNLOAD_XLSX_URL = `https://docs.google.com/spreadsheets/d/${HOLDINGS_TEMPLATE_SHEET_ID}/export?format=xlsx&gid=${HOLDINGS_TEMPLATE_GID}`;
export const HOLDINGS_TEMPLATE_DOWNLOAD_CSV_URL = `https://docs.google.com/spreadsheets/d/${HOLDINGS_TEMPLATE_SHEET_ID}/export?format=csv&gid=${HOLDINGS_TEMPLATE_GID}`;

export function classifyTaxTreatment(accountType = '', taxTreatment = '', accountName = '') {
  const s = `${taxTreatment} ${accountType} ${accountName}`.toLowerCase();
  if (/hsa|health savings|rmsa/.test(s)) return 'hsa';
  if (/roth/.test(s)) return 'roth';
  if (/529|education|earmark|utma/.test(s)) return 'earmarked';
  if (/401|403|457|tsp|rollover|traditional|tranditional|pre[-\s]?tax|sep|simple/.test(s)) return 'preTax';
  if (/cash|checking|hysa|savings|cd\b|t-bill|treasury/.test(s)) return 'cash';
  return 'brokerage';
}

export function classifyAssetHolding(ticker = '', assetType = '') {
  const sym = String(ticker || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '');
  if (sym && TICKER_PROFILES[sym]) {
    const p = TICKER_PROFILES[sym];
    return { ticker: sym, ...p, recognized: true };
  }
  const at = String(assetType || '').toLowerCase();
  if (/cash|money market|t-?bill|cd\b|hysa|checking|savings/.test(at) || /cash|tbill|sgov|usfr/.test(sym.toLowerCase())) {
    return { ticker: sym || 'CASH', assetClass: 'cash', assetType: assetType || 'Cash / T-Bill', expReturn: 0.033, stdDev: 0.006, label: 'Cash / Money Market', recognized: false };
  }
  if (/bond|fixed income|treasury|tips|muni|income fund/.test(at)) {
    return { ticker: sym || 'BOND', assetClass: 'bond', assetType: assetType || 'Bond ETF', expReturn: 0.044, stdDev: 0.062, slowGrowthHint: true, label: 'Bond / Fixed Income', recognized: false };
  }
  if (/reit|dividend|covered call|income/.test(at)) {
    return { ticker: sym || 'REIT', assetClass: 'equity', assetType: assetType || 'REIT / Income', expReturn: 0.068, stdDev: 0.165, slowGrowthHint: true, label: 'Income / REIT Equity', recognized: false };
  }
  if (/target\s*date/.test(at)) {
    // Typical TDF near retirement (~60/40 blend modeled as hybrid equity/bond return)
    return { ticker: sym || 'TDF', assetClass: 'equity', assetType: 'Target Date Fund', expReturn: 0.066, stdDev: 0.120, targetDateBondFrac: 0.35, label: 'Target Date Fund (~65/35)', recognized: false };
  }
  if (/individual stock|single stock/.test(at)) {
    return { ticker: sym || 'STOCK', assetClass: 'equity', assetType: 'Individual Stock', expReturn: 0.082, stdDev: 0.240, label: 'Individual Equity', recognized: false };
  }
  return { ticker: sym || 'EQUITY', assetClass: 'equity', assetType: assetType || 'Equity ETF', expReturn: 0.078, stdDev: 0.165, label: 'Diversified Equity', recognized: false };
}

export function buildHoldingsTemplateCsv(plan = null) {
  const pName = plan?.household?.primary?.name || 'Alex';
  const sName = plan?.household?.includeSpouse ? (plan?.household?.spouse?.name || 'Maya') : pName;
  const rows = [
    HOLDINGS_TEMPLATE_COLUMNS,
    [pName, '401(k)', `${pName} Employer 401(k)`, 'Pre-Tax', 'BND', 'Bond ETF', '3200', '73', '233600', ''],
    [pName, '401(k)', `${pName} Employer 401(k)`, 'Pre-Tax', 'VNQ', 'REIT / Income', '1500', '88', '132000', ''],
    [pName, '401(k)', `${pName} Employer 401(k)`, 'Pre-Tax', 'VTI', 'Equity ETF', '3500', '290', '1015000', ''],
    ['Joint', 'Roth IRA', 'Household Roth IRA', 'Tax-Free', 'QQQ', 'Equity ETF', '400', '510', '204000', ''],
    [sName, 'Roth IRA', `${sName} Roth IRA`, 'Tax-Free', 'VTI', 'Equity ETF', '520', '290', '150800', ''],
    ['Joint', 'Brokerage', 'Taxable Brokerage', 'Taxable', 'VTI', 'Equity ETF', '1500', '290', '435000', '260000'],
    ['Joint', 'Brokerage', 'Taxable Brokerage', 'Taxable', 'VXUS', 'Equity ETF', '2200', '62', '136400', '98000'],
    ['Joint', 'Cash / HYSA', 'T-Bill & HYSA Reserve', 'Cash', 'VUSXX', 'Cash / T-Bill', '', '', '115000', '115000'],
    [pName, 'HSA', 'Family HSA', 'HSA', 'VOO', 'Equity ETF', '145', '540', '78300', ''],
  ];
  return rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\n');
}

function splitCsvLine(line, delimiter = null) {
  const delim = delimiter || (line.includes('\t') ? '\t' : ',');
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === delim && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseMoneyNum(val) {
  if (val == null || val === '') return 0;
  const cleaned = String(val).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function summarizeHoldings(holdings = []) {
  const totals = { preTax: 0, roth: 0, brokerage: 0, cash: 0, hsa: 0, earmarked: 0, brokerageBasis: 0 };
  const byOwner = { Primary: 0, Spouse: 0, Joint: 0 };
  let eqDollars = 0;
  let bondDollars = 0;
  let cashDollars = 0;
  let totalAll = 0;
  let weightedReturn = 0;
  let weightedVol = 0;
  const assetLocationFindings = [];
  let recognizedCount = 0;

  for (const h of holdings) {
    const bal = Math.max(0, Number(h.balance) || 0);
    if (bal <= 0) continue;
    const taxType = h.taxType || classifyTaxTreatment(h.accountType, h.taxTreatment, h.accountName);
    if (totals[taxType] != null) totals[taxType] += bal;
    if (taxType === 'brokerage') {
      totals.brokerageBasis += Math.max(0, Number(h.costBasis) > 0 ? Number(h.costBasis) : bal * 0.6);
    }
    const ownerKey = /spouse|maya/i.test(h.owner || '') ? 'Spouse' : /joint/i.test(h.owner || '') ? 'Joint' : 'Primary';
    byOwner[ownerKey] += bal;

    const info = classifyAssetHolding(h.ticker, h.assetType);
    if (info.recognized) recognizedCount++;

    if (taxType !== 'earmarked') {
      totalAll += bal;
      weightedReturn += bal * info.expReturn;
      weightedVol += bal * info.stdDev;
      if (info.targetDateBondFrac) {
        bondDollars += bal * info.targetDateBondFrac;
        eqDollars += bal * (1 - info.targetDateBondFrac);
      } else if (info.assetClass === 'bond') {
        bondDollars += bal;
      } else if (info.assetClass === 'cash') {
        cashDollars += bal;
      } else {
        eqDollars += bal;
      }
    }

    if (taxType === 'brokerage' && (info.assetClass === 'bond' || info.slowGrowthHint) && !info.muniExempt) {
      assetLocationFindings.push({
        level: 'warn',
        msg: `${info.ticker} (${h.accountName || 'Taxable Brokerage'}, $${Math.round(bal).toLocaleString()}): Ordinary-yield bonds/REITs in taxable create annual ordinary tax drag. Consider shifting inside your 401(k)/IRA to cap pre-tax RMD growth.`,
      });
    }
    if (taxType === 'preTax' && /QQQ|VGT|VUG|NVDA/.test(info.ticker) && bal >= 25000) {
      assetLocationFindings.push({
        level: 'tip',
        msg: `${info.ticker} ($${Math.round(bal).toLocaleString()}) is high-growth equity inside Pre-Tax — holding higher-growth ETFs inside Roth/Tax-Free first keeps compounding 100% tax-free instead of expanding future RMDs.`,
      });
    }
  }

  const equityPct = totalAll > 0 ? Math.round((eqDollars / totalAll) * 100) : 70;
  const bondPct = totalAll > 0 ? Math.round((bondDollars / totalAll) * 100) : 25;
  const cashPct = Math.max(0, 100 - equityPct - bondPct);

  return {
    count: holdings.length,
    recognizedCount,
    totalInvestable: Math.round(totalAll),
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Math.round(v)])),
    byOwner,
    allocationPct: { equityPct, bondPct, cashPct },
    impliedNominalReturnPct: totalAll > 0 ? Math.round((weightedReturn / totalAll) * 1000) / 10 : 6.8,
    impliedVolatilityPct: totalAll > 0 ? Math.round((weightedVol / totalAll) * 1000) / 10 : 12.5,
    assetLocationFindings,
  };
}

export function parseHoldingsCsv(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { holdings: [], summary: summarizeHoldings([]) };

  const matchHeaderIdx = (cells) => ({
    owner: cells.findIndex((h) => /owner|person|holder/.test(h)),
    accountType: cells.findIndex((h) => /account.?type|bucket|registration/.test(h)),
    accountName: cells.findIndex((h) => /account.?name|account\b|description/.test(h)),
    taxTreatment: cells.findIndex((h) => /tax.?treat|tax.?stat|tax\b/.test(h)),
    ticker: cells.findIndex((h) => /ticker|symbol|holding/.test(h)),
    assetType: cells.findIndex((h) => /asset.?type|category|class/.test(h)),
    shares: cells.findIndex((h) => /share|qty|quantity|units/.test(h)),
    price: cells.findIndex((h) => /price|nav|quote/.test(h)),
    balance: cells.findIndex((h) => /total.?bal|balance|value|amount|market/.test(h)),
    basis: cells.findIndex((h) => /basis|cost/.test(h)),
  });

  let headerRowIdx = -1;
  let idx = matchHeaderIdx(splitCsvLine(lines[0]).map((h) => h.toLowerCase()));
  for (let r = 0; r < Math.min(lines.length, 6); r += 1) {
    const cells = splitCsvLine(lines[r]).map((h) => h.toLowerCase());
    const cand = matchHeaderIdx(cells);
    if (cand.ticker >= 0 || cand.balance >= 0 || cand.accountType >= 0) {
      headerRowIdx = r;
      idx = cand;
      break;
    }
  }
  const hasHeader = headerRowIdx >= 0;
  const body = hasHeader ? lines.slice(headerRowIdx + 1) : lines;

  const holdings = [];
  let rowNo = 0;
  for (const line of body) {
    const c = splitCsvLine(line);
    if (!c.some(Boolean)) continue;
    const owner = (idx.owner >= 0 ? c[idx.owner] : '') || 'Joint';
    const accountType = (idx.accountType >= 0 ? c[idx.accountType] : '') || (c[1] || 'Brokerage');
    const accountName = (idx.accountName >= 0 ? c[idx.accountName] : '') || accountType;
    const taxTreatment = (idx.taxTreatment >= 0 ? c[idx.taxTreatment] : '') || accountType;
    const tickerRaw = (idx.ticker >= 0 ? c[idx.ticker] : '') || (hasHeader ? '' : c[0]);
    const assetTypeRaw = (idx.assetType >= 0 ? c[idx.assetType] : '') || '';
    const shares = Math.max(0, parseMoneyNum(idx.shares >= 0 ? c[idx.shares] : 0));
    const price = Math.max(0, parseMoneyNum(idx.price >= 0 ? c[idx.price] : 0));
    let balance = Math.max(0, parseMoneyNum(idx.balance >= 0 ? c[idx.balance] : hasHeader ? 0 : c[c.length - 1]));
    if (balance <= 0 && shares > 0 && price > 0) {
      balance = Math.round(shares * price * 100) / 100;
    }
    if (balance <= 0) continue;

    const taxType = classifyTaxTreatment(accountType, taxTreatment, accountName);
    const info = classifyAssetHolding(tickerRaw, assetTypeRaw);
    const rawBasis = idx.basis >= 0 ? parseMoneyNum(c[idx.basis]) : 0;
    const costBasis = taxType === 'brokerage' ? (rawBasis > 0 ? rawBasis : Math.round(balance * 0.6)) : 0;

    rowNo++;
    holdings.push({
      id: `h_${rowNo}_${info.ticker}`,
      owner,
      accountType,
      accountName,
      taxTreatment,
      taxType,
      ticker: info.ticker,
      assetType: assetTypeRaw || info.assetType,
      assetClass: info.assetClass,
      shares,
      price,
      balance: Math.round(balance),
      costBasis: Math.round(costBasis),
      recognized: info.recognized,
      expReturn: info.expReturn,
      label: info.label,
    });
  }

  return {
    holdings,
    summary: summarizeHoldings(holdings),
  };
}

export function applyHoldingsSummaryToPlan(plan, parsed) {
  if (!plan || !parsed?.holdings?.length) return false;
  const sum = parsed.summary || summarizeHoldings(parsed.holdings);
  plan.portfolio.holdings = parsed.holdings;
  plan.accounts.preTax = Math.round(sum.totals.preTax || 0);
  plan.accounts.roth = Math.round(sum.totals.roth || 0);
  plan.accounts.brokerage = Math.round(sum.totals.brokerage || 0);
  plan.accounts.cash = Math.round(sum.totals.cash || 0);
  plan.accounts.hsa = Math.round(sum.totals.hsa || 0);
  if (sum.totals.brokerage > 0) {
    plan.accounts.brokerageBasisPct = Math.max(0, Math.min(100, Math.round((sum.totals.brokerageBasis / sum.totals.brokerage) * 100)));
  }
  plan.portfolio.currentEquityPct = sum.allocationPct.equityPct;
  plan.portfolio.currentBondPct = sum.allocationPct.bondPct;
  plan.portfolio.currentCashPct = sum.allocationPct.cashPct;
  return true;
}

function decodeXmlEntities(s = '') {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function colLettersToIndex(letters = '') {
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

async function inflateRawBytes(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream API unavailable for .xlsx upload. Export as .csv or paste from Google Sheets.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function readXlsxEntries(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  let eocdOff = -1;
  const minOff = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOff; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) throw new Error('Invalid .xlsx archive');
  const cdCount = view.getUint16(eocdOff + 10, true);
  let p = view.getUint32(eocdOff + 16, true);
  const files = {};
  for (let n = 0; n < cdCount && p + 46 <= bytes.length; n += 1) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOff = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)$/.test(name)) {
      continue;
    }
    if (view.getUint32(localOff, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);
    const raw = method === 0 ? slice : method === 8 ? await inflateRawBytes(slice) : null;
    if (raw) files[name] = decoder.decode(raw);
  }
  return files;
}

function parseSharedStringsXml(xml = '') {
  const out = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml)) !== null) {
    const clean = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    let txt = '';
    while ((tm = tRe.exec(clean)) !== null) txt += decodeXmlEntities(tm[1]);
    out.push(txt);
  }
  return out;
}

function worksheetXmlToCsv(xml = '', sharedStrings = []) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml)) !== null) {
    const cells = [];
    const cellRe = /<c\b([^>]*?)\/>|<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    let nextCol = 0;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      const attrs = cm[1] || cm[2] || '';
      const inner = cm[3] || '';
      const refM = /\br="([A-Z]+)\d+"/.exec(attrs);
      const col = refM ? colLettersToIndex(refM[1]) : nextCol;
      nextCol = col + 1;
      const typeM = /\bt="([^"]+)"/.exec(attrs);
      const cType = typeM ? typeM[1] : '';
      let val = '';
      if (cType === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(inner)) !== null) val += decodeXmlEntities(tm[1]);
      } else {
        const vM = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const rawV = vM ? decodeXmlEntities(vM[1]) : '';
        if (cType === 's' && rawV !== '') {
          val = sharedStrings[parseInt(rawV, 10)] ?? '';
        } else {
          val = rawV;
        }
      }
      cells[col] = val;
    }
    if (cells.some((x) => String(x || '').trim() !== '')) {
      const line = Array.from({ length: cells.length }, (_, i) => {
        const s = String(cells[i] ?? '').trim();
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(',');
      rows.push(line);
    }
  }
  return rows.join('\n');
}

export async function parseHoldingsXlsxBuffer(arrayBuffer) {
  const files = await readXlsxEntries(arrayBuffer);
  const sharedStrings = parseSharedStringsXml(files['xl/sharedStrings.xml'] || '');
  const sheetPaths = Object.keys(files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  let best = { holdings: [], summary: summarizeHoldings([]), csvText: '' };
  for (const sp of sheetPaths) {
    const csvText = worksheetXmlToCsv(files[sp], sharedStrings);
    const parsed = parseHoldingsCsv(csvText);
    if (!best.csvText || parsed.holdings.length > best.holdings.length) {
      best = { ...parsed, csvText };
    }
  }
  return best;
}

export async function parseHoldingsUpload(file) {
  if (!file) return { holdings: [], summary: summarizeHoldings([]) };
  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.xlsx')) {
    const buf = await file.arrayBuffer();
    return parseHoldingsXlsxBuffer(buf);
  }
  const text = await file.text();
  return parseHoldingsCsv(text);
}

