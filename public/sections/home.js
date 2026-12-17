// =====================================================================
//  HOME  (the widget dashboard you land on)
//
//  Home doesn't keep its own data. It asks every other section for
//  widgets and shows them in a grid:
//    - homeWidgets(ctx): returns a list of widgets, each like
//        { id, title, icon, size (1 or 2 columns), order, link, html }
//      Lower "order" shows first.
//    - homeAction(action, id, ctx): runs when a checkbox inside one of
//      that section's widgets is ticked (data-home="toggle").
//  Older sections that only have homePanel(el, ctx) still show up as a
//  widget. So when you add a new section, its widgets can go on Home.
//
//  "Edit widgets" lets each person pick which widgets show and drag
//  them into their own order. That choice is saved online with their
//  profile (profiles.home_layout), so it's the same on the Mac and the
//  website, and it only changes their own Home, nobody else's.
//  Until someone edits, they get the first 5 widgets (MAX_WIDGETS).
// =====================================================================

(function () {
  const MAX_WIDGETS = 5;

  let editing = false;
  let draftOrder = [];       // every widget key, in the order being arranged
  let draftShown = new Set(); // keys ticked to show
  let editMessage = '';
  let savingLayout = false;

  const keyOf = w => w.section + ':' + w.id;

  // Every widget this person could show, sorted by the sections' own order.
  function allWidgets(ctx) {
    const others = ctx.allSections().filter(s => s.id !== 'home');
    const widgets = [];
    others.forEach(s => {
      const sctx = ctx.contextFor(s);
      try {
        if (typeof s.homeWidgets === 'function') {
          (s.homeWidgets(sctx) || []).forEach(w => widgets.push(Object.assign({ section: s.id, link: s.id, icon: s.icon, size: 1, order: 100 }, w)));
        } else if (typeof s.homePanel === 'function') {
          widgets.push({ section: s.id, id: 'panel-' + s.id, title: s.title, icon: s.icon, size: 2, order: 200, link: s.id, panel: s });
        }
      } catch (e) { console.error(e); }
    });
    widgets.sort((a, b) => a.order - b.order);
    return { widgets, others };
  }

  function savedLayout() {
    const me = Heartzig.cloud.me();
    return me && Array.isArray(me.home_layout) ? me.home_layout : null;
  }

  // The widgets to show, in this person's order.
  function chosen(widgets) {
    const layout = savedLayout();
    if (!layout) return widgets.slice(0, MAX_WIDGETS);
    const byKey = new Map(widgets.map(w => [keyOf(w), w]));
    return layout.map(k => byKey.get(k)).filter(Boolean);
  }

  function pageName(ctx, id) {
    const s = ctx.allSections().find(x => x.id === id);
    if (!s) return id;
    if (s.partOf) {
      const parent = ctx.allSections().find(x => x.id === s.partOf);
      if (parent) return parent.title;
    }
    return s.title;
  }

  function startEditing(widgets) {
    const shown = chosen(widgets).map(keyOf);
    const rest = widgets.map(keyOf).filter(k => !shown.includes(k));
    draftOrder = shown.concat(rest);
    draftShown = new Set(shown);
    editMessage = '';
    editing = true;
  }

  function editor(ctx, widgets) {
    const { esc } = ctx.util;
    const byKey = new Map(widgets.map(w => [keyOf(w), w]));
    const keys = draftOrder.filter(k => byKey.has(k));
    return `
      <div class="card layout-editor" data-own>
        <div class="panel-head">
          <div>
            <h3>Your Home widgets</h3>
            <p class="muted small-text">Tick the ones you want, then drag them (or use the arrows) into your order. This only changes your own Home.</p>
          </div>
        </div>
        <ul class="layout-list" data-layout-list>
          ${keys.map((k, i) => {
            const w = byKey.get(k);
            return `
              <li class="layout-row${draftShown.has(k) ? '' : ' off'}" draggable="true" data-key="${esc(k)}">
                <span class="drag-handle" aria-hidden="true">⋮⋮</span>
                <label class="check"><input type="checkbox" data-action="layout-show" data-key="${esc(k)}" ${draftShown.has(k) ? 'checked' : ''} aria-label="Show ${esc(w.title)}"><span class="box"></span></label>
                <span class="layout-icon">${ctx.icon(w.icon)}</span>
                <span class="w-main"><span class="w-title">${esc(w.title)}</span><span class="muted small-text">From ${esc(pageName(ctx, w.section))} · ${w.size === 2 ? 'wide' : 'small'}</span></span>
                <button type="button" class="icon-btn" data-action="layout-up" data-key="${esc(k)}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
                <button type="button" class="icon-btn" data-action="layout-down" data-key="${esc(k)}" ${i === keys.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
              </li>`;
          }).join('')}
        </ul>
        <div class="layout-actions">
          <button type="button" class="btn primary" data-action="layout-save" ${savingLayout ? 'disabled' : ''}>${savingLayout ? 'Saving…' : 'Save my Home'}</button>
          <button type="button" class="btn ghost" data-action="layout-cancel">Cancel</button>
          <span class="spacer"></span>
          <button type="button" class="link-btn" data-action="layout-reset">Go back to the standard Home</button>
        </div>
        ${editMessage ? `<p class="form-error">${esc(editMessage)}</p>` : ''}
      </div>`;
  }

  // Dragging rows up and down the list.
  function wireDrag(list, done) {
    let dragging = null;
    list.addEventListener('dragstart', e => {
      dragging = e.target.closest('.layout-row');
      if (!dragging) return;
      dragging.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragging.dataset.key); } catch (err) { /* Safari needs some data */ }
    });
    list.addEventListener('dragover', e => {
      if (!dragging) return;
      e.preventDefault();
      const over = e.target.closest('.layout-row');
      if (!over || over === dragging) return;
      const box = over.getBoundingClientRect();
      const after = e.clientY > box.top + box.height / 2;
      list.insertBefore(dragging, after ? over.nextSibling : over);
    });
    list.addEventListener('drop', e => e.preventDefault());
    list.addEventListener('dragend', () => {
      if (!dragging) return;
      dragging.classList.remove('dragging');
      dragging = null;
      done([...list.querySelectorAll('.layout-row')].map(li => li.dataset.key));
    });
  }

  Heartzig.addSection({
    id: 'home',
    title: 'Home',
    pageTitle: 'Home',
    icon: 'home',

    render(view, ctx, actions) {
      const { esc } = ctx.util;
      const { widgets: everyWidget, others } = allWidgets(ctx);

      if (editing) {
        view.innerHTML = editor(ctx, everyWidget);
        const list = view.querySelector('[data-layout-list]');
        wireDrag(list, keys => {
          const missing = draftOrder.filter(k => !keys.includes(k));
          draftOrder = keys.concat(missing);
          ctx.refresh();
        });
        view.onchange = e => {
          const ds = e.target.dataset || {};
          if (ds.action !== 'layout-show') return;
          if (e.target.checked) draftShown.add(ds.key); else draftShown.delete(ds.key);
          e.target.closest('.layout-row').classList.toggle('off', !e.target.checked);
        };
        view.onclick = async e => {
          const btn = e.target.closest('[data-action]');
          if (!btn) return;
          const { action, key } = btn.dataset;
          if (action === 'layout-up' || action === 'layout-down') {
            const visible = draftOrder.filter(k => everyWidget.some(w => keyOf(w) === k));
            const i = visible.indexOf(key);
            const j = action === 'layout-up' ? i - 1 : i + 1;
            if (i < 0 || j < 0 || j >= visible.length) return;
            [visible[i], visible[j]] = [visible[j], visible[i]];
            draftOrder = visible.concat(draftOrder.filter(k => !visible.includes(k)));
            return ctx.refresh();
          }
          if (action === 'layout-cancel') { editing = false; return ctx.refresh(); }
          if (action === 'layout-save' || action === 'layout-reset') {
            const layout = action === 'layout-reset' ? null : draftOrder.filter(k => draftShown.has(k));
            savingLayout = true; editMessage = ''; ctx.refresh();
            try {
              await Heartzig.cloud.saveHomeLayout(layout);
              editing = false;
              Heartzig.toast(action === 'layout-reset' ? 'Back to the standard Home.' : 'Your Home is saved.');
            } catch (err) {
              console.error(err);
              editMessage = 'Couldn\'t save just now. Check your internet and try again.';
            }
            savingLayout = false;
            ctx.refresh();
          }
        };
        if (actions) actions.innerHTML = '';
        return;
      }

      if (actions) actions.innerHTML = '<button type="button" class="btn ghost small" data-home-edit>Edit widgets</button>';
      const editBtn = actions && actions.querySelector('[data-home-edit]');
      if (editBtn) editBtn.onclick = () => { startEditing(everyWidget); ctx.refresh(); };

      const hour = new Date().getHours();
      const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      const todayText = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      const widgets = chosen(everyWidget);

      view.innerHTML = `
        <div class="home-head">
          <p class="hero-line"><strong>${esc(greeting)}.</strong> Here's where Heartzig Band stands today.</p>
          <span class="home-date">${esc(todayText)}</span>
        </div>
        ${widgets.length ? `
        <div class="widget-grid">
          ${widgets.map((w, i) => `
            <section class="card widget size-${w.size === 2 ? 2 : 1}${w.accent ? ' accent' : ''}">
              <div class="widget-head">
                <h3>${ctx.icon(w.icon)} ${esc(w.title)}</h3>
                ${w.link ? `<a class="link" href="#/${esc(w.link)}">Open</a>` : ''}
              </div>
              <div class="widget-body" data-widget="${i}">${w.panel ? '' : (w.html || '')}</div>
            </section>`).join('')}
        </div>` : `
        <div class="card empty"><p><strong>Your Home is empty.</strong></p><p class="muted">Press <strong>Edit widgets</strong> at the top to pick some.</p></div>`}
      `;

      widgets.forEach((w, i) => {
        if (!w.panel) return;
        const el = view.querySelector('[data-widget="' + i + '"]');
        try { w.panel.homePanel(el, ctx.contextFor(w.panel)); }
        catch (e) { console.error(e); el.innerHTML = '<p class="muted">This widget had a problem loading.</p>'; }
      });

      // Ticking a box inside a widget (mark a step or reminder done).
      view.onchange = e => {
        const ds = e.target.dataset || {};
        if (!ds.home) return;
        const s = others.find(x => x.id === ds.section);
        if (!s || typeof s.homeAction !== 'function') return;
        const row = e.target.closest('li');
        if (row) row.classList.add('ticked');
        setTimeout(() => {
          s.homeAction(ds.home, ds.id, ctx.contextFor(s));
          ctx.refresh();
        }, 350);
      };
    },
  });
})();
