// =====================================================================
//  BILLING  (your prices, and what each event owes)
//
//  Saved data looks like:
//    {
//      prices:   [ { id, name, cents, notes, created } ],
//      payments: [ { id, title, date, cents, paid, paidOn } ]
//    }
//  prices is your price list (what you charge for each kind of job).
//  payments has one row per event that's been marked paid or unpaid.
//  Its id is the event's id, so each event's charge is the price
//  typed on the Events page, and the row here just says if it's paid.
// =====================================================================

(function () {
  let editingId = null;
  let showing = 'owed';      // 'owed', 'upcoming', 'paid' or 'all'

  function data(ctx) {
    if (!Array.isArray(ctx.data.prices)) ctx.data.prices = [];
    if (!Array.isArray(ctx.data.payments)) ctx.data.payments = [];
    return ctx.data;
  }

  // The events this person can see (from the Events page).
  function eventsFor(ctx) {
    const def = ctx.allSections().find(s => s.id === 'events');
    if (!def) return null;
    const ev = ctx.contextFor(def).data.events;
    return Array.isArray(ev) ? ev : [];
  }

  function isPaid(d, id) {
    const p = d.payments.find(x => x.id === id);
    return !!(p && p.paid);
  }

  function priceRow(p, ctx) {
    const { esc, money } = ctx.util;
    if (editingId === p.id) {
      return `
        <li class="money-row editing">
          <form class="inline-form" data-form="edit-price" data-id="${esc(p.id)}">
            <input name="name" class="grow" value="${esc(p.name)}" required aria-label="What it's for">
            <input name="price" class="amount" inputmode="decimal" value="${esc(p.cents != null ? (p.cents / 100).toFixed(2) : '')}" aria-label="Price">
            <input name="notes" class="grow" placeholder="Notes" value="${esc(p.notes || '')}" aria-label="Notes">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    return `
      <li class="money-row">
        <div class="money-main">
          <div class="money-name">${esc(p.name)}</div>
          ${p.notes ? `<div class="muted small-text">${esc(p.notes)}</div>` : ''}
        </div>
        <span class="money-amount">${p.cents != null ? esc(money(p.cents)) : '<span class="muted">No price yet</span>'}</span>
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-id="${esc(p.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-id="${esc(p.id)}">Delete</button>
        </div>
      </li>`;
  }

  function chargeRow(ev, d, ctx) {
    const { esc, money, fmtDate } = ctx.util;
    const paid = isPaid(d, ev.id);
    const past = ev.date < ctx.util.today();
    const state = paid ? 'Paid' : past ? 'Owed' : 'Not yet';
    return `
      <li class="money-row">
        <div class="money-main">
          <div class="money-name">${esc(ev.title)}</div>
          <div class="tl-meta">
            <span>${esc(fmtDate(ev.date))}</span>
            ${ev.client ? `<span>Client: ${esc(ev.client)}</span>` : ''}
          </div>
        </div>
        <span class="money-amount">${ev.cents != null ? esc(money(ev.cents)) : '<span class="muted">No price</span>'}</span>
        <span class="badge ${paid ? 'ok' : past ? 'bad' : ''}">${state}</span>
        ${ctx.canEdit && ev.cents != null
          ? `<button class="btn ghost small-btn" data-action="paid" data-id="${esc(ev.id)}">${paid ? 'Mark unpaid' : 'Mark paid'}</button>`
          : ''}
      </li>`;
  }

  Heartzig.addSection({
    id: 'billing',
    title: 'Billing',
    icon: 'receipt',
    defaultData: () => ({ prices: [], payments: [] }),

    render(view, ctx) {
      const { esc, uid, money, today } = ctx.util;
      const d = data(ctx);
      const events = eventsFor(ctx);
      const now = today();

      let charges = '';
      if (events === null) {
        charges = `<p class="muted">Each event's charge comes from its price on the Events page. To see them here, the admin needs to tick Events for you too.</p>`;
      } else {
        const priced = events.filter(ev => ev.cents != null);
        const sum = list => list.reduce((t, ev) => t + (ev.cents || 0), 0);
        const owed = priced.filter(ev => ev.date < now && !isPaid(d, ev.id));
        const upcoming = priced.filter(ev => ev.date >= now && !isPaid(d, ev.id));
        const paid = priced.filter(ev => isPaid(d, ev.id));
        const noPrice = events.filter(ev => ev.cents == null);
        const lists = {
          owed: owed.sort((a, b) => a.date.localeCompare(b.date)),
          upcoming: upcoming.sort((a, b) => a.date.localeCompare(b.date)),
          paid: paid.sort((a, b) => b.date.localeCompare(a.date)),
          all: events.slice().sort((a, b) => b.date.localeCompare(a.date)),
        };
        const shown = lists[showing] || [];
        const empty = {
          owed: 'Nobody owes you anything right now.',
          upcoming: 'No priced events coming up.',
          paid: 'Nothing marked paid yet.',
          all: 'No events yet. Add them on the Events page.',
        };
        charges = `
          <div class="stat-grid three">
            <div class="card stat${owed.length ? ' highlight' : ''}" data-tone="${owed.length ? 'danger' : ''}">
              <span class="stat-label">Still owed</span>
              <span class="stat-value">${esc(money(sum(owed)))}</span>
              <span class="stat-detail">${owed.length} event${owed.length === 1 ? '' : 's'} played and not paid</span>
            </div>
            <div class="card stat">
              <span class="stat-label">Coming up</span>
              <span class="stat-value">${esc(money(sum(upcoming)))}</span>
              <span class="stat-detail">${upcoming.length} booked event${upcoming.length === 1 ? '' : 's'}</span>
            </div>
            <div class="card stat">
              <span class="stat-label">Paid</span>
              <span class="stat-value">${esc(money(sum(paid)))}</span>
              <span class="stat-detail">${paid.length} event${paid.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div class="card">
            <div class="panel-head">
              <h3>Event charges</h3>
              <div class="segmented" role="group" aria-label="Which charges">
                ${[['owed', 'Owed'], ['upcoming', 'Coming up'], ['paid', 'Paid'], ['all', 'All']].map(([k, label]) =>
                  `<button type="button" class="${showing === k ? 'on' : ''}" data-action="filter" data-value="${k}">${label}</button>`).join('')}
              </div>
            </div>
            ${shown.length
              ? '<ul class="money-list">' + shown.map(ev => chargeRow(ev, d, ctx)).join('') + '</ul>'
              : `<p class="muted">${esc(empty[showing])}</p>`}
            ${noPrice.length && showing !== 'all'
              ? `<p class="muted small-text">${noPrice.length} event${noPrice.length === 1 ? ' has' : 's have'} no price yet. Add it on the <a class="link" href="#/events">Events page</a>.</p>`
              : ''}
          </div>`;
      }

      view.innerHTML = `
        ${charges}
        <div class="card">
          <h3>Price list</h3>
          <p class="muted small-text">What you charge for each kind of job. Fill this in once your prices are set.</p>
          ${d.prices.length
            ? '<ul class="money-list">' + d.prices.map(p => priceRow(p, ctx)).join('') + '</ul>'
            : '<p class="muted">No prices yet.</p>'}
          ${ctx.canEdit ? `
            <form class="inline-form gap-top" data-form="add-price">
              <input name="name" class="grow" placeholder="What it's for, e.g. Wedding, full band" autocomplete="off" aria-label="What it's for" required>
              <input name="price" class="amount" inputmode="decimal" placeholder="Price $" autocomplete="off" aria-label="Price">
              <input name="notes" class="grow" placeholder="Notes (optional)" autocomplete="off" aria-label="Notes">
              <button class="btn primary" type="submit">Add price</button>
            </form>
            <p class="form-error" data-error hidden></p>` : ''}
        </div>`;

      const showError = text => {
        const el = view.querySelector('[data-error]');
        if (el) { el.textContent = text; el.hidden = !text; }
      };

      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const f = new FormData(form);
        const name = String(f.get('name') || '').trim();
        const priceText = String(f.get('price') || '').trim();
        const cents = priceText ? ctx.util.parseMoney(priceText) : null;
        if (!name) return;
        if (priceText && cents === null) return showError('The price should be a number, like 1200 or 1200.00.');
        const notes = String(f.get('notes') || '').trim();
        if (form.dataset.form === 'add-price') {
          d.prices.push({ id: uid(), name, cents, notes, created: Date.now() });
        } else {
          const p = d.prices.find(x => x.id === form.dataset.id);
          if (p) Object.assign(p, { name, cents, notes });
          editingId = null;
        }
        ctx.refresh();
      };

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id, value } = btn.dataset;
        if (action === 'filter') { showing = value; return ctx.refresh(); }
        if (action === 'edit') { editingId = id; return ctx.refresh(); }
        if (action === 'cancel') { editingId = null; return ctx.refresh(); }
        if (action === 'delete') {
          const p = d.prices.find(x => x.id === id);
          if (p && confirm('Delete the price “' + p.name + '”?')) { d.prices.splice(d.prices.indexOf(p), 1); ctx.refresh(); }
          return;
        }
        if (action === 'paid') {
          const ev = (events || []).find(x => x.id === id);
          if (!ev) return;
          let p = d.payments.find(x => x.id === id);
          if (!p) { p = { id, paid: false }; d.payments.push(p); }
          p.paid = !p.paid;
          p.paidOn = p.paid ? now : null;
          // Keep a copy of the event's name, date and price with the payment,
          // so the Activity log can say which event was marked paid.
          Object.assign(p, { title: ev.title, date: ev.date, cents: ev.cents });
          ctx.refresh();
        }
      };
    },
  });
})();
