#!/usr/bin/env python3
"""Finds asm commands in MC# files that MC# has an API for.

  asm_check.py FILE_OR_FOLDER ...   print them (default: the current folder)
  asm_check.py --hook               Claude Code PostToolUse hook: only the lines the edit wrote (JSON on stdin)
  asm_check.py --session            Claude Code SessionStart hook: says so when the project is MC#

An asm is left out when a comment "// asm: <reason>" is on its line, or directly above it, above the asm lines it
belongs to, or above (or on the first line of) the method or block around it.
Commands with run-time values in them ({x}, $(x)) are listed apart: not every argument of the API takes those.
It is a hint, not a compiler: it knows commands, not what the program means. It never blocks anything.
"""
import bisect
import collections
import json
import os
import re
import sys

SKIP_DIRS = {'.git', 'node_modules', 'out', 'bin', 'obj', 'dist'}
SHOWN = 8
REASON = re.compile(r'(//+|/\*+)\s*asm\s*[:：]\s*(?!\*/)\S', re.I)

# One asm: its first and last line, the (first, last) lines of its statement and of the headers of the blocks around it,
# and its commands: (line, text, '' | 'hole' for {x} | 'macro' for $(x))
Asm = collections.namedtuple('Asm', 'start end around commands')
Finding = collections.namedtuple('Finding', 'line command advice kind')

# (pattern at the start of a command, what to write instead). The first match counts; None: asm is right.
RULES = [(re.compile(p), s) for p, s in [
    (r'tellraw .*"?(click_?[eE]vent)', 'TuiLib: new Button("[OK]", Method) in Tui.Menu / Tui.PrintTo / p.SendMessage'),
    (r'tellraw @a(\s|$)', 'm.Console.WriteLine($"… {x}"), or Player.All.SendMessage(new Text("…") { Color = Color.Red }, x)'),
    (r'(tellraw|msg|tell|w)\s', 'p.SendMessage($"… {x}") / p.SendMessage(new Text("…") { Color = Color.Red }); other component fields (font …): Text.Raw("…")'),
    (r'say\s', 'm.Console.WriteLine("…")'),
    (r'title \S+(\[.*?\])? (times|reset)', None),
    (r'title \S+(\[.*?\])? clear', None),
    (r'title .*?\bactionbar\b', 'p.ActionBar($"… {x}") (styled: new Text(…) or Text.Raw("…"))'),
    (r'title\s', 'p.Title(title, subtitle) with strings, $"…", new Text(…) { Color = … } or Text.Raw("…")'),
    (r'playsound\s', 'SoundLib: Sound.PlayTo(players, id, volume, pitch, SoundSource.X) at each player, or Sound.Play(id, pos, volume, pitch, source)'),
    (r'stopsound\s', 'SoundLib: Sound.Stop(players, id)'),
    (r'particle\s', 'ParticleLib: Particle.Spawn / Dust / Line / Circle'),
    (r'give\s', 'p.Give(item, count), or an Item object with m.GiveObject(item, p) (Name, Lore, Glint, [OnRightClickObject])'),
    (r'clear(\s|$)', 'p.ClearItem(item, count) / p.ClearInventory() (an item filter with components, such as *[custom_data~…], has no API)'),
    (r'item replace entity \S+(\[.*?\])? (hotbar|inventory|armor|weapon)\S* (with|from)', 'p.SetSlot(slot, item, count) / ClearSlot / CopySlot; the item may have components; slots 0-35, Slot.Head … Slot.Mainhand, Slot.Offhand'),
    (r'effect give\s', 'p.Effect(id, seconds, amplifier, hideParticles) (Player, Entity)'),
    (r'effect clear', 'p.ClearEffect(id) / ClearEffects()'),
    (r'(xp|experience)\s', 'p.AddXp(n) / p.AddLevels(n) / p.Level'),
    (r'gamemode\s', 'p.GameMode = GameMode.Adventure'),
    (r'spawnpoint\s', 'p.SetSpawn(pos)'),
    (r'setworldspawn', 'SetWorldSpawn(pos) (it also moves GetWorldSpawn())'),
    (r'scoreboard objectives add \S+ trigger', '[OnTrigger("name")] static void F(Player p, int value): objective, enable and reset are done for you'),
    (r'scoreboard players enable', '[OnTrigger("name")] static void F(Player p, int value): objective, enable and reset are done for you'),
    (r'scoreboard objectives setdisplay', 'GuiLib: new Board("id", "Title").Show(), or Gui.SetDisplay(slot, objective)'),
    (r'scoreboard objectives add', 'a static int / bool / Milli (global), a [Score] field of an [Entity] class (per entity or player), or TeamLib Objective (exact name, criteria); a name made at run time: Scores.Create($"kills_{x}")'),
    (r'scoreboard players\s', 'plain variables: a static int, a [Score] field (h.Mana += 5), Objective kills[p] += 1, Scores.Add($"kills_{x}", p, 1) for a name made at run time, or m.Mount for a score that already exists'),
    (r'team (add|modify|join|leave|empty|remove)', 'TeamLib: new Team("red") { Color = …, Collision = … }, red.Join(p)'),
    (r'bossbar\s', 'GuiLib: new BossBar("id", "Title"), bar.Value, bar.Max, bar.Show(players)'),
    (r'dialog\s', 'DialogLib: new Dialog("Title").Text(…).Button("OK", Method), d.Show(p), Dialog.Close(p); a button that keeps it open: close: false'),
    (r'data (modify|merge|remove|get) storage', 'NString / NArray<T> variables, or NbtLib Storage.Get<T> / Set / SetNbt / Append / Prepend / Has / Copy / Remove(path, storage: "ns:id"); a path may be $"b.k{x}"; from or to an entity or block: Nbt.Save / Load'),
    (r'data (modify|merge|remove|get) entity', 'an entity property (e.NoAI, display.Scale …), e.Merge("{…}") of an [Entity] class, else NbtLib Nbt.Get<T> / Set / Merge / Remove(entity, path), Load from storage, Copy from another entity; a path may be $"b.k{x}"'),
    (r'data (modify|merge|remove|get) block', 'NbtLib: Nbt.Get<T> / Set / Merge / Remove(position, path), Load from storage, Copy from another block'),
    (r'attribute (?!@[saprn]\b)\S+ (minecraft:)?(generic\.)?(max_health|movement_speed|attack_damage|armor) ', 'EntityLib: e.maxHealth / MovementSpeed / AttackDamage / Armor (an Entity, not a Player)'),
    (r'tag \S+.*? (add|remove) ', 'e.AddTag("t") / RemoveTag / HasTag; for all that match: foreach (var e in Entities.All<T>("tag=…")) e.AddTag("t")'),
    (r'kill(\s|$)', 'e.Kill(); for all that match: foreach (var e in Entities.All<T>("tag=…")) e.Kill()'),
    (r'(tp|teleport)\s', 'e.Teleport(pos) / e.TeleportTo(target); pos: new Position(x, y, z) with run-time values, Position.Here.Offset(…), pos.OffsetSpherical(…)'),
    (r'rotate .* facing', 'e.LookAt(pos) / e.LookAt(target)'),
    (r'damage\s', 'e.Damage(amount, type, attacker)'),
    (r'ride\s', 'e.Ride(vehicle) / e.Dismount()'),
    (r'summon .*(block|item|text)_display', 'DisplayLib: new TextDisplay("…") / ItemDisplay / BlockDisplay with m.SpawnEntityObject, or Entities.Spawn<T> of an [Entity] class'),
    (r'summon .*interaction', 'EntityLib: new Interaction { Width = …, Height = … }, box.Clicked()'),
    (r'summon\s', 'SpawnEntity(id, pos, count); to use it later: new Entity : Zombie z; + m.SpawnEntityObject(z, pos), or Entities.Spawn<T>(pos, nbt) of an [Entity] class'),
    (r'setblock .* (keep|destroy)$', None),
    (r'setblock\s', 'm.SetBlock("id[state=…]", pos), pos.Offset(…) for ~ ~1 ~'),
    (r'fill .* replace #', None),
    (r'fill .* (keep|destroy|hollow|outline)$', None),
    (r'fill .* replace \S', 'BlockLib: new Region(from, to).Replace(oldBlock, newBlock)'),
    (r'fill\s', 'm.FillBlock("id", from, to)'),
    (r'clone\s', 'BlockLib: new Region(from, to).Clone / Move / Stack / Copy(…).Paste'),
    (r'weather\s', 'WorldLib: World.Weather = Weather.Clear / World.SetWeather(w, seconds)'),
    (r'time (set|add|query)', 'WorldLib: World.SetTime / AddTime / Time() / Day() / GameTime()'),
    (r'difficulty\s', 'WorldLib: World.Difficulty = Difficulty.Hard'),
    (r'gamerule \S+ \S', 'WorldLib: World.GameRule("keepInventory", true) (renamed rules are mapped per version)'),
    (r'worldborder (set|add|center)', 'WorldLib: World.SetBorder(size, seconds) / SetBorderCenter(x, z)'),
    (r'random (value|roll)', 'm.Random(min, max)'),
    (r'schedule\s', 'Wait(ticks), TimeLib Timer.After / Every, or m.Schedule(Method, ticks)'),
    (r'function\s', 'call the MC# method; for another datapack [External("ns:f")] / m.Call("ns:f"). Arguments: method parameters instead of "with storage"; for /function ns:f {x:1} from outside: [Macro] static void F(int x)'),
    (r'posteffect\s', 'RenderLib: PostEffects.Add(players, Effect) / Remove / Clear'),
    (r'reload$', 'm.Reload() (never from Main or [Load])'),
]]
RAY = 'RayLib: Ray.Cast(p, range, "type=…") gives hit.Entity / hit.Block / hit.Position; for things that are looked at all the time: InteractLib Interactable'
STORE = 'int n = m.Result("…") / bool ok = m.Success("…"); entity NBT: Nbt.Get<Milli>(e, "Pos[1]"), p.Health …'
SCORE_IF = 'a plain if / while / for on MC# variables'
CONTEXT = 'context: foreach (var e in Entities.All<T>("filter", at: true)) { … }, an instance method, or Execute.As(…).At(…).IfBlock(…).Run(() => { … })'


def advice(command):
    """What to use instead of a command, or None."""
    command = re.sub(r'\s+', ' ', command.strip().lstrip('$/').strip())
    if command.startswith('execute '):
        head, run, inner = command.partition(' run ')
        if re.search(r'anchored eyes.*positioned \^ \^ \^[\d{]', head):
            return RAY
        if re.search(r'\bstore (result|success)\b', head):
            return STORE
        if re.search(r'\b(if|unless) score\b', head):
            return SCORE_IF + (f'; {advice(inner)}' if run and advice(inner) else '')
        found = advice(inner) if run else None
        return f'{found}; {CONTEXT}' if found else None
    for pattern, text in RULES:
        if pattern.match(command):
            return text
    return None


def skip_literal(s, i):
    """The index after the C# string or char literal at i (holes with nested strings included)."""
    verbatim = interpolated = False
    while s[i] in '@$':
        verbatim |= s[i] == '@'
        interpolated |= s[i] == '$'
        i += 1
    quote = s[i]
    i += 1
    while i < len(s):
        c = s[i]
        if c == '\\' and not verbatim:
            i += 2
        elif c == quote:
            if not (verbatim and s[i + 1:i + 2] == quote):
                return i + 1
            i += 2
        elif c == '\n' and not verbatim:
            return i                              # unfinished: do not swallow the rest of the file
        elif c == '{' and interpolated:
            if s[i + 1:i + 2] == '{':
                i += 2
                continue
            depth, i = 1, i + 1
            while i < len(s) and depth:
                if s[i] in '"\'' or s[i] in '$@' and s[i + 1:i + 2] in ('"', '$', '@'):
                    i = skip_literal(s, i)
                    continue
                depth += (s[i] == '{') - (s[i] == '}')
                i += 1
        else:
            i += 1
    return i


def end_of(s, i, block):
    """The end of an asm block (its closing brace) or of a one-line command, as in the compiler's Preprocessor.cs."""
    depth, quote = 0, ''
    while i < len(s):
        c = s[i]
        if not block and c == '\n':
            return i
        if quote:
            if c == '\\':
                i += 1
            elif c == quote:
                quote = ''
        elif c in '"\'' and c in s[i + 1:].split('\n', 1)[0] and not (c == "'" and s[i - 1:i].isalnum()):     # else an apostrophe (say don't)
            quote = c
        elif s.startswith('//', i) and (s[i - 1].isspace() or s[i - 1] == '{'):      # a comment
            if not block:
                return i
            i = s.find('\n', i)
            if i < 0:
                return len(s)
        elif c in ('{' if block else '{[('):
            depth += 1
        elif block and c == '}':
            depth -= 1
            if depth == 0:
                return i
        elif not block and c in ';)' and depth == 0:
            return i
        elif not block and c in '}])':
            depth -= 1
        i += 1
    return i


def asms(s):
    """Every asm in the source text."""
    ends = [k for k, c in enumerate(s) if c == '\n']

    def line_of(k):
        return bisect.bisect_left(ends, k) + 1

    i, statement, headers = 0, None, []           # statement: the line where the current one starts
    while i < len(s):
        c = s[i]
        if c.isspace():
            i += 1
            continue
        if s.startswith('//', i) or c == '#' and not s[s.rfind('\n', 0, i) + 1:i].strip():      # a comment, #if …
            i = s.find('\n', i)
            if i < 0:
                return
            continue
        if s.startswith('/*', i):
            i = s.find('*/', i) + 2
            if i < 2:
                return
            continue
        if statement is None and c not in '{};':
            statement = line_of(i)
        if c in '"\'' or c in '$@' and s[i + 1:i + 2] in ('"', '$', '@'):
            i = skip_literal(s, i)
        elif s.startswith('asm', i) and not re.match(r'\w', s[i - 1:i] or ' ') and not re.match(r'\w', s[i + 3:i + 4] or ' '):
            start = line_of(i)
            j = i + 3
            while j < len(s) and s[j].isspace():
                j += 1
            line, found = line_of(j), []
            if s[j:j + 1] == '{':
                i = end_of(s, j, True)
                for k, text in enumerate(s[j + 1:i].split('\n')):
                    if text.strip() and not text.strip().startswith(('#', '//')):
                        found.append((line + k, text.strip(), 'macro' if '$(' in text else ''))
                end = line_of(i)
                i += 1
            elif s[j:j + 2] in ('$"', '$@'):
                i = skip_literal(s, j)
                raw = s[j:i].lstrip('$@').strip('"')
                hole = '{' in raw.replace('{{', '').replace('}}', '')
                found.append((line, raw.replace('{{', '{').replace('}}', '}').replace('\\"', '"'), 'hole' if hole else ''))
                end = line_of(i - 1)
            elif s[j:j + 1] and s[j] not in '(=;.':
                i = end_of(s, j, False)
                text = s[j:i].strip()
                found.append((line, text, 'macro' if '$(' in text else ''))
                end = line_of(i)
            else:
                i = j
                continue
            yield Asm(start, end, [(statement, start)] + headers, found)
            statement = None
        else:
            if c == '{':
                headers.append((statement or line_of(i), line_of(i)))
            elif c == '}' and headers:
                headers.pop()
            if c in '{};':
                statement = None
            i += 1


def commands(s):
    """(line number, command, line number of its asm keyword) of every asm in the source text."""
    for a in asms(s):
        for line, text, _ in a.commands:
            yield line, text, a.start


def excused(a, lines, starts):
    """Is there a reason for this asm? starts: last line → first line of every asm of the file."""
    def said(number):
        return REASON.search(lines[number - 1]) is not None

    def alone(number):                            # a line with nothing but a comment
        return 1 <= number <= len(lines) and lines[number - 1].strip().startswith(('//', '/*', '*'))

    if said(a.start) or a.start != a.end and REASON.search(lines[a.end - 1].rpartition('}')[2]):
        return True
    for k, (first, last) in enumerate(a.around):
        # comments between the attributes and the header, and after its opening brace
        if any(said(n) and (alone(n) or k > 0 and n not in starts.values()) for n in range(first, last + 1)):
            return True
        above = first - 1
        while above > 0:
            if alone(above):
                if said(above):
                    return True
                above -= 1
            elif k == 0 and above in starts and lines[starts[above] - 1].strip().startswith('asm'):
                above = starts[above] - 1         # the asm before it: a comment above several counts for all of them
            else:
                break
    return False


def findings(source, written=None):
    """The asm commands with an MC# API. written: the text an edit put into the file; other lines are left out."""
    source = source.replace('\r\n', '\n')
    lines = source.split('\n')
    new = None if written is None else [l.strip() for l in written.replace('\r\n', '\n').split('\n') if len(l.strip()) > 3]
    every = list(asms(source))
    starts = {a.end: a.start for a in every}
    out = []
    for a in every:
        if excused(a, lines, starts):
            continue
        for number, command, kind in a.commands:
            if new is not None and not any(n in lines[number - 1] for n in new):
                continue
            text = advice(command)
            if text:
                out.append(Finding(number, command, text, kind))
    return out


def short(command):
    return command if len(command) <= 90 else command[:87] + '...'


def grouped(found):
    """The findings by advice, so that each advice is written once: (advice, [(line number, command), …])."""
    groups = {}
    for f in found:
        groups.setdefault(f.advice, []).append((f.line, f.command))
    return groups.items()


def read(path):
    with open(path, encoding='utf-8-sig', errors='replace') as f:
        return f.read()


def mcs_files(paths):
    for path in paths:
        if os.path.isfile(path):
            yield path
        for at, dirs, names in os.walk(path):
            dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
            yield from (os.path.join(at, n) for n in sorted(names) if n.endswith('.mcs'))


RUNTIME = ('not every argument of the API takes a run-time value: parameters marked `const` in mcs --api-docs, and strings not marked '
           '`runtime`, do not. A $(x) that comes from /function ns:f {x:1}: a [Macro] method with a parameter x')


def scan(paths):
    asm, plain, runtime = 0, [], []
    for path in mcs_files(paths):
        source = read(path)
        asm += sum(1 for _ in commands(source))
        found = findings(source)
        plain.append((path, [f for f in found if not f.kind]))
        runtime.append((path, [f for f in found if f.kind]))

    def show(files):
        for path, found in files:
            for text, group in grouped(found):
                print(f'{path}: {text}')
                for number, command in group:
                    print(f'  {number}: {short(command)}')
        return sum(len(found) for _, found in files)

    sure = show(plain)
    if any(found for _, found in runtime):
        print(f'\nWith run-time values in them ({{x}}, $(x)); {RUNTIME}:')
    maybe = show(runtime)
    print(f'{sure} of {asm} asm commands may have an MC# API' + (f'; {maybe} more have run-time values in them: check each' if maybe else ''))


def say(event, text):
    print(json.dumps({'hookSpecificOutput': {'hookEventName': event, 'additionalContext': text}}))


def hook():
    data = json.load(sys.stdin)
    given = data.get('tool_input') or {}
    path = given.get('file_path') or ''
    if not path.endswith('.mcs') or not os.path.isfile(path):
        return
    if 'content' in given:
        written = None
    else:
        written = '\n'.join([given.get('new_string') or ''] + [e.get('new_string') or '' for e in given.get('edits') or []])
    found = findings(read(path), written)
    if not found:
        return
    rows = []
    for text, group in grouped(found[:SHOWN]):
        rows += [f'- line {n}: {short(c)}' for n, c in group] + [f'  use {text}']
    if any(f.kind for f in found[:SHOWN]):
        rows.append(f'- Lines with {{x}} or $(x): {RUNTIME}.')
    if len(found) > SHOWN:
        rows.append(f'- … and {len(found) - SHOWN} more')
    say('PostToolUse', f'{len(found)} asm command(s) just written to {os.path.basename(path)} probably have an MC# API:\n' + '\n'.join(rows) +
        '\nReplace them with MC# (the mcs skill has the table; signatures: mcs --api-docs). Where the API really cannot do it, keep the '
        'asm and add "// asm: <what is missing>" to the line (or above the method, for all asm in it). asm that was there before the edit is not listed: leave it unless asked.')


def session():
    try:
        root = json.load(sys.stdin).get('cwd') or '.'
    except ValueError:
        root = '.'
    folders = [root]
    for depth in range(3):                        # the project folder and two levels below
        below = []
        for folder in folders[:200]:
            try:
                entries = list(os.scandir(folder))
            except OSError:
                continue
            if any(e.name == 'mcs.json' or e.name.endswith('.mcs') for e in entries):
                say('SessionStart', 'This project has MC# (.mcs) code. Load the mcs skill before writing or changing .mcs files: MC# has APIs '
                    'for most Minecraft commands, and asm is only for what they cannot do.')
                return
            below += [e.path for e in entries if e.is_dir(follow_symlinks=False) and e.name not in SKIP_DIRS and not e.name.startswith('.')]
        folders = below


def main():
    for stream in (sys.stdin, sys.stdout):        # Windows consoles are not UTF-8
        stream.reconfigure(encoding='utf-8')
    if '--hook' in sys.argv:
        hook()
    elif '--session' in sys.argv:
        session()
    else:
        scan(sys.argv[1:] or ['.'])


if __name__ == '__main__':
    main()
