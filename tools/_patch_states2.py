import io

p = 'server.mjs'
s = io.open(p, encoding='utf-8').read()

pairs = [
    ("      let remaining = 0;\n", "      let remainingAmount = 0;\n"),
    ("        remaining = money(rec.balance);\n", "        remainingAmount = money(rec.balance);\n"),
    ("        if (remaining <= 0) state = 'paid';\n", "        if (remainingAmount <= 0) state = 'paid';\n"),
    ("        if (remaining > 0) {\n          if (due < today) daysLate = dayDiff(due, today);", "        if (remainingAmount > 0) {\n          if (due < today) daysLate = dayDiff(due, today);"),
    ("        amount = remaining > 0 ? remaining : amount;\n", "        amount = remainingAmount > 0 ? remainingAmount : amount;\n"),
    ("          ? 'دفع جزء — فاضل ' + remaining.toLocaleString('en-US') + ' ج.م'", "          ? 'دفع جزء — فاضل ' + remainingAmount.toLocaleString('en-US') + ' ج.م'"),
    ("        state, label, period, amount, paid_amount: paidAmount, remaining,", "        state, label, period, amount, paid_amount: paidAmount, remaining: remainingAmount,"),
]
for a, b in pairs:
    assert s.count(a) == 1, a[:40]
    s = s.replace(a, b)

io.open(p, 'w', encoding='utf-8').write(s)
print('renamed')
