using System.Diagnostics;
using System.Text.Json;

namespace Mcs.Compiler;

/// <summary>
/// "Has GitHub main moved on since this compiler was built?" — one or two anonymous requests to the GitHub API
/// (only the commit ID is sent). Without a network it silently does nothing.
///
/// The installers (install.sh / install.zsh / install.cmd) write install.info next to mcs.dll:
///   commit=&lt;sha the compiler was built from&gt;
///   update=&lt;what to type to update&gt;
///   auto=1                                   (the user allowed the daily check)
/// The automatic check runs for such installed copies only, at most once a day, after a build in a terminal.
/// </summary>
static class UpdateCheck
{
    const string Api = "https://api.github.com/repos/plertube2bd/mcs";
    const string Page = "https://github.com/plertube2bd/mcs";

    enum State { Offline, UpToDate, Newer, Unknown }
    readonly record struct Result(State State, int Commits = 0);

    static Dictionary<string, string> Info()
    {
        var info = new Dictionary<string, string>();
        try
        {
            string file = Path.Combine(AppContext.BaseDirectory, "install.info");
            if (File.Exists(file))
                foreach (var line in File.ReadAllLines(file))
                {
                    int eq = line.IndexOf('=');
                    if (eq > 0) info[line[..eq].Trim()] = line[(eq + 1)..].Trim();
                }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return info;
    }

    static bool IsSha(string? s) => s is { Length: 40 } && s.All(Uri.IsHexDigit);

    /// A compiler run from a checkout (./mcs) has no install.info: ask git, for the explicit command only.
    static string? CheckoutCommit()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir != null; dir = dir.Parent)
        {
            if (!Directory.Exists(Path.Combine(dir.FullName, ".git"))) continue;
            try
            {
                var psi = new ProcessStartInfo("git") { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
                foreach (var a in new[] { "-C", dir.FullName, "rev-parse", "HEAD" }) psi.ArgumentList.Add(a);
                using var p = Process.Start(psi)!;
                string sha = p.StandardOutput.ReadToEnd().Trim();
                p.WaitForExit();
                return IsSha(sha) ? sha : null;
            }
            catch (System.ComponentModel.Win32Exception) { return null; }
        }
        return null;
    }

    static Result Ask(string commit, TimeSpan timeout)
    {
        try
        {
            using var http = new HttpClient { Timeout = timeout };
            using var cancel = new CancellationTokenSource(timeout);          // for both requests together
            http.DefaultRequestHeaders.UserAgent.ParseAdd("mcs");

            using var head = new HttpRequestMessage(HttpMethod.Get, $"{Api}/commits/main");
            head.Headers.Accept.ParseAdd("application/vnd.github.sha");
            using var headReply = http.Send(head, cancel.Token);
            if (!headReply.IsSuccessStatusCode) return new(State.Offline);
            string main = headReply.Content.ReadAsStringAsync(cancel.Token).GetAwaiter().GetResult().Trim();
            if (!IsSha(main)) return new(State.Offline);
            if (main.Equals(commit, StringComparison.OrdinalIgnoreCase)) return new(State.UpToDate);

            // Different is not the same as newer: a build with local commits must not be told to "update"
            using var ask = new HttpRequestMessage(HttpMethod.Get, $"{Api}/compare/{commit}...{main}?per_page=1");
            using var cmp = http.Send(ask, cancel.Token);
            if (cmp.StatusCode == System.Net.HttpStatusCode.NotFound) return new(State.Unknown);
            if (!cmp.IsSuccessStatusCode) return new(State.Offline);
            using var json = JsonDocument.Parse(cmp.Content.ReadAsStringAsync(cancel.Token).GetAwaiter().GetResult());
            int ahead = json.RootElement.GetProperty("ahead_by").GetInt32();
            return ahead > 0 ? new(State.Newer, ahead) : new(State.UpToDate);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or IOException
                                    or KeyNotFoundException or InvalidOperationException)
        {
            return new(State.Offline);
        }
    }

    static string Notice(Result r, Dictionary<string, string> info) =>
        $"A newer MC# is on GitHub ({r.Commits} new commit{(r.Commits == 1 ? "" : "s")} on main).\n" +
        $"  update: {(info.TryGetValue("update", out var how) && how.Length > 0 ? how : $"git pull, or download {Page}")}";

    /// mcs update-check
    public static int Command()
    {
        var info = Info();
        string? commit = info.TryGetValue("commit", out var c) && IsSha(c) ? c : CheckoutCommit();
        if (commit == null)
        {
            Console.WriteLine($"Cannot tell which version of the source this mcs was built from. Latest: {Page}");
            return 0;
        }
        var r = Ask(commit, TimeSpan.FromSeconds(8));
        Console.WriteLine(r.State switch
        {
            State.Newer => Notice(r, info),
            State.UpToDate => $"MC# is up to date with GitHub main (built from {commit[..7]}).",
            State.Unknown => $"This mcs was built from {commit[..7]}, which is not on GitHub (local changes?). Nothing to compare.",
            _ => "Update check skipped: GitHub could not be reached.",
        });
        return 0;
    }

    /// After a build: tell the user once a day. Never in scripts, editors or CI, and never an error.
    public static void Automatic()
    {
        try
        {
            if (Console.IsOutputRedirected || Console.IsErrorRedirected) return;
            if (Environment.GetEnvironmentVariable("MCS_NO_UPDATE_CHECK") is { Length: > 0 }) return;
            if (Environment.GetEnvironmentVariable("CI") is { Length: > 0 }) return;
            var info = Info();
            if (!info.TryGetValue("auto", out var auto) || auto != "1") return;
            if (!info.TryGetValue("commit", out var commit) || !IsSha(commit)) return;

            string cacheDir = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.DoNotVerify);
            if (cacheDir.Length == 0) return;
            string stamp = Path.Combine(cacheDir, "mcs-update-check");
            if (File.Exists(stamp) && DateTime.UtcNow - File.GetLastWriteTimeUtc(stamp) < TimeSpan.FromDays(1)) return;
            Directory.CreateDirectory(cacheDir);
            File.WriteAllText(stamp, "");              // before asking: offline must not cost a timeout on every build

            var r = Ask(commit, TimeSpan.FromSeconds(2));
            if (r.State == State.Newer)
                Console.Error.WriteLine($"\n{Notice(r, info)}\n  (checked once a day; MCS_NO_UPDATE_CHECK=1 turns this off)");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
}
