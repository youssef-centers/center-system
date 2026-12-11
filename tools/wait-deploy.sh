#!/bin/bash
set -u
B=https://center-system-r1ck.onrender.com
for i in 1 2 3 4; do
  sleep 25
  N=$(curl -s -m 40 -b /tmp/ck_adm "$B/admin" | grep -c 'باسورد جديد للمالك')
  echo "$i: reset-buttons=$N"
  if [ "$N" -gt 0 ]; then break; fi
done
