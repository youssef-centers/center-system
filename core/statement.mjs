// Parent account statement: every invoice and every payment for one student,
// on one printable page. Same public link as the report card, different view.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const n = (v) => Number(v || 0);
const money = (v) => n(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ج.م';
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
function arDate(iso) {
  const p = String(iso || '').slice(0, 10).split('-');
  if (p.length !== 3) return String(iso || '—');
  return Number(p[2]) + ' ' + (AR_MONTHS[Number(p[1]) - 1] || p[1]) + ' ' + p[0];
}
const METHOD = { cash: 'نقدي', instapay: 'إنستاباي', bank_transfer: 'تحويل بنكي', card: 'بطاقة', other: 'أخرى' };

export function statementModel(doc, studentId) {
  const student = (doc.students || []).find((s) => s.id === studentId);
  if (!student) return null;
  const payments = (doc.payments || []).filter((p) => !p.voided_at);
  const paidFor = (invoiceId) => payments.filter((p) => p.invoice_id === invoiceId).reduce((a, p) => a + n(p.amount), 0);

  const invoices = (doc.invoices || [])
    .filter((i) => i.student_id === studentId)
    .map((i) => {
      const paid = i.carried_to ? paidFor(i.id) : paidFor(i.id);
      const amount = i.carried_to ? paid : n(i.amount);
      const balance = i.carried_to ? 0 : Math.max(0, n(i.amount) - paid);
      return {
        id: i.id, number: i.number || '', period: i.period_label || '', group: i.group_name || '',
        due_date: i.due_date || '', amount, paid, balance,
        status: i.carried_to ? 'carried' : balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      };
    })
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || String(a.number).localeCompare(String(b.number)));

  const rows = payments
    .filter((p) => (doc.invoices || []).some((i) => i.id === p.invoice_id && i.student_id === studentId))
    .map((p) => {
      const inv = (doc.invoices || []).find((i) => i.id === p.invoice_id) || {};
      return { receipt: p.receipt_no || '', date: p.paid_at || '', amount: n(p.amount), method: METHOD[p.method] || p.method || '', period: inv.period_label || '', group: inv.group_name || '' };
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const totalInvoiced = invoices.reduce((a, i) => a + i.amount, 0);
  const totalPaid = rows.reduce((a, r) => a + r.amount, 0);
  const outstanding = invoices.reduce((a, i) => a + i.balance, 0);

  const groups = [];
  (doc.enrollments || []).filter((e) => e.student_id === studentId && (!e.status || e.status === 'active')).forEach((e) => {
    const g = (doc.groups || []).find((x) => x.id === e.group_id);
    if (g) groups.push({ name: g.name, fee: n(e.fee), cycle: (e.billing_cycle || 'monthly') === 'monthly' ? 'شهري' : 'كل 8 حصص' });
  });

  return {
    student: { name: student.name, code: student.code, grade: student.grade || '', guardian_name: student.guardian_name || '', guardian_phone: student.guardian_phone || '' },
    center: { name: (doc.me && doc.me.center && doc.me.center.name) || 'السنتر', color: (doc.me && doc.me.center && doc.me.center.color) || '#1763a6', phone: (doc.settings && doc.settings.phone) || '' },
    invoices, payments: rows, groups,
    totals: { invoiced: totalInvoiced, paid: totalPaid, outstanding },
    generated: new Date().toISOString(),
  };
}

export function renderStatementPage(m) {
  const dark = '#12395c';
  const statusChip = (s) => {
    const map = { paid: ['مدفوعة', '#e9f7ee', '#1b6b3a'], partial: ['مدفوعة جزئيًا', '#fff4e5', '#8a4b00'], unpaid: ['غير مدفوعة', '#fdeaea', '#a32020'], carried: ['مُرحّلة', '#eef2f7', '#5a6b80'] };
    const [label, bg, fg] = map[s] || map.unpaid;
    return `<span style="display:inline-block;background:${bg};color:${fg};border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700">${label}</span>`;
  };

  const invoiceRows = m.invoices.length
    ? m.invoices.map((i) => `<tr>
        <td><strong>${esc(i.number)}</strong></td>
        <td>${esc(i.period)}${i.group ? `<div style="font-size:11px;color:#5a6b80">${esc(i.group)}</div>` : ''}</td>
        <td>${esc(arDate(i.due_date))}</td>
        <td class="num"><span dir="ltr">${money(i.amount)}</span></td>
        <td class="num"><span dir="ltr">${money(i.paid)}</span></td>
        <td class="num"><span dir="ltr">${money(i.balance)}</span></td>
        <td>${statusChip(i.status)}</td>
      </tr>`).join('')
    : '<tr><td colspan="7" style="text-align:center;color:#5a6b80;padding:18px">مفيش فواتير مسجلة</td></tr>';

  const paymentRows = m.payments.length
    ? m.payments.map((p) => `<tr>
        <td><strong>${esc(p.receipt)}</strong></td>
        <td>${esc(arDate(p.date))}</td>
        <td>${esc(p.period)}${p.group ? `<div style="font-size:11px;color:#5a6b80">${esc(p.group)}</div>` : ''}</td>
        <td>${esc(p.method)}</td>
        <td class="num"><span dir="ltr">${money(p.amount)}</span></td>
      </tr>`).join('')
    : '<tr><td colspan="5" style="text-align:center;color:#5a6b80;padding:18px">مفيش دفعات مسجلة</td></tr>';

  const groupLine = m.groups.length
    ? m.groups.map((g) => `${esc(g.name)} (${esc(g.cycle)})`).join(' · ')
    : 'مش مسجل في مجموعات';

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>كشف حساب ${esc(m.student.name)} — ${esc(m.center.name)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#eef2f6;font-family:"Segoe UI",Tahoma,system-ui,sans-serif;color:#12212f;font-size:14px}
  .sheet{max-width:820px;margin:24px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 8px 30px #0e2a4a1a}
  header{background:${dark};color:#fff;padding:20px 22px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
  header h1{margin:0;font-size:19px}
  header p{margin:4px 0 0;font-size:12.5px;opacity:.85}
  .logo{width:44px;height:44px;border-radius:12px;background:${m.center.color};display:grid;place-items:center;font-weight:800;font-size:17px;color:#fff;flex:none}
  .body{padding:18px 22px 22px}
  .who{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;background:#f6f9fc;border:1px solid #e3ebf3;border-radius:12px;padding:12px 14px;margin-bottom:16px}
  .who div span{display:block;font-size:11px;color:#5a6b80;margin-bottom:2px}
  .who div strong{font-size:13.5px}
  .totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px}
  .tot{border:1px solid #e3ebf3;border-radius:12px;padding:12px 14px}
  .tot span{display:block;font-size:11.5px;color:#5a6b80}
  .tot strong{font-size:19px;font-weight:800;display:block;margin-top:3px}
  .tot.due{border-color:#ffd9a8;background:#fffaf2}
  .tot.due strong{color:#8a4b00}
  h2{font-size:14px;margin:20px 0 8px}
  table{width:100%;border-collapse:collapse;font-size:12.5px}
  th{background:${dark};color:#fff;font-weight:700;padding:8px 9px;text-align:right;font-size:11.5px}
  td{padding:8px 9px;border-bottom:1px solid #edf1f6;vertical-align:top}
  .num{font-variant-numeric:tabular-nums;white-space:nowrap}
  .actions{max-width:820px;margin:0 auto 8px;display:flex;gap:12px;align-items:center}
  .btn{border:0;border-radius:10px;padding:11px 20px;font:inherit;font-weight:700;cursor:pointer;background:#1763a6;color:#fff}
  .note{font-size:11.5px;color:#5a6b80}
  @media print{body{background:#fff}.sheet{box-shadow:none;margin:0;border-radius:0}.no-print{display:none !important}}
</style>
</head>
<body>
<div class="actions no-print"><button class="btn" type="button" data-print>طباعة / حفظ PDF</button><span class="note">الكشف بيطلع من بيانات السنتر لحد اللحظة دي.</span></div>
<div class="sheet">
  <header>
    <div>
      <h1>كشف حساب ولي الأمر</h1>
      <p>${esc(m.center.name)}${m.center.phone ? ' · ' + esc(m.center.phone) : ''}</p>
    </div>
    <div class="logo">${esc((m.center.name || 'SC').trim().slice(0, 2))}</div>
  </header>
  <div class="body">
    <div class="who">
      <div><span>الطالب</span><strong>${esc(m.student.name)}</strong></div>
      <div><span>الكود</span><strong dir="ltr">${esc(m.student.code)}</strong></div>
      <div><span>ولي الأمر</span><strong>${esc(m.student.guardian_name || '—')}</strong></div>
      <div><span>المجموعات</span><strong style="font-size:12.5px">${groupLine}</strong></div>
    </div>
    <div class="totals">
      <div class="tot"><span>إجمالي الفواتير</span><strong dir="ltr">${money(m.totals.invoiced)}</strong></div>
      <div class="tot"><span>إجمالي المدفوع</span><strong dir="ltr">${money(m.totals.paid)}</strong></div>
      <div class="tot due"><span>المتبقي</span><strong dir="ltr">${money(m.totals.outstanding)}</strong></div>
    </div>
    <h2>الفواتير</h2>
    <table>
      <thead><tr><th>رقم الفاتورة</th><th>الفترة</th><th>تاريخ الاستحقاق</th><th>القيمة</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th></tr></thead>
      <tbody>${invoiceRows}</tbody>
    </table>
    <h2>الدفعات</h2>
    <table>
      <thead><tr><th>رقم الإيصال</th><th>التاريخ</th><th>الفترة</th><th>طريقة الدفع</th><th>المبلغ</th></tr></thead>
      <tbody>${paymentRows}</tbody>
    </table>
    <p class="note" style="margin-top:16px">الكشف ده صادر من نظام ${esc(m.center.name)}. لو في أي استفسار عن أي بند، كلّم السنتر ومعاك رقم الإيصال أو الفاتورة.</p>
  </div>
</div>
<script src="/print.js" defer></script>
</body>
</html>`;
}

export function renderStatementMissing(reason) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>الرابط غير متاح</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef2f6;font-family:"Segoe UI",Tahoma,sans-serif;color:#12212f}div{background:#fff;border-radius:14px;padding:28px 26px;max-width:380px;text-align:center;box-shadow:0 8px 30px #0e2a4a1a}h1{font-size:18px;margin:0 0 8px}p{margin:0;color:#5a6b80;font-size:13.5px;line-height:1.7}</style></head><body><div><h1>الرابط غير متاح</h1><p>${esc(reason || 'الرابط ده مش شغال أو اتقفل. كلّم السنتر لو محتاج كشف الحساب.')}</p></div></body></html>`;
}
