// =====================================================================
//  REMINDERS  (things to do, each with a due date)
//
//  Saved data looks like:
//    { reminders: [ { id, title, date, time, notes, done, doneAt,
//                     alerted, created } ] }
//  date is like "2027-01-15", time like "19:30" (or empty).
//
//  A reminder is overdue once its time has passed (9:00 AM on the day
//  if it has no time). Overdue ones show in red here, on Home and on
//  the Calendar. While the dashboard is open, a reminder also pops up
//  at its time.
// =====================================================================

(function () {
  let editingId = null;
  let showDone = false;

  function list(ctx) {
    if (!Array.isArray(ctx.data.reminders)) ctx.data.reminders = [];
    return ctx.data.reminders;
  }

  function byDate(items) {
    return items.slice().sort((a, b) =>
      (a.date || '').localeCompare(b.date || '') || (a.time || '09:00').localeCompare(b.time || '09:00'));
  }

  // When a reminder is due, as a real clock time.
  function dueAt(r) {
    if (!r.date) return null;
    const [y, m, d] = r.date.split('-').map(Number);
    const [hh, mm] = (r.time || '09:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm);
  }

  function isLate(r) {
    if (r.done) return false;
    const at = dueAt(r);
    return !!at && at <= new Date();
  }

  function readForm(form) {
    const f = new FormData(form);
    return {
      title: String(f.get('title') || '').trim(),
      date: String(f.get('date') || ''),
      time: String(f.get('time') || ''),
      notes: String(f.get('notes') || '').trim(),
    };
  }

  function row(r, ctx) {
    const { esc, whenText, fmtDate, time } = ctx.util;
    if (editingId === r.id) {
      return `
        <li class="money-row editing">
          <form class="inline-form" data-form="edit" data-id="${esc(r.id)}">
            <input name="title" class="grow" value="${esc(r.title)}" required aria-label="Reminder">
            <input name="date" type="date" value="${esc(r.date || '')}" required aria-label="Due date">
            <input name="time" type="time" value="${esc(r.time || '')}" aria-label="Time (optional)">
            <input name="notes" class="grow" placeholder="Notes" value="${esc(r.notes || '')}" aria-label="Notes">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    const late = isLate(r);
    return `
      <li class="money-row cal-row${r.done ? ' done' : ''}">
        <label class="check">
          <input type="checkbox" data-action="toggle" data-id="${esc(r.id)}" ${r.done ? 'checked' : ''} aria-label="Done">
          <span class="box"></span>
        </label>
        <div class="money-main">
          <div class="money-name">${esc(r.title)}</div>
          <div class="tl-meta">
            <span class="${late ? 'danger strong' : ''}" title="${esc(fmtDate(r.date))}">${late ? 'Overdue · ' : 'Due '}${esc(whenText(r.date))}${r.time ? ' · ' + esc(time(r.time)) : ''}</span>
            ${r.notes ? `<span>${esc(r.notes)}</span>` : ''}
          </div>
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-id="${esc(r.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-id="${esc(r.id)}">Delete</button>
        </div>
      </li>`;
  }

  // ------------------------------------------------------------ pop-ups
  function alertsText() {
    if (!('Notification' in window)) return 'Reminders show here and on Home when they\'re due.';
    if (Notification.permission === 'granted') return 'Pop-up alerts are on. They work while the dashboard is open.';
    if (Notification.permission === 'denied') return 'Your browser blocks pop-ups from the dashboard, so reminders show here and on Home instead.';
    return '';
  }

  function popUp(text) {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'toasts'; document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = '<strong>Reminder</strong><span></span><button class="link-btn">OK</button>';
    el.querySelector('span').textContent = text;
    el.querySelector('button').onclick = () => el.remove();
    box.appendChild(el);
  }

  function checkReminders(ctx) {
    let changed = false;
    list(ctx).forEach(r => {
      if (r.done || r.alerted) return;
      const at = dueAt(r);
      if (!at || at > new Date()) return;
      r.alerted = true;
      changed = true;
      // Only pop up for reminders that came due in the last 12 hours;
      // older ones just show as overdue.
      if (new Date() - at > 12 * 3600 * 1000) return;
      popUp(r.title);
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('Heartzig reminder', { body: r.title, icon: 'assets/logo-mark.png' }); } catch (e) { /* the in-app box is enough */ }
      }
    });
    if (changed) {
      if (ctx.canEdit) ctx.save();
      const page = (location.hash || '').replace(/^#\/?/, '');
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (['', 'home', 'reminders', 'calendar'].includes(page) && !typing) Heartzig.redraw();
    }
  }

  Heartzig.addSection({
    id: 'reminders',
    title: 'Reminders',
    icon: 'bell',
    defaultData: () => ({ reminders: [] }),

    onStart(ctx) {
      checkReminders(ctx);
      setInterval(() => checkReminders(ctx), 30000);
    },

    render(view, ctx) {
      const { esc, uid, today } = ctx.util;
      const items = list(ctx);
      const sorted = byDate(items);
      const late = sorted.filter(isLate);
      const open = sorted.filter(r => !r.done && !isLate(r));
      const done = sorted.filter(r => r.done).reverse();
      const note = alertsText();
      const canAsk = 'Notification' in window && Notification.permission === 'default';

      view.innerHTML = `
        ${ctx.canEdit ? `
        <div class="card quick-add">
          <form class="inline-form" data-form="add">
            <input name="title" class="grow big" placeholder="Remind us to… e.g. Send the contract" autocomplete="off" aria-label="Reminder" required>
            <input name="date" type="date" value="${esc(today())}" required aria-label="Due date">
            <input name="time" type="time" aria-label="Time (optional)">
            <button class="btn primary" type="submit">Add</button>
          </form>
          <p class="muted small-text">The time is optional. Without one, it's due at 9:00 AM that day.</p>
        </div>` : ''}
        <div class="card">
          ${late.length ? `<h3 class="danger">Overdue (${late.length})</h3><ul class="money-list">${late.map(r => row(r, ctx)).join('')}</ul>` : ''}
          <h3${late.length ? ' class="gap-top"' : ''}>To do</h3>
          ${open.length
            ? '<ul class="money-list">' + open.map(r => row(r, ctx)).join('') + '</ul>'
            : `<div class="empty"><p><strong>${late.length ? 'Nothing else coming up.' : 'All clear.'}</strong></p><p class="muted">${ctx.canEdit ? 'Add a reminder in the box above.' : 'Nothing to do right now.'}</p></div>`}
          ${done.length ? `
            <button class="link-btn gap-top" data-action="filter">${showDone ? 'Hide' : 'Show'} done (${done.length})</button>
            ${showDone ? '<ul class="money-list">' + done.map(r => row(r, ctx)).join('') + '</ul>' : ''}` : ''}
          <p class="muted small-text alerts-note">
            ${esc(note)}
            ${canAsk ? '<button class="link-btn" data-action="alerts">Turn on pop-up alerts</button><br>Reminders pop up only while the dashboard is open.' : ''}
          </p>
        </div>`;

      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const vals = readForm(form);
        if (!vals.title || !vals.date) return;
        if (form.dataset.form === 'add') {
          items.push(Object.assign({ id: uid(), done: false, alerted: false, created: Date.now(), notes: '' }, vals));
          ctx.refresh();
          const t = view.querySelector('[data-form="add"] [name="title"]');
          if (t) t.focus();
        } else {
          const r = items.find(x => x.id === form.dataset.id);
          if (r) {
            const oldWhen = r.date + r.time;
            Object.assign(r, vals);
            if (r.date + r.time !== oldWhen) r.alerted = false;
          }
          editingId = null;
          ctx.refresh();
        }
      };

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.dataset.action === 'toggle') return;
        const { action, id } = btn.dataset;
        if (action === 'filter') { showDone = !showDone; return ctx.refresh(); }
        if (action === 'alerts') { Notification.requestPermission().then(() => ctx.refresh()).catch(() => ctx.refresh()); return; }
        if (action === 'edit') { editingId = id; return ctx.refresh(); }
        if (action === 'cancel') { editingId = null; return ctx.refresh(); }
        if (action === 'delete') {
          const r = items.find(x => x.id === id);
          if (r && confirm('Delete the reminder “' + r.title + '”?')) { items.splice(items.indexOf(r), 1); ctx.refresh(); }
        }
      };

      view.onchange = e => {
        if (e.target.dataset.action !== 'toggle') return;
        const r = items.find(x => x.id === e.target.dataset.id);
        if (r) { r.done = e.target.checked; r.doneAt = r.done ? today() : null; }
        ctx.refresh();
      };
    },

    // The "Reminders" box on Home: overdue ones first, then the next few.
    homeWidgets(ctx) {
      const { esc, whenText, time } = ctx.util;
      const sorted = byDate(list(ctx));
      const shown = sorted.filter(isLate).concat(sorted.filter(r => !r.done && !isLate(r))).slice(0, 5);
      return [{
        id: 'reminders', title: 'Reminders', icon: 'bell', size: 2, order: 40, link: 'reminders',
        html: shown.length
          ? '<ul class="w-list">' + shown.map(r => `
              <li class="${isLate(r) ? 'late' : ''}">
                <label class="check"><input type="checkbox" data-section="reminders" data-home="toggle" data-id="${esc(r.id)}" aria-label="Mark done"><span class="box"></span></label>
                <span class="w-main"><span class="w-title">${esc(r.title)}</span>${r.notes ? `<span class="muted small-text">${esc(r.notes)}</span>` : ''}</span>
                <span class="${isLate(r) ? 'danger strong' : 'muted'} small-text">${isLate(r) ? 'Overdue · ' : ''}${esc(whenText(r.date))}${r.time ? ' · ' + esc(time(r.time)) : ''}</span>
              </li>`).join('') + '</ul>'
          : '<div class="w-empty"><p class="muted">No reminders coming up.</p><a class="btn ghost small" href="#/reminders">Add a reminder</a></div>',
      }];
    },

    homeAction(action, id, ctx) {
      if (action !== 'toggle') return;
      const r = list(ctx).find(x => x.id === id);
      if (r) { r.done = !r.done; r.doneAt = r.done ? ctx.util.today() : null; }
    },

    // Used by the Calendar.
    isLate,
  });
})();
