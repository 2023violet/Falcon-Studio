# 每圈 36 次抖动的独立核对：电流分量、推算的真实转速抖动、旧算法保留的比例。只读，不连接设备。
# 用法: python -I order36_check.py <out-7u 目录>
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from low_speed_relook import *
Kt=.0341
def keep(k,speed,T):
    w=min(.05,tp/(7*abs(speed))/6); q=max(2,round(w/T)); m=q/2; P=sum((i-m)**2 for i in range(q+1)); W=k*abs(speed)
    return abs(sum((i-m)*math.sin((i-m)*W*T) for i in range(q+1))/(P*T)/W)
for r in json.load(open(R+'compare.json'))['rows']:
    x=r['record']; T=x['period_us']*1e-6; s=r['speed_rad_s']
    _,_,_,th,res=fig([corr(c) for c in x['code']],T,s); iq=x['q_a']; m=statistics.fmean(iq)
    A=[[1.,i*T/10,math.cos(36*t),math.sin(36*t)] for i,t in enumerate(th)]
    a=solve(A,[v-m for v in iq]); b=solve(A,res); amp=math.hypot(a[2],a[3]); ang=math.hypot(b[2],b[3])
    # noise floor: neighbouring orders
    nb=[]
    for k in (31,32,33,34,37,38,39,40):
        c=solve([[1.,i*T/10,math.cos(k*t),math.sin(k*t)] for i,t in enumerate(th)],[v-m for v in iq]); nb.append(math.hypot(c[2],c[3]))
    W=36*abs(s); v=[amp*Kt/J/W/math.sqrt(2) for J in (3.0e-6,2.78e-6)]
    print(f"cog={r['enabled']} {s:+.0f}: iq36 {amp*1e3:.1f} mA (neighbours {statistics.fmean(nb)*1e3:.1f}), implied true speed rms {v[0]:.2f}-{v[1]:.2f} rad/s; encoder angle36 {ang*1e3:.2f} mrad = {ang*W/math.sqrt(2):.2f} rad/s rms; metric keeps {keep(36,s,T):.0%} of 36, {keep(14,s,T):.0%} of 14; goal {goal(s):.2f}")
print('keep 36 at 1, 0.5, 15, 30:',[round(keep(36,s,T),2) for s,T in((1,.0062),(.5,.0123),(15,.001),(30,.001))])
