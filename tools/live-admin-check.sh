#!/bin/bash
set -u
B=https://center-system-r1ck.onrender.com
rm -f /tmp/ck_adm
echo "== admin login =="
curl -s -m 60 -c /tmp/ck_adm -o /dev/null -w 'login:%{http_code}\n' -X POST "$B/admin/login" -d 'username=youssef&password=CenterAdmin2026!Yz'
echo "== admin page has reset button? =="
curl -s -m 60 -b /tmp/ck_adm "$B/admin" > /tmp/admin_page.html
grep -c 'باسورد جديد للمالك' /tmp/admin_page.html
grep -o 'name="center_id" value="[^"]*"' /tmp/admin_page.html | head -3
