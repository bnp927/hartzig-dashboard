// =====================================================================
//  EVENTS  (every gig the band plays)
//
//  Saved data looks like:
//    { events: [ { id, title, client, phone, date, time, place, cents,
//                  status, notes, created } ] }
//  date is like "2027-01-15", time like "19:30" (or empty).
//  cents is the price in cents ($1,200 is saved as 120000), or null.
//  status is "Pencilled in" or "Confirmed".
//
//  Events show on the Calendar by themselves, and Billing uses each
//  event's price as its charge. When an event is saved, its client
//  (name and phone) is also saved on the Contacts page, and stays
//  there after the event.
// =====================================================================

(function () {
  const STATUSES = ['Pencilled in', 'Confirmed'];
  let showing = 'upcoming';  // or 'past'
  let editingId = null;
  const draft = { status: 'Pencilled in' };

  function list(ctx) {
    if (!Array.isArray(ctx.data.events)) ctx.data.events = [];
    return ctx.data.events;
  }

  function byDate(items) {
    return items.slice().sort((a, b) =>
      (a.date || '').localeCompare(b.date || '') || (a.time || '99').localeCompare(b.time || '99'));
  }

  // Read the boxes of the add or edit form.
  function readForm(form, util) {
    const f = new FormData(form);
    const priceText = String(f.get('price') || '').trim();
    return {
      title: String(f.get('title') || '').trim(),
      client: String(f.get('client') || '').trim(),
      phone: String(f.get('phone') || '').trim(),
      date: String(f.get('date') || ''),
      time: String(f.get('time') || ''),
      place: String(f.get('place') || '').trim(),
      notes: String(f.get('notes') || '').trim(),
      cents: priceText ? util.parseMoney(priceText) : null,
      priceBad: !!priceText && util.parseMoney(priceText) === null,
    };
  }

  // Save the event's client on the Contacts page, if this person may
  // change Contacts. (If not, the Contacts page picks them up the next
  // time someone who may change it opens the dashboard.)
  function rememberClient(ctx, name, phone) {
    const def = ctx.allSections().find(s => s.id === 'contacts');
    if (!def || !def.remember || !name) return;
    const cctx = ctx.contextFor(def);
    if (cctx.canEdit) def.remember(cctx, name, phone, { fromEvent: true });
  }

  function priceValue(cents) {
    return cents != null ? (cents / 100).toFixed(2) : '';
  }

  function addBox(ctx, date) {
    const { esc } = ctx.util;
    return `
      <div class="card quick-add">
        <h3>Add an event</h3>
        <form class="event-form" data-form="add">
          <label class="f-title">Event<input name="title" placeholder="e.g. Wedding at the hall" autocomplete="off" required></label>
          <label class="f-date">Date<input name="date" type="date" value="${esc(date)}" required></label>
          <label class="f-time">Time<input name="time" type="time"></label>
          <label class="f-place">Place<input name="place" placeholder="Hall or address" autocomplete="off"></label>
          <label class="f-client">Client<input name="client" placeholder="Who booked you" autocomplete="off"></label>
          <label class="f-phone">Phone<input name="phone" type="tel" placeholder="Their number" autocomplete="off"></label>
          <label class="f-price">Price<input name="price" class="amount" inputmode="decimal" placeholder="$0.00" autocomplete="off"></label>
          <label class="f-notes">Notes<input name="notes" placeholder="Anything to remember" autocomplete="off"></label>
          <div class="quick-row f-full">
            <span class="quick-label">Status</span>
            ${STATUSES.map(s => `<button type="button" class="pill${draft.status === s ? ' on' : ''}" data-action="status" data-value="${esc(s)}">${esc(s)}</button>`).join('')}
            <button class="btn primary push-right" type="submit">Add event</button>
          </div>
        </form>
        <p class="form-error" data-error hidden></p>
      </div>`;
  }

  function editForm(ev, ctx) {
    const { esc } = ctx.util;
    return `
      <li class="money-row editing">
        <form class="event-form" data-form="edit" data-id="${esc(ev.id)}">
          <label class="f-title">Event<input name="title" value="${esc(ev.title)}" required></label>
          <label class="f-date">Date<input name="date" type="date" value="${esc(ev.date || '')}" required></label>
          <label class="f-time">Time<input name="time" type="time" value="${esc(ev.time || '')}"></label>
          <label class="f-place">Place<input name="place" value="${esc(ev.place || '')}"></label>
          <label class="f-client">Client<input name="client" value="${esc(ev.client || '')}"></label>
          <label class="f-phone">Phone<input name="phone" type="tel" value="${esc(ev.phone || '')}"></label>
          <label class="f-price">Price<input name="price" class="amount" inputmode="decimal" value="${esc(priceValue(ev.cents))}"></label>
          <label class="f-status">Status<select name="status">${STATUSES.map(s => `<option${ev.status === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
          <label class="f-notes">Notes<input name="notes" value="${esc(ev.notes || '')}"></label>
          <div class="quick-row f-full">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </div>
        </form>
      </li>`;
  }

  function row(ev, ctx) {
    if (editingId === ev.id) return editForm(ev, ctx);
    const { esc, whenText, fmtDate, money, time } = ctx.util;
    const d = ctx.util.parseDate(ev.date);
    const confirmed = ev.status === 'Confirmed';
    return `
      <li class="money-row event-row">
        <div class="event-date">
          <span>${esc(d ? d.toLocaleDateString('en-US', { month: 'short' }) : '')}</span>
          <strong>${d ? d.getDate() : ''}</strong>
          <span>${esc(d ? d.toLocaleDateString('en-US', { weekday: 'short' }) : '')}</span>
        </div>
        <div class="money-main">
          <div class="money-name">${esc(ev.title)}</div>
          <div class="tl-meta">
            <span title="${esc(fmtDate(ev.date))}">${esc(whenText(ev.date))}${ev.time ? ' · ' + esc(time(ev.time)) : ''}</span>
            <span class="chip${confirmed ? '' : ' outline'}">${esc(ev.status || 'Pencilled in')}</span>
            ${ev.place ? `<span>${esc(ev.place)}</span>` : ''}
            ${ev.client ? `<span>Client: ${esc(ev.client)}</span>` : ''}
            ${ev.phone ? `<a class="link" href="tel:${esc(ev.phone.replace(/[^0-9+]/g, ''))}">${esc(ev.phone)}</a>` : ''}
            ${ev.cents != null ? `<span class="strong">${esc(money(ev.cents))}</span>` : ''}
          </div>
          ${ev.notes ? `<div class="muted small-text">${esc(ev.notes)}</div>` : ''}
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-id="${esc(ev.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-id="${esc(ev.id)}">Delete</button>
        </div>
      </li>`;
  }

  Heartzig.addSection({
    id: 'events',
    title: 'Events',
    icon: 'music',
    defaultData: () => ({ events: [] }),

    render(view, ctx) {
      const { esc, uid, today } = ctx.util;
      const events = list(ctx);
      const now = today();

      // The Calendar's "Add an event on this day" button sends a date here.
      const date = Heartzig.takePrefill('eventDate') || now;

      const upcoming = byDate(events).filter(ev => ev.date >= now);
      const past = byDate(events).filter(ev => ev.date < now).reverse();
      const shown = showing === 'past' ? past : upcoming;

      view.innerHTML = `
        ${ctx.canEdit ? addBox(ctx, date) : ''}
        <div class="card">
          <div class="panel-head">
            <div class="segmented" role="group" aria-label="Which events">
              <button type="button" class="${showing === 'upcoming' ? 'on' : ''}" data-action="filter" data-value="upcoming">Coming up (${upcoming.length})</button>
              <button type="button" class="${showing === 'past' ? 'on' : ''}" data-action="filter" data-value="past">Past (${past.length})</button>
            </div>
            <a class="link" href="#/calendar">See them on the calendar</a>
          </div>
          ${shown.length
            ? '<ul class="money-list">' + shown.map(ev => row(ev, ctx)).join('') + '</ul>'
            : `<div class="empty"><p><strong>${showing === 'past' ? 'No past events yet.' : 'No events coming up.'}</strong></p>
               <p class="muted">${showing === 'past' ? 'Events move here the day after they happen.' : 'Add a gig in the box above.'}</p></div>`}
        </div>`;

      if (date !== now) {
        const t = view.querySelector('[data-form="add"] [name="title"]');
        if (t) t.focus();
      }

      const showError = text => {
        const el = view.querySelector('[data-error]');
        if (el) { el.textContent = text; el.hidden = !text; }
      };

      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const vals = readForm(form, ctx.util);
        if (!vals.title || !vals.date) return;
        if (vals.priceBad) return showError('The price should be a number, like 1200 or 1200.00.');
        delete vals.priceBad;
        rememberClient(ctx, vals.client, vals.phone);
        if (form.dataset.form === 'add') {
          events.push(Object.assign({ id: uid(), status: draft.status, created: Date.now() }, vals));
          showing = vals.date >= now ? 'upcoming' : 'past';
          draft.status = STATUSES[0];
          ctx.refresh();
          const t = view.querySelector('[data-form="add"] [name="title"]');
          if (t) t.focus();
        } else {
          const ev = events.find(x => x.id === form.dataset.id);
          if (ev) Object.assign(ev, vals, { status: String(new FormData(form).get('status') || ev.status) });
          editingId = null;
          ctx.refresh();
        }
      };

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id, value } = btn.dataset;
        if (action === 'filter') { showing = value; editingId = null; return ctx.refresh(); }
        if (action === 'status') {
          // Keep what's typed while the status pill changes.
          draft.status = value;
          view.querySelectorAll('[data-action="status"]').forEach(b => b.classList.toggle('on', b.dataset.value === value));
          return;
        }
        if (action === 'edit') { editingId = id; return ctx.refresh(); }
        if (action === 'cancel') { editingId = null; return ctx.refresh(); }
        if (action === 'delete') {
          const ev = events.find(x => x.id === id);
          if (ev && confirm('Delete the event “' + ev.title + '”?')) { events.splice(events.indexOf(ev), 1); ctx.refresh(); }
        }
      };
    },

    // The "Next gig" box on Home.
    homeWidgets(ctx) {
      const { esc, fmtDate, money, time } = ctx.util;
      const now = ctx.util.today();
      const gigs = byDate(list(ctx)).filter(ev => ev.date >= now);
      const g = gigs[0];
      let html;
      if (g) {
        const d = ctx.util.parseDate(g.date);
        const days = ctx.util.daysUntil(g.date);
        html = `
          <div class="gig">
            <div class="gig-date"><span>${esc(d.toLocaleDateString('en-US', { month: 'short' }))}</span><strong>${d.getDate()}</strong><span>${esc(d.toLocaleDateString('en-US', { weekday: 'short' }))}</span></div>
            <div class="gig-info">
              <div class="gig-title">${esc(g.title)}</div>
              <div class="gig-meta">
                <span>${esc(days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'In ' + days + ' days')}${g.time ? ' · ' + esc(time(g.time)) : ''}</span>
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
        html = '<div class="w-empty"><p class="muted">No gigs booked yet.</p><a class="btn ghost small" href="#/events">Add an event</a></div>';
      }
      return [{ id: 'next-gig', title: 'Next gig', icon: 'music', size: 2, order: 10, link: 'events', accent: true, html }];
    },
  });
})();
