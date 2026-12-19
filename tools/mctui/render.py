"""Frame buffer for text-mode drawing (wide characters take two cells)."""
import unicodedata

RESET = '\x1b[0m'
_wide = {}


def cell_width(ch):
    w = _wide.get(ch)
    if w is None:
        w = _wide[ch] = 2 if unicodedata.east_asian_width(ch) in 'WF' else (0 if unicodedata.combining(ch) else 1)
    return w


def sgr(fg=None, bg=None, bold=False, reverse=False, dim=False):
    s = ''
    if bold: s += ';1'
    if dim: s += ';2'
    if reverse: s += ';7'
    if fg is not None: s += f';38;5;{fg}'
    if bg is not None: s += f';48;5;{bg}'
    return f'\x1b[0{s}m'


def rgb256(r, g, b):
    if abs(r - g) < 8 and abs(g - b) < 8:                   # greys use the 24-step ramp
        v = (r + g + b) // 3
        return 16 if v < 4 else 231 if v > 246 else 232 + (v - 4) * 24 // 243
    return 16 + 36 * round(r / 255 * 5) + 6 * round(g / 255 * 5) + round(b / 255 * 5)


class Frame:
    def __init__(self, w, h, color=True):
        self.w, self.h, self.color = w, h, color
        self.ch = [[' '] * w for _ in range(h)]
        self.st = [[''] * w for _ in range(h)]

    def put(self, x, y, text, style=''):
        """Writes text at (x, y), clipped. Style is an SGR string (see sgr())."""
        if not 0 <= y < self.h:
            return
        row, srow = self.ch[y], self.st[y]
        if not self.color:
            style = ''
        for c in text:
            w = cell_width(c)
            if w == 0:
                continue
            if x >= self.w:
                break
            if x >= 0:
                if w == 2 and x + 1 >= self.w:
                    c, w = ' ', 1
                row[x], srow[x] = c, style
                if w == 2:
                    row[x + 1], srow[x + 1] = '', style
            x += w

    def fill(self, x, y, w, h, style='', c=' '):
        for yy in range(max(0, y), min(self.h, y + h)):
            self.put(x, yy, c * w, style)

    def rows(self):
        out = []
        for crow, srow in zip(self.ch, self.st):
            parts, last = [], ''
            for c, s in zip(crow, srow):
                if s != last:
                    parts.append(s or RESET)
                    last = s
                parts.append(c)
            out.append(''.join(parts) + RESET)
        return out

    def text(self):
        return '\n'.join(''.join(r).rstrip() for r in self.ch)
