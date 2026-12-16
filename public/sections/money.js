// =====================================================================
//  MONEY  (who chipped in, what was spent, what's left)
//
//  Saved data looks like:
//    {
//      contributions: [ { id, person, cents, date, note } ],
//      expenses:      [ { id, item, category, cents, date, note } ]
//    }
//  Amounts are kept in cents ($12.50 is saved as 1250) so the math is exact.
// =====================================================================

(function () {
  let editing = null; // { kind: 'contributions' | 'expenses', id }

  const KINDS = {
    contributions: {
      title: 'Chipped in',
      nameKey: 'person',
      namePlaceholder: 'Who chipped in?',
      noteLabel: 'Note',
      button: 'Add money in',
      empty: 'No money in yet. Add who chipped in and how much.',
    },
    expenses: {
      title: 'Spent',
      nameKey: 'item',
      namePlaceholder: 'What for? e.g. Logo design',
      noteLabel: 'Category',
      button: 'Add expense',
      empty: 'Nothing spent yet. Add what the band paid for.',
    },
  };
  const CATEGORIES = ['Branding', 'Equipment', 'Marketing', 'Video', 'Website', 'Travel', 'Other'];

  function sum(list) { return list.reduce((t, x) => t + (x.cents || 0), 0); }
  function newestFirst(list) {
    return list.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0));
  }
  function groupTotals(list, key) {
    const map = {};
    list.forEach(x => { const k = (x[key] || '').trim() || 'Not set'; map[k] = (map[k] || 0) + (x.cents || 0); });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }

  function fields(kind, x, ctx) {
    const { esc, today } = ctx.util;
    const k = KINDS[kind];
    const amount = x.cents != null ? (x.cents / 100).toFixed(2) : '';
    const extra = kind === 'expenses'
      ? `<input name="category" list="category-list" placeholder="Category" value="${esc(x.category || '')}" aria-label="Category">`
      : `<input name="note" placeholder="Note (optional)" value="${esc(x.note || '')}" aria-label="Note">`;
    return `
      <input name="name" class="grow" ${kind === 'contributions' ? 'list="people-list"' : ''} placeholder="${esc(k.namePlaceholder)}" value="${esc(x[k.nameKey] || '')}" required>
      <input name="amount" class="amount" inputmode="decimal" placeholder="$0.00" value="${esc(amount)}" required aria-label="Amount">
      <input name="date" type="date" value="${esc(x.date || today())}" aria-label="Date">
      ${extra}`;
  }

  function entryRow(kind, x, ctx) {
    const { esc, money, fmtDate } = ctx.util;
    const k = KINDS[kind];
    if (editing && editing.kind === kind && editing.id === x.id) {
      return `
        <li class="money-row editing">
          <form class="inline-form" data-form="edit" data-kind="${kind}" data-id="${esc(x.id)}">
            ${fields(kind, x, ctx)}
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    const sub = kind === 'expenses' ? x.category : x.note;
    return `
      <li class="money-row">
        <div class="money-main">
          <div class="money-name">${esc(x[k.nameKey])}</div>
          <div class="tl-meta">
            <span class="muted">${esc(fmtDate(x.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</span>
            ${sub ? `<span class="chip${kind === 'contributions' ? ' outline' : ''}">${esc(sub)}</span>` : ''}
          </div>
        </div>
        <div class="money-amount ${kind === 'contributions' ? 'pos' : 'neg'}">${kind === 'contributions' ? '+' : '−'}${esc(money(x.cents))}</div>
        <div class="row-actions">
          <button class="icon-btn" data-action="edit" data-kind="${kind}" data-id="${esc(x.id)}">Edit</button>
          <button class="icon-btn danger" data-action="delete" data-kind="${kind}" data-id="${esc(x.id)}">Delete</button>
        </div>
      </li>`;
  }

  function breakdown(rows, total, ctx) {
    const { esc, money } = ctx.util;
    if (!rows.length) return '<p class="muted">Nothing yet.</p>';
    return '<ul class="bars">' + rows.map(([name, cents]) => {
      const pct = total ? Math.round((cents / total) * 100) : 0;
      return `
        <li>
          <div class="bar-label"><span>${esc(name)}</span><span>${esc(money(cents))} <span class="muted">· ${pct}%</span></span></div>
          <div class="bar"><span style="width:${pct}%"></span></div>
        </li>`;
    }).join('') + '</ul>';
  }

  Heartzig.addSection({
    id: 'money',
    title: 'Money',
    pageTitle: 'Money Tracker',
    icon: 'money',
    defaultData: () => ({ contributions: [], expenses: [] }),

    render(view, ctx) {
      const { esc, money, uid, parseMoney } = ctx.util;
      const data = ctx.data;
      const totalIn = sum(data.contributions);
      const totalOut = sum(data.expenses);
      const balance = totalIn - totalOut;
      const people = groupTotals(data.contributions, 'person').map(p => p[0]).filter(p => p !== 'Not set');

      const column = kind => `
        <div class="card">
          <div class="panel-head">
            <h3>${esc(KINDS[kind].title)}</h3>
            <span class="${kind === 'contributions' ? 'pos' : 'neg'} strong">${esc(money(kind === 'contributions' ? totalIn : totalOut))}</span>
          </div>
          <form class="inline-form stacked" data-form="add" data-kind="${kind}">
            ${fields(kind, {}, ctx)}
            <button class="btn primary" type="submit">${esc(KINDS[kind].button)}</button>
          </form>
          <p class="form-error" data-error="${kind}" hidden>Please type an amount like 25 or 25.50</p>
          ${data[kind].length
            ? `<ul class="money-list">${newestFirst(data[kind]).map(x => entryRow(kind, x, ctx)).join('')}</ul>`
            : `<div class="empty"><p class="muted">${esc(KINDS[kind].empty)}</p></div>`}
        </div>`;

      view.innerHTML = `
        <div class="stat-grid three">
          <div class="stat card"><span class="stat-label">Chipped in</span><span class="stat-value pos">${esc(money(totalIn))}</span><span class="stat-detail">${data.contributions.length} payments</span></div>
          <div class="stat card"><span class="stat-label">Spent</span><span class="stat-value neg">${esc(money(totalOut))}</span><span class="stat-detail">${data.expenses.length} expenses</span></div>
          <div class="stat card highlight" data-tone="${balance < 0 ? 'danger' : ''}"><span class="stat-label">Left in the pot</span><span class="stat-value">${esc(money(balance))}</span><span class="stat-detail">${balance < 0 ? 'More spent than chipped in' : 'Chipped in minus spent'}</span></div>
        </div>

        <div class="two-col">
          ${column('contributions')}
          ${column('expenses')}
        </div>

        <div class="two-col">
          <div class="card"><h3>Who chipped in what</h3>${breakdown(groupTotals(data.contributions, 'person'), totalIn, ctx)}</div>
          <div class="card"><h3>Where the money went</h3>${breakdown(groupTotals(data.expenses, 'category'), totalOut, ctx)}</div>
        </div>

        <datalist id="people-list">${people.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
        <datalist id="category-list">${CATEGORIES.concat(groupTotals(data.expenses, 'category').map(c => c[0]))
          .filter((v, i, a) => v !== 'Not set' && a.indexOf(v) === i).map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      `;

      view.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const kind = form.dataset.kind;
        const f = new FormData(form);
        const cents = parseMoney(f.get('amount'));
        const errorEl = view.querySelector('[data-error="' + kind + '"]');
        if (cents === null || cents <= 0) { if (errorEl) errorEl.hidden = false; form.querySelector('[name="amount"]').focus(); return; }
        const vals = {
          [KINDS[kind].nameKey]: String(f.get('name') || '').trim(),
          cents,
          date: String(f.get('date') || ctx.util.today()),
        };
        if (kind === 'expenses') vals.category = String(f.get('category') || '').trim();
        else vals.note = String(f.get('note') || '').trim();
        if (!vals[KINDS[kind].nameKey]) return;

        if (form.dataset.form === 'add') {
          data[kind].push(Object.assign({ id: uid(), created: Date.now() }, vals));
        } else {
          const x = data[kind].find(i => i.id === form.dataset.id);
          if (x) Object.assign(x, vals);
          editing = null;
        }
        ctx.refresh();
        if (form.dataset.form === 'add') view.querySelector('[data-form="add"][data-kind="' + kind + '"] [name="name"]').focus();
      };

      view.onclick = e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, kind, id } = btn.dataset;
        if (action === 'edit') { editing = { kind, id }; ctx.refresh(); }
        if (action === 'cancel') { editing = null; ctx.refresh(); }
        if (action === 'delete') {
          const x = data[kind].find(i => i.id === id);
          if (x && confirm('Delete “' + x[KINDS[kind].nameKey] + '” (' + money(x.cents) + ')?')) {
            data[kind].splice(data[kind].indexOf(x), 1);
            ctx.refresh();
          }
        }
      };
    },

    homeWidgets(ctx) {
      const { esc, money, fmtDate } = ctx.util;
      const totalIn = sum(ctx.data.contributions);
      const totalOut = sum(ctx.data.expenses);
      const left = totalIn - totalOut;
      const usedPct = totalIn ? Math.min(100, Math.round(totalOut / totalIn * 100)) : 0;
      const recent = newestFirst(
        ctx.data.contributions.map(x => ({ name: x.person, cents: x.cents, date: x.date, created: x.created, sign: '+' }))
          .concat(ctx.data.expenses.map(x => ({ name: x.item, cents: x.cents, date: x.date, created: x.created, sign: '−' })))
      ).slice(0, 5);
      return [
        {
          id: 'money-balance', title: 'In the pot', icon: 'money', size: 1, order: 20, link: 'money',
          html: `
            <div class="w-big ${left < 0 ? 'danger' : ''}">${esc(money(left))}</div>
            <div class="bar w-bar"><span style="width:${usedPct}%"></span></div>
            <div class="w-split">
              <span><span class="muted small-text">In</span><strong class="pos">${esc(money(totalIn))}</strong></span>
              <span><span class="muted small-text">Spent</span><strong class="neg">${esc(money(totalOut))}</strong></span>
            </div>`,
        },
        {
          id: 'money-recent', title: 'Money in and out', icon: 'money', size: 2, order: 70, link: 'money',
          html: recent.length
            ? '<ul class="w-list">' + recent.map(x => `
                <li>
                  <span class="w-sign ${x.sign === '+' ? 'in' : 'out'}">${x.sign}</span>
                  <span class="w-main"><span class="w-title">${esc(x.name)}</span><span class="muted small-text">${esc(fmtDate(x.date, { month: 'short', day: 'numeric' }))}</span></span>
                  <span class="strong ${x.sign === '+' ? 'pos' : 'neg'}">${x.sign}${esc(money(x.cents))}</span>
                </li>`).join('') + '</ul>'
            : '<div class="w-empty"><p class="muted">No money in or out yet.</p><a class="btn ghost small" href="#/money">Open Money</a></div>',
        },
      ];
    },

    activity(ctx) {
      const { money } = ctx.util;
      return ctx.data.contributions.filter(x => x.created).map(x => ({ at: x.created, text: (x.person || 'Someone') + ' chipped in ' + money(x.cents), icon: 'money', tone: 'pos' }))
        .concat(ctx.data.expenses.filter(x => x.created).map(x => ({ at: x.created, text: 'Spent ' + money(x.cents) + ' on ' + (x.item || 'something'), icon: 'money' })));
    },

    homeCards(ctx) {
      const { money } = ctx.util;
      const totalIn = sum(ctx.data.contributions);
      const totalOut = sum(ctx.data.expenses);
      return [{
        label: 'Left in the pot',
        value: money(totalIn - totalOut),
        detail: money(totalIn) + ' in · ' + money(totalOut) + ' spent',
        tone: totalIn - totalOut < 0 ? 'danger' : 'accent',
      }];
    },

    homePanel(el, ctx) {
      const { esc, money, fmtDate } = ctx.util;
      const all = newestFirst(
        ctx.data.contributions.map(x => ({ name: x.person, cents: x.cents, date: x.date, created: x.created, sign: '+' }))
          .concat(ctx.data.expenses.map(x => ({ name: x.item, cents: x.cents, date: x.date, created: x.created, sign: '−' })))
      ).slice(0, 5);
      el.innerHTML = all.length
        ? '<ul class="mini-list">' + all.map(x => `
            <li>
              <span>${esc(x.name)} <span class="muted">· ${esc(fmtDate(x.date, { month: 'short', day: 'numeric' }))}</span></span>
              <span class="${x.sign === '+' ? 'pos' : 'neg'}">${x.sign}${esc(money(x.cents))}</span>
            </li>`).join('') + '</ul>'
        : '<p class="muted">No money in or out yet.</p>';
    },
  });
})();
