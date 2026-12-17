// =====================================================================
//  GIG PAYMENTS AND PRICES  (shown on the Money page)
//
//  This used to be its own Billing tab. Now it has no tab: the Money
//  page shows it under "Gig payments" and "Price list". It still has its
//  own Admin checkbox ("Gig payments and prices"), so only the people
//  you tick can see what clients owe.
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

  // Totals for the summary at the top of the Money page.
  function totals(ctx) {
    const d = data(ctx);
    const events = eventsFor(ctx);
    if (events === null) return null;
    const now = ctx.util.today();
    const priced = events.filter(ev => ev.cents != null);
    const sum = list => list.reduce((t, ev) => t + (ev.cents || 0), 0);
    const owed = priced.filter(ev => ev.date < now && !isPaid(d, ev.id));
    const upcoming = priced.filter(ev => ev.date >= now && !isPaid(d, ev.id));
    const paid = priced.filter(ev => isPaid(d, ev.id));
    return {
      owed, upcoming, paid, noPrice: events.filter(ev => ev.cents == null), all: events,
      owedCents: sum(owed), upcomingCents: sum(upcoming), paidCents: sum(paid),
    };
  }

  // "Gig payments": what each event charges, and whether it's paid.
  function renderGigs(el, ctx) {
    const { esc, money } = ctx.util;
    const d = data(ctx);
    const t = totals(ctx);
    if (t === null) {
      el.innerHTML = `<div class="card"><p class="muted">Each gig's charge comes from its price on the Events page. To see them here, the admin needs to tick Events for you too.</p></div>`;
      return;
    }
    const lists = {
      owed: t.owed.slice().sort((a, b) => a.date.localeCompare(b.date)),
      upcoming: t.upcoming.slice().sort((a, b) => a.date.localeCompare(b.date)),
      paid: t.paid.slice().sort((a, b) => b.date.localeCompare(a.date)),
      all: t.all.slice().sort((a, b) => b.date.localeCompare(a.date)),
    };
    const shown = lists[showing] || [];
    const empty = {
      owed: 'Nobody owes you anything right now.',
      upcoming: 'No priced gigs coming up.',
      paid: 'Nothing marked paid yet.',
      all: 'No events yet. Add them on the Events page.',
    };
    el.innerHTML = `
      <div class="card">
        <div class="panel-head">
          <div>
            <h3>What clients owe for gigs</h3>
            <p class="muted small-text">The price you type on an event is its charge. Mark it paid here when the money comes in.</p>
          </div>
          <div class="segmented" role="group" aria-label="Which charges">
            ${[['owed', 'Owed'], ['upcoming', 'Coming up'], ['paid', 'Paid'], ['all', 'All']].map(([k, label]) =>
              `<button type="button" class="${showing === k ? 'on' : ''}" data-action="filter" data-value="${k}">${label}</button>`).join('')}
          </div>
        </div>
        ${shown.length
          ? '<ul class="money-list">' + shown.map(ev => chargeRow(ev, d, ctx)).join('') + '</ul>'
          : `<p class="muted">${esc(empty[showing])}</p>`}
        ${showing === 'paid' && t.paid.length ? `<p class="muted small-text">Paid so far: <strong>${esc(money(t.paidCents))}</strong></p>` : ''}
        ${t.noPrice.length && showing !== 'all'
          ? `<p class="muted small-text">${t.noPrice.length} event${t.noPrice.length === 1 ? ' has' : 's have'} no price yet. Add it on the <a class="link" href="#/events">Events page</a>.</p>`
          : ''}
      </div>`;

    el.onclick = e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, id, value } = btn.dataset;
      if (action === 'filter') { showing = value; return ctx.refresh(); }
      if (action === 'paid' && ctx.canEdit) {
        const ev = t.all.find(x => x.id === id);
        if (!ev) return;
        let p = d.payments.find(x => x.id === id);
        if (!p) { p = { id, paid: false }; d.payments.push(p); }
        p.paid = !p.paid;
        p.paidOn = p.paid ? ctx.util.today() : null;
        // Keep a copy of the event's name, date and price with the payment,
        // so the Activity log can say which event was marked paid.
        Object.assign(p, { title: ev.title, date: ev.date, cents: ev.cents });
        ctx.refresh();
      }
    };
  }

  // "Price list": what you charge for each kind of job.
  function renderPrices(el, ctx) {
    const { uid } = ctx.util;
    const d = data(ctx);
    el.innerHTML = `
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
      const box = el.querySelector('[data-error]');
      if (box) { box.textContent = text; box.hidden = !text; }
    };

    el.onsubmit = e => {
      e.preventDefault();
      if (!ctx.canEdit) return;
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

    el.onclick = e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'edit') { editingId = id; return ctx.refresh(); }
      if (action === 'cancel') { editingId = null; return ctx.refresh(); }
      if (action === 'delete') {
        const p = d.prices.find(x => x.id === id);
        if (p && confirm('Delete the price “' + p.name + '”?')) { d.prices.splice(d.prices.indexOf(p), 1); ctx.refresh(); }
      }
    };
  }

  Heartzig.addSection({
    id: 'billing',
    title: 'Gig payments',
    adminTitle: 'Gig payments and prices (on Money)',
    icon: 'receipt',
    hidden: true,        // no tab of its own
    noPage: true,        // #/billing opens the Money page
    partOf: 'money',
    private: true,       // new people don't get it unless you tick it
    defaultData: () => ({ prices: [], payments: [] }),

    // Used by the Money page.
    totals, renderGigs, renderPrices,

    render(view) {
      // Never shown by itself: the Money page draws it.
      view.innerHTML = '<div class="card"><p class="muted">Gig payments are on the <a class="link" href="#/money">Money page</a>.</p></div>';
    },

    // A Home widget: what's owed for gigs.
    homeWidgets(ctx) {
      const { esc, money } = ctx.util;
      const t = totals(ctx);
      if (t === null) return [];
      return [{
        id: 'gig-payments', title: 'Gig payments', icon: 'receipt', size: 1, order: 60, link: 'money',
        html: `
          <div class="w-big ${t.owed.length ? 'danger' : ''}">${esc(money(t.owedCents))}</div>
          <div class="muted small-text">${t.owed.length ? 'still owed for ' + t.owed.length + ' gig' + (t.owed.length === 1 ? '' : 's') : 'nothing owed right now'}</div>
          <div class="w-split">
            <span><span class="muted small-text">Coming up</span><strong>${esc(money(t.upcomingCents))}</strong></span>
            <span><span class="muted small-text">Paid</span><strong class="pos">${esc(money(t.paidCents))}</strong></span>
          </div>`,
      }];
    },
  });
})();
