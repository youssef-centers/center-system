import io, sys
p = 'tools/source-v1.13.html'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

rep("function pageHead(title, sub='', actions='') {",
    "function isNetErr(e){return !!(e&&(e.offline||e.status===0||/failed to fetch|networkerror|load failed|fetch failed/i.test(String(e&&e.message||''))));}\nfunction pageHead(title, sub='', actions='') {",
    'isNetErr')

rep("""async function boot(){
  try { const me=await api('/api/auth/me'); state.user=me.user;state.center=me.center;state.csrf=me.csrf_token;if(state.user.role==='parent')state.page='parent';else if(state.user.role==='student')state.page='my-grades';await renderPage(); }
  catch { renderLogin(); }
}""",
"""async function boot(){
  try { const me=await api('/api/auth/me'); state.user=me.user;state.center=me.center;state.csrf=me.csrf_token;if(window.OfflineAtt)OfflineAtt.saveSession(me);if(state.user.role==='parent')state.page='parent';else if(state.user.role==='student')state.page='my-grades';await renderPage(); }
  catch(e){ if(isNetErr(e)&&window.OfflineAtt&&OfflineAtt.restoreSession()){await renderPage();return;} renderLogin(); }
}""", 'boot')

rep("const m=await api('/api/auth/me');state.center=m.center;await renderPage(); }",
    "const m=await api('/api/auth/me');state.center=m.center;if(window.OfflineAtt)OfflineAtt.saveSession({user:r.user,center:m.center});await renderPage(); }", 'login')

rep("async function logout(){try{await api('/api/auth/logout',{method:'POST',body:'{}'});}catch{}state.user=null;state.csrf='';renderLogin();}",
    "async function logout(){try{await api('/api/auth/logout',{method:'POST',body:'{}'});}catch{}if(window.OfflineAtt)OfflineAtt.clearSession();state.user=null;state.csrf='';renderLogin();}", 'logout')

rep("async function getGroups(){state.groups=await api('/api/groups');return state.groups;}",
"""async function getGroups(){
  try{ state.groups=await api('/api/groups'); if(window.OfflineAtt)OfflineAtt.saveGroups(state.groups); return state.groups; }
  catch(e){ if(isNetErr(e)&&window.OfflineAtt){ const g=await OfflineAtt.cachedGroups(); if(g&&g.length){state.groups=g;return g;} } throw e; }
}""", 'getGroups')

rep("  const rows=await api(`/api/attendance/${state.attendanceGroup}?session_date=${encodeURIComponent(state.attendanceDate)}`);state.attendance=rows;",
"""  let rows,cachedAt='';
  try{ rows=await api(`/api/attendance/${state.attendanceGroup}?session_date=${encodeURIComponent(state.attendanceDate)}`); if(window.OfflineAtt)OfflineAtt.saveAttendance(state.attendanceGroup,state.attendanceDate,rows); }
  catch(e){ if(!isNetErr(e)||!window.OfflineAtt)throw e; const snap=await OfflineAtt.cachedAttendance(state.attendanceGroup,state.attendanceDate); if(!snap)throw e; rows=snap.rows; cachedAt=snap.at; }
  if(window.OfflineAtt)rows=await OfflineAtt.applyLocal(state.attendanceGroup,state.attendanceDate,rows);
  state.attendance=rows;
  const syncBar=window.OfflineAtt?await OfflineAtt.barWithCount(cachedAt):'';""", 'attendance load')

rep('  const body=`${head}<div class="notice">يُسجل الحضور لكل طالب',
    '  const body=`${syncBar}${head}<div class="notice">يُسجل الحضور لكل طالب', 'attendance bar')

rep('<div class="small muted">${h(r.code)}</div>${r.outside_block?',
    '<div class="small muted">${h(r.code)}</div>${r.local?\'<span class="badge badge-amber">على الجهاز</span>\':\'\'}${r.outside_block?', 'row chip')

rep("""  const result=await api(`/api/attendance/${state.attendanceGroup}`,{method:'POST',body:JSON.stringify({session_date:state.attendanceDate,records})});toast('تم حفظ الحضور');await renderPage();""",
"""  let result=null;
  try{ result=await api(`/api/attendance/${state.attendanceGroup}`,{method:'POST',body:JSON.stringify({session_date:state.attendanceDate,records})});toast('تم حفظ الحضور');await renderPage(); }
  catch(e){
    if(!isNetErr(e)||!window.OfflineAtt)throw e;
    const base={};(state.attendance||[]).forEach(r=>{base[r.student_id]=r.status||'';});
    const grp=(state.groups||[]).find(x=>x.id===state.attendanceGroup)||{};
    await OfflineAtt.queueAttendance({gid:state.attendanceGroup,date:state.attendanceDate,groupName:grp.name||'',records:records.map(r=>Object.assign({},r,{base_status:base[r.student_id]||''}))});
    toast('مفيش نت — الحضور محفوظ على الجهاز وهيتزامن لوحده');
    await renderPage();
    return;
  }""", 'submitAttendance')

rep("""      const existing = (DB.sessions[gid] && DB.sessions[gid][date]) || attendanceRowsFor(gid, date);
      const merged = existing.map((row) => {
        const upd = rows.find((r) => r.student_id === row.student_id);
        return upd ? Object.assign({}, row, { status: upd.status, note: upd.note }) : row;
      });""",
"""      const existing = (DB.sessions[gid] && DB.sessions[gid][date]) || attendanceRowsFor(gid, date);
      const offlineSync = body.offline_sync === true;
      const conflicts = [];
      const applicable = offlineSync ? rows.filter((r) => {
        const cur = existing.find((x) => x.student_id === r.student_id);
        const curStatus = cur ? String(cur.status || '') : '';
        const baseStatus = String(r.base_status || '');
        if (cur && curStatus && curStatus !== baseStatus) {
          conflicts.push({ student_id: r.student_id, name: cur.name || '',
            device_status: r.status, server_status: curStatus });
          return false;
        }
        return true;
      }) : rows;
      const merged = existing.map((row) => {
        const upd = applicable.find((r) => r.student_id === row.student_id);
        return upd ? Object.assign({}, row, { status: upd.status, note: upd.note }) : row;
      });""", 'engine offline sync')

rep("      return Promise.resolve({ ok: true, saved: rows.length, session_id: 'demo', absence_messages: links });",
    "      return Promise.resolve({ ok: true, saved: applicable.length, applied: applicable.length, conflicts, session_id: 'demo', absence_messages: links });", 'engine response')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
