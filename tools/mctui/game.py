"""The engine: tick loop, event bus, command registry, module loading. Everything else is a module."""
import collections
import importlib.util
import os
import re
import sys
import time

from . import blocks
from .events import Key, Mouse, Resize
from .render import Frame
from .sim import EmptyPack, McSim
from .world import World
import mcsim

BUILTIN_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'modules')
DEFAULT_MODULES = ['core_commands', 'chat', 'movement', 'interact', 'view3d', 'hud', 'pause', 'runtime_mod', 'minimap']

# Commands the simulator understands or logs as a trace line ("> cmd"); anything else is "Unknown command".
VANILLA = set('''advancement attribute bossbar clear clone compute damage data datapack defaultgamemode difficulty effect
enchant execute experience xp fill fillbiome forceload function gamemode gamerule give item kill locate loot me msg
particle place playsound publish random recipe return ride rotate say schedule scoreboard seed setblock setworldspawn
spawnpoint spectate spreadplayers stopsound summon tag team teleport tell tellraw tp time title tm transfer trigger
w weather worldborder'''.split())


def wall():
    return time.monotonic()


class Module:
    def __init__(self, name, mod, api):
        self.name, self.mod, self.api = name, mod, api
        self.description = getattr(mod, 'DESCRIPTION', '')


class ModuleAPI:
    """What a module's setup(api) can use. Everything registered through it is removed again on unload."""

    def __init__(self, game, name):
        self.game, self.name = game, name
        self._undo = []

    def _reg(self, container, item):
        container.append(item)
        self._undo.append(lambda: item in container and container.remove(item))
        return item

    # ---- registration
    def command(self, name, fn, usage='', desc='', aliases=()):
        """/name args…: fn(game, args, raw) may return a string (shown in chat)."""
        for n in (name, *aliases):
            self.game.commands[n] = (fn, usage or n, desc)
            self._undo.append(lambda n=n, fn=fn: self.game.commands.get(n, (None,))[0] is fn and self.game.commands.pop(n))

    def bind(self, key, fn, desc='', when='play', repeat=False):
        """Key binding: fn(game, key). when: 'play' (in the world, no chat/pause) or 'always'."""
        def handler(game, ev):
            if not isinstance(ev, Key) or ev.name != key or ev.kind == 'release' or (ev.kind == 'repeat' and not repeat):
                return False
            if when == 'play' and not game.in_control:
                return False
            fn(game, ev)
            return True
        self._reg(self.game.listeners.setdefault('key', []), (0, handler))
        self.game.bindings.append((key, desc, self.name))
        self._undo.append(lambda: self.game.bindings.remove((key, desc, self.name)))

    def on(self, event, fn, priority=0):
        """event: 'key' | 'mouse' | 'join' | 'leave' | 'block' | 'chat' | 'resize' | your own (game.emit). fn(game, ev) -> True consumes."""
        self._reg(self.game.listeners.setdefault(event, []), (priority, fn))

    def tick(self, fn, every=1):
        """fn(game) on every game tick (or every N ticks)."""
        if every == 1:
            self._reg(self.game.tick_hooks, fn)
        else:
            self._reg(self.game.tick_hooks, lambda g: g.sim.tick % every == 0 and fn(g))

    def layer(self, order, fn):
        """fn(game, frame) draws on top of layers with a lower order (view3d = 0, hud = 50, chat = 60, pause = 90)."""
        self._reg(self.game.layers, (order, fn))

    def sim_command(self, head, fn):
        """A command inside the simulated game (also usable from functions): fn(cmd, ctx) -> int."""
        self.game.sim.hooks[head] = fn
        self._undo.append(lambda: self.game.sim.hooks.get(head) is fn and self.game.sim.hooks.pop(head))

    def function_hook(self, fn):
        self._reg(self.game.sim.fn_hooks, fn)

    def command_hook(self, fn):
        self._reg(self.game.sim.cmd_hooks, fn)

    def log(self, text, style=''):
        self.game.log(text, style)

    def unload(self):
        for u in reversed(self._undo):
            u()
        self._undo.clear()


class Game:
    def __init__(self, pack=None, fmt=None, runtime=False, tps=20, size=(100, 32), color=True, clock=wall):
        self.world = World()
        self.chat_lines = collections.deque(maxlen=300)    # (time, text, style)
        self.sim = McSim(mcsim.Pack(pack, fmt) if pack else EmptyPack(), self._sim_out, runtime, self.world)
        self.pack_path = pack
        self.tps, self.frozen, self.step_pending = tps, False, 0
        self.paused = False
        self.chat_open = False
        self.quit = False
        self.size = size
        self.color = color
        self.clock = clock
        self.hold = 0.2                                   # seconds a key counts as held after its last press event (no kitty protocol)
        self.kitty = False
        self.name = None                                  # the player's name once /join was run
        self.commands, self.bindings = {}, []
        self.listeners, self.tick_hooks, self.layers = {}, [], []
        self.keys_down = {}
        self.modules = {}
        self.state = {}                                   # free space for modules
        self.module_dirs = [BUILTIN_DIR]
        self.errors = collections.Counter()
        self.ticks = 0
        self.started = clock()
        self.mouse_pos = None
        self.world.listeners.append(lambda x, y, z, old, new: self.emit('block', (x, y, z, old, new)))

    # ---- output
    def log(self, text, style=''):
        for line in str(text).split('\n'):
            self.chat_lines.append((self.clock(), line, style))

    def _sim_out(self, text):
        text = re.sub(r'^\[t\d+\] ', '', text)
        if text.startswith(('* hold ', '* click ', '* offhand ')) or any(text.startswith(q) for q in self.state.get('quiet_prefix', ())):
            return
        self.log(text, 'err' if text.startswith('!') else 'dim' if text.startswith(('>', '*')) else '')

    # ---- player
    @property
    def player(self):
        if self.name is None:
            return None
        return next((e for e in self.sim.entities if e.is_player and e.name == self.name), None)

    @property
    def playing(self):
        return self.player is not None

    def release_keys(self):
        """Forget held keys (chat opened / closed, pause, join): their release may go to somebody else."""
        self.keys_down.clear()

    @property
    def in_control(self):
        return self.playing and not self.chat_open and not self.paused

    def pos(self):
        p = self.player
        return p.data['Pos'] if p else None

    # ---- modules
    def load_module(self, name):
        if name in self.modules:
            return f'module {name} is already loaded'
        path = None
        for d in self.module_dirs:
            cand = os.path.join(d, name + '.py')
            if os.path.isfile(cand):
                path = cand
                break
        if path is None:
            return f'no module named {name} (looked in {", ".join(self.module_dirs)})'
        spec = importlib.util.spec_from_file_location('mctui_mod_' + name, path, submodule_search_locations=None)
        mod = importlib.util.module_from_spec(spec)
        mod.__package__ = 'mctui.modules'                  # so `from .. import x` / `from mctui import x` work
        try:
            spec.loader.exec_module(mod)
            for dep in getattr(mod, 'DEPENDS', ()):
                if dep not in self.modules:
                    r = self.load_module(dep)
                    if r:
                        return f'{name}: needs {dep}: {r}'
            api = ModuleAPI(self, name)
            self.modules[name] = Module(name, mod, api)
            mod.setup(api)
        except Exception as e:                             # a broken module must not take the game down
            if name in self.modules:
                self.modules.pop(name).api.unload()
            return f'{name}: failed to load: {type(e).__name__}: {e}'
        return None

    def unload_module(self, name):
        m = self.modules.pop(name, None)
        if m is None:
            return f'module {name} is not loaded'
        try:
            td = getattr(m.mod, 'teardown', None)
            if td:
                td(m.api)
        finally:
            m.api.unload()
        return None

    def available_modules(self):
        names = set()
        for d in self.module_dirs:
            if os.path.isdir(d):
                names |= {f[:-3] for f in os.listdir(d) if f.endswith('.py') and not f.startswith('_')}
        return sorted(names)

    # ---- events
    def emit(self, event, ev=None):
        """Calls the listeners of an event, highest priority first; stops when one returns True."""
        for prio, fn in sorted(self.listeners.get(event, ()), key=lambda p: -p[0]):
            try:
                if fn(self, ev):
                    return True
            except Exception as e:
                self.fail(fn, e)
        return False

    def fail(self, fn, e):
        key = getattr(fn, '__qualname__', repr(fn))
        self.errors[key] += 1
        if self.errors[key] <= 3:
            self.log(f'! module error in {key}: {type(e).__name__}: {e}', 'err')
            if os.environ.get('MCTUI_DEBUG'):
                import traceback
                self.log(traceback.format_exc(), 'err')

    def handle(self, ev):
        now = self.clock()
        if isinstance(ev, Key):
            base = ev.name.rsplit('+', 1)[-1] if len(ev.name) > 1 and not ev.name.endswith('+') else ev.name   # shift+s -> s
            if ev.kind == 'release':
                self.keys_down.pop(base, None)
            else:
                self.keys_down[base] = float('inf') if self.kitty else now + self.hold
            self.emit('key', ev)
        elif isinstance(ev, Mouse):
            self.mouse_pos = (ev.x, ev.y)
            self.emit('mouse', ev)
        elif isinstance(ev, Resize):
            self.emit('resize', ev)

    def is_down(self, *names):
        now = self.clock()
        return any(self.keys_down.get(n, 0) > now for n in names)

    # ---- commands
    def run_chat(self, line):
        """A line typed in the chat box: /command or a chat message."""
        line = line.strip()
        if not line:
            return
        if not line.startswith('/'):
            if not self.playing:
                self.log('Type /join <name> first.', 'err')
                return
            self.log(f'<{self.name}> {line}')
            self.emit('chat', line)
            return
        self.run_command(line[1:].strip())

    def run_command(self, cmd):
        head, _, rest = cmd.partition(' ')
        ent = self.commands.get(head)
        if ent is not None:
            try:
                out = ent[0](self, rest.split(), rest)
            except Exception as e:
                self.fail(ent[0], e)
                return
            if out:
                self.log(out)
            return
        if head == 'mcs' and not self.sim.runtime:
            self.log('Unknown or incomplete command: /mcs  (the MC# runtime mod is not installed: /runtime on)', 'err')
            return
        if head in VANILLA or head in self.sim.hooks:
            self.sim_run(cmd)
            return
        if ':' in head and self.sim.runtime and self.emit('function_shortcut', cmd):
            return
        self.log(f'Unknown or incomplete command: /{head}  (try /help)', 'err')

    def sim_run(self, cmd):
        self.sim.chain = 0
        try:
            return self.sim.run(cmd, self.player)
        except mcsim.ChainLimit:
            self.log('! maxCommandChainLength exceeded (infinite loop?)', 'err')
        except Exception as e:
            self.log(f'! {type(e).__name__}: {e}', 'err')
        return 0

    def command_names(self):
        return sorted(set(self.commands) | VANILLA | set(self.sim.hooks))

    # ---- ticking
    def do_tick(self):
        t0 = time.perf_counter()
        try:
            self.sim.step()
        except Exception as e:                            # a datapack bug must not end the session
            self.log(f'! simulator: {type(e).__name__}: {e}', 'err')
        self.ticks += 1
        for fn in list(self.tick_hooks):
            try:
                fn(self)
            except Exception as e:
                self.fail(fn, e)
        ms = (time.perf_counter() - t0) * 1000
        self.state['mspt'] = self.state.get('mspt', ms) * 0.9 + ms * 0.1

    def pump_tick(self):
        """Runs one tick if the game is allowed to (not paused, not frozen unless stepping)."""
        if self.paused:
            return False
        if self.frozen:
            if self.step_pending <= 0:
                return False
            self.step_pending -= 1
        self.do_tick()
        return True

    def advance(self, n):
        """Headless: n ticks (a tick takes 1/tps of virtual time when the clock is virtual)."""
        done = 0
        for _ in range(n):
            if hasattr(self.clock, 'advance'):
                self.clock.advance(1 / self.tps)
            if self.pump_tick():
                done += 1
        return done

    def start(self, modules=None, disable=()):
        """Loads the modules, then runs the datapack's #load (like a server start)."""
        for name in (modules if modules is not None else DEFAULT_MODULES):
            if name in disable:
                continue
            err = self.load_module(name)
            if err:
                self.log('! ' + err, 'err')
        self.sim.start()
        self.log('Type /join <name> to enter the world.  /help lists commands.', 'dim')

    # ---- drawing
    def render(self):
        w, h = self.size
        frame = Frame(w, h, self.color)
        for _, fn in sorted(self.layers, key=lambda p: p[0]):
            try:
                fn(self, frame)
            except Exception as e:
                self.fail(fn, e)
        return frame

    # ---- main loop
    def run(self, term, fps=30):
        self.kitty = term.kitty
        self.size = term.size
        next_tick = self.clock()
        next_frame = next_tick
        while not self.quit:
            now = self.clock()
            n = 0
            while now >= next_tick and n < 10:
                n += 1
                if not self.pump_tick():
                    next_tick = now
                    break
                next_tick += 1 / self.tps
            if now - next_tick > 1:
                next_tick = now
            if now >= next_frame:
                self.size = term.size
                term.draw(self.render().rows())
                next_frame = now + 1 / fps
            wake = min(next_tick, next_frame) - self.clock()
            try:
                for ev in term.read(wake):
                    self.handle(ev)
                    if isinstance(ev, Resize):
                        self.size = term.size
            except EOFError:
                break
