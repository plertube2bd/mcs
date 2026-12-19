"""Command line: python3 tools/mctui [PACK] [options]   or   ./mcs tui [PACK] [options]"""
import argparse
import os
import sys

from .events import Key, Mouse
from .game import DEFAULT_MODULES, Game


class VClock:
    """Virtual time for --headless: advances only when the script says so."""

    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t

    def advance(self, dt):
        self.t += dt


def parse():
    ap = argparse.ArgumentParser(prog='mctui', description='Minecraft-like 3D text-mode debugger for MC# datapacks. '
                                 'Nobody is in the world until you type /join <name>.')
    ap.add_argument('pack', nargs='?', help='built datapack folder (contains pack.mcmeta); omit for an empty server')
    ap.add_argument('--format', type=int, help='pack format layer to simulate (default: newest)')
    ap.add_argument('--runtime', action='store_true', help='start with the MC# runtime mod (mcs.jar) emulated')
    ap.add_argument('--tps', type=float, default=20, help='tick rate (default 20; /tick rate changes it)')
    ap.add_argument('--fps', type=int, default=30, help='maximum screen refresh rate (default 30)')
    ap.add_argument('--modules', help='comma separated modules to load instead of the default set: ' + ','.join(DEFAULT_MODULES))
    ap.add_argument('--with', dest='extra', default='', help='extra modules to load on top of the default set')
    ap.add_argument('--without', default='', help='default modules to leave out')
    ap.add_argument('--module-dir', action='append', default=[], help='folder with your own modules (*.py with setup(api)); repeatable')
    ap.add_argument('--list-modules', action='store_true')
    ap.add_argument('--no-mouse', action='store_true')
    ap.add_argument('--no-color', action='store_true')
    ap.add_argument('--no-kitty', action='store_true', help="don't use the kitty keyboard protocol (key releases) even if the terminal has it")
    ap.add_argument('--hold', type=float, default=0.2, help='seconds a key stays held after its last event (terminals without key-up events)')
    ap.add_argument('--headless', action='store_true', help='no terminal: run --script and print frames (for tests / CI)')
    ap.add_argument('--script', help='headless script, items separated by ; (see docs)')
    ap.add_argument('--script-file', help='headless script file, one item per line')
    ap.add_argument('--size', default='100x32', help='headless screen size COLSxROWS')
    return ap.parse_args()


def make_game(a, clock=None):
    if a.pack and a.pack.endswith('.mcs'):
        sys.exit('mctui runs built datapacks. Compile first:  ./mcs %s -o out/mypack   (needs the .NET 8 SDK), then: mctui out/mypack' % a.pack)
    if a.pack and not os.path.isfile(os.path.join(a.pack, 'pack.mcmeta')):
        sys.exit(f'{a.pack}: not a datapack folder (no pack.mcmeta)')
    cols, rows = (int(v) for v in a.size.lower().split('x'))
    kw = {'clock': clock} if clock else {}
    g = Game(a.pack, a.format, a.runtime, a.tps, (cols, rows), not a.no_color, **kw)
    g.hold = a.hold
    g.module_dirs += [os.path.abspath(d) for d in a.module_dir]
    g.module_dirs += [d for d in os.environ.get('MCTUI_MODULES', '').split(os.pathsep) if d]
    if a.modules:
        mods = [m for m in a.modules.split(',') if m]
    else:
        mods = DEFAULT_MODULES + [m for m in a.extra.split(',') if m]
    g.start(mods, disable=set(a.without.split(',')))
    return g


def run_script(g, text):
    out = []
    items = [s.strip() for line in text.splitlines() for s in line.split(';')]
    for it in items:
        if not it or it.startswith('#'):
            continue
        w = it.split()
        v = w[0]
        if it.startswith('/'):
            g.run_chat(it)
        elif v == 'chat':
            g.run_chat(it[5:])
        elif v == 'key':
            ev = Key(w[1].lower() if len(w[1]) > 1 or not w[1].isalpha() else w[1].lower(), w[1] if len(w[1]) == 1 else '',
                     'release' if len(w) > 2 and w[2] == 'up' else 'press')
            g.handle(ev)
        elif v == 'type':
            for ch in it[5:]:
                g.handle(Key('space' if ch == ' ' else ch.lower(), ch))
        elif v == 'enter':
            g.handle(Key('enter'))
        elif v == 'mouse':
            kind = w[1]
            if kind == 'wheel':
                g.handle(Mouse('wheel', w[2], 0, 0))
            elif kind == 'move':
                g.handle(Mouse('move', '', int(w[2]), int(w[3])))
            else:
                x, y = (int(w[3]), int(w[4])) if len(w) > 4 else (g.size[0] // 2, g.size[1] // 2)
                g.handle(Mouse(kind, w[2], x, y))
        elif v == 'tick':
            g.advance(int(w[1]) if len(w) > 1 else 1)
        elif v == 'frame':
            out.append(g.render().text())
            out.append('-' * g.size[0])
        elif v == 'log':
            n = int(w[1]) if len(w) > 1 else 10
            out += [t for _, t, _ in list(g.chat_lines)[-n:]]
        elif v == 'pos':
            p = g.player
            out.append('pos ' + (' '.join(f'{c:.3f}' for c in p.data['Pos']) + f' rot {p.data.get("Rotation")}' if p else 'no player'))
        elif v == 'block':
            out.append('block %s = %s' % (' '.join(w[1:4]), g.world.get(*(int(c) for c in w[1:4]))))
        elif v == 'echo':
            out.append(it[5:])
        else:
            out.append(f'? unknown script item: {it}')
    return out


def main():
    a = parse()
    if a.list_modules:
        g = Game()
        g.module_dirs += [os.path.abspath(d) for d in a.module_dir]
        for n in g.available_modules():
            print(n, '(default)' if n in DEFAULT_MODULES else '')
        return
    if a.headless:
        g = make_game(a, VClock())
        text = a.script or (open(a.script_file).read() if a.script_file else '')
        for line in run_script(g, text):
            print(line)
        return
    from .terminal import Terminal
    g = make_game(a)
    with Terminal(mouse=not a.no_mouse, kitty=not a.no_kitty) as term:
        g.run(term, a.fps)
