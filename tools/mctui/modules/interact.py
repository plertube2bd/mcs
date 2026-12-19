"""Breaking and placing blocks (mouse buttons or J / K), hotbar (1-9, wheel), F swaps the off hand, [ ] picks the block placed with an empty hand."""
import math

from mctui.camera import basis, eye_of
from mctui.events import Mouse
from mctui.rays import trace

DESCRIPTION = 'Break / place blocks, hotbar, F = swap hands'
NOT_BLOCKS = ('_sword', '_pickaxe', '_axe', '_shovel', '_hoe', '_helmet', '_chestplate', '_leggings', '_boots', '_on_a_stick',
              '_spawn_egg', 'stick', 'apple', 'bread', 'bow', 'arrow', 'compass', 'clock', 'map', 'book', 'ingot', 'diamond',
              'bucket', 'snowball', 'egg', 'potion', 'carrot', 'steak', 'beef', 'porkchop', 'shield', 'trident', 'elytra')
PALETTE = ['stone', 'dirt', 'cobblestone', 'oak_planks', 'glass', 'bricks', 'sand', 'white_wool', 'glowstone', 'obsidian', 'gold_block', 'tnt']
REACH = 5.0


def setup(api):
    g = api.game
    pal = g.state.setdefault('palette', {'i': 0, 'block': PALETTE[0]})
    api.on('mouse', on_mouse)
    api.tick(update_target)
    api.bind('j', lambda game, k: attack(game), 'attack / break block')
    api.bind('k', lambda game, k: use(game), 'use item / place block')
    api.bind('f', swap, 'swap main hand and off hand')
    api.bind(']', lambda game, k: cycle(game, 1), 'next block for the empty hand')
    api.bind('[', lambda game, k: cycle(game, -1), 'previous block for the empty hand')
    for n in range(1, 10):
        api.bind(str(n), lambda game, k, n=n: select(game, n - 1), f'hotbar slot {n}')
    api.command('block', block_cmd, '/block <id>', 'block placed with an empty hand')


def block_cmd(game, args, raw):
    if args:
        game.state['palette']['block'] = args[0].replace('minecraft:', '')
    return 'placing ' + game.state['palette']['block']


def cycle(game, d):
    pal = game.state['palette']
    pal['i'] = (pal['i'] + d) % len(PALETTE)
    pal['block'] = PALETTE[pal['i']]


def select(game, slot):
    p = game.player
    p.selected = slot
    game.sim.do(f'hold {p.name} {slot}')


def swap(game, k):
    p = game.player
    game.sim.do(f'offhand {p.name} {p.selected}')


def reach(game):
    p = game.player
    return REACH + (1.0 if p and p.data.get('playerGameType') == 1 else 0.0)


def look_ray(game):
    e = eye_of(game)
    if e is None:
        return None
    fwd = basis(e[3], e[4])[0]
    return e[:3], fwd


def update_target(game):
    r = look_ray(game)
    if r is None:
        game.state['target'] = None
        return
    (ox, oy, oz), (dx, dy, dz) = r
    hit = trace(game.world, ox, oy, oz, dx, dy, dz, reach(game))
    game.state['target'] = None if hit is None else (hit[1], hit[2], hit[3], hit[4], hit[5])


def on_mouse(game, ev):
    if not isinstance(ev, Mouse) or not game.in_control:
        return False
    if ev.kind == 'press' and ev.button == 'left':
        attack(game)
        return True
    if ev.kind == 'press' and ev.button == 'right':
        use(game)
        return True
    if ev.kind == 'wheel':
        p = game.player
        select(game, (p.selected + (1 if ev.button == 'down' else -1)) % 9)
        return True
    return False


def attack(game):
    update_target(game)
    t = game.state.get('target')
    if t is None:
        return
    x, y, z = t[:3]
    old = game.world.get(x, y, z)
    if old == 'minecraft:bedrock' and game.player.data.get('playerGameType', 0) == 0:
        game.log('Bedrock cannot be broken in survival mode.', 'dim')
        return
    game.world.set(x, y, z, 'minecraft:air')


def use(game):
    p = game.player
    update_target(game)
    game.sim.do(f'click {p.name}')                        # the datapack sees a right click (using_item advancements)
    t = game.state.get('target')
    if t is None:
        return
    x, y, z, axis, step = t
    n = [x, y, z]
    n[axis] -= step                                       # the cell the ray came from
    held = p.inv.get(p.selected)
    name = held['id'] if held else game.state['palette']['block']
    short = name.split(':')[-1]
    if held and (short.endswith(NOT_BLOCKS) or short in NOT_BLOCKS):
        return
    px, py, pz = p.data['Pos']
    if (math.floor(px - 0.3) <= n[0] <= math.floor(px + 0.3) and math.floor(pz - 0.3) <= n[2] <= math.floor(pz + 0.3)
            and math.floor(py) <= n[1] <= math.floor(py + 1.79)):
        return                                            # would trap the player inside the block
    if game.world.set(n[0], n[1], n[2], name) and held and p.data.get('playerGameType', 0) == 0:
        held['count'] -= 1
        if held['count'] <= 0:
            del p.inv[p.selected]
