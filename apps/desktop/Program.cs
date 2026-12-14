using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MagnumSign.Desktop;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var form = new Editor();
        Application.Run(form);
    }
}

internal sealed class Editor : Form
{
    private const string Origin = "https://magnum-sign.invalid/";
    private const string Page = Origin + "index.html";
    private const string Project = "https://github.com/lucianumm/magnum-sign";
    private const string Donate = "https://donate.stripe.com/dRmfZj60IehR4Uz1pD5J603";
    private const string Policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob: data:; " +
        "worker-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    private readonly WebView2 view = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(11, 29, 55) };
    private readonly SigningBridge bridge = new();
    private ZipArchive? assets;

    internal Editor()
    {
        Text = "Magnum Sign Desktop";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MinimumSize = new Size(760, 560);
        ClientSize = new Size(1060, 780);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(view);
        Shown += Start;
        FormClosing += (_, e) =>
        {
            if (e.CloseReason != CloseReason.UserClosing) return;
            if (bridge.Authorizing)
            {
                MessageBox.Show(this, "Aguarde a confirmação da assinatura ou cancele no provedor.", Text);
                e.Cancel = true;
            }
            else if (bridge.Unsaved)
                e.Cancel = MessageBox.Show(this, "A cópia assinada ainda não foi salva. Fechar e descartar a cópia?",
                    Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes;
        };
        FormClosed += (_, _) => { bridge.Dispose(); view.Dispose(); assets?.Dispose(); };
    }

    private async void Start(object? sender, EventArgs e)
    {
        try
        {
            var version = CoreWebView2Environment.GetAvailableBrowserVersionString();
            if (CoreWebView2Environment.CompareBrowserVersions(version, "140.0.0.0") < 0)
                throw new WebView2RuntimeNotFoundException();
            var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("editor.zip")
                ?? throw new InvalidDataException();
            assets = new ZipArchive(resource, ZipArchiveMode.Read);
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Lumen Axis", "Magnum Sign Desktop", "Perfil");
            var environment = await CoreWebView2Environment.CreateAsync(null, data);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var web = view.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.IsPasswordAutosaveEnabled = false;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.PermissionRequested += (_, args) => args.State = CoreWebView2PermissionState.Deny;
            web.DownloadStarting += (_, args) => args.Cancel = true;
            web.FrameNavigationStarting += (_, args) => args.Cancel = true;
            bool opened = false;
            web.NavigationStarting += (_, args) =>
            {
                args.Cancel = opened || args.Uri != Page;
                if (!args.Cancel) opened = true;
            };
            web.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                if (web.Source != Page || !args.IsUserInitiated) return;
                string uri = args.Uri;
                BeginInvoke(() => OpenLink(uri));
            };
            web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            web.WebResourceRequested += Serve;
            web.WebMessageReceived += (_, args) =>
            {
                if (args.Source != Page || web.Source != Page) return;
                var json = args.WebMessageAsJson;
                // Nunca entrar em um diálogo modal no callback COM do WebView2.
                BeginInvoke(() => bridge.Receive(this, web, json));
            };
            web.NavigationCompleted += (_, args) =>
            {
                if (!args.IsSuccess && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    BeginInvoke(() => Error("Não foi possível carregar o editor local. Repare a instalação do Magnum Sign Desktop."));
            };
            web.Navigate(Page);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (IsDisposed) return;
            if (MessageBox.Show(this, "Instale ou atualize o Microsoft Edge WebView2 Runtime (140 ou superior) e abra novamente o Magnum Sign. Abrir a página da Microsoft?",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                OpenLink("https://developer.microsoft.com/microsoft-edge/webview2/");
            Close();
        }
        catch (Exception) { Error("O editor local não iniciou. Confira o WebView2 e repare a instalação do Magnum Sign Desktop."); }
    }

    private void Error(string message)
    {
        if (IsDisposed) return;
        MessageBox.Show(this, message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    private void OpenLink(string uri)
    {
        try
        {
            if (uri is Project or Project + "/issues" or Donate or "https://validar.iti.gov.br/" or "https://developer.microsoft.com/microsoft-edge/webview2/")
                Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
            else if (uri is Origin + "licenses/manual.txt" or Origin + "licenses/privacidade.txt" or Origin + "licenses/dependencias.txt")
            {
                using var file = new StreamReader(assets!.GetEntry(uri[Origin.Length..])!.Open(), Encoding.UTF8);
                using var dialog = new Form { Text = Text, Icon = Icon, Size = new Size(740, 600), StartPosition = FormStartPosition.CenterParent };
                dialog.Controls.Add(new TextBox { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true,
                    ScrollBars = ScrollBars.Vertical, Text = file.ReadToEnd().ReplaceLineEndings(), SelectionLength = 0 });
                dialog.ShowDialog(this);
            }
        }
        catch (Exception) { MessageBox.Show(this, "Não foi possível abrir o link.", Text); }
    }

    // Só serve arquivos compilados no executável. Nenhum servidor ou caminho de disco é exposto.
    private void Serve(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        string uri = e.Request.Uri;
        var file = uri.StartsWith(Origin, StringComparison.Ordinal) && e.Request.Method == "GET"
            ? assets?.GetEntry(uri[Origin.Length..]) : null;
        var env = view.CoreWebView2.Environment;
        if (file == null)
        {
            e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
            return;
        }
        var type = Path.GetExtension(file.Name).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8", ".css" => "text/css", ".js" or ".mjs" => "text/javascript",
            ".wasm" => "application/wasm", ".png" => "image/png", ".woff2" => "font/woff2",
            ".svg" => "image/svg+xml", ".txt" => "text/plain; charset=utf-8", _ => "application/octet-stream"
        };
        var buffer = new MemoryStream((int)file.Length);
        using (var input = file.Open()) input.CopyTo(buffer);
        buffer.Position = 0;
        e.Response = env.CreateWebResourceResponse(buffer, 200, "OK",
            $"Content-Type: {type}\r\nContent-Security-Policy: {Policy}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
    }
}
