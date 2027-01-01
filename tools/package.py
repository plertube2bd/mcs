#!/usr/bin/env python3
"""Builds the archive that the installers download: the compiler with its own .NET and a Python for the simulator.

  tools/package.py linux-x64 [--out DIR] [--dotnet FILE]

Targets: linux-x64, linux-arm64, darwin-arm64, darwin-x64, win32-x64. Needs the .NET 10 SDK (--dotnet FILE when it is not the
`dotnet` on the PATH) and internet access. Writes DIR/mcs-<target>.tar.gz (.zip for Windows; default DIR: out/release) and adds its
checksum to DIR/SHA256SUMS. .github/workflows/release.yml runs this on each system and publishes the results.

In the archive: mcs/ with mcs (the program), python/, tools/mcsim.py, build.info (commit= and release=) and the licences.
"""
import hashlib
import importlib.util
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('vscode_install', os.path.join(ROOT, 'editors', 'vscode', 'install.py'))
parts = importlib.util.module_from_spec(spec)           # the VS Code extension brings the same compiler and Python
spec.loader.exec_module(parts)


def version():
    project = open(os.path.join(ROOT, 'src', 'Mcs.Compiler', 'Mcs.Compiler.csproj'), encoding='utf-8').read()
    return re.search(r'<Version>([\d.]+)</Version>', project).group(1)


def main():
    if '--version' in sys.argv:
        return print(version())
    target = sys.argv[1] if len(sys.argv) > 1 else ''
    if target not in parts.RELEASES:
        sys.exit(f'target: one of {", ".join(parts.RELEASES)}')
    out = os.path.abspath(parts.option('--out') or os.path.join(ROOT, 'out', 'release'))
    os.makedirs(out, exist_ok=True)
    commit = subprocess.run(['git', '-C', ROOT, 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
    windows = target.startswith('win32')
    name = f'mcs-{target}' + ('.zip' if windows else '.tar.gz')
    with tempfile.TemporaryDirectory(prefix='mcs-package-') as tmp:
        folder = os.path.join(tmp, 'mcs')
        # without the system's ICU library: a fresh Linux may not have it, and the compiler only uses invariant text rules
        parts.publish(target, folder, '-p:InvariantGlobalization=true')
        parts.python(target, os.path.join(folder, 'python'))
        with open(os.path.join(folder, 'build.info'), 'w', encoding='utf-8', newline='\n') as f:
            f.write(f'commit={commit}\nrelease=v{version()}\n')
        archive = os.path.join(out, name)
        if windows:
            with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
                for at, _, names in os.walk(folder):
                    for f in sorted(names):
                        z.write(os.path.join(at, f), os.path.relpath(os.path.join(at, f), tmp))
        else:
            for program in ('mcs', 'python/bin/python3'):
                os.chmod(os.path.join(folder, program), 0o755)
            with tarfile.open(archive, 'w:gz', compresslevel=9) as tar:
                tar.add(folder, 'mcs', filter=lambda i: i.replace(uid=0, gid=0, uname='', gname='', deep=False))
    sums = os.path.join(out, 'SHA256SUMS')
    lines = [l for l in open(sums, encoding='utf-8').read().splitlines() if not l.endswith('  ' + name)] if os.path.exists(sums) else []
    lines.append(hashlib.sha256(open(archive, 'rb').read()).hexdigest() + '  ' + name)
    with open(sums, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(sorted(lines, key=lambda l: l.split()[1])) + '\n')
    print(f'{os.path.relpath(archive)}  {os.path.getsize(archive) / 1e6:.0f} MB')


if __name__ == '__main__':
    main()
