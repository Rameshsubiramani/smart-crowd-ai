# consecutive-ish frames (every 3rd frame = 10 fps) for temporal smoothing eval
import io, zipfile, urllib.request, os
exec(open('fetch_mot.py').read().split('z=zipfile')[0])
z=zipfile.ZipFile(io.BufferedReader(HF(URL),buffer_size=1<<20)); names=z.namelist()
for seq in ['MOT17-04','MOT17-02']:
    imgs=sorted(n for n in names if f'train/{seq}/img1/' in n and n.endswith('.jpg'))[300:480:3]
    for n in imgs:
        out=os.path.join('seq',n.split('train/')[1]); os.makedirs(os.path.dirname(out),exist_ok=True); open(out,'wb').write(z.read(n))
    print(seq,len(imgs),flush=True)
