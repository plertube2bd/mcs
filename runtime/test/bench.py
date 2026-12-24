#!/usr/bin/env python3
"""Times runtime/test/bench.mcs on a real server, with a given mcs.jar and compiler.

  runtime/test/bench.py [--loader fabric] [--version 26.3] [--runs 7] [--jar J] [--compiler mcs.dll]
                        [--runtime optional|required|off] [--no-mod] [--json out.json]

Time per call = console commands typed at once until the next `say` (at least 1.5 s of work, minus the tick
latency), median of the runs. The result static of every workload is read back, so wrong results cannot pass as speed.
"""
import argparse
import json
import os
import shutil
import socket
import statistics
import subprocess
import sys
import time

import realtest as rt

WORKLOADS = {'loops': 'rLoops', 'arrays': 'rArrays', 'recursion': 'rRecursion', 'fixed': 'rFixed', 'n_arrays': 'rNArray', 'strings': 'rStrings'}


def build(compiler, mode, out):
    env = dict(os.environ, PATH=os.path.expanduser('~/.dotnet') + os.pathsep + os.environ['PATH'])
    r = subprocess.run(['dotnet', compiler, os.path.join(rt.HERE, 'bench.mcs'), '-o', out, '-n', 'bench', '--mc', '26.1-26.4.1', '--runtime', mode],
                       capture_output=True, text=True, env=env)
    if r.returncode != 0:
        sys.exit(r.stdout + r.stderr)




def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--loader', default='fabric')
    ap.add_argument('--version', default='26.3')
    ap.add_argument('--runs', type=int, default=5)
    ap.add_argument('--jar')
    ap.add_argument('--compiler', default=rt.DLL)
    ap.add_argument('--runtime', default='optional')
    ap.add_argument('--no-mod', action='store_true')
    ap.add_argument('--json')
    a = ap.parse_args()

    d = os.path.join(rt.CACHE, f'{a.loader}-{a.version}')
    os.makedirs(d, exist_ok=True)
    cmdline, mods = rt.INSTALL[a.loader](a.version, d)
    for f in os.listdir(mods):
        if f.startswith('mcs-'):
            os.remove(os.path.join(mods, f))
    if not a.no_mod:
        shutil.copy(a.jar or os.path.join(rt.ROOT, rt.JARS[a.loader]), mods)
    for f in ('world', 'config/mcs-runtime.properties', 'plugins/MCSRuntime'):
        p = os.path.join(d, f)
        shutil.rmtree(p, ignore_errors=True) if os.path.isdir(p) else (os.path.exists(p) and os.remove(p))
    open(os.path.join(d, 'eula.txt'), 'w').write('eula=true\n')
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    open(os.path.join(d, 'server.properties'), 'w').write(
        f'server-port={port}\nonline-mode=false\nlevel-type=minecraft\\:flat\nmax-tick-time=-1\ngenerate-structures=false\n')
    dp = os.path.join(d, 'world', 'datapacks')
    os.makedirs(dp)
    build(a.compiler, a.runtime, os.path.join(dp, 'bench'))
    fn_dir = os.path.join(dp, 'bench', 'data', 'bench', 'function')
    open(os.path.join(fn_dir, 'zz_empty.mcfunction'), 'w').write('scoreboard players set #x mcs.bench 0\n')

    srv = rt.Server(cmdline, d)
    try:
        srv.wait(r'Done \(', 0, 600)
        srv.send('gamerule max_command_sequence_length 2000000000')
        time.sleep(1)
        n = [0]

        def timed(command, repeat=1):
            """Seconds for `repeat` runs: all are typed at once, so the server runs them back to back."""
            n[0] += 1
            tag = f'bench-mark-{n[0]}'
            start = time.perf_counter()
            m = srv.mark()
            srv.p.stdin.write(f'{command}\n' * repeat + f'say {tag}\n')
            srv.p.stdin.flush()
            while not any(tag in line for line in srv.since(m)):
                if time.perf_counter() - start > 600 or srv.p.poll() is not None:
                    raise RuntimeError('no answer:\n' + '\n'.join(srv.lines[-30:]))
                time.sleep(0.001)
            return time.perf_counter() - start

        def score(name):
            m = srv.send(f'scoreboard players get $static.{name} mcs.bench')
            line = srv.wait(rf'\$static\.{name} has -?\d+|Can\Wt get value of \$static\.{name}', m, 120)
            return line.split(' has ')[1].split(' ')[0] if ' has ' in line else None

        names = os.listdir(fn_dir)
        results = {}
        for w, static in WORKLOADS.items():
            fn = next(x[:-len('.mcfunction')] for x in names if x.endswith('.mcfunction') and x[:-11].replace('_', '') == w.replace('_', ''))
            command = f'function bench:{fn}'
            repeat = 1
            while timed(command, repeat) < 1.5 and repeat < 4000:   # also warms up the JVM
                repeat *= 2
            latency = statistics.median(timed('function bench:zz_empty') for _ in range(5))
            times = [timed(command, repeat) for _ in range(a.runs)]
            results[w] = {'ms': round((statistics.median(times) - latency) * 1000 / repeat, 3), 'result': score(static), 'repeat': repeat}
            print(f'  {w:10} {results[w]["ms"]:9.3f} ms x{repeat:<5} result {results[w]["result"]}', flush=True)
        for line in [x for x in srv.lines if 'ERROR' in x and 'bench' in x][:5]:
            print('  ', line[:200])
    finally:
        srv.stop()
        open(os.path.join(d, 'last.log'), 'w').write('\n'.join(srv.lines) + '\n')
    if a.json:
        json.dump(results, open(a.json, 'w'), indent=1)


if __name__ == '__main__':
    main()
