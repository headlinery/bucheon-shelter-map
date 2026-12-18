#!/bin/bash
# OpenStreetMap에서 병원·아파트 이름 받기 (서버가 불안정하면 여러 번 재시도)
cd "$(dirname "$0")/.."
get(){ for i in $(seq 1 12); do for u in https://overpass.kumi.systems/api/interpreter https://overpass-api.de/api/interpreter; do
  curl -sS --max-time 100 -o "$1.tmp" -G --data-urlencode "data=[out:json][timeout:80];$2out center tags;" $u 2>/dev/null
  if grep -q '"elements"' "$1.tmp" 2>/dev/null; then mv "$1.tmp" "$1"; echo "$1 ok"; return; fi; done; sleep 20; done; echo "$1 FAIL"; }
get sources/osm_hosp.json 'nwr["amenity"="hospital"](37.46,126.74,37.54,126.83);'
get sources/osm_apt.json 'way["landuse"="residential"]["name"](37.46,126.74,37.54,126.83);'
