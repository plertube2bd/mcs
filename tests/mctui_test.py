#!/usr/bin/env python3
"""Tests for tools/mctui (the 3D text-mode debugger): python3 tests/mctui_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tools'))
from mctui.cli import VClock, run_script            # noqa: E402
from mctui.events import Key, Mouse                  # noqa: E402
from mctui.game import DEFAULT_MODULES, Game         # noqa: E402
from mctui.rays import trace                         # noqa: E402
from mctui.terminal import Parser                    # noqa: E402
from mctui.world import World, pack, unpack          # noqa: E402


def game(**kw):
    g = Game(clock=VClock(), size=(80, 24), **kw)
    g.start(DEFAULT_MODULES)
    return g


def keys(data):
    return [repr(e) for e in Parser().feed(data)]


class ParserTest(unittest.TestCase):
    def test_plain_and_ctrl(self):
        p = Parser()
        ev = p.feed(b'wA/ \r\x7f\x03')
        self.assertEqual([e.name for e in ev], ['w', 'a', '/', 'space', 'enter', 'backspace', 'ctrl+c'])
        self.assertEqual(ev[1].char, 'A')

    def test_escape_needs_flush(self):
        p = Parser()
        self.assertEqual(p.feed(b'\x1b'), [])
        self.assertEqual([e.name for e in p.flush()], ['esc'])

    def test_arrows_function_keys(self):
        ev = Parser().feed(b'\x1b[A\x1b[1;5C\x1bOR\x1b[13~\x1b[15~\x1b[3~')
        self.assertEqual([e.name for e in ev], ['up', 'ctrl+right', 'f3', 'f3', 'f5', 'delete'])

    def test_utf8_split_across_reads(self):
        p = Parser()
        a = p.feed('한'.encode()[:2])
        b = p.feed('한'.encode()[2:])
        self.assertEqual(a, [])
        self.assertEqual(b[0].char, '한')

    def test_mouse_sgr(self):
        ev = Parser().feed(b'\x1b[<0;10;5M\x1b[<0;10;5m\x1b[<2;3;4M\x1b[<35;7;8M\x1b[<64;1;1M\x1b[<65;1;1M\x1b[<32;9;9M')
        got = [(e.kind, e.button, e.x, e.y) for e in ev]
        self.assertEqual(got, [('press', 'left', 9, 4), ('release', 'left', 9, 4), ('press', 'right', 2, 3),
                               ('move', '', 6, 7), ('wheel', 'up', 0, 0), ('wheel', 'down', 0, 0), ('drag', 'left', 8, 8)])

    def test_kitty(self):
        ev = Parser().feed(b'\x1b[119;1:1u\x1b[119;1:3u\x1b[97;2;65u\x1b[27u\x1b[99;5u\x1b[1;1:3A')
        self.assertEqual([(e.name, e.kind) for e in ev],
                         [('w', 'press'), ('w', 'release'), ('a', 'press'), ('esc', 'press'), ('ctrl+c', 'press'), ('up', 'release')])
        self.assertEqual(ev[2].char, 'A')


class WorldTest(unittest.TestCase):
    def test_pack(self):
        for p in [(0, 0, 0), (-5, 63, 7), (30000000, -64, -30000000), (12, 319, 1)]:
            self.assertEqual(unpack(pack(*p)), p)

    def test_sparse(self):
        w = World()
        self.assertEqual(w.get(0, 63, 0), 'minecraft:grass_block')
        self.assertEqual(w.get(0, 64, 0), 'minecraft:air')
        self.assertTrue(w.set(0, 64, 0, 'stone'))
        self.assertFalse(w.set(0, 64, 0, 'minecraft:stone[x=1]'))
        self.assertEqual(len(w.changes), 1)
        w.set(0, 64, 0, 'air')
        self.assertEqual(len(w.changes), 0)                 # back to generated terrain: nothing stored
        w.set(0, 63, 0, 'air')
        self.assertEqual(len(w.changes), 1)                 # digging down is a change
        self.assertEqual(w.get(0, 62, 0), 'minecraft:dirt')
        self.assertEqual(w.get(0, -64, 0), 'minecraft:bedrock')

    def test_trace(self):
        w = World()
        t = trace(w, 0.5, 65.62, 0.5, 0, -1, 0, 50)
        self.assertEqual((t[1], t[2], t[3]), (0, 63, 0))
        self.assertIsNone(trace(w, 0.5, 65.62, 0.5, 0, 1, 0, 50))
        w.set(3, 65, 0, 'stone')
        t = trace(w, 0.5, 65.62, 0.5, 1, 0, 0, 50)
        self.assertEqual((t[1], t[2], t[3], t[4], t[5]), (3, 65, 0, 0, 1))
        w.set(0, 63, 0, 'air')                              # a hole: the ray goes down to the next layer
        t = trace(w, 0.5, 65.62, 0.5, 0, -1, 0, 50)
        self.assertEqual((t[1], t[2], t[3]), (0, 62, 0))


class GameTest(unittest.TestCase):
    def setUp(self):
        self.g = game()

    def out(self, script):
        return run_script(self.g, script)

    def test_nobody_enters_by_themselves(self):
        self.assertIsNone(self.g.player)
        self.out('tick 20; key w')
        self.assertIsNone(self.g.player)
        self.out('hello there')                             # plain chat before /join
        self.assertTrue(any('/join' in l[1] for l in self.g.chat_lines))

    def test_join_leave(self):
        self.out('/join Alex; tick 1')
        self.assertEqual(self.g.player.name, 'Alex')
        self.out('/join Bob')
        self.assertEqual(self.g.player.name, 'Alex')
        self.out('/leave')
        self.assertIsNone(self.g.player)

    def test_commands(self):
        self.out('/join A; /setblock 1 64 1 stone; /fill 0 70 0 2 70 2 glass; /summon zombie 3 64 3')
        w = self.g.world
        self.assertEqual(w.get(1, 64, 1), 'minecraft:stone')
        self.assertEqual(w.get(2, 70, 2), 'minecraft:glass')
        self.out('/fill 0 0 0 100 100 100 stone')
        self.assertTrue(any('Too many blocks' in l[1] for l in self.g.chat_lines))
        o = self.out('/execute if block 1 64 1 stone run say yes; /execute unless block 1 64 1 stone run say no; log 4')
        self.assertTrue(any('yes' in l for l in o))
        self.assertFalse(any(l.endswith('no') for l in o))
        self.out('/execute positioned 1 63 1 if block ~ ~1 ~ stone run say rel')
        self.assertTrue(any('rel' in l[1] for l in self.g.chat_lines))

    def test_tick_rate(self):
        self.assertEqual(self.g.tps, 20)
        self.out('/tick rate 100; /tick freeze; tick 5')
        self.assertEqual(self.g.sim.tick, 0)
        self.out('/tick step 3; tick 3')
        self.assertEqual(self.g.sim.tick, 3)
        self.out('/tick unfreeze; tick 4')
        self.assertEqual(self.g.sim.tick, 7)
        self.out('/tick rate 0')
        self.assertEqual(self.g.tps, 100)

    def test_movement_and_gravity(self):
        self.out('/join A; tick 1')
        p = self.g.player
        z0 = p.data['Pos'][2]
        self.out('key w; tick 10')
        self.assertGreater(p.data['Pos'][2], z0 + 0.5)       # yaw 0 faces south (+z)
        self.out('/tp A 0 80 0; tick 60')
        self.assertAlmostEqual(p.data['Pos'][1], 64.0, places=2)   # landed on the grass
        self.out('key space; tick 3')
        self.assertGreater(p.data['Pos'][1], 64.0)

    def test_collision(self):
        self.out('/join A; /fill -3 64 3 3 66 3 stone; /tp A 0.5 64 0.5 0 0; key w; tick 40')
        self.assertLess(self.g.player.data['Pos'][2], 2.75)

    def test_break_place(self):
        self.out('/join A; /gamemode creative; /tp A 0.5 64 0.5 0 90; tick 2')   # looking straight down (flying: does not fall into the hole)
        self.out('mouse press left; tick 1')
        self.assertEqual(self.g.world.get(0, 63, 0), 'minecraft:air')
        self.out('mouse press right; tick 1')
        self.assertEqual(self.g.world.get(0, 63, 0), 'minecraft:stone')

    def test_chat_and_escape(self):
        self.out('/join A')
        self.out('key t; type /say hi; enter')
        self.assertFalse(self.g.chat_open)
        self.assertTrue(any('hi' in l[1] for l in self.g.chat_lines))
        self.out('key esc')
        self.assertTrue(self.g.paused)
        t = self.g.sim.tick
        self.out('tick 5')
        self.assertEqual(self.g.sim.tick, t)
        self.out('key esc; tick 2')
        self.assertFalse(self.g.paused)

    def test_modules_plug_in_and_out(self):
        self.assertIsNone(self.g.load_module('example_hello'))
        self.out('/join A; /hello')
        self.assertTrue(any('Hello A' in l[1] for l in self.g.chat_lines))
        self.out('/boom')
        self.assertTrue(any('BOOM' in l[1] for l in self.g.chat_lines))
        self.assertIsNone(self.g.unload_module('example_hello'))
        self.assertNotIn('hello', self.g.commands)
        self.assertNotIn('boom', self.g.sim.hooks)
        self.assertNotIn('g', [b[0] for b in self.g.bindings])
        self.assertIsNotNone(self.g.load_module('does_not_exist'))

    def test_runtime_mode(self):
        self.out('/mcs vars')
        self.assertTrue(any('Unknown' in l[1] or '> mcs' in l[1] for l in self.g.chat_lines))
        self.out('/runtime on; /mcs set $x t 5; /mcs get $x t; /mcs watch $x t; /scoreboard players add $x t 1; tick 1')
        self.assertEqual(self.g.sim.scores[('$x', 't')], 6)
        self.assertTrue(any('[watch]' in l[1] for l in self.g.chat_lines))
        self.assertTrue(self.g.sim.runtime)

    def test_kitty_shifted_key_is_released(self):
        # typing "S" (shift+s) in chat, then walking: the release comes as shift+s without text
        self.g.kitty = True
        p = Parser()
        for ev in p.feed(b'\x1b[115;2;83u\x1b[115;2:3u\x1b[119;1:1u'):
            self.g.handle(ev)
        self.assertFalse(self.g.is_down('s'))
        self.assertTrue(self.g.is_down('w'))
        for ev in p.feed(b'\x1b[119;1:3u'):
            self.g.handle(ev)
        self.assertFalse(self.g.is_down('w'))
        self.out('/join A; key t; tick 1')
        self.assertEqual(self.g.keys_down, {})                 # opening the chat forgets held keys

    def test_creative_fly_down(self):
        self.out('/join A; /gamemode creative; /tp A 0.5 80 0.5; key c; tick 5')
        self.assertLess(self.g.player.data['Pos'][1], 79.5)
        self.out('key c up; /tp A 0.5 80 0.5')
        self.g.kitty = True
        for ev in Parser().feed(b'\x1b[57441;2:1u'):          # Shift pressed (kitty protocol)
            self.g.handle(ev)
        self.out('tick 5')
        self.assertLess(self.g.player.data['Pos'][1], 79.5)

    def test_mcs_without_the_mod(self):
        self.out('/mcs vars')
        self.assertTrue(any('not installed' in l[1] for l in self.g.chat_lines))
        self.out('/runtime on')
        self.assertFalse(any('already exists' in l[1] for l in self.g.chat_lines))

    def test_each_module_can_be_left_out(self):
        script = ('/join A; /runtime on; /scoreboard objectives add t dummy; /mcs watch $x t; key f3; key f4; key f1; key t; type hi; enter; '
                  'key esc; frame; key esc; mouse move 5 5; mouse move 9 7; mouse press left; mouse wheel up; key w; key f; key j; tick 5; frame')
        for name in DEFAULT_MODULES:
            g = Game(clock=VClock(), size=(80, 24))
            g.start([m for m in DEFAULT_MODULES if m != name])
            run_script(g, script)
            bad = [l[1] for l in g.chat_lines if 'module error' in l[1]]
            self.assertEqual(bad, [], f'without {name}')

    def test_every_frame_renders(self):
        for s in ('frame', '/join A; /fill 2 64 2 5 66 5 stone; /tp A 0 64 0 -45 0; tick 1; frame', 'key f3; key f4; frame; key esc; frame'):
            self.assertTrue(self.out(s))


if __name__ == '__main__':
    unittest.main()
