import { esc, downloadTextFile } from '../format.js';
import { computeMilestones, buildIcsCalendar } from '../../engine/milestones.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';

let activeCategory = 'all';

const CATS = [
  { id: 'all', label: 'All' },
  { id: 'medicare', label: 'Medicare' },
  { id: 'tax', label: 'Tax & RMDs' },
  { id: 'ss', label: 'Social Security' },
  { id: 'portfolio', label: 'Portfolio & Mortgages' },
  { id: 'family', label: 'Family' },
];

export function renderAlertsView(root, store) {
  const plan = store.activePlan;
  const demo = getDemoVideoForView('alerts');
  const allMilestones = computeMilestones(plan);
  const today = new Date().toISOString().slice(0, 10);
  const filtered = allMilestones.filter((m) => activeCategory === 'all' || m.category === activeCategory);

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Alerts &amp; Key Retirement Dates</h1>
        <p class="view-subtitle">Auto-computed statutory Medicare, IRMAA lookback, HSA cutoff, Social Security, SECURE 2.0 RMD, and mortgage payoff milestones.</p>
      </div>
      <div class="btn-row">
        ${demo.url ? `<a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>` : ""}
        <button type="button" class="btn btn-primary" id="btn-export-ics">Export to Apple / Google Calendar (.ics)</button>
      </div>
    </div>

    <div class="grid-2-1">
      <div class="card" data-help="card-milestones">
        <div class="card-header">
          <div>
            <h2 class="card-title">Personalized Milestone Timeline <span class="hh-q">?</span></h2>
            <p class="card-subtitle">Calendar export includes automatic 90-day and 30-day advance alerts for every future date.</p>
          </div>
        </div>

        <div class="preset-row">
          ${CATS.map(
            (c) => `<button type="button" class="btn btn-xs ${activeCategory === c.id ? 'btn-primary' : 'btn-secondary'}" data-alert-cat="${c.id}">${esc(c.label)}</button>`
          ).join('')}
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Milestone &amp; Action</th><th>Category</th><th></th></tr></thead>
            <tbody>
              ${filtered
                .map((m) => {
                  const isPast = m.date < today;
                  return `
                    <tr style="${isPast ? 'opacity:0.55' : ''}">
                      <td style="white-space:nowrap"><strong>${esc(m.date)}</strong>${isPast ? '<div class="muted-sm">Passed</div>' : ''}</td>
                      <td><strong>${esc(m.title)}</strong><div class="muted-sm">${esc(m.action)}</div></td>
                      <td><span class="badge">${esc(m.category)}</span></td>
                      <td>${m.isCustom ? `<button type="button" class="btn btn-xs btn-danger-soft" data-del-rem="${esc(m.id)}">Remove</button>` : ''}</td>
                    </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Add Custom Reminder</h2>
            <p class="card-subtitle">Add annual Roth conversion reviews, RMD deadlines, or property checkpoints.</p>
          </div>
        </div>

        <form id="custom-rem-form">
          <div class="field" style="margin-bottom:10px">
            <label for="rem-title">Reminder Title</label>
            <input id="rem-title" required placeholder="e.g., Year-End Roth Conversion Audit" />
          </div>
          <div class="field" style="margin-bottom:10px">
            <label for="rem-date">Target Date</label>
            <input id="rem-date" type="date" required value="2027-11-15" />
          </div>
          <div class="field" style="margin-bottom:10px">
            <label for="rem-cat">Category</label>
            <select id="rem-cat">
              <option value="tax">Tax &amp; RMDs</option>
              <option value="medicare">Medicare</option>
              <option value="ss">Social Security</option>
              <option value="portfolio">Portfolio &amp; Mortgages</option>
              <option value="family">Family</option>
            </select>
          </div>
          <div class="field" style="margin-bottom:14px">
            <label for="rem-notes">Action Notes</label>
            <textarea id="rem-notes" class="textarea" rows="3" placeholder="Check YTD MAGI against IRMAA Tier 1 cliff..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center">Add to Timeline &amp; Calendar</button>
        </form>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-alert-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.getAttribute('data-alert-cat');
      renderAlertsView(root, store);
    });
  });

  root.querySelector('#btn-export-ics')?.addEventListener('click', () => {
    const ics = buildIcsCalendar(allMilestones, store.activeScenario?.name || 'Meridian Retirement Plan');
    downloadTextFile('meridian-retirement-milestones.ics', ics, 'text/calendar;charset=utf-8');
  });

  root.querySelector('#custom-rem-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = root.querySelector('#rem-title').value.trim();
    const date = root.querySelector('#rem-date').value;
    const category = root.querySelector('#rem-cat').value;
    const notes = root.querySelector('#rem-notes').value.trim();
    if (!title || !date) return;
    store.mutateActivePlan((p) => {
      p.customReminders.push({
        id: `rem_${Date.now()}`,
        title,
        date,
        category,
        notes,
      });
    });
  });

  root.querySelectorAll('[data-del-rem]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-del-rem');
      store.mutateActivePlan((p) => {
        p.customReminders = (p.customReminders || []).filter((r) => r.id !== id);
      });
    });
  });
}
