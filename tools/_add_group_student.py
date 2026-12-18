import io
p = 'server.mjs'
s = io.open(p, encoding='utf-8').read()

anchor = "  /* ---- new-student follow-up: leads, trials, who still has not enrolled ---- */"
assert s.count(anchor) == 1, s.count(anchor)

block = r'''  /* ---- one student inside one group: attendance, grades and money ---- */
  if (p.startsWith('/api/group-student/') && method === 'GET') {
    if (user.role === 'student' || user.role === 'parent') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض ملف الطالب.' });
    const rest = p.slice('/api/group-student/'.length).split('/');
    const gid = decodeURIComponent(rest[0] || '');
    const sid = decodeURIComponent(rest[1] || '');
    const g = (doc.groups || []).find((x) => x.id === gid);
    if (!g) return sendJson(res, 404, { error: 'المجموعة غير موجودة.' });
    if (user.role === 'teacher' && g.teacher_id !== user.id) return sendJson(res, 403, { error: 'هذه المجموعة ليست مسندة إليك.' });
    const st = (doc.students || []).find((x) => x.id === sid);
    if (!st) return sendJson(res, 404, { error: 'الطالب غير موجود.' });
    const en = (doc.enrollments || []).find((e) => e.group_id === gid && e.student_id === sid) || null;
    const money = (n) => Number(n || 0);
    const today = todayISO();

    const paidByInv = {};
    (doc.payments || []).forEach((pay) => {
      if (pay.voided_at || !pay.invoice_id) return;
      paidByInv[pay.invoice_id] = (paidByInv[pay.invoice_id] || 0) + money(pay.amount);
    });

    const sessions = (doc.sessions && doc.sessions[gid]) || {};
    const hist = Object.keys(sessions).sort().map((d) => {
      const row = (sessions[d] || []).find((r) => r.student_id === sid);
      return row && row.status ? { date: d, status: row.status, note: row.note || '' } : null;
    }).filter(Boolean);
    const nOf = (x) => hist.filter((h) => h.status === x).length;
    const total = hist.length;
    const present = nOf('present') + nOf('late');

    const grades = (doc.grades || []).filter((x) => x.group_id === gid && x.student_id === sid)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .map((x) => ({ month: x.exam_month || '', title: x.exam_title || '', score: x.score, max_score: x.max_score,
        by: x.entered_by_name || '', at: String(x.created_at || '').slice(0, 10) }));

    const invoices = (doc.invoices || [])
      .filter((i) => !i.voided_at && i.student_id === sid && (i.group_name === g.name || (en && i.enrollment_id === en.enrollment_id)))
      .map((i) => {
        const paid = i.paid != null ? money(i.paid) : (paidByInv[i.id] || 0);
        const balance = Math.max(0, money(i.amount) - paid);
        return { id: i.id, number: i.number || '', period: i.period_label || '', amount: money(i.amount), paid: paid,
          balance: balance, due_date: String(i.due_date || '').slice(0, 10), open: balance > 0,
          late: balance > 0 && String(i.due_date || today).slice(0, 10) < today };
      })
      .sort((a, b) => String(b.due_date || '').localeCompare(String(a.due_date || '')));
    const billed = invoices.reduce((a, i) => a + i.amount, 0);
    const paidTotal = invoices.reduce((a, i) => a + i.paid, 0);
    const openTotal = invoices.reduce((a, i) => a + i.balance, 0);
    const payments = (doc.payments || [])
      .filter((pay) => !pay.voided_at && invoices.some((i) => i.id === pay.invoice_id))
      .sort((a, b) => String(b.paid_at || '').localeCompare(String(a.paid_at || '')))
      .slice(0, 6)
      .map((pay) => ({ receipt: pay.receipt_no || '', amount: money(pay.amount), method: pay.method || 'cash',
        at: String(pay.paid_at || '').slice(0, 10), by: pay.collected_by || '' }));

    const teacher = (doc.teachers || []).find((t) => t.id === g.teacher_id) || (doc.users || []).find((u) => u.id === g.teacher_id) || {};
    return sendJson(res, 200, {
      student: { id: st.id, name: st.name || '', code: st.code || '', grade: st.grade || '', status: st.status || 'active',
        guardian_name: st.guardian_name || '', guardian_phone: st.guardian_phone || '', student_phone: st.student_phone || '',
        notes: st.notes || '' },
      group: { id: g.id, name: g.name || '', subject: g.subject || '', teacher_name: teacher.name || '',
        days_label: g.days_label || g.weekday || '', starts_at: g.starts_at || '', ends_at: g.ends_at || '',
        default_fee: money(g.default_fee), billing_cycle: g.billing_cycle || 'monthly' },
      enrollment: en ? { fee: money(en.fee), discount: money(en.discount),
        billing_cycle: en.billing_cycle || g.billing_cycle || 'monthly',
        start_date: String(en.start_date || '').slice(0, 10), status: en.status || 'active' } : null,
      attendance: {
        total: total, present: present, absent: nOf('absent'), excused: nOf('excused'), late: nOf('late'),
        rate: total ? Math.round((present / total) * 100) : null,
        recent: hist.slice(-10).reverse(),
        absences: hist.filter((h) => h.status === 'absent' || h.status === 'excused').slice(-8).reverse(),
      },
      grades: grades,
      money: { billed: billed, paid: paidTotal, open: openTotal, invoices: invoices.slice(0, 8), payments: payments },
      can_manage: user.role === 'owner' || user.role === 'secretary',
    });
  }

'''

s = s.replace(anchor, block + anchor)
io.open(p, 'w', encoding='utf-8').write(s)
print('endpoint added')
