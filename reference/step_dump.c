// Runs the Appendix A solver for a few steps from a given state, for single-step comparison with the GPU.
// ./step sphere|ahmed N U Re les wall steps in.f32 out.f32     (state is shifted f32, [direction][cell])
#define main ref_main
#include "reference_lbm.c"
#undef main
int main(int ac,char**av){
  if(ac<10)return 1;
  car=!strcmp(av[1],"ahmed");N=atoi(av[2]);U=atof(av[3]);nu=U*N/atof(av[4]);les=atoi(av[5]);wall=atoi(av[6]);int steps=atoi(av[7]);
  for(int i=0;i<Q;i++){int s=abs(C[i][0])+abs(C[i][1])+abs(C[i][2]);W[i]=s==0?1.f/3:s==1?1.f/18:1.f/36;}
  NX=car?4.5*N:12*N;NY=car?1.6*N:6*N;NZ=car?N:6*N;long n=(long)NX*NY*NZ;
  solid=calloc(n,1);normal=calloc(3*n,4);float*a=malloc(4*Q*n),*b=malloc(4*Q*n);
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++)solid[id(x,y,z)]=inside(x+.5,y+.5,z+.5);
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){long k=id(x,y,z);float m[3]={0},l=1e-9;
    for(int c=-3;c<=3;c++)for(int e=-3;e<=3;e++)for(int f=-3;f<=3;f++)if(f*f+e*e+c*c<=12&&x+f>=0&&x+f<NX&&y+e>=0&&y+e<NY&&z+c>=0&&z+c<NZ&&solid[id(x+f,y+e,z+c)]){m[0]-=f;m[1]-=e;m[2]-=c;}
    for(int q=0;q<3;q++)l+=m[q]*m[q];for(int q=0;q<3;q++)normal[3*k+q]=m[q]/sqrtf(l);}
  FILE*f=fopen(av[8],"rb");if(!f||fread(a,4,Q*n,f)!=(size_t)(Q*n))return 2;fclose(f);memcpy(b,a,4*Q*n);
  double F[3]={0};
  for(int t=0;t<steps;t++){F[0]=F[1]=F[2]=0;
    for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++)cell(a,b,n,x,y,z,3*nu+.5f,F);
    float*s=a;a=b;b=s;}
  f=fopen(av[9],"wb");fwrite(a,4,Q*n,f);fclose(f);printf("%.9g %.9g %.9g\n",F[0],F[1],F[2]);return 0;}
