#!/usr/bin/env python3
"""MC# test runner.

  tests/run.py              run everything
  tests/run.py arrays wait  run the cases whose name contains "arrays" or "wait"
  tests/run.py -u           rewrite the expected .out files from the current results (review the diff!)
  tests/run.py --real       also run the cases and examples on real Minecraft servers (tools/mcreal.py):
                            one server per pack format (or --versions=1.20.1,1.21.11), --servers=N at a time.
                            Fails on any ERROR/WARN the server logs for a pack, and on scores that differ
                            from the simulator (cases without scripted players only).

Kinds of tests
  tests/cases/<name>.mcs    compiled for the whole default version range, then simulated (tools/mcsim.py) on
                            every version layer the build produced. The output must match <name>.out.
                            If layers differ, .out holds one "=== format N ===" section per layer.
  tests/errors/<name>.mcs   must fail to compile; every `// @error <text>` line must appear in the errors.
  examples/*.mcs            must compile.
  docs/(ko/)tutorial/examples/<name>.mcs   tutorial programs: like tests/cases (the tutorial shows <name>.out).
  tests/lsp.py              the language server (`mcs lsp`), asked like an editor does; tests/asm_convert.py: its asm converter.
  docs/api.md               must equal `mcs --api-docs` (-u regenerates it).

Directives (comment lines anywhere in a case):
  // @mc 1.20.2-26.4.1        version range to build (default: the compiler's default range)
  // @ticks 100             ticks to simulate (default: until nothing is scheduled; 20 with #tick functions)
  // @do 5 die Steve        scripted player action at a tick (see tools/mcsim.py); repeatable
  // @warning <text>        the build must print a warning containing <text>; repeatable
  // @runtime               simulate a server with the MC# runtime mod (mcs.jar) installed
  // @args --runtime required   extra compiler options
  // @real load             on real servers, only check that the pack loads (for world state the simulator lacks)
"""
import concurrent.futures
import difflib
import json
import os
import re
import shlex
import struct
import subprocess
import sys
import tempfile
import traceback
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import mcsim  # noqa: E402
import mcreal  # noqa: E402
import asm_convert  # noqa: E402
import lsp  # noqa: E402
import gen_grammar  # noqa: E402

DLL = os.path.join(ROOT, 'src', 'Mcs.Compiler', 'bin', 'Release', 'net8.0', 'mcs.dll')
ENV = dict(os.environ, PATH=os.path.expanduser('~/.dotnet') + os.pathsep + os.environ.get('PATH', ''), DOTNET_CLI_TELEMETRY_OPTOUT='1')
GREEN, RED, DIM, RESET = ('\033[32m', '\033[31m', '\033[2m', '\033[0m') if sys.stdout.isatty() else ('', '', '', '')


def build_compiler():
    r = subprocess.run(['dotnet', 'build', os.path.join(ROOT, 'src', 'Mcs.Compiler'), '-c', 'Release', '-v', 'q', '-nologo'],
                       env=ENV, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout + r.stderr)
        sys.exit('compiler build failed')


def namespace_of(src):
    return re.sub(r'[^a-z0-9_]', '_', os.path.splitext(os.path.basename(src))[0].lower())


def compile_mcs(src, out_dir, mc=None, extra='', ns=None):
    ns = ns or namespace_of(src)
    args = ['dotnet', DLL, src, '-o', out_dir, '-n', ns] + (['--mc', mc] if mc else []) + extra.split()
    r = subprocess.run(args, env=ENV, capture_output=True, text=True, cwd=ROOT)
    return r.returncode == 0, (r.stdout + r.stderr).replace(ROOT + os.sep, '')


def directives(path):
    text = open(path, encoding='utf-8').read()
    return dict(re.findall(r'^\s*//\s*@(\w+)\s+(.*?)\s*$', text, re.M)), text


def actions(text):
    return mcsim.parse_actions(re.findall(r'^\s*//\s*@do\s+(.*?)\s*$', text, re.M))


def run_case(path, tmp):
    d, text = directives(path)
    out_dir = os.path.join(tmp, os.path.relpath(path, ROOT).replace(os.sep, '-'))
    ok, log = compile_mcs(path, out_dir, d.get('mc'), d.get('args', ''))
    if not ok:
        return 'compile error:\n' + log
    missing = [w for w in re.findall(r'^\s*//\s*@warning\s+(.*?)\s*$', text, re.M) if w not in log]
    if missing:
        return 'missing warnings:\n  ' + '\n  '.join(missing) + '\ncompiler output:\n' + log
    ticks = int(d['ticks']) if 'ticks' in d else None
    per_format = {}
    for fmt in mcsim.Pack(out_dir).formats:
        try:
            per_format[fmt] = mcsim.simulate(out_dir, fmt, ticks, actions(text), 'runtime' in d or re.search(r'^\s*//\s*@runtime\s*$', text, re.M) is not None)
        except Exception as e:  # a simulator crash is a test failure, not a runner crash
            per_format[fmt] = [f'!! simulator crashed: {type(e).__name__}: {e}']
    outputs = list(per_format.values())
    if all(o == outputs[0] for o in outputs):
        return '\n'.join(outputs[0]) + '\n'
    return ''.join(f'=== format {f} ===\n' + '\n'.join(o) + '\n' for f, o in per_format.items())


def run_error(path, tmp):
    d_text = directives(path)[1]
    wanted = re.findall(r'^\s*//\s*@error\s+(.*?)\s*$', d_text, re.M)
    ok, log = compile_mcs(path, os.path.join(tmp, os.path.relpath(path, ROOT).replace(os.sep, '-')), directives(path)[0].get('mc'), directives(path)[0].get('args', ''))
    if ok:
        return 'expected a compile error, but the build succeeded'
    missing = [w for w in wanted if w not in log]
    if not wanted:
        return 'no // @error lines in the test'
    return None if not missing else 'missing errors:\n  ' + '\n  '.join(missing) + '\ncompiler output:\n' + log


# Wrong command lines and project files: one short line, exit code 1, never a .NET or Python stack trace.
CLI_FILES = {
    'hello.mcs': 'public static void Main() { m.Console.WriteLine("hi"); }',
    'deep.mcs': 'public static void Main() { int a = ' + '(' * 5000 + '1' + ')' * 5000 + '; }',
    'plain': 'x',
    'syntax.json': '{ "namespace": "x", ',
    'type.json': '{ "namespace": 5 }',
    'null.json': 'null',
    'nulls.json': '{ "namespace": null, "sources": null, "resources": "nope" }',
    'source.json': '{ "sources": ["helo.mcs"] }',
    'typo.json': '{ "namespce": "x", "sources": ["hello.mcs"], "resources": "nope" }',
}
CLI_ERRORS = [
    ('helo.mcs', 'File not found: helo.mcs. Did you mean hello.mcs?'),
    ('hello', 'Did you mean hello.mcs?'),
    ('biuld', "Did you mean 'mcs build'?"),
    ('folder.mcs', 'is a folder'),
    ('deep.mcs', 'nested too deeply'),
    ('nope/x.mcs', 'there is no folder nope'),
    ('hello.mcs -o plain', 'is a file, not a folder'),
    ('hello.mcs -r nope', 'Resources folder not found'),
    ('build syntax.json', 'syntax.json(1,'),
    ('build type.json', '"namespace" must be a text in quotes'),
    ('build null.json', 'a project file is an object'),
    ('build nulls.json', 'Resources folder not found'),
    ('build source.json', 'Did you mean hello.mcs?'),
    ('build typo.json', 'Did you mean "namespace"?'),
    ('build hello.mcs', 'takes a project file'),
    ('run hello.mcs --ticks x', 'needs a whole number'),
    ('run hello.mcs --do x', 'write a tick and an action'),
]


def run_lsp(tmp):
    d = os.path.join(tmp, 'lsp')
    os.makedirs(d)
    try:
        lsp.run(['dotnet', DLL], ENV, d)
        asm_convert.run(['dotnet', DLL], ENV, d)
    except Exception:
        return traceback.format_exc()


def run_cli(tmp):
    d = os.path.join(tmp, 'cli')
    os.makedirs(os.path.join(d, 'folder.mcs'))
    for name, text in CLI_FILES.items():
        open(os.path.join(d, name), 'w', encoding='utf-8').write(text)
    bad = []
    for args, want in CLI_ERRORS:
        if args == 'build nulls.json':       # its sources default to every .mcs file: leave only the good one
            os.remove(os.path.join(d, 'deep.mcs'))
            os.rmdir(os.path.join(d, 'folder.mcs'))
        r = subprocess.run(['dotnet', DLL] + args.split(), env=ENV, capture_output=True, text=True, cwd=d)
        log = r.stdout + r.stderr
        if r.returncode != 1 or want not in log or re.search(r'Unhandled|Traceback|^\s+at ', log, re.M):
            bad.append(f'mcs {args}: exit {r.returncode}, expected 1 and "{want}"\n' + log[:600])
    # several files: their top-level asm and mounts may stand at the same place in each
    two = os.path.join(d, 'two')
    os.makedirs(two)
    for name in 'ab':
        open(os.path.join(two, name + '.mcs'), 'w', encoding='utf-8').write(
            f'asm scoreboard objectives add {name} dummy;\nasm say {name};\nstatic int {name}v;\nm.Mount({name}v, "{name}.x");\n')
    open(os.path.join(two, 'mcs.json'), 'w', encoding='utf-8').write('{ "namespace": "two", "sources": ["a.mcs", "b.mcs"] }')
    r = subprocess.run(['dotnet', DLL, 'build', 'mcs.json', '--check'], env=ENV, capture_output=True, text=True, cwd=two)
    if r.returncode != 0:
        bad.append('two files with top-level asm at the same position:\n' + (r.stdout + r.stderr)[:600])
    # unused local variables leave no command, unless with -O0
    open(os.path.join(d, 'unused.mcs'), 'w', encoding='utf-8').write(
        'public static void Main() { int a = 1; a += 2; int b = a; bool c = b > 1; NString s = "x"; int[] d = new int[2]; volatile int v = 5; m.Console.WriteLine("done"); }\n')
    for args, want in (('', 2), ('-O0', 9)):
        r = subprocess.run(['dotnet', DLL, 'unused.mcs', '-o', 'unused' + args, '--mc', '26.4.1'] + args.split(), env=ENV, capture_output=True, text=True, cwd=d)
        path = os.path.join(d, 'unused' + args, 'data', 'unused', 'function', 'main.mcfunction')
        text = open(path, encoding='utf-8').read() if os.path.exists(path) else r.stdout + r.stderr
        if len(text.splitlines()) != want if not args else len(text.splitlines()) < want:
            bad.append(f'unused local variables {args}: expected {want} commands\n{text}')
    # arithmetic: the same results as without the optimizer, in the expected number of commands
    source = os.path.join(ROOT, 'tests', 'cases', 'arithmetic.mcs')
    for mc in ('1.20.1', '26.4.1'):
        said = []
        for args in ([], ['-O0']):
            r = subprocess.run(['dotnet', DLL, 'run', source, '-o', 'arithmetic' + ''.join(args), '--mc', mc] + args, env=ENV, capture_output=True, text=True, cwd=d)
            said.append([l for l in r.stdout.splitlines() if l.startswith('[t')] or [r.stdout + r.stderr])
        if said[0] != said[1] or len(said[0]) != 35:
            bad.append(f'arithmetic ({mc}): optimized and -O0 differ\n' + '\n'.join(f'{x}  |  {y}' for x, y in zip(*said) if x != y))
        folder = os.path.join(d, 'arithmetic', 'data', 'arithmetic')
        folder = os.path.join(folder, 'function' if os.path.isdir(os.path.join(folder, 'function')) else 'functions')
        for name, want in (('factor', 3), ('shared', 5), ('two', 5), ('constants', 2), ('cancel', 1), ('horner', 6)):
            path = os.path.join(folder, name + '.mcfunction')
            text = open(path, encoding='utf-8').read() if os.path.exists(path) else ''
            if len(text.splitlines()) != want:
                bad.append(f'arithmetic ({mc}): {name} should take {want} commands\n{text}')
        text = open(os.path.join(folder, 'lengths.mcfunction'), encoding='utf-8').read() if os.path.exists(os.path.join(folder, 'lengths.mcfunction')) else ''
        if text.count('__math/mmul') != 2:
            bad.append(f'arithmetic ({mc}): lengths should multiply twice\n{text}')
    # mcs run reads the script in the source; options on the command line replace it
    open(os.path.join(d, 'script.mcs'), 'w', encoding='utf-8').write(
        '// @do 1 join Steve\n//@do 2 leave Steve\n// @ticks 3\n[Tick] static void T() { m.Console.WriteLine("tick"); }\n')
    for args, want in (('', ['* join Steve', '* leave Steve', '[t3] tick']), ('--do "0 join Alex" --ticks 1', ['* join Alex', '[t1] tick'])):
        r = subprocess.run(['dotnet', DLL, 'run', 'script.mcs'] + shlex.split(args), env=ENV, capture_output=True, text=True, encoding='utf-8', cwd=d)
        last = want[-1][:4].replace(want[-1][2], str(int(want[-1][2]) + 1))
        if r.returncode != 0 or any(w not in r.stdout for w in want) or last in r.stdout or args and 'Steve' in r.stdout:
            bad.append(f'mcs run script.mcs {args}: the script of the source was not used as expected\n' + (r.stdout + r.stderr)[:600])
    bad += unit_tests(os.path.join(d, 'unit'))
    bad += no_client_jar(os.path.join(d, 'nojar'))
    bad += animated_font(os.path.join(d, 'font'))
    return '\n'.join(bad) or None


def unit_tests(d):
    """mcs test: what passes, what fails and how it is told; other builds leave the tests out."""
    files = {
        'game.mcs': '''use PlayerLib;
use TestLib;
static int deaths;
[OnDeath] static void Died() { deaths++; Assert.True(deaths > 0); }
static int Cap(int v) => v > 20 ? 20 : v;
public static void Main() { m.Console.WriteLine("main"); }
''',
        'tests/a.mcs': '''use TestLib;
use TimeLib;
[Test] static void Capped() { Assert.Equal(20, Cap(35)); Assert.NotEqual(35, Cap(35), "not capped"); }
[Test] static void Deaths() { Sim.Do("join Steve"); Wait(2); Sim.Do("die Steve"); Wait(2); Assert.Equal(1, deaths); }
[Test] static void NewWorld() { Assert.Equal(0, deaths); }
[Test(Ticks = 30)] static void Later() { Timer.After(20, () => { Assert.Equal(0, deaths); }); }
''',
        'other/bad.mcs': '''use TestLib;
[Test] static void Fine() { Assert.True(true); }
[Test] static void Wrong() {
    Milli a = 1.5f; NString s = "x"; s += "y";
    m.Console.WriteLine("hello");
    Assert.Equal(2f, a); Assert.Equal("xz", s, "text");
    Assert.False(a > 1);
    Wait(3);
    Assert.NotEqual(1, 1);
}
[Test] static void Empty() { }
[Test] static void Forever() { Assert.True(true); while (true) Wait(100); }
''',
        'other/none.mcs': 'public static void Main() { }\n',
        'mcs.json': '{ "namespace": "game", "sources": ["*.mcs", "tests"], "tests": ["tests/*.mcs"], "minecraft": "1.20.2-26.4.1" }',
    }
    for name, text in files.items():
        os.makedirs(os.path.dirname(os.path.join(d, name)), exist_ok=True)
        open(os.path.join(d, name), 'w', encoding='utf-8').write(text)
    bad = []

    def mcs(args, code, *want):
        r = subprocess.run(['dotnet', DLL] + args.split(), env=ENV, capture_output=True, text=True, encoding='utf-8', cwd=d)
        log = r.stdout + r.stderr
        missing = [w for w in want if w not in log]
        if r.returncode != code or missing or 'Unhandled' in log or 'Traceback' in log:
            bad.append(f'mcs {args}: exit {r.returncode}, expected {code} and {missing}\n{log[:1500]}')
    mcs('test', 0, 'ok   Capped', 'ok   Deaths', 'ok   NewWorld', 'ok   Later', '4 passed, 0 failed (each on ')
    mcs('test --filter capp', 0, '1 passed, 0 failed')
    mcs('test --filter nope', 1, 'no test has "nope" in its name')
    mcs('test other/none.mcs', 1, 'there are no [Test] methods')
    mcs('test other/bad.mcs', 1, 'ok   Fine', 'bad.mcs(6): Assert.Equal(2f, a) — expected 2, got 1.5', 'Assert.Equal("xz", s, "text") — expected xz, got xy',
        'bad.mcs(7): Assert.False(a > 1)', 'Assert.NotEqual(1, 1) — both are 1 [tick 3]', '[t0] hello', 'no Assert ran', 'still waiting after', '1 passed, 3 failed')
    r = subprocess.run(['dotnet', DLL, 'test', 'other/bad.mcs', '--json', '--only', 'Wrong,Fine'], env=ENV, capture_output=True, text=True, encoding='utf-8', cwd=d)
    try:
        fine, wrong = map(json.loads, r.stdout.splitlines())
        first = wrong['runs'][0]['problems'][0]
        if r.returncode != 1 or not fine['ok'] or wrong['ok'] or (first['line'], first['want'], first['got']) != (6, '2', '1.5') or 'hello' not in str(wrong['runs'][0]['output']):
            raise ValueError
    except (ValueError, KeyError, IndexError):
        bad.append(f'mcs test --json: exit {r.returncode}\n{r.stdout[:1500]}{r.stderr[:500]}')
    mcs('test --only capped', 1, 'no test is called capped')
    mcs('build --check', 0)
    mcs('build -o out', 0)
    built = [os.path.join(folder, n) for folder, _, names in os.walk(os.path.join(d, 'out')) for n in names]
    if not built or any(re.search('capped|new_world|tests[.]json', p) or '__test' in open(p, encoding='utf-8').read() for p in built):
        bad.append('mcs build: the tests should not be in the datapack')
    return bad


def no_client_jar(d):
    """Post effects without a Minecraft client jar: vanilla shaders are unknown, the project's own are still checked."""
    def pass_(vert, frag, inputs, uniforms=None):
        return {'vertex_shader': vert, 'fragment_shader': frag, 'output': 'minecraft:main', 'uniforms': uniforms or {},
                'inputs': [{'sampler_name': i, 'target': 'minecraft:main'} for i in inputs]}
    quad, blit = 'minecraft:core/screenquad', 'minecraft:post/blit'
    amount = {'Amount': [{'name': 'X', 'type': 'float', 'value': 1.0}]}
    wrong = {'Amount': [{'name': 'Y', 'type': 'float', 'value': 1.0}]}
    color = {'BlitConfig': [{'name': 'ColorModulate', 'type': 'vec4', 'value': [1, 1, 1, 1]}]}
    effects = {
        # nothing wrong, or not known: a block or an input may belong to the vanilla shader
        'ok_vanilla': pass_(quad, blit, ['In'], color), 'ok_frag': pass_(quad, 't:own', ['In'], amount), 'ok_vert': pass_('t:own', blit, ['In'], {**amount, **color}),
        # the project's own shader is the fragment or the vertex shader
        'frag_values': pass_(quad, 't:own', ['In']), 'frag_members': pass_(quad, 't:own', ['In'], wrong), 'frag_input': pass_(quad, 't:own', [], amount),
        'vert_values': pass_('t:own', blit, ['In']), 'vert_members': pass_('t:own', blit, ['In'], wrong),
    }
    head = '#version 330\nlayout(std140) uniform Amount { float X; };\n'
    files = {f'post_effect/{k}.json': json.dumps({'passes': [v]}) for k, v in effects.items()}
    files['shaders/own.fsh'] = head + 'uniform sampler2D InSampler;\nout vec4 c;\nvoid main() { c = texture(InSampler, vec2(X)); }\n'
    files['shaders/own.vsh'] = head + 'void main() { gl_Position = vec4(X); }\n'
    for name, text in files.items():
        path = os.path.join(d, 'rp', 'assets', 't', name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'w', encoding='utf-8').write(text)
    open(os.path.join(d, 't.mcs'), 'w', encoding='utf-8').write('public static void Main() { }\n')
    home = os.path.join(d, 'home')
    os.makedirs(home)
    env = {k: v for k, v in ENV.items() if k not in ('MCS_CLIENT_JAR', 'XDG_CONFIG_HOME')}
    env.update(HOME=home, USERPROFILE=home, APPDATA=home)
    r = subprocess.run(['dotnet', DLL, 't.mcs', '--mc', '26.3', '--resourcepack', 'rp', '--runtime', 'off', '--check'], env=env, capture_output=True, text=True, cwd=d)
    log = r.stdout + r.stderr
    want = {'frag_values': 'gets no values', 'vert_values': 'gets no values', 'frag_members': 'does not match the shader', 'vert_members': 'does not match the shader',
            'frag_input': "has no input 'In'"}
    errors = dict(re.findall(r'error MCS: post effect t:(\w+): (.*)', log))
    bad = [f'without a client jar, post effect {k}: expected "{v}"' for k, v in want.items() if v not in errors.get(k, '')]
    bad += [f'without a client jar, post effect {k}: {v}' for k, v in errors.items() if k not in want]
    if 'No Minecraft 26.3 client jar was found' not in log:
        bad.append('without a client jar: no warning about it')
    return [bad[0] + '\n' + '\n'.join(bad[1:]) + '\n' + log[:1500]] if bad else []


def read_png(path):
    """(width, height, rows of RGBA tuples) of an 8-bit RGBA PNG without filters, as the compiler writes them."""
    data, at, body = open(path, 'rb').read(), 8, b''
    while at < len(data):
        size, kind = struct.unpack('>I4s', data[at:at + 8])
        chunk = data[at + 8:at + 8 + size]
        if struct.unpack('>I', data[at + 8 + size:at + 12 + size])[0] != zlib.crc32(kind + chunk):
            raise ValueError('bad CRC')
        if kind == b'IHDR':
            w, h = struct.unpack('>II', chunk[:8])
        elif kind == b'IDAT':
            body += chunk
        at += 12 + size
    raw = zlib.decompress(body)
    rows = [raw[y * (w * 4 + 1) + 1:(y + 1) * (w * 4 + 1)] for y in range(h)]
    return w, h, [[tuple(r[x * 4:x * 4 + 4]) for x in range(w)] for r in rows]


def animated_font(d):
    """The resource pack of tests/cases/animated_font.mcs: the frames in the sheets, the fonts, the shader of each version."""
    os.makedirs(d)
    case, bad = os.path.join(ROOT, 'tests', 'cases', 'animated_font.mcs'), []

    def build(name, mc, *args):
        r = subprocess.run(['dotnet', DLL, case, '-o', name, '-n', 'f', '--mc', mc, *args], env=ENV, capture_output=True, text=True, cwd=d)
        if r.returncode != 0:
            bad.append(f'animated font {mc}: build failed')
        return os.path.join(d, name + '_rp'), r.stdout + r.stderr

    def text(*path):
        path = os.path.join(*path)
        return open(path, encoding='utf-8').read() if os.path.exists(path) else ''
    rp, log = build('both', '26.3-26.4.1')
    if bad:
        return [bad[0] + '\n' + log[:1500]]
    core = 'assets/minecraft/shaders/core/text.'
    for ext in ('vsh', 'fsh'):
        old, new = text(rp, core + ext), text(rp, 'mcs_26_4', core + ext)
        if 'defined(IS_GUI)' not in old or 'AFFECTED_BY_FOG_AND_LIGHT' in old or 'AFFECTED_BY_FOG_AND_LIGHT' not in new or 'JNNGL' not in new:
            bad.append(f'animated font: text.{ext} is not the shader of its version')
    if '"mcs_26_4"' not in text(rp, 'pack.mcmeta'):
        bad.append('animated font: pack.mcmeta has no overlay for 26.4')
    if any(name not in text(rp, 'LICENSE-animated-font.txt') for name in ('JNNGL', 'mapdeveloper', 'MIT License')):
        bad.append('animated font: the resource pack lacks the licence of the shader')
    only, _ = build('new', '26.4.1')
    if 'AFFECTED_BY_FOG_AND_LIGHT' not in text(only, core + 'vsh') or os.path.exists(os.path.join(only, 'mcs_26_4')):
        bad.append('animated font 26.4.1: expected its shader in the base of the pack')
    # every sheet: 4 even frames (the GIF's second frame takes twice as long): red, yellow, yellow, green; nothing in the upper half
    fonts = {f: json.loads(text(rp, 'assets/f/font/anim', f)) for f in sorted(os.listdir(os.path.join(rp, 'assets/f/font/anim')))}
    if len(fonts) != 6:
        bad.append(f'animated font: expected 6 fonts (chat, line, two item lores, boss bar, display), got {", ".join(fonts)}')
    for name, font in fonts.items():
        for g in font['providers'][1:]:
            w, h, px = read_png(os.path.join(rp, 'assets/f/textures', g['file'].split(':')[1]))
            side, frames = px[0][2][:2]
            if px[0][0] != (149, 213, 75, 1) or px[0][1][:2] != (w, h) or frames != 4 or px[0][-1] != (w - 1, 0, 75, 1) or px[-1][0] != (0, h - 1, 75, 1) or g['ascent'] > g['height']:
                bad.append(f'animated font {name}: wrong metadata {px[0][:4]}')
                continue
            seen = []
            for f in range(frames):
                x, y = f % ((w - 2) // side) * side + 1, f // ((w - 2) // side) * side + 1
                seen.append({px[y + j][x + i][:3] for j in range(side) for i in range(side) if px[y + j][x + i][3]})
            want = [{(229, 57, 53)}, {(255, 179, 0)}, {(255, 179, 0)}, {(67, 160, 71)}]
            if any(s and s != c for s, c in zip(seen, want)) or not any(seen):   # a tile of a large picture can miss the ball
                bad.append(f'animated font {name}: wrong frames {seen}')
    large = next((f for f in fonts.values() if f['providers'][1]['height'] == 100), None)
    if large is None or len(large['providers']) != 3 or large['providers'][0]['advances'].get(chr(0xE101)) != 101:
        bad.append('animated font: the 200 pixel picture should have 2 tiles with a picture and an empty upper row')
    # every character of a picture is in its font, wherever the text is used (dialogs replace some characters)
    shown = 0
    for folder, _, names in os.walk(os.path.join(d, 'both')):
        for name in (n for n in names if n.endswith('.mcfunction')):
            for string, font in re.findall(r'"text":("(?:[^"\\\\]|\\\\.)*"),"font":"f:anim/(\w+)"', text(folder, name)):
                known = {c for g in fonts[font + '.json']['providers'] for c in g.get('advances', g.get('chars', [''])[0])}
                extra, shown = set(json.loads(string)) - known - {'\n'}, shown + 1
                if extra:
                    bad.append(f'animated font: {name} shows {ascii(extra)}, which {font} does not have')
    if shown < 8:
        bad.append(f'animated font: only {shown} pictures found in the functions')
    # a text shader of the project is kept
    os.makedirs(os.path.join(d, 'own', os.path.dirname(core)))
    open(os.path.join(d, 'own', core + 'vsh'), 'w').write('// mine\n')
    own, log = build('mine', '26.4.1', '--resourcepack', 'own')
    if text(own, core + 'vsh') != '// mine\n' or 'yours is kept' not in log:
        bad.append("animated font: the project's own text shader should be kept, with a warning\n" + log[:600])
    return bad


def fake_player(holder):
    """Scores compared with the real server: fake players ($x, #x) only — not entities or player names."""
    return holder[:1] in '$#' and not re.fullmatch(r'#e\d+', holder)


def real_scores(sim):
    return {k: v for k, v in sim.scores.items() if fake_player(k[0])}


def run_real_version(version, fmt, packs, log):
    """packs: [(name, out_dir, case text or None)] → list of failure messages."""
    import shutil
    failures = []
    work = tempfile.mkdtemp(prefix=f'mcs-real-{version}-')
    try:
        server = mcreal.Server(version, work)
    except Exception as e:
        shutil.rmtree(work, ignore_errors=True)
        return [f'{version}: server did not start: {e}']
    try:
        order = [v for v, _ in mcreal.versions_from_compiler()]
        for name, out_dir, text, mc in packs:
            if mc:                                   # the case's own version range (// @mc)
                lo, _, hi = mc.partition('-')
                if not order.index(lo.strip()) <= order.index(version) <= order.index((hi or lo).strip()):
                    continue
            sim = None
            ticks = 20
            if text is not None:
                d = dict(re.findall(r'^\s*//\s*@(\w+)\s+(.*?)\s*$', text, re.M))
                try:
                    _, sim = mcsim.simulate_state(out_dir, fmt, int(d['ticks']) if 'ticks' in d else None, actions(text))
                    ticks = sim.tick if sim.pack.tag('minecraft:tick') else sim.tick + 20   # idle packs: slack is harmless (chunk loading)
                except Exception as e:
                    failures.append(f'{version} {name}: simulator crashed: {e}')
                    continue
            try:
                found, scores = mcreal.run_pack(server, out_dir, ticks)
            except Exception as e:
                failures.append(f'{version} {name}: {e}')
                break
            msgs = list(found)
            comparable = (sim is not None and not actions(text) and (text is None or not re.search(r'^\s*//\s*@real\s+load\b', text, re.M))
                          and (mcreal.has_tick_command(version) or not sim.pack.tag('minecraft:tick')))
            if comparable:
                want = real_scores(sim)
                objectives = {o for _, o in want} | set(sim.objectives)
                got = {k: v for k, v in scores.items() if k[1] in objectives and fake_player(k[0])}
                for k in [k for k in set(want) | set(got) if k[0] == '$__wait.now' or k[0].startswith('#cap.')]:   # the world's game time
                    want.pop(k, None)
                    got.pop(k, None)
                for k in sorted(set(want) | set(got)):
                    if want.get(k) != got.get(k):
                        msgs.append(f'score {k[0]} {k[1]}: simulator {want.get(k, "unset")}, Minecraft {got.get(k, "unset")}')
            status = 'ok' if not msgs else f'{RED}FAIL{RESET}'
            log(f'{status} {version:8} {name}' + ('' if comparable or sim is None else f' {DIM}(load check only){RESET}'))
            if msgs:
                shown = msgs if len(msgs) <= 15 else msgs[:15] + [f'… and {len(msgs) - 15} more']
                failures.append(f'{version} {name}:\n      ' + '\n      '.join(m.replace('\n', '\n      ') for m in shown))
    finally:
        server.stop()
        shutil.rmtree(work, ignore_errors=True)
    return failures


def run_real(cases, examples, tmp, versions, servers):
    fmt_of = dict(mcreal.versions_from_compiler())
    packs = []
    used = set()          # packs run one after another in one world: each needs its own namespace, or scores carry over
    for p in cases + examples:
        ns = namespace_of(p)
        while ns in used:
            ns += '_2'
        used.add(ns)
        is_case = p in cases
        name = os.path.relpath(p, ROOT)
        out_dir = os.path.join(tmp, 'real', name.replace(os.sep, '-'))
        d = directives(p)
        ok, log = compile_mcs(p, out_dir, d[0].get('mc') if is_case else None, d[0].get('args', '') if is_case else '', ns)
        if ok:
            packs.append((name, out_dir, d[1] if is_case else None, d[0].get('mc') if is_case else None))
    print(f'\n{DIM}real servers: {", ".join(versions)} ({len(packs)} packs each){RESET}')
    for v in versions:                       # download first, one at a time
        mcreal.server_jar(v, log=lambda m: print(f'{DIM}{m}{RESET}'))
    lock = __import__('threading').Lock()

    def log(m):
        with lock:
            print(m, flush=True)
    failures = []
    with concurrent.futures.ThreadPoolExecutor(servers) as pool:
        for f in [pool.submit(run_real_version, v, fmt_of[v], packs, log) for v in versions]:
            failures += f.result()
    if failures:
        print(f'\n{RED}real-server problems:{RESET}\n  ' + '\n  '.join(failures))
    print(f'\nreal servers: {len(versions)} version(s), ' + (f'{RED}{len(failures)} problem(s){RESET}' if failures else f'{GREEN}all ok{RESET}'))
    return not failures


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    update = '-u' in sys.argv or '--update' in sys.argv
    pick = (lambda name: any(a in name for a in args)) if args else (lambda name: True)

    def listdir(d, ext='.mcs'):
        full = os.path.join(ROOT, d)
        return sorted(os.path.join(full, f) for f in os.listdir(full) if f.endswith(ext) and pick(f)) if os.path.isdir(full) else []

    cases, errors, examples = listdir('tests/cases') + listdir('docs/ko/tutorial/examples') + listdir('docs/tutorial/examples') + listdir('docs/ko/cookbook/examples') + listdir('docs/cookbook/examples'), listdir('tests/errors'), listdir('examples')
    print(f'{DIM}building compiler…{RESET}')
    build_compiler()

    failed = []
    if not args or pick('api.md'):   # docs/api.md is generated from the compiler's declarations
        api = subprocess.run(['dotnet', DLL, '--api-docs'], env=ENV, capture_output=True, text=True).stdout
        api_path = os.path.join(ROOT, 'docs', 'api.md')
        current = open(api_path, encoding='utf-8').read() if os.path.exists(api_path) else None
        if api != current and update:
            open(api_path, 'w', encoding='utf-8').write(api)
            print(f'{GREEN}updated{RESET} docs/api.md')
        elif api != current:
            failed.append('docs/api.md')
            print(f'{RED}FAIL{RESET} docs/api.md is out of date: run tests/run.py -u (or mcs --api-docs > docs/api.md)')
        else:
            print(f'{GREEN}ok{RESET}   docs/api.md')
        if update:
            text = gen_grammar.generate()   # before opening: generating reads the file
            open(gen_grammar.GRAMMAR, 'w', encoding='utf-8').write(text)
        if gen_grammar.up_to_date():
            print(f'{GREEN}ok{RESET}   VS Code grammar')
        else:
            failed.append('VS Code grammar')
            print(f'{RED}FAIL{RESET} the VS Code grammar is out of date: run tools/gen_grammar.py')
    with tempfile.TemporaryDirectory(prefix='mcs-test-') as tmp, concurrent.futures.ThreadPoolExecutor(os.cpu_count() or 4) as pool:
        jobs = [(p, 'case', pool.submit(run_case, p, tmp)) for p in cases]
        jobs += [(p, 'error', pool.submit(run_error, p, tmp)) for p in errors]
        if not args or pick('cli'):
            jobs.append((os.path.join(ROOT, 'tests', 'command line errors'), 'cli', pool.submit(run_cli, tmp)))
        if not args or pick('lsp'):
            jobs.append((os.path.join(ROOT, 'tests', 'language server'), 'lsp', pool.submit(run_lsp, tmp)))
        jobs += [(p, 'example', pool.submit(lambda p=p: None if compile_mcs(p, os.path.join(tmp, 'ex_' + os.path.basename(p)))[0] else 'does not compile', p)) for p in examples]
        for path, kind, fut in jobs:
            rel = os.path.relpath(path, ROOT)
            result = fut.result()
            problem = None
            if kind == 'case' and result.startswith('compile error:'):
                problem = result                     # never an expected output, not with -u either
            elif kind == 'case':
                exp_path = path[:-4] + '.out'
                expected = open(exp_path, encoding='utf-8').read() if os.path.exists(exp_path) else None
                if update and result != expected:
                    open(exp_path, 'w', encoding='utf-8').write(result)
                    print(f'{GREEN}updated{RESET} {rel}')
                    continue
                if expected is None:
                    problem = f'no expected output ({os.path.relpath(exp_path, ROOT)}); run with -u to create it\n' + result
                elif result != expected:
                    problem = ''.join(difflib.unified_diff(expected.splitlines(True), result.splitlines(True), 'expected', 'actual'))
            else:
                problem = result
            if problem:
                failed.append(rel)
                print(f'{RED}FAIL{RESET} {rel}\n' + ''.join('     ' + l + '\n' for l in problem.rstrip('\n').split('\n')))
            else:
                print(f'{GREEN}ok{RESET}   {rel}')

        total = len(cases) + len(errors) + len(examples) + (2 if not args or pick('api.md') else 0) + (1 if not args or pick('cli') else 0) + (1 if not args or pick('lsp') else 0)
        print(f'\n{total - len(failed)}/{total} passed' + (f' — {RED}{len(failed)} failed{RESET}' if failed else ''))

        if '--real' in sys.argv:
            opt = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--') and '=' in a)
            versions = opt['versions'].split(',') if 'versions' in opt else mcreal.default_versions()
            if not run_real(cases, examples, tmp, versions, int(opt.get('servers', 3))):
                failed.append('real')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
