using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Mcs.Compiler;

/// CutsceneLib: cameras (spectator + /spectate) and actors (skinned mannequins that walk).
///
/// Camera: every entity a player may look through gets a camera id (score cam.w). A player in a camera has
/// cam = 1, cam.t = the id of the entity they spectate, and their game mode / position / rotation / dimension
/// saved in scores. A tick function puts them back into their camera whenever they leave it (sneaking), and
/// Reset restores everything. Camera entities are item displays (invisible, interpolated teleports).
///
/// Actor: WalkTo stores the goal and speed in the actor's scores. With the MC# runtime mod (protocol 2) the mod
/// walks it along an A* path; without it a tick function moves it straight toward the goal with a macro tp.
/// Both keep the tag mcs.walking while walking (IsWalking).
public sealed partial class Codegen
{
    bool usesCamera, usesActorWalk;
    /// Runtime protocol the pack needs when it requires the mod ("runtime": "required")
    int rtProtocol = 1;
    const int ActorProtocol = 2;

    string CamObj(string f = "") => $"mcs.{ns}.cam{(f.Length > 0 ? "." + f : "")}";
    string CamFn(string n) => $"{ns}:__cam/{n}";
    string CamTag(string t) => $"mcs.{ns}.cam.{t}";
    string ActObj(string f) => $"mcs.{ns}.act.{f}";
    string ActFn(string n) => $"{ns}:__actor/{n}";
    string ActWalkTag => $"mcs.{ns}.walk";
    const string WalkingTag = "mcs.walking";

    static bool IsActorType(ITypeSymbol? t)
    {
        for (var bt = t as INamedTypeSymbol; bt != null; bt = bt.BaseType)
            if (bt.Name == "Actor" && bt.ContainingNamespace?.ToDisplayString() == "CutsceneLib") return true;
        return false;
    }

    /// Tags a new entity of class t gets: its own, and for actor subclasses those of the base classes too
    /// (so Entities.All<Actor>() also finds a Guide).
    static List<string> SpawnTags(ITypeSymbol t)
    {
        var tags = new List<string>();
        for (var bt = t as INamedTypeSymbol; bt != null && ClassOf(bt) is { } c; bt = bt.BaseType)
        {
            if (c.Tag != null && !tags.Contains(c.Tag)) tags.Add(c.Tag);
            if (!IsActorType(bt.BaseType)) break;
        }
        return tags;
    }

    void RequireActor(SyntaxNode at)
    {
        if (prof.Format < 88)
            throw new UnsupportedException(at, "Actors are mannequins, which need Minecraft 1.21.9+. Use '#if MC_1_21_9_OR_GREATER' or raise the minimum target version.");
    }

    void RequireCamera(SyntaxNode at)
    {
        if (!prof.Macros)
            throw new UnsupportedException(at, "Camera needs Minecraft 1.20.2+ (function macros, display teleport interpolation). Use '#if MC_1_20_2_OR_GREATER' or raise the minimum target version.");
        usesCamera = true;
    }

    /// The argument expression for a parameter (named, positional or left out).
    static ExpressionSyntax? ArgFor(IInvocationOperation op, string param)
    {
        var a = op.Arguments.FirstOrDefault(x => x.Parameter?.Name == param);
        return a == null || a.ArgumentKind == ArgumentKind.DefaultValue ? null : (ExpressionSyntax)a.Value.Syntax;
    }

    static readonly Regex PlayerName = new("^[A-Za-z0-9_]{1,16}$");

    /// The profile compound of a skin: a player name, a texture id, or null (the default skin).
    string? SkinProfile(ExpressionSyntax? e, bool slim)
    {
        string model = slim ? ",model:\"slim\"" : "";
        if (e == null || e.IsKind(SyntaxKind.NullLiteralExpression)) return slim ? "{model:\"slim\"}" : null;
        string s = TryConstString(Unparen(e)) ?? throw new UnsupportedException(e, "The skin must be a constant: a player name (\"Notch\") or a texture (\"skins/guide\").");
        if (s.Contains(':') || s.Contains('/'))
        {
            string id = s.Contains(':') ? s : $"{ns}:{s}";
            if (!Regex.IsMatch(id, "^[a-z0-9_.-]+:[a-z0-9_./-]+$"))
                throw new UnsupportedException(e, $"Invalid texture id '{id}' (lower case letters, digits, _ . - /).");
            if (id.EndsWith(".png")) throw new UnsupportedException(e, $"Leave out .png: \"{s[..^4]}\" is assets/<ns>/textures/{s[..^4]}.png.");
            var span = e.GetLocation().GetLineSpan();
            pack.UsedSkins.Add((id, new Diag(span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1, "")));
            return $"{{texture:{Json.Str(id)}{model}}}";
        }
        if (!PlayerName.IsMatch(s)) throw new UnsupportedException(e, $"'{s}' is not a player name (1–16 letters, digits or _). A resource pack texture is written as a path, e.g. \"skins/guide\".");
        return $"{{name:{Json.Str(s)}{model}}}";
    }

    string NameComponent(ExpressionSyntax e)
    {
        string s = TryConstString(Unparen(e)) ?? throw new UnsupportedException(e, "The name must be constant text.");
        return Text(s);
    }

    /// Actor.Spawn(pos, skin, name) → an entity reference.
    RefVar EmitActorSpawn(InvocationExpressionSyntax inv, IMethodSymbol m)
    {
        RequireActor(inv);
        var op = (IInvocationOperation)cur.Model.GetOperation(inv)!;
        var t = m.TypeArguments.FirstOrDefault() ?? m.ReturnType;
        var pos = EvalPos(ArgFor(op, "pos")!);
        string c = NewRefTag();
        var tags = SpawnTags(t).Append(c).Select(x => $"\"{x}\"");
        var nbt = new List<string> { $"Tags:[{string.Join(",", tags)}]", "immovable:1b", "Invulnerable:1b", "hide_description:1b" };
        if (SkinProfile(ArgFor(op, "skin"), false) is { } profile) nbt.Add($"profile:{profile}");
        if (ArgFor(op, "name") is { } name && !name.IsKind(SyntaxKind.NullLiteralExpression))
            nbt.Add($"CustomName:{NameComponent(name)},CustomNameVisible:1b");
        Emit($"tag @e[tag={c}] remove {c}");
        EmitCmd(At(pos, co => $"summon minecraft:mannequin {co} {{{string.Join(",", nbt)}}}"), inv, pos);
        return new RefVar($"@e[tag={c},limit=1]") { Tag = c, Type = t };
    }

    Operand? EmitCutscene(string name, InvocationExpressionSyntax inv)
    {
        var args = inv.ArgumentList.Arguments;
        var op = (IInvocationOperation)cur.Model.GetOperation(inv)!;
        ExpressionSyntax Arg(int i) => args[i].Expression;
        if (name.StartsWith("cam.")) return EmitCamera(name, inv, op);

        RequireActor(inv);
        string sel = RecvSel(inv);
        string one = (sel.StartsWith("@e") || sel.StartsWith("@a")) && !sel.Contains("limit=") ? SelWith(sel, "limit=1") : sel;
        switch (name)
        {
            case "actor.spawn":
                EmitActorSpawn(inv, (IMethodSymbol)op.TargetMethod);
                return null;
            case "actor.skin":
            {
                var slimArg = ArgFor(op, "slim");
                bool slim = slimArg != null && cur.Model.GetConstantValue(slimArg).Value is true;
                if (slimArg != null && !cur.Model.GetConstantValue(slimArg).HasValue) throw new UnsupportedException(slimArg, "slim must be a constant.");
                string? profile = SkinProfile(ArgFor(op, "skin"), slim);
                Emit(profile == null ? $"data remove entity {one} profile" : $"data modify entity {one} profile set value {profile}");
                return null;
            }
            case "actor.name":
                if (Arg(0).IsKind(SyntaxKind.NullLiteralExpression)) Emit($"data merge entity {one} {{CustomNameVisible:0b}}");
                else Emit($"data merge entity {one} {{CustomName:{NameComponent(Arg(0))},CustomNameVisible:1b}}");
                return null;
            case "actor.walkto":
            {
                usesActorWalk = true;
                if (RtActive) rtProtocol = Math.Max(rtProtocol, ActorProtocol);
                var goal = Arg(0);
                if (Kind(cur.Model.GetTypeInfo(goal).Type) == VK.Position)
                {
                    var p = EvalPos(goal);
                    if (p.Args.Length == 0 && p.Prefix.Length == 0 && p.IsAbsolute)
                    {
                        var xyz = new[] { p.X, p.Y, p.Z };
                        string[] f = ["gx", "gy", "gz"];
                        for (int i = 0; i < 3; i++)
                            Emit($"scoreboard players set {one} {ActObj(f[i])} {(int)Math.Round(double.Parse(xyz[i], System.Globalization.CultureInfo.InvariantCulture) * 1000)}");
                    }
                    else EmitCmd($"execute {Join2(PosContext(p), $"as {sel}")} run function {ActFn("goal")}", inv, p);
                }
                else Emit($"execute at {SingleSel(goal)} as {sel} run function {ActFn("goal")}");
                var speed = args.Count > 1 ? EvalNum(Arg(1), VK.Fixed) : new ConstOp(200);
                if (speed is ConstOp sc && sc.Value <= 0) throw new UnsupportedException(Arg(1), "The speed must be positive.");
                Emit(speed is ConstOp s0 ? $"scoreboard players set {one} {ActObj("s")} {s0.Value}" : $"scoreboard players operation {one} {ActObj("s")} = {Holder(speed)}");
                Emit($"execute as {sel} at @s run function {ActFn("walk")}");
                return null;
            }
            case "actor.stop":
                usesActorWalk = true;
                if (RtActive) rtProtocol = Math.Max(rtProtocol, ActorProtocol);
                Emit($"execute as {sel} run function {ActFn("stop")}");
                return null;
            case "actor.face":
            {
                string facing;
                if (Kind(cur.Model.GetTypeInfo(Arg(0)).Type) == VK.Position)
                {
                    var p = EvalPos(Arg(0));
                    if (p.Args.Length > 0) throw new UnsupportedException(Arg(0), "Face needs a position with constant coordinates.");
                    if (p.IsAbsolute && p.Prefix.Length == 0) facing = $"facing {p.Coords}";
                    else if (p.Prefix.StartsWith("at ") && p.Coords == "~ ~ ~") facing = $"facing entity {p.Prefix[3..]} feet";
                    else throw new UnsupportedException(Arg(0), "Face needs an absolute position or an entity's position.");
                }
                else facing = $"facing entity {SingleSel(Arg(0))} eyes";
                Emit($"execute as {sel} at @s {facing} run tp @s ~ ~ ~ ~ 0");
                return null;
            }
            case "actor.swing":
            {
                var offArg = ArgFor(op, "offHand");
                if (offArg != null && !cur.Model.GetConstantValue(offArg).HasValue) throw new UnsupportedException(offArg, "offHand must be a constant.");
                if (!RtActive) return null;   // needs the mod: nothing happens without it
                rtProtocol = Math.Max(rtProtocol, ActorProtocol);
                bool off = offArg != null && cur.Model.GetConstantValue(offArg).Value is true;
                string call = $"function {RtActorFn()} {{a:\"swing {(off ? "off" : "main")}\"}}";
                Emit(opts.Runtime == RuntimeMode.Required ? $"execute as {sel} run {call}" : $"execute if score {RtHolder} matches {ActorProtocol}.. as {sel} run {call}");
                return null;
            }
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    static string Join2(string a, string b) => a.Length == 0 ? b : a + " " + b;

    string RtActorFn() => RtFn("actor", "return run mcs actor $(a)");

    /// Actor property writes (Pose, Immovable, LeftHanded).
    bool EmitActorSet(IPropertySymbol p, string sel, AssignmentExpressionSyntax a)
    {
        RequireActor(a);
        if (!a.IsKind(SyntaxKind.SimpleAssignmentExpression)) throw new UnsupportedException(a, "Only '=' is supported here.");
        string one = (sel.StartsWith("@e") || sel.StartsWith("@a")) && !sel.Contains("limit=") ? SelWith(sel, "limit=1") : sel;
        var cv = cur.Model.GetConstantValue(a.Right);
        switch (Intrinsic(p))
        {
            case "actor.pose":
            {
                var f = cur.Model.GetSymbolInfo(a.Right).Symbol as IFieldSymbol ?? throw new UnsupportedException(a.Right, "Pose must be a constant (e.g. ActorPose.Crouching).");
                Emit($"data modify entity {one} pose set value {Json.Str(Snake(f.Name))}");
                return true;
            }
            case "actor.immovable":
                if (cv.HasValue) Emit($"data modify entity {one} immovable set value {(cv.Value is true ? "1b" : "0b")}");
                else Emit($"execute store result entity {one} immovable byte 1 run scoreboard players get {Holder(EvalNum(a.Right, VK.Bool))}");
                return true;
            case "actor.lefthanded":
                if (!cv.HasValue) throw new UnsupportedException(a.Right, "LeftHanded must be a constant.");
                Emit($"data modify entity {one} main_hand set value {(cv.Value is true ? "\"left\"" : "\"right\"")}");
                return true;
        }
        return false;
    }

    Operand ActorWalking(string sel) => StoreT("success", $"if entity {SelWith(sel, $"tag={WalkingTag}")}");

    // ================================================================ Camera
    Operand? EmitCamera(string name, InvocationExpressionSyntax inv, IInvocationOperation op)
    {
        RequireCamera(inv);
        var args = inv.ArgumentList.Arguments;
        ExpressionSyntax Arg(int i) => args[i].Expression;
        string players = GetRef(Arg(0)).Selector;
        switch (name)
        {
            case "cam.firstperson":
            {
                string target = SingleSel(Arg(1));
                Emit($"execute as {target} unless score @s {CamObj("w")} matches 1.. run function {CamFn("id")}");
                Emit($"scoreboard players operation #sel {CamObj("w")} = {target} {CamObj("w")}");
                Emit($"execute as {players} run function {CamFn("fp")}");
                return null;
            }
            case "cam.at" or "cam.moveto":
            {
                var pos = EvalPos(Arg(1));
                var margs = pos.Args.ToList();
                string look;
                int next;
                if (Kind(cur.Model.GetTypeInfo(Arg(2)).Type) is VK.Fixed or VK.Double or VK.Int)
                {
                    var y = EvalNum(Arg(2), VK.Fixed);
                    var p = EvalNum(Arg(3), VK.Fixed);
                    margs.Add(("cy", y, VK.Fixed));
                    margs.Add(("cp", p, VK.Fixed));
                    look = "rotated $(cy) $(cp)";
                    next = 4;
                }
                else { look = $"facing entity {SingleSel(Arg(2))} eyes"; next = 3; }
                string fn = CamFn(name == "cam.at" ? "at" : "move");
                if (name == "cam.moveto")
                {
                    var ticks = EvalNum(Arg(next), VK.Int);
                    if (ticks is ConstOp tc && (tc.Value < 0 || tc.Value > 59))
                        throw new UnsupportedException(Arg(next), "A camera move takes 0–59 ticks (the display interpolation limit). Chain several moves with Wait for longer ones.");
                    Emit(ticks is ConstOp t0 ? $"scoreboard players set #dur {CamObj("w")} {t0.Value}" : $"scoreboard players operation #dur {CamObj("w")} = {Holder(ticks)}");
                }
                string cond = name == "cam.moveto" ? $" if score @s {CamObj()} matches 1.." : "";
                cur.Sink.AddRange(MacroCmd($"execute {Join2(PosContext(pos), look)} as {players}{cond} run function {fn}", inv, margs.ToArray()));
                return null;
            }
            case "cam.active": return CameraActive(Arg(0));
            case "cam.reset":
                Emit($"execute as {players} run function {CamFn("reset")}");
                return null;
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    Operand CameraActive(ExpressionSyntax player)
    {
        RequireCamera(player);
        return StoreT("success", $"if entity {SelWith(GetRef(player).Selector, $"scores={{{CamObj()}=1..}}")}");
    }

    // ================================================================ generated functions
    void FinishCutscene(List<string> load)
    {
        if (usesCamera) FinishCamera(load);
        if (usesActorWalk) FinishActors(load);
    }

    void FinishCamera(List<string> load)
    {
        string cam = CamObj(), w = CamObj("w"), t = CamObj("t"), gm = CamObj("gm"), d = CamObj("d");
        string[] home = ["x", "y", "z", "r", "p"];
        foreach (var o in new[] { cam, w, t, gm, d }.Concat(home.Select(h => CamObj(h))))
            load.Add($"scoreboard objectives add {o} dummy");
        string ent = CamTag("ent"), found = CamTag("found"), dest = CamTag("dest"), fresh = CamTag("new");
        string S = Storage;
        var F = pack.Functions;

        // a new camera id for @s
        F[CamFn("id")] = new()
        {
            $"scoreboard players add #next {w} 1",
            $"scoreboard players operation @s {w} = #next {w}",
        };
        // tag the entity whose camera id is #w
        F[CamFn("find")] = new() { $"execute as @e[scores={{{w}=1..}}] if score @s {w} = #w {w} run tag @s add {found}" };
        // as a player entering a camera: save game mode, position, rotation, dimension (once)
        var begin = new List<string>
        {
            $"execute if score @s {cam} matches 1.. run return 0",
            $"scoreboard players set @s {cam} 1",
            $"execute store result score @s {gm} run data get entity @s playerGameType",
            $"execute store result score @s {CamObj("x")} run data get entity @s Pos[0] 1000",
            $"execute store result score @s {CamObj("y")} run data get entity @s Pos[1] 1000",
            $"execute store result score @s {CamObj("z")} run data get entity @s Pos[2] 1000",
            $"execute store result score @s {CamObj("r")} run data get entity @s Rotation[0] 1000",
            $"execute store result score @s {CamObj("p")} run data get entity @s Rotation[1] 1000",
            $"scoreboard players set @s {d} -1",
            $"execute at @s if dimension minecraft:overworld run scoreboard players set @s {d} 0",
            $"execute at @s if dimension minecraft:the_nether run scoreboard players set @s {d} 1",
            $"execute at @s if dimension minecraft:the_end run scoreboard players set @s {d} 2",
            $"gamemode spectator @s",
        };
        F[CamFn("begin")] = begin;
        // as a player: remove the camera entity they use (not an actor they look through)
        F[CamFn("drop")] = new()
        {
            $"execute unless score @s {t} matches 1.. run return 0",
            $"scoreboard players operation #w {w} = @s {t}",
            $"function {CamFn("find")}",
            $"kill @e[tag={found},tag={ent}]",
            $"tag @e[tag={found}] remove {found}",
            $"scoreboard players reset @s {t}",
        };
        // as a player, positioned and rotated where the camera goes
        F[CamFn("at")] = new()
        {
            $"function {CamFn("begin")}",
            $"function {CamFn("drop")}",
            $"summon minecraft:item_display ~ ~ ~ {{Tags:[\"{ent}\",\"{fresh}\"]}}",
            $"tp @e[tag={fresh},limit=1] ~ ~ ~ ~ ~",
            $"execute as @e[tag={fresh},limit=1] run function {CamFn("id")}",
            $"scoreboard players operation @s {t} = @e[tag={fresh},limit=1] {w}",
            $"tag @e[tag={fresh}] remove {fresh}",
            $"function {CamFn("lock")}",
        };
        // as a player: look through the entity with camera id #sel
        F[CamFn("fp")] = new()
        {
            $"function {CamFn("begin")}",
            $"function {CamFn("drop")}",
            $"scoreboard players operation @s {t} = #sel {w}",
            $"function {CamFn("lock")}",
        };
        // as a player: (back) into their camera; a camera that is gone ends the cutscene
        F[CamFn("lock")] = new()
        {
            $"scoreboard players operation #w {w} = @s {t}",
            $"function {CamFn("find")}",
            $"execute unless entity @e[tag={found}] run return run function {CamFn("reset")}",
            $"gamemode spectator @s",
            $"spectate @e[tag={found},limit=1] @s",
            $"tag @e[tag={found}] remove {found}",
        };
        F[CamFn("tick")] = new() { $"execute as @a[scores={{{cam}=1..}}] run function {CamFn("lock")}" };
        pack.TickTag.Add(CamFn("tick"));
        // as a player at the destination: set the interpolation now, teleport next tick (the client must get
        // the new teleport_duration before the move)
        F[CamFn("move")] = new()
        {
            $"scoreboard players operation #w {w} = @s {t}",
            $"function {CamFn("find")}",
            $"execute store result entity @e[tag={found},tag={ent},limit=1] teleport_duration int 1 run scoreboard players get #dur {w}",
            $"tag @e[tag={found}] remove {found}",
            $"summon minecraft:marker ~ ~ ~ {{Tags:[\"{dest}\",\"{fresh}\"]}}",
            $"tp @e[tag={fresh},limit=1] ~ ~ ~ ~ ~",
            $"scoreboard players operation @e[tag={fresh},limit=1] {t} = @s {t}",
            $"tag @e[tag={fresh}] remove {fresh}",
            $"schedule function {CamFn("flush")} 1t",
        };
        F[CamFn("flush")] = new() { $"execute as @e[type=minecraft:marker,tag={dest}] run function {CamFn("flush1")}" };
        F[CamFn("flush1")] = new()
        {
            $"scoreboard players operation #w {w} = @s {t}",
            $"function {CamFn("find")}",
            $"tp @e[tag={found},tag={ent},limit=1] @s",
            $"tag @e[tag={found}] remove {found}",
            "kill @s",
        };
        // as a player: back to their own view
        var reset = new List<string>
        {
            $"execute unless score @s {cam} matches 1.. run return 0",
            $"scoreboard players reset @s {cam}",
            $"function {CamFn("drop")}",
            "spectate",
        };
        string[] modes = ["survival", "creative", "adventure", "spectator"];
        for (int i = 0; i < 4; i++) reset.Add($"execute if score @s {gm} matches {i} run gamemode {modes[i]} @s");
        foreach (var h in home)
            reset.Add($"execute store result storage {S} cam.{h} {(h is "r" or "p" ? "float" : "double")} 0.001 run scoreboard players get @s {CamObj(h)}");
        string[] dims = ["minecraft:overworld", "minecraft:the_nether", "minecraft:the_end"];
        for (int i = 0; i < 3; i++) reset.Add($"execute if score @s {d} matches {i} run data modify storage {S} cam.d set value \"{dims[i]}\"");
        reset.Add($"execute if score @s {d} matches 0.. run function {CamFn("home")} with storage {S} cam");
        reset.Add($"execute unless score @s {d} matches 0.. run function {CamFn("home_here")} with storage {S} cam");
        F[CamFn("reset")] = reset;
        F[CamFn("home")] = new() { "$execute in $(d) run tp @s $(x) $(y) $(z) $(r) $(p)" };
        F[CamFn("home_here")] = new() { "$tp @s $(x) $(y) $(z) $(r) $(p)" };
    }

    void FinishActors(List<string> load)
    {
        string[] f = ["gx", "gy", "gz", "s"];
        foreach (var o in f) load.Add($"scoreboard objectives add {ActObj(o)} dummy");
        string S = Storage, tmp = $"mcs.{ns}.act.tmp";
        var F = pack.Functions;
        bool rt = RtActive, required = rt && opts.Runtime == RuntimeMode.Required;
        var toStorage = f.Select(x => $"execute store result storage {S} actor.{(x == "s" ? "s" : x[1..])} double 0.001 run scoreboard players get @s {ActObj(x)}").ToList();

        // as an actor, positioned at the goal: remember where it is
        F[ActFn("goal")] = new()
        {
            $"summon minecraft:marker ~ ~ ~ {{Tags:[\"{tmp}\"]}}",
            $"execute store result score @s {ActObj("gx")} run data get entity @e[type=minecraft:marker,tag={tmp},limit=1] Pos[0] 1000",
            $"execute store result score @s {ActObj("gy")} run data get entity @e[type=minecraft:marker,tag={tmp},limit=1] Pos[1] 1000",
            $"execute store result score @s {ActObj("gz")} run data get entity @e[type=minecraft:marker,tag={tmp},limit=1] Pos[2] 1000",
            $"kill @e[type=minecraft:marker,tag={tmp}]",
        };
        // as an actor: start walking to its goal
        var walk = new List<string>();
        if (rt)
        {
            string rtWalk = RtFn("actor_walk", "return run mcs actor walk $(x) $(y) $(z) $(s)");
            F[ActFn("walk_rt")] = new List<string> { $"tag @s remove {ActWalkTag}" }.Concat(toStorage)
                .Append($"function {rtWalk} with storage {S} actor").ToList();
            walk.Add(required ? $"return run function {ActFn("walk_rt")}" : $"execute if score {RtHolder} matches {ActorProtocol}.. run return run function {ActFn("walk_rt")}");
        }
        if (!required)
        {
            walk.Add($"tag @s add {ActWalkTag}");
            walk.Add($"tag @s add {WalkingTag}");
            // without the mod: straight toward the goal, one step per tick
            F[ActFn("tick")] = new() { $"execute as @e[tag={ActWalkTag}] at @s run function {ActFn("step")}" };
            F[ActFn("step")] = toStorage.Append($"function {ActFn("move")} with storage {S} actor").ToList();
            F[ActFn("move")] = new()
            {
                $"$execute positioned $(x) $(y) $(z) if entity @s[distance=..$(s)] run return run function {ActFn("arrive")}",
                "$execute facing $(x) $(y) $(z) run tp @s ^ ^ ^$(s) ~ 0",
            };
            F[ActFn("arrive")] = new() { "tp @s ~ ~ ~", $"tag @s remove {ActWalkTag}", $"tag @s remove {WalkingTag}" };
            pack.TickTag.Add(ActFn("tick"));
        }
        F[ActFn("walk")] = walk;
        var stop = new List<string> { $"tag @s remove {ActWalkTag}", $"tag @s remove {WalkingTag}" };
        if (rt) stop.Add(required ? $"function {RtActorFn()} {{a:\"stop\"}}" : $"execute if score {RtHolder} matches {ActorProtocol}.. run function {RtActorFn()} {{a:\"stop\"}}");
        F[ActFn("stop")] = stop;
    }
}
