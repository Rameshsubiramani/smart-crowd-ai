import json, numpy as np, os
exec(open('smooth_eval.py').read().split('gt={}')[0])
class T2(Tracker):
    def update(s,dets):
        # same as Tracker but every unmatched detection starts a track (thresholding already done by minScore)
        un=set(range(len(s.tracks))); left=[]
        for d in sorted(dets,key=lambda d:-d['score']):
            best=-1; bs=0
            for i in un:
                t=s.tracks[i]; sc=iou(t,d)
                if sc<s.iouThr:
                    dist=math.hypot(t['x']+t['w']/2-(d['x']+d['w']/2),t['y']+t['h']/2-(d['y']+d['h']/2)); lim=max(t['w'],t['h'])*0.6
                    sc=s.iouThr*(1-dist/lim) if dist<lim else 0
                if sc>bs: bs=sc; best=i
            if best>=0: t=s.tracks[best]; t.update(d); t['age']+=1; t['missed']=0; un.discard(best)
            else: left.append(d)
        for i in un: s.tracks[i]['missed']+=1
        for d in left: s.tracks.append(dict(d,id=s.nid,age=1,missed=0)); s.nid+=1
        s.tracks=[t for t in s.tracks if t['missed']<=s.maxMissed]
    def recovered(s): return sum(1 for t in s.tracks if 0<t['missed']<=2 and t['age']>=3)
gt={seq:np.loadtxt(f'mot/{seq}/gt/gt.txt',delimiter=',') for seq in ['MOT17-04','MOT17-02']}
for key,thr in [('lite_mobilenet_v2',0.4),('yolo-640',0.15),('yolo-960',0.15)]:
    for seq in ['MOT17-04','MOT17-02']:
        tr=T2(); raw=[]; rec=[]; g=[]
        for x in B['results'][key]['res']:
            m=man[x['i']]
            if m['seq']!=seq: continue
            fr=int(os.path.basename(m['path'])[:-4]); r=gt[seq][gt[seq][:,0]==fr]; g.append(int(((r[:,7]==1)&(r[:,6]==1)&(r[:,8]>=0.25)).sum()))
            dets=[dict(x=d[0],y=d[1],w=d[2],h=d[3],score=d[4]) for d in x['dets'] if d[4]>=thr]
            tr.update(dets); raw.append(len(dets)); rec.append(len(dets)+tr.recovered())
        raw,rec,g=map(np.array,(raw,rec,g))
        med=lambda a,k: np.array([np.median(a[max(0,i-k+1):i+1]) for i in range(len(a))])
        def st(a): return f"MAE {np.abs(a-g).mean():.2f} jit {np.abs(np.diff(a)).mean():.2f}"
        print(key,seq,'raw',st(raw),'| med3',st(np.round(med(raw,3))),'| med5',st(np.round(med(raw,5))),'| rec',st(rec),'| rec+med3',st(np.round(med(rec,3))),'| rec+med5',st(np.round(med(rec,5))))
