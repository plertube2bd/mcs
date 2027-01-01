#!/usr/bin/env python3
"""Builds this folder (needs Node.js), packages it as a .vsix (no vsce needed) and installs it into VS Code.

  python3 editors/vscode/install.py              # package + install with `code`
  python3 editors/vscode/install.py --code codium
  python3 editors/vscode/install.py --package    # only write mcs-language-<version>.vsix
  python3 editors/vscode/install.py --package --out FILE.vsix
  python3 editors/vscode/install.py --package --runtime win32-x64     # with the compiler and its own .NET inside

--runtime: linux-x64 or win32-x64. Such a package works on a computer without .NET. Building it needs the .NET 10 SDK
(--dotnet FILE when it is not the `dotnet` on the PATH).
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = ['package.json', 'package.nls.json', 'package.nls.ko.json', 'package.nls.es.json', 'package.nls.ja.json', 'package.nls.zh-cn.json', 'language-configuration.json', 'README.md',
         'syntaxes/mcs.tmLanguage.json', 'snippets/mcs.json', 'schemas/mcs.schema.json',
         'vendor/README.md', 'vendor/texter/LICENSE', 'vendor/texter/THIRD_PARTY_NOTICES.md', 'icons/mcs.svg']
# written by `npm run build`
BUILT = ['dist', 'definitions', 'lang', 'media', 'data']


def build():
    npm = 'npm.cmd' if os.name == 'nt' else 'npm'
    if not os.path.isdir(os.path.join(HERE, 'node_modules')):
        subprocess.run([npm, 'ci', '--no-audit', '--no-fund'], cwd=HERE, check=True)
    subprocess.run([npm, 'run', 'build'], cwd=HERE, check=True)

RUNTIMES = {'linux-x64': 'linux-x64', 'win32-x64': 'win-x64'}      # VS Code's names of the platforms, and .NET's
RELEASES = RUNTIMES | {'linux-arm64': 'linux-arm64', 'darwin-x64': 'osx-x64', 'darwin-arm64': 'osx-arm64'}      # also built by tools/package.py


def option(name):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else None


def publish(target, out, *more):
    """The compiler with its own .NET. A folder and not a single file: the compiler reads the .NET assemblies next to it."""
    dotnet = option('--dotnet') or 'dotnet'
    sdks = subprocess.run([dotnet, '--list-sdks'], capture_output=True, text=True, check=True).stdout
    if not any(line.startswith('10.') for line in sdks.splitlines()):
        sys.exit('--runtime needs the .NET 10 SDK (--dotnet FILE). Found:\n' + sdks)
    project = os.path.join(HERE, '..', '..', 'src', 'Mcs.Compiler', 'Mcs.Compiler.csproj')
    with tempfile.TemporaryDirectory(prefix='mcs-publish-') as tmp:
        subprocess.run([dotnet, 'publish', project, '-c', 'Release', '-r', RELEASES[target], '--self-contained', *more, '-p:McsFramework=net10.0', '-p:PublishReadyToRun=true',
                        '-p:DebugType=none', '-p:SatelliteResourceLanguages=en', '--artifacts-path', tmp, '-o', out, '-v', 'q', '-nologo'], check=True,
                       env=dict(os.environ, DOTNET_CLI_TELEMETRY_OPTOUT='1', DOTNET_GENERATE_ASPNET_CERTIFICATE='false'))
    # the licences of what was copied
    packages = os.environ.get('NUGET_PACKAGES') or os.path.join(os.path.expanduser('~'), '.nuget', 'packages')
    deps = json.load(open(os.path.join(out, 'mcs.deps.json'), encoding='utf-8'))
    notices = []
    for name in deps['libraries']:
        name = name.removeprefix('runtimepack.')
        folder = os.path.join(packages, *name.lower().split('/'))
        if name.startswith('mcs/'):
            continue
        files = sorted(f for f in os.listdir(folder) if f.lower().startswith(('license', 'third', 'notice')) and f.lower().endswith(('.txt', '.md')))
        spec = open(os.path.join(folder, name.split('/')[0].lower() + '.nuspec'), encoding='utf-8-sig').read()
        if not files and '<license type="expression">MIT</license>' not in spec:
            sys.exit(f'{name}: no licence found in {folder}')
        text = '\n\n'.join(open(os.path.join(folder, f), encoding='utf-8-sig').read().strip() for f in files)
        notices.append(f'{name}\n\n{text or MIT}\n')
    open(os.path.join(out, 'THIRD_PARTY_NOTICES.txt'), 'w', encoding='utf-8').write(('\n' + '-' * 80 + '\n\n').join(notices))

    shutil.copy(os.path.join(HERE, '..', '..', 'LICENSE'), os.path.join(out, 'LICENSE.txt'))


# https://github.com/astral-sh/python-build-standalone
PYTHON_RELEASE = '20261215'
PYTHONS = {
    'linux-x64': ('cpython-3.12.16+20261215-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz', '482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad'),
    'win32-x64': ('cpython-3.12.16+20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz', '51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da'),
    'linux-arm64': ('cpython-3.12.16+20261215-aarch64-unknown-linux-gnu-install_only_stripped.tar.gz', '377068f63325422b75679c9c1b3f9a73d5630ea545b289cfe4bc6b969dfd1c20'),
    'darwin-x64': ('cpython-3.12.16+20261215-x86_64-apple-darwin-install_only_stripped.tar.gz', 'c6383b7e07bfda82bde259e716b1a66b57e794601bc883c4a60a14d5685fa995'),
    'darwin-arm64': ('cpython-3.12.16+20261215-aarch64-apple-darwin-install_only_stripped.tar.gz', '608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255'),
}
# parts of the standard library that the simulator does not need
PYTHON_LEFT_OUT = {'test', 'idlelib', 'ensurepip', 'site-packages', 'turtledemo', 'lib2to3', 'tkinter', '__pycache__', 'include', 'share', 'tcl', 'Scripts', 'libs', 'pkgconfig'}


def download(url, sha256=None):
    cache = os.path.join(HERE, 'node_modules', '.cache', 'mcs')
    file = os.path.join(cache, hashlib.sha256(url.encode()).hexdigest()[:16])
    if not os.path.exists(file):
        os.makedirs(cache, exist_ok=True)
        data = urllib.request.urlopen(url, timeout=120).read()
        open(file + '.part', 'wb').write(data)
        os.replace(file + '.part', file)
    data = open(file, 'rb').read()
    if sha256 and hashlib.sha256(data).hexdigest() != sha256:
        os.remove(file)
        sys.exit(f'{url}: wrong checksum')
    return file


def python(target, out):
    """A Python for the simulator, without the parts it does not use."""
    name, sha256 = PYTHONS[target]
    windows = target.startswith('win32')
    archive = download(f'https://github.com/astral-sh/python-build-standalone/releases/download/{PYTHON_RELEASE}/{name}', sha256)
    with tempfile.TemporaryDirectory(prefix='mcs-python-') as tmp, tarfile.open(archive) as tar:
        tar.extractall(tmp, filter='data')
        root = os.path.join(tmp, 'python')
        for at, folders, names in os.walk(root):
            folders[:] = [d for d in folders if d not in PYTHON_LEFT_OUT and not d.startswith(('tcl', 'tk', 'itcl', 'thread'))]
            for f in names:
                inside = os.path.relpath(os.path.join(at, f), root)
                if f.startswith(('libtcl', 'libtk', 'tcl', 'tk', '_tkinter', 'libpython')) or f.endswith(('.pdb', '.a')) or inside.startswith('bin' + os.sep) and f != 'python3.12':
                    continue
                to = os.path.join(out, 'bin/python3' if f == 'python3.12' and not windows else inside)      # bin/python3 is a link to it
                os.makedirs(os.path.dirname(to), exist_ok=True)
                shutil.copy(os.path.join(at, f), to)
    notices = download(f'https://raw.githubusercontent.com/astral-sh/python-build-standalone/{PYTHON_RELEASE}/python-licenses.rst')
    shutil.copy(notices, os.path.join(out, 'THIRD_PARTY_NOTICES.rst'))


MIT = """The MIT License (MIT)

Copyright (c) .NET Foundation and Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software
is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR
IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."""


def package():
    target = option('--runtime')
    if target and target not in RUNTIMES:
        sys.exit(f'--runtime: one of {", ".join(RUNTIMES)}')
    build()
    pkg = json.load(open(os.path.join(HERE, 'package.json')))
    out = os.path.join(HERE, f"{pkg['name']}-{pkg['version']}{'-' + target if target else ''}.vsix")
    if option('--out'):
        out = os.path.abspath(option('--out'))
    manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="{pkg['name']}" Version="{pkg['version']}" Publisher="{pkg['publisher']}"{f' TargetPlatform="{target}"' if target else ''} />
    <DisplayName>{escape(pkg['displayName'])}</DisplayName>
    <Description xml:space="preserve">{escape(pkg['description'])}</Description>
    <Categories>{','.join(pkg['categories'])}</Categories>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="{pkg['engines']['vscode']}" /></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" /></Assets>
</PackageManifest>
"""
    types = ('<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
             '<Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".md" ContentType="text/markdown"/>'
             '<Default Extension=".vsixmanifest" ContentType="text/xml"/>'
             '<Default Extension=".css" ContentType="text/css"/><Default Extension=".svg" ContentType="image/svg+xml"/><Default Extension=".png" ContentType="image/png"/>'
             '<Default Extension=".ps1" ContentType="text/plain"/><Default Extension=".txt" ContentType="text/plain"/>'
             '<Default Extension=".dll" ContentType="application/octet-stream"/><Default Extension=".so" ContentType="application/octet-stream"/><Default Extension=".exe" ContentType="application/octet-stream"/>'
             + ''.join(f'<Override PartName="/extension/runtime/{f}" ContentType="application/octet-stream"/>' for f in ('mcs/mcs', 'mcs/createdump', 'python/bin/python3') if target == 'linux-x64') + '</Types>')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z, tempfile.TemporaryDirectory(prefix='mcs-runtime-') as runtime:
        if target:
            publish(target, os.path.join(runtime, 'mcs'))
            python(target, os.path.join(runtime, 'python'))
            for at, _, names in os.walk(runtime):
                for name in names:
                    f = os.path.join(at, name)
                    z.write(f, 'extension/runtime/' + os.path.relpath(f, runtime).replace(os.sep, '/'))
        z.writestr('[Content_Types].xml', types)
        z.writestr('extension.vsixmanifest', manifest)
        built = [os.path.relpath(os.path.join(at, name), HERE) for d in BUILT for at, _, names in os.walk(os.path.join(HERE, d)) for name in names]
        for f in FILES + built:
            z.write(os.path.join(HERE, f), 'extension/' + f)
    return out


def main():
    vsix = package()
    print(f'packaged {os.path.relpath(vsix)}')
    if '--package' in sys.argv:
        return
    code = option('--code') or 'code'
    code = shutil.which(code) or code            # on Windows `code` is code.cmd
    subprocess.run([code, '--install-extension', vsix, '--force'], check=True)
    print('installed — run "Developer: Reload Window" in VS Code to pick it up')


if __name__ == '__main__':
    main()
