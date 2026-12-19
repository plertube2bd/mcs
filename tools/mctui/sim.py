"""McSim: tools/mcsim.py's Sim plus a world (blocks), hookable commands and function hooks.

mcsim.py itself is not modified. Commands it does not know are logged as "> cmd" by the parent class.
"""
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import mcsim                                  # noqa: E402
from mcsim import CommandError                # noqa: E402

FILL_LIMIT = 32768


class EmptyPack:
    """Stands in for a datapack when none is given: no functions, no tags."""
    format = 99
    formats = [99]

    def function(self, rl):
        raise CommandError(f'Unknown function {rl}')

    def tag(self, rl, seen=None):
        return []

    def using_item(self):
        return []


def block_name(spec):
    return spec.split('[', 1)[0].split('{', 1)[0]


class McSim(mcsim.Sim):
    def __init__(self, pack, out, runtime, world):
        super().__init__(pack, out, runtime)
        self.world = world
        self.actions = []
        self.hooks = {}            # command head -> fn(cmd, ctx) -> int   (added by modules)
        self.fn_hooks = []         # fn(event, function_id, depth) with event 'enter' | 'exit'
        self.depth = 0
        self.cmd_hooks = []        # fn(cmd) called for every command run (profiling, tracing)

    # ---- functions (hooked for trace / profile)
    def run_function(self, rl, ctx, args=None):
        self.depth += 1
        for h in self.fn_hooks:
            h('enter', rl, self.depth)
        try:
            return super().run_function(rl, ctx, args)
        finally:
            for h in self.fn_hooks:
                h('exit', rl, self.depth)
            self.depth -= 1

    def run(self, cmd, ctx):
        for h in self.cmd_hooks:
            h(cmd)
        return super().run(cmd, ctx)

    # ---- commands
    def dispatch(self, cmd, ctx):
        head = cmd.split(' ', 1)[0]
        fn = self.hooks.get(head)
        if fn is not None:
            return fn(cmd, ctx)
        if head == 'setblock':
            return self.setblock(cmd.split(' '), cmd, ctx)
        if head == 'fill':
            return self.fill(cmd.split(' '), cmd, ctx)
        if head == 'execute' and re.search(r' (if|unless) block ', ' ' + cmd + ' '):
            r = self.execute_block(cmd, ctx)
            if r is not None:
                return r
        return super().dispatch(cmd, ctx)

    def floor_pos(self, toks, ctx):
        try:
            p = self.coords(toks, ctx, self.here_of(ctx))
        except (ValueError, IndexError):
            raise CommandError('Incorrect coordinates')
        return tuple(math.floor(v) for v in p)

    def setblock(self, t, cmd, ctx):
        if len(t) < 5:
            raise CommandError('usage: setblock <x> <y> <z> <block> [destroy|keep|replace]')
        x, y, z = self.floor_pos(t[1:4], ctx)
        mode = t[5] if len(t) > 5 else 'replace'
        if mode == 'keep' and self.world.get(x, y, z) != 'minecraft:air':
            return 0
        if not self.world.set(x, y, z, block_name(t[4])):
            if not (self.world.MIN_Y <= y <= self.world.MAX_Y):
                raise CommandError('That position is outside the world')
            raise CommandError('Could not set the block')
        return 1

    def fill(self, t, cmd, ctx):
        if len(t) < 8:
            raise CommandError('usage: fill <x1> <y1> <z1> <x2> <y2> <z2> <block> [replace [filter]|keep|hollow|outline|destroy]')
        a, b = self.floor_pos(t[1:4], ctx), self.floor_pos(t[4:7], ctx)
        lo = [min(a[i], b[i]) for i in range(3)]
        hi = [max(a[i], b[i]) for i in range(3)]
        n = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1)
        if n > FILL_LIMIT:
            raise CommandError(f'Too many blocks in the specified area (maximum {FILL_LIMIT}, specified {n})')
        name = block_name(t[7])
        mode = t[8] if len(t) > 8 else 'replace'
        flt = block_name(t[9]) if len(t) > 9 else None
        w, changed = self.world, 0
        for x in range(lo[0], hi[0] + 1):
            for y in range(lo[1], hi[1] + 1):
                for z in range(lo[2], hi[2] + 1):
                    edge = x in (lo[0], hi[0]) or y in (lo[1], hi[1]) or z in (lo[2], hi[2])
                    new = name
                    if mode in ('hollow', 'outline') and not edge:
                        if mode == 'outline':
                            continue
                        new = 'minecraft:air'
                    elif mode == 'keep' and w.get(x, y, z) != 'minecraft:air':
                        continue
                    elif mode == 'replace' and flt is not None and w.get(x, y, z) != w.norm(flt):
                        continue
                    changed += w.set(x, y, z, new)
        if not changed:
            raise CommandError('No blocks were filled')
        return changed

    def execute_block(self, cmd, ctx):
        """execute ... if|unless block x y z <id> [run ...]: collect the contexts of the part before it, test the block."""
        t = cmd.split(' ')
        k = next((i for i in range(1, len(t) - 5) if t[i] in ('if', 'unless') and t[i + 1] == 'block'), None)
        if k is None or 'store' in t[1:k]:
            return None
        want = t[k] == 'if'
        found = []
        saved = self.hooks.get('__probe')
        self.hooks['__probe'] = lambda c, e: found.append((e, self.here_of(e))) or 1
        try:
            if k == 1:
                found.append((ctx, self.here_of(ctx)))
            else:
                self.run('execute ' + ' '.join(t[1:k]) + ' run __probe', ctx)
        finally:
            if saved is None:
                self.hooks.pop('__probe', None)
            else:
                self.hooks['__probe'] = saved
        rest = t[k + 6:]
        passed = 0
        result = 0
        for e, h in found:
            old, self.here = self.here, h
            try:
                x, y, z = self.floor_pos(t[k + 2:k + 5], e)
                cur = self.world.get(x, y, z)
                want_id = self.world.norm(block_name(t[k + 5]))
                if block_name(t[k + 5]).startswith('#'):
                    ok = False                       # block tags are not simulated
                else:
                    ok = cur == want_id
                if ok != want:
                    continue
                passed += 1
                if rest and rest[0] == 'run':
                    result = self.run(' '.join(rest[1:]), e)
                elif rest:
                    result = self.run('execute ' + ' '.join(rest), e)
            finally:
                self.here = old
        return passed if not rest else result

    # ---- driving
    def start(self):
        self.load()

    def do(self, action):
        self.act(action)
