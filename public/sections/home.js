// =====================================================================
//  HOME  (the dashboard you land on)
//
//  Home doesn't keep its own data. It asks every other section for
//  two optional things and shows them here:
//    - homeCards(ctx):  small number tiles across the top
//    - homePanel(el, ctx): a bigger box lower down
//  So when you add a new section that has those, it shows up on Home
//  by itself.
// =====================================================================

Heartzig.addSection({
  id: 'home',
  title: 'Home',
  pageTitle: 'Dashboard',
  icon: 'home',

  render(view, ctx) {
    const { esc } = ctx.util;
    const others = ctx.allSections().filter(s => s.id !== 'home');

    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

    // Collect the number tiles from every section.
    const cards = [];
    others.forEach(s => {
      if (typeof s.homeCards !== 'function') return;
      try {
        (s.homeCards(ctx.contextFor(s)) || []).forEach(c => cards.push(Object.assign({ section: s.id }, c)));
      } catch (e) { console.error(e); }
    });

    const panelSections = others.filter(s => typeof s.homePanel === 'function');

    view.innerHTML = `
      <div class="hero card">
        <img class="hero-mark" src="assets/logo-mark.png" alt="">
        <div>
          <p class="eyebrow">${esc(greeting)}</p>
          <h2 class="hero-title">Heartzig Band HQ</h2>
          <p class="muted">Live music for corporate events, office parties, kumzitzes and barbecues.</p>
        </div>
      </div>

      <div class="stat-grid">
        ${cards.map(c => `
          <a class="stat card" href="#/${esc(c.section)}" data-tone="${esc(c.tone || '')}">
            <span class="stat-label">${esc(c.label)}</span>
            <span class="stat-value">${esc(c.value)}</span>
            ${c.detail ? `<span class="stat-detail">${esc(c.detail)}</span>` : ''}
          </a>`).join('')}
      </div>

      <div class="panel-grid">
        ${panelSections.map(s => `
          <div class="card panel">
            <div class="panel-head">
              <h3>${ctx.icon(s.icon)} ${esc(s.title)}</h3>
              <a class="link" href="#/${esc(s.id)}">Open</a>
            </div>
            <div class="panel-body" data-panel="${esc(s.id)}"></div>
          </div>`).join('')}
      </div>
    `;

    panelSections.forEach(s => {
      const el = view.querySelector('[data-panel="' + s.id + '"]');
      try { s.homePanel(el, ctx.contextFor(s)); }
      catch (e) { console.error(e); el.innerHTML = '<p class="muted">This box had a problem loading.</p>'; }
    });
  },
});
