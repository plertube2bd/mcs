using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Mcs.Compiler;

/// CoordLib (Spherical, Position32, Position64): the parts its MC# source (CoordLib.cs) cannot express — reading a
/// position from the world, turning coordinates back into a Position, and exact constants.
public sealed partial class Codegen
{
    ObjVar? coordOf32, coordOf64;     // where Position32.Of / Position64.Of leave their result
    bool usesCoordRead;

    static bool IsCoordType(ITypeSymbol? t) => t is { Name: "Coord32" or "Coord64" or "Position32" or "Position64" } && t.ContainingNamespace?.ToDisplayString() == "CoordLib";

    /// Methods of CoordLib are compiled on first use, like generic instances.
    FnInfo? CoordLibFn(IMethodSymbol m)
    {
        if (m.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not MethodDeclarationSyntax decl || decl.SyntaxTree.FilePath != CoordLib.FileName) return null;
        if (instances.TryGetValue(m, out var f)) return f;
        f = MakeFn(m, decl);
        instances[m] = f;
        pendingFns.Enqueue(f);
        return f;
    }

    Operand? EmitCoord(string name, InvocationExpressionSyntax inv)
    {
        var arg = inv.ArgumentList.Arguments[0].Expression;
        switch (name)
        {
            case "coord.raw": return EvalNum(arg, Kind(cur.Model.GetTypeInfo(arg).ConvertedType));
            case "coord.unraw": return EvalNum(arg, VK.Int);
            case "coord.sin":
                SetHolder(MH("a"), EvalNum(arg, VK.Int));
                Emit($"function {MathFn("sinp")}");
                return new ScoreOp(ToTemp(new ScoreOp(MH("r"))));
            case "coord.of": EmitCoordRead(inv, arg); return null;
        }
        throw new UnsupportedException(inv, $"Cannot use '{name}' here.");
    }

    // ================================================================ world → coordinates
    ObjVar CoordResult(InvocationExpressionSyntax inv)
    {
        var t = (INamedTypeSymbol)cur.Model.GetTypeInfo(inv).Type!;
        return t.Name == "Position64" ? coordOf64 ??= AllocObj(t, "$__coord.of64", inv) : coordOf32 ??= AllocObj(t, "$__coord.of32", inv);
    }

    static string FieldHolder(ObjVar axis, string field) => ((ScoreVar)axis.Fields[field]).Holder;

    void EmitCoordRead(InvocationExpressionSyntax inv, ExpressionSyntax arg)
    {
        var res = CoordResult(inv);
        var p = EvalPos(arg);
        string[] coords = [p.X, p.Y, p.Z];
        if (p.Prefix.Length == 0 && p.Args.Length == 0 && p.IsAbsolute && coords.All(c => !c.StartsWith('^')))
        {
            // constants: like the commands, whole x and z mean the middle of the block
            for (int i = 0; i < 3; i++)
            {
                decimal v = decimal.Parse(coords[i], CultureInfo.InvariantCulture);
                if (i != 1 && !coords[i].Contains('.')) v += 0.5m;
                SetAxis((ObjVar)res.Fields["XYZ"[i].ToString()], v, arg);
            }
            return;
        }
        usesCoordRead = true;
        // a marker takes the position, whatever it is relative to; its own coordinates can then be read
        for (int i = 0; i < 3; i++) { Emit($"scoreboard players set {MH("w" + i)} 0"); Emit($"scoreboard players set {MH("f" + i)} 0"); }
        EmitCmd($"execute {(PosContext(p) is { Length: > 0 } ctx ? ctx + " " : "")}summon minecraft:marker run function {ns}:__coord/read", inv, p);
        for (int i = 0; i < 3; i++)
        {
            var axis = (ObjVar)res.Fields["XYZ"[i].ToString()];
            string w = MH("w" + i);
            Emit($"scoreboard players operation {FieldHolder(axis, axis.Type.Name == "Coord64" ? "Lo" : "Whole")} = {w}");
            Emit($"scoreboard players operation {FieldHolder(axis, "Frac")} = {MH("f" + i)}");
            if (axis.Type.Name != "Coord64") continue;
            string hi = FieldHolder(axis, "Hi");
            Emit($"scoreboard players set {hi} 0");
            Emit($"execute if score {w} matches ..-1 run scoreboard players set {hi} -1");
        }
    }

    void FinishCoord()
    {
        if (!usesCoordRead) return;
        // The fraction is rounded to 1/1000 (a double holds 29999971.007 as …0.00699999993): floor(Pos × 2000), then halved.
        // Pos × 2000 only fits in a score up to ±1073741: further out the marker is first moved closer by whole
        // blocks (exact in doubles), which keeps the fraction. k = whole blocks after the move.
        string W(int i) => MH("w" + i);
        string F(int i) => MH("f" + i);
        string K(int i) => MH("k" + i);
        var read = new List<string>();
        for (int i = 0; i < 3; i++) read.Add($"execute store result score {W(i)} run data get entity @s Pos[{i}] 1");
        for (int i = 0; i < 3; i++) read.Add($"scoreboard players operation {K(i)} = {W(i)}");
        foreach (int i in new[] { 0, 2 }) read.Add($"execute unless score {W(i)} matches -1048576..1048575 run function {ns}:__coord/near_{"xyz"[i]}");
        for (int i = 0; i < 3; i++)
        {
            read.Add($"execute store result score {F(i)} run data get entity @s Pos[{i}] {2 * Scale}");
            read.Add($"scoreboard players add {F(i)} 1");
            read.Add($"scoreboard players operation {F(i)} /= {ConstHolder(2)}");
            read.Add($"scoreboard players operation {K(i)} *= {ConstHolder(Scale)}");
            read.Add($"scoreboard players operation {F(i)} -= {K(i)}");
            read.Add($"execute if score {F(i)} matches {Scale}.. run scoreboard players add {W(i)} 1");
            read.Add($"execute if score {F(i)} matches {Scale}.. run scoreboard players set {F(i)} 0");
        }
        read.Add("kill @s");
        pack.Functions[$"{ns}:__coord/read"] = read;
        foreach (int i in new[] { 0, 2 })
        {
            string k = K(i);
            var near = new List<string>();
            for (int s = 1 << 24; s >= 1 << 20; s >>= 1)
                foreach (bool neg in new[] { false, true })
                {
                    string range = neg ? $"..-{s}" : $"{s}..", move = neg ? $"~{s}" : $"~-{s}";
                    near.Add($"execute if score {k} matches {range} at @s run tp @s {(i == 0 ? $"{move} ~ ~" : $"~ ~ {move}")}");
                    near.Add($"execute if score {k} matches {range} run scoreboard players {(neg ? "add" : "remove")} {k} {s}");
                }
            pack.Functions[$"{ns}:__coord/near_{"xyz"[i]}"] = near;
        }
    }

    // ================================================================ coordinates → Position
    /// p.ToPosition(): whole blocks first, then the fraction as a relative offset, so no sign or digit has to be assembled.
    /// p.ToBlock(): the whole blocks as absolute coordinates.
    Pos CoordPos(InvocationExpressionSyntax inv, bool block)
    {
        var o = inv.Expression is MemberAccessExpressionSyntax ma ? GetObj(ma.Expression) : cur.ThisObj ?? throw new UnsupportedException(inv, "No object here.");
        var args = new List<(string, Operand, VK)>();
        string[] w = new string[3], f = new string[3];
        for (int i = 0; i < 3; i++)
        {
            var axis = (ObjVar)o.Fields["XYZ"[i].ToString()];
            string whole;
            if (axis.Type.Name == "Coord64")
            {
                // out of the int range: a coordinate no command accepts
                string lo = FieldHolder(axis, "Lo"), hi = FieldHolder(axis, "Hi");
                whole = Temp();
                Emit($"scoreboard players set {whole} 2147483647");
                Emit($"execute if score {hi} matches 0 if score {lo} matches 0.. run scoreboard players operation {whole} = {lo}");
                Emit($"execute if score {hi} matches -1 if score {lo} matches ..-1 run scoreboard players operation {whole} = {lo}");
            }
            else whole = FieldHolder(axis, "Whole");
            string n = $"p{refCounter++}";
            args.Add((n, new ScoreOp(whole), VK.Int));
            w[i] = $"$({n})";
            if (block) continue;
            n = $"p{refCounter++}";
            args.Add((n, new ScoreOp(FieldHolder(axis, "Frac")), VK.Fixed));
            f[i] = $"~$({n})";
        }
        return block ? new Pos("", w[0], w[1], w[2]) { Args = args.ToArray() }
            : new Pos($"positioned {w[0]}.0 {w[1]}.0 {w[2]}.0 positioned {f[0]} {f[1]} {f[2]}", "~", "~", "~") { Args = args.ToArray(), Fixed = true };
    }

    /// pos.OffsetSpherical(…): the game does the trigonometry (rotated … positioned ^ ^ ^r).
    Pos SphericalPos(InvocationExpressionSyntax inv)
    {
        var p = EvalPos(((MemberAccessExpressionSyntax)inv.Expression).Expression);
        var a = inv.ArgumentList.Arguments;
        Operand r, yaw, pitch;
        if (a.Count == 1)
        {
            var s = GetObj(a[0].Expression);
            Operand Field(string n) => new ScoreOp(((ScoreVar)s.Fields[n]).Holder);
            (r, yaw, pitch) = (Field("Radius"), Field("Yaw"), Field("Pitch"));
        }
        else
        {
            var op = (Microsoft.CodeAnalysis.Operations.IInvocationOperation)cur.Model.GetOperation(inv)!;   // by name or position
            ExpressionSyntax E(string n) => (ExpressionSyntax)op.Arguments.First(x => x.Parameter!.Name == n).Value.Syntax;
            (r, yaw, pitch) = (EvalNum(E("radius"), VK.Fixed), EvalNum(E("yaw"), VK.Double), EvalNum(E("pitch"), VK.Double));
        }
        var args = p.Args.ToList();
        string Num(Operand op, VK k)
        {
            if (op is ConstOp c) return Fmt(c.Value / (double)ScaleOf(k));
            string n = $"p{refCounter++}";
            args.Add((n, op, k));
            return $"$({n})";
        }
        // "positioned" also takes an "anchored eyes" back, which ^ ^ ^ would start from
        string ctx = $"{p.ExecPrefix}positioned {p.Coords} rotated {Num(yaw, VK.Double)} {Num(pitch, VK.Double)} positioned ^ ^ ^{Num(r, VK.Fixed)}";
        return new Pos(ctx, "~", "~", "~") { Args = args.ToArray(), Fixed = p.Fixed || p.Prefix.Length == 0 && p.IsAbsolute };
    }

    // ================================================================ constructors
    /// new Position32(29999999.125, y, 0), new Coord64(9000000000000L): every axis is set from its own argument, constants
    /// exactly and run-time values in their own type, because one parameter type (Milli, Q16, 32-bit long) for all of
    /// them could not carry the others.
    bool ConstructCoord(ObjVar target, IMethodSymbol ctor, BaseObjectCreationExpressionSyntax oc)
    {
        if (!IsCoordType(target.Type) || oc.ArgumentList is not { Arguments: { Count: > 0 } args }) return false;
        // values first: they may read the object being replaced
        var vals = new Dictionary<string, (decimal? c, Operand? op, VK kind, SyntaxNode at)>();
        for (int i = 0; i < args.Count; i++)
        {
            var e = args[i].Expression;
            var c = CoordConst(e);
            var k = Kind(cur.Model.GetTypeInfo(e).Type);
            vals[ParamOf(ctor, args, i).Name] = c != null ? (c, null, k, e) : (null, new ScoreOp(ToTemp(EvalNum(e, k))), k, e);
        }
        void Set(ObjVar axis, (decimal? c, Operand? op, VK kind, SyntaxNode at) v)
        {
            if (v.c is decimal c) SetAxis(axis, c, v.at); else SetAxis(axis, ((ScoreOp)v.op!).Holder, v.kind);
        }
        if (target.Type.Name.StartsWith("Position"))
            foreach (string n in new[] { "x", "y", "z" }) Set((ObjVar)target.Fields[n.ToUpperInvariant()], vals[n]);
        else if (!vals.TryGetValue("add", out var add)) Set(target, vals.Values.First());
        else if (vals["whole"].c is decimal w && add.c is decimal a) SetAxis(target, w + a, oc);
        else
        {
            Set(target, vals["whole"]);
            // + a Milli: the fraction is still 0, so only its whole blocks can carry
            string h = add.c is decimal ac ? ToTemp(new ConstOp(CoordMilli(ac, add.at))) : ((ScoreOp)Convert(add.op!, add.kind, VK.Fixed, oc)).Holder;
            string t = ToTemp(new ScoreOp(h));
            Emit($"scoreboard players operation {t} /= {ConstHolder(Scale)}");
            Emit($"scoreboard players operation {FieldHolder(target, "Frac")} = {h}");
            Emit($"scoreboard players operation {FieldHolder(target, "Frac")} %= {ConstHolder(Scale)}");
            if (target.Type.Name == "Coord32") { Emit($"scoreboard players operation {FieldHolder(target, "Whole")} += {t}"); return true; }
            string lo = FieldHolder(target, "Lo"), hi = FieldHolder(target, "Hi");
            Emit($"scoreboard players operation {lo} += {t}");
            Emit($"execute if score {t} matches ..-1 run scoreboard players remove {hi} 1");
            // unsigned lo < t: the addition carried
            string l = ToTemp(new ScoreOp(lo));
            Emit($"scoreboard players operation {l} += {ConstHolder(int.MinValue)}");
            Emit($"scoreboard players operation {t} += {ConstHolder(int.MinValue)}");
            Emit($"execute if score {l} < {t} run scoreboard players add {hi} 1");
        }
        return true;
    }

    /// A numeric constant, exact to 1/1000 (null: not a constant).
    decimal? CoordConst(ExpressionSyntax e)
    {
        if (cur.Model.GetConstantValue(e) is not { HasValue: true, Value: { } v } || v is bool or string) return null;
        if (v is char ch) return ch;
        if (v is not (double or float)) return System.Convert.ToDecimal(v, CultureInfo.InvariantCulture);
        double d = System.Convert.ToDouble(v, CultureInfo.InvariantCulture);
        if (!(Math.Abs(d) < 1e19)) throw new UnsupportedException(e, "This coordinate is out of range.");
        return Math.Round((decimal)d, 3);   // (decimal)double keeps 15 digits
    }

    static int CoordMilli(decimal v, SyntaxNode at) => Math.Abs(v) <= int.MaxValue / 1000m ? (int)(v * Scale)
        : throw new UnsupportedException(at, "This value does not fit in a Milli (±2147483.647). Add a coordinate instead: p.X.Add(new Coord64(5000000000L)), or whole blocks as ints on every axis.");

    /// Constants passed to the Milli parameters of CoordLib must fit (they would be cut off silently).
    void CheckCoordArgs(IMethodSymbol sym, SeparatedSyntaxList<ArgumentSyntax> args)
    {
        if (sym.ContainingNamespace?.ToDisplayString() != "CoordLib" || cur.Model.SyntaxTree.FilePath == CoordLib.FileName) return;
        for (int i = 0; i < args.Count; i++)
        {
            var k = Kind(ParamOf(sym, args, i).Type);
            if (!IsFrac(k) || CoordConst(args[i].Expression) is not decimal v) continue;
            if (k == VK.Fixed) CoordMilli(v, args[i]);
            else if (Math.Abs(v) >= 32768) throw new UnsupportedException(args[i], "This value does not fit in a Q16 (±32768).");
        }
    }

    /// Sets an axis from a run-time value (raw score) of kind k.
    void SetAxis(ObjVar axis, string h, VK k)
    {
        bool wide = axis.Type.Name == "Coord64";
        string w = FieldHolder(axis, wide ? "Lo" : "Whole"), f = FieldHolder(axis, "Frac");
        Emit($"scoreboard players operation {w} = {h}");
        if (IsFrac(k))
        {
            Emit($"scoreboard players operation {w} /= {ConstHolder(ScaleOf(k))}");
            Emit($"scoreboard players operation {f} = {h}");
            Emit($"scoreboard players operation {f} %= {ConstHolder(ScaleOf(k))}");
            if (k == VK.Double)
            {
                Emit($"scoreboard players operation {f} *= {ConstHolder(Scale)}");
                Emit($"scoreboard players operation {f} /= {ConstHolder(DScale)}");
            }
        }
        else Emit($"scoreboard players set {f} 0");
        if (!wide) return;
        Emit($"scoreboard players set {FieldHolder(axis, "Hi")} 0");
        Emit($"execute if score {w} matches ..-1 run scoreboard players set {FieldHolder(axis, "Hi")} -1");
    }

    void SetAxis(ObjVar axis, decimal v, SyntaxNode at)
    {
        decimal whole = Math.Floor(v);
        int frac = (int)((v - whole) * Scale);
        if (axis.Type.Name == "Coord64")
        {
            if (whole is < long.MinValue or > long.MaxValue) throw new UnsupportedException(at, "This coordinate is out of the int64 range.");
            long l = (long)whole;
            Emit($"scoreboard players set {FieldHolder(axis, "Hi")} {(int)(l >> 32)}");
            Emit($"scoreboard players set {FieldHolder(axis, "Lo")} {unchecked((int)l)}");
        }
        else
        {
            if (whole is < int.MinValue or > int.MaxValue) throw new UnsupportedException(at, "This coordinate is out of the int32 range: use Position64 / Coord64.");
            Emit($"scoreboard players set {FieldHolder(axis, "Whole")} {(int)whole}");
        }
        Emit($"scoreboard players set {FieldHolder(axis, "Frac")} {frac}");
    }
}
