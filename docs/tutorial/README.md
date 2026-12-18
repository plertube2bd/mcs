# MC# tutorial

A course for people who know a little C# and have typed a Minecraft command or two. Read it in order and you will use MC# without wondering "it builds, but does it do the right thing in game?".

**Every example in this tutorial is a test.** They are in [`examples/`](examples/), and `python3 tests/run.py` runs them each time. To run one yourself:

```sh
mcs run docs/tutorial/examples/t01_hello.mcs
```

| Chapter | You learn | Questions it answers |
|---|---|---|
| [1. Your first datapack](01-first-pack.md) | install, build, `mcs run`, put it in a world | Can I see the result without starting the game? |
| [2. Variables and lifetimes](02-variables.md) | locals, statics, `/reload`, grouping names | Is a static's initial value written again on `/reload`? Can names collide? |
| [3. Execution order](03-order.md) | ticks, events, checking order | How do I know the check happens before the reset? |
| [4. Fractions](04-decimals.md) | `Milli`, `Q16`, fractions in commands, trigonometry | Do I need Python to precompute camera shake? |
| [5. Classes and objects](05-classes.md) | classes, references, `NArray` fields | May a method change an array inside an object? |
| [6. Who runs it, and where](06-context.md) | `@s`, position, events, `Wait()`, `Execute` | Where does `Sound.PlayTo` play? How do I run something per player from `Main()`? |
| [7. Compile-time code](07-compile-time.md) | `[Inline]`, `Unroll`, tables | Does a string argument become a constant or a macro? |
| [8. Testing and debugging](08-testing.md) | the simulator, scripted players, reading output | Can score logic be tested outside the game? |
| [9. Waiting per entity](09-waiting.md) | `Wait()` per player or mob, cooldowns | Do timers mix when several players use a skill at once? |
| [10. Updating and removing](10-update.md) | `[Upgrade]`, `/mcs remove` | How do I change the format of saved values, or remove the pack cleanly? |
| [11. Fast datapacks](11-speed.md) | command cost, the optimizer, measuring | Why does it lag, and what should I change? |
| [12. Later, over time, and in a place](12-later.md) | `Timer`, `Cooldown`, `Tween`, `Zone`, remembered locals | How do I run something in 5 seconds with this call's values? How do I know who entered a room? |

## After the tutorial

- Exact rules → [language specification](../spec.md)
- Parameters, defaults and enum values → [API reference](../api.md) (generated from the compiler)
- Using the libraries → [library reference](../libraries.md)
- List of features → [language guide](../language.md)
- Programs to copy → [cookbook](../cookbook/README.md)
- 한국어 → [튜토리얼](../ko/tutorial/README.md)
