#!/usr/bin/env python3
"""Differential test of native execution: every datapack runs on a Fabric server with mcs.jar, once with
jit.enabled=false (the game runs every command) and once natively; scores, storages and `say` output must be
the same. (Both have the mod, so packs take the same fast paths.)

  runtime/test/jitdiff.py [--version 26.3] [--jar J] [packs.mcs …]
"""
import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import realtest as rt

sys.path.insert(0, os.path.join(rt.ROOT, 'tools'))
import mcreal  # noqa: E402
from jit import edge  # noqa: E402

ENV = dict(os.environ, PATH=os.path.expanduser('~/.dotnet') + os.pathsep + os.environ['PATH'])


def compile_pack(source, out, version):
    text = open(source).read()
    m = re.search(r'^\s*//\s*@mc\s+(.*?)\s*$', text, re.M)
    if m:
        lo, _, hi = m.group(1).partition('-')
        order = [v for v, _ in mcreal.versions_from_compiler()]
        if not order.index(lo.strip()) <= order.index(version) <= order.index((hi or lo).strip()):
            return False
    args = re.search(r'^\s*//\s*@args\s+(.*?)\s*$', text, re.M)
    r = subprocess.run(['dotnet', rt.DLL, source, '-o', out, '--mc', version] + (args.group(1).split() if args else []),
                       capture_output=True, text=True, env=ENV)
    return r.returncode == 0


def edge_pack(tmp, version):
    src = os.path.join(tmp, 'edge.mcs')
    open(src, 'w').write('static int dummy;\n')
    out = os.path.join(tmp, 'packs', 'edge')
    r = subprocess.run(['dotnet', rt.DLL, src, '-o', out, '-n', 'edge', '--mc', version], capture_output=True, text=True, env=ENV)
    if r.returncode != 0:
        sys.exit(r.stdout + r.stderr)
    fns = os.path.join(out, 'data', 'edge', 'function')
    os.makedirs(fns, exist_ok=True)
    for name, lines in edge.FUNCTIONS.items():
        open(os.path.join(fns, name + '.mcfunction'), 'w').write('\n'.join(lines) + '\n')
    open(os.path.join(fns, 'edge_load.mcfunction'), 'w').write('\n'.join(edge.LOAD) + '\n')
    tag = os.path.join(out, 'data', 'minecraft', 'tags', 'function', 'load.json')
    os.makedirs(os.path.dirname(tag), exist_ok=True)
    values = json.load(open(tag))['values'] if os.path.exists(tag) else []
    json.dump({'values': values + ['edge:edge_load']}, open(tag, 'w'))
    return out


def storages(pack_dir):
    found = set()
    for f in glob.glob(os.path.join(pack_dir, 'data', '*', 'function', '**', '*.mcfunction'), recursive=True):
        found.update(re.findall(r'storage ([a-z0-9_.\-]+:[a-z0-9_./\-]+)', open(f).read()))
    return sorted(found)


def output(lines):
    out = []
    for line in lines:
        m = mcreal.LOG_LINE.match(line)
        if m and re.match(r'(\[Not Secure\] )?\[Server\] ', m.group(3)) and not re.search(r'MCSMARK|reload done', m.group(3)):
            out.append(m.group(3))
    return out


def run(version, install, packs, jar, jit, ticks):
    """→ {pack: state}"""
    work = tempfile.mkdtemp(prefix='mcs-jitdiff-')
    shutil.copytree(install, work, dirs_exist_ok=True, ignore=shutil.ignore_patterns('world', 'logs', 'config', 'mcs-*.jar', 'last.log'))
    cmdline, _ = rt.INSTALL['fabric'](version, work)
    shutil.copy(jar, os.path.join(work, 'mods'))
    os.makedirs(os.path.join(work, 'config'), exist_ok=True)
    open(os.path.join(work, 'config', 'mcs-runtime.properties'), 'w').write(f'jit.enabled={"true" if jit else "false"}\n')
    real_popen = subprocess.Popen
    mcreal.subprocess.Popen = lambda cmd, **kw: real_popen(cmdline, **kw)
    try:
        server = mcreal.Server(version, work)
    finally:
        mcreal.subprocess.Popen = real_popen
    result = {}
    try:
        server.run('gamerule max_command_sequence_length 10000000')
        for name, path in packs:
            start = len(server.lines)
            problems, scores = mcreal.run_pack(server, path, ticks)
            lines = server.lines[start:]
            native = [int(m.group(1)) for line in lines if (m := re.search(r'(\d+) functions run natively', line))]
            state = {'scores': {f'{h} {o}': v for (h, o), v in scores.items() if h != '$__rt'
                                # World.Time() reads the game clock, which is not the same in two runs
                                and not (name == 'world' and h in ('$main.t', '$main#t0'))},
                     'storage': {s: ' '.join(server.run(f'data get storage {s}')) for s in storages(path)},
                     'say': output(lines), 'problems': [re.sub(r'\d\d:\d\d:\d\d', '', p) for p in problems],
                     'native': max(native, default=0)}
            result[name] = state
            # every pack starts with an empty scoreboard (and reading the scores stays quick)
            for objective in sorted({o for _, o in scores}):
                server.run(f'scoreboard objectives remove {objective}')
            print(f'  {name:28} native {state["native"]:4}', flush=True)
            if name == 'edge':   # the command limit must stop at the same place
                name2 = os.path.join(work, 'world', 'datapacks', 'mcs_edge')
                shutil.copytree(path, name2)
                server.send('datapack enable "file/mcs_edge"')
                server.send('reload')
                server.wait_packs(lambda p: 'file/mcs_edge' in p)
                limits = {}
                for limit in (100, 1001):
                    for fn in ('limit_start', 'limit_cond_start'):
                        server.run(f'gamerule max_command_sequence_length {limit}')
                        server.run(f'function edge:{fn}')
                        limits[f'{fn}@{limit}'] = ' '.join(server.run('scoreboard players get lim e'))
                server.run('gamerule max_command_sequence_length 10000000')
                result['edge-limit'] = limits
                server.send('datapack disable "file/mcs_edge"')
                server.wait_packs(lambda p: 'file/mcs_edge' not in p)
                shutil.rmtree(name2)
    finally:
        server.stop()
        shutil.rmtree(work, ignore_errors=True)
    return result


def diff(a, b, path=''):
    if isinstance(a, dict) and isinstance(b, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            if k != 'native':
                out += diff(a.get(k, '<unset>'), b.get(k, '<unset>'), f'{path}/{k}')
        return out
    return [] if a == b else [f'{path}:\n      vanilla {str(a)[:600]}\n      native  {str(b)[:600]}']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', default='26.3')
    ap.add_argument('--jar', default=os.path.join(rt.ROOT, rt.JARS['fabric']))
    ap.add_argument('--ticks', type=int, default=20)
    ap.add_argument('sources', nargs='*')
    a = ap.parse_args()
    install = os.path.join(rt.CACHE, f'fabric-{a.version}')
    os.makedirs(install, exist_ok=True)
    rt.INSTALL['fabric'](a.version, install)
    tmp = tempfile.mkdtemp(prefix='mcs-jitdiff-packs-')
    packs = [('edge', edge_pack(tmp, a.version))]
    for src in a.sources or sorted(glob.glob(os.path.join(rt.ROOT, 'tests', 'cases', '*.mcs'))) + [os.path.join(rt.HERE, 'bench.mcs')]:
        name = os.path.splitext(os.path.basename(src))[0]
        out = os.path.join(tmp, 'packs', 'c_' + name)
        if compile_pack(src, out, a.version):
            packs.append((name, out))
    print(f'== jit off ({len(packs)} packs)')
    vanilla = run(a.version, install, packs, a.jar, False, a.ticks)
    print('== jit on')
    native = run(a.version, install, packs, a.jar, True, a.ticks)
    problems = diff(vanilla, native)
    shutil.rmtree(tmp, ignore_errors=True)
    print('\n'.join(problems[:60]))
    print(f'{len(problems)} difference(s); {sum(s.get("native", 0) for s in native.values() if isinstance(s, dict))} native functions')
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
