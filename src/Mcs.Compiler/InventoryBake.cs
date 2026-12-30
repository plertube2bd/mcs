using System.Text;

namespace Mcs.Compiler;

/// Draws a VirtualInventory: the boxes of its style sheet, the icons and the numbers become characters of a font, and the
/// hotbar is one line of text in the action bar. Every piece is moved into place with characters of negative width, and
/// the whole line has the width 0, so the game (which centres the line) always starts in the middle of the screen.
static class InventoryBake
{
    /// GUI pixels from the bottom of the screen to where a character with ascent 0 has its top edge:
    /// the text starts 72 above the bottom, and its baseline is 7 further down.
    const int Baseline = 65;
    const int IconSize = 16;
    /// The game draws the characters of a line in order only when they are in the same 256 × 256 texture.
    const int SafeArea = 45000;

    public sealed record Icon(string? Texture, int W, int H, byte[]? Rgba);   // Texture: one of the game's, named but not copied
    /// Slots and Counts: one list per row, the hotbar first. Closed, Open: the texts of the line, with $(g<i>) and $(c<i>) for slot i.
    public sealed record Result(string Font, List<string[]> Slots, List<string[]> Counts, List<(string Text, string Font)> Closed, List<(string Text, string Font)> Open, List<(string Before, string After)> Messages, Dictionary<string, byte[]> Files, bool TooLarge);

    static readonly string[] Digits =
    [
        "01110 10001 10011 10101 11001 10001 01110", "00100 01100 00100 00100 00100 00100 11111", "01110 10001 00001 00110 01000 10001 11111",
        "01110 10001 00001 00110 00001 10001 01110", "00011 00101 01001 10001 11111 00001 00001", "11111 10000 11110 00001 00001 10001 01110",
        "00110 01000 10000 11110 10001 10001 01110", "11111 10001 00001 00010 00100 00100 00100", "01110 10001 10001 01110 10001 10001 01110",
        "01110 10001 10001 01111 00001 00010 01100",
    ];

    static byte[] Draw(InvCss.Box b, int w, int h)
    {
        var px = new byte[w * h * 4];
        bool Inside(double x, double y, int inset)
        {
            double r = Math.Max(0, Math.Min(b.Radius, Math.Min(w, h) / 2.0) - inset);
            double l = inset, t = inset, rt = w - inset, bt = h - inset;
            if (x < l || y < t || x > rt || y > bt) return false;
            double dx = x < l + r ? l + r - x : x > rt - r ? x - (rt - r) : 0, dy = y < t + r ? t + r - y : y > bt - r ? y - (bt - r) : 0;
            return dx * dx + dy * dy <= r * r || dx == 0 || dy == 0;
        }
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                if (!Inside(x + 0.5, y + 0.5, 0)) continue;
                var c = b.Background;
                if (b.BorderWidth > 0 && !Inside(x + 0.5, y + 0.5, b.BorderWidth)) c = Over(b.BorderColor, c);
                Put(px, (y * w + x) * 4, c, b.Opacity);
            }
        return px;
    }

    static InvCss.Rgba Over(InvCss.Rgba top, InvCss.Rgba under)
    {
        double a = top.A / 255.0, u = under.A / 255.0 * (1 - a), sum = a + u;
        if (sum == 0) return default;
        byte Mix(byte x, byte y) => (byte)Math.Round((x * a + y * u) / sum);
        return new(Mix(top.R, under.R), Mix(top.G, under.G), Mix(top.B, under.B), (byte)Math.Round(sum * 255));
    }

    static void Put(byte[] px, int o, InvCss.Rgba c, double opacity)
    {
        int a = (int)Math.Round(c.A * opacity);
        if (a <= 0) return;
        px[o] = c.R; px[o + 1] = c.G; px[o + 2] = c.B;
        px[o + 3] = (byte)Math.Max(a, 26);   // the text shader leaves out everything below 10%
    }

    /// The game takes the last column that is not empty as the width of a character: mark it, invisibly.
    static byte[] FullWidth(byte[] px, int w, int h)
    {
        if (Enumerable.Range(0, h).All(y => px[(y * w + w - 1) * 4 + 3] == 0)) px[(w - 1) * 4 + 3] = 1;
        return px;
    }

    /// Slots 0 to slots - 1 are the hotbar, the others the rows of the grid from top to bottom.
    /// Slot texts are chosen by item * States + (selected: 1) + (grabbed: 2), counts by number * 2 + (selected: 1).
    public static Result Bake(InvCss css, int slots, int columns, int rows, IReadOnlyList<Icon> icons, int maxStack, IReadOnlyList<int> messages, string ns, string id)
    {
        var files = new Dictionary<string, byte[]>();
        var pictures = new Dictionary<string, string>();
        // Every font has textures of its own. What overlaps must be in one font, so each row of the grid gets its own, with its part of the background.
        var fonts = new List<(string Name, List<string> Providers, bool TooLarge)>();
        var providers = new List<string>();
        var glyphs = new Dictionary<(string, int, int), char>();
        var spaces = new SortedDictionary<int, char>();
        int next = 0xE300, area = 0;          // 0xE000…: Codegen.Dialog, 0xE100…: AnimatedFontBake
        string EndFont(string name)
        {
            providers.Insert(0, $"{{\"type\":\"space\",\"advances\":{{{string.Join(",", spaces.Select(s => $"\"{Esc(s.Value)}\":{s.Key}"))}}}}}");
            files[$"assets/{ns}/font/mcs_inv/{name}.json"] = Encoding.UTF8.GetBytes("{\"providers\":[\n" + string.Join(",\n", providers) + "\n]}\n");
            fonts.Add((name, providers, area > SafeArea));
            providers = new(); glyphs = new(); spaces = new(); next = 0xE300; area = 0;
            return $"{ns}:mcs_inv/{name}";
        }
        string Esc(char c) => "\\u" + ((int)c).ToString("X4");
        string Move(int n)
        {
            if (n == 0) return "";
            if (!spaces.TryGetValue(n, out char c)) spaces[n] = c = (char)next++;
            return c.ToString();
        }
        string Provider(string texture, int bottom, int height, int areaOf)
        {
            int ascent = bottom + height - Baseline;
            if (glyphs.TryGetValue((texture, ascent, height), out char c)) return c.ToString();
            glyphs[(texture, ascent, height)] = c = (char)next++;
            providers.Add($"{{\"type\":\"bitmap\",\"file\":\"{texture}\",\"ascent\":{ascent},\"height\":{height},\"chars\":[\"{Esc(c)}\"]}}");
            area += areaOf;
            return c.ToString();
        }
        // A character may not start more than its own height above the text line. What is higher gets empty rows below it.
        string Save(string name, byte[] px, int w, int h, int empty, int line)
        {
            if (h + empty > 256) throw new InvCss.Error(css.FileName, line, "This is too high above the edge of the screen: the game cannot draw it.");
            var image = new byte[w * (h + empty) * 4];
            px.CopyTo(image, 0);
            image = ModelBake.EncodePng(w, h + empty, FullWidth(image, w, h + empty));
            string key = Convert.ToBase64String(image);
            if (pictures.TryGetValue(key, out var known)) return known;
            files[$"assets/{ns}/textures/mcs_inv/{id}/{name}.png"] = image;
            return pictures[key] = $"{ns}:mcs_inv/{id}/{name}.png";
        }
        // a picture of our own: afterwards the cursor is back where it was
        string Picture(string name, byte[] px, int w, int h, int bottom, int line)
        {
            int empty = Math.Max(0, bottom - Baseline);
            return Provider(Save(name, px, w, h, empty, line), bottom - empty, h + empty, w * (h + empty)) + Move(-(w + 1));
        }

        var around = new List<(string, string)>();
        var slotTexts = new List<string[]>();
        var countTexts = new List<string[]>();

        // the slots of one row: what a slot can look like
        void Row(InvCss.El part, string name, int sw, int sh, int bottom, int line)
        {
            int states = rows > 0 ? 4 : 2;
            string Box(bool selected, bool empty, bool grabbed) =>
                Picture($"{name}_slot{(selected ? "_selected" : "")}{(empty ? "_empty" : "")}{(grabbed ? "_grabbed" : "")}", Draw(css.Slot(new(part, selected, empty, grabbed)), sw, sh), sw, sh, bottom, line);
            int ix = (sw - IconSize) / 2, iy = (sh - IconSize) / 2;
            var slotText = new string[(icons.Count + 1) * states];
            for (int s = 0; s < states; s++) slotText[s] = Box((s & 1) != 0, true, false) + Move(sw);
            for (int i = 0; i < icons.Count; i++)
            {
                var icon = icons[i];
                int shown = (int)(0.5 + icon.W * (double)IconSize / icon.H), left = ix + (icon.Texture == null ? (IconSize - shown) / 2 : 0);
                int up = Math.Max(0, bottom + iy - Baseline);
                string glyph;
                if (icon.Rgba == null)
                {
                    if (up > 0) throw new InvCss.Error(css.FileName, line, $"The icon {icon.Texture} of the game can start {Baseline}px above the edge of the screen at most, here it would be {bottom + iy}px. Use a PNG of your own, or move the slots down.");
                    glyph = Provider(icon.Texture!, bottom + iy, IconSize, Math.Max(icon.W, icon.H) * icon.H);
                }
                else
                {
                    while (up * icon.H % IconSize != 0) up++;        // whole rows of the icon's own pixels
                    glyph = Provider(Save($"icon{i + 1}{(up > 0 ? $"_up{up}" : "")}", icon.Rgba, icon.W, icon.H, up * icon.H / IconSize, line), bottom + iy - up, IconSize + up, icon.W * (icon.H + up * icon.H / IconSize));
                }
                glyph = Move(left) + glyph + Move(sw - left - (shown + 1));
                for (int s = 0; s < states; s++) slotText[(i + 1) * states + s] = Box((s & 1) != 0, false, (s & 2) != 0) + glyph;
            }
            slotTexts.Add(slotText);

            // numbers: right-aligned at the lower right of the icon. The cursor is at the right edge of the slot, before and after.
            var counts = new string[(maxStack + 1) * 2];
            Array.Fill(counts, "");
            if (maxStack > 1)
                for (int s = 0; s < 2; s++)
                {
                    var color = css.Count(new(part, s == 1));
                    var shadow = new InvCss.Rgba((byte)(color.R / 4), (byte)(color.G / 4), (byte)(color.B / 4), color.A);
                    var digit = Digits.Select((rowsOf, n) =>
                    {
                        var px = new byte[6 * 8 * 4];
                        var r = rowsOf.Split(' ');
                        foreach (var (d, c) in new[] { (1, shadow), (0, color) })
                            for (int y = 0; y < 7; y++)
                                for (int x = 0; x < 5; x++)
                                    if (r[y][x] == '1') Put(px, ((y + d) * 6 + x + d) * 4, c, 1);
                        return Picture($"{name}_digit{n}{(s == 1 ? "_selected" : "")}", px, 6, 8, bottom + Math.Max(0, iy - 1), line) + Move(6);
                    }).ToArray();
                    for (int n = 2; n <= maxStack; n++)
                    {
                        string t = n.ToString();
                        int from = Math.Max(0, ix - 1) + t.Length * 6;
                        counts[n * 2 + s] = Move(-from) + string.Concat(t.Select(ch => digit[ch - '0'])) + Move(from - t.Length * 6);
                    }
                }
            countTexts.Add(counts);
        }

        // a box with rows of slots in it: every row starts and ends in the middle of the screen
        (List<(string Text, string Font)> Rows, int Height) Part(InvCss.El part, string name, int first, int across, int down, int bottom)
        {
            var (sw, sh) = css.SlotSize(part);
            var bar = css.Part(part);
            int line = Math.Max(1, css.BottomLine(part)), gap = css.Gap(part), edge = css.Padding(part) + bar.BorderWidth;
            int content = across * sw + (across - 1) * gap, width = content + 2 * edge, height = down * sh + (down - 1) * gap + 2 * edge;
            string what = part == InvCss.El.Hotbar ? "The hotbar" : "The grid";
            if (sw < IconSize || sh < IconSize) throw new InvCss.Error(css.FileName, 1, $"A slot must be at least {IconSize}px wide and high (the size of an icon), not {sw} × {sh}.");
            if (width > 256 || height > 256) throw new InvCss.Error(css.FileName, 1, $"{what} is {width} × {height} pixels: the game draws at most 256 × 256.");
            var px = Draw(bar, width, height);
            bool visible = px.Where((_, i) => i % 4 == 3).Any(a => a > 0);
            var texts = new List<(string, string)>();
            for (int r = 0; r < down; r++)
            {
                string text = "";
                if (visible)
                {
                    int top = r == 0 ? 0 : edge + r * (sh + gap), end = r == down - 1 ? height : edge + (r + 1) * (sh + gap);
                    text = Move(-(width / 2)) + Picture(down == 1 ? name : $"{name}{r}", px[(top * width * 4)..(end * width * 4)], width, end - top, bottom + height - end, line) + Move(width / 2);
                }
                Row(part, down == 1 ? name : $"{name}{r}", sw, sh, bottom + edge + (down - 1 - r) * (sh + gap), line);
                text += Move(edge - width / 2) + string.Join(Move(gap), Enumerable.Range(first + r * across, across).Select(i => $"$(g{i})$(c{i})")) + Move(width / 2 - edge - content);
                if (part == InvCss.El.Hotbar) around = messages.Select(w => (Move(-(w / 2)), Move(w / 2 - w))).ToList();
                texts.Add((text, EndFont(part == InvCss.El.Hotbar ? id : $"{id}/row{r + 1}")));
            }
            return (texts, height);
        }

        int barBottom = css.Bottom(InvCss.El.Hotbar)!.Value;
        var (closed, barHeight) = Part(InvCss.El.Hotbar, "hotbar", 0, slots, 1, barBottom);
        var open = closed;
        // The messages are always at the same height, 63 to 72 pixels above the edge. Leave that line free if it is just above the hotbar.
        int barTop = barBottom + barHeight, above = barTop + css.Gap(InvCss.El.Hotbar);
        if (messages.Count > 0 && barTop is >= 40 and <= 63) above = Math.Max(above, 74);
        if (rows > 0) open = Part(InvCss.El.Grid, "grid", slots, columns, rows, css.Bottom(InvCss.El.Grid) ?? above).Rows.Concat(closed).ToList();

        // The messages have a font of their own: the game's letters, also with the option "Force Unicode Font". Their widths are the ones of TextWidth.
        if (messages.Count > 0)
            files[$"assets/{ns}/font/mcs_inv/text.json"] = Encoding.UTF8.GetBytes("{\"providers\":[\n" + string.Join(",\n", new[] { "space", "default", "unifont" }.Select(f => $"{{\"type\":\"reference\",\"id\":\"minecraft:include/{f}\"}}")) + "\n]}\n");

        return new(closed[0].Font, slotTexts, countTexts, closed, open, around, files, fonts.Any(f => f.TooLarge));
    }

    /// The width of a text in the game's font (assets/minecraft/font: ascii.png and unifont), or the first character whose width is not known.
    public static (int Width, char? Unknown) TextWidth(string text)
    {
        int sum = 0;
        foreach (char c in text)
        {
            int w = c switch
            {
                ' ' => 4,
                '!' or '\'' or ',' or '.' or ':' or ';' or 'i' or '|' => 2,
                '`' or 'l' => 3,
                '"' or '(' or ')' or '*' or 'I' or '[' or ']' or 't' or '{' or '}' => 4,
                '<' or '>' or 'f' or 'k' => 5,
                '@' or '~' => 7,
                > ' ' and < (char)127 => 6,
                >= (char)0xAC00 and <= (char)0xD7A3 => 8,                                                     // Hangul
                >= (char)0x3001 and <= (char)0x30FF or >= (char)0x3130 and <= (char)0x318F or >= (char)0x3200 and <= (char)0x9FFF or >= (char)0xFF01 and <= (char)0xFF5E => 9,   // kana, jamo, ideographs
                _ => 0,
            };
            if (w == 0) return (0, c);
            sum += w;
        }
        return (sum, null);
    }

    /// The files every inventory needs: the invisible item, and the game's own hotbar made invisible.
    public static IEnumerable<(string Path, byte[] Bytes)> Common(string ns)
    {
        yield return ($"assets/{ns}/items/mcs_inv/empty.json", Encoding.UTF8.GetBytes("{\"model\":{\"type\":\"minecraft:empty\"}}\n"));
        var clear = ModelBake.EncodePng(1, 1, new byte[4]);
        foreach (var name in new[] { "hotbar", "hotbar_selection", "hotbar_offhand_left", "hotbar_offhand_right", "hotbar_attack_indicator_background", "hotbar_attack_indicator_progress" })
            yield return ($"assets/minecraft/textures/gui/sprites/hud/{name}.png", clear);
    }
}
