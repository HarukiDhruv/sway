using System;
using System.Diagnostics;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

// A small procedural shading surface for the existing transparent WPF window.
// Evaluate the low-frequency flow on a shared lattice and sample alpha at full resolution.
public sealed class EnergyOrb : FrameworkElement {
    const int Side=152, Step=4, Grid=Side/Step+1;
    struct Ink {
        public double R,G,B;
        public Ink(double r,double g,double b){R=r;G=g;B=b;}
        public static Ink Mix(Ink a,Ink b,double k){
            return new Ink(a.R+(b.R-a.R)*k,a.G+(b.G-a.G)*k,a.B+(b.B-a.B)*k);
        }
    }
    static readonly Ink Mist=new Ink(185,216,231), Glacier=new Ink(115,169,203),
        Denim=new Ink(77,117,170), Periwinkle=new Ink(147,159,207),
        Indigo=new Ink(51,67,117), Cornflower=new Ink(106,135,193);
    readonly Ink[,] field=new Ink[Grid,Grid];
    readonly int[] pixels=new int[Side*Side];
    readonly WriteableBitmap image=new WriteableBitmap(Side,Side,96,96,PixelFormats.Pbgra32,null);
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly double[] noise=new double[256];
    double phase,previous,drive,target,flash,errorTint;
    string state="idle";
    public EnergyOrb(){
        Width=Height=76;
        var random=new Random(1947);
        for(int i=0;i<noise.Length;i++)noise[i]=random.NextDouble()*2-1;
        RenderOptions.SetBitmapScalingMode(this,BitmapScalingMode.HighQuality);
        Frame();
    }
    static double Smooth(double a,double b,double x){
        double v=Math.Max(0,Math.Min(1,(x-a)/(b-a)));return v*v*(3-2*v);
    }
    double Noise(double x,double y){
        int i=(int)Math.Floor(x),j=(int)Math.Floor(y);
        double u=Smooth(0,1,x-i),v=Smooth(0,1,y-j);
        int h=i*29+j*71;
        double a=noise[h&255],b=noise[(h+71)&255];
        return (1-v)*(a+u*(noise[(h+29)&255]-a))+v*(b+u*(noise[(h+100)&255]-b));
    }
    static double Pool(double x,double y,double cx,double cy,double sx,double sy){
        double dx=(x-cx)/sx,dy=(y-cy)/sy;return Math.Exp(-dx*dx-dy*dy);
    }
    Ink Shade(double x,double y){
        double t=phase;
        double u=x+.36*Noise(x*1.3+t*.23,y*.95-t*.17);
        double v=y+.34*Noise(y*1.1+t*.18+9,x-t*.15);
        u+=.14*Noise(v*2.1-t*.13,u*1.4+5);
        v+=.12*Noise(u*1.8+t*.21,v*1.2+11);
        Ink c=Ink.Mix(Glacier,Denim,Smooth(-.37,.62,u+.22*v));
        c=Ink.Mix(c,Mist,Pool(u,v,-.83,.53,.66,.75));
        c=Ink.Mix(c,Periwinkle,.90*Pool(u,v,.70,-.68,.63,.72));
        c=Ink.Mix(c,Indigo,Pool(u,v,.46,.43,.59,.61));
        c=Ink.Mix(c,Cornflower,.90*Pool(u,v,.95,.25,.36,.65));
        c=Ink.Mix(c,Periwinkle,.82*Pool(u,v,-.99,-.12,.25,.46));
        return Ink.Mix(c,new Ink(194,84,104),errorTint*.45);
    }
    public void SetState(string next,double fraction,double speed){
        if(next!=state && (next=="detected"||next=="completed"||next=="error"))flash=1;
        state=next;
        target=next=="receiving"?.6+Math.Min(2,Math.Log10(1+Math.Max(0,speed)/100000))+.4*fraction:next=="detected"?.8:0;
    }
    public void Frame(){
        double now=clock.Elapsed.TotalSeconds,dt=Math.Min(.15,now-previous);previous=now;
        double blend=1-Math.Exp(-4*dt);
        drive+=(target-drive)*blend;errorTint+=((state=="error"?1:0)-errorTint)*blend;
        phase+=dt*(.60+drive*.53);flash*=Math.Exp(-2*dt);
        double radius=51+.8*Math.Sin(phase*.8)+flash*1.7;
        double skew=.018*Math.Sin(phase*.52+.4);
        for(int j=0;j<Grid;j++)for(int i=0;i<Grid;i++)
            field[i,j]=Shade((i*Step-76)/radius,(j*Step-76)/radius);
        for(int y=0;y<Side;y++)for(int x=0;x<Side;x++){
            double dx=(x+.5-76)/radius,dy=(y+.5-76)/radius;
            double d=Math.Sqrt(dx*dx*(1+skew)+dy*dy*(1-skew)+.028*dx*dy);
            double core=1-Smooth(.89,1.075,d);
            double outside=Math.Max(0,d-.95);
            double glow=(.24+.13*flash)*Math.Exp(-outside*outside*21)*(1-Smooth(1.32,1.46,d));
            double alpha=core+(1-core)*glow;
            int i=x/Step,j=y/Step;
            double u=(x%Step)/4.0,v=(y%Step)/4.0;
            Ink c=Ink.Mix(Ink.Mix(field[i,j],field[i+1,j],u),Ink.Mix(field[i,j+1],field[i+1,j+1],u),v);
            double lift=.05+.14*flash;
            c=Ink.Mix(c,new Ink(205,230,249),lift*(1-core*.8));
            pixels[y*Side+x]=((int)(255*alpha)<<24)|((int)(c.R*alpha)<<16)|((int)(c.G*alpha)<<8)|(int)(c.B*alpha);
        }
        image.WritePixels(new Int32Rect(0,0,Side,Side),pixels,Side*4,0);
        InvalidateVisual();
    }
    protected override void OnRender(DrawingContext dc){dc.DrawImage(image,new Rect(0,0,Width,Height));}
}
