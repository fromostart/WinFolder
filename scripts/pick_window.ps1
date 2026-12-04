# WinFolder window helper (PowerShell 5.1).
# Actions: Point (window under cursor, plus browser address-bar URL),
#          Activate (bring a captured window back),
#          Launch (start the source app when its window is gone),
#          Icon (extract app icon as base64 PNG).
# Results are written as UTF-8 JSON to -OutFile so Chinese titles survive.
# Activate 只做窗口恢复 / 前台切换，绝不发送模拟按键；窗口已在前台时什么都不做。

param(
    [ValidateSet('Point', 'Activate', 'Launch', 'Icon')]
    [string]$Action = 'Point',
    [string]$OutFile = '',
    [int]$TargetPid = 0,
    [string]$TargetProc = '',
    [string]$TargetApp = '',
    [string]$TargetTitle = '',
    [string]$ExePath = ''
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class WsWin32
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out int value, int size);

    // 把浏览器显示名映射到进程名，例如 "Microsoft Edge" -> "msedge"。
    public static string ToProc(string name)
    {
        string s = (name ?? "").ToLowerInvariant().Trim();
        if (s.EndsWith(".exe")) s = s.Substring(0, s.Length - 4);
        if (s == "microsoft edge" || s == "edge") return "msedge";
        if (s == "google chrome" || s == "chrome") return "chrome";
        if (s == "mozilla firefox" || s == "firefox") return "firefox";
        if (s == "brave") return "brave";
        if (s == "opera") return "opera";
        if (s == "vivaldi") return "vivaldi";
        return s;
    }

    public static POINT Cursor()
    {
        POINT p;
        GetCursorPos(out p);
        return p;
    }

    public static IntPtr Root(IntPtr h)
    {
        return GetAncestor(h, 2);
    }

    public static string Title(IntPtr h)
    {
        StringBuilder sb = new StringBuilder(1024);
        GetWindowText(h, sb, 1024);
        return sb.ToString();
    }

    public static string ClassName(IntPtr h)
    {
        StringBuilder sb = new StringBuilder(256);
        GetClassName(h, sb, 256);
        return sb.ToString();
    }

    public static uint PidOf(IntPtr h)
    {
        uint pid;
        GetWindowThreadProcessId(h, out pid);
        return pid;
    }

    public static IntPtr Find(uint pid, string procName, string titlePart)
    {
        IntPtr best = IntPtr.Zero;
        int bestScore = 0;
        EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            if (!IsWindowVisible(h)) return true;
            if (Root(h) != h) return true;
            // 其他虚拟桌面 / 挂起的 UWP 窗口 IsWindowVisible 仍为真，但用户看不到，不能当目标。
            if (Cloaked(h)) return true;
            string cn = ClassName(h);
            if (cn == "Progman" || cn == "WorkerW" || cn == "Shell_TrayWnd" || cn == "Shell_SecondaryTrayWnd") return true;
            uint wp = PidOf(h);
            bool pidMatch = pid != 0 && wp == pid;
            string pn = "";
            try { pn = Process.GetProcessById((int)wp).ProcessName; } catch { }
            bool procMatch = procName != "" && ToProc(pn) == ToProc(procName);
            // pid 可能已被其他进程复用：给了进程名但匹配不上时，不信任旧 pid。
            if (pidMatch && procName != "" && !procMatch) return true;
            if (!pidMatch && !procMatch) return true;
            string t = Title(h);
            if (t.Length == 0) return true;
            // 同进程常有“恢复页面 / 更新提示”之类的小弹窗：优先选面积大的主窗口。
            RECT rect;
            if (!GetWindowRect(h, out rect)) return true;
            int w = rect.Right - rect.Left;
            int ht = rect.Bottom - rect.Top;
            if (w <= 0 || ht <= 0) return true;
            long area = (long)w * ht;
            int sizeScore = area >= 400000 ? 6 : (area >= 120000 ? 3 : 0);
            int score = 1 + sizeScore + (pidMatch ? 4 : 0) + (procMatch ? 2 : 0);
            // 标题命中权重最高：同一个浏览器 / 应用开了多个窗口时，优先挑任务对应的那个。
            if (titlePart != "" && t.IndexOf(titlePart, StringComparison.OrdinalIgnoreCase) >= 0) score += 12;
            if (score > bestScore) { bestScore = score; best = h; }
            return true;
        }, IntPtr.Zero);
        return best;
    }

    // DWM 隐藏标记：非零表示窗口被系统 cloaking（其他虚拟桌面、挂起 UWP 等）。
    public static bool Cloaked(IntPtr h)
    {
        int value;
        if (DwmGetWindowAttribute(h, 14, out value, sizeof(int)) != 0) return false;
        return value != 0;
    }
}
'@

function Get-IconBase64 {
    param([string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return '' }
    try {
        $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($Path)
        if (-not $icon) { return '' }
        $bmp = $icon.ToBitmap()
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $bytes = $ms.ToArray()
        $ms.Dispose()
        $bmp.Dispose()
        $icon.Dispose()
        return [Convert]::ToBase64String($bytes)
    } catch {
        return ''
    }
}

function Get-AppName {
    param([string]$Exe, [string]$Proc)
    $name = $Proc
    if ($Exe -and (Test-Path -LiteralPath $Exe)) {
        try {
            $info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($Exe)
            if ($info.FileDescription) { $name = $info.FileDescription }
            elseif ($info.ProductName) { $name = $info.ProductName }
        } catch { }
    }
    if (-not $name) { $name = '未知应用' }
    return $name
}

# 浏览器地址栏读取：Chromium 系（Chrome / Edge / Brave 等）的地址栏在 UI Automation
# 里是 ClassName 含 Omnibox 的 Edit，ValuePattern 就是当前标签页地址。
# 全程只读：不切前台、不模拟按键、不碰剪贴板；读不到（如 Firefox）就返回空串。
$script:BrowserProcs = @('chrome', 'msedge', 'brave', 'opera', 'vivaldi', 'chromium', 'thorium', 'firefox')

function Test-BrowserProc {
    param([string]$Proc)
    if (-not $Proc) { return $false }
    return $script:BrowserProcs -contains $Proc.ToLowerInvariant()
}

function Convert-BrowserUrl {
    param([string]$Value)
    $text = (($Value -replace '\s+', ' ').Trim())
    if (-not $text) { return '' }
    if ($text -match '^(https?://|magnet:\?)') { return $text }
    # Chromium 地址栏会省略协议和 www.，例如 bing.com/search?q=x。
    if ($text -match '^localhost(:\d+)?([/?#].*)?$') { return "http://$text" }
    if ($text -match '^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#].*)?$') { return "http://$text" }
    if ($text -match '^[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}(:\d+)?([/?#].*)?$') { return "https://$text" }
    return ''
}

function Get-BrowserUrl {
    param([IntPtr]$Hwnd, [string]$Proc)
    if (-not (Test-BrowserProc -Proc $Proc)) { return '' }
    try {
        Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop
        Add-Type -AssemblyName UIAutomationTypes -ErrorAction Stop
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($Hwnd)
        if (-not $root) { return '' }
        $cond = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::Edit
        )
        $edits = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
        $fallback = ''
        foreach ($el in $edits) {
            $cls = ''
            $name = ''
            try { $cls = [string]$el.Current.ClassName } catch { }
            try { $name = [string]$el.Current.Name } catch { }
            $value = ''
            try {
                $vp = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                if ($vp) { $value = [string]$vp.Current.Value }
            } catch { }
            $url = Convert-BrowserUrl -Value $value
            if (-not $url) { continue }
            if ($cls -like '*Omnibox*') { return $url }
            if ($name -match '地址|网址|搜索栏|搜尋|address|search bar|url') { return $url }
            if (-not $fallback) { $fallback = $url }
        }
        return $fallback
    } catch {
        return ''
    }
}

function Get-WindowData {
    param([IntPtr]$Hwnd)

    $title = [WsWin32]::Title($Hwnd)
    $className = [WsWin32]::ClassName($Hwnd)
    $pidValue = [int][WsWin32]::PidOf($Hwnd)
    $proc = ''
    $exe = ''

    if ($pidValue -gt 0) {
        try {
            $process = Get-Process -Id $pidValue -ErrorAction Stop
            $proc = $process.ProcessName
            try { $exe = $process.MainModule.FileName } catch { }
        } catch { }
    }

    $appName = Get-AppName -Exe $exe -Proc $proc
    $icon = ''
    if ($exe) { $icon = Get-IconBase64 -Path $exe }
    $browserUrl = ''
    if ($proc) { $browserUrl = Get-BrowserUrl -Hwnd $Hwnd -Proc $proc }

    return [ordered]@{
        ok        = $true
        title     = $title
        className = $className
        app       = $appName
        proc      = $proc
        pid       = $pidValue
        exePath   = $exe
        url       = $browserUrl
        iconData  = $icon
    }
}

function Write-Result {
    param($Data)
    if (-not $OutFile) { return }
    $json = $Data | ConvertTo-Json -Compress -Depth 5
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($OutFile, $json, $encoding)
}

try {
    switch ($Action) {
        'Point' {
            # Make coordinates physical pixels, avoiding DPI virtualization surprises.
            [void][WsWin32]::SetProcessDPIAware()
            $point = [WsWin32]::Cursor()
            $hwnd = [WsWin32]::WindowFromPoint($point)
            $hwnd = [WsWin32]::Root($hwnd)
            if ($hwnd -eq [IntPtr]::Zero) {
                Write-Result @{ ok = $false; error = 'no-window' }
                break
            }
            Write-Result (Get-WindowData -Hwnd $hwnd)
        }
        'Activate' {
            $hwnd = [WsWin32]::Find([uint32]$TargetPid, $TargetProc, $TargetTitle)
            if ($hwnd -eq [IntPtr]::Zero) {
                Write-Result @{ ok = $false; error = 'not-found' }
                break
            }

            # 已经在前台：直接算成功，不再碰任何窗口 API。
            # 重复点唤醒必须幂等，否则个别应用会把再次激活当成“收起 / 关闭”。
            if ([WsWin32]::GetForegroundWindow() -eq $hwnd) {
                Write-Result @{ ok = $true; foreground = $true; already = $true }
                break
            }

            # 只有最小化时才恢复；可见窗口不再调用 ShowWindow，避免改变窗口状态。
            if ([WsWin32]::IsIconic($hwnd)) { [void][WsWin32]::ShowWindow($hwnd, 9) }  # SW_RESTORE

            # 后台进程直接 SetForegroundWindow 会被 Windows 拒绝（只闪任务栏）。
            # AttachThreadInput 附加到前台线程的输入队列后即可合法切换前台。
            $fg = [WsWin32]::GetForegroundWindow()
            $fgPid = [uint32]0
            $fgThread = [WsWin32]::GetWindowThreadProcessId($fg, [ref]$fgPid)
            $targetPid = [uint32]0
            $targetThread = [WsWin32]::GetWindowThreadProcessId($hwnd, [ref]$targetPid)
            $curThread = [WsWin32]::GetCurrentThreadId()

            $attachedFg = $false
            if ($fgThread -ne 0 -and $fgThread -ne $curThread) {
                $attachedFg = [WsWin32]::AttachThreadInput($curThread, $fgThread, $true)
            }
            $attachedTarget = $false
            if ($targetThread -ne 0 -and $targetThread -ne $curThread) {
                $attachedTarget = [WsWin32]::AttachThreadInput($curThread, $targetThread, $true)
            }

            [void][WsWin32]::BringWindowToTop($hwnd)
            $foreground = [WsWin32]::SetForegroundWindow($hwnd)
            if (-not $foreground) {
                # 仍失败时只把窗口提到 Z 序顶部再试一次，不模拟按键、不改变窗口大小/状态。
                [void][WsWin32]::SetWindowPos($hwnd, [IntPtr]::Zero, 0, 0, 0, 0, 3)  # HWND_TOP | NOSIZE | NOMOVE
                $foreground = [WsWin32]::SetForegroundWindow($hwnd)
            }
            if ($attachedTarget) { [void][WsWin32]::AttachThreadInput($curThread, $targetThread, $false) }
            if ($attachedFg) { [void][WsWin32]::AttachThreadInput($curThread, $fgThread, $false) }

            Write-Result @{ ok = $true; foreground = [bool]$foreground; already = $false }
        }
        'Launch' {
            $targets = @()
            if ($ExePath) { $targets += $ExePath }
            if ($TargetProc) { $targets += $TargetProc }
            if ($TargetApp) { $targets += $TargetApp }

            $launched = ''
            foreach ($target in $targets) {
                try {
                    if ($target -eq $ExePath -and -not (Test-Path -LiteralPath $ExePath)) { continue }
                    Start-Process -FilePath $target -ErrorAction Stop
                    $launched = $target
                    break
                } catch { }
            }
            if ($launched) {
                Write-Result @{ ok = $true; launched = $launched }
            } else {
                Write-Result @{ ok = $false; error = 'launch-failed' }
            }
        }
        'Icon' {
            $procName = [System.IO.Path]::GetFileNameWithoutExtension($ExePath)
            $appName = Get-AppName -Exe $ExePath -Proc $procName
            $icon = Get-IconBase64 -Path $ExePath
            Write-Result @{ ok = [bool]$icon; app = $appName; proc = $procName; iconData = $icon }
        }
    }
} catch {
    Write-Result @{ ok = $false; error = $_.Exception.Message }
}
