# 11. Fast datapacks

A datapack costs **the number of commands it runs**. A server that needs more than one tick (50 ms) for them lags.

## Example

[`examples/t11_speed.mcs`](examples/t11_speed.mcs):

```csharp
static int[] table = new int[8];
static int total;

public static void Main()
{
    for (int i = 0; i < 8; i++) table[i] = i * i;   // run-time index: a lookup tree
    total = table[7];                               // constant index: one command
    for (int i = 0; i < 8; i++)
    {
        int v = table[i];                           // read once, use twice
        if (v % 2 == 0) total += v;
        else total -= v;
    }
    m.Console.WriteLine($"total = {total}");
}
```

Output:

```
[t0] total = 21
```

## What is expensive

| Code | Cost |
|---|---|
| `a + b`, `a += 1` | 1–2 commands |
| `table[7]` (constant index) | 1 command |
| `table[i]` (run-time index) | a tree of lookup functions; a few more commands each time the length doubles |
| `/`, `%` | one command (C# division: one `compute` on 26.3+, several sign-fixing commands before) |
| recursive call | saving and restoring variables (storage access) |
| `NString`, `NArray` | storage access; macros for run-time indexes |
| entity `foreach`, selectors | repeats per entity |

## In practice

1. **Read an element once** into a local.
2. **Spread** big computations over ticks with `Wait(1)`.
3. In `[Tick]`, work **only when needed**: `if (ticks % 20 != 0) return;`.
4. Keep the default floor division in hot code; C# division (`#/`, `[CSharpDivision]`) costs more.
5. Compute fixed values at compile time with `[Inline]` and `Unroll` ([chapter 7](07-compile-time.md)).
6. If you can install it, [mcs.jar](../runtime.md) runs compute-only functions in Java.

## The compiler's optimizer

By default the compiler removes temporary score copies, `if` flags and function calls in loops. Results are the same, with fewer commands. If a datapack misbehaves and you suspect the optimizer, build with `-O0` and compare.

```sh
mcs t11_speed.mcs -o out/plain -O0
```

## Measuring

- In game: `/debug start` → `/debug stop`, or `/mcs profile start <ns>` of mcs.jar.
- Command limit: `gamerule maxCommandChainLength` (`max_command_sequence_length` on 26.x). Commands beyond it are **silently dropped**.

Next: [12. Later, over time, and in a place](12-later.md)
