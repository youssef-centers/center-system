/* Attendance that keeps working when the centre has no internet.
   - the app shell is cached by a service worker, so the screen opens offline
   - the last roster the device saw is kept in IndexedDB, so the list is there
   - marks made offline go into a queue on the device and are sent up as soon as
     the network returns; the server stays the only place the data really lives
   Nothing here touches money, invoices or any other screen. */
(function () {
  const DB_NAME = 'cs-offline';
  const DB_VERSION = 1;
  const SESSION_KEY = 'cs.session';
  const SYNC_EVERY_MS = 15000;

  let dbPromise = null;
  let syncing = false;
  let lastSyncAt = null;
  let lastConflicts = [];
  let lastError = '';
  let timer = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      let req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains('snap')) db.createObjectStore('snap');
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function idb(store, mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, mode);
        const os = tx.objectStore(store);
        let out;
        try { out = fn(os); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  const snapKey = (gid, date) => 'att:' + gid + ':' + date;

  function put(store, value, key) {
    return idb(store, 'readwrite', function (os) { return key === undefined ? os.put(value) : os.put(value, key); });
  }
  function get(store, key) {
    return idb(store, 'readonly', function (os) { return os.get(key); });
  }
  function del(store, key) {
    return idb(store, 'readwrite', function (os) { return os.delete(key); });
  }
  function all(store) {
    return idb(store, 'readonly', function (os) { return os.getAll(); });
  }

  /* ---------- the session, so the shell can open with no network ---------- */
  function saveSession(me) {
    try {
      if (!me || !me.user) return;
      localStorage.setItem(SESSION_KEY, JSON.stringify({ user: me.user, center: me.center || null, at: new Date().toISOString() }));
    } catch (e) { /* storage full or blocked: offline login just will not be offered */ }
  }
  function cachedSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return s && s.user ? s : null;
    } catch (e) { return null; }
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }
  // Signing out on a shared phone has to take the centre's roster with it.
  async function clearAll() {
    clearSession();
    try {
      const db = await openDb();
      const tx = db.transaction(['snap', 'queue'], 'readwrite');
      tx.objectStore('snap').clear();
      tx.objectStore('queue').clear();
      await new Promise((res) => { tx.oncomplete = res; tx.onerror = res; tx.onabort = res; });
    } catch (e) { /* nothing stored is fine */ }
  }
  function restoreSession() {
    const s = cachedSession();
    if (!s) return false;
    const st = appState();
    if (!st) return false;
    st.user = s.user;
    st.center = s.center;
    st.page = 'attendance';
    return true;
  }

  /* ---------- what the device remembers from the last online visit ---------- */
  function saveGroups(groups) {
    if (!Array.isArray(groups) || !groups.length) return Promise.resolve();
    return put('snap', { groups: groups, at: new Date().toISOString() }, 'groups').catch(function () {});
  }
  function cachedGroups() {
    return get('snap', 'groups').then(function (row) { return row && row.groups ? row.groups : []; }).catch(function () { return []; });
  }
  function saveAttendance(gid, date, rows) {
    if (!gid || !date || !Array.isArray(rows)) return Promise.resolve();
    return put('snap', { rows: rows, at: new Date().toISOString() }, snapKey(gid, date)).catch(function () {});
  }
  function cachedAttendance(gid, date) {
    return get('snap', snapKey(gid, date)).catch(function () { return null; });
  }

  /* ---------- the queue of marks made with no network ---------- */
  function queueAttendance(item) {
    return all('queue').then(function (items) {
      const same = items.find(function (q) { return q.gid === item.gid && q.date === item.date; });
      const now = new Date().toISOString();
      if (same) {
        const byStudent = {};
        (same.records || []).forEach(function (r) { byStudent[r.student_id] = r; });
        (item.records || []).forEach(function (r) {
          const prev = byStudent[r.student_id];
          byStudent[r.student_id] = Object.assign({}, r, { base_status: prev ? prev.base_status : (r.base_status || '') });
        });
        same.records = Object.keys(byStudent).map(function (k) { return byStudent[k]; });
        same.groupName = item.groupName || same.groupName;
        same.updatedAt = now;
        return put('queue', same).then(function () { return same; });
      }
      const row = {
        id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        gid: item.gid, date: item.date, groupName: item.groupName || '',
        records: item.records || [], createdAt: now, updatedAt: now, tries: 0,
      };
      return put('queue', row).then(function () { return row; });
    });
  }
  function pendingItems() { return all('queue').catch(function () { return []; }); }

  /* the marks still waiting to go up, overlaid on whatever the screen shows */
  function applyLocal(gid, date, rows) {
    return pendingItems().then(function (items) {
      const hit = items.find(function (q) { return q.gid === gid && q.date === date; });
      if (!hit) return rows || [];
      const by = {};
      hit.records.forEach(function (r) { by[r.student_id] = r; });
      return (rows || []).map(function (r) {
        const local = by[r.student_id];
        return local ? Object.assign({}, r, { status: local.status, note: local.note || r.note, local: true }) : r;
      });
    }).catch(function () { return rows || []; });
  }

  /* ---------- syncing ---------- */
  function appState() {
    try { return state; } catch (e) { return null; }
  }
  function say(msg, bad) {
    try { if (window.toast) window.toast(msg, !!bad); } catch (e) {}
  }
  function refreshPage() {
    try {
      const st = appState();
      if (st && st.page === 'attendance' && typeof renderPage === 'function') return renderPage();
    } catch (e) {}
    return Promise.resolve();
  }

  function sync(manual) {
    if (syncing) return Promise.resolve({ skipped: true });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (manual) say('لسه مفيش نت. أول ما الشبكة ترجع المزامنة بتحصل لوحدها.', true);
      return Promise.resolve({ skipped: true });
    }
    return pendingItems().then(function (items) {
      if (!items.length) {
        if (manual) say('مفيش حاجة مستنية المزامنة');
        return { applied: 0 };
      }
      syncing = true;
      lastError = '';
      refreshBar();
      let applied = 0;
      const conflicts = [];
      let chain = Promise.resolve();
      items.forEach(function (item) {
        chain = chain.then(function () {
          return window.DEMO.api('/api/attendance/' + encodeURIComponent(item.gid), {
            method: 'POST',
            body: JSON.stringify({ session_date: item.date, records: item.records, offline_sync: true }),
          }).then(function (res) {
            applied += Number((res && res.applied) || 0);
            ((res && res.conflicts) || []).forEach(function (c) {
              conflicts.push(Object.assign({ group: item.groupName, date: item.date }, c));
            });
            return del('queue', item.id);
          }).catch(function (e) {
            const offline = !!(e && (e.offline || e.status === 0));
            if (offline) throw e;
            item.tries = (item.tries || 0) + 1;
            item.lastError = (e && e.message) || '';
            lastError = item.lastError;
            return put('queue', item);
          });
        });
      });
      return chain.then(function () {
        lastSyncAt = new Date().toISOString();
        lastConflicts = conflicts;
        syncing = false;
        if (applied) say('تمت مزامنة ' + applied + ' سجل حضور مع السيرفر');
        if (conflicts.length) say(conflicts.length + ' سجل اتغيّر من جهاز تاني — راجعه تحت', true);
        if (!applied && !conflicts.length && lastError) say('المزامنة اتعطلت: ' + lastError, true);
        refreshBar();
        return refreshPage();
      }).catch(function (e) {
        syncing = false;
        refreshBar();
        return { applied: applied, pending: true };
      });
    });
  }

  /* ---------- what the user sees ---------- */
  function pendingCount() {
    return pendingItems().then(function (items) {
      return items.reduce(function (n, q) { return n + (q.records ? q.records.length : 0); }, 0);
    }).catch(function () { return 0; });
  }

  function barHtml(cachedAt) {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const st = appState();
    let mode = online ? 'online' : 'offline';
    let text = online ? 'متصل بالسيرفر — التسجيل بيتحفظ على طول' : 'مفيش نت — التسجيل بيتحفظ على الجهاز وهيتزامن لوحده أول ما الشبكة ترجع';
    if (syncing) { mode = 'syncing'; text = 'بيزامن السجلات اللي على الجهاز…'; }
    const queued = (st && st.__attQueued) || 0;
    if (!syncing && queued) {
      mode = 'pending';
      text = queued + ' سجل حضور على الجهاز مستني المزامنة' + (online ? '' : ' (مستني الشبكة)');
    }
    if (!syncing && !queued && lastConflicts.length) {
      mode = 'conflict';
      text = lastConflicts.length + ' سجل اتغيّر من جهاز تاني ومحتاج مراجعة: ' +
        lastConflicts.slice(0, 3).map(function (c) { return c.name || ''; }).filter(Boolean).join('، ');
    }
    if (!syncing && !queued && !lastConflicts.length && lastSyncAt && online) {
      text = 'متصل بالسيرفر — آخر مزامنة ' + timeOf(lastSyncAt);
    }
    if (cachedAt && !queued && !lastConflicts.length) text = 'نسخة محفوظة على الجهاز من ' + timeOf(cachedAt) + ' — ' + (online ? 'اتصل بالسيرفر للتحديث' : 'مفيش نت');
    const btn = queued && !syncing
      ? '<button type="button" class="btn btn-sm btn-secondary" data-action="sync-now">زامن الآن</button>'
      : '';
    return '<div class="att-sync" id="att-sync" data-state="' + mode + '" data-cached-at="' + esc(cachedAt || '') + '"><span class="dot"></span><span class="txt">' +
      esc(text) + '</span>' + btn + '</div>';
  }
  function timeOf(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function refreshBar() {
    return pendingCount().then(function (n) {
      const st = appState();
      if (st) st.__attQueued = n;
      const el = document.getElementById('att-sync');
      if (!el) return;
      const holder = document.createElement('div');
      holder.innerHTML = barHtml(el.getAttribute('data-cached-at') || '');
      const next = holder.firstElementChild;
      if (next) el.replaceWith(next);
    }).catch(function () {});
  }

  /* the bar the attendance screen prints, with the pending count already in it */
  function bar(cachedAt) {
    const st = appState();
    if (st) st.__attQueued = st.__attQueued || 0;
    return barHtml(cachedAt);
  }
  function barWithCount(cachedAt) {
    return pendingCount().then(function (n) {
      const st = appState();
      if (st) st.__attQueued = n;
      return barHtml(cachedAt);
    });
  }

  /* ---------- wiring ---------- */
  function init() {
    try {
      if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('/sw.js').catch(function () {});
      }
    } catch (e) {}
    window.addEventListener('online', function () { refreshBar(); sync(false); });
    window.addEventListener('offline', function () { refreshBar(); });
    document.addEventListener('click', function (e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-action="sync-now"]') : null;
      if (!b) return;
      e.preventDefault();
      sync(true);
    });
    if (timer) clearInterval(timer);
    timer = setInterval(function () {
      if (navigator.onLine === false) return;
      pendingItems().then(function (items) { if (items.length) sync(false); });
    }, SYNC_EVERY_MS);
    setTimeout(function () { sync(false); }, 1500);
  }

  window.OfflineAtt = {
    init: init,
    sync: sync,
    pendingCount: pendingCount,
    saveSession: saveSession,
    restoreSession: restoreSession,
    clearSession: clearSession,
    clearAll: clearAll,
    cachedSession: cachedSession,
    saveGroups: saveGroups,
    cachedGroups: cachedGroups,
    saveAttendance: saveAttendance,
    cachedAttendance: cachedAttendance,
    queueAttendance: queueAttendance,
    applyLocal: applyLocal,
    bar: bar,
    barWithCount: barWithCount,
    refreshBar: refreshBar,
    lastConflicts: function () { return lastConflicts; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
