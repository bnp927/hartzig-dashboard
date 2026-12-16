// =====================================================================
//  LAUNCH PLAN  (tasks + timeline)
//
//  Saved data looks like:
//    { tasks: [ { id, title, due, phase, owner, done } ] }
//  "due" is a date like "2027-01-15" (or empty).
//
//  Adding a step: type it and press Return. The date, stage and
//  person stay picked, so you can add several in a row.
//  Changing a step: click its name to rename it, or Edit for the rest.
//  Pasting a whole timeline: "Paste a timeline" turns plain text into
//  steps (see parseTimeline below). It only adds; it never removes.
// =====================================================================

(function () {
  let editingId = null;   // which step has the full edit form open
  let renamingId = null;  // which step's name is being edited in place
  let filter = 'open';    // 'open' | 'all' | 'done'
  let showDetails = false;
  let justAddedId = null;
  // What's picked in the quick-add bar, kept between redraws.
  const draft = { due: '', phase: '', owner: '' };
  let pasteOpen = false;
  let pasteText = '';
  let addedMessage = '';

  // ---------------------------------------------------------------
  //  PASTE A TIMELINE
  //  Turns plain text into steps. Understands:
  //    - one step per line, with or without "-", "*", "•", "1." in front
  //    - "[ ]" / "[x]" checkboxes (x = already done)
  //    - dates anywhere in the line: 2027-01-15, 1/15, 1/15/27,
  //      Jan 15, January 15 2027, 15 Jan, Week of Jan 15
  //    - headings become stages: lines ending in ":", "# Heading",
  //      or SHORT ALL-CAPS lines. A heading that's a date or month
  //      ("January", "Week of Jan 5:") gives that date to the steps under it.
  //    - "@Name" sets who's on it
  // ---------------------------------------------------------------
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const WEEKDAY_RE = '(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\\.?,?\\s+)?';
  const DATE_PATTERNS = [
    { re: new RegExp('\\b' + WEEKDAY_RE + '(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b', 'i'), get: m => [+m[1], +m[2], +m[3]] },
    { re: new RegExp('\\b' + WEEKDAY_RE + '(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?\\b', 'i'), get: m => [m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null, +m[1], +m[2]] },
    { re: new RegExp('\\b' + WEEKDAY_RE + MONTH_RE + '\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b', 'i'), get: m => [m[3] ? +m[3] : null, monthNum(m[1]), +m[2]] },
    { re: new RegExp('\\b' + WEEKDAY_RE + '(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MONTH_RE + '(?:,?\\s+(\\d{4}))?\\b', 'i'), get: m => [m[3] ? +m[3] : null, monthNum(m[2]), +m[1]] },
    { re: new RegExp('\\b' + MONTH_RE + '(?:\\s+(\\d{4}))?\\b', 'i'), get: m => [m[2] ? +m[2] : null, monthNum(m[1]), 1], monthOnly: true },
  ];
  function monthNum(word) { return MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1; }

  function isoFrom(y, m, d, todayIso) {
    if (!m || m > 12 || !d || d > 31) return '';
    const t = todayIso.split('-').map(Number);
    let year = y;
    if (!year) {
      // No year given: use this year, unless that's more than 2 months ago.
      year = t[0];
      const guess = new Date(year, m - 1, d);
      const now = new Date(t[0], t[1] - 1, t[2]);
      if ((now - guess) / 86400000 > 60) year += 1;
    }
    const check = new Date(year, m - 1, d);
    if (check.getMonth() !== m - 1) return '';
    return year + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  // Find a date in a piece of text. Returns { iso, rest, monthOnly } or null.
  function findDate(text, todayIso, allowMonthOnly) {
    for (const p of DATE_PATTERNS) {
      if (p.monthOnly && !allowMonthOnly) continue;
      const m = text.match(p.re);
      if (!m) continue;
      // A month word inside a normal sentence ("may") only counts when it's alone-ish.
      if (p.monthOnly && /^may$/i.test(m[1]) && text.trim().toLowerCase() !== 'may') continue;
      const [y, mo, d] = p.get(m);
      const iso = isoFrom(y, mo, d, todayIso);
      if (!iso) continue;
      let rest = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
      rest = rest.replace(/\b(week of|by|due|on|before|until)\s*$/i, ' ')
        .replace(/^\s*(week of)\b/i, ' ');
      return { iso, rest, monthOnly: !!p.monthOnly };
    }
    return null;
  }

  function tidy(text) {
    return text
      .replace(/\*\*|__|`/g, '')
      .replace(/\(\s*\)/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-–—:|,.()]+/, '')
      .replace(/[\s\-–—:|,(]+$/, '')
      .replace(/\b(due|by|on|until|before)\s*$/i, '')
      .trim();
  }

  function parseTimeline(text, todayIso) {
    const steps = [];
    let phase = '';
    let dateContext = '';
    String(text || '').split(/\r?\n/).forEach(raw => {
      let line = raw.replace(/\t/g, ' ').trim();
      if (!line || /^[-=_*~]{3,}$/.test(line)) return;

      const bullet = /^([-*•–—+>]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/.test(line);
      line = line.replace(/^([-*•–—+>]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/, '');
      let done = false;
      const box = line.match(/^\[( |x|X|✓)?\]\s*/);
      if (box) { done = !!box[1] && box[1] !== ' '; line = line.slice(box[0].length); }
      line = line.replace(/\s*(\((done|finished)\)|\[done\]|[✅✔☑✓])\s*/gi, () => { done = true; return ' '; }).trim();

      const plain = line.replace(/\*\*|__/g, '').trim();
      const letters = plain.replace(/[^a-zA-Z]/g, '');
      const isHeading = !box && (
        /^#{1,6}\s/.test(line) ||
        (/:$/.test(plain) && plain.length <= 60) ||
        (!bullet && letters.length >= 3 && letters === letters.toUpperCase() && plain.length <= 40) ||
        (!bullet && /^\*\*[^*]+\*\*$/.test(line))
      );
      if (isHeading) {
        const head = plain.replace(/^#+\s*/, '').replace(/:$/, '').trim();
        const found = findDate(head, todayIso, true);
        if (found) {
          dateContext = found.iso;
          const leftover = tidy(found.rest);
          phase = leftover && !/^(week|month)s?$/i.test(leftover) ? titleCase(leftover) : phase;
        } else {
          phase = titleCase(head);
          dateContext = '';
        }
        return;
      }

      let owner = '';
      line = line.replace(/(^|\s)@([A-Za-z][\w'-]*)/, (_, sp, name) => { owner = name; return sp; });
      const found = findDate(line, todayIso, false);
      let title = tidy(found ? found.rest : line);
      if (!title) return;
      title = title.charAt(0).toUpperCase() + title.slice(1);
      steps.push({ title, due: found ? found.iso : dateContext, phase, owner, done });
    });
    return steps;
  }

  function titleCase(s) {
    return s === s.toUpperCase() ? s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : s;
  }

  Heartzig.parseTimeline = parseTimeline;

  function addDays(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const DATE_SHORTCUTS = [
    ['Today', () => addDays(0)],
    ['Next week', () => addDays(7)],
    ['In 2 weeks', () => addDays(14)],
    ['In a month', () => addDays(30)],
    ['No date', () => ''],
  ];

  function list(ctx) {
    if (!Array.isArray(ctx.data.tasks)) ctx.data.tasks = [];
    return ctx.data.tasks;
  }

  function sorted(tasks) {
    return tasks.slice().sort((a, b) => {
      if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
      if (a.due) return -1;
      if (b.due) return 1;
      return (a.created || 0) - (b.created || 0);
    });
  }

  function isOverdue(t, util) {
    return !t.done && t.due && util.daysUntil(t.due) < 0;
  }

  function uniqueValues(tasks, key) {
    return [...new Set(tasks.map(t => String(t[key] || '').trim()).filter(Boolean))].sort();
  }

  function readForm(form) {
    const f = new FormData(form);
    return {
      title: String(f.get('title') || '').trim(),
      due: String(f.get('due') || ''),
      phase: String(f.get('phase') || '').trim(),
      owner: String(f.get('owner') || '').trim(),
    };
  }

  function dateBlock(t, ctx) {
    if (!t.due) return '<div class="tl-date none"><span class="tl-day">–</span><span class="tl-mon">No date</span></div>';
    const d = ctx.util.parseDate(t.due);
    return `<div class="tl-date"><span class="tl-day">${d.getDate()}</span><span class="tl-mon">${d.toLocaleDateString('en-US', { month: 'short' })}</span></div>`;
  }

  function row(t, ctx) {
    const { esc, whenText, fmtDate } = ctx.util;
    if (editingId === t.id) {
      return `
        <li class="tl-item editing">
          ${dateBlock(t, ctx)}
          <div class="tl-rail"><span class="tl-node"></span></div>
          <form class="tl-card inline-form" data-form="edit" data-id="${esc(t.id)}">
            <input name="title" class="grow" value="${esc(t.title || '')}" required aria-label="Step">
            <input name="due" type="date" value="${esc(t.due || '')}" aria-label="Due date">
            <input name="phase" list="phase-list" placeholder="Stage" value="${esc(t.phase || '')}" aria-label="Stage">
            <input name="owner" list="owner-list" placeholder="Who" value="${esc(t.owner || '')}" aria-label="Who's on it">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    const overdue = isOverdue(t, ctx.util);
    const title = renamingId === t.id
      ? `<input class="rename" data-rename="${esc(t.id)}" value="${esc(t.title)}" aria-label="Step name">`
      : `<button class="tl-title" data-action="rename" data-id="${esc(t.id)}" title="Click to rename">${esc(t.title)}</button>`;
    return `
      <li class="tl-item${t.done ? ' done' : ''}${overdue ? ' overdue' : ''}${t.id === justAddedId ? ' just-added' : ''}">
        ${dateBlock(t, ctx)}
        <div class="tl-rail">
          <label class="tl-node" title="${t.done ? 'Mark as not done' : 'Mark as done'}">
            <input type="checkbox" data-action="toggle" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="Done">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5l2.5 2.5L12 5.5"/></svg>
          </label>
        </div>
        <div class="tl-card">
          <div class="tl-main">
            ${title}
            <div class="tl-meta">
              ${t.due ? `<span class="${overdue ? 'danger' : ''}" title="${esc(fmtDate(t.due))}">${overdue ? 'Overdue · ' : ''}${esc(whenText(t.due))}</span>` : ''}
              ${t.owner ? `<span class="chip">${esc(t.owner)}</span>` : ''}
              ${t.done && t.doneAt ? `<span class="muted">Done ${esc(fmtDate(t.doneAt, { month: 'short', day: 'numeric' }))}</span>` : ''}
            </div>
          </div>
          <div class="row-actions">
            <button class="icon-btn" data-action="edit" data-id="${esc(t.id)}">Edit</button>
            <button class="icon-btn danger" data-action="delete" data-id="${esc(t.id)}">Delete</button>
          </div>
        </div>
      </li>`;
  }

  // Group steps by stage, stages in the order their steps come up.
  function groupByStage(shown, all) {
    const groups = [];
    shown.forEach(t => {
      const key = (t.phase || '').trim() || 'No stage yet';
      let g = groups.find(x => x.key === key);
      if (!g) { g = { key, items: [] }; groups.push(g); }
      g.items.push(t);
    });
    groups.forEach(g => {
      const inStage = all.filter(t => ((t.phase || '').trim() || 'No stage yet') === g.key);
      g.total = inStage.length;
      g.done = inStage.filter(t => t.done).length;
    });
    // "No stage yet" goes last; the rest keep timeline order.
    return groups.filter(g => g.key !== 'No stage yet').concat(groups.filter(g => g.key === 'No stage yet'));
  }

  Heartzig.addSection({
    id: 'tasks',
    title: 'Launch Plan',
    icon: 'tasks',
    defaultData: () => ({ tasks: [] }),

    render(view, ctx) {
      const { esc, uid } = ctx.util;
      const tasks = list(ctx);
      const total = tasks.length;
      const doneCount = tasks.filter(t => t.done).length;
      const pct = total ? Math.round((doneCount / total) * 100) : 0;
      const owners = uniqueValues(tasks, 'owner');

      const shown = sorted(tasks).filter(t => filter === 'all' || (filter === 'done' ? t.done : !t.done));

      const groups = groupByStage(shown, tasks);

      const phases = ['Prep', 'Branding', 'Content', 'Launch', 'After launch'].concat(uniqueValues(tasks, 'phase'))
        .filter((v, i, a) => a.indexOf(v) === i);

      view.innerHTML = `
        <div class="card quick-add">
          <form class="inline-form" data-form="add">
            <input name="title" class="grow big" placeholder="Add a step, then press Return" autocomplete="off" aria-label="New step">
            <input name="due" type="date" value="${esc(draft.due)}" aria-label="Due date">
            <input name="phase" type="hidden" value="${esc(draft.phase)}">
            <input name="owner" type="hidden" value="${esc(draft.owner)}">
            <button class="btn primary" type="submit">Add</button>
          </form>
          <div class="quick-row">
            <span class="quick-label">When</span>
            ${DATE_SHORTCUTS.map(([label, fn]) => {
              const value = fn();
              return `<button type="button" class="pill${draft.due === value ? ' on' : ''}" data-action="pick-date" data-value="${esc(value)}">${esc(label)}</button>`;
            }).join('')}
            <button type="button" class="link-btn" data-action="details">${showDetails ? 'Hide stage and who' : '+ Stage and who'}</button>
            <button type="button" class="link-btn paste-link" data-action="paste">${pasteOpen ? 'Close paste box' : 'Paste a timeline'}</button>
          </div>
          ${showDetails ? `
            <div class="quick-row">
              <span class="quick-label">Stage</span>
              ${phases.map(p => `<button type="button" class="pill${draft.phase === p ? ' on' : ''}" data-action="pick-phase" data-value="${esc(p)}">${esc(p)}</button>`).join('')}
            </div>
            <div class="quick-row">
              <span class="quick-label">Who</span>
              ${owners.map(o => `<button type="button" class="pill${draft.owner === o ? ' on' : ''}" data-action="pick-owner" data-value="${esc(o)}">${esc(o)}</button>`).join('')}
              <input class="small" data-draft="owner" placeholder="New name" value="${esc(owners.includes(draft.owner) ? '' : draft.owner)}" aria-label="Who's on it">
            </div>` : ''}
          ${pasteOpen ? `
            <div class="paste-box">
              <p class="muted small-text paste-help">Paste your whole timeline: one step per line. Dates like <strong>Jan 5</strong> or <strong>1/5</strong> are picked up, and lines ending in a colon (like <strong>Branding:</strong>) become stages. You'll see a preview before anything is added.</p>
              <textarea data-paste placeholder="Branding:&#10;- Design logo by Dec 20&#10;- Buy domain&#10;Launch:&#10;- Launch party Feb 1" aria-label="Paste your timeline">${esc(pasteText)}</textarea>
              <div data-paste-preview></div>
            </div>` : ''}
          ${addedMessage ? `<p class="paste-done">${esc(addedMessage)}</p>` : ''}
          <datalist id="phase-list">${phases.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
          <datalist id="owner-list">${owners.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
        </div>

        <div class="card">
          <div class="progress-head">
            <div><span class="big-num">${doneCount}</span><span class="muted"> of ${total} steps done</span></div>
            <div class="segmented" role="group" aria-label="Show">
              ${[['open', 'To do'], ['all', 'All'], ['done', 'Done']].map(([k, l]) =>
                `<button class="${filter === k ? 'on' : ''}" data-action="filter" data-filter="${k}">${l}</button>`).join('')}
            </div>
          </div>
          <div class="progress"><span style="width:${pct}%"></span></div>

          ${groups.length ? groups.map(g => `
            <div class="tl-stage">
              <div class="tl-stage-head">
                <h4>${esc(g.key)}</h4>
                <span class="muted small-text">${g.done} of ${g.total} done</span>
                <span class="mini-progress"><span style="width:${g.total ? Math.round(g.done / g.total * 100) : 0}%"></span></span>
              </div>
              <ul class="timeline">${g.items.map(t => row(t, ctx)).join('')}</ul>
            </div>
          `).join('') : `
            <div class="empty">
              ${total === 0
                ? '<p><strong>No steps yet.</strong></p><p class="muted">Type your first step in the box above and press Return.</p>'
                : '<p class="muted">Nothing to show here. Try another filter.</p>'}
            </div>`}
        </div>
      `;

      const quickInput = () => view.querySelector('[data-form="add"] [name="title"]');
      const redrawKeepingText = () => {
        const typed = quickInput() ? quickInput().value : '';
        ctx.refresh();
        const input = quickInput();
        if (input) { input.value = typed; input.focus(); }
      };

      // ---- paste a timeline: live preview
      const drawPreview = () => {
        const box = view.querySelector('[data-paste-preview]');
        if (!box) return;
        const steps = parseTimeline(pasteText, ctx.util.today());
        if (!pasteText.trim()) { box.innerHTML = ''; return; }
        if (!steps.length) { box.innerHTML = '<p class="muted small-text">No steps found yet. Put each step on its own line.</p>'; return; }
        box.innerHTML = `
          <ul class="paste-preview">${steps.map(st => `
            <li>
              <span class="grow">${st.done ? '✓ ' : ''}${esc(st.title)}</span>
              <span class="muted small-text">${st.due ? esc(ctx.util.fmtDate(st.due, { month: 'short', day: 'numeric', year: 'numeric' })) : 'No date'}</span>
              ${st.phase ? `<span class="chip">${esc(st.phase)}</span>` : ''}
              ${st.owner ? `<span class="chip outline">${esc(st.owner)}</span>` : ''}
            </li>`).join('')}
          </ul>
          <div class="paste-actions">
            <button type="button" class="btn primary" data-action="paste-add">Add ${steps.length} step${steps.length === 1 ? '' : 's'}</button>
            <button type="button" class="btn ghost" data-action="paste-clear">Clear</button>
            <span class="muted small-text">Your current steps stay as they are.</span>
          </div>`;
      };
      drawPreview();
      addedMessage = '';

      // Put the cursor in the in-place rename box if one is open.
      const renameBox = view.querySelector('[data-rename]');
      if (renameBox) { renameBox.focus(); renameBox.select(); }

      const finishRename = save => {
        const box = view.querySelector('[data-rename]');
        if (!box || !renamingId) return;
        const t = tasks.find(x => x.id === box.dataset.rename);
        const value = box.value.trim();
        renamingId = null;
        if (save && t && value) t.title = value;
        ctx.refresh();
      };

      // ---- pressing Return in a form
      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const vals = readForm(form);
        if (!vals.title) { if (form.dataset.form === 'add' && quickInput()) quickInput().focus(); return; }
        if (form.dataset.form === 'add') {
          const t = Object.assign({ id: uid(), done: false, created: Date.now() }, vals);
          tasks.push(t);
          justAddedId = t.id;
          draft.due = vals.due;
          if (filter === 'done') filter = 'open';
          ctx.refresh();
          if (quickInput()) quickInput().focus();
        } else {
          const t = tasks.find(x => x.id === form.dataset.id);
          if (t) Object.assign(t, vals);
          editingId = null;
          ctx.refresh();
        }
      };

      // ---- clicks
      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn || btn.dataset.action === 'toggle') return;
        const { action, id, value } = btn.dataset;
        if (action === 'pick-date') { draft.due = value; return redrawKeepingText(); }
        if (action === 'pick-phase') { draft.phase = draft.phase === value ? '' : value; return redrawKeepingText(); }
        if (action === 'pick-owner') { draft.owner = draft.owner === value ? '' : value; return redrawKeepingText(); }
        if (action === 'details') { showDetails = !showDetails; return redrawKeepingText(); }
        if (action === 'paste') {
          pasteOpen = !pasteOpen;
          ctx.refresh();
          const ta = view.querySelector('[data-paste]');
          if (ta) ta.focus();
          return;
        }
        if (action === 'paste-clear') { pasteText = ''; ctx.refresh(); const ta = view.querySelector('[data-paste]'); if (ta) ta.focus(); return; }
        if (action === 'paste-add') {
          const steps = parseTimeline(pasteText, ctx.util.today());
          const now = Date.now();
          steps.forEach((st, i) => tasks.push({
            id: uid(), title: st.title, due: st.due, phase: st.phase, owner: st.owner,
            done: st.done, doneAt: st.done ? ctx.util.today() : null, created: now + i,
          }));
          addedMessage = 'Added ' + steps.length + ' step' + (steps.length === 1 ? '' : 's') + ' to your launch plan.';
          pasteText = '';
          pasteOpen = false;
          filter = 'all';
          return ctx.refresh();
        }
        if (action === 'filter') { filter = btn.dataset.filter; ctx.refresh(); }
        if (action === 'rename') { renamingId = id; editingId = null; ctx.refresh(); }
        if (action === 'edit') { editingId = id; renamingId = null; ctx.refresh(); }
        if (action === 'cancel') { editingId = null; ctx.refresh(); }
        if (action === 'delete') {
          const t = tasks.find(x => x.id === id);
          if (t && confirm('Delete “' + t.title + '”?')) {
            tasks.splice(tasks.indexOf(t), 1);
            ctx.refresh();
          }
        }
      };

      // ---- keys: Return/Escape in the rename box, Return in the "new name" box
      view.onkeydown = e => {
        const ds = e.target.dataset || {};
        if (ds.rename) {
          if (e.key === 'Enter') { e.preventDefault(); finishRename(true); }
          if (e.key === 'Escape') { e.preventDefault(); finishRename(false); }
        }
        if (ds.draft === 'owner' && e.key === 'Enter') {
          e.preventDefault();
          view.querySelector('[data-form="add"]').requestSubmit();
        }
      };
      // Clicking away from the rename box saves it.
      view.onfocusout = e => {
        if (e.target.dataset && e.target.dataset.rename) finishRename(true);
      };

      // ---- typing in the quick-add date or "new name" boxes
      view.oninput = e => {
        if (e.target.dataset.paste !== undefined) { pasteText = e.target.value; drawPreview(); return; }
        if (e.target.closest('[data-form="add"]') && e.target.name === 'due') draft.due = e.target.value;
        if (e.target.dataset.draft === 'owner') {
          draft.owner = e.target.value.trim();
          const hidden = view.querySelector('[data-form="add"] [name="owner"]');
          if (hidden) hidden.value = draft.owner;
        }
      };

      view.onchange = e => {
        if (e.target.dataset.action !== 'toggle') return;
        const t = tasks.find(x => x.id === e.target.dataset.id);
        if (t) { t.done = e.target.checked; t.doneAt = t.done ? ctx.util.today() : null; }
        ctx.refresh();
      };

      justAddedId = null; // only highlight a new step once
    },

    // ---- tiles on the Home page
    homeCards(ctx) {
      const tasks = list(ctx);
      const done = tasks.filter(t => t.done).length;
      const open = sorted(tasks).filter(t => !t.done);
      const overdue = open.filter(t => isOverdue(t, ctx.util)).length;
      const next = open.find(t => t.due) || open[0];
      const cards = [{
        label: 'Launch plan',
        value: tasks.length ? done + ' / ' + tasks.length : '0',
        detail: tasks.length ? Math.round((done / tasks.length) * 100) + '% done' : 'No steps yet',
      }];
      cards.push({
        label: 'Next step',
        value: next ? next.title : 'All clear',
        detail: next && next.due ? ctx.util.whenText(next.due) : '',
        tone: 'text',
      });
      if (overdue) cards.push({ label: 'Overdue', value: String(overdue), detail: overdue === 1 ? 'step is late' : 'steps are late', tone: 'danger' });
      return cards;
    },

    // ---- bigger box on the Home page
    homePanel(el, ctx) {
      const { esc, whenText } = ctx.util;
      const open = sorted(list(ctx)).filter(t => !t.done).slice(0, 5);
      el.innerHTML = open.length
        ? '<ul class="mini-list">' + open.map(t => `
            <li>
              <span>${esc(t.title)}</span>
              <span class="${isOverdue(t, ctx.util) ? 'danger' : 'muted'}">${t.due ? esc(whenText(t.due)) : ''}</span>
            </li>`).join('') + '</ul>'
        : '<p class="muted">Nothing open. Add your launch steps in Launch Plan.</p>';
    },
  });
})();
