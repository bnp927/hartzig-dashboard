// =====================================================================
//  CALENDAR  (bookings and reminders)
//
//  Saved data looks like:
//    { items: [ { id, kind, title, date, time, place, status, cents,
//                 notes, done, alerted, created } ] }
//  kind is "booking" (a gig) or "reminder".
//  date is like "2027-01-15", time like "19:30" (or empty).
//  cents is the booking fee in cents (or null).
//
//  Reminders: while the dashboard is open in Safari, a reminder pops up
//  at its time (9:00 AM on the day if it has no time). If the app is
//  closed, nothing can pop up, but late reminders show in red on Home
//  and here the next time you open it.
// =====================================================================

(function () {
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

  let month = null;          // "2027-01" being shown
  let selected = null;       // "2027-01-15" day picked on the calendar
  let editingId = null;
  // What's picked in the add box, kept between redraws.
  const draft = { kind: 'booking', status: 'Pencilled in' };
  const STATUSES = ['Pencilled in', 'Confirmed'];

  function list(ctx) {
    if (!Array.isArray(ctx.data.items)) ctx.data.items = [];
    return ctx.data.items;
  }

  function sorted(items) {
    return items.slice().sort((a, b) =>
      (a.date || '').localeCompare(b.date || '') || (a.time || '99').localeCompare(b.time || '99'));
  }

  function timeText(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM';
    return ((h % 12) || 12) + ':' + pad(m) + ' ' + ap;
  }

  // When a reminder should pop up, as a real clock time.
  function dueAt(r) {
    if (!r.date) return null;
    const [y, m, d] = r.date.split('-').map(Number);
    const [hh, mm] = (r.time || '09:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm);
  }

  function isLate(r) {
    if (r.kind !== 'reminder' || r.done) return false;
    const at = dueAt(r);
    return at && at <= new Date();
  }

  function readForm(form, util) {
    const f = new FormData(form);
    const feeText = String(f.get('fee') || '').trim();
    return {
      title: String(f.get('title') || '').trim(),
      date: String(f.get('date') || ''),
      time: String(f.get('time') || ''),
      place: String(f.get('place') || '').trim(),
      notes: String(f.get('notes') || '').trim(),
      cents: feeText ? util.parseMoney(feeText) : null,
      feeBad: !!feeText && util.parseMoney(feeText) === null,
    };
  }

  // ------------------------------------------------------------ pieces
  function addBox(ctx) {
    const { esc } = ctx.util;
    const booking = draft.kind === 'booking';
    return `
      <div class="card quick-add">
        <div class="quick-row tight">
          <div class="segmented" role="group" aria-label="What are you adding?">
            <button type="button" class="${booking ? 'on' : ''}" data-action="kind" data-value="booking">Booking</button>
            <button type="button" class="${booking ? '' : 'on'}" data-action="kind" data-value="reminder">Reminder</button>
          </div>
          <span class="muted small-text">${booking ? 'A gig or event you\'re playing.' : 'Something to remember. It pops up while the dashboard is open.'}</span>
        </div>
        <form class="inline-form" data-form="add">
          <input name="title" class="grow big" placeholder="${booking ? 'Event, e.g. Office party' : 'Remind me to…'}" autocomplete="off" aria-label="Title">
          <input name="date" type="date" value="${esc(selected || ctx.util.today())}" required aria-label="Date">
          <input name="time" type="time" aria-label="Time (optional)">
          ${booking ? `
            <input name="place" placeholder="Where" aria-label="Where">
            <input name="fee" class="amount" inputmode="decimal" placeholder="Fee $" aria-label="Fee (optional)">` : ''}
          <button class="btn primary" type="submit">Add</button>
        </form>
        ${booking ? `
          <div class="quick-row">
            <span class="quick-label">Status</span>
            ${STATUSES.map(s => `<button type="button" class="pill${draft.status === s ? ' on' : ''}" data-action="status" data-value="${esc(s)}">${esc(s)}</button>`).join('')}
          </div>` : ''}
        <p class="form-error" data-error hidden></p>
      </div>`;
  }

  function grid(ctx) {
    const { esc } = ctx.util;
    const items = list(ctx);
    const [y, m] = month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(y, m - 1, 1 - first.getDay());
    const today = ctx.util.today();
    const byDay = {};
    items.forEach(it => { if (it.date) (byDay[it.date] = byDay[it.date] || []).push(it); });

    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = isoOf(d);
      const inMonth = d.getMonth() === m - 1;
      if (i >= 35 && !inMonth) break;
      const dayItems = sorted(byDay[iso] || []);
      cells += `
        <button type="button" class="cal-day${inMonth ? '' : ' other'}${iso === today ? ' today' : ''}${iso === selected ? ' picked' : ''}" data-action="day" data-value="${iso}">
          <span class="cal-num">${d.getDate()}</span>
          ${dayItems.slice(0, 3).map(it => `<span class="cal-chip ${it.kind}${it.done ? ' done' : ''}${isLate(it) ? ' late' : ''}">${esc(it.title)}</span>`).join('')}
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
          <span class="cal-key"><span class="cal-chip booking">Booking</span><span class="cal-chip reminder">Reminder</span></span>
        </div>
        <div class="cal-grid">
          ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(w => `<span class="cal-wd">${w}</span>`).join('')}
          ${cells}
        </div>
      </div>`;
  }

  function itemRow(it, ctx) {
    const { esc, whenText, fmtDate, money } = ctx.util;
    if (editingId === it.id) {
      const booking = it.kind === 'booking';
      return `
        <li class="money-row editing">
          <form class="inline-form" data-form="edit" data-id="${esc(it.id)}">
            <input name="title" class="grow" value="${esc(it.title)}" required aria-label="Title">
            <input name="date" type="date" value="${esc(it.date || '')}" required aria-label="Date">
            <input name="time" type="time" value="${esc(it.time || '')}" aria-label="Time">
            ${booking ? `
              <input name="place" placeholder="Where" value="${esc(it.place || '')}" aria-label="Where">
              <input name="fee" class="amount" inputmode="decimal" placeholder="Fee $" value="${it.cents != null ? esc((it.cents / 100).toFixed(2)) : ''}" aria-label="Fee">
              <select name="status" aria-label="Status">${STATUSES.map(s => `<option${it.status === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>` : ''}
            <input name="notes" class="grow" placeholder="Notes" value="${esc(it.notes || '')}" aria-label="Notes">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    const late = isLate(it);
    const when = (it.date ? whenText(it.date) : '') + (it.time ? ' · ' + timeText(it.time) : '');
    return `
      <li class="money-row cal-row ${it.kind}${it.done ? ' done' : ''}">
        ${it.kind === 'reminder' ? `
          <label class="check">
            <input type="checkbox" data-action="toggle" data-id="${esc(it.id)}" ${it.done ? 'checked' : ''} aria-label="Done">
            <span class="box"></span>
          </label>` : '<span class="cal-dot"></span>'}
        <div class="money-main">
          <div class="money-name">${esc(it.title)}</div>
          <div class="tl-meta">
            <span class="${late ? 'danger' : ''}" title="${esc(fmtDate(it.date))}">${late ? 'Late · ' : ''}${esc(when)}</span>
            ${it.kind === 'booking' ? `<span class="chip${it.status === 'Confirmed' ? '' : ' outline'}">${esc(it.status || 'Pencilled in')}</span>` : '<span class="chip outline">Reminder</span>'}
            ${it.place ? `<span class="muted">${esc(it.place)}</span>` : ''}
            ${it.cents != null ? `<span class="muted">${esc(money(it.cents))}</span>` : ''}
            ${it.notes ? `<span class="muted">${esc(it.notes)}</span>` : ''}
          </div>
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-id="${esc(it.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-id="${esc(it.id)}">Delete</button>
        </div>
      </li>`;
  }

  // ------------------------------------------------------------ alerts
  function alertsText() {
    if (!('Notification' in window)) return 'Reminders show here and on Home when they\'re due.';
    if (Notification.permission === 'granted') return 'Pop-up alerts are on. They work while the dashboard is open in Safari.';
    if (Notification.permission === 'denied') return 'Safari is set to block pop-ups from the dashboard, so reminders show here and on Home instead.';
    return '';
  }

  function toast(text) {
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
    const items = list(ctx);
    let changed = false;
    items.forEach(it => {
      if (it.kind !== 'reminder' || it.done || it.alerted) return;
      const at = dueAt(it);
      if (!at || at > new Date()) return;
      it.alerted = true;
      changed = true;
      // Only pop up for reminders that came due in the last 12 hours;
      // older ones just show as late.
      if (new Date() - at > 12 * 3600 * 1000) return;
      toast(it.title);
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('Heartzig reminder', { body: it.title, icon: 'assets/logo-mark.png' }); } catch (e) { /* in-app box is enough */ }
      }
    });
    if (changed) {
      ctx.save();
      const page = (location.hash || '').replace(/^#\/?/, '');
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if ((page === '' || page === 'home' || page === 'calendar') && !typing) Heartzig.redraw();
    }
  }

  Heartzig.addSection({
    id: 'calendar',
    title: 'Calendar',
    icon: 'calendar',
    defaultData: () => ({ items: [] }),

    onStart(ctx) {
      checkReminders(ctx);
      setInterval(() => checkReminders(ctx), 30000);
    },

    render(view, ctx) {
      const { esc, uid, today } = ctx.util;
      const items = list(ctx);
      if (!month) month = today().slice(0, 7);

      const now = today();
      const upcoming = sorted(items).filter(it =>
        it.kind === 'booking' ? it.date >= now : (!it.done || it.date >= now));
      const late = upcoming.filter(isLate);
      const rest = upcoming.filter(it => !isLate(it)).slice(0, 12);
      const dayItems = selected ? sorted(items.filter(it => it.date === selected)) : [];
      const note = alertsText();
      const canAsk = 'Notification' in window && Notification.permission === 'default';

      view.innerHTML = `
        ${addBox(ctx)}
        <div class="cal-layout">
          ${grid(ctx)}
          <div class="card">
            ${selected ? `
              <div class="panel-head">
                <h3>${esc(ctx.util.fmtDate(selected, { weekday: 'long', month: 'long', day: 'numeric' }))}</h3>
                <button class="link-btn" data-action="unpick">Show what's coming up</button>
              </div>
              ${dayItems.length
                ? '<ul class="money-list">' + dayItems.map(it => itemRow(it, ctx)).join('') + '</ul>'
                : '<p class="muted">Nothing on this day. Use the box at the top to add something.</p>'}
            ` : `
              <h3>Coming up</h3>
              ${late.length ? '<h4 class="tl-month danger">Late reminders</h4><ul class="money-list">' + late.map(it => itemRow(it, ctx)).join('') + '</ul>' : ''}
              ${rest.length
                ? (late.length ? '<h4 class="tl-month">Next</h4>' : '') + '<ul class="money-list">' + rest.map(it => itemRow(it, ctx)).join('') + '</ul>'
                : (late.length ? '' : '<div class="empty"><p><strong>Nothing coming up.</strong></p><p class="muted">Add a booking or a reminder in the box at the top.</p></div>')}
            `}
            <p class="muted small-text alerts-note">
              ${esc(note)}
              ${canAsk ? '<button class="link-btn" data-action="alerts">Turn on pop-up alerts</button><br>Reminders pop up only while the dashboard is open in Safari.' : ''}
            </p>
          </div>
        </div>`;

      const titleInput = () => view.querySelector('[data-form="add"] [name="title"]');
      const showError = text => {
        const el = view.querySelector('[data-error]');
        if (el) { el.textContent = text; el.hidden = !text; }
      };

      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const vals = readForm(form, ctx.util);
        if (!vals.title) { if (titleInput()) titleInput().focus(); return; }
        if (vals.feeBad) return showError('The fee should be a number, like 450 or 450.00.');
        delete vals.feeBad;
        if (form.dataset.form === 'add') {
          const it = Object.assign({ id: uid(), kind: draft.kind, created: Date.now(), done: false, alerted: false }, vals);
          if (it.kind === 'booking') it.status = draft.status; else { delete it.place; it.cents = null; }
          items.push(it);
          month = it.date.slice(0, 7);
          ctx.refresh();
          if (titleInput()) titleInput().focus();
        } else {
          const it = items.find(x => x.id === form.dataset.id);
          if (it) {
            const f = new FormData(form);
            const oldWhen = it.date + it.time;
            Object.assign(it, vals);
            if (it.kind === 'booking') { it.status = String(f.get('status') || it.status); } else { it.cents = null; }
            if (it.date + it.time !== oldWhen) it.alerted = false;
          }
          editingId = null;
          ctx.refresh();
        }
      };

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.dataset.action === 'toggle') return;
        const { action, id, value } = btn.dataset;
        // Redraw without losing what's typed in the add box.
        const keep = (skipDate) => {
          const form = view.querySelector('[data-form="add"]');
          const typed = {};
          if (form) [...form.elements].forEach(el => { if (el.name) typed[el.name] = el.value; });
          if (skipDate) delete typed.date;
          ctx.refresh();
          const again = view.querySelector('[data-form="add"]');
          if (again) Object.keys(typed).forEach(k => { if (again.elements[k]) again.elements[k].value = typed[k]; });
          if (titleInput()) titleInput().focus();
        };
        if (action === 'kind') { draft.kind = value; return keep(); }
        if (action === 'status') { draft.status = value; return keep(); }
        if (action === 'day') { selected = selected === value ? null : value; if (selected) month = selected.slice(0, 7); return keep(true); }
        if (action === 'unpick') { selected = null; return ctx.refresh(); }
        if (action === 'today') { month = today().slice(0, 7); selected = null; return ctx.refresh(); }
        if (action === 'month') {
          const [y, m] = month.split('-').map(Number);
          month = isoOf(new Date(y, m - 1 + Number(value), 1)).slice(0, 7);
          return ctx.refresh();
        }
        if (action === 'alerts') {
          Notification.requestPermission().then(() => ctx.refresh()).catch(() => ctx.refresh());
          return;
        }
        if (action === 'edit') { editingId = id; return ctx.refresh(); }
        if (action === 'cancel') { editingId = null; return ctx.refresh(); }
        if (action === 'delete') {
          const it = items.find(x => x.id === id);
          if (it && confirm('Delete “' + it.title + '”?')) { items.splice(items.indexOf(it), 1); ctx.refresh(); }
        }
      };

      view.onchange = e => {
        if (e.target.dataset.action !== 'toggle') return;
        const it = items.find(x => x.id === e.target.dataset.id);
        if (it) it.done = e.target.checked;
        ctx.refresh();
      };
    },

    homeWidgets(ctx) {
      const { esc, whenText, fmtDate, money } = ctx.util;
      const now = ctx.util.today();
      const items = sorted(list(ctx));
      const gigs = items.filter(it => it.kind === 'booking' && it.date >= now);
      const g = gigs[0];
      const soonEnd = isoOf(new Date(Date.now() + 14 * 86400000));
      const coming = items.filter(it => isLate(it) ||
        (it.date >= now && it.date <= soonEnd && !(it.kind === 'reminder' && it.done)));
      let gigHtml;
      if (g) {
        const d = ctx.util.parseDate(g.date);
        const days = ctx.util.daysUntil(g.date);
        gigHtml = `
          <div class="gig">
            <div class="gig-date"><span>${esc(d.toLocaleDateString('en-US', { month: 'short' }))}</span><strong>${d.getDate()}</strong><span>${esc(d.toLocaleDateString('en-US', { weekday: 'short' }))}</span></div>
            <div class="gig-info">
              <div class="gig-title">${esc(g.title)}</div>
              <div class="gig-meta">
                <span>${esc(days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'In ' + days + ' days')}${g.time ? ' · ' + esc(timeText(g.time)) : ''}</span>
                ${g.place ? `<span>${esc(g.place)}</span>` : ''}
              </div>
              <div class="gig-tags">
                <span class="badge ${g.status === 'Confirmed' ? 'ok' : 'warn'}">${esc(g.status || 'Pencilled in')}</span>
                ${g.cents ? `<span class="badge">${esc(money(g.cents))}</span>` : ''}
              </div>
            </div>
          </div>
          ${gigs.length > 1 ? `<p class="muted small-text w-foot">Then: ${gigs.slice(1, 3).map(x => esc(x.title) + ' (' + esc(fmtDate(x.date, { month: 'short', day: 'numeric' })) + ')').join(', ')}${gigs.length > 3 ? ' and ' + (gigs.length - 3) + ' more' : ''}</p>` : ''}`;
      } else {
        gigHtml = '<div class="w-empty"><p class="muted">No gigs booked yet.</p><a class="btn ghost small" href="#/calendar">Add a booking</a></div>';
      }
      return [
        { id: 'next-gig', title: 'Next gig', icon: 'music', size: 2, order: 10, link: 'calendar', accent: true, html: gigHtml },
        {
          id: 'coming-up', title: 'Coming up', icon: 'calendar', size: 2, order: 40, link: 'calendar',
          html: coming.length
            ? '<ul class="w-list">' + coming.slice(0, 6).map(it => `
                <li class="${isLate(it) ? 'late' : ''}">
                  ${it.kind === 'reminder'
                    ? `<label class="check"><input type="checkbox" data-section="calendar" data-home="toggle" data-id="${esc(it.id)}" aria-label="Mark done"><span class="box"></span></label>`
                    : '<span class="cal-dot" title="Booking"></span>'}
                  <span class="w-main"><span class="w-title">${esc(it.title)}</span><span class="muted small-text">${it.kind === 'booking' ? 'Booking' : 'Reminder'}${it.place ? ' · ' + esc(it.place) : ''}</span></span>
                  <span class="${isLate(it) ? 'danger strong' : 'muted'} small-text">${isLate(it) ? 'Late · ' : ''}${esc(whenText(it.date))}${it.time ? ' · ' + esc(timeText(it.time)) : ''}</span>
                </li>`).join('') + '</ul>'
            : '<div class="w-empty"><p class="muted">Nothing in the next two weeks.</p><a class="btn ghost small" href="#/calendar">Open Calendar</a></div>',
        },
      ];
    },

    homeAction(action, id, ctx) {
      if (action !== 'toggle') return;
      const it = list(ctx).find(x => x.id === id);
      if (it) it.done = !it.done;
    },

    activity(ctx) {
      return list(ctx).filter(it => it.created).map(it => ({
        at: it.created,
        text: (it.kind === 'booking' ? 'Added booking “' : 'Added reminder “') + it.title + '”',
        icon: it.kind === 'booking' ? 'music' : 'calendar',
      }));
    },

    homeCards(ctx) {
      const now = ctx.util.today();
      const items = sorted(list(ctx));
      const gigs = items.filter(it => it.kind === 'booking' && it.date >= now);
      const late = items.filter(isLate);
      const cards = [{
        label: 'Next booking',
        value: gigs[0] ? gigs[0].title : 'None yet',
        detail: gigs[0] ? ctx.util.whenText(gigs[0].date) + (gigs.length > 1 ? ' · ' + gigs.length + ' booked' : '') : 'Add one in Calendar',
        tone: 'text',
      }];
      if (late.length) cards.push({ label: 'Reminders', value: String(late.length), detail: late.length === 1 ? 'reminder is due' : 'reminders are due', tone: 'danger' });
      return cards;
    },

    homePanel(el, ctx) {
      const { esc, whenText } = ctx.util;
      const now = ctx.util.today();
      const items = sorted(list(ctx)).filter(it => isLate(it) || (it.date >= now && !(it.kind === 'reminder' && it.done))).slice(0, 5);
      el.innerHTML = items.length
        ? '<ul class="mini-list">' + items.map(it => `
            <li>
              <span>${it.kind === 'booking' ? '<span class="cal-dot"></span>' : ''}${esc(it.title)}</span>
              <span class="${isLate(it) ? 'danger' : 'muted'}">${esc(whenText(it.date))}${it.time ? ' · ' + esc(timeText(it.time)) : ''}</span>
            </li>`).join('') + '</ul>'
        : '<p class="muted">No bookings or reminders coming up. Add them in Calendar.</p>';
    },
  });
})();
