# 2026-12-26 CAL-9F 上电验收（A1 无表 50 次、B 有表 50 次、A2 无表 50 次）的独立重算。不使用固件仓库的分析代码。只读，不连接设备，需要 numpy。
# 用法: python -B -P acceptance_recheck.py <含 a1、b、a2 的目录>
import json,sys,numpy as np
D=sys.argv[1]; N=65536; tp=2*np.pi; O=list(range(1,17))+[20,24,28,33,34,35,36,37,38,39]; KEEP=[k for k in O if k not in(35,36,37)]
rng=np.random.default_rng(1)
def look(c,off):
    off=np.array(off,float); K=len(off); x=c*K/N; i=np.floor(x).astype(int)%K; f=x-np.floor(x); return off[i]+(off[(i+1)%K]-off[i])*f
def spread(th,T,v):
    w=min(.05,tp/(7*abs(v))/6); q=max(2,round(w/T)); a=np.arange(q+1)-q/2; return np.std([a@th[s:s+q+1]/((a@a)*T) for s in range(0,len(th)-q,max(1,q//2))])
def load(r):
    m=json.load(open(f'{D}/{r}/meta.json',encoding='utf-8')); J,Kt,dr=m['inertia'],m['kt'],m['direction']; R=[]
    for l in open(f'{D}/{r}/runs.jsonl',encoding='utf-8'):
        x=json.loads(l); T=x['period_us']*1e-6; v=x['speed']; c=np.array(x['codes'],float); th=dr*np.unwrap((c+look(c,m['lut']['offsets']))*tp/N); t=np.arange(len(th))*T; q=np.array(x['q_a'],float)
        B=np.column_stack([np.ones_like(t),t]+[f(k*th) for k in O for f in(np.cos,np.sin)]); A=np.linalg.lstsq(B,th,rcond=None)[0]; Q=np.linalg.lstsq(B,q,rcond=None)[0]
        C=lambda F,k:complex(F[2+2*O.index(k)],-F[3+2*O.index(k)]); G=Kt/(J*(36*v)**2); a=2+2*O.index(36)
        R.append(dict(v=v,seen=C(A,36),q=C(Q,36),G=G,w=max(1e-4,G*np.sqrt(np.mean([abs(C(Q,k))**2 for k in(33,34,35,37,38,39)]))),s=spread(th-B[:,a:a+2]@A[a:a+2],T,v),raw=spread(th,T,v)))
    return m,R
def fit(rows,lo=6):
    # seen + G q = e/(1+j36v/wc) + torque*(3/v)^2
    u=[x for x in rows if abs(x['v'])>=lo]; v=np.array([x['v'] for x in u]); y=np.array([x['seen']+x['G']*x['q'] for x in u]); w=np.array([x['w'] for x in u]); b=None
    for f in np.arange(80,700,6.):
        M=np.column_stack([1/(1+1j*36*v/tp/f),(3/v)**2+0j]); c=np.linalg.lstsq(M/w[:,None],y/w,rcond=None)[0]; s=np.mean(abs((y-M@c)/w)**2)
        if b is None or s<b[0]: b=(s,f,c)
    return b
enc=lambda F,v:F[2][0]/(1+1j*36*v/tp/F[1])
def fine_part(off,v):
    c=np.arange(0,N,16.); w=min(1,max(0,(25-abs(v))/19)); a=np.round(look(c,off)*w)*tp/N; return 2*np.mean(a*np.exp(-36j*c*tp/N))
def total(rows,F,v): return [np.hypot(x['s'],abs(x['seen']-enc(F,v))*36*abs(v)/2**.5) for x in rows if x['v']==v]
S={r:load(r) for r in('a1','b','a2')}; dr=S['b'][0]['direction']; fine=S['b'][0]['fine']['offsets']; rows={r:S[r][1] for r in S}
A=rows['a1']+rows['a2']; F={r:fit(rows[r]) for r in rows}; F['A']=fit(A); F['all']=fit(A+rows['b']); F['A+']=fit([x for x in A if x['v']>0]); F['A-']=fit([x for x in A if x['v']<0]); F['A6-15']=fit([x for x in A if abs(x['v'])<20])
for k,f in F.items(): print(f"fit {k:5s} error {abs(f[2][0])*1e3:.2f} mrad phase {np.degrees(np.angle(f[2][0])):+.0f} deg, {f[1]:.0f} Hz, torque@3 {abs(f[2][1])*1e3:.2f}")
conj=lambda z:z if dr>0 else np.conj(-z) # code angle -> shaft angle when they run opposite ways
t0=conj(fine_part(fine,3)); print(f"table at 3 rad/s {abs(t0)*1e3:.2f} mrad phase {np.degrees(np.angle(t0)):+.0f} deg (opposite of the error is wanted)")
def boot(rs): 
    o=[]
    for v in {x['v'] for x in rs}:
        p=[x for x in rs if x['v']==v]; o+=[p[i] for i in rng.integers(0,len(p),len(p))]
    return o
BS=[]
for _ in range(150):
    a,b=boot(A),boot(rows['b']); fa=fit(a); fb=fit(b); BS.append((a,b,fa,fb))
print(" v    goal | spread off -> on (own fit) [95% of mean] | on with A's fit | drift | 36 left mrad | iq36 off/on mA | P(on mean meets goal)")
for v in (1,-1,3,-3,6,-6,15,-15,30,-30):
    g=max(.1,.05*abs(v)); a=np.mean(total(A,F['A'],v)); b=total(rows['b'],F['b'],v); bA=np.mean(total(rows['b'],F['A'],v))
    bs=[np.mean(total(x[1],x[3],v)) for x in BS]; d=abs(np.mean(total(rows['a1'],F['a1'],v))-np.mean(total(rows['a2'],F['a2'],v)))
    left=abs(enc(F['A'],v)+conj(fine_part(fine,v)))*1e3; iq=lambda R:np.mean([abs(x['q']) for x in R if x['v']==v])*1e3
    print(f"{v:+4d} {g:.2f} | {a:.3f} -> {np.mean(b):.3f} [{np.percentile(bs,2.5):.3f}-{np.percentile(bs,97.5):.3f}] | {bA:.3f} | {d:.3f} | {left:.2f} | {iq(A):.1f}/{iq(rows['b']):.1f} | {np.mean(np.array(bs)<=g)*100:.0f}% | single runs {min(b):.3f}-{max(b):.3f}")
print("sensitivity: spread with the table on, by the rounds or speeds used for the fit")
for v in (3,-3,6,-6): print(f"{v:+4d}",' '.join(f"{k} {np.mean(total(rows['b'],F[k],v)):.3f}" for k in F))
print("no fit: A -> B change of the order-36 motion (mrad), read by the encoder and computed from the current")
for v in (6,-6,15,-15):
    d=lambda key:np.mean([x[key]*(x['G'] if key=='q' else 1) for x in rows['b'] if x['v']==v])-np.mean([x[key]*(x['G'] if key=='q' else 1) for x in A if x['v']==v])
    a,b=d('seen'),-d('q'); print(f"{v:+4d} encoder {abs(a)*1e3:.2f} @ {np.degrees(np.angle(a)):+.0f}, current {abs(b)*1e3:.2f} @ {np.degrees(np.angle(b)):+.0f} deg")
