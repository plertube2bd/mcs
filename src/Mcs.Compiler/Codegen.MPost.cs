using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// MPostLib: numbers from the datapack to a post effect, carried by M-POST (https://github.com/HO-RIZON/M-POST,
/// Apache-2.0, a separate resource pack that the player installs).
///
/// Nothing of M-POST is included or copied into the output. The generated functions put its effects on the player by
/// id, and write packets of its documented "short" profile; the generated shaders read its bus. They are written for
/// MC# from the published packet and bus layout. See THIRD_PARTY.md.
///
/// Order of the effects in a frame:
///   mpost:begin, a sender per lane, mpost:receiver, <ns>:mpost_read, mpost:seal, minecraft:end_of_frame, the user's effect
/// mpost_read copies the received words out of the bus to a few pixels beside it (row 73), because the bus area gets its
/// picture back in end_of_frame. fx.MPostData(...) in the user's effect takes them from there and repairs the pixels.
public sealed partial class Codegen
{
    /// lane → (corner cell, channel, register, second stream of the cell group)
    static readonly (int cell, int channel, int register, bool b)[] MPostLanes =
    [
        (0, 17, 0, false), (1, 17, 0, true), (3, 17, 1, false), (4, 17, 1, true),
        (6, 18, 0, false), (7, 18, 0, true), (9, 18, 1, false), (10, 18, 1, true),
    ];

    readonly SortedSet<int> mpostLanes = new();
    readonly List<string> mpostEffects = new();
    readonly List<(string id, SyntaxNode at)> mpostStarts = new();
    bool mpostUsed, mpostWarned;

    string MpTag => $"mcs.{ns}.mpost";
    string MpDisplay => $"{MpTag}.d";
    string MpFn(string name) => $"{ns}:__mpost/{name}";
    string MpH(string name) => H($"$mpost.{name}");
    string MpDisplays => $"@e[type=minecraft:text_display,tag={MpDisplay}]";

    Operand? EmitMPost(string name, InvocationExpressionSyntax inv)
    {
        if (!prof.PostEffects)
            throw new UnsupportedException(inv, "MPost needs Minecraft 26.3 (/posteffect). Use '#if MC_26_3_OR_GREATER' or raise the minimum target version.");
        if (prof.Format >= 129 && !mpostWarned)
        {
            mpostWarned = true;
            var at = inv.GetLocation().GetMappedLineSpan();
            Warnings.Add(new Diag(at.Path, at.StartLinePosition.Line + 1, at.StartLinePosition.Character + 1, "M-POST 0.1 is made for Minecraft 26.3: its shaders name a vertex shader that 26.4 removed, so its effects do not load there. Use '#if MC_26_4_OR_GREATER' to leave MPost out on 26.4+.", true));
        }
        mpostUsed = true;
        var args = inv.ArgumentList.Arguments;
        switch (name)
        {
            case "mpost.start":
            {
                string id = PostFxOf(args[1].Expression);
                if (ns == "mpost") throw new UnsupportedException(inv, "The namespace 'mpost' belongs to M-POST: give this datapack another one.");
                mpostStarts.Add((id, args[1]));
                int k = mpostEffects.IndexOf(id);
                if (k < 0) { mpostEffects.Add(id); k = mpostEffects.Count - 1; }
                MPostFiles(inv);
                string sel = SingleSel(args[0].Expression);
                Emit($"execute as @a[tag={MpTag}] run function {MpFn("stop")}");
                Emit($"execute as {sel} at @s run function {MpFn("start_" + k)}");
                return null;
            }
            case "mpost.stop":
                Emit($"execute as @a[tag={MpTag}] run function {MpFn("stop")}");
                Emit($"scoreboard players set {MpH("on")} 0");       // also when the player has left
                return null;
            case "mpost.send":
            {
                var a = IaArgs(inv);
                if (EvalNum(a["lane"], VK.Int) is not ConstOp lane || lane.Value < 0 || lane.Value >= MPostLanes.Length)
                    throw new UnsupportedException(a["lane"], $"The lane must be a constant from 0 to {MPostLanes.Length - 1}.");
                mpostLanes.Add(lane.Value);
                foreach (var v in new[] { "a", "b", "c" })
                {
                    string h = MpH($"{lane.Value}.{v}");
                    var op = a.TryGetValue(v, out var e) ? EvalNum(e, VK.Int) : new ConstOp(0);
                    Emit(op is ConstOp c ? $"scoreboard players set {h} {c.Value}" : $"scoreboard players operation {h} = {Holder(op)}");
                }
                Emit($"execute as @a[tag={MpTag},limit=1] at @s run function {MpFn("send_" + lane.Value)}");
                return null;
            }
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    void FinishMPost(List<string> load)
    {
        if (!mpostUsed) return;
        string eof = "minecraft:end_of_frame";
        string store = Storage;
        List<string> Fn(string name) { var l = new List<string>(); pack.Functions[MpFn(name)] = l; return l; }

        string hexList = string.Join(",", Enumerable.Range(0, 256).Select(i => "\"" + i.ToString("x2") + "\""));
        load.Add($"data modify storage {store} __mpostHex set value [{hexList}]");
        load.Add($"execute if score {MpH("on")} matches 1 run schedule function {MpFn("tick")} 1t");

        // ---- effects
        var off = Fn("off");
        off.Add("posteffect remove @s mpost:begin");
        off.Add("posteffect remove @s mpost:begin_alt");
        foreach (int l in mpostLanes) off.Add($"posteffect remove @s mpost:corner_cmd_sender_slot_{MPostLanes[l].cell}");
        off.Add("posteffect remove @s mpost:receiver");
        off.Add($"posteffect remove @s {ns}:mpost_read");
        off.Add("posteffect remove @s mpost:seal");
        off.Add("posteffect remove @s mpost:halt");
        off.Add($"posteffect remove @s {eof}");
        foreach (var id in mpostEffects) off.Add($"posteffect remove @s {id}");

        var resend = mpostLanes.Select(l => $"execute if score {MpH(l + ".a")} = {MpH(l + ".a")} run function {MpFn("send_" + l)}").ToList();
        for (int k = 0; k < mpostEffects.Count; k++)
        {
            var s = Fn("start_" + k);
            s.Add($"function {MpFn("off")}");
            // a new session number makes M-POST forget the old sequence numbers
            s.Add($"execute store success score {MpH("session")} unless score {MpH("session")} matches 1");
            s.Add($"execute if score {MpH("session")} matches 0 run posteffect add @s mpost:begin");
            s.Add($"execute if score {MpH("session")} matches 1 run posteffect add @s mpost:begin_alt");
            foreach (int l in mpostLanes) s.Add($"posteffect add @s mpost:corner_cmd_sender_slot_{MPostLanes[l].cell}");
            s.Add("posteffect add @s mpost:receiver");
            s.Add($"posteffect add @s {ns}:mpost_read");
            s.Add("posteffect add @s mpost:seal");
            s.Add($"posteffect add @s {eof}");
            s.Add($"posteffect add @s {mpostEffects[k]}");
            s.Add($"tag @s add {MpTag}");
            s.Add($"scoreboard players set {MpH("on")} 1");
            s.Add($"scoreboard players set {MpH("fx")} {k}");
            foreach (int l in mpostLanes) s.Add($"scoreboard players set {MpH(l + ".seq")} 0");
            s.Add($"function {MpFn("refresh")}");
            s.Add($"schedule function {MpFn("tick")} 1t");
        }
        var restart = Fn("restart");
        for (int k = 0; k < mpostEffects.Count; k++) restart.Add($"execute if score {MpH("fx")} matches {k} run return run function {MpFn("start_" + k)}");

        var stop = Fn("stop");
        stop.Add($"function {MpFn("off")}");
        stop.Add("posteffect add @s mpost:halt");      // gives the picture under the bus back and clears M-POST's memory
        stop.Add($"posteffect add @s {eof}");
        stop.Add($"kill {MpDisplays}");
        stop.Add($"tag @s remove {MpTag}");
        stop.Add($"scoreboard players set {MpH("on")} 0");

        // ---- the text displays that carry the packets: in front of the player's eyes, so that they are always drawn
        var refresh = Fn("refresh");
        refresh.Add($"kill {MpDisplays}");
        foreach (int l in mpostLanes)
            refresh.Add($"execute anchored eyes positioned ^ ^ ^3 run summon minecraft:text_display ~ ~ ~ {{Tags:[\"{MpDisplay}\",\"{MpDisplay}{l}\",\"{OwnedTag}\"],billboard:\"center\",see_through:1b,shadow:1b,background:0,line_width:1000,brightness:{{sky:15,block:15}}}}");
        refresh.AddRange(resend);
        var tick = Fn("tick");
        tick.Add($"execute as @a[tag={MpTag},limit=1] at @s run function {MpFn("follow")}");
        tick.Add($"execute if score {MpH("on")} matches 1 run schedule function {MpFn("tick")} 1t");
        var follow = Fn("follow");
        follow.Add($"execute store result score {MpH("n")} if entity {MpDisplays}");
        follow.Add($"execute unless score {MpH("n")} matches {mpostLanes.Count} run function {MpFn("refresh")}");
        follow.Add($"execute anchored eyes positioned ^ ^ ^3 run tp {MpDisplays} ~ ~ ~");

        // ---- packets. Three 16-bit numbers a, b, c in two colours: ink = a·256 + b/256, shadow = (b%256)·65536 + c
        string Sc(string n) => P.Score(MpH(n));
        string Compute(string to, string expr) => $"execute store result score {MpH(to)} run compute default integer {expr}";
        const char Back = (char)0xF8FF;                        // the glyph that moves back
        foreach (int l in mpostLanes)
        {
            var (cell, channel, register, second) = MPostLanes[l];
            string U16(string v) => P.Bin("floor_mod", Sc($"{l}.{v}"), "65536");
            string id = $"{channel:x2}00{register:x2}";
            // the check colour is ink ^ shadow.gbr ^ sequence ^ id ^ (101, 81, 45)
            int mask = (channel ^ 101) << 16 | 81 << 8 | (register ^ 45);
            var send = Fn("send_" + l);
            send.Add($"execute if score {MpH(l + ".seq")} matches 65535.. run return run function {MpFn("restart")}");
            send.Add($"scoreboard players add {MpH(l + ".seq")} 1");
            send.Add(Compute("ink", P.List("add", P.List("mul", U16("a"), "256"), P.Bin("floor_div", U16("b"), "256"))));
            send.Add(Compute("shade", P.List("add", P.List("mul", P.Bin("floor_mod", Sc(l + ".b"), "256"), "65536"), U16("c"))));
            send.Add($"scoreboard players operation {MpH("seq")} = {MpH(l + ".seq")}");
            send.Add($"scoreboard players set {MpH("mask")} {mask}");
            send.Add($"function {MpFn("encode")}");
            send.Add($"function {MpFn("show_" + l)} with storage {store} __mpost");

            // six glyphs of the font mpost:corner: two position marks, ink, sequence, check, id. Each is followed by a
            // glyph that moves back, so all are drawn at one place and M-POST's vertex shader sorts them into the cell.
            string blank = unchecked((int)0x80202020).ToString();                     // shadow alpha 0x80 marks a shadow glyph
            var (markA, markB, markS) = second ? ("e94797", "1fc1f9", unchecked((int)0x80C76D35)) : ("fb13ad", "25ef77", unchecked((int)0x805943FD));
            string Glyph(int n, string color, string shadow) => "{text:\"" + (char)(0xE000 + cell * 524 + 518 + n) + Back + "\",color:\"#" + color + "\",shadow_color:" + shadow + "}";
            Fn("show_" + l).Add($"$data modify entity @e[type=minecraft:text_display,tag={MpDisplay}{l},limit=1] text set value {{text:\"\",font:\"mpost:corner\",extra:["
                + string.Join(",", Glyph(0, markA, markS.ToString()), Glyph(1, markB, blank), Glyph(2, "$(t0)$(t1)$(t2)", "$(shadow)"),
                    Glyph(3, "00$(q1)$(q2)", blank), Glyph(4, "$(x0)$(x1)$(x2)", blank), Glyph(5, id, blank)) + "]}");
        }

        // XOR without a table: the parity of the summed bits. Bit i of the result is ((t>>i) + (r>>i) + (q>>i) + (m>>i)) mod 2.
        var encode = Fn("encode");
        encode.Add(Compute("rot", P.List("add", P.List("mul", P.Bin("floor_mod", Sc("shade"), "65536"), "256"), P.Bin("floor_div", Sc("shade"), "65536"))));
        string Shr(string n, int i) => i == 0 ? Sc(n) : P.Bin("floor_div", Sc(n), (1 << i).ToString());
        string Bit(int i) => P.List("mul", (1 << i).ToString(), P.Bin("floor_mod", P.List("add", Shr("ink", i), Shr("rot", i), Shr("seq", i), Shr("mask", i)), "2"));
        encode.Add(Compute("check", P.List("add", Enumerable.Range(0, 24).Select(Bit).ToArray())));
        encode.Add($"execute store result storage {store} __mpost.shadow int 1 run compute default integer {P.List("add", Sc("shade"), "-2147483648")}");
        var bytes = new List<(string key, string from, int shift)>
        {
            ("t0", "ink", 16), ("t1", "ink", 8), ("t2", "ink", 0), ("q1", "seq", 8), ("q2", "seq", 0), ("x0", "check", 16), ("x1", "check", 8), ("x2", "check", 0),
        };
        foreach (var (key, from, shift) in bytes)
            encode.Add($"execute store result storage {store} __mpost.{key} int 1 run compute default integer {P.Bin("floor_mod", Shr(from, shift), "256")}");
        encode.Add($"function {MpFn("hex")} with storage {store} __mpost");
        var hex = Fn("hex");
        foreach (var (key, _, _) in bytes) hex.Add($"$data modify storage {store} __mpost.{key} set from storage {store} __mpostHex[$({key})]");
    }

    // ---------------------------------------------------------------- resource pack

    void MPostFiles(SyntaxNode at)
    {
        if (pack.PostEffects.ContainsKey($"{ns}:mpost_read")) return;
        var span = at.GetLocation().GetMappedLineSpan();
        void Put(string path, string text) => pack.ResourceFiles[$"assets/{ns}/shaders/{path}"] = Encoding.UTF8.GetBytes(text.Replace("\r\n", "\n"));
        Put("include/mpost.glsl", MPostGlsl.Include);
        Put("post/mpost_read.fsh", MPostGlsl.Read);
        Put("post/mpost_take.fsh", MPostGlsl.Take);
        Put("post/mpost_clean.fsh", MPostGlsl.Clean);
        var read = new FxPass { Fragment = $"{ns}:post/mpost_read", Output = "screen" };
        read.Inputs.Add(FxIn("Scene", "minecraft:main"));
        pack.PostEffects[$"{ns}:mpost_read"] = new PostEffectOut(FxJson([("screen", new())], [read, FxBlit("screen", "minecraft:main")]), span.Path, span.StartLinePosition.Line + 1, span.StartLinePosition.Character + 1);
    }

    static Dictionary<string, object> FxIn(string sampler, string target) => new() { ["sampler_name"] = sampler, ["target"] = target };

    static FxPass FxBlit(string from, string to)
    {
        var p = new FxPass { Fragment = "minecraft:post/blit", Output = to };
        p.Inputs.Add(FxIn("In", from));
        p.Uniforms.Add(("BlitConfig", [("ColorModulate", "vec4", new object[] { 1.0, 1.0, 1.0, 1.0 })]));
        return p;
    }

    /// fx.MPostData(name): the persistent target "name" (16 × 1) with the last words of every lane
    void FxMPostData(InvocationExpressionSyntax inv, string name, List<(string name, Dictionary<string, object> props)> targets, List<FxPass> passes)
    {
        MPostFiles(inv);
        string next = name + "_next", screen = name + "_screen";
        foreach (var t in new[] { name, next, screen })
            if (targets.Any(x => x.name == t)) throw new UnsupportedException(inv, $"The target '{t}' is declared twice.");
        targets.Add((name, new() { ["width"] = 16, ["height"] = 1, ["persistent"] = true }));
        targets.Add((next, new() { ["width"] = 16, ["height"] = 1 }));
        targets.Add((screen, new()));
        var take = new FxPass { Fragment = $"{ns}:post/mpost_take", Output = next };
        take.Inputs.Add(FxIn("Scene", "minecraft:main"));
        take.Inputs.Add(FxIn("Old", name));
        var clean = new FxPass { Fragment = $"{ns}:post/mpost_clean", Output = screen };
        clean.Inputs.Add(FxIn("Scene", "minecraft:main"));
        passes.AddRange([take, FxBlit(next, name), clean, FxBlit(screen, "minecraft:main")]);
    }
}

/// The shaders MPostLib writes into the project's resource pack.
static class MPostGlsl
{
    const string Head = """
        #version 330
        #extension GL_ARB_separate_shader_objects : require
        // Generated by MC# (MPostLib). Works together with M-POST (https://github.com/HO-RIZON/M-POST); contains none of its files.

        """;

    /// bytes of a pixel, and the pixels beside the bus: a mark, then two words for each of the eight lanes
    const string Common = """
        const int CARRY_Y = 73;
        const uvec4 CARRY_MARK = uvec4(77, 67, 35, 163);
        uvec4 bytesAt(sampler2D s, int x, int y) { return uvec4(round(texelFetch(s, ivec2(x, y), 0) * 255.0)); }
        bool carrying(sampler2D s) { return textureSize(s, 0).x > 16 && textureSize(s, 0).y > CARRY_Y + 1 && bytesAt(s, 0, CARRY_Y) == CARRY_MARK; }

        """;

    public const string Include = """
        // Generated by MC# (MPostLib): the numbers of MPost.Send(lane, a, b, c) in a target filled by fx.MPostData(...).

        // false until something arrived on the lane
        bool mpostReady(sampler2D data, int lane) {
            return texelFetch(data, ivec2(2 * lane, 0), 0).a > 0.5;
        }

        // a, b and c, each 0 - 65535
        ivec3 mpost(sampler2D data, int lane) {
            ivec4 ink = ivec4(round(texelFetch(data, ivec2(2 * lane, 0), 0) * 255.0));
            ivec4 shade = ivec4(round(texelFetch(data, ivec2(2 * lane + 1, 0), 0) * 255.0));
            return ivec3(ink.r * 256 + ink.g, ink.b * 256 + shade.r, shade.g * 256 + shade.b);
        }

        """;

    public const string Read = Head + "uniform sampler2D SceneSampler;\n" + Common + """
        layout(location = 0) in vec2 texCoord;
        layout(location = 0) out vec4 fragColor;

        // M-POST's bus: row 0 has a header pixel and 16 pixels for each of 9 participants, data windows are above it
        const int PEERS = 9;
        const uvec4 BUS_OPEN = uvec4(77, 80, 1, 161);
        const uint RECEIVER_KEY = 2u, FIRST_LANE_KEY = 5u, STATE_READY = 2u;
        uvec4 field(int peer, int n) { return bytesAt(SceneSampler, 1 + 16 * peer + n, 0); }

        uint fnv(uint h, uvec4 w) {
            for (int i = 0; i < 4; ++i) h = (h ^ w[i]) * 16777619u;
            return h;
        }

        void main() {
            ivec2 size = textureSize(SceneSampler, 0), at = ivec2(texCoord * vec2(size));
            fragColor = texelFetch(SceneSampler, at, 0);
            if (at.y != CARRY_Y || at.x > 16 || size.x < 158 || size.y <= CARRY_Y + 1) return;
            if (bytesAt(SceneSampler, 0, 0) != BUS_OPEN) return;
            if (at.x == 0) { fragColor = vec4(CARRY_MARK) / 255.0; return; }
            fragColor = vec4(0.0);

            int lane = (at.x - 1) / 2, word = (at.x - 1) % 2, from = -1, to = -1;
            uint session = field(0, 11).r;
            for (int p = 0; p < PEERS; ++p) {
                uvec4 owner = field(p, 10);
                if (owner == uvec4(FIRST_LANE_KEY + uint(lane), session, 0, 0)) from = p;
                if (owner == uvec4(RECEIVER_KEY, session, 0, 0)) to = p;
            }
            if (from < 0 || to < 0) return;
            uvec4 state = field(from, 0);
            // a complete transfer of two words for the receiver
            if (state.r != STATE_READY || state.b != uint(to) || field(from, 2).ba != uvec2(1, 0) || field(from, 3).ba != uvec2(0)) return;
            int y = 1 + 4 * (PEERS + from);
            uvec4 w0 = bytesAt(SceneSampler, 0, y), w1 = bytesAt(SceneSampler, 1, y);
            uint h = fnv(fnv(2166136261u, w0), w1);
            if (field(from, 13) != (uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u)) return;
            fragColor = vec4(word == 0 ? w0 : w1) / 255.0;
        }

        """;

    public const string Take = Head + "uniform sampler2D SceneSampler;\nuniform sampler2D OldSampler;\n" + Common + """
        layout(location = 0) in vec2 texCoord;
        layout(location = 0) out vec4 fragColor;

        // new words where there are some, the old ones otherwise
        void main() {
            int x = int(texCoord.x * 16.0);
            fragColor = texelFetch(OldSampler, ivec2(x, 0), 0);
            if (carrying(SceneSampler) && bytesAt(SceneSampler, 1 + x, CARRY_Y).a == 255u)
                fragColor = texelFetch(SceneSampler, ivec2(1 + x, CARRY_Y), 0);
        }

        """;

    public const string Clean = Head + "uniform sampler2D SceneSampler;\n" + Common + """
        layout(location = 0) in vec2 texCoord;
        layout(location = 0) out vec4 fragColor;

        // the picture without the carrier pixels: each takes the colour of the pixel above it
        void main() {
            ivec2 at = ivec2(texCoord * vec2(textureSize(SceneSampler, 0)));
            if (at.y == CARRY_Y && at.x <= 16 && carrying(SceneSampler)) at.y += 1;
            fragColor = texelFetch(SceneSampler, at, 0);
        }

        """;
}
