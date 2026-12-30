"""Talks to `mcs lsp` like an editor does. In the texts, ‸ is the cursor. Run by tests/run.py."""
import json
import os
import pathlib
import subprocess


class Client:
    def __init__(self, command, env, locale='en', root=None):
        self.p = subprocess.Popen(command + ['lsp'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.n = 0
        self.capabilities = self.ask('initialize', locale=locale, capabilities={}, workspaceFolders=[{'uri': uri(root), 'name': 'x'}] if root else None)
        self.tell('initialized')

    def write(self, m):
        body = json.dumps(dict(m, jsonrpc='2.0')).encode()
        self.p.stdin.write(b'Content-Length: %d\r\n\r\n' % len(body) + body)
        self.p.stdin.flush()

    def read(self):
        length = 0
        while (line := self.p.stdout.readline().strip()):
            length = int(line.split(b':')[1])
        assert length, 'the server stopped: ' + self.p.stderr.read().decode()
        return json.loads(self.p.stdout.read(length))

    def tell(self, method, **params):
        self.write({'method': method, 'params': params})

    def ask(self, method, **params):
        self.n += 1
        self.write({'id': self.n, 'method': method, 'params': params})
        m = self.read()
        assert m['id'] == self.n and 'error' not in m, m
        return m['result']

    def open(self, path, text):
        self.tell('textDocument/didOpen', textDocument={'uri': uri(path), 'languageId': 'mcs', 'version': 1, 'text': text})

    def change(self, path, text):
        self.tell('textDocument/didChange', textDocument={'uri': uri(path), 'version': 2}, contentChanges=[{'text': text}])

    def at(self, method, path, marked, **more):
        """Sets the text to the marked one without its cursor, and asks about the place of the cursor."""
        at = marked.index('‸')
        self.change(path, marked.replace('‸', ''))
        return self.ask('textDocument/' + method, textDocument={'uri': uri(path)}, position=place(marked, at), **more)

    def names(self, path, marked):
        return {i['label']: i for i in self.at('completion', path, marked)['items']}

    def stop(self):
        self.ask('shutdown')
        self.tell('exit')
        code = self.p.wait(10)
        err = self.p.stderr.read().decode()
        assert code == 0 and not err, (code, err)


def uri(path):
    return pathlib.Path(path).as_uri()


def place(text, at):
    before = text[:at]
    return {'line': before.count('\n'), 'character': len(before) - before.rfind('\n') - 1}


def spots(text, locations):
    """The first character after each location, as (line, word)."""
    lines = text.split('\n')
    return [(l['range']['start']['line'], lines[l['range']['start']['line']][l['range']['start']['character']:l['range']['end']['character']]) for l in locations]


def run(command, env, d):
    d = os.path.join(d, 'a folder #1 한글')      # what has to be escaped in a URI
    os.makedirs(os.path.join(d, 'src'))
    main, other = os.path.join(d, 'src', 'main.mcs'), os.path.join(d, 'src', 'other.mcs')
    open(os.path.join(d, 'mcs.json'), 'w').write('{ "namespace": "t", "sources": ["src/*.mcs"], "minecraft": "1.21.4-26.4.1" }')
    shared = '/// Points of the round.\nstatic int shared = 1;\nclass board : dummy {}\nstatic void Helper(int amount, bool loud = false) { board.kills += amount; }\n'
    open(other, 'w').write(shared)
    text = 'use PlayerLib;\n\n[Tick] static void Each() {\n    shared += 2;\n    ‸\n}\n'
    open(main, 'w').write(text.replace('‸', ''))
    c = Client(command, env, root=d)
    c.open(main, text.replace('‸', ''))

    def has(marked, *want, no=()):
        got = c.names(main, marked)
        assert all(w in got for w in want) and not any(n in got for n in no), (marked, want, sorted(got)[:80])
        return got

    # ---- completion
    got = has(text, 'shared', 'Helper', 'board', 'Player', 'asm', 'Zone', 'm', no=('TickAttribute', 'Console', 'String', '__asm', 'MCS', 'PlayerLib'))
    assert got['Zone']['additionalTextEdits'][0]['newText'] == 'use ZoneLib;\n' and got['Zone']['additionalTextEdits'][0]['range']['start'] == {'line': 1, 'character': 0}, got['Zone']
    assert 'additionalTextEdits' not in got['Player'], got['Player']
    has(text.replace('‸', 'm.‸'), 'SetBlock', no=('shared', 'if'))
    has(text.replace('‸', 'm.Set‸'), 'SetBlock')
    has(text.replace('‸', 'Player.All.‸\n    shared = 3;'), 'SendMessage', no=('All',))
    has(text.replace('‸', 'foreach (var p in Entities.All<Player>()) { p.‸'), 'SendMessage', 'Health')
    has(text.replace('‸', 'board.‸'), 'kills')
    has(text.replace('‸', 'new Entity : Zom‸'), 'Zombie', no=('shared',))
    has(text.replace('‸', 'if (true) { p.SendMessage($"{sha‸'), 'shared')
    has(text.replace('[Tick]', '[‸]'), 'Tick', 'OnJoin', no=('Intrinsic', 'shared'))
    has('use Zo‸', 'ZoneLib', no=('Zone',))
    has('use PlayerLib;\r\nstatic void A(Player p) {\r\n    int x = 7 ~/ 2; p.‸\r\n}\r\n', 'SendMessage')
    for silent in ('// a comment ‸', 'string s = "text ‸";', 'asm say hi ‸'):
        assert not c.names(main, text.replace('‸', silent)), silent
    item = c.names(main, text.replace('‸', 'm.‸'))['SetBlock']
    item = c.ask('completionItem/resolve', **item)
    assert item['detail'].startswith('bool ') and 'setblock' in item['documentation']['value'], item

    # ---- hover: with MC#'s names of the types, the comment, and the library
    hover = c.at('hover', main, text.replace('shared', 'sha‸red', 1).replace('    ‸\n', ''))
    assert hover['contents']['value'] == '```mcs\nint shared\n```\nPoints of the round.', hover
    hover = c.at('hover', main, text.replace('‸', 'Milli half = 0.5f; m.Console.WriteLine(ha‸lf);'))
    assert 'Milli half' in hover['contents']['value'], hover
    assert c.at('hover', main, text.replace('use', '‸use').replace('    ‸\n', '')) is None

    # ---- parameters
    help = c.at('signatureHelp', main, text.replace('‸', 'Helper(1, ‸'))
    assert help['activeParameter'] == 1 and help['signatures'][0]['label'] == 'void Helper(int amount, bool loud = false)', help
    assert help['signatures'][0]['parameters'][1]['label'] == [24, 41], help
    help = c.at('signatureHelp', main, text.replace('‸', 'Helper(shared + (1 ‸'))
    assert help['activeParameter'] == 0, help
    assert c.at('signatureHelp', main, text.replace('‸', 'Helper(1);‸')) is None

    # ---- definition and references, in both files
    use = text.replace('    ‸\n', '')
    found = c.at('definition', main, use.replace('shared', '‸shared'))
    assert [l['uri'] for l in found] == [uri(other)] and spots(shared, found) == [(1, 'shared')], found
    found = c.at('references', main, use.replace('shared', 'shared‸'), context={'includeDeclaration': True})
    assert sorted((l['uri'] == uri(main), l['range']['start']['line']) for l in found) == [(False, 1), (True, 3)], found
    assert len(c.at('references', main, use.replace('shared', 'shared‸'), context={'includeDeclaration': False})) == 1
    found = c.at('documentHighlight', main, 'static int n;\nnew Entity : Cow c;\nstatic void F() { n++; asm say n\n n‸ = 2; }')
    assert spots('static int n;\nnew Entity : Cow c;\nstatic void F() { n++; asm say n\n n = 2; }', found) == [(0, 'n'), (2, 'n'), (3, 'n')], found

    # ---- the outline
    c.change(main, 'static int a, b;\nclass K {\n    static void F() { }\n}\nenum E { X }\nasm say hi\n')
    outline = c.ask('textDocument/documentSymbol', textDocument={'uri': uri(main)})
    assert [(s['name'], [x['name'] for x in s['children']]) for s in outline] == [('a', []), ('b', []), ('K', ['F']), ('E', [])], outline
    assert outline[2]['range'] == {'start': {'line': 1, 'character': 0}, 'end': {'line': 3, 'character': 1}}, outline[2]

    # ---- files that change outside the editor
    third = os.path.join(d, 'src', 'third.mcs')
    open(third, 'w').write('static void FromThird() { }')
    c.tell('workspace/didChangeWatchedFiles', changes=[{'uri': uri(third), 'type': 1}])
    has(text, 'FromThird', 'shared')
    os.remove(third)
    c.tell('workspace/didChangeWatchedFiles', changes=[{'uri': uri(third), 'type': 3}])
    has(text, 'shared', no=('FromThird',))
    open(os.path.join(d, 'mcs.json'), 'w').write('{ broken')
    c.tell('workspace/didChangeWatchedFiles', changes=[{'uri': uri(os.path.join(d, 'mcs.json')), 'type': 2}])
    has(text, 'Player', no=('shared',))
    assert b'mcs lsp: ' in c.p.stderr.readline()
    open(os.path.join(d, 'mcs.json'), 'w').write('{ "sources": ["src/*.mcs"] }')
    c.tell('workspace/didChangeWatchedFiles', changes=[{'uri': uri(os.path.join(d, 'mcs.json')), 'type': 2}])
    has(text, 'shared')
    alone = os.path.join(os.path.dirname(d), 'alone.mcs')       # no mcs.json, and not on the disk
    c.open(alone, '')
    assert 'shared' not in c.names(alone, 'static void F() { ‸ }')

    # ---- tests: those of the project belong to mcs.json, others to their file
    tests = os.path.join(d, 'src', 'tests.mcs')
    source = 'use TestLib;\n[Test] static void A() { }\nclass K { [Test(Ticks = 3)] static void B() { } static void Test() { } }\n'
    open(tests, 'w').write(source)
    c.open(alone, '[Test] static void Alone() { }')
    found = c.ask('mcs/tests', uris=[uri(x) for x in (main, tests, alone)])
    assert [(t['target'], [x['name'] for x in t['tests']]) for t in found] == [(os.path.join(d, 'mcs.json'), ['A', 'K.B']), (alone, ['Alone'])], found
    assert spots(source, found[0]['tests']) == [(1, 'A'), (2, 'B')], found
    os.remove(tests)

    # ---- unfinished code in any state must not stop the server
    whole = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'examples', 'libs.mcs'), encoding='utf-8').read()
    for cut in range(0, len(whole), max(1, len(whole) // 60)):
        c.names(alone, whole[:cut] + '‸')
    for odd in ('‸', '$‸', '"‸', '$"{‸', '@‸', "'‸", 'asm {‸', 'asm {\n say {\n}‸', 'asm $"{‸', 'new Entity :‸', '/*‸', '#if X\n‸', '..‸', '[‸', '\r\n‸'):
        c.names(alone, odd)
        c.at('hover', alone, odd)
        c.at('signatureHelp', alone, odd)

    # ---- the API search
    api = c.ask('mcs/api')
    entry = {(a['owner'], a['name']): a for a in api}
    assert len(api) > 700, len(api)
    assert entry['World', 'Time']['library'] == 'WorldLib' and entry['', 'Tick']['insert'] == '[Tick]', entry['', 'Tick']
    by = lambda command: {a['owner'] + '.' + a['name'] for a in api if command in a['commands'].split()}
    assert 'm.SetBlock' in by('setblock') and 'World.SetWeather' in by('weather') and 'NArray.Clear' not in by('weather'), by('weather')
    ko = [a for a in api if any('가' <= ch <= '힣' for ch in a['ko'])]
    assert len(ko) > 250, len(ko)
    c.stop()

    # ---- Korean
    c = Client(command, env, locale='ko')
    c.open(alone, '')
    hover = c.at('hover', alone, 'use InventoryLib;\nstatic void F(Player p, VirtualInventory b) { b.Open‸(p); }')
    assert '펼' in hover['contents']['value'] or '격자' in hover['contents']['value'], hover
    c.stop()
