"""Block appearance: id -> (glyph, (r, g, b), solid). Unknown ids get a stable glyph/colour from their name."""
import zlib

AIR = {'air', 'cave_air', 'void_air', 'light', 'structure_void'}

# name -> (glyph, rgb)
KNOWN = {
    'grass_block': ('"', (96, 168, 64)), 'dirt': ('.', (134, 96, 67)), 'stone': ('#', (125, 125, 125)),
    'bedrock': ('B', (60, 60, 60)), 'cobblestone': ('%', (110, 110, 110)), 'sand': (':', (219, 207, 163)),
    'gravel': (';', (131, 127, 126)), 'oak_planks': ('=', (162, 130, 78)), 'oak_log': ('|', (102, 81, 49)),
    'spruce_planks': ('=', (114, 84, 48)), 'birch_planks': ('=', (192, 175, 121)),
    'glass': ('o', (200, 230, 240)), 'bricks': ('H', (150, 97, 83)), 'stone_bricks': ('H', (122, 122, 122)),
    'white_wool': ('W', (233, 236, 236)), 'red_wool': ('W', (160, 39, 34)), 'blue_wool': ('W', (53, 57, 157)),
    'water': ('~', (50, 90, 220)), 'lava': ('~', (230, 110, 20)), 'obsidian': ('O', (20, 18, 30)),
    'gold_block': ('$', (246, 208, 61)), 'iron_block': ('I', (220, 220, 220)), 'diamond_block': ('D', (98, 219, 214)),
    'emerald_block': ('E', (42, 203, 87)), 'redstone_block': ('R', (171, 27, 9)), 'tnt': ('T', (219, 68, 54)),
    'glowstone': ('*', (255, 220, 120)), 'netherrack': ('n', (111, 54, 53)), 'torch': ('i', (255, 200, 60)),
    'oak_leaves': ('&', (60, 130, 40)), 'snow_block': ('s', (250, 250, 250)), 'ice': ('c', (140, 180, 250)),
    'command_block': ('C', (200, 130, 70)), 'barrier': ('X', (200, 40, 40)), 'stone_slab': ('_', (125, 125, 125)),
}


def short(name):
    return name.split('[', 1)[0].split('{', 1)[0].replace('minecraft:', '', 1)


def solid(name):
    return short(name) not in AIR


def look(name):
    """(glyph, rgb) of a block id (cached by the caller)."""
    n = short(name)
    if n in KNOWN:
        return KNOWN[n]
    h = zlib.crc32(n.encode())
    glyph = n[0].upper() if n and n[0].isalpha() else '?'
    return glyph, (80 + h % 150, 80 + (h >> 8) % 150, 80 + (h >> 16) % 150)
