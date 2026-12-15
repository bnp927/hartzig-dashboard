// =====================================================================
//  SECTION TEMPLATE  (copy this file to start a new section)
//
//  1. Copy this file, for example to  sections/contacts.js
//  2. Change the id below to match the file name: 'contacts'
//  3. Add 'contacts' to the list in  js/sections-list.js
//  4. Refresh Safari. Your section appears in the menu.
//
//  This file is NOT in the list, so it never shows in the app.
// =====================================================================

Heartzig.addSection({
  id: 'example',            // must match the file name (without .js)
  title: 'Example',         // the name in the menu
  icon: 'star',             // home, tasks, money, calendar, contacts, video, music, star

  // What this section's saved data starts as, the first time.
  defaultData: () => ({ items: [] }),

  // Draws the page. "view" is the empty page area.
  // ctx.data   = this section's saved data (change it, then call ctx.refresh())
  // ctx.util   = helpers: esc (safe text), uid (new id), money, parseMoney, today, fmtDate, whenText
  // ctx.refresh() = save and redraw
  render(view, ctx) {
    const { esc, uid } = ctx.util;
    const items = ctx.data.items;

    view.innerHTML = `
      <div class="card">
        <form class="inline-form" data-form="add">
          <input name="name" class="grow" placeholder="Add something" required>
          <button class="btn primary" type="submit">Add</button>
        </form>
        <ul class="mini-list">
          ${items.map(i => `<li><span>${esc(i.name)}</span>
            <button class="icon-btn danger" data-action="delete" data-id="${esc(i.id)}">Delete</button></li>`).join('')}
        </ul>
      </div>`;

    view.onsubmit = e => {
      e.preventDefault();
      const name = new FormData(e.target).get('name').trim();
      if (name) { items.push({ id: uid(), name }); ctx.refresh(); }
    };

    view.onclick = e => {
      const btn = e.target.closest('[data-action="delete"]');
      if (!btn) return;
      const i = items.findIndex(x => x.id === btn.dataset.id);
      if (i > -1) { items.splice(i, 1); ctx.refresh(); }
    };
  },

  // OPTIONAL: number tiles on the Home page.
  homeCards(ctx) {
    return [{ label: 'Examples', value: String(ctx.data.items.length), detail: 'saved so far' }];
  },

  // OPTIONAL: a box on the Home page.
  // homePanel(el, ctx) { el.innerHTML = '<p>Hello from Example</p>'; },
});
