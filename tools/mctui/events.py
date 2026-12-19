"""Input events."""


class Key:
    """name: 'w', 'space', 'enter', 'esc', 'f3', 'up', 'ctrl+c', 'alt+x', 'shift+tab' … (lower case).
    char: the text the key types (printable keys only, any language), else ''.
    kind: 'press' | 'repeat' | 'release' (release only with the kitty keyboard protocol)."""
    __slots__ = ('name', 'char', 'kind')

    def __init__(self, name, char='', kind='press'):
        self.name, self.char, self.kind = name, char, kind

    def __repr__(self):
        return f'Key({self.name!r}{", " + self.kind if self.kind != "press" else ""})'


class Mouse:
    """kind: 'press' | 'release' | 'move' | 'drag' | 'wheel'.  button: 'left' 'middle' 'right' 'up' 'down' ('' for move).
    x, y: 0-based cell. mods: set of 'shift' 'alt' 'ctrl'."""
    __slots__ = ('kind', 'button', 'x', 'y', 'mods')

    def __init__(self, kind, button, x, y, mods=()):
        self.kind, self.button, self.x, self.y, self.mods = kind, button, x, y, frozenset(mods)

    def __repr__(self):
        return f'Mouse({self.kind}, {self.button}, {self.x}, {self.y})'


class Resize:
    __slots__ = ()
