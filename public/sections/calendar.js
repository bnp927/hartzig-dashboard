// =====================================================================
//  CALENDAR  (a month view of events and reminders)
//
//  The Calendar keeps no entries of its own. It shows:
//    - every event from the Events page (green)
//    - every reminder from the Reminders page (indigo, red if overdue)
//  Each person sees only what they're allowed to see: if the admin
//  hasn't ticked Events for someone, their calendar has no events.
//
//  To add something, use the Events or Reminders page. The "Add an
//  event on this day" button opens Events with that date filled in.
// =====================================================================

(function () {
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

  let month = null;          // "2027-01" being shown
  let selected = null;       // "2027-01-15" day picked on the calendar

  // Gather what this person can see, as one list of calendar entries.
  function entries(ctx) {
    const out = [];
    const sections = ctx.allSections();
    const evDef = sections.find(s => s.id === 'events');
    const remDef = sections.find(s => s.id === 'reminders');
    if (evDef) {
      (ctx.contextFor(evDef).data.events || []).forEach(ev => out.push({
        kind: 'event', id: ev.id, title: ev.title, date: ev.date, time: ev.time,
        place: ev.place, status: ev.status, late: false, done: false,
      }));
    }
    if (remDef) {
      (ctx.contextFor(remDef).data.reminders || []).forEach(r => out.push({
        kind: 'reminder', id: r.id, title: r.title, date: r.date, time: r.time,
        late: remDef.isLate(r), done: !!r.done,
      }));
    }
    return {
      list: out.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '99').localeCompare(b.time || '99')),
      hasEvents: !!evDef,
      hasReminders: !!remDef,
      canAddEvent: !!evDef && ctx.contextFor(evDef).canEdit,
    };
  }

  function grid(ctx, list) {
    const { esc } = ctx.util;
    const [y, m] = month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(y, m - 1, 1 - first.getDay());
    const today = ctx.util.today();
    const byDay = {};
    list.forEach(it => { if (it.date) (byDay[it.date] = byDay[it.date] || []).push(it); });

    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = isoOf(d);
      const inMonth = d.getMonth() === m - 1;
      if (i >= 35 && !inMonth) break;
      const dayItems = byDay[iso] || [];
      cells += `
        <button type="button" class="cal-day${inMonth ? '' : ' other'}${iso === today ? ' today' : ''}${iso === selected ? ' picked' : ''}" data-action="day" data-value="${iso}">
          <span class="cal-num">${d.getDate()}</span>
          ${dayItems.slice(0, 3).map(it => `<span class="cal-chip ${it.kind === 'event' ? 'booking' : 'reminder'}${it.done ? ' done' : ''}${it.late ? ' late' : ''}">${esc(it.title)}</span>`).join('')}
          ${dayItems.length > 3 ? `<span class="cal-more">+${dayItems.length - 3} more</span>` : ''}
        </button>`;
    }
    const label = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return `
      <div class="card">
        <div class="cal-head">
          <button class="btn ghost" data-action="month" data-value="-1" aria-label="Previous month">‹</button>
          <h3 class="cal-title">${esc(label)}</h3>
          <button class="btn ghost" data-action="month" data-value="1" aria-label="Next month">›</button>
          <button class="link-btn" data-action="today">Today</button>
          <span class="cal-key"><span class="cal-chip booking">Event</span><span class="cal-chip reminder">Reminder</span></span>
        </div>
        <div class="cal-grid">
          ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(w => `<span class="cal-wd">${w}</span>`).join('')}
          ${cells}
        </div>
      </div>`;
  }

  function row(it, ctx) {
    const { esc, whenText, fmtDate, time } = ctx.util;
    const when = (it.date ? whenText(it.date) : '') + (it.time ? ' · ' + time(it.time) : '');
    const page = it.kind === 'event' ? 'events' : 'reminders';
    return `
      <li class="money-row cal-row${it.done ? ' done' : ''}">
        <span class="cal-dot${it.kind === 'reminder' ? ' reminder-dot' : ''}"></span>
        <div class="money-main">
          <div class="money-name">${esc(it.title)}</div>
          <div class="tl-meta">
            <span class="${it.late ? 'danger strong' : ''}" title="${esc(fmtDate(it.date))}">${it.late ? 'Overdue · ' : ''}${esc(when)}</span>
            ${it.kind === 'event'
              ? `<span class="chip${it.status === 'Confirmed' ? '' : ' outline'}">${esc(it.status || 'Pencilled in')}</span>`
              : `<span class="chip outline">${it.done ? 'Done' : 'Reminder'}</span>`}
            ${it.place ? `<span>${esc(it.place)}</span>` : ''}
          </div>
        </div>
        <a class="link open-link" href="#/${page}">Open</a>
      </li>`;
  }

  Heartzig.addSection({
    id: 'calendar',
    title: 'Calendar',
    icon: 'calendar',
    defaultData: () => ({}),

    render(view, ctx) {
      const { esc, today } = ctx.util;
      if (!month) month = today().slice(0, 7);
      const all = entries(ctx);

      if (!all.hasEvents && !all.hasReminders) {
        view.innerHTML = '<div class="card empty"><p><strong>Nothing to show yet.</strong></p><p class="muted">The calendar shows events and reminders. Ask the admin to tick Events or Reminders for you.</p></div>';
        return;
      }

      const now = today();
      const upcoming = all.list.filter(it => it.late || (it.date >= now && !it.done)).slice(0, 12);
      const dayItems = selected ? all.list.filter(it => it.date === selected) : [];
      const addLink = date => all.canAddEvent
        ? `<button class="btn ghost small-btn" data-action="add-event" data-value="${esc(date)}">Add an event on this day</button>`
        : '';

      view.innerHTML = `
        <div class="cal-layout">
          ${grid(ctx, all.list)}
          <div class="card">
            ${selected ? `
              <div class="panel-head">
                <h3>${esc(ctx.util.fmtDate(selected, { weekday: 'long', month: 'long', day: 'numeric' }))}</h3>
                <button class="link-btn" data-action="unpick">Show what's coming up</button>
              </div>
              ${dayItems.length
                ? '<ul class="money-list">' + dayItems.map(it => row(it, ctx)).join('') + '</ul>'
                : '<p class="muted">Nothing on this day.</p>'}
              <div class="gap-top">${addLink(selected)}</div>
            ` : `
              <h3>Coming up</h3>
              ${upcoming.length
                ? '<ul class="money-list">' + upcoming.map(it => row(it, ctx)).join('') + '</ul>'
                : '<div class="empty"><p><strong>Nothing coming up.</strong></p><p class="muted">Click a day to add an event, or use the Events and Reminders pages.</p></div>'}
            `}
          </div>
        </div>`;

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, value } = btn.dataset;
        if (action === 'day') { selected = selected === value ? null : value; if (selected) month = selected.slice(0, 7); return ctx.refresh(); }
        if (action === 'unpick') { selected = null; return ctx.refresh(); }
        if (action === 'today') { month = today().slice(0, 7); selected = null; return ctx.refresh(); }
        if (action === 'month') {
          const [y, m] = month.split('-').map(Number);
          month = isoOf(new Date(y, m - 1 + Number(value), 1)).slice(0, 7);
          return ctx.refresh();
        }
        if (action === 'add-event') { Heartzig.setPrefill('eventDate', value); ctx.go('events'); }
      };
    },
  });
})();
