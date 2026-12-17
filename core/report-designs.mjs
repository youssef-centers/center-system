// Three report-card presentations. Same data, same link, different design.
// Every variant prints on A4 and stays readable in black and white.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const pctText = (v) => (v == null ? '—' : `<span dir="ltr">${String(v).replace(/\.0$/, '')}%</span>`);
const frac = (a, b) => `<span dir="ltr">${n(a)} / ${n(b)}</span>`;

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const arDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  return `${Number(m[3])} ${MONTHS_AR[Number(m[2]) - 1] || ''} ${m[1]}`;
};

/* ---- colour helpers so a light brand colour still prints legibly ---- */
function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
  if (!m) return { r: 23, g: 99, b: 166 };
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
}
const rgb = (c) => `rgb(${c.r}, ${c.g}, ${c.b})`;
function darken(hex, amount = 0.35) {
  const c = hexToRgb(hex);
  const f = (v) => Math.max(0, Math.round(v * (1 - amount)));
  return rgb({ r: f(c.r), g: f(c.g), b: f(c.b) });
}
function tint(hex, amount = 0.9) {
  const c = hexToRgb(hex);
  const f = (v) => Math.round(v + (255 - v) * amount);
  return rgb({ r: f(c.r), g: f(c.g), b: f(c.b) });
}
function luminance(hex) {
  const c = hexToRgb(hex);
  const ch = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}
const onColour = (hex) => (luminance(hex) > 0.5 ? '#12212f' : '#ffffff');

const initialsOf = (name) => String(name || 'SC').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('');

function logoBlock(m, size, radius) {
  if (m.center.logo) return `<img src="${esc(m.center.logo)}" alt="" style="width:${size}px;height:${size}px;border-radius:${radius};object-fit:cover">`;
  return `<div style="width:${size}px;height:${size}px;border-radius:${radius};background:${darken(m.center.color, 0.15)};color:#fff;display:grid;place-items:center;font-weight:800;font-size:${Math.round(size * 0.36)}px">${esc(initialsOf(m.center.name))}</div>`;
}

function actions(design) {
  // One design is the product now; the others stay reachable behind ?design= for us,
  // but a parent opening the link should not be handed a design switcher. There is
  // no print button: a parent reads the card on a phone. Copying the link is for
  // the centre, and it is wired from /page-actions.js so it works under the CSP.
  return `<div class="actions no-print">
    <button class="btn ghost" type="button" data-copy>نسخ اللينك</button>
  </div>`;
}

const baseActionsCss = `
  .actions{max-width:820px;margin:0 auto;display:flex;gap:14px;align-items:center;padding:0 4px;font-family:"Segoe UI",Tahoma,system-ui,sans-serif}
  .btn{border:0;border-radius:10px;padding:11px 20px;font:inherit;font-weight:700;cursor:pointer;background:#1763a6;color:#fff}
  .switch{font-size:12px;color:#5d7285}
  .switch a{color:#1763a6;margin-inline-start:8px;text-decoration:none;font-weight:700}
  @media print{.no-print{display:none !important}}
`;

/* =====================================================================
   A — شهادة: formal, framed, centred, signature and stamp placeholders
   ===================================================================== */
export function renderCertificate(m) {
  const att = m.attendance;
  const rows = m.rows.length
    ? m.rows.map((r) => `<tr>
        <td class="s">${esc(r.subject || r.group_name)}<span class="g">${esc(r.group_name)}</span></td>
        <td>${esc(r.teacher)}</td>
        <td class="c"><span dir="ltr">${n(r.total)}<span class="of"> / ${n(r.max)}</span></span></td>
        <td class="c">${pctText(r.pct)}</td>
        <td class="c">${esc(r.label)}</td>
        <td class="c">${r.rank ? `${n(r.rank)} من ${n(r.group_size)}` : '—'}</td>
      </tr>`).join('')
    : `<tr><td colspan="6" class="empty">لا توجد درجات مسجلة في ${esc(m.monthLabel)}.</td></tr>`;

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>شهادة درجات ${esc(m.student.name)} — ${esc(m.monthLabel)}</title>
<style>
  :root{--ink:#1b1b1b;--soft:#6b6b6b;--line:#c9c2b4;--gold:${darken(m.center.color, 0.45)}}
  *{box-sizing:border-box}
  body{margin:0;background:#eceff3;color:var(--ink);font-family:"Times New Roman","Traditional Arabic","Amiri",Georgia,serif}
  .sheet{background:#fff;max-width:820px;margin:22px auto;padding:16px;box-shadow:0 10px 30px rgba(20,30,45,.12)}
  .frame{border:2.5px solid var(--ink);padding:6px}
  .inner{border:1px solid var(--line);padding:30px 34px 24px;position:relative}
  .corner{position:absolute;width:14px;height:14px;border:1.5px solid var(--gold)}
  .corner.tl{top:8px;right:8px;border-left:0;border-bottom:0}
  .corner.tr{top:8px;left:8px;border-right:0;border-bottom:0}
  .corner.bl{bottom:8px;right:8px;border-left:0;border-top:0}
  .corner.br{bottom:8px;left:8px;border-right:0;border-top:0}
  header{text-align:center}
  .crest{display:flex;flex-direction:column;align-items:center;gap:10px}
  .cname{font-size:24px;letter-spacing:.5px;margin:0}
  .cmeta{font-size:11.5px;color:var(--soft);letter-spacing:.6px}
  .rule{display:flex;align-items:center;gap:10px;margin:16px 0 6px}
  .rule:before,.rule:after{content:"";flex:1;height:1px;background:var(--line)}
  .rule i{width:7px;height:7px;border:1px solid var(--gold);transform:rotate(45deg)}
  h1{font-size:26px;letter-spacing:2px;margin:12px 0 2px;font-weight:700}
  .sub{font-size:12px;color:var(--soft);letter-spacing:1px}
  .who{margin:24px 0 6px;text-align:center}
  .who .name{font-size:27px;font-weight:700;display:inline-block;border-bottom:1px solid var(--line);padding:0 26px 7px}
  .who .line{margin-top:9px;font-size:12.5px;color:var(--soft)}
  table{width:100%;border-collapse:collapse;margin-top:22px;font-size:13px}
  th{font-size:11px;font-weight:400;letter-spacing:1px;color:var(--soft);padding:0 6px 8px;text-align:right;border-bottom:1px solid var(--ink)}
  td{padding:11px 6px;border-bottom:1px solid var(--line)}
  td.s{font-weight:700}
  td.s .g{display:block;font-weight:400;font-size:10.5px;color:var(--soft)}
  td.c{text-align:center;font-variant-numeric:tabular-nums}
  .of{color:var(--soft);font-size:11px}
  .empty{text-align:center;color:var(--soft);padding:24px}
  .summary{margin-top:20px;display:flex;justify-content:space-between;gap:16px;font-size:13px;border-top:1px solid var(--ink);padding-top:12px}
  .summary b{font-size:15px}
  .attend{margin-top:10px;font-size:12.5px;color:var(--soft);line-height:1.9}
  .sign{display:flex;justify-content:space-between;align-items:flex-end;margin-top:34px;gap:20px}
  .sign .box{width:32%;text-align:center;font-size:12px;color:var(--soft)}
  .sign .stroke{border-top:1px solid var(--line);margin-bottom:7px;height:34px}
  .stamp{width:92px;height:92px;border:1.5px solid var(--gold);border-radius:50%;display:grid;place-items:center;color:var(--gold);font-size:10px;line-height:1.5;text-align:center;transform:rotate(-7deg)}
  footer{margin-top:20px;border-top:1px solid var(--line);padding-top:10px;display:flex;justify-content:space-between;font-size:10.5px;color:var(--soft)}
  @media (max-width:640px){.inner{padding:20px 16px}.who .name{font-size:21px}.cname{font-size:19px}h1{font-size:20px}.sheet{margin:10px 6px}}
  @page{size:A4;margin:10mm}
  @media print{body{background:#fff}.sheet{box-shadow:none;margin:0;max-width:none;padding:0}tr{break-inside:avoid}}
  ${baseActionsCss}
</style></head><body>
${actions('a')}
<div class="sheet"><div class="frame"><div class="inner">
  <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
  <header>
    <div class="crest">${logoBlock(m, 62, '50%')}<div>
      <p class="cname">${esc(m.center.name)}</p>
      <div class="cmeta">${m.center.phone ? `<span dir="ltr">${esc(m.center.phone)}</span> · ` : ''}كارت تقرير الطالب</div>
    </div></div>
    <div class="rule"><i></i></div>
    <h1>شهادة درجات</h1>
    <div class="sub">${esc(m.monthLabel)}</div>
  </header>

  <div class="who">
    <div class="name">${esc(m.student.name)}</div>
    <div class="line">${esc(m.student.grade || '—')} · كود <span dir="ltr">${esc(m.student.code)}</span>${m.student.guardian ? ` · ولي الأمر: ${esc(m.student.guardian)}` : ''}</div>
  </div>

  <table>
    <thead><tr><th>المادة</th><th>المعلم</th><th style="text-align:center">المجموع</th><th style="text-align:center">النسبة</th><th style="text-align:center">التقدير</th><th style="text-align:center">الترتيب</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="summary">
    <span>المجموع العام <b>${n(m.overall.total)}</b> من ${n(m.overall.max)}</span>
    <span>النسبة العامة <b>${pctText(m.overall.pct)}</b></span>
    <span>التقدير <b>${esc(m.overall.label)}</b></span>
  </div>
  <div class="attend">الحضور في ${esc(m.monthLabel)} — ${n(att.present)} حاضر · ${n(att.absent)} غائب · ${n(att.late)} متأخر · ${n(att.excused)} بعذر · نسبة الحضور ${pctText(att.rate)}<br>إجمالي الحصص المسجلة ${n(m.attendanceAll.total)} حصة</div>

  <div class="sign">
    <div class="box"><div class="stroke"></div>مدير السنتر</div>
    <div class="stamp">${esc(m.center.name)}<br>ختم السنتر</div>
    <div class="box"><div class="stroke"></div>ولي الأمر</div>
  </div>

  <footer><span>صادر في ${esc(arDate(String(m.issuedAt).slice(0, 10)))}</span><span>أي تعديل على هذه الشهادة لاغٍ</span></footer>
</div></div></div>
</body><script src="/page-actions.js" defer></script></html>`;
}

/* =====================================================================
   B — مينيمال: white space, hairlines, small labels, no colour blocks
   ===================================================================== */
export function renderMinimal(m) {
  const att = m.attendance;
  const rows = m.rows.length
    ? m.rows.map((r) => `<tr>
        <td><strong>${esc(r.subject || r.group_name)}</strong><div class="sub">${esc(r.group_name)} · ${esc(r.teacher)}</div></td>
        <td class="num"><span dir="ltr">${n(r.total)}<span class="dim"> / ${n(r.max)}</span></span></td>
        <td class="num">${pctText(r.pct)}</td>
        <td class="num">${esc(r.label)}</td>
        <td class="num dim">${r.rank ? `${n(r.rank)} من ${n(r.group_size)}` : '—'}</td>
      </tr>`).join('')
    : `<tr><td colspan="5" class="empty">لا توجد درجات مسجلة في ${esc(m.monthLabel)}.</td></tr>`;

  const stat = (label, value) => `<div class="stat"><div class="v">${value}</div><div class="k">${label}</div></div>`;

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>تقرير ${esc(m.student.name)} — ${esc(m.monthLabel)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#f6f7f9;color:#14181d;font-family:"Segoe UI","Noto Sans Arabic",Tahoma,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
  .sheet{background:#fff;max-width:780px;margin:26px auto;padding:54px 56px 40px;box-shadow:0 1px 3px rgba(15,25,40,.08)}
  .top{display:flex;align-items:center;justify-content:space-between;gap:20px;padding-bottom:26px;border-bottom:1px solid #14181d}
  .brandline{display:flex;align-items:center;gap:12px}
  .cname{font-size:14px;font-weight:700;letter-spacing:.3px}
  .cmeta{font-size:11px;color:#8a949e;margin-top:2px}
  .kicker{font-size:10.5px;letter-spacing:2.6px;color:#8a949e;text-align:left}
  h1{font-size:34px;line-height:1.25;margin:38px 0 4px;font-weight:800;letter-spacing:-.4px}
  .meta{font-size:12px;color:#8a949e}
  .meta span+span:before{content:"·";margin:0 8px;color:#c8ced4}
  .stats{display:flex;gap:34px;margin:32px 0 34px;flex-wrap:wrap}
  .stat .v{font-size:24px;font-weight:800;letter-spacing:-.5px}
  .stat .k{font-size:10.5px;letter-spacing:1.6px;color:#8a949e;margin-top:3px}
  .lbl{font-size:10.5px;letter-spacing:2.2px;color:#8a949e;margin-bottom:10px}
  table{width:100%;border-collapse:collapse;font-size:13.5px}
  th{font-size:10px;letter-spacing:1.6px;color:#8a949e;font-weight:500;text-align:right;padding:0 0 10px}
  td{padding:14px 0;border-top:1px solid #e8ebee;vertical-align:top}
  td.num{text-align:left;font-variant-numeric:tabular-nums;white-space:nowrap}
  td .sub{font-size:11px;color:#8a949e;margin-top:3px}
  .dim{color:#8a949e;font-weight:400}
  .empty{text-align:center;color:#8a949e;padding:26px 0;border-top:1px solid #e8ebee}
  .overall{display:flex;justify-content:space-between;align-items:baseline;margin-top:26px;padding-top:18px;border-top:1px solid #14181d}
  .overall .big{font-size:30px;font-weight:800;letter-spacing:-.6px}
  .overall .cap{font-size:10.5px;letter-spacing:2px;color:#8a949e}
  .attend{margin-top:34px}
  .attend .row{display:flex;gap:28px;flex-wrap:wrap;font-size:13px}
  .attend .row div span{color:#8a949e;font-size:11px;display:block;letter-spacing:1px;margin-top:2px}
  footer{margin-top:46px;padding-top:16px;border-top:1px solid #e8ebee;display:flex;justify-content:space-between;font-size:10.5px;color:#8a949e}
  @media (max-width:640px){.sheet{margin:10px 6px;padding:28px 20px}h1{font-size:25px}.stats{gap:22px}}
  @page{size:A4;margin:14mm}
  @media print{body{background:#fff}.sheet{box-shadow:none;margin:0;max-width:none;padding:0}tr{break-inside:avoid}}
  ${baseActionsCss}
</style></head><body>
${actions('b')}
<div class="sheet">
  <div class="top">
    <div class="brandline">${logoBlock(m, 38, '10px')}<div><div class="cname">${esc(m.center.name)}</div>
      <div class="cmeta">${m.center.phone ? `<span dir="ltr">${esc(m.center.phone)}</span>` : 'كارت تقرير الطالب'}</div></div></div>
    <div class="kicker">تقرير درجات</div>
  </div>

  <h1>${esc(m.student.name)}</h1>
  <div class="meta"><span>${esc(m.student.grade || '—')}</span><span>كود <span dir="ltr">${esc(m.student.code)}</span></span><span>${esc(m.monthLabel)}</span></div>

  <div class="stats">
    ${stat('النسبة العامة', pctText(m.overall.pct))}
    ${stat('المجموع', frac(m.overall.total, m.overall.max))}
    ${stat('التقدير', esc(m.overall.label))}
    ${stat('نسبة الحضور', pctText(att.rate))}
  </div>

  <div class="lbl">الدرجات</div>
  <table>
    <thead><tr><th>المادة</th><th class="num">المجموع</th><th class="num">النسبة</th><th class="num">التقدير</th><th class="num">الترتيب</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="overall">
    <div><div class="cap">النسبة العامة</div><div class="big">${pctText(m.overall.pct)}</div></div>
    <div class="cap">${n(m.overall.exams)} امتحان · ${esc(m.monthLabel)}</div>
  </div>

  <div class="attend">
    <div class="lbl">الحضور</div>
    <div class="row">
      <div>${n(att.present)}<span>حاضر</span></div>
      <div>${n(att.absent)}<span>غائب</span></div>
      <div>${n(att.late)}<span>متأخر</span></div>
      <div>${n(att.excused)}<span>بعذر</span></div>
      <div>${n(m.attendanceAll.total)}<span>إجمالي الحصص</span></div>
    </div>
  </div>

  <footer><span>${esc(m.center.name)}${m.center.phone ? ` · <span dir="ltr">${esc(m.center.phone)}</span>` : ''}</span><span>${esc(arDate(String(m.issuedAt).slice(0, 10)))}</span></footer>
</div>
</body><script src="/page-actions.js" defer></script></html>`;
}

/* =====================================================================
   C — بلون السنتر: brand header, tinted table, strong numbers
   ===================================================================== */
export function renderBranded(m) {
  const brand = m.center.color || '#1763a6';
  const deep = darken(brand, 0.25);
  const light = tint(brand, 0.9);
  const ink = onColour(deep);
  const att = m.attendance;
  const rows = m.rows.length
    ? m.rows.map((r, i) => `<tr class="${i % 2 ? 'alt' : ''}">
        <td><strong>${esc(r.subject || r.group_name)}</strong><div class="sub">${esc(r.group_name)}</div></td>
        <td class="small">${esc(r.teacher)}</td>
        <td class="num"><span dir="ltr">${n(r.total)}<span class="dim"> / ${n(r.max)}</span></span></td>
        <td class="num"><span class="pill">${pctText(r.pct)}</span></td>
        <td class="num">${esc(r.label)}</td>
        <td class="num dim">${r.rank ? `${n(r.rank)} من ${n(r.group_size)}` : '—'}</td>
      </tr>`).join('')
    : `<tr><td colspan="6" class="empty">لا توجد درجات مسجلة في ${esc(m.monthLabel)}.</td></tr>`;

  const chip = (v, k) => `<div class="chip"><b>${v}</b><span>${k}</span></div>`;

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>تقرير ${esc(m.student.name)} — ${esc(m.monthLabel)}</title>
<style>
  :root{--brand:${deep};--brand-ink:${ink};--light:${light};--ink:#121c26;--muted:#5f7183;--line:#e2e9ef}
  *{box-sizing:border-box}
  body{margin:0;background:#eef2f6;color:var(--ink);font-family:"Segoe UI","Noto Sans Arabic",Tahoma,system-ui,-apple-system,sans-serif}
  .sheet{background:#fff;max-width:820px;margin:22px auto;box-shadow:0 10px 30px rgba(16,40,64,.12);overflow:hidden;border-radius:6px}
  .head{background:var(--brand);color:var(--brand-ink);padding:26px 32px;display:flex;align-items:center;justify-content:space-between;gap:18px}
  .head .brandline{display:flex;align-items:center;gap:14px}
  .head h1{margin:0;font-size:20px;letter-spacing:.2px}
  .head .sub{font-size:11.5px;opacity:.85;margin-top:3px}
  .head .month{text-align:left;font-size:12px;opacity:.9}
  .head .month b{display:block;font-size:16px;opacity:1}
  .body{padding:26px 32px 28px}
  .who{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:12px;background:var(--light);border-radius:10px;padding:14px 16px}
  .who div span{display:block;font-size:10.5px;color:var(--muted);letter-spacing:.6px}
  .who div b{font-size:14px}
  .who .name{font-size:17px}
  h2{font-size:12px;letter-spacing:1.6px;color:var(--muted);margin:26px 0 10px;font-weight:700}
  table{width:100%;border-collapse:collapse;font-size:13px;border-radius:10px;overflow:hidden}
  th{background:var(--brand);color:var(--brand-ink);font-size:11px;font-weight:600;padding:9px 10px;text-align:right}
  td{padding:11px 10px;border-bottom:1px solid var(--line);vertical-align:middle}
  tr.alt td{background:#fafcfd}
  td strong{font-size:13.5px}
  td .sub{font-size:10.5px;color:var(--muted);margin-top:2px}
  td.small{font-size:12px;color:#3c4d5e}
  td.num{text-align:left;font-variant-numeric:tabular-nums;white-space:nowrap}
  .dim{color:var(--muted)}
  .pill{background:var(--light);color:${darken(brand, 0.5)};border-radius:999px;padding:3px 9px;font-weight:700;font-size:12px}
  .empty{text-align:center;color:var(--muted);padding:22px}
  .bottom{display:grid;grid-template-columns:1.15fr 1fr;gap:14px;margin-top:20px}
  .card{background:var(--light);border-radius:12px;padding:14px 16px}
  .card h3{margin:0 0 10px;font-size:12px;letter-spacing:1.2px;color:var(--muted)}
  .chips{display:flex;flex-wrap:wrap;gap:8px}
  .chip{background:#fff;border-radius:9px;padding:7px 11px;min-width:66px}
  .chip b{display:block;font-size:16px}
  .chip span{font-size:10px;color:var(--muted)}
  .total{display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding-top:10px;border-top:1px dashed #cfdae4}
  .total strong{font-size:24px;color:var(--brand)}
  .foot{margin-top:22px;padding-top:12px;border-top:2px solid var(--brand);display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted)}
  @media (max-width:640px){.body{padding:18px 16px}.head{padding:18px 16px}.who{grid-template-columns:1fr 1fr}.bottom{grid-template-columns:1fr}.head h1{font-size:16px}}
  @page{size:A4;margin:10mm}
  @media print{body{background:#fff}.sheet{box-shadow:none;margin:0;max-width:none;border-radius:0}
    .head{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    th,.who,.card,.pill,tr.alt td{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    tr{break-inside:avoid}}
  ${baseActionsCss}
</style></head><body>
${actions('c')}
<div class="sheet">
  <div class="head">
    <div class="brandline">${logoBlock(m, 44, '12px')}
      <div><h1>${esc(m.center.name)}</h1><div class="sub">كارت تقرير الطالب</div></div></div>
    <div class="month"><b>${esc(m.monthLabel)}</b>${esc(arDate(String(m.issuedAt).slice(0, 10)))}</div>
  </div>
  <div class="body">
    <div class="who">
      <div class="name"><span>الطالب</span><b>${esc(m.student.name)}</b></div>
      <div><span>الكود</span><b dir="ltr">${esc(m.student.code)}</b></div>
      <div><span>الصف</span><b>${esc(m.student.grade || '—')}</b></div>
      <div><span>ولي الأمر</span><b>${esc(m.student.guardian || '—')}</b></div>
    </div>

    <h2>الدرجات</h2>
    <table>
      <thead><tr><th>المادة</th><th>المعلم</th><th style="text-align:left">المجموع</th><th style="text-align:left">النسبة</th><th style="text-align:left">التقدير</th><th style="text-align:left">الترتيب</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="bottom">
      <div class="card">
        <h3>الحضور في ${esc(m.monthLabel)}</h3>
        <div class="chips">
          ${chip(n(att.present), 'حاضر')}${chip(n(att.absent), 'غائب')}${chip(n(att.late), 'متأخر')}${chip(n(att.excused), 'بعذر')}${chip(pctText(att.rate), 'نسبة الحضور')}
        </div>
        <div class="total"><span>إجمالي الحصص المسجلة</span><strong>${n(m.attendanceAll.total)}</strong></div>
      </div>
      <div class="card">
        <h3>الحصيلة</h3>
        <div class="chips">${chip(n(m.overall.exams), 'امتحان')}${chip(frac(m.overall.total, m.overall.max), 'المجموع')}${chip(esc(m.overall.label), 'التقدير')}</div>
        <div class="total"><span>النسبة العامة</span><strong>${pctText(m.overall.pct)}</strong></div>
      </div>
    </div>

    <div class="foot">
      <span>${esc(m.center.name)}${m.center.phone ? ` · <span dir="ltr">${esc(m.center.phone)}</span>` : ''}</span>
      <span>أي تعديل على هذا الكارت لاغٍ</span>
    </div>
  </div>
</div>
</body><script src="/page-actions.js" defer></script></html>`;
}

export const DESIGNS = { a: renderCertificate, b: renderMinimal, c: renderBranded };
