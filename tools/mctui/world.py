"""A flat world that stores only what was changed.

Terrain is a function of y (bedrock, stone, dirt, one layer of grass), so an untouched world costs no memory.
Changes live in one dict: packed int (x, y, z) -> small int (index into the block palette). A change that
restores the generated block is deleted again, so the dict only holds real differences.
"""
from . import blocks

OFF_XZ = 1 << 25
OFF_Y = 1 << 11
SHIFT_X = 38
SHIFT_Z = 12


def pack(x, y, z):
    return ((x + OFF_XZ) << SHIFT_X) | ((z + OFF_XZ) << SHIFT_Z) | (y + OFF_Y)


def unpack(k):
    return (k >> SHIFT_X) - OFF_XZ, (k & 0xFFF) - OFF_Y, ((k >> SHIFT_Z) & 0x3FFFFFF) - OFF_XZ


class World:
    MIN_Y, MAX_Y = -64, 319

    def __init__(self, ground=63):
        self.ground = ground                       # y of the grass layer
        self.palette = ['minecraft:air', 'minecraft:grass_block', 'minecraft:dirt', 'minecraft:stone', 'minecraft:bedrock']
        self.index = {n: i for i, n in enumerate(self.palette)}
        self.solid = [blocks.solid(n) for n in self.palette]   # palette index -> blocks the view / the player?
        self.changes = {}
        self.lo = self.hi = None                   # bounding box of everything ever changed (never shrinks)
        self.listeners = []                        # fn(x, y, z, old, new)

    # ---- terrain
    def base_index(self, y):
        g = self.ground
        if y == g:
            return 1
        if y > g or y < self.MIN_Y:
            return 0
        if y == self.MIN_Y:
            return 4
        return 2 if y >= g - 2 else 3

    @staticmethod
    def norm(name):
        name = name.split('[', 1)[0].split('{', 1)[0]
        return name if ':' in name else 'minecraft:' + name

    # ---- access
    def get_index(self, x, y, z):
        i = self.changes.get(((x + OFF_XZ) << SHIFT_X) | ((z + OFF_XZ) << SHIFT_Z) | (y + OFF_Y))
        return self.base_index(y) if i is None else i

    def get(self, x, y, z):
        return self.palette[self.get_index(x, y, z)]

    def is_solid(self, x, y, z):
        return self.solid[self.get_index(x, y, z)]

    def set(self, x, y, z, name):
        """Returns True if the block changed."""
        if not (-self.OFF_Y_LIMIT <= y < self.OFF_Y_LIMIT) or abs(x) >= OFF_XZ or abs(z) >= OFF_XZ:
            return False
        name = self.norm(name)
        i = self.index.get(name)
        if i is None:
            i = self.index[name] = len(self.palette)
            self.palette.append(name)
            self.solid.append(blocks.solid(name))
        k = pack(x, y, z)
        old = self.changes.get(k)
        cur = self.base_index(y) if old is None else old
        if cur == i:
            return False
        if i == self.base_index(y):
            self.changes.pop(k, None)
        else:
            self.changes[k] = i
            if self.lo is None:
                self.lo, self.hi = [x, y, z], [x, y, z]
            else:
                lo, hi = self.lo, self.hi
                if x < lo[0]: lo[0] = x
                if y < lo[1]: lo[1] = y
                if z < lo[2]: lo[2] = z
                if x > hi[0]: hi[0] = x
                if y > hi[1]: hi[1] = y
                if z > hi[2]: hi[2] = z
        for fn in self.listeners:
            fn(x, y, z, self.palette[cur], name)
        return True

    OFF_Y_LIMIT = OFF_Y

    def reset(self):
        self.changes.clear()
        self.lo = self.hi = None

    def items(self):
        for k, i in self.changes.items():
            x, y, z = unpack(k)
            yield x, y, z, self.palette[i]
