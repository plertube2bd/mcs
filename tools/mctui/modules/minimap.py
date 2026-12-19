"""F4: top-down map of the changed area around you."""
import math

from mctui import blocks
from mctui.render import rgb256, sgr

DESCRIPTION = 'F4 toggles a top-down minimap (only changed blocks are interesting in a flat world)'
R = 10


def setup(api):
    st = api.game.state.setdefault('minimap', {'on': False})
    api.bind('f4', lambda g, k: st.__setitem__('on', not st['on']), 'minimap', when='always')
    api.layer(45, draw)


def draw(game, frame):
    st = game.state['minimap']
    p = game.player
    if not st['on'] or p is None or game.state.get('hud', {}).get('hidden'):
        return
    w = game.world
    px, py, pz = p.data['Pos']
    cx, cz = math.floor(px), math.floor(pz)
    x0 = frame.w - (2 * R + 1) * 2 - 1
    top = (math.floor(py) + 8) if not w.hi else max(math.floor(py) + 8, w.hi[1])
    low = w.lo[1] if w.lo else w.ground
    for dz in range(-R, R + 1):
        for dx in range(-R, R + 1):
            x, z = cx + dx, cz + dz
            idx = None
            if w.changes and w.lo[0] - 1 <= x <= w.hi[0] + 1 and w.lo[2] - 1 <= z <= w.hi[2] + 1:
                for y in range(min(top, 319), min(low, w.ground) - 1, -1):
                    i = w.get_index(x, y, z)
                    if i and w.solid[i]:
                        idx = i
                        break
            if idx is None:
                idx = 1
            glyph, (r, g, b) = blocks.look(w.palette[idx])
            frame.put(x0 + (dx + R) * 2, 1 + dz + R, glyph * 2, sgr(fg=rgb256(r, g, b), bg=rgb256(r // 2, g // 2, b // 2)))
    for e in game.sim.entities:
        pos = e.data.get('Pos')
        if pos and e is not p:
            dx, dz = math.floor(pos[0]) - cx, math.floor(pos[2]) - cz
            if abs(dx) <= R and abs(dz) <= R:
                frame.put(x0 + (dx + R) * 2, 1 + dz + R, ((e.name or e.type.split(':')[-1])[0].upper()) * 2, sgr(fg=16, bg=203, bold=True))
    frame.put(x0 + R * 2, 1 + R, '@@', sgr(fg=16, bg=226, bold=True))
