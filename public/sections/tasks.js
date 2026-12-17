// =====================================================================
//  LAUNCH PLAN  (tasks + timeline)
//
//  Saved data looks like:
//    { tasks: [ { id, title, note, label, due, phase, owner, done, order } ],
//      lastPaste: { ids, removed, at } }
//  "due" is a date like "2027-01-15" (or empty). "label" is something
//  like "Day 3" from a pasted plan. "order" keeps steps in the order
//  you pasted or arranged them.
//
//  Adding a step: type it and press Return. The date, stage and
//  person stay picked, so you can add several in a row.
//  Changing a step: click its name to rename it, or Edit for the rest.
//  Pasting a whole timeline: "Paste a timeline" turns plain text into
//  steps (see parseTimeline below). You can add them to what's there,
//  or replace everything. "Undo last paste" puts things back.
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
  let selecting = false;          // select mode: tick steps to delete or move
  const picked = new Set();       // ids ticked in select mode
  let renamingStage = null;       // stage name being renamed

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
      const after = text.slice(m.index + m[0].length).replace(/^\s*(?:[-–—]|to)\s*(?:\d{1,2}(?:\/\d{1,2})?|\w+\.?\s+\d{1,2})\b/i, '');
      let rest = text.slice(0, m.index) + ' ' + after;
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

  // Pull a "Day 3:" / "Week 2 -" / "Step 4." label off the front of a step.
  const LABEL_RE = /^((?:day|week|step|part|phase|month)\s+\d{1,3}[a-z]?)\s*[:.\-–—)]\s*/i;

  // Long lines become a short title plus a note with the rest.
  function splitTitle(text) {
    let title = text.trim();
    let note = '';
    // Starts with a quoted phrase: "Guess the song," a few seconds of audio
    let m = title.match(/^["“]([^"”]{2,60}?)(?:,["”]|["”],)\s+(.+)$/);
    if (m) return { title: m[1].replace(/[,.]$/, ''), note: m[2] };
    // "A welcome message, pinned: the rest" or "10–15-second clips: the rest"
    m = title.match(/^([^:"“]{3,60}?):\s+(.+)$/);
    if (m && !/^\d{1,2}$/.test(m[1])) return { title: m[1], note: m[2] };
    // First sentence is the title: "Launch. Announce the band…"
    m = title.match(/^(.{2,80}?[^A-Z\s.][.!?])\s+(["“A-Z0-9].+)$/);
    if (m) { title = m[1]; note = m[2]; }
    // Still very long: break at the first comma or dash.
    if (title.length > 70) {
      const cut = title.slice(0, 70).search(/,\s|\s[-–—]\s(?=\S)/);
      if (cut >= 6) {
        const rest = title.slice(cut).replace(/^[,\s\-–—]+/, '');
        note = rest + (note ? ' ' + note : '');
        title = title.slice(0, cut);
      }
    }
    return { title, note };
  }

  function cleanTitle(t) {
    t = t.replace(/[.;,]+$/, '').trim();
    if (/^["“][^"”]*["”]$/.test(t)) t = t.slice(1, -1).trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  }

  function parseTimeline(text, todayIso) {
    const steps = [];
    let phase = '';
    let dateContext = '';
    const lines = String(text || '').split(/\r?\n/);
    let lastIndent = 0;
    lines.forEach(raw => {
      const indent = (raw.match(/^[ \t]*/)[0] || '').replace(/\t/g, '    ').length;
      let line = raw.replace(/\t/g, ' ').trim();
      if (!line || /^[-=_*~]{3,}$/.test(line)) return;

      const bullet = /^([-*•–—+>▪◦]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/.test(line);
      line = line.replace(/^([-*•–—+>▪◦]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/, '');
      let done = false;
      const box = line.match(/^\[( |x|X|✓)?\]\s*/);
      if (box) { done = !!box[1] && box[1] !== ' '; line = line.slice(box[0].length); }
      line = line.replace(/\s*(\((done|finished)\)|\[done\]|[✅✔☑✓])\s*/gi, () => { done = true; return ' '; }).trim();

      const plain = line.replace(/\*\*|__/g, '').trim();
      const letters = plain.replace(/[^a-zA-Z]/g, '');
      const prev = steps[steps.length - 1];

      // "Due: Jan 5" or "Who: Sam" on its own line belongs to the step above.
      const field = plain.match(/^(due|date|when|by|who|owner|assigned to)\s*:\s*(.+)$/i);
      if (prev && field) {
        if (/^(who|owner|assigned to)$/i.test(field[1])) prev.owner = field[2].replace(/^@/, '').trim();
        else { const f = findDate(field[2], todayIso, false); if (f) prev.due = f.iso; }
        return;
      }

      // A more-indented line under a step is extra detail for that step.
      if (prev && indent > lastIndent && indent >= 2 && !/:$/.test(plain)) {
        prev.note = (prev.note ? prev.note + ' ' : '') + cleanNote(tidy(plain));
        return;
      }
      const isHeading = !box && !LABEL_RE.test(plain) && (
        /^#{1,6}\s/.test(line) ||
        (/:$/.test(plain) && plain.length <= 110) ||
        (!bullet && letters.length >= 3 && letters === letters.toUpperCase() && plain.length <= 40) ||
        (!bullet && /^\*\*[^*]+\*\*:?$/.test(line))
      );
      if (isHeading) {
        const head = plain.replace(/^#+\s*/, '').replace(/:$/, '').trim();
        const found = findDate(head, todayIso, true);
        if (found) {
          dateContext = found.iso;
          const leftover = tidy(found.rest);
          phase = leftover && !/^(week|month)s?$/i.test(leftover) ? titleCase(leftover) : phase;
        } else {
          phase = shortStage(titleCase(head));
          dateContext = '';
        }
        lastIndent = indent;
        return;
      }
      lastIndent = indent;

      let label = '';
      line = line.replace(/\*\*|__/g, '');
      const lm = line.match(LABEL_RE);
      if (lm) { label = lm[1].replace(/\s+/g, ' ').replace(/^\w/, c => c.toUpperCase()); line = line.slice(lm[0].length); }

      let owner = '';
      line = line.replace(/(^|\s)@([A-Za-z][\w'-]*)/, (_, sp, name) => { owner = name; return sp; });
      const found = findDate(line, todayIso, false);
      const body = tidy(found ? found.rest : line);
      if (!body) return;
      const parts = splitTitle(body);
      const title = cleanTitle(parts.title);
      if (!title) return;
      const note = parts.note ? cleanNote(parts.note) : '';
      steps.push({ title, note, label, due: found ? found.iso : dateContext, phase, owner, done });
    });
    return steps;
  }

  // Very long section names get cut at the first comma.
  function shortStage(h) {
    if (h.length <= 45) return h;
    const cut = h.indexOf(', ');
    return cut > 10 ? h.slice(0, cut) : h;
  }

  function cleanNote(n) {
    n = n.trim();
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : '';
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
    const tasks = ctx.data.tasks;
    // Older saved steps have no order yet: give them one, by date then when added.
    if (tasks.some(t => typeof t.order !== 'number')) {
      byDate(tasks).forEach((t, i) => { if (typeof t.order !== 'number') t.order = i; });
      // keep any existing orders unique
      inOrder(tasks).forEach((t, i) => { t.order = i; });
    }
    return tasks;
  }

  function byDate(tasks) {
    return tasks.slice().sort((a, b) => {
      if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
      if (a.due && !b.due) return -1;
      if (b.due && !a.due) return 1;
      return (a.created || 0) - (b.created || 0);
    });
  }

  function inOrder(tasks) {
    return tasks.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  // What's next, for Home: dated steps soonest first, then the rest in order.
  function sorted(tasks) {
    const dated = byDate(tasks.filter(t => t.due));
    return dated.concat(inOrder(tasks.filter(t => !t.due)));
  }

  function stageOf(t) { return (t.phase || '').trim() || 'No stage yet'; }

  function renumber(tasks) { inOrder(tasks).forEach((t, i) => { t.order = i; }); }

  // Where a new step goes: in its stage, before the first later-dated step.
  function orderForNew(tasks, step) {
    const all = inOrder(tasks);
    const same = all.filter(t => stageOf(t) === stageOf(step));
    let before = null;
    if (step.due) before = same.find(t => t.due && t.due > step.due) || null;
    if (before) {
      all.forEach(t => { if (t.order >= before.order) t.order += 1; });
      return before.order - 1;
    }
    const last = same.length ? same[same.length - 1] : all[all.length - 1];
    const at = last ? last.order + 1 : 0;
    all.forEach(t => { if (t.order >= at) t.order += 1; });
    return at;
  }

  function isOverdue(t, util) {
    return !t.done && t.due && util.daysUntil(t.due) < 0;
  }

  function uniqueValues(tasks, key) {
    return [...new Set(tasks.map(t => String(t[key] || '').trim()).filter(Boolean))].sort();
  }

  function readForm(form) {
    const f = new FormData(form);
    const out = {
      title: String(f.get('title') || '').trim(),
      due: String(f.get('due') || ''),
      phase: String(f.get('phase') || '').trim(),
      owner: String(f.get('owner') || '').trim(),
    };
    if (f.has('note')) out.note = String(f.get('note') || '').trim();
    if (f.has('label')) out.label = String(f.get('label') || '').trim();
    return out;
  }

  function dateBlock(t, ctx) {
    if (t.due) {
      const d = ctx.util.parseDate(t.due);
      return `<div class="tl-date"><span class="tl-day">${d.getDate()}</span><span class="tl-mon">${d.toLocaleDateString('en-US', { month: 'short' })}</span></div>`;
    }
    if (t.label) {
      const m = t.label.match(/^(\w+)\s+(\S+)$/);
      return m
        ? `<div class="tl-date label"><span class="tl-mon">${ctx.util.esc(m[1])}</span><span class="tl-day">${ctx.util.esc(m[2])}</span></div>`
        : `<div class="tl-date label"><span class="tl-mon">${ctx.util.esc(t.label)}</span></div>`;
    }
    return '<div class="tl-date none"></div>';
  }

  function row(t, ctx, pos) {
    const { esc, whenText, fmtDate } = ctx.util;
    if (editingId === t.id) {
      return `
        <li class="tl-item editing">
          ${dateBlock(t, ctx)}
          <div class="tl-rail"><span class="tl-node"></span></div>
          <form class="tl-card edit-form" data-form="edit" data-id="${esc(t.id)}">
            <input name="title" class="grow" value="${esc(t.title || '')}" required aria-label="Step" placeholder="Step">
            <textarea name="note" rows="2" placeholder="Notes (optional)" aria-label="Notes">${esc(t.note || '')}</textarea>
            <div class="inline-form">
              <input name="due" type="date" value="${esc(t.due || '')}" aria-label="Due date">
              <input name="label" placeholder="Label, like Day 1" value="${esc(t.label || '')}" aria-label="Label">
              <input name="phase" list="phase-list" placeholder="Stage" value="${esc(t.phase || '')}" aria-label="Stage">
              <input name="owner" list="owner-list" placeholder="Who" value="${esc(t.owner || '')}" aria-label="Who's on it">
            </div>
            <div class="inline-form">
              <button class="btn primary" type="submit">Save</button>
              <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
            </div>
          </form>
        </li>`;
    }
    const overdue = isOverdue(t, ctx.util);
    const title = renamingId === t.id
      ? `<input class="rename" data-rename="${esc(t.id)}" value="${esc(t.title)}" aria-label="Step name">`
      : `<button class="tl-title" data-action="rename" data-id="${esc(t.id)}" title="Click to rename">${esc(t.title)}</button>`;
    const node = selecting
      ? `<label class="tl-node pick${picked.has(t.id) ? ' on' : ''}" title="Select">
           <input type="checkbox" data-action="pick" data-id="${esc(t.id)}" ${picked.has(t.id) ? 'checked' : ''} aria-label="Select">
           <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5l2.5 2.5L12 5.5"/></svg>
         </label>`
      : `<label class="tl-node" title="${t.done ? 'Mark as not done' : 'Mark as done'}">
           <input type="checkbox" data-action="toggle" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="Done">
           <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5l2.5 2.5L12 5.5"/></svg>
         </label>`;
    return `
      <li class="tl-item${t.done ? ' done' : ''}${overdue ? ' overdue' : ''}${t.id === justAddedId ? ' just-added' : ''}${selecting && picked.has(t.id) ? ' picked' : ''}">
        ${dateBlock(t, ctx)}
        <div class="tl-rail">${node}</div>
        <div class="tl-card">
          <div class="tl-main">
            ${title}
            ${t.note ? `<p class="tl-note">${esc(t.note)}</p>` : ''}
            <div class="tl-meta">
              ${t.due ? `<span class="${overdue ? 'danger' : ''}" title="${esc(fmtDate(t.due))}">${overdue ? 'Overdue · ' : ''}${esc(whenText(t.due))}</span>` : ''}
              ${t.owner ? `<span class="chip">${esc(t.owner)}</span>` : ''}
              ${t.done && t.doneAt ? `<span class="muted">Done ${esc(fmtDate(t.doneAt, { month: 'short', day: 'numeric' }))}</span>` : ''}
            </div>
          </div>
          ${selecting ? '' : `
          <div class="row-actions">
            <button class="icon-btn" data-action="up" data-id="${esc(t.id)}" title="Move up" ${pos.first ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button class="icon-btn" data-action="down" data-id="${esc(t.id)}" title="Move down" ${pos.last ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button class="icon-btn" data-action="edit" data-id="${esc(t.id)}">Edit</button>
            <button class="icon-btn danger" data-action="delete" data-id="${esc(t.id)}">Delete</button>
          </div>`}
        </div>
      </li>`;
  }

  // Group steps by stage, stages in the order their first step comes.
  function groupByStage(shown, all) {
    const groups = [];
    shown.forEach(t => {
      const key = stageOf(t);
      let g = groups.find(x => x.key === key);
      if (!g) { g = { key, items: [] }; groups.push(g); }
      g.items.push(t);
    });
    groups.forEach(g => {
      const inStage = all.filter(t => stageOf(t) === g.key);
      g.total = inStage.length;
      g.done = inStage.filter(t => t.done).length;
      g.plain = g.items.every(t => !t.due && !t.label); // no dates or labels: hide that column
    });
    return groups.filter(g => g.key !== 'No stage yet').concat(groups.filter(g => g.key === 'No stage yet'));
  }

  function previewHtml(steps, ctx) {
    const { esc } = ctx.util;
    const groups = groupByStage(steps.map((st, i) => Object.assign({ order: i }, st)), steps);
    return groups.map(g => `
      <li class="pv-stage">${esc(g.key)} <span class="muted">· ${g.items.length} step${g.items.length === 1 ? '' : 's'}</span></li>
      ${g.items.map(st => `
        <li>
          <span class="pv-when">${st.due ? esc(ctx.util.fmtDate(st.due, { month: 'short', day: 'numeric' })) : esc(st.label || '')}</span>
          <span class="grow"><strong>${st.done ? '✓ ' : ''}${esc(st.title)}</strong>${st.note ? `<span class="muted"> · ${esc(st.note)}</span>` : ''}</span>
          ${st.owner ? `<span class="chip">${esc(st.owner)}</span>` : ''}
        </li>`).join('')}`).join('');
  }

  Heartzig.addSection({
    id: 'tasks',
    title: 'Launch plan',
    pageTitle: 'Launch plan',
    adminTitle: 'Launch plan (on Calendar)',
    icon: 'tasks',
    // No tab of its own any more: the plan lives on the Calendar page.
    // This full page (paste a timeline, stages, select) opens from there.
    hidden: true,
    partOf: 'calendar',
    navAs: 'calendar',
    defaultData: () => ({ tasks: [], lastPaste: null }),

    // Helpers the Calendar uses for its checklist panel.
    plan: { list, inOrder, sorted, isOverdue, orderForNew, groupByStage },

    render(view, ctx, actions) {
      const { esc, uid } = ctx.util;
      if (actions) actions.innerHTML = '<a class="btn ghost small" href="#/calendar">‹ Back to Calendar</a>';
      const tasks = list(ctx);
      const total = tasks.length;
      const doneCount = tasks.filter(t => t.done).length;
      const pct = total ? Math.round((doneCount / total) * 100) : 0;
      const owners = uniqueValues(tasks, 'owner');
      [...picked].forEach(id => { if (!tasks.some(t => t.id === id)) picked.delete(id); });

      const shown = inOrder(tasks).filter(t => selecting || filter === 'all' || (filter === 'done' ? t.done : !t.done));
      const groups = groupByStage(shown, tasks);
      const stageNames = groupByStage(inOrder(tasks), tasks).map(g => g.key).filter(k => k !== 'No stage yet');

      const phases = ['Prep', 'Branding', 'Content', 'Launch', 'After launch'].concat(uniqueValues(tasks, 'phase'))
        .filter((v, i, a) => a.indexOf(v) === i);
      const lp = ctx.data.lastPaste;
      const lpLive = lp && Array.isArray(lp.ids) ? lp.ids.filter(id => tasks.some(t => t.id === id)).length : 0;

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
              <p class="muted small-text paste-help">Paste your whole plan, one step per line. Lines ending in a colon (like <strong>Branding:</strong>) become stages. <strong>Day 1:</strong> or dates like <strong>Jan 5</strong> are picked up. Long lines get a short title, and the rest becomes a note. You'll see a preview first.</p>
              <textarea data-paste placeholder="Branding:&#10;- Design logo by Dec 20&#10;- Buy domain&#10;Launch week:&#10;Day 1: teaser&#10;Day 2: logo reveal" aria-label="Paste your timeline">${esc(pasteText)}</textarea>
              <div data-paste-preview></div>
            </div>` : ''}
          ${addedMessage ? `<p class="paste-done">${esc(addedMessage)}</p>` : ''}
          <datalist id="phase-list">${phases.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
          <datalist id="owner-list">${owners.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
        </div>

        <div class="card plan-summary">
          <div class="progress-head">
            <div><span class="big-num">${doneCount}</span><span class="muted"> of ${total} steps done</span></div>
            <div class="plan-tools">
              ${lpLive ? `<button class="btn ghost small" data-action="undo-paste">Undo last paste (${lpLive} step${lpLive === 1 ? '' : 's'})</button>` : ''}
              ${total ? `<button class="btn ghost small${selecting ? ' on' : ''}" data-action="select">${selecting ? 'Done selecting' : 'Select'}</button>` : ''}
              ${selecting ? '' : `<div class="segmented" role="group" aria-label="Show">
                ${[['open', 'To do'], ['all', 'All'], ['done', 'Done']].map(([k, l]) =>
                  `<button class="${filter === k ? 'on' : ''}" data-action="filter" data-filter="${k}">${l}</button>`).join('')}
              </div>`}
            </div>
          </div>
          <div class="progress"><span style="width:${pct}%"></span></div>
          ${selecting ? `
            <div class="select-bar">
              <strong>${picked.size} selected</strong>
              <button class="link-btn" data-action="pick-all">Select all</button>
              ${picked.size ? '<button class="link-btn" data-action="pick-none">Clear</button>' : ''}
              <span class="spacer"></span>
              <select data-move-stage aria-label="Move to stage" ${picked.size ? '' : 'disabled'}>
                <option value="">Move to stage…</option>
                ${stageNames.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}
                <option value="__new">New stage…</option>
                <option value="__none">No stage</option>
              </select>
              <button class="btn ghost small" data-action="pick-done" ${picked.size ? '' : 'disabled'}>Mark done</button>
              <button class="btn danger small" data-action="pick-delete" ${picked.size ? '' : 'disabled'}>Delete ${picked.size || ''}</button>
            </div>` : ''}
        </div>

        ${groups.length ? groups.map(g => `
          <div class="card tl-stage${g.plain ? ' plain' : ''}">
            <div class="tl-stage-head">
              ${renamingStage === g.key
                ? `<input class="rename stage-rename" data-stage-rename="${esc(g.key)}" value="${esc(g.key)}" aria-label="Stage name">`
                : `<h4>${esc(g.key)}</h4>`}
              <span class="stage-count">${g.done} of ${g.total} done</span>
              <span class="mini-progress"><span style="width:${g.total ? Math.round(g.done / g.total * 100) : 0}%"></span></span>
              <span class="stage-actions">
                ${selecting ? `<button class="icon-btn" data-action="pick-stage" data-stage="${esc(g.key)}">Select all in stage</button>` : `
                ${g.key !== 'No stage yet' ? `<button class="icon-btn" data-action="stage-rename" data-stage="${esc(g.key)}">Rename</button>` : ''}
                <button class="icon-btn danger" data-action="stage-delete" data-stage="${esc(g.key)}">Delete stage</button>`}
              </span>
            </div>
            <ul class="timeline">${g.items.map((t, i) => row(t, ctx, { first: i === 0, last: i === g.items.length - 1 })).join('')}</ul>
          </div>
        `).join('') : `
          <div class="card empty">
            ${total === 0
              ? '<p><strong>No steps yet.</strong></p><p class="muted">Type your first step above and press Return, or paste a whole plan.</p>'
              : '<p class="muted">Nothing to show here. Try another filter.</p>'}
          </div>`}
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
          <ul class="paste-preview">${previewHtml(steps, ctx)}</ul>
          <div class="paste-actions">
            <button type="button" class="btn primary" data-action="paste-add">Add ${steps.length} step${steps.length === 1 ? '' : 's'}</button>
            ${total ? `<button type="button" class="btn ghost" data-action="paste-replace">Replace my ${total} step${total === 1 ? '' : 's'} with these</button>` : ''}
            <button type="button" class="btn ghost" data-action="paste-clear">Clear</button>
          </div>`;
      };
      drawPreview();
      addedMessage = '';

      const renameBox = view.querySelector('[data-rename], [data-stage-rename]');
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
      const finishStageRename = save => {
        const box = view.querySelector('[data-stage-rename]');
        if (!box || renamingStage === null) return;
        const from = box.dataset.stageRename;
        const to = box.value.trim();
        renamingStage = null;
        if (save && to && to !== from) tasks.forEach(t => { if (stageOf(t) === from) t.phase = to; });
        ctx.refresh();
      };

      const addSteps = (steps, replace) => {
        const now = Date.now();
        const removed = replace ? tasks.splice(0, tasks.length) : [];
        const start = tasks.length ? Math.max(...tasks.map(t => t.order || 0)) + 1 : 0;
        const ids = [];
        steps.forEach((st, i) => {
          const t = {
            id: uid(), title: st.title, note: st.note || '', label: st.label || '', due: st.due, phase: st.phase, owner: st.owner,
            done: st.done, doneAt: st.done ? ctx.util.today() : null, created: now + i, order: start + i,
          };
          tasks.push(t);
          ids.push(t.id);
        });
        ctx.data.lastPaste = { ids, removed, at: now };
        addedMessage = (replace ? 'Replaced your plan with ' : 'Added ') + steps.length + ' step' + (steps.length === 1 ? '' : 's') +
          (replace ? '.' : ' to your launch plan.') + ' Changed your mind? Use Undo last paste.';
        pasteText = '';
        pasteOpen = false;
        filter = 'all';
        ctx.refresh();
      };

      const move = (id, dir) => {
        const t = tasks.find(x => x.id === id);
        if (!t) return;
        const same = inOrder(tasks).filter(x => stageOf(x) === stageOf(t));
        const i = same.indexOf(t);
        const other = same[i + dir];
        if (!other) return;
        const o = t.order; t.order = other.order; other.order = o;
        ctx.refresh();
      };

      // ---- pressing Return in a form
      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const vals = readForm(form);
        if (!vals.title) { if (form.dataset.form === 'add' && quickInput()) quickInput().focus(); return; }
        if (form.dataset.form === 'add') {
          const t = Object.assign({ id: uid(), done: false, created: Date.now(), note: '', label: '' }, vals);
          t.order = orderForNew(tasks, t);
          tasks.push(t);
          renumber(tasks);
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
        if (!btn || btn.dataset.action === 'toggle' || btn.dataset.action === 'pick') return;
        const { action, id, value, stage } = btn.dataset;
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
        if (action === 'paste-add') return addSteps(parseTimeline(pasteText, ctx.util.today()), false);
        if (action === 'paste-replace') {
          if (confirm('Replace all ' + total + ' current steps with the pasted plan? You can undo this right after.')) addSteps(parseTimeline(pasteText, ctx.util.today()), true);
          return;
        }
        if (action === 'undo-paste') {
          const lp2 = ctx.data.lastPaste;
          if (!lp2) return;
          const n = lp2.ids.filter(x => tasks.some(t => t.id === x)).length;
          const msg = lp2.removed && lp2.removed.length
            ? 'Remove the ' + n + ' pasted steps and bring back your ' + lp2.removed.length + ' earlier steps?'
            : 'Remove the ' + n + ' steps from your last paste?';
          if (!confirm(msg)) return;
          for (let i = tasks.length - 1; i >= 0; i--) if (lp2.ids.includes(tasks[i].id)) tasks.splice(i, 1);
          (lp2.removed || []).forEach(t => tasks.push(t));
          renumber(tasks);
          ctx.data.lastPaste = null;
          addedMessage = 'Undone. Your plan is back to how it was before that paste.';
          return ctx.refresh();
        }
        if (action === 'select') { selecting = !selecting; picked.clear(); editingId = renamingId = null; return ctx.refresh(); }
        if (action === 'pick-all') { tasks.forEach(t => picked.add(t.id)); return ctx.refresh(); }
        if (action === 'pick-none') { picked.clear(); return ctx.refresh(); }
        if (action === 'pick-stage') {
          const ids = tasks.filter(t => stageOf(t) === stage).map(t => t.id);
          const all = ids.every(x => picked.has(x));
          ids.forEach(x => all ? picked.delete(x) : picked.add(x));
          return ctx.refresh();
        }
        if (action === 'pick-done') {
          tasks.forEach(t => { if (picked.has(t.id) && !t.done) { t.done = true; t.doneAt = ctx.util.today(); } });
          picked.clear();
          return ctx.refresh();
        }
        if (action === 'pick-delete') {
          if (!picked.size || !confirm('Delete ' + picked.size + ' step' + (picked.size === 1 ? '' : 's') + '?')) return;
          for (let i = tasks.length - 1; i >= 0; i--) if (picked.has(tasks[i].id)) tasks.splice(i, 1);
          picked.clear();
          renumber(tasks);
          return ctx.refresh();
        }
        if (action === 'stage-rename') { renamingStage = stage; return ctx.refresh(); }
        if (action === 'stage-delete') {
          const inStage = tasks.filter(t => stageOf(t) === stage);
          if (!confirm('Delete the stage “' + stage + '” and its ' + inStage.length + ' step' + (inStage.length === 1 ? '' : 's') + '?')) return;
          for (let i = tasks.length - 1; i >= 0; i--) if (stageOf(tasks[i]) === stage) tasks.splice(i, 1);
          renumber(tasks);
          return ctx.refresh();
        }
        if (action === 'up') return move(id, -1);
        if (action === 'down') return move(id, 1);
        if (action === 'filter') { filter = btn.dataset.filter; ctx.refresh(); }
        if (action === 'rename') { if (selecting) return; renamingId = id; editingId = null; ctx.refresh(); }
        if (action === 'edit') { editingId = id; renamingId = null; ctx.refresh(); }
        if (action === 'cancel') { editingId = null; ctx.refresh(); }
        if (action === 'delete') {
          const t = tasks.find(x => x.id === id);
          if (t && confirm('Delete “' + t.title + '”?')) {
            tasks.splice(tasks.indexOf(t), 1);
            renumber(tasks);
            ctx.refresh();
          }
        }
      };

      view.onkeydown = e => {
        const ds = e.target.dataset || {};
        if (ds.rename) {
          if (e.key === 'Enter') { e.preventDefault(); finishRename(true); }
          if (e.key === 'Escape') { e.preventDefault(); finishRename(false); }
        }
        if (ds.stageRename !== undefined) {
          if (e.key === 'Enter') { e.preventDefault(); finishStageRename(true); }
          if (e.key === 'Escape') { e.preventDefault(); finishStageRename(false); }
        }
        if (ds.draft === 'owner' && e.key === 'Enter') {
          e.preventDefault();
          view.querySelector('[data-form="add"]').requestSubmit();
        }
      };
      view.onfocusout = e => {
        const ds = e.target.dataset || {};
        if (ds.rename) finishRename(true);
        if (ds.stageRename !== undefined) finishStageRename(true);
      };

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
        const ds = e.target.dataset || {};
        if (ds.moveStage !== undefined) {
          let to = e.target.value;
          if (!to) return;
          if (to === '__new') { to = (prompt('Name of the new stage:') || '').trim(); if (!to) return ctx.refresh(); }
          if (to === '__none') to = '';
          inOrder(tasks).forEach(t => { if (picked.has(t.id)) { t.phase = to; t.order = tasks.length + (t.order || 0); } });
          renumber(tasks);
          picked.clear();
          return ctx.refresh();
        }
        if (ds.action === 'pick') {
          if (e.target.checked) picked.add(ds.id); else picked.delete(ds.id);
          return ctx.refresh();
        }
        if (ds.action !== 'toggle') return;
        const t = tasks.find(x => x.id === ds.id);
        if (t) { t.done = e.target.checked; t.doneAt = t.done ? ctx.util.today() : null; }
        ctx.refresh();
      };

      justAddedId = null;
    },

    // ---- widgets on the Home page
    homeWidgets(ctx) {
      const { esc, whenText } = ctx.util;
      const tasks = list(ctx);
      const done = tasks.filter(t => t.done).length;
      const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
      const open = sorted(tasks).filter(t => !t.done);
      const overdue = open.filter(t => isOverdue(t, ctx.util)).length;
      const stages = groupByStage(inOrder(tasks), tasks).filter(g => g.key !== 'No stage yet');
      return [
        {
          id: 'plan-progress', title: 'Launch plan', icon: 'tasks', size: 1, order: 30, link: 'tasks',
          html: tasks.length ? `
            <div class="ring-wrap">
              <div class="ring" style="--p:${pct}"><span>${pct}%</span></div>
              <div>
                <div class="w-big">${done}<span class="w-sub"> of ${tasks.length}</span></div>
                <div class="muted small-text">steps done</div>
                ${overdue ? `<div class="danger small-text strong">${overdue} overdue</div>` : ''}
              </div>
            </div>
            ${stages.length ? `<ul class="w-stages">${stages.slice(0, 4).map(g => `
              <li><span>${esc(g.key)}</span><span class="mini-progress"><span style="width:${g.total ? Math.round(g.done / g.total * 100) : 0}%"></span></span></li>`).join('')}</ul>` : ''}`
            : '<p class="muted">No steps yet.</p><a class="btn ghost small" href="#/tasks">Add your plan</a>',
        },
        {
          id: 'plan-next', title: 'Next steps', icon: 'tasks', size: 2, order: 50, link: 'tasks',
          html: open.length
            ? '<ul class="w-list">' + open.slice(0, 5).map(t => `
                <li>
                  <label class="check"><input type="checkbox" data-section="tasks" data-home="toggle" data-id="${esc(t.id)}" aria-label="Mark done"><span class="box"></span></label>
                  <span class="w-main"><span class="w-title">${esc(t.title)}</span>${t.phase ? `<span class="muted small-text">${esc(t.phase)}</span>` : ''}</span>
                  <span class="${isOverdue(t, ctx.util) ? 'danger strong' : 'muted'} small-text">${t.due ? esc(whenText(t.due)) : esc(t.label || '')}</span>
                </li>`).join('') + '</ul>'
            : `<p class="muted">${tasks.length ? 'Everything is done. Nice work.' : 'Nothing yet. Add steps on the Calendar.'}</p>`,
        },
      ];
    },

    homeAction(action, id, ctx) {
      if (action !== 'toggle') return;
      const t = list(ctx).find(x => x.id === id);
      if (t) { t.done = !t.done; t.doneAt = t.done ? ctx.util.today() : null; }
    },

    activity(ctx) {
      return list(ctx).flatMap(t => {
        const out = [];
        if (t.created) out.push({ at: t.created, text: 'Added step “' + t.title + '”', icon: 'tasks' });
        if (t.done && t.doneAt) out.push({ at: ctx.util.parseDate(t.doneAt).getTime() + 12 * 3600000, text: 'Finished “' + t.title + '”', icon: 'tasks', tone: 'pos' });
        return out;
      });
    },

    homeCards(ctx) {
      const tasks = list(ctx);
      const done = tasks.filter(t => t.done).length;
      return [{ label: 'Launch plan', value: done + ' / ' + tasks.length, detail: tasks.length ? Math.round(done / tasks.length * 100) + '% done' : 'No steps yet' }];
    },
  });
})();
