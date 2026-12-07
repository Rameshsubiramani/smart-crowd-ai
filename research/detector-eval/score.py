import json, numpy as np, sys
from evalpy import load_gt, evaluate
man=json.load(open('bench-manifest.json')); B=json.load(open('bench-eval.json'))
data=load_gt(); assert len(data)==33
thrs=[round(0.05*i,2) for i in range(1,13)]
dev=[i for i,d in enumerate(data) if d['seq']=='MOT17-09']; test=[i for i,d in enumerate(data) if d['seq']!='MOT17-09']
out={}
for key,r in B['results'].items():
    ev=[x for x in r['res'] if man[x['i']]['set']=='eval']; assert len(ev)==33
    dets=[(np.array([d[:4] for d in x['dets']]).reshape(-1,4),np.array([d[4] for d in x['dets']])) for x in ev]
    sub=lambda idx,t: evaluate([dets[i] for i in idx],[data[i] for i in idx],t)
    best=max(thrs,key=lambda t:(sub(dev,t)['F1'],-t))
    ms=np.array([x['ms'] for x in ev])
    ts={man[x['i']]['seq']:int(sum(1 for d in x['dets'] if d[4]>=best)) for x in r['res'] if man[x['i']]['set']=='ts'}
    out[key]=dict(name=r['name'],backend=r['backend'],thr_dev=best,dev=sub(dev,best),test=sub(test,best),all=sub(range(33),best),
        ms_mean=round(float(ms.mean())),fps=round(1000/float(ms.mean()),2),ms_by_seq={s:round(float(np.mean([x['ms'] for x,d in zip(ev,data) if d['seq']==s]))) for s in ['MOT17-09','MOT17-04','MOT17-02','vtest']},
        sweep_test={t:sub(test,t)['F1'] for t in thrs}, times_square=ts)
    o=out[key]; print(f"{key:18s} thr*={best} TEST P={o['test']['P']} R={o['test']['R']} F1={o['test']['F1']} MAE={o['test']['MAE']} | dev F1={o['dev']['F1']} | {o['ms_mean']} ms ({o['fps']} FPS) {o['backend']}")
json.dump(out,open('browser-results.json','w'),indent=1)
print('GT boxes test', sum(len(data[i]['gt']) for i in test), 'dev', sum(len(data[i]['gt']) for i in dev))

# Leave-one-sequence-out: threshold for each sequence is chosen on the OTHER sequences only (no test-set tuning).
print('\nLOSO (threshold picked on the other sequences):')
seqs=['MOT17-09','MOT17-04','MOT17-02','vtest']; loso={}
for key,r in B['results'].items():
    ev=[x for x in r['res'] if man[x['i']]['set']=='eval']
    dets=[(np.array([d[:4] for d in x['dets']]).reshape(-1,4),np.array([d[4] for d in x['dets']])) for x in ev]
    TP=FP=FN=0; ae=[]; chosen={}
    for s in seqs:
        oth=[i for i,d in enumerate(data) if d['seq']!=s]; ins=[i for i,d in enumerate(data) if d['seq']==s]
        t=max(thrs,key=lambda t:(evaluate([dets[i] for i in oth],[data[i] for i in oth],t)['F1'],-t)); chosen[s]=t
        e=evaluate([dets[i] for i in ins],[data[i] for i in ins],t); TP+=e['TP']; FP+=e['FP']; FN+=e['FN']; ae+= [e['MAE']]*len(ins)
    P=TP/max(1,TP+FP); R=TP/max(1,TP+FN); F=2*P*R/max(1e-9,P+R)
    full=max(thrs,key=lambda t:(evaluate(dets,data,t)['F1'],-t))
    ts={man[x['i']]['seq']:int(sum(1 for d in x['dets'] if d[4]>=full)) for x in r['res'] if man[x['i']]['set']=='ts'}
    loso[key]=dict(P=round(P,3),R=round(R,3),F1=round(F,3),MAE=round(float(np.mean(ae)),2),TP=TP,FP=FP,FN=FN,thr_per_seq=chosen,deploy_thr=full,ms=out[key]['ms_mean'],fps=out[key]['fps'],backend=out[key]['backend'],times_square_at_deploy_thr=ts,ms_by_seq=out[key]['ms_by_seq'])
    print(f"{key:18s} P={P:.3f} R={R:.3f} F1={F:.3f} MAE={np.mean(ae):.2f}  thr/seq={chosen} deploy_thr={full}  TS={ts}")
json.dump(dict(per_split=out,loso=loso),open('browser-results.json','w'),indent=1)
