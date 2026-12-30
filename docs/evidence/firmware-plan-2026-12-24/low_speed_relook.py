# 用保存的 CAL-9 表校正 2026-12-24 的低速原始记录，重算转速波动。只读，不连接设备。
# 用法: python -I low_speed_relook.py <含 encoder.json、tune.json、compare.json 的目录>
import json,math,statistics,sys
R=sys.argv[1].rstrip('/\\')+'/' ; N=65536; tp=2*math.pi
lut=json.load(open(R+'encoder.json')); off=lut.get('offsets') or lut['encoder_lut']['offsets']; K=len(off)
def corr(c):
    s=c*K; i=s//N; f=s-i*N; d=off[(i+1)%K]-off[i]
    return (c+off[i]+(d*f+N//2)//N)%N
def unwrap(c):
    o=[c[0]]
    for a,b in zip(c,c[1:]):
        d=(b-a+N//2)%N-N//2; o.append(o[-1]+d)
    return o
def solve(A,y):
    n=len(A[0]); M=[[sum(r[i]*r[j] for r in A) for j in range(n)]+[sum(r[i]*v for r,v in zip(A,y))] for i in range(n)]
    for i in range(n):
        p=max(range(i,n),key=lambda k:abs(M[k][i])); M[i],M[p]=M[p],M[i]
        for k in range(n):
            if k!=i:
                f=M[k][i]/M[i][i]; M[k]=[a-f*b for a,b in zip(M[k],M[i])]
    return [M[i][n]/M[i][i] for i in range(n)]
def fig(codes,T,speed):
    th=[-tp/N*c for c in unwrap(codes)]; t=[i*T for i in range(len(th))]
    c0,c1=solve([[1.,x] for x in t],th)
    res=[x-c0-c1*u for x,u in zip(th,t)]
    w=min(.05,tp/(7*abs(speed))/6); sp=max(2,round(w/T)); m=sp/2; P=sum((i-m)**2 for i in range(sp+1))
    v=[sum((i-m)*th[s+i] for i in range(sp+1))/(P*T) for s in range(0,len(th)-sp,max(1,sp//2))]
    return c1,statistics.pstdev(v),math.degrees(math.sqrt(sum(r*r for r in res)/len(res))),th,res
def orders(sig,th,ks,T):
    # joint fit over blocks of orders would be costly; whole turns only, one by one with constant
    turns=int(abs(th[-1]-th[0])//tp); 
    if turns<1: return {}
    n=next(i for i in range(len(th)) if abs(th[i]-th[0])>=turns*tp); out={}
    dt=[abs(th[min(i+1,n)]-th[i]) for i in range(n)]; 
    for k in ks:
        a=sum(s*math.cos(k*x)*d for s,x,d in zip(sig,th,dt))/(turns*math.pi); b=sum(s*math.sin(k*x)*d for s,x,d in zip(sig,th,dt))/(turns*math.pi)
        out[k]=math.hypot(a,b)
    return out
def top(o,scale=1,n=6): return ' '.join(f'{k}:{v*scale:.2f}' for k,v in sorted(o.items(),key=lambda x:-x[1])[:n])
def goal(s): return max(.1,.05*abs(s))
def one(label,codes,T,speed,q=None):
    m,s0,r0,th0,_=fig(codes,T,speed); cc=[corr(c) for c in codes]; m,s1,r1,th1,res=fig(cc,T,speed)
    print(f'{label:26s} {speed:+6.1f} rad/s T={T*1e3:.1f}ms turns={abs(th1[-1]-th1[0])/tp:.2f} | std raw {s0:.3f} -> corrected {s1:.3f} (goal {goal(speed):.2f}) | ripple raw {r0:.2f} -> {r1:.2f} deg')
    o=orders(res,th1,range(1,81),T); print('     angle orders mrad :',top(o,1e3)); print('     speed orders rad/s:',top({k:v*k*abs(speed) for k,v in o.items()}))
    if q: print('     iq orders mA      :',top(orders(q,th1,range(1,81),T),1e3))
def without_order(codes,T,speed,k):
    _,_,_,th,res=fig([corr(c) for c in codes],T,speed)
    A=[[1.,i*T/10,math.cos(k*x),math.sin(k*x)] for i,x in enumerate(th)]; x=solve(A,res)
    cl=[t-x[2]*r[2]-x[3]*r[3] for t,r in zip(th,A)]
    w=min(.05,tp/(7*abs(speed))/6); q=max(2,round(w/T)); m=q/2; P=sum((i-m)**2 for i in range(q+1))
    return statistics.pstdev([sum((i-m)*cl[s+i] for i in range(q+1))/(P*T) for s in range(0,len(cl)-q,max(1,q//2))])
if __name__=='__main__':
    print('编码器表 rms %.4f rad = %.2f deg'%(statistics.pstdev(off)*tp/N,math.degrees(statistics.pstdev(off)*tp/N)))
    for r in json.load(open(R+'tune.json'))[0]['rows']:
        a=(r['codes'],r['period_us']*1e-6,r['speed']); one('补偿关(tune)',*a); print('     再去掉 36 次: %.3f'%without_order(*a,36))
    for r in json.load(open(R+'compare.json'))['rows']:
        x=r['record']; a=(x['code'],x['period_us']*1e-6,r['speed_rad_s']); one('补偿'+('开' if r['enabled'] else '关')+'(compare)',*a,x['q_a']); print('     再去掉 36 次: %.3f'%without_order(*a,36))
