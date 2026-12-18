// =====================================================================
//  REMINDERS  (things to do, each with a due date)
//
//  Saved data looks like:
//    { reminders: [ { id, title, date, time, notes, done, doneAt,
//                     alerted, created } ] }
//  date is like "2027-01-15", time like "19:30" (or empty).
//
//  Reminders have no tab of their own: you add, see and tick them on
//  the Calendar page (sections/calendar.js draws them).
//
//  A reminder is overdue once its time has passed (9:00 AM on the day
//  if it has no time). Overdue ones show in red on the Calendar and on
//  Home. While the dashboard is open, a reminder also pops up at its
//  time.
// =====================================================================

(function () {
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
    adminTitle: 'Reminders (on Calendar)',
    icon: 'bell',
    hidden: true,        // no tab of its own
    noPage: true,        // #/reminders opens the Calendar page
    partOf: 'calendar',
    defaultData: () => ({ reminders: [] }),

    onStart(ctx) {
      checkReminders(ctx);
      setInterval(() => checkReminders(ctx), 30000);
    },

    render(view) {
      // Never shown by itself: #/reminders opens the Calendar.
      view.innerHTML = '<div class="card"><p class="muted">Reminders are on the <a class="link" href="#/calendar">Calendar page</a>.</p></div>';
    },

    // The "Reminders" box on Home: overdue ones first, then the next few.
    homeWidgets(ctx) {
      const { esc, whenText, time } = ctx.util;
      const sorted = byDate(list(ctx));
      const shown = sorted.filter(isLate).concat(sorted.filter(r => !r.done && !isLate(r))).slice(0, 5);
      return [{
        id: 'reminders', title: 'Reminders', icon: 'bell', size: 2, order: 40, link: 'calendar',
        html: shown.length
          ? '<ul class="w-list">' + shown.map(r => `
              <li class="${isLate(r) ? 'late' : ''}">
                <label class="check"><input type="checkbox" data-section="reminders" data-home="toggle" data-id="${esc(r.id)}" aria-label="Mark done"><span class="box"></span></label>
                <span class="w-main"><span class="w-title">${esc(r.title)}</span>${r.notes ? `<span class="muted small-text">${esc(r.notes)}</span>` : ''}</span>
                <span class="${isLate(r) ? 'danger strong' : 'muted'} small-text">${isLate(r) ? 'Overdue · ' : ''}${esc(whenText(r.date))}${r.time ? ' · ' + esc(time(r.time)) : ''}</span>
              </li>`).join('') + '</ul>'
          : '<div class="w-empty"><p class="muted">No reminders coming up.</p><a class="btn ghost small" href="#/calendar">Add a reminder</a></div>',
      }];
    },

    homeAction(action, id, ctx) {
      if (action !== 'toggle') return;
      const r = list(ctx).find(x => x.id === id);
      if (r) { r.done = !r.done; r.doneAt = r.done ? ctx.util.today() : null; }
    },

    // Used by the Calendar, which draws reminders.
    isLate, list, readForm, alertsText,
  });
})();
