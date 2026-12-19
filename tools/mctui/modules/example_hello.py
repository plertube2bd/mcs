"""Example module (not loaded by default): /module load example_hello

A module is a file with setup(api). Through api it can add
  commands          api.command('name', fn(game, args, raw))
  key bindings      api.bind('g', fn(game, key))
  events            api.on('key' | 'mouse' | 'join' | 'leave' | 'block' | 'chat' | 'resize', fn(game, event))
  tick hooks        api.tick(fn(game), every=N)
  screen layers     api.layer(order, fn(game, frame))     (frame.put(x, y, text, style))
  simulator commands (usable from datapack functions too)   api.sim_command('head', fn(cmd, ctx))
  function / command hooks for tracing                       api.function_hook(fn), api.command_hook(fn)
Everything is removed again on /module unload. Optional: DESCRIPTION, DEPENDS = ('other_module',), teardown(api).
"""
from mctui.render import sgr

DESCRIPTION = 'Example: /hello, key G, a tick counter and a /boom command for datapacks'


def setup(api):
    st = api.game.state.setdefault('hello', {'ticks': 0, 'greets': 0})
    api.command('hello', lambda g, a, r: f'Hello {g.name or "console"}!', '/hello', 'say hello')
    api.bind('g', lambda g, k: st.__setitem__('greets', st['greets'] + 1), 'greet (counts in the corner)')
    api.tick(lambda g: st.__setitem__('ticks', st['ticks'] + 1))
    api.layer(70, lambda g, f: f.put(f.w - 22, f.h - 1, f' hello: {st["ticks"]}t {st["greets"]}g ', sgr(fg=16, bg=120)))

    def boom(cmd, ctx):                                  # 'boom' in an .mcfunction file now does something
        api.game.log('BOOM (from ' + cmd + ')')
        return 1
    api.sim_command('boom', boom)
