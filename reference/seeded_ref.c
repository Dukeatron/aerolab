// The Appendix A solver started from uniform flow plus tiny random noise, so the wake is not held artificially
// mirror-symmetric. ./seeded sphere|ahmed N U Re T les wall noise
#define main ref_main
#include "reference_lbm.c"
#undef main
int main(int ac,char**av){
  if(ac<9)return 1;
  car=!strcmp(av[1],"ahmed");N=atoi(av[2]);U=atof(av[3]);nu=U*N/atof(av[4]);double T=atof(av[5]);les=atoi(av[6]);wall=atoi(av[7]);float amp=atof(av[8]);
  for(int i=0;i<Q;i++){int s=abs(C[i][0])+abs(C[i][1])+abs(C[i][2]);W[i]=s==0?1.f/3:s==1?1.f/18:1.f/36;}
  NX=car?4.5*N:12*N;NY=car?1.6*N:6*N;NZ=car?N:6*N;long n=(long)NX*NY*NZ,A=0;srand(1);
  solid=calloc(n,1);normal=calloc(3*n,4);float*a=malloc(4*Q*n),*b=malloc(4*Q*n);
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++){int s=0;for(int x=0;x<NX;x++)s|=solid[id(x,y,z)]=inside(x+.5,y+.5,z+.5);A+=s;}
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){long k=id(x,y,z);float m[3]={0},l=1e-9;
    for(int c=-3;c<=3;c++)for(int e=-3;e<=3;e++)for(int f=-3;f<=3;f++)if(f*f+e*e+c*c<=12&&x+f>=0&&x+f<NX&&y+e>=0&&y+e<NY&&z+c>=0&&z+c<NZ&&solid[id(x+f,y+e,z+c)]){m[0]-=f;m[1]-=e;m[2]-=c;}
    for(int q=0;q<3;q++)l+=m[q]*m[q];for(int q=0;q<3;q++)normal[3*k+q]=m[q]/sqrtf(l);
    float u[3]={solid[k]?0:U,0,0};for(int i=0;i<Q;i++)a[i*n+k]=b[i*n+k]=feq(i,0,u)+(solid[k]?0:amp*((float)rand()/RAND_MAX-.5f));}
  long steps=T*N/U,cnt=0;double S[3]={0},q=.5*U*U*A;
  for(long t=0;t<steps;t++){double fx=0,fy=0,fz=0;
    #pragma omp parallel for reduction(+:fx,fy,fz)
    for(int z=0;z<NZ;z++){double F[3]={0};for(int y=0;y<NY;y++)for(int x=0;x<NX;x++)cell(a,b,n,x,y,z,3*nu+.5f,F);fx+=F[0];fy+=F[1];fz+=F[2];}
    float*s=a;a=b;b=s;if(t>=steps/2){S[0]+=fx;S[1]+=fy;S[2]+=fz;cnt++;}}
  printf("%s seeded %g N=%d Cd=%.4f Cs=%.4f Cl=%.4f\n",av[1],amp,N,S[0]/cnt/q,S[1]/cnt/q,S[2]/cnt/q);return 0;}
