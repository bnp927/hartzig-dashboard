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
//    - activity(ctx): returns things that happened, like
//        { at (time in ms), text, icon }, for the "Recent activity" widget.
//  Older sections that only have homePanel(el, ctx) still show up as a
//  widget. So when you add a new section, it appears on Home by itself.
// =====================================================================

(function () {
  function ago(ms, util) {
    const d = new Date(ms);
    const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const n = util.daysUntil(iso);
    if (n === 0) return 'Today';
    if (n === -1) return 'Yesterday';
    return util.fmtDate(iso, { month: 'short', day: 'numeric' });
  }

  // Many steps added at once (like a pasted plan) show as one line.
  function groupActivity(events) {
    const out = [];
    events.sort((a, b) => b.at - a.at).forEach(e => {
      const last = out[out.length - 1];
      const isStep = /^Added step/.test(e.text);
      if (last && last.isStep && isStep && Math.abs(last.at - e.at) < 120000) {
        last.count += 1;
        last.text = 'Added ' + last.count + ' steps to the launch plan';
      } else {
        out.push(Object.assign({ isStep, count: 1 }, e));
      }
    });
    return out;
  }

  Heartzig.addSection({
    id: 'home',
    title: 'Home',
    pageTitle: 'Home',
    icon: 'home',

    render(view, ctx) {
      const { esc } = ctx.util;
      const others = ctx.allSections().filter(s => s.id !== 'home');

      const hour = new Date().getHours();
      const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      const todayText = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

      const widgets = [];
      const events = [];
      others.forEach(s => {
        const sctx = ctx.contextFor(s);
        try {
          if (typeof s.homeWidgets === 'function') {
            (s.homeWidgets(sctx) || []).forEach(w => widgets.push(Object.assign({ section: s.id, link: s.id, icon: s.icon, size: 1, order: 100 }, w)));
          } else if (typeof s.homePanel === 'function') {
            widgets.push({ section: s.id, id: 'panel-' + s.id, title: s.title, icon: s.icon, size: 2, order: 200, link: s.id, panel: s });
          }
          if (typeof s.activity === 'function') (s.activity(sctx) || []).forEach(e => events.push(e));
        } catch (e) { console.error(e); }
      });

      const recent = groupActivity(events).slice(0, 6);
      widgets.push({
        id: 'activity', title: 'Recent activity', icon: 'star', size: 2, order: 60,
        html: recent.length
          ? '<ul class="w-list activity">' + recent.map(e => `
              <li>
                <span class="act-icon ${e.tone === 'pos' ? 'pos' : ''}">${ctx.icon(e.icon || 'star')}</span>
                <span class="w-main"><span class="w-title">${esc(e.text)}</span></span>
                <span class="muted small-text">${esc(ago(e.at, ctx.util))}</span>
              </li>`).join('') + '</ul>'
          : '<p class="muted">Things you add or finish will show here.</p>',
      });
      widgets.sort((a, b) => a.order - b.order);

      view.innerHTML = `
        <div class="home-head">
          <p class="hero-line"><strong>${esc(greeting)}.</strong> Here's where Heartzig Band stands today.</p>
          <span class="home-date">${esc(todayText)}</span>
        </div>
        <div class="widget-grid">
          ${widgets.map((w, i) => `
            <section class="card widget size-${w.size === 2 ? 2 : 1}${w.accent ? ' accent' : ''}">
              <div class="widget-head">
                <h3>${ctx.icon(w.icon)} ${esc(w.title)}</h3>
                ${w.link ? `<a class="link" href="#/${esc(w.link)}">Open</a>` : ''}
              </div>
              <div class="widget-body" data-widget="${i}">${w.panel ? '' : (w.html || '')}</div>
            </section>`).join('')}
        </div>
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
