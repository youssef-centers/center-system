import io
p = 'server.mjs'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

# 1) the overview rows carry the last follow-up
rep("        attended_month: present, absent_month: absent,",
    """        attended_month: present, absent_month: absent,
        followup_count: (doc.followups || []).filter((f) => f.student_id === en.student_id && f.group_id === gid).length,
        last_followup: (doc.followups || []).filter((f) => f.student_id === en.student_id && f.group_id === gid)
          .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null,""", 'overview follow-up')

# 2) follow-up endpoints
anchor = "  /* ---- new-student follow-up: leads, trials, who still has not enrolled ---- */"
assert s.count(anchor) == 1
block = r'''  /* ---- did the office call the guardian, and what came of it ---- */
  if (p.startsWith('/api/followups/') && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية متابعة أولياء الأمور.' });
    const rest = p.slice('/api/followups/'.length).split('/');
    const gid = decodeURIComponent(rest[0] || '');
    const sid = decodeURIComponent(rest[1] || '');
    const items = (doc.followups || []).filter((f) => f.group_id === gid && f.student_id === sid)
      .sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 10);
    return sendJson(res, 200, { items: items });
  }
  if (p === '/api/followups' && method === 'POST') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية تسجيل المتابعة.' });
    const gid = String(body.group_id || '');
    const sid = String(body.student_id || '');
    const result = String(body.result || '').trim();
    const RESULTS = ['answered', 'no_answer', 'promise', 'wrong_number'];
    if (!gid || !sid) return sendJson(res, 400, { error: 'اختار الطالب أولًا.' });
    if (RESULTS.indexOf(result) < 0) return sendJson(res, 400, { error: 'اختار نتيجة المتابعة.' });
    const st = (doc.students || []).find((x) => x.id === sid);
    if (!st) return sendJson(res, 404, { error: 'الطالب غير موجود.' });
    const item = {
      id: 'fu-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      group_id: gid, student_id: sid, result: result,
      note: String(body.note || '').trim().slice(0, 300),
      by: user.name || '', at: new Date().toISOString(),
    };
    doc.followups = doc.followups || [];
    doc.followups.unshift(item);
    doc.audit = doc.audit || [];
    doc.audit.unshift({ actor_name: user.name, action: 'متابعة ولي أمر — ' + st.name, entity_type: 'student',
      entity_id: sid, created_at: item.at, before_json: null, after_json: null });
    await store.saveCenter(center.id, doc);
    return sendJson(res, 200, { ok: true, item: item });
  }

'''
s = s.replace(anchor, block + anchor)
io.open(p, 'w', encoding='utf-8').write(s)
print('written')
