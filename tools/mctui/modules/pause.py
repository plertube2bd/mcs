"""Esc pauses the game (like Minecraft singleplayer: ticks stop) and releases the mouse; Ctrl+C quits."""
from mctui.render import sgr

DESCRIPTION = 'Esc = pause menu, Ctrl+C = quit'


def setup(api):
    api.bind('esc', toggle, 'pause / resume', when='always')
    api.bind('ctrl+c', lambda g, k: setattr(g, 'quit', True), 'quit', when='always')
    api.on('key', paused_keys, priority=90)
    api.layer(90, draw)


def toggle(game, k):
    if game.chat_open:
        return
    if game.playing or game.paused:
        game.paused = not game.paused
        game.release_keys()
        game.state.get('move', {})['look'] = None


def paused_keys(game, k):
    """While paused only Esc / Enter / F-keys / Ctrl+C do anything."""
    if not game.paused or k.name in ('esc', 'ctrl+c') or k.name.startswith('f') and k.name[1:].isdigit():
        return False
    if k.name == 'enter' and k.kind == 'press':
        game.paused = False
        game.release_keys()
    return True


def draw(game, frame):
    if not game.paused:
        return
    w, h = frame.w, frame.h
    box = ['  Game paused  ', '', ' Esc / Enter   back to game ', ' /stop          quit (Ctrl+C) ', ' ticks are stopped ']
    width = max(len(b) for b in box) + 2
    x0, y0 = (w - width) // 2, max(1, h // 2 - 3)
    frame.fill(x0, y0, width, len(box) + 2, sgr(fg=231, bg=236))
    for i, b in enumerate(box):
        frame.put(x0 + 1, y0 + 1 + i, b, sgr(fg=231, bg=236, bold=(i == 0)))
