"""Voxel ray casting through the sparse world. The terrain is a plane (analytic), only the changed region is walked cell by cell."""
from math import floor

from .world import OFF_XZ, OFF_Y, SHIFT_X, SHIFT_Z

INF = float('inf')


def trace(world, ox, oy, oz, dx, dy, dz, maxd):
    """First solid block along the ray: (t, x, y, z, axis, step) or None.
    t = distance along (dx, dy, dz) (unit vector → blocks); axis 0/1/2 = the face crossed, step = ±1 = the ray's direction on it
    (the face normal is -step)."""
    g = world.ground
    ch = world.changes
    if ch:
        lo, hi = world.lo, world.hi
        t0, t1, ok = 0.0, maxd, True
        for o, d, l, h in ((ox, dx, lo[0] - 1, hi[0] + 2), (oy, dy, lo[1] - 1, hi[1] + 2), (oz, dz, lo[2] - 1, hi[2] + 2)):
            if -1e-12 < d < 1e-12:
                if o < l or o > h:
                    ok = False
                    break
            else:
                a, b = (l - o) / d, (h - o) / d
                if a > b:
                    a, b = b, a
                if a > t0: t0 = a
                if b < t1: t1 = b
                if t0 > t1:
                    ok = False
                    break
        if ok:
            r = _dda(world, ox, oy, oz, dx, dy, dz, t0, t1)
            if r is not None:
                return r
    if oy > g + 1:
        if dy < 0:
            t = (g + 1 - oy) / dy
            if t <= maxd:
                return (t, floor(ox + dx * t), g, floor(oz + dz * t), 1, -1)
        return None
    # the eye is inside the terrain (and not in a changed cell: the box walk above covers those)
    if not ch or world.get_index(floor(ox), floor(oy), floor(oz)) == world.base_index(floor(oy)):
        if world.solid[world.base_index(floor(oy))]:
            return (0.0, floor(ox), floor(oy), floor(oz), 1, -1)
    return None


def _dda(world, ox, oy, oz, dx, dy, dz, t0, t1):
    ch, solid, g = world.changes, world.solid, world.ground
    lowest = world.MIN_Y
    t = t0 + 1e-7
    px, py, pz = ox + dx * t, oy + dy * t, oz + dz * t
    x, y, z = floor(px), floor(py), floor(pz)
    sx = 1 if dx > 0 else -1
    sy = 1 if dy > 0 else -1
    sz = 1 if dz > 0 else -1
    tdx = abs(1.0 / dx) if dx else INF
    tdy = abs(1.0 / dy) if dy else INF
    tdz = abs(1.0 / dz) if dz else INF
    tmx = t + ((x + 1 - px) if dx > 0 else (px - x)) * tdx if dx else INF
    tmy = t + ((y + 1 - py) if dy > 0 else (py - y)) * tdy if dy else INF
    tmz = t + ((z + 1 - pz) if dz > 0 else (pz - z)) * tdz if dz else INF
    axis, step = 1, -1
    for _ in range(400):
        i = ch.get(((x + OFF_XZ) << SHIFT_X) | ((z + OFF_XZ) << SHIFT_Z) | (y + OFF_Y))
        if i is None:
            i = 1 if y == g else (0 if y > g or y < lowest else (4 if y == lowest else (2 if y >= g - 2 else 3)))
        if i and solid[i]:
            return (t, x, y, z, axis, step)
        if tmx < tmy and tmx < tmz:
            t = tmx
            if t > t1: return None
            x += sx; tmx += tdx; axis, step = 0, sx
        elif tmy < tmz:
            t = tmy
            if t > t1: return None
            y += sy; tmy += tdy; axis, step = 1, sy
        else:
            t = tmz
            if t > t1: return None
            z += sz; tmz += tdz; axis, step = 2, sz
    return None
