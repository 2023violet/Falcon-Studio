# 2026-12-25 低速复测（84 次）的独立重算，不使用固件仓库的分析代码。只读，不连接设备，需要 numpy。
# 用法: python -B -P retest_check.py <含 meta.json、runs.jsonl 的目录>
import json,sys,numpy as np
D=sys.argv[1]; m=json.load(open(D+'/meta.json',encoding='utf-8')); off=np.array(m['lut']['offsets'],float); K=len(off); N=65536; tp=2*np.pi
J,Kt,dr=m['inertia'],m['kt'],m['direction']; print('J',J,'Kt',Kt,'dir',dr,'kp',m['before']['velocity-kp'])
rows=[json.loads(l) for l in open(D+'/runs.jsonl',encoding='utf-8')]
def theta(c):
    c=np.array(c,float); x=c*K/N; i=np.floor(x).astype(int)%K; f=x-np.floor(x); return dr*np.unwrap((c+off[i]+(off[(i+1)%K]-off[i])*f)*tp/N)
def spread(th,T,v):
    w=min(.05,tp/(7*abs(v))/6); q=max(2,round(w/T)); a=np.arange(q+1)-q/2; return np.std([a@th[s:s+q+1]/((a@a)*T) for s in range(0,len(th)-q,max(1,q//2))])
O=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,16,20,24,28,33,34,35,36,37,38,39,42,48,56,60,72,84]
res={}
for r in rows:
    T=r['period_us']*1e-6; th=theta(r['codes']); t=np.arange(len(th))*T; q=np.array(r['q_a'],float); v=r['speed']
    B=np.column_stack([np.ones_like(t),t]+[f(k*th) for k in O for f in(np.cos,np.sin)])
    A=np.linalg.lstsq(B,th,rcond=None)[0]; Q=np.linalg.lstsq(B,q,rcond=None)[0]
    c=lambda F,k:complex(F[2+2*O.index(k)],-F[3+2*O.index(k)])
    mv=-Kt*c(Q,36)/(J*(36*v)**2); W=36*abs(v)/2**.5
    no=np.sqrt(np.mean([abs(c(Q,k))**2 for k in(33,34,35,37,38,39)]))
    res.setdefault((v,r['case']),[]).append(dict(std=spread(th,T,v),fw=r['std'],iq=abs(c(Q,36)),no=no,shake=abs(mv)*W,fwshake=r['shake36_rad_s'],rest=c(A,36)-mv,seen=c(A,36),A=[abs(c(A,k)) for k in O],s36=spread(th-B[:,2+2*O.index(36):4+2*O.index(36)]@A[2+2*O.index(36):4+2*O.index(36)],T,v)))
print('max |std mine-theirs|',max(abs(x['std']-x['fw']) for p in res.values() for x in p),' max |shake diff|',max(abs(x['shake']-x['fwshake']) for p in res.values() for x in p))
print('speed case  std mean(each)            goal ok | iq36/noise mA shake36 | incl.36 | rest36 mrad phase | top orders mrad')
for (v,cs),p in sorted(res.items(),key=lambda k:(abs(k[0][0]),-k[0][0],['off','on','half'].index(k[0][1]))):
    g=max(.1,.05*abs(v)); a=np.mean([x['A'] for x in p],0); top=sorted(zip(a*1e3,O),reverse=True)[:5]; rs=np.mean([x['rest'] for x in p]); f=lambda k:np.mean([x[k] for x in p])
    tot=[np.hypot(x['s36'],x['shake']) for x in p]
    print(f"{v:+5.1f} {cs:4s} {f('std'):.3f} ({' '.join('%.3f'%x['std'] for x in p)}) {g:.2f} {'Y' if all(x['std']<=g for x in p) else 'n'} | {f('iq')*1e3:4.1f}/{f('no')*1e3:.1f} {f('shake'):.2f} | {np.mean(tot):.2f} {'Y' if max(tot)<=g else 'n'} | {abs(rs)*1e3:.2f} {np.degrees(np.angle(rs)):+4.0f} | "+' '.join(f'{o}:{x:.2f}' for x,o in top))
print('\nshake36 without using the current: seen36 minus the fixed encoder error (mean rest36 at 6 / at 15 rad/s, same direction)')
for v in (.5,-.5,1,-1,3,-3,6,-6):
    s=np.sign(v); e6=np.mean([x['rest'] for c in('off','on') for x in res[(6*s,c)]]); e15=np.mean([x['rest'] for c in('off','on') for x in res[(15*s,c)]])
    for cs in ('off','on','half'):
        if (v,cs) not in res: continue
        p=res[(v,cs)]; W=36*abs(v)/2**.5; g=max(.1,.05*abs(v))
        a=[np.mean([abs(x['seen']-e)*W for x in p]) for e in (e6,e15)]; s36=np.mean([x['s36'] for x in p])
        print(f"{v:+4.1f} {cs:4s} shake {a[0]:.2f}..{a[1]:.2f} (from current {np.mean([x['shake'] for x in p]):.2f}), total {np.hypot(s36,a[0]):.2f}..{np.hypot(s36,a[1]):.2f}, goal {g:.2f}")
print('gain check at 6: rest on vs half', [round(abs(np.mean([x['rest'] for x in res[(v,'on')]])-np.mean([x['rest'] for x in res[(v,'half')]]))*1e3,2) for v in(6,-6)],'mrad; moved on', [round(np.mean([abs(x['seen']-x['rest']) for x in res[(v,'on')]])*1e3,2) for v in (6,-6)])
