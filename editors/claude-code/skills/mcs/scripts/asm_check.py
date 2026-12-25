#!/usr/bin/env python3
"""Finds asm commands in MC# files that MC# has an API for.

  asm_check.py FILE_OR_FOLDER ...   print them (default: the current folder)
  asm_check.py --hook               Claude Code PostToolUse hook: only the lines the edit wrote (JSON on stdin)
  asm_check.py --session            Claude Code SessionStart hook: says so when the project is MC#

An asm with a comment "// asm: <reason>" on its line, or alone on the line above, is left out.
It is a hint, not a compiler: it knows commands, not what the program means. It never blocks anything.
"""
import json
import os
import re
import sys

SKIP_DIRS = {'.git', 'node_modules', 'out', 'bin', 'obj', 'dist'}
SHOWN = 8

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
    (r'item replace entity \S+(\[.*?\])? (hotbar|inventory|armor|weapon\.offhand)\S* (with|from)', 'p.SetSlot(slot, item, count) / ClearSlot / CopySlot; the item may have components; slots 0-35, Slot.Head … Slot.Offhand'),
    (r'effect give\s', 'p.Effect(id, seconds, amplifier, hideParticles) (Player, Entity)'),
    (r'effect clear', 'p.ClearEffect(id) / ClearEffects()'),
    (r'(xp|experience)\s', 'p.AddXp(n) / p.AddLevels(n) / p.Level'),
    (r'gamemode\s', 'p.GameMode = GameMode.Adventure'),
    (r'spawnpoint\s', 'p.SetSpawn(pos)'),
    (r'setworldspawn', 'SetWorldSpawn(pos) (it also moves GetWorldSpawn())'),
    (r'scoreboard objectives add \S+ trigger', '[OnTrigger("name")] static void F(Player p, int value): objective, enable and reset are done for you'),
    (r'scoreboard players enable', '[OnTrigger("name")] static void F(Player p, int value): objective, enable and reset are done for you'),
    (r'scoreboard objectives setdisplay', 'GuiLib: new Board("id", "Title").Show(), or Gui.SetDisplay(slot, objective)'),
    (r'scoreboard objectives add', 'a static int / bool / Milli (global), a [Score] field of an [Entity] class (per entity or player), or TeamLib Objective (exact name, criteria)'),
    (r'scoreboard players\s', 'plain variables: a static int, a [Score] field (h.Mana += 5), Objective kills[p] += 1, or m.Mount for a score that already exists'),
    (r'team (add|modify|join|leave|empty|remove)', 'TeamLib: new Team("red") { Color = …, Collision = … }, red.Join(p)'),
    (r'bossbar\s', 'GuiLib: new BossBar("id", "Title"), bar.Value, bar.Max, bar.Show(players)'),
    (r'dialog\s', 'DialogLib: new Dialog("Title").Text(…).Button("OK", Method), d.Show(p), Dialog.Close(p)'),
    (r'data (modify|merge|remove|get) storage', 'NString / NArray<T> variables, or NbtLib Storage.Get<T> / Set / SetNbt / Has / Copy / Remove(path, storage: "ns:id")'),
    (r'data (modify|merge|remove|get) entity', 'an entity property (e.NoAI, display.Scale …), e.Merge("{…}") of an [Entity] class, else NbtLib Nbt.Get<T> / Set / Merge / Remove(entity, path)'),
    (r'data (modify|merge|remove|get) block', 'NbtLib: Nbt.Get<T> / Set / Merge / Remove(position, path)'),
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
    (r'function\s', 'call the MC# method; for another datapack [External("ns:f")] / m.Call("ns:f"). Arguments: method parameters instead of "with storage"'),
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
        elif c in '"\'':
            quote = c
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


def commands(s):
    """(line number, command, line number of its asm keyword) of every asm in the source text."""
    i = 0
    while i < len(s):
        c = s[i]
        if s.startswith('//', i):
            i = s.find('\n', i)
            if i < 0:
                return
        elif s.startswith('/*', i):
            i = s.find('*/', i) + 2
            if i < 2:
                return
        elif c in '"\'' or c in '$@' and s[i + 1:i + 2] in ('"', '$', '@'):
            i = skip_literal(s, i)
        elif s.startswith('asm', i) and not re.match(r'\w', s[i - 1:i] or ' ') and not re.match(r'\w', s[i + 3:i + 4] or ' '):
            start = s.count('\n', 0, i) + 1
            j = i + 3
            while j < len(s) and s[j].isspace():
                j += 1
            line = s.count('\n', 0, j) + 1
            if s[j:j + 1] == '{':
                i = end_of(s, j, True)
                for k, text in enumerate(s[j + 1:i].split('\n')):
                    if text.strip() and not text.strip().startswith('#'):
                        yield line + k, text.strip(), start
            elif s[j:j + 2] in ('$"', '$@'):
                i = skip_literal(s, j)
                yield line, s[j:i].lstrip('$@').strip('"').replace('{{', '{').replace('}}', '}').replace('\\"', '"'), start
            elif s[j:j + 1] and s[j] not in '(=;.':
                i = end_of(s, j, False)
                yield line, s[j:i].strip(), start
            else:
                i = j
        else:
            i += 1


def findings(source, written=None):
    """(line number, command, advice). written: the text an edit put into the file; other lines are left out."""
    source = source.replace('\r\n', '\n')
    lines = source.split('\n')
    new = None if written is None else [l.strip() for l in written.replace('\r\n', '\n').split('\n') if len(l.strip()) > 3]
    out = []
    for number, command, start in commands(source):
        line = lines[number - 1]
        above = lines[start - 2].strip() if start > 1 else ''
        if re.search(r'//\s*asm:\s*\S', lines[start - 1]) or re.match(r'//\s*asm:\s*\S', above):
            continue
        if new is not None and not any(n in line for n in new):
            continue
        text = advice(command)
        if text:
            out.append((number, command, text))
    return out


def short(command):
    return command if len(command) <= 90 else command[:87] + '...'


def grouped(found):
    """The findings by advice, so that each advice is written once: (advice, [(line number, command), …])."""
    groups = {}
    for number, command, text in found:
        groups.setdefault(text, []).append((number, command))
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


def scan(paths):
    total = asm = 0
    for path in mcs_files(paths):
        source = read(path)
        asm += sum(1 for _ in commands(source))
        for text, found in grouped(findings(source)):
            total += len(found)
            print(f'{path}: {text}')
            for number, command in found:
                print(f'  {number}: {short(command)}')
    print(f'{total} of {asm} asm commands may have an MC# API')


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
    if len(found) > SHOWN:
        rows.append(f'- … and {len(found) - SHOWN} more')
    say('PostToolUse', f'{len(found)} asm command(s) just written to {os.path.basename(path)} probably have an MC# API:\n' + '\n'.join(rows) +
        '\nReplace them with MC# (the mcs skill has the table; signatures: mcs --api-docs). Where the API really cannot do it, keep the '
        'asm and add "// asm: <what is missing>" to the line. asm that was there before the edit is not listed: leave it unless asked.')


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
