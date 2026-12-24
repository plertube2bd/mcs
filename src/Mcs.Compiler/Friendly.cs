using System.Text.Json;
using System.Text.RegularExpressions;

namespace Mcs.Compiler;

/// An exception nobody expected, as one line. MCS_DEBUG=1 prints the .NET details as well.
public static class Crash
{
    public static string Message(Exception e)
    {
        if (Environment.GetEnvironmentVariable("MCS_DEBUG") is { Length: > 0 } and not "0") Console.Error.WriteLine(e);
        return $"The compiler failed here. This is a bug in MC#, please report it with this code: https://github.com/plertube2bd/mcs/issues ({e.GetType().Name}; MCS_DEBUG=1 shows the details)";
    }

    /// The message for an exception that reaches Main.
    public static string Top(Exception e) => e switch
    {
        CompileException => e.Message,
        IOException or UnauthorizedAccessException => e.Message,       // these name the file
        _ => Message(e),
    };
}

/// Error texts for wrong names and files.
public static class Friendly
{
    /// The closest of the names, if it is close enough to be a typo.
    public static string? Closest(string name, IEnumerable<string> names)
    {
        var best = names.Distinct().Where(n => n.Length > 0 && n != name)
            .Select(n => (n, d: Distance(name.ToLowerInvariant(), n.ToLowerInvariant()))).OrderBy(x => x.d).ThenBy(x => x.n, StringComparer.Ordinal).FirstOrDefault();
        return best.n != null && best.d <= Math.Max(1, (name.Length + 1) / 3) ? best.n : null;
    }

    static int Distance(string a, string b)
    {
        var row = Enumerable.Range(0, b.Length + 1).ToArray();
        for (int i = 1; i <= a.Length; i++)
        {
            int diag = row[0];
            row[0] = i;
            for (int j = 1; j <= b.Length; j++)
            {
                int up = row[j];
                row[j] = Math.Min(Math.Min(up, row[j - 1]) + 1, diag + (a[i - 1] == b[j - 1] ? 0 : 1));
                diag = up;
            }
        }
        return row[b.Length];
    }

    /// The text of a source file.
    public static string ReadSource(string file)
    {
        if (Directory.Exists(file)) throw new CompileException($"{file} is a folder. Name the .mcs files, or use a project (mcs.json).");
        if (!File.Exists(file)) throw new CompileException(NotFound(file));
        try { return File.ReadAllText(file); }
        catch (UnauthorizedAccessException) { throw new CompileException($"{file} cannot be read: no permission."); }
        catch (IOException e) { throw new CompileException($"{file} cannot be read: {e.Message}"); }
    }

    static readonly string[] Commands = ["build", "run", "watch", "update-check"];

    public static string NotFound(string file)
    {
        if (file.Trim().Length == 0) return "A file name is empty.";
        string msg = $"File not found: {file}";
        string dir = Path.GetDirectoryName(file) is { Length: > 0 } d ? d : ".", name = Path.GetFileName(file);
        if (!Directory.Exists(dir)) return $"{msg} (there is no folder {dir})";
        List<string> near;
        try { near = Directory.GetFiles(dir, "*.mcs").Select(f => Path.GetFileName(f)!).ToList(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { near = new(); }
        if (!name.EndsWith(".mcs", StringComparison.OrdinalIgnoreCase))
        {
            if (near.Contains(name + ".mcs")) return $"{msg}. Did you mean {Path.Combine(dir == "." ? "" : dir, name + ".mcs")}?";
            if (dir == "." && !name.Contains('.') && Closest(name, Commands) is { } c) return $"There is no command or file '{name}'. Did you mean 'mcs {c}'?";
        }
        return Closest(Path.GetFileNameWithoutExtension(name), near.Select(f => Path.GetFileNameWithoutExtension(f)!)) is { } n ? $"{msg}. Did you mean {Path.Combine(dir == "." ? "" : dir, n + ".mcs")}?" : msg;
    }

    /// An output folder must not be a file.
    public static void CheckOutput(string dir)
    {
        if (File.Exists(dir)) throw new CompileException($"The output {dir} is a file, not a folder.");
    }

    /// The message of a JsonException without the .NET position text
    public static string Json(JsonException e) => Regex.Replace(e.Message, @"\s*(Path: .*?\|\s*)?LineNumber:.*$", "", RegexOptions.Singleline).Trim();
}
