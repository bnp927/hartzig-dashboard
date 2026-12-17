// =====================================================================
//  DOCS  (contracts and other files)
//
//  Upload a contract, rider, invoice or any other file, then download
//  it later to attach to an email.
//
//  Where things live:
//    - The files themselves are in Supabase Storage, in a private
//      "docs" bucket. Supabase only lets someone download a file if the
//      admin ticked Docs for them, and only Editors can upload or
//      delete. Nobody can open a file with a plain web link.
//    - The list of files (name, who added it, which gig) is saved like
//      every other page:  { docs: [ { id, title, fileName, path, size,
//      type, eventId, note, addedBy, created } ] }
//  Files up to 25 MB each. The free Supabase plan holds about 1 GB.
// =====================================================================

(function () {
  const MAX_BYTES = 25 * 1024 * 1024;
  const BUCKET = 'docs';

  let search = '';
  let busy = '';            // message while uploading
  let error = '';
  let editingId = null;

  function list(ctx) {
    if (!Array.isArray(ctx.data.docs)) ctx.data.docs = [];
    return ctx.data.docs;
  }

  function eventsFor(ctx) {
    const def = ctx.allSections().find(s => s.id === 'events');
    if (!def) return null;
    const ev = ctx.contextFor(def).data.events;
    return Array.isArray(ev) ? ev : [];
  }

  function sizeText(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return bytes + ' bytes';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  // A file name that's safe to use inside the storage path.
  function safeName(name) {
    const clean = String(name || 'file').normalize('NFKD').replace(/[^\w.\-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+/, '');
    return (clean || 'file').slice(-100);
  }

  function kindOf(name) {
    const ext = (String(name).split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return 'PDF';
    if (['doc', 'docx', 'pages', 'rtf', 'txt'].includes(ext)) return 'Document';
    if (['xls', 'xlsx', 'numbers', 'csv'].includes(ext)) return 'Spreadsheet';
    if (['jpg', 'jpeg', 'png', 'heic', 'gif', 'webp'].includes(ext)) return 'Picture';
    return ext ? ext.toUpperCase() : 'File';
  }

  function eventOptions(ctx, events, picked) {
    const { esc, fmtDate } = ctx.util;
    const sorted = events.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `<option value="">No gig</option>` + sorted.map(ev =>
      `<option value="${esc(ev.id)}" ${ev.id === picked ? 'selected' : ''}>${esc(ev.title)} · ${esc(fmtDate(ev.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</option>`).join('');
  }

  function row(doc, ctx, events) {
    const { esc } = ctx.util;
    const ev = events && doc.eventId ? events.find(x => x.id === doc.eventId) : null;
    if (editingId === doc.id) {
      return `
        <li class="money-row editing">
          <form class="inline-form" data-form="edit" data-id="${esc(doc.id)}">
            <input name="title" class="grow" value="${esc(doc.title)}" required aria-label="Name">
            ${events ? `<select name="eventId" aria-label="Which gig">${eventOptions(ctx, events, doc.eventId)}</select>` : ''}
            <input name="note" class="grow" placeholder="Note (optional)" value="${esc(doc.note || '')}" aria-label="Note">
            <button class="btn primary" type="submit">Save</button>
            <button class="btn ghost" type="button" data-action="cancel">Cancel</button>
          </form>
        </li>`;
    }
    return `
      <li class="money-row doc-row">
        <span class="doc-icon">${ctx.icon('file')}<span>${esc(kindOf(doc.fileName))}</span></span>
        <div class="money-main">
          <div class="money-name">${esc(doc.title)}</div>
          <div class="tl-meta">
            <span>${esc(doc.fileName)} · ${esc(sizeText(doc.size))}</span>
            <span>Added ${esc(new Date(doc.created || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}${doc.addedBy ? ' by ' + esc(doc.addedBy) : ''}</span>
            ${ev ? `<span class="chip outline">${esc(ev.title)}</span>` : ''}
          </div>
          ${doc.note ? `<div class="muted small-text">${esc(doc.note)}</div>` : ''}
        </div>
        <div class="row-actions doc-actions">
          <button class="btn ghost small-btn" data-action="download" data-id="${esc(doc.id)}">Download</button>
          ${ctx.canEdit ? `
            <button class="icon-btn" data-action="edit" data-id="${esc(doc.id)}">Edit</button>
            <button class="icon-btn danger" data-action="delete" data-id="${esc(doc.id)}">Delete</button>` : ''}
        </div>
      </li>`;
  }

  Heartzig.addSection({
    id: 'docs',
    title: 'Docs',
    pageTitle: 'Docs',
    icon: 'file',
    private: true,     // new people don't get Docs unless you tick it
    defaultData: () => ({ docs: [] }),

    render(view, ctx) {
      const { esc, uid } = ctx.util;
      const db = Heartzig.cloud.db();
      const docs = list(ctx);
      const events = eventsFor(ctx);
      const q = search.trim().toLowerCase();
      const shown = docs.slice().sort((a, b) => (b.created || 0) - (a.created || 0)).filter(d => !q ||
        [d.title, d.fileName, d.note, d.addedBy].concat(events && d.eventId ? (events.find(e => e.id === d.eventId) || {}).title : [])
          .some(v => String(v || '').toLowerCase().includes(q)));

      view.innerHTML = `
        ${ctx.canEdit ? `
          <div class="card">
            <h3>Add a file</h3>
            <p class="muted small-text">Contracts, riders, invoices, set lists. Up to 25 MB each. Only people you tick for Docs on the Admin page can see them.</p>
            <form class="inline-form doc-upload" data-form="upload">
              <input type="file" name="file" required aria-label="Choose a file" ${busy ? 'disabled' : ''}>
              <input name="title" class="grow" placeholder="Name it (optional), e.g. Wedding contract" autocomplete="off" aria-label="Name">
              ${events ? `<select name="eventId" aria-label="Which gig">${eventOptions(ctx, events, '')}</select>` : ''}
              <input name="note" class="grow" placeholder="Note (optional)" autocomplete="off" aria-label="Note">
              <button class="btn primary" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Uploading…' : 'Upload'}</button>
            </form>
          </div>` : ''}
        ${error ? `<div class="card error-card"><p>${esc(error)}</p></div>` : ''}
        <div class="card">
          <div class="panel-head">
            <h3>Files <span class="muted">(${docs.length})</span></h3>
            ${docs.length > 3 ? `<span data-own><input type="search" class="doc-search" data-search placeholder="Search files" value="${esc(search)}" aria-label="Search files"></span>` : ''}
          </div>
          ${shown.length
            ? '<ul class="money-list">' + shown.map(d => row(d, ctx, events)).join('') + '</ul>'
            : `<div class="empty"><p><strong>${docs.length ? 'No files match.' : 'No files yet.'}</strong></p>${docs.length || !ctx.canEdit ? '' : '<p class="muted">Upload your first contract in the box above.</p>'}</div>`}
        </div>`;

      const searchBox = view.querySelector('[data-search]');
      if (searchBox) {
        searchBox.oninput = () => {
          search = searchBox.value;
          const pos = searchBox.selectionStart;
          ctx.refresh();
          const again = view.querySelector('[data-search]');
          if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* fine */ } }
        };
      }

      view.onsubmit = async e => {
        e.preventDefault();
        if (!ctx.canEdit) return;
        const form = e.target;
        const f = new FormData(form);
        if (form.dataset.form === 'edit') {
          const d = docs.find(x => x.id === form.dataset.id);
          if (d) {
            d.title = String(f.get('title') || '').trim() || d.title;
            d.note = String(f.get('note') || '').trim();
            if (f.has('eventId')) d.eventId = String(f.get('eventId') || '');
          }
          editingId = null;
          return ctx.refresh();
        }
        const file = form.querySelector('input[type="file"]').files[0];
        if (!file) return;
        error = '';
        if (file.size > MAX_BYTES) { error = '“' + file.name + '” is ' + sizeText(file.size) + '. Files can be up to 25 MB.'; return ctx.refresh(); }
        const id = uid();
        const path = id + '/' + safeName(file.name);
        const meta = {
          id, path, fileName: file.name, size: file.size, type: file.type || '',
          title: String(f.get('title') || '').trim() || file.name.replace(/\.[^.]+$/, ''),
          eventId: String(f.get('eventId') || ''), note: String(f.get('note') || '').trim(),
          addedBy: (Heartzig.cloud.me() || {}).display_name || '', created: Date.now(),
        };
        busy = 'Uploading'; ctx.refresh();
        const { error: upErr } = await db.storage.from(BUCKET).upload(path, file, {
          contentType: file.type || 'application/octet-stream', upsert: false,
        });
        busy = '';
        if (upErr) {
          console.error(upErr);
          error = /size|large|413/i.test(upErr.message || '') ? 'That file is too big. Files can be up to 25 MB.'
            : 'Couldn\'t upload “' + file.name + '”. Check your internet and try again.';
          return ctx.refresh();
        }
        docs.push(meta);
        search = '';
        ctx.refresh();
        Heartzig.toast('Uploaded ' + meta.title + '.');
      };

      view.onclick = async e => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        const doc = docs.find(x => x.id === id);
        if (action === 'download' && doc) {
          btn.disabled = true; btn.textContent = 'Getting it…';
          const { data, error: dlErr } = await db.storage.from(BUCKET).download(doc.path);
          btn.disabled = false; btn.textContent = 'Download';
          if (dlErr || !data) { console.error(dlErr); error = 'Couldn\'t download “' + doc.title + '” just now. Try again.'; return ctx.refresh(); }
          const url = URL.createObjectURL(data);
          const a = document.createElement('a');
          a.href = url; a.download = doc.fileName || 'file';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          return;
        }
        if (!ctx.canEdit) return;
        if (action === 'edit') { editingId = id; return ctx.refresh(); }
        if (action === 'cancel') { editingId = null; return ctx.refresh(); }
        if (action === 'delete' && doc) {
          if (!confirm('Delete “' + doc.title + '”? The file is removed for everyone.')) return;
          const { error: rmErr } = await db.storage.from(BUCKET).remove([doc.path]);
          if (rmErr) { console.error(rmErr); error = 'Couldn\'t delete “' + doc.title + '” just now. Try again.'; return ctx.refresh(); }
          error = '';
          docs.splice(docs.indexOf(doc), 1);
          ctx.refresh();
        }
      };
    },
  });
})();
