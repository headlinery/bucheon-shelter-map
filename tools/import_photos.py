"""드롭박스 커넥터로 받은 현장사진을 크기(바이트)로 정류소에 연결하고, 웹용으로 줄여 저장."""
import json, os, glob, sys
from PIL import Image, ImageOps
BASE=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sel=json.load(open('/home/user/bucheon_src/listing/photo_sel.json'))
bysize={x['size']:(k,i) for k,v in sel.items() for i,x in enumerate(v)}
out=os.path.join(BASE,'site','photos'); os.makedirs(out,exist_ok=True)
n=0
for f in glob.glob('/mnt/user-data/connector-downloads/*/download-*'):
    if not f.lower().endswith(('.jpg','.jpeg','.png')): continue
    s=os.path.getsize(f)
    if s not in bysize: continue
    k,i=bysize[s]; dst=os.path.join(out,f'{k}_{i+1}.jpg')
    if os.path.exists(dst): continue
    try:
        im=ImageOps.exif_transpose(Image.open(f)).convert('RGB')
        im.thumbnail((1600,1600)); im.save(dst,'JPEG',quality=78,optimize=True,progressive=True)
        # 미리보기용 작은 사진
        t=im.copy(); t.thumbnail((480,480)); t.save(dst.replace('.jpg','_s.jpg'),'JPEG',quality=72,optimize=True)
        n+=1
    except Exception as e: print('ERR',f,e)
print('new',n,'total',len([x for x in os.listdir(out) if not x.endswith('_s.jpg')]))
