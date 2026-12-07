import numpy as np, onnxruntime as ort, glob, os, time, csv, sys, json
from PIL import Image
def load_gt():
    data=[]
    for seq in ['MOT17-09','MOT17-04','MOT17-02']:
        g=np.loadtxt(f'mot/{seq}/gt/gt.txt',delimiter=',')
        for f in sorted(glob.glob(f'mot/{seq}/img1/*.jpg')):
            fr=int(os.path.basename(f)[:-4]); r=g[g[:,0]==fr]
            cnt=(r[:,7]==1)&(r[:,6]==1)&(r[:,8]>=0.25)
            data.append(dict(img=f,seq=seq,gt=r[cnt][:,2:6],ign=r[~cnt][:,2:6]))
    rows=list(csv.DictReader(open('/workspace/smart-crowd-ai/public/samples/research/gt_boxes.csv')))
    for fn in ['frame_2.jpg','frame_6.jpg','frame_10.jpg']:
        b=np.array([[float(x[k]) for k in 'xywh'] for x in rows if x['filename']==fn]).reshape(-1,4)
        data.append(dict(img='/workspace/smart-crowd-ai/public/samples/research/'+fn,seq='vtest',gt=b,ign=np.zeros((0,4))))
    return data
def iou(a,b):
    if len(a)==0 or len(b)==0: return np.zeros((len(a),len(b)))
    ax2=a[:,0]+a[:,2]; ay2=a[:,1]+a[:,3]; bx2=b[:,0]+b[:,2]; by2=b[:,1]+b[:,3]
    iw=np.clip(np.minimum(ax2[:,None],bx2[None])-np.maximum(a[:,0][:,None],b[:,0][None]),0,None)
    ih=np.clip(np.minimum(ay2[:,None],by2[None])-np.maximum(a[:,1][:,None],b[:,1][None]),0,None)
    inter=iw*ih; return inter/(a[:,2:].prod(1)[:,None]+b[:,2:].prod(1)[None]-inter+1e-9)
def nms(b,s,thr):
    o=np.argsort(-s); keep=[]
    while len(o):
        i=o[0]; keep.append(i)
        if len(o)==1: break
        io=iou(b[i:i+1],b[o[1:]])[0]; o=o[1:][io<thr]
    return np.array(keep,dtype=int)
class Yolo:
    def __init__(s,path): s.sess=ort.InferenceSession(path,providers=['CPUExecutionProvider']); s.name=os.path.basename(path)
    def run(s,img,S):  # img: HxWx3 uint8 -> boxes xywh, scores (person)
        H,W=img.shape[:2]; r=min(S/W,S/H); nw,nh=round(W*r),round(H*r)
        im=np.array(Image.fromarray(img).resize((nw,nh),Image.BILINEAR)); pad=np.full((S,S,3),114,np.uint8); px,py=(S-nw)//2,(S-nh)//2; pad[py:py+nh,px:px+nw]=im
        x=pad.transpose(2,0,1)[None].astype(np.float32)/255
        o=s.sess.run(None,{s.sess.get_inputs()[0].name:x})[0][0]  # 84xN
        sc=o[4]; m=sc>0.05; c=o[:4,m].T; sc=sc[m]
        b=np.stack([(c[:,0]-c[:,2]/2-px)/r,(c[:,1]-c[:,3]/2-py)/r,c[:,2]/r,c[:,3]/r],1)
        return b,sc
def detect(model,img,S,tiles=0,nms_thr=0.5):
    b,s=model.run(img,S); B=[b]; Sc=[s]
    if tiles:
        H,W=img.shape[:2]; n=tiles; ov=0.2; tw=int(W/(n-(n-1)*ov)); th=int(H/(n-(n-1)*ov))
        for i in range(n):
            for j in range(n):
                x0=int(j*tw*(1-ov)); y0=int(i*th*(1-ov)); crop=img[y0:y0+th,x0:x0+tw]
                bb,ss=model.run(crop,S); bb[:,0]+=x0; bb[:,1]+=y0
                # drop tile boxes cut by an inner tile edge (partial people) – the full-frame pass covers them
                edge=((bb[:,0]<x0+2)&(x0>0))|((bb[:,1]<y0+2)&(y0>0))|((bb[:,0]+bb[:,2]>x0+tw-2)&(x0+tw<W))|((bb[:,1]+bb[:,3]>y0+th-2)&(y0+th<H))
                B.append(bb[~edge]); Sc.append(ss[~edge])
    b=np.concatenate(B); s=np.concatenate(Sc); k=nms(b,s,nms_thr) if len(s) else np.array([],int)
    return b[k],s[k]
def evaluate(dets,data,thr):
    TP=FP=FN=0; ae=[]
    for (b,s),d in zip(dets,data):
        b=b[s>=thr]; s=s[s>=thr]; o=np.argsort(-s); b=b[o]
        gt=d['gt']; used=np.zeros(len(gt),bool); M=iou(b,gt); Mi=iou(b,d['ign'])
        tp=fp=0
        for i in range(len(b)):
            j=-1; best=0.5
            for k in range(len(gt)):
                if not used[k] and M[i,k]>=best: best=M[i,k]; j=k
            if j>=0: used[j]=True; tp+=1
            elif Mi.shape[1] and Mi[i].max()>=0.5: pass
            else: fp+=1
        TP+=tp; FP+=fp; FN+=len(gt)-used.sum(); ae.append(abs((tp+fp)-len(gt)))
    P=TP/max(1,TP+FP); R=TP/max(1,TP+FN); F=2*P*R/max(1e-9,P+R)
    return dict(P=round(P,3),R=round(R,3),F1=round(F,3),MAE=round(float(np.mean(ae)),2),TP=int(TP),FP=int(FP),FN=int(FN))
if __name__=='__main__':
    data=load_gt(); imgs=[np.array(Image.open(d['img']).convert('RGB')) for d in data]
    print('frames',len(data),'gt boxes',sum(len(d['gt']) for d in data))
    res={}
    for mp in sys.argv[1:]:
        m=Yolo(mp)
        for S,t in [(640,0),(960,0),(640,2)]:
            t0=time.time(); dets=[detect(m,im,S,t) for im in imgs]; ms=(time.time()-t0)/len(imgs)*1000
            key=f'{m.name} {S}{" tiles2x2+full" if t else ""}'; out={}
            for thr in [0.15,0.25,0.35,0.45]:
                out[thr]={'all':evaluate(dets,data,thr),'dev(MOT17-09)':evaluate([x for x,d in zip(dets,data) if d['seq']=='MOT17-09'],[d for d in data if d['seq']=='MOT17-09'],thr),'test':evaluate([x for x,d in zip(dets,data) if d['seq']!='MOT17-09'],[d for d in data if d['seq']!='MOT17-09'],thr)}
            res[key]={'ms_per_frame_cpu_python':round(ms),'by_thr':out}; print(key,round(ms),'ms', {t:(o['all']['F1'],o['all']['MAE']) for t,o in out.items()},flush=True)
    json.dump(res,open('py-results.json','w'),indent=1)
