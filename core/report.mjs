// Report card: the academic summary a parent can open from a private link.
// Pure functions over one centre's document — no server state, no sessions.
import { DESIGNS } from './report-designs.mjs';

export const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export const monthLabel = (ym) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  if (!m) return String(ym || '');
  return `${MONTHS_AR[Number(m[2]) - 1] || ''} ${m[1]}`;
};

export const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const pct = (a, b) => (Number(b) > 0 ? Math.round((Number(a) / Number(b)) * 1000) / 10 : null);

export function gradeLabel(p) {
  if (p == null) return '—';
  if (p >= 90) return 'ممتاز';
  if (p >= 80) return 'جيد جدًا';
  if (p >= 65) return 'جيد';
  if (p >= 50) return 'مقبول';
  return 'ضعيف';
}

const AR_DATE = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  return `${Number(m[3])} ${MONTHS_AR[Number(m[2]) - 1] || ''} ${m[1]}`;
};

/** All months that have exam data for this student, newest first. */
function monthsFor(grades) {
  const set = new Set(grades.map((g) => String(g.exam_month || '')));
  set.delete('');
  const list = Array.from(set).sort().reverse();
  const now = currentMonth();
  if (!list.includes(now)) list.unshift(now);
  return list;
}

export function reportModel(doc, studentId, month) {
  const students = doc.students || [];
  const student = students.find((s) => s.id === studentId);
  if (!student) return null;
  const groups = doc.groups || [];
  const teachers = doc.teachers || [];
  const grades = (doc.grades || []).filter((g) => g.student_id === studentId);
  const months = monthsFor(grades);
  const sel = months.includes(String(month || '')) ? String(month) : months[0];

  const groupOf = (id) => groups.find((g) => g.id === id) || {};
  const teacherName = (gid) => {
    const t = teachers.find((x) => x.id === groupOf(gid).teacher_id);
    return (t && t.name) || 'إدارة السنتر';
  };

  // which groups does the student actually sit in (enrolments + any group with grades)
  const enrolled = new Set((doc.enrollments || []).filter((e) => e.student_id === studentId).map((e) => e.group_id));
  grades.forEach((g) => enrolled.add(g.group_id));

  const rows = [];
  for (const gid of enrolled) {
    const g = groupOf(gid);
    const mine = grades.filter((x) => x.group_id === gid && String(x.exam_month) === sel);
    if (!mine.length) continue;
    const total = mine.reduce((a, x) => a + (Number(x.score) || 0), 0);
    const max = mine.reduce((a, x) => a + (Number(x.max_score) || 0), 0);

    // rank inside the group for this month (against every student's grades, not only this one)
    const peers = new Map();
    (doc.grades || [])
      .filter((x) => x.group_id === gid && String(x.exam_month) === sel)
      .forEach((x) => {
        const cur = peers.get(x.student_id) || { total: 0, max: 0 };
        cur.total += Number(x.score) || 0;
        cur.max += Number(x.max_score) || 0;
        peers.set(x.student_id, cur);
      });
    const ranked = Array.from(peers.entries())
      .map(([sid, v]) => ({ sid, p: pct(v.total, v.max) || 0 }))
      .sort((a, b) => b.p - a.p);
    const rank = ranked.findIndex((r) => r.sid === studentId) + 1;

    rows.push({
      group_name: g.name || g.group_name || 'مجموعة',
      subject: g.subject || '',
      teacher: teacherName(gid),
      exams: mine.map((x) => ({
        title: x.exam_title || 'امتحان',
        score: Number(x.score) || 0,
        max: Number(x.max_score) || 0,
        pct: pct(x.score, x.max_score),
      })),
      total,
      max,
      pct: pct(total, max),
      label: gradeLabel(pct(total, max)),
      rank: rank || null,
      group_size: ranked.length || null,
    });
  }

  const allTotal = rows.reduce((a, r) => a + r.total, 0);
  const allMax = rows.reduce((a, r) => a + r.max, 0);

  // attendance inside the selected month, and over the whole history
  const attRows = (doc.attendanceRows || []).filter((a) => a.student_id === studentId);
  const inMonth = attRows.filter((a) => String(a.session_date || '').slice(0, 7) === sel);
  const count = (arr) => ({
    present: arr.filter((a) => a.status === 'present').length,
    absent: arr.filter((a) => a.status === 'absent').length,
    late: arr.filter((a) => a.status === 'late').length,
    excused: arr.filter((a) => a.status === 'excused').length,
    total: arr.filter((a) => ['present', 'absent', 'late', 'excused'].includes(a.status)).length,
  });
  const mAtt = count(inMonth);
  const aAtt = count(attRows);

  const settings = doc.settings || {};
  const center = (doc.me && doc.me.center) || {};

  return {
    center: {
      name: settings.center_name || center.name || 'السنتر',
      logo: settings.logo || '',
      phone: settings.phone || center.phone || '',
      color: settings.color || '#1763a6',
    },
    student: {
      name: student.name,
      code: student.code,
      grade: student.grade || '',
      guardian: student.guardian_name || '',
    },
    month: sel,
    monthLabel: monthLabel(sel),
    months: months.map((m) => ({ value: m, label: monthLabel(m) })),
    rows,
    overall: {
      total: allTotal,
      max: allMax,
      pct: pct(allTotal, allMax),
      label: gradeLabel(pct(allTotal, allMax)),
      exams: rows.reduce((a, r) => a + r.exams.length, 0),
    },
    attendance: Object.assign({}, mAtt, { rate: pct(mAtt.present + mAtt.late, mAtt.total) }),
    attendanceAll: Object.assign({}, aAtt, { rate: pct(aAtt.present + aAtt.late, aAtt.total) }),
    issuedAt: new Date().toISOString(),
  };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const pctText = (v) => (v == null ? '—' : `<span dir="ltr">${String(v).replace(/\.0$/, '')}%</span>`);
const frac = (a, b) => `<span dir="ltr">${n(a)} / ${n(b)}</span>`;

function bar(p) {
  const w = Math.max(0, Math.min(100, Number(p) || 0));
  return `<span class="bar"><span style="width:${w}%"></span></span>`;
}

/** Full HTML page for the public report link. */
export function renderReportPage(model, opts = {}) {
  const design = String((opts && opts.design) || 'c');
  if (DESIGNS[design]) return DESIGNS[design](model);
  if (design !== 'classic') return DESIGNS.c(model);
  const m = model;
  const initials = (m.center.name || 'SC').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('');
  const logo = m.center.logo
    ? `<img src="${esc(m.center.logo)}" alt="" class="logo-img">`
    : `<div class="logo-fallback">${esc(initials)}</div>`;

  const monthPicker = m.months.length > 1
    ? `<div class="months no-print">${m.months.map((x) => `<a class="${x.value === m.month ? 'on' : ''}" href="?month=${encodeURIComponent(x.value)}">${esc(x.label)}</a>`).join('')}</div>`
    : '';

  const rowsHtml = m.rows.length
    ? m.rows.map((r) => `<tr>
        <td class="subj"><strong>${esc(r.subject || r.group_name)}</strong><span class="muted">${esc(r.group_name)}</span></td>
        <td>${esc(r.teacher)}</td>
        <td class="exams">${r.exams.map((e) => `<span class="exam"><span class="exam-t">${esc(e.title)}</span><strong><span dir="ltr">${n(e.score)}<span class="of"> / ${n(e.max)}</span></span></strong></span>`).join('')}</td>
        <td class="num" dir="ltr"><strong>${n(r.total)}</strong> / ${n(r.max)}</td>
        <td class="num">${pctText(r.pct)}</td>
        <td>${bar(r.pct)}</td>
        <td class="grade">${esc(r.label)}</td>
        <td class="num">${r.rank ? `${n(r.rank)} من ${n(r.group_size)}` : '—'}</td>
      </tr>`).join('')
    : `<tr><td colspan="8" class="empty">لا توجد درجات مسجلة في ${esc(m.monthLabel)}.</td></tr>`;

  const att = m.attendance;
  const attAll = m.attendanceAll;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>كارت تقرير ${esc(m.student.name)} — ${esc(m.monthLabel)}</title>
<style>
  :root{--ink:#12212f;--muted:#5d7285;--line:#dfe7ee;--brand:${esc(m.center.color)};--soft:#f4f7fa}
  *{box-sizing:border-box}
  body{margin:0;background:#eef2f6;color:var(--ink);font-family:"Segoe UI",Tahoma,"Noto Sans Arabic","Noto Naskh Arabic",system-ui,-apple-system,sans-serif;line-height:1.6}
  .sheet{background:#fff;width:100%;max-width:820px;margin:24px auto;padding:34px 34px 26px;border-radius:14px;box-shadow:0 10px 30px rgba(16,40,64,.10)}
  .top{display:flex;align-items:flex-start;gap:16px;border-bottom:3px solid var(--brand);padding-bottom:16px}
  .logo-img{width:64px;height:64px;border-radius:16px;object-fit:cover;border:1px solid var(--line)}
  .logo-fallback{width:64px;height:64px;border-radius:16px;background:var(--brand);color:#fff;display:grid;place-items:center;font-weight:800;font-size:22px}
  .brand{flex:1}
  .brand h1{margin:0;font-size:21px}
  .brand p{margin:2px 0 0;color:var(--muted);font-size:13px}
  .doc-title{text-align:left;font-size:13px;color:var(--muted)}
  .doc-title strong{display:block;color:var(--ink);font-size:15px}
  .who{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0 6px}
  .who div{background:var(--soft);border-radius:10px;padding:9px 11px}
  .who span{display:block;font-size:11px;color:var(--muted)}
  .who strong{font-size:14px}
  .months{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0 4px}
  .months a{font-size:12px;padding:6px 11px;border-radius:999px;border:1px solid var(--line);color:var(--muted);text-decoration:none}
  .months a.on{background:var(--brand);border-color:var(--brand);color:#fff;font-weight:700}
  h2{font-size:15px;margin:20px 0 8px}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th{background:var(--soft);color:var(--muted);font-weight:600;font-size:11.5px;text-align:right;padding:8px 9px;border-bottom:1px solid var(--line)}
  td{padding:9px;border-bottom:1px solid var(--line);vertical-align:middle}
  td.subj strong{display:block}
  td.subj .muted{font-size:11px;color:var(--muted)}
  .exams{display:flex;flex-wrap:wrap;gap:6px}
  .exam{background:var(--soft);border-radius:8px;padding:3px 8px;font-size:11.5px;display:inline-flex;gap:6px;align-items:baseline}
  .exam-t{color:var(--muted)}
  .of{color:var(--muted);font-weight:400;font-size:10.5px}
  td.num{white-space:nowrap;font-variant-numeric:tabular-nums}
  td.grade{font-weight:700;white-space:nowrap}
  .bar{display:block;width:64px;height:6px;border-radius:99px;background:#e8eef4;overflow:hidden}
  .bar span{display:block;height:100%;background:var(--brand)}
  .empty{text-align:center;color:var(--muted);padding:22px}
  .bottom{display:grid;grid-template-columns:1.1fr 1fr;gap:14px;margin-top:20px}
  .card{background:var(--soft);border-radius:12px;padding:13px 15px}
  .card h3{margin:0 0 8px;font-size:13px}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{background:#fff;border:1px solid var(--line);border-radius:999px;padding:4px 10px;font-size:12px}
  .chip b{font-variant-numeric:tabular-nums}
  .total-line{display:flex;justify-content:space-between;align-items:center;font-size:14px;margin-top:10px;padding-top:9px;border-top:1px dashed #cfdae4}
  .total-line strong{font-size:19px;color:var(--brand)}
  .foot{margin-top:22px;padding-top:12px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:12px;color:var(--muted);font-size:11px}
  .actions{max-width:820px;margin:0 auto;display:flex;gap:10px;justify-content:flex-start;padding:0 4px}
  .btn{border:0;border-radius:10px;padding:11px 20px;font:inherit;font-weight:700;cursor:pointer;background:#1763a6;color:#fff;box-shadow:0 4px 14px rgba(23,99,166,.25)}
  .btn.ghost{background:#fff;color:#3a4f63;box-shadow:none;border:1px solid #cfdae4}
  .note{max-width:820px;margin:10px auto 40px;padding:0 4px;color:#5d7285;font-size:12px}
  @media (max-width:640px){
    .sheet{margin:12px 8px;padding:20px 16px;border-radius:12px}
    .who{grid-template-columns:1fr 1fr}
    .bottom{grid-template-columns:1fr}
    table{font-size:12px}
    td,th{padding:7px 6px}
    .exams{flex-direction:column;gap:3px}
    .bar{width:44px}
  }
  @page{size:A4;margin:12mm}
  @media print{
    body{background:#fff}
    .no-print{display:none !important}
    .sheet{box-shadow:none;margin:0;max-width:none;padding:0;border-radius:0}
    .top{border-bottom-color:#12212f}
    table{font-size:11.5px}
    tr{break-inside:avoid}
  }
</style>
</head>
<body>
<div class="actions no-print">
  <button class="btn" onclick="window.print()">طباعة / حفظ PDF</button>
  <button class="btn ghost" onclick="navigator.clipboard&&navigator.clipboard.writeText(location.href).then(function(){this.textContent='تم نسخ اللينك'}.bind(this))">نسخ اللينك</button>
</div>
<div class="sheet">
  <div class="top">
    ${logo}
    <div class="brand">
      <h1>${esc(m.center.name)}</h1>
      <p>${m.center.phone ? `<span dir="ltr">${esc(m.center.phone)}</span> · ` : ''}كارت تقرير الطالب</p>
    </div>
    <div class="doc-title">
      <strong>${esc(m.monthLabel)}</strong>
      <span>صادر ${esc(AR_DATE(m.issuedAt.slice(0, 10)))}</span>
    </div>
  </div>

  <div class="who">
    <div><span>الطالب</span><strong>${esc(m.student.name)}</strong></div>
    <div><span>الكود</span><strong dir="ltr">${esc(m.student.code)}</strong></div>
    <div><span>الصف</span><strong>${esc(m.student.grade || '—')}</strong></div>
    <div><span>ولي الأمر</span><strong>${esc(m.student.guardian || '—')}</strong></div>
  </div>

  ${monthPicker}

  <h2>الدرجات</h2>
  <table>
    <thead><tr>
      <th>المادة</th><th>المعلم</th><th>الامتحانات</th><th>المجموع</th><th>النسبة</th><th></th><th>التقدير</th><th>الترتيب</th>
    </tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="bottom">
    <div class="card">
      <h3>الحضور في ${esc(m.monthLabel)}</h3>
      <div class="chips">
        <span class="chip">حاضر <b>${n(att.present)}</b></span>
        <span class="chip">غائب <b>${n(att.absent)}</b></span>
        <span class="chip">متأخر <b>${n(att.late)}</b></span>
        <span class="chip">بعذر <b>${n(att.excused)}</b></span>
        <span class="chip">نسبة الحضور <b>${pctText(att.rate)}</b></span>
      </div>
      <div class="total-line"><span>إجمالي الحصص المسجلة (كل الشهور)</span><strong>${n(attAll.total)}</strong></div>
      <p class="muted" style="font-size:11.5px;margin:6px 0 0">نسبة الحضور الإجمالية ${pctText(attAll.rate)} · غياب ${n(attAll.absent)} حصة</p>
    </div>
    <div class="card">
      <h3>الحصيلة</h3>
      <div class="chips">
        <span class="chip">عدد الامتحانات <b>${n(m.overall.exams)}</b></span>
        <span class="chip">المجموع <b dir="ltr">${n(m.overall.total)} / ${n(m.overall.max)}</b></span>
        <span class="chip">التقدير <b>${esc(m.overall.label)}</b></span>
      </div>
      <div class="total-line"><span>النسبة العامة</span><strong>${pctText(m.overall.pct)}</strong></div>
    </div>
  </div>

  <div class="foot">
    <span>هذا الكارت صادر من ${esc(m.center.name)} — أي تعديل عليه لاغٍ.</span>
    <span>للاستفسار: تواصل مع إدارة السنتر.</span>
  </div>
</div>
<p class="note no-print">اللينك ده خاص بولي أمر الطالب. أي حد معاه اللينك يقدر يفتحه، فمتبعتوش في جروبات عامة.</p>
</body>
</html>`;
}

/** Small HTML page used when a link is wrong or was cancelled. */
export function renderReportMissing(reason) {
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>اللينك غير متاح</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef2f6;color:#12212f;
font-family:"Segoe UI",Tahoma,system-ui,sans-serif;padding:24px;text-align:center}
.box{background:#fff;border-radius:16px;padding:34px 26px;max-width:420px;box-shadow:0 10px 30px rgba(16,40,64,.10)}
h1{font-size:19px;margin:0 0 8px}p{color:#5d7285;font-size:14px;margin:0}</style>
<div class="box"><h1>اللينك غير متاح</h1><p>${esc(reason || 'اللينك ده مش صحيح أو اتلغى. اطلب لينك جديد من إدارة السنتر.')}</p></div></html>`;
}
