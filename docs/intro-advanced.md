# Minecraft# — technical overview

[한국어](ko/intro-advanced.md) · First time? Read the [introduction](intro.md).

## Overview

MC# is a DSL that compiles **a subset of C#** into `.mcfunction` datapacks.

| Item | Content |
|---|---|
| Front end | Roslyn: parsing, type checking and constant folding are the C# compiler's |
| Extra syntax | `use`, `new T : K x;`, `asm`, lowered to ordinary C# by a preprocessor (`--emit-csharp`) |
| Back end | Roslyn syntax trees and semantic model → mcfunction → command optimizer |
| Target | Minecraft Java **1.20.1 – 26.4.1**, branched per version, overlays, one datapack |
| Run-time dependency | none; vanilla commands only (optional runtime mod) |
| Build | .NET 8 SDK |
| License | MIT |

## Motivation

Mods have far more power at run time, but need a loader on clients and server and are hard to ship with a map. Datapacks are easy to ship but are assembly-level as a language: variables are scoreboards, locality is tags, control flow is split functions and `execute if`. MC# hides that substrate in a compiler: datapack deployment, statically typed authoring.

## Type mapping

| MC# | Representation |
|---|---|
| `int`, `bool` | scoreboard (`mcs.<ns>`) |
| `Milli`, `Q16` | fixed-point scores ×1000 and ×65536 |
| `string` | **compile-time constants only**; run-time strings are `NString` (NBT storage) |
| classes, structs, generics | fields flattened into scores; methods are functions; generics per type argument |
| `Entity`, entity classes | tags |
| `Position` | execute prefix |
| `T[]` | one score per element; run-time index by binary search over functions (a function macro for long arrays on 1.20.2+) |
| `static readonly` arrays | compile-time tables |
| `static` fields | `$static.<class path>.<field>`, initialized once, kept across reloads |

`/` and `%` on `int` are the scoreboard's floor division; `#/`, `[CSharpDivision]` or `"division": "csharp"` give C# results (sign fixes are added).

## Features

- **Control flow:** `if/else`, `while`, `for`, `do-while`, `switch`, `break`/`continue`, return values, `?:`, short-circuit `&&`/`||`, recursion
- **Entity classes and queries:** `[Entity] partial class P : EntityObject`, `Entities.All<T>`, `Nearest`, `Count`, `Spawn`
- **Compile-time metaprogramming:** `[Inline]`, `Unroll.Range`, array `foreach` expansion
- **Inline commands:** `asm`, `asm $"…"` (constants substituted, run-time values through function macros)
- **Events:** `[OnJoin]`, `[OnDeath]`, `[OnRightClick]`, `[OnTrigger]`, `[OnStat]` …
- **Waiting:** `Wait()` splits a method into continuations run by `/schedule`; in entity and player contexts each entity keeps its own state
- **Lifecycle:** `[Upgrade(n)]`, `<ns>:__uninstall`, `/mcs remove`
- **Entry points:** `Main()`, `[Load]`, `[Tick]`; every method is also `/function <ns>:<snake_case>`

## Optimizer

A pass over the generated commands (off with `-O0`): copy propagation and coalescing of temporaries, dead temporary removal, replacing `if` flags with the condition, inlining one-command functions (loop heads), saving only live temporaries around recursive calls, early exit in array lookup trees, dropping zero terms of fixed-point multiplication. It treats any command it does not understand as touching everything. Score values, output and world commands are unchanged; command counts and the shape of generated functions differ.

## Versions

The program is compiled separately for each **pack format group** in the range; equal results are merged and bundled with `pack.mcmeta` overlays. The compiler absorbs `functions/` → `function/`, attribute ID prefixes, renamed IDs, spawn chunk removal (1.21.9+) and macro availability. Code branches with `#if MC_<version>_OR_GREATER`. Block, item, entity and effect IDs are validated against each version's data.

## Checking without the game

Compile errors carry file, line and column. `mcs run` simulates scores (32-bit overflow, division), storage, macros, function order, `/schedule`, `/reload` and scripted players; `tests/run.py --real` compares it with real servers.

## Limits

| Limit | Reason |
|---|---|
| recursion costs saving and restoring per call | locals are static scores |
| object references fixed at compile time (no `null`) | objects are fixed sets of scores |
| `T[]` length is constant (`NArray<T>` otherwise) | scores are allocated up front |
| run-time attribute values need 1.20.2+ | function macros |
| static-method `Wait()` loses `@s` and position | `/schedule` runs as the server at world spawn |

## Source layout

| File | Role |
|---|---|
| `Preprocessor.cs` | MC# syntax → C# |
| `Prelude.cs` | C# declarations of the built-in libraries |
| `Codegen*.cs` | syntax trees → mcfunction |
| `Optimizer.cs` | command optimizer |
| `Versions.cs` | version table and `TargetProfile` (all version branching) |
| `McData.cs`, `Data/mcdata.json` | per-version registry data |
| `Datapack.cs` | merging, overlays, `pack.mcmeta`, output |

## See also

[Specification](spec.md) · [Tutorial](tutorial/README.md) · [API reference](api.md) · [Compiling](compiling.md) · [Libraries](libraries.md)
