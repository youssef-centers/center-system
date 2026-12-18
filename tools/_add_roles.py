import io

p = '/downloads/center-system/server.mjs'
s = io.open(p, encoding='utf-8').read()
n = 0


def rep(old, new, label):
    global s, n
    assert s.count(old) == 1, (label, s.count(old))
    s = s.replace(old, new)
    n += 1
    print('ok:', label)


# 1) the WhatsApp outbox log is office-only
rep("""  if (p === '/api/wa/log' && method === 'GET') {
    const [rows, counts] = await Promise.all([store.waLog(center.id, 30), store.waCounts(center.id)]);""",
    """  if (p === '/api/wa/log' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'سجل الواتساب للمالك والسكرتارية بس.' });
    const [rows, counts] = await Promise.all([store.waLog(center.id, 30), store.waCounts(center.id)]);""",
    'wa/log office only')

# 2) month-against-month is office-only
rep("""  if (p === '/api/compare' && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية هذه المقارنة.' });""",
    """  if (p === '/api/compare' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'المقارنة دي للمالك والسكرتارية بس.' });""",
    'compare office only')

# 3) teachers' performance is office-only
rep("""  if (p === '/api/teachers/performance' && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض أداء المعلمين.' });""",
    """  if (p === '/api/teachers/performance' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'أداء المعلمين للمالك والسكرتارية بس.' });""",
    'performance office only')

# 4) settings: office-only for reading as well as writing
rep("""  if (p === '/api/settings') {
    if (method === 'GET') return sendJson(res, 200, maskSettings(doc.settings || {}));""",
    """  if (p === '/api/settings') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'الإعدادات للمالك والسكرتارية بس.' });
    if (method === 'GET') return sendJson(res, 200, maskSettings(doc.settings || {}));""",
    'settings read guard')

# 5) today-board: a teacher gets his own groups, no money, no guardian numbers
rep("""    return sendJson(res, 200, { date: today, absences, dues, makeups, streaks: streaks.slice(0, 20),
      counts: { absences: absences.length, dues: dues.length, makeups: makeups.length, streaks: streaks.length,
        dues_total: Math.round(dues.reduce((a, r) => a + r.balance, 0)) } });""",
    """    // A teacher sees his own groups only, and no money and no guardian numbers:
    // those belong to the office, not to the classroom screen.
    const noGuardian = (r) => { const o = Object.assign({}, r); delete o.guardian_phone; delete o.guardian_name; return o; };
    const hide = user.role === 'teacher';
    const outAbs = hide ? absences.map(noGuardian) : absences;
    const outDues = hide ? [] : dues;
    const outMake = hide ? makeups.map(noGuardian) : makeups;
    const outStreaks = hide ? streaks.map(noGuardian) : streaks;
    return sendJson(res, 200, { date: today, absences: outAbs, dues: outDues, makeups: outMake, streaks: outStreaks.slice(0, 20),
      counts: { absences: outAbs.length, dues: outDues.length, makeups: outMake.length, streaks: outStreaks.length,
        dues_total: Math.round(outDues.reduce((a, r) => a + r.balance, 0)) } });""",
    'today-board teacher view')

# 6) exams: the student picker holds the teacher's own students
rep("""        students: (doc.students || []).filter((x) => x.status !== 'archived').map((x) => ({ id: x.id, name: x.name, code: x.code })) });""",
    """        students: (doc.students || []).filter((x) => x.status !== 'archived')
          .filter((x) => user.role !== 'teacher' || (doc.enrollments || []).some((e) => e.student_id === x.id
            && e.status !== 'dropped' && mine(groupOf(e.group_id))))
          .map((x) => ({ id: x.id, name: x.name, code: x.code })) });""",
    'exams student list')

# 7) makeups: same picker rule, and no guardian numbers for a teacher
rep("""        students: (doc.students || []).filter((x) => x.status !== 'archived').map((x) => ({ id: x.id, name: x.name, code: x.code })),
        groups: (doc.groups || []).filter((g) => g.active !== 0 && mine(g)).map((g) => ({ id: g.id, name: g.name })) });""",
    """        students: (doc.students || []).filter((x) => x.status !== 'archived')
          .filter((x) => user.role !== 'teacher' || (doc.enrollments || []).some((e) => e.student_id === x.id
            && e.status !== 'dropped' && mine(groupOf(e.group_id))))
          .map((x) => ({ id: x.id, name: x.name, code: x.code })),
        groups: (doc.groups || []).filter((g) => g.active !== 0 && mine(g)).map((g) => ({ id: g.id, name: g.name })) });""",
    'makeups student list')

rep("""    const view = (m) => {
      const st = studentOf(m.student_id);
      const g = groupOf(m.group_id);
      return Object.assign({}, m, { student_name: st.name || '', student_code: st.code || '', group_name: g.name || '',
        guardian_phone: st.guardian_phone || '', is_today: m.date === today, past: String(m.date) < today });
    };""",
    """    const view = (m) => {
      const st = studentOf(m.student_id);
      const g = groupOf(m.group_id);
      const row = Object.assign({}, m, { student_name: st.name || '', student_code: st.code || '', group_name: g.name || '',
        guardian_phone: st.guardian_phone || '', is_today: m.date === today, past: String(m.date) < today });
      if (user.role === 'teacher') delete row.guardian_phone;
      return row;
    };""",
    'makeups hide guardian phone')

# 8) exams + makeups: a teacher cannot write into someone else's group
rep("""    if (p === '/api/exams' && method === 'POST') {
      const g = groupOf(body.group_id);
      if (!g.id) return sendJson(res, 400, { error: 'اختر المجموعة أولًا.' });""",
    """    if (p === '/api/exams' && method === 'POST') {
      const g = groupOf(body.group_id);
      if (!g.id) return sendJson(res, 400, { error: 'اختر المجموعة أولًا.' });
      if (!mine(g)) return sendJson(res, 403, { error: 'المجموعة دي مش بتاعتك.' });""",
    'exams create own group')

rep("""      const g = groupOf(body.group_id);
      if (!g.id) return sendJson(res, 400, { error: 'اختر المجموعة أولًا.' });
      const date = String(body.date || '').slice(0, 10);""",
    """      const g = groupOf(body.group_id);
      if (!g.id) return sendJson(res, 400, { error: 'اختر المجموعة أولًا.' });
      if (!mine(g)) return sendJson(res, 403, { error: 'المجموعة دي مش بتاعتك.' });
      const date = String(body.date || '').slice(0, 10);""",
    'makeups create own group')

rep("""    const m = /^\\/api\\/makeups\\/([^/]+)$/.exec(p);
    if (m && (method === 'PUT' || method === 'POST')) {
      const entry = doc.makeups.find((x) => x.id === m[1]);
      if (!entry) return sendJson(res, 404, { error: 'الحجز غير موجود.' });""",
    """    const m = /^\\/api\\/makeups\\/([^/]+)$/.exec(p);
    if (m && (method === 'PUT' || method === 'POST')) {
      const entry = doc.makeups.find((x) => x.id === m[1]);
      if (!entry) return sendJson(res, 404, { error: 'الحجز غير موجود.' });
      if (!mine(groupOf(entry.group_id))) return sendJson(res, 403, { error: 'الحجز ده مش بتاع مجموعاتك.' });""",
    'makeups update own group')

rep("""    if (m && method === 'DELETE') {
      doc.makeups = doc.makeups.filter((x) => x.id !== m[1]);""",
    """    if (m && method === 'DELETE') {
      const gone = doc.makeups.find((x) => x.id === m[1]);
      if (gone && !mine(groupOf(gone.group_id))) return sendJson(res, 403, { error: 'الحجز ده مش بتاع مجموعاتك.' });
      doc.makeups = doc.makeups.filter((x) => x.id !== m[1]);""",
    'makeups delete own group')

# 9) attendance export: a teacher exports his own group only
rep("""    if (kind === 'attendance') {
      const gid = url.searchParams.get('group_id') || (doc.groups || [])[0] && (doc.groups || [])[0].id;
      if (!gid) return sendJson(res, 400, { error: 'مفيش مجموعات بعد.' });""",
    """    if (kind === 'attendance') {
      const myGroups = (doc.groups || []).filter((g) => user.role !== 'teacher' || g.teacher_id === user.id);
      const gid = url.searchParams.get('group_id') || (myGroups[0] && myGroups[0].id);
      if (!gid) return sendJson(res, 400, { error: 'مفيش مجموعات بعد.' });
      if (user.role === 'teacher') {
        const own = (doc.groups || []).find((g) => g.id === gid);
        if (!own || own.teacher_id !== user.id) return sendJson(res, 403, { error: 'تصدير الحضور لمجموعاتك بس.' });
      }""",
    'export attendance own group')

io.open(p, 'w', encoding='utf-8').write(s)
print('replacements:', n)
