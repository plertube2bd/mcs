using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace Mcs.Compiler;

public static class Program
{
    const string Usage = """
        MC# compiler (MC# {LANG})

          mcs build [mcs.json]                         Build according to the project file
          mcs <file.mcs ...> [options]                 Build the given files directly
          mcs run [mcs.json | file.mcs ...] [options]  Build, then run the pack in the simulator (no Minecraft)
          mcs test [mcs.json | file.mcs ...] [options] Run the [Test] methods (TestLib) in the simulator
          mcs watch [mcs.json | file.mcs ...] [options] Rebuild (and --deploy) whenever a source or resource pack file changes
          mcs lsp                                      Language server for editors (LSP on standard input / output)
          mcs update-check                             Is GitHub main newer than this compiler? (skipped without a network)

        options:
          --mc <version|min-max>   Target Minecraft version (default: 1.20.1-26.4.1; 'mcs run file.mcs': newest)
          --runtime <mode>         MC# runtime mod (mcs.jar, Minecraft 26.1+): optional (default: faster paths when
                                   the mod is installed; without it, a warning to the first player once),
                                   required (the pack only starts with the mod; enables Runtime.Sudo) or off
          --division <mode>        minecraft (default: / and % are one scoreboard operation, rounding
                           toward −∞) or csharp (toward zero, like C#)
                                   e.g. --mc 1.21.4, --mc 1.20.2-1.21.11
          -o, --out <dir>          Output datapack folder (default: out/<namespace>)
          -n, --namespace <ns>     Datapack namespace (default: name of the first file)
          -r, --resources <dir>    Extra files copied into the datapack as-is (e.g. data/<ns>/worldgen/...)
          --resourcepack <dir>     Resource pack source folder (assets/…, pack.png): built next to the datapack,
                                   with the [PostEffect] effects; post effects and shaders are checked
          --rp-out <dir>           Output resource pack folder (default: <datapack output>_rp)
          --rp-zip                 Also write <rp-out>.zip (for server resource packs)
          --deploy <instance>      Copy the packs into a Prism Launcher instance (name or folder) or a game folder:
                                   resource pack → resourcepacks/, datapack → saves/<world>/datapacks/
          --world <name>           World for --deploy (default: the most recently played one)
          -O0, --no-optimize       Keep the generated commands as they are (to find out whether the optimizer
                                   changed what a datapack does)
          --emit-csharp            Print the preprocessed C# source (for debugging)
          --check                  Only report errors; write nothing (used by editors)
          --stdin <file>           Read the text of <file> from standard input (unsaved editor buffers)
          --language <x.y>         MC# language version the project needs (error if newer than this compiler)
          --version                Print the MC# language and compiler version
          --versions               List supported versions and #if symbols
          --api-docs               Print the API reference (docs/api.md) generated from the built-in declarations

        mcs run options (simulator):
          --ticks <n>              Ticks to simulate after load (default: until nothing is scheduled;
                                   20 when there are [Tick] methods)
          --do "<tick> <action>"   Scripted player action, repeatable: "0 join Steve", "5 die Steve",
                                   "3 trigger Steve menu set 2", "4 click Steve" (see docs/compiling.md)
          --format <n>             Pack format to simulate (default: the newest layer)
          Comments "// @do <tick> <action>" and "// @ticks <n>" in the source do the same as --do and --ticks,
          which replace them.

        mcs test options:
          --filter <text>          Only tests whose name contains the text
          --only <name,name>       Only the tests with exactly these names
          --json                   One line of JSON per test instead of text (for editors)
          --format <n>             Only this pack format (default: every layer of a project; a file: the newest version)

        mcs.json:
          { "namespace": "hello", "sources": ["src/*.mcs"], "output": "out/hello", "minecraft": "1.20.1-26.4.1", "resources": "res",
            "division": "minecraft", "runtime": "optional", "language": "{LANG}",
            "tests": ["tests/*.mcs"],
            "resourcepack": "rp", "resourcepackOutput": "out/hello_rp", "resourcepackZip": false, "deploy": "My Instance", "world": "New World" }
        """;

    public static int Main(string[] argv)
    {
        // a big stack: deeply nested code ends in an error message or works, not in a .NET stack dump
        int exit = 0;
        var t = new Thread(() => exit = Start(argv), 64 * 1024 * 1024);
        t.Start();
        t.Join();
        return exit;
    }

    static int Start(string[] argv)
    {
        try
        {
            if (argv.Length > 0 && argv[0] == "lsp") return Lsp.Server.Run(Console.OpenStandardInput(), Console.OpenStandardOutput());
            if (argv.Length > 0 && argv[0] == "watch") return Watch(argv[1..]);
            if (argv.Length > 0 && argv[0] == "update-check") return UpdateCheck.Command();
            UpdateCheck.Begin();
            return Run(argv);
        }
        catch (Exception e) { Console.Error.WriteLine($"error: {Crash.Top(e)}"); return 1; }
        finally { UpdateCheck.Finish(); }
    }

    /// mcs watch: build, then rebuild whenever a source, mcs.json or resource pack file changes.
    static int Watch(string[] args)
    {
        string[] buildArgs = args.Any(a => a.EndsWith(".mcs", StringComparison.OrdinalIgnoreCase)) ? args : ["build", .. args];
        Console.WriteLine("mcs watch: building on every change (Ctrl+C to stop)");
        string last = "";
        while (true)
        {
            var watched = WatchedFiles(buildArgs);
            string stamp = string.Join("|", watched.Select(f => f + ":" + (File.Exists(f) ? File.GetLastWriteTimeUtc(f).Ticks : 0)));
            if (stamp != last)
            {
                last = stamp;
                Console.WriteLine($"\n[{DateTime.Now:HH:mm:ss}] building…");
                try { if (Run(buildArgs) == 0) Console.WriteLine("  in game: F3+T reloads the resource pack, /reload the datapack"); }
                catch (Exception e) { Console.Error.WriteLine($"error: {Crash.Top(e)}"); }
            }
            Thread.Sleep(500);
        }
    }

    static List<string> WatchedFiles(string[] buildArgs)
    {
        var files = new List<string>();
        void Dir(string? d) { if (d != null && Directory.Exists(d)) files.AddRange(Directory.GetFiles(d, "*", SearchOption.AllDirectories).Order()); }
        try
        {
            if (buildArgs[0] == "build")
            {
                string pf = buildArgs.Length > 1 && !buildArgs[1].StartsWith('-') ? buildArgs[1] : "mcs.json";
                files.Add(pf);
                var proj = Project.Load(pf);
                files.AddRange(proj.Files);
                files.AddRange(proj.TestFiles);
                Dir(proj.Resources);
                Dir(proj.ResourcePack);
            }
            else files.AddRange(buildArgs.Where(a => a.EndsWith(".mcs", StringComparison.OrdinalIgnoreCase)));
            for (int i = 0; i + 1 < buildArgs.Length; i++)
                if (buildArgs[i] is "--resourcepack" or "-r" or "--resources") Dir(buildArgs[i + 1]);
        }
        catch (Exception e) when (e is CompileException or IOException or UnauthorizedAccessException) { }
        return files;
    }

    static int Run(string[] argv)
    {
        var files = new List<string>();
        string? outDir = null, ns = null, mc = null, res = null, desc = null, division = null, runtime = null, language = null;
        string? rpDir = null, rpOut = null, deploy = null, world = null;
        bool optimize = true, emitCs = false, check = false, rpZip = false;
        string? stdinFile = null;
        bool simulate = false, testing = false;
        string? filter = null;
        var simArgs = new List<string>();

        bool runSingleFiles = false;
        if (argv.Length > 0 && argv[0] is "run" or "test")
        {
            testing = argv[0] == "test";
            simulate = !testing;
            argv = argv[1..];
            if (!argv.Any(a => a.EndsWith(".mcs", StringComparison.OrdinalIgnoreCase))) argv = ["build", .. argv];   // a project
            else runSingleFiles = true;
        }

        if (argv.Length > 0 && argv[0] == "build")
        {
            bool explicitFile = argv.Length > 1 && !argv[1].StartsWith('-');
            var proj = Project.Load(explicitFile ? argv[1] : "mcs.json");
            foreach (var w in proj.Warnings) Console.Error.WriteLine(w);
            files.AddRange(proj.Files);
            if (testing || argv.Contains("--check")) files.AddRange(proj.TestFiles.Except(proj.Files));
            ns = proj.Namespace; outDir = proj.Output; mc = proj.Minecraft; res = proj.Resources; desc = proj.Description; division = proj.Division; runtime = proj.Runtime; language = proj.Language;
            rpDir = proj.ResourcePack; rpOut = proj.ResourcePackOutput; rpZip = proj.ResourcePackZip; deploy = proj.Deploy; world = proj.World;
            argv = argv.Skip(explicitFile ? 2 : 1).ToArray(); // CLI options override the project file
        }

        for (int i = 0; i < argv.Length; i++)
        {
            string Next() => i + 1 < argv.Length ? argv[++i] : throw new CompileException($"{argv[i]} needs a value.");
            switch (argv[i])
            {
                case "-o" or "--out": outDir = Next(); break;
                case "-n" or "--namespace": ns = Next(); break;
                case "--mc": mc = Next(); break;
                case "--division": division = Next(); break;
                case "--runtime": runtime = Next(); break;
                case "--language": language = Next(); break;
                case "--resourcepack": rpDir = Next(); break;
                case "--rp-out": rpOut = Next(); break;
                case "--rp-zip": rpZip = true; break;
                case "--deploy": deploy = Next(); break;
                case "--world": world = Next(); break;
                case "--version": Console.WriteLine($"MC# {Language.Version} (mcs {typeof(Program).Assembly.GetName().Version?.ToString(3)})"); return 0;
                case "-r" or "--resources": res = Next(); break;
                case "--emit-csharp": emitCs = true; break;
                case "-O0" or "--no-optimize": optimize = false; break;
                case "-O" or "-O1": optimize = true; break;
                case "--check": check = true; break;
                case "--stdin": stdinFile = Next(); break;
                case "--versions": PrintVersions(); return 0;
                case "--api-docs": Console.Write(ApiDocs.Generate()); return 0;
                case "--filter" when testing: filter = Next(); break;
                case "--only" when testing: simArgs.Add("--only"); simArgs.Add(Next()); break;
                case "--json" when testing: simArgs.Add("--json"); break;
                case "--ticks" or "--do" or "--format" when simulate || testing && argv[i] == "--format": {
                    string opt = argv[i], value = Next();
                    if (opt == "--do" ? !Regex.IsMatch(value, @"^\s*\d+\s+\S") : !int.TryParse(value, out _))
                        throw new CompileException(opt == "--do" ? $"--do \"{value}\": write a tick and an action, e.g. --do \"0 join Steve\"." : $"{opt} needs a whole number, not '{value}'.");
                    simArgs.Add(opt); simArgs.Add(value);
                    break;
                }
                case "-h" or "--help": Console.WriteLine(Usage.Replace("{LANG}", Language.Version)); return 0;
                default:
                    if (argv[i].StartsWith('-')) throw new CompileException($"Unknown option: {argv[i]}");
                    // a pattern the shell did not expand (Windows)
                    if (argv[i].Contains('*') && !File.Exists(argv[i]))
                    {
                        string dir = Path.GetDirectoryName(argv[i]) is { Length: > 0 } pd ? pd : ".";
                        var hits = Directory.Exists(dir) && !dir.Contains('*') ? Directory.GetFiles(dir, Path.GetFileName(argv[i])).Order().ToList() : new();
                        if (hits.Count == 0) throw new CompileException($"No files match {argv[i]}.");
                        files.AddRange(hits.Select(h => dir == "." ? Path.GetFileName(h) : h));
                        break;
                    }
                    files.Add(argv[i]); break;
            }
        }
        if (files.Count == 0) { Console.Error.WriteLine(Usage.Replace("{LANG}", Language.Version)); return 1; }
        if (language != null) Language.Require(language);
        var texts = new Dictionary<string, string>();
        foreach (var f in files.Where(f => stdinFile == null || Path.GetFullPath(f) != Path.GetFullPath(stdinFile))) texts[f] = Friendly.ReadSource(f);
        if (res != null && !Directory.Exists(res)) throw new CompileException($"Resources folder not found: {res}");

        ns ??= Regex.Replace(Path.GetFileNameWithoutExtension(files[0]).ToLowerInvariant(), "[^a-z0-9_.-]", "_");
        if (!Regex.IsMatch(ns, "^[a-z0-9_.-]+$")) throw new CompileException($"Invalid namespace '{ns}' (only a-z0-9_.- allowed)");
        // the pack with the tests in it is only for the simulator: never into the project's output folder
        string? temp = null;
        if (testing) { outDir = temp = Path.Combine(Path.GetTempPath(), $"mcs-test-{Guid.NewGuid():N}"); deploy = null; }
        outDir ??= Path.Combine("out", ns);
        // "mcs run file.mcs" tests one pack in the simulator, so it targets the newest release (function macros,
        // runtime values) unless --mc says otherwise; a build or a project keeps the wide default range
        mc ??= runSingleFiles ? Versions.Releases[^1].Id : null;
        var (min, max) = Versions.ParseRange(mc ?? Versions.DefaultRange);

        string? stdinText = stdinFile != null ? Console.In.ReadToEnd() : null;
        bool IsStdin(string f) => stdinFile != null && Path.GetFullPath(f) == Path.GetFullPath(stdinFile);
        if (stdinFile != null && !files.Any(IsStdin)) files.Add(stdinFile);   // a new file not in the project yet
        var opts = Options(division, runtime, language, optimize, testing || check);
        if (opts.Runtime == RuntimeMode.Required && min.Format < TargetProfile.RuntimeFormat)
            throw new CompileException($"\"runtime\": \"required\" needs Minecraft 26.1 or newer (the MC# runtime mod exists for 26.1+), but the target range starts at {min}. Use --mc 26.1-{max}.");
        var result = Compiler.Compile(files.Select(f => (f, IsStdin(f) ? stdinText! : texts[f])).ToList(), ns, min, max, opts);
        if (emitCs) foreach (var (f, cs) in result.Preprocessed) Console.WriteLine($"// ==== {f}\n{cs}");
        foreach (var d in result.Diagnostics) Console.Error.WriteLine(d);
        if (result.Layers == null) { Console.Error.WriteLine($"Build failed: {result.Diagnostics.Count(d => !d.Warning)} error(s)"); return 1; }
        // the resource pack: checked (and written) before the datapack, so a shader error fails the build
        if (testing) rpOut = outDir + "_rp";
        rpOut ??= outDir.TrimEnd('/', '\\') + "_rp";
        if (!check && !testing) { Friendly.CheckOutput(outDir); Friendly.CheckOutput(rpOut); }
        var rp = ResourcePack.Build(rpDir, rpOut, rpZip && !check && !testing, ns, desc ?? $"MC# resources: {ns} ({min}-{max})", min, max, result.Layers, write: !check && !testing);
        foreach (var d in rp.Diagnostics) Console.Error.WriteLine(d);
        if (rp.Diagnostics.Any(d => !d.Warning)) { Console.Error.WriteLine($"Build failed: {rp.Diagnostics.Count(d => !d.Warning)} error(s)"); return 1; }
        if (check) { Console.WriteLine("Check succeeded"); return 0; }
        if (testing)
            try
            {
                DatapackWriter.Write(outDir, ns, "tests", result.Layers);
                simArgs.AddRange(["--test", $"{ns}/mcs/tests.json", "--names", string.Join(",", result.Layers.Select(l => $"{l.Min.Format}={l.Name}"))]);
                if (filter != null) simArgs.AddRange(["--filter", filter]);
                return Simulate(outDir, simArgs, quiet: true);
            }
            finally { if (Directory.Exists(temp)) Directory.Delete(temp, true); }

        DatapackWriter.Write(outDir, ns, desc ?? $"MC# datapack: {ns} ({min}-{max})", result.Layers);
        if (res != null)
        {
            foreach (var f in Directory.GetFiles(res, "*", SearchOption.AllDirectories))
            {
                string dst = Path.Combine(outDir, Path.GetRelativePath(res, f));
                Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                File.Copy(f, dst, true);
            }
        }
        Console.WriteLine($"Build succeeded: {outDir} (Minecraft {min} – {max})");
        foreach (var l in result.Layers)
            Console.WriteLine($"  {(l == result.Layers[0] ? "base" : DatapackWriter.OverlayDir(l)),-14} {l.Name,-18} {l.Pack.Functions.Count} functions");
        if (rp.Written) Console.WriteLine($"Resource pack: {rpOut}{(rpZip ? $" (+ {rpOut.TrimEnd('/', '\\')}.zip)" : "")}, {rp.Effects} post effect(s)");
        if (deploy != null) Deployer.Deploy(deploy, world, ns, outDir, rp.Written ? rpOut : null);
        if (simulate) AddScript(simArgs, files.Select(f => IsStdin(f) ? stdinText! : texts[f]));
        int exit = simulate ? Simulate(outDir, simArgs) : 0;
        return exit;
    }

    internal static CompileOptions Options(string? division, string? runtime, string? language, bool optimize = true, bool testing = false)
    {
        // a project written for MC# 1.x / 2.x keeps C# division unless it says otherwise
        division ??= language != null && int.TryParse(language.Trim().Split('.')[0], out int major) && major < 3 ? "csharp" : "minecraft";
        return new CompileOptions(MinecraftDivision: division.ToLowerInvariant() switch
        {
            "csharp" or "c#" => false,
            "minecraft" or "floor" => true,
            _ => throw new CompileException($"Unknown division mode '{division}' (csharp or minecraft)."),
        }, Optimize: optimize, Testing: testing, Runtime: (runtime ?? "optional").ToLowerInvariant() switch
        {
            "optional" => RuntimeMode.Optional,
            "required" => RuntimeMode.Required,
            "off" or "none" => RuntimeMode.Off,
            _ => throw new CompileException($"Unknown runtime mode '{runtime}' (optional, required or off)."),
        });
    }

    /// The script in the sources, "// @do 1 join Steve" and "// @ticks 8": used unless the command line has --do / --ticks.
    static void AddScript(List<string> simArgs, IEnumerable<string> sources)
    {
        bool actions = !simArgs.Contains("--do"), ticks = !simArgs.Contains("--ticks");
        foreach (Match m in sources.SelectMany(s => Regex.Matches(s, @"^[ \t]*//[ \t]*@(do|ticks)[ \t]+(.*?)[ \t\r]*$", RegexOptions.Multiline)))
        {
            string name = m.Groups[1].Value, value = m.Groups[2].Value;
            if (name == "do" ? !Regex.IsMatch(value, @"^\d+\s+\S") : !int.TryParse(value, out _))
                throw new CompileException($"// @{name} {value}: " + (name == "do" ? "write a tick and an action, e.g. // @do 0 join Steve." : "write a whole number of ticks."));
            if (name == "do" ? actions : ticks) { simArgs.Add("--" + name); simArgs.Add(value); }
        }
    }

    /// <summary>Runs the built pack in tools/mcsim.py (shipped next to the compiler).</summary>
    static int Simulate(string pack, List<string> simArgs, bool quiet = false)
    {
        string sim = new[] { Path.Combine(AppContext.BaseDirectory, "tools", "mcsim.py"),
                             Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "tools", "mcsim.py") }
            .Select(Path.GetFullPath).FirstOrDefault(File.Exists)
            ?? throw new CompileException("The simulator (tools/mcsim.py) was not found next to the compiler. Run the installer (install.sh, install.zsh or install.cmd) again.");
        if (!quiet) Console.WriteLine($"Simulating {pack} (scores, storage, functions, schedule, entity positions and rotation; blocks are not simulated)");
        var python = FindPython() ?? throw new CompileException("mcs run needs Python 3 for the simulator (python3, python or py).");
        var psi = new System.Diagnostics.ProcessStartInfo(python[0]) { UseShellExecute = false };
        foreach (var a in python[1..]) psi.ArgumentList.Add(a);
        psi.ArgumentList.Add(sim);
        psi.ArgumentList.Add(pack);
        foreach (var a in simArgs) psi.ArgumentList.Add(a);
        Console.Out.Flush();
        using var p = System.Diagnostics.Process.Start(psi)!;
        p.WaitForExit();
        return p.ExitCode;
    }

    /// The command that runs Python 3. On Windows it is usually "py -3" or "python", and "python3" may be the
    /// Microsoft Store placeholder, so each candidate has to actually run.
    static string[]? FindPython()
    {
        // the VS Code extension brings a Python in the folder next to the compiler's
        // and a release (tools/package.py) in a folder inside it
        foreach (var folder in new[] { "python", "../python" })
        {
            string bundled = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, folder, OperatingSystem.IsWindows() ? "python.exe" : "bin/python3"));
            if (File.Exists(bundled)) return [bundled];
        }
        string[][] candidates = OperatingSystem.IsWindows()
            ? [["py", "-3"], ["python"], ["python3"]]
            : [["python3"], ["python"]];
        foreach (var c in candidates)
        {
            var psi = new System.Diagnostics.ProcessStartInfo(c[0]) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
            foreach (var a in c[1..]) psi.ArgumentList.Add(a);
            psi.ArgumentList.Add("-c");
            psi.ArgumentList.Add("import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)");
            try
            {
                using var p = System.Diagnostics.Process.Start(psi)!;
                p.WaitForExit();
                if (p.ExitCode == 0) return c;
            }
            catch (System.ComponentModel.Win32Exception) { }
        }
        return null;
    }

    static void PrintVersions()
    {
        Console.WriteLine($"MC# {Language.Version}: #if {string.Join(", ", Language.Symbols)}\n");
        Console.WriteLine("version     data format   #if symbol (defined for this version and above)");
        foreach (var g in Versions.Groups)
            foreach (var r in Versions.Releases.Where(r => r.Format == g.Format))
                Console.WriteLine($"{r.Id,-11} {r.Format + "." + r.FormatMinor,-13} {(r == g.First ? g.First.Symbol : "")}");
    }
}

/// <summary>mcs.json — the simplest possible project file.</summary>
public sealed class Project
{
    public string? Namespace { get; set; }
    public List<string> Sources { get; set; } = new();
    public List<string> Tests { get; set; } = new();   // sources only mcs test (and --check) compiles
    public string? Output { get; set; }
    public string? Minecraft { get; set; }
    public string? Resources { get; set; }
    public string? Description { get; set; }
    public string? Division { get; set; }
    public string? Runtime { get; set; }
    public string? Language { get; set; }
    public string? ResourcePack { get; set; }
    public string? ResourcePackOutput { get; set; }
    public bool ResourcePackZip { get; set; }
    public string? Deploy { get; set; }
    public string? World { get; set; }
    public List<string> Files { get; private set; } = new();
    public List<string> TestFiles { get; private set; } = new();
    public List<string> Warnings { get; private set; } = new();

    public static Project Load(string file)
    {
        if (Directory.Exists(file)) file = Path.Combine(file, "mcs.json");
        if (file.EndsWith(".mcs", StringComparison.OrdinalIgnoreCase)) throw new CompileException($"'build' takes a project file (mcs.json). For a single file: mcs {file}");
        if (!File.Exists(file)) throw new CompileException($"Project file not found: {file}");
        string text = File.ReadAllText(file);
        Project p;
        try
        {
            p = JsonSerializer.Deserialize<Project>(text,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true, ReadCommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true })!;
        }
        catch (JsonException e)
        {
            string at = $"{file}({(e.LineNumber ?? 0) + 1},{(e.BytePositionInLine ?? 0) + 1})";
            string key = Regex.Match(e.Path ?? "", @"^\$\.(\w+)").Groups[1].Value;
            if (!e.Message.Contains("could not be converted")) throw new CompileException($"{at}: {Friendly.Json(e)}");
            throw new CompileException(key.Length == 0 ? $"{at}: a project file is an object: {{ \"namespace\": \"hello\", … }}"
                : $"{at}: \"{key}\" must be {key.ToLowerInvariant() switch { "sources" => "a list of texts, e.g. [\"src/*.mcs\"]", "tests" => "a list of texts, e.g. [\"tests/*.mcs\"]", "resourcepackzip" => "true or false", _ => "a text in quotes" }}.");
        }
        if (p == null) throw new CompileException($"{file}: a project file is an object: {{ \"namespace\": \"hello\", … }}");
        p.Sources = (p.Sources ?? new()).Where(s => !string.IsNullOrWhiteSpace(s)).ToList();
        p.Tests = (p.Tests ?? new()).Where(s => !string.IsNullOrWhiteSpace(s)).ToList();
        p.Files = new();
        p.TestFiles = new();
        p.Warnings = new();
        var known = typeof(Project).GetProperties().Select(x => x.Name).Where(n => n is not (nameof(Files) or nameof(TestFiles) or nameof(Warnings))).ToList();
        using (var doc = JsonDocument.Parse(text, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }))
            foreach (var k in doc.RootElement.EnumerateObject().Select(x => x.Name))
                if (!k.StartsWith('$') && !known.Contains(k, StringComparer.OrdinalIgnoreCase))
                    p.Warnings.Add($"{file}(1,1): warning MCS: Unknown setting \"{k}\"" + (Friendly.Closest(k, known) is { } c ? $". Did you mean \"{char.ToLowerInvariant(c[0]) + c[1..]}\"?" : "."));

        string baseDir = Path.GetDirectoryName(Path.GetFullPath(file))!;
        string Rel(string path) => Path.GetRelativePath(Directory.GetCurrentDirectory(), Path.Combine(baseDir, path));
        if (p.Output != null) p.Output = Rel(p.Output);
        if (p.Resources != null) p.Resources = Rel(p.Resources);
        if (p.ResourcePack != null) p.ResourcePack = Rel(p.ResourcePack);
        if (p.ResourcePackOutput != null) p.ResourcePackOutput = Rel(p.ResourcePackOutput);
        List<string> Find(IEnumerable<string> patterns)
        {
          var found = new List<string>();
          foreach (var src in patterns)
          {
            string full = Path.Combine(baseDir, src);
            if (Directory.Exists(full)) found.AddRange(Directory.GetFiles(full, "*.mcs", SearchOption.AllDirectories).Order());
            else if (src.Contains('*'))
            {
                string dir = Path.GetDirectoryName(full)!;
                if (Directory.Exists(dir)) found.AddRange(Directory.GetFiles(dir, Path.GetFileName(full)).Order());
            }
            else if (File.Exists(full)) found.Add(full);
            else throw new CompileException($"{file}: {Friendly.NotFound(Path.GetRelativePath(Directory.GetCurrentDirectory(), full))}");
          }
          return found.Select(f => Path.GetRelativePath(Directory.GetCurrentDirectory(), f)).Distinct().ToList();
        }
        p.TestFiles = Find(p.Tests);
        p.Files = Find(p.Sources.DefaultIfEmpty("*.mcs")).Except(p.TestFiles).ToList();   // a folder in both: the tests stay out of the pack
        if (p.Files.Count == 0) throw new CompileException($"{file}: no .mcs sources found.");
        return p;
    }
}

public sealed record CompileResult(List<(string file, string csharp)> Preprocessed, List<Diag> Diagnostics, List<Layer>? Layers);

public static class Compiler
{
    internal static readonly CSharpCompilationOptions Options = new(OutputKind.DynamicallyLinkedLibrary, nullableContextOptions: NullableContextOptions.Disable);

    internal static List<MetadataReference> References() => ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator)
        .Where(p => Path.GetFileName(p) is "System.Runtime.dll" or "System.Private.CoreLib.dll" or "netstandard.dll" or "System.Collections.dll" or "System.Linq.dll")
        .Select(p => (MetadataReference)MetadataReference.CreateFromFile(p)).ToList();

    /// The declarations of the libraries.
    internal static SyntaxTree[] BuiltIn()
    {
        var opts = CSharpParseOptions.Default.WithLanguageVersion(LanguageVersion.Latest);
        return new[] { (Prelude.Source, "<prelude>"), (PreludeGen.Source, "<prelude-generated>"), (Prelude.GlobalUsings, "<usings>"), (CoordLib.Source, CoordLib.FileName) }
            .AsParallel().AsOrdered().Select(s => CSharpSyntaxTree.ParseText(s.Item1, opts, s.Item2)).ToArray();
    }

    public static CompileResult Compile(List<(string path, string source)> sources, string ns, McVersion min, McVersion max, CompileOptions? opts = null)
    {
        var warnings = new List<Diag>();
        var pre = sources.Select((s, file) => (s.path, Preprocessor.Process(s.source, file))).ToList();
        var refs = References();
        var preludeTrees = BuiltIn();       // the same for every version group, so parse them once

        // Build once per version group (branching at build time)
        var groups = Versions.GroupsIn(min, max);
        var built = new List<(TargetProfile, CompiledPack)>();
        var diags = new List<(Diag d, TargetProfile g)>();
        foreach (var g in groups)
        {
            var parseOpts = CSharpParseOptions.Default.WithLanguageVersion(LanguageVersion.Latest).WithPreprocessorSymbols(g.Symbols);
            var userTrees = MountRewriter.Apply(pre.Select(p => CSharpSyntaxTree.ParseText(p.Item2, parseOpts, p.path)).ToList());
            if (g == groups[0]) warnings.AddRange(Deprecations(userTrees));
            var trees = new List<SyntaxTree>(userTrees);
            trees.AddRange(preludeTrees);
            var comp = CSharpCompilation.Create("mcs_user", trees, refs, Options);

            (comp, userTrees) = ConstDivision.Apply(comp, userTrees, opts ?? new CompileOptions());

            (comp, userTrees) = NamedArguments.Apply(comp, userTrees);

            // C# itself cannot survive extreme nesting (a stack overflow ends the process)
            if (g == groups[0] && userTrees.Select(TooDeep).FirstOrDefault(d => d != null) is { } deep) return new(pre, [deep], null);

            // Only check user code (binding every generated block class would be slow)
            var errs = userTrees.SelectMany(t => comp.GetSemanticModel(t).GetDiagnostics()).Where(d => d.Severity == DiagnosticSeverity.Error).Select(d =>
            {
                var span = d.Location.GetMappedLineSpan();
                return new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1, $"{d.Id}: {Explain(d, comp)}");
            }).ToList();
            if (errs.Count == 0) errs = Formats(userTrees);
            if (errs.Count == 0)
            {
                var gen = new Codegen(comp, userTrees, ns, g, opts);
                var pack = gen.TryRun();
                errs = gen.Diags;
                foreach (var w in gen.Warnings) if (!warnings.Contains(w)) warnings.Add(w);
                if (pack != null) built.Add((g, pack));
            }
            diags.AddRange(errs.Select(e => (e, g)));
        }

        if (diags.Count > 0)
        {
            // Merge identical errors across versions; say which versions an error applies to if not all
            var merged = diags.GroupBy(x => x.d).Select(gr =>
            {
                var gs = gr.Select(x => x.g).ToList();
                if (gs.Count == groups.Count) return gr.Key;
                string where = string.Join(", ", gs.Select(x => x.Name));
                return gr.Key with { Message = gr.Key.Message.StartsWith('[') ? gr.Key.Message : $"[{where}] {gr.Key.Message}" };
            }).OrderBy(d => d.File).ThenBy(d => d.Line).ToList();
            return new(pre, warnings.Concat(merged).ToList(), null);
        }
        return new(pre, warnings, DatapackWriter.Merge(built));
    }

    /// $"{n:D3}" and $"{n,5}": the game has no such formatting, and without an error the value would be printed as it is.
    static List<Diag> Formats(List<SyntaxTree> trees) => trees.SelectMany(t => t.GetRoot().DescendantNodes().OfType<Microsoft.CodeAnalysis.CSharp.Syntax.InterpolationSyntax>())
        .Select(i => (SyntaxNode?)i.FormatClause ?? i.AlignmentClause).OfType<SyntaxNode>().Select(c =>
        {
            var span = c.GetLocation().GetMappedLineSpan();
            return new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1,
                $"Formats and widths in {{…}} are not supported: '{c}'. A value is always printed in its own format.");
        }).ToList();

    static Diag? TooDeep(SyntaxTree tree)
    {
        int depth = 0;
        foreach (var t in tree.GetRoot().DescendantTokens())
        {
            if (t.Kind() is SyntaxKind.OpenParenToken or SyntaxKind.OpenBraceToken or SyntaxKind.OpenBracketToken && ++depth > 300)
            {
                var span = t.GetLocation().GetMappedLineSpan();
                return new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1, "The code is nested too deeply (more than 300 brackets inside each other).");
            }
            if (t.Kind() is SyntaxKind.CloseParenToken or SyntaxKind.CloseBraceToken or SyntaxKind.CloseBracketToken) depth--;
        }
        return null;
    }

    /// The message of a C# error, with the "use …;" line that is missing instead of the hint about .NET assemblies.
    static string Explain(Diagnostic d, CSharpCompilation comp)
    {
        string msg = d.GetMessage(System.Globalization.CultureInfo.InvariantCulture);
        if (d.Id is not ("CS0246" or "CS0103" or "CS0234")) return msg;
        msg = msg.Replace(" (are you missing a using directive or an assembly reference?)", "").Replace(" (are you missing an assembly reference?)", "");
        if (Regex.Match(msg, "'([A-Za-z_][A-Za-z0-9_]*)").Groups[1].Value is not { Length: > 0 } name) return msg;
        var libs = comp.GetSymbolsWithName(name, SymbolFilter.Type).Select(s => s.ContainingNamespace?.Name ?? "").Where(n => n.EndsWith("Lib")).Distinct().Order().ToList();
        return libs.Count > 0 ? $"{msg.TrimEnd('.')}. Add '{string.Join("' or '", libs.Select(l => $"use {l};"))}' at the top of the file." : msg;
    }

    /// float / double still work, but the MC# names are Milli (×1000 fixed point) and Q16 (Q15.16 fixed point).
    static IEnumerable<Diag> Deprecations(List<SyntaxTree> trees)
    {
        foreach (var t in trees)
            foreach (var p in t.GetRoot().DescendantNodes().OfType<Microsoft.CodeAnalysis.CSharp.Syntax.PredefinedTypeSyntax>())
            {
                string? repl = p.Keyword.Kind() switch { SyntaxKind.FloatKeyword => "Milli", SyntaxKind.DoubleKeyword => "Q16", _ => null };
                if (repl == null) continue;
                var span = p.GetLocation().GetMappedLineSpan();
                yield return new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1,
                    $"'{p.Keyword.Text}' is deprecated: use {repl}. '{p.Keyword.Text}' still works for now, but may be removed in any future version.", true);
            }
    }
}
