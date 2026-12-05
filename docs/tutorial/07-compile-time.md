# 7. Compile-time code

No need to type many similar commands or generate them with outside scripts. MC# unrolls loops and branches **at compile time**. The key question: **"does this value go in as a constant, or become a macro?"**

## One rule

For `{x}` in `asm $"…{x}…"`:

| if `x` is | the result | versions |
|---|---|---|
| a compile-time constant | inserted as text → an ordinary command | all |
| a run-time value (score, computed) | a function macro line | 1.20.2+ |

Compile-time constants are literals, `const`s, `[Inline]` parameters given constants, `Unroll`/table loop variables, and computations of only these.

**A `string` is always a compile-time constant.** Run-time strings are the separate type `NString`, and passing one to a `string` parameter is a type error. So a `string` parameter in a command **never** makes a macro.

## Example: switching off 8 lamps

Instead of writing eight nearly equal `fill` lines:

[`examples/t07_inline.mcs`](examples/t07_inline.mcs):

```csharp
static readonly int[] LampX = { 3, 7, 11, 15, 19, 23, 27, 31 };

[Inline] static void Lamp(int x, bool on)
{
    string block = on ? "sea_lantern" : "gray_stained_glass";
    asm $"fill {x} 70 10 {x} 70 12 minecraft:{block}";
}

public static void Main()
{
    foreach (int x in LampX) Lamp(x, false);
}
```

Output (the same on every version):

```
[t0] > fill 3 70 10 3 70 12 minecraft:gray_stained_glass
[t0] > fill 7 70 10 7 70 12 minecraft:gray_stained_glass
[t0] > fill 11 70 10 11 70 12 minecraft:gray_stained_glass
[t0] > fill 15 70 10 15 70 12 minecraft:gray_stained_glass
[t0] > fill 19 70 10 19 70 12 minecraft:gray_stained_glass
[t0] > fill 23 70 10 23 70 12 minecraft:gray_stained_glass
[t0] > fill 27 70 10 27 70 12 minecraft:gray_stained_glass
[t0] > fill 31 70 10 31 70 12 minecraft:gray_stained_glass
```

What happened:

1. A `static readonly` array is a **table**; `foreach` copies the body for each element.
2. An `[Inline]` method becomes no function: its body is copied to the call.
3. `x` and `on` are constants, so `on ? … : …` is resolved at compile time and `block` is a constant.
4. Eight commands come out, **without macros**. Nothing else goes into the datapack.

## Seeing the generated commands

The `>` lines of the simulator are the commands run. As files:

```sh
mcs t07_inline.mcs -o out/t07 --mc 1.21.4        # one version, one layer
cat out/t07/data/t07_inline/function/main.mcfunction
```

Macro lines start with `$`. No `$` means the value went in as a constant.

## Constant and run-time arguments

```csharp
[Inline] static void G(int x) { asm $"say {x}"; if (x > 3) asm say big; }

G(5);                  // → say 5 / say big            (the if is gone)
G(m.Random(0, 9));     // → say through a macro, the if checked at run time
```

## Loop tools

| Tool | Use |
|---|---|
| `foreach (int i in Unroll.Range(0, 8))` | copy the body for 0–7 |
| `foreach (var v in table)` | copy the body per element |
| `Tbl[2]` (constant index) | a constant |
| `Tbl[i]` (run-time index) | read from storage with a macro (1.20.2+) |

Fractions are computed at compile time too: `{i * 0.25f}` → `0`, `0.25`, `0.5`, … ([chapter 4](04-decimals.md)).

## Summary

- A constant `{x}` goes in as is, a run-time value becomes a macro. `string` is always constant.
- Make repetitive commands with tables + `foreach` + `[Inline]`.
- Specification: [13 Compile-time evaluation](../spec.md#13-compile-time-evaluation)

Next: [8. Testing and debugging](08-testing.md)
