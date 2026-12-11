#!/bin/bash
set -u
B=https://center-system-r1ck.onrender.com
S=$(date +%s | tail -c 5)
U="dupuser$S"
rm -f /tmp/ck_t1 /tmp/ck_t2
reg() { # $1 cookiejar $2 centre name $3 owner username
  curl -s -c "$1" -b "$1" -H 'Content-Type: application/json' -m 90 -X POST "$B/api/auth/register-center" \
    -d "{\"center_name\":\"$2\",\"owner_name\":\"Test\",\"username\":\"$3\",\"password\":\"Testpass123!\"}" > /tmp/reg_out.json
  python3 -c "import json;d=json.load(open('/tmp/reg_out.json'));print('  centre:',d.get('center',{}).get('center_code') if 'center' in d else d)"
}
echo "== centre 1 =="; reg /tmp/ck_t1 "مركز اختبار واحد" "own1$S"
C1=$(python3 -c "import json;print(json.load(open('/tmp/reg_out.json'))['center']['center_code'])")
echo "== centre 2 =="; reg /tmp/ck_t2 "مركز اختبار اتنين" "own2$S"
C2=$(python3 -c "import json;print(json.load(open('/tmp/reg_out.json'))['center']['center_code'])")

echo "== add the SAME username '$U' as a teacher in both centres =="
for jar in /tmp/ck_t1 /tmp/ck_t2; do
  curl -s -b "$jar" -H 'Content-Type: application/json' -m 90 -X POST "$B/api/users" \
    -d "{\"name\":\"مستر مكرر\",\"username\":\"$U\",\"role\":\"teacher\",\"password\":\"Teacher1234!\"}" > /tmp/add_out.json
  python3 -c "import json;d=json.load(open('/tmp/add_out.json'));print('  add ->', d.get('error') or ('ok '+d.get('username','')))"
done

echo "== login WITHOUT centre code =="
curl -s -m 90 -H 'Content-Type: application/json' -X POST "$B/api/auth/login" \
  -d "{\"username\":\"$U\",\"password\":\"Teacher1234!\"}" > /tmp/l1.json
python3 -c "import json;d=json.load(open('/tmp/l1.json'));print('  ->', d.get('error') or ('logged into '+d['center']['name']))"

echo "== login WITH each centre code =="
for c in "$C1" "$C2"; do
  curl -s -m 90 -H 'Content-Type: application/json' -X POST "$B/api/auth/login" \
    -d "{\"username\":\"$U\",\"password\":\"Teacher1234!\",\"center_code\":\"$c\"}" > /tmp/l2.json
  python3 -c "import json;d=json.load(open('/tmp/l2.json'));print('  code $c ->', d.get('error') or ('logged into '+d['center']['name']+' as '+d['user']['role']))"
done

echo "== duplicate owner username at registration (should be refused) =="
curl -s -m 90 -H 'Content-Type: application/json' -X POST "$B/api/auth/register-center" \
  -d "{\"center_name\":\"مركز تالت\",\"owner_name\":\"Test\",\"username\":\"own1$S\",\"password\":\"Testpass123!\"}" | head -c 200
echo
echo "CODES $C1 $C2"
