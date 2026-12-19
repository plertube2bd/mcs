"""Walking, jumping, gravity, collision, flying (creative / spectator) and looking (mouse, arrow keys).

Terminals send no key-up events (except with the kitty keyboard protocol), so a key counts as held for a short
time after its last press / auto-repeat event (--hold). Mouse look follows how far the pointer moved; at the
edge of the window the view keeps turning.
"""
import math

from mctui.events import Mouse
from mctui.camera import basis

DESCRIPTION = 'WASD / Space / C movement, mouse and arrow-key look, physics'
WALK = 0.2158          # blocks per tick (4.317 m/s)
SPRINT = 1.3
HALF, HEIGHT = 0.3, 1.8


def setup(api):
    st = api.game.state.setdefault('move', {'sens': (2.4, 3.6), 'sprint': False, 'vy': 0.0, 'ground': False, 'look': None})
    api.on('mouse', on_mouse)
    api.tick(on_tick)
    api.bind('r', lambda g, k: st.__setitem__('sprint', not st['sprint']), 'toggle sprint')
    for key in ('w', 'a', 's', 'd', 'space', 'c', 'shift', 'up', 'down', 'left', 'right'):
        api.bind(key, lambda g, k: None, {'w': 'forward', 'a': 'left', 's': 'back', 'd': 'right', 'space': 'jump / fly up',
                                           'shift': 'fly down (kitty-protocol terminals)', 'c': 'fly down (also Shift in kitty-protocol terminals)', 'up': 'look up', 'down': 'look down', 'left': 'look left',
                                           'right': 'look right'}[key], repeat=True)
    api.command('sensitivity', lambda g, a, r: sens(g, a), '/sensitivity <x> [y]', 'mouse look: degrees per terminal cell')


def sens(game, args):
    st = game.state['move']
    if args:
        st['sens'] = (float(args[0]), float(args[1]) if len(args) > 1 else float(args[0]) * 1.5)
    return 'mouse sensitivity %.1f / %.1f degrees per cell' % st['sens']


def rotation(p):
    return p.data.setdefault('Rotation', [0.0, 0.0])


def on_mouse(game, ev):
    st = game.state['move']
    if not game.in_control or not isinstance(ev, Mouse) or ev.kind not in ('move', 'drag'):
        st['look'] = None
        return False
    last = st['look']
    st['look'] = (ev.x, ev.y)
    if last is None:
        return False
    rot = rotation(game.player)
    rot[0] = (rot[0] + (ev.x - last[0]) * st['sens'][0] + 180) % 360 - 180
    rot[1] = max(-90.0, min(90.0, rot[1] + (ev.y - last[1]) * st['sens'][1]))
    return False


def collides(world, x, y, z):
    for bx in range(math.floor(x - HALF), math.floor(x + HALF) + 1):
        for bz in range(math.floor(z - HALF), math.floor(z + HALF) + 1):
            for by in range(math.floor(y), math.floor(y + HEIGHT - 1e-9) + 1):
                if world.is_solid(bx, by, bz):
                    return True
    return False


def on_tick(game):
    p = game.player
    if p is None:
        return
    st = game.state['move']
    pos = p.data['Pos']
    rot = rotation(p)
    gm = p.data.get('playerGameType', 0)
    if not game.in_control:
        return
    # looking
    down = game.is_down
    turn = 4.0
    rot[0] = (rot[0] + (down('right') - down('left')) * turn + 180) % 360 - 180
    rot[1] = max(-90.0, min(90.0, rot[1] + (down('down') - down('up')) * turn))
    w, h = game.size
    mp = game.mouse_pos
    if mp and st['look'] is not None:                    # the pointer rests at a window edge: keep turning
        if mp[0] <= 0: rot[0] -= 3.0
        elif mp[0] >= w - 1: rot[0] += 3.0
        if mp[1] <= 0: rot[1] = max(-90.0, rot[1] - 2.0)
        elif mp[1] >= h - 1: rot[1] = min(90.0, rot[1] + 2.0)
    # walking
    fwd, right, _ = basis(rot[0], 0)
    mx = (down('w') - down('s'))
    mz = (down('d') - down('a'))
    dx = fwd[0] * mx + right[0] * mz
    dz = fwd[2] * mx + right[2] * mz
    n = math.hypot(dx, dz)
    speed = WALK * (SPRINT if st['sprint'] and mx > 0 else 1.0)
    if gm in (1, 3):
        speed *= 2.0
    if n:
        dx, dz = dx / n * speed, dz / n * speed
    flying = gm in (1, 3)
    noclip = gm == 3
    world = game.world
    x, y, z = pos
    if flying:
        vy = (down('space') - (down('c') or down('shift'))) * 0.3
        st['vy'] = 0.0
    else:
        vy = st['vy']
        if st['ground'] and down('space'):
            vy = 0.42
        vy = (vy - 0.08) * 0.98
    if noclip:
        x, z = x + dx, z + dz
        y += vy
        st['ground'] = False
    else:
        if dx and not collides(world, x + dx, y, z):
            x += dx
        if dz and not collides(world, x, y, z + dz):
            z += dz
        if vy and not collides(world, x, y + vy, z):
            y += vy
            st['ground'] = False
            st['vy'] = vy
        else:
            if vy < 0:
                y = math.floor(y + 1e-9) if not collides(world, x, math.floor(y + 1e-9), z) else y
                st['ground'] = True
            elif vy > 0:
                st['ground'] = False
            st['vy'] = 0.0
        if not flying and not collides(world, x, y - 0.01, z) and vy == 0:
            st['ground'] = False
    if y < -80:                                          # fell out of the world
        x, y, z, st['vy'] = 0.5, 70.0, 0.5, 0.0
    pos[0], pos[1], pos[2] = x, y, z
    p.data['OnGround'] = 1 if st['ground'] else 0
