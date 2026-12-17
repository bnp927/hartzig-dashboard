// =====================================================================
//  ADMIN  (only the admin sees this page)
//
//  - Add a person: profile name, password, Editor or Viewer, and
//    tick which sections they can see.
//  - Change or remove people, or give them a new password.
//  - Activity: who signed in, and what each person changed.
//  - On the Mac app only: copy the entries saved on this Mac online.
//
//  The rules are also enforced inside Supabase, so hiding a section
//  here really hides it: a person can't reach it another way.
// =====================================================================

(function () {
  let tab = 'people';
  let people = [];
  let lastSeen = {};
  let log = [];
  let logFilter = '';
  let logLimit = 100;
  let editing = null;      // id of the person being changed
  let passwordFor = null;  // id of the person getting a new password
  let message = null;      // { text, tone }
  let draft = { role: 'editor', sections: null };
  let loadedOnce = false;

  const roleWord = r => (r === 'admin' ? 'Admin' : r === 'viewer' ? 'Viewer' : 'Editor');

  function makePassword() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const pick = () => chars[crypto.getRandomValues(new Uint32Array(1))[0] % chars.length];
    return [0, 1, 2].map(() => Array.from({ length: 4 }, pick).join('')).join('-');
  }

  async function loadPeople() {
    const db = Heartzig.cloud.db();
    const [{ data: ppl, error }, { data: signins }] = await Promise.all([
      db.from('profiles').select('*').order('created_at'),
      db.from('activity_log').select('user_id, at').eq('action', 'sign_in').order('at', { ascending: false }).limit(500),
    ]);
    if (error) throw error;
    people = ppl || [];
    lastSeen = {};
    (signins || []).forEach(r => { if (!lastSeen[r.user_id]) lastSeen[r.user_id] = r.at; });
  }

  async function loadLog() {
    const db = Heartzig.cloud.db();
    let q = db.from('activity_log').select('*').order('at', { ascending: false }).limit(logLimit);
    if (logFilter) q = q.eq('user_id', logFilter);
    const { data, error } = await q;
    if (error) throw error;
    log = data || [];
  }

  function when(iso) {
    if (!iso) return 'never';
    const d = new Date(iso);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return 'Today ' + time;
    const y = new Date(today); y.setDate(today.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday ' + time;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + time;
  }

  function boxes(esc, chosen, name) {
    return Heartzig.cloud.sectionChoices().map(s => `
      <label class="tick"><input type="checkbox" name="${name}" value="${esc(s.id)}" ${chosen.includes(s.id) ? 'checked' : ''}> ${esc(s.title)}</label>`).join('');
  }

  function roleSwitch(current, name) {
    return `<span class="segmented" role="radiogroup">
      ${['editor', 'viewer'].map(r => `<button type="button" class="${current === r ? 'on' : ''}" data-role="${r}" data-for="${name}">${roleWord(r)}</button>`).join('')}
    </span>`;
  }

  Heartzig.addSection({
    id: 'admin',
    title: 'Admin',
    pageTitle: 'Admin',
    icon: 'shield',

    render(view, ctx) {
      const { esc } = ctx.util;
      const choices = Heartzig.cloud.sectionChoices();
      if (!draft.sections) draft.sections = choices.filter(s => !s.private).map(s => s.id);
      const me = Heartzig.cloud.me();
      const titles = ids => (ids || []).map(id => Heartzig.cloud.sectionTitle(id)).join(', ') || 'Nothing yet';

      const msg = message ? `<p class="admin-msg" data-tone="${esc(message.tone || 'ok')}">${message.text}</p>` : '';

      const personRow = p => {
        if (editing === p.id) {
          return `<li class="person editing">
            <form class="person-edit" data-form="edit-person" data-id="${esc(p.id)}">
              <label class="field">Profile name<input name="name" value="${esc(p.display_name)}" required></label>
              ${p.role === 'admin' ? '' : `
                <div class="field">Can they change things?${roleSwitch(draft.editRole || p.role, 'edit')}</div>
                <div class="field">What they can see<div class="ticks">${boxes(esc, p.sections, 'sections')}</div></div>`}
              <span><button class="btn primary">Save</button> <button type="button" class="btn ghost" data-act="cancel">Cancel</button></span>
            </form></li>`;
        }
        return `<li class="person">
          <div class="person-main">
            <div class="person-name">${esc(p.display_name)} <span class="chip${p.role === 'admin' ? ' outline' : ''}">${roleWord(p.role)}</span></div>
            <div class="muted small-text">Sees: ${p.role === 'admin' ? 'everything' : esc(titles(p.sections))}</div>
            <div class="muted small-text">Last signed in: ${esc(when(lastSeen[p.id]))}</div>
            ${passwordFor === p.id ? `
              <form class="inline-form pass-form" data-form="set-password" data-id="${esc(p.id)}">
                <input name="password" value="${esc(makePassword())}" minlength="6" required>
                <button class="btn primary">Save password</button>
                <button type="button" class="btn ghost" data-act="cancel">Cancel</button>
              </form>` : ''}
          </div>
          <div class="person-actions">
            <button class="icon-btn" data-act="edit" data-id="${esc(p.id)}">Change</button>
            <button class="icon-btn" data-act="password" data-id="${esc(p.id)}">New password</button>
            ${p.role === 'admin' ? '' : `<button class="icon-btn danger" data-act="remove" data-id="${esc(p.id)}">Remove</button>`}
          </div>
        </li>`;
      };

      const peopleTab = `
        <div class="card">
          <h3>Add a person</h3>
          <form class="admin-add" data-form="add-person">
            <label class="field">Profile name<input name="name" placeholder="e.g. Sam" required autocomplete="off"></label>
            <label class="field">Password
              <span class="inline-form"><input name="password" class="grow" minlength="6" required autocomplete="off">
              <button type="button" class="btn ghost" data-act="make-password">Make one for me</button></span>
            </label>
            <div class="field">Can they change things?${roleSwitch(draft.role, 'add')}
              <span class="muted small-text">${draft.role === 'viewer' ? 'Viewer: can look, can\'t change anything.' : 'Editor: can add and change things in the sections they see.'}</span></div>
            <div class="field">What they can see<div class="ticks">${boxes(esc, draft.sections, 'sections')}</div></div>
            <span><button class="btn primary">Add person</button></span>
          </form>
        </div>
        <div class="card">
          <h3>People who can sign in</h3>
          <ul class="people">${people.map(personRow).join('')}</ul>
        </div>`;

      const logTab = `
        <div class="card">
          <div class="panel-head">
            <h3>Activity</h3>
            <select data-act="log-filter">
              <option value="">Everyone</option>
              ${people.map(p => `<option value="${esc(p.id)}" ${logFilter === p.id ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}
            </select>
          </div>
          ${log.length ? `<ul class="log">${log.map(r => `
            <li class="log-row">
              <span class="log-when">${esc(when(r.at))}</span>
              <span class="log-who">${esc(r.who || 'Someone')}</span>
              <span class="log-what">${r.action === 'sign_in' ? '<span class="muted">signed in</span>'
                : (r.section ? `<span class="chip">${esc(Heartzig.cloud.sectionTitle(r.section))}</span> ` : '') + esc(r.detail || '')}</span>
            </li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>'}
          ${log.length >= logLimit ? '<button class="btn ghost" data-act="more">Show more</button>' : ''}
        </div>`;

      const macTab = `
        <div class="card">
          <h3>Copy this Mac's entries online</h3>
          <p class="muted">Before sign-ins, your entries were saved only on this Mac. This copies them online so everyone you add sees them.
          It replaces what's online for those sections. Your Mac's own copy stays where it is.</p>
          <button class="btn primary" data-act="mac-check">See what's on this Mac</button>
          <div data-mac></div>
        </div>`;

      view.innerHTML = `
        <div class="segmented admin-tabs">
          <button class="${tab === 'people' ? 'on' : ''}" data-tab="people">People</button>
          <button class="${tab === 'log' ? 'on' : ''}" data-tab="log">Activity</button>
          ${Heartzig.cloud.isLocal() ? `<button class="${tab === 'mac' ? 'on' : ''}" data-tab="mac">Copy from this Mac</button>` : ''}
        </div>
        ${msg}
        ${tab === 'people' ? peopleTab : tab === 'log' ? logTab : macTab}`;

      const redraw = () => Heartzig.redraw();
      const say = (text, tone) => { message = { text, tone }; redraw(); };
      const fail = e => say(esc(e.message || 'Something went wrong.'), 'error');
      const ticked = form => [...form.querySelectorAll('input[name="sections"]:checked')].map(i => i.value);

      view.onclick = async e => {
        const t = e.target.closest('[data-tab], [data-act], [data-role]');
        if (!t) return;
        if (t.dataset.tab) {
          tab = t.dataset.tab; message = null; editing = passwordFor = null;
          try { if (tab === 'log') await loadLog(); else if (tab === 'people') await loadPeople(); } catch (ex) { return fail(ex); }
          return redraw();
        }
        if (t.dataset.role) {
          const form = t.closest('form');
          if (t.dataset.for === 'add') { draft.sections = ticked(form); draft.role = t.dataset.role; }
          else draft.editRole = t.dataset.role;
          // keep what's typed
          const name = form.querySelector('[name="name"]').value;
          const pass = form.querySelector('[name="password"]');
          const passVal = pass ? pass.value : '';
          const editTicks = t.dataset.for === 'edit' ? ticked(form) : null;
          redraw();
          const again = view.querySelector(t.dataset.for === 'add' ? '[data-form="add-person"]' : '[data-form="edit-person"]');
          if (again) {
            again.querySelector('[name="name"]').value = name;
            if (pass && again.querySelector('[name="password"]')) again.querySelector('[name="password"]').value = passVal;
            if (editTicks) again.querySelectorAll('input[name="sections"]').forEach(i => { i.checked = editTicks.includes(i.value); });
          }
          return;
        }
        const act = t.dataset.act, id = t.dataset.id;
        const person = people.find(p => p.id === id);
        if (act === 'make-password') { t.closest('form').querySelector('[name="password"]').value = makePassword(); return; }
        if (act === 'edit') { editing = id; passwordFor = null; draft.editRole = null; message = null; return redraw(); }
        if (act === 'password') { passwordFor = id; editing = null; message = null; return redraw(); }
        if (act === 'cancel') { editing = passwordFor = null; draft.editRole = null; return redraw(); }
        if (act === 'remove' && person) {
          if (!confirm('Remove ' + person.display_name + '? They won\'t be able to sign in anymore. The band\'s entries stay.')) return;
          try { await Heartzig.cloud.callAdmin('remove', { id }); await loadPeople(); say(esc(person.display_name) + ' was removed.'); }
          catch (ex) { fail(ex); }
          return;
        }
        if (act === 'more') { logLimit += 100; try { await loadLog(); } catch (ex) { return fail(ex); } return redraw(); }
        if (act === 'mac-check') {
          const box = view.querySelector('[data-mac]');
          try {
            const found = await Heartzig.cloud.macSections();
            const ids = Object.keys(found);
            if (!ids.length) { box.innerHTML = '<p class="muted">There are no saved entries on this Mac to copy.</p>'; return; }
            box.innerHTML = `<p>Found entries for: <strong>${esc(ids.map(Heartzig.cloud.sectionTitle).join(', '))}</strong>.</p>
              <button class="btn primary" data-act="mac-copy">Copy them online</button>`;
          } catch (ex) { box.innerHTML = '<p class="form-error">' + esc(ex.message) + '</p>'; }
          return;
        }
        if (act === 'mac-copy') {
          if (!confirm('Copy this Mac\'s entries online? This replaces what\'s online for those sections.')) return;
          t.disabled = true;
          try {
            const found = await Heartzig.cloud.macSections();
            for (const [sid, data] of Object.entries(found)) await Heartzig.cloud.copyOnline(sid, data);
            say('Copied: ' + esc(Object.keys(found).map(Heartzig.cloud.sectionTitle).join(', ')) + '. Everyone you add will see these entries now.');
          } catch (ex) { fail(ex); }
        }
      };

      view.onchange = async e => {
        if (e.target.dataset.act === 'log-filter') {
          logFilter = e.target.value; logLimit = 100;
          try { await loadLog(); } catch (ex) { return fail(ex); }
          redraw();
        }
      };

      view.onsubmit = async e => {
        e.preventDefault();
        const form = e.target;
        const btn = form.querySelector('button.primary');
        if (btn) btn.disabled = true;
        try {
          if (form.dataset.form === 'add-person') {
            const name = form.querySelector('[name="name"]').value.trim(), password = form.querySelector('[name="password"]').value;
            await Heartzig.cloud.callAdmin('create', { name, password, role: draft.role, sections: ticked(form) });
            draft = { role: 'editor', sections: null };
            await loadPeople();
            say(`Added <strong>${esc(name)}</strong>. To sign in they use the profile name <strong>${esc(name)}</strong> and the password <strong class="mono">${esc(password)}</strong>. Send them both, plus this page's link.`);
          }
          if (form.dataset.form === 'edit-person') {
            const p = people.find(x => x.id === form.dataset.id);
            const body = { id: p.id, name: form.querySelector('[name="name"]').value.trim() };
            if (p.role !== 'admin') { body.role = draft.editRole || p.role; body.sections = ticked(form); }
            await Heartzig.cloud.callAdmin('update', body);
            editing = null; draft.editRole = null;
            await loadPeople();
            say('Saved the changes for ' + esc(body.name) + '.');
          }
          if (form.dataset.form === 'set-password') {
            const p = people.find(x => x.id === form.dataset.id);
            const password = form.querySelector('[name="password"]').value;
            await Heartzig.cloud.callAdmin('set_password', { id: p.id, password });
            passwordFor = null;
            say(`New password for <strong>${esc(p.display_name)}</strong>: <strong class="mono">${esc(password)}</strong>. Send it to them.`);
          }
        } catch (ex) {
          if (btn) btn.disabled = false;
          fail(ex);
        }
      };

      // First visit: fetch the list, then draw again.
      if (!loadedOnce) {
        loadedOnce = true;
        loadPeople().then(redraw).catch(fail);
      }
    },
  });
})();
