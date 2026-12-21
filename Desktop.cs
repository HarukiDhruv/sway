using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Threading;

class FluxDesktop : ApplicationContext {
    readonly string app=AppDomain.CurrentDomain.BaseDirectory;
    readonly string data;
    readonly NotifyIcon tray=new NotifyIcon();
    readonly Control ui=new Control();
    readonly Process backend=new Process();
    Form qr;
    bool closing;
    static bool Private(string ip){
        var p=ip.Split('.');
        return p.Length==4 && (p[0]=="10" || (p[0]=="192" && p[1]=="168") || (p[0]=="172" && int.Parse(p[1])>=16 && int.Parse(p[1])<=31));
    }
    public FluxDesktop(){
        string project=Path.GetFullPath(Path.Combine(app,@"..\.."));
        string appData=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string legacy=Path.Combine(appData,"StarkFlux");
        string profile=File.Exists(Path.Combine(legacy,".local","address"))?legacy:Path.Combine(appData,"Sway");
        data=File.Exists(Path.Combine(project,"server.js")) && Directory.Exists(Path.Combine(project,".local"))?project:
          profile;
        string local=Path.Combine(data,".local"), address=Path.Combine(local,"address");
        Directory.CreateDirectory(local);
        if(!File.Exists(address)){
            var ips=NetworkInterface.GetAllNetworkInterfaces().Where(n=>n.OperationalStatus==OperationalStatus.Up)
              .SelectMany(n=>n.GetIPProperties().UnicastAddresses).Where(a=>a.Address.AddressFamily==AddressFamily.InterNetwork)
              .Select(a=>a.Address.ToString()).Where(Private).Distinct().ToArray();
            if(ips.Length==0)throw new Exception("Connect Windows to the same private Wi-Fi as your phone.");
            string ip=ips[0];
            if(ips.Length>1){
                using(var picker=new Form {Text="Select the Wi-Fi address",Width=340,Height=155,StartPosition=FormStartPosition.CenterScreen}){
                    var list=new ComboBox{Dock=DockStyle.Top,DropDownStyle=ComboBoxStyle.DropDownList};
                    list.Items.AddRange(ips);list.SelectedIndex=0;
                    var ok=new Button{Text="Use address",Dock=DockStyle.Bottom,DialogResult=DialogResult.OK};
                    picker.Controls.Add(list);picker.Controls.Add(ok);
                    if(picker.ShowDialog()!=DialogResult.OK)throw new Exception("Setup cancelled.");
                    ip=(string)list.SelectedItem;
                }
            }
            var setup=new ProcessStartInfo("powershell.exe","-NoProfile -ExecutionPolicy Bypass -File \""+Path.Combine(app,"certificate.ps1")+"\" "+ip);
            setup.UseShellExecute=false;setup.CreateNoWindow=true;setup.EnvironmentVariables["FLUX_DATA"]=data;
            using(var p=Process.Start(setup)){p.WaitForExit();if(p.ExitCode!=0)throw new Exception("Windows could not create the local HTTPS certificate.");}
            Process.Start("explorer.exe","\""+local+"\"");
            MessageBox.Show("Transfer only sway-root.cer to your iPhone. Install the certificate profile and enable full trust before scanning the QR.","Sway setup");
        }
        var handle=ui.Handle;
        var menu=new ContextMenuStrip();
        menu.Items.Add("Pair a phone",null,(s,e)=>backend.StandardInput.WriteLine("pair"));
        menu.Items.Add("Received files",null,(s,e)=>Process.Start("explorer.exe","\""+Path.Combine(data,"received")+"\""));
        menu.Items.Add("Outgoing files",null,(s,e)=>Process.Start("explorer.exe","\""+Path.Combine(data,"outgoing")+"\""));
        var settings=Path.Combine(local,"settings.json");
        var auto=new ToolStripMenuItem("Open verified photos and videos"){CheckOnClick=true,
          Checked=!File.Exists(settings)||File.ReadAllText(settings).Contains(":true")};
        auto.Click+=(s,e)=>File.WriteAllText(settings,auto.Checked?"{\"autoOpen\":true}":"{\"autoOpen\":false}");
        menu.Items.Add(auto);menu.Items.Add("Quit",null,(s,e)=>ExitThread());
        tray.Icon=SystemIcons.Application;tray.Text="Sway";tray.ContextMenuStrip=menu;tray.Visible=true;
        backend.StartInfo=new ProcessStartInfo(Path.Combine(app,"node.exe"),"server.js"){WorkingDirectory=app,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true,RedirectStandardInput=true};
        backend.StartInfo.EnvironmentVariables["FLUX_DATA"]=data;
        backend.StartInfo.EnvironmentVariables["FLUX_HOST"]=File.ReadAllText(address).Trim();
        backend.StartInfo.EnvironmentVariables["FLUX_DESKTOP"]="1";
        backend.OutputDataReceived+=(s,e)=>{if(e.Data!=null&&!closing)ui.BeginInvoke((Action)(()=>Line(e.Data)));};
        backend.ErrorDataReceived+=(s,e)=>{if(e.Data!=null)File.AppendAllText(Path.Combine(local,"desktop.log"),e.Data+Environment.NewLine);};
        backend.EnableRaisingEvents=true;
        backend.Exited+=(s,e)=>{if(!closing)ui.BeginInvoke((Action)(()=>{MessageBox.Show("Receiver stopped. Check the Wi-Fi address and desktop.log in "+local,"Sway");ExitThread();}));};
        backend.Start();backend.BeginOutputReadLine();backend.BeginErrorReadLine();
    }
    void Line(string line){
        if(line=="APPROVE"){
            bool yes=MessageBox.Show("Allow the phone that just scanned your pairing code?","Sway",MessageBoxButtons.YesNo)==DialogResult.Yes;
            backend.StandardInput.WriteLine(yes?"yes":"no");
            if(qr!=null)qr.Close();
        }else if(line.StartsWith("QR ")){
            if(qr!=null)qr.Close();
            qr=new Form{Text="Sway - Scan to pair",Width=390,Height=440,StartPosition=FormStartPosition.CenterScreen};
            using(var stream=new MemoryStream(Convert.FromBase64String(line.Substring(3))))
            using(var source=Image.FromStream(stream)){
                var picture=new PictureBox{Dock=DockStyle.Fill,BackColor=Color.White,SizeMode=PictureBoxSizeMode.Zoom,Image=new Bitmap(source)};
                qr.Controls.Add(picture);qr.FormClosed+=(s,e)=>{picture.Image.Dispose();qr=null;};
            }
            qr.Controls.Add(new Label{Text="Scan with iPhone Camera. Code expires in five minutes.",Dock=DockStyle.Bottom,Height=42,TextAlign=ContentAlignment.MiddleCenter});
            qr.Show();
        }
    }
    protected override void ExitThreadCore(){
        closing=true;tray.Visible=false;
        if(!backend.HasExited)backend.StandardInput.Close();
        base.ExitThreadCore();
    }
    [STAThread] static void Main(){
        bool first;
        using(var mutex=new Mutex(true,"Local\\StarkFluxDesktop",out first)){
            if(!first){MessageBox.Show("Sway is already running. Open its notification area menu.");return;}
            Application.EnableVisualStyles();
            try{Application.Run(new FluxDesktop());}catch(Exception e){MessageBox.Show(e.Message,"Sway");}
        }
    }
}
