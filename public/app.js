window.__DEFAULT_BRAND={manifest:document.querySelector('link[rel=manifest]').getAttribute('href'),i192:document.querySelector('link[rel=icon]').getAttribute('href'),a180:document.querySelector('link[rel=apple-touch-icon]').getAttribute('href')};
;

/* The brand block always comes from the centre's own settings. Signed out there is
   no centre yet, so it shows the product mark instead of a made-up centre name. */
window.brandInitials = function () {
  var s = (window.DEMO && window.DEMO.getSettings && window.DEMO.getSettings()) || {};
  var name = String(s.center_name || '').trim();
  if (!name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:58%;height:58%"><path d="M3.5 20.5h17"/><path d="M5.5 20.5V9.5l6.5-4 6.5 4v11"/><path d="M9.5 20.5v-5h5v5"/></svg>';
  }
  return name.split(/s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('');
};
/* Server-backed API: same calls the app always made, now over HTTP. */
window.DEMO = (function () {
  let settings = {};
  const NET_DOWN = 'مفيش اتصال بالنت. اللي عملته مش محفوظ، جرّب تاني لما الشبكة ترجع.';
  async function api(path, opts) {
    opts = opts || {};
    let res;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const off = new Error(NET_DOWN); off.status = 0; off.offline = true; throw off;
      }
      res = await fetch(path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: opts.body,
        credentials: 'same-origin',
      });
    } catch (e) {
      if (e && e.offline) throw e;
      const err = new Error(NET_DOWN);
      err.status = 0; err.offline = true;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const fallback = res.status >= 500
        ? 'السيرفر مش رادّ دلوقتي. جرّب تاني بعد لحظات.'
        : 'تعذر تنفيذ الطلب. جرّب تاني.';
      const err = new Error((data && data.error) || fallback);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const ENTITY_LABELS = { user: 'مستخدم', group: 'مجموعة', student: 'طالب', enrollment: 'اشتراك',
  attendance: 'حضور وغياب', payment: 'دفعة', invoice: 'فاتورة', expense: 'مصروف', grade: 'درجة',
  inventory: 'صنف مخزون', stocktake: 'جرد', session: 'حصة', closing: 'إغلاق مالي' };
  return {
    api: api,
    entityLabels: ENTITY_LABELS,
    hasStorage: true,
    getSettings: function () { return settings; },
    centerName: function () { return settings.center_name || 'نظام إدارة السنتر'; },
    loadSettings: async function () {
      try { settings = await api('/api/settings'); } catch (e) { settings = {}; }
      return settings;
    },
    saveSettings: async function (patch) {
      settings = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
      return settings;
    },
  };
})();

;

(function () {
  var banner = document.getElementById('demo-banner');
  var has = !!(window.DEMO && window.DEMO.hasStorage);
  banner.innerHTML = has
    ? 'نسخة تجريبية — البيانات محفوظة في حساب السنتر'
    : 'نظام إدارة السنتر';
  function setBannerHeight() {
    document.documentElement.style.setProperty('--demo-banner-h', banner.offsetHeight + 'px');
  }
  setBannerHeight();
  window.addEventListener('resize', setBannerHeight);
})();

;

'use strict';
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const pad2 = (n) => String(n).padStart(2, '0');
const TODAY_ISO = (function () { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); })();
const CURRENT_MONTH = TODAY_ISO.slice(0, 7);
const state = {groupLookup:{}, user:null, center:null, csrf:'', page:'dashboard', groups:[], teachers:[], students:[], invoices:[], attendance:[], stocktakes:[], users:[], reportData:null, reportMonth:'', attendanceGroup:'', attendanceDate:TODAY_ISO, editingStudent:null, editingGroup:null, editingUser:null, studentId:null, studentProfile:null, groupsDayFilter:'', groupsQuery:'', studentDraft:{}, gradesGroup:'', gradesMonth:'', gradesExam:'', gradesMax:null, mobileNav:false, toastTimer:null};
const ROLE = {owner:'مدير السنتر', secretary:'السكرتارية', teacher:'معلم', parent:'ولي أمر', student:'طالب'};
const WEEKDAYS = ['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة'];
const PAY_METHOD = {cash:'نقدي', instapay:'إنستاباي', bank_transfer:'تحويل بنكي', card:'بطاقة', other:'أخرى'};

const ICONS = {
  dashboard:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg>',
  students:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c0-3.4 2.9-6.1 6.5-6.1s6.5 2.7 6.5 6.1"/></svg>',
  groups:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M2.8 20c0-3.2 2.8-5.8 6.2-5.8s6.2 2.6 6.2 5.8"/><path d="M16.4 5.6a3 3 0 0 1 0 5.8"/><path d="M18 20c0-2.2-.9-4.1-2.4-5.3"/></svg>',
  attendance:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.5h6"/><rect x="4" y="4.5" width="16" height="16" rx="3.2"/><path d="m8.4 12.4 2.6 2.6 4.6-5"/></svg>',
  finance:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="3"/><circle cx="12" cy="12" r="2.4"/><path d="M6 12h.01M18 12h.01"/></svg>',
  expenses:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 8v8"/><path d="m8.8 12.8 3.2 3.2 3.2-3.2"/></svg>',
  inventory:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 8.2 12 3.5 3.5 8.2v7.6L12 20.5l8.5-4.7V8.2Z"/><path d="m3.5 8.2 8.5 4.7 8.5-4.7"/><path d="M12 12.9v7.6"/></svg>',
  users:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="8.5" r="3.2"/><path d="M3.8 20c0-3.2 2.8-5.8 6.2-5.8s6.2 2.6 6.2 5.8"/><path d="M18.5 9.5v4M16.5 11.5h4"/></svg>',
  messages:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.6a8.4 8.4 0 0 1-12.3 7.5L3.5 20.5l1.4-5.2A8.4 8.4 0 1 1 21 11.6Z"/></svg>',
  audit:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.1 1.9"/></svg>',
  reports:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><rect x="5.5" y="11" width="3.4" height="6.6" rx="1.2"/><rect x="10.3" y="6.5" width="3.4" height="11.1" rx="1.2"/><rect x="15.1" y="13.2" width="3.4" height="4.4" rx="1.2"/></svg>',
  parent:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 11 12 4l8.5 7"/><path d="M6 10.2V20h12v-9.8"/><path d="M10 20v-5h4v5"/></svg>',
  alert:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.2 21 19.3H3L12 4.2Z"/><path d="M12 10v4.2"/><path d="M12 16.6h.01"/></svg>',
  trend:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 16.5 5.2-5.2 3.6 3.6L20 7.5"/><path d="M15.2 7.5H20v4.8"/></svg>',
  search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.6"/><path d="m15.8 15.8 4.2 4.2"/></svg>',
  menu:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M8 3v4M16 3v4M3.5 10.5h17"/></svg>',
  settings:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  wallet:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5A2.5 2.5 0 0 1 6 6h12.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2.5 2.5 0 0 1-2.5-2.5v-8Z"/><path d="M3.5 9.5h17"/><path d="M16.5 14h2"/></svg>'
};
const ico = (name, cls) => '<span class="ico ' + (cls || '') + '">' + (ICONS[name] || ICONS.dashboard) + '</span>';

const NAV = {
  owner:[['dashboard','dashboard','الرئيسية'],['students','students','الطلاب'],['groups','groups','المجموعات'],['attendance','attendance','الحضور والغياب'],['makeups','makeups','حصص التعويض'],['grades','reports','إدخال الدرجات'],['finance','finance','التحصيل والمتأخرات'],['wallet','wallet','محافظ المعلمين'],['expenses','expenses','المصروفات'],['inventory','inventory','المخزون والجرد'],['users','users','المستخدمون'],['messages','messages','رسائل واتساب'],['audit','audit','سجل المراقبة'],['reports','reports','التقارير'],['settings','settings','الإعدادات']],
  secretary:[['dashboard','dashboard','الرئيسية'],['students','students','الطلاب'],['groups','groups','المجموعات'],['attendance','attendance','الحضور والغياب'],['makeups','makeups','حصص التعويض'],['grades','reports','إدخال الدرجات'],['finance','finance','التحصيل والمتأخرات'],['wallet','wallet','محافظ المعلمين'],['expenses','expenses','المصروفات'],['inventory','inventory','المخزون والجرد'],['messages','messages','رسائل واتساب']],
  teacher:[['dashboard','dashboard','الرئيسية'],['groups','groups','مجموعاتي'],['attendance','attendance','الحضور والغياب'],['wallet','wallet','محفظتي'],['grades','reports','إدخال الدرجات']],
  student:[['my-grades','trend','درجاتي']],
  parent:[['parent','parent','أبنائي']]
};
const TITLES = Object.fromEntries(Object.values(NAV).flatMap(x=>x.map(([id,,name])=>[id,name])));
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Times are stored 24-hour and shown the way a person reads them: 5:00 م / 9:30 ص.
const t12 = v => {
  const s0 = String(v == null ? '' : v).trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(s0) || /T(\d{2}):(\d{2})/.exec(s0);
  if (!m) return s0 || '—';
  const hh = Number(m[1]);
  const half = hh >= 12 ? 'م' : 'ص';
  const hour = hh % 12 === 0 ? 12 : hh % 12;
  return hour + ':' + m[2] + ' ' + half;
};
window.t12 = t12;
const timeRange = (a,b) => `<span class="time-range"><bdi>${h(t12(a))}</bdi> – <bdi>${h(t12(b))}</bdi></span>`;
const timeHint = v => `<span class="small muted time-hint">${h(t12(v))}</span>`;
function syncTimeHint(el) {
  if (!el || el.type !== 'time') return;
  const box = el.parentElement && el.parentElement.querySelector('.time-hint');
  if (box) box.textContent = t12(el.value);
}
document.addEventListener('input', (e) => syncTimeHint(e.target));
document.addEventListener('change', (e) => syncTimeHint(e.target));
const money = v => (v===null || v===undefined) ? '—' : `${Number(v||0).toLocaleString('en-US')} ج.م`;
const arDate = v => { const d = asDate(v); return d ? d.toLocaleDateString('ar-EG-u-nu-latn', { weekday:'long', day:'numeric', month:'long', year:'numeric' }) : '—'; };
const asDate = v => { if(!v) return null; const s=String(v); const d=/^\d{4}-\d{2}-\d{2}$/.test(s)?new Date(s+'T00:00:00'):new Date(v); return isNaN(d.getTime())?null:d; };
const fmtDate = v => { const d=asDate(v); return d?`${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`:'—'; };
const fmtTime = v => { const d=asDate(v); if(!d) return '—'; const t=d.toLocaleTimeString('ar-EG-u-nu-latn',{hour:'2-digit',minute:'2-digit'}); return `${fmtDate(d)}، ${t}`; };
const fmtMonth = v => { if(!v) return '—'; const d=asDate(String(v)+'-01'); return d?d.toLocaleDateString('ar-EG-u-nu-latn',{month:'long',year:'numeric'}):String(v); };
const escAttr = h;

async function api(path, opts={}) { return window.DEMO.api(path, opts); }
function demoConfirm(){return true;}
function toast(message, error=false) {
  const el=$('#toast'); if(!el)return;
  el.textContent=message; el.className=`toast show${error?' error':''}`;
  clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>el.className='toast',3400);
}
/* Every error the user can see passes through here, so a browser or JavaScript
   error never reaches the screen in English. */
const NET_DOWN_MSG='مفيش اتصال بالنت. اللي عملته مش محفوظ، جرّب تاني لما الشبكة ترجع.';
function uiError(e, fallback){
  const raw=String((e&&(e.message||e.error))||'').trim();
  if(!raw)return fallback || 'تعذر تنفيذ الطلب. جرّب تاني.';
  if(/failed to fetch|networkerror|network error|load failed|fetch failed|err_internet|err_network|internet_disconnected|offline/i.test(raw))return NET_DOWN_MSG;
  if(/unexpected token|is not a function|is not defined|cannot read|reading '|undefined is not|null is not|script error|out of memory/i.test(raw))return 'حصل خطأ غير متوقع في الشاشة. حدّث الصفحة وجرّب تاني.';
  return raw;
}
function arDayShort(iso){const d=new Date(String(iso||'').slice(0,10)+'T00:00:00');if(isNaN(d.getTime()))return String(iso||'');const days=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];return days[d.getDay()]+' '+d.getDate()+'/'+(d.getMonth()+1);}
function absChip(r){
  const a=r&&r.abs;
  if(!a||!a.last)return '';
  if(a.streak>=2)return `<span class="badge badge-red att-abs">غايب ${a.streak} حصص ورا بعض — آخرها ${arDayShort(a.last.date)}</span>`;
  return `<span class="small muted att-abs">غايب ${arDayShort(a.last.date)}${a.last.status==='excused'?' (بعذر)':''}</span>`;
}
function isNetErr(e){return !!(e&&(e.offline||e.status===0||/failed to fetch|networkerror|load failed|fetch failed/i.test(String(e&&e.message||''))));}
function pageHead(title, sub='', actions='') { return `<div class="page-head"><div><h1>${h(title)}</h1><p>${h(sub)}</p></div><div class="head-actions">${actions}</div></div>`; }
function panel(title, body, actions='') { return `<section class="panel"><div class="panel-head"><h2>${title}</h2>${actions}</div>${body}</section>`; }
function foldPanel(title, body, open) { return `<details class="panel collapsible"${open?' open':''}><summary>${title}</summary><div class="fold-body">${body}</div></details>`; }
function table(headers, rows, empty='لا توجد بيانات لعرضها حاليًا.', cls='') {
  if(!rows.length) return `<div class="empty">${empty||'لا توجد بيانات لعرضها حاليًا.'}</div>`;
  return `<div class="table-wrap ${cls?('tbl '+cls):''}"><table class="data-table"><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${x ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function badge(text, type='gray') { return `<span class="badge badge-${type}">${h(text)}</span>`; }
function modal(title, body, actions='') {
  const old=$('.modal-backdrop'); if(old) old.remove();
  $('#app').insertAdjacentHTML('beforeend',`<div class="modal-backdrop" data-modal-backdrop><div class="modal" role="dialog" aria-modal="true"><h2>${title}</h2>${body}${actions?`<div class="modal-foot">${actions}</div>`:''}</div></div>`);
  $('[data-modal-backdrop]').addEventListener('click',e=>{if(e.target.matches('[data-modal-backdrop]'))closeModal();});
  try{$('.modal-backdrop')?.scrollIntoView({block:'start'});}catch(e){}
}
function closeModal(){ window._qrActive?.(); window._qrStream?.getTracks().forEach(t=>t.stop()); window._qrStream=null; $('.modal-backdrop')?.remove(); }
function btn(text, action, type='secondary', extra=''){return `<button class="btn btn-${type}" data-action="${action}" ${extra}>${text}</button>`;}
function shell(content) {
  const nav=(NAV[state.user.role]||NAV.secretary);
  $('#app').innerHTML=`<div class="app-shell">
    <header class="topbar"><button class="mobile-menu" data-action="toggle-nav" aria-label="القائمة">${ico('menu')}</button><div class="top-brand">${brandMark()}<strong>${h(centerNameNow())}</strong></div>
    <div class="topbar-spacer"></div><div class="top-user"><div class="user-avatar">${h((state.user.name||'م').slice(0,1))}</div><div class="user-name">${h(state.user.name)}</div><span class="role-chip">${ROLE[state.user.role]||state.user.role}</span></div><button class="logout-btn" data-action="logout">تسجيل الخروج</button></header>
    <div class="layout"><aside class="sidebar ${state.mobileNav?'open':''}" id="sidebar"><div class="drawer-head"><span class="nav-label">القائمة الرئيسية</span><button class="drawer-close" type="button" aria-label="إغلاق القائمة">✕</button></div><div class="nav-list">${nav.map(([id,icon,label])=>`<button class="nav-btn ${state.page===id?'active':''}" data-page="${id}"><span class="nav-icon">${ico(icon)}</span>${label}</button>`).join('')}</div><div class="divider"></div><div class="small muted" style="padding:8px 12px">البيانات محفوظة في حساب السنتر</div><div class="drawer-ver">secure-2026-12-19b</div></aside><main class="main" id="main">${content}</main></div></div>`;
}
async function boot(){
  try { const me=await api('/api/auth/me'); state.user=me.user;state.center=me.center;state.csrf=me.csrf_token;if(window.OfflineAtt)OfflineAtt.saveSession(me);if(state.user.role==='parent')state.page='parent';else if(state.user.role==='student')state.page='my-grades';await renderPage(); }
  catch(e){ if(isNetErr(e)&&window.OfflineAtt&&OfflineAtt.restoreSession()){await renderPage();return;} renderLogin(); }
}
function renderLogin(){
  $('#app').innerHTML=`<div class="login-shell"><section class="login-visual">${brandMark()}<div class="login-center">${h(centerNameNow())}</div><h1>إدارة سنترك<br>من مكان واحد.</h1><p>منصة موحدة لإدارة الطلاب والمجموعات والحضور والتحصيل المالي، مع سجل واضح لكل إجراء.</p></section><section class="login-panel"><form class="login-card" id="login-form">${brandMark("margin-bottom:22px")}<h2>تسجيل الدخول</h2><p>أدخل بيانات حسابك للمتابعة إلى لوحة التحكم.</p><div class="field"><label for="username">اسم المستخدم</label><input id="username" name="username" autocomplete="username" required autofocus placeholder="اسم المستخدم"></div><div class="field"><label for="password">كلمة المرور</label><input id="password" name="password" type="password" autocomplete="current-password" required placeholder="كلمة المرور"></div><div class="field"><label for="center_code">رمز السنتر (اختياري إذا كان اسم المستخدم فريدًا)</label><input id="center_code" name="center_code" autocomplete="organization" placeholder="رمز السنتر"></div><button class="btn btn-primary" style="width:100%;margin-top:12px" type="submit">دخول إلى النظام</button><p class="small muted" style="margin-top:18px">لبيانات الدخول الأولية، راجع مسؤول إعداد النظام.</p></form></section></div>`;
}
async function login(form){
  const fd=new FormData(form);
  try { const r=await api('/api/auth/login',{method:'POST',body:JSON.stringify({username:fd.get('username'),password:fd.get('password'),center_code:fd.get('center_code')||null})});state.user=r.user;state.csrf=r.csrf_token;if(state.user.role==='parent')state.page='parent';else if(state.user.role==='student')state.page='my-grades';else state.page='dashboard';const m=await api('/api/auth/me');state.center=m.center;if(window.OfflineAtt)OfflineAtt.saveSession({user:r.user,center:m.center});await renderPage(); }
  catch(e){toast(uiError(e),true);}
}
async function logout(){try{await api('/api/auth/logout',{method:'POST',body:'{}'});}catch{}
  // a shared phone must not keep the centre's name, students or marks after logout
  if(window.OfflineAtt){try{OfflineAtt.clearSession();if(OfflineAtt.clearAll)await OfflineAtt.clearAll();}catch(e){}}
  try{localStorage.removeItem('cs.session');}catch(e){}
  state.user=null;state.csrf='';renderLogin();}
async function navigate(page){state.page=page;state.mobileNav=false;await renderPage();}
async function renderPage(){
  let html='';
  try{
    switch(state.page){
      case 'dashboard': html=await dashboardPage(); break;
      case 'student': html=await studentProfilePage(); break;
      case 'parent': html=await parentPage(); break;
      case 'students': html=await studentsPage(); break;
      case 'groups': html=await groupsPage(); break;
      case 'attendance': html=await attendancePage(); break;
      case 'makeups': html=await (typeof makeupsPage==='function'?makeupsPage():attendancePage()); break;
      case 'finance': html=await financePage(); break;
      case 'expenses': html=await expensesPage(); break;
      case 'inventory': html=await inventoryPage(); break;
      case 'users': html=await usersPage(); break;
      case 'audit': html=await auditPage(); break;
      case 'reports': html=await reportsPage(); break;
      case 'grades': html=await gradesPage(); break;
      case 'my-grades': html=await myGradesPage(); break;
      case 'messages': html=await messagesPage(); break;
      case 'settings': html=await settingsPage(); break;
      case 'wallet': html=await walletPage(); break;
      default: state.page='dashboard'; html=await dashboardPage();
    }
  }catch(e){if(!state.user){renderLogin();return;}html=`<div class="panel"><h2>تعذر تحميل الشاشة</h2><p class="muted">${h(uiError(e))}</p><button class="btn btn-secondary" data-action="refresh">إعادة المحاولة</button></div>`;}
  shell(html);
  if(state.page==='students') drawEnrollmentPricing();
  if(state.page==='users') toggleUserSubject();
}
async function dashboardPage(){
  const d=await api('/api/dashboard');
  const isTeacher=state.user.role==='teacher';
  const stat=(label,value,icon,foot='')=>`<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${ico(icon)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
  const recent=d.recent_audit?.length?d.recent_audit.map(a=>`<div class="audit-line"><span class="audit-dot"></span><div><strong>${h(a.actor_name)} — ${h(a.action)}</strong><p>${h(ENTITY_LABELS[a.entity_type]||a.entity_type)} · ${fmtTime(a.created_at)}</p></div></div>`).join(''):'<div class="empty">لا توجد عمليات مسجلة بعد.</div>';
  const topStats=`<div class="grid stats-grid">${stat('الطلاب النشطون',Number(d.students).toLocaleString('en-US'),'students','إجمالي الطلاب النشطين')}${stat('المجموعات النشطة',Number(d.groups).toLocaleString('en-US'),'groups','المجموعات الحالية')}${isTeacher?'':stat('تحصيل الشهر',money(d.revenue_month),'wallet','المبالغ المسجلة فعليًا')+stat('المتأخرات',money(d.outstanding),'alert','على الفواتير المفتوحة')}</div>`;
  const moreStats=isTeacher
    ?`<div class="grid stats-grid">${stat('غياب اليوم',Number(d.absences_today).toLocaleString('en-US'),'calendar','حالات الغياب المسجلة')}</div>`
    :`<div class="grid stats-grid">${stat('مصروفات الشهر',money(d.expenses_month),'expenses','المصروفات المسجلة')}${stat('صافي الحركة',money(d.net_month),'trend','التحصيل ناقص المصروفات')}${stat('طلاب عليهم مستحقات',Number(d.unpaid_students).toLocaleString('en-US'),'audit','بحسب الفواتير المفتوحة')}${stat('غياب اليوم',Number(d.absences_today).toLocaleString('en-US'),'calendar','حالات الغياب المسجلة')}</div>`;
  const shortcuts=isTeacher
    ?`<button class="btn btn-secondary" data-page="attendance">${ico('attendance')} تسجيل الحضور</button><button class="btn btn-secondary" data-page="grades">${ico('reports')} إدخال الدرجات</button><button class="btn btn-secondary" data-page="wallet">${ico('wallet')} محفظتي</button>`
    :`<button class="btn btn-secondary" data-page="students">${ico('students')} تسجيل طالب جديد</button><button class="btn btn-secondary" data-page="attendance">${ico('attendance')} تسجيل الحضور</button><button class="btn btn-secondary" data-page="grades">${ico('reports')} إدخال الدرجات</button><button class="btn btn-secondary" data-page="finance">${ico('wallet')} تسجيل دفعة</button><button class="btn btn-secondary" data-page="groups">${ico('groups')} إنشاء مجموعة</button>`;
  const passForm=`<div class="divider"></div><h3 style="font-size:14px">تغيير كلمة المرور</h3><form id="change-password-form" class="grid"><div class="field"><label>كلمة المرور الحالية</label><input name="current_password" type="password" required></div><div class="field"><label>كلمة المرور الجديدة (8 حروف على الأقل)</label><input name="new_password" type="password" minlength="8" required></div><button class="btn btn-primary">تحديث كلمة المرور</button></form><div class="divider"></div><p class="small muted">تظهر بيانات كل مستخدم وفق صلاحيات دوره، والبيانات محفوظة في حساب السنتر.</p>`;
  const panels=isTeacher
    ?`<div class="grid content-grid">${panel('اختصارات العمل',`<div class="grid">${shortcuts}</div>`+passForm)}</div>`
    :`<div class="grid content-grid">${panel('آخر نشاط بالنظام',recent)}${panel('اختصارات العمل',`<div class="grid">${shortcuts}</div>`+passForm)}</div>`;
  return pageHead('الرئيسية',`نظرة عامة على ${state.center?.name||'السنتر'} · رمز السنتر: ${state.center?.center_code||'—'}`)+topStats+moreStats+(isTeacher?'':arrearsPanel(d.arrears))+panels;
}
function dayMonthAr(v){
  const d=asDate(v);if(!d)return '—';
  return d.getDate()+' '+(MONTHS_AR[d.getMonth()]||'');
}
function invoiceWord(n){return n===1?'فاتورة واحدة':n===2?'فاتورتين':n+' فواتير';}
function arrearsPanel(a){
  if(!a)return '';
  const lateBadge=d=>d>=30?badge(d+' يوم','red'):d>=10?badge(d+' يوم','amber'):badge(d+' يوم','gray');
  const rows=(a.students||[]).map(s=>`<div class="arrears-row">
    <div class="ar-main"><div class="ar-name">${h(s.name)} <span class="small muted">${h(s.code)}</span></div>
      <div class="ar-meta">${h(s.guardian_name||'ولي الأمر غير مسجل')}${s.guardian_phone?' · <span dir="ltr">'+h(s.guardian_phone)+'</span>':''}</div>
      <div class="ar-meta">${h(s.groups_label||'')}</div></div>
    <div class="ar-amount"><span class="money">${money(s.balance)}</span><small>${invoiceWord(s.invoices)} · ${h(s.periods_label)}</small></div>
    <div class="ar-due">${lateBadge(s.days)}<small>مستحق من ${dayMonthAr(s.since)}</small></div>
    <div class="ar-act">${s.guardian_phone?`<button class="btn btn-secondary btn-sm" data-action="wa-msg" data-wa-msg="${escAttr(s.student_id)}">${ico('messages')} رسالة واتساب</button>`:'<span class="ar-nophone">مفيش رقم مسجل · سجّله من ملف الطالب</span>'}</div>
  </div>`).join('');
  const head=`<div class="arrears-head"><div class="arrears-total"><span>إجمالي المتأخرات</span><strong class="money">${money(a.total)}</strong><small>${a.count} طالب عليهم متأخرات · ${invoiceWord(a.invoices)}</small></div>
    <div class="arrears-actions"><button class="btn btn-primary" data-action="wa-bulk"${a.count?'':' disabled'}>${ico('messages')} إرسال للكل</button><button class="btn btn-ghost" data-page="finance">كل الفواتير</button></div></div>`;
  const body=a.count?`<div class="arrears-list">${rows}</div><p class="arrears-foot">المتأخر = فاتورة لسه متسددتش بعد تاريخ استحقاقها. أيام التأخير محسوبة من أقدم فاتورة مستحقة على الطالب.</p>`:'<div class="empty">مفيش متأخرات حاليًا.</div>';
  return panel(`المتأخرات (${a.count})`,head+body);
}
async function waMessageModal(studentId){
  const a=await api('/api/finance/arrears');
  const s=(a.students||[]).find(x=>x.student_id===studentId);
  if(!s)throw new Error('مفيش متأخرات على الطالب ده حاليًا.');
  const to=`${h(s.guardian_name||'ولي الأمر')}${s.guardian_phone?' · <span dir="ltr">'+h(s.guardian_phone)+'</span>':''}`;
  const body=`<p class="small muted" style="margin:0 0 10px;line-height:1.9">للطالب <strong>${h(s.name)}</strong> (${h(s.code)}) · واتساب ${to}</p><div class="wa-preview">${h(s.message)}</div>${s.guardian_phone?'':`<p class="small" style="margin:10px 0 0;color:var(--red);line-height:1.8">مفيش رقم واتساب مسجل لولي الأمر في ملف الطالب. سجّل الرقم من ملف الطالب الأول.</p>`}${s.guardian_phone&&!s.link?`<p class="small" style="margin:10px 0 0;color:#a66b08;line-height:1.8">نسخة تجريبية — الأرقام وهمية، مفيش إرسال حقيقي. استخدم «نسخ الرسالة».</p>`:''}`;
  const foot=`<button class="btn btn-ghost" data-action="close-modal">إغلاق</button><button class="btn btn-secondary" data-action="copy-msg" data-text="${escAttr(s.message)}">نسخ الرسالة</button>${s.link?`<a class="btn btn-primary" href="${escAttr(s.link)}" target="_blank" rel="noopener">فتح واتساب</a>`:''}`;
  modal('رسالة واتساب',body,foot);
}
async function waBulkModal(){
  const a=await api('/api/finance/arrears');
  if(!a.count)throw new Error('مفيش متأخرات حاليًا.');
  const items=(a.students||[]).map(s=>`<div class="wa-item">
    <div class="wa-item-top"><strong>${h(s.name)} <span class="small muted">${h(s.code)}</span></strong>${s.link?`<a class="btn btn-primary btn-sm" href="${escAttr(s.link)}" target="_blank" rel="noopener">فتح واتساب</a>`:s.guardian_phone?`<button class="btn btn-secondary btn-sm" data-action="copy-msg" data-text="${escAttr(s.message)}">نسخ الرسالة</button>`:'<span class="badge badge-amber">مفيش رقم مسجل</span>'}</div>
    <div class="small muted">${money(s.balance)} · متأخر ${s.days} يومًا${s.guardian_phone?' · <span dir="ltr">'+h(s.guardian_phone)+'</span>':''}</div>
    <details><summary>عرض الرسالة</summary><div class="wa-msg">${h(s.message)}</div></details></div>`).join('');
  modal(`رسائل المتأخرات (${a.count})`,`<div class="notice">نسخة تجريبية — الأرقام وهمية، مفيش إرسال حقيقي. كل رسالة جاهزة للمعاينة والنسخ، والإرسال الحقيقي بيتم من واتساب بعد ما تراجعها.</div><div class="wa-list">${items}</div>`,`<button class="btn btn-ghost" data-action="close-modal">إغلاق</button>`);
}
async function copyText(text){
  try{await navigator.clipboard.writeText(text);toast('تم نسخ الرسالة');return;}catch(e){}
  const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();
  try{document.execCommand('copy');toast('تم نسخ الرسالة');}catch(e){toast('تعذر النسخ، انسخ النص يدويًا',true);}
  ta.remove();
}
async function myGradesPage(){
  const d=await api('/api/student/grades');
  const pctBadge=p=>p===null?badge('—','gray'):p>=85?badge(p+'%','green'):p>=70?badge(p+'%','blue'):p>=50?badge(p+'%','amber'):badge(p+'%','red');
  const stat=(label,value,icon,foot='')=>`<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${ico(icon)}</span></div><div class="stat-value">${value}</div>${foot?`<div class="stat-foot">${foot}</div>`:''}</div>`;
  const head=pageHead('درجاتي',[d.student.name,d.student.grade,d.student.code?'كود '+d.student.code:''].filter(Boolean).join(' · '));
  if(!d.grades.length){
    const msg=d.missing?'مفيش ملف طالب مرتبط بالحساب ده حاليًا. راجع إدارة السنتر.':'لسه مفيش درجات متسجلة باسمك. أول ما المدرس يسجل درجاتك هتظهر هنا.';
    return head+panel('لا توجد درجات مسجلة',`<div class="empty">${msg}</div>`);
  }
  const delta=d.delta;
  const deltaText=delta===null?'—':(delta>0?'+':'')+delta+' نقطة';
  const examWord=n=>n===1?'امتحان':n===2?'امتحانين':n<=10?'امتحانات':'امتحان';
  const stats=`<div class="grade-stats">${stat('المتوسط العام',d.overall+'%','trend',`من ${d.total_exams} ${examWord(d.total_exams)}`)}${stat('عدد الامتحانات',String(d.total_exams),'reports',`${d.subjects} مواد`)}${stat('متوسط آخر شهر',d.latest.average+'%','calendar',d.latest.label)}${stat('التطور من الشهر اللي فات',deltaText,delta===null?'dashboard':(delta<0?'alert':'trend'),d.previous?`مقارنة بـ ${d.previous.label}`:'أول شهر مسجل')}</div>`;
  const asc=d.months.slice().reverse();
  const trend=asc.map((m,i)=>{
    const prev=i?asc[i-1].average:null;
    const dl=(m.average!==null&&prev!==null)?Math.round((m.average-prev)*10)/10:null;
    const cls=m.average>=85?'is-good':m.average>=60?'':'is-weak';
    const dlHtml=dl===null?'':`<span class="trend-delta ${dl<0?'down':''}">${dl>0?'▲ +':dl<0?'▼ ':'='}${dl===0?'بدون تغيير':dl+' نقطة'}</span>`;
    return `<div class="trend-row"><span class="trend-month">${h(m.label)}${dlHtml}</span><div class="trend-track"><div class="trend-fill ${cls}" style="width:${Math.max(4,Math.min(100,Number(m.average)||0))}%"></div></div><span class="trend-pct">${m.average}%</span></div>`;
  }).join('');
  const monthBlocks=d.months.map(m=>`<div class="month-block"><div class="month-head"><strong>${h(m.label)}</strong><span class="small muted">${m.count} ${examWord(m.count)} · المتوسط <span class="num">${m.average}%</span></span></div>${m.exams.map(g=>`<div class="grade-line"><div class="grow"><div class="exam-title">${h(g.exam_title)}</div><div class="exam-meta">${h(g.group_name)}</div></div><span class="exam-score">${Number(g.score).toLocaleString('en-US')} / ${Number(g.max_score).toLocaleString('en-US')}</span>${pctBadge(g.percentage)}</div>`).join('')}</div>`).join('');
  const subjects=d.groups.length?`<div class="pill-tabs" style="margin-bottom:12px">${d.groups.map(g=>`<span class="badge badge-blue">${h(g.subject||g.name)}</span>`).join('')}</div>`:'';
  return head+stats+panel('تطور المستوى شهر بشهر',`<div class="trend-list">${trend}</div><p class="small muted" style="margin:12px 0 0">النسبة محسوبة من الدرجة الكاملة لكل امتحان، والشهور مرتبة من الأقدم للأحدث.</p>`)+panel('امتحاناتي',subjects+monthBlocks)+`<p class="small muted">حساب الطالب بيعرض الدرجات بس. الحضور والمستحقات بتظهر لولي الأمر من حسابه.</p>`;
}
async function gradesPage(){
  const groups=await getGroups();
  const head=pageHead('إدخال الدرجات','اختار المجموعة والشهر، اكتب اسم الامتحان ودرجته الكاملة، وسجّل درجة كل طالب.');
  if(!groups.length)return head+panel('لا توجد مجموعات','أنشئ مجموعة أولًا لتسجيل درجات طلابها.');
  if(!state.gradesGroup||!groups.some(g=>g.id===state.gradesGroup))state.gradesGroup=groups[0].id;
  if(!state.gradesMonth)state.gradesMonth=CURRENT_MONTH;
  const data=await api(`/api/grades?group_id=${encodeURIComponent(state.gradesGroup)}&month=${encodeURIComponent(state.gradesMonth)}`);
  const exam=state.gradesExam||'';
  const savedFor=sid=>data.grades.find(x=>x.student_id===sid&&x.exam_title===exam);
  const rows=data.students.map(s=>{const ex=savedFor(s.student_id);return `<div class="grade-line"><div class="grow"><div class="exam-title">${h(s.name)}</div><div class="exam-meta">${h(s.code)}${ex?` · مسجّل ${Number(ex.score).toLocaleString('en-US')} من ${Number(ex.max_score).toLocaleString('en-US')}`:''}</div></div><div class="field"><input class="grade-score" data-student="${s.student_id}" type="number" min="0" step="0.5" inputmode="decimal" placeholder="—" value="${ex?ex.score:''}" aria-label="درجة ${h(s.name)}"></div></div>`;}).join('');
  const chips=data.exams.length?`<div class="toolbar" style="margin-bottom:12px"><span class="small muted">امتحانات محفوظة:</span>${data.exams.map(t=>{const mx=data.grades.filter(x=>x.exam_title===t).reduce((a,x)=>Math.max(a,Number(x.max_score)),0);return `<button type="button" class="btn btn-secondary btn-sm" data-grade-exam="${h(t)}" data-grade-max="${mx}">${h(t)}</button>`;}).join('')}${exam?`<button type="button" class="btn btn-ghost btn-sm" data-grade-exam="" data-grade-max="">إلغاء التحديد</button>`:''}</div>`:'';
  const picker=`<div class="form-grid" style="margin-bottom:16px"><div class="field"><label>المجموعة</label><select id="grade-group">${groups.map(g=>`<option value="${g.id}" ${g.id===state.gradesGroup?'selected':''}>${h(g.name)} — ${h(g.days_label||g.weekday||'')}</option>`).join('')}</select></div><div class="field"><label>الشهر</label><input id="grade-month" type="month" value="${h(state.gradesMonth)}"></div></div>`;
  const form=`<form id="grade-form"><div class="form-grid"><div class="field"><label>اسم الامتحان *</label><input name="exam_title" required placeholder="مثال: امتحان الشهر" value="${h(exam)}"></div><div class="field"><label>الدرجة الكاملة *</label><input name="max_score" type="number" min="1" step="1" required value="${state.gradesMax||30}"></div></div><div class="divider"></div>${rows||'<div class="empty">لا يوجد طلاب نشطون في هذه المجموعة.</div>'}<div class="form-actions"><button class="btn btn-primary"${data.students.length?'':' disabled'}>حفظ الدرجات</button><span class="small muted">${data.students.length} طالب · ${h(data.group.name)} · ${h(data.month_label)}</span></div><p class="small muted">الخانات الفاضية مش بتتحفظ. لو عايز تمسح درجة اتسجلت، امسحها من قايمة الدرجات المسجلة تحت.</p></form>`;
  const recRows=data.grades.slice().sort((a,b)=>String(a.student_name).localeCompare(String(b.student_name),'ar')||String(a.exam_title).localeCompare(String(b.exam_title),'ar'));
  const recorded=recRows.length?recRows.map(g=>`<div class="grade-line"><div class="grow"><div class="exam-title">${h(g.student_name)}</div><div class="exam-meta">${h(g.student_code)} · ${h(g.exam_title)} · أدخلها ${h(g.entered_by_name||'—')}</div></div><span class="exam-score">${Number(g.score).toLocaleString('en-US')} / ${Number(g.max_score).toLocaleString('en-US')}</span>${badge(g.percentage+'%',g.percentage>=85?'green':g.percentage>=70?'blue':g.percentage>=50?'amber':'red')}<button class="link-btn danger-link" data-del-grade="${g.id}">حذف</button></div>`).join(''):'<div class="empty">لا توجد درجات مسجلة لهذه المجموعة في هذا الشهر.</div>';
  return head+picker+panel('إدخال درجات',chips+form)+panel(`الدرجات المسجلة في ${h(data.month_label)} (${data.grades.length})`,recorded);
}
async function submitGrades(form){
  const d=serializeForm(form);
  const scores=$$('.grade-score').map(el=>({student_id:el.dataset.student,score:el.value===''?null:Number(el.value)}));
  const title=String(d.exam_title||'').trim();
  if(!title)throw new Error('اكتب اسم الامتحان.');
  const max=Number(d.max_score||0);
  if(!(max>0))throw new Error('الدرجة الكاملة لازم تكون أكبر من صفر.');
  if(!scores.filter(s=>s.score!==null).length)throw new Error('اكتب درجة طالب واحد على الأقل.');
  const r=await api('/api/grades',{method:'POST',body:JSON.stringify({group_id:state.gradesGroup,exam_month:state.gradesMonth,exam_title:title,max_score:max,scores})});
  state.gradesExam=title;state.gradesMax=max;
  toast(`تم حفظ ${r.saved} درجة`);await renderPage();
}
async function deleteGrade(id){
  if(!demoConfirm('حذف الدرجة؟'))return;
  await api(`/api/grades/${id}`,{method:'DELETE',body:'{}'});
  toast('تم حذف الدرجة');await renderPage();
}
async function getGroups(){
  try{ state.groups=await api('/api/groups'); if(window.OfflineAtt)OfflineAtt.saveGroups(state.groups); return state.groups; }
  catch(e){ if(isNetErr(e)&&window.OfflineAtt){ const g=await OfflineAtt.cachedGroups(); if(g&&g.length){state.groups=g;return g;} } throw e; }
}
function waCell(x){
  if(!x.guardian_phone) return '<span class="small muted">مفيش رقم</span>';
  const msg=`مرحبًا ${x.guardian_name}، بخصوص الطالب ${x.name} من سنتر ${state.center?.name||''}`;
  const link=waLink(x.guardian_phone,msg);
  if(!link) return `<button class="link-btn" data-action="copy-msg" data-text="${escAttr(msg)}">نسخ رسالة واتساب</button>`;
  return `<a class="link-btn" target="_blank" rel="noopener" href="${escAttr(link)}">واتساب</a>`;
}
async function studentsPage(){
  const [groups,students]=await Promise.all([getGroups(),api('/api/students')]);state.students=students;
  const editing=state.editingStudent;const s=editing||{};state.studentDraft={};
  const selected=(s.groups||[]).map(g=>g.group_id);
  const groupChecks=groups.map(g=>{const en=(s.groups||[]).find(x=>x.group_id===g.id);const checked=selected.includes(g.id);return `<label class="check-row group-check"><input type="checkbox" class="student-group-check" value="${g.id}" ${checked?'checked':''} data-fee="${g.default_fee}" data-cycle="${g.billing_cycle}"><span class="check-body"><strong>${h(g.name)}</strong><span class="small muted">${h(g.subject||'—')} · ${h(g.days_label||g.weekday||'')} · ${money(en?.fee??g.default_fee)}</span></span></label>`;}).join('')||'<p class="muted small">أنشئ مجموعة أولًا لإضافة الطالب إليها.</p>';
  const form=`<form id="student-form"><div class="form-grid"><div class="field"><label>اسم الطالب *</label><input name="name" required minlength="2" value="${h(s.name||'')}"></div><div class="field"><label>رقم هاتف الطالب</label><input name="student_phone" inputmode="tel" value="${h(s.student_phone||'')}"></div><div class="field"><label>اسم ولي الأمر *</label><input name="guardian_name" required value="${h(s.guardian_name||'')}"></div><div class="field"><label>رقم واتساب ولي الأمر</label><input name="guardian_phone" inputmode="tel" value="${h(s.guardian_phone||'')}"></div><div class="field"><label>الصف الدراسي</label><input name="grade" value="${h(s.grade||'')}" placeholder="مثال: ثالثة ثانوي"></div><div class="field"><label>حالة الطالب</label><select name="status"><option value="active" ${s.status!=='paused'&&s.status!=='archived'?'selected':''}>نشط</option><option value="paused" ${s.status==='paused'?'selected':''}>موقوف مؤقتًا</option><option value="archived" ${s.status==='archived'?'selected':''}>مؤرشف</option></select></div><div class="field span-2"><label>ملاحظات</label><textarea name="notes">${h(s.notes||'')}</textarea></div></div><div class="divider"></div><div class="field"><label>المجموعات والاشتراكات</label><div class="check-grid">${groupChecks}</div><p class="small muted">لكل مجموعة اشتراك مستقل. عند اختيار مجموعة جديدة تُستخدم رسوم المجموعة الافتراضية ونظام تحصيلها.</p></div><div id="enrollment-pricing" class="check-grid" style="margin-top:10px"></div><div class="form-actions"><button class="btn btn-primary" type="submit">${editing?'حفظ التعديلات':'حفظ الطالب'}</button>${editing?'<button type="button" class="btn btn-ghost" data-action="cancel-student">إلغاء التعديل</button>':''}</div></form>`;
  const rows=students.map(x=>[`<div class="row-person">${ico('students')}<div><strong>${h(x.name)}</strong><div class="small muted">${h(x.code)}</div></div></div>`,h(x.guardian_name),h(x.guardian_phone),String(x.group_count),x.status==='active'?badge('نشط','green'):x.status==='paused'?badge('موقوف','amber'):badge('مؤرشف'),`<div class="actions"><button class="link-btn" data-view-student="${x.id}">ملف الطالب</button><button class="link-btn" data-edit-student="${x.id}">تعديل</button><button class="link-btn" data-qr-student="${x.id}">QR</button><button class="link-btn" data-parent-student="${x.id}">حساب ولي الأمر</button><button class="link-btn danger-link" data-delete-student="${x.id}">حذف</button>${waCell(x)}</div>`]);
  const listPanel=panel(`الطلاب المسجلون (${students.length})`,`<div class="search-row"><input class="search-input" id="student-search" placeholder="ابحث بالاسم أو الكود أو رقم ولي الأمر"><span class="small muted">${students.length} طالب مسجل</span></div><div id="student-table" class="tbl-students">${table(['الطالب / الكود','ولي الأمر','رقم ولي الأمر','المجموعات','الحالة','إجراءات'],rows)}</div>`);
  return pageHead('إدارة الطلاب','ملف واحد لكل طالب مع اشتراك مستقل في كل مجموعة.')+(editing?foldPanel('تعديل بيانات الطالب',form,true)+listPanel:listPanel+foldPanel('تسجيل طالب جديد',form,false));
}
function drawEnrollmentPricing(){
  const host=$('#enrollment-pricing');if(!host)return;
  const checks=$$('.student-group-check:checked');
  host.innerHTML=checks.map(ch=>{const g=state.groups.find(x=>x.id===ch.value);const old=state.editingStudent?.groups?.find(x=>x.group_id===g.id);const fee=old?.fee??g.default_fee;const discount=old?.discount??0;const cycle=old?.billing_cycle??g.billing_cycle;
    const sf=Number(g.session_fee||0);const blk=old?.block||null;
    const blockLine=blk?`<p class="small muted">الباقة الحالية: ${blk.bought} حصة، فاضل ${blk.remaining}${blk.exhausted?' — خلصت، محتاج تجديد':''}. اكتب عدد جديد لو الطالب جدّد.</p>`:'';
    const pkgField=sf>0?`<div class="field span-2"><label>باقة حصص (اختياري) — سعر الحصة ${money(sf)}</label><input type="number" min="1" step="1" class="en-sessions" data-group="${g.id}" data-rate="${sf}" placeholder="عدد الحصص المدفوعة">${blockLine}<p class="small muted">لو كتبت عدد حصص، الاشتراك بيتحسب عدد الحصص × سعر الحصة، وكل حصة بتحضَر أو بتتغيب بتنقص منه.</p></div>`:`<div class="field span-2"><p class="small muted">المجموعة دي مش متسعّر لها سعر حصة، فباقات الحصص مقفولة عليها. حدّد سعر الحصة من تعديل المجموعة لو عايز تبيع باقات.</p></div>`;
    return `<div class="panel" style="padding:12px;margin:0"><strong>${h(g.name)}</strong><div class="form-grid" style="margin-top:9px"><div class="field"><label>الاشتراك جنيه</label><input type="number" min="0" class="en-fee" data-group="${g.id}" value="${fee}"></div><div class="field"><label>الخصم جنيه</label><input type="number" min="0" class="en-discount" data-group="${g.id}" value="${discount}"></div><div class="field span-2"><label>نظام التحصيل</label><select class="en-cycle" data-group="${g.id}"><option value="monthly" ${cycle==='monthly'?'selected':''}>أول كل شهر</option><option value="8_sessions" ${cycle==='8_sessions'?'selected':''}>بعد كل 8 حصص</option></select></div>${pkgField}</div></div>`;
  }).join('');
}
const isDemoPhone=phone=>/^0100000\d\d$/.test(String(phone||'').replace(/\D/g,''));
function waLink(phone,message){if(isDemoPhone(phone))return '';let p=String(phone||'').replace(/\D/g,'');if(p.startsWith('0'))p='20'+p.slice(1);if(!p.startsWith('20'))p='20'+p;return `https://wa.me/${p}?text=${encodeURIComponent(message)}`;}
async function parentPage(){
  const kids=await api('/api/parent/kids');
  const cards=kids.map(k=>{
    const groupRows=k.groups.map(g=>[h(g.name),h(g.subject||'—'),`${h(g.days_label||g.weekday)} ${timeRange(g.starts_at,g.ends_at)}`]);
    const invRows=k.invoices.map(i=>[h(i.group_name),h(i.period_label),money(i.amount),money(i.paid),money(i.balance),i.status==='paid'?badge('مدفوع','green'):i.status==='partial'?badge('جزئي','amber'):badge('مستحق','red')]);
    const attRows=k.attendance.slice(0,30).map(a=>[fmtDate(a.session_date),h(a.group_name),a.status==='present'?badge('حاضر','green'):a.status==='absent'?badge('غائب','red'):a.status==='late'?badge('متأخر','amber'):badge('بعذر','gray'),h(a.note||'—')]);
    const payRows=k.payments.slice(0,20).map(p=>[h(p.receipt_no),h(p.group_name),h(p.period_label),money(p.amount),fmtTime(p.paid_at),p.voided_at?badge('ملغى','red'):badge('سليم','green')]);
    return `<section class="panel"><div class="panel-head"><div><h2>${h(k.name)} <span class="small muted">${h(k.code)}</span></h2><div class="small muted">${h(k.grade||'')}</div></div>${k.status==='active'?badge('نشط','green'):badge('غير نشط','amber')}</div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px"><div>${panel('المجموعات',table(['المجموعة','المادة','الموعد'],groupRows))}</div><div>${panel('الاشتراكات والمستحقات',table(['المجموعة','الفترة','المطلوب','المدفوع','المتبقي','الحالة'],invRows,'لا توجد اشتراكات مسجلة.','t-parinv'))}</div></div><div class="divider"></div>${panel('الحضور والغياب',table(['التاريخ','المجموعة','الحالة','ملاحظة'],attRows))}${panel('المدفوعات والإيصالات',table(['الإيصال','المجموعة','الفترة','المبلغ','التاريخ','الحالة'],payRows,'لا توجد مدفوعات مسجلة.','t-parpay'))}</section>`;
  }).join('');
  return pageHead('متابعة الأبناء','متابعة المجموعات والحضور والغياب والاشتراكات المسجلة.')+(cards||panel('لا يوجد أبناء مرتبطون بالحساب','تواصل مع إدارة السنتر لربط حساب ولي الأمر بملف الطالب.'))+panel('تغيير كلمة المرور',`<form id="change-password-form" class="form-grid"><div class="field"><label>كلمة المرور الحالية</label><input name="current_password" type="password" required></div><div class="field"><label>كلمة المرور الجديدة (8 حروف على الأقل)</label><input name="new_password" type="password" minlength="8" required></div><div class="field span-2"><button class="btn btn-primary">تحديث كلمة المرور</button></div></form>`);
}

async function studentProfilePage(){
  if(!state.studentId){state.page='students';return studentsPage();}
  const data=await api(`/api/students/${state.studentId}`);state.studentProfile=data;
  const s=data.student,sm=data.summary,att=sm.attendance;
  const canEdit=state.user.role==='owner'||state.user.role==='secretary';
  const STAT_ICONS={'المديونية (المتبقي)':'alert','إجمالي المدفوع':'wallet','إجمالي المستحق':'finance','المجموعات':'groups','نسبة الحضور':'attendance'};
  const stat=(label,value,foot='')=>`<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${ico(STAT_ICONS[label]||'dashboard')}</span></div><div class="stat-value">${value}</div>${foot?`<div class="stat-foot">${foot}</div>`:''}</div>`;
  const info=(label,value)=>`<div class="info-line"><span>${label}</span><strong>${value}</strong></div>`;
  const statusBadge=s.status==='active'?badge('نشط','green'):s.status==='paused'?badge('موقوف مؤقتًا','amber'):badge('مؤرشف','gray');
  const head=`<div class="page-head"><div><h1>ملف الطالب: ${h(s.name)}</h1><p>كود ${h(s.code)}${s.grade?` · ${h(s.grade)}`:''} · كل بيانات الطالب في مكان واحد</p></div><div class="head-actions">${statusBadge}<button class="btn btn-ghost" data-page="students">كل الطلاب</button>${canEdit?`<button class="btn btn-primary" data-issue-invoice="${s.id}">إصدار فاتورة</button><button class="btn btn-secondary" data-edit-profile="${s.id}">تعديل البيانات</button>`:''}</div></div>`;
  const profilePanel=panel('بيانات الطالب',`<div class="profile-grid">${info('اسم الطالب',h(s.name))}${info('الكود',h(s.code))}${info('الصف الدراسي',h(s.grade||'—'))}${info('ولي الأمر',h(s.guardian_name||'—'))}${info('واتساب ولي الأمر',s.guardian_phone?(waLink(s.guardian_phone,'')?`<a href="${waLink(s.guardian_phone,'')}" target="_blank" rel="noopener">${h(s.guardian_phone)}</a>`:`<span dir="ltr">${h(s.guardian_phone)}</span>`):'—')}${info('هاتف الطالب',h(s.student_phone||'—'))}${info('تاريخ التسجيل',fmtDate(s.created_at))}${info('آخر تحديث',fmtTime(s.updated_at))}</div>${s.notes?`<p class="small muted" style="margin-top:12px">ملاحظات: ${h(s.notes)}</p>`:''}`);
  const moneyStats=data.financials_visible?stat('المديونية (المتبقي)',`<span class="money">${money(sm.outstanding)}</span>`,sm.unpaid_invoices?`${sm.unpaid_invoices.toLocaleString('en-US')} فاتورة غير مسددة`:'لا توجد متأخرات')+stat('إجمالي المدفوع',money(sm.paid),'الإيصالات غير الملغاة')+stat('إجمالي المستحق',money(sm.billed),'كل الفواتير الصادرة'):'';
  const stats=`<div class="grid stats-grid stats-5">${moneyStats}${stat('المجموعات',sm.groups.toLocaleString('en-US'),`${sm.subjects.toLocaleString('en-US')} مادة`)}${stat('نسبة الحضور',att.rate===null?'—':`${Number(att.rate).toLocaleString('en-US')}%`,`${att.present.toLocaleString('en-US')} حاضر · ${att.absent.toLocaleString('en-US')} غائب`)}</div>`;
  const groupRows=data.groups.map(g=>[`<strong>${h(g.group_name)}</strong><div class="small muted">${h(g.subject||'—')}</div>`,h(g.teacher_name||'غير محدد'),h(g.days_label),timeRange(g.starts_at,g.ends_at),h(g.room||'—'),money(g.net_fee),g.block?`فاضل ${g.block.remaining} من ${g.block.bought}`:(g.billing_cycle==='monthly'?'شهري':'كل 8 حصص'),g.status!=='active'?badge('منتهي','gray'):(g.block&&g.block.exhausted?badge('خارج الاشتراك','red'):badge('مشترك','green'))]);
  const groupsPanel=panel(`المواد والمجموعات (${data.groups.length})`,`${data.subjects.length?`<div class="pill-tabs" style="margin-bottom:12px">${data.subjects.map(x=>`<span class="badge badge-blue">${h(x)}</span>`).join('')}</div>`:''}${table(['المجموعة / المادة','المعلم','الأيام','الموعد','القاعة','الاشتراك بعد الخصم','الحصص','الحالة'],groupRows,'الطالب غير مشترك في أي مجموعة حاليًا.','t-grp')}`);
  const invoiceRows=data.invoices.map(i=>[h(i.group_name),h(i.period_label),fmtDate(i.due_date),money(i.amount),money(i.paid),`<span class="money">${money(i.balance)}</span>`,invBadge(i),invActions(i)]);
  const paymentRows=data.payments.map(p=>[h(p.receipt_no),h(p.group_name),h(p.period_label),money(p.amount),h(PAY_METHOD[p.method]||p.method),fmtTime(p.paid_at),p.voided_at?badge('ملغى','red'):badge('سليم','green')]);
  const attRows=data.attendance.map(a=>[fmtDate(a.session_date),h(a.group_name),a.status==='present'?badge('حاضر','green'):a.status==='absent'?badge('غائب','red'):a.status==='late'?badge('متأخر','amber'):badge('بعذر','gray'),h(a.note||'—')]);
  const financePanels=data.financials_visible?panel('المديونية والفواتير',`<div class="notice">إجمالي المستحق ${money(sm.billed)} · المدفوع ${money(sm.paid)} · <strong>المتبقي ${money(sm.outstanding)}</strong></div>${table(['المجموعة','الفترة','الاستحقاق','المطلوب','المدفوع','المتبقي','الحالة','إجراءات'],invoiceRows,'لا توجد فواتير صادرة للطالب بعد.','t-pinv')}`)+panel(`المدفوعات والإيصالات (${data.payments.length})`,table(['الإيصال','المجموعة','الفترة','المبلغ','الطريقة','التاريخ','الحالة'],paymentRows,'لا توجد مدفوعات مسجلة.','t-pay')):`<div class="notice">حساب المعلم لا يعرض بيانات التحصيل والمديونية.</div>`;
  const attSummary=`<div class="profile-grid" style="margin-bottom:12px">${info('إجمالي الحصص المسجلة',att.total.toLocaleString('en-US'))}${info('حاضر',att.present.toLocaleString('en-US'))}${info('غائب',att.absent.toLocaleString('en-US'))}${info('متأخر',att.late.toLocaleString('en-US'))}${info('غياب بعذر',att.excused.toLocaleString('en-US'))}</div>`;
  return head+stats+profilePanel+groupsPanel+financePanels+panel('الحضور والغياب',attSummary+table(['التاريخ','المجموعة','الحالة','ملاحظة'],attRows,'لا توجد سجلات حضور لهذا الطالب.'));
}

async function groupsPage(){
  const groups=await getGroups();let teachers=[];if(state.user.role!=='teacher'){try{teachers=await api('/api/teachers');}catch{}}
  const canManage=state.user.role!=='teacher';
  const editing=state.editingGroup||{};
  const selectedDays=editing.weekdays||(editing.id?[]:['السبت']);
  const dayChips=WEEKDAYS.map(d=>`<label class="day-chip"><input type="checkbox" class="group-day-check" value="${d}" ${selectedDays.includes(d)?'checked':''}><span>${d}</span></label>`).join('');
  const form=canManage?`<form id="group-form"><div class="form-grid">
    <div class="field"><label>اسم المجموعة *</label><input name="name" required placeholder="مستر حسام – فيزياء – 3ث" value="${h(editing.name||'')}"></div>
    <div class="field"><label>المادة</label><input name="subject" placeholder="فيزياء" value="${h(editing.subject||'')}"></div>
    <div class="field"><label>الصف الدراسي</label><input name="grade" placeholder="ثالثة ثانوي" value="${h(editing.grade||'')}"></div>
    <div class="field"><label>المعلم</label><select name="teacher_id"><option value="">غير محدد</option>${teachers.map(t=>`<option value="${t.id}" ${editing.teacher_id===t.id?'selected':''}>${h(t.name)}${t.subject?` — ${h(t.subject)}`:''}</option>`).join('')}</select></div>
    <div class="field span-2"><label>أيام المجموعة *</label><div class="day-grid">${dayChips}</div><p class="small muted">اختر يومًا واحدًا أو أكثر (مثلًا الأحد والأربع). نفس الموعد والقاعة يُطبّقان على كل الأيام المختارة.</p></div>
    <div class="field"><label>من</label><input name="starts_at" type="time" value="${h(editing.starts_at||'16:00')}" required>${timeHint(editing.starts_at||'16:00')}</div>
    <div class="field"><label>إلى</label><input name="ends_at" type="time" value="${h(editing.ends_at||'17:00')}" required>${timeHint(editing.ends_at||'17:00')}</div>
    <div class="field"><label>القاعة</label><input name="room" placeholder="قاعة 1" value="${h(editing.room||'')}"></div>
    <div class="field"><label>الاشتراك الافتراضي (جنيه)</label><input name="default_fee" type="number" min="0" value="${editing.default_fee??300}"></div>
    <div class="field"><label>سعر الحصة (جنيه)</label><input name="session_fee" type="number" min="0" value="${editing.session_fee??''}" placeholder="اتركه فاضي لو مش بتبيع حصص"><p class="small muted">بدونه باقات الحصص مقفولة على المجموعة دي.</p></div>
    <div class="field"><label>عدد الطلاب (السعة)</label><input name="capacity" type="number" min="0" value="${editing.capacity??0}"><p class="small muted">صفر = بدون حد أقصى. لو العدد كامل بنحذّر بس مش بنمنع.</p></div>
    <div class="field"><label>نسبة السنتر لهذه المجموعة (٪ اختياري)</label><input name="center_percent" type="number" min="0" max="100" step="0.5" placeholder="يورث نسبة المعلم" value="${editing.center_percent??''}"><p class="small muted">لو فاضية، بتاخد نسبة المعلم.</p></div>
    <div class="field"><label>نظام التحصيل الافتراضي</label><select name="billing_cycle"><option value="monthly" ${(editing.billing_cycle||'monthly')==='monthly'?'selected':''}>أول كل شهر</option><option value="8_sessions" ${editing.billing_cycle==='8_sessions'?'selected':''}>بعد كل 8 حصص</option></select></div>
  </div><div class="form-actions"><button class="btn btn-primary">${editing.id?'حفظ تعديل المجموعة':ico('groups')+' إنشاء المجموعة'}</button>${editing.id?'<button type="button" class="btn btn-ghost" data-action="cancel-group">إلغاء</button>':''}</div></form>`:'';
  const dayFilter=state.groupsDayFilter;
  const term=(state.groupsQuery||'').trim().toLowerCase();
  let shown=dayFilter?groups.filter(g=>(g.weekdays||[]).includes(dayFilter)):groups;
  if(term)shown=shown.filter(g=>((g.name||'')+' '+(g.subject||'')+' '+(g.teacher_name||'')+' '+(g.grade||'')).toLowerCase().includes(term));
  const rows=shown.map(g=>[`<div class="row-person">${ico('groups')}<div><strong>${h(g.name)}</strong><div class="small muted">${h(g.subject)} · ${h(g.grade)}</div></div></div>`,h(g.teacher_name||'غير محدد'),`<span class="days-cell">${h(g.days_label||g.weekday)}</span> <span class="small muted">${timeRange(g.starts_at,g.ends_at)}</span>`,h(g.room||'—'),money(g.default_fee),g.billing_cycle==='monthly'?'شهري':'كل 8 حصص',String(g.student_count),canManage?`<button class="link-btn" data-edit-group="${g.id}">تعديل</button><button class="link-btn danger-link" data-archive-group="${g.id}">أرشفة</button>`:'—']);
  const dayFilterRow=`<div class="toolbar" style="margin-bottom:12px"><label class="field" style="max-width:260px"><span>بحث</span><input id="group-search" class="search-input" placeholder="اسم المجموعة أو المادة أو المعلم" value="${h(state.groupsQuery||'')}"></label><label class="field" style="max-width:230px"><span>فلترة باليوم</span><select id="group-day-filter"><option value="">كل الأيام</option>${WEEKDAYS.map(d=>`<option value="${d}" ${dayFilter===d?'selected':''}>${d}</option>`).join('')}</select></label><span class="small muted">${dayFilter?`${shown.length} مجموعة من ${groups.length} تعمل يوم ${h(dayFilter)}`:`${shown.length} من ${groups.length} مجموعة`}</span></div>`;
  const listPanel=panel(`المجموعات النشطة (${groups.length})`,dayFilterRow+'<div class="tbl-groups">'+table(['المجموعة','المعلم','الأيام والموعد','القاعة','الرسوم الافتراضية','التحصيل','عدد الطلاب','إجراءات'],rows)+'</div>');
  const formPanel=canManage?foldPanel(state.editingGroup?'تعديل المجموعة':'إنشاء مجموعة جديدة',form,!!state.editingGroup):'<div class="notice">يمكنك الاطلاع على مجموعاتك وتسجيل الحضور للمجموعات المسندة إليك.</div>';
  return pageHead('إدارة المجموعات','إنشاء المجموعات وربط المعلمين والطلاب والاشتراكات، مع إمكانية اختيار أكثر من يوم للمجموعة.')+(state.editingGroup?formPanel+listPanel:listPanel+formPanel);
}
async function attendancePage(){
  const groups=await getGroups();if(!state.attendanceGroup||!groups.some(g=>g.id===state.attendanceGroup))state.attendanceGroup=groups[0]?.id||'';
  const head=`<div class="form-grid" style="margin-bottom:16px"><div class="field"><label>المجموعة</label><select id="att-group">${groups.map(g=>`<option value="${g.id}" ${g.id===state.attendanceGroup?'selected':''}>${h(g.name)}</option>`).join('')}</select></div><div class="field"><label>تاريخ الحصة</label><input id="att-date" type="date" value="${state.attendanceDate}"><p class="small muted att-date-ar">${h(arDate(state.attendanceDate))}</p></div></div>`;
  if(!groups.length)return pageHead('الحضور والغياب','سجل حضور كل مجموعة بصورة مستقلة.')+panel('لا توجد مجموعات','أنشئ مجموعة أولًا لتسجيل الحضور.');
  let rows,cachedAt='';
  try{ rows=await api(`/api/attendance/${state.attendanceGroup}?session_date=${encodeURIComponent(state.attendanceDate)}`); if(window.OfflineAtt)OfflineAtt.saveAttendance(state.attendanceGroup,state.attendanceDate,rows); }
  catch(e){ if(!isNetErr(e)||!window.OfflineAtt)throw e; const snap=await OfflineAtt.cachedAttendance(state.attendanceGroup,state.attendanceDate); if(!snap)throw e; rows=snap.rows; cachedAt=snap.at; }
  if(window.OfflineAtt)rows=await OfflineAtt.applyLocal(state.attendanceGroup,state.attendanceDate,rows);
  state.attendance=rows;
  const syncBar=window.OfflineAtt?await OfflineAtt.barWithCount(cachedAt):'';
  const body=`${syncBar}${head}<div class="notice">يُسجل الحضور لكل طالب في المجموعة والتاريخ المحددين. حالات الحضور: حاضر، غائب، متأخر، غياب بعذر.</div><div class="inline-form" style="margin-bottom:14px"><div class="field"><label>بحث بكود الطالب أو الاسم (يمكن إدخال الكود من قارئ QR)</label><input id="att-code" placeholder="مثال: S00001"></div><button class="btn btn-secondary" type="button" data-action="mark-code">تسجيل حاضر بالكود</button></div><div class="table-wrap"><div>${rows.map(r=>`<div class="attendance-row" data-student="${r.student_id}"><div class="student-name row-person">${ico('students')}<div><strong>${h(r.name)}</strong><div class="small muted">${h(r.code)}</div>${r.local?'<span class="badge badge-amber">على الجهاز</span>':''}${absChip(r)}${(r.due>0&&isManager())?`<button type="button" class="btn btn-secondary btn-sm att-due" data-pay-invoice="${r.due_invoice}">تحصيل ${money(r.due)}</button>`:''}${r.outside_block?`<span class="badge badge-red">خارج الاشتراك${r.block?` — فاضل ${r.block.remaining} من ${r.block.bought}`:''}</span>`:(r.sub_note?`<span class="badge badge-amber last-session">${h(r.sub_note)}</span>`:'')}</div></div><div><select class="att-status"><option value="">لم يسجل</option><option value="present" ${r.status==='present'?'selected':''}>حاضر</option><option value="absent" ${r.status==='absent'?'selected':''}>غائب</option><option value="late" ${r.status==='late'?'selected':''}>متأخر</option><option value="excused" ${r.status==='excused'?'selected':''}>غياب بعذر</option></select></div><div><input class="att-note" placeholder="ملاحظة اختيارية" value="${h(r.note||'')}"></div></div>`).join('')||'<div class="empty">لا يوجد طلاب نشطون في هذه المجموعة.</div>'}</div></div><div class="form-actions"><button class="btn btn-primary" type="button" data-action="save-attendance">حفظ الحضور</button><span class="small muted">${rows.length} طالب في المجموعة</span></div>`;
  return pageHead('الحضور والغياب','الحضور مستقل لكل مجموعة، ولا تُجمع حصص المواد المختلفة.')+panel('تسجيل حضور الحصة',body);
}
async function financePage(){
  const [invoices,payments]=await Promise.all([api('/api/finance/invoices'),api('/api/finance/payments')]);state.invoices=invoices;
  if(!state.students||!state.students.length){try{state.students=await api('/api/students');}catch(e){state.students=[];}}
  const dues=duesByStudent();
  const duesTotal=dues.reduce((a,r)=>a+r.balance,0);
  const unpaidBtn=`<button type="button" class="btn btn-secondary unpaid-btn${state.unpaidOnly?' is-on':''}" id="unpaid-toggle" aria-pressed="${state.unpaidOnly?'true':'false'}"><span class="unpaid-label">مدفعوش</span><span class="unpaid-count">${dues.length.toLocaleString('en-US')} طالب</span><span class="unpaid-total">${money(duesTotal)}</span></button>`;
  const open=invoices.filter(i=>i.balance>0);const sum=open.reduce((a,i)=>a+i.balance,0);
  const rows=invoices.map(i=>[`<strong>${h(i.student_name)}</strong><div class="small muted">${h(i.student_code)}</div>`,h(i.group_name),h(i.period_label),money(i.amount),money(i.paid),`<span class="money">${money(i.balance)}</span>`,invBadge(i),invActions(i)]);
  const payRows=payments.slice(0,12).map(p=>[h(p.receipt_no),h(p.student_name),h(p.group_name),money(p.amount),h(p.method==='cash'?'نقدي':p.method==='instapay'?'إنستاباي':p.method==='bank_transfer'?'تحويل بنكي':p.method==='card'?'بطاقة':'أخرى'),fmtTime(p.paid_at),p.voided_at?badge('ملغى','red'):badge('سليم','green')]);
  return pageHead('التحصيل والمتأخرات','الفواتير والدفعات منفصلة حسب اشتراك الطالب في كل مجموعة.',`<button class="btn btn-primary" data-issue-invoice="">إصدار فاتورة</button>`)+`<div class="grid stats-grid"> <div class="stat-card"><div class="stat-top"><span>إجمالي الفواتير المفتوحة</span><span class="stat-icon">${ico('alert')}</span></div><div class="stat-value" id="card-open-total">${money(sum)}</div></div><div class="stat-card"><div class="stat-top"><span>عدد الفواتير المستحقة</span><span class="stat-icon">${ico('audit')}</span></div><div class="stat-value" id="card-open-count">${open.length.toLocaleString('en-US')}</div></div><div class="stat-card"><div class="stat-top"><span>إجمالي الإيصالات المعروضة</span><span class="stat-icon">${ico('wallet')}</span></div><div class="stat-value">${payments.length.toLocaleString('en-US')}</div></div><div class="stat-card"><div class="stat-top"><span>طريقة الحساب</span><span class="stat-icon">${ico('calendar')}</span></div><div class="stat-value" style="font-size:16px">لكل مجموعة</div><div class="stat-foot">شهري أو كل 8 حصص</div></div></div>`+panel('الفواتير والمتأخرات',`<div class="search-row"><input class="search-input" id="invoice-search" placeholder="بحث باسم الطالب أو الكود أو المجموعة">${unpaidBtn}</div><div id="unpaid-note" class="small muted unpaid-note">${unpaidNoteHtml()}</div><div id="invoice-table">${invoiceTableHtml()}</div>`)+panel('آخر الإيصالات',table(['رقم الإيصال','الطالب','المجموعة','المبلغ','طريقة الدفع','التاريخ','الحالة'],payRows,'','t-pay'));
}
async function expensesPage(){
  const items=await api('/api/finance/expenses');const total=items.filter(x=>x.expense_date.startsWith(CURRENT_MONTH)).reduce((a,x)=>a+x.amount,0);
  const form=`<form id="expense-form"><div class="form-grid"><div class="field"><label>بند المصروف *</label><input name="title" required placeholder="كهرباء، نظافة، أدوات…"></div><div class="field"><label>التصنيف</label><input name="category" value="عام"></div><div class="field"><label>المبلغ بالجنيه *</label><input name="amount" type="number" min="1" required></div><div class="field"><label>تاريخ المصروف</label><input name="expense_date" type="date" value="${TODAY_ISO}"></div><div class="field"><label>طريقة الدفع</label><select name="method"><option value="cash">نقدي</option><option value="instapay">إنستاباي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="other">أخرى</option></select></div><div class="field"><label>ملاحظات</label><input name="note"></div></div><div class="form-actions"><button class="btn btn-primary">تسجيل المصروف</button></div></form>`;
  const rows=items.map(x=>[h(x.title),h(x.category),money(x.amount),fmtDate(x.expense_date),h(PAY_METHOD[x.method]||x.method),h(x.created_by_name)]);
  return pageHead('مصروفات السنتر','تسجيل المصروفات ومراجعة من قام بإدخالها.')+`<div class="grid stats-grid"><div class="stat-card"><div class="stat-top"><span>إجمالي المصروفات المسجلة هذا الشهر</span><span class="stat-icon">${ico('expenses')}</span></div><div class="stat-value">${money(total)}</div></div></div>`+foldPanel('تسجيل مصروف جديد',form,false)+panel(`سجل المصروفات (${items.length})`,table(['البند','التصنيف','المبلغ','التاريخ','طريقة الدفع','المسجل'],rows,'','t-exp'));
}
async function inventoryPage(){
  const items=await api('/api/inventory');
  const form=`<form id="inventory-form"><div class="inline-form"><div class="field"><label>اسم الصنف</label><input name="name" required placeholder="ورق تصوير"></div><div class="field"><label>الوحدة</label><input name="unit" value="قطعة"></div><div class="field"><label>حد التنبيه</label><input name="min_quantity" type="number" min="0" value="0"></div><button class="btn btn-primary">إضافة صنف</button></div></form>`;
  const rows=items.map(i=>[h(i.name),h(i.unit),`<strong>${Number(i.quantity).toLocaleString('en-US')}</strong>`,Number(i.quantity)<=Number(i.min_quantity)?badge('منخفض','red'):badge('متاح','green'),`<button class="link-btn" data-stock="${i.id}" data-name="${h(i.name)}">تسجيل حركة</button>`]);
  let stocktakePanel='';
  if(state.user.role==='owner'){
    const takes=await api('/api/inventory/stocktakes');state.stocktakes=takes;
    const takeRows=takes.map(t=>[fmtMonth(t.period_month),fmtDate(t.count_date),t.status==='approved'?badge('معتمد','green'):badge('مسودة','amber'),String(t.lines.length),`<button class="link-btn" data-view-stocktake="${t.id}">التفاصيل</button> ${t.status==='draft'?`<button class="btn btn-primary btn-sm" data-approve-stocktake="${t.id}">اعتماد الجرد</button>`:'—'}`]);
    stocktakePanel=panel('الجرد الدوري',`<div class="toolbar" style="margin-bottom:12px">${btn('＋ إنشاء جرد جديد','new-stocktake','primary')}<span class="small muted">اختر شهر الجرد وتاريخ العد الفعلي، ثم اعتمده لتسجيل فروق المخزون.</span></div>${table(['الشهر','تاريخ الجرد','الحالة','عدد الأصناف','الإجراء'],takeRows,'لم يتم إنشاء جرد بعد.')}`);
  }
  return pageHead('المخزون والجرد','متابعة الوارد والمنصرف والرصيد، مع جرد فعلي معتمد من المدير.')+foldPanel('إضافة صنف للمخزون',form,false)+panel(`الأصناف (${items.length})`,table(['الصنف','الوحدة','الرصيد','الحالة','إجراء'],rows,'','t-items'))+stocktakePanel;
}
async function usersPage(){
  if(state.user.role!=='owner')throw new Error('هذه الشاشة متاحة لمدير السنتر فقط.');
  const [users,students]=await Promise.all([api('/api/users'),api('/api/students')]);state.users=users;
  const editing=state.editingUser||{};
  const role=editing.role||'secretary';
  const form=`<form id="user-form">
    <div class="form-grid">
      <div class="field"><label>الاسم الكامل *</label><input name="name" required minlength="2" value="${h(editing.name||'')}" placeholder="مستر حسام"></div>
      <div class="field"><label>اسم المستخدم (إنجليزي) *</label><input name="username" required minlength="3" pattern="[A-Za-z0-9_.@+\\-]+" value="${h(editing.username||'')}" ${editing.id?'readonly':''}></div>
      <div class="field"><label>كلمة المرور ${editing.id?'(اتركها فارغة لعدم التغيير)':'*'} — 8 حروف على الأقل</label><input name="password" type="password" minlength="8" ${editing.id?'':'required'} autocomplete="new-password"></div>
      <div class="field"><label>الدور / الصلاحيات *</label><select name="role" id="user-role"><option value="secretary" ${role==='secretary'?'selected':''}>سكرتارية — طلاب ومجموعات وحضور وتحصيل</option><option value="teacher" ${role==='teacher'?'selected':''}>معلم — مجموعاته وحضورها فقط</option><option value="student" ${role==='student'?'selected':''}>طالب — درجاته فقط</option></select></div>
      <div class="field" id="user-subject-field"><label>المادة التي يدرّسها</label><input name="subject" value="${h(editing.subject||'')}" placeholder="فيزياء"></div>
      <div class="field" id="user-student-field"><label>ملف الطالب المرتبط *</label><select name="student_id">${students.map(s=>`<option value="${s.id}" ${editing.student_id===s.id?'selected':''}>${h(s.name)} — ${h(s.code)}</option>`).join('')||'<option value="">لا يوجد طلاب مسجلون</option>'}</select></div>
      <div class="field"><label>رقم الهاتف</label><input name="phone" inputmode="tel" value="${h(editing.phone||'')}"></div>
    </div>
    <div class="form-actions"><button class="btn btn-primary">${editing.id?'حفظ التعديلات':'إنشاء الحساب'}</button>${editing.id?'<button type="button" class="btn btn-ghost" data-action="cancel-user">إلغاء التعديل</button>':''}</div>
  </form>`;
  const rows=users.map(u=>[`<div class="row-person">${ico('users')}<div><strong>${h(u.name)}</strong><div class="small muted">${h(u.username)}</div></div></div>`,ROLE[u.role]||u.role,h(u.subject||'—'),h(u.phone||'—'),u.active?badge('نشط','green'):badge('معطل','red'),u.id===state.user.id?`<div class="actions"><span class="small muted">حسابك</span><button class="link-btn" data-user-password="${u.id}">تغيير كلمة المرور</button></div>`:u.role==='owner'?'<span class="small muted">حساب المدير</span>':`<div class="actions"><button class="link-btn" data-edit-user="${u.id}">تعديل</button><button class="link-btn" data-user-password="${u.id}">كلمة المرور</button><button class="link-btn ${u.active?'danger-link':''}" data-user-toggle="${u.id}" data-active="${u.active?0:1}">${u.active?'تعطيل':'تفعيل'}</button></div>`]);
  const perms=table(['الدور','ما يستطيع الوصول إليه'],[
    [ROLE.owner,'كل الشاشات: الطلاب والمجموعات والحضور والتحصيل والمصروفات والمخزون والمستخدمون والرسائل وسجل المراقبة والتقارير'],
    [ROLE.secretary,'الطلاب والمجموعات والحضور والتحصيل والمصروفات والمخزون والرسائل — دون إدارة المستخدمين أو سجل المراقبة أو التقارير'],
    [ROLE.teacher,'مجموعاته المسندة إليه وتسجيل حضورها ودرجاته، ومحفظته وكشف حسابه فقط — دون بقية حسابات السنتر'],
    [ROLE.parent,'بوابة ولي الأمر: أبناؤه المرتبطون بحسابه فقط'],
    [ROLE.student,'بوابة الطالب: درجاته وامتحاناته فقط — من غير حضور ولا مستحقات ولا بيانات مالية']
  ]);
  return pageHead('المستخدمون والصلاحيات','إضافة وتعديل المستخدمين وتحديد الدور والصلاحيات في خطوة واحدة.')+foldPanel(editing.id?'تعديل المستخدم':'إضافة مستخدم جديد',form,!!editing.id)+panel('صلاحيات كل دور',perms)+panel(`المستخدمون المسجلون (${users.length})`,table(['الاسم / اسم الدخول','الدور','المادة','الهاتف','الحالة','إجراءات'],rows,'','t-users'));
}
function userPasswordModal(userId){
  const u=(state.users||[]).find(x=>x.id===userId);if(!u)return;
  const self=u.id===state.user.id;
  modal('تغيير كلمة المرور — '+h(u.name),`<form id="user-password-form" autocomplete="off">
    <div class="notice">${self?'اكتب كلمة المرور الحالية الأول، وبعدها الجديدة مرتين.':'مش محتاج تعرف كلمة المرور القديمة. الجديدة بتتحفظ فورًا وصاحب الحساب يدخل بيها من المرة الجاية.'}</div>
    ${self?'<div class="field" style="margin-top:12px"><label for="up-current">كلمة المرور الحالية *</label><input id="up-current" name="current_password" type="password" required autocomplete="current-password"></div>':''}
    <div class="field" style="margin-top:12px"><label for="up-new">كلمة المرور الجديدة * (8 حروف على الأقل)</label><input id="up-new" name="new_password" type="password" minlength="8" required autocomplete="new-password"></div>
    <div class="field" style="margin-top:12px"><label for="up-confirm">تأكيد كلمة المرور الجديدة *</label><input id="up-confirm" name="confirm_password" type="password" minlength="8" required autocomplete="new-password"></div>
    <p class="small muted" style="margin-top:10px">اسم الدخول: <span dir="ltr">${h(u.username)}</span> · ${h(ROLE[u.role]||u.role)}</p>
    <p class="small muted">التغيير بيتسجل في سجل المراقبة باسمك، من غير ما كلمة المرور نفسها تظهر في السجل.</p>
  </form>`,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-user-password" data-user-id="${u.id}">حفظ كلمة المرور</button>`);
}
async function submitUserPassword(userId){
  const form=$('#user-password-form');if(!form)return;
  const d=serializeForm(form);
  const next=String(d.new_password||'');const confirm=String(d.confirm_password||'');
  if(next.length<8){toast('كلمة المرور الجديدة لازم تكون 8 حروف على الأقل.',true);return;}
  if(next!==confirm){toast('كلمة المرور الجديدة وتأكيدها غير متطابقين.',true);return;}
  const payload={new_password:next,confirm_password:confirm};
  if(d.current_password!==undefined)payload.current_password=String(d.current_password||'');
  await api(`/api/users/${userId}/password`,{method:'POST',body:JSON.stringify(payload)});
  closeModal();toast('تم تغيير كلمة المرور');await renderPage();
}
function toggleUserSubject(){
  const field=$('#user-subject-field');if(!field)return;
  const role=$('#user-role')?.value;
  field.style.display=role==='teacher'?'':'none';
  const sf=$('#user-student-field');if(sf)sf.style.display=role==='student'?'':'none';
}
async function reportsPage(){
  const month=state.reportMonth||CURRENT_MONTH;state.reportMonth=month;
  const [data,closingData]=await Promise.all([api(`/api/reports/monthly?month=${month}`),api(`/api/finance/closing?month=${month}`)]);state.reportData=data;state.closingData=closingData;
  const attendance=data.attendance_by_group.map(g=>[h(g.group_name),String(g.present),String(g.absent),String(g.late),String(g.excused),String(g.total)]);
  const due=data.open_invoices.slice(0,100).map(i=>[h(i.student_name),h(i.group_name),h(i.period_label),money(i.balance)]);
  const c=closingData.closing||{};const locked=c.status==='approved';
  const closingForm=`<form id="closing-form"><div class="form-grid">
    <div class="field"><label>رصيد افتتاحي نقدي</label><input name="opening_cash" type="number" min="0" value="${c.opening_cash??0}" ${locked?'disabled':''}></div>
    <div class="field"><label>النقدية الفعلية عند الإغلاق</label><input name="actual_cash" type="number" min="0" value="${c.actual_cash??0}" ${locked?'disabled':''}></div>
    <div class="field"><label>رصيد افتتاحي إنستاباي</label><input name="opening_instapay" type="number" min="0" value="${c.opening_instapay??0}" ${locked?'disabled':''}></div>
    <div class="field"><label>رصيد إنستاباي الفعلي</label><input name="actual_instapay" type="number" min="0" value="${c.actual_instapay??0}" ${locked?'disabled':''}></div>
    <div class="field"><label>رصيد افتتاحي تحويلات/بطاقات</label><input name="opening_other" type="number" min="0" value="${c.opening_other??0}" ${locked?'disabled':''}></div>
    <div class="field"><label>رصيد التحويلات/البطاقات الفعلي</label><input name="actual_other" type="number" min="0" value="${c.actual_other??0}" ${locked?'disabled':''}></div>
    <div class="field span-2"><label>ملاحظات الجرد المالي</label><input name="note" value="${h(c.note||'')}" ${locked?'disabled':''}></div>
  </div><div class="notice" style="margin-top:13px">الرصيد المتوقع = الرصيد الافتتاحي + التحصيل المسجل − المصروفات المسجلة، وفق وسيلة الدفع.</div><div class="form-actions">${locked?badge('تم اعتماد الإغلاق المالي','green'):'<button class="btn btn-primary">حفظ كمسودة</button>'}${c.id&& !locked?`<button type="button" class="btn btn-secondary" data-approve-closing="${c.id}">اعتماد وإغلاق الشهر</button>`:''}</div></form>`;
  const expected=c.id?`<p class="small muted">الأرصدة المتوقعة المحفوظة: نقدي ${money(c.expected_cash)} · إنستاباي ${money(c.expected_instapay)} · تحويلات/بطاقات ${money(c.expected_other)}</p>`:'';
  return pageHead('التقارير','ملخص مالي وتشغيلي شهري قابل للتصدير.')+`<div class="grid stats-grid"><div class="stat-card"><div class="stat-top"><span>التحصيل</span><span class="stat-icon">${ico('wallet')}</span></div><div class="stat-value">${money(data.revenue)}</div></div><div class="stat-card"><div class="stat-top"><span>المصروفات</span><span class="stat-icon">${ico('expenses')}</span></div><div class="stat-value">${money(data.expenses)}</div></div><div class="stat-card"><div class="stat-top"><span>الصافي</span><span class="stat-icon">${ico('trend')}</span></div><div class="stat-value">${money(data.net)}</div></div><div class="stat-card"><div class="stat-top"><span>المتأخرات الحالية</span><span class="stat-icon">${ico('alert')}</span></div><div class="stat-value">${money(data.outstanding)}</div></div></div>`+
    panel(`تقرير شهر ${h(fmtMonth(month))}`,`<div class="toolbar"><label class="field"><span>اختر الشهر</span><input id="report-month" type="month" value="${h(month)}"></label><button class="btn btn-secondary" data-action="load-report">عرض التقرير</button><button class="btn btn-primary" data-action="export-report">تصدير CSV</button></div><p class="small muted">الإيرادات بحسب تاريخ تسجيل الدفعة، والمتأخرات هي الرصيد المفتوح وقت استخراج التقرير.</p>`)+
    panel('إغلاق الخزنة الشهري',closingForm+expected)+
    panel('الحضور حسب المجموعة',table(['المجموعة','حاضر','غائب','متأخر','بعذر','إجمالي السجلات'],attendance,'لا توجد بيانات لعرضها حاليًا.','t-summary'))+panel('الفواتير المفتوحة',table(['الطالب','المجموعة','الفترة','المتبقي'],due));
}
async function auditPage(){
  const logs=await api('/api/audit');
  try{const gs=await getGroups();state.groupLookup=Object.fromEntries(gs.map(g=>[g.id,g.name]));}catch(e){}
  return pageHead('سجل مراقبة النظام','سجل موحّد للعمليات التي نفذها المستخدمون على حساب السنتر. لا توجد وظيفة لحذف السجل من الواجهة.')+panel(`آخر العمليات (${logs.length})`,`<div class="search-row"><input class="search-input" id="audit-search" placeholder="ابحث بالمستخدم أو نوع العملية"></div><div id="audit-list">${auditMarkup(logs)}</div>`);
}
const ENTITY_LABELS=(window.DEMO&&window.DEMO.entityLabels)||{};
const AUDIT_FIELDS={name:'الاسم',code:'الكود',subject:'المادة',grade:'الصف الدراسي',
  guardian_name:'ولي الأمر',guardian_phone:'واتساب ولي الأمر',student_phone:'هاتف الطالب',
  notes:'ملاحظات',status:'الحالة',username:'اسم الدخول',role:'الدور',
  weekdays:'أيام المجموعة',starts_at:'من',ends_at:'إلى',room:'القاعة',
  default_fee:'الرسوم الافتراضية',billing_cycle:'نظام التحصيل',
  fee:'الاشتراك',discount:'الخصم',start_date:'تاريخ البدء',
  title:'البند',category:'التصنيف',amount:'المبلغ',expense_date:'تاريخ المصروف',
  method:'طريقة الدفع',note:'ملاحظة',quantity:'الكمية',
  period_month:'شهر الجرد',count_date:'تاريخ الجرد',session_date:'تاريخ الحصة',
  enrollments:'الاشتراكات',records:'سجلات الحضور'};
function auditParse(raw){if(!raw)return null;try{const v=typeof raw==='string'?JSON.parse(raw):raw;return v&&typeof v==='object'?v:null;}catch(e){return null;}}
function auditValue(key,v){
  if(v===null||v===undefined||v==='')return '—';
  if(key==='status')return {active:'نشط',paused:'موقوف مؤقتًا',archived:'مؤرشف',present:'حاضر',absent:'غائب',late:'متأخر',excused:'غياب بعذر'}[v]||String(v);
  if(key==='role')return ROLE[v]||String(v);
  if(key==='billing_cycle')return v==='monthly'?'شهري':'كل 8 حصص';
  if(key==='method')return PAY_METHOD[v]||String(v);
  if(key==='expense_date'||key==='start_date'||key==='count_date'||key==='session_date')return fmtDate(v);
  if(key==='period_month')return fmtMonth(v);
  if(Array.isArray(v))return v.join('، ');
  if(typeof v==='number')return v.toLocaleString('en-US');
  return String(v);
}
function auditEnrollmentText(en){
  if(!en||typeof en!=='object')return String(en);
  const parts=[(state.groupLookup||{})[en.group_id]||'مجموعة'];
  if(en.fee!==null&&en.fee!==undefined)parts.push('اشتراك '+Number(en.fee).toLocaleString('en-US')+' ج.م');
  if(en.discount)parts.push('خصم '+Number(en.discount).toLocaleString('en-US')+' ج.م');
  if(en.billing_cycle)parts.push(en.billing_cycle==='monthly'?'شهري':'كل 8 حصص');
  return parts.join(' — ');
}
function auditFlat(obj,out){
  Object.keys(obj||{}).forEach(k=>{
    if(!Object.prototype.hasOwnProperty.call(AUDIT_FIELDS,k))return;
    if(/(^id$|_id$)/.test(k))return;
    const v=obj[k];
    if(v&&typeof v==='object'&&!Array.isArray(v)){auditFlat(v,out);return;}
    if(Array.isArray(v)){
      if(!v.length)return;
      out[AUDIT_FIELDS[k]]=typeof v[0]==='object'?v.map(auditEnrollmentText).join(' · '):v.join('، ');
      return;
    }
    out[AUDIT_FIELDS[k]]=auditValue(k,v);
  });
  return out;
}
function auditDetailsHtml(l){
  const before=auditFlat(auditParse(l.before_json)||{},{}),after=auditFlat(auditParse(l.after_json)||{},{});
  const keys=Object.keys(after).concat(Object.keys(before).filter(k=>!(k in after)));
  if(!keys.length)return '';
  const rows=keys.map(k=>{
    if((k in after)&&(k in before)&&after[k]!==before[k])
      return `<div class="audit-diff-row"><span>${h(k)}</span><strong>${h(before[k])} ← ${h(after[k])}</strong></div>`;
    return `<div class="audit-diff-row"><span>${h(k)}</span><strong>${h(k in after?after[k]:before[k])}</strong></div>`;
  }).join('');
  return `<details class="small"><summary>تفاصيل التعديل</summary><div class="audit-diff">${rows}</div></details>`;
}
function auditMarkup(logs){return logs.length?logs.map(l=>`<div class="audit-line"><span class="audit-dot"></span><div><strong>${h(l.actor_name)} — ${h(l.action)}</strong><p>${h(ENTITY_LABELS[l.entity_type]||l.entity_type)} · ${fmtTime(l.created_at)}</p>${auditDetailsHtml(l)}</div></div>`).join(''):'<div class="empty">لا توجد عمليات مسجلة.</div>';}
async function messagesPage(){
  const templates=await api('/api/messages/templates');
  const items=templates.map(t=>`<div class="panel" style="margin:0"><div class="panel-head"><h2>${h(t.title)}</h2>${state.user.role==='owner'?`<button class="link-btn" data-template="${t.id}">تعديل</button>`:''}</div><p class="small muted">المتغيرات: {اسم_الطالب}، {اسم_ولي_الأمر}، {اسم_المجموعة}، {التاريخ}، {المبلغ}، {رقم_الإيصال}</p><textarea class="template-preview" readonly style="width:100%;min-height:90px;border:1px solid var(--line);border-radius:8px;padding:10px;background:var(--surface-2)">${h(t.body)}</textarea></div>`).join('');
  return pageHead('رسائل واتساب','قوالب قابلة للتعديل. في النسخة التجريبية الرسالة بتتعرض وتتنسخ بس — مفيش واتساب بيفتح ومفيش إرسال.')+`<div class="notice">تنبيه: الأرقام في النسخة التجريبية وهمية، فالرسالة بتتعرض وتتنسخ بس ومفيش أي إرسال بيحصل. الإرسال الفعلي بيبقى من واتساب بأرقام حقيقية، والإرسال الآلي محتاج ربط WhatsApp Business Platform وإعداداته الرسمية.</div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">${items||'<div class="empty">لا توجد قوالب.</div>'}</div>`;
}
function serializeForm(form){const obj=Object.fromEntries(new FormData(form).entries());return obj;}
async function submitStudent(form){
  const data=serializeForm(form);const selected=$$('.student-group-check:checked');
  data.groups=selected.map(ch=>{const id=ch.value;const fee=Number($(`.en-fee[data-group="${id}"]`)?.value??ch.dataset.fee);const discount=Number($(`.en-discount[data-group="${id}"]`)?.value??0);const cycle=$(`.en-cycle[data-group="${id}"]`)?.value??ch.dataset.cycle;const rawSessions=$(`.en-sessions[data-group="${id}"]`)?.value;const out={group_id:id,fee,discount,billing_cycle:cycle};if(rawSessions!=null&&String(rawSessions).trim()!=='')out.sessions=Number(rawSessions);return out;});
  data.groups.forEach(g=>{if(!Number.isInteger(g.fee)||!Number.isInteger(g.discount)||g.discount>g.fee||g.fee<0)throw new Error('راجع قيمة الاشتراك والخصم لكل مجموعة.');});
  const edit=state.editingStudent;
  const saved=await api(edit?`/api/students/${edit.id}`:'/api/students',{method:edit?'PUT':'POST',body:JSON.stringify(data)});
  state.editingStudent=null;toast(edit?'تم تحديث بيانات الطالب':'تم تسجيل الطالب بنجاح');await renderPage();
  (saved&&saved.warnings||[]).forEach((w)=>setTimeout(()=>toast(w,true),400));
}
async function submitGroup(form){
  const d=serializeForm(form);
  d.weekdays=$$('.group-day-check:checked').map(x=>x.value);
  if(!d.weekdays.length)throw new Error('اختر يومًا واحدًا على الأقل للمجموعة.');
  d.default_fee=Number(d.default_fee||0);d.center_percent=(d.center_percent===''||d.center_percent===undefined)?null:Number(d.center_percent);d.teacher_id=d.teacher_id||null;d.session_fee=(d.session_fee===''||d.session_fee===undefined||d.session_fee===null)?null:Number(d.session_fee);d.capacity=Number(d.capacity||0);delete d.weekday;
  const edit=state.editingGroup;
  await api(edit?`/api/groups/${edit.id}`:'/api/groups',{method:edit?'PUT':'POST',body:JSON.stringify(d)});
  state.editingGroup=null;toast(edit?'تم تحديث المجموعة':'تم إنشاء المجموعة');await renderPage();
}
async function submitAttendance(){
  const records=$$('.attendance-row').map(row=>({student_id:row.dataset.student,status:$('.att-status',row).value,note:$('.att-note',row).value})).filter(x=>x.status);
  if(!records.length)throw new Error('اختر حالة حضور لطالب واحد على الأقل.');
  let result=null;
  try{ result=await api(`/api/attendance/${state.attendanceGroup}`,{method:'POST',body:JSON.stringify({session_date:state.attendanceDate,records})});toast('تم حفظ الحضور');await renderPage(); }
  catch(e){
    if(!isNetErr(e)||!window.OfflineAtt)throw e;
    const base={};(state.attendance||[]).forEach(r=>{base[r.student_id]=r.status||'';});
    const grp=(state.groups||[]).find(x=>x.id===state.attendanceGroup)||{};
    await OfflineAtt.queueAttendance({gid:state.attendanceGroup,date:state.attendanceDate,groupName:grp.name||'',records:records.map(r=>Object.assign({},r,{base_status:base[r.student_id]||''}))});
    toast('مفيش نت — الحضور محفوظ على الجهاز وهيتزامن لوحده');
    await renderPage();
    return;
  }
  if(result.absence_messages?.length){const links=result.absence_messages.map(x=>`<div class="audit-line"><span class="audit-dot"></span><div><strong>${h(x.student_name)}</strong><p>${x.url?`<a href="${h(x.url)}" target="_blank" rel="noopener">فتح واتساب برسالة الغياب الجاهزة</a>`:'<span class="small" style="color:var(--red)">مفيش إرسال في النسخة التجريبية — رقم ولي الأمر وهمي أو غير مسجل</span>'}</p></div></div>`).join('');modal('رسائل أولياء أمور الطلاب الغائبين',`<div class="notice">تم حفظ الحضور. في النسخة التجريبية مفيش رسائل بتتبعت: الأرقام وهمية، والرسالة بتظهر هنا للمعاينة بس.</div>${links}`,`<button class="btn btn-ghost" data-action="close-modal">إغلاق</button>`); }
}
function markAttendanceCode(){const input=$('#att-code');const code=input.value.trim().toUpperCase();if(!code)return toast('اكتب كود الطالب أولًا',true);const row=state.attendance.find(x=>x.code.toUpperCase()===code);if(!row)return toast('الكود غير موجود في هذه المجموعة',true);const el=$(`[data-student="${row.student_id}"]`);if(el){$('.att-status',el).value='present';el.scrollIntoView({behavior:'smooth',block:'center'});input.value='';toast(`تم تحديد ${row.name} حاضرًا. اضغط حفظ الحضور.`);}}
async function scanQR(){
  if(!('BarcodeDetector' in window)){toast('متصفحك لا يدعم قراءة QR بالكاميرا. استخدم إدخال الكود أو قارئ QR خارجي.',true);return;}
  const modalBody=`<p class="small muted">وجّه الكاميرا إلى QR الخاص بالطالب. سيتم تحديده حاضرًا داخل المجموعة الحالية، ثم اضغط حفظ الحضور.</p><video id="qr-video" autoplay playsinline style="width:100%;border-radius:12px;background:#111;max-height:55vh"></video><p id="qr-status" class="small muted">جارٍ تشغيل الكاميرا…</p>`;
  modal('مسح كود الطالب',modalBody,`<button class="btn btn-ghost" data-action="close-modal">إغلاق</button>`);
  try{
    const video=$('#qr-video');const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});video.srcObject=stream;window._qrStream=stream;
    const detector=new BarcodeDetector({formats:['qr_code']});let active=true;
    window._qrLoop=async()=>{if(!active||!$('.modal-backdrop'))return;try{const codes=await detector.detect(video);if(codes.length){const code=String(codes[0].rawValue).trim().toUpperCase();const row=state.attendance.find(x=>x.code.toUpperCase()===code);if(row){const el=$(`[data-student="${row.student_id}"]`);if(el){$('.att-status',el).value='present';$('#qr-status').textContent=`تم التعرف على ${row.name}. يمكنك مسح طالب آخر.`;}}else{$('#qr-status').textContent=`الكود ${code} غير موجود في المجموعة الحالية.`;}}}catch{}if(active)requestAnimationFrame(window._qrLoop);};window._qrActive=()=>active=false;window._qrLoop();
  }catch(e){toast('تعذر فتح الكاميرا. راجع إذن الكاميرا واتصال HTTPS.',true);closeModal();}
}
async function paymentModal(invoiceId){
  let inv=state.invoices.find(i=>i.id===invoiceId);if(!inv){state.invoices=await api('/api/finance/invoices');inv=state.invoices.find(i=>i.id===invoiceId);}if(!inv)throw new Error('الفاتورة غير موجودة');
  const body=`<div class="notice">${h(inv.student_name)} — ${h(inv.group_name)}<br>الفترة: ${h(inv.period_label)} · المتبقي: <strong>${money(inv.balance)}</strong></div><form id="payment-form"><input type="hidden" name="invoice_id" value="${inv.id}"><div class="form-grid"><div class="field"><label>المبلغ (جنيه) *</label><input name="amount" type="number" min="1" max="${inv.balance}" required value="${inv.balance}"></div><div class="field"><label>طريقة الدفع</label><select name="method"><option value="cash">نقدي</option><option value="instapay">إنستاباي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="other">أخرى</option></select></div><div class="field span-2"><label>ملاحظات</label><input name="note"></div></div></form>`;
  modal('تسجيل دفعة',body,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-payment">تسجيل وإصدار إيصال</button>`);
}
async function submitPayment(){const f=$('#payment-form');const d=serializeForm(f);d.amount=Number(d.amount);const r=await api('/api/finance/payments',{method:'POST',body:JSON.stringify(d)});closeModal();toast(`تم تسجيل الدفعة. رقم الإيصال ${r.receipt_no}`);await renderPage();receiptModal(r);}
function receiptModal(r){const method={cash:'نقدي',instapay:'إنستاباي',bank_transfer:'تحويل بنكي',card:'بطاقة',other:'أخرى'}[r.method]||r.method;const waMsg=`تم تسجيل دفعة بقيمة ${r.amount} جنيه للطالب ${r.student_name}. إيصال رقم ${r.receipt_no}.`;const wa=r.whatsapp_url?`<a class="btn btn-secondary" href="${h(r.whatsapp_url)}" target="_blank" rel="noopener">إرسال تأكيد الدفع عبر واتساب</a>`:`<button class="btn btn-secondary" data-action="copy-msg" data-text="${escAttr(waMsg)}">نسخ تأكيد الدفع</button>`;modal('إيصال استلام',`<div id="receipt-print" class="doc" style="text-align:center;padding:10px">${SET().logo?`<img class="doc-logo" src="${SET().logo}" alt="">`:''}<h2>${h(r.center_name)}</h2><h3>إيصال رقم ${h(r.receipt_no)}</h3><div class="divider"></div><p>الطالب: <strong>${h(r.student_name)}</strong> (${h(r.student_code)})</p><p>المجموعة: ${h(r.group_name)}</p><p>عن: ${h(r.period_label)}</p><p>المبلغ: <strong class="money">${money(r.amount)}</strong></p><p>طريقة الدفع: ${method}</p><p>التاريخ: ${fmtTime(r.paid_at)}</p><p>المستلم: ${h(r.collected_by)}</p><div class="divider"></div><p class="small muted">هذا الإيصال صادر من نظام إدارة السنتر.</p></div>`,`<button class="btn btn-ghost" data-action="close-modal">إغلاق</button>${wa}<button class="btn btn-secondary" data-action="print-doc" data-target="receipt-print">طباعة / حفظ PDF</button>`);} 
function inventoryMoveModal(itemId,name){
  const body=`<p class="muted small">${h(name)}</p><form id="stock-form"><input type="hidden" name="item_id" value="${itemId}"><div class="form-grid"><div class="field"><label>نوع الحركة</label><select name="movement_type"><option value="in">وارد</option><option value="out">منصرف</option><option value="adjustment">تسوية رصيد</option></select></div><div class="field"><label>الكمية / الرصيد الفعلي عند التسوية</label><input name="quantity" type="number" min="0" step="0.01" required></div><div class="field span-2"><label>ملاحظة</label><input name="note"></div></div></form>`;
  modal('تسجيل حركة مخزون',body,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-stock">حفظ الحركة</button>`);
}
function stocktakeDetailsModal(id){
  const take=state.stocktakes.find(x=>x.id===id);if(!take)throw new Error('بيانات الجرد غير موجودة. حدّث الشاشة وحاول مجددًا.');
  const rows=take.lines.map(x=>[h(x.item_name),h(x.unit),Number(x.book_quantity).toLocaleString('en-US'),Number(x.physical_quantity).toLocaleString('en-US'),`${Number(x.variance)>0?'+':''}${Number(x.variance).toLocaleString('en-US')}`]);
  const total=take.lines.reduce((sum,x)=>sum+Number(x.variance),0);
  modal(`تفاصيل جرد ${fmtMonth(take.period_month)}`,`<div class="notice">تاريخ العد: ${fmtDate(take.count_date)} · الحالة: ${take.status==='approved'?'معتمد':'مسودة'}<br>الفروق المجمعة: <strong>${total.toLocaleString('en-US')}</strong></div>${table(['الصنف','الوحدة','رصيد الدفاتر وقت العد','الكمية الفعلية','الفرق'],rows,'','t-items')}${take.note?`<p class="small muted">ملاحظات: ${h(take.note)}</p>`:''}`,`<button class="btn btn-ghost" data-action="close-modal">إغلاق</button>${take.status==='draft'?`<button class="btn btn-primary" data-approve-stocktake="${take.id}">اعتماد الجرد</button>`:''}`);
}
async function showParentInvite(studentId){
  const student=state.students.find(s=>s.id===studentId);if(!student)throw new Error('الطالب غير موجود');
  const bytes=new Uint8Array(12);crypto.getRandomValues(bytes);const generated='Sc!'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const username=String(student.guardian_phone||'').replace(/\D/g,'')||student.code.toLowerCase();
  modal('إنشاء حساب ولي الأمر',`<div class="notice">سيتم ربط الحساب بالطالب ${h(student.name)}. يمكن استخدام نفس حساب ولي الأمر لربط أكثر من ابن.</div><form id="parent-invite-form"><input type="hidden" name="student_id" value="${student.id}"><div class="field"><label>اسم الدخول</label><input name="username" required value="${h(username)}"></div><div class="field" style="margin-top:12px"><label>كلمة المرور المؤقتة (8 حروف على الأقل)</label><input name="password" required minlength="8" value="${generated}"></div><p class="small muted">سلّم بيانات الدخول لولي الأمر عبر قناة آمنة، واطلب منه تغيير كلمة المرور بعد الدخول.</p></form>`,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-parent-invite">إنشاء وربط الحساب</button>`);
}
async function submitParentInvite(){const data=serializeForm($('#parent-invite-form'));const result=await api('/api/parents/invite',{method:'POST',body:JSON.stringify(data)});closeModal();const credentials=result.created||result.password_reset?`<p>كلمة المرور المؤقتة: <strong>${h(data.password)}</strong></p><p class="small muted">اطلب من ولي الأمر تغييرها بعد أول دخول.</p>`:`<div class="notice">الحساب موجود بالفعل. تم ربط الطالب بالحساب دون تغيير كلمة المرور الحالية.</div>`;modal('تم ربط حساب ولي الأمر',`<div class="notice">تم ربط ملف الطالب بحساب ولي الأمر بنجاح.</div><p>اسم المستخدم: <strong>${h(result.username)}</strong></p>${credentials}<p class="small muted">رمز السنتر: ${h(state.center?.center_code||'')}</p>`,`<button class="btn btn-primary" data-action="close-modal">إغلاق</button>`);}

async function showQr(studentId){
  const student=state.students.find(s=>s.id===studentId);if(!student)throw new Error('الطالب غير موجود');
  modal('بطاقة كود الطالب',`<div style="text-align:center"><h3>${h(student.name)}</h3><p class="muted">${h(student.code)}</p><img src="${window.DEMO_QR[student.code]||''}" alt="QR ${h(student.code)}" style="width:220px;height:220px;max-width:100%"><p class="small muted">الكود ظاهر على الشاشة، واكتبه في شاشة الحضور أو امسحه بكاميرا الموبايل.</p></div>`, ` <button class="btn btn-ghost" data-action="close-modal">إغلاق</button>`);
}
async function openStocktake(){
  const items=await api('/api/inventory');
  if(!items.length)throw new Error('أضف أصناف المخزون أولًا قبل إنشاء الجرد.');
  const month=CURRENT_MONTH;
  const rows=items.map(i=>`<div class="form-grid" style="grid-template-columns:1fr 130px;align-items:end;padding:8px 0;border-bottom:1px solid var(--line)"><div><strong>${h(i.name)}</strong><div class="small muted">رصيد الدفاتر: ${Number(i.quantity).toLocaleString('en-US')} ${h(i.unit)}</div></div><div class="field"><label>الكمية الفعلية</label><input class="stocktake-count" data-item="${i.id}" type="number" min="0" step="0.01" value="${i.quantity}" required></div></div>`).join('');
  modal('جرد مخزون جديد',`<form id="stocktake-form"><div class="form-grid"><div class="field"><label>شهر الجرد</label><input name="period_month" type="month" required value="${month}"></div><div class="field"><label>تاريخ الجرد</label><input name="count_date" type="date" required value="${TODAY_ISO}"></div><div class="field span-2"><label>ملاحظات</label><input name="note"></div></div><div class="divider"></div>${rows}</form>`,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-stocktake">حفظ كمسودة</button>`);
}
async function submitStocktake(){
  const f=$('#stocktake-form');const d=serializeForm(f);d.counts=$$('.stocktake-count').map(x=>({item_id:x.dataset.item,physical_quantity:Number(x.value)}));
  await api('/api/inventory/stocktakes',{method:'POST',body:JSON.stringify(d)});closeModal();toast('تم حفظ الجرد كمسودة، راجعه ثم اعتمده.');await renderPage();
}
async function approveStocktake(id){
  if(!demoConfirm('اعتماد الجرد؟ سيتم تسجيل فروق الكميات كحركات تسوية ولا يمكن اعتماد الجرد مرة أخرى.'))return;
  await api(`/api/inventory/stocktakes/${id}/approve`,{method:'POST',body:'{}'});toast('تم اعتماد الجرد وتسجيل الفروق.');await renderPage();
}
async function loadReport(){const month=$('#report-month').value;if(!month)throw new Error('اختر الشهر أولًا.');state.reportMonth=month;await renderPage();}
async function submitClosing(form){const d=serializeForm(form);d.period_month=state.reportMonth||$('#report-month')?.value;for(const k of ['opening_cash','opening_instapay','opening_other','actual_cash','actual_instapay','actual_other'])d[k]=Number(d[k]||0);await api('/api/finance/closing',{method:'POST',body:JSON.stringify(d)});toast('تم حفظ الإغلاق كمسودة.');await renderPage();}
async function approveClosing(id){if(!demoConfirm('اعتماد إغلاق الشهر؟ بعد الاعتماد ستُمنع إضافة أو إلغاء الحركات المالية داخل هذه الفترة.'))return;await api(`/api/finance/closing/${id}/approve`,{method:'POST',body:'{}'});toast('تم اعتماد وإغلاق الشهر ماليًا.');await renderPage();}

function exportReport(){const d=state.reportData;if(!d)throw new Error('اعرض التقرير أولًا.');const rows=[['التقرير الشهري',d.month],['التحصيل',d.revenue],['المصروفات',d.expenses],['الصافي',d.net],['المتأخرات الحالية',d.outstanding],[],['المجموعة','حاضر','غائب','متأخر','بعذر','الإجمالي'],...d.attendance_by_group.map(g=>[g.group_name,g.present,g.absent,g.late,g.excused,g.total])];const csvCell=v=>{let value=String(v??'');if(typeof v==='string'&&/^[\s]*[=+@-]/.test(value))value="'"+value;return '"'+value.replace(/"/g,'""')+'"';};const csv='\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`smart-center-${d.month}.csv`;a.click();URL.revokeObjectURL(url);}

async function submitUser(form){
  const d=serializeForm(form);
  const edit=state.editingUser;
  const body={name:d.name,role:d.role,phone:d.phone||'',subject:d.role==='teacher'?(d.subject||''):''};
  if(d.role==='student')body.student_id=d.student_id||null;
  if(d.password)body.password=d.password;
  if(edit){
    await api(`/api/users/${edit.id}`,{method:'PUT',body:JSON.stringify(body)});
    state.editingUser=null;
    toast(body.password?'تم تحديث بيانات المستخدم وكلمة المرور':'تم تحديث بيانات المستخدم');
  }else{
    await api('/api/users',{method:'POST',body:JSON.stringify({...body,username:d.username,password:d.password})});
    toast('تم إنشاء الحساب');
  }
  await renderPage();
}
async function submitExpense(form){const d=serializeForm(form);d.amount=Number(d.amount);await api('/api/finance/expenses',{method:'POST',body:JSON.stringify(d)});toast('تم تسجيل المصروف');await renderPage();}
async function submitInventory(form){const d=serializeForm(form);d.min_quantity=Number(d.min_quantity||0);await api('/api/inventory',{method:'POST',body:JSON.stringify(d)});toast('تمت إضافة الصنف');await renderPage();}
async function submitStock(){const d=serializeForm($('#stock-form'));d.quantity=Number(d.quantity);await api('/api/inventory/movements',{method:'POST',body:JSON.stringify(d)});closeModal();toast('تم تسجيل حركة المخزون');await renderPage();}
async function editTemplate(id){const templates=await api('/api/messages/templates');const t=templates.find(x=>x.id===id);if(!t)return;modal(`تعديل ${h(t.title)}`,`<form id="template-form"><textarea name="body" style="width:100%;min-height:190px;border:1px solid var(--line);border-radius:9px;padding:12px">${h(t.body)}</textarea></form>`,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="save-template" data-id="${id}">حفظ القالب</button>`);}
async function filterStudentTable(q){const all=state.students.filter(x=>(x.name+x.code+x.guardian_phone).toLowerCase().includes(q.toLowerCase()));const rows=all.map(x=>[`<div class="row-person">${ico('students')}<div><strong>${h(x.name)}</strong><div class="small muted">${h(x.code)}</div></div></div>`,h(x.guardian_name),h(x.guardian_phone),String(x.group_count),x.status==='active'?badge('نشط','green'):x.status==='paused'?badge('موقوف','amber'):badge('مؤرشف','gray'),`<div class="actions"><button class="link-btn" data-view-student="${x.id}">ملف الطالب</button><button class="link-btn" data-edit-student="${x.id}">تعديل</button><button class="link-btn" data-qr-student="${x.id}">QR</button><button class="link-btn" data-parent-student="${x.id}">حساب ولي الأمر</button><button class="link-btn danger-link" data-delete-student="${x.id}">حذف</button>${waCell(x)}</div>`]);$('#student-table').innerHTML=table(['الطالب / الكود','ولي الأمر','رقم ولي الأمر','المجموعات','الحالة','إجراءات'],rows);}
// Everyone who still owes money, one row per student: paid nothing first, then the partial payers.
function duesByStudent(){
  const map={};
  state.invoices.filter(i=>i.balance>0).forEach(i=>{
    const row=map[i.student_id]||(map[i.student_id]={student_id:i.student_id,name:i.student_name||'',code:i.student_code||'',balance:0,paid:0,invoices:0,groups:[]});
    row.balance+=Number(i.balance)||0;
    row.paid+=Number(i.paid)||0;
    row.invoices+=1;
    if(i.group_name&&row.groups.indexOf(i.group_name)<0)row.groups.push(i.group_name);
  });
  const byId={};(state.students||[]).forEach(st=>{byId[st.id]={phone:st.guardian_phone||'',guardian:st.guardian_name||''};});
  return Object.keys(map).map(k=>Object.assign(map[k],byId[k]||{phone:'',guardian:''}))
    .sort((a,b)=>((a.paid>0?1:0)-(b.paid>0?1:0))||(b.balance-a.balance)||String(a.name).localeCompare(String(b.name),'ar'));
}
function guardianCell(r){
  if(!r.phone)return '<span class="small muted">رقم ولي الأمر مش مسجل</span>';
  const digits=String(r.phone).replace(/[^0-9]/g,'');
  const wa='https://wa.me/'+(digits.indexOf('0')===0?'20'+digits.slice(1):digits);
  return `<a class="link-btn" href="tel:${h(r.phone)}" dir="ltr">${h(r.phone)}</a><div class="small muted">${h(r.guardian||'ولي الأمر')}</div><a class="link-btn" href="${h(wa)}" target="_blank" rel="noopener">واتساب</a>`;
}
function unpaidRows(q){
  return duesByStudent().filter(r=>((r.name||'')+(r.code||'')+r.groups.join(' ')+(r.phone||'')).toLowerCase().includes(q));
}
function invoiceTableHtml(){
  const q=String(state.invoiceQuery||'').toLowerCase();
  if(state.unpaidOnly){
    const list=unpaidRows(q);
    if(!list.length)return '<div class="empty">'+(q?'مفيش حد مطابق للبحث في اللي مدفعوش.':'مفيش حد مدفعش حاجة — كله مسدد.')+'</div>';
    const payBtn=(r)=>isManager()?`<button type="button" class="btn btn-primary btn-sm" data-pay-dues="${h(r.student_id)}">دفع</button>`:'';
    const rows=list.map(r=>[
      `<strong>${h(r.name)}</strong><div class="small muted">${h(r.code)}${r.invoices>1?' · '+r.invoices+' فواتير':''}</div>`,
      h(r.groups.join(' · ')||'—'),
      `<div class="due-cell"><span class="money">${money(r.balance)}</span>${payBtn(r)}</div>`,
      r.paid>0?badge('دفع جزء','amber'):badge('مدفعش خالص','red'),
      guardianCell(r),
    ]);
    const cards=list.map(r=>`<div class="unpaid-card">
      <div class="uc-top"><strong>${h(r.name)}</strong>${r.paid>0?badge('دفع جزء','amber'):badge('مدفعش خالص','red')}</div>
      <div class="uc-code small muted">${h(r.code)}${r.invoices>1?' · '+r.invoices+' فواتير':''}</div>
      <div class="uc-group">${h(r.groups.join(' · ')||'—')}</div>
      <div class="uc-due"><span class="money">${money(r.balance)}</span>${payBtn(r)}</div>
      <div class="uc-contact">${guardianCell(r)}</div>
    </div>`).join('');
    return '<div class="unpaid-table-wrap">'+table(['الطالب','المجموعة','المتبقي','الحالة','التواصل مع ولي الأمر'],rows,'','t-inv')+'</div><div class="unpaid-cards">'+cards+'</div>';
  }
  const all=state.invoices.filter(i=>(i.student_name+i.student_code+i.group_name).toLowerCase().includes(q));
  const rows=all.map(i=>[`<strong>${h(i.student_name)}</strong><div class="small muted">${h(i.student_code)}</div>`,h(i.group_name),h(i.period_label),money(i.amount),money(i.paid),`<span class="money">${money(i.balance)}</span>`,invBadge(i),invActions(i)]);
  return table(['الطالب','المجموعة','الفترة','قيمة الفاتورة','المدفوع','المتبقي','الحالة',''],rows,'','t-inv');
}
function unpaidNoteHtml(){
  if(!state.unpaidOnly)return '';
  const list=unpaidRows(String(state.invoiceQuery||'').toLowerCase());
  const total=list.reduce((a,r)=>a+r.balance,0);
  return 'بتشوف اللي مدفعوش بس: <strong>'+list.length.toLocaleString('en-US')+' طالب</strong> عليهم <strong>'+money(total)+'</strong>. اضغط «مدفعوش» تاني ترجع لكل الفواتير.';
}
function renderInvoiceTable(){
  const el=$('#invoice-table');
  if(el)el.innerHTML=invoiceTableHtml();
  const note=$('#unpaid-note');
  if(note)note.innerHTML=unpaidNoteHtml();
}
function updateUnpaidButton(){
  const b=$('#unpaid-toggle');
  if(!b)return;
  const dues=duesByStudent();
  const total=dues.reduce((a,r)=>a+Number(r.balance),0);
  b.querySelector('.unpaid-count').textContent=dues.length.toLocaleString('en-US')+' طالب';
  b.querySelector('.unpaid-total').textContent=money(total);
}
function updateFinanceCards(){
  const open=state.invoices.filter(i=>i.balance>0);
  const sum=open.reduce((a,i)=>a+Number(i.balance),0);
  const total=$('#card-open-total');if(total)total.textContent=money(sum);
  const count=$('#card-open-count');if(count)count.textContent=open.length.toLocaleString('en-US');
}
// Same payment action as everywhere else, opened from the dues list and applied in place.
function duesPayModal(studentId){
  const invs=(state.invoices||[]).filter(i=>i.student_id===studentId&&i.balance>0);
  if(!invs.length){toast('مفيش فاتورة مفتوحة للطالب ده.');return;}
  const first=invs[0];
  const owed=invs.reduce((a,i)=>a+Number(i.balance),0);
  const picker=invs.length>1
    ? `<div class="field span-2"><label>الفاتورة *</label><select name="invoice_id" id="dues-invoice">${invs.map(i=>`<option value="${i.id}" data-balance="${i.balance}">${h(i.group_name)} · ${h(i.period_label)} · متبقي ${money(i.balance)}</option>`).join('')}</select></div>`
    : `<input type="hidden" name="invoice_id" value="${first.id}">`;
  const body=`<div class="notice">${h(first.student_name)}${first.student_code?' — '+h(first.student_code):''}<br>عليه <strong>${money(owed)}</strong>${invs.length>1?' في '+invs.length+' فواتير':''}</div><form id="payment-form">${picker}<div class="form-grid"><div class="field"><label>المبلغ (جنيه) *</label><input name="amount" id="dues-amount" type="number" min="1" max="${first.balance}" required value="${first.balance}"></div><div class="field"><label>طريقة الدفع</label><select name="method"><option value="cash">نقدي</option><option value="instapay">إنستاباي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="other">أخرى</option></select></div><div class="field span-2"><label>ملاحظات</label><input name="note"></div></div></form>`;
  modal('تسجيل دفعة',body,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-dues-payment">تسجيل وإصدار إيصال</button>`);
}
async function refreshFinanceInPlace(){
  const [invoices,payments]=await Promise.all([api('/api/finance/invoices'),api('/api/finance/payments')]);
  state.invoices=invoices;state.payments=payments;
  renderInvoiceTable();updateUnpaidButton();updateFinanceCards();
}
async function submitDuesPayment(){
  const f=$('#payment-form');
  const d=serializeForm(f);d.amount=Number(d.amount);
  let r;
  try{
    r=await api('/api/finance/payments',{method:'POST',body:JSON.stringify(d)});
  }catch(err){
    // someone else may have collected it in the meantime: show the truth, then the error
    await refreshFinanceInPlace();
    throw err;
  }
  closeModal();toast(`تم تسجيل الدفعة. رقم الإيصال ${r.receipt_no}`);
  await refreshFinanceInPlace();
  receiptModal(r);
}
async function filterInvoices(q){state.invoiceQuery=q;renderInvoiceTable();}
async function filterAudit(q){const all=await api('/api/audit?q='+encodeURIComponent(q));$('#audit-list').innerHTML=auditMarkup(all);}
  /* ===== v1.11: teacher wallet screens ===== */
  const WALLET_METHOD = { cash: 'نقدي', instapay: 'إنستاباي', bank_transfer: 'تحويل بنكي', card: 'بطاقة', other: 'أخرى' };
  async function walletPage() {
    const isTeacher = state.user.role === 'teacher';
    const qs = new URLSearchParams();
    if (state.walletTeacher) qs.set('teacher_id', state.walletTeacher);
    if (state.walletMonth) qs.set('month', state.walletMonth);
    const d = await api('/api/wallet' + (qs.toString() ? '?' + qs.toString() : ''));
    if (d.empty)
      return (
        pageHead('محافظ المعلمين', 'نسبة السنتر وصافي مستحقات المعلمين.') +
        panel('لا يوجد معلمون', `<div class="empty">${h(d.message)}</div>`)
      );
    state.walletData = d;
    state.walletTeacher = d.teacher.id;
    state.walletMonth = d.month;
    const s = d.summary;
    const signed = (v) =>
      `<span class="money${Number(v) < 0 ? ' neg' : ''}">${money(v)}</span>`;
    const stat = (label, value, icon, foot = '') =>
      `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${ico(icon)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
    const teacherPicker = isTeacher
      ? ''
      : `<label class="field" style="max-width:300px"><span>المعلم</span><select id="wallet-teacher">${d.teachers.map((t) => `<option value="${t.id}" ${t.id === d.teacher.id ? 'selected' : ''}>${h(t.name)}${t.subject ? ' — ' + h(t.subject) : ''}</option>`).join('')}</select></label>`;
    const monthPicker = `<label class="field" style="max-width:220px"><span>شهر التصفية</span><select id="wallet-month">${d.months.map((m) => `<option value="${m}" ${m === d.month ? 'selected' : ''}>${h(fmtMonth(m))}</option>`).join('')}</select></label>`;
    const actions = [
      d.can_manage ? btn('سحب من المحفظة', 'wallet-withdraw', 'primary') : '',
      btn('تصدير كشف الحساب CSV', 'wallet-export', 'secondary'),
      btn('طباعة الكشف', 'wallet-print', 'secondary'),
    ].join('');
    const groupRows = d.groups.map((g) => [
      `<strong>${h(g.group_name)}</strong><div class="small muted">${h(g.subject)}</div>`,
      h(g.days_label || '—'),
      money(g.gross),
      `<span class="money">${money(g.net)}</span>`,
      money(g.month_gross),
      `<span class="money">${money(g.month_net)}</span>`,
      badge('سنتر ' + g.center_percent + '%', 'gray'),
      badge('معلم ' + g.teacher_percent + '%', 'green'),
    ]);
    const ledgerRows = d.ledger.map((l) => {
      const kind = l.kind === 'accrual' ? badge('استحقاق', 'green') : badge('سحب', 'amber');
      return [
        `${fmtDate(l.date)}<div class="small muted">${h(String(l.date || '').indexOf('T') >= 0 ? t12(l.date) : '')}</div>`,
        kind,
        h(l.group_name || '—'),
        l.kind === 'accrual' ? money(l.gross) : '—',
        l.kind === 'accrual' ? h(String(l.center_percent) + '%') : '—',
        l.kind === 'accrual'
          ? `<span class="money">${money(l.amount)}</span>`
          : `<span class="money neg">−${money(l.amount)}</span>`,
        h(l.note || '—'),
        h(l.created_by || '—'),
        l.kind === 'withdrawal'
          ? `<button class="link-btn" data-wallet-receipt="${l.id}">إيصال ${h(l.receipt_no || '')}</button>`
          : `<span class="small muted">${h(l.receipt_no || '—')}</span>`,
      ];
    });
    const ratePanel = d.can_edit_rate
      ? foldPanel(
          'نسبة السنتر (مدير السنتر فقط)',
          `<form id="wallet-rate-form"><div class="form-grid"><div class="field"><label>نسبة السنتر للمعلم (٪)</label><input name="center_percent" type="number" min="0" max="100" step="0.5" value="${d.teacher.center_percent}"><p class="small muted">المدرس ياخد الباقي ${100 - d.teacher.center_percent}% من كل دفعة.</p></div></div></form><div class="form-actions"><button class="btn btn-primary" type="button" data-action="wallet-save-teacher-rate">حفظ نسبة المعلم</button></div><div class="divider"></div><h3 style="font-size:14px">تخصيص لكل مجموعة (اختياري)</h3><div class="form-grid">${d.groups.map((g) => `<div class="field"><label>${h(g.group_name)}</label><input class="wallet-group-rate" data-group="${g.id}" type="number" min="0" max="100" step="0.5" value="${g.center_percent}"><p class="small muted">الحالي: سنتر ${g.center_percent}% · معلم ${g.teacher_percent}%</p></div>`).join('')}</div><div class="form-actions"><button class="btn btn-primary" type="button" data-action="wallet-save-group-rates">حفظ نسب المجموعات</button></div><p class="small muted">تعديل النسبة يسري على الدفعات الجديدة، والحركات القديمة تفضل محفوظة بنسبتها وقت الاستحقاق.</p>`,
          false,
        )
      : '';
    return (
      pageHead(
        isTeacher ? 'محفظتي' : 'محافظ المعلمين',
        isTeacher
          ? 'صافي مستحقاتك من كل دفعة بعد نسبة السنتر، مع كشف حساب شهري وسجل حركات.'
          : 'نسبة السنتر وصافي مستحقات كل معلم، مع تفصيل لكل مجموعة وتصفية شهرية وسجل حركات.',
        actions,
      ) +
      `<div class="toolbar" style="margin-bottom:14px">${teacherPicker}${monthPicker}</div>` +
      `<div class="grid stats-grid">${stat('رصيد المحفظة', signed(s.balance), 'wallet', 'صافي المستحقات ناقص المسحوب')}${stat('إجمالي المدفوع', money(s.gross), 'finance', 'إجمالي ما دفعه الطلاب')}${stat('صافي مستحقات المعلم', money(s.net), 'trend', 'بعد خصم نسبة السنتر')}${stat('المسحوب', money(s.withdrawn), 'expenses', 'كل السحوبات المسجلة')}</div>` +
      panel(
        `التصفية الشهرية — ${h(fmtMonth(d.month))}`,
        `<div class="grid stats-grid">${stat('رصيد افتتاحي', signed(s.opening), 'calendar', 'قبل بداية الشهر')}${stat('دخل الشهر', money(s.month_income), 'trend', 'صافي استحقاقات الشهر')}${stat('سحوبات الشهر', money(s.month_withdrawn), 'expenses', 'ما تم صرفه خلال الشهر')}${stat('الرصيد المتبقي', signed(s.month_closing), 'wallet', 'افتتاحي + دخل − سحب')}</div>`,
      ) +
      panel(
        `تفصيل المحفظة حسب المجموعة (${d.groups.length})`,
        table(
          ['المجموعة', 'الأيام', 'إجمالي المدفوع', 'صافي المعلم', 'مدفوعات الشهر', 'صافي الشهر', 'نسبة السنتر', 'نسبة المعلم'],
          groupRows,
          'لا توجد مجموعات مسندة لهذا المعلم.',
        ),
      ) +
      panel(
        `سجل حركات المحفظة (${d.ledger.length})`,
        `<div class="notice">كل حركة بتاريخها ونوعها ومبلغها والمجموعة والملاحظة ومين سجلها. مثال: دفعة 500 ج.م بنسبة سنتر 25% تضيف 375 ج.م لرصيد المحفظة.</div>` +
          table(
            ['التاريخ', 'النوع', 'المجموعة', 'إجمالي الدفعة', 'نسبة السنتر', 'الصافي / المبلغ', 'الملاحظة', 'سجّلها', 'الإيصال'],
            ledgerRows,
            'لا توجد حركات على المحفظة بعد.',
          ),
      ) +
      ratePanel
    );
  }
  function walletWithdrawModal() {
    const d = state.walletData;
    if (!d) throw new Error('افتح محفظة المعلم أولًا.');
    modal(
      'سحب من محفظة المعلم',
      `<div class="notice">${h(d.teacher.name)} — الرصيد الحالي: <strong>${money(d.summary.balance)}</strong></div><form id="wallet-withdraw-form"><input type="hidden" name="teacher_id" value="${d.teacher.id}"><div class="form-grid"><div class="field"><label>المبلغ (جنيه) *</label><input name="amount" type="number" min="1" step="0.01" required autofocus></div><div class="field"><label>طريقة الاستلام</label><select name="method"><option value="cash">نقدي</option><option value="instapay">إنستاباي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="other">أخرى</option></select></div><div class="field"><label>تاريخ السحب</label><input name="date" type="date" value="${TODAY_ISO}"></div><div class="field span-2"><label>ملاحظة</label><input name="note" placeholder="سبب السحب أو مرجع التحويل"></div></div></form>`,
      `<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="wallet-submit-withdraw">تسجيل السحب وإصدار إيصال</button>`,
    );
  }
  async function submitWalletWithdrawal(form) {
    const d = serializeForm(form);
    const r = await api('/api/wallet/withdrawals', { method: 'POST', body: JSON.stringify(d) });
    closeModal();
    toast(`تم تسجيل سحب ${money(r.amount)} للمعلم ${r.teacher_name}. إيصال ${r.receipt_no}`);
    await renderPage();
    walletReceiptModal(r);
  }
  function walletReceiptModal(r) {
    modal(
      'إيصال استلام — سحب من المحفظة',
      `<div id="wd-receipt-print" class="doc" style="text-align:center;padding:10px">${SET().logo ? `<img class="doc-logo" src="${SET().logo}" alt="">` : ''}<h2>${h(r.center_name)}</h2><h3>إيصال سحب رقم ${h(r.receipt_no)}</h3><div class="divider"></div><p>المعلم: <strong>${h(r.teacher_name)}</strong></p><p>المبلغ: <strong class="money">${money(r.amount)}</strong></p><p>طريقة الاستلام: ${h(r.method_label || WALLET_METHOD[r.method] || r.method)}</p><p>التاريخ: ${fmtTime(r.paid_at)}</p><p>المسجل: ${h(r.created_by)}</p>${r.note ? `<p>ملاحظة: ${h(r.note)}</p>` : ''}<p>رصيد المحفظة بعد السحب: <strong class="${Number(r.balance_after) < 0 ? 'money neg' : 'money'}">${money(r.balance_after)}</strong></p><div class="divider"></div><p class="small muted">هذا الإيصال صادر من نظام إدارة السنتر.</p></div>`,
      `<button class="btn btn-ghost" data-action="close-modal">إغلاق</button><button class="btn btn-secondary" data-action="print-doc" data-target="wd-receipt-print">طباعة / حفظ PDF</button>`,
    );
  }
  function showWalletReceipt(id) {
    const d = state.walletData;
    const l = d && d.ledger.find((x) => x.id === id);
    if (!l) throw new Error('حركة السحب غير موجودة.');
    walletReceiptModal({
      receipt_no: l.receipt_no,
      teacher_name: d.teacher.name,
      center_name: centerNameNow(),
      amount: l.amount,
      method: l.method,
      method_label: WALLET_METHOD[l.method] || l.method,
      note: l.note,
      paid_at: l.date,
      created_by: l.created_by,
      balance_after: d.summary.balance,
    });
  }
  function walletStatementDoc() {
    const d = state.walletData;
    if (!d) throw new Error('افتح محفظة المعلم أولًا.');
    const s = d.summary;
    const rows = (list, cls) =>
      `<table class="doc-table ${cls || ''}">${list.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
    return `<div id="wallet-print" class="doc" style="padding:6px">${SET().logo ? `<img class="doc-logo" src="${SET().logo}" alt="">` : ''}<h2>${h(centerNameNow())}</h2><h3>كشف حساب معلم — ${h(d.teacher.name)}</h3><p class="small muted">الشهر: ${h(fmtMonth(d.month))} · تاريخ الطباعة: ${fmtDate(TODAY_ISO)}</p><div class="divider"></div>${rows([['رصيد المحفظة الحالي', money(s.balance)], ['إجمالي المدفوع', money(s.gross)], ['صافي مستحقات المعلم', money(s.net)], ['إجمالي المسحوب', money(s.withdrawn)]])}<h3>التصفية الشهرية</h3>${rows([['رصيد افتتاحي', money(s.opening)], ['دخل الشهر', money(s.month_income)], ['سحوبات الشهر', money(s.month_withdrawn)], ['الرصيد المتبقي', money(s.month_closing)]])}<h3>التفصيل حسب المجموعة</h3>${rows([['المجموعة', 'إجمالي المدفوع', 'صافي المعلم', 'مدفوعات الشهر', 'صافي الشهر'], ...d.groups.map((g) => [h(g.group_name), money(g.gross), money(g.net), money(g.month_gross), money(g.month_net)])])}<h3>سجل الحركات</h3>${rows([['التاريخ', 'النوع', 'المجموعة', 'المبلغ', 'الملاحظة'], ...d.ledger.slice(0, 40).map((l) => [fmtDate(l.date), l.kind === 'accrual' ? 'استحقاق' : 'سحب', h(l.group_name || '—'), money(l.amount), h(l.note || '')])])}<p class="small muted">نسبة السنتر ${d.teacher.center_percent}% · نسبة المعلم ${100 - d.teacher.center_percent}%</p></div>`;
  }
  function walletPrintStatement() {
    modal('كشف حساب المعلم', walletStatementDoc(), `<button class="btn btn-ghost" data-action="close-modal">إغلاق</button><button class="btn btn-secondary" data-action="print-doc" data-target="wallet-print">طباعة / حفظ PDF</button>`);
  }
  function walletExportCsv() {
    const d = state.walletData;
    if (!d) throw new Error('افتح محفظة المعلم أولًا.');
    const s = d.summary;
    const rows = [
      ['كشف حساب معلم', d.teacher.name],
      ['الشهر', d.month],
      ['رصيد المحفظة', s.balance],
      ['إجمالي المدفوع', s.gross],
      ['صافي مستحقات المعلم', s.net],
      ['إجمالي المسحوب', s.withdrawn],
      [],
      ['التصفية الشهرية'],
      ['رصيد افتتاحي', s.opening],
      ['دخل الشهر', s.month_income],
      ['سحوبات الشهر', s.month_withdrawn],
      ['الرصيد المتبقي', s.month_closing],
      [],
      ['المجموعة', 'إجمالي المدفوع', 'صافي المعلم', 'مدفوعات الشهر', 'صافي الشهر', 'نسبة السنتر'],
      ...d.groups.map((g) => [g.group_name, g.gross, g.net, g.month_gross, g.month_net, g.center_percent + '%']),
      [],
      ['التاريخ', 'النوع', 'المجموعة', 'إجمالي الدفعة', 'نسبة السنتر', 'المبلغ', 'الملاحظة', 'سجلها', 'الإيصال'],
      ...d.ledger.map((l) => [
        String(l.date || '').slice(0, 10),
        l.kind === 'accrual' ? 'استحقاق' : 'سحب',
        l.group_name || '',
        l.gross ?? '',
        l.kind === 'accrual' ? l.center_percent + '%' : '',
        l.amount,
        l.note || '',
        l.created_by || '',
        l.receipt_no || '',
      ]),
    ];
    const csvCell = (v) => {
      let value = String(v ?? '');
      if (typeof v === 'string' && /^[\s]*[=+@-]/.test(value)) value = "'" + value;
      return '"' + value.replace(/"/g, '""') + '"';
    };
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wallet-${d.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('تم تصدير كشف الحساب');
  }
  async function saveWalletTeacherRate() {
    const d = state.walletData;
    const input = $('#wallet-rate-form input[name=center_percent]');
    await api('/api/wallet/rate', {
      method: 'POST',
      body: JSON.stringify({ teacher_id: d.teacher.id, center_percent: input.value === '' ? null : Number(input.value) }),
    });
    toast('تم حفظ نسبة السنتر للمعلم');
    await renderPage();
  }
  async function saveWalletGroupRates() {
    const inputs = $$('.wallet-group-rate');
    for (const input of inputs) {
      await api('/api/wallet/rate', {
        method: 'POST',
        body: JSON.stringify({ group_id: input.dataset.group, center_percent: input.value === '' ? null : Number(input.value) }),
      });
    }
    toast('تم حفظ نسب المجموعات');
    await renderPage();
  }
  function wireWallet() {
    const app = $('#app');
    app.addEventListener('change', async (e) => {
      if (e.target.id === 'wallet-teacher') {
        state.walletTeacher = e.target.value;
        await renderPage();
      }
      if (e.target.id === 'wallet-month') {
        state.walletMonth = e.target.value;
        await renderPage();
      }
    });
    app.addEventListener('submit', async (e) => {
      if (e.target.id !== 'wallet-withdraw-form') return;
      e.preventDefault();
      try {
        await submitWalletWithdrawal(e.target);
      } catch (err) {
        toast(uiError(err),true);
      }
    });
    app.addEventListener('click', async (e) => {
      try {
        const rc = e.target.closest('[data-wallet-receipt]');
        if (rc) return showWalletReceipt(rc.dataset.walletReceipt);
        const a = e.target.closest('[data-action]');
        const act = a && a.dataset.action;
        if (act === 'wallet-withdraw') return walletWithdrawModal();
        if (act === 'wallet-submit-withdraw') return await submitWalletWithdrawal($('#wallet-withdraw-form'));
        if (act === 'wallet-export') return walletExportCsv();
        if (act === 'wallet-print') return walletPrintStatement();
        if (act === 'wallet-save-teacher-rate') return await saveWalletTeacherRate();
        if (act === 'wallet-save-group-rates') return await saveWalletGroupRates();
      } catch (err) {
        toast(uiError(err),true);
      }
    });
  }
  function wireEvents(){
  wireWallet();
  $('#app').addEventListener('click',async e=>{
    const page=e.target.closest('[data-page]')?.dataset.page;if(page){await navigate(page);return;}
    const action=e.target.closest('[data-action]')?.dataset.action;
    try{
      if(action==='logout')return await logout();
      if(action==='refresh')return await renderPage();
      if(action==='toggle-nav'){state.mobileNav=!state.mobileNav;$('#sidebar')?.classList.toggle('open',state.mobileNav);return;}
      if(action==='cancel-student'){state.editingStudent=null;return await renderPage();}
      if(action==='cancel-group'){state.editingGroup=null;return await renderPage();}
      if(action==='cancel-user'){state.editingUser=null;return await renderPage();}
      if(action==='new-stocktake')return await openStocktake();
      if(action==='submit-stocktake')return await submitStocktake();
      if(action==='submit-parent-invite')return await submitParentInvite();
      if(action==='submit-user-password')return await submitUserPassword(e.target.closest('[data-action]').dataset.userId);
      if(action==='load-report')return await loadReport();
      if(action==='export-report')return exportReport();
      const closing=e.target.closest('[data-approve-closing]');if(closing)return await approveClosing(closing.dataset.approveClosing);
      if(action==='save-attendance')return await submitAttendance();
      if(action==='wa-bulk')return await waBulkModal();
      if(action==='wa-msg')return await waMessageModal(e.target.closest('[data-action]').dataset.waMsg);
      if(action==='copy-msg')return await copyText(e.target.closest('[data-action]').dataset.text||'');
      if(action==='mark-code')return markAttendanceCode();
      if(action==='scan-qr')return await scanQR();
      if(action==='close-modal'){window._qrActive?.();window._qrStream?.getTracks().forEach(t=>t.stop());window._qrStream=null;return closeModal();}
      if(action==='submit-payment')return await submitPayment();
      if(action==='submit-dues-payment')return await submitDuesPayment();
      if(action==='submit-stock')return await submitStock();
      if(action==='save-template'){const id=e.target.dataset.id;const body=$('#template-form textarea').value;await api(`/api/messages/templates/${id}`,{method:'PUT',body:JSON.stringify({body})});closeModal();toast('تم تحديث قالب الرسالة');return await renderPage();}
      if(action==='print-receipt'){toast("في النسخة التجريبية الطباعة متوقفة، الإيصال ظاهر على الشاشة.",true);return;}
      if(action==='print-qr'){toast("في النسخة التجريبية الطباعة متوقفة، كود الطالب ظاهر على الشاشة.",true);return;}
    }catch(err){toast(uiError(err),true);}
  });
  $('#app').addEventListener('submit',async e=>{
    const f=e.target;try{
      if(f.id==='login-form'){e.preventDefault();return await login(f);}
      if(f.id==='student-form'){e.preventDefault();return await submitStudent(f);}
      if(f.id==='group-form'){e.preventDefault();return await submitGroup(f);}
      if(f.id==='user-form'){e.preventDefault();return await submitUser(f);}
      if(f.id==='expense-form'){e.preventDefault();return await submitExpense(f);}
      if(f.id==='inventory-form'){e.preventDefault();return await submitInventory(f);}
      if(f.id==='change-password-form'){e.preventDefault();const d=serializeForm(f);await api('/api/auth/change-password',{method:'POST',body:JSON.stringify(d)});toast('تم تغيير كلمة المرور بنجاح');f.reset();return;}
      if(f.id==='closing-form'){e.preventDefault();return await submitClosing(f);}
      if(f.id==='grade-form'){e.preventDefault();return await submitGrades(f);}
    }catch(err){e.preventDefault();toast(uiError(err),true);}
  });
  $('#app').addEventListener('change',async e=>{
    if(e.target.matches('.student-group-check'))drawEnrollmentPricing();
    if(e.target.id==='att-group'){state.attendanceGroup=e.target.value;await renderPage();}
    if(e.target.id==='att-date'){state.attendanceDate=e.target.value;await renderPage();}
    if(e.target.id==='user-role')toggleUserSubject();
    if(e.target.id==='group-day-filter'){state.groupsDayFilter=e.target.value;await renderPage();}
    if(e.target.id==='group-search'){state.groupsQuery=e.target.value;await renderPage();}
    if(e.target.id==='grade-group'){state.gradesGroup=e.target.value;await renderPage();}
    if(e.target.id==='grade-month'){state.gradesMonth=e.target.value||CURRENT_MONTH;await renderPage();}
    if(e.target.id==='dues-invoice'){
      const opt=e.target.selectedOptions&&e.target.selectedOptions[0];
      const amount=$('#dues-amount');
      if(opt&&amount){amount.max=opt.dataset.balance;amount.value=opt.dataset.balance;}
    }
  });
  $('#app').addEventListener('click',async e=>{
    const unpaid=e.target.closest('#unpaid-toggle');
    if(unpaid){
      state.unpaidOnly=!state.unpaidOnly;
      unpaid.classList.toggle('is-on',state.unpaidOnly);
      unpaid.setAttribute('aria-pressed',state.unpaidOnly?'true':'false');
      // opening the call list reads the invoices again, so it never shows someone who already paid
      if(state.unpaidOnly){try{await refreshFinanceInPlace();}catch(err){renderInvoiceTable();}}
      else renderInvoiceTable();
    }
  });
  $('#app').addEventListener('input',e=>{
    if(e.target.id==='student-search')filterStudentTable(e.target.value);
    if(e.target.id==='invoice-search')filterInvoices(e.target.value);
    if(e.target.id==='audit-search')filterAudit(e.target.value);
  });
  $('#app').addEventListener('click',async e=>{
    try{
      const viewStudent=e.target.closest('[data-view-student]');if(viewStudent){state.studentId=viewStudent.dataset.viewStudent;state.page='student';await renderPage();window.scrollTo(0,0);return;}
      const editProfile=e.target.closest('[data-edit-profile]');if(editProfile){const prof=state.studentProfile;if(!prof)return;state.editingStudent={...prof.student,groups:prof.groups.map(g=>({group_id:g.group_id,fee:g.fee,discount:g.discount,billing_cycle:g.billing_cycle}))};state.page='students';await renderPage();$('#student-form')?.scrollIntoView({behavior:'smooth'});return;}
      const editUser=e.target.closest('[data-edit-user]');if(editUser){state.editingUser=state.users.find(u=>u.id===editUser.dataset.editUser);await renderPage();toggleUserSubject();$('#user-form')?.scrollIntoView({behavior:'smooth'});return;}
      const edit=e.target.closest('[data-edit-student]');if(edit){state.editingStudent=state.students.find(s=>s.id===edit.dataset.editStudent);await renderPage();drawEnrollmentPricing();$('#student-form')?.scrollIntoView({behavior:'smooth'});return;}
      const delStudent=e.target.closest('[data-delete-student]');if(delStudent){if(!demoConfirm('حذف الطالب وكل اشتراكاته وفواتيره؟'))return;await api(`/api/students/${delStudent.dataset.deleteStudent}`,{method:'DELETE',body:'{}'});toast('تم حذف الطالب');return await renderPage();}
      const qr=e.target.closest('[data-qr-student]');if(qr)return await showQr(qr.dataset.qrStudent);
      const parent=e.target.closest('[data-parent-student]');if(parent)return await showParentInvite(parent.dataset.parentStudent);
      const gEx=e.target.closest('[data-grade-exam]');if(gEx){state.gradesExam=gEx.dataset.gradeExam||'';state.gradesMax=gEx.dataset.gradeMax?Number(gEx.dataset.gradeMax):null;await renderPage();return;}
      const delG=e.target.closest('[data-del-grade]');if(delG)return await deleteGrade(delG.dataset.delGrade);
      const pay=e.target.closest('[data-pay-invoice]');if(pay)return await paymentModal(pay.dataset.payInvoice);
      const payDues=e.target.closest('[data-pay-dues]');if(payDues)return duesPayModal(payDues.dataset.payDues);
      const stock=e.target.closest('[data-stock]');if(stock)return inventoryMoveModal(stock.dataset.stock,stock.dataset.name);
      const userPw=e.target.closest('[data-user-password]');if(userPw)return userPasswordModal(userPw.dataset.userPassword);
      const user=e.target.closest('[data-user-toggle]');if(user){const active=user.dataset.active==='1';await api(`/api/users/${user.dataset.userToggle}/status?active=${active}`,{method:'PATCH',body:'{}'});toast(active?'تم تفعيل الحساب':'تم تعطيل الحساب');return await renderPage();}
      const temp=e.target.closest('[data-template]');if(temp)return await editTemplate(temp.dataset.template);
      const ge=e.target.closest('[data-edit-group]');if(ge){state.editingGroup=state.groups.find(g=>g.id===ge.dataset.editGroup);await renderPage();$('#group-form')?.scrollIntoView({behavior:'smooth'});return;}
      const viewTake=e.target.closest('[data-view-stocktake]');if(viewTake)return stocktakeDetailsModal(viewTake.dataset.viewStocktake);
      const st=e.target.closest('[data-approve-stocktake]');if(st)return await approveStocktake(st.dataset.approveStocktake);
      const ga=e.target.closest('[data-archive-group]');if(ga){if(!demoConfirm('أرشفة المجموعة؟ سيتم الاحتفاظ بالحضور والفواتير التاريخية ولن تقبل تسجيلًا جديدًا.'))return;await api(`/api/groups/${ga.dataset.archiveGroup}/status?active=false`,{method:'PATCH',body:'{}'});toast('تمت أرشفة المجموعة');return await renderPage();}
    }catch(err){toast(uiError(err),true);}
  });
}
/* ===== v1.4: branding (owner settings), install icons, invoices, printing ===== */
const MONTHS_AR=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const SET=()=>window.DEMO.getSettings();
const DEFAULT_COLOR='#1763a6';
function centerNameNow(){return SET().center_name||state.center?.name||window.DEMO.centerName();}
function brandMark(style){const l=SET().logo;const st=style?` style="${style}"`:'';return l?`<div class="brand-mark has-logo"${st}><img src="${l}" alt="لوجو السنتر"></div>`:`<div class="brand-mark"${st}>${brandInitials()}</div>`;}
function hexRgb(x){const m=/^#?([0-9a-f]{6})$/i.exec(x||'');if(!m)return [23,99,166];const n=parseInt(m[1],16);return [n>>16&255,n>>8&255,n&255];}
function rgbHex(a){return '#'+a.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');}
function shadeHex(x,f){return rgbHex(hexRgb(x).map(v=>v*f));}
function mixWhite(x,k){return rgbHex(hexRgb(x).map(v=>v+(255-v)*k));}
function setLink(sel,attrs){const el=document.querySelector(sel);if(!el)return;Object.keys(attrs).forEach(k=>el.setAttribute(k,attrs[k]));}
function drawIcon(size,maskable,logoImg,color){
  const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');
  const bg=shadeHex(color,.42);
  if(logoImg){x.fillStyle='#fff';x.fillRect(0,0,size,size);const pad=maskable?size*.14:size*.04;const box=size-pad*2;const r=Math.min(box/logoImg.width,box/logoImg.height);const w=logoImg.width*r,hh=logoImg.height*r;x.drawImage(logoImg,(size-w)/2,(size-hh)/2,w,hh);}
  else{x.fillStyle=bg;x.fillRect(0,0,size,size);x.fillStyle='#fff';x.font='700 '+Math.round(size*(maskable?.3:.4))+'px "IBM Plex Sans Arabic",Arial,sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('SC',size/2,size/2+size*.02);}
  return c.toDataURL('image/png');
}
function buildManifest(name,icons,color){
  const j={name:name+' - إدارة السنتر',short_name:name.length>14?name.slice(0,14):name,description:'نظام إدارة السنتر: الطلاب والمجموعات والحضور والتحصيل',lang:'ar',dir:'rtl',display:'standalone',orientation:'portrait',background_color:'#f3f6fa',theme_color:shadeHex(color,.42),
    icons:[{src:icons.i192,sizes:'192x192',type:'image/png',purpose:'any'},{src:icons.i512,sizes:'512x512',type:'image/png',purpose:'any'},{src:icons.m512,sizes:'512x512',type:'image/png',purpose:'maskable'}]};
  return 'data:application/manifest+json;charset=utf-8,'+encodeURIComponent(JSON.stringify(j));
}
function applyBranding(){
  const s=SET();const color=s.color||DEFAULT_COLOR;const dark=shadeHex(color,.42);
  let st=document.getElementById('theme-style');if(!st){st=document.createElement('style');st.id='theme-style';document.head.appendChild(st);}
  st.textContent=s.color?`:root{--primary:${color};--primary-dark:${dark};--primary-soft:${mixWhite(color,.9)}}.login-visual{background:linear-gradient(145deg,${dark},${color})}.trend-fill{background:linear-gradient(90deg,${color},${mixWhite(color,.3)})}`:'';
  setLink('meta[name=theme-color]',{content:dark});
  const name=centerNameNow();
  setLink('meta[name=apple-mobile-web-app-title]',{content:name});
  setLink('meta[name=application-name]',{content:name});
  const boot=document.querySelector('.boot .brand-mark');if(boot)boot.outerHTML=brandMark();
  const def=window.__DEFAULT_BRAND;
  if(!s.logo&&!s.color&&!s.center_name){setLink('link[rel=manifest]',{href:def.manifest});setLink('link[rel=icon]',{href:def.i192});setLink('link[rel=apple-touch-icon]',{href:def.a180});return;}
  const finish=(img)=>{try{
    const icons={a180:drawIcon(180,false,img,color),i192:drawIcon(192,false,img,color),i512:drawIcon(512,false,img,color),m512:drawIcon(512,true,img,color)};
    setLink('link[rel=icon]',{href:icons.i192});setLink('link[rel=apple-touch-icon]',{href:icons.a180});setLink('link[rel=manifest]',{href:buildManifest(name,icons,color)});
  }catch(e){}};
  if(s.logo){const img=new Image();img.onload=()=>finish(img);img.onerror=()=>finish(null);img.src=s.logo;}else finish(null);
}
function saveSettingsAndRefresh(patch,msg){
  window.DEMO.saveSettings(patch);
  if(patch.center_name&&state.center)state.center.name=patch.center_name;
  applyBranding();toast(msg);return renderPage();
}
async function settingsPage(){
  if(state.user.role!=='owner')return '<div class="panel"><h2>هذه الشاشة للمالك فقط</h2></div>';
  const s=SET();const color=s.color||DEFAULT_COLOR;
  const swatches=['#1763a6','#0f6b4a','#6a3fb5','#b4492b','#a66b08','#c53c4b','#2f4858'].map(c=>`<button type="button" class="swatch${c.toLowerCase()===color.toLowerCase()?' on':''}" data-color="${c}" style="background:${c}" aria-label="لون ${c}"></button>`).join('');
  return pageHead('الإعدادات','تخصيص اسم السنتر واللوجو واللون. التغييرات بتتحفظ في حساب السنتر وتظهر على كل الأجهزة.')+
  panel('اسم السنتر',`<form id="center-name-form" class="settings-row"><div class="field" style="flex:1 1 220px;margin:0"><label for="center-name-input">الاسم</label><input id="center-name-input" name="center_name" maxlength="60" value="${h(centerNameNow())}"></div><button type="button" class="btn btn-primary" data-action="save-center-name">حفظ الاسم</button></form><p class="small muted" style="margin-top:10px">يظهر في الشريط العلوي وشاشة الدخول والفواتير والإيصالات واسم التطبيق على الشاشة الرئيسية.</p>`)+
  panel('لوجو السنتر',`<div class="settings-row"><div class="logo-preview">${brandMark('width:84px;height:84px;border-radius:22px;font-size:28px')}</div><div class="settings-actions"><label class="btn btn-primary" for="logo-input" id="logo-btn">تغيير اللوجو</label><input type="file" id="logo-input" accept="image/*" class="visually-hidden">${s.logo?'<button type="button" class="btn btn-ghost" data-action="remove-logo">إزالة اللوجو</button>':''}</div></div><p class="small muted" style="margin-top:10px">اختر صورة من التليفون. بتتقصّر تلقائيًا وتتحفظ في حساب السنتر، وتظهر في كل الشاشات وفي أيقونة التطبيق.${s.logo?'':' من غير صورة بتفضل علامة SC.'}</p>`)+
  panel('اللون الأساسي',`<div class="swatches">${swatches}<label class="swatch custom" title="لون آخر"><input type="color" id="color-input" value="${h(color)}" aria-label="اختيار لون"><span>+</span></label></div>${s.color?'<button type="button" class="btn btn-ghost btn-sm" style="margin-top:12px" data-action="reset-color">رجوع للون الافتراضي</button>':''}`)+
  panel('تثبيت التطبيق على الشاشة الرئيسية',`<p class="small" style="margin:0;line-height:1.9">على أندرويد (كروم): القائمة ⋮ ثم «إضافة إلى الشاشة الرئيسية». على آيفون (سفاري): زر المشاركة ثم «إضافة إلى الشاشة الرئيسية». الأيقونة والاسم بيتاخدوا من اللوجو واسم السنتر اللي فوق. النظام بيفتح من غير نت، وتسجيل الحضور بيتحفظ على الجهاز وبيتزامن لوحده أول ما النت يرجع.</p>`);
}
function handleLogoFile(file){
  if(!file)return;
  if(!/^image\//.test(file.type)){toast('اختر ملف صورة',true);return;}
  const fr=new FileReader();
  fr.onerror=()=>toast('تعذر قراءة الصورة',true);
  fr.onload=()=>{const img=new Image();
    img.onerror=()=>toast('تعذر فتح الصورة. جرّب صورة تانية',true);
    img.onload=()=>{const S=512;const c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,S,S);
      const r=Math.min(S/img.width,S/img.height);const w=img.width*r,hh=img.height*r;x.drawImage(img,(S-w)/2,(S-hh)/2,w,hh);
      let data=c.toDataURL('image/png');
      // the logo rides inside the settings document, so keep it small: png first,
      // then a smaller jpeg, and a clear answer if it is still too heavy
      if(data.length>260000)data=c.toDataURL('image/jpeg',.85);
      if(data.length>260000){const S2=384;const c2=document.createElement('canvas');c2.width=c2.height=S2;const x2=c2.getContext('2d');x2.fillStyle='#fff';x2.fillRect(0,0,S2,S2);
        const r2=Math.min(S2/img.width,S2/img.height);const w2=img.width*r2,h2=img.height*r2;x2.drawImage(img,(S2-w2)/2,(S2-h2)/2,w2,h2);data=c2.toDataURL('image/jpeg',.82);}
      if(data.length>270000){toast('اللوجو كبير — جرّب صورة أصغر أو أوضح',true);return;}
      try{saveSettingsAndRefresh({logo:data},'تم تغيير اللوجو');}catch(e){toast(uiError(e),true);}};
    img.src=fr.result;};
  fr.readAsDataURL(file);
}

/* ---- invoices ---- */
const KIND_LABEL={subscription:'اشتراك شهري',discount:'خصم',other:'بند آخر',arrears:'متأخرات سابقة'};
function isManager(){return state.user&&(state.user.role==='owner'||state.user.role==='secretary');}
function invBadge(i){return i.status==='paid'?badge('مدفوع','green'):i.status==='partial'?badge('جزئي','amber'):i.status==='carried'?badge('مرحّلة','gray'):badge('غير مدفوع','red');}
function invActions(i){if(!isManager())return '—';return `<div class="row-actions"><button class="btn btn-secondary btn-sm" data-view-invoice="${i.id}">عرض / طباعة</button>${i.balance>0?`<button class="btn btn-primary btn-sm" data-pay-invoice="${i.id}">تسجيل دفع</button>`:''}</div>`;}
function invRowHtml(kind,label,amount){return `<div class="inv-row"><select class="inv-kind" aria-label="نوع البند"><option value="subscription"${kind==='subscription'?' selected':''}>اشتراك شهري</option><option value="discount"${kind==='discount'?' selected':''}>خصم</option><option value="other"${kind==='other'?' selected':''}>بند آخر</option></select><input class="inv-label" placeholder="الوصف" value="${h(label||'')}" aria-label="الوصف"><input class="inv-amt" type="number" min="0" step="any" inputmode="decimal" placeholder="المبلغ" value="${amount===''||amount==null?'':h(amount)}" aria-label="المبلغ"><button type="button" class="link-btn" data-action="inv-del-row">حذف</button></div>`;}
function invTotal(){
  let t=0;$$('#invoice-form .inv-row').forEach(r=>{const a=Number(r.querySelector('.inv-amt').value)||0;t+=r.querySelector('.inv-kind').value==='discount'?-a:a;});
  const ar=$('#inv-carry');if(ar&&ar.checked)t+=Number(ar.dataset.amount||0);
  const el=$('#inv-total');if(el)el.innerHTML=`الإجمالي: <strong class="money">${money(t)}</strong>`;return t;
}
async function invoiceForm(studentId){
  const students=await api('/api/students');state.students=students;
  const opts=students.filter(s=>s.status!=='archived').map(s=>`<option value="${s.id}"${s.id===studentId?' selected':''}>${h(s.name)} (${h(s.code)})</option>`).join('');
  const body=`<form id="invoice-form" onsubmit="return false"><div class="form-grid">
  <div class="field span-2"><label>الطالب *</label><select name="student_id" id="inv-student"><option value="">اختر الطالب</option>${opts}</select></div>
  <div class="field"><label>المجموعة</label><select name="group_id" id="inv-group"><option value="">رسوم عامة</option></select></div>
  <div class="field"><label>الفترة *</label><input name="period_label" id="inv-period" value="${h(MONTHS_AR[new Date().getMonth()]+' '+new Date().getFullYear())}"></div>
  <div class="field"><label>تاريخ الاستحقاق *</label><input name="due_date" id="inv-due" type="date" value="${TODAY_ISO}"></div>
  <div class="field span-2"><label>البنود *</label><div id="inv-items">${invRowHtml('subscription','اشتراك شهري','')}</div><button type="button" class="btn btn-ghost btn-sm" data-action="inv-add-row" style="margin-top:6px;align-self:flex-start">+ إضافة بند</button></div>
  <div class="field span-2"><label>خصم (اختياري)</label><div class="inv-disc-row" id="inv-discount-row"><input class="inv-d-label" id="inv-d-label" placeholder="اسم الخصم، مثال: خصم أخوات" aria-label="اسم الخصم"><input class="inv-d-value" id="inv-d-value" type="number" min="0" step="any" inputmode="decimal" placeholder="القيمة" aria-label="قيمة الخصم"><select class="inv-d-unit" id="inv-d-unit" aria-label="نوع الخصم"><option value="amount">جنيه</option><option value="percent">٪</option></select><button type="button" class="btn btn-secondary btn-sm" data-action="inv-add-discount">إضافة الخصم</button></div><p class="small muted" style="margin:6px 0 0">اكتب الاسم والقيمة، واختار جنيه أو نسبة من إجمالي البنود. الخصم بيظهر كبند لوحده والإجمالي بينزل قبل المتأخرات.</p></div>
  <div class="field span-2"><label class="inv-check"><input type="checkbox" id="inv-carry" data-amount="0" disabled> ترحيل المتأخرات السابقة <span id="inv-arrears" class="muted small">(اختر الطالب)</span></label></div>
  <div class="field span-2"><label>ملاحظات</label><input name="note" id="inv-note"></div></div><div class="notice" id="inv-total" style="margin-top:8px"></div></form>`;
  modal('إصدار فاتورة',body,`<button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-invoice">إصدار الفاتورة</button>`);
  invTotal();if(studentId)await invStudentChanged(studentId);
}
async function invStudentChanged(id){
  const g=$('#inv-group');const ar=$('#inv-carry');const arl=$('#inv-arrears');
  if(!id){g.innerHTML='<option value="">رسوم عامة</option>';ar.checked=false;ar.disabled=true;ar.dataset.amount=0;arl.textContent='(اختر الطالب)';invTotal();return;}
  const data=await api('/api/students/'+id);
  const active=data.groups.filter(x=>x.status==='active');
  g.innerHTML=active.map(x=>`<option value="${x.group_id}" data-fee="${x.net_fee}">${h(x.group_name)}</option>`).join('')+'<option value="">رسوم عامة</option>';
  const first=$('#invoice-form .inv-row');const amt=first.querySelector('.inv-amt');
  if(active.length&&first.querySelector('.inv-kind').value==='subscription'&&!amt.value){amt.value=active[0].net_fee;}
  const out=Number(data.summary.outstanding||0);ar.dataset.amount=out;ar.checked=false;ar.disabled=out<=0;
  arl.textContent=out>0?`(${money(out)} على ${data.summary.unpaid_invoices} فاتورة)`:'(لا توجد متأخرات)';
  invTotal();
}
async function submitInvoice(){
  const items=[];
  $$('#invoice-form .inv-row').forEach(r=>{const label=r.querySelector('.inv-label').value.trim();const raw=r.querySelector('.inv-amt').value;if(!label&&!raw)return;items.push({kind:r.querySelector('.inv-kind').value,label,amount:Number(raw)});});
  const student_id=$('#inv-student').value;
  if(!student_id)throw new Error('اختر الطالب أولًا.');
  if(!items.length)throw new Error('أضف بندًا واحدًا على الأقل.');
  for(const it of items){if(!it.label)throw new Error('اكتب وصفًا لكل بند.');if(!(it.amount>0))throw new Error('مبلغ كل بند لازم يكون أكبر من صفر.');}
  const d={student_id,group_id:$('#inv-group').value||null,period_label:$('#inv-period').value.trim(),due_date:$('#inv-due').value,note:$('#inv-note').value.trim(),items,carry_arrears:$('#inv-carry').checked};
  if(!d.period_label)throw new Error('اكتب الفترة.');
  if(!d.due_date)throw new Error('اختر تاريخ الاستحقاق.');
  const r=await api('/api/finance/invoices',{method:'POST',body:JSON.stringify(d)});
  closeModal();toast(`تم إصدار الفاتورة ${r.number}`);await renderPage();await invoiceModal(r.id);
}
async function invoiceModal(id){
  const d=await api('/api/finance/invoices/'+id);const i=d.invoice;
  const itemRows=d.items.map(it=>`<tr><td>${h(it.label)}${KIND_LABEL[it.kind]&&KIND_LABEL[it.kind]!==it.label?`<div class="small muted">${h(KIND_LABEL[it.kind])}</div>`:''}</td><td class="num-cell"><span class="num">${it.amount<0?'−':''}${money(Math.abs(it.amount))}</span></td></tr>`).join('');
  const payRows=d.payments.filter(p=>!p.voided_at).map(p=>`<tr><td>${h(p.receipt_no)} · ${h(PAY_METHOD[p.method]||p.method)}<div class="small muted">${fmtDate(p.paid_at)}</div></td><td class="num-cell"><span class="num">${money(p.amount)}</span></td></tr>`).join('');
  const st=i.status==='paid'?'مدفوعة':i.status==='partial'?'مدفوعة جزئيًا':i.status==='carried'?'مرحّلة إلى '+h(d.carried_number||'فاتورة أحدث'):'غير مدفوعة';
  const logo=SET().logo?`<img class="doc-logo" src="${SET().logo}" alt="">`:'';
  modal('فاتورة',`<div id="invoice-print" class="doc" style="text-align:center;padding:10px">${logo}<h2>${h(d.center_name)}</h2><h3>فاتورة رقم ${h(d.number)}</h3><div class="divider"></div>
  <p>الطالب: <strong>${h(i.student_name)}</strong> (${h(i.student_code)})</p><p>المجموعة: ${h(i.group_name)}</p><p>الفترة: ${h(i.period_label)} · الاستحقاق: ${fmtDate(i.due_date)}</p>
  <table class="doc-table"><thead><tr><th>البند</th><th class="num-cell">المبلغ</th></tr></thead><tbody>${itemRows}<tr class="tot"><td>إجمالي الفاتورة</td><td class="num-cell"><span class="num">${money(d.total)}</span></td></tr></tbody></table>
  ${payRows?`<table class="doc-table"><thead><tr><th>الدفعات</th><th class="num-cell">المبلغ</th></tr></thead><tbody>${payRows}</tbody></table>`:''}
  <p>المدفوع: <strong>${money(i.paid)}</strong> · المتبقي: <strong class="money">${money(i.balance)}</strong></p><p>الحالة: <strong>${st}</strong></p>${d.note?`<p>ملاحظات: ${h(d.note)}</p>`:''}<p>صدرت بواسطة: ${h(d.issued_by)} · ${fmtDate(d.created_at)}</p>
  <div class="divider"></div><p class="small muted">هذه الفاتورة صادرة من نظام إدارة السنتر.</p></div>`,
  `<button class="btn btn-ghost" data-action="close-modal">إغلاق</button>${i.balance>0?`<button class="btn btn-primary" data-pay-invoice="${i.id}">تسجيل دفع</button>`:''}<button class="btn btn-secondary" data-action="print-doc" data-target="invoice-print">طباعة / حفظ PDF</button>`);
}
function printDoc(id){
  const el=document.getElementById(id);if(!el)return;
  document.getElementById('print-sheet')?.remove();
  const ps=document.createElement('div');ps.id='print-sheet';ps.setAttribute('dir','rtl');ps.innerHTML=el.innerHTML;document.body.appendChild(ps);document.body.classList.add('printing');
  const done=()=>{document.body.classList.remove('printing');ps.remove();window.removeEventListener('afterprint',done);};
  window.addEventListener('afterprint',done);
  try{window.print();}catch(e){done();toast('تعذر فتح الطباعة في هذا المتصفح',true);}
}

(function(){
  const root=document.getElementById('app');
  root.addEventListener('click',async e=>{
    try{
      const a=e.target.closest('[data-action]');const act=a&&a.dataset.action;
      if(act==='save-center-name'){const v=$('#center-name-input').value.trim();if(!v)throw new Error('اكتب اسم السنتر.');return await saveSettingsAndRefresh({center_name:v},'تم حفظ اسم السنتر');}
      if(act==='remove-logo')return await saveSettingsAndRefresh({logo:''},'تم إزالة اللوجو');
      if(act==='reset-color')return await saveSettingsAndRefresh({color:''},'رجع اللون الافتراضي');
      if(act==='inv-add-row'){$('#inv-items').insertAdjacentHTML('beforeend',invRowHtml('other','',''));return;}
      if(act==='inv-add-discount'){
        const label=$('#inv-d-label').value.trim()||'خصم';
        const raw=Number($('#inv-d-value').value||0);
        const unit=$('#inv-d-unit').value;
        if(!(raw>0)){toast('اكتب قيمة الخصم',true);return;}
        let amount=raw;
        if(unit==='percent'){
          let base=0;$$('#invoice-form .inv-row').forEach(r=>{const a=Number(r.querySelector('.inv-amt').value)||0;base+=r.querySelector('.inv-kind').value==='discount'?-a:a;});
          amount=Math.round(base*raw)/100;
          if(!(amount>0)){toast('إجمالي البنود صفر، مفيش حاجة تتخصم منها',true);return;}
          if(!$('#inv-d-label').value.trim())toast('الخصم ' + raw + '% = ' + amount + ' ج.م');
        }
        $('#inv-items').insertAdjacentHTML('beforeend',invRowHtml('discount',label,amount));
        $('#inv-d-label').value='';$('#inv-d-value').value='';
        invTotal();
        return;
      }
      if(act==='inv-del-row'){const rows=$$('#invoice-form .inv-row');if(rows.length>1)a.closest('.inv-row').remove();invTotal();return;}
      if(act==='submit-invoice')return await submitInvoice();
      if(act==='print-doc')return printDoc(a.dataset.target);
      const sw=e.target.closest('[data-color]');if(sw)return await saveSettingsAndRefresh({color:sw.dataset.color},'تم تغيير اللون');
      const issue=e.target.closest('[data-issue-invoice]');if(issue)return await invoiceForm(issue.dataset.issueInvoice||'');
      const vi=e.target.closest('[data-view-invoice]');if(vi)return await invoiceModal(vi.dataset.viewInvoice);
    }catch(err){toast(uiError(err),true);}
  });
  root.addEventListener('change',async e=>{
    try{
      if(e.target.id==='logo-input'){const f=e.target.files&&e.target.files[0];e.target.value='';return handleLogoFile(f);}
      if(e.target.id==='color-input')return await saveSettingsAndRefresh({color:e.target.value},'تم تغيير اللون');
      if(e.target.id==='inv-student')return await invStudentChanged(e.target.value);
      if(e.target.id==='inv-group'){const first=$('#invoice-form .inv-row');const fee=e.target.selectedOptions[0]?.dataset.fee;if(fee&&first&&first.querySelector('.inv-kind').value==='subscription'){first.querySelector('.inv-amt').value=fee;}invTotal();}
      if(e.target.matches('#invoice-form .inv-kind')){const lab=e.target.closest('.inv-row').querySelector('.inv-label');const d={subscription:'اشتراك شهري',discount:'خصم',other:''};if(!lab.value||Object.values(d).includes(lab.value))lab.value=d[e.target.value];invTotal();}
      if(e.target.id==='inv-carry')invTotal();
    }catch(err){toast(uiError(err),true);}
  });
  root.addEventListener('input',e=>{if(e.target.matches('#invoice-form .inv-amt'))invTotal();});
  root.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='center-name-input'){e.preventDefault();$('[data-action=save-center-name]').click();}});
})();
window.__DEFAULT_BRAND=window.__DEFAULT_BRAND||{};
applyBranding();

wireEvents();
boot();


;

/* Server-mode additions: settings load, centre sign-up screen. */
(function () {
  const _renderLogin = renderLogin;
  renderLogin = function () {
    _renderLogin();
    const card = document.querySelector('.login-card');
    if (card && !card.querySelector('#goto-register')) {
      card.insertAdjacentHTML('beforeend',
        '<p class="small muted" style="margin-top:16px;text-align:center">ما عندكش حساب؟ ' +
        '<a href="#" id="goto-register" style="font-weight:700">اعمل حساب سنتر جديد</a></p>');
      document.getElementById('goto-register').addEventListener('click', function (e) {
        e.preventDefault();
        renderRegister();
      });
    }
  };

  window.renderRegister = function () {
    document.getElementById('app').innerHTML =
      '<div class="login-shell"><section class="login-visual">' + brandMark() +
      '<h1>ابدأ سنترك<br>في دقيقة.</h1><p>اعمل حساب سنترك، وادخل بيه من أي جهاز. بيانات سنترك بتتحفظ على السيرفر ومحدش تاني بيشوفها.</p></section>' +
      '<section class="login-panel"><form class="login-card" id="register-form">' + brandMark('margin-bottom:22px') +
      '<h2>حساب سنتر جديد</h2><p>اكتب بيانات السنتر وحساب المدير.</p>' +
      '<div class="field"><label for="r-center-name">اسم السنتر</label><input id="r-center-name" name="center_name" required placeholder="مثال: سنتر النخبة" autofocus></div>' +
      '<div class="field"><label for="r-owner-name">اسمك</label><input id="r-owner-name" name="owner_name" required placeholder="اسم مدير السنتر"></div>' +
      '<div class="field"><label for="r-phone">رقم الموبايل (اختياري)</label><input id="r-phone" name="phone" inputmode="tel" placeholder="01xxxxxxxxx"></div>' +
      '<div class="field"><label for="r-username">اسم المستخدم</label><input id="r-username" name="username" required autocomplete="username" placeholder="حروف إنجليزي وأرقام" dir="ltr"></div>' +
      '<div class="field"><label for="r-password">كلمة المرور</label><input id="r-password" name="password" type="password" required autocomplete="new-password" placeholder="8 حروف على الأقل" dir="ltr"></div>' +
      '<div class="field"><label for="r-code">كود السنتر (اختياري)</label><input id="r-code" name="center_code" placeholder="لو سيبته فاضي هنعملك واحد" dir="ltr"></div>' +
      '<button class="btn btn-primary" style="width:100%;margin-top:12px" type="submit">إنشاء الحساب</button>' +
      '<p class="small muted" style="margin-top:16px;text-align:center"><a href="#" id="goto-login" style="font-weight:700">رجوع لتسجيل الدخول</a></p>' +
      '</form></section></div>';
    document.getElementById('goto-login').addEventListener('click', function (e) {
      e.preventDefault();
      renderLogin();
    });
  };

  document.addEventListener('submit', async function (e) {
    const f = e.target;
    if (!f || f.id !== 'register-form') return;
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(f);
    const payload = {
      center_name: String(fd.get('center_name') || '').trim(),
      owner_name: String(fd.get('owner_name') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      username: String(fd.get('username') || '').trim(),
      password: String(fd.get('password') || ''),
      center_code: String(fd.get('center_code') || '').trim() || null,
    };
    try {
      const r = await window.DEMO.api('/api/auth/register-center', { method: 'POST', body: JSON.stringify(payload) });
      state.user = r.user; state.csrf = r.csrf_token; state.center = r.center;
      state.page = 'dashboard';
      await window.DEMO.loadSettings();
      await renderPage();
      toast('تم إنشاء حساب السنتر. أهلاً بيك.');
    } catch (err) {
      toast(uiError(err), true);
    }
  }, true);

  const _boot = boot;
  boot = async function () {
    try {
      const me = await api('/api/auth/me');
      state.user = me.user; state.center = me.center; state.csrf = me.csrf_token;
      state.page = state.user.role === 'parent' ? 'parent' : (state.user.role === 'student' ? 'my-grades' : 'dashboard');
      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) {
      if (isNetErr(e) && window.OfflineAtt && window.OfflineAtt.restoreSession()) { await renderPage(); return; }
      renderLogin();
    }
  };

  const _login = login;
  login = async function (form) {
    const fd = new FormData(form);
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({
        username: fd.get('username'), password: fd.get('password'),
        center_code: (fd.get('center_code') || '').trim() || null }) });
      state.user = r.user; state.csrf = r.csrf_token;
      state.page = state.user.role === 'parent' ? 'parent' : (state.user.role === 'student' ? 'my-grades' : 'dashboard');
      const m = await api('/api/auth/me'); state.center = m.center;
      if (window.OfflineAtt) window.OfflineAtt.saveSession({ user: r.user, center: m.center });
      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) { toast(uiError(e), true); }
  };

  const _logout = logout;
  logout = async function () {
    try { await window.DEMO.api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (e) {}
    if (window.OfflineAtt) window.OfflineAtt.clearSession();
    state.user = null; state.csrf = '';
    renderLogin();
  };
})();

;

/* Server-mode additions: report card links, Excel import/export, WhatsApp outbox screen.
   Loaded after the app script; wraps the page renderers and adds its own handlers. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---- expired subscription: one clear screen instead of broken pages ---- */
  function planBlocked(message) {
    const app = document.getElementById('app');
    if (!app || document.getElementById('plan-blocked')) return;
    app.innerHTML = '<div class="login-shell"><section class="login-panel"><div class="login-card" id="plan-blocked">' +
      brandMark('margin-bottom:18px') +
      '<h2>الاشتراك محتاج تجديد</h2>' +
      '<p style="line-height:1.9">' + esc(message) + '</p>' +
      '<button class="btn btn-primary" style="width:100%;margin-top:14px" data-action="plan-refresh">تحديث بعد التجديد</button>' +
      '</div></section></div>';
  }

  const rawApi = window.DEMO.api;
  window.DEMO.api = async function (path, opts) {
    try {
      return await rawApi(path, opts);
    } catch (err) {
      if (err && err.status === 402) planBlocked(uiError(err));
      throw err;
    }
  };

  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-action="plan-refresh"]')) {
      e.preventDefault();
      window.location.reload();
    }
  });

  function card(title, body, hint) {
    return '<div class="panel"><h2>' + title + '</h2>' + body + (hint ? '<p class="small muted" style="margin-top:10px">' + hint + '</p>' : '') + '</div>';
  }

  function importInput(kind, label, primary) {
    return '<label class="btn ' + (primary ? 'btn-primary' : 'btn-secondary') + '" for="xl-import-' + kind + '">' + label + '</label>' +
      '<input type="file" id="xl-import-' + kind + '" class="visually-hidden" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-import-kind="' + kind + '">';
  }

  function excelPanel(cfg) {
    const buttons = cfg.exports.map((x) => '<a class="btn btn-secondary" href="' + x.href + '">' + x.label + '</a>').join('') +
      cfg.imports.map((x) => importInput(x.kind, x.label, false)).join('');
    return card(cfg.title, '<div class="settings-actions" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' + buttons + '</div>', cfg.hint);
  }

  /* ---- page wrappers ---- */
  const _studentsPage = studentsPage;
  studentsPage = async function () {
    const html = await _studentsPage();
    if (!isManager()) return html;
    return html + excelPanel({
      title: 'Excel',
      exports: [{ label: 'تصدير الطلاب', href: '/api/export/students' }],
      imports: [{ kind: 'students', label: 'استيراد طلاب من ملف' }],
      hint: 'أعمدة الاستيراد: اسم الطالب، ولي الأمر، واتساب ولي الأمر، الصف الدراسي، المجموعة، ملاحظات. الطالب الموجود بنفس الاسم والرقم بيتخطى.',
    });
  };

  const _financePage = financePage;
  financePage = async function () {
    const html = await _financePage();
    if (!isManager()) return html;
    return html + excelPanel({
      title: 'Excel',
      exports: [
        { label: 'تصدير الفواتير', href: '/api/export/invoices' },
        { label: 'تصدير المدفوعات', href: '/api/export/payments' },
      ],
      imports: [
        { kind: 'invoices', label: 'استيراد فواتير' },
        { kind: 'payments', label: 'استيراد مدفوعات' },
      ],
      hint: 'الفواتير: الطالب (أو الكود)، المجموعة، الفترة، المبلغ، تاريخ الاستحقاق. المدفوعات: الطالب، المبلغ، طريقة الدفع، الفترة أو رقم الفاتورة.',
    });
  };

  const _attendancePage = attendancePage;
  attendancePage = async function () {
    const html = await _attendancePage();
    if (!isManager() && !(state.user && state.user.role === 'teacher')) return html;
    const gid = state.attendanceGroup || '';
    const month = String(state.attendanceDate || '').slice(0, 7);
    return html + excelPanel({
      title: 'Excel',
      exports: [{ label: 'تصدير حضور الشهر', href: '/api/export/attendance?group_id=' + encodeURIComponent(gid) + '&month=' + encodeURIComponent(month) }],
      imports: isManager() ? [{ kind: 'attendance', label: 'استيراد حضور' }] : [],
      hint: 'الاستيراد: صف لكل طالب — المجموعة، التاريخ، الطالب (أو الكود)، الحالة (حاضر / غائب / متأخر / غياب بعذر).',
    });
  };

  const _studentProfilePage = studentProfilePage;
  studentProfilePage = async function () {
    const html = await _studentProfilePage();
    const id = state.studentId;
    if (!id || !isManager()) return html;
    const buttons = '<button class="btn btn-secondary" data-report-card="' + id + '">كارت التقرير / لينك ولي الأمر</button>' +
      '<button class="btn btn-ghost" data-report-revoke="' + id + '">إلغاء اللينك</button>';
    if (html.indexOf('<div class="head-actions">') >= 0) {
      return html.replace('<div class="head-actions">', '<div class="head-actions">' + buttons);
    }
    return html;
  };

  /* ---- report card link ---- */
  document.addEventListener('click', async function (e) {
    const mk = e.target.closest('[data-report-card]');
    if (mk) {
      e.preventDefault();
      const id = mk.dataset.reportCard;
      const win = window.open('', '_blank');
      try {
        const r = await call('/api/report-link', { method: 'POST', body: JSON.stringify({ student_id: id }) });
        if (win) win.location = r.url; else window.location = r.url;
        toast('اللينك جاهز — ابعته لولي الأمر.');
      } catch (err) {
        if (win) win.close();
        toast(uiError(err), true);
      }
      return;
    }
    const rv = e.target.closest('[data-report-revoke]');
    if (rv) {
      e.preventDefault();
      if (!demoConfirm('إلغاء لينك كارت التقرير؟ اللينك القديم هيقف عن الشغل.')) return;
      try {
        await call('/api/report-link/revoke', { method: 'POST', body: JSON.stringify({ student_id: rv.dataset.reportRevoke }) });
        toast('تم إلغاء اللينك.');
      } catch (err) { toast(uiError(err), true); }
    }
  });

  /* ---- excel import ---- */
  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let out = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(out);
  }

  document.addEventListener('change', async function (e) {
    const input = e.target.closest('[data-import-kind]');
    if (!input || !input.files || !input.files[0]) return;
    const file = input.files[0];
    const kind = input.dataset.importKind;
    input.value = '';
    if (file.size > 6 * 1024 * 1024) { toast('الملف كبير جدًا (الحد ٦ ميجا).', true); return; }
    toast('جاري قراءة الملف...');
    try {
      const b64 = toBase64(await file.arrayBuffer());
      const r = await call('/api/import/' + kind, { method: 'POST', body: JSON.stringify({ filename: file.name, data_base64: b64 }) });
      const errs = (r.errors || []).length
        ? '<div class="notice" style="margin-top:10px"><strong>ملاحظات (' + r.errors.length + '):</strong><ul style="margin:6px 18px 0;padding:0;font-size:12.5px">' +
          r.errors.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>'
        : '';
      modal('نتيجة الاستيراد',
        '<div class="profile-grid">' +
        '<div class="info-line"><span>صفوف في الملف</span><strong>' + Number(r.total || 0).toLocaleString('en-US') + '</strong></div>' +
        '<div class="info-line"><span>تم تسجيلها</span><strong>' + Number(r.created || 0).toLocaleString('en-US') + '</strong></div>' +
        '<div class="info-line"><span>متخطية (موجودة)</span><strong>' + Number(r.skipped || 0).toLocaleString('en-US') + '</strong></div>' +
        '</div>' + errs,
        '<button class="btn btn-primary" data-action="close-modal">تمام</button>');
      await renderPage();
    } catch (err) {
      toast(uiError(err), true);
    }
  });

  /* ---- whatsapp outbox (dry until credentials are entered) ---- */
  function waPanel() {
    return '<div id="wa-panel"><div class="panel"><h2>واتساب تلقائي</h2>' +
      '<p class="small muted">لما تتحط بيانات واتساب الرسمية (Meta) وتتشغّل، البرنامج يبعت تلقائيًا: إشعار غياب، فاتورة مستحقة، وإيصال دفع. من غير البيانات دي كل الرسائل بتتسجل هنا في السجل بس ومبتتبعتش.</p>' +
      '<form id="wa-form" class="form-grid">' +
      '<div class="field span-2"><label class="check-row"><input type="checkbox" name="wa_enabled" id="wa-enabled"> تشغيل الإرسال الفعلي</label></div>' +
      '<div class="field"><label>Phone number ID</label><input name="wa_phone_id" dir="ltr" placeholder="من WhatsApp Manager"></div>' +
      '<div class="field"><label>WhatsApp Business Account ID</label><input name="wa_waba_id" dir="ltr" placeholder="اختياري"></div>' +
      '<div class="field span-2"><label>Access token (دائم)</label><input name="wa_token" type="password" dir="ltr" placeholder="سيبه فاضي لو مش عايز تغيّره"><p class="small muted" id="wa-token-state" style="margin:4px 0 0"></p></div>' +
      '<div class="field"><label>اسم قالب الغياب</label><input name="wa_tpl_absence" dir="ltr" value="absence_notice"></div>' +
      '<div class="field"><label>اسم قالب الفاتورة</label><input name="wa_tpl_invoice_due" dir="ltr" value="invoice_due"></div>' +
      '<div class="field"><label>اسم قالب الإيصال</label><input name="wa_tpl_receipt" dir="ltr" value="payment_receipt"></div>' +
      '<div class="field"><label>لغة القوالب</label><input name="wa_lang" dir="ltr" value="ar"></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">حفظ إعدادات واتساب</button></div>' +
      '</form>' +
      '<div class="divider"></div>' +
      '<div class="inline-form"><div class="field"><label>رقم للتجربة</label><input id="wa-test-phone" dir="ltr" placeholder="01xxxxxxxxx"></div>' +
      '<button class="btn btn-secondary" type="button" data-action="wa-test">إرسال رسالة تجريبية</button></div>' +
      '<div id="wa-templates" style="margin-top:12px"></div>' +
      '</div>' +
      '<div class="panel"><h2>سجل الرسائل</h2><div id="wa-log"><p class="small muted">جاري التحميل...</p></div></div></div>';
  }

  const WA_STATUS = { pending: 'في الانتظار', dry: 'مسجلة (وضع تجريبي)', sent: 'اتبعتت', failed: 'فشلت' };
  const WA_KIND = { absence: 'غياب', invoice_due: 'فاتورة مستحقة', receipt: 'إيصال دفع' };

  async function loadWa() {
    const host = document.getElementById('wa-log');
    if (!host) return;
    let data;
    try { data = await call('/api/wa/log'); } catch (err) { host.innerHTML = '<p class="small muted">' + esc(uiError(err)) + '</p>'; return; }
    const s = window.DEMO.getSettings() || {};
    const set = (name, v) => { const el = document.querySelector('#wa-form [name="' + name + '"]'); if (el && v != null && v !== '') el.value = v; };
    set('wa_phone_id', s.wa_phone_id); set('wa_waba_id', s.wa_waba_id); set('wa_lang', s.wa_lang || 'ar');
    set('wa_tpl_absence', s.wa_tpl_absence || 'absence_notice');
    set('wa_tpl_invoice_due', s.wa_tpl_invoice_due || 'invoice_due');
    set('wa_tpl_receipt', s.wa_tpl_receipt || 'payment_receipt');
    const en = document.getElementById('wa-enabled');
    if (en) en.checked = !!s.wa_enabled;
    const stateEl = document.getElementById('wa-token-state');
    if (stateEl) stateEl.textContent = s.wa_token_set ? 'فيه توكن محفوظ. لو كتبت واحد جديد هيحل محل القديم.' : 'مفيش توكن محفوظ لسه.';

    const c = data.counts || {};
    const status = data.ready
      ? '<span class="badge badge-green">الإرسال شغال</span>'
      : (data.enabled ? '<span class="badge badge-amber">متشغّل بس ناقص بيانات</span>' : '<span class="badge badge-gray">وضع تجريبي — مش بيبعت</span>');
    const rows = (data.rows || []).map((r) => [
      '<strong>' + esc(WA_KIND[r.kind] || r.kind) + '</strong>',
      esc(r.student_name || '—'),
      '<span dir="ltr">' + esc(r.to_phone) + '</span>',
      '<span class="small">' + esc(String(r.body || '').slice(0, 70)) + '</span>',
      r.status === 'sent' ? badge('اتبعتت', 'green') : r.status === 'failed' ? badge('فشلت', 'red') : r.status === 'dry' ? badge('تجريبي', 'gray') : badge('في الانتظار', 'amber'),
      '<span class="small muted">' + esc(fmtTime(r.created_at)) + (r.last_error ? ' · ' + esc(r.last_error) : '') + '</span>',
    ]);
    host.innerHTML = '<div class="inline-form" style="margin-bottom:10px;align-items:center">' + status +
      '<span class="small muted">في الانتظار: ' + Number(c.pending || 0) + ' · مسجلة تجريبي: ' + Number(c.dry || 0) + ' · اتبعتت: ' + Number(c.sent || 0) + ' · فشلت: ' + Number(c.failed || 0) + '</span></div>' +
      table(['النوع', 'الطالب', 'الرقم', 'النص', 'الحالة', 'الوقت'], rows, 'مفيش رسائل مسجلة بعد.');

    const tpl = document.getElementById('wa-templates');
    if (tpl && data.templates) {
      tpl.innerHTML = '<h3 style="font-size:13px;margin:0 0 8px">القوالب اللي لازم تتوافق عليها في Meta (نوع utility)</h3>' +
        data.templates.map((t) =>
          '<div class="notice" style="margin-bottom:8px"><strong>' + esc(t.title) + '</strong> · <span dir="ltr">' + esc(t.template) + '</span>' +
          '<div class="small" style="margin-top:4px;direction:rtl">' + esc(t.body) + '</div>' +
          '<div class="small muted">المتغيرات بالترتيب: ' + t.params.map(esc).join('، ') + '</div></div>').join('');
    }
  }

  /* ---- look and feel: font, text size, hidden screens, numbering prefixes ---- */
  const HIDEABLE = [['inventory', 'المخزون والجرد'], ['expenses', 'المصروفات'], ['wallet', 'محافظ المعلمين'],
    ['messages', 'رسائل واتساب'], ['audit', 'سجل المراقبة'], ['reports', 'التقارير']];

  function opt(value, label, current) {
    return '<option value="' + value + '"' + (String(current) === String(value) ? ' selected' : '') + '>' + label + '</option>';
  }

  function lookPanel() {
    const s = window.DEMO.getSettings() || {};
    const hidden = Array.isArray(s.hidden_sections) ? s.hidden_sections : [];
    const font = s.font_family || 'plex';
    const scale = String(s.font_scale || '1');
    return '<div class="panel"><h2>الشكل والعرض</h2>' +
      '<p class="small muted">الخط وحجم الكتابة، وإخفاء الشاشات اللي مش بتستخدمها من القائمة، وشكل أكواد الطلاب وأرقام الفواتير.</p>' +
      '<form id="look-form" class="form-grid">' +
      '<div class="field"><label>الخط</label><select name="font_family">' +
        opt('plex', 'خط عربي حديث (الافتراضي)', font) + opt('system', 'خط الجهاز', font) + opt('serif', 'خط نسخي رسمي', font) + '</select></div>' +
      '<div class="field"><label>حجم الكتابة</label><select name="font_scale">' +
        opt('0.9', 'صغير', scale) + opt('1', 'عادي', scale) + opt('1.1', 'كبير', scale) + '</select></div>' +
      '<div class="field span-2"><label>شاشات مخفية من القائمة</label><div class="check-grid">' +
        HIDEABLE.map(function (x) {
          return '<label class="check-row"><input type="checkbox" name="hide_' + x[0] + '"' + (hidden.indexOf(x[0]) >= 0 ? ' checked' : '') +
            '><span class="check-body"><strong>' + x[1] + '</strong></span></label>';
        }).join('') +
      '</div><p class="small muted">الإخفاء من القائمة بس — البيانات والصلاحيات زي ما هي.</p></div>' +
      '<div class="field"><label>بادئة كود الطالب</label><input name="code_prefix" dir="ltr" maxlength="6" value="' + esc(s.code_prefix || 'S') + '"></div>' +
      '<div class="field"><label>بادئة رقم الفاتورة</label><input name="invoice_prefix" dir="ltr" maxlength="8" value="' + esc(s.invoice_prefix || 'INV-') + '"></div>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">حفظ الشكل</button>' +
      '<span class="small muted" style="align-self:center">البادئة بتأثر على الأكواد الجديدة بس.</span></div>' +
      '</form></div>';
  }

  function applyPrefs() {
    const s = window.DEMO.getSettings() || {};
    const root = document.documentElement;
    root.setAttribute('data-font', s.font_family || 'plex');
    root.setAttribute('data-scale', String(s.font_scale || '1'));
    const hidden = Array.isArray(s.hidden_sections) ? s.hidden_sections : [];
    document.querySelectorAll('.nav-btn[data-page]').forEach(function (b) {
      b.style.display = hidden.indexOf(b.dataset.page) >= 0 ? 'none' : '';
    });
  }

  document.addEventListener('submit', async function (e) {
    const form = e.target;
    if (!form || form.id !== 'look-form') return;
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(form);
    const hidden = HIDEABLE.map(function (x) { return x[0]; }).filter(function (id) { return !!fd.get('hide_' + id); });
    try {
      await window.DEMO.saveSettings({
        font_family: String(fd.get('font_family') || 'plex'),
        font_scale: String(fd.get('font_scale') || '1'),
        hidden_sections: hidden,
        code_prefix: String(fd.get('code_prefix') || 'S').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 6) || 'S',
        invoice_prefix: String(fd.get('invoice_prefix') || 'INV-').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8) || 'INV-',
      });
      applyPrefs();
      toast('تم حفظ الشكل.');
      await renderPage();
    } catch (err) { toast(uiError(err), true); }
  }, true);

  const _settingsPage = settingsPage;
  settingsPage = async function () {
    const html = await _settingsPage();
    if (!state.user || state.user.role !== 'owner') return html;
    return html + lookPanel() + waPanel();
  };

  const _renderPage = renderPage;
  renderPage = async function () {
    await _renderPage();
    try { applyPrefs(); } catch (e) {}
    try { if (state.page === 'settings' && state.user && state.user.role === 'owner') await loadWa(); } catch (e) {}
  };

  document.addEventListener('submit', async function (e) {
    const form = e.target;
    if (!form || form.id !== 'wa-form') return;
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(form);
    const patch = {
      wa_enabled: !!document.getElementById('wa-enabled').checked,
      wa_phone_id: String(fd.get('wa_phone_id') || '').trim(),
      wa_waba_id: String(fd.get('wa_waba_id') || '').trim(),
      wa_token: String(fd.get('wa_token') || '').trim(),
      wa_lang: String(fd.get('wa_lang') || 'ar').trim() || 'ar',
      wa_tpl_absence: String(fd.get('wa_tpl_absence') || '').trim(),
      wa_tpl_invoice_due: String(fd.get('wa_tpl_invoice_due') || '').trim(),
      wa_tpl_receipt: String(fd.get('wa_tpl_receipt') || '').trim(),
    };
    try {
      await window.DEMO.saveSettings(patch);
      form.querySelector('[name="wa_token"]').value = '';
      toast('تم حفظ إعدادات واتساب.');
      await loadWa();
    } catch (err) { toast(uiError(err), true); }
  }, true);

  document.addEventListener('click', async function (e) {
    const t = e.target.closest('[data-action="wa-test"]');
    if (!t) return;
    e.preventDefault();
    const phone = (document.getElementById('wa-test-phone') || {}).value || '';
    try {
      const r = await call('/api/wa/test', { method: 'POST', body: JSON.stringify({ phone: phone }) });
      toast('اتسجلت رسالة تجريبية للرقم ' + r.phone + '. شوف السجل تحت.');
      await loadWa();
    } catch (err) { toast(uiError(err), true); }
  });

  /* ---- typing a package of sessions fills the fee with sessions x session price ---- */
  document.addEventListener('input', function (e) {
    const inp = e.target.closest ? e.target.closest('.en-sessions') : null;
    if (!inp) return;
    const gid = inp.getAttribute('data-group');
    const rate = Number(inp.getAttribute('data-rate') || 0);
    const n = Number(inp.value || 0);
    const feeField = document.querySelector('.en-fee[data-group="' + gid + '"]');
    if (feeField && rate > 0 && n > 0) feeField.value = String(rate * n);
  });
})();


;

/* Polish: a consistent icon on every page head, panel, empty state and action,
   plus restrained motion. Icons are inline SVG from the app's own set — no
   network requests, no emoji, one stroke weight. */
(function () {
  const S = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  Object.assign(ICONS, {
    plus: S('<path d="M12 5.5v13M5.5 12h13"/>'),
    check: S('<path d="m4.5 12.5 5 5 10-10.5"/>'),
    download: S('<path d="M12 3.5v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4.5 20.5h15"/>'),
    upload: S('<path d="M12 20.5v-11"/><path d="m7.5 13.5 4.5-4.5 4.5 4.5"/><path d="M4.5 3.5h15"/>'),
    print: S('<path d="M7 8V3.5h10V8"/><rect x="3.5" y="8" width="17" height="8" rx="2.4"/><path d="M7 14h10v6.5H7z"/>'),
    teacher: S('<circle cx="12" cy="7.5" r="3.2"/><path d="M4.5 20.5c0-3.6 3.3-6.4 7.5-6.4s7.5 2.8 7.5 6.4"/><path d="M3 5.5 12 2l9 3.5"/>'),
    clock: S('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>'),
    edit: S('<path d="M4.5 19.5h4l10-10a2.1 2.1 0 0 0-3-3l-10 10v3Z"/><path d="m14 6.5 3 3"/>'),
    trash: S('<path d="M4.5 7h15"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l.8 12.5h9.4L17.5 7"/>'),
    mail: S('<rect x="3" y="5.5" width="18" height="13" rx="2.6"/><path d="m3.8 7 8.2 6 8.2-6"/>'),
    refresh: S('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.5 4v4.5H16"/>'),
    inbox: S('<path d="M3.5 13.5 6 5.5h12l2.5 8v4a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2v-4Z"/><path d="M3.5 13.5H9l1 2.5h4l1-2.5h5.5"/>'),
    cash: S('<path d="M3 7.5h18v9H3z"/><circle cx="12" cy="12" r="2.4"/><path d="M6 12h.01M18 12h.01"/>'),
    book: S('<path d="M4 5.5c2.5-1 5.5-1 8 0v13c-2.5-1-5.5-1-8 0v-13Z"/><path d="M12 5.5c2.5-1 5.5-1 8 0v13c-2.5-1-5.5-1-8 0"/>'),
    filter: S('<path d="M3.5 5.5h17l-6.5 7.5v6l-4-2v-4L3.5 5.5Z"/>'),
    user: S('<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c0-3.4 2.9-6.1 6.5-6.1s6.5 2.7 6.5 6.1"/>')
  });


  const PAGE_ICON = {
    dashboard: 'dashboard', students: 'students', student: 'students', groups: 'groups',
    attendance: 'attendance', grades: 'reports', 'my-grades': 'trend', finance: 'finance',
    wallet: 'wallet', expenses: 'expenses', inventory: 'inventory', users: 'teacher',
    messages: 'messages', audit: 'audit', reports: 'reports', settings: 'settings', parent: 'parent'
  };

  const HEAD_KEYS = [
    ['المعلم', 'teacher'], ['طلاب', 'students'], ['الطلاب', 'students'], ['الطالب', 'students'],
    ['المجموعات', 'groups'], ['المجموعة', 'groups'], ['الحضور', 'attendance'], ['الدرجات', 'reports'],
    ['الفواتير', 'finance'], ['المتأخرات', 'finance'], ['التحصيل', 'finance'], ['المدفوعات', 'wallet'],
    ['الإيصالات', 'wallet'], ['محافظ', 'wallet'], ['المصروفات', 'expenses'], ['المخزون', 'inventory'],
    ['الجرد', 'inventory'], ['الأصناف', 'inventory'], ['المستخدمون', 'teacher'], ['الحسابات', 'teacher'],
    ['رسائل', 'messages'], ['واتساب', 'messages'], ['القوالب', 'messages'], ['سجل', 'audit'],
    ['التقارير', 'reports'], ['تقرير', 'reports'], ['الإعدادات', 'settings'], ['ولي الأمر', 'parent'],
    ['الأبناء', 'parent'], ['أبنائي', 'parent'], ['بيانات', 'user'], ['المديونية', 'alert']
  ];

  const BTN_KEYS = [
    ['حفظ', 'check'], ['تحديث', 'refresh'], ['إضافة', 'plus'], ['جديد', 'plus'], ['تسجيل', 'plus'],
    ['تصدير', 'download'], ['استيراد', 'upload'], ['طباعة', 'print'], ['إصدار', 'finance'],
    ['دفع', 'wallet'], ['إرسال', 'mail'], ['تعديل', 'edit'], ['حذف', 'trash'], ['بحث', 'search'],
    ['تجديد', 'refresh'], ['رجوع', 'refresh'], ['كارت', 'reports'], ['لينك', 'mail']
  ];

  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function iconFor(list, label) {
    for (const [key, icon] of list) if (label.indexOf(key) >= 0) return icon;
    return null;
  }

  function countUp(el) {
    if (el.dataset.counted) return;
    el.dataset.counted = '1';
    if (reduced()) return;
    const raw = el.textContent.trim();
    const m = /^([^\d\-]*)(-?[\d,]+(?:\.\d+)?)([\s\S]*)$/.exec(raw);
    if (!m) return;
    const target = Number(m[2].replace(/,/g, ''));
    if (!isFinite(target) || Math.abs(target) < 3) return;
    const prefix = m[1], suffix = m[3];
    const started = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - started) / 620);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = prefix + Math.round(target * eased).toLocaleString('en-US') + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function enhance() {
    const main = document.getElementById('main');
    if (!main) return;

    const head = main.querySelector('.page-head');
    if (head && !head.querySelector('.ph-icon')) {
      const h1 = head.querySelector('h1');
      const icon = PAGE_ICON[state.page] || 'dashboard';
      if (h1) h1.insertAdjacentHTML('afterbegin', '<span class="ph-icon">' + ico(icon) + '</span>');
    }

    main.querySelectorAll('.panel h2, .panel-head h2').forEach((h2) => {
      if (h2.dataset.ic) return;
      h2.dataset.ic = '1';
      const icon = iconFor(HEAD_KEYS, h2.textContent);
      if (icon) h2.insertAdjacentHTML('afterbegin', '<span class="h2-ico">' + ico(icon) + '</span>');
    });

    main.querySelectorAll('.empty').forEach((el) => {
      if (el.dataset.ic || el.children.length) return;
      el.dataset.ic = '1';
      el.insertAdjacentHTML('afterbegin', '<span class="empty-ico">' + ico('inbox') + '</span>');
    });

    // only real buttons: row actions are dense and an icon there squeezes them
    main.querySelectorAll('.btn').forEach((b) => {
      if (b.dataset.ic || b.querySelector('svg')) return;
      const label = (b.textContent || '').trim();
      if (!label || label.length > 26) return;
      const icon = iconFor(BTN_KEYS, label);
      if (!icon) return;
      b.dataset.ic = '1';
      b.insertAdjacentHTML('afterbegin', ico(icon));
      b.classList.add('has-ico');
    });

    main.querySelectorAll('.stat-value').forEach(countUp);

    main.classList.remove('enter');
    void main.offsetWidth;
    main.classList.add('enter');
  }

  const _renderPage = renderPage;
  renderPage = async function () {
    await _renderPage();
    try { enhance(); } catch (e) { /* polish must never break a screen */ }
  };
})();


;

/* Adding students straight into a group: search by code or name, tap to add,
   keep the box open for the next one, undo a mistake, paste a list of codes,
   or pull a column straight from an Excel file. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let session = null; // { groupId, groupName, added: [{id,name,code}], busy }

  function modalShell(title, body, foot) {
    const host = document.getElementById('modal-host') || (function () {
      const d = document.createElement('div');
      d.id = 'modal-host';
      document.body.appendChild(d);
      return d;
    })();
    host.innerHTML = '<div class="modal-backdrop" data-add-students-backdrop><div class="modal add-students-dialog" role="dialog" aria-modal="true">' +
      '<h2>' + title + '</h2><div class="add-body">' + body + '</div><div class="modal-foot">' + foot + '</div></div></div>';
    return host;
  }

  function closeModal() {
    const host = document.getElementById('modal-host');
    if (host) host.innerHTML = '';
  }

  function render() {
    if (!session) return;
    const s = session;
    const rows = (s.results || []).map(function (r) {
      const state = r.in_group
        ? '<span class="badge badge-green">مضاف</span>'
        : r.clash
          ? '<span class="badge badge-amber">في نفس الميعاد: ' + esc(r.clash) + '</span>'
          : (r.groups && r.groups.length ? '<span class="small muted">في: ' + esc(r.groups.join('، ')) + '</span>' : '<span class="small muted">مش في أي مجموعة</span>');
      return '<button type="button" class="add-row" data-add-student="' + esc(r.id) + '"' + (r.in_group ? ' disabled' : '') + '>' +
        '<span class="add-who"><strong>' + esc(r.name) + '</strong><span class="small muted" dir="ltr">' + esc(r.code) + '</span></span>' +
        '<span class="add-state">' + state + '</span>' +
        (r.in_group ? '' : '<span class="add-plus">+</span>') +
        '</button>';
    }).join('');

    const addedList = (s.added || []).map(function (a) {
      return '<span class="added-chip">' + esc(a.name) + ' <button type="button" data-undo-student="' + esc(a.id) + '" aria-label="تراجع">&times;</button></span>';
    }).join('');

    const body = '' +
      '<div class="add-head">' +
        '<input id="add-search" class="search-input" style="max-width:none" placeholder="اكتب كود الطالب أو جزء من الاسم…" autofocus>' +
      '</div>' +
      '<div class="add-hint small muted" id="add-hint">اكتب حرفين على الأقل، أو الصق قائمة أكواد كلها مرة واحدة.</div>' +
      '<div class="add-results" id="add-results">' + (s.results ? (rows || '<div class="empty">مفيش نتائج مطابقة</div>') : '') + '</div>' +
      '<div class="add-new" id="add-new"></div>' +
      '<div class="add-session">' +
        '<div class="add-count">أضفت في الجلسة دي: <strong>' + (s.added || []).length + '</strong></div>' +
        '<div class="added-chips" id="added-chips">' + addedList + '</div>' +
      '</div>' +
      '<div class="add-bulk">' +
        '<label class="small muted" for="add-bulk-text">أو الصق أكواد أو أسماء (كل واحد في سطر)</label>' +
        '<textarea id="add-bulk-text" rows="2" placeholder="S00001&#10;S00002"></textarea>' +
        '<div class="add-bulk-actions"><button type="button" class="btn btn-secondary btn-sm" data-add-bulk>إضافة القائمة</button>' +
        '<label class="btn btn-ghost btn-sm" for="add-file">من ملف Excel</label>' +
        '<input type="file" id="add-file" class="visually-hidden" accept=".xlsx,.csv">' +
        '<span class="small muted" id="add-bulk-note"></span></div>' +
      '</div>';

    modalShell('ضيف طلاب إلى: ' + esc(s.groupName), body,
      '<button class="btn btn-primary" data-close-add>تمام، خلصت</button>' +
      '<span class="small muted" style="align-self:center">الشاشة بتفضل مفتوحة عشان تضيف ورا بعض.</span>');

    const search = document.getElementById('add-search');
    if (search) {
      search.value = s.query || '';
      search.focus();
      let timer = null;
      search.addEventListener('input', function () {
        s.query = search.value;
        clearTimeout(timer);
        timer = setTimeout(function () { lookup(s.query); }, 180);
      });
      search.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          const first = (s.results || []).find(function (r) { return !r.in_group; });
          if (first) addStudents([first.id]);
        }
      });
    }
  }

  async function lookup(q) {
    const s = session;
    if (!s) return;
    const text = String(q || '').trim();
    if (text.length < 2 && !/^\d+$/.test(text)) {
      s.results = null;
      render();
      return;
    }
    try {
      const data = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/candidates?q=' + encodeURIComponent(text));
      if (!session || session.groupId !== s.groupId) return;
      s.results = data.students || [];
      render();
      const box = document.getElementById('add-new');
      if (box && !s.results.length && text.length >= 2) {
        box.innerHTML = '<div class="notice" style="margin-top:8px">مفيش طالب بالاسم أو الكود ده. ' +
          '<button type="button" class="btn btn-primary btn-sm" data-create-student="' + esc(text) + '">أضيفه كطالب جديد باسم «' + esc(text) + '»</button></div>';
      } else if (box) box.innerHTML = '';
    } catch (err) {
      toast(uiError(err), true);
    }
  }

  async function addStudents(ids) {
    const s = session;
    if (!s || !ids.length) return;
    try {
      const r = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/students', {
        method: 'POST',
        body: JSON.stringify({ student_ids: ids }),
      });
      (r.added || []).forEach(function (a) { s.added.push(a); });
      const notes = [];
      (r.skipped || []).forEach(function (x) { notes.push(x.name + ': ' + x.reason); });
      (r.warnings || []).forEach(function (x) { notes.push('تنبيه — ' + x.name + ': ' + x.reason); });
      s.query = '';
      s.results = null;
      render();
      const note = document.getElementById('add-bulk-note');
      if (note) note.textContent = notes.slice(0, 3).join(' · ');
      if (notes.length) toast(notes[0], !!(r.skipped || []).length);
    } catch (err) {
      toast(uiError(err), true);
    }
  }

  async function createStudent(name) {
    const s = session;
    if (!s) return;
    try {
      const r = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/students/new', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      s.added.push(r.student);
      s.query = '';
      s.results = null;
      render();
      toast('اتضاف ' + r.student.name + ' بكود ' + r.student.code + '. تقدر تكمّل بيانات ولي الأمر من ملف الطالب.');
    } catch (err) {
      toast(uiError(err), true);
    }
  }

  async function undo(id) {
    const s = session;
    if (!s) return;
    try {
      await call('/api/groups/' + encodeURIComponent(s.groupId) + '/students/remove', {
        method: 'POST',
        body: JSON.stringify({ student_ids: [id] }),
      });
      s.added = s.added.filter(function (a) { return a.id !== id; });
      s.results = null;
      render();
      toast('تم التراجع.');
    } catch (err) { toast(uiError(err), true); }
  }

  async function bulk(text) {
    const s = session;
    if (!s) return;
    const items = String(text || '').split(/[\n,;\t]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!items.length) return;
    const ids = [];
    const missing = [];
    for (const item of items) {
      try {
        const data = await call('/api/groups/' + encodeURIComponent(s.groupId) + '/candidates?q=' + encodeURIComponent(item));
        const hit = (data.students || []).find(function (x) {
          return String(x.code).toLowerCase() === item.toLowerCase() || x.name === item;
        }) || (data.students || [])[0];
        if (hit && !hit.in_group) ids.push(hit.id); else if (!hit) missing.push(item);
      } catch (e) { missing.push(item); }
    }
    if (ids.length) await addStudents(ids);
    const note = document.getElementById('add-bulk-note');
    if (note && missing.length) note.textContent = 'مش لاقي: ' + missing.slice(0, 5).join('، ');
  }

  function readFileAsTable(file) {
    return new Promise(function (resolve, reject) {
      const fr = new FileReader();
      fr.onerror = reject;
      fr.onload = async function () {
        try {
          const b64 = String(fr.result).split(',')[1];
          const r = await call('/api/preview-table', { method: 'POST', body: JSON.stringify({ filename: file.name, data_base64: b64 }) });
          resolve(r.rows || []);
        } catch (e) { reject(e); }
      };
      fr.readAsDataURL(file);
    });
  }

  document.addEventListener('click', async function (e) {
    const opener = e.target.closest('[data-add-students]');
    if (opener) {
      e.preventDefault();
      session = { groupId: opener.dataset.addStudents, groupName: opener.dataset.groupName || '', added: [], results: null, query: '' };
      render();
      return;
    }
    if (e.target.closest('[data-close-add]') || e.target.matches('[data-add-students-backdrop]')) {
      e.preventDefault();
      const had = session && session.added.length;
      session = null;
      closeModal();
      if (had) await renderPage();
      return;
    }
    const row = e.target.closest('[data-add-student]');
    if (row && !row.disabled) {
      e.preventDefault();
      await addStudents([row.dataset.addStudent]);
      return;
    }
    const undoBtn = e.target.closest('[data-undo-student]');
    if (undoBtn) {
      e.preventDefault();
      await undo(undoBtn.dataset.undoStudent);
      return;
    }
    const createBtn = e.target.closest('[data-create-student]');
    if (createBtn) {
      e.preventDefault();
      await createStudent(createBtn.dataset.createStudent);
      return;
    }
    if (e.target.closest('[data-add-bulk]')) {
      e.preventDefault();
      const box = document.getElementById('add-bulk-text');
      await bulk(box ? box.value : '');
      if (box) box.value = '';
    }
  });

  document.addEventListener('change', async function (e) {
    if (e.target.id !== 'add-file' || !e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    e.target.value = '';
    try {
      const rows = await readFileAsTable(file);
      const items = [];
      rows.forEach(function (r) {
        r.forEach(function (cell) {
          const v = String(cell || '').trim();
          if (v && !/^(الكود|الاسم|اسم الطالب|code|name)$/i.test(v)) items.push(v);
        });
      });
      await bulk(items.join('\n'));
    } catch (err) { toast(uiError(err, 'تعذر قراءة الملف'), true); }
  });

  /* the button sits next to تعديل on every group row */
  const _groupsPage = groupsPage;
  groupsPage = async function () {
    const html = await _groupsPage();
    setTimeout(function () {
      document.querySelectorAll('[data-edit-group]').forEach(function (btn) {
        if (btn.parentNode.querySelector('[data-add-students]')) return;
        const id = btn.dataset.editGroup;
        const row = btn.closest('tr');
        const name = row ? (row.querySelector('strong') || {}).textContent || '' : '';
        const b = document.createElement('button');
        b.className = 'link-btn';
        b.dataset.addStudents = id;
        b.dataset.groupName = name;
        b.textContent = 'ضيف طلاب';
        btn.parentNode.insertBefore(b, btn);
      });
    }, 0);
    return html;
  };
})();


;

/* Today's sessions on the home screen: which ones have attendance recorded and
   which are still waiting, so a missing register is visible at a glance. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE = {
    closed: { label: 'تم التسجيل', cls: 'ses-closed', note: 'الغياب والحضور متسجلين' },
    partial: { label: 'تسجيل ناقص', cls: 'ses-partial', note: 'اتسجل جزء من الطلاب' },
    open: { label: 'لسه ما اتسجلش', cls: 'ses-open', note: 'مفيش غياب ولا حضور' },
    empty: { label: 'مفيش طلاب', cls: 'ses-empty', note: 'المجموعة فاضية' },
  };

  function minutes(t) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  function clockNow() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }

  function rowState(s) {
    const start = minutes(s.starts_at);
    const end = minutes(s.ends_at);
    const now = clockNow();
    if (s.state !== 'closed' && start != null && end != null) {
      if (now >= start && now <= end) return { extra: 'بتشتغل دلوقتي', cls: 'ses-live' };
      if (now > end) return { extra: 'وقتها فات', cls: 'ses-late' };
      if (now >= start - 60 && now < start) return { extra: 'بعد شوية', cls: 'ses-soon' };
    }
    return { extra: '', cls: '' };
  }

  function count(n, one, two, few) {
    if (n === 1) return one;
    if (n === 2) return two;
    return n + ' ' + few;
  }

  function render(data) {
    const list = data.sessions || [];
    const openCount = Number(data.open || 0);
    const head = '<div class="ses-head">' +
      '<div><h3>حصص النهاردة · ' + esc(data.day || '') + '</h3>' +
      '<p class="small muted">' + (list.length ? (count(list.length, 'حصة واحدة', 'حصتين', 'حصص') + ' في الجدول · ' + count(Number(data.closed || 0), 'واحدة متسجلة', 'اتنين متسجلين', 'متسجلة')) : 'مفيش حصص في جدول النهاردة') + '</p></div>' +
      (openCount
        ? '<div class="ses-alert"><span class="ses-dot"></span>فاضل <strong>' + openCount + '</strong> ' + (openCount === 1 ? 'حصة' : openCount === 2 ? 'حصتين' : 'حصص') + ' من غير تسجيل</div>'
        : '<div class="ses-done">كل حصص النهاردة متسجلة</div>') +
      '</div>';

    const rows = list.map(function (s) {
      const st = STATE[s.state] || STATE.open;
      const live = rowState(s);
      const pct = s.students ? Math.round((s.recorded / s.students) * 100) : 0;
      return '<button type="button" class="ses-row ' + live.cls + '" data-session-group="' + esc(s.id) + '" data-session-date="' + esc(s.date || '') + '">' +
        '<span class="ses-code"><strong dir="ltr">' + esc(s.code) + '</strong><span class="small muted">حصة ' + esc(s.number) + '</span></span>' +
        '<span class="ses-main"><strong>' + esc(s.name) + '</strong><span class="small muted">' + esc(s.teacher || 'بدون معلم') + '</span></span>' +
        '<span class="ses-time"><span><bdi>' + esc(window.t12(s.starts_at)) + '</bdi> - <bdi>' + esc(window.t12(s.ends_at)) + '</bdi></span>' +
          '<span class="small muted">' + (s.duration ? s.duration + ' دقيقة' : '') + '</span></span>' +
        '<span class="ses-state">' +
          '<span class="ses-chip ' + st.cls + '">' + esc(st.label) + '</span>' +
          (live.extra ? '<span class="ses-when">' + esc(live.extra) + '</span>' : '<span class="ses-when muted">' + esc(st.note) + '</span>') +
        '</span>' +
        '<span class="ses-bar"><span style="width:' + pct + '%"></span></span>' +
        '<span class="ses-go">' + (s.state === 'closed' ? 'مراجعة' : 'سجّل') + '</span>' +
        '</button>';
    }).join('');

    return '<div class="panel ses-panel">' + head + (list.length ? '<div class="ses-list">' + rows + '</div>' : '') + '</div>';
  }

  async function paint() {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.ses-panel')) return;
    let data;
    try { data = await call('/api/today-sessions'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.ses-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    const first = host.querySelector('.grid.stats-grid');
    const el = box.firstElementChild;
    if (first) first.parentNode.insertBefore(el, first);
    else host.appendChild(el);
  }

  document.addEventListener('click', function (e) {
    const row = e.target.closest('[data-session-group]');
    if (!row) return;
    e.preventDefault();
    state.attendanceGroup = row.dataset.sessionGroup;
    if (row.dataset.sessionDate) state.attendanceDate = row.dataset.sessionDate;
    navigate('attendance');
  });

  const _dashboardPage = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboardPage();
    setTimeout(paint, 0);
    return html;
  };
})();


;

/* New-student follow-up: who called, who came for a trial, who still has not enrolled. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATUS = {
    new: { label: 'جديد', cls: 'lead-new' },
    contacted: { label: 'اتصلنا', cls: 'lead-contacted' },
    trial: { label: 'حضر تجريبي', cls: 'lead-trial' },
    enrolled: { label: 'سجّل', cls: 'lead-enrolled' },
    lost: { label: 'مش مهتم', cls: 'lead-lost' },
  };
  const SOURCE = { call: 'تليفون', walkin: 'جه السنتر', referral: 'ترشيح', whatsapp: 'واتساب', facebook: 'فيسبوك', other: 'أخرى' };
  let filter = 'waiting';

  function fmtDate(v) {
    if (!v) return '—';
    const p = String(v).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : String(v);
  }

  function rowHtml(l) {
    const st = STATUS[l.status] || STATUS.new;
    const due = l.overdue
      ? '<span class="lead-due lead-due-late">متأخر ' + esc(l.days_since_contact != null ? '' : '') + '</span>'
      : l.due_today
        ? '<span class="lead-due lead-due-today">المتابعة النهاردة</span>'
        : '';
    return '<tr data-lead="' + esc(l.id) + '">' +
      '<td><strong>' + esc(l.name) + '</strong>' + (l.note ? '<div class="small muted">' + esc(l.note) + '</div>' : '') + '</td>' +
      '<td dir="ltr" class="lead-phone">' + esc(l.phone) + '</td>' +
      '<td class="small">' + esc(SOURCE[l.source] || l.source || '—') + '</td>' +
      '<td><select class="lead-status ' + st.cls + '" data-lead-status="' + esc(l.id) + '">' +
        Object.keys(STATUS).map(function (k) {
          return '<option value="' + k + '"' + (k === l.status ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
        }).join('') + '</select></td>' +
      '<td class="small">' + fmtDate(l.last_contact) + (l.days_since_contact != null ? ' <span class="muted">(' + l.days_since_contact + ' يوم)</span>' : '') + '</td>' +
      '<td><input type="date" class="lead-next" data-lead-next="' + esc(l.id) + '" value="' + esc(l.next_follow_up || '') + '">' + due + '</td>' +
      '<td class="lead-actions">' +
        (l.status === 'enrolled' && l.student_code
          ? '<span class="badge badge-green">طالب ' + esc(l.student_code) + '</span>'
          : '<button type="button" class="btn btn-secondary btn-sm" data-lead-convert="' + esc(l.id) + '">سجّله طالب</button>') +
        '<button type="button" class="link-btn danger" data-lead-delete="' + esc(l.id) + '">حذف</button>' +
      '</td></tr>';
  }

  async function leadsPage() {
    const d = await call('/api/leads');
    const list = (d.leads || []).filter(function (l) {
      if (filter === 'waiting') return l.status !== 'enrolled' && l.status !== 'lost';
      if (filter === 'all') return true;
      return l.status === filter;
    });

    const chip = (key, label, n, tone) => '<button type="button" class="lead-chip' + (filter === key ? ' on' : '') + (tone ? ' ' + tone : '') + '" data-lead-filter="' + key + '">' + label + ' <strong>' + n + '</strong></button>';

    const head = '<div class="page-head"><div><h1>متابعة الطلاب الجدد</h1>' +
      '<p>مين اتصل، مين حضر حصة تجريبية، ومين لسه ما سجّلش. المتابعات المتأخرة بتبان الأول.</p></div>' +
      '<div class="head-actions"><button class="btn btn-primary" data-lead-toggle>+ طالب جديد</button></div></div>';

    const stats = '<div class="lead-stats">' +
      '<div class="lead-stat"><span>في المتابعة</span><strong>' + Number(d.waiting || 0) + '</strong></div>' +
      '<div class="lead-stat lead-stat-warn"><span>متابعة متأخرة</span><strong>' + Number(d.overdue || 0) + '</strong></div>' +
      '<div class="lead-stat"><span>متابعة النهاردة</span><strong>' + Number(d.due_today || 0) + '</strong></div>' +
      '<div class="lead-stat lead-stat-ok"><span>سجّلوا</span><strong>' + Number((d.counts || {}).enrolled || 0) + '</strong></div>' +
      '</div>';

    const form = '<form id="lead-form" class="lead-form" hidden><div class="form-grid">' +
      '<div class="field"><label>اسم الطالب *</label><input name="name" required placeholder="مثال: أحمد محمد"></div>' +
      '<div class="field"><label>تليفون ولي الأمر *</label><input name="phone" required inputmode="tel" placeholder="01xxxxxxxxx"></div>' +
      '<div class="field"><label>اسم ولي الأمر</label><input name="guardian_name" placeholder="اختياري"></div>' +
      '<div class="field"><label>جاي منين</label><select name="source">' +
        Object.keys(SOURCE).map(function (k) { return '<option value="' + k + '">' + SOURCE[k] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>متابعة في</label><input name="next_follow_up" type="date"></div>' +
      '<div class="field"><label>ملاحظة</label><input name="note" placeholder="مثال: عايز مجموعة السبت الصبح"></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary" type="submit">أضف للمتابعة</button>' +
      '<button class="btn btn-ghost" type="button" data-lead-toggle>إلغاء</button></div></form>';

    const chips = '<div class="lead-chips">' +
      chip('waiting', 'لسه في المتابعة', d.waiting || 0) +
      chip('new', 'جديد', (d.counts || {}).new || 0) +
      chip('contacted', 'اتصلنا', (d.counts || {}).contacted || 0) +
      chip('trial', 'حضر تجريبي', (d.counts || {}).trial || 0) +
      chip('enrolled', 'سجّل', (d.counts || {}).enrolled || 0) +
      chip('lost', 'مش مهتم', (d.counts || {}).lost || 0) +
      chip('all', 'الكل', (d.leads || []).length) +
      '</div>';

    const table = list.length
      ? '<div class="table-wrap"><table class="t-leads"><thead><tr><th>الطالب</th><th>التليفون</th><th>جاي منين</th><th>الحالة</th><th>آخر تواصل</th><th>متابعة في</th><th></th></tr></thead><tbody>' +
        list.map(rowHtml).join('') + '</tbody></table></div>'
      : '<div class="empty">' + (filter === 'waiting' ? 'مفيش طلبة جداد في المتابعة دلوقتي. أول ما تسجل واحد هيظهر هنا.' : 'مفيش حد في الحالة دي.') + '</div>';

    return head + stats + form + '<div class="panel">' + chips + table + '</div>';
  }

  async function refresh() {
    const main = document.getElementById('main');
    if (!main || state.page !== 'leads') return;
    main.innerHTML = await leadsPage();
  }

  function toastMsg(text, bad) {
    if (typeof toast === 'function') toast(text, bad);
    else if (typeof showToast === 'function') showToast(text, bad);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target.matches('#lead-form')) return;
    e.preventDefault();
    const f = e.target;
    const payload = {};
    new FormData(f).forEach(function (v, k) { payload[k] = String(v || ''); });
    try {
      const r = await call('/api/leads', { method: 'POST', body: JSON.stringify(payload) });
      toastMsg('اتضاف ' + r.lead.name + ' للمتابعة.');
      await refresh();
    } catch (err) { toastMsg(uiError(err), true); }
  });

  document.addEventListener('click', async function (e) {
    if (e.target.closest('[data-lead-toggle]')) {
      e.preventDefault();
      const f = document.getElementById('lead-form');
      if (f) { f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input[name=name]').focus(); }
      return;
    }
    const chipBtn = e.target.closest('[data-lead-filter]');
    if (chipBtn) {
      e.preventDefault();
      filter = chipBtn.dataset.leadFilter;
      await refresh();
      return;
    }
    const conv = e.target.closest('[data-lead-convert]');
    if (conv) {
      e.preventDefault();
      conv.disabled = true;
      try {
        const r = await call('/api/leads/' + encodeURIComponent(conv.dataset.leadConvert) + '/convert', { method: 'POST', body: '{}' });
        toastMsg('اتعمل ملف طالب لـ ' + r.student.name + ' بكود ' + r.student.code + '. كمّل بياناته من ملف الطالب.');
        await refresh();
      } catch (err) { conv.disabled = false; toastMsg(uiError(err), true); }
      return;
    }
    const del = e.target.closest('[data-lead-delete]');
    if (del) {
      e.preventDefault();
      if (!window.confirm('تحذف الطالب من قايمة المتابعة؟')) return;
      try {
        await call('/api/leads/' + encodeURIComponent(del.dataset.leadDelete), { method: 'DELETE' });
        await refresh();
      } catch (err) { toastMsg(uiError(err), true); }
    }
  });

  document.addEventListener('change', async function (e) {
    const sel = e.target.closest('[data-lead-status]');
    if (sel) {
      try {
        await call('/api/leads/' + encodeURIComponent(sel.dataset.leadStatus), { method: 'POST', body: JSON.stringify({ status: sel.value, touched: true }) });
        await refresh();
      } catch (err) { toastMsg(uiError(err), true); }
      return;
    }
    const next = e.target.closest('[data-lead-next]');
    if (next) {
      try {
        await call('/api/leads/' + encodeURIComponent(next.dataset.leadNext), { method: 'POST', body: JSON.stringify({ next_follow_up: next.value }) });
        await refresh();
      } catch (err) { toastMsg(uiError(err), true); }
    }
  });

  /* the page itself: a sidebar entry plus its own renderer */
  const _renderPage = renderPage;
  renderPage = async function () {
    if (state.page !== 'leads') return _renderPage();
    try {
      shell(await leadsPage());
    } catch (err) {
      shell('<div class="panel"><h2>تعذر تحميل الشاشة</h2><p class="muted">' + esc(uiError(err)) + '</p></div>');
    }
    ensureNav();
  };

  function ensureNav() {
    const list = document.querySelector('.nav-list');
    if (!list || list.querySelector('[data-page=leads]')) return;
    const anchor = list.querySelector('[data-page=groups]') || list.querySelector('[data-page=students]');
    if (!anchor) return;
    const b = document.createElement('button');
    b.className = 'nav-btn';
    b.dataset.page = 'leads';
    b.innerHTML = '<span class="nav-icon">' + anchor.querySelector('.nav-icon').innerHTML + '</span>متابعة الطلاب الجدد';
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
  }

  const _shell = shell;
  shell = function (html) {
    const out = _shell(html);
    ensureNav();
    return out;
  };
})();


;

/* The centre's TV screens: two links the owner can open on the screen in the centre. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SCREENS = [
    { kind: 'attendance', title: 'شاشة الحضور', what: 'نسبة الحضور النهاردة وعدد الغياب — من غير أسماء.' },
    { kind: 'top', title: 'شاشة الأوائل', what: 'أسماء الأوائل وترتيبهم ونسبتهم — من غير غياب ولا فلوس ولا أرقام أولياء أمور.' },
  ];

  function boxHtml(s) {
    return '<div class="tv-link-box"><h3>' + esc(s.title) + '</h3><p class="small muted">' + esc(s.what) + '</p>' +
      '<div class="form-actions" style="margin-top:0">' +
      '<button class="btn btn-secondary" data-action="make-tv" data-kind="' + s.kind + '">هات لينك الشاشة</button>' +
      '<button class="btn btn-ghost" data-action="revoke-tv" data-kind="' + s.kind + '">إلغاء اللينك وإصدار جديد</button>' +
      '</div><p class="small tv-out" id="tv-out-' + s.kind + '" style="margin:12px 0 0;word-break:break-all"></p></div>';
  }

  async function paint() {
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.tv-panel')) return;
    if (!state.user || state.user.role !== 'owner') return;
    const box = document.createElement('div');
    box.innerHTML = '<div class="panel tv-panel"><div class="panel-head"><div><h2>شاشة التلفزيون</h2>' +
      '<p class="small muted">افتح اللينك على شاشة السنتر، وبيتحدث لوحده كل دقيقة. كل لينك بيتفتح لأي حد معاه، فتقدر تلغيه وتطلع واحد جديد في أي وقت — وكل شاشة ليها لينكها لوحده.</p></div></div>' +
      '<div class="tv-links">' + SCREENS.map(boxHtml).join('') + '</div></div>';
    host.appendChild(box.firstElementChild);
  }

  async function show(kind, url, note) {
    const out = document.getElementById('tv-out-' + kind);
    if (out) out.innerHTML = 'لينك الشاشة: <a href="' + esc(url) + '" target="_blank" rel="noopener" dir="ltr">' + esc(url) + '</a>' +
      (note ? '<div class="small muted" style="margin-top:6px">' + esc(note) + '</div>' : '');
    try { await navigator.clipboard.writeText(url); toast('اللينك اتنسخ'); } catch (err) { toast('اللينك جاهز تحت'); }
  }

  document.addEventListener('click', async function (e) {
    const mk = e.target.closest && e.target.closest('[data-action="make-tv"]');
    if (mk) {
      const kind = mk.dataset.kind === 'top' ? 'top' : 'attendance';
      try { await show(kind, (await call('/api/tv-link', { method: 'POST', body: JSON.stringify({ kind: kind }) })).url, ''); }
      catch (err) { toast(uiError(err, 'مش عارف أجيب اللينك'), true); }
      return;
    }
    const rv = e.target.closest && e.target.closest('[data-action="revoke-tv"]');
    if (rv) {
      const kind = rv.dataset.kind === 'top' ? 'top' : 'attendance';
      if (!window.confirm('اللينك القديم بتاع الشاشة دي هيقف عن الشغل على طول. نكمل؟')) return;
      try {
        const r = await call('/api/tv-link/revoke', { method: 'POST', body: JSON.stringify({ kind: kind }) });
        await show(kind, r.url, 'اللينك القديم بقى ملغي — ده لينك جديد.');
      } catch (err) { toast(uiError(err, 'مش عارف ألغي اللينك'), true); }
    }
  });

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();


;

/* Notes and a call log on the student's file: what was said, and what was agreed next. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (iso) => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

  async function paint() {
    if (state.page !== 'student' || !state.studentId) return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.sn-panel')) return;
    let d;
    try { d = await call('/api/students/' + encodeURIComponent(state.studentId) + '/notes'); } catch (e) { return; }
    if (state.page !== 'student') return;
    const rows = (d.notes || []).map((n) => [
      n.kind === 'call' ? '<span class="badge badge-blue">مكالمة</span>' : '<span class="badge badge-gray">ملاحظة</span>',
      esc(when(n.at)),
      esc(n.text) + (n.outcome ? '<div class="small muted">النتيجة: ' + esc(n.outcome) + '</div>' : '') +
        (n.next_follow_up ? '<div class="small muted">متابعة: ' + esc(n.next_follow_up) + '</div>' : ''),
      esc(n.by || ''),
      '<button class="link-btn danger-link" data-del-note="' + esc(n.id) + '">حذف</button>',
    ]);
    const last = d.last_call ? 'آخر مكالمة: ' + esc(when(d.last_call.at)) + ' — ' + esc(d.last_call.text) : 'مفيش مكالمات مسجلة';
    const form = '<form id="note-form"><div class="form-grid">' +
      '<div class="field"><label>النوع</label><select name="kind"><option value="note">ملاحظة</option><option value="call">مكالمة مع ولي الأمر</option></select></div>' +
      '<div class="field"><label>متابعة في تاريخ</label><input name="next_follow_up" type="date"></div>' +
      '<div class="field span-2"><label>اللي اتقال *</label><textarea name="text" required placeholder="مثال: ولي الأمر طلب تأجيل الدفعة لأول الشهر"></textarea></div>' +
      '<div class="field span-2"><label>نتيجة المكالمة (لو مكالمة)</label><input name="outcome" placeholder="مثال: وافق يدفع السبت"></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary">حفظ</button></div></form>';
    const box = document.createElement('div');
    box.innerHTML = '<div class="panel sn-panel"><div class="panel-head"><div><h2>ملاحظات وسجل مكالمات</h2>' +
      '<p class="small muted">' + (d.counts || {}).notes + ' ملاحظة · ' + (d.counts || {}).calls + ' مكالمة · ' + last + '</p></div></div>' +
      table(['النوع', 'التاريخ', 'التفاصيل', 'بواسطة', ''], rows, 'مفيش ملاحظات لسه على الطالب ده.', 't-notes') + form + '</div>';
    host.appendChild(box.firstElementChild);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target || e.target.id !== 'note-form') return;
    e.preventDefault();
    const f = e.target;
    try {
      await call('/api/students/' + encodeURIComponent(state.studentId) + '/notes', { method: 'POST',
        body: JSON.stringify({ kind: f.kind.value, text: f.text.value, outcome: f.outcome.value, next_follow_up: f.next_follow_up.value }) });
      toast('اتحفظت');
      await renderPage();
    } catch (err) { toast(uiError(err, 'مش عارف أحفظ'), true); }
  });

  document.addEventListener('click', async function (e) {
    const del = e.target.closest && e.target.closest('[data-del-note]');
    if (!del) return;
    try {
      await call('/api/students/' + encodeURIComponent(state.studentId) + '/notes?id=' + encodeURIComponent(del.getAttribute('data-del-note')), { method: 'DELETE' });
      toast('اتمسحت');
      await renderPage();
    } catch (err) { toast(uiError(err, 'مش عارف أمسح'), true); }
  });

  const _profile = studentProfilePage;
  studentProfilePage = async function () {
    const html = await _profile();
    setTimeout(paint, 0);
    return html;
  };
})();


;

/* Multiple-choice exams: write the questions once, then the score lands in the record by itself. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* one question per line:  نص السؤال | اختيار | اختيار | اختيار | رقم الاختيار الصح */
  function parseQuestions(text) {
    const out = [];
    String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length < 4) throw new Error('السطر ' + (i + 1) + ': لازم سؤال واختيارين على الأقل ورقم الاختيار الصح.');
      const answer = Number(parts[parts.length - 1]);
      const choices = parts.slice(1, parts.length - 1);
      if (!(answer >= 1 && answer <= choices.length)) throw new Error('السطر ' + (i + 1) + ': رقم الاختيار الصح لازم يكون بين 1 و' + choices.length + '.');
      out.push({ text: parts[0], choices, answer });
    });
    if (!out.length) throw new Error('اكتب سؤال واحد على الأقل.');
    return out;
  }

  async function paint() {
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.exm-panel')) return;
    let d;
    try { d = await call('/api/exams'); } catch (e) { return; }
    if (state.page !== 'reports') return;
    const groups = (d.groups || []).map((g) => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join('');
    const students = (d.students || []).map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' — ' + esc(s.code) + '</option>').join('');
    const exams = (d.exams || []).map((x) => '<option value="' + esc(x.id) + '">' + esc(x.title) + ' · ' + esc(x.group_name) + ' · ' + x.questions + ' سؤال</option>').join('');
    const rows = (d.exams || []).map((x) => [esc(x.title), esc(x.group_name), esc(x.month), String(x.questions),
      '<button class="link-btn" data-take-exam="' + esc(x.id) + '">صحّح طالب</button>']);
    const month = (state.reportMonth || new Date().toISOString().slice(0, 7));
    const html = '<div class="panel exm-panel"><div class="panel-head"><div><h2>امتحانات اختيار من متعدد</h2>' +
      '<p class="small muted">اكتب الأسئلة مرة واحدة، والدرجة بتنزل في سجل الدرجات لوحدها.</p></div></div>' +
      (rows.length ? '<div class="table-wrap" style="margin-bottom:14px">' + table(['الامتحان', 'المجموعة', 'الشهر', 'عدد الأسئلة', ''], rows, '', 't-exams') + '</div>' : '') +
      '<form id="exam-form"><div class="form-grid">' +
      '<div class="field"><label>المجموعة *</label><select name="group_id" required><option value="">اختر المجموعة</option>' + groups + '</select></div>' +
      '<div class="field"><label>اسم الامتحان *</label><input name="title" required placeholder="امتحان الوحدة الأولى"></div>' +
      '<div class="field"><label>الشهر *</label><input name="month" type="month" required value="' + esc(month) + '"></div>' +
      '<div class="field span-2"><label>الأسئلة * — سؤال في كل سطر: النص | اختيار | اختيار | اختيار | رقم الصح</label>' +
      '<textarea name="questions" required placeholder="عاصمة مصر؟ | القاهرة | الإسكندرية | أسوان | 1"></textarea></div>' +
      '</div><div class="form-actions"><button class="btn btn-primary">حفظ الامتحان</button></div></form>' +
      '<div class="divider"></div><form id="exam-grade-form"><div class="form-grid">' +
      '<div class="field"><label>الامتحان</label><select name="exam_id" required>' + (exams || '<option value="">مفيش امتحانات لسه</option>') + '</select></div>' +
      '<div class="field"><label>الطالب</label><select name="student_id" required><option value="">اختر الطالب</option>' + students + '</select></div>' +
      '<div class="field span-2"><label>إجابات الطالب — رقم الاختيار في كل سطر، بالترتيب</label><textarea name="answers" required placeholder="1&#10;2&#10;3"></textarea></div>' +
      '</div><div class="form-actions"><button class="btn btn-secondary">صحّح وسجّل الدرجة</button></div></form></div>';
    const box = document.createElement('div');
    box.innerHTML = html;
    host.appendChild(box.firstElementChild);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target) return;
    if (e.target.id === 'exam-form') {
      e.preventDefault();
      const f = e.target;
      try {
        const questions = parseQuestions(f.questions.value);
        await call('/api/exams', { method: 'POST', body: JSON.stringify({ group_id: f.group_id.value, title: f.title.value, month: f.month.value, questions }) });
        toast('تم حفظ الامتحان');
        await renderPage();
      } catch (err) { toast(uiError(err, 'مش عارف أحفظ الامتحان'), true); }
      return;
    }
    if (e.target.id === 'exam-grade-form') {
      e.preventDefault();
      const f = e.target;
      const answers = String(f.answers.value || '').split('\n').map((l) => l.trim()).filter(Boolean).map(Number);
      try {
        const r = await call('/api/exams/' + encodeURIComponent(f.exam_id.value) + '/submit', { method: 'POST', body: JSON.stringify({ student_id: f.student_id.value, answers }) });
        toast('الدرجة ' + r.correct + ' من ' + r.max + ' (' + r.percentage + '%) — اتسجلت في سجل الدرجات');
        f.answers.value = '';
      } catch (err) { toast(uiError(err, 'مش عارف أصحح'), true); }
    }
  });

  document.addEventListener('click', function (e) {
    const t = e.target.closest && e.target.closest('[data-take-exam]');
    if (!t) return;
    const f = document.getElementById('exam-grade-form');
    if (!f) return;
    f.exam_id.value = t.getAttribute('data-take-exam');
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('اختار الطالب واكتب إجاباته');
  });

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();


;

/* Make-up and one-to-one sessions: what is owed, and what is booked with a time. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const typeLabel = (t) => (t === 'one_to_one' ? 'فردية' : 'تعويض');

  async function makeupsPage() {
    const d = await call('/api/makeups');
    const students = (d.students || []).map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' — ' + esc(s.code) + '</option>').join('');
    const groups = (d.groups || []).map((g) => '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>').join('');
    const owedRows = (d.owed || []).map((r) => [
      '<div class="row-person">' + esc(r.student_name) + '<div class="small muted" dir="ltr">' + esc(r.student_code) + '</div></div>',
      esc(r.group_name), String(r.absences), esc(r.last_absent),
      '<button class="link-btn" data-book-owed="' + esc(r.student_id) + '|' + esc(r.group_id) + '|' + esc(r.absence_date) + '">احجز تعويض</button>',
    ]);
    const bookedRows = (d.booked || []).map((m) => [
      esc(m.student_name) + '<div class="small muted" dir="ltr">' + esc(m.student_code) + '</div>',
      esc(m.group_name),
      typeLabel(m.type),
      esc(m.date) + ' · ' + esc(window.t12(m.time)) + ' (' + m.duration_min + ' د)',
      m.status === 'done' ? '<span class="badge badge-green">اتعملت</span>' : (m.past ? '<span class="badge badge-amber">فاتت</span>' : '<span class="badge badge-blue">محجوزة</span>'),
      '<div class="actions">' + (m.status !== 'done' ? '<button class="link-btn" data-makeup-status="' + esc(m.id) + '|done">تم</button>' : '') +
        '<button class="link-btn danger-link" data-makeup-status="' + esc(m.id) + '|cancelled">إلغاء</button></div>',
    ]);
    const form = '<form id="makeup-form"><div class="form-grid">' +
      '<div class="field"><label>الطالب *</label><select name="student_id" required><option value="">اختر الطالب</option>' + students + '</select></div>' +
      '<div class="field"><label>المجموعة *</label><select name="group_id" required><option value="">اختر المجموعة</option>' + groups + '</select></div>' +
      '<div class="field"><label>نوع الحصة</label><select name="type"><option value="makeup">تعويض غياب</option><option value="one_to_one">حصة فردية</option></select></div>' +
      '<div class="field"><label>المدة (دقيقة)</label><input name="duration_min" type="number" min="15" max="240" value="60"></div>' +
      '<div class="field"><label>التاريخ *</label><input name="date" type="date" required value="' + esc(d.date) + '"></div>' +
      '<div class="field"><label>الوقت *</label><input name="time" type="time" required value="16:00"><span class="small muted time-hint">' + esc(window.t12('16:00')) + '</span></div>' +
      '<div class="field span-2"><label>ملاحظة</label><input name="note" placeholder="مثال: تعويض غياب السبت"></div>' +
      '<input type="hidden" name="absence_date">' +
      '</div><div class="form-actions"><button class="btn btn-primary">حجز الحصة</button></div></form>';
    return pageHead('حصص التعويض والفردية', 'الغياب اللي لسه محتاج تعويض، والحصص المحجوزة بمواعيدها.') +
      panel('محتاجين تعويض (' + (d.owed || []).length + ')', table(['الطالب', 'المجموعة', 'غيابات', 'آخر غياب', ''], owedRows, 'مفيش غياب محتاج تعويض.', 't-owed')) +
      panel('الحصص المحجوزة (' + (d.booked || []).length + ')', table(['الطالب', 'المجموعة', 'النوع', 'الموعد', 'الحالة', 'إجراءات'], bookedRows, 'مفيش حصص محجوزة لسه.', 't-booked')) +
      panel('حجز حصة جديدة', form);
  }

  document.addEventListener('submit', async function (e) {
    if (!e.target || e.target.id !== 'makeup-form') return;
    e.preventDefault();
    const f = e.target;
    const body = {
      student_id: f.student_id.value, group_id: f.group_id.value, type: f.type.value,
      duration_min: Number(f.duration_min.value || 60), date: f.date.value, time: f.time.value,
      note: f.note.value, absence_date: f.absence_date.value || null,
    };
    try {
      await call('/api/makeups', { method: 'POST', body: JSON.stringify(body) });
      toast('تم حجز الحصة');
      await renderPage();
    } catch (err) { toast(uiError(err, 'مش عارف أحجز الحصة'), true); }
  });

  document.addEventListener('click', async function (e) {
    const owed = e.target.closest && e.target.closest('[data-book-owed]');
    if (owed) {
      const [sid, gid, absence] = owed.getAttribute('data-book-owed').split('|');
      const f = document.getElementById('makeup-form');
      if (f) {
        f.student_id.value = sid; f.group_id.value = gid; f.absence_date.value = absence || '';
        f.type.value = 'makeup';
        f.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast('اتظبطت خانة الحجز — اختار التاريخ والوقت');
      }
      return;
    }
    const st = e.target.closest && e.target.closest('[data-makeup-status]');
    if (st) {
      const [id, status] = st.getAttribute('data-makeup-status').split('|');
      try {
        await call('/api/makeups/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ status }) });
        toast(status === 'done' ? 'تم تسجيل الحصة' : 'اتلغى الحجز');
        await renderPage();
      } catch (err) { toast(uiError(err, 'مش عارف أعدّل الحجز'), true); }
    }
  });

  window.makeupsPage = makeupsPage;
})();


;

/* How each teacher's groups are doing: attendance, marks average and collection.
   Sits at the bottom of the reports screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
  const pct = (v) => (v == null ? '—' : v + '%');

  function tone(v) {
    if (v == null) return 'badge-gray';
    return v >= 75 ? 'badge-green' : v >= 50 ? 'badge-amber' : 'badge-red';
  }

  function render(d) {
    const rows = (d.teachers || []).map((t) => '<tr>' +
      '<td><strong>' + esc(t.name) + '</strong>' + (t.subject ? '<div class="small muted">' + esc(t.subject) + '</div>' : '') + '</td>' +
      '<td>' + t.groups + '</td><td>' + t.students + '</td>' +
      '<td><span class="badge ' + tone(t.attendance_pct) + '">' + pct(t.attendance_pct) + '</span><div class="small muted">' + t.attendance_sessions + ' تسجيل</div></td>' +
      '<td><span class="badge ' + tone(t.marks_pct) + '">' + pct(t.marks_pct) + '</span><div class="small muted">' + t.marks_count + ' درجة</div></td>' +
      '<td><span class="badge ' + tone(t.collection_pct) + '">' + pct(t.collection_pct) + '</span><div class="small muted">' + money(t.paid) + ' من ' + money(t.billed) + '</div></td>' +
      '<td>' + (t.unpaid ? money(t.unpaid) : '—') + '</td>' +
      '</tr>').join('');
    return '<div class="panel tp-panel"><div class="panel-head"><div><h2>أداء المعلمين</h2>' +
      '<p class="small muted">آخر ' + esc(d.days) + ' يوم · نسبة الحضور، متوسط درجات مجموعاته، ونسبة التحصيل</p></div></div>' +
      (rows ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>المعلم</th><th>المجموعات</th><th>الطلاب</th><th>الحضور</th><th>متوسط الدرجات</th><th>التحصيل</th><th>متبقي</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">مفيش معلمين عليهم بيانات لسه.</div>') + '</div>';
  }

  async function paint() {
    if (state.page !== 'reports') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.tp-panel')) return;
    let data;
    try { data = await call('/api/teachers/performance'); } catch (e) { return; }
    if (state.page !== 'reports') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.tp-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    host.appendChild(box.firstElementChild);
  }

  const _reports = reportsPage;
  reportsPage = async function () {
    const html = await _reports();
    setTimeout(paint, 0);
    return html;
  };
})();


;

/* The secretary's board: who was absent today, who owes money, and which
   make-up sessions are still owed. Sits under today's sessions on the home screen.
   Every absence carries a «متابعة» follow-up that lands in the student's call log. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
  const MAX = 6;

  function who(r, sub) {
    return '<div style="min-width:0"><strong>' + esc(r.name) + '</strong>' +
      '<div class="small muted" dir="ltr">' + esc(r.code || '') + (sub ? ' · ' + esc(sub) : '') + '</div></div>';
  }

  function when(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const sameDay = d.toDateString() === new Date().toDateString();
    const t = window.t12 ? window.t12(iso) : '';
    return sameDay ? t : ((window.fmtDate ? window.fmtDate(iso) : '') + ' ' + t).trim();
  }

  function waNumber(phone) {
    const digits = String(phone || '').replace(/[^0-9]/g, '');
    return digits.indexOf('0') === 0 ? '20' + digits.slice(1) : digits;
  }

  // The follow-up state of one row: no number, already followed up, or the button.
  function followCell(r, about, groupName) {
    if (!r.guardian_phone) {
      return '<span class="small muted follow-nophone" style="white-space:nowrap">مفيش رقم ولي أمر</span>';
    }
    const f = r.follow_up;
    if (f) {
      const text = String(f.text || f.outcome || '').replace(/\s+/g, ' ').trim();
      const short = text.length > 60 ? text.slice(0, 60) + '…' : text;
      return '<span class="badge badge-green" style="white-space:nowrap">اتتابع</span>' +
        '<span class="small muted follow-done" title="' + esc(text) + '">' + esc(short) +
        (f.at ? ' · ' + esc(when(f.at)) : '') + '</span>';
    }
    return '<button type="button" class="btn btn-secondary btn-sm follow-btn" data-follow-id="' + esc(r.student_id) +
      '" data-follow-name="' + esc(r.name) + '" data-follow-phone="' + esc(r.guardian_phone) +
      '" data-follow-guardian="' + esc(r.guardian_name || '') + '" data-follow-group="' + esc(groupName || '') +
      '" data-follow-about="' + esc(about || '') + '">متابعة</button>';
  }

  function col(title, tone, count, rows, empty) {
    const shown = rows.slice(0, MAX).map((r) => '<div class="tb-row">' + r + '</div>').join('');
    const more = rows.length > MAX ? '<p class="small muted" style="margin:8px 0 0">و' + (rows.length - MAX) + ' كمان</p>' : '';
    return '<div style="flex:1 1 240px;min-width:0">' +
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span class="badge ' + tone + '">' + count + '</span><strong style="font-size:13px">' + title + '</strong></div>' +
      (shown || '<p class="small muted" style="margin:0">' + empty + '</p>') + more + '</div>';
  }

  function render(d) {
    const c = d.counts || {};
    const absRows = (d.absences || []).map((r) => who(r, r.group_name) + followCell(r, d.date, r.group_name));
    const dueRows = (d.dues || []).map((r) => who(r, r.invoices + ' فاتورة') + '<strong style="white-space:nowrap">' + money(r.balance) + '</strong>');
    const mkRows = (d.makeups || []).map((r) => who(r, r.group_name) + followCell(r, r.last_absent, r.group_name));
    const streakRows = (d.streaks || []).map((r) => who(r, r.group_name) + followCell(r, r.last_absent, r.group_name));
    const quiet = !c.absences && !c.dues && !c.makeups && !c.streaks;
    return '<div class="panel ren-panel"><div class="ses-head"><div><h3>لوحة النهاردة</h3>' +
      '<p class="small muted">' + (quiet ? 'مفيش حاجة محتاجة تدخّل منك النهاردة' :
        'غياب ' + (c.absences || 0) + ' · متأخرات ' + (c.dues || 0) + ' طالب بـ ' + money(c.dues_total) + ' · تعويض مستحق ' + (c.makeups || 0) + (c.streaks ? ' · ' + c.streaks + ' غياب متكرر' : '')) + '</p></div>' +
      (quiet ? '<div class="ses-done">كله تمام</div>' : '<div class="ses-alert"><span class="ses-dot"></span>محتاج متابعة</div>') + '</div>' +
      '<div style="display:flex;gap:22px;flex-wrap:wrap">' +
      col('غياب النهاردة', 'badge-red', c.absences || 0, absRows, 'مفيش غياب متسجل النهاردة') +
      col('متأخرات', 'badge-amber', c.dues || 0, dueRows, 'مفيش متأخرات') +
      col('حصص تعويض مستحقة', 'badge-blue', c.makeups || 0, mkRows, 'مفيش تعويضات مستحقة') +
      col('غياب متكرر', 'badge-red', c.streaks || 0, streakRows, 'مفيش حد غايب 3 مرات ورا بعض') +
      '</div></div>';
  }

  async function paint(force) {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main) return;
    if (!force && main.querySelector('.tb-panel')) return;
    let data;
    try { data = await call('/api/today-board'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host) return;
    let box = host.querySelector('.tb-panel');
    if (box) { box.innerHTML = render(data); return; }
    box = document.createElement('div');
    box.className = 'tb-panel';
    box.innerHTML = render(data);
    const anchor = host.querySelector('.ren-panel');
    if (anchor) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else host.appendChild(box);
  }

  // One flow: the call, then the outcome, saved as a call entry on the student.
  function followUpModal(btn) {
    const d = btn.dataset;
    const name = d.followName || '';
    const phone = d.followPhone || '';
    const guardian = d.followGuardian || 'ولي الأمر';
    const group = d.followGroup || '';
    const about = d.followAbout || '';
    const wa = 'https://wa.me/' + waNumber(phone) + '?text=' +
      encodeURIComponent('السلام عليكم ' + guardian + '، بنطمن على ' + name +
        (group ? ' في ' + group : '') + '. عايزين نعرف لو في حاجة ونسجل السبب.');
    const body =
      '<div class="notice">' + esc(name) + (group ? ' — ' + esc(group) : '') +
      '<br>اتغاب عن حصة ' + (window.fmtDate ? esc(window.fmtDate(about)) : esc(about)) + '</div>' +
      '<div class="follow-contact">' +
      '<a class="btn btn-primary" href="tel:' + esc(phone) + '" dir="ltr">' + esc(phone) + '</a>' +
      '<a class="btn btn-secondary" href="' + esc(wa) + '" target="_blank" rel="noopener">واتساب</a>' +
      '<span class="small muted">' + esc(guardian) + '</span>' +
      '</div>' +
      '<form id="followup-form"><input type="hidden" name="about" value="' + esc(about) + '">' +
      '<div class="field"><label>نتيجة المتابعة *</label>' +
      '<textarea name="text" required rows="3" placeholder="اتصلت، ولي الأمر قال إنه كان تعبان وهيتعوض"></textarea></div>' +
      '<p class="small muted" style="margin:6px 0 0">بتتسجل في ملف الطالب تحت «ملاحظات وسجل مكالمات».</p></form>';
    window.modal('متابعة غياب', body,
      '<button class="btn btn-ghost" data-action="close-modal">إلغاء</button>' +
      '<button class="btn btn-primary" data-followup-save>حفظ المتابعة</button>');
  }

  let pendingStudentId = '';
  async function saveFollowUp() {
    const form = document.getElementById('followup-form');
    if (!form) return;
    const text = String(form.text.value || '').trim();
    if (!text) { window.toast('اكتب نتيجة المتابعة الأول.', true); return; }
    const saveBtn = document.querySelector('[data-followup-save]');
    if (saveBtn) saveBtn.disabled = true;
    try {
      await call('/api/students/' + encodeURIComponent(pendingStudentId) + '/notes', {
        method: 'POST',
        body: JSON.stringify({ kind: 'call', text: text, about: form.about.value || '' }),
      });
      window.closeModal();
      window.toast('اتسجلت المتابعة في ملف الطالب');
      await paint(true);
    } catch (e) {
      window.toast(uiError(e, 'تعذر حفظ المتابعة.'), true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-follow-id]');
    if (open) { pendingStudentId = open.dataset.followId; followUpModal(open); return; }
    if (e.target.closest('[data-followup-save]')) saveFollowUp();
  });

  const _dashboard = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboard();
    setTimeout(paint, 0);
    return html;
  };
})();


;

/* "كشف حساب" button on the student file: opens the parent statement page. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});

  document.addEventListener('click', async function (e) {
    const btn = e.target.closest('[data-statement-open]');
    if (!btn) return;
    e.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const r = await call('/api/report-link', { method: 'POST', body: JSON.stringify({ student_id: btn.dataset.statementOpen }) });
      const url = r.statementUrl || (r.url || '').replace('/r/', '/s/');
      if (!url) throw new Error('تعذر إنشاء رابط الكشف.');
      window.open(url, '_blank', 'noopener');
      if (typeof toast === 'function') toast('كشف الحساب اتفتح في تاب جديد. تقدر تطبعه أو تحفظه PDF.');
    } catch (err) {
      if (typeof toast === 'function') toast(uiError(err), true);
    } finally {
      btn.disabled = false;
    }
  });

  const _profile = studentProfilePage;
  studentProfilePage = async function () {
    const html = await _profile();
    setTimeout(function () {
      if (state.page !== 'student' || !state.studentId) return;
      const head = document.querySelector('.head-actions');
      if (!head || head.querySelector('[data-statement-open]')) return;
      const b = document.createElement('button');
      b.className = 'btn btn-secondary';
      b.dataset.statementOpen = state.studentId;
      b.textContent = 'كشف حساب';
      head.appendChild(b);
    }, 0);
    return html;
  };
})();


;

/* One group, opened from the groups table: who is in it, where each student
   stands on money, and the buttons that issue the invoice and take the payment
   right there. The state is read from the invoice, never typed by hand:
   مدفوع، دفع جزء من المبلغ (with what is left)، لم يدفع، أو مفيش فاتورة. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t12 = window.t12 || ((v) => String(v || ''));
  const money = (n) => Number(n || 0).toLocaleString('en-US');
  const say = (m, bad) => { try { if (window.toast) window.toast(m, !!bad); } catch (e) { /* no toast */ } };

  let data = null;
  let filter = 'all';
  let dialog = null; // { kind: 'pay'|'invoice'|'bulk', row, ids }
  let busy = false;

  function host() {
    let h = document.getElementById('gv-host');
    if (!h) {
      h = document.createElement('div');
      h.id = 'gv-host';
      document.body.appendChild(h);
    }
    return h;
  }

  function close() {
    const h = document.getElementById('gv-host');
    if (h) h.innerHTML = '';
    data = null;
    dialog = null;
    document.documentElement.classList.remove('gv-open');
  }

  const monthLabel = () => {
    const d = new Date();
    return d.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long' }) + ' ' + d.getFullYear();
  };
  const defaultPeriod = (row) => (row && row.cycle !== 'monthly'
    ? 'باقة ' + (row.sessions_bought || 8) + ' حصص — ' + monthLabel()
    : 'اشتراك ' + monthLabel());
  const todayISO = () => new Date().toISOString().slice(0, 10);

  function moneyLine(row) {
    const lateNote = row.late ? ' · <span class="gv-late-note">متأخر ' + row.days_late + ' يوم</span>' : '';
    if (row.state === 'paid') {
      return 'دفع ' + money(row.paid_amount || row.invoice_amount) + ' ج.م' + (row.period ? ' · ' + esc(row.period) : '') + (row.paid_at ? ' · ' + esc(row.paid_at) : '');
    }
    if (row.state === 'partial') {
      return 'دفع ' + money(row.paid_amount) + ' من ' + money(row.invoice_amount) + ' ج.م · <b>فاضل ' + money(row.remaining) + ' ج.م</b>' + lateNote;
    }
    if (row.state === 'unpaid') {
      return 'المطلوب <b>' + money(row.remaining) + ' ج.م</b>' + (row.period ? ' · ' + esc(row.period) : '') + lateNote;
    }
    return 'مفيش فاتورة على المجموعة دي';
  }

  function sessionsLine(row) {
    if (row.cycle !== 'monthly' && row.sessions_bought != null) {
      if (row.sessions_used > row.sessions_bought) {
        return 'حضر ' + row.sessions_used + ' حصة · الباقة (' + row.sessions_bought + ') خلصت';
      }
      return 'حضر ' + row.sessions_used + ' من ' + row.sessions_bought + ' حصة' + (row.remaining_sessions ? ' · باقي ' + row.remaining_sessions : '');
    }
    return 'حضر ' + row.attended_month + ' حصة الشهر ده' + (row.absent_month ? ' · غاب ' + row.absent_month : '');
  }

  function actionBtn(row) {
    if (!data || !data.can_manage || row.state === 'paid') return '';
    const label = row.state === 'none' ? 'فاتورة' : 'تحصيل';
    const kind = row.state === 'none' ? 'invoice' : 'pay';
    return '<button type="button" class="gv-act" data-gv-act="' + kind + '" data-gv-student="' + esc(row.id) + '">' + label + '</button>';
  }

  function studentRow(row) {
    return '<li class="gv-row gv-r-' + row.state + '">' +
      '<div class="gv-top">' +
        '<div class="gv-who"><strong>' + esc(row.name) + '</strong>' +
          '<span class="small muted" dir="ltr">' + esc(row.code) + '</span>' +
          (row.guardian_phone ? '<span class="small muted gv-phone" dir="ltr">' + esc(row.guardian_phone) + '</span>' : '') +
        '</div>' +
        '<span class="gv-badge gv-' + row.state + '">' + esc(row.label.split(' — ')[0]) + '</span>' +
      '</div>' +
      '<div class="gv-line">' + moneyLine(row) + '</div>' +
      '<div class="gv-line small muted">' + sessionsLine(row) + '</div>' +
      (row.last_followup ? '<div class="gv-line small muted gv-fu-last">آخر متابعة: ' + esc(dayShort(row.last_followup.at)) + ' · ' + esc(FU_LABELS[row.last_followup.result] || '') + '</div>' : '') +
      '<div class="gv-acts">' + actionBtn(row) +
        '<button type="button" class="gv-act gv-act-file" data-gv-act="profile" data-gv-student="' + esc(row.id) + '">ملف</button>' +
        ((row.absent_month > 0 || row.followup_count > 0)
          ? '<button type="button" class="gv-act gv-act-file" data-gv-act="follow" data-gv-student="' + esc(row.id) + '">متابعة</button>'
          : '') +
      '</div>' +
      '</li>';
  }

  const STATUS_AR = { present: 'حاضر', absent: 'غايب', late: 'متأخر', excused: 'غياب بعذر' };
  const FU_LABELS = { answered: 'ردّ', no_answer: 'مردش', promise: 'وعد', wrong_number: 'الرقم غلط' };
  const FU_ORDER = ['answered', 'no_answer', 'promise', 'wrong_number'];

  function followHtml(d) {
    const r = d.row;
    const items = d.items || [];
    const picks = FU_ORDER.map(function (k, i) {
      return '<label class="gv-fu-pick"><input type="radio" name="gv-result" value="' + k + '"' + (i === 0 ? ' checked' : '') + '> <span>' + esc(FU_LABELS[k]) + '</span></label>';
    }).join('');
    const history = items.length
      ? items.map(function (f) {
          return '<li><span>' + esc(dayShort(f.at)) + (f.note ? ' · ' + esc(f.note) : '') + '</span><b>' + esc(FU_LABELS[f.result] || '') + '</b></li>';
        }).join('')
      : '<li class="gv-pf-empty">مفيش متابعات مسجلة قبل كده</li>';
    return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
      '<h3>متابعة ولي أمر ' + esc(r.name) + '</h3>' +
      '<p class="small muted">' + (r.guardian_phone ? 'الرقم: <span dir="ltr">' + esc(r.guardian_phone) + '</span> · ' : '') +
        (function () {
          const n = r.absent_month || 0;
          const word = n === 1 ? 'حصة واحدة' : n === 2 ? 'حصتين' : n + ' حصص';
          return 'غاب ' + word + ' الشهر ده';
        })() + '</p>' +
      '<div class="gv-fu-picks">' + picks + '</div>' +
      '<label class="gv-field"><span>ملاحظة (اختياري)</span><input id="gv-follow-note" placeholder="اتكلمت معاه ووعد يبعت بكرة"></label>' +
      '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>تسجيل المتابعة</button>' +
      '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
      '<div class="gv-pf-sec"><h4>آخر المتابعات</h4><ul class="gv-pf-list">' + history + '</ul></div>' +
      '</form></div>';
  }

  async function openFollow(sid) {
    if (!data) return;
    const row = data.students.find(function (r) { return r.id === sid; }) || null;
    if (!row) return;
    dialog = { kind: 'follow', row: row, items: [] };
    render();
    try {
      const res = await call('/api/followups/' + encodeURIComponent(data.group.id) + '/' + encodeURIComponent(sid));
      if (dialog && dialog.kind === 'follow') { dialog.items = (res && res.items) || []; render(); }
    } catch (e) { /* the list is optional; the form still works */ }
  }
  function dayShort(iso) {
    const d = new Date(String(iso || '').slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return String(iso || '');
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }

  function profileHtml(p) {
    const s = p.student;
    const a = p.attendance;
    const m = p.money;
    const listRow = (label, value, cls) => '<li><span>' + label + '</span><b class="' + (cls || '') + '">' + value + '</b></li>';
    const recent = a.recent.length
      ? a.recent.map((h) => listRow(esc(dayShort(h.date)), esc(STATUS_AR[h.status] || h.status), 'gv-st-' + h.status)).join('')
      : '<li class="gv-pf-empty">مفيش حصص مسجلة</li>';
    const absences = a.absences.length
      ? a.absences.map((h) => listRow(esc(dayShort(h.date)), esc(STATUS_AR[h.status] || ''), 'gv-st-' + h.status)).join('')
      : '<li class="gv-pf-empty">مفيش غياب — منتظم</li>';
    const grades = p.grades.length
      ? p.grades.map((g) => listRow(esc(g.title) + (g.month ? ' · ' + esc(g.month) : ''),
          esc(String(g.score)) + ' / ' + esc(String(g.max_score)))).join('')
      : '<li class="gv-pf-empty">مفيش درجات في المجموعة دي</li>';
    const invoices = m.invoices.length
      ? m.invoices.map((i) => listRow(esc(i.period || i.number) + (i.late ? ' · <span class="gv-late-note">متأخرة</span>' : ''),
          i.open ? 'فاضل ' + money(i.balance) : 'مدفوعة', i.open ? 'gv-st-unpaid' : '')).join('')
      : '<li class="gv-pf-empty">مفيش فواتير على المجموعة دي</li>';
    const row = dialog.row;
    const actBtn = (p.can_manage && row && row.state !== 'paid')
      ? '<button type="button" class="btn btn-primary" data-gv-act="' + (row.state === 'none' ? 'invoice' : 'pay') +
        '" data-gv-student="' + esc(row.id) + '">' +
        (row.state === 'none' ? 'إصدار فاتورة' : 'تحصيل ' + money(row.remaining) + ' ج.م') + '</button>'
      : '';
    return '<div class="gv-modal-back" data-gv-dialog-back><div class="gv-modal gv-profile" role="dialog" aria-label="ملف الطالب">' +
      '<div class="gv-pf-head">' +
        '<div><h3>' + esc(s.name) + '</h3><div class="small muted" dir="ltr">' + esc(s.code) + '</div></div>' +
        (s.guardian_phone ? '<a class="btn btn-secondary btn-sm" href="tel:' + esc(s.guardian_phone) + '">اتصال بولي الأمر</a>' : '') +
      '</div>' +
      '<div class="gv-pf-sub small muted">' + esc(p.group.name) + ' · ' + esc(p.group.days_label) +
        ' · ' + t12(p.group.starts_at) + ' – ' + t12(p.group.ends_at) +
        (p.group.teacher_name ? ' · م. ' + esc(p.group.teacher_name) : '') +
        (s.guardian_name ? ' · ولي الأمر: ' + esc(s.guardian_name) : '') + '</div>' +
      '<div class="gv-pf-nums">' +
        '<div><b>' + a.present + '</b><span>حضر</span></div>' +
        '<div class="bad"><b>' + a.absent + '</b><span>غاب</span></div>' +
        '<div><b>' + a.late + '</b><span>تأخر</span></div>' +
        '<div><b>' + a.excused + '</b><span>بعذر</span></div>' +
        (a.rate != null ? '<div><b>' + a.rate + '%</b><span>نسبة الحضور</span></div>' : '') +
      '</div>' +
      '<div class="gv-pf-sec"><h4>آخر الحصص</h4><ul class="gv-pf-list">' + recent + '</ul></div>' +
      '<div class="gv-pf-sec"><h4>الغياب</h4><ul class="gv-pf-list">' + absences + '</ul></div>' +
      '<div class="gv-pf-sec"><h4>الدرجات</h4><ul class="gv-pf-list">' + grades + '</ul></div>' +
      '<div class="gv-pf-sec"><h4>الفلوس في المجموعة دي</h4>' +
        '<div class="gv-pf-money">' +
          '<span>اتحسب <b>' + money(m.billed) + '</b></span>' +
          '<span>اتدفع <b>' + money(m.paid) + '</b></span>' +
          '<span' + (m.open ? ' class="bad"' : '') + '>فاضل <b>' + money(m.open) + '</b></span>' +
        '</div>' +
        '<ul class="gv-pf-list">' + invoices + '</ul>' +
        (m.payments.length ? '<div class="small muted" style="margin-top:8px">آخر دفعة: ' + esc(dayShort(m.payments[0].at)) +
          ' · ' + money(m.payments[0].amount) + ' ج.م' + (m.payments[0].receipt ? ' · إيصال ' + esc(m.payments[0].receipt) : '') + '</div>' : '') +
      '</div>' +
      '<div class="gv-modal-foot">' + actBtn +
        '<button type="button" class="btn btn-ghost" data-gv-dialog-close>رجوع</button>' +
      '</div>' +
    '</div></div>';
  }

  async function openProfile(sid) {
    if (!data) return;
    dialog = { kind: 'loading' };
    render();
    try {
      const p = await call('/api/group-student/' + encodeURIComponent(data.group.id) + '/' + encodeURIComponent(sid));
      dialog = { kind: 'profile', profile: p, row: data.students.find((r) => r.id === sid) || null };
      render();
    } catch (e) {
      dialog = null;
      render();
      say(uiError(e, 'تعذر فتح ملف الطالب'), true);
    }
  }

  function dialogHtml() {
    if (!dialog) return '';
    if (dialog.kind === 'loading') {
      return '<div class="gv-modal-back" data-gv-dialog-back><div class="gv-modal"><h3>بفتح ملف الطالب…</h3></div></div>';
    }
    if (dialog.kind === 'profile') return profileHtml(dialog.profile);
    if (dialog.kind === 'follow') return followHtml(dialog);
    const g = data.group;
    const method = '<select id="gv-method"><option value="cash">نقدي</option><option value="instapay">إنستاباي</option>' +
      '<option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="other">أخرى</option></select>';
    if (dialog.kind === 'pay') {
      const r = dialog.row;
      return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
        '<h3>تحصيل من ' + esc(r.name) + '</h3>' +
        '<p class="small muted">فاضل عليه ' + money(r.remaining) + ' ج.م' + (r.period ? ' · ' + esc(r.period) : '') + '</p>' +
        '<label class="gv-field"><span>المبلغ المسدد (جنيه)</span><input id="gv-amount" type="number" min="1" max="' + r.remaining + '" step="1" value="' + r.remaining + '" required></label>' +
        '<label class="gv-field"><span>طريقة الدفع</span>' + method + '</label>' +
        '<label class="gv-field"><span>ملاحظة</span><input id="gv-note" placeholder="اختياري"></label>' +
        '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>تسجيل الدفعة</button>' +
        '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
        '</form></div>';
    }
    if (dialog.kind === 'invoice') {
      const r = dialog.row;
      const amount = r.remaining || g.default_fee || 0;
      return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
        '<h3>فاتورة لـ ' + esc(r.name) + '</h3>' +
        '<label class="gv-field"><span>المبلغ (جنيه)</span><input id="gv-amount" type="number" min="1" step="1" value="' + amount + '" required></label>' +
        '<label class="gv-field"><span>عن</span><input id="gv-period" value="' + esc(defaultPeriod(r)) + '" required></label>' +
        '<label class="gv-field"><span>تاريخ الاستحقاق</span><input id="gv-due" type="date" value="' + todayISO() + '" required></label>' +
        '<label class="gv-check"><input type="checkbox" id="gv-paynow" checked> <span>سجّل الدفع كامل الآن</span></label>' +
        '<label class="gv-field" id="gv-method-wrap"><span>طريقة الدفع</span>' + method + '</label>' +
        '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>إصدار الفاتورة</button>' +
        '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
        '</form></div>';
    }
    // bulk: everyone in the group with no invoice for this period
    const rows = data.students.filter((r) => dialog.ids.indexOf(r.id) >= 0);
    const total = rows.reduce((a, r) => a + (Number(r.remaining) || Number(g.default_fee) || 0), 0);
    return '<div class="gv-modal-back" data-gv-dialog-back><form class="gv-modal" id="gv-form">' +
      '<h3>فواتير لـ ' + rows.length + ' طالب</h3>' +
      '<p class="small muted">الإجمالي ' + money(total) + ' ج.م — ' + esc(defaultPeriod(rows[0])) + '</p>' +
      '<ul class="gv-bulk">' + rows.map((r) => '<li><label class="gv-check"><input type="checkbox" class="gv-bulk-pick" value="' + esc(r.id) + '" checked> <span>' + esc(r.name) + '</span></label>' +
        '<input class="gv-bulk-amount" data-for="' + esc(r.id) + '" type="number" min="1" step="1" value="' + (Number(r.remaining) || Number(g.default_fee) || 0) + '"></li>').join('') + '</ul>' +
      '<label class="gv-check"><input type="checkbox" id="gv-paynow"> <span>سجّل الدفع كامل الآن للكل</span></label>' +
      '<label class="gv-field" id="gv-method-wrap"><span>طريقة الدفع</span>' + method + '</label>' +
      '<div class="gv-modal-foot"><button type="submit" class="btn btn-primary"' + (busy ? ' disabled' : '') + '>إصدار الفواتير</button>' +
      '<button type="button" class="btn btn-ghost" data-gv-dialog-close>إلغاء</button></div>' +
      '</form></div>';
  }

  function render() {
    if (!data) return;
    const g = data.group;
    const t = data.totals;
    const shown = data.students.filter((r) => filter === 'all' || r.state === filter);
    const tabs = [['all', 'الكل', t.students], ['unpaid', 'لم يدفع', t.unpaid], ['partial', 'دفع جزء', t.partial], ['paid', 'مدفوع', t.paid], ['none', 'مفيش فاتورة', t.none]];
    const tabHtml = tabs.map(([k, label, n]) =>
      '<button type="button" class="gv-tab' + (filter === k ? ' active' : '') + '" data-gv-filter="' + k + '">' + label + ' <b>' + n + '</b></button>').join('');
    const info = [
      g.subject ? esc(g.subject) : '', g.grade ? esc(g.grade) : '', g.teacher_name ? 'م. ' + esc(g.teacher_name) : '',
      (g.days_label ? esc(g.days_label) + ' · ' : '') + t12(g.starts_at) + ' – ' + t12(g.ends_at),
      g.room ? (/^قاعة/.test(g.room) ? esc(g.room) : 'قاعة ' + esc(g.room)) : '', 'الاشتراك ' + money(g.default_fee) + ' ج.م',
      g.billing_cycle === 'monthly' ? 'تحصيل شهري' : 'باقة حصص',
    ].filter(Boolean);
    const withoutInvoice = data.students.filter((r) => r.state === 'none');

    host().innerHTML =
      '<div class="gv-sheet" role="dialog" aria-modal="true" aria-label="تفاصيل المجموعة">' +
        '<div class="gv-head">' +
          '<button type="button" class="gv-close" data-gv-close aria-label="إغلاق">✕</button>' +
          '<div class="gv-title"><h2>' + esc(g.name) + '</h2><div class="small muted">' + info.join(' · ') + '</div></div>' +
        '</div>' +
        '<div class="gv-body">' +
          '<div class="gv-stats">' +
            '<div class="gv-stat"><b>' + t.students + '</b><span>طالب</span></div>' +
            '<div class="gv-stat gv-s-paid"><b>' + t.paid + '</b><span>مدفوع</span></div>' +
            '<div class="gv-stat gv-s-partial"><b>' + t.partial + '</b><span>دفع جزء</span></div>' +
            '<div class="gv-stat gv-s-unpaid"><b>' + t.unpaid + '</b><span>لم يدفع</span></div>' +
          '</div>' +
          '<div class="gv-money">' +
            '<span>فاضل على المجموعة <b>' + money(t.open_amount) + ' ج.م</b></span>' +
            (t.overdue_amount ? '<span class="gv-late-note">متأخر <b>' + money(t.overdue_amount) + ' ج.م</b></span>' : '') +
            '<span>محصّل الشهر <b>' + money(t.collected_month) + ' ج.م</b></span>' +
          '</div>' +
          (data.can_manage && withoutInvoice.length
            ? '<button type="button" class="gv-bulk-btn" data-gv-act="bulk">فاتورة للكل — ' + withoutInvoice.length + ' طالب من غير فاتورة</button>'
            : '') +
          '<div class="gv-tabs">' + tabHtml + '</div>' +
          (shown.length ? '<ul class="gv-list">' + shown.map(studentRow).join('') + '</ul>'
            : '<div class="empty">مفيش طلاب في الحالة دي.</div>') +
        '</div>' +
      '</div>' + dialogHtml();
    document.documentElement.classList.add('gv-open');
  }

  async function refresh() {
    if (!data) return;
    const id = data.group.id;
    data = await call('/api/group-overview/' + encodeURIComponent(id));
    dialog = null;
    render();
  }

  async function submit(form) {
    if (busy) return;
    if (dialog && dialog.kind === 'follow') {
      const picked = form.querySelector('input[name="gv-result"]:checked');
      if (!picked) { say('اختار نتيجة المتابعة', true); return; }
      const note = ((form.querySelector('#gv-follow-note') || {}).value || '').trim();
      busy = true;
      try {
        await call('/api/followups', { method: 'POST', body: JSON.stringify({
          group_id: data.group.id, student_id: dialog.row.id, result: picked.value, note: note }) });
        say('اتسجلت المتابعة');
        await refresh();
      } catch (e) {
        say(uiError(e, 'تعذر تسجيل المتابعة'), true);
      }
      busy = false;
      return;
    }
    const amount = Number((form.querySelector('#gv-amount') || {}).value || 0);
    const methodEl = form.querySelector('#gv-method');
    const method = methodEl ? methodEl.value : 'cash';
    const note = ((form.querySelector('#gv-note') || {}).value || '').trim();
    busy = true;
    try {
      if (dialog.kind === 'pay') {
        const r = dialog.row;
        const res = await call('/api/finance/payments', { method: 'POST', body: JSON.stringify({ invoice_id: r.invoice_id, amount, method, note }) });
        say('تم تسجيل الدفعة · إيصال ' + (res.receipt_no || ''));
      } else if (dialog.kind === 'invoice') {
        const r = dialog.row;
        const period = form.querySelector('#gv-period').value.trim();
        const due = form.querySelector('#gv-due').value || todayISO();
        const payNow = form.querySelector('#gv-paynow').checked;
        const inv = await call('/api/finance/invoices', { method: 'POST', body: JSON.stringify({
          student_id: r.id, group_id: data.group.id, period_label: period, due_date: due,
          items: [{ kind: 'subscription', label: period, amount }],
        }) });
        if (payNow) {
          await call('/api/finance/payments', { method: 'POST', body: JSON.stringify({ invoice_id: inv.id, amount, method, note }) });
          say('فاتورة ' + inv.number + ' ودفعة ' + money(amount) + ' ج.م');
        } else {
          say('فاتورة ' + inv.number + ' اتصدرت');
        }
      } else if (dialog.kind === 'bulk') {
        const picks = [...form.querySelectorAll('.gv-bulk-pick')].filter((c) => c.checked).map((c) => c.value);
        const payNow = form.querySelector('#gv-paynow').checked;
        let made = 0;
        for (const sid of picks) {
          const amtEl = form.querySelector('.gv-bulk-amount[data-for="' + sid + '"]');
          const amt = Number((amtEl || {}).value || 0);
          if (!(amt > 0)) continue;
          const row = data.students.find((x) => x.id === sid) || {};
          const period = defaultPeriod(row);
          const inv = await call('/api/finance/invoices', { method: 'POST', body: JSON.stringify({
            student_id: sid, group_id: data.group.id, period_label: period, due_date: todayISO(),
            items: [{ kind: 'subscription', label: period, amount: amt }],
          }) });
          made += 1;
          if (payNow) {
            await call('/api/finance/payments', { method: 'POST', body: JSON.stringify({ invoice_id: inv.id, amount: amt, method }) });
          }
        }
        say('اتعملت ' + made + ' فاتورة' + (payNow ? ' واتسجل دفعها' : ''));
      }
      await refresh();
    } catch (e) {
      say(uiError(e, 'تعذر تنفيذ العملية'), true);
      busy = false;
      return;
    }
    busy = false;
  }

  async function open(id) {
    host().innerHTML = '<div class="gv-sheet"><div class="gv-head"><div class="gv-title"><h2>بفتح المجموعة…</h2></div></div></div>';
    try {
      data = await call('/api/group-overview/' + encodeURIComponent(id));
      filter = 'all';
      dialog = null;
      render();
    } catch (e) {
      host().innerHTML = '<div class="gv-sheet"><div class="gv-head"><button type="button" class="gv-close" data-gv-close aria-label="إغلاق">✕</button>' +
        '<div class="gv-title"><h2>تعذر فتح المجموعة</h2><div class="small muted">' + esc(uiError(e)) + '</div></div></div></div>';
    }
  }

  document.addEventListener('click', function (e) {
    const el = e.target;
    if (!el || !el.closest) return;
    const openBtn = el.closest('[data-group-view]');
    if (openBtn) { e.preventDefault(); open(openBtn.dataset.groupView); return; }
    const tab = el.closest('[data-gv-filter]');
    if (tab) { filter = tab.dataset.gvFilter; render(); return; }
    const act = el.closest('[data-gv-act]');
    if (act) {
      e.preventDefault();
      if (act.dataset.gvAct === 'profile') { openProfile(act.dataset.gvStudent); return; }
      if (act.dataset.gvAct === 'follow') { openFollow(act.dataset.gvStudent); return; }
      if (act.dataset.gvAct === 'bulk') {
        dialog = { kind: 'bulk', ids: data.students.filter((r) => r.state === 'none').map((r) => r.id) };
        render();
      } else {
        const row = data.students.find((r) => r.id === act.dataset.gvStudent);
        if (row) { dialog = { kind: act.dataset.gvAct, row }; render(); }
      }
      return;
    }
    if (el.closest('[data-gv-dialog-close]') || el.classList.contains('gv-modal-back')) { dialog = null; render(); return; }
    if (el.closest('[data-gv-close]')) { e.preventDefault(); close(); return; }
    if (el.classList && el.classList.contains('gv-sheet')) close();
  }, true);

  document.addEventListener('submit', function (e) {
    if (e.target && e.target.id === 'gv-form') { e.preventDefault(); submit(e.target); }
  }, true);

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'gv-paynow') {
      const wrap = document.getElementById('gv-method-wrap');
      if (wrap) wrap.style.display = e.target.checked ? '' : 'none';
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (dialog) { dialog = null; render(); return; }
    close();
  });

  /* the button sits first in the actions column of every group row */
  const _groupsPage = groupsPage;
  groupsPage = async function () {
    const html = await _groupsPage();
    setTimeout(function () {
      document.querySelectorAll('[data-edit-group]').forEach(function (btn) {
        const cell = btn.parentNode;
        if (!cell || cell.querySelector('[data-group-view]')) return;
        const b = document.createElement('button');
        b.className = 'link-btn';
        b.dataset.groupView = btn.dataset.editGroup;
        b.textContent = 'تفاصيل';
        cell.insertBefore(b, cell.firstChild);
      });
    }, 0);
    return html;
  };
})();


;

/* The phone drawer: it opens over the page, and tapping the page behind it, the
   Escape key, or choosing an item puts it away. It is never part of the layout,
   so opening it cannot push the content sideways. The app toggles the class on
   the sidebar itself, so we watch that rather than re-rendering behind it. */
(function () {
  const narrow = () => window.matchMedia('(max-width:760px)').matches;
  const sidebar = () => document.querySelector('.sidebar');

  function sync() {
    const sb = sidebar();
    const open = narrow() && !!sb && sb.classList.contains('open');
    let bd = document.querySelector('.nav-backdrop');
    if (!open) {
      // fade the dim away instead of yanking it, then drop it
      if (bd && !bd.classList.contains('closing')) {
        bd.classList.add('closing');
        window.setTimeout(function () { if (bd.parentNode) bd.remove(); }, 190);
      }
      return;
    }
    if (!bd) {
      bd = document.createElement('div');
      bd.className = 'nav-backdrop';
      bd.setAttribute('aria-hidden', 'true');
      bd.addEventListener('click', close);
      document.body.appendChild(bd);} else {
      bd.classList.remove('closing');
    }
  }

  function close() {
    const sb = sidebar();
    if (sb && sb.classList.contains('open')) {
      sb.classList.add('closing');
      sb.classList.remove('open');
      window.setTimeout(() => sb.classList.remove('closing'), 200);
    }
    if (state.mobileNav) state.mobileNav = false;
    sync();
  }

  // opening always starts at the top of the list, never where it was left
  function resetScroll() {
    const sb = sidebar();
    if (!sb) return;
    sb.scrollTop = 0;
    const list = sb.querySelector('.nav-list');
    if (list) list.scrollTop = 0;
  }

  function watch() {
    const sb = sidebar();
    if (sb && !sb.__lookWatched) {
      sb.__lookWatched = true;
      new MutationObserver(function () {
        if (sb.classList.contains('open')) resetScroll();
        sync();
      }).observe(sb, { attributes: true, attributeFilter: ['class'] });
    }
    sync();
  }

  const _shell = shell;
  shell = function (content) {
    const html = _shell(content);
    setTimeout(watch, 0);
    return html;
  };

  const _render = renderPage;
  renderPage = async function () {
    await _render();
    setTimeout(watch, 0);
  };

  document.addEventListener('click', function (e) {
    const el = e.target;
    if (el && el.closest && el.closest('.nav-btn') && narrow()) {
      const sb = sidebar();
      if (sb) sb.classList.remove('open');
      sync();
    }
  }, true);

  // the ✕ in the drawer header does the same job as the backdrop
  document.addEventListener('click', function (e) {
    const el = e.target;
    if (el && el.closest && el.closest('.drawer-close')) { e.preventDefault(); close(); }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
  });

  window.addEventListener('resize', function () {
    if (!narrow()) close();
    sync();
  });

  setTimeout(watch, 0);
})();


;

/* The look of the app: five themes, plus the page and theme transitions from
   Yusuf's mockup. The light theme the system shipped with stays the default and
   is untouched unless a user picks one of these; the choice is saved on their
   own account, so it follows them and never changes anyone else's screen. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const KEY = 'dohih-look';
  const THEMES = ['light', 'chalk-arch', 'carbon-deep', 'volt-obsidian', 'midnight-executive', 'royal-graphite'];
  const LABELS = {
    light: 'فاتح (الأصلي)',
    'chalk-arch': 'تشوك آرك — فاتح',
    'carbon-deep': 'كربون ديب',
    'volt-obsidian': 'فولت أوبسيديان',
    'midnight-executive': 'ميدنايت إكزكيوتيف',
    'royal-graphite': 'رويال جرافيت',
  };
  const clean = (t) => (THEMES.indexOf(t) >= 0 ? t : 'light');
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function options() {
    return THEMES.map((t) => '<option value="' + t + '">' + LABELS[t] + '</option>').join('');
  }

  function paint(t, animate) {
    const theme = clean(t);
    const root = document.documentElement;
    if (animate && !reduced()) {
      root.classList.add('look-changing');
      window.clearTimeout(window.__lookTimer);
      window.__lookTimer = window.setTimeout(() => root.classList.remove('look-changing'), 260);
    }
    if (theme === 'light') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    try { localStorage.setItem(KEY, theme); } catch (e) { /* private mode */ }
    document.querySelectorAll('.look-select').forEach((s) => { s.value = theme; });
  }

  function cached() {
    try { return clean(localStorage.getItem(KEY)); } catch (e) { return 'light'; }
  }
  const current = () => clean(document.documentElement.getAttribute('data-theme') || 'light');

  // first paint from the last choice, so there is no flash before the server answers
  paint(cached(), false);

  async function choose(next) {
    paint(next, true);
    try { await call('/api/me/theme', { method: 'POST', body: JSON.stringify({ theme: clean(next) }) }); }
    catch (e) { /* keep the local choice; the server copy catches up next time */ }
  }

  document.addEventListener('change', function (e) {
    const el = e.target;
    if (el && el.classList && el.classList.contains('look-select')) choose(el.value);
  });

  function injectTopbar() {
    const bar = document.querySelector('.topbar');
    if (!bar || bar.querySelector('.look-select')) {
      if (bar) { const s = bar.querySelector('.look-select'); if (s) s.value = current(); }
      return;
    }
    const sel = document.createElement('select');
    sel.className = 'look-select';
    sel.setAttribute('aria-label', 'شكل الواجهة');
    sel.title = 'شكل الواجهة';
    sel.innerHTML = options();
    sel.value = current();
    const logout = bar.querySelector('.logout-btn');
    if (logout) bar.insertBefore(sel, logout); else bar.appendChild(sel);
  }

  function settingsPanelHtml() {
    return '<div class="panel look-panel">' +
      '<div class="panel-head"><h2>شكل الواجهة</h2></div>' +
      '<p class="small muted" style="margin:0 0 12px">اختار شكل الشاشة اللي يريحك. الاختيار بيتحفظ على حسابك، وكل واحد في السنتر بيختار شكله لوحده.</p>' +
      '<div class="field" style="max-width:320px"><label for="look-select-settings">الشكل</label>' +
      '<select id="look-select-settings" class="look-select">' + options() + '</select></div>' +
      '<p class="small muted" style="margin:12px 0 0">الأشكال الغامقة بتحدد ألوانها بنفسها، فلون السنتر اللي فوق بيظهر في الشكل الفاتح. الشاشات المطبوعة (كارت الطالب وكشف الحساب وملفات Excel) بتفضل فاتحة في كل الأشكال.</p>' +
      '</div>';
  }

  // --- the mockup's page transition: fade the old page out for 150ms, then
  //     bring the new one in over 380ms, honouring reduced motion.
  const _navigate = navigate;
  navigate = async function (page) {
    const main = document.getElementById('main');
    if (!main || reduced() || state.page === page) return _navigate(page);
    main.classList.remove('look-entering');
    main.classList.add('look-leaving');
    await new Promise((r) => setTimeout(r, 150));
    main.classList.remove('look-leaving');
    await _navigate(page);
    const fresh = document.getElementById('main') || main;
    fresh.classList.remove('look-entering');
    void fresh.offsetWidth;
    fresh.classList.add('look-entering');
    window.setTimeout(() => fresh.classList.remove('look-entering'), 420);
  };

  const _shell = shell;
  shell = function (content) {
    const html = _shell(content);
    setTimeout(function () { injectTopbar(); const s = document.querySelector('.look-select'); if (s) s.value = current(); }, 0);
    return html;
  };

  const _settingsPage = settingsPage;
  settingsPage = async function () {
    const html = await _settingsPage();
    if (!state.user || state.user.role !== 'owner') return html;
    setTimeout(function () {
      const s = document.querySelector('#look-select-settings');
      if (s) s.value = current();
    }, 0);
    return html + settingsPanelHtml();
  };

  // once the signed-in user is known, their saved choice wins over the cached one
  let tries = 0;
  const sync = setInterval(function () {
    tries += 1;
    let u = null;
    try { u = state && state.user; } catch (e) { u = null; }
    if (u) {
      clearInterval(sync);
      const wanted = clean(u.theme);
      if (wanted !== current()) paint(wanted, true);
      injectTopbar();
    } else if (tries > 40) {
      clearInterval(sync);
    }
  }, 250);
})();


;

/* This month against last month: collection, expenses, net, attendance, new students. */
(function () {
  const call = (p, o) => window.DEMO.api(p, o || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

  function value(r, v) {
    if (v == null) return '—';
    if (r.money) return money(v) + ' ج.م';
    return r.unit === '%' ? v + '%' : String(v);
  }

  function delta(r) {
    if (r.pct == null) return '<span class="cmp-delta cmp-flat">—</span>';
    if (r.pct === 0) return '<span class="cmp-delta cmp-flat">زي الشهر اللي فات</span>';
    const up = r.pct > 0;
    const good = r.key === 'expenses' || r.key === 'absences' ? !up : up;
    const arrow = up ? '▲' : '▼';
    return '<span class="cmp-delta ' + (good ? 'cmp-good' : 'cmp-bad') + '">' + arrow + ' ' + Math.abs(r.pct) + '%</span>';
  }

  function render(d) {
    const rows = (d.rows || []).map(function (r) {
      return '<div class="cmp-row">' +
        '<span class="cmp-label">' + esc(r.label) + '</span>' +
        '<span class="cmp-now">' + esc(value(r, r.now)) + '</span>' +
        '<span class="cmp-before small muted">' + esc(value(r, r.before)) + '</span>' +
        delta(r) +
        '</div>';
    }).join('');
    return '<div class="panel cmp-panel"><div class="ses-head">' +
      '<div><h3>الشهر ده مقابل اللي فات</h3>' +
      '<p class="small muted">' + esc(d.this_month.label) + ' مقابل ' + esc(d.last_month.label) + ' · الشهر لسه ماشي</p></div>' +
      '</div>' +
      '<div class="cmp-head small muted"><span>البند</span><span>' + esc(d.this_month.label) + '</span><span>' + esc(d.last_month.label) + '</span><span>التغيير</span></div>' +
      rows + '</div>';
  }

  async function paint() {
    if (state.page !== 'dashboard') return;
    const main = document.getElementById('main');
    if (!main || main.querySelector('.cmp-panel')) return;
    let data;
    try { data = await call('/api/compare'); } catch (e) { return; }
    if (state.page !== 'dashboard') return;
    const host = document.getElementById('main');
    if (!host || host.querySelector('.cmp-panel')) return;
    const box = document.createElement('div');
    box.innerHTML = render(data);
    const anchor = host.querySelector('.ren-panel') || host.querySelector('.ses-panel');
    if (anchor) anchor.parentNode.insertBefore(box.firstElementChild, anchor.nextSibling);
    else {
      const first = host.querySelector('.grid.stats-grid');
      if (first) first.parentNode.insertBefore(box.firstElementChild, first);
      else host.appendChild(box.firstElementChild);
    }
  }

  const _dashboard = dashboardPage;
  dashboardPage = async function () {
    const html = await _dashboard();
    // Let today's sessions and the renewals panel place themselves first, so the
    // order on the page is always the same: sessions, renewals, then this.
    setTimeout(paint, 400);
    return html;
  };
})();


;

/* Attendance that keeps working when the centre has no internet.
   - the app shell is cached by a service worker, so the screen opens offline
   - the last roster the device saw is kept in IndexedDB, so the list is there
   - marks made offline go into a queue on the device and are sent up as soon as
     the network returns; the server stays the only place the data really lives
   Nothing here touches money, invoices or any other screen. */
(function () {
  const DB_NAME = 'cs-offline';
  const DB_VERSION = 1;
  const SESSION_KEY = 'cs.session';
  const SYNC_EVERY_MS = 15000;

  let dbPromise = null;
  let syncing = false;
  let lastSyncAt = null;
  let lastConflicts = [];
  let lastError = '';
  let timer = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      let req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains('snap')) db.createObjectStore('snap');
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function idb(store, mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, mode);
        const os = tx.objectStore(store);
        let out;
        try { out = fn(os); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  const snapKey = (gid, date) => 'att:' + gid + ':' + date;

  function put(store, value, key) {
    return idb(store, 'readwrite', function (os) { return key === undefined ? os.put(value) : os.put(value, key); });
  }
  function get(store, key) {
    return idb(store, 'readonly', function (os) { return os.get(key); });
  }
  function del(store, key) {
    return idb(store, 'readwrite', function (os) { return os.delete(key); });
  }
  function all(store) {
    return idb(store, 'readonly', function (os) { return os.getAll(); });
  }

  /* ---------- the session, so the shell can open with no network ---------- */
  function saveSession(me) {
    try {
      if (!me || !me.user) return;
      localStorage.setItem(SESSION_KEY, JSON.stringify({ user: me.user, center: me.center || null, at: new Date().toISOString() }));
    } catch (e) { /* storage full or blocked: offline login just will not be offered */ }
  }
  function cachedSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return s && s.user ? s : null;
    } catch (e) { return null; }
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }
  // Signing out on a shared phone has to take the centre's roster with it.
  async function clearAll() {
    clearSession();
    try {
      const db = await openDb();
      const tx = db.transaction(['snap', 'queue'], 'readwrite');
      tx.objectStore('snap').clear();
      tx.objectStore('queue').clear();
      await new Promise((res) => { tx.oncomplete = res; tx.onerror = res; tx.onabort = res; });
    } catch (e) { /* nothing stored is fine */ }
  }
  function restoreSession() {
    const s = cachedSession();
    if (!s) return false;
    const st = appState();
    if (!st) return false;
    st.user = s.user;
    st.center = s.center;
    st.page = 'attendance';
    return true;
  }

  /* ---------- what the device remembers from the last online visit ---------- */
  function saveGroups(groups) {
    if (!Array.isArray(groups) || !groups.length) return Promise.resolve();
    return put('snap', { groups: groups, at: new Date().toISOString() }, 'groups').catch(function () {});
  }
  function cachedGroups() {
    return get('snap', 'groups').then(function (row) { return row && row.groups ? row.groups : []; }).catch(function () { return []; });
  }
  function saveAttendance(gid, date, rows) {
    if (!gid || !date || !Array.isArray(rows)) return Promise.resolve();
    return put('snap', { rows: rows, at: new Date().toISOString() }, snapKey(gid, date)).catch(function () {});
  }
  function cachedAttendance(gid, date) {
    return get('snap', snapKey(gid, date)).catch(function () { return null; });
  }

  /* ---------- the queue of marks made with no network ---------- */
  function queueAttendance(item) {
    return all('queue').then(function (items) {
      const same = items.find(function (q) { return q.gid === item.gid && q.date === item.date; });
      const now = new Date().toISOString();
      if (same) {
        const byStudent = {};
        (same.records || []).forEach(function (r) { byStudent[r.student_id] = r; });
        (item.records || []).forEach(function (r) {
          const prev = byStudent[r.student_id];
          byStudent[r.student_id] = Object.assign({}, r, { base_status: prev ? prev.base_status : (r.base_status || '') });
        });
        same.records = Object.keys(byStudent).map(function (k) { return byStudent[k]; });
        same.groupName = item.groupName || same.groupName;
        same.updatedAt = now;
        return put('queue', same).then(function () { return same; });
      }
      const row = {
        id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        gid: item.gid, date: item.date, groupName: item.groupName || '',
        records: item.records || [], createdAt: now, updatedAt: now, tries: 0,
      };
      return put('queue', row).then(function () { return row; });
    });
  }
  function pendingItems() { return all('queue').catch(function () { return []; }); }

  /* the marks still waiting to go up, overlaid on whatever the screen shows */
  function applyLocal(gid, date, rows) {
    return pendingItems().then(function (items) {
      const hit = items.find(function (q) { return q.gid === gid && q.date === date; });
      if (!hit) return rows || [];
      const by = {};
      hit.records.forEach(function (r) { by[r.student_id] = r; });
      return (rows || []).map(function (r) {
        const local = by[r.student_id];
        return local ? Object.assign({}, r, { status: local.status, note: local.note || r.note, local: true }) : r;
      });
    }).catch(function () { return rows || []; });
  }

  /* ---------- syncing ---------- */
  function appState() {
    try { return state; } catch (e) { return null; }
  }
  function say(msg, bad) {
    try { if (window.toast) window.toast(msg, !!bad); } catch (e) {}
  }
  function refreshPage() {
    try {
      const st = appState();
      if (st && st.page === 'attendance' && typeof renderPage === 'function') return renderPage();
    } catch (e) {}
    return Promise.resolve();
  }

  function sync(manual) {
    if (syncing) return Promise.resolve({ skipped: true });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (manual) say('لسه مفيش نت. أول ما الشبكة ترجع المزامنة بتحصل لوحدها.', true);
      return Promise.resolve({ skipped: true });
    }
    return pendingItems().then(function (items) {
      if (!items.length) {
        if (manual) say('مفيش حاجة مستنية المزامنة');
        return { applied: 0 };
      }
      syncing = true;
      lastError = '';
      refreshBar();
      let applied = 0;
      const conflicts = [];
      let chain = Promise.resolve();
      items.forEach(function (item) {
        chain = chain.then(function () {
          return window.DEMO.api('/api/attendance/' + encodeURIComponent(item.gid), {
            method: 'POST',
            body: JSON.stringify({ session_date: item.date, records: item.records, offline_sync: true }),
          }).then(function (res) {
            applied += Number((res && res.applied) || 0);
            ((res && res.conflicts) || []).forEach(function (c) {
              conflicts.push(Object.assign({ group: item.groupName, date: item.date }, c));
            });
            return del('queue', item.id);
          }).catch(function (e) {
            const offline = !!(e && (e.offline || e.status === 0));
            if (offline) throw e;
            item.tries = (item.tries || 0) + 1;
            item.lastError = (e && e.message) || '';
            lastError = item.lastError;
            return put('queue', item);
          });
        });
      });
      return chain.then(function () {
        lastSyncAt = new Date().toISOString();
        lastConflicts = conflicts;
        syncing = false;
        if (applied) say('تمت مزامنة ' + applied + ' سجل حضور مع السيرفر');
        if (conflicts.length) say(conflicts.length + ' سجل اتغيّر من جهاز تاني — راجعه تحت', true);
        if (!applied && !conflicts.length && lastError) say('المزامنة اتعطلت: ' + lastError, true);
        refreshBar();
        return refreshPage();
      }).catch(function (e) {
        syncing = false;
        refreshBar();
        return { applied: applied, pending: true };
      });
    });
  }

  /* ---------- what the user sees ---------- */
  function pendingCount() {
    return pendingItems().then(function (items) {
      return items.reduce(function (n, q) { return n + (q.records ? q.records.length : 0); }, 0);
    }).catch(function () { return 0; });
  }

  function barHtml(cachedAt) {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const st = appState();
    let mode = online ? 'online' : 'offline';
    let text = online ? 'متصل بالسيرفر — التسجيل بيتحفظ على طول' : 'مفيش نت — التسجيل بيتحفظ على الجهاز وهيتزامن لوحده أول ما الشبكة ترجع';
    if (syncing) { mode = 'syncing'; text = 'بيزامن السجلات اللي على الجهاز…'; }
    const queued = (st && st.__attQueued) || 0;
    if (!syncing && queued) {
      mode = 'pending';
      text = queued + ' سجل حضور على الجهاز مستني المزامنة' + (online ? '' : ' (مستني الشبكة)');
    }
    if (!syncing && !queued && lastConflicts.length) {
      mode = 'conflict';
      text = lastConflicts.length + ' سجل اتغيّر من جهاز تاني ومحتاج مراجعة: ' +
        lastConflicts.slice(0, 3).map(function (c) { return c.name || ''; }).filter(Boolean).join('، ');
    }
    if (!syncing && !queued && !lastConflicts.length && lastSyncAt && online) {
      text = 'متصل بالسيرفر — آخر مزامنة ' + timeOf(lastSyncAt);
    }
    if (cachedAt && !queued && !lastConflicts.length) text = 'نسخة محفوظة على الجهاز من ' + timeOf(cachedAt) + ' — ' + (online ? 'اتصل بالسيرفر للتحديث' : 'مفيش نت');
    const btn = queued && !syncing
      ? '<button type="button" class="btn btn-sm btn-secondary" data-action="sync-now">زامن الآن</button>'
      : '';
    return '<div class="att-sync" id="att-sync" data-state="' + mode + '" data-cached-at="' + esc(cachedAt || '') + '"><span class="dot"></span><span class="txt">' +
      esc(text) + '</span>' + btn + '</div>';
  }
  function timeOf(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function refreshBar() {
    return pendingCount().then(function (n) {
      const st = appState();
      if (st) st.__attQueued = n;
      const el = document.getElementById('att-sync');
      if (!el) return;
      const holder = document.createElement('div');
      holder.innerHTML = barHtml(el.getAttribute('data-cached-at') || '');
      const next = holder.firstElementChild;
      if (next) el.replaceWith(next);
    }).catch(function () {});
  }

  /* the bar the attendance screen prints, with the pending count already in it */
  function bar(cachedAt) {
    const st = appState();
    if (st) st.__attQueued = st.__attQueued || 0;
    return barHtml(cachedAt);
  }
  function barWithCount(cachedAt) {
    return pendingCount().then(function (n) {
      const st = appState();
      if (st) st.__attQueued = n;
      return barHtml(cachedAt);
    });
  }

  /* ---------- wiring ---------- */
  function init() {
    try {
      if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('/sw.js').catch(function () {});
      }
    } catch (e) {}
    window.addEventListener('online', function () { refreshBar(); sync(false); });
    window.addEventListener('offline', function () { refreshBar(); });
    document.addEventListener('click', function (e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-action="sync-now"]') : null;
      if (!b) return;
      e.preventDefault();
      sync(true);
    });
    if (timer) clearInterval(timer);
    timer = setInterval(function () {
      if (navigator.onLine === false) return;
      pendingItems().then(function (items) { if (items.length) sync(false); });
    }, SYNC_EVERY_MS);
    setTimeout(function () { sync(false); }, 1500);
  }

  window.OfflineAtt = {
    init: init,
    sync: sync,
    pendingCount: pendingCount,
    saveSession: saveSession,
    restoreSession: restoreSession,
    clearSession: clearSession,
    clearAll: clearAll,
    cachedSession: cachedSession,
    saveGroups: saveGroups,
    cachedGroups: cachedGroups,
    saveAttendance: saveAttendance,
    cachedAttendance: cachedAttendance,
    queueAttendance: queueAttendance,
    applyLocal: applyLocal,
    bar: bar,
    barWithCount: barWithCount,
    refreshBar: refreshBar,
    lastConflicts: function () { return lastConflicts; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


;

/* The owner's week, on the reports screen: who keeps missing, who is behind on
   money, and whose session block ran out. Read-only, built from records that
   already exist. */
(function () {
  const call = (p) => window.DEMO.api(p);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n || 0).toLocaleString('en-US');
  const dayShort = (iso) => {
    const d = new Date(String(iso || '').slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return String(iso || '');
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  };
  const plural = (n, one, two, many) => (n === 1 ? one : n === 2 ? two : many);

  function list(items, empty, line) {
    if (!items.length) return '<li class="wr-empty">' + esc(empty) + '</li>';
    return items.map((r) => '<li><div class="wr-who"><strong>' + esc(r.name) + '</strong>' +
      '<span class="small muted">' + esc(r.group || '') + (r.code ? ' · ' + esc(r.code) : '') + '</span></div>' +
      '<div class="wr-fact">' + line(r) + '</div></li>').join('');
  }

  async function panelHtml() {
    const d = await call('/api/weekly-report');
    const t = d.totals;
    return '<div class="panel-head"><h2>تقرير الأسبوع</h2><span class="small muted">من ' + esc(dayShort(d.from)) + ' إلى ' + esc(dayShort(d.to)) + '</span></div>' +
      '<div class="wr-grid">' +
        '<div class="wr-col"><h3>غابوا أكتر من مرة <b>' + t.absentees + '</b></h3><ul class="wr-list">' +
          list(d.absentees, 'مفيش حد غاب أكتر من مرة الأسبوع ده', (r) =>
            '<b class="wr-bad">' + (r.count === 1 ? 'غياب واحد' : r.count === 2 ? 'غيابين' : r.count + ' غيابات') + '</b>' +
            '<span class="small muted">آخرها ' + esc(dayShort(r.dates[r.dates.length - 1])) + '</span>') +
        '</ul></div>' +
        '<div class="wr-col"><h3>متأخرين في الدفع <b>' + t.late_payers + '</b></h3><ul class="wr-list">' +
          list(d.late_payers, 'مفيش متأخرات', (r) =>
            '<b>' + money(r.amount) + ' ج.م</b><span class="small muted">متأخر ' + r.days_late + ' يوم</span>') +
        '</ul>' +
        (t.late_amount ? '<div class="wr-total">إجمالي المتأخرات <b>' + money(t.late_amount) + ' ج.م</b></div>' : '') +
        '</div>' +
        '<div class="wr-col"><h3>اشتراكهم خلص <b>' + t.exhausted + '</b></h3><ul class="wr-list">' +
          list(d.exhausted, 'مفيش اشتراكات خلصت', (r) =>
            '<b>' + r.used + ' من ' + r.bought + '</b><span class="small muted">محتاج تجديد</span>') +
        '</ul></div>' +
      '</div>';
  }

  const _reportsPage = reportsPage;
  reportsPage = async function () {
    const html = await _reportsPage();
    setTimeout(async function () {
      try {
        const st = (function () { try { return state; } catch (e) { return null; } })();
        if (!st || !st.user || (st.user.role !== 'owner' && st.user.role !== 'secretary')) return;
        const host = document.getElementById('app');
        if (!host || document.getElementById('wr-panel')) return;
        const head = host.querySelector('.page-head');
        const wrap = document.createElement('section');
        wrap.id = 'wr-panel';
        wrap.className = 'panel';
        wrap.innerHTML = '<div class="panel-head"><h2>تقرير الأسبوع</h2></div><div class="loading">بيتجهز…</div>';
        if (head && head.parentNode) head.parentNode.insertBefore(wrap, head.nextSibling);
        else host.insertBefore(wrap, host.firstChild);
        wrap.innerHTML = await panelHtml();
      } catch (e) { /* the report is extra; never break the reports screen */ }
    }, 0);
    return html;
  };
})();

