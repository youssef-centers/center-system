#!/bin/bash
# Local smoke test on PGlite: admin sessions, 401s, damaged cookie, 413, upload brake.
set -u
cd /downloads/center-system
rm -rf /tmp/pgdata-smoke
export PORT=8099 PLATFORM_ADMIN_USER=adm PLATFORM_ADMIN_PASSWORD=admpass PGLITE_DIR=/tmp/pgdata-smoke
node server.mjs > /tmp/smoke.log 2>&1 &
SRV=$!
for i in $(seq 1 40); do
  sleep 1
  if curl -s -o /dev/null http://127.0.0.1:8099/healthz; then break; fi
done
B=http://127.0.0.1:8099
echo "health: $(curl -s $B/healthz)"

echo "1) GET /admin signed out -> $(curl -s -o /tmp/a.html -w '%{http_code}' $B/admin) (expect 401), form: $(grep -c 'name="password"' /tmp/a.html)"

echo "2) POST /admin/login ->"
curl -s -D /tmp/h.txt -o /dev/null -X POST -d 'username=adm&password=admpass' $B/admin/login
head -1 /tmp/h.txt | tr -d '\r'
grep -i '^set-cookie' /tmp/h.txt | sed -E 's/sc_admin=[^;]+/sc_admin=***/' | tr -d '\r'
COOKIE=$(grep -i '^set-cookie' /tmp/h.txt | sed -E 's/^[Ss]et-[Cc]ookie: ([^;]+);.*/\1/' | tr -d '\r')

echo "3) GET /admin with session -> $(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $COOKIE" $B/admin) (expect 200)"
echo "4) GET /admin with damaged cookie -> $(curl -s -o /dev/null -w '%{http_code}' -H 'Cookie: sc_admin=%zz' $B/admin) (expect 401, never 500)"
echo "5) GET /api/state with damaged cookie -> $(curl -s -o /dev/null -w '%{http_code}' -H 'Cookie: sc_admin=%zz' $B/api/state) (expect 4xx, never 500)"
echo "6) bad path segment -> $(curl -s -o /dev/null -w '%{http_code}' -H 'Cookie: sc_admin=%zz' $B/api/group-overview/%zz) (expect 4xx, never 500)"

echo "7) logout ->"
curl -s -D /tmp/h2.txt -o /dev/null -X POST -H "Cookie: $COOKIE" $B/admin/logout
grep -i '^set-cookie' /tmp/h2.txt | sed -E 's/sc_admin=[^;]+/sc_admin=***/' | tr -d '\r'
echo "   same cookie after logout -> $(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $COOKIE" $B/admin) (expect 401)"

echo "8) register a throwaway centre, then the upload brake"
curl -s -c /tmp/cj.txt -o /tmp/reg.json -X POST -H 'Content-Type: application/json' \
  -d '{"center_name":"سنتر اختبار","owner_name":"مالك الاختبار","username":"smoke","password":"smoke12345"}' $B/api/auth/register-center
head -c 120 /tmp/reg.json; echo
CSRF=$(curl -s -b /tmp/cj.txt -c /tmp/cj.txt $B/api/state | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).csrf_token||'')}catch(e){console.log('')}})")
echo "   csrf: ${CSRF:0:10}..."
for i in 1 2 3 4 5 6 7; do
  code=$(curl -s -b /tmp/cj.txt -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "x-csrf-token: $CSRF" \
    -d '{"data_base64":"a,b\n1,2"}' $B/api/preview-table)
  echo "   preview #$i -> $code"
done

echo "9) oversized body -> "
head -c 400000 /dev/zero | tr '\0' 'a' > /tmp/big.txt
python3 - <<'PY' > /tmp/bigbody.json
import json
print(json.dumps({"data_base64": "a" * 400000}))
PY
curl -s -o /tmp/big.out -w '   status %{http_code}\n' -X POST -H 'Content-Type: application/json' --data-binary @/tmp/bigbody.json $B/api/preview-table
head -c 160 /tmp/big.out; echo

kill $SRV 2>/dev/null
wait $SRV 2>/dev/null
echo "--- server log tail ---"
tail -5 /tmp/smoke.log
