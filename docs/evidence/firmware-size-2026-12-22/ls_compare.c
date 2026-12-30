#include "ls.h"
#include <stdio.h>
#include <stdlib.h>
typedef double D; 
#define NORMAL(T,NAME,EPS) static void NAME(const D (*X)[3],const D*y,int m,D*th,D*rms,D*bound){ T G[3][4]={0},vv=0; \
 for(int i=0;i<m;i++){T r[4]={(T)X[i][0],(T)X[i][1],(T)X[i][2],(T)y[i]};for(int a=0;a<3;a++)for(int b=0;b<4;b++)G[a][b]+=r[a]*r[b];vv+=r[3]*r[3];} \
 T A[3][4];memcpy(A,G,sizeof A);T d[3];for(int a=0;a<3;a++)d[a]=(T)sqrt(G[a][a]);for(int a=0;a<3;a++){for(int b=0;b<3;b++)A[a][b]/=d[a]*d[b];A[a][3]/=d[a];} \
 for(int k=0;k<3;k++)for(int a=k+1;a<3;a++){T f=A[a][k]/A[k][k];for(int b=k;b<4;b++)A[a][b]-=f*A[k][b];} \
 T t[3];for(int k=2;k>=0;k--){T v=A[k][3];for(int b=k+1;b<3;b++)v-=A[k][b]*t[b];t[k]=v/A[k][k];}for(int a=0;a<3;a++)t[a]/=d[a]; \
 T e=vv,sc=vv;for(int a=0;a<3;a++){T q=2*t[a]*G[a][3];e-=q;sc+=(T)fabs(q);for(int b=0;b<3;b++){T z=t[a]*t[b]*G[a][b];e+=z;sc+=(T)fabs(z);}} \
 *bound=sqrt((D)((8*m+64)*EPS*sc)/m); *rms=e>0?sqrt((D)e/m):-sqrt(-(D)e/m); for(int a=0;a<3;a++)th[a]=t[a]; }
NORMAL(double,nd,2.220446e-16) NORMAL(float,nf,1.1920929e-7)
static D g(void){D s=0;for(int i=0;i<12;i++)s+=rand()/(D)RAND_MAX;return s-6;}
int main(void){ static D X[70000][3],y[70000]; const D lv[8]={1,1,-.75,-.75,.33,-1,.65,-.26};
 struct{const char*n;D R,L,V,Vdt,ni;}c[]={{"2804,无噪声",3.26,.97e-3,.8,.05,0},{"2804,电流噪声3mA",3.26,.97e-3,.8,.05,.003},{"2804,电流噪声10mA",3.26,.97e-3,.8,.05,.01},{"低阻0.1Ω,噪声10mA",.1,.1e-3,.1,.02,.01},{"高阻8Ω,噪声3mA",8,4e-3,2,.05,.003}};
 int W=WINDOW,ms[2]={INTERVALS/WINDOW,60000/WINDOW};
 for(int q=0;q<5;q++)for(int z=0;z<2;z++){ srand(7+q); int m=ms[z]; D i=0,T=200e-6,x=c[q].R*T/c[q].L,a=exp(-x); int k=0;
  D prev=c[q].ni*g(); for(int w=0;w<m;w++){D si=0,sv=0,su=0,i0=prev;for(int s=0;s<W;s++,k++){D v=c[q].V*lv[(k/LEVEL)%8],u=(i>0)?1.33:-1.33; if(fabs(i)<.02)u=1.33*i/.02; D e=v-c[q].Vdt*u; i=a*i+(1-a)*e/c[q].R; D im=i+c[q].ni*g(); si+=.5*(prev+im);sv+=v;su+=u;prev=im;}
   X[w][0]=si/W;X[w][1]=(prev-i0)/(W*T);X[w][2]=su/W;y[w]=sv/W;}
  D a1[3],r1,b1,a2[3],r2,b2;nd(X,y,m,a1,&r1,&b1);nf(X,y,m,a2,&r2,&b2);struct ls s;ls_init(&s,3);for(int w=0;w<m;w++){float f[3]={X[w][0],X[w][1],X[w][2]};ls_add(&s,f,y[w]);}float th[3],rss;ls_solve(&s,3,th,&rss);D r3=sqrt(rss/m);
  #define P(t,k) (100*((t)[k]/a1[k]-1))
  printf("%-24s m=%5d | 双精度 R=%.5f L=%.4fmH rms=%.4gmV | 单精度旧算法 dR=%+.4f%% dL=%+.4f%% rms=%.4g(误差界%.3g)mV | 单精度正交 dR=%+.5f%% dL=%+.5f%% dVdt=%+.4f%% rms=%.4gmV\n",c[q].n,m,a1[0],a1[1]*1e3,r1*1e3,P(a2,0),P(a2,1),r2*1e3,b2*1e3,P(th,0),P(th,1),P(th,2),r3*1e3);
 } }
