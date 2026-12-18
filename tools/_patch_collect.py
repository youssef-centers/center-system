import io
p = 'tools/source-v1.13.html'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

rep("  function attendanceRowsFor(groupId, date) {",
    "  function attendanceRowsFor(groupId, date, withMoney) {", 'signature')

rep("""    const history = sessionDatesBefore(sessions, day);
    const mark = (row) => {
      const b = blocks[row.student_id] || null;
      const out = !!(b && b.exhausted);
      return Object.assign(row, { outside_block: out, block: out ? b : null,
        block_bought: b ? b.bought : null,
        sub_note: out ? null : lastOfMonthNote(b, days, day, !!(row && row.status)),
        abs: absenceHistory(sessions, history, row.student_id) });
    };""",
"""    const history = sessionDatesBefore(sessions, day);
    const openDue = {};
    if (withMoney) {
      const paidByInv = {};
      (DB.payments || []).forEach((pay) => {
        if (pay.voided_at || !pay.invoice_id) return;
        paidByInv[pay.invoice_id] = (paidByInv[pay.invoice_id] || 0) + Number(pay.amount || 0);
      });
      (DB.invoices || []).forEach((inv) => {
        if (inv.voided_at || inv.group_name !== g.name) return;
        const paid = inv.paid != null ? Number(inv.paid) : (paidByInv[inv.id] || 0);
        const balance = Math.max(0, Number(inv.amount || 0) - paid);
        if (balance <= 0) return;
        const cur = openDue[inv.student_id] || { invoice_id: inv.id, balance: 0, count: 0, due_date: '9999-99-99' };
        cur.balance += balance;
        cur.count += 1;
        const due = String(inv.due_date || '9999-99-99').slice(0, 10);
        if (due < cur.due_date) { cur.due_date = due; cur.invoice_id = inv.id; }
        openDue[inv.student_id] = cur;
      });
    }
    const mark = (row) => {
      const b = blocks[row.student_id] || null;
      const out = !!(b && b.exhausted);
      const due = withMoney ? openDue[row.student_id] : null;
      return Object.assign(row, { outside_block: out, block: out ? b : null,
        block_bought: b ? b.bought : null,
        sub_note: out ? null : lastOfMonthNote(b, days, day, !!(row && row.status)),
        abs: absenceHistory(sessions, history, row.student_id),
        due: due ? due.balance : 0,
        due_invoice: due ? due.invoice_id : '',
        due_count: due ? due.count : 0 });
    };""", 'due in rows')

rep("      return Promise.resolve(attendanceRowsFor(seg[2], q.get('session_date') || DB.today));",
    "      return Promise.resolve(attendanceRowsFor(seg[2], q.get('session_date') || DB.today, u.role === 'owner' || u.role === 'secretary'));", 'get with money')

# the button on the attendance row
rep("""${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}${absChip(r)}""",
"""${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}${absChip(r)}${(r.due>0&&isManager())?`<button type="button" class="btn btn-secondary btn-sm att-due" data-pay-invoice="${r.due_invoice}">تحصيل ${money(r.due)}</button>`:''}""", 'collect button')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
