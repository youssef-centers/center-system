/* Adding students straight into a group: search by code or name, tap to add,
   keep the box open for the next one, undo a mistake, paste a list of codes,
   or pull a column straight from an Excel file. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let session = null; // { groupId, groupName, added: [{id,name,code}], busy }

  function modalShell(title, body, foot) {
    const host = document.getElementById('modal-host') || (function () {
      const d = document.createElement('div');
      d.id = 'modal-host';
      document.body.appendChild(d);
      return d;
    })();
    host.innerHTML = '<div class="modal-backdrop" data-add-students-backdrop><div class="modal add-students-dialog" role="dialog" aria-modal="true">' +
      '<h2>' + title + '</h2><div class="add-body">' + body + '</div><div class="modal-foot">' + foot + '</div></div></div>';
    return host;
  }

  function closeModal() {
    const host = document.getElementById('modal-host');
    if (host) host.innerHTML = '';
  }

  function render() {
    if (!session) return;
    const s = session;
    const rows = (s.results || []).map(function (r) {
      const state = r.in_group
        ? '<span class="badge badge-green">مضاف</span>'
        : r.clash
          ? '<span class="badge badge-amber">في نفس الميعاد: ' + esc(r.clash) + '</span>'
          : (r.groups && r.groups.length ? '<span class="small muted">في: ' + esc(r.groups.join('، ')) + '</span>' : '<span class="small muted">مش في أي مجموعة</span>');
      return '<button type="button" class="add-row" data-add-student="' + esc(r.id) + '"' + (r.in_group ? ' disabled' : '') + '>' +
        '<span class="add-who"><strong>' + esc(r.name) + '</strong><span class="small muted" dir="ltr">' + esc(r.code) + '</span></span>' +
        '<span class="add-state">' + state + '</span>' +
        (r.in_group ? '' : '<span class="add-plus">+</span>') +
        '</button>';
    }).join('');

    const addedList = (s.added || []).map(function (a) {
      return '<span class="added-chip">' + esc(a.name) + ' <button type="button" data-undo-student="' + esc(a.id) + '" aria-label="تراجع">&times;</button></span>';
    }).join('');

    const body = '' +
      '<div class="add-head">' +
        '<input id="add-search" class="search-input" style="max-width:none" placeholder="اكتب كود الطالب أو جزء من الاسم…" autofocus>' +
      '</div>' +
      '<div class="add-hint small muted" id="add-hint">اكتب حرفين على الأقل، أو الصق قائمة أكواد كلها مرة واحدة.</div>' +
      '<div class="add-results" id="add-results">' + (s.results ? (rows || '<div class="empty">مفيش نتائج مطابقة</div>') : '') + '</div>' +
      '<div class="add-new" id="add-new"></div>' +
      '<div class="add-session">' +
        '<div class="add-count">أضفت في الجلسة دي: <strong>' + (s.added || []).length + '</strong></div>' +
        '<div class="added-chips" id="added-chips">' + addedList + '</div>' +
      '</div>' +
      '<div class="add-bulk">' +
        '<label class="small muted" for="add-bulk-text">أو الصق أكواد أو أسماء (كل واحد في سطر)</label>' +
        '<textarea id="add-bulk-text" rows="2" placeholder="S00001&#10;S00002"></textarea>' +
        '<div class="add-bulk-actions"><button type="button" class="btn btn-secondary btn-sm" data-add-bulk>إضافة القائمة</button>' +
        '<label class="btn btn-ghost btn-sm" for="add-file">من ملف Excel</label>' +
        '<input type="file" id="add-file" class="visually-hidden" accept=".xlsx,.csv">' +
        '<span class="small muted" id="add-bulk-note"></span></div>' +
      '</div>';

    modalShell('ضيف طلاب إلى: ' + esc(s.groupName), body,
      '<button class="btn btn-primary" data-close-add>تمام، خلصت</button>' +
      '<span class="small muted" style="align-self:center">الشاشة بتفضل مفتوحة عشان تضيف ورا بعض.</span>');

    const search = document.getElementById('add-search');
    if (search) {
      search.value = s.query || '';
      search.focus();
      let timer = null;
      search.addEventListener('input', function () {
        s.query = search.value;
        clearTimeout(timer);
        timer = setTimeout(function () { lookup(s.query); }, 180);
      });
      search.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          const first = (s.results || []).find(function (r) { return !r.in_group; });
          if (first) addStudents([first.id]);
        }
      });
    }
  }

  async function lookup(q) {
    const s = session;
    if (!s) return;
    const text = String(q || '').trim();
    if (text.length < 2 && !/^\d+$/.test(text)) {
      s.results = null;
      render();
      return;
    }
    try {
      const data = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/candidates?q=' + encodeURIComponent(text));
      if (!session || session.groupId !== s.groupId) return;
      s.results = data.students || [];
      render();
      const box = document.getElementById('add-new');
      if (box && !s.results.length && text.length >= 2) {
        box.innerHTML = '<div class="notice" style="margin-top:8px">مفيش طالب بالاسم أو الكود ده. ' +
          '<button type="button" class="btn btn-primary btn-sm" data-create-student="' + esc(text) + '">أضيفه كطالب جديد باسم «' + esc(text) + '»</button></div>';
      } else if (box) box.innerHTML = '';
    } catch (err) {
      toast(uiError(err), true);
    }
  }

  async function addStudents(ids) {
    const s = session;
    if (!s || !ids.length) return;
    try {
      const r = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/students', {
        method: 'POST',
        body: JSON.stringify({ student_ids: ids }),
      });
      (r.added || []).forEach(function (a) { s.added.push(a); });
      const notes = [];
      (r.skipped || []).forEach(function (x) { notes.push(x.name + ': ' + x.reason); });
      (r.warnings || []).forEach(function (x) { notes.push('تنبيه — ' + x.name + ': ' + x.reason); });
      s.query = '';
      s.results = null;
      render();
      const note = document.getElementById('add-bulk-note');
      if (note) note.textContent = notes.slice(0, 3).join(' · ');
      if (notes.length) toast(notes[0], !!(r.skipped || []).length);
    } catch (err) {
      toast(uiError(err), true);
    }
  }

  async function createStudent(name) {
    const s = session;
    if (!s) return;
    try {
      const r = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/students/new', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      s.added.push(r.student);
      s.query = '';
      s.results = null;
      render();
      toast('اتضاف ' + r.student.name + ' بكود ' + r.student.code + '. تقدر تكمّل بيانات ولي الأمر من ملف الطالب.');
    } catch (err) {
      toast(uiError(err), true);
    }
  }

  async function undo(id) {
    const s = session;
    if (!s) return;
    try {
      await call('/api/groups/' + encodeURIComponent(s.groupId) + '/students/remove', {
        method: 'POST',
        body: JSON.stringify({ student_ids: [id] }),
      });
      s.added = s.added.filter(function (a) { return a.id !== id; });
      s.results = null;
      render();
      toast('تم التراجع.');
    } catch (err) { toast(uiError(err), true); }
  }

  async function bulk(text) {
    const s = session;
    if (!s) return;
    const items = String(text || '').split(/[\n,;\t]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!items.length) return;
    const ids = [];
    const missing = [];
    for (const item of items) {
      try {
        const data = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/candidates?q=' + encodeURIComponent(item));
        const hit = (data.students || []).find(function (x) {
          return String(x.code).toLowerCase() === item.toLowerCase() || x.name === item;
        }) || (data.students || [])[0];
        if (hit && !hit.in_group) ids.push(hit.id); else if (!hit) missing.push(item);
      } catch (e) { missing.push(item); }
    }
    if (ids.length) await addStudents(ids);
    const note = document.getElementById('add-bulk-note');
    if (note && missing.length) note.textContent = 'مش لاقي: ' + missing.slice(0, 5).join('، ');
  }

  function readFileAsTable(file) {
    return new Promise(function (resolve, reject) {
      const fr = new FileReader();
      fr.onerror = reject;
      fr.onload = async function () {
        try {
          const b64 = String(fr.result).split(',')[1];
          const r = await call('/api/preview-table', { method: 'POST', body: JSON.stringify({ filename: file.name, data_base64: b64 }) });
          resolve(r.rows || []);
        } catch (e) { reject(e); }
      };
      fr.readAsDataURL(file);
    });
  }

  document.addEventListener('click', async function (e) {
    const opener = e.target.closest('[data-add-students]');
    if (opener) {
      e.preventDefault();
      session = { groupId: opener.dataset.addStudents, groupName: opener.dataset.groupName || '', added: [], results: null, query: '' };
      render();
      return;
    }
    if (e.target.closest('[data-close-add]') || e.target.matches('[data-add-students-backdrop]')) {
      e.preventDefault();
      const had = session && session.added.length;
      session = null;
      closeModal();
      if (had) await renderPage();
      return;
    }
    const row = e.target.closest('[data-add-student]');
    if (row && !row.disabled) {
      e.preventDefault();
      await addStudents([row.dataset.addStudent]);
      return;
    }
    const undoBtn = e.target.closest('[data-undo-student]');
    if (undoBtn) {
      e.preventDefault();
      await undo(undoBtn.dataset.undoStudent);
      return;
    }
    const createBtn = e.target.closest('[data-create-student]');
    if (createBtn) {
      e.preventDefault();
      await createStudent(createBtn.dataset.createStudent);
      return;
    }
    if (e.target.closest('[data-add-bulk]')) {
      e.preventDefault();
      const box = document.getElementById('add-bulk-text');
      await bulk(box ? box.value : '');
      if (box) box.value = '';
    }
  });

  document.addEventListener('change', async function (e) {
    if (e.target.id !== 'add-file' || !e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    e.target.value = '';
    try {
      const rows = await readFileAsTable(file);
      const items = [];
      rows.forEach(function (r) {
        r.forEach(function (cell) {
          const v = String(cell || '').trim();
          if (v && !/^(الكود|الاسم|اسم الطالب|code|name)$/i.test(v)) items.push(v);
        });
      });
      await bulk(items.join('\n'));
    } catch (err) { toast(uiError(err, 'تعذر قراءة الملف'), true); }
  });

  /* the button sits next to تعديل on every group row */
  const _groupsPage = groupsPage;
  groupsPage = async function () {
    const html = await _groupsPage();
    setTimeout(function () {
      document.querySelectorAll('[data-edit-group]').forEach(function (btn) {
        if (btn.parentNode.querySelector('[data-add-students]')) return;
        const id = btn.dataset.editGroup;
        const row = btn.closest('tr');
        const name = row ? (row.querySelector('strong') || {}).textContent || '' : '';
        const b = document.createElement('button');
        b.className = 'link-btn';
        b.dataset.addStudents = id;
        b.dataset.groupName = name;
        b.textContent = 'ضيف طلاب';
        btn.parentNode.insertBefore(b, btn);
      });
    }, 0);
    return html;
  };
})();
