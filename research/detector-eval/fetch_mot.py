import io, zipfile, urllib.request, os
URL='https://motchallenge.net/data/MOT17Det.zip'
class HF(io.RawIOBase):
    def __init__(s,u): s.u=u; s.pos=0; s.size=int(urllib.request.urlopen(urllib.request.Request(u,method='HEAD')).headers['Content-Length'])
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.pos
    def seek(s,o,w=0): s.pos={0:o,1:s.pos+o,2:s.size+o}[w]; return s.pos
    def readinto(s,b):
        n=len(b)
        if s.pos>=s.size: return 0
        end=min(s.size,s.pos+n)-1
        d=urllib.request.urlopen(urllib.request.Request(s.u,headers={'Range':f'bytes={s.pos}-{end}'})).read()
        b[:len(d)]=d; s.pos+=len(d); return len(d)
z=zipfile.ZipFile(io.BufferedReader(HF(URL),buffer_size=1<<20))
names=z.namelist()
want=[]
for seq,step in [('MOT17-09',50),('MOT17-04',100),('MOT17-02',60)]:
    gt=[n for n in names if f'train/{seq}/gt/gt.txt' in n]; want+=gt
    imgs=sorted(n for n in names if f'train/{seq}/img1/' in n and n.endswith('.jpg'))
    want+=imgs[::step][:10]
for n in want:
    out=os.path.join('mot',n.split('train/')[1]); os.makedirs(os.path.dirname(out),exist_ok=True)
    open(out,'wb').write(z.read(n)); print(out)
