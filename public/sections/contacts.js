// =====================================================================
//  CONTACTS  (people who book the band, and their numbers)
//
//  Saved data looks like:
//    { contacts: [ { id, name, phone, created } ],
//      removed:  [ "lowercased name", ... ] }
//
//  Every event's client is saved here by itself (from the Events page),
//  and stays here after the event is over. You can also add, edit or
//  delete people by hand.
//
//  "removed" remembers clients you deleted here on purpose, so the
//  automatic copy from Events doesn't bring them back. Saving that
//  client on an event again brings them back.
//
//  Contacts holds clients' phone numbers, so new people don't get this
//  page unless the admin ticks it for them.
// =====================================================================

(function () {
  let editingId = null;
  let search = '';

  const key = name => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const digits = phone => String(phone || '').replace(/\D/g, '');

  function data(ctx) {
    if (!Array.isArray(ctx.data.contacts)) ctx.data.contacts = [];
    if (!Array.isArray(ctx.data.removed)) ctx.data.removed = [];
    return ctx.data;
  }

  // Add or update one person. Returns true if something changed.
  //   fromEvent: the person came from an event the user just saved.
  //   fromSync:  the person came from the automatic copy of old events.
  function remember(ctx, name, phone, opts) {
    opts = opts || {};
    name = String(name || '').trim();
    phone = String(phone || '').trim();
    if (!name) return false;
    const d = data(ctx);
    const k = key(name);
    if (d.removed.includes(k)) {
      if (!opts.fromEvent) return false;
      d.removed = d.removed.filter(x => x !== k);
    }
    const byName = d.contacts.find(c => key(c.name) === k);
    const byPhone = digits(phone) ? d.contacts.find(c => digits(c.phone) === digits(phone)) : null;
    const found = byName || byPhone;
    if (!found) {
      d.contacts.push({ id: ctx.util.uid(), name, phone, created: Date.now() });
      return true;
    }
    // Only a newer number from an event the user just saved replaces the old one.
    if (phone && digits(found.phone) !== digits(phone) && (opts.fromEvent || !found.phone)) {
      found.phone = phone;
      return true;
    }
    return false;
  }

  // Copy in any event client who isn't here yet (for example, a gig an
  // editor added who can't change Contacts). Newest events first, so the
  // newest number wins when the same client booked twice.
  function syncFromEvents(ctx) {
    if (!ctx.canEdit) return false;
    const evDef = ctx.allSections().find(s => s.id === 'events');
    if (!evDef) return false;
    const events = (ctx.contextFor(evDef).data.events || []).slice()
      .sort((a, b) => (b.created || 0) - (a.created || 0));
    let changed = false;
    events.forEach(ev => { if (remember(ctx, ev.client, ev.phone, { fromSync: true })) changed = true; });
    return changed;
  }

  function eventsOf(ctx) {
    const evDef = ctx.allSections().find(s => s.id === 'events');
    return evDef ? (ctx.contextFor(evDef).data.events || []) : null;
  }

  function gigsFor(c, events) {
    if (!events) return [];
    return events.filter(ev => key(ev.client) === key(c.name) || (digits(c.phone) && digits(ev.phone) === digits(c.phone)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }

  const telHref = phone => 'tel:' + String(phone).replace(/[^0-9+]/g, '');

  function row(c, ctx, events) {
    const { esc, fmtDate } = ctx.util;
    if (editingId === c.id) {
      return `
        <li class="money-row editing">
          <form class="inline-form" data-form="edit" data-id="${esc(c.id)}">
            <input name="name" class="grow" value="${esc(c.name)}" required aria-label="Name">
            <input name="phone" type="tel" value="${esc(c.phone || '')}" placeholder="Phone" aria-label="Phone">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    const gigs = gigsFor(c, events);
    return `
      <li class="money-row contact-row">
        <span class="contact-icon">${esc((c.name.trim()[0] || '?').toUpperCase())}</span>
        <div class="money-main">
          <div class="money-name">${esc(c.name)}</div>
          <div class="tl-meta">
            ${c.phone ? `<a class="link strong" href="${esc(telHref(c.phone))}">${esc(c.phone)}</a>` : '<span class="muted">No number yet</span>'}
            ${gigs.length ? `<span>${gigs.length === 1 ? '1 gig' : gigs.length + ' gigs'}: ${gigs.slice(0, 2).map(g => esc(g.title) + ' (' + esc(fmtDate(g.date, { month: 'short', day: 'numeric', year: 'numeric' })) + ')').join(', ')}${gigs.length > 2 ? '…' : ''}</span>` : ''}
          </div>
        </div>
        ${ctx.canEdit ? `
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-id="${esc(c.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-id="${esc(c.id)}">Delete</button>
        </div>` : ''}
      </li>`;
  }

  Heartzig.addSection({
    id: 'contacts',
    title: 'Contacts',
    pageTitle: 'Contacts',
    icon: 'contacts',
    private: true,     // clients' numbers: new people don't get it unless you tick it
    defaultData: () => ({ contacts: [], removed: [] }),

    // Used by the Events page.
    remember,

    onStart(ctx) {
      if (syncFromEvents(ctx)) ctx.save();
    },

    render(view, ctx) {
      const { esc, uid } = ctx.util;
      const d = data(ctx);
      if (syncFromEvents(ctx)) ctx.save();
      const events = eventsOf(ctx);
      const q = search.trim().toLowerCase();
      const qDigits = digits(q);
      const sorted = d.contacts.slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
      const shown = sorted.filter(c => !q || c.name.toLowerCase().includes(q) || (qDigits && digits(c.phone).includes(qDigits)));

      view.innerHTML = `
        ${ctx.canEdit ? `
        <div class="card quick-add">
          <h3>Add a contact</h3>
          <form class="inline-form gap-top-sm" data-form="add">
            <input name="name" class="grow" placeholder="Name" autocomplete="off" aria-label="Name" required>
            <input name="phone" type="tel" placeholder="Phone" autocomplete="off" aria-label="Phone">
            <button class="btn primary" type="submit">Add</button>
          </form>
          <p class="muted small-text">When you save an event with a client, they're added here by themselves, and they stay after the event.</p>
        </div>` : ''}
        <div class="card">
          <div class="panel-head">
            <h3>People who book us <span class="muted">(${d.contacts.length})</span></h3>
            ${d.contacts.length > 5 ? `<span data-own><input type="search" class="doc-search" data-search placeholder="Search name or number" value="${esc(search)}" aria-label="Search contacts"></span>` : ''}
          </div>
          ${shown.length
            ? '<ul class="money-list">' + shown.map(c => row(c, ctx, events)).join('') + '</ul>'
            : `<div class="empty"><p><strong>${d.contacts.length ? 'No one matches.' : 'No contacts yet.'}</strong></p>${d.contacts.length ? '' : '<p class="muted">Add a client to an event, or add someone in the box above.</p>'}</div>`}
        </div>`;

      const searchBox = view.querySelector('[data-search]');
      if (searchBox) {
        searchBox.oninput = () => {
          search = searchBox.value;
          const pos = searchBox.selectionStart;
          ctx.refresh();
          const again = view.querySelector('[data-search]');
          if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* fine */ } }
        };
      }

      view.onsubmit = e => {
        e.preventDefault();
        if (!ctx.canEdit) return;
        const form = e.target;
        const f = new FormData(form);
        const name = String(f.get('name') || '').trim();
        const phone = String(f.get('phone') || '').trim();
        if (!name) return;
        if (form.dataset.form === 'add') {
          d.removed = d.removed.filter(x => x !== key(name));
          const same = d.contacts.find(c => key(c.name) === key(name));
          if (same) { if (phone) same.phone = phone; }
          else d.contacts.push({ id: uid(), name, phone, created: Date.now() });
          ctx.refresh();
          const input = view.querySelector('[data-form="add"] [name="name"]');
          if (input) input.focus();
        } else {
          const c = d.contacts.find(x => x.id === form.dataset.id);
          if (c) { c.name = name; c.phone = phone; }
          editingId = null;
          ctx.refresh();
        }
      };

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'edit') { editingId = id; return ctx.refresh(); }
        if (action === 'cancel') { editingId = null; return ctx.refresh(); }
        if (action === 'delete') {
          const c = d.contacts.find(x => x.id === id);
          if (c && confirm('Delete ' + c.name + ' from Contacts?')) {
            d.contacts.splice(d.contacts.indexOf(c), 1);
            if (!d.removed.includes(key(c.name))) d.removed.push(key(c.name));
            ctx.refresh();
          }
        }
      };
    },
  });
})();
