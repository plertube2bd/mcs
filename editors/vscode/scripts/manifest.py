#!/usr/bin/env python3
"""Merges what the vendored editor contributes into package.json / package.nls*.json.
Run after updating vendor/. MC#'s own entries (everything not prefixed mcsTexter) are kept."""
import json
import os
import re

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCES = {'texter': ('texter.', 'MC# Editor')}  # vendor folder: (prefix of its texts, category)


def load(*p):
    path = os.path.join(HERE, *p)
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}


def save(name, data):
    with open(os.path.join(HERE, name), 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write('\n')


def mine(value):
    return not re.search(r'mcsTexter|mcsItems', json.dumps(value))


def main():
    pkg = load('package.json')
    con = pkg['contributes']
    # drop what an earlier run added
    for key in ('commands', 'keybindings', 'viewsWelcome', 'configuration'):
        value = con.get(key, [])
        value = value if isinstance(value, list) else [value]
        con[key] = [v for v in value if mine(v)]
    con['menus'] = {k: [v for v in items if mine(v)] for k, items in con.get('menus', {}).items()}
    con['views'] = {k: kept for k, items in con.get('views', {}).items() if (kept := [v for v in items if mine(v)])}
    con['languages'] = [l for l in con['languages'] if l['id'] == 'mcs']
    events = ['onLanguage:mcs', 'workspaceContains:**/mcs.json']
    nls = {lang: {k: v for k, v in load(f'package.nls{lang}.json').items() if k.startswith('mcs.')} for lang in ('', '.ko', '.es', '.ja', '.zh-cn')}

    for folder, (prefix, category) in SOURCES.items():
        src = load('vendor', folder, 'package.json')
        text = json.dumps(src)
        text = re.sub(r'"%([\w.-]+)%"', lambda m: f'"%{prefix}{m[1]}%"', text)
        src = json.loads(text)
        for lang in nls:
            for k, v in load('vendor', folder, f'package.nls{lang}.json').items():
                nls[lang][prefix + k] = v
        c = src['contributes']
        for cmd in c.get('commands', []):
            cmd['category'] = category
            con['commands'].append(cmd)
        for cfg in c['configuration'] if isinstance(c['configuration'], list) else [c['configuration']]:
            cfg['title'] = category
            con['configuration'].append(cfg)
        for k, items in c.get('menus', {}).items():
            for item in items:
                if 'when' in item:   # .mcs files are handled too
                    item['when'] = item['when'].replace('(mcfunction|json|mcmeta)', '(mcfunction|mcs|json|mcmeta)')
                con['menus'].setdefault(k, []).append(item)
        con['keybindings'] += c.get('keybindings', [])
        for k, items in c.get('views', {}).items():
            con['views'].setdefault(k, []).extend(dict(v, contextualTitle=category) for v in items)
        con['viewsWelcome'] += c.get('viewsWelcome', [])
        for language in c.get('languages', []):
            if not any(l['id'] == language['id'] for l in con['languages']):
                con['languages'].append(language)
        events += [e for e in src.get('activationEvents', []) if e not in events]

    con['keybindings'].append({'command': 'mcsTexter.editTextComponent', 'key': 'ctrl+alt+t', 'mac': 'cmd+alt+t',
                               'when': 'editorTextFocus && editorLangId == mcs'})
    pkg['activationEvents'] = events
    save('package.json', pkg)
    for lang, values in nls.items():
        save(f'package.nls{lang}.json', values)


if __name__ == '__main__':
    main()
