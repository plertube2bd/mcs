using System.Diagnostics;
using System.Text.Json;

namespace Mcs.Compiler;

/// <summary>
/// "Has GitHub main moved on since this compiler was built?" — one or two anonymous requests to the GitHub API
/// (only the commit ID is sent). Without a network it silently does nothing.
///
/// The installers (install.sh / install.zsh / install.cmd) write install.info next to mcs.dll:
///   commit=&lt;sha the compiler was built from&gt;
///   release=v3.9.0                           (a ready-made release: compared with the latest release instead of main)
///   update=&lt;what to type to update&gt;
///   auto=1                                   (the user allowed the daily check)
/// The automatic check runs for such installed copies only, at most once a day, after a build in a terminal.
/// </summary>
static class UpdateCheck
{
    const string Api = "https://api.github.com/repos/plertube2bd/mcs";
    const string Page = "https://github.com/plertube2bd/mcs";

    enum State { Offline, UpToDate, Newer, Unknown }
    readonly record struct Result(State State, int Commits = 0, string[]? Critical = null, string? Release = null);

    /// Critical problems of the running version, listed in ADVISORIES.json on main:
    ///   { "advisories": [ { "id": "...", "fixed_in": "<sha of the fixing commit>", "message": "..." } ] }
    /// An advisory applies to every build that is behind fixed_in.
    const string AdvisoryUrl = "https://raw.githubusercontent.com/plertube2bd/mcs/main/ADVISORIES.json";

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

    static Result Ask(string commit, string? release, TimeSpan timeout)
    {
        try
        {
            using var http = new HttpClient { Timeout = timeout };
            using var cancel = new CancellationTokenSource(timeout);          // for both requests together
            http.DefaultRequestHeaders.UserAgent.ParseAdd("mcs");

            if (release != null)
            {
                using var latest = http.Send(new HttpRequestMessage(HttpMethod.Get, $"{Api}/releases/latest"), cancel.Token);
                if (!latest.IsSuccessStatusCode) return new(State.Offline);
                using var reply = JsonDocument.Parse(latest.Content.ReadAsStringAsync(cancel.Token).GetAwaiter().GetResult());
                string tag = reply.RootElement.GetProperty("tag_name").GetString() ?? "";
                if (!Version.TryParse(tag.TrimStart('v'), out var there) || !Version.TryParse(release.TrimStart('v'), out var here)) return new(State.Unknown);
                return there > here ? new(State.Newer, 0, Advisories(http, cancel.Token, commit), tag) : new(State.UpToDate, Release: release);
            }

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
            return ahead > 0 ? new(State.Newer, ahead, Advisories(http, cancel.Token, commit)) : new(State.UpToDate);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or IOException
                                    or KeyNotFoundException or InvalidOperationException)
        {
            return new(State.Offline);
        }
    }

    static string[] Advisories(HttpClient http, CancellationToken cancel, string commit)
    {
        var found = new List<string>();
        try
        {
            using var reply = http.Send(new HttpRequestMessage(HttpMethod.Get, AdvisoryUrl), cancel);
            if (!reply.IsSuccessStatusCode) return [];
            using var json = JsonDocument.Parse(reply.Content.ReadAsStringAsync(cancel).GetAwaiter().GetResult());
            foreach (var a in json.RootElement.GetProperty("advisories").EnumerateArray())
            {
                string? fixedIn = a.TryGetProperty("fixed_in", out var f) ? f.GetString() : null;
                string? message = a.TryGetProperty("message", out var m) ? m.GetString() : null;
                if (!IsSha(fixedIn) || string.IsNullOrWhiteSpace(message)) continue;
                using var ask = new HttpRequestMessage(HttpMethod.Get, $"{Api}/compare/{commit}...{fixedIn}?per_page=1");
                using var cmp = http.Send(ask, cancel);
                if (!cmp.IsSuccessStatusCode) continue;
                using var c = JsonDocument.Parse(cmp.Content.ReadAsStringAsync(cancel).GetAwaiter().GetResult());
                if (c.RootElement.GetProperty("ahead_by").GetInt32() > 0) found.Add(message!);   // this build does not have the fix yet
            }
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or IOException
                                    or KeyNotFoundException or InvalidOperationException) { }
        return found.ToArray();
    }

    static string Critical(Result r, Dictionary<string, string> info) =>
        string.Join("\n", r.Critical!.Select(m => $"!! CRITICAL: this MC# version has a serious problem: {m}")) +
        $"\n!! Update now: {(info.TryGetValue("update", out var how) && how.Length > 0 ? how : $"git pull, or download {Page}")}";

    static string Notice(Result r, Dictionary<string, string> info) =>
        (r.Release != null ? $"MC# {r.Release.TrimStart('v')} is out (this is {info.GetValueOrDefault("release", "").TrimStart('v')}).\n"
            : $"A newer MC# is on GitHub ({r.Commits} new commit{(r.Commits == 1 ? "" : "s")} on main).\n") +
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
        var r = Ask(commit, info.GetValueOrDefault("release"), TimeSpan.FromSeconds(8));
        Console.WriteLine(r.State switch
        {
            State.Newer => Notice(r, info) + (r.Critical is { Length: > 0 } ? "\n" + Critical(r, info) + "\n" + Critical(r, info) : ""),
            State.UpToDate when r.Release != null => $"MC# {r.Release.TrimStart('v')} is the latest release.",
            State.UpToDate => $"MC# is up to date with GitHub main (built from {commit[..7]}).",
            State.Unknown => $"This mcs was built from {commit[..7]}, which is not on GitHub (local changes?). Nothing to compare.",
            _ => "Update check skipped: GitHub could not be reached.",
        });
        return 0;
    }

    static Result? started;
    static Dictionary<string, string> startedInfo = new();

    /// Before a build: ask GitHub (every time, 2 seconds at most). A critical problem of this version is shown
    /// here and again by Finish, so it is seen at the top and at the bottom of the build output.
    /// Never in scripts, editors or CI, never an error. An install.info without auto=1 means "do not check".
    public static void Begin()
    {
        try
        {
            if (Console.IsOutputRedirected || Console.IsErrorRedirected) return;
            if (Environment.GetEnvironmentVariable("MCS_NO_UPDATE_CHECK") is { Length: > 0 }) return;
            if (Environment.GetEnvironmentVariable("CI") is { Length: > 0 }) return;
            var info = Info();
            string? commit;
            if (info.Count > 0)
            {
                if (!info.TryGetValue("auto", out var auto) || auto != "1") return;
                commit = info.TryGetValue("commit", out var c) && IsSha(c) ? c : null;
            }
            else commit = CheckoutCommit();
            if (commit == null) return;
            var r = Ask(commit, info.GetValueOrDefault("release"), TimeSpan.FromSeconds(2));
            if (r.State != State.Newer) return;
            started = r; startedInfo = info;
            if (r.Critical is { Length: > 0 }) Console.Error.WriteLine(Critical(r, info) + "\n");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// After the build (also a failed one): the update notice, and the critical warning once more.
    public static void Finish()
    {
        if (started is not { } r) return;
        Console.Error.WriteLine($"\n{Notice(r, startedInfo)}\n  (checked on every build; MCS_NO_UPDATE_CHECK=1 turns this off)");
        if (r.Critical is { Length: > 0 }) Console.Error.WriteLine("\n" + Critical(r, startedInfo));
    }
}
