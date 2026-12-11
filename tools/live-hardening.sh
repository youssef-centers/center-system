#!/bin/bash
set -u
B=https://center-system-r1ck.onrender.com
S=$(date +%s | tail -c 5)
U="tst$S"
P="Testpass123!"
rm -f /tmp/lv_owner /tmp/lv_phone /tmp/lv_admin

echo "== 1) create a temporary centre =="
curl -s -c /tmp/lv_owner -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/register-center" \
  -d "{\"center_name\":\"مركز فحص مؤقت\",\"owner_name\":\"فحص\",\"username\":\"$U\",\"password\":\"$P\"}" > /tmp/lv_reg.json
CODE=$(python3 -c "import json;print(json.load(open('/tmp/lv_reg.json'))['center']['center_code'])")
echo "   centre $CODE user $U"

echo "== 2) second device logs in =="
curl -s -c /tmp/lv_phone -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/login" \
  -d "{\"username\":\"$U\",\"password\":\"$P\"}" -o /dev/null -w '   login:%{http_code}\n'

echo "== 3) password change from device 1 =="
curl -s -b /tmp/lv_owner -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/change-password" \
  -d "{\"current_password\":\"$P\",\"new_password\":\"NewPass1234!\",\"confirm_password\":\"NewPass1234!\"}" -o /dev/null -w '   change:%{http_code}\n'
curl -s -b /tmp/lv_owner -m 60 "$B/api/auth/me" -o /dev/null -w '   device1 /me:%{http_code}\n'
curl -s -b /tmp/lv_phone -m 60 "$B/api/auth/me" -o /dev/null -w '   device2 /me:%{http_code}\n'

echo "== 4) admin reset for that centre =="
curl -s -c /tmp/lv_admin -o /dev/null -m 60 -X POST "$B/admin/login" -d 'username=youssef&password=CenterAdmin2026!Yz' -w '   admin login:%{http_code}\n'
CID=$(cd /downloads/center-system && set -a && . ./.env.local && set +a && node -e "
import('pg').then(async ({default:pg})=>{
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
const r=await pool.query('SELECT id FROM centers WHERE upper(code)=\$1',['$CODE']);
console.log(r.rows[0]?r.rows[0].id:'');await pool.end();});" 2>/dev/null | tail -1)
echo "   centre id ${CID:0:20}..."
curl -s -b /tmp/lv_admin -m 60 -X POST "$B/admin/reset-owner" -d "center_id=$CID" > /tmp/lv_reset.html
NEWPW=$(python3 - <<'PY'
import re
h=open('/tmp/lv_reset.html',encoding='utf-8').read()
m=re.search(r'<div class="pw">([^<]+)</div>',h)
print(m.group(1) if m else '')
PY
)
echo "   reset page shows password: $([ -n "$NEWPW" ] && echo yes || echo no) (length ${#NEWPW})"
echo "   old sessions after reset:"
curl -s -b /tmp/lv_owner -m 60 "$B/api/auth/me" -o /dev/null -w '     device1:%{http_code}\n'
echo "   login with the new password:"
curl -s -c /tmp/lv_new -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/login" \
  -d "{\"username\":\"$U\",\"password\":\"$NEWPW\",\"center_code\":\"$CODE\"}" -o /tmp/lv_login_new.json -w '     login:%{http_code}\n'
python3 -c "import json;d=json.load(open('/tmp/lv_login_new.json'));print('     user:',d.get('user',{}).get('username'),'| role:',d.get('user',{}).get('role'),'| centre:',d.get('center',{}).get('name'))"
curl -s -b /tmp/lv_new -m 60 "$B/api/dashboard" -o /dev/null -w '     authenticated dashboard:%{http_code}\n'

echo "== 5) login throttling =="
for i in 1 2 3 4 5 6 7 8; do
  curl -s -m 60 -H 'Content-Type: application/json' -X POST "$B/api/auth/login" \
    -d "{\"username\":\"$U\",\"password\":\"wrong$i\"}" -o /tmp/lv_fail.json -w '' 
done
python3 -c "import json;print('   after 8 wrong:', json.load(open('/tmp/lv_fail.json')).get('error'))"
curl -s -m 60 -H 'Content-Type: application/json' -X POST "$B/api/auth/login" \
  -d "{\"username\":\"$U\",\"password\":\"$NEWPW\"}" -o /tmp/lv_locked.json -w '   correct password while locked:%{http_code}\n'
python3 -c "import json;print('   message:', json.load(open('/tmp/lv_locked.json')).get('error'))"

echo "== 6) the real centre is untouched =="
curl -s -m 60 -H 'Content-Type: application/json' -X POST "$B/api/auth/login" \
  -d '{"username":"yos","password":"'"$(echo nope)"'"}' -o /tmp/lv_yos.json -w '   yos wrong-password attempt:%{http_code}\n'
echo "CODE=$CODE"
