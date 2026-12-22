# Drives the real setup window: install, open, update over a running app, uninstall, silent mode, damaged file.
#   powershell -File test/installer.ps1 -Setup dist\Taskstint-Setup-1.0.0.exe -Work <new folder>
# Shortcuts, registration and app data go to the work folder (TASKSTINT_SETUP_TEST), a real installation is not touched.
# -Real also installs without that isolation. Only for a disposable computer such as a CI runner.
param([Parameter(Mandatory)]$Setup, [Parameter(Mandatory)]$Work, [switch]$Real)
$ErrorActionPreference = 'Stop'
$Setup = (Resolve-Path $Setup).Path
$T = $Work
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public class W { [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r); public struct R { public int L,T,Rt,B; } }
'@
$A = [System.Windows.Automation.AutomationElement]
function Until($what, $sec, [scriptblock]$f) { $sw = [Diagnostics.Stopwatch]::StartNew(); while ($sw.Elapsed.TotalSeconds -lt $sec) { $r = & $f; if ($r) { return $r }; Start-Sleep -Milliseconds 100 }; throw "timeout: $what" }
function Win($title) { Until "window $title" 30 { $A::RootElement.FindFirst('Children', (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, $title))) } }
function El($w, $name) { $w.FindFirst('Descendants', (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, $name))) }
function ById($w, $id) { $w.FindFirst('Descendants', (New-Object System.Windows.Automation.PropertyCondition($A::AutomationIdProperty, $id))) }
function Click($w, $name) { $e = Until "button $name" 10 { El $w $name }; $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
function Shot($w, $n) { $h = [IntPtr]$w.Current.NativeWindowHandle; $r = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$r); $b = New-Object Drawing.Bitmap(($r.Rt-$r.L), ($r.B-$r.T)); $g = [Drawing.Graphics]::FromImage($b); $g.Clear([Drawing.Color]::Gainsboro); $dc = $g.GetHdc(); [void][W]::PrintWindow($h, $dc, 2); $g.ReleaseHdc($dc); $b.Save("$T\$n.png"); $b.Dispose() }
function Ok($c, $m) { if (-not $c) { throw "FAIL: $m" }; "ok  $m" }
function AppAt($path) { Get-Process Taskstint -ea 0 | Where-Object Path -eq "$path\Taskstint.exe" }

if (Test-Path $T) { throw "the work folder already exists: $T" }
$env:TASKSTINT_SETUP_TEST = "$T\sys"; $desk = "$T\sys\desktop\Taskstint.lnk"; $menu = "$T\sys\menu\Taskstint.lnk"
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Taskstint-Test'
if (Test-Path $key) { throw 'leftovers of an earlier test exist' }
[void](New-Item -ItemType Directory $T, "$T\busy", "$T\sys\data"); Set-Content "$T\busy\mine.txt" 'user file'
$app = "$T\busy\Taskstint"; $env:TASKSTINT_DATA = "$T\sys\data"

# First installation
$p = Start-Process $Setup '/LANG=en' -PassThru; $w = Win 'Taskstint Setup'; Start-Sleep -Milliseconds 600; Shot $w '1-start'
$in = (ById $w 'PathInput').GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
$in.SetValue('no such path'); Click $w 'Install'; [void](Until 'path error' 5 { (ById $w 'StartError').Current.Name -like 'Enter the full*' }); 'ok  bad path is refused'
$in.SetValue("$T\busy"); Click $w 'Install'
[void](Until 'finish' 120 { El $w 'Taskstint is installed' }); Start-Sleep -Milliseconds 400; Shot $w '2-done'
Ok (Test-Path "$app\Taskstint.exe") 'non-empty folder gets its own subfolder'
Ok ((Test-Path $desk) -and (Test-Path $menu)) 'shortcuts created'
Ok ((Get-ItemProperty $key).InstallLocation -eq $app) 'registered in installed apps'
Click $w 'Open Taskstint'; [void]$p.WaitForExit(10000)
[void](Until 'app window' 60 { AppAt $app | Where-Object { $_.MainWindowHandle -ne 0 } }); 'ok  installed app opens'

# Update over the running app
$p = Start-Process $Setup '/LANG=en' -PassThru; $w = Win 'Taskstint Setup'; [void](Until 'update title' 5 { El $w 'Update Taskstint' }); Start-Sleep -Milliseconds 400; Shot $w '3-update'
Set-Content "$app\mine.txt" 'user file'
Click $w 'Update'; [void](Until 'finish update' 120 { El $w 'Taskstint is installed' }); Click $w 'Close'; [void]$p.WaitForExit(10000)
Ok (-not (AppAt $app)) 'update closed the running app'
Ok (Test-Path "$T\sys\data\data.json") 'data is kept by the update'

# Uninstall, data stays
Start-Process "$app\Uninstall.exe" '/uninstall', '/LANG=en'; $w = Win 'Uninstall Taskstint'; Start-Sleep -Milliseconds 600; Shot $w '4-uninstall'
Click $w 'Uninstall'; [void](Until 'uninstalled' 60 { (El $w 'Taskstint removed') -or (El $w 'Could not uninstall') }); Start-Sleep -Milliseconds 400; Shot $w '5-removed'; Click $w 'Close'
Ok (((Get-ChildItem $app -Recurse -File).Name -join ',') -eq 'mine.txt') 'only our files removed, user file kept'
Ok (-not ((Test-Path $desk) -or (Test-Path $menu) -or (Test-Path $key))) 'shortcuts and registration removed'
Ok (Test-Path "$T\sys\data\data.json") 'data is kept by the uninstaller'

# Silent mode, then uninstall with the data box ticked
$q = Start-Process $Setup '/S', '/nodesktop', "/D=$T\silent" -PassThru -Wait; Ok ($q.ExitCode -eq 0 -and (Test-Path "$T\silent\Taskstint.exe") -and -not (Test-Path $desk)) 'silent install'
Start-Process "$T\silent\Uninstall.exe" '/uninstall', '/LANG=en'; $w = Win 'Uninstall Taskstint'
(ById $w 'Option').GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle()
Click $w 'Uninstall'; [void](Until 'uninstalled' 60 { El $w 'Taskstint removed' }); Click $w 'Close'
Ok (-not (Test-Path "$T\sys\data")) 'data is deleted only when the box is ticked'
$q = Start-Process $Setup '/S', '/nodesktop', "/D=$T\silent" -PassThru -Wait; Ok ($q.ExitCode -eq 0) "silent install right after the uninstaller was closed (exit code $($q.ExitCode))"; [void](New-Item -ItemType Directory "$T\sys\data"); Set-Content "$T\sys\data\data.json" '{}'
Start-Process "$T\silent\Uninstall.exe" '/uninstall', '/S'; [void](Until 'silent uninstall' 40 { -not (Test-Path "$T\silent") -and -not (Test-Path $key) }); Ok (Test-Path "$T\sys\data\data.json") 'silent uninstall keeps data'

# Damaged file
Copy-Item $Setup "$T\bad.exe"; $f = [IO.File]::OpenWrite("$T\bad.exe"); $f.Position = [long]($f.Length/2); $f.Write((New-Object byte[] 4096), 0, 4096); $f.Close()
$q = Start-Process "$T\bad.exe" '/S', "/D=$T\bad" -PassThru -Wait; Ok ($q.ExitCode -eq 1 -and -not (Test-Path "$T\bad\Taskstint.exe") -and -not (Test-Path $key)) 'damaged setup file is refused and cleaned up'
Remove-Item "$T\bad.exe"
[void](Until 'temp copy gone' 20 { -not (Get-ChildItem $env:TEMP -Filter 'Taskstint-uninstall-*.exe') }); 'ok  temporary uninstaller removed itself'

if ($Real) {
  Remove-Item Env:TASKSTINT_SETUP_TEST, Env:TASKSTINT_DATA
  $app = "$env:LOCALAPPDATA\Programs\Taskstint"; $lnk = "$([Environment]::GetFolderPath('Programs'))\Taskstint.lnk"; $reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Taskstint'
  $q = Start-Process $Setup '/S' -PassThru -Wait
  Ok ($q.ExitCode -eq 0 -and (Test-Path "$app\Taskstint.exe") -and (Test-Path $lnk) -and (Test-Path $reg)) 'real install into the user profile'
  Start-Process $lnk
  $run = Until 'app window' 60 { AppAt $app | Where-Object { $_.MainWindowHandle -ne 0 } }
  Start-Sleep 3; [void]$run.CloseMainWindow(); [void](Until 'app closed' 20 { -not (AppAt $app) })
  Ok (Test-Path "$env:APPDATA\Taskstint") 'the app opens from the Start menu shortcut'
  Set-Content "$env:APPDATA\Taskstint\data.json" '{}'
  Start-Process "$app\Uninstall.exe" '/uninstall', '/S'
  [void](Until 'real uninstall' 40 { -not (Test-Path $app) -and -not (Test-Path $reg) -and -not (Test-Path $lnk) })
  Ok (Test-Path "$env:APPDATA\Taskstint\data.json") 'real uninstall keeps the data'
}
'ALL OK'
