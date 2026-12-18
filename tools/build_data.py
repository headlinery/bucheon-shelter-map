"""부천 버스쉘터 공개 지도용 데이터 만들기.

입력(모두 세종미디어그룹 제공 자료 + 공식 자료)
  sources/raw/sales.xlsx  : ① 부천시 버스쉘터 판매현황 (2026-12-15 기준, '조명' 시트)
  sources/부천시버스정류장위치정보_위도경도_250827.csv : 정류소 좌표
  GBIS 경기버스정보 정류소/노선경유 자료(2026-11-29 내려받음) : 좌표 대조, 진행 방향(다음 정류소), 경유 노선
  sources/osm_*.json : 지하철역·주요시설 이름(OpenStreetMap)

공개해서는 안 되는 칸(광고주명, 담당, 판매여부, 설치/종료일, 비고)은 아예 읽어 오지 않는다.
"""
import csv, json, math, os, re, collections, pickle, datetime
import openpyxl

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(BASE, 'sources')
GBIS = '/tmp/claude-0/-home-user/282f455a-0625-53ed-ad7d-617f5d33d8d6/scratchpad/gbis'
OUT = os.path.join(BASE, 'site', 'data')
os.makedirs(OUT, exist_ok=True)

# 엑셀 열 번호 (0부터): 1 지역(구) 2 동 3 등급 4 정류소명칭 5 노선수 6 정류소ID 7 타입 8 게첨방향 9 조명
#                      10 광고주명(비공개) 11 금액 12 담당(비공개) 13 판매(비공개) 14·15 날짜(비공개) 16 비고(비공개)
#                      17 차도면(내부) 18 인도면(외부)
C_GU, C_DONG, C_GRADE, C_NAME, C_ROUTES, C_ID, C_TYPE, C_SIDE, C_LIGHT, C_PRICE, C_IN, C_OUT = 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 17, 18
C_ADV, C_NOTE = 10, 16   # 제외 판단에만 사용, 결과에 넣지 않음

GRADES = ('SSA', 'SA', 'A')


def clean(s):
    return re.sub(r'\s+', ' ', str(s)).strip() if s is not None else ''


def size_text(v):
    t = clean(v)
    if not t or t.lower() == 'x':
        return ''
    return t.replace(' x ', '×').replace('x', '×') if re.search(r'\d', t) else t


def load_sales():
    ws = openpyxl.load_workbook(os.path.join(SRC, 'raw', 'sales.xlsx'), data_only=True)['조명']
    rows = []
    for r in ws.iter_rows(min_row=4, values_only=True):
        if not r[C_ID] or not re.fullmatch(r'\d{5}', str(r[C_ID]).strip()):
            continue  # 합계 줄, 임시 번호(11065-1-…) 등 제외
        if clean(r[C_ADV]) == '광고판 없음' or clean(r[C_TYPE]) in ('', '-'):
            continue  # 광고면이 없는 정류소
        g = clean(r[C_GRADE])
        if g == '미계약' or '미계약' in clean(r[C_NAME]):
            continue  # 계약 대상이 아닌 자리
        rows.append(r)
    return rows


def main():
    rows = load_sales()
    by = collections.OrderedDict()
    for r in rows:
        by.setdefault(str(r[C_ID]).strip(), []).append(r)

    # 좌표: 제공 CSV
    ll = {}
    with open(os.path.join(SRC, '부천시버스정류장위치정보_위도경도_250827.csv'), encoding='cp949') as f:
        for x in csv.DictReader(f):
            ll[x['정류장ID'].strip()] = (float(x['위도']), float(x['경도']))

    # GBIS: 좌표 대조 + 다음 정류소(방향) + 경유 노선
    st = pickle.load(open(os.path.join(GBIS, 'st.pkl'), 'rb'))
    rs = pickle.load(open(os.path.join(GBIS, 'rs.pkl'), 'rb'))
    st = st[st['MOBILE_NO'].notna()]
    gb = {}
    for _, x in st.iterrows():
        k = '%05d' % int(x['MOBILE_NO'])
        if 37.40 < float(x['Y']) < 37.60 and 126.70 < float(x['X']) < 126.90:
            gb[k] = (float(x['Y']), float(x['X']), str(x['STATION_ID']), x['STATION_NM'])
    rs = rs.sort_values(['ROUTE_ID', 'STA_ORDER'])
    nxt = collections.defaultdict(collections.Counter)
    routes = collections.defaultdict(set)
    for rid, grp in rs.groupby('ROUTE_ID'):
        g = grp.reset_index(drop=True)
        for i in range(len(g)):
            mn = g.at[i, 'MOBILE_NO']
            if mn != mn:
                continue
            k = '%05d' % int(mn)
            if k not in by:
                continue
            routes[k].add(str(g.at[i, 'ROUTE_NM']))
            if i + 1 < len(g) and g.at[i + 1, 'STATION_NM'] != g.at[i, 'STATION_NM']:
                nxt[k][g.at[i + 1, 'STATION_NM']] += 1

    def dist(a, b):
        return 6371000 * math.hypot(math.radians(a[0] - b[0]), math.radians(a[1] - b[1]) * math.cos(math.radians(a[0])))

    stops, issues = [], []
    for sid, rr in by.items():
        grades = [clean(r[C_GRADE]) for r in rr if clean(r[C_GRADE]) in GRADES]
        grade = collections.Counter(grades).most_common(1)[0][0] if grades else ''
        name = collections.Counter(clean(r[C_NAME]) for r in rr if clean(r[C_GRADE]) in GRADES or not grades).most_common(1)[0][0]
        name = re.sub(r'\s*\(.*?\)\s*$', '', name)
        gu = clean(rr[0][C_GU]); dong = clean(rr[0][C_DONG])
        nroutes = next((r[C_ROUTES] for r in rr if isinstance(r[C_ROUTES], int)), None)
        coord = ll.get(sid); src = '제공자료'
        g = gb.get(sid)
        if coord and g and dist(coord, g[:2]) > 150:
            issues.append(f'{sid} {name}: 제공 좌표와 GBIS 좌표 {dist(coord, g[:2]):.0f}m 차이 → 제공 좌표 사용')
        if not coord and g:
            coord, src = g[:2], 'GBIS'
        if not coord:
            issues.append(f'{sid} {name}: 좌표 없음 → 지도 표시 제외'); continue
        faces = []
        for r in rr:
            price = r[C_PRICE] if isinstance(r[C_PRICE], (int, float)) and r[C_PRICE] > 0 else None
            side = {'양': '양면', '단': '단면'}.get(clean(r[C_SIDE]), '')
            lit = {'O': '조명', 'X': '비조명'}.get(clean(r[C_LIGHT]).upper(), '')
            faces.append({'code': clean(r[C_TYPE]).upper(), 'side': side, 'lit': lit, 'price': price,
                          'inner': size_text(r[C_IN]), 'outer': size_text(r[C_OUT])})
        prices = [f['price'] for f in faces if f['price']]
        nx = nxt.get(sid)
        stops.append({
            'id': sid, 'name': name, 'gu': gu, 'dong': dong, 'grade': grade,
            'lat': round(coord[0], 7), 'lng': round(coord[1], 7), 'coordSource': src,
            'toward': nx.most_common(1)[0][0] if nx else '',
            'routes': sorted(routes.get(sid, []), key=lambda s: (not s[0].isdigit(), len(s), s)),
            'routeCount': nroutes,
            'faces': faces,
            'priceMin': min(prices) if prices else None, 'priceMax': max(prices) if prices else None,
        })

    # 사진
    pdir = os.path.join(BASE, 'site', 'photos')
    ph = collections.defaultdict(list)
    if os.path.isdir(pdir):
        for fn in sorted(os.listdir(pdir)):
            m = re.match(r'(\d{5})_(\d+)\.jpg$', fn)
            if m:
                ph[m.group(1)].append(fn)
    for s in stops:
        s['photos'] = ph.get(s['id'], [])

    # 지하철역
    subway = []
    seen = set()
    for e in json.load(open(os.path.join(SRC, 'osm_station.json')))['elements']:
        t = e['tags']; nm = t.get('name')
        if not nm or t.get('railway') != 'station':
            continue
        lat = e.get('lat') or e['center']['lat']; lng = e.get('lon') or e['center']['lon']
        key = nm
        if any(abs(lat - a) < 0.003 and abs(lng - b) < 0.003 and n == nm for n, a, b in seen):
            continue
        seen.add((nm, lat, lng))
        subway.append({'name': nm + '역', 'lat': round(lat, 6), 'lng': round(lng, 6)})

    # 주요 시설 (병원·아파트·관공서·백화점·대학)
    pois = []
    for fn, kind in (('osm_major.json', None), ('osm_hosp.json', 'hospital'), ('osm_apt.json', 'apartment')):
        p = os.path.join(SRC, fn)
        try:
            d = json.load(open(p))
        except Exception:
            continue
        for e in d.get('elements', []):
            t = e.get('tags', {}); nm = t.get('name')
            if not nm:
                continue
            c = e.get('center') or e
            if 'lat' not in c:
                continue
            k = kind or ('townhall' if t.get('amenity') == 'townhall' else
                         'school' if t.get('amenity') in ('university', 'college') else 'mall')
            if k == 'apartment' and not re.search(r'아파트|단지|마을|타운|자이|푸르지오|래미안|힐스테이트|편한세상|아이파크|캐슬|주공|현대|삼성|대림|한라|두산|쌍용|롯데|SK|e', nm):
                continue
            if not (37.44 < c['lat'] < 37.56 and 126.73 < c['lon'] < 126.85):
                continue
            nm = nm.replace('Homeplus', '홈플러스')
            if k == 'townhall' and not re.search(r'(시청|구청)$', nm):
                continue  # 주민센터까지 넣으면 지도가 복잡해짐
            if k == 'mall' and not re.search(r'백화점|홈플러스|이마트|스타필드|세이브존|롯데|현대백화점|NC', nm):
                continue
            if k == 'hospital' and (not re.search(r'(병원|의료원|보건소)$', nm) or re.search(r'알콜|정신|한방', nm) or len(nm) < 4):
                continue  # 동네 의원·약국은 제외, 병원급만
            if k == 'school' and not re.search(r'대학교|대학$|캠퍼스', nm):
                continue
            if any(p['name'] == nm and abs(p['lat'] - c['lat']) < 0.004 and abs(p['lng'] - c['lon']) < 0.004 for p in pois):
                continue
            pois.append({'name': nm, 'kind': k, 'lat': round(c['lat'], 6), 'lng': round(c['lon'], 6)})

    meta = {
        'title': '부천시 버스쉘터 광고 지도',
        'operator': '㈜세종미디어그룹',
        'asOf': '2026-12-15',
        'contractPeriod': '2025.08.01 ~ 2028.07.31',
        'stopCount': len(stops),
        'faceCount': sum(len(s['faces']) for s in stops),
        'built': datetime.date.today().isoformat(),
    }
    data = {'meta': meta, 'stops': stops, 'subway': subway, 'pois': pois}
    with open(os.path.join(OUT, 'stops.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(BASE, 'build_issues.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(issues) + '\n')
    print(meta, 'subway', len(subway), 'pois', len(pois))
    print(collections.Counter(s['grade'] or '미지정' for s in stops))
    print('방향 없음', sum(1 for s in stops if not s['toward']), '사진 있음', sum(1 for s in stops if s['photos']))
    print('\n'.join(issues[:30]))


if __name__ == '__main__':
    main()
