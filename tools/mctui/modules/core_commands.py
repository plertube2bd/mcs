"""/join /leave /help /tick /module /world /clear /stop."""
import re

from mctui.util import rss_mb

DESCRIPTION = 'Basic commands: /join /leave /help /tick /module /world /stop'
SPAWN = [0.5, 64.0, 0.5]


def setup(api):
    api.command('join', join, '/join <name>', 'enter the world (nobody is in it until you do)')
    api.command('leave', leave, '/leave', 'leave the world (the server keeps running)')
    api.command('help', help_cmd, '/help [command]', 'commands and keys', aliases=('?',))
    api.command('tick', tick_cmd, '/tick rate <1-10000> | freeze | unfreeze | step [n] | query', 'the game speed (default 20 tps)')
    api.command('module', module_cmd, '/module list | load <name> | unload <name> | reload <name>', 'plug features in and out while running')
    api.command('world', world_cmd, '/world info | reset', 'the sparse block store')
    api.command('clear_chat', lambda g, a, r: g.chat_lines.clear(), '/clear_chat', 'empty the chat log', aliases=('cls',))
    api.command('stop', lambda g, a, r: setattr(g, 'quit', True), '/stop', 'quit mctui', aliases=('quit', 'exit'))


def join(game, args, raw):
    if game.playing:
        return f'You are already in the world as {game.name}. /leave first.'
    if len(args) != 1 or not re.fullmatch(r'\w{1,16}', args[0]):
        return 'usage: /join <name>   (1-16 letters, digits or _)'
    name = args[0]
    game.name = name
    game.release_keys()
    game.sim.do(f'join {name}')
    p = game.player
    if p is None:
        game.name = None
        return 'could not join'
    p.data['Pos'] = list(SPAWN)
    game.log(f'{name} joined the game', 'dim')
    game.emit('join', p)
    return None


def leave(game, args, raw):
    if not game.playing:
        return 'You are not in the world.'
    name = game.name
    game.emit('leave', game.player)
    game.sim.do(f'leave {name}')
    game.name = None
    game.chat_open = False
    game.log(f'{name} left the game', 'dim')


def help_cmd(game, args, raw):
    if args:
        ent = game.commands.get(args[0].lstrip('/'))
        if ent:
            return f'{ent[1]}  -  {ent[2]}'
        return f'/{args[0]}: not a built-in command (vanilla commands go to the simulator)' if args[0] in game.command_names() else f'unknown command {args[0]}'
    game.log('Commands (vanilla ones like /setblock /fill /summon /give /scoreboard /execute /function run in the simulator):')
    seen = set()
    for n, (fn, usage, desc) in sorted(game.commands.items()):
        if (fn, usage) not in seen:
            seen.add((fn, usage))
            game.log(f'  {usage}  -  {desc}', 'dim')
    game.log('Keys: ' + '   '.join(f'{k}: {d}' for k, d, m in game.bindings if d) , 'dim')
    game.log('Mouse: move = look, left = break / attack, right = place / use, wheel = hotbar.   T or / = chat, Esc = pause.', 'dim')
    return None


def tick_cmd(game, args, raw):
    sub = args[0] if args else 'query'
    if sub == 'rate' and len(args) > 1:
        try:
            r = float(args[1])
        except ValueError:
            return 'tick rate must be a number'
        if not 1 <= r <= 10000:
            return 'tick rate must be between 1 and 10000'
        game.tps = r if r != int(r) else int(r)
        return f'Set the target tick rate to {game.tps} per second'
    if sub == 'freeze':
        game.frozen = True
        return 'The game is frozen'
    if sub == 'unfreeze':
        game.frozen = False
        return 'The game is running normally'
    if sub == 'step':
        n = int(args[1]) if len(args) > 1 and args[1].isdigit() else 1
        if not game.frozen:
            game.frozen = True
            game.log('The game is frozen', 'dim')
        game.step_pending += n
        return f'Stepping {n} tick(s)'
    if sub == 'query':
        return (f'The game is {"frozen" if game.frozen else "running normally"}.  Target tick rate: {game.tps} per second.  '
                f'Average time per tick: {game.state.get("mspt", 0):.1f} ms  (tick {game.sim.tick})')
    return '/tick rate <n> | freeze | unfreeze | step [n] | query'


def module_cmd(game, args, raw):
    sub = args[0] if args else 'list'
    if sub == 'list':
        for n in game.available_modules():
            m = game.modules.get(n)
            desc = (m.description if m else '')
            game.log(f'  [{"x" if m else " "}] {n}  {desc}', 'dim' if not m else '')
        return None
    if len(args) < 2:
        return '/module list | load <name> | unload <name> | reload <name>'
    name = args[1]
    if sub == 'load':
        return game.load_module(name) or f'loaded {name}'
    if sub == 'unload':
        return game.unload_module(name) or f'unloaded {name}'
    if sub == 'reload':
        err = game.unload_module(name) if name in game.modules else None
        return err or game.load_module(name) or f'reloaded {name}'
    return 'unknown subcommand'


def world_cmd(game, args, raw):
    sub = args[0] if args else 'info'
    w = game.world
    if sub == 'reset':
        w.reset()
        return 'All block changes removed (flat world again)'
    box = f'{tuple(w.lo)} .. {tuple(w.hi)}' if w.lo else 'none'
    return (f'flat world, grass at y={w.ground}; {len(w.changes)} changed blocks, {len(w.palette)} block kinds, '
            f'changed area {box}; process memory {rss_mb():.1f} MB')
