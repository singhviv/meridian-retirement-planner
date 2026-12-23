import { getRmdStartAge } from '../data/taxTables2026.js';

function addYearsAndMonths(dobString, years, months = 0) {
  const parts = String(dobString || '1977-04-15').split('-').map((n) => parseInt(n, 10));
  const y = parts[0] || 1977;
  const m = (parts[1] || 1) - 1;
  const d = parts[2] || 15;
  const dt = new Date(Date.UTC(y + years, m + months, d));
  return dt.toISOString().slice(0, 10);
}

export function computeMilestones(plan) {
  const items = [];
  const hh = plan.household;
  const people = [{ key: 'primary', data: hh.primary }];
  if (hh.includeSpouse) people.push({ key: 'spouse', data: hh.spouse });

  for (const { data } of people) {
    const name = data.name || 'Primary';
    const dob = data.dob || '1977-04-15';
    const rmdAge = getRmdStartAge(dob);

    items.push(
      {
        id: `ms_${name}_50`,
        date: addYearsAndMonths(dob, 50),
        title: `${name}: Age 50 Catch-Up Contributions Eligible`,
        category: 'tax',
        action: 'Increase 401(k)/IRA catch-up limits in payroll & brokerage savings plan.',
      },
      {
        id: `ms_${name}_55`,
        date: addYearsAndMonths(dob, 55),
        title: `${name}: Rule of 55 & HSA Catch-Up (+$1,000)`,
        category: 'portfolio',
        action: 'Add $1,000/yr HSA catch-up; review Rule of 55 penalty-free 401(k) access if retiring early.',
      },
      {
        id: `ms_${name}_595`,
        date: addYearsAndMonths(dob, 59, 6),
        title: `${name}: Age 59½ Penalty-Free IRA Withdrawals`,
        category: 'portfolio',
        action: '10% early-withdrawal penalty ends on Traditional IRAs and Roth earnings (5-year rule applies).',
      },
      {
        id: `ms_${name}_60`,
        date: addYearsAndMonths(dob, 60),
        title: `${name}: SECURE 2.0 Super Catch-Up Window (Ages 60–63)`,
        category: 'tax',
        action: 'Eligible for higher 401(k) super catch-up contributions through age 63.',
      },
      {
        id: `ms_${name}_retire`,
        date: addYearsAndMonths(dob, Number(data.retireAge) || 60),
        title: `${name}: Target Retirement Date (Age ${data.retireAge})`,
        category: 'portfolio',
        action: 'Activate Bond Tent / Cash Reserve, transition to pre-65 healthcare bridge, begin Roth conversion window.',
      },
      {
        id: `ms_${name}_62`,
        date: addYearsAndMonths(dob, 62),
        title: `${name}: Earliest Social Security Eligibility (Age 62)`,
        category: 'ss',
        action: `Confirm delaying to target claim age ${data.ssClaimAge} unless health or cash-flow needs change.`,
      },
      {
        id: `ms_${name}_63`,
        date: addYearsAndMonths(dob, 63),
        title: `${name}: Medicare IRMAA 2-Year Lookback Begins`,
        category: 'medicare',
        action: 'MAGI from age 63 onward determines Medicare Part B/D IRMAA surcharges starting at age 65.',
      },
      {
        id: `ms_${name}_645`,
        date: addYearsAndMonths(dob, 64, 6),
        title: `${name}: Stop HSA Contributions (6 Months Pre-Medicare)`,
        category: 'medicare',
        action: 'Halt HSA payroll & personal contributions 6 months prior to Medicare Part A retroactive enrollment.',
      },
      {
        id: `ms_${name}_649`,
        date: addYearsAndMonths(dob, 64, 9),
        title: `${name}: Medicare Initial Enrollment Period Opens`,
        category: 'medicare',
        action: 'Enroll in Medicare Parts A, B, D, and Medigap during the 7-month window starting 3 months before age 65.',
      },
      {
        id: `ms_${name}_ssclaim`,
        date: addYearsAndMonths(dob, Number(data.ssClaimAge) || 67, -3),
        title: `${name}: Apply for Social Security (Claim Age ${data.ssClaimAge})`,
        category: 'ss',
        action: `Submit SSA.gov application 3 months before turning ${data.ssClaimAge}.`,
      },
      {
        id: `ms_${name}_705`,
        date: addYearsAndMonths(dob, 70, 6),
        title: `${name}: Age 70½ Qualified Charitable Distributions (QCDs)`,
        category: 'tax',
        action: 'Eligible to donate directly from Traditional IRA to charity with zero AGI or IRMAA impact.',
      },
      {
        id: `ms_${name}_rmd`,
        date: addYearsAndMonths(dob, rmdAge),
        title: `${name}: SECURE 2.0 Required Minimum Distributions (Age ${rmdAge})`,
        category: 'tax',
        action: `Begin annual RMDs from Traditional IRA/401(k) using IRS Uniform Lifetime Table (first deadline Apr 1 following year).`,
      }
    );
  }

  // Primary & Rental Mortgage Payoffs
  const prim = plan.realEstate?.primary;
  if (prim && Number(prim.mortgageBalance) > 0 && Number(prim.mortgagePayoffYear) >= 2026) {
    items.push({
      id: 'ms_primary_mortgage',
      date: `${prim.mortgagePayoffYear}-06-01`,
      title: `Primary Home Mortgage Paid Off`,
      category: 'portfolio',
      action: `Annual fixed Mortgage P&I ($${Math.round(Number(prim.expenseBreakdown?.mortgagePI) || 0).toLocaleString()}/yr) drops to $0.`,
    });
  }

  for (const r of plan.realEstate?.rentals || []) {
    if (Number(r.mortgageBalance) > 0 && Number(r.mortgagePayoffYear) >= 2026) {
      items.push({
        id: `ms_rental_mort_${r.id}`,
        date: `${r.mortgagePayoffYear}-06-01`,
        title: `${r.name}: Rental Mortgage Paid Off`,
        category: 'portfolio',
        action: `Net rental cash flow increases by +$${Math.round(Number(r.expenseBreakdown?.mortgagePI) || 0).toLocaleString()}/yr.`,
      });
    }
  }

  // Dependent milestones (age 18 & support end)
  for (const dep of hh.dependents || []) {
    const yrsTo18 = Math.max(0, 18 - (Number(dep.age) || 0));
    if (yrsTo18 > 0) {
      items.push({
        id: `ms_dep18_${dep.id}`,
        date: `${2026 + yrsTo18}-08-15`,
        title: `${dep.name}: College / Age 18 Transition`,
        category: 'family',
        action: 'Coordinate 529 plan distributions and tuition cash flow.',
      });
    }
    const yrsToEnd = Math.max(0, (Number(dep.supportUntilAge) || 22) - (Number(dep.age) || 0));
    if (yrsToEnd > 0) {
      items.push({
        id: `ms_depend_${dep.id}`,
        date: `${2026 + yrsToEnd}-06-01`,
        title: `${dep.name}: Dependent Support Ends (Age ${dep.supportUntilAge || 22})`,
        category: 'family',
        action: `Frees up $${Math.round(Number(dep.annualCost) || 0).toLocaleString()}/yr in household cash flow.`,
      });
    }
  }

  // User Custom Reminders
  for (const rem of plan.customReminders || []) {
    items.push({
      id: rem.id,
      date: rem.date || '2026-11-15',
      title: rem.title || 'Custom Reminder',
      category: rem.category || 'tax',
      action: rem.notes || '',
      isCustom: true,
    });
  }

  items.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return items;
}

function escapeIcs(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

// RFC 5545 .ics export with 90-day and 30-day advance VALARM alerts
export function buildIcsCalendar(milestones, planName = 'Meridian Retirement Plan') {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const todayStr = new Date().toISOString().slice(0, 10);
  const upcoming = milestones.filter((m) => m.date >= todayStr);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Meridian//Retirement Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(planName)} Milestones`,
  ];

  for (const m of upcoming) {
    const dt = String(m.date).replace(/-/g, '');
    if (!/^\d{8}$/.test(dt)) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcs(m.id)}@meridian.local`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:${escapeIcs(m.title)}`,
      `DESCRIPTION:${escapeIcs(m.action)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:90 days until ${escapeIcs(m.title)}`,
      'TRIGGER:-P90D',
      'END:VALARM',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:30 days until ${escapeIcs(m.title)}`,
      'TRIGGER:-P30D',
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
