"""The rules that turn asm into MC# (mcs/convertAsm). Run by tests/run.py.

RULES: a command and the code it becomes, or None when it has to stay asm. The converted program must also behave the same in the
simulator: the converter compares the commands, this compares what they do."""
import os
import subprocess

import lsp

RULES = [
    ('setblock ~ ~1 ~ stone', 'm.SetBlock("stone", Position.Here.Offset(0, 1, 0));'),
    ('setblock 1 2 -3 minecraft:oak_stairs[facing=east]', 'm.SetBlock("minecraft:oak_stairs[facing=east]", new Position(1, 2, -3));'),
    ('setblock ^ ^ ^2 stone', None),
    ('setblock ~ 5 ~ stone', None),
    ('setblock 1 2 3 stone destroy', None),
    ('setblock 1 2 3 chest{Items:[]}', None),
    ('fill 0 0 0 5 5 5 stone', 'm.FillBlock("stone", new Position(0, 0, 0), new Position(5, 5, 5));'),
    ('fill 0 0 0 5 5 5 air replace stone', 'new Region(new Position(0, 0, 0), new Position(5, 5, 5)).Replace("stone", "air");'),
    ('fill 0 0 0 5 5 5 air replace #logs', None),
    ('fill 0 0 0 5 5 5 stone hollow', None),
    ('clone 0 0 0 5 5 5 10 10 10', 'new Region(new Position(0, 0, 0), new Position(5, 5, 5)).Clone(new Position(10, 10, 10));'),
    ('kill @e[type=zombie,tag=x]', 'foreach (var e in Entities.All<Entity>("type=zombie,tag=x")) e.Kill();'),
    ('tag @s add foo', 'Entities.Self<Entity>().AddTag("foo");'),
    ('tag @a[tag=old] remove foo', 'Player.WithTag("old").RemoveTag("foo");'),
    ('tag @e[type=pig] add foo', 'foreach (var e in Entities.All<Entity>("type=pig")) e.AddTag("foo");'),
    ('tp @s ~ ~.5 ~', 'Entities.Self<Entity>().Teleport(Position.Here.Offset(0, 0.5f, 0));'),
    ('tp 0.50 64 -3', 'Entities.Self<Entity>().Teleport(new Position(0.50f, 64, -3));'),
    ('teleport @a 0 64 0', 'Player.All.Teleport(new Position(0, 64, 0));'),
    ('tp @s 0 64 0 90 0', None),
    ('tp Steve 0 64 0', None),
    ('damage @s 5', 'Entities.Self<Entity>().Damage(5);'),
    ('damage @p 5 minecraft:magic', 'Player.Nearest.Damage(5, "minecraft:magic");'),
    ('weather clear', 'World.Weather = Weather.Clear;'),
    ('weather rain 600', 'World.SetWeather(Weather.Rain, 30);'),
    ('weather thunder 1d', 'World.SetWeather(Weather.Thunder, 1200);'),
    ('weather rain 30', None),
    ('time set 1000', 'World.SetTime(1000);'),
    ('time add 1d', 'World.AddTime(24000);'),
    ('time set day', None),
    ('difficulty hard', 'World.Difficulty = Difficulty.Hard;'),
    ('gamerule keepInventory true', 'World.GameRule("keepInventory", true);'),
    ('gamerule random_tick_speed 3', 'World.GameRule("random_tick_speed", 3);'),
    ('worldborder set 100', 'World.SetBorder(100);'),
    ('worldborder set 100 5', None),                 # seconds, but ticks from 1.21.11
    ('worldborder center 1 2.5', 'World.SetBorderCenter(1, 2.5f);'),
    ('gamemode creative', 'Player.Self.GameMode = GameMode.Creative;'),
    ('gamemode survival @a', 'Player.All.GameMode = GameMode.Survival;'),
    ('give @p diamond', 'Player.Nearest.Give("diamond");'),
    ('give @s minecraft:diamond 3', 'Player.Self.Give("minecraft:diamond", 3);'),
    ('give @s diamond_sword[damage=3]', None),
    ('clear @a', 'Player.All.ClearInventory();'),
    ('clear @s diamond 3', 'Player.Self.ClearItem("diamond", 3);'),
    ('xp add @s 5 levels', 'Player.Self.AddLevels(5);'),
    ('experience add @a 5', 'Player.All.AddXp(5);'),
    ('spawnpoint @s 1 2 3', 'Player.Self.SetSpawn(new Position(1, 2, 3));'),
    ('effect give @a speed 10', 'Player.All.Effect("speed", 10);'),
    ('effect give @s minecraft:speed 10 1 true', 'Entities.Self<Entity>().Effect("minecraft:speed", 10, 1, true);'),
    ('effect give @s speed', None),
    ('effect give @s speed infinite', None),
    ('effect clear @s', 'Entities.Self<Entity>().ClearEffects();'),
    ('effect clear @a speed', 'Player.All.ClearEffect("speed");'),
    ('playsound entity.pig.ambient master @a', 'Sound.Play("entity.pig.ambient", Position.Here, 1, 1, SoundSource.Master);'),
    ('playsound entity.pig.ambient block @a 1 2 3 1 .5', 'Sound.Play("entity.pig.ambient", new Position(1, 2, 3), 1, 0.5f, SoundSource.Block);'),
    ('playsound entity.pig.ambient master @s ~ ~ ~', None),
    ('stopsound @a', 'Sound.Stop(Player.All);'),
    ('stopsound @s * entity.pig.ambient', 'Sound.Stop(Player.Self, "entity.pig.ambient");'),
    ('particle flame ~ ~ ~ 0 0 0 0 1', 'Particle.Spawn("flame", Position.Here, 1, 0);'),
    ('particle flame ~ ~1 ~ 0.5 .5 0.5 0.1 10 force', 'Particle.Spawn("flame", Position.Here.Offset(0, 1, 0), 0.5f, 0.5f, 0.5f, 10, 0.1f, true);'),
    ('particle flame ~ ~ ~', None),
    ('function other:thing', 'm.Call("other:thing");'),
    ('tellraw @a {"text":"Hi \\"you\\"","color":"red"}', 'Player.All.SendMessage(new Text("Hi \\"you\\"") { Color = Color.Red });'),
    ('tellraw @s ["a",{"text":"b","bold":true}]', 'Player.Self.SendMessage("a", new Text("b") { Bold = true });'),
    ('tellraw @a {"selector":"@s"}', None),
    ('title @a actionbar "hi"', 'Player.All.ActionBar("hi");'),
    ('title @a title "hi"', None),                   # the API also sets the subtitle
    ('execute as @a run kill @s', None),
    ('say hi', None),
    ('scoreboard players add @s x 1', None),
    ('summon zombie ~ ~ ~', None),
]

BEHAVIOUR = '''use PlayerLib;
use EntityLib;
static int n;
// @do 0 join Steve
// @do 0 join Alex
public static void Main() {
    SpawnEntity("zombie", new Position(0, 5, 0), 3);
    SpawnEntity("pig", new Position(1, 5, 1), 2);
    asm {
        tag @e[type=pig] add keep
        kill @e[type=zombie]        // all of them
        tag @a add old
        tp @a 10 64 0.5
        give @a diamond 2
        time set 1000
    }
    n = Entities.Count<Entity>("tag=keep");
    m.Console.WriteLine($"{n} kept, {Entities.Count<Entity>("type=zombie")} zombies, {Entities.Count<Player>("tag=old,x=10,y=64,z=0.5,distance=..1")} players");
    foreach (var p in Entities.All<Player>()) { if (p.HasTag("old")) asm tag @s remove old; else asm say never; m.Console.WriteLine($"{p.CountItem("diamond")}"); }
    m.Console.WriteLine($"{Entities.Count<Player>("tag=old")}");
}
'''


def apply(text, edits):
    lines = text.split('\n')

    def at(p):
        return sum(len(l) + 1 for l in lines[:p['line']]) + p['character']
    for e in sorted(edits, key=lambda e: at(e['range']['start']), reverse=True):
        text = text[:at(e['range']['start'])] + e['text'] + text[at(e['range']['end']):]
    return text


def run(command, env, d):
    path = os.path.join(d, 'a.mcs')
    c = lsp.Client(command, env)

    def convert(text, **more):
        c.open(path, text)
        r = c.ask('mcs/convertAsm', textDocument={'uri': lsp.uri(path)}, **more)
        assert r['error'] is None, r
        return apply(text, r['edits']), r

    # ---- every rule, one method each
    text = ''.join(f'static void F{i}() {{\n    asm {{\n        {asm}\n    }}\n}}\n' for i, (asm, _) in enumerate(RULES))
    result, r = convert(text)
    bad = []
    for i, (asm, want) in enumerate(RULES):
        got = result.split(f'static void F{i}() {{\n    ')[1].split('\n}\n')[0]
        if got.startswith('asm'):
            got = None
        if got != want:
            bad.append(f'{asm}\n  expected {want}\n  got      {got}')
    assert not bad, '\n'.join(bad)
    assert r['converted'] == sum(want is not None for _, want in RULES), r['converted']
    again, r = convert(result)
    assert again == result and not r['edits'], again        # nothing is left to do, and the result compiles

    # ---- the same behaviour in the simulator
    outputs = []
    result, r = convert(BEHAVIOUR)
    assert r['converted'] == 7, result
    for name, source in (('before', BEHAVIOUR), ('after', result)):
        file = os.path.join(d, name + '.mcs')
        open(file, 'w', encoding='utf-8').write(source)
        said = subprocess.run(command + ['run', file, '-o', os.path.join(d, 'out'), '-n', 'x'], env=env, capture_output=True, text=True, encoding='utf-8')
        assert said.returncode == 0, said.stdout + said.stderr
        outputs.append([l.replace('minecraft:', '') for l in said.stdout.splitlines() if l.startswith('[t') and '> kill' not in l])       # kill @e[…] is logged once, foreach once per entity
    assert outputs[0] == outputs[1] and any('2 kept, 0 zombies, 2 players' in l for l in outputs[0]), outputs

    # ---- the shape of the code: comments, what stays asm, places without braces, reasons, and one asm at a position
    source = '''use PlayerLib;
[Tick] static void T() {
    // note
    asm {
        weather clear   // sun

        // two that stay
        say a
        say b
        time set 1
    }
    if (true) asm {
        weather clear
        say {c}
    }
    else asm weather clear
    asm time set 2;  // asm: wanted
    // asm: also wanted
    asm time set 3;
    asm $"time set {4}";
    asm time set 5; asm time set 6;
}
asm time set 7;
'''.replace('\n', '\r\n')
    result, r = convert(source)
    assert result.replace('\r\n', '\n') == '''use PlayerLib;
use WorldLib;
[Tick] static void T() {
    // note
    World.Weather = Weather.Clear; // sun
    // two that stay
    asm {
        say a
        say b
    }
    World.SetTime(1);
    if (true) {
        World.Weather = Weather.Clear;
        asm {
            say {c}
        }
    }
    else World.Weather = Weather.Clear;
    asm time set 2;  // asm: wanted
    // asm: also wanted
    asm time set 3;
    asm $"time set {4}";
    World.SetTime(5); World.SetTime(6);
}
asm time set 7;
''', result
    line = source.split('\r\n').index('    asm time set 5; asm time set 6;')
    result, r = convert(source, position={'line': line, 'character': 22})
    assert r['converted'] == 1 and '    asm time set 5; World.SetTime(6);' in result, result

    # ---- the part of an #if that is left out, code after the end of a block, and a reason in another spelling
    source = '''#define DEBUG
use EntityLib;
static void F(int a) {
#if FULL
    if (a > 1) asm {
        kill @s
        say a
    }
#endif
    asm time set 3;
    asm {
        time set 4 // four
    } int b = 5;
    asm {
        time set 5 //asm: wanted
    }
}
'''
    result, r = convert(source)
    assert result == source.replace('use EntityLib;\n', 'use EntityLib;\nuse WorldLib;\n').replace('asm time set 3;', 'World.SetTime(3);') \
        .replace('asm {\n        time set 4 // four\n    } int', 'World.SetTime(4); // four\n     int'), result

    # ---- numbered names elsewhere in the program move, which is no difference
    source = 'use PlayerLib;\nstatic void F() { asm kill @e[type=cow]; }\nstatic void G(int x) { var p = Entities.Nearest<Pig>(Position.Here, 10); if (x > 1) p.Kill(); p.AddTag("a"); }\n[Entity("pig")] public partial class Pig : EntityObject { }\n[Tick] static void T() { G(2); }\n'
    result, r = convert(source)
    assert r['converted'] == 1, result

    # ---- names of the program that are in the way, and programs with errors
    taken = 'static int World; static void F() { foreach (var e in Entities.All<Pig>()) { asm kill @e[type=cow]; asm time set 5; asm setblock ~ ~ ~ stone; } }\n[Entity("pig")] partial class Pig : EntityObject { }\n'
    result, r = convert(taken)
    assert r['converted'] == 1 and 'm.SetBlock("stone", Position.Here);' in result, result
    c.open(path, 'static void F() { asm kill @s; int x = "a"; }')
    r = c.ask('mcs/convertAsm', textDocument={'uri': lsp.uri(path)})
    assert not r['edits'] and 'CS0029' in r['error'], r
    c.stop()
