#!/usr/bin/env python3
"""Writes the built-in type / attribute / member names of the VS Code grammar from the compiler's declarations
(`mcs --api-docs`), so highlighting never lags behind the API. tests/run.py fails when the grammar is stale.

  python3 tools/gen_grammar.py            # rewrite editors/vscode/syntaxes/mcs.tmLanguage.json
  python3 tools/gen_grammar.py --check    # exit 1 when it is out of date
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DLL = os.path.join(ROOT, 'src', 'Mcs.Compiler', 'bin', 'Release', 'net8.0', 'mcs.dll')
GRAMMAR = os.path.join(ROOT, 'editors', 'vscode', 'syntaxes', 'mcs.tmLanguage.json')


def api_text():
    env = dict(os.environ, PATH=os.path.expanduser('~/.dotnet') + os.pathsep + os.environ.get('PATH', ''))
    return subprocess.run(['dotnet', DLL, '--api-docs'], env=env, capture_output=True, text=True, check=True).stdout


def names(api):
    code = '\n'.join(re.findall(r'```csharp\n(.*?)```', api, re.S))
    code = re.sub(r'//.*', '', code)
    types = set(re.findall(r'\b(?:class|struct|enum|interface)\s+([A-Z]\w*)', code))
    attrs = {a.removesuffix('Attribute') for a in types if a.endswith('Attribute')}
    attrs |= set(re.findall(r'^\s*\[([A-Z]\w*)', '\n'.join(re.findall(r'### Attributes\n\n```csharp\n(.*?)```', api, re.S)), re.M))
    types -= {a for a in types if a.endswith('Attribute')}
    types.discard('m')
    libs = set(re.findall(r'^Load with `use (\w+);`', api, re.M))
    methods = set(re.findall(r'\bstatic\s+[\w<>\[\].]+\s+([A-Z]\w*)\s*(?:<\w+>)?\(', code))
    return sorted(types), sorted(attrs), sorted(libs), sorted(methods)


def alt(words):
    return '|'.join(sorted(words, key=lambda w: (-len(w), w)))


def builtins(api):
    types, attrs, libs, methods = names(api)
    return {'patterns': [
        {'comment': 'm.* built-ins', 'match': r'\b(m)\s*(\.)\s*([A-Z]\w*(?:\s*\.\s*WriteLine)?)',
         'captures': {'1': {'name': 'support.class.builtin.mcs'}, '2': {'name': 'punctuation.accessor.mcs'}, '3': {'name': 'support.function.builtin.mcs'}}},
        {'comment': 'attributes', 'match': rf'(?<=\[)\s*({alt(attrs)})\b(?=\s*[\](,])',
         'captures': {'1': {'name': 'support.type.attribute.mcs'}}},
        {'match': rf'\b({alt(libs)})\b', 'name': 'support.type.library.mcs'},
        {'comment': 'static members of built-in types', 'match': rf'\b({alt(types)})\s*(\.)\s*({alt(methods)})\b(?=\s*(?:<[\w, ]*>)?\()',
         'captures': {'1': {'name': 'support.class.builtin.mcs'}, '2': {'name': 'punctuation.accessor.mcs'}, '3': {'name': 'support.function.builtin.mcs'}}},
        {'match': rf'(?<![.\w])({alt(types)})\b(?!\s*=[^=])', 'name': 'support.class.builtin.mcs'},
        {'match': r'\b(Wait)\s*(?=\()', 'captures': {'1': {'name': 'support.function.builtin.mcs'}}},
        {'match': r'(?<=:\s)(dummy)\b', 'captures': {'1': {'name': 'support.class.builtin.mcs'}}},
    ]}


def generate():
    grammar = json.load(open(GRAMMAR, encoding='utf-8'))
    grammar['repository']['builtins'] = builtins(api_text())
    return json.dumps(grammar, indent=2) + '\n'


def up_to_date():
    return json.loads(generate()) == json.load(open(GRAMMAR, encoding='utf-8'))


if __name__ == '__main__':
    if '--check' in sys.argv:
        sys.exit(0 if up_to_date() else 'the VS Code grammar is out of date: run tools/gen_grammar.py')
    text = generate()
    open(GRAMMAR, 'w', encoding='utf-8').write(text)
    print('wrote', os.path.relpath(GRAMMAR))
