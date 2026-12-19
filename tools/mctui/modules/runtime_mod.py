"""Pretends to be the MC# runtime mod (mcs.jar): /runtime on|off, /mcs vars|set|get|watch|trace|profile, /<ns>:<function> shortcuts.

With the mod 'installed' the simulator also accepts the datapack's own `mcs fast / sudo / actor / probe` lines
(that part is mcsim.py's runtime mode). Nothing here needs a real Minecraft server or the jar.
"""
import time

import mcsim
from mctui.render import sgr

DESCRIPTION = 'Emulates the MC# runtime mod: /runtime, /mcs vars|watch|trace|profile, /ns:function'
PROTOCOL = 2


def setup(api):
    g = api.game
    st = g.state.setdefault('rt', {'watch': {}, 'trace': False, 'profile': None, 'stack': []})
    api.command('runtime', runtime_cmd, '/runtime on | off | status', 'install / remove the mcs.jar emulation (re-runs #load, like a restart)')
    _GAME[0] = g
    api.sim_command('mcs', mcs)
    api.on('function_shortcut', shortcut)
    api.tick(watch_tick)
    api.layer(55, draw_watch)
    api.function_hook(fn_hook)


def runtime_cmd(game, args, raw):
    sub = args[0] if args else 'status'
    sim = game.sim
    if sub == 'status':
        return f'MC# runtime mod: {"installed (protocol %d)" % PROTOCOL if sim.runtime else "not installed"}'
    if sub not in ('on', 'off'):
        return '/runtime on | off | status'
    want = sub == 'on'
    if want == sim.runtime:
        return f'runtime mod already {"installed" if want else "removed"}'
    sim.runtime = want
    game.log(f'[mcs] runtime mod {"installed" if want else "removed"}; restarting the datapack (#load runs again)', 'dim')
    quiet = game.state.setdefault('quiet_prefix', [])
    quiet.append('! An objective already exists')       # the real game does not report these on a reload either
    try:
        sim.do('reload')
    finally:
        quiet.remove('! An objective already exists')
    return None


def need_mod(game):
    if not game.sim.runtime:
        game.log('Unknown or incomplete command (the MC# runtime mod is not installed: /runtime on)', 'err')
        return True
    return False


def mcs(cmd, ctx):
    game = _game()
    sim = game.sim
    t = cmd.split()
    if not sim.runtime:                                     # without the jar the line does not parse; the simulator just traces it
        sim.log(cmd)
        return 1
    sub = t[1] if len(t) > 1 else 'help'
    if sub in ('fast', 'sudo', 'actor', 'probe'):
        try:
            return sim.runtime_cmd(t, cmd, ctx)
        except mcsim.CommandError as e:
            raise
    fn = {'vars': vars_, 'get': get, 'set': set_, 'watch': watch, 'unwatch': unwatch, 'trace': trace,
          'profile': profile, 'version': version, 'help': help_}.get(sub)
    if fn is None:
        raise mcsim.CommandError(f'unknown mcs command: {sub}  (try /mcs help)')
    return fn(game, t[2:]) or 1


def _game():
    return _GAME[0]


_GAME = [None]


def say(game, text, style=''):
    game.log(text, style)


def help_(game, a):
    say(game, '/mcs vars [filter] | get <holder> <objective> | set <holder> <objective> <value> | watch <holder> <objective> | unwatch [holder objective]')
    say(game, '/mcs trace on|off | profile start|stop|report | version')


def version(game, a):
    say(game, f'MC# runtime mod (emulated) protocol {PROTOCOL}; the datapack sees mcs probe -> {PROTOCOL}')


def vars_(game, a):
    flt = a[0] if a else ''
    sim = game.sim
    rows = [(h, o, v) for (h, o), v in sorted(sim.scores.items()) if flt in h or flt in o]
    say(game, f'{len(rows)} score(s)' + (f' matching "{flt}"' if flt else ''))
    for h, o, v in rows[:40]:
        say(game, f'  {h} {o} = {v}', 'dim')
    if len(rows) > 40:
        say(game, f'  … {len(rows) - 40} more (give a filter)', 'dim')
    for rl, comp in sorted(sim.storage.items()):
        if flt in rl or not flt:
            say(game, f'  storage {rl} = {mcsim.nbt_text(comp)}'[:300], 'dim')


def get(game, a):
    if len(a) < 2:
        raise mcsim.CommandError('/mcs get <holder> <objective>')
    v = game.sim.scores.get((a[0], a[1]))
    say(game, f'{a[0]} {a[1]} = {v if v is not None else "(not set)"}')


def set_(game, a):
    if len(a) < 3:
        raise mcsim.CommandError('/mcs set <holder> <objective> <value>')
    game.sim.scores[(a[0], a[1])] = mcsim.wrap(int(a[2]))
    game.sim.objectives.setdefault(a[1], 'dummy')
    say(game, f'{a[0]} {a[1]} := {a[2]}')


def watch(game, a):
    st = game.state['rt']
    if len(a) < 2:
        for (h, o), last in st['watch'].items():
            say(game, f'  watching {h} {o} = {last}')
        return
    st['watch'][(a[0], a[1])] = game.sim.scores.get((a[0], a[1]))
    say(game, f'watching {a[0]} {a[1]}')


def unwatch(game, a):
    st = game.state['rt']
    if len(a) >= 2:
        st['watch'].pop((a[0], a[1]), None)
    else:
        st['watch'].clear()


def trace(game, a):
    st = game.state['rt']
    st['trace'] = (a[0] == 'on') if a else not st['trace']
    say(game, f'function trace {"on" if st["trace"] else "off"}')


def profile(game, a):
    st = game.state['rt']
    sub = a[0] if a else 'report'
    if sub == 'start':
        st['profile'] = {'t0': time.perf_counter(), 'fn': {}, 'cmds': 0}
        game.sim.cmd_hooks.append(_count_cmd)
        say(game, 'profiling started')
    elif sub in ('stop', 'report'):
        p = st['profile']
        if p is None:
            raise mcsim.CommandError('not profiling: /mcs profile start')
        if sub == 'stop' and _count_cmd in game.sim.cmd_hooks:
            game.sim.cmd_hooks.remove(_count_cmd)
            p['t1'] = time.perf_counter()
        total = p.get('t1', time.perf_counter()) - p['t0']
        say(game, f'profile: {p["cmds"]} commands in {total:.2f} s (wall clock){"" if sub == "stop" else " - still running"}')
        for name, (calls, secs) in sorted(p['fn'].items(), key=lambda kv: -kv[1][1])[:12]:
            say(game, f'  {secs * 1000:8.2f} ms  {calls:6d} calls  {name}', 'dim')
        if sub == 'stop':
            st['profile'] = p
    else:
        raise mcsim.CommandError('/mcs profile start | stop | report')


def _count_cmd(cmd):
    p = _GAME[0].state['rt']['profile']
    if p:
        p['cmds'] += 1


def fn_hook(event, rl, depth):
    game = _GAME[0]
    if game is None:
        return
    st = game.state['rt']
    if st['trace']:
        game.log(f'{"  " * (depth - 1)}{"→" if event == "enter" else "←"} {rl}', 'dim')
    p = st['profile']
    if p is not None:
        if event == 'enter':
            st['stack'].append(time.perf_counter())
        elif st['stack']:
            dt = time.perf_counter() - st['stack'].pop()
            calls, secs = p['fn'].get(rl, (0, 0.0))
            p['fn'][rl] = (calls + 1, secs + dt)


def shortcut(game, cmd):
    name = cmd.split(' ', 1)[0]
    game.sim_run(f'function {cmd}')
    return True


def watch_tick(game):
    st = game.state['rt']
    for key, last in list(st['watch'].items()):
        cur = game.sim.scores.get(key)
        if cur != last:
            game.log(f'[watch] {key[0]} {key[1]}: {last} -> {cur}', 'dim')
            st['watch'][key] = cur


def draw_watch(game, frame):
    st = game.state['rt']
    if not st['watch'] or game.state.get('hud', {}).get('hidden'):
        return
    rows = [f' {h} {o} = {v} ' for (h, o), v in st['watch'].items()]
    wd = max(len(r) for r in rows)
    for i, r in enumerate(rows[:12]):
        frame.put(frame.w - wd, 1 + i, r.ljust(wd), sgr(fg=229, bg=237))
