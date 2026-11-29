namespace Mcs.Compiler;

/// <summary>
/// --deploy: copies the built packs into a game folder — a Prism Launcher instance (by its name or folder) or any
/// folder with saves/. The resource pack goes to resourcepacks/ (and is enabled in options.txt), the datapack to
/// saves/&lt;world&gt;/datapacks/. In game: F3+T reloads resource packs, /reload reloads datapacks.
/// </summary>
public static class Deployer
{
    public static void Deploy(string target, string? world, string ns, string datapack, string? resourcepack)
    {
        string game = FindGameDir(target);
        var done = new List<string>();

        if (resourcepack != null)
        {
            string name = Path.GetFileName(resourcepack.TrimEnd('/', '\\'));
            string dst = Path.Combine(game, "resourcepacks", name);
            CopyPack(resourcepack, dst);
            done.Add($"resource pack → {dst}" + (EnablePack(game, name) ? " (enabled in options.txt)" : ""));
        }

        string saves = Path.Combine(game, "saves");
        var worlds = Directory.Exists(saves) ? Directory.GetDirectories(saves).Where(d => File.Exists(Path.Combine(d, "level.dat"))).ToList() : new();
        string? w = world != null
            ? worlds.FirstOrDefault(d => Path.GetFileName(d) == world) ?? throw new CompileException($"No world '{world}' in {saves}. Worlds: {string.Join(", ", worlds.Select(Path.GetFileName))}")
            : worlds.OrderByDescending(d => File.GetLastWriteTimeUtc(Path.Combine(d, "level.dat"))).FirstOrDefault();
        if (w != null)
        {
            string dst = Path.Combine(w, "datapacks", ns);
            CopyPack(datapack, dst);
            done.Add($"datapack → {dst}" + (world == null ? " (the most recently played world; --world to choose)" : ""));
        }
        else done.Add($"datapack: no world in {saves} yet (create one, then deploy again)");

        Console.WriteLine($"Deployed to {game}:");
        foreach (var d in done) Console.WriteLine("  " + d);
    }

    static string FindGameDir(string target)
    {
        // a folder: an instance folder (minecraft/ or .minecraft/ inside) or the game folder itself
        if (Directory.Exists(target))
        {
            foreach (var sub in new[] { "minecraft", ".minecraft" })
                if (Directory.Exists(Path.Combine(target, sub))) return Path.Combine(target, sub);
            return target;
        }
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var roots = new[]
        {
            Path.Combine(home, ".local/share/PrismLauncher/instances"),
            Path.Combine(home, ".var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances"),
            Path.Combine(appData, "PrismLauncher/instances"),
            Path.Combine(home, "Library/Application Support/PrismLauncher/instances"),
        }.Where(Directory.Exists).ToList();
        var found = new List<string>();
        foreach (var root in roots)
            foreach (var inst in Directory.GetDirectories(root))
            {
                string cfg = Path.Combine(inst, "instance.cfg");
                string? name = File.Exists(cfg) ? File.ReadLines(cfg).FirstOrDefault(l => l.StartsWith("name="))?[5..] : null;
                if (Path.GetFileName(inst) == target || name == target)
                {
                    foreach (var sub in new[] { "minecraft", ".minecraft" })
                        if (Directory.Exists(Path.Combine(inst, sub))) return Path.Combine(inst, sub);
                    return Path.Combine(inst, "minecraft");
                }
                if (name != null) found.Add(name);
            }
        throw new CompileException(roots.Count == 0
            ? $"--deploy {target}: not a folder, and no Prism Launcher instances folder was found."
            : $"--deploy {target}: no Prism Launcher instance with that name. Instances: {string.Join(", ", found.Order())}");
    }

    /// Replaces dst with a copy of src (only if dst is missing or is a pack).
    static void CopyPack(string src, string dst)
    {
        if (Directory.Exists(dst))
        {
            if (!File.Exists(Path.Combine(dst, "pack.mcmeta")))
                throw new CompileException($"{dst} exists and is not a pack; not replacing it.");
            Directory.Delete(dst, true);
        }
        foreach (var f in Directory.GetFiles(src, "*", SearchOption.AllDirectories))
        {
            string to = Path.Combine(dst, Path.GetRelativePath(src, f));
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            File.Copy(f, to, true);
        }
    }

    /// Adds "file/<name>" to resourcePacks in options.txt. Returns true if it was added.
    /// (A running game keeps its own list: enable the pack in Options → Resource Packs there.)
    static bool EnablePack(string game, string name)
    {
        string opt = Path.Combine(game, "options.txt");
        if (!File.Exists(opt)) return false;
        var lines = File.ReadAllLines(opt).ToList();
        int i = lines.FindIndex(l => l.StartsWith("resourcePacks:"));
        string entry = Json.Str("file/" + name);
        if (i < 0) { lines.Add($"resourcePacks:[\"vanilla\",{entry}]"); }
        else
        {
            string v = lines[i]["resourcePacks:".Length..].Trim();
            if (v.Contains(entry)) return false;
            lines[i] = "resourcePacks:" + (v == "[]" || v.Length < 2 ? $"[{entry}]" : v[..^1] + "," + entry + "]");
        }
        File.WriteAllLines(opt, lines);
        return true;
    }
}
