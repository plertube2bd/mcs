using System.Globalization;
using System.Text.RegularExpressions;

namespace Mcs.Compiler;

/// The style sheet of a VirtualInventory (InventoryLib), read when compiling.
///
/// The elements are fixed: #hotbar and the grid (#id) contain .slot, and .slot contains .count; #message is the text above.
/// A slot can be :selected, :empty and :grabbed.
/// Everything that would do nothing is an error with its line, so a typo does not stay unnoticed.
sealed class InvCss
{
    public sealed class Error(string file, int line, string message) : Exception(message)
    {
        public Diag Diag { get; } = new(file, line, 1, message);
    }

    public readonly record struct Rgba(byte R, byte G, byte B, byte A);

    public enum El { Hotbar, Grid, Message, Slot, Count }

    /// Which slot is meant: its state, and the part of the inventory it is in.
    public readonly record struct State(El In, bool Selected = false, bool Empty = false, bool Grabbed = false);

    sealed record Rule(El Target, El? In, bool Selected, bool Empty, bool Grabbed, int Weight, int Order, Dictionary<string, (string Value, int Line)> Props);

    static readonly Dictionary<El, string[]> Allowed = new()
    {
        [El.Hotbar] = ["bottom", "gap", "padding", "background-color", "border-width", "border-color", "border-radius", "opacity"],
        [El.Grid] = ["bottom", "gap", "padding", "background-color", "border-width", "border-color", "border-radius", "opacity"],
        [El.Message] = ["color"],
        [El.Slot] = ["width", "height", "background-color", "border-width", "border-color", "border-radius", "opacity"],
        [El.Count] = ["color"],
    };
    static readonly HashSet<string> Known = [.. Allowed.Values.SelectMany(x => x), "background", "border", "border-style"];

    const string Defaults = """
        #hotbar { bottom: 1px; gap: 2px; padding: 0; background: transparent; border: 0 solid black; border-radius: 0; opacity: 1; }
        .slot { width: 20px; height: 20px; background: #00000090; border: 1px solid #8b8b8b; border-radius: 0; opacity: 1; }
        .slot:selected { border-color: white; }
        .count { color: white; }
        #message { color: white; }
        """;
    const string GridDefaults = """
        #grid { bottom: auto; gap: 2px; padding: 4px; background: #00000070; border: 0 solid black; border-radius: 0; opacity: 1; }
        .slot:grabbed { background: #ffffff50; }
        """;

    readonly List<Rule> rules = new();
    readonly Dictionary<string, string> vars = new();
    string file = "";
    string? grid;

    /// grid: the id of the .Grid(…) of the inventory
    public static InvCss Load(string? path, string? grid)
    {
        var css = new InvCss { grid = "grid" };
        css.Parse("default style", Defaults + (grid == null ? "" : GridDefaults));
        css.grid = grid;
        if (path != null) css.Parse(path, File.ReadAllText(path));
        return css;
    }

    // ---------------------------------------------------------------- parsing
    void Parse(string name, string text)
    {
        file = name;
        text = Regex.Replace(text, @"/\*.*?\*/", m => new string('\n', m.Value.Count(c => c == '\n')), RegexOptions.Singleline);
        int LineAt(int i) => 1 + text.AsSpan(0, i).Count('\n');
        var blocks = new List<(string Sel, int SelLine, List<(string Key, string Value, int Line)> Decls)>();
        int at = 0;
        while (true)
        {
            while (at < text.Length && char.IsWhiteSpace(text[at])) at++;
            if (at >= text.Length) break;
            int start = at, line = LineAt(at);
            if (text[at] == '@') throw new Error(file, line, $"{Regex.Match(text[at..], @"^@[\w-]*").Value} rules are not supported.");
            int open = text.IndexOf('{', at);
            if (open < 0) throw new Error(file, line, "Expected '{' after the selector.");
            int close = text.IndexOf('}', open);
            if (close < 0) throw new Error(file, LineAt(open), "This '{' is never closed.");
            if (text.IndexOf('{', open + 1) is var inner && inner >= 0 && inner < close) throw new Error(file, LineAt(inner), "Unexpected '{': a rule before it is not closed (nested rules are not supported).");
            var decls = new List<(string, string, int)>();
            int p = open + 1;
            foreach (var part in text[(open + 1)..close].Split(';'))
            {
                int lead = part.Length - part.TrimStart().Length;
                string d = part.Trim();
                int dl = LineAt(Math.Min(p + lead, text.Length));
                p += part.Length + 1;
                if (d.Length == 0) continue;
                int colon = d.IndexOf(':');
                if (colon <= 0) throw new Error(file, dl, $"Expected 'property: value;', found '{d}'.");
                string key = d[..colon].Trim(), value = d[(colon + 1)..].Trim();
                if (value.Length == 0) throw new Error(file, dl, $"{key} has no value.");
                if (value.Contains('\n')) throw new Error(file, dl, $"The value of {key} goes over several lines: is a ';' missing?");
                decls.Add((key.StartsWith("--") ? key : key.ToLowerInvariant(), value, dl));
            }
            blocks.Add((text[start..open].Trim(), line, decls));
            at = close + 1;
        }

        // custom properties first: they can be used above the place where they are set
        foreach (var (sel, _, decls) in blocks)
            foreach (var (key, value, line) in decls)
                if (key.StartsWith("--"))
                {
                    if (sel != ":root") throw new Error(file, line, $"{key}: custom properties can only be set in :root.");
                    vars[key] = value;
                }
        foreach (var (sel, selLine, decls) in blocks)
        {
            if (sel == ":root")
            {
                if (decls.FirstOrDefault(d => !d.Key.StartsWith("--")) is { Key: { } k } bad) throw new Error(file, bad.Line, $"{k}: :root can only have custom properties (--name).");
                continue;
            }
            foreach (var one in sel.Split(','))
            {
                var (el, inside, st, weight) = Selector(one.Trim(), selLine);
                var props = new Dictionary<string, (string, int)>();
                foreach (var (key, value, line) in decls) Declare(el, key, Substitute(value, line, 0), line, props);
                rules.Add(new Rule(el, inside, st.Selected, st.Empty, st.Grabbed, weight, rules.Count, props));
            }
        }
    }

    string Name(El el) => el switch { El.Hotbar => "#hotbar", El.Grid => "#" + grid, El.Message => "#message", El.Slot => ".slot", _ => ".count" };

    (El, El? In, State, int Weight) Selector(string sel, int line)
    {
        bool selected = false, empty = false, grabbed = false;
        El? inside = null;
        string parts = $":root, #hotbar, {(grid == null ? "" : $"#{grid}, ")}#message, .slot (with :selected, :empty{(grid == null ? "" : ", :grabbed")}) and .count";
        int weight = 0;
        El? last = null;
        foreach (var part in Regex.Split(sel, @"\s*>\s*|\s+"))
        {
            var m = Regex.Match(part, @"^([#.][\w-]+)((?::[a-z-]+)*)$");
            var found = Enum.GetValues<El>().Where(e => m.Success && (e != El.Grid || grid != null) && Name(e) == m.Groups[1].Value).ToList();
            if (found.Count == 0) throw new Error(file, line, $"Unknown selector '{(part.Length == 0 ? sel : part)}'. There are {parts}.");
            var el = found[0];
            if (last != null && (last == El.Message || el < El.Slot || last >= el)) throw new Error(file, line, $"'{sel}' matches nothing: {(grid == null ? "#hotbar contains" : $"#hotbar and #{grid} contain")} .slot, and .slot contains .count.");
            last = el;
            if (el is El.Hotbar or El.Grid) inside = el;
            weight += el < El.Slot ? 100 : 1;
            foreach (var pseudo in m.Groups[2].Value.Split(':', StringSplitOptions.RemoveEmptyEntries))
            {
                if (el != El.Slot || !(pseudo is "selected" or "empty" || pseudo == "grabbed" && grid != null))
                    throw new Error(file, line, $"Unknown state ':{pseudo}' of {m.Groups[1].Value}: .slot has :selected{(grid == null ? " and :empty" : ", :empty and :grabbed")}.");
                if (pseudo == "selected") selected = true; else if (pseudo == "empty") empty = true; else grabbed = true;
                weight++;
            }
        }
        return (last!.Value, last < El.Slot ? null : inside, new State(default, selected, empty, grabbed), weight);
    }

    string Substitute(string value, int line, int depth)
    {
        if (depth > 20) throw new Error(file, line, "The custom properties refer to each other in a circle.");
        return Regex.Replace(value, @"var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)", m =>
            vars.TryGetValue(m.Groups[1].Value, out var v) ? Substitute(v, line, depth + 1)
            : m.Groups[2].Success ? Substitute(m.Groups[2].Value.Trim(), line, depth + 1)
            : throw new Error(file, line, $"{m.Groups[1].Value} is not set in :root."));
    }

    void Declare(El el, string key, string value, int line, Dictionary<string, (string, int)> props)
    {
        if (!Known.Contains(key))
            throw new Error(file, line, $"{key} is not supported" + (Friendly.Closest(key, Known.ToList()) is { } c ? $". Did you mean {c}?" : $". Supported: {string.Join(", ", Known.Order())}."));
        void Set(string k, string v)
        {
            if (!Allowed[el].Contains(k))
                throw new Error(file, line, $"{key} has no effect on {Name(el)}: it takes {string.Join(", ", Allowed[el])}.");
            if (k is "color" or "background-color" or "border-color") Color(v, line);
            else if (k == "opacity") Fraction(v, line);
            else if (k == "bottom" && v == "auto" && el == El.Grid) { }       // right above the hotbar
            else Pixels(k, v, line);
            props[k] = (v, line);
        }
        switch (key)
        {
            case "background": Set("background-color", value); break;
            case "border-style":
                if (value == "none") Set("border-width", "0");
                else if (value != "solid") throw new Error(file, line, $"border-style: {value} is not supported (solid, none).");
                break;
            case "border":
            {
                string width = "1px";
                string? color = null;
                foreach (var part in Regex.Split(value, @"\s+(?![^(]*\))"))
                    if (part == "none") width = "0";
                    else if (part == "solid") { }
                    else if (char.IsDigit(part[0])) width = part;
                    else color = color == null ? part : throw new Error(file, line, $"border: expected a width, solid and a colour, found '{value}'.");
                Set("border-width", width);
                if (color != null) Set("border-color", color);
                break;
            }
            default: Set(key, value); break;
        }
    }

    int Pixels(string key, string v, int line)
    {
        var m = Regex.Match(v, @"^(\d+)(px)?$");
        if (!m.Success || !m.Groups[2].Success && m.Groups[1].Value.Any(c => c != '0') || !int.TryParse(m.Groups[1].Value, out int n) || n > 256)
            throw new Error(file, line, $"{key}: expected whole pixels from 0px to 256px, found '{v}'.");
        return n;
    }

    double Fraction(string v, int line) =>
        double.TryParse(v, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out double d) && d <= 1 ? d : throw new Error(file, line, $"opacity: expected a number from 0 to 1, found '{v}'.");

    Rgba Color(string v, int line)
    {
        Error Bad() => new(file, line, $"'{v}' is not a colour. Use a name, #rgb, #rrggbb, #rrggbbaa, rgb(…) or rgba(…).");
        string s = v.ToLowerInvariant();
        if (s == "transparent") return default;
        if (s.StartsWith('#'))
        {
            string h = s[1..];
            if (h.Length is 3 or 4) h = string.Concat(h.Select(c => $"{c}{c}"));
            if (h.Length == 6) h += "ff";
            if (h.Length != 8 || !uint.TryParse(h, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out uint n)) throw Bad();
            return new((byte)(n >> 24), (byte)(n >> 16), (byte)(n >> 8), (byte)n);
        }
        var m = Regex.Match(s, @"^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*(\d*\.?\d+)(%?)\s*)?\)$");
        if (m.Success)
        {
            int C(int i) => int.Parse(m.Groups[i].Value, CultureInfo.InvariantCulture) is var x and <= 255 ? x : throw Bad();
            double a = m.Groups[4].Success ? double.Parse(m.Groups[4].Value, CultureInfo.InvariantCulture) / (m.Groups[5].Value == "%" ? 100 : 1) : 1;
            if (a > 1) throw Bad();
            return new((byte)C(1), (byte)C(2), (byte)C(3), (byte)Math.Round(a * 255));
        }
        var named = Regex.IsMatch(s, "^[a-z]+$") ? System.Drawing.Color.FromName(s) : default;
        if (!named.IsKnownColor || named.IsSystemColor) throw Bad();
        return new(named.R, named.G, named.B, 255);
    }

    // ---------------------------------------------------------------- computed values
    (string Value, int Line) Get(El el, string key, State s = default) =>
        rules.Where(r => r.Target == el && (r.In == null || r.In == s.In) && (!r.Selected || s.Selected) && (!r.Empty || s.Empty) && (!r.Grabbed || s.Grabbed) && r.Props.ContainsKey(key))
            .OrderBy(r => r.Weight).ThenBy(r => r.Order).Last().Props[key];

    public sealed record Box(Rgba Background, int BorderWidth, Rgba BorderColor, int Radius, double Opacity);

    int Px(El el, string key, State s = default) { var (v, l) = Get(el, key, s); return Pixels(key, v, l); }
    Rgba Col(El el, string key, State s = default) { var (v, l) = Get(el, key, s); return Color(v, l); }

    Box BoxOf(El el, State s = default)
    {
        var (o, ol) = Get(el, "opacity", s);
        return new(Col(el, "background-color", s), Px(el, "border-width", s), Col(el, "border-color", s), Px(el, "border-radius", s), Fraction(o, ol));
    }

    /// Of #hotbar or the grid. Bottom is null for auto.
    public int? Bottom(El part) => Get(part, "bottom").Value == "auto" ? null : Px(part, "bottom");
    public int BottomLine(El part) => Get(part, "bottom").Line;
    public int Gap(El part) => Px(part, "gap");
    public int Padding(El part) => Px(part, "padding");
    public Box Part(El part) => BoxOf(part);
    public Box Slot(State s) => BoxOf(El.Slot, s);
    public Rgba Count(State s) => Col(El.Count, "color", s);
    public Rgba Message => Col(El.Message, "color");

    /// Width and height of a slot: the same in every state, or the row would jump.
    public (int W, int H) SlotSize(El part)
    {
        (int, int) size = (Px(El.Slot, "width", new(part)), Px(El.Slot, "height", new(part)));
        for (int i = 1; i < 8; i++)
        {
            var s = new State(part, (i & 1) != 0, (i & 2) != 0, (i & 4) != 0);
            if ((Px(El.Slot, "width", s), Px(El.Slot, "height", s)) != size)
                throw new Error(file, Math.Max(Get(El.Slot, "width", s).Line, Get(El.Slot, "height", s).Line), "A slot must have the same width and height in every state.");
        }
        return size;
    }

    public string FileName => file;
}
