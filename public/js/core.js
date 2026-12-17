// =====================================================================
//  HEARTZIG CORE  (the engine of the app)
//
//  You normally don't need to change this file. It:
//    - loads every section listed in sections-list.js
//    - builds the menu on the left
//    - shows the right section when you click the menu
//    - signs people in, and shows each person only the sections the
//      admin gave them
//    - saves everyone's data online (Supabase), so the Mac app and the
//      website share the same entries
//
//  Each section file calls Heartzig.addSection({...}). See
//  sections/_template.js for a fully explained example.
// =====================================================================

window.Heartzig = (function () {
  'use strict';

  const cfg = window.HeartzigConfig || {};
  const allDefs = [];        // every section file that loaded
  const sections = [];       // the sections this person may see
  let store = { version: 1, sections: {} };
  const versions = {};       // which saved version of each section we have
  const savedJson = {};      // what each section looked like when last saved
  let db = null;             // the connection to Supabase
  let me = null;             // the signed-in person's profile
  let isLocal = false;       // true when running from server.py on the Mac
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
    // "19:30" -> "7:30 PM"
    time(t) {
      if (!t) return '';
      const [h, m] = t.split(':').map(Number);
      return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + ' ' + (h >= 12 ? 'PM' : 'AM');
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
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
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
    if (allDefs.some(s => s.id === def.id)) return;
    allDefs.push(def);
  }

  // ------------------------------------------------------------ who may do what
  function isAdmin() { return !!me && me.role === 'admin'; }
  function canView(id) {
    if (!me) return false;
    if (id === 'admin') return isAdmin();
    return isAdmin() || (me.sections || []).includes(id);
  }
  function canEdit(id) {
    if (!me) return false;
    return isAdmin() || (me.role === 'editor' && (me.sections || []).includes(id));
  }
  // Some sections live inside another page instead of having their own
  // tab (they say partOf: 'money', for example). A page shows in the
  // menu if you may see it, or any of the parts that live inside it.
  function partsOf(id) { return allDefs.filter(d => d.partOf === id); }
  function canSeePage(id) { return canView(id) || partsOf(id).some(d => canView(d.id)); }
  function canChangePage(id) { return canEdit(id) || partsOf(id).some(d => canEdit(d.id)); }

  function dataFor(def) {
    const fresh = typeof def.defaultData === 'function' ? def.defaultData() : {};
    let data = store.sections[def.id];
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      data = store.sections[def.id] = fresh;
      if (!(def.id in savedJson)) savedJson[def.id] = JSON.stringify(fresh);
    }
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
      canEdit: canEdit(def.id),
      canView: canView(def.id),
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
    if (!me) return;
    if (!sections.some(s => canEdit(s.id))) { setStatus('View only', 'warn'); return; }
    pending = true;
    setStatus('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 350);
  }

  function titleOf(id) {
    const def = allDefs.find(s => s.id === id);
    return def ? def.title : id;
  }

  // Send every section that changed since the last save. Supabase checks,
  // on its side, that this person is allowed to change it.
  async function flush() {
    if (saving) { saveTimer = setTimeout(flush, 200); return; }
    saving = true;
    pending = false;
    const clashed = [];
    try {
      for (const id of Object.keys(store.sections)) {
        if (!canEdit(id)) continue;
        const json = JSON.stringify(store.sections[id]);
        if (json === savedJson[id]) continue;
        const { data: res, error } = await db.rpc('save_section', {
          p_section: id, p_data: store.sections[id], p_version: versions[id] == null ? null : versions[id],
        });
        if (error) throw error;
        if (res && res.ok) {
          versions[id] = res.version;
          savedJson[id] = json;
        } else if (res && res.conflict) {
          // Someone else saved this section first. Take their version.
          store.sections[id] = res.data;
          versions[id] = res.version;
          savedJson[id] = JSON.stringify(res.data);
          clashed.push(titleOf(id));
        }
      }
      if (clashed.length) {
        showNotice('Someone else changed <strong>' + util.esc(clashed.join(', ')) + '</strong> at the same time, so you\'re now seeing the newest version. If your last change is missing, please do it again.', 'warn');
        render();
      }
      if (!pending) setStatus('All changes saved', 'ok');
    } catch (e) {
      console.error(e);
      pending = true;
      setStatus('Not saved yet. Trying again…', 'error');
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, 5000);
    } finally {
      saving = false;
    }
  }

  // Get every section this person may see from Supabase.
  async function load() {
    const { data, error } = await db.from('section_data').select('section, data, version');
    if (error) throw error;
    store = { version: 1, sections: {} };
    (data || []).forEach(row => {
      store.sections[row.section] = row.data;
      versions[row.section] = row.version;
      savedJson[row.section] = JSON.stringify(row.data);
    });
    setStatus(sections.some(s => canEdit(s.id)) ? 'All changes saved' : 'View only', sections.some(s => canEdit(s.id)) ? 'ok' : 'warn');
  }

  // When you come back to the tab, pick up changes other people made.
  async function catchUp() {
    if (!me || pending || saving) return;
    const active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
    const { data, error } = await db.from('section_data').select('section, version');
    if (error || !data) return;
    const changed = data.filter(r => versions[r.section] !== r.version).map(r => r.section);
    if (!changed.length) return;
    const { data: rows } = await db.from('section_data').select('section, data, version').in('section', changed);
    if (pending || saving) return;
    (rows || []).forEach(row => {
      store.sections[row.section] = row.data;
      versions[row.section] = row.version;
      savedJson[row.section] = JSON.stringify(row.data);
    });
    render();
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
    const def = sections.find(s => s.id === id);
    // A part with no page of its own (like Billing) opens the page it lives in.
    if (def && def.noPage && def.partOf && sections.some(s => s.id === def.partOf)) return def.partOf;
    if (def && !def.noPage) return id;
    const first = sections.find(s => !s.hidden);
    return first && first.id;
  }

  function renderNav(activeId) {
    const activeDef = sections.find(s => s.id === activeId);
    const active = (activeDef && activeDef.navAs) || activeId;
    document.getElementById('nav').innerHTML = sections.filter(s => !s.hidden).map(s =>
      '<a href="#/' + util.esc(s.id) + '" class="nav-link' + (s.id === active ? ' active' : '') + '">' +
        icon(s.icon) + '<span>' + util.esc(s.title) + '</span></a>'
    ).join('');
  }

  // ------------------------------------------------------------ view only
  // For people who can look but not change a section: forms and edit
  // buttons are hidden, and any click that would change something is
  // stopped here. (Supabase refuses such changes anyway.)
  const SAFE_ACTIONS = new Set(['month', 'today', 'day', 'unpick', 'filter', 'alerts', 'plan-filter', 'plan-more', 'part', 'search', 'download']);
  let lastNudge = 0;
  function nudge() {
    if (Date.now() - lastNudge < 2500) return;
    lastNudge = Date.now();
    toast('You can look at this section, but not change it.');
  }
  function guardViewOnly(view) {
    const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); nudge(); };
    view.addEventListener('click', e => {
      if (!view.classList.contains('view-only')) return;
      const t = e.target;
      const act = t.closest('[data-action]');
      // Your own settings (like how your Home is laid out) are always yours to change.
      if (t.closest('[data-own]')) return;
      if (act && !SAFE_ACTIONS.has(act.dataset.action)) return stop(e);
      if (t.closest('[data-home], form, input, textarea, select')) return stop(e);
    }, true);
    ['submit', 'change', 'input', 'keydown'].forEach(type => view.addEventListener(type, e => {
      if (!view.classList.contains('view-only')) return;
      if (e.target.closest('[data-own]')) return;
      if (e.target.closest('input, textarea, select, form')) stop(e);
    }, true));
  }

  function toast(text) {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'toasts'; document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = '<span>' + util.esc(text) + '</span>';
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function render() {
    const id = currentId();
    const def = sections.find(s => s.id === id);
    renderNav(id);
    const view = document.getElementById('view');
    const actions = document.getElementById('page-actions');
    actions.innerHTML = '';
    if (!def) {
      view.className = 'view';
      view.innerHTML = '<div class="card empty"><p><strong>Nothing has been shared with you yet.</strong></p><p class="muted">Ask the admin to tick the sections you should see.</p></div>';
      return;
    }
    document.getElementById('page-title').textContent = def.pageTitle || def.title;
    document.title = 'Heartzig Band · ' + def.title;
    const viewOnly = def.id !== 'admin' && !canChangePage(def.id);
    view.className = 'view' + (viewOnly ? ' view-only' : '');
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
    if (viewOnly) actions.insertAdjacentHTML('afterbegin', '<span class="chip outline">View only</span>');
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

  // ------------------------------------------------------------ signing in
  // Profile names are turned into a hidden address like "sam.k@heartzig.local",
  // because Supabase signs people in by address. No email is ever sent.
  function loginFor(name) {
    return String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
  }

  async function callAdmin(action, payload) {
    const { data: { session } } = await db.auth.getSession();
    const headers = { 'Content-Type': 'application/json', apikey: cfg.supabaseKey };
    if (session) headers.Authorization = 'Bearer ' + session.access_token;
    let res;
    try {
      res = await fetch(cfg.supabaseUrl + '/functions/v1/admin-users', {
        method: 'POST', headers, body: JSON.stringify(Object.assign({ action }, payload || {})),
      });
    } catch (e) {
      throw new Error('Couldn\'t reach the server. Check your internet and try again.');
    }
    let out = {};
    try { out = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok || out.error) throw new Error(out.error || ('Something went wrong (' + res.status + ').'));
    return out;
  }

  function gate(html) {
    document.body.classList.add('signed-out');
    let el = document.getElementById('gate');
    if (!el) { el = document.createElement('div'); el.id = 'gate'; el.className = 'gate'; document.body.appendChild(el); }
    el.innerHTML = '<div class="gate-card card"><div class="gate-brand"><img src="assets/logo-mark.png" alt=""><span class="brand-name">Heartzig<small>Band</small></span></div>' + html + '</div>';
    return el;
  }

  function showSignIn(setupNeeded) {
    return new Promise(resolve => {
      const drawSignIn = () => {
        const el = gate(`
          <h2>Sign in</h2>
          <form class="gate-form" data-gate="signin">
            <label>Profile name<input name="name" autocomplete="username" required></label>
            <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
            <p class="form-error" hidden></p>
            <button class="btn primary">Sign in</button>
          </form>
          ${setupNeeded ? '<button class="link-btn gate-switch" data-gate="to-setup">First time? Set up the admin account</button>' : ''}`);
        el.querySelector('[data-gate="signin"]').onsubmit = async e => {
          e.preventDefault();
          const f = new FormData(e.target);
          const err = e.target.querySelector('.form-error');
          const btn = e.target.querySelector('button');
          btn.disabled = true; err.hidden = true;
          const { error } = await db.auth.signInWithPassword({
            email: loginFor(f.get('name')) + '@' + cfg.loginDomain, password: String(f.get('password') || ''),
          });
          btn.disabled = false;
          if (error) {
            err.textContent = /fetch|network/i.test(error.message) ? 'Couldn\'t reach the server. Check your internet.' : 'That profile name and password don\'t match.';
            err.hidden = false;
            return;
          }
          resolve();
        };
        const sw = el.querySelector('[data-gate="to-setup"]');
        if (sw) sw.onclick = drawSetup;
      };
      const drawSetup = () => {
        const el = gate(`
          <h2>Set up the admin account</h2>
          <p class="muted small-text">This is done once. You'll be the admin who adds everyone else.</p>
          <form class="gate-form" data-gate="setup">
            <label>Setup code<input name="code" required autocomplete="off"></label>
            <label>Your profile name<input name="name" required autocomplete="username"></label>
            <label>Choose a password<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
            <label>Type it again<input name="again" type="password" minlength="6" required autocomplete="new-password"></label>
            <p class="form-error" hidden></p>
            <button class="btn primary">Create admin account</button>
          </form>
          <button class="link-btn gate-switch" data-gate="to-signin">Back to sign in</button>`);
        el.querySelector('[data-gate="setup"]').onsubmit = async e => {
          e.preventDefault();
          const f = new FormData(e.target);
          const err = e.target.querySelector('.form-error');
          const btn = e.target.querySelector('button');
          err.hidden = true;
          if (String(f.get('name')).trim() === String(f.get('code')).trim()) { err.textContent = 'The setup code goes only in the first box. Type the name you\'ll sign in with as your profile name.'; err.hidden = false; return; }
          if (f.get('password') !== f.get('again')) { err.textContent = 'The two passwords don\'t match.'; err.hidden = false; return; }
          btn.disabled = true;
          try {
            await callAdmin('setup', { code: f.get('code'), name: f.get('name'), password: f.get('password') });
            const { error } = await db.auth.signInWithPassword({
              email: loginFor(f.get('name')) + '@' + cfg.loginDomain, password: String(f.get('password')),
            });
            if (error) throw error;
            resolve();
          } catch (ex) {
            err.textContent = ex.message; err.hidden = false; btn.disabled = false;
          }
        };
        el.querySelector('[data-gate="to-signin"]').onclick = drawSignIn;
      };
      drawSignIn();
    });
  }

  function leaveGate() {
    document.body.classList.remove('signed-out');
    const el = document.getElementById('gate');
    if (el) el.remove();
  }

  async function loadMe() {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return null;
    const { data } = await db.from('profiles').select('*').eq('id', user.id).maybeSingle();
    return data;
  }

  // ------------------------------------------------------------ account box
  function drawAccount() {
    const box = document.getElementById('account');
    if (!box || !me) return;
    const role = me.role === 'admin' ? 'Admin' : me.role === 'viewer' ? 'Viewer' : 'Editor';
    box.innerHTML = `
      <span class="account-name">${util.esc(me.display_name)} <span class="chip">${role}</span></span>
      <span class="account-links">
        <button class="link-btn" data-account="password">Change password</button>
        <button class="link-btn" data-account="signout">Sign out</button>
      </span>
      <form class="account-pass" data-account="pass-form" hidden>
        <input name="password" type="password" minlength="6" placeholder="New password" autocomplete="new-password" required>
        <input name="again" type="password" minlength="6" placeholder="Type it again" autocomplete="new-password" required>
        <span class="account-msg"></span>
        <span><button class="btn primary small-btn">Save</button> <button type="button" class="link-btn" data-account="cancel">Cancel</button></span>
      </form>`;
    const form = box.querySelector('form');
    const msg = box.querySelector('.account-msg');
    box.onclick = async e => {
      const a = e.target.dataset.account;
      if (a === 'signout') { await saveNow(); await db.auth.signOut(); location.reload(); }
      if (a === 'password') { form.hidden = false; form.password.focus(); }
      if (a === 'cancel') { form.hidden = true; form.reset(); msg.textContent = ''; }
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (form.password.value !== form.again.value) { msg.textContent = 'The two don\'t match.'; return; }
      const { error } = await db.auth.updateUser({ password: form.password.value });
      msg.textContent = error ? 'Couldn\'t change it: ' + error.message : 'Password changed.';
      if (!error) { form.reset(); setTimeout(() => { form.hidden = true; msg.textContent = ''; }, 2000); }
    };
  }

  // ------------------------------------------------------------ start
  async function start() {
    if (!window.supabase || !cfg.supabaseUrl) {
      showNotice('The app couldn\'t load its online parts. Try reloading the page.', 'error');
      return;
    }
    db = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);

    // Is this the Mac app (server.py)? Then the Update button and the Mac copy tools work.
    try {
      const r = await fetch('/api/version', { cache: 'no-store' });
      isLocal = r.ok && /json/.test(r.headers.get('content-type') || '');
    } catch (e) { isLocal = false; }

    const list = Heartzig.sectionFiles || [];
    for (const name of list) {
      const ok = await loadScript('sections/' + name + '.js');
      if (!ok) showNotice('Couldn\'t find <code>sections/' + util.esc(name) + '.js</code>. Check the spelling in js/sections-list.js.', 'error');
    }
    await loadScript('sections/admin.js');

    // Sign in, then find out who this is.
    try {
      const { data: { session } } = await db.auth.getSession();
      if (session) me = await loadMe();
      if (!me) {
        if (session) await db.auth.signOut();
        let setupNeeded = false;
        try { const { data } = await db.rpc('setup_needed'); setupNeeded = !!data; } catch (e) { /* offline */ }
        await showSignIn(setupNeeded);
        me = await loadMe();
      }
      if (!me) {
        gate('<h2>Your account isn\'t ready</h2><p class="muted">Ask the admin to set it up, then sign in again.</p><button class="btn ghost" onclick="Heartzig.signOut()">Sign out</button>');
        return;
      }
      leaveGate();
      sections.splice(0, sections.length, ...allDefs.filter(d => d.id !== 'admin' && canSeePage(d.id)));
      const adminDef = allDefs.find(d => d.id === 'admin');
      if (isAdmin() && adminDef) sections.push(adminDef);
      await load();
    } catch (e) {
      console.error(e);
      gate('<h2>Couldn\'t reach the server</h2><p class="muted">Check your internet, then reload the page.</p><button class="btn primary" onclick="location.reload()">Reload</button>');
      return;
    }

    db.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') location.reload(); });
    guardViewOnly(document.getElementById('view'));
    drawAccount();
    window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
    window.addEventListener('focus', () => { catchUp().catch(() => {}); });
    render();
    // Let sections start anything that runs in the background (like reminder alerts).
    sections.forEach(def => {
      if (typeof def.onStart !== 'function') return;
      try { def.onStart(contextFor(def)); } catch (e) { console.error(e); }
    });
    if (isLocal && Heartzig.updater) Heartzig.updater.init();
  }

  // Save anything waiting right now (used before an update or signing out).
  async function saveNow() {
    clearTimeout(saveTimer);
    if (pending) await flush();
    while (saving) await new Promise(r => setTimeout(r, 100));
  }

  // Redraw the page you're on (used when something changes in the background).
  function redraw() { render(); }

  // Tools the Admin page uses.
  const cloud = {
    db: () => db,
    me: () => me,
    isLocal: () => isLocal,
    callAdmin,
    // Every section that can be shared (the checkboxes on the Admin page).
    // adminTitle says where a part lives, like "Gig payments and prices (on Money)".
    // private ones (money owed, documents) start unticked for new people.
    sectionChoices: () => allDefs.filter(d => d.id !== 'admin').map(d => ({ id: d.id, title: d.adminTitle || d.title, private: !!d.private })),
    // Save how this person likes their Home laid out (only their own).
    async saveHomeLayout(layout) {
      const { error } = await db.rpc('save_home_layout', { p_layout: layout });
      if (error) throw error;
      if (me) me.home_layout = layout;
    },
    sectionTitle: titleOf,
    // Copy the entries saved on this Mac (data/heartzig-data.json) online.
    async macSections() {
      const r = await fetch('/api/data', { cache: 'no-store' });
      if (!r.ok) throw new Error('Couldn\'t read this Mac\'s saved entries.');
      const local = await r.json();
      const out = {};
      const sectionsOnMac = Object.assign({}, (local && local.sections) || {});
      // Older versions kept bookings and reminders together in Calendar.
      // They now live on the Events and Reminders pages.
      const cal = sectionsOnMac.calendar;
      if (cal && Array.isArray(cal.items)) {
        const strip = it => { const c = Object.assign({}, it); delete c.kind; return c; };
        const events = cal.items.filter(it => it.kind === 'booking').map(it => Object.assign({ client: '' }, strip(it), { done: undefined, alerted: undefined }));
        const reminders = cal.items.filter(it => it.kind === 'reminder').map(it => { const r = strip(it); delete r.place; delete r.cents; delete r.status; return r; });
        if (events.length && !sectionsOnMac.events) sectionsOnMac.events = { events: JSON.parse(JSON.stringify(events)) };
        if (reminders.length && !sectionsOnMac.reminders) sectionsOnMac.reminders = { reminders: reminders };
        delete sectionsOnMac.calendar;
      }
      Object.entries(sectionsOnMac).forEach(([id, data]) => {
        if (!allDefs.some(d => d.id === id && d.id !== 'admin')) return;
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        const hasItems = Object.values(data).some(v => Array.isArray(v) && v.length);
        if (hasItems) out[id] = data;
      });
      return out;
    },
    async copyOnline(id, data) {
      const { data: res, error } = await db.rpc('save_section', {
        p_section: id, p_data: data, p_version: versions[id] == null ? null : versions[id],
        p_note: 'Copied ' + titleOf(id) + ' from the Mac app',
      });
      if (error) throw error;
      if (!res.ok) throw new Error('Someone changed ' + titleOf(id) + ' just now. Reload and try again.');
      versions[id] = res.version;
      store.sections[id] = data;
      savedJson[id] = JSON.stringify(data);
    },
  };

  // One page can hand a value to another (the Calendar hands Events a date).
  const prefill = {};
  function setPrefill(key, value) { prefill[key] = value; }
  function takePrefill(key) { const v = prefill[key]; delete prefill[key]; return v; }

  async function signOut() { if (db) await db.auth.signOut(); location.reload(); }

  return { addSection, start, util, icon, saveNow, redraw, toast, signOut, cloud, setPrefill, takePrefill, isServerMode: () => isLocal, sectionFiles: [] };
})();
