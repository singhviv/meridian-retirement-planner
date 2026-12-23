// Capital Market Assumptions (correlated Monte Carlo) & 4 Historical Crash Sequences

export const MARKET_ASSUMPTIONS = {
  equity: { nominalMean: 0.078, stdDev: 0.165 },
  bond: { nominalMean: 0.044, stdDev: 0.062 },
  cash: { nominalMean: 0.032, stdDev: 0.012 },
  inflation: { mean: 0.025, stdDev: 0.013 },
  // Correlations
  corrEqBond: 0.12,
  corrEqInf: -0.18,
  corrBondInf: -0.35,
};

// Worst-case historical sequence-of-returns stress tests
// Each year: { label, eq (nominal stock return), bond (nominal bond return), cash, cpi }
export const HISTORICAL_CRASHES = [
  {
    id: '1929_depression',
    name: '1929 Great Depression',
    era: '1929–1938',
    summary: 'Severe deflationary equity collapse (-83% peak-to-trough) with resilient Treasuries.',
    years: [
      { eq: -0.084, bond: 0.042, cash: 0.045, cpi: 0.006 },
      { eq: -0.249, bond: 0.045, cash: 0.024, cpi: -0.064 },
      { eq: -0.433, bond: -0.026, cash: 0.011, cpi: -0.093 },
      { eq: -0.082, bond: 0.088, cash: 0.009, cpi: -0.103 },
      { eq: 0.540, bond: 0.019, cash: 0.005, cpi: 0.008 },
      { eq: -0.014, bond: 0.079, cash: 0.003, cpi: 0.015 },
      { eq: 0.477, bond: 0.045, cash: 0.002, cpi: 0.030 },
      { eq: 0.339, bond: 0.050, cash: 0.002, cpi: 0.014 },
      { eq: -0.350, bond: 0.014, cash: 0.003, cpi: 0.029 },
      { eq: 0.311, bond: 0.042, cash: 0.001, cpi: -0.028 },
    ],
  },
  {
    id: '1966_stagflation',
    name: '1966–1981 Stagflation',
    era: '1966–1981',
    summary: 'Historically the deadliest retiree era: 16 years of high inflation (up to 13.3%) and flat real returns.',
    years: [
      { eq: -0.101, bond: 0.029, cash: 0.049, cpi: 0.034 },
      { eq: 0.240, bond: -0.016, cash: 0.043, cpi: 0.030 },
      { eq: 0.111, bond: 0.033, cash: 0.054, cpi: 0.047 },
      { eq: -0.085, bond: -0.050, cash: 0.067, cpi: 0.062 },
      { eq: 0.040, bond: 0.168, cash: 0.064, cpi: 0.056 },
      { eq: 0.143, bond: 0.098, cash: 0.044, cpi: 0.033 },
      { eq: 0.190, bond: 0.028, cash: 0.041, cpi: 0.034 },
      { eq: -0.147, bond: 0.037, cash: 0.070, cpi: 0.087 },
      { eq: -0.265, bond: 0.020, cash: 0.079, cpi: 0.123 },
      { eq: 0.372, bond: 0.036, cash: 0.058, cpi: 0.069 },
      { eq: 0.238, bond: 0.160, cash: 0.051, cpi: 0.049 },
      { eq: -0.072, bond: 0.013, cash: 0.053, cpi: 0.067 },
      { eq: 0.066, bond: -0.008, cash: 0.072, cpi: 0.090 },
      { eq: 0.184, bond: 0.007, cash: 0.101, cpi: 0.133 },
      { eq: 0.324, bond: -0.030, cash: 0.114, cpi: 0.125 },
      { eq: -0.049, bond: 0.082, cash: 0.140, cpi: 0.089 },
    ],
  },
  {
    id: '2000_lost_decade',
    name: '2000–2009 Lost Decade',
    era: '2000–2009',
    summary: 'Back-to-back Dot-Com bust and 2008 GFC producing ~0% nominal equity returns over 10 years.',
    years: [
      { eq: -0.091, bond: 0.116, cash: 0.059, cpi: 0.034 },
      { eq: -0.119, bond: 0.084, cash: 0.034, cpi: 0.016 },
      { eq: -0.221, bond: 0.103, cash: 0.016, cpi: 0.024 },
      { eq: 0.287, bond: 0.041, cash: 0.010, cpi: 0.019 },
      { eq: 0.109, bond: 0.043, cash: 0.014, cpi: 0.033 },
      { eq: 0.049, bond: 0.024, cash: 0.032, cpi: 0.034 },
      { eq: 0.158, bond: 0.043, cash: 0.048, cpi: 0.025 },
      { eq: 0.055, bond: 0.070, cash: 0.044, cpi: 0.041 },
      { eq: -0.370, bond: 0.052, cash: 0.014, cpi: 0.001 },
      { eq: 0.265, bond: 0.059, cash: 0.002, cpi: 0.027 },
    ],
  },
  {
    id: '2022_dual_drawdown',
    name: '2022 Stock & Bond Drawdown',
    era: '2022–2025',
    summary: 'Simultaneous -18% stock and -13% bond shock under 6.5% inflation, breaking classic 60/40 cushioning.',
    years: [
      { eq: -0.181, bond: -0.130, cash: 0.018, cpi: 0.065 },
      { eq: 0.263, bond: 0.055, cash: 0.051, cpi: 0.034 },
      { eq: 0.250, bond: 0.013, cash: 0.052, cpi: 0.029 },
      { eq: 0.120, bond: 0.042, cash: 0.043, cpi: 0.026 },
    ],
  },
];
