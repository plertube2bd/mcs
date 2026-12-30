#!/usr/bin/env python3
"""mcsim — run a compiled MC# datapack without Minecraft.

Simulates the parts of the game that MC# code mostly talks to:
  scoreboard (32-bit ints, floor division), data storage + function macros, function / schedule / #tick,
  execute (if/unless score|entity|data|loaded, as, store …), tellraw / say, and a small entity model
  (summon / tag / kill / tp / selectors with type= tag= name= scores= distance= sort= limit=), positions and
  rotation (positioned / rotated / facing / anchored / align, ~ and ^ coordinates), and scripted players.
There are no blocks. Entities have no collision, gravity or movement of their own: they stay where a command puts them.

Players only exist when a script adds them. An action runs at the start of its tick (tick 0 = before load):
  reload (runs #load again) · join NAME · leave NAME · die NAME · respawn NAME · kill NAME (NAME killed something)
  use NAME ITEM (used / right-clicked an item) · stat NAME CRITERION [N] · trigger NAME OBJECTIVE [set|add N]
  click NAME (right-click with the held item) · hold NAME SLOT (select an inventory slot) · offhand NAME SLOT (swap into the off hand)
  drop NAME (throw the held item away)
  keys NAME [jump sneak sprint forward backward left right] (the keys that are held from now on)
  leftclick NAME (left button, for InventoryLib)
  interact NAME TAG / attack NAME TAG (right-click / hit the interaction entities with this tag)
  move NAME X Y Z (put the player there; feet position) · look NAME YAW PITCH (turn the player: yaw 0 = south, 90 = west; pitch -90 = up)
Players have an inventory: /give fills it (NBT and item-component syntax), and `if items` / `nbt={SelectedItem:…}` read it.

Everything it does not simulate (blocks, effects, bossbars, …) is printed as "> <command>", so the
output is a readable trace of what the datapack would do. Errors Minecraft would report print as "! …".

  python3 tools/mcsim.py out/hello                  # newest version layer, run until nothing is scheduled
  python3 tools/mcsim.py out/hello --format 15      # as Minecraft 1.20.1 (pack format 15)
  python3 tools/mcsim.py out/hello --ticks 100      # simulate 100 ticks (#tick functions run every tick)
  python3 tools/mcsim.py out/hello --do "0 join Steve" --do "5 die Steve" --do "8 respawn Steve"
"""
import argparse
import collections
import decimal
import itertools
import json
import os
import math
import random
import re
import struct
import sys

Here = collections.namedtuple('Here', 'x y z yaw pitch eyes')   # where a command runs: position, rotation, anchor (eyes?)
EYE_HEIGHT = {'minecraft:player': 1.62}


def eye_height(e):
    return EYE_HEIGHT.get(e.type, 0.0) if e is not None else 0.0


def wrap_degrees(d):
    d %= 360.0
    return d - 360.0 if d >= 180.0 else d


RAY_THROUGH = ('minecraft:air', 'minecraft:fern')    # the part of #<ns>:mcs/ray_through the tests use
MAX_CHAIN = 65536          # gamerule maxCommandChainLength
DEFAULT_TICK_RUN = 20      # ticks to simulate when the pack has #tick functions and --ticks is not given
MAX_IDLE_TICKS = 100000


def wrap(x):
    """Java int arithmetic."""
    x &= 0xFFFFFFFF
    return x - 0x100000000 if x >= 0x80000000 else x


class CommandError(Exception):
    pass


class ChainLimit(Exception):
    pass


class Return(Exception):
    def __init__(self, value):
        self.value = value


# ---------------------------------------------------------------------------------------------- SNBT
class Snbt:
    """Minimal SNBT / JSON reader. Numbers keep their type suffix in a (value, type) tuple only where it matters."""

    def __init__(self, s):
        self.s, self.i = s, 0

    @staticmethod
    def parse(s):
        p = Snbt(s)
        v = p.value()
        p.ws()
        return v

    def ws(self):
        while self.i < len(self.s) and self.s[self.i].isspace():
            self.i += 1

    def value(self):
        self.ws()
        c = self.s[self.i]
        if c == '{':
            self.i += 1
            d = {}
            self.ws()
            if self.s[self.i] == '}':
                self.i += 1
                return d
            while True:
                self.ws()
                k = self.string() if self.s[self.i] in '"\'' else self.word()
                self.ws()
                assert self.s[self.i] == ':', f"expected ':' in {self.s!r}"
                self.i += 1
                d[k] = self.value()
                self.ws()
                if self.s[self.i] == ',':
                    self.i += 1
                    continue
                assert self.s[self.i] == '}'
                self.i += 1
                return d
        if c == '[':
            self.i += 1
            self.ws()
            if re.match(r'[BIL];', self.s[self.i:self.i + 2]):
                self.i += 2
            lst = []
            self.ws()
            if self.s[self.i] == ']':
                self.i += 1
                return lst
            while True:
                lst.append(self.value())
                self.ws()
                if self.s[self.i] == ',':
                    self.i += 1
                    continue
                assert self.s[self.i] == ']'
                self.i += 1
                return lst
        if c in '"\'':
            return self.string()
        w = self.word()
        m = re.fullmatch(r'([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([bBsSlLfFdD]?)', w)
        if m:
            num, suf = m.group(1), m.group(2).lower()
            if suf in ('f', 'd') or ('.' in num or 'e' in num.lower()) and suf == '':
                return float(num)
            return int(float(num))
        if w == 'true':
            return 1
        if w == 'false':
            return 0
        return w

    def word(self):
        j = self.i
        while self.i < len(self.s) and (self.s[self.i].isalnum() or self.s[self.i] in '_-.+'):
            self.i += 1
        return self.s[j:self.i]

    def string(self):
        q = self.s[self.i]
        self.i += 1
        out = []
        while self.s[self.i] != q:
            if self.s[self.i] == '\\':
                self.i += 1
                esc = self.s[self.i]
                out.append({'n': '\n', 't': '\t', 'b': '\b', 'f': '\f', 'r': '\r', 's': ' '}.get(esc, esc))
            else:
                out.append(self.s[self.i])
            self.i += 1
        self.i += 1
        return ''.join(out)


def nbt_text(v):
    """How an NBT value shows in a text component."""
    if isinstance(v, str):
        return v
    if isinstance(v, float):
        return java_double(v) + 'd'
    if isinstance(v, list):
        return '[' + ','.join(nbt_text(x) for x in v) + ']'
    if isinstance(v, dict):
        return '{' + ','.join(f'{k}:{nbt_text(x)}' for k, x in v.items()) + '}'
    return str(v)


def java_double(v):
    if v == int(v) and abs(v) < 1e7:
        return f'{int(v)}.0'
    r = repr(v)
    return r.replace('e-0', 'E-').replace('e+', 'E').replace('e-', 'E-')


def macro_value(v):
    if isinstance(v, float):                    # DecimalFormat("#") with up to 15 decimals: 8.0 → 8
        s = f'{decimal.Decimal(repr(v)):.15f}'.rstrip('0').rstrip('.')
        return '0' if s == '-0' else s
    if isinstance(v, (dict, list)):
        return nbt_text(v)
    return str(v)


# ---------------------------------------------------------------------------------------------- NBT paths
def path_tokens(path):
    toks = []
    for m in re.finditer(r'([^.\[\]]+)|\[(-?\d+)\]', path):
        toks.append(m.group(1) if m.group(1) is not None else int(m.group(2)))
    return toks


def nbt_get(root, path):
    cur = root
    for t in path_tokens(path):
        if isinstance(t, int):
            if not isinstance(cur, list) or not -len(cur) <= t < len(cur):
                return None
            cur = cur[t]
        else:
            if not isinstance(cur, dict) or t not in cur:
                return None
            cur = cur[t]
    return cur


def nbt_set(root, path, value):
    toks = path_tokens(path)
    cur = root
    for t, nxt in zip(toks, toks[1:]):
        if isinstance(t, int):
            cur = cur[t]
        else:
            if t not in cur or not isinstance(cur[t], (dict, list)):
                cur[t] = [] if isinstance(nxt, int) else {}
            cur = cur[t]
    last = toks[-1]
    if isinstance(last, int):
        if not isinstance(cur, list) or not -len(cur) <= last < len(cur):
            raise CommandError(f'no element {path}')
        cur[last] = value
    else:
        cur[last] = value


def nbt_remove(root, path):
    toks = path_tokens(path)
    parent = root
    for t in toks[:-1]:
        if isinstance(t, int):
            if not isinstance(parent, list) or not -len(parent) <= t < len(parent):
                return 0
        elif not isinstance(parent, dict) or t not in parent:
            return 0
        parent = parent[t]
    last = toks[-1]
    if isinstance(last, int):
        if isinstance(parent, list) and -len(parent) <= last < len(parent):
            del parent[last]
            return 1
        return 0
    if isinstance(parent, dict) and last in parent:
        del parent[last]
        return 1
    return 0


# ---------------------------------------------------------------------------------------------- pack layout
def in_range(fmt, spec):
    if isinstance(spec, int):
        return fmt == spec
    if isinstance(spec, list):
        return spec[0] <= fmt <= spec[-1]
    if isinstance(spec, dict):
        return spec.get('min_inclusive', 0) <= fmt <= spec.get('max_inclusive', 1 << 30)
    return False


class Pack:
    def __init__(self, root, fmt=None):
        meta = json.load(open(os.path.join(root, 'pack.mcmeta')))
        self.base_format = meta['pack'].get('pack_format') or meta['pack'].get('min_format')
        entries = meta.get('overlays', {}).get('entries', [])
        self.formats = [self.base_format] + [self.min_of(e) for e in entries]
        self.format = fmt if fmt is not None else max(self.formats)
        active = [e['directory'] for e in entries if in_range(self.format, e.get('formats', [self.min_of(e), e.get('max_format', 1 << 30)]))]
        self.dirs = [os.path.join(root, d) for d in reversed(active)] + [root]   # later overlays win
        self.fdir = 'function' if self.format >= 45 else 'functions'
        self.cache = {}

    @staticmethod
    def min_of(e):
        f = e.get('formats')
        if isinstance(f, dict):
            return f.get('min_inclusive')
        if isinstance(f, list):
            return f[0]
        if isinstance(f, int):
            return f
        return e.get('min_format')

    def _find(self, rel):
        for d in self.dirs:
            p = os.path.join(d, rel)
            if os.path.exists(p):
                return p
        return None

    def function(self, rl):
        if rl not in self.cache:
            ns, path = rl.split(':', 1)
            p = self._find(os.path.join('data', ns, self.fdir, path + '.mcfunction'))
            if p is None:
                raise CommandError(f'Unknown function {rl}')
            lines = [l.strip() for l in open(p, encoding='utf-8').read().split('\n')]
            self.cache[rl] = [l for l in lines if l and not l.startswith('#')]
        return self.cache[rl]

    def advancement(self, rl):
        """The JSON of an advancement of this pack, or None."""
        if ('adv', rl) not in self.cache:
            ns, path = rl.split(':', 1)
            p = self._find(os.path.join('data', ns, 'advancement' if self.format >= 45 else 'advancements', path + '.json'))
            self.cache[('adv', rl)] = json.load(open(p, encoding='utf-8')) if p else None
        return self.cache[('adv', rl)]

    def using_item(self):
        """[(item predicate, reward function)] of the minecraft:using_item advancements (overlays win)."""
        if 'using_item' not in self.cache:
            found = {}
            sub = 'advancement' if self.format >= 45 else 'advancements'
            for d in self.dirs:
                data = os.path.join(d, 'data')
                for ns in (os.listdir(data) if os.path.isdir(data) else []):
                    base = os.path.join(data, ns, sub)
                    for dirpath, _, files in os.walk(base):
                        for f in files:
                            rl = ns + ':' + os.path.relpath(os.path.join(dirpath, f), base)[:-5].replace(os.sep, '/')
                            if f.endswith('.json') and rl not in found:
                                found[rl] = json.load(open(os.path.join(dirpath, f)))
            out = []
            for adv in found.values():
                for c in adv.get('criteria', {}).values():
                    if c.get('trigger') == 'minecraft:using_item' and adv.get('rewards', {}).get('function'):
                        out.append((c.get('conditions', {}).get('item', {}), adv['rewards']['function']))
            self.cache['using_item'] = out
        return self.cache['using_item']

    def tag(self, rl, seen=None):
        ns, path = rl.split(':', 1)
        tagdir = 'function' if self.format >= 45 else 'functions'
        p = self._find(os.path.join('data', ns, 'tags', tagdir, path + '.json'))
        if p is None:
            return []
        out = []
        for v in json.load(open(p)).get('values', []):
            v = v if isinstance(v, str) else v['id']
            out.extend(self.tag(v[1:]) if v.startswith('#') else [v])
        return out


# ---------------------------------------------------------------------------------------------- simulator
def to_nbt(it, slot=None):
    d = {'id': it['id'], 'Count': it['count'], 'tag': it['custom'], 'components': {'minecraft:custom_data': it['custom']}}
    if slot is not None:
        d['Slot'] = slot
    return d


def from_nbt(d):
    if not d or d.get('id') in (None, 'minecraft:air'):
        return None
    return {'id': d['id'], 'count': d.get('Count', d.get('count', 1)), 'custom': d.get('components', {}).get('minecraft:custom_data', {})}


class Entity:
    ids = itertools.count(1)     # shared by simulations running in parallel threads: next() is atomic, `+= 1` is not

    def __init__(self, etype, tags, name=None):
        self.id, self.type, self.tags = next(Entity.ids), etype, set(tags)
        self.name = name             # players only
        self.alive = True
        self.inv = {}                # slot → {"id", "count", "custom"}; -106 = off hand
        self.data = {}               # other entity NBT (summon NBT, data modify / store result entity)
        self.selected = 0
        self.keys_down = set()       # players only: movement keys that are held (jump, sneak, …)
        self.advancements = set()    # players only: the advancements they have

    @property
    def is_player(self):
        return self.type == 'minecraft:player'

    def slot_key(self, slot):
        if slot.startswith('container.') and slot[10:].isdigit():
            return int(slot[10:])
        return {'weapon.mainhand': self.selected, 'weapon': self.selected, 'weapon.offhand': -106}.get(slot, -1)

    def slot_item(self, slot):
        if not self.is_player and slot in ('contents', 'container.0'):      # item displays and dropped items
            return from_nbt(self.data.get('item') or self.data.get('Item'))
        return self.inv.get(self.slot_key(slot))

    def slot_items(self, slot):
        if slot in ('container.*', 'hotbar.*'):
            return [it for k, it in sorted(self.inv.items()) if 0 <= k < (9 if slot == 'hotbar.*' else 36)]
        return [self.slot_item(slot)]

    def set_slot(self, slot, item):
        if not self.is_player:
            key = 'Item' if self.type == 'minecraft:item' else 'item'
            if item is None:
                self.data.pop(key, None)
            else:
                self.data[key] = to_nbt(item)
        elif item is None:
            self.inv.pop(self.slot_key(slot), None)
        else:
            self.inv[self.slot_key(slot)] = dict(item)

    def nbt(self):
        out = dict(self.data)
        out.update({'Tags': list(self.tags), 'Inventory': [to_nbt(it, s) for s, it in sorted(self.inv.items())]})
        if self.is_player:
            out['SelectedItemSlot'] = self.selected
        if self.selected in self.inv:
            out['SelectedItem'] = to_nbt(self.inv[self.selected])
        if -106 in self.inv:
            out['equipment'] = {'offhand': to_nbt(self.inv[-106])}
        return out

    @property
    def holder(self):
        return self.name if self.is_player else f'#e{self.id}'


class Sim:
    def __init__(self, pack, out=print, runtime=False):
        self.pack = pack
        self.runtime = runtime         # the MC# runtime mod (mcs.jar) is "installed": mcs commands work
        self.out = out
        self.objectives = {}           # name → criteria
        self.scores = {}               # (holder, objective) → int
        self.storage = {}              # rl → compound
        self.bossbars = {}             # id → {value, max}
        self.entities = []
        self.blocks = {}               # position → id of blocks placed with setblock (only RayLib's rays look at them)
        self.rng = random.Random(0)    # @r and sort=random: the same trace on every run
        self.here = None               # the position the running command inherited from an execute chain (None: its entity's)
        self.schedule = []             # (due tick, seq, function)
        self.enabled = set()           # (player, trigger objective) that may /trigger
        self.offline = {}              # name → player entity that left
        self.seq = 0
        self.tick = 0
        self.clock = (0, 0)            # time of day: its value, and the tick it had that value
        self.daylight = True           # the game rule doDaylightCycle / advance_time
        self.in_schedule = False       # running the scheduled functions of a tick
        self.chain = 0
        self.fn = ''                   # the function that is running

    # ---- output
    def emit(self, text):
        self.out(f'[t{self.tick}] {text}')

    def log(self, cmd):
        self.emit('> ' + cmd)

    def error(self, msg):
        self.emit('! ' + msg)

    # ---- running
    def run_function(self, rl, ctx, args=None):
        outer, self.fn = self.fn, rl
        try:
            return self._run_function(rl, ctx, args)
        finally:
            self.fn = outer

    def _run_function(self, rl, ctx, args):
        try:
            lines = self.pack.function(rl)
        except CommandError as e:
            self.error(str(e))
            return 0
        if any(line.startswith('$') for line in lines):
            if args is None:
                self.error(f'{rl}: macro line without arguments')
                return 0
            lines = [re.sub(r'\$\((\w+)\)', lambda m: macro_value(args.get(m.group(1), '')), line[1:]) if line.startswith('$') else line
                     for line in lines]
            # Like the game, a macro function is parsed when it is called: without the runtime mod, a line using
            # its /mcs command does not parse, so the call fails (silently, as for #load / #tick sources)
            if not self.runtime and any(re.match(r'(.*\brun )?mcs ', line) for line in lines):
                return 0
            if any(source.startswith('$') and not self.parses(line) for source, line in zip(self.pack.function(rl), lines)):
                return 0
        return self.run_lines(lines, ctx)

    def parses(self, line):
        """Would the game accept this macro line? Checked for the values MC# puts into macros as text: numbers and strings."""
        m = re.match(r'(?:.*\brun )?scoreboard players (set|add|remove) \S+ \S+ (.*)$', line)
        if m:
            low = -2147483648 if m.group(1) == 'set' else 0
            return re.fullmatch(r'-?[0-9]+', m.group(2)) is not None and low <= int(m.group(2)) <= 2147483647
        m = re.match(r'data modify storage \S+ \S+ set value (".*)$', line, re.S)
        if m:
            escapes = r'["\'\\bsnrtf]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}' if self.pack.format >= 71 else r'["\'\\]'
            return re.fullmatch(r'"(?:[^"\\]|\\(?:' + escapes + r'))*"', m.group(1), re.S) is not None
        return True

    def run_lines(self, lines, ctx):
        result = 0
        try:
            for line in lines:
                result = self.run(line, ctx)
        except Return as r:
            return r.value
        return result

    def runtime_cmd(self, t, cmd, ctx):
        """The runtime mod's commands. Fast paths run the pack's own helper (minus its fast-path line), so the
        simulator checks the plumbing; tools/mcreal.py checks that the mod computes the same results."""
        if t[1] == 'probe':
            return 2 if int(t[2]) <= 2 else 0     # protocol 2: mcs actor
        if t[1] == 'actor':                       # CutsceneLib: the mod walks / swings (not simulated: logged)
            self.log(cmd)
            if ctx is not None and t[2] == 'walk':
                ctx.tags.add('mcs.walking')
            if ctx is not None and t[2] == 'stop':
                ctx.tags.discard('mcs.walking')
            return 1
        if t[1] == 'fast':
            op, obj = t[2], t[-1]
            ns = obj[len('mcs.'):]
            rl = f'{ns}:__str/indexof' if op == 'indexof' else f'{ns}:__math/{op}'
            return self.run_lines(self.pack.function(rl)[1:], ctx)
        if t[1] == 'sudo':
            self.emit('> [sudo] ' + cmd[len('mcs sudo '):])
            return self.run(cmd[len('mcs sudo '):], ctx)
        raise CommandError(f'unknown mcs command: {cmd}')

    def run(self, cmd, ctx):
        """Runs one command; returns its result (0 = failed)."""
        self.chain += 1
        if self.chain > MAX_CHAIN:
            raise ChainLimit()
        try:
            return self.dispatch(cmd, ctx)
        except CommandError as e:
            self.error(f'{e}  ← {cmd}')
            return 0

    def dispatch(self, cmd, ctx):
        t = cmd.split(' ')
        head = t[0]
        if head == 'scoreboard':
            return self.scoreboard(t, cmd, ctx)
        if head == 'execute':
            return self.execute(t[1:], cmd, ctx)
        if head == 'function':
            if len(t) >= 5 and t[2] == 'with' and t[3] == 'storage':
                args = nbt_get(self.storage.get(t[4], {}), t[5]) if len(t) > 5 else self.storage.get(t[4], {})
                if not isinstance(args, dict):
                    raise CommandError(f'no macro arguments at {t[4]} {t[5] if len(t) > 5 else ""}')
                return self.run_function(t[1], ctx, args)
            if len(t) > 2 and t[2].startswith('{'):      # function <id> {inline macro arguments}
                return self.run_function(t[1], ctx, Snbt.parse(cmd.split(' ', 2)[2]))
            if t[1].startswith('#'):
                for f in self.pack.tag(t[1][1:]):
                    self.run_function(f, ctx)
                return 1
            return self.run_function(t[1], ctx)
        if head == 'return':
            if len(t) > 1 and t[1] == 'run':
                raise Return(self.run(' '.join(t[2:]), ctx))
            raise Return(int(t[1]) if len(t) > 1 else 0)
        if head == 'schedule':
            return self.schedule_cmd(t)
        if head == 'mcs' and self.runtime:
            return self.runtime_cmd(t, cmd, ctx)
        if head == 'data':
            return self.data(t, cmd, ctx)
        if head == 'tellraw':
            sel, rest = split_selector(cmd[len('tellraw '):])
            text = self.render(rest.strip(), ctx)
            if sel == '@a':
                self.emit(text)                     # broadcast (printed even with no players online)
            else:
                to = [e.name for e in self.select(sel, ctx) if e.is_player]
                if to:
                    self.emit(f'to {",".join(to)}: {text}')
                return len(to)
            return 1
        if head == 'say':
            who = (ctx.name or ctx.type) if ctx else 'Server'
            self.emit(f'[{who}] {cmd[4:]}')
            return 1
        if head in ('tp', 'teleport'):
            return self.teleport(t[1:], cmd, ctx)
        if head == 'setblock':
            p = tuple(math.floor(v) for v in self.coords(t[1:4], ctx, self.here_of(ctx)))
            self.blocks[p] = t[4]
            self.log(cmd)
            return 1
        if head == 'summon':
            return self.summon(cmd, ctx)
        if head == 'tag':
            sel, rest = split_selector(cmd[4:])
            r = rest.split()
            ents = self.select(sel, ctx)
            for e in ents:
                if r[0] == 'add':
                    e.tags.add(r[1])
                elif r[0] == 'remove':
                    e.tags.discard(r[1])
            return len(ents)
        if head == 'kill':
            ents = self.select(cmd[5:].strip() or '@s', ctx)
            self.log(cmd)
            for e in ents:
                self.entities.remove(e)
            return len(ents)
        if head == 'gamemode':
            sel, _ = split_selector(cmd.split(' ', 2)[2]) if len(t) > 2 else ('@s', '')
            modes = {'survival': 0, 'creative': 1, 'adventure': 2, 'spectator': 3}
            players = [e for e in self.select(sel, ctx) if e.is_player and e.data.get('playerGameType') != modes.get(t[1])]
            for pl in players:
                pl.data['playerGameType'] = modes.get(t[1], 0)
            self.log(cmd)
            return len(players)
        if head == 'bossbar':
            return self.bossbar(t, cmd)
        if head == 'compute':
            return self.compute(cmd, ctx)
        if head == 'time' and t[1:3] == ['query', 'gametime']:
            return self.tick
        if head == 'time' and t[1] == 'query' and t[2] in ('daytime', 'day', 'time'):
            clock = self.day_clock()
            if t[2] == 'daytime' or t[2] == 'day' and self.pack.format >= 101:      # 26.1+: the position in the day timeline
                return clock % 24000
            return clock // 24000 if t[2] == 'day' else clock
        if head == 'time' and t[1] in ('set', 'add') and re.fullmatch(r'-?\d+', t[2]):
            self.clock = (int(t[2]) + (self.day_clock() if t[1] == 'add' else 0), self.day_tick())
            self.log(cmd)
            return self.clock[0] % 24000
        if head == 'gamerule' and len(t) > 2 and t[1].split(':')[-1] in ('doDaylightCycle', 'advance_time'):
            self.clock = (self.day_clock(), self.day_tick())
            self.daylight = t[2] == 'true'
        if head == 'mcs_sim':                       # Sim.Do (TestLib): a scripted player action
            self.act(cmd[len('mcs_sim '):])
            return 1
        if head == 'advancement':
            return self.advancement_cmd(t, cmd, ctx)
        if head == 'give':
            sel, rest = split_selector(cmd[5:])
            stack, _, count = rest.strip().rpartition(' ') if re.search(r' \d+$', rest.strip()) else (rest.strip(), '', '1')
            item = parse_item(stack)
            item['count'] = int(count)
            players = [e for e in self.select(sel, ctx) if e.is_player]
            for pl in players:
                slot = next(i for i in range(36) if i not in pl.inv)
                pl.inv[slot] = dict(item)
            self.log(cmd)
            return len(players)
        if head == 'item' and t[1:3] == ['replace', 'entity']:
            return self.item_replace(t, cmd, ctx)
        if head == 'clear' and 'custom_data~' in cmd:
            sel, rest = split_selector(cmd[6:])
            r = rest.split()
            most = int(r[1]) if len(r) > 1 else None
            found = [(e, k) for e in self.select(sel, ctx) if e.is_player for k in list(e.inv) if item_matches(e.inv[k], r[0])]
            n = sum(e.inv[k]['count'] for e, k in found)
            if most != 0:
                for e, k in found:
                    del e.inv[k]
                if 'mcs_inv' not in cmd:
                    self.log(cmd)
            return n
        self.log(cmd)
        return 1

    def item_replace(self, t, cmd, ctx):
        """item replace entity <targets> <slot> with <item> [count] | from entity <source> <slot>"""
        sel, j = selector_at(t, 3)
        slot, how = t[j], t[j + 1]
        if how == 'with':
            stack = cmd.split(' ', j + 2)[j + 2]
            stack, count = stack.rsplit(' ', 1) if re.search(r' \d+$', stack) else (stack, 1)
            item = dict(parse_item(stack), count=int(count))
            item = None if item['id'] == 'minecraft:air' else item
        else:
            src, k = selector_at(t, j + 3)
            ents = self.select(src, ctx)
            if not ents:
                raise CommandError('No entity was found')
            item = ents[0].slot_item(t[k])
        targets = self.select(sel, ctx)
        for e in targets:
            e.set_slot(slot, item)
        if ':__inv/' not in self.fn or not (slot.startswith('container.') or 'mcs_inv' in cmd or 'inv_tmp' in cmd):   # InventoryLib's own: no trace
            self.log(cmd)
        return len(targets)

    def advancement_cmd(self, t, cmd, ctx):
        """grant / revoke <players> only <id>. Conditions are not simulated: only commands give an advancement."""
        sel, rest = split_selector(cmd.split(' ', 2)[2])
        r = rest.split()
        if len(r) != 2 or r[0] != 'only':
            self.log(cmd)
            return 1
        adv, rl = self.pack.advancement(r[1]), r[1]
        if adv is None and not rl.startswith('minecraft:'):
            raise CommandError(f"Unknown advancement '{rl}'")
        grant = t[1] == 'grant'
        hidden = ':__' in rl                         # the compiler's own (item clicks): no trace
        players = [e for e in self.select(sel, ctx) if e.is_player and (hidden or (rl in e.advancements) != grant)]
        if not hidden:
            self.log(cmd)
        for p in players:
            if not grant:
                p.advancements.discard(rl)
                continue
            p.advancements.add(rl)
            reward = (adv or {}).get('rewards', {}).get('function')
            if reward:
                self.run_function(reward, p)
        return len(players)

    # ---- compute (26.3+)
    def compute(self, cmd, ctx):
        """compute default integer|float <provider> [scale] — like the game: float math in 32 bits, int nodes
        checked against the int range, result floor(value × scale); failures return 0 silently."""
        m = re.match(r'compute default (integer|float) ', cmd)
        if not m:
            self.log(cmd)
            return 1
        rest = cmd[m.end():]
        end = snbt_end(rest)
        prov, scale = Snbt.parse(rest[:end]), rest[end:].strip()
        try:
            if m.group(1) == 'integer':
                return self.int_provider(prov, ctx)
            v = f32(self.float_provider(prov, ctx) * f32(float(scale) if scale else 1.0))
            if v != v or v in (float('inf'), float('-inf')):
                return 0
            return max(-2**31, min(2**31 - 1, math.floor(v)))
        except ArithmeticError:
            return 0

    def _ref(self, p):
        if isinstance(p, str):
            raise ArithmeticError(f'provider references ({p}) are not simulated')
        return p

    def int_provider(self, p, ctx):
        if isinstance(p, (int, float)):
            return int(p)
        p = self._ref(p)
        t = p['type'].replace('minecraft:', '')
        I = lambda q: self.int_provider(q, ctx)

        def safe(v):
            if not -2**31 <= v < 2**31:
                raise ArithmeticError(f"Value {v} can't be safely converted to int")
            return v
        if t == 'constant':
            return int(p['value'])
        if t == 'score':
            tg = p['target']
            h = tg.get('name') if isinstance(tg, dict) and tg.get('type', '').endswith('fixed') else (ctx.holder if ctx else None)
            return self.scores.get((h, p['score']), 0)
        if t in ('add', 'mul'):
            vals = [I(q) for q in p['inputs']]
            return safe(sum(vals) if t == 'add' else math.prod(vals))
        if t == 'sub':
            return safe(I(p['left']) - I(p['right']))
        if t in ('div', 'mod', 'floor_div', 'floor_mod'):
            a, b = I(p['left']), I(p['right'])
            if b == 0:
                raise ArithmeticError('/ by zero')
            q = abs(a) // abs(b) * (1 if (a < 0) == (b < 0) else -1)       # Java idiv
            if t == 'div':
                return wrap(q)
            if t == 'mod':
                return a - b * q
            if t == 'floor_div':
                return safe(a // b)
            return a % b
        if t in ('min', 'max'):
            return (min if t == 'min' else max)(I(q) for q in p['inputs'])
        if t == 'negate':
            return safe(-I(p['input']))
        if t == 'abs':
            return safe(abs(I(p['input'])))
        if t == 'from_float':
            v = self.float_provider(p['input'], ctx)
            return int(v) if v == v else 0
        raise ArithmeticError(f'int provider {t} is not simulated')

    def float_provider(self, p, ctx):
        if isinstance(p, (int, float)):
            return f32(float(p))
        p = self._ref(p)
        t = p['type'].replace('minecraft:', '')
        F = lambda q: self.float_provider(q, ctx)
        if t == 'constant':
            return f32(float(p['value']))
        if t == 'from_int':
            return f32(float(self.int_provider(p['input'], ctx)))
        if t in ('add', 'mul'):
            acc = f32(0.0 if t == 'add' else 1.0)
            for q in p['inputs']:
                acc = f32(acc + F(q) if t == 'add' else acc * F(q))
            return acc
        if t == 'sub':
            return f32(F(p['left']) - F(p['right']))
        if t == 'div':
            a, b = F(p['left']), F(p['right'])
            return f32(a / b) if b else (float('nan') if a == 0 else math.copysign(float('inf'), a) * (1 if math.copysign(1, b) > 0 else -1))
        if t in ('floor', 'ceil'):
            v = F(p['input'])
            return f32(float((math.floor if t == 'floor' else math.ceil)(v)))
        if t in ('sin', 'cos'):
            return mth_sin(F(p['input']), t == 'cos', self.pack.format >= 129)
        if t == 'negate':
            return -F(p['input'])
        if t == 'abs':
            return abs(F(p['input']))
        if t == 'sqrt':
            v = F(p['input'])
            return f32(math.sqrt(v)) if v >= 0 else float('nan')
        raise ArithmeticError(f'float provider {t} is not simulated')

    # ---- scoreboard
    def need_obj(self, obj):
        if obj not in self.objectives:
            raise CommandError(f"Unknown scoreboard objective '{obj}'")

    def holders(self, h, ctx):
        if h.startswith('@'):
            return [e.holder for e in self.select(h, ctx)]
        return [h]

    def get(self, h, obj, ctx):
        self.need_obj(obj)
        hs = self.holders(h, ctx)
        if len(hs) != 1 or (hs[0], obj) not in self.scores:
            raise CommandError(f'No score for {h} in {obj}')
        return self.scores[(hs[0], obj)]

    def scoreboard(self, t, cmd, ctx):
        if t[1] == 'objectives':
            if t[2] == 'add':
                if t[3] in self.objectives:
                    raise CommandError(f'An objective already exists by the name {t[3]}')
                self.objectives[t[3]] = t[4]
                return 1
            if t[2] == 'remove':
                self.need_obj(t[3])
                del self.objectives[t[3]]
                self.scores = {k: v for k, v in self.scores.items() if k[1] != t[3]}
                return 1
            self.log(cmd)
            return 1
        sub = t[2]
        if sub in ('set', 'add', 'remove'):
            obj = t[4]
            self.need_obj(obj)
            n = int(t[5])
            for h in self.holders(t[3], ctx):
                old = self.scores.get((h, obj), 0)
                self.scores[(h, obj)] = n if sub == 'set' else wrap(old + n if sub == 'add' else old - n)
            return 1
        if sub == 'get':
            return self.get(t[3], t[4], ctx)
        if sub == 'reset':
            if t[3] == '*':
                self.scores = {k: v for k, v in self.scores.items() if len(t) > 4 and k[1] != t[4]}
            else:
                for h in self.holders(t[3], ctx):
                    self.scores = {k: v for k, v in self.scores.items() if not (k[0] == h and (len(t) <= 4 or k[1] == t[4]))}
            return 1
        if sub == 'operation':
            tobj, op, sh, sobj = t[4], t[5], t[6], t[7]
            self.need_obj(tobj)
            src = self.get(sh, sobj, ctx)
            for h in self.holders(t[3], ctx):
                a = self.scores.get((h, tobj), 0)
                if op == '=':
                    r = src
                elif op == '+=':
                    r = wrap(a + src)
                elif op == '-=':
                    r = wrap(a - src)
                elif op == '*=':
                    r = wrap(a * src)
                elif op in ('/=', '%='):
                    if src == 0:
                        raise CommandError('Cannot divide by zero')
                    r = wrap(a // src) if op == '/=' else a % src      # Python floors, like Mth.floorDiv / floorMod
                elif op == '<':
                    r = min(a, src)
                elif op == '>':
                    r = max(a, src)
                elif op == '><':
                    r = src
                    self.scores[(sh, sobj)] = a
                else:
                    raise CommandError(f'bad operation {op}')
                self.scores[(h, tobj)] = r
            return 1
        if sub == 'enable':
            self.need_obj(t[4])
            for h in self.holders(t[3], ctx):
                self.enabled.add((h, t[4]))
            return 1
        if sub == 'display':
            return 1
        self.log(cmd)
        return 1

    def day_clock(self):
        """The time of day, counted from the first day: moves with the ticks unless the game rule stops it."""
        value, since = self.clock
        return value + (self.day_tick() - since if self.daylight else 0)

    def day_tick(self):
        """Before 26.1 the time of day moves on after the scheduled functions of the tick, the game time before them."""
        return self.tick - (1 if self.in_schedule and self.pack.format < 101 else 0)

    # ---- schedule
    def schedule_cmd(self, t):
        if t[1] == 'clear':
            n = len(self.schedule)
            self.schedule = [s for s in self.schedule if s[2] != t[2]]
            return n - len(self.schedule)
        rl, time = t[2], t[3]
        mode = t[4] if len(t) > 4 else 'replace'
        n = int(re.match(r'\d+', time).group())
        n *= {'t': 1, 's': 20, 'd': 24000}.get(time[-1], 1)
        if mode == 'replace':
            self.schedule = [s for s in self.schedule if s[2] != rl]
        elif any(s[0] == self.tick + n and s[2] == rl for s in self.schedule):
            return 1                             # append: the game keeps one run per function and tick
        self.seq += 1
        self.schedule.append((self.tick + n, self.seq, rl))
        return 1

    # ---- data
    def data(self, t, cmd, ctx=None):
        if t[1] == 'modify' and t[2] == 'storage':
            rl, path, action = t[3], t[4], t[5]
            root = self.storage.setdefault(rl, {})
            j = 6
            index = None
            if action == 'insert':
                index, j = int(t[6]), 7
            src = t[j]
            if src == 'value':
                value = Snbt.parse(cmd.split(' ', j + 1)[j + 1])
            elif src == 'from' and t[j + 1] == 'storage':
                value = nbt_get(self.storage.get(t[j + 2], {}), t[j + 3])
                if value is None:
                    raise CommandError(f'Found no elements matching {t[j + 3]}')
                value = json.loads(json.dumps(value))
            elif src == 'string' and t[j + 1] == 'storage':
                v = nbt_get(self.storage.get(t[j + 2], {}), t[j + 3])
                if v is None:
                    raise CommandError(f'Found no elements matching {t[j + 3]}')
                text = v if isinstance(v, str) else nbt_text(v)
                n = len(text)
                a = int(t[j + 4]) if len(t) > j + 4 else 0
                b = int(t[j + 5]) if len(t) > j + 5 else n
                a, b = (a if a >= 0 else n + a), (b if b >= 0 else n + b)
                if not (0 <= a <= b <= n):
                    raise CommandError(f'Invalid substring indices: {a} to {b} (length {n})')
                value = text[a:b]
            elif src == 'from' and t[j + 1] == 'entity' and '_inv ' in cmd:       # InventoryLib puts the player's items away
                sel, k = selector_at(t, j + 2)
                value = next((nbt_get(e.nbt(), t[k]) for e in self.select(sel, ctx)), None)
                if value is None:
                    raise CommandError(f'Found no elements matching {t[k]}')
                if t[k] == 'Inventory':
                    value = [it for it in value if it['Slot'] >= 0]
                value = json.loads(json.dumps(value))
            else:
                self.log(cmd)
                return 1
            if action == 'set':
                if nbt_get(root, path) == value and type(nbt_get(root, path)) is type(value):
                    return 0                              # "Nothing changed": the command fails (silently in functions)
                nbt_set(root, path, value)
            elif action in ('append', 'prepend', 'insert'):
                lst = nbt_get(root, path)
                if lst is None:
                    nbt_set(root, path, [])
                    lst = nbt_get(root, path)
                if not isinstance(lst, list):
                    raise CommandError(f'{path} is not a list')
                if action == 'append':
                    lst.append(value)
                elif action == 'prepend':
                    lst.insert(0, value)
                else:
                    if not -len(lst) - 1 <= index <= len(lst):
                        raise CommandError(f'Index {index} out of bounds')
                    lst.insert(index if index >= 0 else len(lst) + 1 + index, value)
            elif action == 'merge' and isinstance(value, dict):
                cur = nbt_get(root, path)
                if not isinstance(cur, dict):
                    nbt_set(root, path, {})
                    cur = nbt_get(root, path)
                cur.update(value)
            else:
                self.log(cmd)
            return 1
        if t[1] == 'merge' and t[2] == 'storage':
            root = self.storage.setdefault(t[3], {})
            value = Snbt.parse(cmd.split(' ', 4)[4])
            if isinstance(value, dict):
                root.update(value)
            return 1
        if t[2] == 'entity' and t[1] in ('modify', 'get'):
            sel, i = selector_at(t, 3)
            ents = self.select(sel, ctx)
            if not ents:
                raise CommandError('No entity was found')
            if t[1] == 'get':
                v = nbt_get(ents[0].nbt(), t[i]) if len(t) > i else ents[0].nbt()
                if v is None:
                    raise CommandError(f'Found no elements matching {t[i]}')
                if t[i:] != ['SelectedItemSlot']:       # read every tick by InventoryLib: no trace
                    self.log(cmd)
                scale = float(t[i + 1]) if len(t) > i + 1 else 1.0
                return int(math.floor(v * scale)) if isinstance(v, (int, float)) else len(v)
            if t[i + 1] == 'set' and t[i + 2] == 'value':
                value = Snbt.parse(cmd.split(' value ', 1)[1])
                for e in ents:
                    nbt_set(e.data, t[i], json.loads(json.dumps(value)))
            if t[i + 1:i + 4] == ['set', 'from', 'storage'] and '_inv ' in cmd:
                value = nbt_get(self.storage.get(t[i + 4], {}), t[i + 5])
                if value is None:
                    raise CommandError(f'Found no elements matching {t[i + 5]}')
                for e in ents:
                    nbt_set(e.data, t[i], json.loads(json.dumps(value)))
                return 1
            self.log(cmd)
            return 1
        if t[1] == 'remove' and t[2] == 'storage':
            return nbt_remove(self.storage.get(t[3], {}), t[4])
        if t[1] == 'get' and t[2] == 'storage':
            v = nbt_get(self.storage.get(t[3], {}), t[4])
            if v is None:
                raise CommandError(f'Found no elements matching {t[4]}')
            scale = float(t[5]) if len(t) > 5 else 1.0
            if isinstance(v, (int, float)):
                return int(math.floor(v * scale))
            return len(v)
        self.log(cmd)
        return 1

    # ---- bossbar (values only; everything is also logged)
    def bossbar(self, t, cmd):
        if t[1] == 'get':
            b = self.bossbars.get(t[2])
            if b is None:
                raise CommandError(f'No bossbar exists with the ID {t[2]}')
            return b.get(t[3], 0 if t[3] == 'value' else 100)
        if t[1] == 'add':
            self.bossbars.setdefault(t[2], {})
        if t[1] == 'set' and t[3] in ('value', 'max'):
            self.bossbars.setdefault(t[2], {})[t[3]] = int(t[4])
        if t[1] == 'remove':
            self.bossbars.pop(t[2], None)
        self.log(cmd)
        return 1

    # ---- entities
    def summon(self, cmd, ctx):
        m = re.match(r'summon (\S+)(?: (\S+) (\S+) (\S+))?(?: (.*))?$', cmd)
        etype = m.group(1)
        tags, data = [], {}
        if m.group(2):
            data['Pos'] = list(self.coords([m.group(i) for i in (2, 3, 4)], ctx, self.here_of(ctx)))
        if m.group(5):
            nbt = Snbt.parse(m.group(5))
            if isinstance(nbt, dict):
                tags = nbt.pop('Tags', [])
                data.update(nbt)
        etype = etype if ':' in etype else 'minecraft:' + etype
        e = Entity(etype, tags)
        if etype.endswith('_display'):          # what display entities save from the start
            e.data = {'transformation': {'left_rotation': [0.0, 0.0, 0.0, 1.0], 'right_rotation': [0.0, 0.0, 0.0, 1.0],
                                         'translation': [0.0, 0.0, 0.0], 'scale': [1.0, 1.0, 1.0]}}
        e.data.update(data)
        self.entities.append(e)
        self.log(cmd)
        return 1

    def teleport(self, t, cmd, ctx):
        try:
            return self._teleport(t, cmd, ctx)
        except (ValueError, IndexError):
            raise CommandError('unsupported tp form (use a destination entity or x y z [yaw pitch])')

    def _teleport(self, t, cmd, ctx):
        h = self.here_of(ctx)
        is_coord = lambda k: re.match(r'[~^]|-?[\d.]', k) is not None
        if t and not is_coord(t[0]):
            sel, j = selector_at(t, 0)
            targets, rest = self.select(sel, ctx), t[j:]
        else:
            targets, rest = ([ctx] if ctx is not None else []), t
        if len(rest) == 1:                                   # tp [targets] <destination entity>
            dest = self.select(rest[0], ctx)
            if len(dest) != 1:
                raise CommandError('tp needs exactly one destination entity')
            d = self.entity_here(dest[0])
            pos, rot = d[:3], [d.yaw, d.pitch]
        elif len(rest) >= 3:                                 # tp [targets] x y z [yaw pitch]
            pos, rot = self.coords(rest[:3], ctx, h), None
            if len(rest) >= 5:
                rot = [float(rest[3][1:] or 0) + h.yaw if rest[3].startswith('~') else float(rest[3]),
                       float(rest[4][1:] or 0) + h.pitch if rest[4].startswith('~') else float(rest[4])]
        else:
            raise CommandError('unsupported tp form')
        for e in targets:
            e.data['Pos'] = list(pos)
            if rot is not None:
                e.data['Rotation'] = list(rot)
        self.log(cmd)                                        # still part of the trace, like summon
        return len(targets)

    def select(self, sel, ctx):
        m = re.match(r'@([aeprsn])(?:\[(.*)\])?$', sel)
        if not m:
            return [e for e in self.entities if e.is_player and e.name == sel]   # a player name
        kind, args = m.group(1), m.group(2) or ''
        names = [a.partition('=')[0] for a in split_args(args)]
        if kind == 's' and ('limit' in names or 'sort' in names) or names.count('limit') > 1 or names.count('sort') > 1:
            raise CommandError(f"Option 'limit' / 'sort' isn't applicable here: {sel} (the game would not load this function)")
        if kind == 's':
            pool = [ctx] if ctx is not None else []
        elif kind in 'en':
            pool = [e for e in self.entities if e.alive]          # @e only selects living entities
        elif kind == 'a':
            pool = [e for e in self.entities if e.is_player]      # @a includes dead players
        else:
            pool = [e for e in self.entities if e.is_player and e.alive]    # @p / @r: filtered and sorted before the default limit=1
        limit = 1 if kind in 'pnr' else None
        sort = {'p': 'nearest', 'n': 'nearest', 'r': 'random'}.get(kind, 'arbitrary')
        origin = self.here_of(ctx)
        # x, y, z move the origin; dx, dy, dz select the entities whose hitbox touches the box [x, x+dx+1] …
        pos_args = {}
        for a in split_args(args):
            k, _, v = a.partition('=')
            if k in ('x', 'y', 'z', 'dx', 'dy', 'dz'):
                pos_args[k] = float(v)
        if any(k in pos_args for k in 'xyz'):
            origin = origin._replace(**{k: pos_args[k] for k in 'xyz' if k in pos_args})
        if any(k in pos_args for k in ('dx', 'dy', 'dz')):
            lo = [pos_args.get(k, o) for k, o in zip('xyz', origin[:3])]
            ext = [pos_args.get(k, 0.0) for k in ('dx', 'dy', 'dz')]
            box = [(min(l, l + d), max(l, l + d) + 1.0) for l, d in zip(lo, ext)]
            def touches(e, box=box):
                px, py, pz = self.entity_here(e)[:3]
                w, h = (0.3, 1.8) if e.is_player else (0.3, 1.95) if e.type == 'minecraft:villager' else (0.0, 0.0)
                for (a0, a1), (b0, b1) in zip(box, ((px - w, px + w), (py, py + h), (pz - w, pz + w))):
                    if b1 < a0 or b0 >= a1 + (1e-9 if b0 == b1 else 0.0):
                        return False
                return True
            pool = [e for e in pool if touches(e)]
        for a in split_args(args):
            k, _, v = a.partition('=')
            neg = v.startswith('!')
            v = v[1:] if neg else v
            if k == 'distance':
                pool = [e for e in pool if self.dist_ok(v, math.dist(self.entity_here(e)[:3], origin[:3]))]
            elif k == 'gamemode':
                modes = {'survival': 0, 'creative': 1, 'adventure': 2, 'spectator': 3}
                pool = [e for e in pool if ((e.data.get('playerGameType', 0) == modes.get(v)) != neg)]
            elif k == 'sort':
                sort = v
            elif k == 'type':
                v = v if ':' in v else 'minecraft:' + v
                pool = [e for e in pool if (e.type == v) != neg]
            elif k == 'tag':
                pool = [e for e in pool if ((v in e.tags) if v else bool(e.tags)) != neg]
            elif k == 'name':
                pool = [e for e in pool if (e.name == v) != neg]
            elif k == 'scores':
                for cond in split_args(v.strip('{}')):
                    obj, _, rng = cond.partition('=')
                    pool = [e for e in pool if self.score_matches(e.holder, obj, rng, e)]
            elif k == 'advancements':
                for cond in split_args(v.strip('{}')):
                    rl, _, want = cond.partition('=')
                    pool = [e for e in pool if e.is_player and (rl in e.advancements) == (want == 'true')]
            elif k == 'nbt':
                pat = Snbt.parse(v)
                pool = [e for e in pool if nbt_matches(pat, e.nbt()) != neg]
            elif k == 'limit':
                limit = int(v)
        if sort in ('nearest', 'furthest'):
            pool = sorted(pool, key=lambda e: math.dist(self.entity_here(e)[:3], origin[:3]), reverse=sort == 'furthest')
        elif sort == 'random':
            self.rng.shuffle(pool)
        return pool[:limit] if limit is not None else pool

    # ---- positions: the executing position, rotation and anchor (x, y, z, yaw, pitch, eyes)
    @staticmethod
    def entity_here(e):
        pos = e.data.get('Pos') or [0.0, 0.0, 0.0]
        rot = e.data.get('Rotation') or [0.0, 0.0]
        return Here(float(pos[0]), float(pos[1]), float(pos[2]), float(rot[0]), float(rot[1]), False)

    def here_of(self, c, p=None):
        """The position a command runs at: the one execute built (p), else the one inherited from the caller,
        else the executing entity's own."""
        if p is not None:
            return p
        if self.here is not None:
            return self.here
        return self.entity_here(c) if c is not None else Here(0.0, 0.0, 0.0, 0.0, 0.0, False)

    def select_at(self, sel, c, p):
        old, self.here = self.here, self.here_of(c, p)
        try:
            return self.select(sel, c)
        finally:
            self.here = old

    @staticmethod
    def local_offset(h, left, up, fwd, rounded=False):
        """^left ^up ^forward as a world offset (the game's LocalCoordinates)."""
        def cs(deg):                                # Mth.cos/sin of a float angle in degrees
            a = f32(f32(deg) * f32(0.017453292))
            return mth_sin(a, True, rounded), mth_sin(a, False, rounded)
        yaw, pitch = f32(h.yaw), f32(h.pitch)
        (f, f1), (f2, f3), (f4, f5) = cs(yaw + 90), cs(-pitch), cs(-pitch + 90)
        v1 = (f32(f * f2), f3, f32(f1 * f2))
        v2 = (f32(f * f4), f5, f32(f1 * f4))
        v3 = (-(v1[1] * v2[2] - v1[2] * v2[1]), -(v1[2] * v2[0] - v1[0] * v2[2]), -(v1[0] * v2[1] - v1[1] * v2[0]))
        return tuple(v1[i] * fwd + v2[i] * up + v3[i] * left for i in range(3))

    def coords(self, toks, c, h):
        """Three coordinates (absolute, ~relative or ^local) → an absolute (x, y, z). As in the game, an absolute x or z
        without a decimal point is the middle of the block (8 → 8.5); block positions round down, so it does not matter there."""
        if toks[0].startswith('^') or toks[1].startswith('^') or toks[2].startswith('^'):
            if not all(k.startswith('^') for k in toks):
                raise CommandError('cannot mix world and local coordinates')
            left, up, fwd = (float(k[1:]) if len(k) > 1 else 0.0 for k in toks)
            oy = eye_height(c) if h.eyes else 0.0
            dx, dy, dz = self.local_offset(h, left, up, fwd, self.pack.format >= 129)
            return (h.x + dx, h.y + oy + dy, h.z + dz)
        out = []
        for i, (k, base) in enumerate(zip(toks, (h.x, h.y, h.z))):
            if k.startswith('~'):
                out.append(base + (float(k[1:]) if len(k) > 1 else 0.0))
            else:
                out.append(float(k) + (0.5 if i != 1 and re.fullmatch(r'-?\d+', k) else 0.0))
        return tuple(out)

    @staticmethod
    def look_at(h, c, target):
        """The rotation that looks from the anchor of h at target."""
        oy = eye_height(c) if h.eyes else 0.0
        dx, dy, dz = target[0] - h.x, target[1] - (h.y + oy), target[2] - h.z
        flat = math.sqrt(dx * dx + dz * dz)
        yaw = wrap_degrees(math.degrees(math.atan2(-dx, dz)))
        pitch = wrap_degrees(-math.degrees(math.atan2(dy, flat)))
        return yaw, pitch

    @staticmethod
    def dist_ok(spec, d):
        lo, dots, hi = spec.partition('..')
        if not dots:
            return d == float(lo)
        return (not lo or d >= float(lo)) and (not hi or d <= float(hi))

    # ---- execute
    def execute(self, t, cmd, ctx):
        ctxs = [(ctx, None)]                      # (executing entity, position built by this chain or None = inherited)
        stores = []
        i = 0
        while i < len(t):
            w = t[i]
            if w in ('if', 'unless'):
                want = w == 'if'
                kind = t[i + 1]
                if kind == 'score':
                    h, obj = t[i + 2], t[i + 3]
                    if t[i + 4] == 'matches':
                        test = lambda c, p, h=h, obj=obj, r=t[i + 5]: self.score_matches(h, obj, r, c)
                        i += 6
                    else:
                        test = lambda c, p, h=h, obj=obj, op=t[i + 4], h2=t[i + 5], o2=t[i + 6]: self.score_compare(h, obj, op, h2, o2, c)
                        i += 7
                elif kind == 'entity':
                    sel = t[i + 2]
                    if i + 3 >= len(t):                 # last subcommand: the result is the number of matches
                        n = sum(len(self.select_at(sel, c, p)) for c, p in ctxs)
                        r = n if want else (1 if n == 0 else 0)
                        return self.finish_stores(stores, r, r > 0)
                    test = lambda c, p, s=sel: bool(self.select_at(s, c, p))
                    i += 3
                elif kind == 'data' and t[i + 2] == 'storage':
                    # a path starting with {…} is a filter on the whole storage
                    test = lambda c, p, rl=t[i + 3], pa=t[i + 4]: (nbt_matches(Snbt.parse(pa), self.storage.get(rl, {})) if pa.startswith('{')
                                                                  else nbt_get(self.storage.get(rl, {}), pa) is not None)
                    i += 5
                elif kind == 'data' and t[i + 2] == 'entity' and re.match(r'(interaction|attack)\b', t[selector_at(t, i + 3)[1]]):
                    # the clicks an interaction entity remembers (other entity NBT is not simulated here)
                    sel, j = selector_at(t, i + 3)
                    key, brace, pattern = t[j].partition('{')
                    def test(c, p, sel=sel, key=key, pattern=Snbt.parse(brace + pattern) if brace else None):
                        found = [nbt_get(e.nbt(), key) for e in self.select_at(sel, c, p)]
                        return any(v is not None and (pattern is None or nbt_matches(pattern, v)) for v in found)
                    i = j + 1
                elif kind == 'items' and t[i + 2] == 'entity':
                    sel, j = selector_at(t, i + 3)
                    slot, pred = t[j], t[j + 1]
                    if j + 2 >= len(t):                 # last subcommand: the result is how many items match
                        n = sum(it['count'] for c, p in ctxs for e in self.select_at(sel, c, p) for it in e.slot_items(slot) if item_matches(it, pred))
                        r = n if want else (1 if n == 0 else 0)
                        return self.finish_stores(stores, r, r > 0)
                    test = lambda c, p, sel=sel, slot=slot, pred=pred: any(item_matches(it, pred) for e in self.select_at(sel, c, p) for it in e.slot_items(slot))
                    i = j + 2
                elif kind == 'predicate' and '"input":{' in t[i + 2]:       # is a key down? (inline, as InventoryLib writes it)
                    want_keys = json.loads(t[i + 2][t[i + 2].index('"input":') + 8:].split('}')[0] + '}')
                    test = lambda c, p, keys=want_keys: c is not None and c.is_player and all((k in c.keys_down) == v for k, v in keys.items())
                    i += 3
                elif kind == 'dimension':                # only the overworld exists in the simulator
                    test = lambda c, p, d=t[i + 2]: d in ('overworld', 'minecraft:overworld')
                    i += 3
                elif kind == 'loaded':
                    test = lambda c, p: True
                    i += 5
                elif kind == 'block' and (t[i + 5].endswith(':mcs/ray_through') or i >= 6 and t[i - 1].endswith(':mcs/ray_through')):
                    # RayLib (and the through: block after it): a world of air, except for the blocks placed with setblock
                    def test(c, p, co=t[i + 2:i + 5], block=t[i + 5]):
                        there = self.blocks.get(tuple(math.floor(v) for v in self.coords(co, c, self.here_of(c, p))), 'minecraft:air')
                        return there in RAY_THROUGH if block.startswith('#') else there == block
                    i += 6
                else:
                    self.log(cmd)                       # blocks, items, predicates…: not simulated
                    return 0
                ctxs = [(c, p) for c, p in ctxs if test(c, p) == want]
                if not ctxs and i < len(t):             # a failed condition in the middle ends the chain: nothing is stored
                    return 0
                if i >= len(t):
                    return self.finish_stores(stores, len(ctxs), len(ctxs) > 0)
            elif w == 'as':
                sel, i = selector_at(t, i + 1)
                ctxs = [(e, self.here_of(c, p)) for c, p in ctxs for e in self.select_at(sel, c, p)]
            elif w == 'at':
                sel, i = selector_at(t, i + 1)
                ctxs = [(c, self.entity_here(e)._replace(eyes=self.here_of(c, p).eyes)) for c, p in ctxs for e in self.select_at(sel, c, p)]
            elif w == 'positioned':
                if t[i + 1] == 'as':
                    sel, i = selector_at(t, i + 2)
                    ctxs = [(c, self.here_of(c, p)._replace(**dict(zip('xyz', self.entity_here(e)[:3]))))
                            for c, p in ctxs for e in self.select_at(sel, c, p)]
                else:                                   # positioned <pos> also resets the anchor to the feet
                    ctxs = [(c, self.here_of(c, p)._replace(eyes=False, **dict(zip('xyz', self.coords(t[i + 1:i + 4], c, self.here_of(c, p)))))) for c, p in ctxs]
                    i += 4
            elif w == 'rotated':
                if t[i + 1] == 'as':
                    sel, i = selector_at(t, i + 2)
                    ctxs = [(c, self.here_of(c, p)._replace(yaw=self.entity_here(e).yaw, pitch=self.entity_here(e).pitch))
                            for c, p in ctxs for e in self.select_at(sel, c, p)]
                else:
                    def rot(k, base):
                        return base + (float(k[1:]) if len(k) > 1 else 0.0) if k.startswith('~') else float(k)
                    ctxs = [(c, self.here_of(c, p)._replace(yaw=rot(t[i + 1], self.here_of(c, p).yaw), pitch=rot(t[i + 2], self.here_of(c, p).pitch)))
                            for c, p in ctxs]
                    i += 3
            elif w == 'facing':
                if t[i + 1] == 'entity':
                    sel, i = selector_at(t, i + 2)
                    anchor = t[i]
                    i += 1
                    new = []
                    for c, p in ctxs:
                        h = self.here_of(c, p)
                        for e in self.select_at(sel, c, p):
                            tp = self.entity_here(e)
                            target = (tp.x, tp.y + (eye_height(e) if anchor == 'eyes' else 0.0), tp.z)
                            yaw, pitch = self.look_at(h, c, target)
                            new.append((c, h._replace(yaw=yaw, pitch=pitch)))
                    ctxs = new
                else:
                    new = []
                    for c, p in ctxs:
                        h = self.here_of(c, p)
                        yaw, pitch = self.look_at(h, c, self.coords(t[i + 1:i + 4], c, h))
                        new.append((c, h._replace(yaw=yaw, pitch=pitch)))
                    ctxs = new
                    i += 4
            elif w == 'anchored':
                ctxs = [(c, self.here_of(c, p)._replace(eyes=t[i + 1] == 'eyes')) for c, p in ctxs]
                i += 2
            elif w == 'summon':                         # a new entity here, which becomes the executor (1.19.4+)
                new = []
                for c, p in ctxs:
                    h = self.here_of(c, p)
                    self.summon(f'summon {t[i + 1]} {h.x!r} {h.y!r} {h.z!r}', c)
                    new.append((self.entities[-1], self.here_of(c, p)))
                ctxs = new
                i += 2
            elif w == 'align':
                def al(h, axes):
                    return h._replace(**{a: float(math.floor(getattr(h, a))) for a in axes})
                ctxs = [(c, al(self.here_of(c, p), t[i + 1])) for c, p in ctxs]
                i += 2
            elif w == 'on' and t[i + 1] in ('target', 'attacker'):
                # interaction entities: the player who clicked / hit it last; other entities have no targets here and stay
                key = 'interaction' if t[i + 1] == 'target' else 'attack'
                new = []
                for c, p in ctxs:
                    if c is None or c.type != 'minecraft:interaction':
                        new.append((c, p))
                        continue
                    who = nbt_get(c.data, key + '.player')
                    new.extend((e, self.here_of(c, p)) for e in self.entities if e.is_player and e.name == who)
                ctxs = new
                i += 2
            elif w in ('in', 'on'):
                i += 2
            elif w == 'store':
                mode = t[i + 1]
                if t[i + 2] == 'score':
                    stores.append((mode, 'score', t[i + 3], t[i + 4]))
                    i += 5
                elif t[i + 2] == 'storage':
                    stores.append((mode, 'storage', t[i + 3], t[i + 4], t[i + 5], float(t[i + 6])))
                    i += 7
                elif t[i + 2] == 'bossbar':
                    stores.append((mode, 'bossbar', t[i + 3], t[i + 4]))
                    i += 5
                elif t[i + 2] == 'entity':
                    sel, j = selector_at(t, i + 3)
                    stores.append((mode, 'entity', cmd, sel, t[j], t[j + 1], float(t[j + 2])))
                    i = j + 3
                else:
                    self.log(cmd)
                    return 0
            elif w == 'run':
                inner = ' '.join(t[i + 1:])
                total, ok = 0, False
                for c, p in ctxs:
                    old, self.here = self.here, self.here_of(c, p)
                    try:
                        r = self.run(inner, c)
                    finally:
                        self.here = old
                    total, ok = r, ok or r != 0 or inner.startswith(('function', 'tellraw', 'say', 'summon', 'tag'))
                    self.finish_stores(stores, r, r != 0 or inner.startswith('summon'), c)
                return total if ctxs else 0
            else:
                self.log(cmd)
                return 0
        return len(ctxs)

    def finish_stores(self, stores, result, success, ctx=None):
        for s in stores:
            v = result if s[0] == 'result' else (1 if success else 0)
            if s[1] == 'score':
                self.need_obj(s[3])
                for h in self.holders(s[2], ctx):
                    self.scores[(h, s[3])] = wrap(int(v))
            elif s[1] == 'storage':
                typ, scale = s[4], s[5]
                val = v * scale
                val = float(val) if typ in ('float', 'double') else int(val)
                if typ == 'float':
                    val = shortest_f32(val)
                elif typ in ('byte', 'short', 'int', 'long'):
                    val = int(math.floor(v * scale))
                nbt_set(self.storage.setdefault(s[2], {}), s[3], val)
            elif s[1] == 'bossbar':
                self.bossbars.setdefault(s[2], {})[s[3]] = int(v)
                self.log(f'bossbar set {s[2]} {s[3]} {int(v)}  (stored)')
            elif s[1] == 'entity':
                val = v * s[6]
                val = float(val) if s[5] in ('float', 'double') else int(val)
                for e in self.select(s[3], ctx):
                    nbt_set(e.data, s[4], val)
                self.log(s[2])
        return result

    def score_matches(self, h, obj, r, ctx):
        hs = self.holders(h, ctx)
        if len(hs) != 1 or (hs[0], obj) not in self.scores:
            return False
        v = self.scores[(hs[0], obj)]
        if '..' in r:
            lo, hi = r.split('..')
            return (lo == '' or v >= int(lo)) and (hi == '' or v <= int(hi))
        return v == int(r)

    def score_compare(self, h, obj, op, h2, o2, ctx):
        a, b = self.holders(h, ctx), self.holders(h2, ctx)
        if len(a) != 1 or len(b) != 1 or (a[0], obj) not in self.scores or (b[0], o2) not in self.scores:
            return False
        x, y = self.scores[(a[0], obj)], self.scores[(b[0], o2)]
        return {'<': x < y, '<=': x <= y, '=': x == y, '>': x > y, '>=': x >= y}[op]

    # ---- text
    def render(self, raw, ctx):
        try:
            comp = Snbt.parse(raw)
        except Exception:
            return raw
        return self.comp_text(comp, ctx)

    def nbt_shown(self, v, c, ctx):
        """A value of an nbt component. 26.1+ shows strings with quotes, unless they are interpreted as components."""
        if self.pack.format < 101:
            return nbt_text(v)
        if c.get('interpret') in (True, 1):
            return self.comp_text(v, ctx) if isinstance(v, (str, list, dict)) else ''     # a number is no component
        if not isinstance(v, str):
            return nbt_text(v)
        q = "'" if '"' in v and "'" not in v else '"'
        return q + v.replace('\\', '\\\\').replace(q, '\\' + q) + q

    def comp_text(self, c, ctx):
        if isinstance(c, str):
            return c
        if isinstance(c, list):
            return ''.join(self.comp_text(x, ctx) for x in c)
        if not isinstance(c, dict):
            return str(c)
        s = ''
        if 'text' in c:
            s = str(c['text'])
        elif 'score' in c:
            sc = c['score']
            try:
                s = str(self.get(sc['name'], sc['objective'], ctx))
            except CommandError:
                s = ''
        elif 'nbt' in c and 'storage' in c:
            v = nbt_get(self.storage.get(c['storage'], {}), c['nbt'])
            values = [] if v is None else v if isinstance(v, list) and c['nbt'].endswith('[]') else [v]
            s = c.get('separator', ', ').join(self.nbt_shown(x, c, ctx) for x in values)
        elif 'selector' in c:
            ents = self.select(c['selector'], ctx)
            s = ', '.join(e.type.split(':')[1] for e in ents)
        elif 'nbt' in c:
            s = f'<nbt {c["nbt"]}>'
        elif 'translate' in c:
            s = c['translate']
        return s + ''.join(self.comp_text(x, ctx) for x in c.get('extra', []))

    # ---- driver
    def load(self):
        self.chain = 0
        try:
            for f in self.pack.tag('minecraft:load'):
                self.run_function(f, None)
        except ChainLimit:
            self.error('maxCommandChainLength exceeded (infinite loop?)')

    # ---- scripted players
    def stat(self, player, criterion, n=1):
        for obj, crit in self.objectives.items():
            if crit == criterion:
                key = (player.name, obj)
                self.scores[key] = wrap(self.scores.get(key, 0) + n)

    def act(self, action):
        try:
            self.do_action(action)
        except (IndexError, ValueError):
            self.error(f'the action "{action}" is incomplete or has a wrong value (see docs/compiling.md)')

    def do_action(self, action):
        w = action.split()
        if w == ['reload']:                  # /reload: #load runs again; scores, storage and schedules are kept
            self.emit(f'* {action}')
            self.load()
            return
        verb, name = w[0], w[1]
        p = next((e for e in self.entities if e.is_player and e.name == name), None)
        self.emit(f'* {action}')
        if verb == 'join':
            if p is not None:
                return
            if name in self.offline:
                p = self.offline.pop(name)
            else:
                p = Entity('minecraft:player', [], name)
                p.data = {'playerGameType': 0, 'Pos': [0.5, 64.0, 0.5], 'Rotation': [0.0, 0.0], 'Dimension': 'minecraft:overworld'}
            self.entities.append(p)
            return
        if p is None:
            self.error(f'{name} is not online')
            return
        if verb == 'leave':
            self.entities.remove(p)
            self.offline[name] = p
            self.stat(p, 'minecraft.custom:minecraft.leave_game')
        elif verb == 'die':
            p.alive = False
            self.stat(p, 'deathCount')
            self.stat(p, 'minecraft.custom:minecraft.deaths')
        elif verb == 'respawn':
            p.alive = True
        elif verb == 'kill':
            self.stat(p, 'totalKillCount')
        elif verb == 'use':
            item = w[2] if ':' in w[2] else 'minecraft:' + w[2]
            self.stat(p, 'minecraft.used:' + item.replace(':', '.'))
        elif verb == 'click':
            it = p.inv.get(p.selected) or p.inv.get(-106)
            if it:
                self.stat(p, 'minecraft.used:' + it['id'].replace(':', '.'))
            # using_item advancements: the first hand whose item matches one is the one being used
            for hand in (p.inv.get(p.selected), p.inv.get(-106)):
                hits = [rw for pred, rw in self.pack.using_item() if hand and item_pred_matches(hand, pred)]
                if hits:
                    for rw in hits:
                        self.run_function(rw, p)
                    break
        elif verb in ('interact', 'attack'):  # the game stores the UUID of the player; here it is the name
            for e in self.entities:
                if e.type == 'minecraft:interaction' and w[2] in e.tags:
                    e.data['interaction' if verb == 'interact' else 'attack'] = {'player': name, 'timestamp': self.tick + 1}
        elif verb == 'move':
            p.data['Pos'] = [float(w[2]), float(w[3]), float(w[4])]
        elif verb == 'look':
            p.data['Rotation'] = [float(w[2]), float(w[3])]
        elif verb == 'hold':
            p.selected = int(w[2])
        elif verb == 'keys':                  # the movement keys that are down from now on: "keys Ann sneak jump"
            p.keys_down = set(w[2:])
        elif verb == 'leftclick':             # left button in the air: a piercing weapon runs the enchantment of the pack
            if p.inv.get(p.selected, {}).get('custom', {}).get('mcs_inv', {}).get('c'):
                self.run_function(p.inv[p.selected]['custom']['mcs_inv']['ns'] + ':__inv/left', p)
        elif verb == 'drop':                  # Q: the held item leaves the inventory
            it = p.inv.pop(p.selected, None)
            if it:
                e = Entity('minecraft:item', [])
                e.data = {'Item': to_nbt(it), 'Pos': list(p.data['Pos'])}
                self.entities.append(e)
                self.stat(p, 'minecraft.custom:minecraft.drop', it['count'])
        elif verb == 'offhand':
            k = int(w[2])
            p.inv[k], p.inv[-106] = p.inv.get(-106), p.inv.get(k)
            p.inv = {s: v for s, v in p.inv.items() if v is not None}
        elif verb == 'stat':
            self.stat(p, w[2], int(w[3]) if len(w) > 3 else 1)
        elif verb == 'trigger':
            obj = w[2]
            if self.objectives.get(obj) != 'trigger' or (name, obj) not in self.enabled:
                self.error(f'{name} cannot trigger {obj} (not a trigger objective, or not enabled)')
                return
            self.enabled.discard((name, obj))
            mode, n = (w[3], int(w[4])) if len(w) > 4 else ('add', 1)
            old = self.scores.get((name, obj), 0)
            self.scores[(name, obj)] = n if mode == 'set' else wrap(old + n)
        else:
            self.error(f'unknown action: {action}')

    def run_actions(self):
        for a in [a for t, a in self.actions if t == self.tick]:
            self.act(a)

    def step(self):
        """One game tick: scripted actions, #tick functions, then scheduled functions that are due."""
        self.tick += 1
        self.chain = 0
        self.in_schedule = False
        self.run_actions()
        try:
            for f in self.pack.tag('minecraft:tick'):
                self.run_function(f, None)
            # one at a time: a function may replace or clear another one that is due in the same tick
            while self.schedule and min(self.schedule)[0] <= self.tick:
                due = min(self.schedule)
                self.schedule.remove(due)
                self.chain = 0
                self.in_schedule = True
                self.run_function(due[2], None)
        except ChainLimit:
            self.error('maxCommandChainLength exceeded (infinite loop?)')

    def run_all(self, ticks=None, actions=()):
        self.actions = sorted(actions)
        last = max((t for t, _ in self.actions), default=0)
        self.run_actions()                                       # tick 0: before load
        self.load()
        if ticks is None:
            if self.pack.tag('minecraft:tick'):
                ticks = max(DEFAULT_TICK_RUN, last + 5)
            else:
                idle = 0
                # <ns>:__rt/notice (the runtime mod warning) waits for a player as long as nobody is online;
                # it does not keep the run going on its own
                def busy():
                    return any(not s[2].endswith(':__rt/notice') for s in self.schedule)
                while (busy() or any(t > self.tick for t, _ in self.actions)) and idle < MAX_IDLE_TICKS:
                    nxt = [s[0] for s in self.schedule] + [t for t, _ in self.actions if t > self.tick]
                    self.tick = min(nxt) - 1                         # jump to the next tick with something to do
                    self.step()
                    idle += 1
                return
        for _ in range(ticks):
            self.step()


def parse_item(stack):
    """'id{nbt}' (≤1.20.4) or 'id[component=value,…]' (1.20.5+) → {"id", "custom"}"""
    m = re.match(r'([a-z0-9_.:-]+)(.*)$', stack, re.S)
    iid, rest = m.group(1), m.group(2)
    iid = iid if ':' in iid else 'minecraft:' + iid
    custom = {}
    if rest.startswith('{'):
        tag = Snbt.parse(rest)
        custom = tag if isinstance(tag, dict) else {}
    elif rest.startswith('['):
        for comp in split_args(rest[1:-1]):
            k, _, v = comp.partition('=')
            if k.strip() in ('minecraft:custom_data', 'custom_data'):
                custom = Snbt.parse(v)
    return {'id': iid, 'custom': custom}


def item_matches(item, pred):
    """`execute if items` predicate: '*' or an ID, optionally [minecraft:custom_data~{…}] / [custom_data={…}]."""
    if not item:
        return False
    m = re.match(r'(\*|[a-z0-9_.:-]+)(?:\[(.*)\])?$', pred, re.S)
    pid = m.group(1)
    if pid != '*' and item['id'] != (pid if ':' in pid else 'minecraft:' + pid):
        return False
    for test in split_args(m.group(2) or ''):
        mm = re.match(r'(?:minecraft:)?custom_data(~|=)(.*)$', test, re.S)
        if not mm:
            return False                         # other component tests: not simulated
        want = Snbt.parse(mm.group(2))
        if not (nbt_matches(want, item['custom']) if mm.group(1) == '~' else want == item['custom']):
            return False
    return True


def shortest_f32(x):
    """A float rounded to 32 bits, as the shortest decimal that reads back to it (like Java's Float.toString)."""
    f = f32(x)
    for digits in range(1, 10):
        d = float(f'{f:.{digits}g}')
        if f32(d) == f:
            return d
    return f


def f32(x):
    """Round to a 32-bit float (Java float arithmetic)."""
    try:
        return struct.unpack('f', struct.pack('f', x))[0]
    except OverflowError:
        return math.copysign(float('inf'), x)


_SIN = None


def mth_sin(x, cos=False, rounded=False):
    """net.minecraft.util.Mth.sin/cos: a 65536-entry float table indexed by (long)(x·10430.378…) & 65535.
    rounded (26.4+): the index of |x| is rounded to the nearest entry, and the entries at 0, π/2, π, 3π/2 are exact."""
    global _SIN
    if _SIN is None:
        _SIN = [f32(math.sin(i / 10430.378350470453)) for i in range(65536)]
    if rounded:
        i = int(abs(x) * 10430.378350470453 + (16384.0 if cos else 0.0) + 0.5) & 65535
        r = {0: 0.0, 16384: 1.0, 32768: 0.0, 49152: -1.0}.get(i, _SIN[i])
        return -r if x < 0 and not cos else r
    v = x * 10430.378350470453 + (16384.0 if cos else 0.0)
    return _SIN[int(v) & 65535]                       # int() truncates toward zero, like d2l


def snbt_end(s):
    """Length of the SNBT value at the start of s (a compound/list, or a bare word)."""
    depth, quote, i = 0, None, 0
    while i < len(s):
        ch = s[i]
        if quote:
            if ch == '\\':
                i += 1
            elif ch == quote:
                quote = None
        elif ch in '"\'':
            quote = ch
        elif ch in '{[':
            depth += 1
        elif ch in '}]':
            depth -= 1
            if depth == 0:
                return i + 1
        elif ch == ' ' and depth == 0:
            return i
        i += 1
    return len(s)


def item_pred_matches(item, pred):
    """Advancement item predicate: optional "items" and predicates.minecraft:custom_data (SNBT string or object)."""
    items = pred.get('items')
    if items:
        ids = [items] if isinstance(items, str) else items
        if item['id'] not in [i if ':' in i else 'minecraft:' + i for i in ids]:
            return False
    cd = pred.get('predicates', {}).get('minecraft:custom_data')
    if cd is not None:
        return nbt_matches(Snbt.parse(cd) if isinstance(cd, str) else cd, item['custom'])
    return True


def nbt_matches(pattern, value):
    """NBT partial match, as in nbt={…} selectors: compounds by key, lists by 'every pattern element matches some element'."""
    if isinstance(pattern, dict):
        return isinstance(value, dict) and all(k in value and nbt_matches(v, value[k]) for k, v in pattern.items())
    if isinstance(pattern, list):
        return isinstance(value, list) and all(any(nbt_matches(p, v) for v in value) for p in pattern)
    if isinstance(pattern, (int, float)) and isinstance(value, (int, float)):
        return pattern == value
    return pattern == value


def split_selector(s):
    """'@e[tag=a] rest' → ('@e[tag=a]', ' rest')"""
    s = s.lstrip()
    depth = 0
    for i, ch in enumerate(s):
        if ch == '[':
            depth += 1
        elif ch == ']':
            depth -= 1
        elif ch == ' ' and depth == 0:
            return s[:i], s[i:]
    return s, ''


def selector_at(t, i):
    """Joins tokens of a selector that contains spaces; returns (selector, next index)."""
    s = t[i]
    while s.count('[') > s.count(']'):
        i += 1
        s += ' ' + t[i]
    return s, i + 1


def split_args(args):
    out, depth, cur = [], 0, ''
    for ch in args:
        if ch in '[{':
            depth += 1
        elif ch in ']}':
            depth -= 1
        if ch == ',' and depth == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    return out


class UsageError(Exception):
    pass


def parse_actions(specs):
    """["5 die Steve", …] → [(5, "die Steve"), …]"""
    out = []
    for spec in specs:
        t, _, action = spec.strip().partition(' ')
        if not t.isdigit() or not action.strip():
            raise UsageError(f'--do "{spec}": write a tick and an action, e.g. --do "0 join Steve"')
        out.append((int(t), action.strip()))
    return out


def simulate(pack_dir, fmt=None, ticks=None, actions=(), runtime=False):
    """Runs a pack and returns the output lines. actions: [(tick, "join Steve"), …]"""
    return simulate_state(pack_dir, fmt, ticks, actions, runtime)[0]


def simulate_state(pack_dir, fmt=None, ticks=None, actions=(), runtime=False):
    """Like simulate(), but also returns the finished Sim (scores, storage, the tick it stopped at).
    runtime: simulate a server with the MC# runtime mod (mcs.jar) installed."""
    lines = []
    sim = Sim(Pack(pack_dir, fmt), lines.append, runtime)
    sim.run_all(ticks, actions)
    return lines, sim


# ---------------------------------------------------------------------------------------------- mcs test
TEST_MARK, TEST_SEP = chr(0xE0F1), chr(0xE0F2)   # Codegen.Test.cs
MAX_TEST_TICKS = 12000                           # a test that still waits after 10 minutes of game time fails


class Problem(str):
    """What a test complains about, with the place of the assertion and its values for editors (mcs test --json)."""
    file = line = want = got = None


def run_test(pack, info, test):
    """One [Test] method in a new world. Returns (problems, output lines after the start)."""
    lines, problems = [], []
    sim = Sim(pack, lines.append)
    sim.actions = []
    log_error, log_text = sim.error, sim.emit

    def error(msg):
        problems.append(f'the game would refuse: {msg}')
        log_error(msg)

    def emit(text):
        if not text.startswith(TEST_MARK):
            return log_text(text)
        number, *values = text[1:].split(TEST_SEP)
        a = info['asserts'][int(number)]
        if a['bool']:
            values = [{'0': 'false', '1': 'true'}.get(v, v) for v in values]
        elif a['scale'] != 1:
            values = [f'{int(v) / a["scale"]:.6f}'.rstrip('0').rstrip('.') for v in values]
        said = f'{a["file"]}({a["line"]}): {" ".join(a["text"].split())}'
        if len(values) == 2:
            said += f' — both are {values[1]}' if a['not'] else f' — expected {values[0]}, got {values[1]}'
        if a.get('message', '') not in a['text']:   # a constant with a name
            said += f' ({a["message"]})'
        if sim.tick:
            said += f' [tick {sim.tick}]'
        said = Problem(said)
        said.file, said.line = a['file'], a['line']
        if len(values) == 2 and not a['not']:
            said.want, said.got = values
        problems.append(said)
    sim.error, sim.emit = error, emit
    sim.load()
    start = len(lines)
    sim.chain = 0
    try:
        sim.run_function(test['function'], None)
    except ChainLimit:
        error('maxCommandChainLength exceeded (infinite loop?)')

    def waiting():                               # Wait() in the test: its next part is scheduled
        return any(f.startswith(test['function'] + '/') for _, _, f in sim.schedule)
    first = sim.tick
    while waiting() or sim.tick - first < test['ticks']:
        if sim.tick - first >= MAX_TEST_TICKS:
            problems.append(f'still waiting after {MAX_TEST_TICKS} ticks')
            break
        sim.step()
    holder, objective = info['count'].split(' ')
    if not problems and not sim.scores.get((holder, objective), 0):
        problems.append('no Assert ran: the test checks nothing')
    return problems, lines[start:]


def run_tests(pack_dir, manifest, formats=None, names=None, only=None, out=print, exactly=None, as_json=False):
    """All tests on every layer of the pack. Returns the exit code. as_json: one line of JSON per test."""
    layers = []
    for fmt in formats or Pack(pack_dir).formats:
        pack = Pack(pack_dir, fmt)
        path = pack._find(os.path.join('data', *manifest.split('/')))
        layers.append((fmt, pack, json.load(open(path, encoding='utf-8'))))
    order, results = [], {}                      # results: test name → [(problems, output, [pack formats])]
    for fmt, pack, info in layers:
        for test in info['tests']:
            if only and only.lower() not in test['name'].lower() or exactly and test['name'] not in exactly:
                continue
            if test['name'] not in results:
                order.append(test)
                results[test['name']] = []
            try:
                problems, lines = run_test(pack, info, test)
            except Exception as e:
                if os.environ.get('MCS_DEBUG', '0') not in ('', '0'):
                    raise
                problems, lines = [f'the simulator failed ({type(e).__name__}: {e}); MCS_DEBUG=1 shows the details'], []
            same = next((r for r in results[test['name']] if r[0] == problems), None)
            if same:
                same[2].append(fmt)
            else:
                results[test['name']].append((problems, lines, [fmt]))
    if not order:
        out(f'error: no test has "{only}" in its name' if only else f'error: no test is called {" or ".join(exactly)}' if exactly else 'error: there are no [Test] methods (use TestLib;)')
        return 1
    failed = 0
    for test in order:
        bad = [r for r in results[test['name']] if r[0]]
        failed += bool(bad)
        if as_json:
            out(json.dumps({'test': test['name'], 'file': test['file'], 'line': test['line'], 'ok': not bad, 'layers': len(layers), 'runs': [
                {'versions': [(names or {}).get(f, f'pack format {f}') for f in fmts], 'output': lines[:200],
                 'problems': [{'text': str(p), 'file': getattr(p, 'file', None), 'line': getattr(p, 'line', None),
                               'want': getattr(p, 'want', None), 'got': getattr(p, 'got', None)} for p in problems[:20]]}
                for problems, lines, fmts in (bad or results[test['name']])]}))
            continue
        out(f'{"FAIL" if bad else "ok  "} {test["name"]}' + (f'  {test["file"]}({test["line"]})' if bad else ''))
        for problems, lines, fmts in bad:
            if len(fmts) < len(layers):
                out('     on Minecraft ' + ', '.join((names or {}).get(f, f'(pack format {f})') for f in fmts) + ':')
            for line in problems[:20] + ([f'… and {len(problems) - 20} more'] if len(problems) > 20 else []):
                out('     ' + line)
            if lines:
                out('     output:')
                for line in lines[:20] + ([f'… and {len(lines) - 20} more lines'] if len(lines) > 20 else []):
                    out('       ' + line)
    if as_json:
        return 1 if failed else 0
    out(f'\n{len(order) - failed} passed, {failed} failed' + (f' (each on {len(layers)} version layers)' if len(layers) > 1 else ''))
    return 1 if failed else 0


def main():
    ap = argparse.ArgumentParser(description='Run a compiled MC# datapack without Minecraft.')
    ap.add_argument('pack', help='datapack folder (contains pack.mcmeta)')
    ap.add_argument('--format', type=int, help='pack format to simulate (default: the newest layer)')
    ap.add_argument('--ticks', type=int, help='ticks to simulate after load (default: until nothing is scheduled)')
    ap.add_argument('--formats', action='store_true', help='list the pack formats that have their own layer')
    ap.add_argument('--do', action='append', default=[], metavar='"TICK ACTION"', help='scripted player action, e.g. "0 join Steve", "5 use Steve carrot_on_a_stick"')
    ap.add_argument('--runtime', action='store_true', help='simulate a server with the MC# runtime mod (mcs.jar) installed')
    ap.add_argument('--test', metavar='MANIFEST', help='run the [Test] methods listed in data/<MANIFEST> (mcs test)')
    ap.add_argument('--filter', help='with --test: only tests whose name contains this')
    ap.add_argument('--only', help='with --test: only the tests with these names (A,B,…)')
    ap.add_argument('--json', action='store_true', help='with --test: one line of JSON per test')
    ap.add_argument('--names', default='', help='with --test: FORMAT=NAME,… for the messages')
    a = ap.parse_args()
    if a.test:
        names = {int(k): v for k, _, v in (n.partition('=') for n in a.names.split(',') if n)}
        sys.exit(run_tests(a.pack, a.test, [a.format] if a.format is not None else None, names, a.filter,
                           exactly=a.only.split(',') if a.only else None, as_json=a.json))
    if a.formats:
        print(' '.join(map(str, Pack(a.pack).formats)))
        return
    for line in simulate(a.pack, a.format, a.ticks, parse_actions(a.do), a.runtime):
        print(line)


if __name__ == '__main__':
    try:
        main()
    except (UsageError, OSError) as e:
        sys.exit(f'error: {e}')
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception as e:
        if os.environ.get('MCS_DEBUG', '0') not in ('', '0'):
            raise
        sys.exit(f'error: the simulator failed ({type(e).__name__}: {e}). This is a bug in MC#; MCS_DEBUG=1 shows the details.')
