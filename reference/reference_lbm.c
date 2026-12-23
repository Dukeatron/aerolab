// AeroLab reference solver. CPU, D3Q19, float32. Build: cc -O3 -march=native -ffast-math -fno-finite-math-only reference_lbm.c -o ref -lm
// (add -fopenmp where available). Usage: ./ref sphere|ahmed N U Re T [les wall]   e.g. ./ref ahmed 48 0.1 4.29e6 7
// les = turbulence model 0/1, wall = turbulent wall model 0/1. Default: 1 1 for ahmed, 0 0 for sphere.
// Differs from SPEC Appendix A in one place (agreed 2026-12-23): the wall model's slip is taken from the resting population (g[0]-=add),
// because at edges it otherwise creates or removes air. See docs/measurements.md.
// Lattice units: dx = dt = 1. N = cells across the reference length. T = run length in N/U time units.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define Q 19
static const int C[Q][3]={{0,0,0},{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1},{1,1,0},{-1,-1,0},{1,0,1},{-1,0,-1},
  {0,1,1},{0,-1,-1},{1,-1,0},{-1,1,0},{1,0,-1},{-1,0,1},{0,1,-1},{0,-1,1}};       // opposites are paired: (1,2)(3,4)...
static inline int opp(int i){return i==0?0:((i&1)?i+1:i-1);}
static float W[Q]; static int NX,NY,NZ,N,car,les,wall; static float U,nu; static unsigned char*solid; static float*normal;
static inline long id(int x,int y,int z){return ((long)z*NY+y)*NX+x;}
static int dirOf(int a,int b,int c){for(int i=0;i<Q;i++)if(C[i][0]==a&&C[i][1]==b&&C[i][2]==c)return i;return 0;}

static int inside(double px,double py,double pz){                                 // analytic test shapes
  if(!car){double X=px-4*N,Y=py-3*N,Z=pz-3*N;return X*X+Y*Y+Z*Z<0.25*N*N;}
  double h=1.044/N,X=px*h-1.044,Y=fabs((py-NY/2.0)*h),Z=pz*h-0.05,r=.1,H=.288,B=.389,L=1.044,a=25*M_PI/180;
  if(X<0||X>L||Y>B/2||Z<0||Z>H)return 0;
  if(X<r){double d=r-X,e=fmax(0,Y-(B/2-r)),g=fmax(0,fabs(Z-H/2)-(H/2-r));if(d*d+e*e>r*r||d*d+g*g>r*r)return 0;}
  double xs=L-.222*cos(a);return !(X>xs&&Z>H-(X-xs)*tan(a));}

static inline float feq(int i,float d,const float*u){                             // shifted equilibrium: feq - W[i]
  float cu=3*(C[i][0]*u[0]+C[i][1]*u[1]+C[i][2]*u[2]);
  return W[i]*(d+(1+d)*(cu+.5f*cu*cu-1.5f*(u[0]*u[0]+u[1]*u[1]+u[2]*u[2])));}
static inline void moments(const float*g,float*d,float*u){
  *d=0;u[0]=u[1]=u[2]=0;for(int i=0;i<Q;i++){*d+=g[i];for(int a=0;a<3;a++)u[a]+=C[i][a]*g[i];}for(int a=0;a<3;a++)u[a]/=1+*d;}

// One cell update: src -> dst. Adds the force on the body to F.
static void cell(const float*src,float*dst,long n,int x,int y,int z,float tau0,double*F){
  const long k=id(x,y,z); float g[Q],u[3],d; const float uin[3]={U,0,0};
  if(solid[k])return;
  if(x==0){for(int i=0;i<Q;i++)dst[i*n+k]=feq(i,0,uin);return;}                   // inlet
  if(x==NX-1){for(int i=0;i<Q;i++)g[i]=src[i*n+k-1];moments(g,&d,u);for(int i=0;i<Q;i++)dst[i*n+k]=feq(i,0,u);return;} // outlet, rho=1
  int nb=0,bl[Q];
  for(int i=0;i<Q;i++){                                                           // 1. pull
    int X=x-C[i][0],Y=y-C[i][1],Z=z-C[i][2],o=opp(i);
    if(car&&Z<0){g[i]=src[o*n+k]+6*W[i]*C[i][0]*U;continue;}                      // moving ground
    if(Y<0||Y>=NY||Z<0||Z>=NZ){int b=C[i][1],c=C[i][2];if(Y<0||Y>=NY){b=-b;Y=y;}if(Z<0||Z>=NZ){c=-c;Z=z;}
      g[i]=src[dirOf(C[i][0],b,c)*n+id(X,Y,Z)];continue;}                         // slip side walls and ceiling
    if(!solid[id(X,Y,Z)]){g[i]=src[i*n+id(X,Y,Z)];continue;}
    double lo=0,hi=1;for(int b=0;b<12;b++){double m=.5*(lo+hi);if(inside(x+.5-m*C[i][0],y+.5-m*C[i][1],z+.5-m*C[i][2]))hi=m;else lo=m;}
    float q=hi,v=src[o*n+k];                                                      // 2. Bouzidi interpolated bounce-back
    if(q>=.5f)g[i]=v/(2*q)+(1-1/(2*q))*src[i*n+k];
    else{int X2=x+C[i][0],Y2=y+C[i][1],Z2=z+C[i][2];int ok=X2<NX&&Y2>=0&&Y2<NY&&Z2>=0&&Z2<NZ&&!solid[id(X2,Y2,Z2)];
      g[i]=ok?2*q*v+(1-2*q)*src[o*n+id(X2,Y2,Z2)]:v;}
    for(int a=0;a<3;a++)F[a]+=(v+g[i])*C[o][a];                                   // momentum exchange, gauge pressure
    bl[nb++]=i;}
  if(wall&&nb){                                                                    // 3. turbulent wall model
    float p[Q],*m=normal+3*k,t[3],ut=0,un=0;for(int i=0;i<Q;i++)p[i]=src[i*n+k];moments(p,&d,u);
    for(int a=0;a<3;a++)un+=u[a]*m[a];for(int a=0;a<3;a++){t[a]=u[a]-un*m[a];ut+=t[a]*t[a];}ut=sqrtf(ut);
    if(ut>1e-6f){for(int a=0;a<3;a++)t[a]/=ut;
      float us=.05f*ut;for(int s=0;s<4;s++)us=ut/(2.44f*logf(fmaxf(us*.5f/nu,2))+5.2f);   // log law at y = 0.5 cell
      float Ft=0,S=0;for(int j=0;j<nb;j++){int o=opp(bl[j]);float ct=C[o][0]*t[0]+C[o][1]*t[1]+C[o][2]*t[2];
        Ft+=(p[o]+g[bl[j]]-2*W[o]*d)*ct;S+=W[o]*ct*ct;}
      if(S>1e-6f){float Uw=(Ft-(1+d)*us*us)/(6*(1+d)*S);Uw=fminf(fmaxf(Uw,0),ut); // slip speed that yields the wanted shear
        for(int j=0;j<nb;j++){int o=opp(bl[j]);float ct=C[o][0]*t[0]+C[o][1]*t[1]+C[o][2]*t[2],add=-6*W[o]*(1+d)*ct*Uw;
          g[bl[j]]+=add;g[0]-=add;for(int a=0;a<3;a++)F[a]+=add*C[o][a];}}}}
  moments(g,&d,u);                                                                // 4. collide
  float e[Q],P[6]={0};for(int i=0;i<Q;i++){e[i]=feq(i,d,u);float q=g[i]-e[i];const int*c=C[i];
    P[0]+=c[0]*c[0]*q;P[1]+=c[1]*c[1]*q;P[2]+=c[2]*c[2]*q;P[3]+=c[0]*c[1]*q;P[4]+=c[0]*c[2]*q;P[5]+=c[1]*c[2]*q;}
  float tr=(P[0]+P[1]+P[2])/3;P[0]-=tr;P[1]-=tr;P[2]-=tr;                         // drop the trace: damps sound waves
  float mag=sqrtf(P[0]*P[0]+P[1]*P[1]+P[2]*P[2]+2*(P[3]*P[3]+P[4]*P[4]+P[5]*P[5]));
  float so=(x-(NX-.8f*N))/(.8f*N),si=1-x/(.6f*N);so=so>0?.1f*so*so:0;si=si>0?.1f*si*si:0;  // sponge strengths
  float cs=les?.173f:0,tau=.5f*(tau0+sqrtf(tau0*tau0+18*sqrtf(2)*cs*cs*mag/(1+d)));       // Smagorinsky LES
  for(int i=0;i<Q;i++){const int*c=C[i];
    float ne=4.5f*W[i]*(c[0]*c[0]*P[0]+c[1]*c[1]*P[1]+c[2]*c[2]*P[2]+2*(c[0]*c[1]*P[3]+c[0]*c[2]*P[4]+c[1]*c[2]*P[5]));
    float v=e[i]+(1-1/tau)*ne; dst[i*n+k]=v+si*(feq(i,0,uin)-v)-so*W[i]*d;}}      // 5. sponge

int main(int ac,char**av){
  if(ac<6){puts("usage: ref sphere|ahmed N U Re T [les wall]");return 1;}
  car=!strcmp(av[1],"ahmed");N=atoi(av[2]);U=atof(av[3]);nu=U*N/atof(av[4]);double T=atof(av[5]);les=ac>6?atoi(av[6]):car;wall=ac>7?atoi(av[7]):car;
  for(int i=0;i<Q;i++){int s=abs(C[i][0])+abs(C[i][1])+abs(C[i][2]);W[i]=s==0?1.f/3:s==1?1.f/18:1.f/36;}
  NX=car?4.5*N:12*N;NY=car?1.6*N:6*N;NZ=car?N:6*N;long n=(long)NX*NY*NZ,A=0;
  solid=calloc(n,1);normal=calloc(3*n,4);float*a=malloc(4*Q*n),*b=malloc(4*Q*n);
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++){int s=0;for(int x=0;x<NX;x++)s|=solid[id(x,y,z)]=inside(x+.5,y+.5,z+.5);A+=s;}
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){long k=id(x,y,z);float m[3]={0},l=1e-9;     // normals from the mask
    for(int c=-3;c<=3;c++)for(int e=-3;e<=3;e++)for(int f=-3;f<=3;f++)if(f*f+e*e+c*c<=12&&x+f>=0&&x+f<NX&&y+e>=0&&y+e<NY&&z+c>=0&&z+c<NZ&&solid[id(x+f,y+e,z+c)]){m[0]-=f;m[1]-=e;m[2]-=c;}
    for(int q=0;q<3;q++)l+=m[q]*m[q];for(int q=0;q<3;q++)normal[3*k+q]=m[q]/sqrtf(l);
    float u[3]={solid[k]?0:U,0,0};for(int i=0;i<Q;i++)a[i*n+k]=b[i*n+k]=feq(i,0,u);}
  long steps=T*N/U,cnt=0;double S[3]={0},q=.5*U*U*A;
  for(long t=0;t<steps;t++){double fx=0,fy=0,fz=0;
    #pragma omp parallel for reduction(+:fx,fy,fz)
    for(int z=0;z<NZ;z++){double F[3]={0};for(int y=0;y<NY;y++)for(int x=0;x<NX;x++)cell(a,b,n,x,y,z,3*nu+.5f,F);fx+=F[0];fy+=F[1];fz+=F[2];}
    float*s=a;a=b;b=s;if(t>=steps/2){S[0]+=fx;S[1]+=fy;S[2]+=fz;cnt++;}
    if(!isfinite((float)fx)||fabs(fx)>1e6){printf("diverged at step %ld\n",t);return 1;}
    if(t%(steps/7+1)==0)printf("  t=%.1f Cd=%.4f\n",t*U/N,fx/q);}
  printf("%s N=%d U=%g cells=%.2fM blockage=%.3f Cd=%.4f Cs=%.4f Cl=%.4f\n",av[1],N,U,n/1e6,(double)A/(NY*NZ),S[0]/cnt/q,S[1]/cnt/q,S[2]/cnt/q);}
