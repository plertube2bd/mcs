"""HUD: crosshair, hotbar, status line, F3 debug screen, F1 hide HUD."""
from mctui.camera import eye_of
from mctui.render import sgr
from mctui.util import rss_mb

DESCRIPTION = 'Crosshair, hotbar, F3 debug screen, F1 hides the HUD'


def facing(yaw):
    return ('south (+z)', 'west (-x)', 'north (-z)', 'east (+x)')[int(((yaw % 360) + 45) // 90) % 4]


def setup(api):
    st = api.game.state.setdefault('hud', {'hidden': False, 'debug': False})
    api.layer(50, draw)
    api.bind('f1', lambda g, k: st.__setitem__('hidden', not st['hidden']), 'hide / show the HUD', when='always')
    api.bind('f3', lambda g, k: st.__setitem__('debug', not st['debug']), 'debug screen', when='always')
    api.command('debug', lambda g, a, r: st.__setitem__('debug', not st['debug']), '/debug', 'toggle the F3 debug screen')


def draw(game, frame):
    st = game.state['hud']
    w, h = frame.w, frame.h
    p = game.player
    if p is None:
        title(game, frame)
        return
    if st['hidden']:
        return
    frame.put(w // 2 - 1, h // 2, '+', sgr(fg=231, bold=True))
    hotbar(game, frame, p)
    gm = ('survival', 'creative', 'adventure', 'spectator')[p.data.get('playerGameType', 0) % 4]
    x, y, z = p.data['Pos']
    line = f' {p.name}  {x:.1f} {y:.1f} {z:.1f}  {gm}  tick {game.sim.tick}'
    if game.frozen:
        line += '  [frozen]'
    if game.paused:
        line += '  [paused]'
    frame.put(0, 0, line.ljust(min(w, len(line) + 1)), sgr(fg=231, bg=236))
    if st['debug']:
        debug(game, frame, p)


def hotbar(game, frame, p):
    w, h = frame.w, frame.h
    y = h - 2
    x0 = w // 2 - 4 * 8 - 1
    frame.put(x0, y, '|' + ''.join(f'{slot(p, i)[:6]:^6}|' for i in range(9)), sgr(fg=250, bg=235))
    sel = p.selected
    s = slot(p, sel)
    frame.put(x0 + 1 + sel * 7, y, f'{s[:6]:^6}', sgr(fg=16, bg=250, bold=True))
    pal = game.state.get('palette', {}).get('block')
    if pal:
        frame.put(x0, y + 1, f' place: {pal} ([ ] to change)'[:w - x0], sgr(fg=245))


def slot(p, i):
    it = p.inv.get(i)
    if not it:
        return str(i + 1)
    return it['id'].split(':')[-1] + (f'x{it["count"]}' if it['count'] > 1 else '')


def title(game, frame):
    w, h = frame.w, frame.h
    lines = ['M C #   D E B U G', '', 'No player in the world yet.', 'Press / or T, then type:  /join <name>']
    for i, t in enumerate(lines):
        frame.put((w - len(t)) // 2, h // 3 + i, t, sgr(fg=231, bold=(i == 0)))
    frame.put(0, 0, f' server  tick {game.sim.tick}  {game.tps} tps' + ('  [runtime mod]' if game.sim.runtime else ''), sgr(fg=231, bg=236))


def debug(game, frame, p):
    e = eye_of(game)
    wld = game.world
    x, y, z = p.data['Pos']
    rows = [
        f'mctui {game.tps} tps (target)  {game.state.get("mspt", 0):.1f} ms/tick',
        f'XYZ: {x:.3f} / {y:.3f} / {z:.3f}',
        f'Block: {int(x // 1)} {int(y // 1)} {int(z // 1)}',
        f'Facing: {facing(e[3])}  (yaw {e[3]:.1f} / pitch {e[4]:.1f})',
        f'World: flat, {len(wld.changes)} changed blocks, {len(wld.palette)} kinds',
        f'Entities: {len(game.sim.entities)}   runtime mod: {"on" if game.sim.runtime else "off"}',
        f'Keys held: {" ".join(k for k in game.keys_down if game.is_down(k)) or "-"}   kitty keyboard: {"yes" if game.kitty else "no"}',
        f'Mem: {rss_mb():.1f} MB (RSS)',
    ]
    tgt = game.state.get('target')
    if tgt:
        rows.append(f'Looking at: {tgt[0]} {tgt[1]} {tgt[2]}  {wld.get(*tgt[:3])}')
    for i, r in enumerate(rows):
        frame.put(0, 2 + i, ' ' + r + ' ', sgr(fg=231, bg=238))
