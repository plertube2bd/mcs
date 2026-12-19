"""First-person 3D view: one ray per terminal cell, blocks as coloured text, entities as billboards."""
import math

from mctui import blocks
from mctui.camera import basis, eye_of
from mctui.rays import trace
from mctui.render import rgb256, sgr

DESCRIPTION = 'First-person 3D view (ray casting). /fov /distance'
SHADE = {(0, 1): 0.62, (0, -1): 0.62, (1, -1): 1.0, (1, 1): 0.5, (2, 1): 0.8, (2, -1): 0.8}
SKY_TOP, SKY_LOW = 75, 117


def setup(api):
    st = api.game.state.setdefault('view', {'fov': 70.0, 'dist': 48.0, 'cache': {}, 'last': None})
    api.layer(0, draw)

    def fov(game, args, raw):
        if args:
            st['fov'] = max(30.0, min(130.0, float(args[0])))
        return f'fov {st["fov"]:.0f}'

    def distance(game, args, raw):
        if args:
            st['dist'] = max(4.0, min(256.0, float(args[0])))
        return f'view distance {st["dist"]:.0f} blocks'

    api.command('fov', fov, '/fov [30-130]', 'field of view')
    api.command('distance', distance, '/distance [4-256]', 'view distance in blocks')


def shade_style(st, idx, world, face, t, dist, hot):
    fade = min(1.0, t / dist)
    bucket = int(fade * fade * 6)
    key = (idx, face, bucket, hot)
    s = st['cache'].get(key)
    if s is None:
        glyph, (r, g, b) = blocks.look(world.palette[idx])
        f = SHADE[face] * (1 - bucket * 0.1)
        if hot:
            f = min(1.4, f * 1.5)
        fog = bucket / 7
        r, g, b = (min(255, int((c * f) * (1 - fog) + fc * fog)) for c, fc in zip((r, g, b), (150, 190, 235)))
        s = st['cache'][key] = (sgr(fg=rgb256(min(255, int(r * 1.25)), min(255, int(g * 1.25)), min(255, int(b * 1.25))),
                                    bg=rgb256(int(r * 0.6), int(g * 0.6), int(b * 0.6))), glyph)
    return s


def draw(game, frame):
    st = game.state['view']
    w, h = frame.w, frame.h
    e = eye_of(game)
    if e is None:                                   # lobby: slowly turning camera at spawn
        ex, ey, ez, yaw, pitch = 0.5, 66.5, 0.5, (game.ticks * 0.3) % 360, 12.0
    else:
        ex, ey, ez, yaw, pitch = e
    world = game.world
    fwd, right, up = basis(yaw, pitch)
    ty = math.tan(math.radians(st['fov']) / 2)
    tx = ty * (w * 0.5) / h                         # a terminal cell is about twice as tall as wide
    dist = st['dist']
    target = game.state.get('target')
    tkey = target[:3] if target else None
    zbuf = [[math.inf] * w for _ in range(h)]
    cols = [((2 * (i + 0.5) / w - 1) * tx) for i in range(w)]
    sky = [sgr(bg=SKY_LOW if j > h * 0.35 else SKY_TOP) for j in range(h)]
    fx, fy, fz = fwd
    rx, ry, rz = right
    ux, uy, uz = up
    for j in range(h):
        cy = (1 - 2 * (j + 0.5) / h) * ty
        bx, by, bz = fx + ux * cy, fy + uy * cy, fz + uz * cy
        crow, srow, zrow = frame.ch[j], frame.st[j], zbuf[j]
        skyj = sky[j] if frame.color else ''
        for i in range(w):
            cx = cols[i]
            dx, dy, dz = bx + rx * cx, by + ry * cx, bz + rz * cx
            n = math.sqrt(dx * dx + dy * dy + dz * dz)
            dx /= n; dy /= n; dz /= n
            r = trace(world, ex, ey, ez, dx, dy, dz, dist)
            if r is None:
                srow[i] = skyj
                continue
            t, x, y, z, axis, step = r
            zrow[i] = t
            idx = world.get_index(x, y, z)
            style, glyph = shade_style(st, idx, world, (axis, step), t, dist, (x, y, z) == tkey)
            # cube edges: where the hit point is close to the border of the face
            hx, hy, hz = ex + dx * t, ey + dy * t, ez + dz * t
            u, v = ((hy, hz), (hx, hz), (hx, hy))[axis]
            fu, fv = u - math.floor(u), v - math.floor(v)
            edge = t < 12 and min(fu, 1 - fu, fv, 1 - fv) < 0.06
            crow[i] = '+' if edge else glyph
            srow[i] = style if frame.color else ''
    billboards(game, frame, st, (ex, ey, ez), fwd, right, up, tx, ty, zbuf)


def billboards(game, frame, st, eye, fwd, right, up, tx, ty, zbuf):
    w, h = frame.w, frame.h
    me = game.player
    ex, ey, ez = eye
    for ent in game.sim.entities:
        if ent is me or not ent.alive:
            continue
        pos = ent.data.get('Pos')
        if not pos:
            continue
        vx, vy, vz = pos[0] - ex, pos[1] + 0.9 - ey, pos[2] - ez
        depth = vx * fwd[0] + vy * fwd[1] + vz * fwd[2]
        if depth < 0.4 or depth > st['dist']:
            continue
        sx = (vx * right[0] + vy * right[1] + vz * right[2]) / depth / tx
        sy = (vx * up[0] + vy * up[1] + vz * up[2]) / depth / ty
        col, row = int((sx + 1) / 2 * w), int((1 - sy) / 2 * h)
        if not (0 <= col < w and 0 <= row < h) or zbuf[row][col] < depth:
            continue
        kind = ent.type.split(':')[-1]
        glyph = (ent.name or kind)[0].upper()
        color = 214 if ent.is_player else 207 if kind.endswith('display') else 203
        style = sgr(fg=color, bold=True, reverse=True)
        frame.put(col, row, glyph, style)
        if depth < 3 and row + 1 < h:                 # close up: a second cell for the body
            frame.put(col, row + 1, '#', sgr(fg=color))
        if depth < 24:
            label = ent.name or kind
            frame.put(col - len(label) // 2, row - 1, label, sgr(fg=231, dim=depth > 12))
