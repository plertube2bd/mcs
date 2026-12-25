#!/usr/bin/env python3
"""Tests of the Claude Code plugin (editors/claude-code): its examples and its asm check.

  tests/claude_code_test.py     needs the built compiler (tests/run.py builds it)
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True                    # no __pycache__ inside the plugin
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILL = os.path.join(ROOT, 'editors', 'claude-code', 'skills', 'mcs')
CHECK = os.path.join(SKILL, 'scripts', 'asm_check.py')
sys.path.insert(0, os.path.dirname(CHECK))
sys.path.insert(0, os.path.join(ROOT, 'tests'))
import asm_check  # noqa: E402
import run  # noqa: E402


def check(option, data):
    r = subprocess.run([sys.executable, CHECK, option], input=json.dumps(data), capture_output=True, text=True, encoding='utf-8', check=True)
    return json.loads(r.stdout)['hookSpecificOutput']['additionalContext'] if r.stdout else ''


class Skill(unittest.TestCase):
    def compiles(self, path):
        with tempfile.TemporaryDirectory() as tmp:
            ok, log = run.compile_mcs(path, tmp, '1.21.6-26.4.1', ns=run.namespace_of(path))
        self.assertTrue(ok, log)
        self.assertNotIn('warning', log)

    def test_examples_compile_without_asm(self):
        folder = os.path.join(SKILL, 'examples')
        for name in sorted(os.listdir(folder)):
            with self.subTest(name):
                self.compiles(os.path.join(folder, name))
                self.assertEqual([], list(asm_check.commands(asm_check.read(os.path.join(folder, name)))))

    def test_example_in_the_skill_compiles(self):
        text = asm_check.read(os.path.join(SKILL, 'SKILL.md'))
        code = re.search(r'// Yes:\n(.*?)```', text, re.S).group(1)
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'yes.mcs')
            with open(path, 'w', encoding='utf-8') as f:
                f.write(code)
            self.compiles(path)

    def test_names_exist(self):
        """Every Class.Member and library the skill and the check name is in the API reference."""
        api = asm_check.read(os.path.join(ROOT, 'docs', 'api.md'))
        text = asm_check.read(os.path.join(SKILL, 'SKILL.md')).split('## Where MC#')[0] + asm_check.read(CHECK)
        classes = 'Sound|Particle|World|Tui|Ray|Zone|Timer|Cooldown|Tween|Interactable|Storage|Nbt|Entities|Execute|Exec|PostEffects|Dialog|Gui'
        for cls, member in sorted(set(re.findall(rf'\b({classes})\.([A-Z]\w+)', text))):
            body = re.search(rf'(?:class|struct) {cls}\b.*?\n}}', api, re.S).group(0)
            self.assertRegex(body, rf'\b{member}\b', f'{cls}.{member}')
        for lib in sorted(set(re.findall(r'\b[A-Z]\w*Lib\b', text))):
            self.assertIn(f'## {lib}\n', api)


class Check(unittest.TestCase):
    def found(self, source, written=None):
        return [(n, c) for n, c, _ in asm_check.findings(source, written)]

    def test_forms_of_asm(self):
        source = '''// asm say comment
static string s = "asm say string";
void F() {
    asm say one;
    if (x) asm $"say {{two}} {x}";
    asm {
        say three
        # a comment
        title @s times 0 1 2
        tellraw @a {"text":"} four"}
    }
    asm $say $(five)
}
'''
        self.assertEqual([(4, 'say one'), (5, 'say {two} {x}'), (7, 'say three'), (10, 'tellraw @a {"text":"} four"}'), (12, '$say $(five)')],
                         self.found(source))

    def test_reason_excuses(self):
        self.assertEqual([], self.found('asm say a;  // asm: because\n'))
        self.assertEqual([], self.found('// asm: because\nasm {\n  say a\n  say b\n}\n'))
        self.assertEqual([(2, 'say b')], self.found('// asm:\nasm say b;\n'))          # no reason given

    def test_commands_without_an_api(self):
        for command in ['title @s times 0 40 10', 'rotate @s ~5 ~', 'spreadplayers 0 0 1 9 false @a', 'forceload add 0 0', 'loot give @s loot a:b',
                        'fill ~ ~ ~ ~1 ~1 ~1 air replace #minecraft:leaves', 'setblock ~ ~ ~ air destroy', 'attribute @s minecraft:jump_strength base set 0',
                        'attribute @s minecraft:max_health base set 40', 'execute as @a run rotate @s ~5 ~', 'item replace entity @s enderchest.1 with air']:
            self.assertIsNone(asm_check.advice(command), command)

    def test_advice(self):
        for command, word in [('execute as @a at @s run playsound a:b master @s', 'Sound.PlayTo'), ('scoreboard players add @s mana 1', '[Score]'),
                              ('execute as @p at @s anchored eyes positioned ^ ^ ^5 run tag @s add x', 'Ray.Cast'), ('/give @p apple', 'p.Give'),
                              ('execute if score a b matches 1 run say hi', 'a plain if'), ('execute store result score a b run data get entity @s Pos[0]', 'm.Result'),
                              ('scoreboard objectives add shop trigger', '[OnTrigger'), ('tellraw @a {text:"a",click_event:{}}', 'new Button')]:
            self.assertIn(word, asm_check.advice(command), command)

    def test_hook_lists_only_what_the_edit_wrote(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'a.mcs')
            with open(path, 'w', encoding='utf-8') as f:
                f.write('asm say old;\nasm {\n    kill @e[tag=new]\n}\n')
            edit = check('--hook', {'tool_input': {'file_path': path, 'old_string': 'x', 'new_string': '    kill @e[tag=new]'}})
            self.assertIn('line 3', edit)
            self.assertNotIn('say old', edit)
            self.assertIn('say old', check('--hook', {'tool_input': {'file_path': path, 'content': '…'}}))
            self.assertEqual('', check('--hook', {'tool_input': {'file_path': path, 'old_string': 'x', 'new_string': 'int y = 1;'}}))
            self.assertEqual('', check('--hook', {'tool_input': {'file_path': os.path.join(tmp, 'a.txt'), 'content': 'asm say a'}}))
            self.assertIn('mcs skill', check('--session', {'cwd': tmp}))
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual('', check('--session', {'cwd': tmp}))

    def test_unfinished_source(self):
        for source in ['asm', 'asm {', 'asm $"say {x', 'string s = "', '/* asm say', 'x$', "'", '$']:
            asm_check.findings(source)


if __name__ == '__main__':
    unittest.main()
