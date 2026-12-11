const BASE='https://center-system-r1ck.onrender.com';
let cookie='';
async function call(path,{method='GET',body}={}){
  const r=await fetch(BASE+path,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const s=r.headers.get('set-cookie'); if(s) cookie=s.split(';')[0];
  const t=await r.text(); let d; try{d=JSON.parse(t);}catch(e){d=t;}
  return {status:r.status,data:d};
}
const stamp=Date.now().toString(36).slice(-5);
const user='tv_'+stamp;
const reg=await call('/api/auth/register-center',{method:'POST',body:{center_name:'سنتر تجربة الشاشة',owner_name:'تجربة الشاشة',username:user,password:'Demo!pass2026'}});
const code=reg.data.center.center_code;
const g=await call('/api/groups',{method:'POST',body:{name:'مجموعة الشاشة',weekdays:['الأحد'],starts_at:'09:00',ends_at:'11:00',default_fee:300,center_percent:25}});
const a=await call('/api/students',{method:'POST',body:{name:'ياسمين أحمد',guardian_name:'ولي ياسمين',guardian_phone:'01211111111',groups:[{group_id:g.data.id,fee:300}]}});
const b=await call('/api/students',{method:'POST',body:{name:'كريم مصطفى',guardian_name:'ولي كريم',guardian_phone:'01222222222',groups:[{group_id:g.data.id,fee:300}]}});
const c=await call('/api/students',{method:'POST',body:{name:'سلمى عادل',guardian_name:'ولي سلمى',guardian_phone:'01233333333',groups:[{group_id:g.data.id,fee:300}]}});
const today=(await call('/api/today-board')).data.date;
await call('/api/grades',{method:'POST',body:{group_id:g.data.id,exam_month:today.slice(0,7),exam_title:'امتحان أول',max_score:50,scores:[{student_id:a.data.id,score:48},{student_id:b.data.id,score:40},{student_id:c.data.id,score:35}]}});
await call('/api/attendance/'+encodeURIComponent(g.data.id),{method:'POST',body:{session_date:today,records:[{student_id:a.data.id,status:'present'},{student_id:b.data.id,status:'absent'},{student_id:c.data.id,status:'present'}]}});
const link=await call('/api/tv-link',{method:'POST'});
const feed=await call('/api/tv/'+link.data.token);
const page=await fetch(link.data.url); const html=await page.text();
console.log(JSON.stringify({code,user,pass:'Demo!pass2026',url:link.data.url,pageStatus:page.status,top:feed.data.top.map(t=>t.name+' '+t.pct+'%'),absences:feed.data.absences.map(x=>x.name+' / '+x.group_name),pct:feed.data.attendance_pct,hasRefresh:html.includes('http-equiv="refresh"')},null,1));
