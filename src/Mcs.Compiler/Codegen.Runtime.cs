using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// The MC# runtime mod (mcs.jar, Minecraft 26.1+).
///
/// Every command of the mod is written on a macro line of a small function under <ns>:__rt/. Macro lines are
/// parsed only when the function is called, so the pack loads without errors on servers without the mod (an
/// unknown command on a plain line would make the function — and any tag that lists it — fail to load).
/// The exception is a constant sudo command (SudoFn): a plain line, so without the mod that one function logs
/// a load error. Nothing else refers to it at load time, and the "required" notice still appears.
///
/// On load, <ns>:__rt/probe asks the mod for its protocol version ($__rt; 0 = not installed).
/// Without the mod, <ns>:__rt/notice (a plain function) shows the warning / error once per load, to the first player online.
///  - optional: shared helpers (__math/ddiv, __str/indexof …) start with a fast path into the mod; without the
///    mod they run as before and a one-time warning is printed.
///  - required: without the mod the pack does not start (load stops, [Tick] methods return at once).
public sealed partial class Codegen
{
    /// Protocol version of the mod commands this compiler emits (the mod answers `mcs probe` with its own).
    const int RuntimeProtocol = 1;

    bool RtActive => opts.Runtime != RuntimeMode.Off && prof.RuntimeMod;
    string RtHolder => H("$__rt");

    /// <ns>:__rt/<name>: one macro line running a mod command.
    string RtFn(string name, string macroLine)
    {
        string path = $"{ns}:__rt/{name}";
        pack.Functions[path] = new() { "$" + macroLine };
        return path;
    }

    readonly Dictionary<string, string> sudoFns = new(StringComparer.Ordinal);

    /// <ns>:__rt/sudo/<n>: one constant sudo command on a plain line. Never a macro: the arguments of a macro
    /// function can be chosen by anyone who can /function it. (Without the mod only this function fails to load,
    /// and a pack that uses sudo requires the mod.)
    string SudoFn(string command)
    {
        if (sudoFns.TryGetValue(command, out var path)) return path;
        path = $"{ns}:__rt/sudo/{sudoFns.Count}";
        pack.Functions[path] = new() { $"mcs sudo {command}" };
        return sudoFns[command] = path;
    }

    /// The first line of a shared helper: run the mod's version of it instead when the mod is installed.
    List<string> WithFastPath(string op, List<string> body, params (string key, string value)[] args)
    {
        if (!RtActive) return body;
        string fn = RtFn($"fast/{op}", $"return run mcs fast {op} {string.Join(" ", args.Select(a => $"$({a.key})"))}");
        string call = $"return run function {fn} {{{string.Join(",", args.Select(a => $"{a.key}:{Json.Str(a.value)}"))}}}";
        // required: the mod is always there when the pack runs (the body stays as the reference implementation)
        string first = opts.Runtime == RuntimeMode.Required ? call : $"execute if score {RtHolder} matches 1.. run {call}";
        return new List<string> { first }.Concat(body).ToList();
    }

    Operand? EmitRuntimeIntrinsic(string name, InvocationExpressionSyntax inv)
    {
        var args = inv.ArgumentList.Arguments;
        switch (name)
        {
            case "rt.sudo":
            {
                if (!prof.RuntimeMod)
                    throw new UnsupportedException(inv, "Runtime.Sudo needs the MC# runtime mod (Minecraft 26.1+). Use '#if MC_26_1_OR_GREATER' or raise the minimum target version.");
                if (opts.Runtime != RuntimeMode.Required)
                    throw new UnsupportedException(inv, "Runtime.Sudo only works when the pack requires the MC# runtime mod: set \"runtime\": \"required\" in mcs.json (or --runtime required).");
                var (cmd, margs, force) = BuildTemplate(args[0].Expression);
                if (cmd.Contains('\n') || cmd.Contains('\r'))
                    throw new UnsupportedException(inv, "Runtime.Sudo takes a single command (no line breaks).");
                if (!force && margs.All(a => a.Item2 is ConstOp))
                {
                    foreach (var (hole, op, kind) in margs) cmd = cmd.Replace($"$({hole})", FmtScaled(((ConstOp)op).Value, kind));
                    Emit($"function {SudoFn(cmd)}");
                    return null;
                }
                // Anyone who can /function (level 2) can call the macro function with any text for the arguments
                string verb = cmd.Split(' ')[0];
                if (verb.StartsWith("minecraft:")) verb = verb["minecraft:".Length..];
                if (verb.Contains("$(") || verb is "execute" or "return")
                    throw new UnsupportedException(inv, "Runtime.Sudo: a run-time value cannot choose the command (no value in the command name, none in 'execute' / 'return' commands).");
                var at = inv.GetLocation().GetMappedLineSpan();
                Warnings.Add(new Diag(at.Path, at.StartLinePosition.Line + 1, at.StartLinePosition.Character + 1,
                    $"Runtime.Sudo with a run-time value: anyone with permission level 2 can run '{verb}' with arguments of their choice (through /function).", true));
                cur.Sink.AddRange(MacroCmd($"mcs sudo {cmd}", args[0].Expression, margs, force));
                return null;
            }
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    Operand RuntimeAvailable() => RtActive ? StoreT("success", $"if score {RtHolder} matches 1..") : new ConstOp(0);

    /// Probe, warning / start guard. Runs after everything else is generated.
    void FinishRuntime(List<string> load)
    {
        // Every 26.1+ layer probes (and warns without the mod), whether or not this pack uses a fast path
        bool required = opts.Runtime == RuntimeMode.Required && prof.RuntimeMod;
        if (!RtActive) return;
        string probe = RtFn("probe", "return run mcs probe $(v)");
        var lines = new List<string>
        {
            $"scoreboard players set {RtHolder} 0",
            // optional: any mod version gives the fast paths; newer features check the version (e.g. actors: 2..)
            $"execute store result score {RtHolder} run function {probe} {{v:{(required ? rtProtocol : RuntimeProtocol)}}}",
        };
        string message = required
            ? $"{{\"text\":\"[mcsRuntimeServices] Error: {ns} requires the MC# Runtime Server Mod (mcs.jar). The datapack was not started.\",\"color\":\"red\"}}"
            : "{\"text\":\"[mcsRuntimeServices] Warn: There is not MC# Runtime Server Mod. Performance may be reduced, but there are no issues with the datapack.\",\"color\":\"yellow\"}";
        // #load usually runs before anyone is online (server start), so a plain tellraw would reach nobody.
        // __rt/notice waits (checking every second) until someone is online, shows the message to the first
        // player(s) there once per load, then stops.
        string notice = $"{ns}:__rt/notice";
        pack.Functions[notice] = new()
        {
            $"execute if score {RtHolder} matches 1.. run return 0",
            $"execute unless entity @a run return run schedule function {notice} 1s",
            $"tellraw @a {message}",
        };
        if (required)
        {
            lines.Add($"execute unless score {RtHolder} matches 1.. run return run function {notice}");
            foreach (var f in pack.TickTag)
                pack.Functions[f].Insert(0, $"execute unless score {RtHolder} matches 1.. run return 0");
        }
        else
            lines.Add($"execute unless score {RtHolder} matches 1.. run function {notice}");
        load.InsertRange(1, lines);   // right after the objective is created
    }
}
