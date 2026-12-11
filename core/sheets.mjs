// Excel import/export for the centre: builds the sheets and turns uploaded rows
// into the same API calls the screens make, so validation and audit stay in one place.
import { buildXlsx, rowsToObjects, pick } from './xlsx.mjs';
import { MONTHS_AR, monthLabel } from './report.mjs';

const money2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const dateOnly = (v) => String(v || '').slice(0, 10);

const STATUS_AR = { active: 'نشط', paused: 'موقوف', archived: 'مؤرشف' };
const PAY_AR = { cash: 'نقدي', instapay: 'إنستاباي', bank_transfer: 'تحويل بنكي', card: 'بطاقة', other: 'أخرى' };

export function studentsSheet(doc) {
  const groups = doc.groups || [];
  const rows = (doc.students || []).map((s) => {
    const mine = (doc.enrollments || []).filter((e) => e.student_id === s.id)
      .map((e) => (groups.find((g) => g.id === e.group_id) || {}).name).filter(Boolean);
    return {
      code: s.code || '',
      name: s.name || '',
      guardian: s.guardian_name || '',
      guardian_phone: s.guardian_phone || '',
      student_phone: s.student_phone || '',
      grade: s.grade || '',
      groups: mine.join(' | '),
      status: STATUS_AR[s.status] || s.status || '',
      created: dateOnly(s.created_at),
      notes: s.notes || '',
    };
  });
  return {
    sheet: 'الطلاب',
    columns: [
      { key: 'code', label: 'الكود', width: 12 },
      { key: 'name', label: 'اسم الطالب', width: 26 },
      { key: 'guardian', label: 'ولي الأمر', width: 22 },
      { key: 'guardian_phone', label: 'واتساب ولي الأمر', width: 18 },
      { key: 'student_phone', label: 'هاتف الطالب', width: 16 },
      { key: 'grade', label: 'الصف الدراسي', width: 14 },
      { key: 'groups', label: 'المجموعات', width: 32 },
      { key: 'status', label: 'الحالة', width: 10 },
      { key: 'created', label: 'تاريخ التسجيل', width: 14 },
      { key: 'notes', label: 'ملاحظات', width: 26 },
    ],
    rows,
  };
}

export function invoicesSheet(doc) {
  const pays = doc.payments || [];
  const rows = (doc.invoices || []).map((i) => {
    const paid = pays.filter((p) => p.invoice_id === i.id && !p.voided_at).reduce((a, p) => a + Number(p.amount || 0), 0);
    const amount = Number(i.amount || 0);
    return {
      number: i.number || '',
      student: i.student_name || '',
      code: i.student_code || '',
      group: i.group_name || '',
      period: i.period_label || '',
      amount: money2(amount),
      paid: money2(paid),
      balance: money2(Math.max(0, amount - paid)),
      status: paid >= amount && amount > 0 ? 'مدفوع' : paid > 0 ? 'جزئي' : 'غير مدفوع',
      due: dateOnly(i.due_date),
      issued: dateOnly(i.created_at),
    };
  });
  return {
    sheet: 'الفواتير',
    columns: [
      { key: 'number', label: 'رقم الفاتورة', width: 14 },
      { key: 'student', label: 'الطالب', width: 26 },
      { key: 'code', label: 'الكود', width: 12 },
      { key: 'group', label: 'المجموعة', width: 22 },
      { key: 'period', label: 'الفترة', width: 16 },
      { key: 'amount', label: 'المطلوب', width: 12, type: 'number' },
      { key: 'paid', label: 'المدفوع', width: 12, type: 'number' },
      { key: 'balance', label: 'المتبقي', width: 12, type: 'number' },
      { key: 'status', label: 'الحالة', width: 12 },
      { key: 'due', label: 'تاريخ الاستحقاق', width: 14 },
      { key: 'issued', label: 'تاريخ الإصدار', width: 14 },
    ],
    rows,
  };
}

export function paymentsSheet(doc) {
  const invoices = doc.invoices || [];
  const rows = (doc.payments || []).map((p) => {
    const inv = invoices.find((i) => i.id === p.invoice_id) || {};
    return {
      receipt: p.receipt_no || '',
      student: p.student_name || inv.student_name || '',
      code: inv.student_code || '',
      group: inv.group_name || '',
      period: inv.period_label || '',
      amount: money2(p.amount),
      method: PAY_AR[p.method] || p.method || '',
      paid_at: dateOnly(p.paid_at),
      status: p.voided_at ? 'ملغى' : 'سليم',
      collected_by: p.collected_by || '',
    };
  });
  return {
    sheet: 'المدفوعات',
    columns: [
      { key: 'receipt', label: 'رقم الإيصال', width: 14 },
      { key: 'student', label: 'الطالب', width: 26 },
      { key: 'code', label: 'الكود', width: 12 },
      { key: 'group', label: 'المجموعة', width: 22 },
      { key: 'period', label: 'الفترة', width: 16 },
      { key: 'amount', label: 'المبلغ', width: 12, type: 'number' },
      { key: 'method', label: 'طريقة الدفع', width: 14 },
      { key: 'paid_at', label: 'التاريخ', width: 14 },
      { key: 'status', label: 'الحالة', width: 10 },
      { key: 'collected_by', label: 'المحصّل', width: 18 },
    ],
    rows,
  };
}

export function attendanceSheet(doc, groupId, month) {
  const group = (doc.groups || []).find((g) => g.id === groupId);
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  const year = m ? Number(m[1]) : new Date().getFullYear();
  const mon = m ? Number(m[2]) : new Date().getMonth() + 1;
  const days = new Date(year, mon, 0).getDate();
  const codes = { present: 'ح', absent: 'غ', late: 'ت', excused: 'ع' };
  const roster = (doc.enrollments || []).filter((e) => e.group_id === groupId)
    .map((e) => (doc.students || []).find((s) => s.id === e.student_id)).filter(Boolean);
  const rows = roster.map((s) => {
    const row = { code: s.code || '', name: s.name || '', guardian_phone: s.guardian_phone || '' };
    let present = 0;
    for (let d = 1; d <= days; d++) {
      const iso = `${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const rec = (doc.attendanceRows || []).find((a) => a.student_id === s.id && String(a.session_date) === iso
        && (!group || a.group_name === group.name));
      row[`d${d}`] = rec ? (codes[rec.status] || '') : '';
      if (rec && (rec.status === 'present' || rec.status === 'late')) present++;
    }
    row.present = present;
    return row;
  });
  const columns = [
    { key: 'code', label: 'الكود', width: 12 },
    { key: 'name', label: 'اسم الطالب', width: 26 },
    ...Array.from({ length: days }, (_, i) => ({ key: `d${i + 1}`, label: String(i + 1), width: 5 })),
    { key: 'present', label: 'حضور', width: 8, type: 'number' },
  ];
  return {
    sheet: `${(group && group.name) || 'حضور'} ${monthLabel(`${year}-${String(mon).padStart(2, '0')}`)}`.slice(0, 31),
    columns,
    rows,
  };
}

export function toXlsxBuffer(def) {
  return buildXlsx({ sheet: def.sheet, columns: def.columns, rows: def.rows });
}

/* ------------------------------------------------------------------ importing */
const normDate = (v) => {
  const s = String(v || '').trim();
  if (!s) return '';
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return '';
};

const STATUS_MAP = {
  حاضر: 'present', present: 'present', ح: 'present',
  غائب: 'absent', absent: 'absent', غ: 'absent', غياب: 'absent',
  متأخر: 'late', late: 'late', ت: 'late',
  'غياب بعذر': 'excused', بعذر: 'excused', excused: 'excused', ع: 'excused',
};

const METHOD_MAP = {
  نقدي: 'cash', كاش: 'cash', cash: 'cash',
  إنستاباي: 'instapay', انستاباي: 'instapay', instapay: 'instapay',
  'تحويل بنكي': 'bank_transfer', تحويل: 'bank_transfer', bank_transfer: 'bank_transfer', bank: 'bank_transfer',
  بطاقة: 'card', فيزا: 'card', card: 'card',
};

const digits = (s) => String(s || '').replace(/\D/g, '');

export function findStudent(doc, value) {
  const q = String(value || '').trim();
  if (!q) return null;
  const students = doc.students || [];
  const byCode = students.find((s) => String(s.code || '').toLowerCase() === q.toLowerCase());
  if (byCode) return byCode;
  const exact = students.find((s) => String(s.name || '').trim() === q);
  if (exact) return exact;
  const loose = students.filter((s) => String(s.name || '').includes(q) || q.includes(String(s.name || '')));
  if (loose.length === 1) return loose[0];
  const ph = digits(q);
  if (ph.length >= 8) {
    const byPhone = students.find((s) => digits(s.guardian_phone) === ph || digits(s.student_phone) === ph);
    if (byPhone) return byPhone;
  }
  return null;
}

export function findGroup(doc, value) {
  const q = String(value || '').trim();
  if (!q) return null;
  const groups = doc.groups || [];
  return groups.find((g) => String(g.name || '').trim() === q)
    || groups.find((g) => String(g.name || '').includes(q))
    || groups.find((g) => String(g.subject || '').trim() === q)
    || null;
}

/**
 * Import rows through the same API the screens use.
 * kind: students | invoices | payments | attendance
 */
export async function importTable({ kind, rows, doc, callApi }) {
  const { records, norm } = rowsToObjects(rows);
  const out = { kind, total: records.length, created: 0, skipped: 0, errors: [] };
  if (!records.length) {
    out.errors.push('الملف فاضي أو مش فيه صفوف.');
    return out;
  }

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const line = i + 2;
    try {
      if (kind === 'students') {
        const name = pick(rec, ['اسم الطالب', 'الاسم', 'اسم', 'student name', 'name'], norm);
        if (!name) { out.errors.push(`صف ${line}: مفيش اسم طالب.`); continue; }
        const guardian = pick(rec, ['ولي الأمر', 'اسم ولي الأمر', 'guardian', 'guardian name'], norm);
        const gPhone = pick(rec, ['واتساب ولي الأمر', 'رقم ولي الأمر', 'تليفون ولي الأمر', 'guardian phone', 'phone'], norm);
        const exists = (doc.students || []).find((s) => String(s.name || '').trim() === name
          && (!gPhone || digits(s.guardian_phone) === digits(gPhone)));
        if (exists) { out.skipped++; continue; }
        const groupName = pick(rec, ['المجموعة', 'المجموعات', 'group', 'groups'], norm);
        const groups = [];
        if (groupName) {
          for (const part of String(groupName).split(/[|,،]/).map((x) => x.trim()).filter(Boolean)) {
            const g = findGroup(doc, part);
            if (g) groups.push({ group_id: g.id, fee: Number(g.default_fee || 0), discount: 0, billing_cycle: g.billing_cycle || 'monthly' });
            else out.errors.push(`صف ${line}: مجموعة "${part}" غير موجودة — الطالب اتسجل من غيرها.`);
          }
        }
        await callApi('/api/students', 'POST', {
          name,
          guardian_name: guardian || 'غير مسجل',
          guardian_phone: gPhone || '',
          student_phone: pick(rec, ['هاتف الطالب', 'تليفون الطالب', 'student phone'], norm) || '',
          grade: pick(rec, ['الصف الدراسي', 'الصف', 'grade'], norm) || '',
          notes: pick(rec, ['ملاحظات', 'notes'], norm) || '',
          groups,
        });
        out.created++;
      } else if (kind === 'invoices') {
        const who = pick(rec, ['الطالب', 'اسم الطالب', 'الكود', 'student', 'code'], norm);
        const st = findStudent(doc, who);
        if (!st) { out.errors.push(`صف ${line}: الطالب "${who}" مش موجود.`); continue; }
        const amount = Number(String(pick(rec, ['المبلغ', 'المطلوب', 'القيمة', 'amount'], norm)).replace(/[^\d.\-]/g, ''));
        if (!(amount > 0)) { out.errors.push(`صف ${line}: مبلغ غير صحيح.`); continue; }
        const groupName = pick(rec, ['المجموعة', 'group'], norm);
        const group = groupName ? findGroup(doc, groupName) : null;
        if (groupName && !group) { out.errors.push(`صف ${line}: مجموعة "${groupName}" غير موجودة.`); continue; }
        const now = new Date();
        const period = pick(rec, ['الفترة', 'الشهر', 'period'], norm) || `${MONTHS_AR[now.getMonth()]} ${now.getFullYear()}`;
        const due = normDate(pick(rec, ['تاريخ الاستحقاق', 'الاستحقاق', 'due', 'due date'], norm)) || now.toISOString().slice(0, 10);
        const label = pick(rec, ['البيان', 'الوصف', 'label'], norm) || 'اشتراك شهري';
        await callApi('/api/finance/invoices', 'POST', {
          student_id: st.id,
          group_id: group ? group.id : '',
          period_label: period,
          due_date: due,
          items: [{ kind: 'subscription', label, amount }],
        });
        out.created++;
      } else if (kind === 'payments') {
        const who = pick(rec, ['الطالب', 'اسم الطالب', 'الكود', 'student', 'code'], norm);
        const st = findStudent(doc, who);
        if (!st) { out.errors.push(`صف ${line}: الطالب "${who}" مش موجود.`); continue; }
        const amount = Number(String(pick(rec, ['المبلغ', 'amount'], norm)).replace(/[^\d.\-]/g, ''));
        if (!(amount > 0)) { out.errors.push(`صف ${line}: مبلغ غير صحيح.`); continue; }
        const invNo = pick(rec, ['رقم الفاتورة', 'الفاتورة', 'invoice'], norm);
        const period = pick(rec, ['الفترة', 'الشهر', 'period'], norm);
        const pays = doc.payments || [];
        const balanceOf = (inv) => Number(inv.amount || 0)
          - pays.filter((p) => p.invoice_id === inv.id && !p.voided_at).reduce((a, p) => a + Number(p.amount || 0), 0);
        let inv = null;
        if (invNo) inv = (doc.invoices || []).find((x) => String(x.number || '').toLowerCase() === String(invNo).toLowerCase());
        if (!inv) {
          inv = (doc.invoices || []).filter((x) => x.student_id === st.id && balanceOf(x) > 0
            && (!period || String(x.period_label || '').includes(period)))
            .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
        }
        if (!inv) { out.errors.push(`صف ${line}: مفيش فاتورة مفتوحة للطالب ${st.name}.`); continue; }
        const balance = balanceOf(inv);
        const take = Math.min(amount, balance);
        if (!(take > 0)) { out.errors.push(`صف ${line}: الفاتورة مسددة بالفعل.`); continue; }
        const methodRaw = pick(rec, ['طريقة الدفع', 'الطريقة', 'method'], norm);
        const method = METHOD_MAP[String(methodRaw).trim()] || 'cash';
        await callApi('/api/finance/payments', 'POST', { invoice_id: inv.id, amount: take, method, note: 'استيراد من Excel' });
        out.created++;
        if (take < amount) out.errors.push(`صف ${line}: المبلغ أكبر من المتبقي — تم تسجيل ${take} جنيه فقط.`);
      } else if (kind === 'attendance') {
        const groupName = pick(rec, ['المجموعة', 'group'], norm);
        const group = findGroup(doc, groupName);
        if (!group) { out.errors.push(`صف ${line}: مجموعة "${groupName}" غير موجودة.`); continue; }
        const date = normDate(pick(rec, ['التاريخ', 'تاريخ الحصة', 'date'], norm));
        if (!date) { out.errors.push(`صف ${line}: تاريخ غير صحيح.`); continue; }
        const who = pick(rec, ['الطالب', 'اسم الطالب', 'الكود', 'student', 'code'], norm);
        const st = findStudent(doc, who);
        if (!st) { out.errors.push(`صف ${line}: الطالب "${who}" مش موجود.`); continue; }
        const statusRaw = String(pick(rec, ['الحالة', 'حالة الحضور', 'status'], norm)).trim();
        const status = STATUS_MAP[statusRaw] || STATUS_MAP[statusRaw.toLowerCase()];
        if (!status) { out.errors.push(`صف ${line}: حالة حضور غير مفهومة ("${statusRaw}").`); continue; }
        await callApi(`/api/attendance/${group.id}`, 'POST', {
          session_date: date,
          records: [{ student_id: st.id, status, note: pick(rec, ['ملاحظة', 'note'], norm) || '' }],
        });
        out.created++;
      }
    } catch (err) {
      out.errors.push(`صف ${line}: ${(err && err.message) || 'خطأ'}`);
    }
  }
  out.errors = out.errors.slice(0, 40);
  return out;
}

export const IMPORT_KINDS = {
  students: { title: 'الطلاب', sheet: studentsSheet },
  invoices: { title: 'الفواتير', sheet: invoicesSheet },
  payments: { title: 'المدفوعات', sheet: paymentsSheet },
  attendance: { title: 'الحضور', sheet: attendanceSheet },
};
