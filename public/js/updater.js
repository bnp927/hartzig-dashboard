// =====================================================================
//  UPDATE BUTTON
//
//  Shows the app's version at the bottom of the menu, and a gold
//  "Update" button when a newer version is on GitHub. Pressing it asks
//  server.py to download the new version and swap in the new files.
//  Your entries (the data folder) are never touched.
// =====================================================================

Heartzig.updater = (function () {
  'use strict';
  let box;
  let state = { current: '', latest: '', notes: '', available: false };

  function esc(v) { return Heartzig.util.esc(v); }

  function draw(message, tone) {
    if (!box) return;
    box.hidden = false;
    const version = state.current ? 'Version ' + esc(state.current) : '';
    if (state.available) {
      box.innerHTML = `
        <button class="btn primary update-btn" data-update="apply" title="${esc(state.notes || '')}">Update to ${esc(state.latest)}</button>
        ${state.notes ? `<span class="update-notes">${esc(state.notes)}</span>` : ''}
        ${message ? `<span class="update-msg" data-tone="${esc(tone || '')}">${esc(message)}</span>` : ''}
        <span class="update-version">${version}</span>`;
    } else {
      box.innerHTML = `
        <span class="update-version">${version}</span>
        <button class="link-btn update-check" data-update="check">Check for updates</button>
        ${message ? `<span class="update-msg" data-tone="${esc(tone || '')}">${esc(message)}</span>` : ''}`;
    }
  }

  async function check(quiet) {
    if (!quiet) draw('Checking…');
    try {
      const res = await fetch('/api/update/check', { cache: 'no-store' });
      const info = await res.json();
      if (!res.ok) throw new Error(info.error || 'Try again later.');
      state.current = info.current || state.current;
      if (!info.configured) { draw(quiet ? '' : 'Updates aren\'t set up yet.'); return; }
      state.latest = info.latest;
      state.notes = info.notes || '';
      state.available = !!info.available;
      draw(quiet || state.available ? '' : 'You\'re up to date.', 'ok');
    } catch (e) {
      draw(quiet ? 'Couldn\'t check for updates just now.' : (e.message || 'Couldn\'t reach GitHub. Try again later.'), 'error');
    }
  }

  async function waitForVersion(version) {
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 750));
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        const v = await res.json();
        if (v && v.version === version) return true;
      } catch (e) { /* server is restarting */ }
    }
    return false;
  }

  async function apply() {
    if (!confirm('Update the app to version ' + state.latest + '?\n\nYour entries stay exactly as they are.')) return;
    draw('Updating… please wait.');
    box.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      await Heartzig.saveNow();
      const res = await fetch('/api/update/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Try again later.');
      if (!result.updated) { state.available = false; draw('You\'re up to date.', 'ok'); return; }
      draw('Updated! Reloading…', 'ok');
      await waitForVersion(result.current);
      location.reload();
    } catch (e) {
      draw((e.message || 'The update didn\'t work.'), 'error');
    }
  }

  function init() {
    box = document.getElementById('updater');
    if (!box) return;
    box.onclick = e => {
      const btn = e.target.closest('[data-update]');
      if (!btn) return;
      if (btn.dataset.update === 'check') check(false);
      if (btn.dataset.update === 'apply') apply();
    };
    fetch('/api/version', { cache: 'no-store' })
      .then(r => r.json()).then(v => { state.current = v.version || ''; draw(''); })
      .catch(() => {});
    check(true);
  }

  return { init, check };
})();
