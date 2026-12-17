// =====================================================================
//  CALENDAR  (a month view of events, reminders and launch plan steps)
//
//  The Calendar keeps no entries of its own. It shows:
//    - every event from the Events page (green)
//    - every reminder from the Reminders page (indigo, red if overdue)
//    - every launch plan step that has a date (amber, red if overdue)
//  and, on the right, the launch plan checklist: tick steps off, add a
//  quick step, or open the full plan (paste a timeline, stages, select).
//
//  Each person sees only what they're allowed to see: if the admin
//  hasn't ticked Events for someone, their calendar has no events.
//  The launch plan's own saved data is in sections/tasks.js.
// =====================================================================

(function () {
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const PLAN_SHORT = 8;      // steps shown in the checklist before "Show all"

  let month = null;          // "2027-01" being shown
  let selected = null;       // "2027-01-15" day picked on the calendar
  let planFilter = 'open';   // 'open' or 'done'
  let planAll = false;       // show every step in the checklist
  let justTicked = null;     // step id that was just ticked (for a short highlight)

  // The launch plan, if this person may see it.
  function planOf(ctx) {
    const def = ctx.allSections().find(s => s.id === 'tasks');
    if (!def || !def.plan) return null;
    const pctx = ctx.contextFor(def);
    return { def, ctx: pctx, h: def.plan, tasks: def.plan.list(pctx) };
  }

  // Gather what this person can see, as one list of calendar entries.
  function entries(ctx, plan) {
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
    if (plan) {
      plan.tasks.filter(t => t.due).forEach(t => out.push({
        kind: 'step', id: t.id, title: t.title, date: t.due, time: '',
        stage: t.phase, late: plan.h.isOverdue(t, ctx.util), done: !!t.done,
      }));
    }
    return {
      list: out.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '99').localeCompare(b.time || '99')),
      hasEvents: !!evDef,
      hasReminders: !!remDef,
      canAddEvent: !!evDef && ctx.contextFor(evDef).canEdit,
    };
  }

  const CHIP = { event: 'booking', reminder: 'reminder', step: 'step' };

  function grid(ctx, list, plan) {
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
          ${dayItems.slice(0, 3).map(it => `<span class="cal-chip ${CHIP[it.kind]}${it.done ? ' done' : ''}${it.late ? ' late' : ''}">${esc(it.title)}</span>`).join('')}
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
          <span class="cal-key">
            <span class="cal-chip booking">Event</span>
            <span class="cal-chip reminder">Reminder</span>
            ${plan ? '<span class="cal-chip step">Plan step</span>' : ''}
          </span>
        </div>
        <div class="cal-grid">
          ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(w => `<span class="cal-wd">${w}</span>`).join('')}
          ${cells}
        </div>
      </div>`;
  }

  function tickBox(id, done, canTick, label) {
    return `<label class="check"><input type="checkbox" data-action="tick" data-id="${id}" ${done ? 'checked' : ''} ${canTick ? '' : 'disabled'} aria-label="${label}"><span class="box"></span></label>`;
  }

  function row(it, ctx, canTick) {
    const { esc, whenText, fmtDate, time } = ctx.util;
    const when = (it.date ? whenText(it.date) : '') + (it.time ? ' · ' + time(it.time) : '');
    const page = it.kind === 'event' ? 'events' : it.kind === 'reminder' ? 'reminders' : 'tasks';
    const tag = it.kind === 'event'
      ? `<span class="chip${it.status === 'Confirmed' ? '' : ' outline'}">${esc(it.status || 'Pencilled in')}</span>`
      : it.kind === 'step'
        ? `<span class="chip outline">${it.done ? 'Done' : 'Plan step'}</span>`
        : `<span class="chip outline">${it.done ? 'Done' : 'Reminder'}</span>`;
    return `
      <li class="money-row cal-row${it.done ? ' done' : ''}">
        ${it.kind === 'step'
          ? tickBox(esc(it.id), it.done, canTick, 'Mark step done')
          : `<span class="cal-dot${it.kind === 'reminder' ? ' reminder-dot' : ''}"></span>`}
        <div class="money-main">
          <div class="money-name">${esc(it.title)}</div>
          <div class="tl-meta">
            <span class="${it.late ? 'danger strong' : ''}" title="${esc(fmtDate(it.date))}">${it.late ? 'Overdue · ' : ''}${esc(when)}</span>
            ${tag}
            ${it.place ? `<span>${esc(it.place)}</span>` : ''}
            ${it.stage ? `<span>${esc(it.stage)}</span>` : ''}
          </div>
        </div>
        <a class="link open-link" href="#/${page}">Open</a>
      </li>`;
  }

  // The launch plan checklist on the right.
  function planPanel(ctx, plan) {
    const { esc, whenText } = ctx.util;
    const { h, tasks } = plan;
    const canTick = plan.ctx.canEdit;
    const done = tasks.filter(t => t.done).length;
    const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    const shownAll = h.inOrder(tasks).filter(t => (planFilter === 'done' ? t.done : !t.done));
    const shown = planAll ? shownAll : shownAll.slice(0, PLAN_SHORT);
    const groups = h.groupByStage(shown, tasks);
    const many = groups.length > 1 || (groups[0] && groups[0].key !== 'No stage yet');

    const stepRow = t => `
      <li class="${t.id === justTicked ? 'ticked' : ''}${t.done ? ' is-done' : ''}">
        ${tickBox(esc(t.id), t.done, canTick, t.done ? 'Mark not done' : 'Mark done')}
        <span class="w-main"><span class="w-title">${esc(t.title)}</span>${t.owner ? `<span class="muted small-text">${esc(t.owner)}</span>` : ''}</span>
        <span class="${h.isOverdue(t, ctx.util) ? 'danger strong' : 'muted'} small-text">${t.due ? esc(whenText(t.due)) : esc(t.label || '')}</span>
      </li>`;

    return `
      <div class="card plan-panel">
        <div class="panel-head">
          <h3>Launch plan</h3>
          <a class="link" href="#/tasks">Open full plan</a>
        </div>
        ${tasks.length ? `
          <div class="plan-count"><strong>${done}</strong> <span class="muted">of ${tasks.length} steps done</span><span class="muted plan-pct">${pct}%</span></div>
          <div class="progress"><span style="width:${pct}%"></span></div>
          <div class="segmented gap-top" role="group" aria-label="Which steps">
            <button type="button" class="${planFilter === 'open' ? 'on' : ''}" data-action="plan-filter" data-value="open">To do (${tasks.length - done})</button>
            <button type="button" class="${planFilter === 'done' ? 'on' : ''}" data-action="plan-filter" data-value="done">Done (${done})</button>
          </div>
          ${shown.length ? groups.map(g => `
            ${many ? `<div class="plan-stage">${esc(g.key)} <span class="muted">· ${g.done} of ${g.total}</span></div>` : ''}
            <ul class="w-list plan-check">${g.items.map(stepRow).join('')}</ul>`).join('')
            : `<p class="muted gap-top">${planFilter === 'done' ? 'Nothing ticked off yet.' : 'Every step is done. Nice work.'}</p>`}
          ${shownAll.length > PLAN_SHORT
            ? `<button class="link-btn gap-top" data-action="plan-more">${planAll ? 'Show fewer' : 'Show all ' + shownAll.length}</button>` : ''}
        ` : '<p class="muted">No steps yet. Add one below, or open the full plan to paste a whole timeline.</p>'}
        ${canTick ? `
          <form class="inline-form plan-add gap-top" data-form="add-step">
            <input name="title" class="grow" placeholder="Add a step" autocomplete="off" aria-label="New step" required>
            <input name="due" type="date" value="${esc(selected || '')}" aria-label="Date (optional)">
            <button class="btn primary" type="submit">Add</button>
          </form>` : ''}
      </div>`;
  }

  Heartzig.addSection({
    id: 'calendar',
    title: 'Calendar',
    icon: 'calendar',
    defaultData: () => ({}),

    render(view, ctx) {
      const { esc, today, uid } = ctx.util;
      if (!month) month = today().slice(0, 7);
      const plan = planOf(ctx);
      const all = entries(ctx, plan);
      const canTick = !!plan && plan.ctx.canEdit;

      if (!all.hasEvents && !all.hasReminders && !plan) {
        view.innerHTML = '<div class="card empty"><p><strong>Nothing to show yet.</strong></p><p class="muted">The calendar shows events, reminders and the launch plan. Ask the admin to tick them for you.</p></div>';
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
          ${grid(ctx, all.list, plan)}
          <div class="cal-side">
            <div class="card">
              ${selected ? `
                <div class="panel-head">
                  <h3>${esc(ctx.util.fmtDate(selected, { weekday: 'long', month: 'long', day: 'numeric' }))}</h3>
                  <button class="link-btn" data-action="unpick">Show what's coming up</button>
                </div>
                ${dayItems.length
                  ? '<ul class="money-list">' + dayItems.map(it => row(it, ctx, canTick)).join('') + '</ul>'
                  : '<p class="muted">Nothing on this day.</p>'}
                <div class="gap-top">${addLink(selected)}</div>
              ` : `
                <h3>Coming up</h3>
                ${upcoming.length
                  ? '<ul class="money-list">' + upcoming.map(it => row(it, ctx, canTick)).join('') + '</ul>'
                  : '<div class="empty"><p><strong>Nothing coming up.</strong></p><p class="muted">Click a day to add an event, or use the Events and Reminders pages.</p></div>'}
              `}
            </div>
            ${plan ? planPanel(ctx, plan) : ''}
          </div>
        </div>`;
      justTicked = null;

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.dataset.action === 'tick') return;
        const { action, value } = btn.dataset;
        if (action === 'day') { selected = selected === value ? null : value; if (selected) month = selected.slice(0, 7); return ctx.refresh(); }
        if (action === 'unpick') { selected = null; return ctx.refresh(); }
        if (action === 'today') { month = today().slice(0, 7); selected = null; return ctx.refresh(); }
        if (action === 'month') {
          const [y, m] = month.split('-').map(Number);
          month = isoOf(new Date(y, m - 1 + Number(value), 1)).slice(0, 7);
          return ctx.refresh();
        }
        if (action === 'plan-filter') { planFilter = value; planAll = false; return ctx.refresh(); }
        if (action === 'plan-more') { planAll = !planAll; return ctx.refresh(); }
        if (action === 'add-event') { Heartzig.setPrefill('eventDate', value); ctx.go('events'); }
      };

      // Ticking a launch plan step (in the checklist or the day list).
      view.onchange = e => {
        const ds = e.target.dataset || {};
        if (ds.action !== 'tick' || !canTick) return;
        const t = plan.tasks.find(x => x.id === ds.id);
        if (!t) return;
        t.done = e.target.checked;
        t.doneAt = t.done ? today() : null;
        justTicked = t.id;
        const li = e.target.closest('li');
        if (li) li.classList.add('ticked');
        setTimeout(() => ctx.refresh(), 300);
      };

      // Adding a quick step from the checklist.
      view.onsubmit = e => {
        e.preventDefault();
        if (e.target.dataset.form !== 'add-step' || !canTick) return;
        const f = new FormData(e.target);
        const title = String(f.get('title') || '').trim();
        if (!title) return;
        const step = { id: uid(), title, due: String(f.get('due') || ''), phase: '', owner: '', done: false, created: Date.now(), note: '', label: '' };
        step.order = plan.h.orderForNew(plan.tasks, step);
        plan.tasks.push(step);
        planFilter = 'open';
        ctx.refresh();
        const input = view.querySelector('[data-form="add-step"] [name="title"]');
        if (input) input.focus();
      };
    },
  });
})();
