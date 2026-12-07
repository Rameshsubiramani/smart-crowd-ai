# Count MAE per frame on consecutive frames (10 fps), raw detection count vs the app's tracking-smoothed count (port of Tracker.stableCount).
import json, numpy as np, os, math
man=json.load(open('bench-manifest.json')); B=json.load(open('bench-seq.json'))
def iou(a,b):
    x1=max(a['x'],b['x']); y1=max(a['y'],b['y']); x2=min(a['x']+a['w'],b['x']+b['w']); y2=min(a['y']+a['h'],b['y']+b['h'])
    i=max(0,x2-x1)*max(0,y2-y1); return i/((a['w']*a['h']+b['w']*b['h']-i) or 1)
class Tracker:
    def __init__(s): s.tracks=[]; s.nid=1; s.iouThr=0.25; s.maxMissed=10; s.highThr=0.6
    def update(s,dets):
        un=set(range(len(s.tracks)))
        def assign(pool):
            left=[]
            for d in sorted(pool,key=lambda d:-d['score']):
                best=-1; bs=0
                for i in un:
                    t=s.tracks[i]; sc=iou(t,d)
                    if sc<s.iouThr:
                        dist=math.hypot(t['x']+t['w']/2-(d['x']+d['w']/2),t['y']+t['h']/2-(d['y']+d['h']/2)); lim=max(t['w'],t['h'])*0.6
                        sc=s.iouThr*(1-dist/lim) if dist<lim else 0
                    if sc>bs: bs=sc; best=i
                if best>=0 and bs>0: t=s.tracks[best]; t.update(d); t['age']+=1; t['missed']=0; un.discard(best)
                else: left.append(d)
            return left
        high=[d for d in dets if d['score']>=s.highThr]; low=[d for d in dets if d['score']<s.highThr]
        nh=assign(high); assign(low)
        for i in un: s.tracks[i]['missed']+=1
        for d in nh+[d for d in low if d['score']>=s.highThr*0.75 and not any(t['missed']==0 and iou(t,d)>0.3 for t in s.tracks)]:
            s.tracks.append(dict(d,id=s.nid,age=1,missed=0)); s.nid+=1
        s.tracks=[t for t in s.tracks if t['missed']<=s.maxMissed]
    def stable(s): return sum(1 for t in s.tracks if (t['missed']==0 and (t['age']>=2 or t['score']>=s.highThr)) or (0<t['missed']<=2 and t['age']>=3))
gt={}
for seq in ['MOT17-04','MOT17-02']:
    g=np.loadtxt(f'seq/{seq}/gt/gt.txt' if os.path.exists(f'seq/{seq}/gt/gt.txt') else f'mot/{seq}/gt/gt.txt',delimiter=',')
    gt[seq]=g
res={}
for key,thr in [('lite_mobilenet_v2',0.4),('mobilenet_v2',0.4),('yolo-640',0.15),('yolo-960',0.15)]:
    if key not in B['results']: continue
    out={}
    for seq in ['MOT17-04','MOT17-02']:
        tr=Tracker(); raw=[]; sm=[]; g=[]
        for x in B['results'][key]['res']:
            m=man[x['i']]
            if m['seq']!=seq: continue
            fr=int(os.path.basename(m['path'])[:-4]); r=gt[seq][gt[seq][:,0]==fr]; g.append(int(((r[:,7]==1)&(r[:,6]==1)&(r[:,8]>=0.25)).sum()))
            dets=[dict(x=d[0],y=d[1],w=d[2],h=d[3],score=d[4]) for d in x['dets'] if d[4]>=thr]
            tr.update(dets); raw.append(len(dets)); sm.append(tr.stable())
        raw,sm,g=map(np.array,(raw,sm,g))
        out[seq]=dict(frames=len(g),gt_mean=round(float(g.mean()),1),raw_MAE=round(float(np.abs(raw-g).mean()),2),smoothed_MAE=round(float(np.abs(sm-g).mean()),2),
                      raw_jitter=round(float(np.abs(np.diff(raw)).mean()),2),smoothed_jitter=round(float(np.abs(np.diff(sm)).mean()),2),gt_jitter=round(float(np.abs(np.diff(g)).mean()),2))
    res[key]=out; print(key,thr,out)
json.dump(res,open('smoothing-results.json','w'),indent=1)
