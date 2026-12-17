import io

p = 'server.mjs'
s = io.open(p, encoding='utf-8').read()

old_state = """      let state = 'none';
      let daysLate = null;
      let daysLeft = null;
      let period = '';
      let amount = openTotal;
      if (open.length) {
        const first = open[0].inv;
        period = first.period_label || '';
        const due = String(first.due_date || today).slice(0, 10);
        if (due < today) { state = 'late'; daysLate = dayDiff(due, today); }
        else { state = 'due'; daysLeft = dayDiff(today, due); }
      } else if (settled.length) {
        state = 'paid';
        period = settled[0].inv.period_label || '';
        amount = money(settled[0].inv.amount);
        daysLeft = null;
      }

      const label = state === 'paid'
        ? 'مدفوع'
        : state === 'late'
          ? 'متأخر ' + daysLate + ' يوم'
          : state === 'due'
            ? 'مستحق خلال ' + daysLeft + ' يوم'
            : 'لسه مدفعش';
"""

new_state = """      // The state comes from the invoice itself: fully paid, part of it paid, or
      // nothing paid yet. Nothing here is typed by hand.
      const byDue = invoices.slice().sort((a, b) => String(b.due_date || '').localeCompare(String(a.due_date || '')));
      const current = open.length ? open[0].inv : (byDue[0] || null);
      let state = 'none';
      let daysLate = null;
      let daysLeft = null;
      let period = '';
      let amount = 0;
      let paidAmount = 0;
      let remaining = 0;
      if (current) {
        const rec = withBalance.find((x) => x.inv.id === current.id) || { paid: 0, balance: money(current.amount), paid_at: '' };
        amount = money(current.amount);
        paidAmount = money(rec.paid);
        remaining = money(rec.balance);
        period = current.period_label || '';
        const due = String(current.due_date || today).slice(0, 10);
        if (remaining <= 0) state = 'paid';
        else if (paidAmount > 0) state = 'partial';
        else state = 'unpaid';
        if (remaining > 0) {
          if (due < today) daysLate = dayDiff(due, today);
          else daysLeft = dayDiff(today, due);
        }
        amount = remaining > 0 ? remaining : amount;
      }

      const label = state === 'paid'
        ? 'مدفوع'
        : state === 'partial'
          ? 'دفع جزء — فاضل ' + remaining.toLocaleString('en-US') + ' ج.م'
          : state === 'unpaid'
            ? 'لم يدفع — ' + amount.toLocaleString('en-US') + ' ج.م'
            : 'مفيش فاتورة';
"""
assert s.count(old_state) == 1, 'state block'
s = s.replace(old_state, new_state)

old_ret = """        state, label, period, amount,
        due_date: open.length ? String(open[0].inv.due_date || '').slice(0, 10) : '',
        days_late: daysLate, days_left: daysLeft,
        paid_at: state === 'paid' ? (settled[0].paid_at || '') : '',"""
new_ret = """        state, label, period, amount, paid_amount: paidAmount, remaining,
        invoice_amount: current ? money(current.amount) : 0,
        due_date: current ? String(current.due_date || '').slice(0, 10) : '',
        days_late: daysLate, days_left: daysLeft, late: daysLate != null,
        paid_at: state === 'paid' ? ((withBalance.find((x) => current && x.inv.id === current.id) || {}).paid_at || '') : '',"""
assert s.count(old_ret) == 1, 'return block'
s = s.replace(old_ret, new_ret)

old_sort = "      const rank = { late: 0, due: 1, none: 2, paid: 3 };"
new_sort = "      const rank = { unpaid: 0, partial: 1, none: 2, paid: 3 };"
assert s.count(old_sort) == 1, 'sort'
s = s.replace(old_sort, new_sort)

old_tot = """        students: rows.length, paid: count('paid'), late: count('late'), due: count('due'), none: count('none'),
        overdue_amount: rows.reduce((a, r) => a + (r.state === 'late' ? r.amount : 0), 0),
        open_amount: rows.reduce((a, r) => a + ((r.state === 'late' || r.state === 'due') ? r.amount : 0), 0),"""
new_tot = """        students: rows.length, paid: count('paid'), partial: count('partial'), unpaid: count('unpaid'), none: count('none'),
        late: rows.filter((r) => r.late).length,
        overdue_amount: rows.reduce((a, r) => a + (r.late ? r.remaining : 0), 0),
        open_amount: rows.reduce((a, r) => a + r.remaining, 0),
        collected_all: rows.reduce((a, r) => a + r.paid_amount, 0),"""
assert s.count(old_tot) == 1, 'totals'
s = s.replace(old_tot, new_tot)

io.open(p, 'w', encoding='utf-8').write(s)
print('server states updated')
