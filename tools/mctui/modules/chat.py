"""Chat box and command line. T or / opens it, Enter sends, Esc closes, Tab completes, Up/Down = history."""
from mctui.events import Key
from mctui.render import cell_width, sgr

DESCRIPTION = 'Chat / command line (T, /)'
SHOW_SECONDS = 10.0


def setup(api):
    g = api.game
    st = g.state.setdefault('chat', {'buf': '', 'cur': 0, 'hist': [], 'hi': None})
    api.on('key', on_key, priority=100)
    api.layer(60, draw)


def open_chat(game, text=''):
    st = game.state['chat']
    st['buf'], st['cur'], st['hi'] = text, len(text), None
    game.chat_open = True
    game.release_keys()


def close(game):
    game.chat_open = False
    game.release_keys()
    st = game.state['chat']
    st['buf'], st['cur'] = '', 0


def on_key(game, k):
    if not isinstance(k, Key):
        return False
    st = game.state['chat']
    if not game.chat_open:
        if game.paused or k.kind == 'release':
            return False
        if k.kind == 'press' and k.name in ('t', '/') or (k.char == '/' and k.kind == 'press'):
            open_chat(game, '/' if (k.name == '/' or k.char == '/') else '')
            return True
        return False
    if k.kind == 'release':
        return True
    buf, cur = st['buf'], st['cur']
    n = k.name
    if n in ('esc', 'ctrl+c'):
        close(game)
    elif n == 'enter':
        line = buf
        close(game)
        if line.strip():
            if not st['hist'] or st['hist'][-1] != line:
                st['hist'].append(line)
            game.run_chat(line)
    elif n == 'backspace':
        if cur:
            st['buf'], st['cur'] = buf[:cur - 1] + buf[cur:], cur - 1
    elif n == 'delete':
        st['buf'] = buf[:cur] + buf[cur + 1:]
    elif n == 'left':
        st['cur'] = max(0, cur - 1)
    elif n == 'right':
        st['cur'] = min(len(buf), cur + 1)
    elif n in ('home', 'ctrl+a'):
        st['cur'] = 0
    elif n in ('end', 'ctrl+e'):
        st['cur'] = len(buf)
    elif n == 'ctrl+u':
        st['buf'], st['cur'] = buf[cur:], 0
    elif n in ('up', 'down'):
        hist = st['hist']
        if hist:
            hi = len(hist) if st['hi'] is None else st['hi']
            hi = max(0, hi - 1) if n == 'up' else min(len(hist), hi + 1)
            st['hi'] = hi
            st['buf'] = hist[hi] if hi < len(hist) else ''
            st['cur'] = len(st['buf'])
    elif n == 'tab':
        complete(game, st)
    elif k.char and not any(m in n for m in ('ctrl+', 'alt+')):
        st['buf'] = buf[:cur] + k.char + buf[cur:]
        st['cur'] = cur + len(k.char)
    return True


def complete(game, st):
    buf = st['buf']
    if buf.startswith('/') and ' ' not in buf:
        names = [c for c in game.command_names() if c.startswith(buf[1:])]
        if len(names) == 1:
            st['buf'] = '/' + names[0] + ' '
            st['cur'] = len(st['buf'])
        elif names:
            common = names[0]
            for n in names[1:]:
                while not n.startswith(common):
                    common = common[:-1]
            st['buf'] = '/' + common
            st['cur'] = len(st['buf'])
            game.log('  '.join(names[:20]), 'dim')


STYLES = {'err': sgr(fg=203), 'dim': sgr(fg=245), '': sgr(fg=252)}


def draw(game, frame):
    st = game.state['chat']
    w, h = frame.w, frame.h
    now = game.clock()
    bottom = h - 4 if game.playing else h - 2
    lines = list(game.chat_lines)
    if game.chat_open:
        shown = lines[-10:]
    else:
        shown = [l for l in lines[-8:] if now - l[0] < SHOW_SECONDS]
    y = bottom - len(shown) + 1
    for t, text, style in shown:
        frame.put(0, y, ' ' + text[:w - 2] + ' ', STYLES.get(style, STYLES['']) if frame.color else '')
        y += 1
    if game.chat_open:
        buf, cur = st['buf'], st['cur']
        prompt = '> '
        frame.put(0, h - 1, ' ' * w, sgr(bg=235))
        frame.put(0, h - 1, prompt + buf, sgr(fg=231, bg=235))
        cx = len(prompt) + sum(cell_width(c) for c in buf[:cur])
        frame.put(cx, h - 1, buf[cur] if cur < len(buf) else ' ', sgr(fg=16, bg=250))
        if buf.startswith('/') and ' ' not in buf:
            hint = [c for c in game.command_names() if c.startswith(buf[1:])][:8]
            if hint and len(buf) > 1:
                frame.put(0, h - 2, ' ' + '  '.join(hint)[:w - 2], sgr(fg=244, bg=235))
