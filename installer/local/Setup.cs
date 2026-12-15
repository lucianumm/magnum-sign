using System;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
[assembly: AssemblyTitle("Magnum Sign | Instalador local")]
[assembly: AssemblyVersion("0.2.1.0")]
[assembly: AssemblyFileVersion("0.2.1.0")]
[assembly: AssemblyProduct("Magnum Sign")]
[assembly: AssemblyCompany("Magnum Sign")]

internal static class Setup
{
    const string MsiHash="@MSI_SHA256@";
    const string ZipHash="@EXTENSION_SHA256@";
    const string RegistryPath=@"HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.magnum.sign";
    static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string CorePath=Path.Combine(Local,"Magnum Sign Core");
    static readonly string VersionPath=Path.Combine(Local,@"Magnum Sign\0.2.1");
    static readonly string ExtPath=Path.Combine(VersionPath,"extensao");
    static Window dialog;
    static bool busy, ready;
    static T UI<T>(string id) where T:FrameworkElement {return (T)dialog.FindName(id);}
    static Stream Asset(string name) {
        var s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if(s==null)throw new InvalidDataException("Pacote incompleto.");
        return s;
    }
    static string Hash(Stream s) {
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(s)).Replace("-","");
    }
    static string Digest(string filename) {using(var file=File.OpenRead(filename))return Hash(file);}
    static void Validate(string resource,string hash) {
        using(var s=Asset(resource))if(Hash(s)!=hash)throw new InvalidDataException("O pacote foi alterado. Obtenha outra cópia.");
    }
    static void CheckDirectory(string path) {
        var dir=new DirectoryInfo(path);
        while(dir!=null && !dir.FullName.Equals(Local,StringComparison.OrdinalIgnoreCase)){
            if(dir.Exists && (dir.Attributes & FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("A pasta selecionada possui um redirecionamento de sistema. Verifique o destino.");
            dir=dir.Parent;
        }
    }
    static bool HasCore() {
        string actual=Registry.GetValue(RegistryPath,"",null) as string;
        if(actual==null && !Directory.Exists(CorePath))return false;
        if(!String.Equals(actual,Path.Combine(CorePath,"com.magnum.sign.json"),StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Há uma instalação diferente do Core. Confira Aplicativos instalados no Windows antes de continuar. Nada foi substituído.");
        return true;
    }
    static void VerifyCore() {
        CheckDirectory(CorePath);
        if(!HasCore())throw new InvalidOperationException("O registro do Core não foi encontrado após a instalação.");
        VerifyCoreFiles(CorePath);
    }
    static void VerifyCoreFiles(string folder) {
        using(var reader=new StreamReader(Asset("core.sha256"))) {
            string line;
            while((line=reader.ReadLine())!=null){
                var full=Path.Combine(folder,line.Substring(66));
                if(!File.Exists(full)||Digest(full)!=line.Substring(0,64))
                    throw new InvalidOperationException("O Core instalado não corresponde ao pacote 0.2.0. Confira a versão ou faça o reparo com o MSI original.");
            }
        }
    }
    static void WriteVerified(string resource,string target,string hash) {
        using(var src=Asset(resource))
        using(var dest=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None))src.CopyTo(dest);
        if(Digest(target)!=hash)throw new InvalidDataException("Falha de integridade do arquivo extraído.");
    }
    static void VerifyExtension(string folder) {
        CheckDirectory(folder);
        using(var stream=Asset("extension.zip"))
        using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)){
            foreach(var entry in archive.Entries){
                if(entry.Name.Length==0)continue;
                string path=Path.Combine(folder,entry.FullName.Replace('/','\\'));
                CheckDirectory(Path.GetDirectoryName(path));
                using(var src=entry.Open()){
                    if(!File.Exists(path)|| (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0 ||Digest(path)!=Hash(src))
                        throw new InvalidDataException("A pasta da extensão está incompleta ou foi alterada. Mova a pasta antiga para outro local e tente de novo.");
                }
            }
        }
    }
    // Only extract the fixed, hash-pinned archive. Commit by renaming a fresh sibling directory.
    static void PrepareExtension(string path) {
        Validate("extension.zip",ZipHash);
        CheckDirectory(path);
        if(Directory.Exists(path)){VerifyExtension(path);return;}
        string target=Path.Combine(Path.GetDirectoryName(path),".novo-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(target);
        using(var stream=Asset("extension.zip"))
        using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)) {
            foreach(var entry in archive.Entries){
                string full=Path.GetFullPath(Path.Combine(target,entry.FullName.Replace('/','\\')));
                if(!full.StartsWith(target+"\\",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Caminho inválido.");
                if(entry.Name.Length==0)continue;
                Directory.CreateDirectory(Path.GetDirectoryName(full));
                entry.ExtractToFile(full);
            }
        }
        VerifyExtension(target);
        Directory.Move(target,path);
    }
    static void Status(string text) {dialog.Dispatcher.Invoke(new Action(()=>UI<TextBlock>("Progress").Text=text));}
    static void Prepare() {
        bool installed=HasCore();
        Status("Conferindo e preparando os arquivos da extensão…");
        PrepareExtension(ExtPath);
        Status(installed?"Atualizando o Magnum Sign Core para a versão 0.2.0…":"Instalando o Magnum Sign Core para o seu usuário…");
        string file=Path.Combine(VersionPath,"MagnumSign-Core-x64.msi");
        Validate("core.msi",MsiHash);
        if(!File.Exists(file))WriteVerified("core.msi",file,MsiHash);
        if(Digest(file)!=MsiHash)throw new InvalidDataException("O instalador local tem outra versão. Confira a pasta do pacote.");
        var info=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),"/i \""+file+"\" /passive /norestart");
        info.UseShellExecute=false;
        using(var p=Process.Start(info)){
            p.WaitForExit();
            if(p.ExitCode==3010)throw new InvalidOperationException("O Windows pediu uma reinicialização. Reinicie o computador e reabra o instalador.");
            if(p.ExitCode==1602)throw new InvalidOperationException("Instalação cancelada pelo usuário.");
            if(p.ExitCode!=0)throw new InvalidOperationException("O Windows Installer não conseguiu instalar ou atualizar o Core. Código "+p.ExitCode+".");
        }
        VerifyCore();
    }
    static void DisplayError(string text){
        var error=UI<TextBlock>("Error");error.Text=text;error.Visibility=Visibility.Visible;
    }
    static void Show(string id){
        foreach(string name in new[]{"Welcome","Working","Ready"})UI<StackPanel>(name).Visibility=name==id?Visibility.Visible:Visibility.Collapsed;
        UI<TextBlock>("Error").Visibility=Visibility.Collapsed;
        ready=id=="Ready";busy=id=="Working";
        var next=UI<Button>("Next");next.IsEnabled=!busy;
        next.Content=ready?"Abrir Chrome e copiar pasta":busy?"Preparando…":"Continuar";
        UI<Button>("Quit").Content=ready?"Concluir":"Cancelar";
        UI<Button>("Quit").IsEnabled=!busy;
    }
    static void CopyFolder(){
        try{
            Clipboard.SetText(ExtPath);
            UI<TextBlock>("Tip").Text="Caminho copiado. Na janela de seleção de pasta, use Ctrl+L e depois Ctrl+V. Pressione Enter e clique em Selecionar pasta.";
        }catch{
            var field=UI<TextBox>("Folder");field.Focus();field.SelectAll();
            UI<TextBlock>("Tip").Text="Copie o caminho selecionado com Ctrl+C e cole na janela de seleção de pasta.";
        }
    }
    static void LaunchChrome(){
        CopyFolder();
        foreach(var root in new[]{Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86,Environment.SpecialFolder.LocalApplicationData}){
            string file=Path.Combine(Environment.GetFolderPath(root),@"Google\Chrome\Application\chrome.exe");
            if(!File.Exists(file))continue;
            try{
                var start=new ProcessStartInfo(file,"chrome://extensions/");
                start.UseShellExecute=false;
                start.WorkingDirectory=Path.GetDirectoryName(file);
                using(var proc=Process.Start(start)){}
                return;
            }catch{break;}
        }
        DisplayError("Abra manualmente o Google Chrome e digite chrome://extensions na barra de endereço.");
    }
    static async void Next(object sender,RoutedEventArgs e) {
        if(busy)return;
        if(ready){LaunchChrome();return;}
        Show("Working");
        try{await Task.Run((Action)Prepare); Show("Ready");}
        catch(Exception ex){Show("Welcome");DisplayError(ex.Message);}
    }
    static void CreateUI(){
        using(var s=Asset("window.xaml"))dialog=(Window)XamlReader.Load(s);
        using(var src=Asset("logo.png")){
            var icon=BitmapFrame.Create(src,BitmapCreateOptions.PreservePixelFormat,BitmapCacheOption.OnLoad);
            dialog.Icon=icon;UI<Image>("Logo").Source=icon;
        }
        dialog.MaxHeight=Math.Max(380,SystemParameters.WorkArea.Height-12);
        dialog.MaxWidth=Math.Max(516,SystemParameters.WorkArea.Width-12);
        UI<TextBox>("Folder").Text=ExtPath;
        UI<Button>("Copy").Click+=(sender,e)=>CopyFolder();
        UI<Button>("Quit").Click+=(sender,e)=>dialog.Close();
        UI<Button>("Next").Click+=Next;
        dialog.Closing+=(sender,e)=>{if(busy)e.Cancel=true;};
        try{
            var installed=HasCore();
            UI<TextBlock>("CoreText").Text=installed?
            "Feche as janelas do Magnum Sign. O assistente atualizará o Core para a versão 0.2.0 e conferirá os arquivos.":
            "Vamos instalar o Core 0.2.0 para o seu usuário do Windows, com suporte aos certificados do sistema.";
            UI<Button>("Next").Content=installed?"Atualizar":"Instalar";
        }catch(Exception ex){UI<Button>("Next").IsEnabled=false;DisplayError(ex.Message);}
    }
#if QA
    static void Capture(string dir,string name){
        var panel=(FrameworkElement)dialog.Content;
        panel.Measure(new Size(604,555));panel.Arrange(new Rect(0,0,604,555));panel.UpdateLayout();
        var target=new RenderTargetBitmap(604,555,96,96,PixelFormats.Pbgra32);
        target.Render(panel);
        var encoder=new PngBitmapEncoder();encoder.Frames.Add(BitmapFrame.Create(target));
        using(var f=File.Create(Path.Combine(dir,name+".png")))encoder.Save(f);
    }
    [STAThread]
    public static void Main(string[] args){
        var app=new Application();
        CreateUI();
        string target=Path.GetFullPath(args[0]);
        Directory.CreateDirectory(target);
        Capture(target,"inicio");Show("Ready");Capture(target,"chrome");
        Validate("core.msi",MsiHash);
        PrepareExtension(Path.Combine(target,"extensao"));
        PrepareExtension(Path.Combine(target,"extensao"));
        // Use the staged build even when an older version is installed in this profile.
        VerifyCoreFiles(Path.GetFullPath(args[1]));
        Console.WriteLine("Recursos, tela inicial, guia do Chrome, arquivos, reinstalação e integridade conferidos.");
    }
#else
    [STAThread]
    public static void Main(){
        try{
            bool created;
            using(var running=new Mutex(true,@"Local\MagnumSign-Local-Setup-020",out created)){
                if(!created){MessageBox.Show("O assistente já está aberto.","Magnum Sign");return;}
                var app=new Application();
                CreateUI();
                app.Run(dialog);
            }
        }catch(Exception ex){MessageBox.Show(ex.Message,"Magnum Sign",MessageBoxButton.OK,MessageBoxImage.Error);}
    }
#endif
}
