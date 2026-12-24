# 4. Fractions

A scoreboard stores integers only. MC# represents fractions as integers times a scale (fixed point), in two types.

| Type | Stored as | Precision | Range | Use for |
|---|---|---|---|---|
| `Milli` | value × 1000 | 0.001 (decimal) | ±2147483 | money, health, distances: exact decimals |
| `Q16` | value × 65536 | 1/65536 (binary) | ±32768 | angles, trigonometry, physics |

```csharp
Milli price = 2.5f;      // Milli literals take an f
Q16 angle = 0.5;         // Q16 literals are written plainly
```

`float` and `double` work as the same types, but they are old names and give a warning.

## Arithmetic

The start of [`examples/t04_decimals.mcs`](examples/t04_decimals.mcs):

```csharp
Milli price = 2.5f;
Milli total = price * 3;                  // 7.500
Q16 half = 0.5;
m.Console.WriteLine($"total={total} half={half} int={(int)total}");
```

```
[t0] total=7.500 half=0.50000 int=7
```

| Operation | Result |
|---|---|
| `+`, `-` | exact |
| `Milli * Milli` | rounded down to 0.001; no intermediate overflow when the result fits (`3000f * 2` → 6000) |
| `Milli / Milli` | truncated toward zero to 0.001; exact for divisors up to 2147.483 |
| `Q16 * Q16`, `Q16 / Q16` | the same, in units of 1/65536 |
| `(int)x` | truncated toward zero (`(int)-2.5f` → −2) |
| division by zero | `Milli` keeps the value, `Q16` saturates at the maximum |

> `Q16` is a binary fraction and cannot hold decimals like `0.15` exactly (0.15 → 0.1499939…). Use `Milli` for exact decimals.

## Fractions in commands

Put a fraction variable straight into `asm $"…"`. **No Python precomputation.**

```csharp
use MathLib;

static void Shake(int ticks)
{
    for (int t = 0; t < ticks; t++)
    {
        Q16 phase = (Q16)t * 1.7;
        Q16 yaw = Math.Sin(phase) * 0.8;      // -0.8 to 0.8 degrees
        Q16 pitch = Math.Cos(phase) * 0.4;
        asm $"execute as @a at @s run tp @s ~ ~ ~ ~{yaw} ~{pitch}";
        Wait(1);
    }
}
```

Output of `Shake(4)` (26.3):

```
[t0] > tp @s ~ ~ ~ ~0.0 ~0.399993896484375
[t1] > tp @s ~ ~ ~ ~0.7933197021484375 ~-0.051544189453125
[t2] > tp @s ~ ~ ~ ~-0.204437255859375 ~-0.3867340087890625
[t3] > tp @s ~ ~ ~ ~-0.7406768798828125 ~0.1511688232421875
```

- A new value is computed and put into the command every tick. `Math.Sin`, `Math.Cos`, `Math.Tan` take `Q16` radians.
- The long digits come from Minecraft treating fractions as Java `double`; `tp` accepts them.
- Putting a run-time value into a command needs a **function macro**, so this builds for 1.20.2+ only (`// @mc 1.20.2-26.4.1`). With 1.20.1 in the range:

```
t04_decimals.mcs(22,16): error MCS: [1.20.1] Runtime values here need function macros (1.20.2+). Use '#if MC_1_20_2_OR_GREATER', a constant, or raise the minimum target version.
```

### If the values are fixed: compute at compile time

Without macros, so on 1.20.1 too:

```csharp
[Inline] static void Step(int i) { asm $"execute as @a at @s run tp @s ~ ~ ~ ~{i * 0.25f} ~"; }

foreach (int i in Unroll.Range(0, 4)) Step(i);
// → tp … ~0 ~ / ~0.25 ~ / ~0.5 ~ / ~0.75 ~
```

`Unroll.Range` and `[Inline]` are covered in [chapter 7](07-compile-time.md).

## Summary

- `Milli` (with `f`) for exact decimals, `Q16` for angles and trigonometry.
- Fraction variables go straight into `asm $"…{x}…"` (run-time values: 1.20.2+).
- Specification: [7.1](../spec.md#71-numbers-and-booleans), [8.2 Milli](../spec.md#82-milli), [8.3 Q16](../spec.md#83-q16), [13.3](../spec.md#133-command-interpolation-asm-)

Next: [5. Classes and objects](05-classes.md)
