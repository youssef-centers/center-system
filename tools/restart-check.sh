#!/bin/bash
set -u
B=https://center-system-po2u.onrender.com
rm -f /tmp/ck_restart
echo "== login after restart =="
curl -s -c /tmp/ck_restart -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/login" \
  -d '{"username":"youssef_a_mxiwvjwc","password":"Passw0rd!A","center_code":"E3XHYG"}' > /tmp/login_after.json
python3 - <<'PY'
import json
d=json.load(open('/tmp/login_after.json'))
if 'error' in d:
    print('LOGIN ERROR:', d['error'])
else:
    print('logged in as', d['user']['username'], '| centre:', d['center']['name'], d['center']['center_code'])
PY
echo "== students after restart =="
curl -s -b /tmp/ck_restart -m 90 "$B/api/students" > /tmp/students_after.json
python3 - <<'PY'
import json
d=json.load(open('/tmp/students_after.json'))
print('students:', [(s['code'], s['name']) for s in d] if isinstance(d, list) else d)
PY
echo "== invoices after restart =="
curl -s -b /tmp/ck_restart -m 90 "$B/api/finance/invoices" > /tmp/inv_after.json
python3 - <<'PY'
import json
d=json.load(open('/tmp/inv_after.json'))
print('invoices:', [(i.get('number'), i.get('amount')) for i in d][:5] if isinstance(d, list) else d)
PY
echo "== centre B still empty =="
rm -f /tmp/ck_b2
curl -s -c /tmp/ck_b2 -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/login" \
  -d '{"username":"youssef_b_mxiwvjwc","password":"Passw0rd!B","center_code":"PJBN9U"}' > /tmp/login_b.json
curl -s -b /tmp/ck_b2 -m 90 "$B/api/students" > /tmp/students_b.json
python3 - <<'PY'
import json
print('B students:', json.load(open('/tmp/students_b.json')))
PY
