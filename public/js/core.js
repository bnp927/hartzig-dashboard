// =====================================================================
//  HEARTZIG CORE  (the engine of the app)
//
//  You normally don't need to change this file. It:
//    - loads every section listed in sections-list.js
//    - builds the menu on the left
//    - shows the right section when you click the menu
//    - saves everyone's data to the server (data/heartzig-data.json)
//
//  Each section file calls Heartzig.addSection({...}). See
//  sections/_template.js for a fully explained example.
// =====================================================================

window.Heartzig = (function () {
  'use strict';

  const STORAGE_KEY = 'heartzig-dashboard-data';
  const sections = [];
  let store = { version: 1, sections: {} };
  let serverMode = true;
  let saveTimer = null;
  let saving = false;
  let pending = false;

  // ------------------------------------------------------------ helpers
  const util = {
    esc(value) {
      return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    uid() {
      return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    },
    // Money is stored in cents (whole numbers) so totals never get rounding errors.
    money(cents) {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
        .format((cents || 0) / 100);
    },
    parseMoney(text) {
      const clean = String(text || '').replace(/[$,\s]/g, '');
      if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
      return Math.round(parseFloat(clean) * 100);
    },
    today() {
      const d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    },
    parseDate(iso) {
      if (!iso) return null;
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d);
    },
    fmtDate(iso, opts) {
      const d = util.parseDate(iso);
      if (!d) return '';
      return d.toLocaleDateString('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' });
    },
    daysUntil(iso) {
      const d = util.parseDate(iso);
      if (!d) return null;
      return Math.round((d - util.parseDate(util.today())) / 86400000);
    },
    whenText(iso) {
      const n = util.daysUntil(iso);
      if (n === null) return '';
      if (n === 0) return 'Today';
      if (n === 1) return 'Tomorrow';
      if (n === -1) return 'Yesterday';
      if (n < 0) return Math.abs(n) + ' days ago';
      if (n < 7) return 'In ' + n + ' days';
      return util.fmtDate(iso, { month: 'short', day: 'numeric' });
    },
  };

  const icons = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
    money: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16" cy="14.5" r="1.3"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  };
  function icon(name) {
    const body = icons[name] || icons.star;
    return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  // ------------------------------------------------------------ sections
  function addSection(def) {
    if (!def || !def.id || !def.title || typeof def.render !== 'function') {
      showNotice('A section file is missing its id, title or render. Check sections/_template.js for the right shape.', 'error');
      return;
    }
    if (sections.some(s => s.id === def.id)) return;
    sections.push(def);
  }

  function dataFor(def) {
    const fresh = typeof def.defaultData === 'function' ? def.defaultData() : {};
    let data = store.sections[def.id];
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = store.sections[def.id] = fresh;
    // If older saved data is missing something newer versions expect, fill it in.
    Object.keys(fresh).forEach(k => {
      if (data[k] === undefined || (Array.isArray(fresh[k]) && !Array.isArray(data[k]))) data[k] = fresh[k];
    });
    return data;
  }

  // The toolbox every section receives.
  function contextFor(def) {
    return {
      data: dataFor(def),
      util,
      icon,
      save,
      refresh() { save(); render(); },
      go(id) { location.hash = '#/' + id; },
      allSections: () => sections.slice(),
      contextFor,
    };
  }

  // ------------------------------------------------------------ saving
  function setStatus(text, tone) {
    const el = document.getElementById('save-status');
    if (!el) return;
    el.textContent = text;
    el.dataset.tone = tone || '';
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (e) { /* browser copy is just a spare */ }
    if (!serverMode) { setStatus('Saved in this browser only', 'warn'); return; }
    pending = true;
    setStatus('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 350);
  }

  async function flush() {
    if (saving) { saveTimer = setTimeout(flush, 200); return; }
    saving = true;
    pending = false;
    try {
      const res = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(store),
      });
      if (!res.ok) throw new Error('Server said ' + res.status);
      if (!pending) setStatus('All changes saved', 'ok');
    } catch (e) {
      pending = true;
      setStatus('Not saved. Is the server still running?', 'error');
    } finally {
      saving = false;
    }
  }

  async function load() {
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      if (!res.ok) throw new Error('Server said ' + res.status);
      const data = await res.json();
      if (data && typeof data.sections === 'object' && data.sections) store = data;
      serverMode = true;
      setStatus('All changes saved', 'ok');
    } catch (e) {
      serverMode = false;
      try {
        const spare = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (spare && spare.sections) store = spare;
      } catch (err) { /* ignore */ }
      showNotice('The dashboard server isn\'t running, so changes are only kept in this browser. In Terminal, run <code>python3 server.py</code> and open the address it shows.', 'warn');
      setStatus('Saved in this browser only', 'warn');
    }
  }

  window.addEventListener('beforeunload', e => {
    if (pending || saving) { e.preventDefault(); e.returnValue = ''; }
  });

  // ------------------------------------------------------------ screen
  function showNotice(html, tone) {
    const el = document.getElementById('notice');
    if (!el) return;
    el.innerHTML = html;
    el.dataset.tone = tone || '';
    el.hidden = false;
  }

  function currentId() {
    const id = (location.hash || '').replace(/^#\/?/, '').split('/')[0];
    return sections.some(s => s.id === id) ? id : (sections[0] && sections[0].id);
  }

  function renderNav(active) {
    document.getElementById('nav').innerHTML = sections.map(s =>
      '<a href="#/' + util.esc(s.id) + '" class="nav-link' + (s.id === active ? ' active' : '') + '">' +
        icon(s.icon) + '<span>' + util.esc(s.title) + '</span></a>'
    ).join('');
  }

  function render() {
    const id = currentId();
    const def = sections.find(s => s.id === id);
    renderNav(id);
    const view = document.getElementById('view');
    const actions = document.getElementById('page-actions');
    actions.innerHTML = '';
    if (!def) { view.innerHTML = '<p class="muted">No sections are listed in js/sections-list.js yet.</p>'; return; }
    document.getElementById('page-title').textContent = def.pageTitle || def.title;
    document.title = 'Heartzig Band · ' + def.title;
    const scrollY = window.scrollY;
    // Clear the last section's click handlers so sections never step on each other.
    view.onclick = view.onsubmit = view.onchange = view.oninput = view.onkeydown = view.onfocusout = null;
    try {
      def.render(view, contextFor(def), actions);
    } catch (err) {
      console.error(err);
      view.innerHTML = '<div class="card error-card"><h3>Something went wrong in the "' + util.esc(def.title) +
        '" section</h3><p class="muted">' + util.esc(err.message) + '</p><p class="muted">Your saved data is safe. Check the file sections/' + util.esc(def.id) + '.js.</p></div>';
    }
    window.scrollTo(0, scrollY);
  }

  function loadScript(src) {
    return new Promise(resolve => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });
  }

  async function start() {
    const list = Heartzig.sectionFiles || [];
    for (const name of list) {
      const ok = await loadScript('sections/' + name + '.js');
      if (!ok) showNotice('Couldn\'t find <code>sections/' + util.esc(name) + '.js</code>. Check the spelling in js/sections-list.js.', 'error');
    }
    await load();
    window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
    render();
    // Let sections start anything that runs in the background (like reminder alerts).
    sections.forEach(def => {
      if (typeof def.onStart !== 'function') return;
      try { def.onStart(contextFor(def)); } catch (e) { console.error(e); }
    });
    if (serverMode && Heartzig.updater) Heartzig.updater.init();
  }

  // Save anything waiting right now (used before an update).
  async function saveNow() {
    clearTimeout(saveTimer);
    if (pending && serverMode) await flush();
    while (saving) await new Promise(r => setTimeout(r, 100));
  }

  // Redraw the page you're on (used when something changes in the background).
  function redraw() { render(); }

  return { addSection, start, util, icon, saveNow, redraw, isServerMode: () => serverMode, sectionFiles: [] };
})();
