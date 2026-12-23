// All 50 US States + DC: effective marginal tax rates, SS/IRA exemptions, HSA conformity,
// and 2026 state-adjusted median annual LTC costs (nursing home, assisted living, home aide).

export const STATE_DATA = {
  AL: { name: 'Alabama', rate: 0.05, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 96000, assistedCost: 54000, homeAideCost: 58000, notes: 'SS & traditional pensions exempt; 401k/IRA partially exempt ($6k @ 65+).' },
  AK: { name: 'Alaska', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 340000, assistedCost: 84000, homeAideCost: 78000, notes: 'No state income tax; high local nursing care costs.' },
  AZ: { name: 'Arizona', rate: 0.025, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 62000, homeAideCost: 72000, notes: 'Low 2.5% flat income tax; Social Security exempt.' },
  AR: { name: 'Arkansas', rate: 0.039, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 89000, assistedCost: 52000, homeAideCost: 59000, notes: 'SS exempt; $6k retirement income exemption.' },
  CA: { name: 'California', rate: 0.08, ssExempt: true, iraExempt: false, hsaDeductible: false, nursingCost: 158000, assistedCost: 79000, homeAideCost: 84000, notes: 'SS exempt; capital gains & IRA withdrawals taxed as ordinary income; HSAs not state-deductible.' },
  CO: { name: 'Colorado', rate: 0.044, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 126000, assistedCost: 68000, homeAideCost: 82000, notes: '4.4% flat tax; SS exempt @ 65+; up to $24k retirement income deduction.' },
  CT: { name: 'Connecticut', rate: 0.055, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 185000, assistedCost: 82000, homeAideCost: 78000, notes: 'Graduated tax; phase-out exemptions for SS and IRA below AGI limits.' },
  DE: { name: 'Delaware', rate: 0.055, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 152000, assistedCost: 76000, homeAideCost: 74000, notes: 'SS exempt; $12.5k pension/IRA exclusion @ 60+; no sales tax.' },
  DC: { name: 'District of Columbia', rate: 0.085, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 162000, assistedCost: 88000, homeAideCost: 78000, notes: 'SS exempt; high marginal brackets on IRA and capital gains.' },
  FL: { name: 'Florida', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 124000, assistedCost: 62000, homeAideCost: 66000, notes: '0% state income tax on SS, IRA withdrawals, Roth conversions, and capital gains.' },
  GA: { name: 'Georgia', rate: 0.0539, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 102000, assistedCost: 56000, homeAideCost: 62000, notes: 'SS exempt; generous $65k/person retirement income exclusion @ 65+.' },
  HI: { name: 'Hawaii', rate: 0.0825, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 178000, assistedCost: 81000, homeAideCost: 82000, notes: 'SS & employer pensions exempt; IRA/401k withdrawals taxed.' },
  ID: { name: 'Idaho', rate: 0.05695, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 118000, assistedCost: 59000, homeAideCost: 73000, notes: 'Flat income tax; Social Security exempt.' },
  IL: { name: 'Illinois', rate: 0.0495, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 108000, assistedCost: 64000, homeAideCost: 74000, notes: '4.95% flat tax on wages/brokerage, but 100% exempt on SS, 401k, IRA & Roth conversions.' },
  IN: { name: 'Indiana', rate: 0.03, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 112000, assistedCost: 60000, homeAideCost: 69000, notes: 'Low 3.0% flat state tax (plus county); SS exempt.' },
  IA: { name: 'Iowa', rate: 0.038, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 104000, assistedCost: 58000, homeAideCost: 70000, notes: 'Retirement income (SS, 401k, IRA) fully exempt at age 55+.' },
  KS: { name: 'Kansas', rate: 0.0558, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 94000, assistedCost: 58000, homeAideCost: 66000, notes: 'SS exempt; IRA/401k withdrawals taxed.' },
  KY: { name: 'Kentucky', rate: 0.04, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 104000, assistedCost: 56000, homeAideCost: 64000, notes: '4.0% flat tax; SS exempt; $31,110 pension/IRA exclusion.' },
  LA: { name: 'Louisiana', rate: 0.03, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 88000, assistedCost: 54000, homeAideCost: 56000, notes: '3.0% flat tax; SS exempt; $12k retirement exclusion @ 65+.' },
  ME: { name: 'Maine', rate: 0.068, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 158000, assistedCost: 84000, homeAideCost: 84000, notes: 'SS exempt; partial pension deduction.' },
  MD: { name: 'Maryland', rate: 0.0575, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 148000, assistedCost: 72000, homeAideCost: 72000, notes: 'SS exempt; 401k/pension exclusion @ 65+; state estate & inheritance tax.' },
  MA: { name: 'Massachusetts', rate: 0.05, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 184000, assistedCost: 86000, homeAideCost: 84000, notes: '5.0% flat tax (+4% surtax >$1M); SS exempt; $2M estate tax threshold.' },
  MI: { name: 'Michigan', rate: 0.0425, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 124000, assistedCost: 62000, homeAideCost: 72000, notes: '4.25% flat tax; SS exempt; phased-in pension/retirement exemptions.' },
  MN: { name: 'Minnesota', rate: 0.0705, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 146000, assistedCost: 68000, homeAideCost: 84000, notes: 'High-income SS partially taxed; IRA & capital gains taxed as ordinary.' },
  MS: { name: 'Mississippi', rate: 0.044, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 96000, assistedCost: 50000, homeAideCost: 55000, notes: 'Qualified retirement distributions (SS, 401k, IRA) 100% exempt.' },
  MO: { name: 'Missouri', rate: 0.047, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 86000, assistedCost: 52000, homeAideCost: 64000, notes: 'SS exempt; IRA/401k taxed at up to 4.7%.' },
  MT: { name: 'Montana', rate: 0.059, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 118000, assistedCost: 60000, homeAideCost: 76000, notes: 'SS partially taxed; no state sales tax.' },
  NE: { name: 'Nebraska', rate: 0.052, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 59000, homeAideCost: 74000, notes: 'SS exempt; top rate stepping down toward 3.99%.' },
  NV: { name: 'Nevada', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 122000, assistedCost: 58000, homeAideCost: 72000, notes: '0% state income tax on all retirement income and Roth conversions.' },
  NH: { name: 'New Hampshire', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 162000, assistedCost: 84000, homeAideCost: 82000, notes: '0% state income tax (interest & dividends tax repealed in 2025).' },
  NJ: { name: 'New Jersey', rate: 0.0637, ssExempt: true, iraExempt: false, hsaDeductible: false, nursingCost: 158000, assistedCost: 86000, homeAideCost: 76000, notes: 'SS exempt; HSAs not state-deductible; retirement exclusion under $150k.' },
  NM: { name: 'New Mexico', rate: 0.049, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 116000, assistedCost: 64000, homeAideCost: 66000, notes: 'SS exempt below $150k MFJ; IRA withdrawals taxed.' },
  NY: { name: 'New York', rate: 0.065, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 176000, assistedCost: 76000, homeAideCost: 78000, notes: 'SS exempt; $20k/person IRA/pension exclusion @ 59.5+; NY estate tax cliff.' },
  NC: { name: 'North Carolina', rate: 0.0425, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 114000, assistedCost: 62000, homeAideCost: 66000, notes: 'Flat 4.25% rate; Social Security exempt.' },
  ND: { name: 'North Dakota', rate: 0.0195, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 152000, assistedCost: 58000, homeAideCost: 78000, notes: 'Very low 1.95% top rate; SS exempt.' },
  OH: { name: 'Ohio', rate: 0.035, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 112000, assistedCost: 62000, homeAideCost: 68000, notes: 'Low graduated brackets (0% under $26k); SS exempt.' },
  OK: { name: 'Oklahoma', rate: 0.0475, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 86000, assistedCost: 52000, homeAideCost: 64000, notes: 'SS exempt; $10k retirement income exclusion.' },
  OR: { name: 'Oregon', rate: 0.0875, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 146000, assistedCost: 74000, homeAideCost: 84000, notes: 'High marginal rate; SS exempt; no sales tax; $1M state estate tax threshold.' },
  PA: { name: 'Pennsylvania', rate: 0.0307, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 144000, assistedCost: 68000, homeAideCost: 70000, notes: '3.07% flat tax on wages/brokerage, but 100% exempt on SS, 401k, IRA & Roth conversions.' },
  RI: { name: 'Rhode Island', rate: 0.0475, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 142000, assistedCost: 82000, homeAideCost: 80000, notes: 'SS & $20k retirement exclusion subject to AGI phase-out.' },
  SC: { name: 'South Carolina', rate: 0.062, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 58000, homeAideCost: 66000, notes: 'SS exempt; $10k-$15k age 65+ deduction.' },
  SD: { name: 'South Dakota', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 112000, assistedCost: 54000, homeAideCost: 78000, notes: '0% state income tax; favorable trust & asset protection laws.' },
  TN: { name: 'Tennessee', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 106000, assistedCost: 58000, homeAideCost: 66000, notes: '0% state income tax on all retirement income, dividends, and gains.' },
  TX: { name: 'Texas', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 92000, assistedCost: 58000, homeAideCost: 64000, notes: '0% state income tax on SS, IRA withdrawals, and Roth conversions.' },
  UT: { name: 'Utah', rate: 0.0455, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 108000, assistedCost: 56000, homeAideCost: 74000, notes: '4.55% flat tax; SS tax credit phases out at higher incomes.' },
  VT: { name: 'Vermont', rate: 0.066, ssExempt: false, iraExempt: false, hsaDeductible: true, nursingCost: 156000, assistedCost: 78000, homeAideCost: 84000, notes: 'SS taxed at higher incomes; IRA withdrawals taxed.' },
  VA: { name: 'Virginia', rate: 0.0575, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 122000, assistedCost: 68000, homeAideCost: 70000, notes: 'SS exempt; $12k age 65+ deduction (income-tested).' },
  WA: { name: 'Washington', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 148000, assistedCost: 76000, homeAideCost: 86000, notes: '0% tax on SS/IRA/Roth; 7% capital gains tax only above $270k/yr; WA Cares LTC program.' },
  WV: { name: 'West Virginia', rate: 0.0512, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 142000, assistedCost: 58000, homeAideCost: 58000, notes: 'SS fully exempt starting 2026; IRA withdrawals taxed.' },
  WI: { name: 'Wisconsin', rate: 0.053, ssExempt: true, iraExempt: false, hsaDeductible: true, nursingCost: 128000, assistedCost: 64000, homeAideCost: 76000, notes: 'SS exempt; 30% LTCG exclusion; IRA withdrawals taxed.' },
  WY: { name: 'Wyoming', rate: 0.0, ssExempt: true, iraExempt: true, hsaDeductible: true, nursingCost: 114000, assistedCost: 58000, homeAideCost: 74000, notes: '0% state income tax on all retirement income and conversions.' },
};

export const STATE_CODES = Object.keys(STATE_DATA).sort((a, b) =>
  STATE_DATA[a].name.localeCompare(STATE_DATA[b].name)
);

export function getStateInfo(code) {
  return STATE_DATA[code] || STATE_DATA.CA;
}
