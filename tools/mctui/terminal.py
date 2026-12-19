"""Raw terminal I/O: key and mouse parsing (legacy escape codes, SGR mouse, kitty keyboard protocol) and output."""
import codecs
import os
import select
import shutil
import signal
import sys
import time

from .events import Key, Mouse, Resize

try:
    import termios
    import tty
except ImportError:                         # Windows: not supported
    termios = tty = None

CSI_KEYS = {'A': 'up', 'B': 'down', 'C': 'right', 'D': 'left', 'H': 'home', 'F': 'end', 'Z': 'shift+tab',
            'P': 'f1', 'Q': 'f2', 'R': 'f3', 'S': 'f4'}
TILDE_KEYS = {1: 'home', 2: 'insert', 3: 'delete', 4: 'end', 5: 'pageup', 6: 'pagedown', 7: 'home', 8: 'end',
              11: 'f1', 12: 'f2', 13: 'f3', 14: 'f4', 15: 'f5', 17: 'f6', 18: 'f7', 19: 'f8', 20: 'f9',
              21: 'f10', 23: 'f11', 24: 'f12'}
KITTY_KEYS = {27: 'esc', 13: 'enter', 9: 'tab', 127: 'backspace', 8: 'backspace', 32: 'space',
              57399: '0', 57400: '1', 57401: '2', 57402: '3', 57403: '4', 57404: '5', 57405: '6', 57406: '7',
              57407: '8', 57408: '9', 57414: 'enter',
              57441: 'shift', 57447: 'shift', 57442: 'ctrl', 57448: 'ctrl', 57443: 'alt', 57449: 'alt'}   # modifier keys (kitty protocol only)
MOD_NAMES = ((1, 'shift'), (2, 'alt'), (4, 'ctrl'), (8, 'super'))
CTRL_SPECIAL = {0: 'ctrl+space', 9: 'tab', 10: 'enter', 13: 'enter', 27: 'esc', 8: 'backspace', 127: 'backspace'}


def mods_of(n):
    n -= 1
    return [name for bit, name in MOD_NAMES if n & bit]


def with_mods(name, mods):
    return '+'.join([m for m in ('ctrl', 'alt', 'shift', 'super') if m in mods] + [name])


class Parser:
    """Bytes in, events out. ESC alone is reported by flush() (the terminal sends nothing more after a bare ESC)."""

    def __init__(self):
        self.dec = codecs.getincrementaldecoder('utf-8')('replace')
        self.buf = ''

    def feed(self, data):
        self.buf += self.dec.decode(data)
        return self._parse(final=False)

    def flush(self):
        """Call when no more bytes arrived shortly after the last feed: a lone ESC is the Escape key."""
        return self._parse(final=True)

    def pending(self):
        return bool(self.buf)

    def _parse(self, final):
        out = []
        b = self.buf
        i = 0
        while i < len(b):
            c = b[i]
            if c != '\x1b':
                out.append(self._plain(c))
                i += 1
                continue
            if i + 1 >= len(b):
                if final:
                    out.append(Key('esc'))
                    i += 1
                break
            n = b[i + 1]
            if n == '[':
                j = i + 2
                while j < len(b) and not ('@' <= b[j] <= '~'):
                    j += 1
                if j >= len(b):
                    if final:
                        i = len(b)             # truncated sequence: drop it
                    break
                ev = self._csi(b[i + 2:j], b[j])
                if ev is not None:
                    out.append(ev)
                i = j + 1
            elif n == 'O':
                if i + 2 >= len(b):
                    if final:
                        out.append(Key('alt+o'))
                        i += 2
                    break
                k = CSI_KEYS.get(b[i + 2])
                if k:
                    out.append(Key(k))
                i += 3
            elif n == '\x1b':
                out.append(Key('esc'))
                i += 1
            else:                              # alt + key
                ev = self._plain(n)
                ev.name = 'alt+' + ev.name
                ev.char = ''
                out.append(ev)
                i += 2
        self.buf = b[i:]
        return [e for e in out if e is not None]

    @staticmethod
    def _plain(c):
        o = ord(c)
        if o in CTRL_SPECIAL:
            return Key(CTRL_SPECIAL[o])
        if o < 32:
            return Key('ctrl+' + chr(o + 96))
        if c == ' ':
            return Key('space', ' ')
        return Key(c.lower() if c.isalpha() and len(c) == 1 and c.isascii() else c, c)

    def _csi(self, params, final):
        if params.startswith('<') and final in 'Mm':                 # SGR mouse
            try:
                b, x, y = (int(v) for v in params[1:].split(';'))
            except ValueError:
                return None
            mods = [n for bit, n in ((4, 'shift'), (8, 'alt'), (16, 'ctrl')) if b & bit]
            if b & 64:
                return Mouse('wheel', 'up' if b & 1 == 0 else 'down', x - 1, y - 1, mods)
            button = ('left', 'middle', 'right', '')[b & 3]
            if b & 32:
                return Mouse('drag' if button else 'move', button, x - 1, y - 1, mods)
            return Mouse('press' if final == 'M' else 'release', button, x - 1, y - 1, mods)
        if final == 'u':
            return self._kitty(params)
        if final == 't' or final == 'R':                              # window size reports / cursor position: ignore
            return None
        parts = params.split(';')
        mods, kind = [], 'press'
        if len(parts) > 1 and parts[1]:
            m, _, e = parts[1].partition(':')
            mods = mods_of(int(m or 1))
            kind = {'1': 'press', '2': 'repeat', '3': 'release'}.get(e, 'press')
        if final == '~':
            try:
                name = TILDE_KEYS.get(int(parts[0].split(':')[0]))
            except ValueError:
                name = None
        else:
            name = CSI_KEYS.get(final)
        if name is None:
            return None
        return Key(with_mods(name, mods) if name != 'shift+tab' else name, '', kind)

    def _kitty(self, params):
        parts = params.split(';')
        keyf = parts[0].split(':')
        try:
            code = int(keyf[0])
        except ValueError:
            return None
        mods, kind = [], 'press'
        if len(parts) > 1 and parts[1]:
            m, _, e = parts[1].partition(':')
            mods = mods_of(int(m or 1))
            kind = {'1': 'press', '2': 'repeat', '3': 'release'}.get(e, 'press')
        text = ''
        if len(parts) > 2 and parts[2]:
            text = ''.join(chr(int(v)) for v in parts[2].split(':') if v.isdigit())
        name = KITTY_KEYS.get(code)
        if name is None:
            if 57344 <= code <= 63743:          # modifier / media keys in the private use area
                return None
            name = chr(code).lower() if code < 0x110000 else ''
        shown = [m for m in mods if m != 'shift' or name in ('tab',) or not text]
        key = Key(with_mods(name, shown) if shown or len(mods) else name, '' if set(mods) & {'ctrl', 'alt', 'super'} else text, kind)
        if key.name == 'space' and not key.char and not (set(mods) & {'ctrl', 'alt', 'super'}):
            key.char = ' '
        return key


class Terminal:
    """Full-screen terminal: alternate screen, mouse reporting (any-motion + SGR), kitty keyboard protocol if offered."""

    def __init__(self, mouse=True, kitty=True):
        self.fd = sys.stdin.fileno()
        self.out = sys.stdout
        self.parser = Parser()
        self.want_mouse, self.want_kitty = mouse, kitty
        self.kitty = False
        self.saved = None
        self.resized = False
        self.size = self.measure()
        self.last_rows = []

    def measure(self):
        s = shutil.get_terminal_size((80, 24))
        return s.columns, s.lines

    def __enter__(self):
        if termios is None:
            raise SystemExit('mctui needs a POSIX terminal (Linux, macOS, WSL).')
        if not (os.isatty(self.fd) and self.out.isatty()):
            raise SystemExit('mctui needs a terminal (stdin/stdout are not a TTY). Use --headless for scripted runs.')
        self.saved = termios.tcgetattr(self.fd)
        tty.setraw(self.fd)
        seq = '\x1b[?1049h\x1b[?25l\x1b[2J'
        if self.want_mouse:
            seq += '\x1b[?1003h\x1b[?1006h'
        if self.want_kitty:
            seq += '\x1b[?u'                      # ask whether the kitty keyboard protocol exists
        self.write(seq)
        signal.signal(signal.SIGWINCH, lambda *a: setattr(self, 'resized', True))
        if self.want_kitty:
            t0 = time.monotonic()
            while time.monotonic() - t0 < 0.15 and not self.kitty:
                r, _, _ = select.select([self.fd], [], [], 0.05)
                if r:
                    data = os.read(self.fd, 4096)
                    self.kitty = b'\x1b[?' in data and data.rstrip().endswith(b'u')
            if self.kitty:
                self.write('\x1b[>27u')              # disambiguate + event types + all keys as escapes + text
        return self

    def __exit__(self, *a):
        seq = ''
        if self.kitty:
            seq += '\x1b[<u'
        if self.want_mouse:
            seq += '\x1b[?1006l\x1b[?1003l'
        seq += '\x1b[0m\x1b[?25h\x1b[?1049l'
        self.write(seq)
        if self.saved is not None:
            termios.tcsetattr(self.fd, termios.TCSADRAIN, self.saved)

    def write(self, s):
        self.out.write(s)
        self.out.flush()

    def read(self, timeout):
        """Waits up to timeout seconds for input; returns a list of events."""
        events = []
        if self.resized:
            self.resized = False
            self.size = self.measure()
            self.last_rows = []
            events.append(Resize())
        try:
            r, _, _ = select.select([self.fd], [], [], max(0.0, timeout))
        except (InterruptedError, OSError):
            return events
        if r:
            data = os.read(self.fd, 65536)
            if not data:
                raise EOFError
            events += self.parser.feed(data)
            if self.parser.pending():              # maybe a lone ESC: give the rest of a sequence a moment
                r, _, _ = select.select([self.fd], [], [], 0.025)
                if r:
                    events += self.parser.feed(os.read(self.fd, 65536))
                events += self.parser.flush()
        return events

    def draw(self, rows):
        """rows: list of finished strings (with SGR codes). Only changed rows are sent."""
        last = self.last_rows
        out = []
        for y, row in enumerate(rows):
            if y >= len(last) or last[y] != row:
                out.append(f'\x1b[{y + 1};1H{row}\x1b[0m')
        if out:
            self.write(''.join(out))
        self.last_rows = rows
