using System.Diagnostics;
using ImanSoftware.KeylessAgent.Abstractions.Models.Configuration;
using ImanSoftware.KeylessAgent.Abstractions.Services;
using ImanSoftware.Outcomes;
using Microsoft.Playwright;

namespace ImanSoftware.KeylessAgent.Core.Implementation.Browser;

/// <summary>
/// Seam over OS/HTTP concerns of the browser connection: probe the debug port, locate
/// chrome.exe, and start the real Chrome. Faked in the connector tests.
/// </summary>
internal interface IBrowserEnvironment
{
    /// <summary>
    /// Whether <c>http://127.0.0.1:{port}/json/version</c> answers.
    /// </summary>
    Task<bool> IsDebugPortOpenAsync(int port, CancellationToken cancellationToken = default);

    /// <summary>
    /// Locates chrome.exe: the configured path, then the registry App Paths, then the common
    /// install locations. Returns null when Chrome cannot be found.
    /// </summary>
    Task<string?> LocateChromeAsync(string configuredPath, CancellationToken cancellationToken = default);

    /// <summary>
    /// Starts the real Chrome with the dedicated profile and the debugging port.
    /// </summary>
    /// <param name="windowMode">Offscreen, Minimized (alias of offscreen), TinyCorner, EdgePeek or Normal.</param>
    /// <param name="onCommandLine">Receives the FULL composed command line right before Process.Start
    /// (diagnostics: 'chrome-launched').</param>
    /// <returns>The process id of the started Chrome.</returns>
    Task<int> StartChromeAsync(string chromePath, int port, string userDataDir, string windowMode, CancellationToken cancellationToken = default, Action<string>? onCommandLine = null);

    /// <summary>
    /// Connects over CDP to the Chrome on the debug port. Playwright-typed on the real
    /// implementation; faked in connector tests so no real browser is needed.
    /// </summary>
    Task<(object? Browser, object Context)> AttachCdpAsync(IPlaywright playwright, int port, CancellationToken cancellationToken = default);
}

/// <summary>
/// Real implementation: HttpClient probe, registry + file-system chrome lookup, Process.Start.
/// </summary>
internal sealed class BrowserEnvironment : IBrowserEnvironment
{
    private readonly ImanSoftware.Logging.ILoggerAdapter<BrowserEnvironment>? _log;

// ONE keep-alive client for every port probe: constructing a fresh HttpClient per probe
// (and its socket) was the slow path on first-run-after-launch.
private static readonly HttpClient ProbeClient = CreateProbeClient();

private static HttpClient CreateProbeClient()
{
var client = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
client.DefaultRequestHeaders.ConnectionClose = false; // keep-alive
return client;
}

    public BrowserEnvironment() : this(null)
    {
    }

    internal BrowserEnvironment(ImanSoftware.Logging.ILoggerAdapter<BrowserEnvironment>? log)
    {
        _log = log;
    }

    public async Task<bool> IsDebugPortOpenAsync(int port, CancellationToken cancellationToken = default)
    {
        // A closed port must read as "port closed" (false), never as cancellation: HttpClient's
        // own timeout surfaces as TaskCanceledException (an OCE subclass) which the agent loop
        // would misreport as "cancelled by the user". Only the CALLER's token cancels.
        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(5));
            var client = ProbeClient;
            using var response = await client.GetAsync(
                $"http://127.0.0.1:{port}/json/version", timeoutCts.Token);
            return response.IsSuccessStatusCode;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return false; // probe timeout: port closed or silently dropped
        }
        catch (OperationCanceledException)
        {
            throw; // the caller really cancelled
        }
        catch
        {
            return false;
        }
    }

    public Task<string?> LocateChromeAsync(string configuredPath, CancellationToken cancellationToken = default)
    {
        var candidates = new List<string>();

        if (!string.IsNullOrWhiteSpace(configuredPath))
        {
            var expanded = Environment.ExpandEnvironmentVariables(configuredPath.Trim());
            if (File.Exists(expanded))
                return Task.FromResult<string?>(expanded);
            candidates.Add(expanded);
        }

        if (OperatingSystem.IsWindows())
        {
            // Registry: HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe
            try
            {
                using var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(
                    @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe");
                if (key?.GetValue(null) is string registered && File.Exists(registered))
                    candidates.Add(registered);
            }
            catch
            {
                // Registry unavailable: fall through to the file-system locations.
            }

            var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(programFiles))
                candidates.Add(Path.Combine(programFiles, "Google", "Chrome", "Application", "chrome.exe"));
            if (!string.IsNullOrEmpty(programFilesX86))
                candidates.Add(Path.Combine(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"));
            if (!string.IsNullOrEmpty(localAppData))
                candidates.Add(Path.Combine(localAppData, "Google", "Chrome", "Application", "chrome.exe"));
        }
        else if (OperatingSystem.IsMacOS())
        {
            candidates.Add("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
            candidates.Add("/Applications/Chromium.app/Contents/MacOS/Chromium");
            candidates.Add("/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary");
        }
        else
        {
            // Linux distributions ship Google Chrome or Chromium under several names.
            candidates.Add("/usr/bin/google-chrome");
            candidates.Add("/usr/bin/google-chrome-stable");
            candidates.Add("/usr/bin/chromium");
            candidates.Add("/usr/bin/chromium-browser");
            candidates.Add("/snap/bin/chromium");
            candidates.Add("/opt/google/chrome/chrome");
        }

        if (!OperatingSystem.IsWindows())
        {
            foreach (var name in new[] { "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome" })
            {
                var onPath = FindOnPath(name);
                if (onPath is not null)
                    candidates.Add(onPath);
            }
        }

        return Task.FromResult(candidates.FirstOrDefault(path => !string.IsNullOrWhiteSpace(path) && File.Exists(path)));
    }

    private static string? FindOnPath(string executable)
    {
        var pathVariable = Environment.GetEnvironmentVariable("PATH");
        if (string.IsNullOrWhiteSpace(pathVariable))
            return null;
        foreach (var directory in pathVariable.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            try
            {
                var candidate = Path.Combine(directory.Trim(), executable);
                if (File.Exists(candidate))
                    return candidate;
            }
            catch
            {
                // Ignore malformed PATH entries.
            }
        }
        return null;
    }

    public async Task<(object? Browser, object Context)> AttachCdpAsync(IPlaywright playwright, int port, CancellationToken cancellationToken = default)
    {
        var browser = await playwright.Chromium.ConnectOverCDPAsync(
            $"http://127.0.0.1:{port}",
            new BrowserTypeConnectOverCDPOptions { Timeout = 15_000 });

        var contexts = browser.Contexts;
        if (contexts.Count == 0)
        {
            throw new InvalidOperationException(
                "The Chrome on the debug port exposes no browser context (is it still starting?).");
        }

        return (browser, contexts[0]);
    }

    public Task<int> StartChromeAsync(string chromePath, int port, string userDataDir, string windowMode, CancellationToken cancellationToken = default, Action<string>? onCommandLine = null)
    {
        var arguments = ComposeChromeArguments(port, userDataDir, windowMode);

        // Diagnostics: the full command line BEFORE Process.Start, so a turn log can prove
        // which anti-occlusion flags the launched Chrome actually received.
        _log?.LogInformation("Chrome launch command line: {Arguments}", arguments);
        onCommandLine?.Invoke(arguments);

        var startInfo = new ProcessStartInfo
        {
            FileName = chromePath,
            Arguments = arguments,
            // On Windows the shell launch keeps the existing behavior. On Linux/macOS the
            // executable must be started directly so flags and the profile path are passed
            // exactly as composed (UseShellExecute=true is not a direct exec on Unix).
            UseShellExecute = OperatingSystem.IsWindows(),
        };

        using var process = Process.Start(startInfo);
        return Task.FromResult(process?.Id ?? 0);
    }

    /// <summary>
    /// The primary screen's WORK AREA in pixels — the usable desktop excluding the taskbar
    /// (the same width/height as System.Windows.Forms.Screen.PrimaryScreen.WorkingArea,
    /// without pulling the WinForms dependency into Core). GetSystemMetrics(SM_CXSCREEN /
    /// SM_CYSCREEN) would return the FULL monitor resolution and push the tiny corner
    /// square UNDER the always-on-top taskbar. Falls back to 1920x1080 when unavailable.
    /// </summary>
    internal static (int Width, int Height) PrimaryScreenSize()
    {
        if (OperatingSystem.IsWindows())
        {
            try
            {
                // SPI_GETWORKAREA: the primary monitor's work area RECT (excludes the taskbar).
                var area = new WorkAreaRect();
                if (SystemParametersInfo(SpiGetWorkArea, 0, ref area, 0) &&
                    area.Right > area.Left && area.Bottom > area.Top)
                {
                    return (area.Right - area.Left, area.Bottom - area.Top);
                }
            }
            catch
            {
                // Fall through to the default.
            }
        }

        return (1920, 1080);
    }

    /// <summary>
    /// The RAW primary screen size (SM_CXSCREEN/SM_CYSCREEN - the full monitor resolution,
    /// taskbar included). Logged NEXT to the work area on every Chrome launch so a future
    /// discrepancy (DPI virtualization, taskbar handling) is visible in turn logs instead of
    /// requiring manual reproduction.
    /// </summary>
    internal static (int Width, int Height) RawScreenSize()
    {
        if (OperatingSystem.IsWindows())
        {
            try
            {
                var width = GetSystemMetrics(0);  // SM_CXSCREEN
                var height = GetSystemMetrics(1); // SM_CYSCREEN
                if (width > 0 && height > 0)
                    return (width, height);
            }
            catch
            {
                // Fall through to the default.
            }
        }

        return (1920, 1080);
    }

    private const uint SpiGetWorkArea = 0x0048;

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int nIndex);

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    private struct WorkAreaRect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
    private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref WorkAreaRect pvParam, uint fWinIni);

    /// <summary>
    /// The hide geometry: the TOP-LEFT corner of an 80x80 sliver in the bottom-right of the
    /// primary screen's WORK AREA (taskbar excluded), with NO width/height. Chrome enforces
    /// its own minimum window size, and resizing to 80x80 collapses the page viewport to
    /// ~500x1 (DeepSeek then shows "No task given" and never sends). Keeping the full-size
    /// window and only moving it leaves a visible 80x80 sliver on-screen (so Chrome never
    /// occlusion-throttles the renderer) while the page keeps its full viewport. Used by
    /// every hide path and by WindowMode TinyCorner/Hidden, so show/hide and launch all
    /// agree on one geometry.
    /// </summary>
    internal static (int Left, int Top, int? Width, int? Height) TinyCornerPosition((int Width, int Height)? screen = null)
    {
        var (width, height) = screen ?? PrimaryScreenSize();
        return (width - 80, height - 80, null, null);
    }

    /// <summary>
    /// The window bounds a WindowMode ASKS Chrome for at launch (null = Normal, never
    /// forced). Used by the post-launch verification that compares the requested
    /// position/size against the real GetWindowRect of the launched window.
    /// </summary>
    internal static (int Left, int Top, int? Width, int? Height)? RequestedWindowBounds(string windowMode, (int Width, int Height)? screen = null)
        => windowMode.Trim().ToLowerInvariant() switch
        {
            "normal" => null,
            // Corner modes launch a full-size window at the corner (an 80x80/10x10 sliver is
            // on-screen). The explicit --window-size overrides a tiny size remembered in the
            // Chrome profile, so the page viewport is never collapsed.
            "tinycorner" or "hidden" => CornerWindowBounds(screen, 80),
            "edgepeek" => CornerWindowBounds(screen, 10),
            _ => (-32000, -32000, 1280, 900),
        };

    private static (int Left, int Top, int? Width, int? Height) CornerWindowBounds((int Width, int Height)? screen, int inset)
    {
        var (width, height) = screen ?? PrimaryScreenSize();
        return (width - inset, height - inset, 1280, 900);
    }

    internal static bool IsHiddenMode(string? windowMode)
        => string.Equals(windowMode?.Trim(), "Hidden", StringComparison.OrdinalIgnoreCase);

    internal static string WindowModeFlag(string windowMode, int workAreaWidth, int workAreaHeight)
        => windowMode.Trim().ToLowerInvariant() switch
        {
            "normal" => "",
            "tinycorner" or "hidden" => $"--window-position={workAreaWidth - 80},{workAreaHeight - 80} --window-size=1280,900 ",
            "edgepeek" => $"--window-position={workAreaWidth - 10},{workAreaHeight - 10} --window-size=1280,900 ",
            // Minimized is kept for backward compatibility: it means offscreen as well.
            _ => "--window-position=-32000,-32000 --window-size=1280,900",
        };

    internal static string ComposeChromeArguments(int port, string userDataDir, string windowMode, (int Width, int Height)? screen = null)
    {
        // `screen` is the WORK AREA (tests inject a fabricated one); null uses the real
        // work area, so the launch flags and the CDP hide/show geometry always agree and
        // both stay inside the visible desktop, clear of the taskbar.
        var (screenWidth, screenHeight) = screen ?? PrimaryScreenSize();
        var windowFlag = WindowModeFlag(windowMode, screenWidth, screenHeight);
        var windowPrefix = windowFlag.Length > 0 ? windowFlag + " " : string.Empty;

        // NO URL is passed: Chrome 136+ ignores --start-minimized when a URL is present
        // (the window must be visible to load it). The chat tab is opened via CDP after
        // the attach, so the launched window can start minimized.
        return windowPrefix +
            $"--remote-debugging-port={port} --remote-debugging-address=127.0.0.1 " +
            $"--user-data-dir=\"{userDataDir}\" --no-first-run --no-default-browser-check " +
            "--disable-renderer-backgrounding --disable-background-timer-throttling " +
            "--disable-backgrounding-occluded-windows " +
            // Windows 11 throttles a MINIMIZED window through native occlusion detection
            // even with the flags above, which truncates the DeepSeek stream mid-reply:
            // skip occlusion detection and intensive wake-up throttling at the feature level.
            "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling " +
            "--disable-ipc-flooding-protection --disable-hang-monitor";
    }
}
