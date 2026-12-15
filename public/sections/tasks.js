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
// =====================================================================

(function () {
  let editingId = null;   // which step has the full edit form open
  let renamingId = null;  // which step's name is being edited in place
  let filter = 'open';    // 'open' | 'all' | 'done'
  let showDetails = false;
  let justAddedId = null;
  // What's picked in the quick-add bar, kept between redraws.
  const draft = { due: '', phase: '', owner: '' };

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

  function row(t, ctx) {
    const { esc, whenText, fmtDate } = ctx.util;
    if (editingId === t.id) {
      return `
        <li class="tl-item editing">
          <span class="tl-dot"></span>
          <form class="inline-form" data-form="edit" data-id="${esc(t.id)}">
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
        <span class="tl-dot"></span>
        <label class="check">
          <input type="checkbox" data-action="toggle" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="Done">
          <span class="box"></span>
        </label>
        <div class="tl-main">
          ${title}
          <div class="tl-meta">
            ${t.due ? `<span class="${overdue ? 'danger' : ''}" title="${esc(fmtDate(t.due))}">${overdue ? 'Overdue · ' : ''}${esc(whenText(t.due))}</span>` : '<span class="muted">No date</span>'}
            ${t.phase ? `<span class="chip">${esc(t.phase)}</span>` : ''}
            ${t.owner ? `<span class="chip outline">${esc(t.owner)}</span>` : ''}
          </div>
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-id="${esc(t.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-id="${esc(t.id)}">Delete</button>
        </div>
      </li>`;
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

      // Group by month for the timeline.
      const groups = [];
      shown.forEach(t => {
        const key = t.due ? t.due.slice(0, 7) : 'none';
        let g = groups.find(x => x.key === key);
        if (!g) {
          const label = t.due ? ctx.util.parseDate(t.due).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'No date yet';
          g = { key, label, items: [] };
          groups.push(g);
        }
        g.items.push(t);
      });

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
            <h4 class="tl-month">${esc(g.label)}</h4>
            <ul class="timeline">${g.items.map(t => row(t, ctx)).join('')}</ul>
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
