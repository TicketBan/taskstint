// Taskstint setup and uninstaller. Built with csc.exe from .NET Framework (C# 5), see build.js.
// The file = program + payload (application files, deflate) + a marker with the payload address.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;

[assembly: AssemblyTitle("Taskstint Setup")]
[assembly: AssemblyProduct("Taskstint")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2", FrameworkDisplayName = "")]

// Windows language or /LANG=en|uk|ru|de|es|fr|pl|zh. Texts are in strings.txt, the English text is the key.
static class L
{
    static readonly string[] Langs = { "en", "uk", "ru", "de", "es", "fr", "pl", "zh" };
    static readonly Dictionary<string, string> map = new Dictionary<string, string>();
    public static string Lang = "en";
    public static void Set(string lang)
    {
        lang = (lang ?? System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName).ToLowerInvariant();
        int n = Array.IndexOf(Langs, lang);
        if (n < 0) n = 0;
        Lang = Langs[n];
        using (var r = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("strings.txt"), Encoding.UTF8))
            for (string line; (line = r.ReadLine()) != null; ) { var c = line.Split('|'); if (c.Length == Langs.Length) map[c[0]] = c[n]; }
    }
    public static string T(string s) { string v; return map.TryGetValue(s, out v) ? v : s; }
    public static string Xaml(string x)
    {
        foreach (var p in map) x = x.Replace("=\"" + p.Key + "\"", "=\"" + System.Security.SecurityElement.Escape(p.Value) + "\"");
        return x;
    }
}

class UserError : Exception { public UserError(string m) : base(m) { } }

static class Engine
{
    public const string App = "Taskstint", Exe = "Taskstint.exe", Uninst = "Uninstall.exe", ListFile = "installed-files.txt";
    // For tests: shortcuts and the registration go elsewhere and do not touch the real installation.
    static readonly string Test = Environment.GetEnvironmentVariable("TASKSTINT_SETUP_TEST");
    static readonly string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Taskstint" + (Test == null ? "" : "-Test");
    static readonly byte[] Magic = Encoding.ASCII.GetBytes("<<TASKSTINT" + "-PAYLOAD>>");

    public static string Version { get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); } }
    public static string Self { get { return Assembly.GetExecutingAssembly().Location; } }
    public static string DesktopLink { get { return Path.Combine(Test == null ? Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory) : Path.Combine(Test, "desktop"), App + ".lnk"); } }
    public static string MenuLink { get { return Path.Combine(Test == null ? Environment.GetFolderPath(Environment.SpecialFolder.Programs) : Path.Combine(Test, "menu"), App + ".lnk"); } }
    public static string DataDir { get { return Test == null ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), App) : Path.Combine(Test, "data"); } }

    public static string InstalledDir()
    {
        using (var k = Registry.CurrentUser.OpenSubKey(RegKey))
        {
            var d = k == null ? null : k.GetValue("InstallLocation") as string;
            return !string.IsNullOrEmpty(d) && File.Exists(Path.Combine(d, Exe)) ? d : null;
        }
    }
    public static string DefaultDir()
    {
        return InstalledDir() ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", App);
    }

    // Find the payload by the marker at the end of the file: a digital signature may follow it.
    static long PayloadOffset(FileStream f)
    {
        int n = (int)Math.Min(f.Length, 65536);
        var tail = new byte[n];
        f.Position = f.Length - n;
        ReadAll(f, tail);
        for (int i = n - Magic.Length - 8; i >= 0; i--)
        {
            int j = 0;
            while (j < Magic.Length && tail[i + j] == Magic[j]) j++;
            if (j == Magic.Length) return BitConverter.ToInt64(tail, i + j);
        }
        throw new UserError(L.T("The setup file is damaged. Download or copy it again."));
    }
    static void ReadAll(Stream s, byte[] b)
    {
        for (int at = 0; at < b.Length; )
        {
            int r = s.Read(b, at, b.Length - at);
            if (r == 0) throw new UserError(L.T("The setup file is damaged. Download or copy it again."));
            at += r;
        }
    }
    public static long PayloadSize()
    {
        try
        {
            using (var f = File.OpenRead(Self)) { f.Position = PayloadOffset(f); return new BinaryReader(f).ReadInt64(); }
        }
        catch (UserError) { return 0; }
    }

    public static string CheckDir(string dir)
    {
        dir = (dir ?? "").Trim().Trim('"');
        try { if (!Path.IsPathRooted(dir) || dir.StartsWith(@"\")) throw new ArgumentException(); dir = Path.GetFullPath(dir); }
        catch (Exception) { throw new UserError(L.T("Enter the full folder path, for example C:\\Programs\\Taskstint.")); }
        // Never mix files into a non-empty folder of someone else.
        if (Directory.Exists(dir) && !File.Exists(Path.Combine(dir, ListFile)) && Directory.EnumerateFileSystemEntries(dir).Any())
            dir = Path.Combine(dir, App);
        if (Directory.Exists(dir) && !File.Exists(Path.Combine(dir, ListFile)) && Directory.EnumerateFileSystemEntries(dir).Any())
            throw new UserError(L.T("This folder already contains other files. Choose an empty folder."));
        return dir;
    }
    public static long FreeSpace(string dir)
    {
        try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(dir))).AvailableFreeSpace; } catch (Exception) { return -1; }
    }

    static string Inside(string root, string rel)
    {
        var full = Path.GetFullPath(Path.Combine(root, rel));
        if (!full.StartsWith(root.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) throw new UserError(L.T("Invalid path in the file list: ") + rel);
        return full;
    }

    static List<Process> Running(string dir)
    {
        var res = new List<Process>();
        foreach (var p in Process.GetProcessesByName(App))
        {
            try { if (string.Equals(p.MainModule.FileName, Path.Combine(dir, Exe), StringComparison.OrdinalIgnoreCase)) res.Add(p); } catch (Exception) { }
        }
        return res;
    }
    // Ask the window to close normally so that the app can save its data. Never kill it.
    static void CloseApp(string dir)
    {
        foreach (var p in Running(dir)) try { p.CloseMainWindow(); } catch (Exception) { }
        for (int i = 0; i < 50; i++) { if (Running(dir).Count == 0) return; Thread.Sleep(200); }
        throw new UserError(L.T("Taskstint is still open. Close it and try again."));
    }

    public static void Install(string dir, bool desktop, Action<double, string> report)
    {
        report(0, L.T("Preparing"));
        CloseApp(dir);
        using (var f = File.OpenRead(Self))
        {
            long stub = PayloadOffset(f);
            f.Position = stub;
            var r = new BinaryReader(f, Encoding.UTF8);
            long total = r.ReadInt64(), done = 0;
            int count = r.ReadInt32();
            string listPath = Path.Combine(dir, ListFile);
            bool update = File.Exists(listPath);
            var old = update ? File.ReadAllLines(listPath) : new string[0];
            long have = old.Sum(x => { var p = Inside(dir, x); return File.Exists(p) ? new FileInfo(p).Length : 0; });
            long free = FreeSpace(dir);
            if (free >= 0 && free + have < total + (20L << 20))
                throw new UserError(string.Format(L.T("Not enough space on drive {0}: {1} needed, {2} free."), Path.GetPathRoot(dir), Mb(total + (20L << 20)), Mb(free)));

            bool madeDir = !Directory.Exists(dir);
            var written = new List<string>();
            try
            {
                Directory.CreateDirectory(dir);
                var buf = new byte[1 << 18];
                for (int i = 0; i < count; i++)
                {
                    string rel = r.ReadString();
                    long size = r.ReadInt64(), packed = r.ReadInt64();
                    var hash = r.ReadBytes(32);
                    long next = f.Position + packed;
                    string path = Inside(dir, rel);
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    written.Add(rel);
                    using (var sha = SHA256.Create())
                    {
                        using (var z = new DeflateStream(f, CompressionMode.Decompress, true))
                        using (var o = File.Create(path))
                        {
                            int n;
                            while ((n = z.Read(buf, 0, buf.Length)) > 0)
                            {
                                o.Write(buf, 0, n);
                                sha.TransformBlock(buf, 0, n, null, 0);
                                done += n;
                                report(0.97 * done / total, rel);
                            }
                        }
                        sha.TransformFinalBlock(buf, 0, 0);
                        if (!sha.Hash.SequenceEqual(hash)) throw new UserError(L.T("The setup file is damaged. Download or copy it again."));
                    }
                    f.Position = next;
                }
                report(0.98, L.T("Shortcuts"));
                // The uninstaller is the same program without the payload.
                written.Add(Uninst);
                f.Position = 0;
                using (var o = File.Create(Path.Combine(dir, Uninst)))
                    for (long left = stub; left > 0; ) { int n = f.Read(buf, 0, (int)Math.Min(left, buf.Length)); o.Write(buf, 0, n); left -= n; }
                File.WriteAllLines(listPath, written);
                foreach (var x in old.Except(written, StringComparer.OrdinalIgnoreCase)) File.Delete(Inside(dir, x));

                string exe = Path.Combine(dir, Exe);
                Shortcut(MenuLink, exe);
                if (desktop) Shortcut(DesktopLink, exe); else RemoveLink(DesktopLink, dir);
                using (var k = Registry.CurrentUser.CreateSubKey(RegKey))
                {
                    string un = "\"" + Path.Combine(dir, Uninst) + "\" /uninstall";
                    k.SetValue("DisplayName", App);
                    k.SetValue("DisplayVersion", Version);
                    k.SetValue("Publisher", App);
                    k.SetValue("DisplayIcon", exe);
                    k.SetValue("InstallLocation", dir);
                    k.SetValue("UninstallString", un);
                    k.SetValue("QuietUninstallString", un + " /S");
                    k.SetValue("EstimatedSize", (int)(total / 1024), RegistryValueKind.DWord);
                    k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                }
                report(1, "");
            }
            catch (Exception)
            {
                // A failed first installation is cleaned up. A failed update keeps the files for another try.
                if (!update) { try { RemoveFiles(dir, written.Concat(new[] { ListFile }), null); if (!madeDir) Directory.CreateDirectory(dir); } catch (Exception) { } }
                throw;
            }
        }
    }

    // Remove only what we installed: the list is stored next to the app.
    static void RemoveFiles(string dir, IEnumerable<string> files, Action<double, string> report)
    {
        var list = files.ToList();
        var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { dir };
        for (int i = 0; i < list.Count; i++)
        {
            string p = Inside(dir, list[i]);
            for (int t = 0; ; t++)
            {
                try { if (File.Exists(p)) File.Delete(p); break; }
                catch (Exception) { if (t >= 25) throw; Thread.Sleep(200); } // the closing process still holds the file
            }
            for (string d = Path.GetDirectoryName(p); d.Length > dir.Length; d = Path.GetDirectoryName(d)) dirs.Add(d);
            if (report != null) report(0.95 * (i + 1) / list.Count, list[i]);
        }
        foreach (var d in dirs.OrderByDescending(x => x.Length))
            if (Directory.Exists(d) && !Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
    }

    public static void Uninstall(string dir, bool data, Action<double, string> report)
    {
        report(0, L.T("Preparing"));
        string listPath = Path.Combine(dir, ListFile);
        if (!File.Exists(listPath)) throw new UserError(L.T("Taskstint is not installed in this folder: ") + dir);
        CloseApp(dir);
        var files = File.ReadAllLines(listPath).Where(x => x.Length > 0).ToList();
        files.Add(ListFile);
        RemoveFiles(dir, files, report);
        RemoveLink(MenuLink, dir);
        RemoveLink(DesktopLink, dir);
        using (var k = Registry.CurrentUser.OpenSubKey(RegKey))
            if (k != null && !string.Equals(k.GetValue("InstallLocation") as string, dir, StringComparison.OrdinalIgnoreCase)) { report(1, ""); return; }
        Registry.CurrentUser.DeleteSubKeyTree(RegKey, false);
        if (data && Directory.Exists(DataDir)) Directory.Delete(DataDir, true);
        report(1, "");
    }

    static dynamic Link(string lnk) { dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); return sh.CreateShortcut(lnk); }
    static void Shortcut(string lnk, string exe)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(lnk));
        dynamic s = Link(lnk);
        s.TargetPath = exe;
        s.WorkingDirectory = Path.GetDirectoryName(exe);
        s.IconLocation = exe + ",0";
        s.Description = L.T("Task tracker with timers");
        s.Save();
    }
    static void RemoveLink(string lnk, string dir)
    {
        if (!File.Exists(lnk)) return;
        string target = Link(lnk).TargetPath;
        if (string.Equals(target, Path.Combine(dir, Exe), StringComparison.OrdinalIgnoreCase)) File.Delete(lnk);
    }
    public static string Mb(long b) { return b >= 10L << 30 ? (b >> 30) + " " + L.T("GB") : Math.Max(0, b >> 20) + " " + L.T("MB"); }
}

// The modern Windows folder picker.
static class FolderPicker
{
    [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] class Dialog { }
    [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr owner);
        void SetFileTypes(uint c, IntPtr f); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i); void Advise(IntPtr e, out uint c); void Unadvise(uint c);
        void SetOptions(uint o); void GetOptions(out uint o); void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i); void GetFolder(out IShellItem i);
        void GetCurrentSelection(out IShellItem i); void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string n); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string n);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string t);
        void GetResult(out IShellItem i);
    }
    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem
    {
        void BindToHandler(IntPtr c, ref Guid b, ref Guid r, out IntPtr p); void GetParent(out IShellItem i);
        void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    }
    public static string Pick(Window owner)
    {
        var d = (IFileDialog)new Dialog();
        d.SetOptions(0x20 | 0x40 | 0x800); // folders, file system only, the path must exist
        d.SetTitle(L.T("Where to install Taskstint"));
        if (d.Show(new WindowInteropHelper(owner).Handle) != 0) return null;
        IShellItem item; string path;
        d.GetResult(out item);
        item.GetDisplayName(0x80058000, out path);
        return path;
    }
}

class Wizard
{
    readonly Window w;
    readonly bool uninstall;
    readonly string unDir;
    bool busy;
    long need;
    T Get<T>(string n) where T : class { return (T)w.FindName(n); }

    public Wizard(bool uninstall, string dir)
    {
        this.uninstall = uninstall;
        unDir = dir;
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("Window.xaml")) using (var r = new StreamReader(s, Encoding.UTF8)) w = (Window)XamlReader.Parse(L.Xaml(r.ReadToEnd()));
        var logo = new BitmapImage();
        logo.BeginInit();
        logo.StreamSource = Assembly.GetExecutingAssembly().GetManifestResourceStream("icon.png");
        logo.EndInit();
        Get<Image>("Logo").Source = logo;
        w.Icon = logo;
        Get<TextBlock>("VersionText").Text = L.T("Version") + " " + Engine.Version;

        Get<Border>("Shell").MouseLeftButtonDown += (s, e) => { try { w.DragMove(); } catch (InvalidOperationException) { } };
        Get<Button>("MinBtn").Click += (s, e) => w.WindowState = WindowState.Minimized;
        foreach (var n in new[] { "CloseBtn", "CancelBtn", "EndClose" }) Get<Button>(n).Click += (s, e) => w.Close();
        w.Closing += (s, e) => { if (busy) e.Cancel = true; };
        w.PreviewKeyDown += (s, e) => { if (e.Key == System.Windows.Input.Key.Escape) w.Close(); };
        Get<Button>("GoBtn").Click += (s, e) => Start();

        // A live timer on the card to the left.
        var t0 = DateTime.Now;
        var clock = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        clock.Tick += (s, e) => Get<TextBlock>("DemoClock").Text = (TimeSpan.FromMinutes(85) + (DateTime.Now - t0)).ToString(@"hh\:mm\:ss");
        clock.Start();

        if (uninstall)
        {
            w.Title = L.T("Uninstall Taskstint");
            Get<TextBlock>("StartTitle").Text = L.T("Uninstall Taskstint?");
            Get<TextBlock>("StartText").Text = L.T("The app and its shortcuts will be removed. Your tasks and time log stay unless you tick the box below.");
            Get<StackPanel>("PathBox").Visibility = Visibility.Collapsed;
            Get<TextBlock>("OptionText").Text = L.T("Also delete my data: tasks, comments and time log. This cannot be undone.");
            Get<Button>("GoBtn").Content = L.T("Uninstall");
            Get<Button>("GoBtn").Background = new SolidColorBrush(Color.FromRgb(0xC0, 0x13, 0x43));
        }
        else
        {
            bool update = Engine.InstalledDir() != null;
            Get<TextBlock>("StartTitle").Text = update ? L.T("Update Taskstint") : L.T("Taskstint Setup");
            Get<TextBlock>("StartText").Text = update ? L.T("Taskstint is already installed. The files will be updated; your tasks and time log stay.") : L.T("A task tracker with a timer on every task. No administrator rights needed.");
            Get<TextBlock>("OptionText").Text = L.T("Create a desktop shortcut");
            Get<CheckBox>("Option").IsChecked = !update || File.Exists(Engine.DesktopLink);
            Get<Button>("GoBtn").Content = update ? L.T("Update") : L.T("Install");
            var input = Get<TextBox>("PathInput");
            input.TextChanged += (s, e) => ShowSpace();
            input.Text = Engine.DefaultDir();
            Get<Button>("BrowseBtn").Click += (s, e) =>
            {
                var p = FolderPicker.Pick(w);
                if (p == null) return;
                try { input.Text = Engine.CheckDir(p); } catch (UserError) { input.Text = p; }
            };
        }
    }

    void ShowSpace()
    {
        long free = Engine.FreeSpace(Get<TextBox>("PathInput").Text);
        if (need == 0) need = Engine.PayloadSize();
        bool tight = free >= 0 && free < need && Engine.InstalledDir() == null;
        Get<TextBlock>("SpaceText").Text = (tight ? L.T("Not enough space. Needed:") : L.T("Needed:")) + " " + Engine.Mb(need) + (free >= 0 ? L.T(", free: ") + Engine.Mb(free) : "");
        Get<TextBlock>("SpaceText").Foreground = new SolidColorBrush(tight ? Color.FromRgb(0xC0, 0x13, 0x43) : Color.FromRgb(0x61, 0x60, 0x61));
        Get<TextBlock>("StartError").Text = "";
    }

    void Show(string page)
    {
        foreach (var n in new[] { "PageStart", "PageWork", "PageEnd" }) Get<FrameworkElement>(n).Visibility = n == page ? Visibility.Visible : Visibility.Collapsed;
        Get<FrameworkElement>(page).BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(220)));
    }

    void Start()
    {
        string dir = unDir;
        bool option = Get<CheckBox>("Option").IsChecked == true;
        if (!uninstall)
        {
            try { dir = Engine.CheckDir(Get<TextBox>("PathInput").Text); Get<TextBox>("PathInput").Text = dir; }
            catch (Exception e) { Get<TextBlock>("StartError").Text = e.Message; return; }
        }
        busy = true;
        Get<Button>("CloseBtn").IsEnabled = false;
        Get<TextBlock>("WorkTitle").Text = uninstall ? L.T("Removing Taskstint") : L.T("Installing Taskstint");
        Show("PageWork");
        var last = Stopwatch.StartNew();
        Action<double, string> report = (v, text) =>
        {
            if (v > 0 && v < 1 && last.ElapsedMilliseconds < 40) return;
            last.Restart();
            w.Dispatcher.BeginInvoke((Action)(() =>
            {
                Get<TextBlock>("Percent").Text = (int)(v * 100) + "%";
                Get<Border>("Fill").Width = Get<Grid>("Track").ActualWidth * v;
                Get<TextBlock>("WorkText").Text = text;
            }));
        };
        var t = new Thread(() =>
        {
            string error = null;
            try { if (uninstall) Engine.Uninstall(dir, option, report); else Engine.Install(dir, option, report); }
            catch (Exception e) { error = e.Message; }
            w.Dispatcher.BeginInvoke((Action)(() => Finish(dir, error)));
        });
        t.SetApartmentState(ApartmentState.STA); // shortcuts are created by a COM object
        t.IsBackground = false;
        t.Start();
    }

    void Finish(string dir, string error)
    {
        busy = false;
        Get<Button>("CloseBtn").IsEnabled = true;
        var go = Get<Button>("EndGo");
        var fresh = new Button { Style = go.Style, Margin = go.Margin, MinWidth = go.MinWidth }; // without the old handlers
        var row = (StackPanel)go.Parent;
        row.Children.Remove(go);
        w.UnregisterName("EndGo");
        w.RegisterName("EndGo", fresh);
        row.Children.Add(fresh);
        bool ok = error == null;
        Get<System.Windows.Shapes.Ellipse>("EndCircle").Fill = new SolidColorBrush(ok ? Color.FromRgb(0x2B, 0xAC, 0x76) : Color.FromRgb(0xE0, 0x1E, 0x5A));
        Get<System.Windows.Shapes.Path>("EndMark").Data = Geometry.Parse(ok ? "M22,37 L32,47 L51,26" : "M26,26 L46,46 M46,26 L26,46");
        if (ok)
        {
            Get<TextBlock>("EndTitle").Text = uninstall ? L.T("Taskstint removed") : L.T("Taskstint is installed");
            Get<TextBlock>("EndText").Text = uninstall ? (Directory.Exists(Engine.DataDir) ? L.T("Your tasks and time log are still on this computer. They will be back if you install Taskstint again.") : L.T("No Taskstint files are left on this computer.")) : L.T("You can find the app in the Start menu. Create a project or load tasks from JSON.");
            fresh.Content = L.T("Open Taskstint");
            if (uninstall) fresh.Visibility = Visibility.Collapsed;
            fresh.Click += (s, e) =>
            {
                try { Process.Start(new ProcessStartInfo(Path.Combine(dir, Engine.Exe)) { WorkingDirectory = dir, UseShellExecute = true }); w.Close(); }
                catch (Exception x) { Get<TextBlock>("EndText").Text = L.T("Could not open: ") + x.Message; }
            };
        }
        else
        {
            Get<TextBlock>("EndTitle").Text = uninstall ? L.T("Could not uninstall") : L.T("Could not install");
            Get<TextBlock>("EndText").Text = error;
            fresh.Content = L.T("Back");
            fresh.Click += (s, e) => { if (!uninstall) ShowSpace(); Show("PageStart"); };
        }
        Show("PageEnd");
        fresh.Focus();
    }

    public void Run() { new Application { ShutdownMode = ShutdownMode.OnMainWindowClose }.Run(w); }
}

static class Program
{
    [DllImport("shell32.dll")] static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);

    [STAThread]
    static int Main(string[] args)
    {
        Func<string, bool> has = n => args.Any(a => a.Equals(n, StringComparison.OrdinalIgnoreCase));
        Func<string, string> val = n => args.Where(a => a.StartsWith(n, StringComparison.OrdinalIgnoreCase)).Select(a => a.Substring(n.Length)).FirstOrDefault();
        bool silent = has("/S"), un = has("/uninstall");
        string dir = val("/D=");
        L.Set(val("/LANG="));
        bool first;
        try
        {
            if (un && dir == null)
            {
                // A program cannot delete itself, so a copy in the temp folder does the rest.
                string copy = Path.Combine(Path.GetTempPath(), "Taskstint-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");
                File.Copy(Engine.Self, copy);
                Process.Start(new ProcessStartInfo(copy, "/uninstall \"/D=" + Path.GetDirectoryName(Engine.Self) + "\"" + (silent ? " /S" : "") + " /LANG=" + L.Lang) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
                return 0;
            }
            using (var one = new Mutex(true, "TaskstintSetup", out first))
            {
                // A window closed a moment ago may still be exiting: give it time.
                if (!first) try { first = one.WaitOne(5000); } catch (AbandonedMutexException) { first = true; }
                if (!first) { if (!silent) MessageBox.Show(L.T("Taskstint Setup is already open."), "Taskstint"); return 3; }
                SetCurrentProcessExplicitAppUserModelID("Taskstint.Setup");
                if (!silent) { new Wizard(un, dir).Run(); return 0; }
                Action<double, string> quiet = (v, t) => { };
                if (un) Engine.Uninstall(Path.GetFullPath(dir), false, quiet);
                else Engine.Install(Engine.CheckDir(dir ?? Engine.DefaultDir()), !has("/nodesktop"), quiet);
                return 0;
            }
        }
        catch (Exception e)
        {
            if (silent) Console.Error.WriteLine(e.Message); else MessageBox.Show(e.Message, "Taskstint", MessageBoxButton.OK, MessageBoxImage.Error);
            return 1;
        }
        finally
        {
            string self = Engine.Self;
            if (un && dir != null && Path.GetFileName(self).StartsWith("Taskstint-uninstall-"))
                Process.Start(new ProcessStartInfo("cmd.exe", "/d /c ping -n 3 127.0.0.1 >nul & del \"" + self + "\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
        }
    }
}
