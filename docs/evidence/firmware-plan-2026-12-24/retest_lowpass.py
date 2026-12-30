# 2026-12-25 低速复测（84 次）的第二次独立重算：编码器误差按一阶低通拟合。不使用固件仓库的分析代码。只读，不连接设备，需要 numpy。
# 用法: python -B -P retest_lowpass.py <含 meta.json、runs.jsonl 的目录>
import json,sys,numpy as np
D=sys.argv[1]; m=json.load(open(D+'/meta.json',encoding='utf-8')); off=np.array(m['lut']['offsets'],float); K=len(off); N=65536; tp=2*np.pi
J,Kt,dr=m['inertia'],m['kt'],m['direction']; O=list(range(1,17))+[20,24,28,33,34,35,36,37,38,39]
def theta(c):
    c=np.array(c,float); x=c*K/N; i=np.floor(x).astype(int)%K; f=x-np.floor(x); return dr*np.unwrap((c+off[i]+(off[(i+1)%K]-off[i])*f)*tp/N)
def spread(th,T,v):
    w=min(.05,tp/(7*abs(v))/6); q=max(2,round(w/T)); a=np.arange(q+1)-q/2; return np.std([a@th[s:s+q+1]/((a@a)*T) for s in range(0,len(th)-q,max(1,q//2))])
R=[]
for l in open(D+'/runs.jsonl',encoding='utf-8'):
    r=json.loads(l); T=r['period_us']*1e-6; th=theta(r['codes']); t=np.arange(len(th))*T; q=np.array(r['q_a'],float); v=r['speed']
    B=np.column_stack([np.ones_like(t),t]+[f(k*th) for k in O for f in(np.cos,np.sin)]); A=np.linalg.lstsq(B,th,rcond=None)[0]; Q=np.linalg.lstsq(B,q,rcond=None)[0]
    c=lambda F,k:complex(F[2+2*O.index(k)],-F[3+2*O.index(k)]); G=Kt/(J*(36*v)**2); a=2+2*O.index(36)
    R.append(dict(v=v,case=r['case'],seen=c(A,36),rest=c(A,36)+G*c(Q,36),w=max(1e-4,G*np.sqrt(np.mean([abs(c(Q,k))**2 for k in(33,34,35,37,38,39)]))),s=spread(th-B[:,a:a+2]@A[a:a+2],T,v)))
def fit(rows,lo):
    u=[x for x in rows if abs(x['v'])>=lo]; v=np.array([x['v'] for x in u]); y=np.array([x['rest'] for x in u]); w=np.array([x['w'] for x in u]); b=None
    for f in np.arange(60,1500,2.):
        M=np.column_stack([1/(1+1j*36*v/tp/f),(3/v)**2+0j]); c=np.linalg.lstsq(M/w[:,None],y/w,rcond=None)[0]; s=np.mean(abs((y-M@c)/w)**2)
        if b is None or s<b[0]: b=(s,f,c,np.sqrt(np.mean(abs(y-M@c)[abs(v)>=6]**2)))
    return b
for cs in ('off','on'):
    s,f,c,mis=fit([x for x in R if x['case']==cs],3); print(f"{cs}: error {abs(c[0])*1e3:.2f} mrad, {f:.0f} Hz, torque@3 {abs(c[1])*1e3:.2f}, misfit {mis*1e3:.2f}")
s,f,c,mis=fit(R,6); print(f"all >=6: {abs(c[0])*1e3:.2f} mrad {f:.0f} Hz")
for v in (.5,1,3,6,15,30):
  for sg in (1,-1):
    o=[]
    for cs in ('off','on','half'):
        p=[x for x in R if x['v']==sg*v and x['case']==cs]
        if p:
            t=[np.hypot(x['s'],abs(x['seen']-c[0]/(1+1j*36*x['v']/tp/f))*36*v/2**.5) for x in p]; o.append(f"{cs} {np.mean(t):.3f} ({min(t):.3f}-{max(t):.3f})")
    print(f"{sg*v:+5.1f} goal {max(.1,.05*v):.2f} | "+' | '.join(o))
