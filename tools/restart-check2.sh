#!/bin/bash
set -u
B=https://center-system-r1ck.onrender.com
rm -f /tmp/ck_r2 /tmp/ck_r2b
echo "== login centre A after restart =="
curl -s -c /tmp/ck_r2 -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/login" \
  -d '{"username":"youssef_a_mxix6fk8","password":"Passw0rd!A","center_code":"93H9P4"}' > /tmp/r2_login.json
python3 - <<'PY'
import json
d=json.load(open('/tmp/r2_login.json'))
print('login:', 'ERR '+d['error'] if 'error' in d else 'ok as '+d['user']['username']+' @ '+d['center']['name']+' '+d['center']['center_code'])
PY
echo "== data after restart =="
curl -s -b /tmp/ck_r2 -m 90 "$B/api/students" > /tmp/r2_students.json
curl -s -b /tmp/ck_r2 -m 90 "$B/api/finance/invoices" > /tmp/r2_inv.json
curl -s -b /tmp/ck_r2 -m 90 "$B/api/wallet?teacher_id=$(python3 -c "import json;print(json.load(open('/tmp/r2_login.json'))['user']['id'])")" > /tmp/r2_wallet.json
python3 - <<'PY'
import json
s=json.load(open('/tmp/r2_students.json'))
i=json.load(open('/tmp/r2_inv.json'))
w=json.load(open('/tmp/r2_wallet.json'))
print('students:', [(x['code'],x['name']) for x in s] if isinstance(s,list) else s)
print('invoices:', [(x.get('number'),x.get('amount')) for x in i][:3] if isinstance(i,list) else i)
print('wallet summary:', w.get('summary') if isinstance(w,dict) else w)
PY
echo "== centre B after restart =="
curl -s -c /tmp/ck_r2b -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/login" \
  -d '{"username":"youssef_b_mxix6fk8","password":"Passw0rd!B","center_code":"ZGJBJC"}' > /tmp/r2_loginb.json
curl -s -b /tmp/ck_r2b -m 90 "$B/api/students" > /tmp/r2_studentsb.json
python3 - <<'PY'
import json
print('B students:', json.load(open('/tmp/r2_studentsb.json')))
PY
