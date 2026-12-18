// =====================================================================
//  CALENDAR  (a month view of events, reminders and launch plan steps)
//
//  The Calendar keeps no entries of its own. It shows:
//    - every event from the Events page (green)
//    - every reminder (indigo, red if overdue). Reminders have no tab
//      of their own any more: you add, tick, edit and delete them here.
//      Their saved data is in sections/reminders.js.
//    - every launch plan step that has a date (amber, red if overdue)
//
//  On the right is one "Coming up" list: overdue things, what's next by
//  date, and the next few launch plan steps. Reminders and steps have a
//  box to tick off. The full launch plan (paste a timeline, stages,
//  select) is one click away, in sections/tasks.js.
//
//  Each person sees only what they're allowed to see: if the admin
//  hasn't ticked Events for someone, their calendar has no events.
// =====================================================================

(function () {
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const MAX_DATED = 12;      // dated things in "Coming up"
  const NEXT_STEPS = 5;      // launch plan steps with no date, in plan order

  let month = null;          // "2027-01" being shown
  let selected = null;       // "2027-01-15" day picked on the calendar
  let addKind = null;        // 'reminder' or 'step' in the add box
  let editingRem = null;     // reminder id being edited
  let justTicked = null;     // id that was just ticked (for a short highlight)

  // The parts that live on this page, if this person may see them.
  function partsOf(ctx) {
    const sections = ctx.allSections();
    const evDef = sections.find(s => s.id === 'events');
    const remDef = sections.find(s => s.id === 'reminders');
    const planDef = sections.find(s => s.id === 'tasks');
    const ev = evDef ? { def: evDef, ctx: ctx.contextFor(evDef) } : null;
    const rem = remDef ? { def: remDef, ctx: ctx.contextFor(remDef) } : null;
    let plan = null;
    if (planDef && planDef.plan) {
      const pctx = ctx.contextFor(planDef);
      plan = { def: planDef, ctx: pctx, h: planDef.plan, tasks: planDef.plan.list(pctx) };
    }
    if (rem) rem.items = rem.def.list(rem.ctx);
    return { ev, rem, plan };
  }

  // Everything this person can see, as one list of calendar entries.
  function entries(ctx, parts) {
    const out = [];
    const { ev, rem, plan } = parts;
    if (ev) {
      (ev.ctx.data.events || []).forEach(e => out.push({
        kind: 'event', id: e.id, title: e.title, date: e.date, time: e.time,
        place: e.place, status: e.status, late: false, done: false,
      }));
    }
    if (rem) {
      rem.items.forEach(r => out.push({
        kind: 'reminder', id: r.id, title: r.title, date: r.date, time: r.time, notes: r.notes,
        late: rem.def.isLate(r), done: !!r.done,
      }));
    }
    if (plan) {
      plan.tasks.filter(t => t.due).forEach(t => out.push({
        kind: 'step', id: t.id, title: t.title, date: t.due, time: '',
        stage: t.phase, late: plan.h.isOverdue(t, ctx.util), done: !!t.done,
      }));
    }
    return out.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '99').localeCompare(b.time || '99'));
  }

  // "Coming up": overdue and upcoming things by date, then the next few
  // launch plan steps that have no date yet.
  function comingUp(ctx, list, parts) {
    const now = ctx.util.today();
    const dated = list.filter(it => !it.done && (it.late || it.date >= now)).slice(0, MAX_DATED);
    const next = parts.plan
      ? parts.plan.h.inOrder(parts.plan.tasks).filter(t => !t.done && !t.due).slice(0, NEXT_STEPS)
        .map(t => ({ kind: 'step', id: t.id, title: t.title, date: '', time: '', stage: t.phase, label: t.label, late: false, done: false }))
      : [];
    return dated.concat(next);
  }

  const CHIP = { event: 'booking', reminder: 'reminder', step: 'step' };

  function grid(ctx, list, parts) {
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
            ${parts.ev ? '<span class="cal-chip booking">Event</span>' : ''}
            ${parts.rem ? '<span class="cal-chip reminder">Reminder</span>' : ''}
            ${parts.plan ? '<span class="cal-chip step">Plan step</span>' : ''}
          </span>
        </div>
        <div class="cal-grid">
          ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(w => `<span class="cal-wd">${w}</span>`).join('')}
          ${cells}
        </div>
      </div>`;
  }

  function tickBox(it, canTick, esc) {
    const label = it.done ? 'Mark not done' : 'Mark done';
    return `<label class="check"><input type="checkbox" data-action="tick" data-kind="${it.kind}" data-id="${esc(it.id)}" ${it.done ? 'checked' : ''} ${canTick ? '' : 'disabled'} aria-label="${label}"><span class="box"></span></label>`;
  }

  function remEditRow(it, ctx) {
    const { esc } = ctx.util;
    return `
      <li class="money-row editing">
        <form class="inline-form" data-form="edit-reminder" data-id="${esc(it.id)}">
          <input name="title" class="grow" value="${esc(it.title)}" required aria-label="Reminder">
          <input name="date" type="date" value="${esc(it.date || '')}" required aria-label="Due date">
          <input name="time" type="time" value="${esc(it.time || '')}" aria-label="Time (optional)">
          <input name="notes" class="grow" placeholder="Notes" value="${esc(it.notes || '')}" aria-label="Notes">
          <button class="btn primary" type="submit">Save</button>
          <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
        </form>
      </li>`;
  }

  function row(it, ctx, parts) {
    const { esc, whenText, fmtDate, time } = ctx.util;
    const canRem = !!parts.rem && parts.rem.ctx.canEdit;
    const canPlan = !!parts.plan && parts.plan.ctx.canEdit;
    if (it.kind === 'reminder' && editingRem === it.id && canRem) return remEditRow(it, ctx);
    const when = it.date
      ? whenText(it.date) + (it.time ? ' · ' + time(it.time) : '')
      : (it.label || 'Next step');
    const tag = it.kind === 'event'
      ? `<span class="chip${it.status === 'Confirmed' ? '' : ' outline'}">${esc(it.status || 'Pencilled in')}</span>`
      : `<span class="chip outline">${it.done ? 'Done' : it.kind === 'step' ? 'Plan step' : 'Reminder'}</span>`;
    const lead = it.kind === 'event'
      ? '<span class="cal-dot"></span>'
      : tickBox(it, it.kind === 'step' ? canPlan : canRem, esc);
    const end = it.kind === 'event'
      ? '<a class="link open-link" href="#/events">Open</a>'
      : it.kind === 'reminder' && canRem
        ? `<div class="row-actions">
             <button class="icon-btn" data-action="edit-reminder" data-id="${esc(it.id)}">Edit</button>
             <button class="icon-btn danger" data-action="delete-reminder" data-id="${esc(it.id)}">Delete</button>
           </div>`
        : '';
    return `
      <li class="money-row cal-row${it.done ? ' done' : ''}${it.id === justTicked ? ' ticked' : ''}">
        ${lead}
        <div class="money-main">
          <div class="money-name">${esc(it.title)}</div>
          <div class="tl-meta">
            <span class="${it.late ? 'danger strong' : ''}" title="${esc(it.date ? fmtDate(it.date) : '')}">${it.late ? 'Overdue · ' : ''}${esc(when)}</span>
            ${tag}
            ${it.place ? `<span>${esc(it.place)}</span>` : ''}
            ${it.stage ? `<span>${esc(it.stage)}</span>` : ''}
            ${it.notes ? `<span>${esc(it.notes)}</span>` : ''}
          </div>
        </div>
        ${end}
      </li>`;
  }

  // The add box: a reminder or a launch plan step, for whoever may add them.
  function addBox(ctx, parts, date) {
    const { esc } = ctx.util;
    const kinds = [];
    if (parts.rem && parts.rem.ctx.canEdit) kinds.push(['reminder', 'Reminder']);
    if (parts.plan && parts.plan.ctx.canEdit) kinds.push(['step', 'Plan step']);
    if (!kinds.length) return '';
    if (!kinds.some(k => k[0] === addKind)) addKind = kinds[0][0];
    const isRem = addKind === 'reminder';
    return `
      <form class="cal-add" data-form="add">
        ${kinds.length > 1 ? `
          <div class="segmented" role="group" aria-label="What to add">
            ${kinds.map(([k, label]) => `<button type="button" class="${addKind === k ? 'on' : ''}" data-action="kind" data-value="${k}">${label}</button>`).join('')}
          </div>` : ''}
        <div class="inline-form">
          <input name="title" class="grow" placeholder="${isRem ? 'Remind us to… e.g. Send the contract' : 'Add a launch plan step'}" autocomplete="off" aria-label="${isRem ? 'Reminder' : 'New step'}" required>
          <input name="date" type="date" value="${esc(isRem ? (date || ctx.util.today()) : (date || ''))}" ${isRem ? 'required' : ''} aria-label="${isRem ? 'Due date' : 'Date (optional)'}">
          ${isRem ? '<input name="time" type="time" aria-label="Time (optional)">' : ''}
          <button class="btn primary" type="submit">Add</button>
        </div>
        <p class="muted small-text">${isRem ? 'The time is optional. Without one, it\'s due at 9:00 AM that day.' : 'The date is optional. Steps with a date show on the calendar.'}</p>
      </form>`;
  }

  // One line about the launch plan, with a link to the full plan.
  function planLine(ctx, parts) {
    const { plan } = parts;
    if (!plan) return '';
    const done = plan.tasks.filter(t => t.done).length;
    const total = plan.tasks.length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    return `
      <div class="plan-line">
        <span><strong>Launch plan</strong> <span class="muted">· ${done} of ${total} steps done</span></span>
        <a class="link" href="#/tasks">Open full plan</a>
      </div>
      <div class="progress slim"><span style="width:${pct}%"></span></div>`;
  }

  function alertsLine(ctx, parts) {
    if (!parts.rem) return '';
    const { esc } = ctx.util;
    const note = parts.rem.def.alertsText();
    const canAsk = 'Notification' in window && Notification.permission === 'default';
    if (!note && !canAsk) return '';
    return `
      <p class="muted small-text alerts-note">
        ${esc(note)}
        ${canAsk ? '<button class="link-btn" data-action="alerts">Turn on pop-up alerts for reminders</button><br>Reminders pop up only while the dashboard is open.' : ''}
      </p>`;
  }

  Heartzig.addSection({
    id: 'calendar',
    title: 'Calendar',
    icon: 'calendar',
    defaultData: () => ({}),

    render(view, ctx) {
      const { esc, today, uid } = ctx.util;
      if (!month) month = today().slice(0, 7);
      const parts = partsOf(ctx);
      const { ev, rem, plan } = parts;

      if (!ev && !rem && !plan) {
        view.innerHTML = '<div class="card empty"><p><strong>Nothing to show yet.</strong></p><p class="muted">The calendar shows events, reminders and the launch plan. Ask the admin to tick them for you.</p></div>';
        return;
      }

      const list = entries(ctx, parts);
      const upcoming = comingUp(ctx, list, parts);
      const dayItems = selected ? list.filter(it => it.date === selected) : [];
      const canAddEvent = !!ev && ev.ctx.canEdit;

      view.innerHTML = `
        <div class="cal-layout">
          ${grid(ctx, list, parts)}
          <div class="cal-side">
            <div class="card">
              ${selected ? `
                <div class="panel-head">
                  <h3>${esc(ctx.util.fmtDate(selected, { weekday: 'long', month: 'long', day: 'numeric' }))}</h3>
                  <button class="link-btn" data-action="unpick">Show what's coming up</button>
                </div>
                ${addBox(ctx, parts, selected)}
                ${dayItems.length
                  ? '<ul class="money-list">' + dayItems.map(it => row(it, ctx, parts)).join('') + '</ul>'
                  : '<p class="muted">Nothing on this day.</p>'}
                ${canAddEvent ? `<div class="gap-top"><button class="btn ghost small-btn" data-action="add-event" data-value="${esc(selected)}">Add an event on this day</button></div>` : ''}
              ` : `
                <h3>Coming up</h3>
                ${planLine(ctx, parts)}
                ${addBox(ctx, parts, '')}
                ${upcoming.length
                  ? '<ul class="money-list">' + upcoming.map(it => row(it, ctx, parts)).join('') + '</ul>'
                  : '<div class="empty"><p><strong>Nothing coming up.</strong></p><p class="muted">Click a day to see it or add to it.</p></div>'}
              `}
              ${alertsLine(ctx, parts)}
            </div>
          </div>
        </div>`;
      justTicked = null;

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.dataset.action === 'tick') return;
        const { action, value, id } = btn.dataset;
        if (action === 'day') { selected = selected === value ? null : value; editingRem = null; if (selected) month = selected.slice(0, 7); return ctx.refresh(); }
        if (action === 'unpick') { selected = null; editingRem = null; return ctx.refresh(); }
        if (action === 'today') { month = today().slice(0, 7); selected = null; return ctx.refresh(); }
        if (action === 'month') {
          const [y, m] = month.split('-').map(Number);
          month = isoOf(new Date(y, m - 1 + Number(value), 1)).slice(0, 7);
          return ctx.refresh();
        }
        if (action === 'kind') {
          // Keep what's typed while switching between Reminder and Plan step.
          const typed = (view.querySelector('[data-form="add"] [name="title"]') || {}).value || '';
          addKind = value;
          ctx.refresh();
          const t = view.querySelector('[data-form="add"] [name="title"]');
          if (t) { t.value = typed; t.focus(); }
          return;
        }
        if (action === 'alerts') { Notification.requestPermission().then(() => ctx.refresh()).catch(() => ctx.refresh()); return; }
        if (action === 'add-event') { Heartzig.setPrefill('eventDate', value); ctx.go('events'); return; }
        if (!rem || !rem.ctx.canEdit) return;
        if (action === 'edit-reminder') { editingRem = id; return ctx.refresh(); }
        if (action === 'cancel') { editingRem = null; return ctx.refresh(); }
        if (action === 'delete-reminder') {
          const r = rem.items.find(x => x.id === id);
          if (r && confirm('Delete the reminder “' + r.title + '”?')) { rem.items.splice(rem.items.indexOf(r), 1); ctx.refresh(); }
        }
      };

      // Ticking a reminder or a launch plan step off.
      view.onchange = e => {
        const ds = e.target.dataset || {};
        if (ds.action !== 'tick') return;
        let item = null;
        if (ds.kind === 'step' && plan && plan.ctx.canEdit) item = plan.tasks.find(x => x.id === ds.id);
        if (ds.kind === 'reminder' && rem && rem.ctx.canEdit) item = rem.items.find(x => x.id === ds.id);
        if (!item) return;
        item.done = e.target.checked;
        item.doneAt = item.done ? today() : null;
        justTicked = item.id;
        const li = e.target.closest('li');
        if (li) li.classList.add('ticked');
        setTimeout(() => ctx.refresh(), 300);
      };

      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const f = new FormData(form);
        const title = String(f.get('title') || '').trim();
        if (!title) return;

        if (form.dataset.form === 'edit-reminder') {
          if (!rem || !rem.ctx.canEdit) return;
          const vals = rem.def.readForm(form);
          if (!vals.date) return;
          const r = rem.items.find(x => x.id === form.dataset.id);
          if (r) {
            const oldWhen = r.date + r.time;
            Object.assign(r, vals);
            if (r.date + r.time !== oldWhen) r.alerted = false;
          }
          editingRem = null;
          return ctx.refresh();
        }

        if (form.dataset.form !== 'add') return;
        if (addKind === 'reminder' && rem && rem.ctx.canEdit) {
          const vals = rem.def.readForm(form);
          if (!vals.date) return;
          rem.items.push(Object.assign({ id: uid(), done: false, alerted: false, created: Date.now() }, vals));
        } else if (addKind === 'step' && plan && plan.ctx.canEdit) {
          const step = { id: uid(), title, due: String(f.get('date') || ''), phase: '', owner: '', done: false, created: Date.now(), note: '', label: '' };
          step.order = plan.h.orderForNew(plan.tasks, step);
          plan.tasks.push(step);
        } else return;
        ctx.refresh();
        const input = view.querySelector('[data-form="add"] [name="title"]');
        if (input) input.focus();
      };
    },
  });
})();
