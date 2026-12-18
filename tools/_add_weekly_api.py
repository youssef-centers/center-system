import io
p = 'server.mjs'
s = io.open(p, encoding='utf-8').read()

anchor = "  /* ---- did the office call the guardian, and what came of it ---- */"
assert s.count(anchor) == 1

block = r'''  /* ---- the owner's week: who keeps missing, who is behind on money, whose block ran out ---- */
  if (p === '/api/weekly-report' && method === 'GET') {
    if (user.role !== 'owner' && user.role !== 'secretary') return sendJson(res, 403, { error: 'هذا الحساب لا يملك صلاحية عرض التقرير الأسبوعي.' });
    const today = todayISO();
    const from = new Date(new Date(today + 'T00:00:00Z').getTime() - 6 * 86400000).toISOString().slice(0, 10);
    const money = (n) => Number(n || 0);
    const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);

    // 1) missed more than once this week
    const missed = {};
    (doc.attendanceRows || []).forEach((a) => {
      const d = String(a.session_date || '').slice(0, 10);
      if (!d || d < from || d > today) return;
      if (a.status !== 'absent') return;
      const key = a.student_id + '|' + (a.group_name || '');
      const rec = missed[key] || { student_id: a.student_id, name: '', group: a.group_name || '', count: 0, dates: [] };
      rec.count += 1;
      rec.dates.push(d);
      missed[key] = rec;
    });
    const absentees = Object.keys(missed).map((k) => {
      const rec = missed[k];
      const st = (doc.students || []).find((x) => x.id === rec.student_id) || {};
      return { name: st.name || '', code: st.code || '', group: rec.group, count: rec.count,
        dates: rec.dates.sort().slice(-4), guardian_phone: st.guardian_phone || '' };
    }).filter((r) => r.count >= 2).sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name), 'ar'));

    // 2) behind on money
    const paidByInv = {};
    (doc.payments || []).forEach((pay) => {
      if (pay.voided_at || !pay.invoice_id) return;
      paidByInv[pay.invoice_id] = (paidByInv[pay.invoice_id] || 0) + money(pay.amount);
    });
    const lateBy = {};
    (doc.invoices || []).forEach((inv) => {
      if (inv.voided_at) return;
      const paid = inv.paid != null ? money(inv.paid) : (paidByInv[inv.id] || 0);
      const balance = Math.max(0, money(inv.amount) - paid);
      if (balance <= 0) return;
      const due = String(inv.due_date || today).slice(0, 10);
      if (due >= today) return;
      const rec = lateBy[inv.student_id] || { student_id: inv.student_id, amount: 0, invoices: 0, oldest: due, group: inv.group_name || '' };
      rec.amount += balance;
      rec.invoices += 1;
      if (due < rec.oldest) rec.oldest = due;
      if (!rec.group) rec.group = inv.group_name || '';
      lateBy[inv.student_id] = rec;
    });
    const latePayers = Object.keys(lateBy).map((sid) => {
      const rec = lateBy[sid];
      const st = (doc.students || []).find((x) => x.id === sid) || {};
      return { name: st.name || '', code: st.code || '', group: rec.group, amount: rec.amount,
        invoices: rec.invoices, days_late: daysBetween(rec.oldest, today), guardian_phone: st.guardian_phone || '' };
    }).sort((a, b) => b.days_late - a.days_late || b.amount - a.amount);

    // 3) the session block ran out
    const exhausted = [];
    (doc.enrollments || []).filter((e) => e.status !== 'dropped').forEach((en) => {
      const g = (doc.groups || []).find((x) => x.id === en.group_id);
      if (!g) return;
      const cycle = en.billing_cycle || g.billing_cycle || 'monthly';
      if (cycle === 'monthly') return;
      const bought = Number(en.sessions_bought || 0);
      if (!(bought > 0)) return;
      const start = String(en.block_started_at || en.start_date || today).slice(0, 10);
      const seen = {};
      (doc.attendanceRows || []).forEach((a) => {
        if (a.student_id !== en.student_id || a.group_name !== g.name || !a.status) return;
        const d = String(a.session_date || '').slice(0, 10);
        if (d < start) return;
        if (en.block_started_ts && a.created_at && String(a.created_at) < en.block_started_ts) return;
        seen[d] = 1;
      });
      const used = Object.keys(seen).length;
      const left = Math.max(0, bought - used);
      if (left > 0) return;
      const st = (doc.students || []).find((x) => x.id === en.student_id) || {};
      exhausted.push({ name: st.name || '', code: st.code || '', group: g.name || '',
        bought: bought, used: used, guardian_phone: st.guardian_phone || '' });
    });
    exhausted.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));

    return sendJson(res, 200, {
      from: from, to: today,
      absentees: absentees.slice(0, 40), late_payers: latePayers.slice(0, 40), exhausted: exhausted.slice(0, 40),
      totals: { absentees: absentees.length, late_payers: latePayers.length, exhausted: exhausted.length,
        late_amount: latePayers.reduce((a, r) => a + r.amount, 0) },
    });
  }

'''
s = s.replace(anchor, block + anchor)
io.open(p, 'w', encoding='utf-8').write(s)
print('weekly endpoint added')
