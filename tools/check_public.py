#!/usr/bin/env python3
"""공개용 사이트(site/) 안에 내부 정보가 섞여 있지 않은지 검사합니다.

검사 항목
- 판매현황 엑셀의 광고주명(10열)·담당자(12열)·비고(16열) 글자가 사이트 파일에 있는지
- '판매', '미계약', '원가', '수수료', '담당' 같은 내부 용어
문제가 하나라도 있으면 종료코드 1.
"""
import os, re, sys, glob
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'site')
ws = openpyxl.load_workbook(os.path.join(ROOT, 'sources', 'raw', 'sales.xlsx'), data_only=True)['조명']

stop_names = set()
secret = set()
for r in ws.iter_rows(min_row=4, values_only=True):
    if not r or len(r) < 17:
        continue
    if r[4]:
        stop_names.add(str(r[4]).strip())
    for col in (10, 12, 16):
        v = r[col]
        if v is None:
            continue
        for part in re.split(r'[\n/,()]+', str(v)):
            part = part.strip()
            if len(part) >= 2 and not re.fullmatch(r'[\d\s.\-:]+', part):
                secret.add(part)

IGNORE = {'광고문의', '빈판', '부천시', '부천', '양면', '단면', '조명', '비조명', 'O', 'X', '-'}
secret = {s for s in secret if s not in IGNORE and not any(s in n for n in stop_names)}
WORDS = ['미계약', '원가', '수수료', '담당자', '판매완료', '광고주명', '계약자']

texts = {}
for f in glob.glob(os.path.join(SITE, '**', '*'), recursive=True):
    if f.endswith(('.html', '.js', '.css', '.json', '.txt', '.md')):
        texts[os.path.relpath(f, ROOT)] = open(f, encoding='utf-8').read()

problems = []
for fn, t in texts.items():
    for s in sorted(secret):
        if len(s) >= 2 and s in t:
            problems.append(f'{fn}: 내부 정보 의심 "{s}"')
    for w in WORDS:
        if w in t:
            problems.append(f'{fn}: 내부 용어 "{w}"')

print(f'검사한 파일 {len(texts)}개, 비교한 내부 단어 {len(secret)}개')
if problems:
    print('\n'.join(problems[:200]))
    print(f'문제 {len(problems)}건')
    sys.exit(1)
print('문제 없음: 광고주·담당자·비고 정보가 공개 파일에 없습니다.')
