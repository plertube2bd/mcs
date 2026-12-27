# MC# Language Specification

| Item | Content |
|---|---|
| Document | MC# Language Specification (MCS-SPEC) |
| Language version | **MC# 3.1** |
| Edition | 1st edition, 2026-11-28 |
| Implementation covered | the `mcs` compiler (this repository), Minecraft Java Edition 1.20.1 – 26.4.1 |
| Status | Normative. Annexes B–E are informative |
| Other language | [한국어](ko/spec.md) (this English text is a translation; if they differ, the Korean text decides) |
| Related documents | [Tutorial](tutorial/README.md) · [Language guide](language.md) · [Library reference](libraries.md) · [API reference (generated)](api.md) |

---

## Foreword

This document defines **what an MC# program means**. The tutorial and the guides explain how to use the language; this document answers "if I write this, what exactly happens?". Its purpose is that you can predict a program's behaviour without reading the generated `.mcfunction` files.

Rules about observable behaviour are checked by tests. Which test checks which rule is listed in [Annex E](#annex-e-informative-rules-and-tests). A difference between this document and the implementation is a defect; which side is wrong is decided and fixed.

---

## 1 Scope

1.1 This document defines:

- the form of MC# source programs and their translation (clause 6)
- the representation of values and the results of operations (clauses 7, 8)
- storage, names and lifetimes (clause 9)
- execution order and execution context (clause 10)
- the meaning of statements, classes and objects, and compile-time evaluation (clauses 11–13)
- version handling, diagnostics and implementation limits (clauses 14–16)

1.2 This document does **not** define:

- the signature of each member of the built-in libraries. The [API reference](api.md) is generated from the compiler's declarations and is normative.
- the exact form of the generated commands. An implementation may emit other commands with the same meaning, except for the names marked "stable" in 9.2.
- the behaviour of Minecraft itself (block updates, entity AI and so on).

---

## 2 Normative references

- **C# Language Specification** (ECMA-334) and the Roslyn implementation: syntax and type checking follow C#. This document records only **differences** from C#.
- **Minecraft Java Edition commands**: the behaviour of vanilla commands in each target version.

---

## 3 Terms and definitions

**3.1 implementation** — the compiler `mcs`.

**3.2 target version range** — the range of Minecraft versions given to a build (`--mc`, `"minecraft"` in `mcs.json`).

**3.3 version layer** — a group of target versions with the same pack format and the same output. It becomes the base layer or one overlay of the datapack.

**3.4 score holder** — one name inside a scoreboard objective (`$main.sum`, `@s`, `Steve`).

**3.5 owned holder** — a holder the implementation creates and uses. Its name begins with `$` or has the form `#<integer>`.

**3.6 external score** — a score that is not an owned holder: scores of entities and players (`[Score]` fields, `Objective[...]`) and scores bound with `m.Mount`.

**3.7 unset score** — a holder without a value in an objective.

**3.8 execution context** — the executor (`@s`), position, rotation and dimension a command runs with.

**3.9 compile-time constant** — one of:
  (a) a C# constant expression (literals, `const`, operations on constants),
  (b) an `[Inline]` parameter bound to a constant argument, or the iteration variable of `Unroll.Range` or a table `foreach`,
  (c) an expression made only of (a) and (b) that is computed without emitting a command.

**3.10 run-time value** — a value that is not a compile-time constant.

**3.11 macro line** — a function macro command that inserts values when it runs (`$say $(a0)`). Exists from 1.20.2.

**3.12 load** — when a datapack becomes active: when the world is opened and on every `/reload`.

**3.13 diagnostic** — an error or warning printed by the implementation.

**3.14 verbal forms** — "shall" is a requirement, "shall not" a prohibition, "should" a recommendation, "may" a permission.

**3.15 unspecified** — the implementation may produce one of several results and does not document which. A program shall not depend on a particular one.

---

## 4 Conformance

4.1 A **conforming program** translates without error diagnostics for every version in its target range.

4.2 A **conforming implementation** shall produce, for a conforming program, a datapack with the observable behaviour defined here on every version of the range. Observable behaviour is:
  - the values of scores and storage (the stable names of 9.2)
  - chat output and its order
  - the world commands run (`summon`, `setblock`, `playsound`, …), their order and execution context

4.3 For a construct this document declares inexpressible (for example inserting a run-time value into a command on 1.20.1), the implementation shall issue an error and shall not write a datapack.

---

## 5 Notation

- Code is set in `monospace`. `<ns>` is the datapack namespace, `<m>` the method name in snake_case.
- "→" means "translates to" or "results in".
- Rule numbers (such as **8.3.2**) are used to cite rules from tests and issues.

---

## 6 Program structure and translation

### 6.1 Source files

6.1.1 A source file is UTF-8 text with the extension `.mcs`.

6.1.2 Several files are translated as one program. Their order is:
  - command line: the order given
  - `"sources"` in `mcs.json`: entry by entry; within a folder or pattern, ordinal order of paths

  This order determines the order of `[Load]` (10.1) and `[Tick]` (10.3) methods.

### 6.2 Preprocessing

6.2.1 The following MC# forms are turned into C# before type checking (`--emit-csharp` shows the result).

| MC# | C# with the same meaning |
|---|---|
| `use X;` | `using X;` |
| `new T : K x;` | `T x = new T(TType.K);` |
| `asm command;` / `asm { … }` | one command line / several; `//` at the start or after white space, outside quotes, begins a comment |
| top-level methods and fields | static members of the class `__Global` |

6.2.2 Top-level members of all files go into the **same** `__Global` class. Two files with a top-level field of the same name are therefore a C# error (CS0102). Names are never merged silently.

### 6.3 Type checking

6.3.1 Syntax and type rules follow C#. Violations are errors with a `CSxxxx` code.

6.3.2 A construct that is valid C# but not defined here shall get an `MCS` error. It shall not be translated silently with another meaning.

### 6.4 Code generation and version layers

6.4.1 The program is translated separately for each pack format group of the target range. Groups with the same output are merged into one layer (clause 14).

6.4.2 An error in any layer fails the whole build. The message is prefixed with the version (`[1.20.1] …`).

---

## 7 Types and value representation

### 7.1 Numbers and booleans

| Type | Storage | Range | Unit |
|---|---|---|---|
| `int` | score | −2147483648 … 2147483647 | 1 |
| `bool` | score (0 or 1) | `false`, `true` | — |
| `Milli` | score, value × 1000 | −2147483.648 … 2147483.647 | 0.001 |
| `Q16` | score, value × 65536 | −32768 … 32767.99998 | 1/65536 |

7.1.1 `float` and `double` are old names of `Milli` and `Q16`. They are the same types and each use gets a warning.

7.1.2 A fraction literal is stored rounded to the nearest unit (`0.0005f` → 0.001, `0.0004f` → 0.000).

7.1.3 The unit of `Q16` is a binary fraction, so a value that terminates in decimal, such as `0.15`, is not exact (0.15 → 9830/65536 ≈ 0.1499939). Use `Milli` where decimals must be exact.

### 7.2 Strings

7.2.1 A `string` holds **compile-time constants only**. There is no `string` whose value is decided at run time.

7.2.2 `NString` is a run-time string kept in NBT storage with **value semantics** (assignment copies).

7.2.3 Passing an `NString` where a `string` is expected is a type error. Rule 13.2.3 rests on this.

### 7.3 Arrays

7.3.1 A `T[]` (`T`: `int`, `bool`, `Milli`, `Q16`) uses one score per element. Its length is a compile-time constant of at most 16384.

7.3.2 A constant index out of range is an error. With a run-time index out of range, a read gives 0 and a write is ignored.

7.3.3 `NArray<T>` is a variable-length array in storage with **reference semantics**. Reading out of range gives 0 or leaves the target unchanged; which one is unspecified, so a program should check `Length` first.

7.3.4 A `static readonly` array is a **table**. Its elements are compile-time constants (13.4) and do not change at run time.

### 7.4 Unset scores

7.4.1 When an external score (3.6) is unset, every operation reading it shall behave **as if it read 0**: assignment, arithmetic and comparison (`==`, `!=`, `<`, `<=`, `>`, `>=`).

  > Example: if entity `e` has no `hp` score, `e.Hp == 0` is true, `e.Hp != 0` is false, and after `int x = e.Hp;`, `x` is 0.

7.4.2 Reading does not create a score. The external score is still unset afterwards.

7.4.3 An owned holder always has a value before it is read (C# definite assignment and 9.3).

---

## 8 Operations

### 8.1 Integers

8.1.1 `+`, `-`, `*`, `++`, `--` and compound assignment wrap in 32-bit two's complement. `2147483647 + 1` → −2147483648.

8.1.2 By default `/` and `%` on `int` are Minecraft's scoreboard division: the quotient rounds toward negative infinity and the remainder takes the sign of the divisor. `-7 / 2` → −4, `-7 % 2` → 1. Constant expressions evaluate the same way.

8.1.3 In methods and classes marked `[CSharpDivision]`, and in projects with `"division": "csharp"`, they behave as in C#: the quotient is truncated toward zero and the remainder takes the sign of the dividend (`-7 / 2` → −3, `-7 % 2` → −1). `[MinecraftDivision]` restores 8.1.2.

8.1.3a `a #/ b` is always the C# division of 8.1.3 and `a ~/ b` always the floor division of 8.1.2 (also `#/=`, `~/=`), on `int` operands only.

8.1.3b Where C# division applies, an implementation may use the single scoreboard operation when the dividend is provably >= 0 and the divisor provably >= 1 for every value. The result is the same.

8.1.4 Division by zero **leaves the dividend** (`x / 0` → `x`, `x % 0` → `x`). There is no exception; the game may report an error for the command.

### 8.2 Milli

8.2.1 `+` and `-` are exact; a result outside the range of 7.1 wraps.

8.2.2 `a * b` is the true product **rounded down** (toward negative infinity) to 0.001. If the result is in range, no intermediate overflow shall occur.

8.2.3 `a / b` is the true quotient **truncated toward zero** to 0.001. It is exact for `|b| ≤ 2147.483`; for larger divisors the last digit may differ by one. With `b == 0`, `a` is left.

8.2.4 When the other operand is a constant with an integer value (`x * 2`, `x / 4`), the implementation shall compute it with one command. Other products and quotients call helper functions (`<ns>:__math/mmul`, `mdiv`).

8.2.5 `(int)x` truncates toward zero.

### 8.3 Q16

8.3.1 `a * b` is rounded down to 1/65536. It is exact when the result is in range.

8.3.2 `a / b` is truncated toward zero to 1/65536. If the result is out of range or `b == 0`, it saturates to ±2147483647 (raw value).

8.3.3 On 26.3 and later the implementation may use `/compute`. The results shall equal 8.3.1–8.3.2.

### 8.4 Conversions

| Conversion | Result |
|---|---|
| `int` → `Milli`, `Q16` | exact (wraps beyond the range) |
| `Milli`, `Q16` → `int` | truncated toward zero |
| `Milli` ↔ `Q16` | rounded down to the target unit (`(Milli)-0.0007` → −0.001) |

### 8.5 Comparison and logic

8.5.1 Comparisons compare mathematical values. 7.4 applies to external scores.

8.5.2 `&&`, `||` and `?:` short-circuit. Commands (including side effects) of the side not evaluated do not run.

8.5.3 A compound assignment (`x += e`) uses the value of `x` from before `e` is evaluated.

---

## 9 Storage, names and lifetimes

### 9.1 Storage

| Storage | Name |
|---|---|
| default objective | `mcs.<ns>` |
| default objective of a `[Score]` field | `<ns>.<field name in snake_case>` |
| event objectives | `<ns>.ev.*` |
| internal storage (`NString`, `NArray`, tables, macro arguments, recursion stack) | `<ns>:mcs` |
| default storage of `NbtLib.Storage` | `<ns>:data` |

### 9.2 Names

9.2.1 The following names are **stable**: the same source shall produce the same names, and programs and people may read values by them in game.

| Item | Holder (objective `mcs.<ns>`) |
|---|---|
| top-level static field `x` | `$static.x` |
| static field in a class | `$static.<path>.x`, where `<path>` lists namespaces and outer classes in order, in snake_case, joined with `.` |
| element of a static array | `<field holder>[i]` |
| field of a static object | `<field holder>.<field>` |

  > Example: `static class Lamps { public static class State { public static int lit; } }` → `$static.lamps.state.lit`

9.2.2 Different static fields shall have different holders, also when classes of the same name are nested in different classes.

9.2.3 A method can be called with `/function <ns>:<m>`; a class method is `<ns>:<class>/<m>`. If two methods' paths collide, the implementation appends `_` to tell them apart; which one gets it is unspecified.

9.2.4 Names of local variables (`$<m>.<var>`), temporaries (`$<m>#t<n>`) and entity variable tags are **informative**. They help debugging but may change with the implementation; a temporary may not exist at all. A local variable that nothing reads may not exist either, unless it is `volatile`.

9.2.5 Identifiers beginning with `__`, function paths `<ns>:__*` and the tag prefix `mcs.<ns>.` are reserved (Annex A).

### 9.3 Lifetimes

9.3.1 **Static number fields and arrays**: at load, a holder that is unset gets the initial value. A holder that has a value is **left alone**. Values therefore survive `/reload`, server restarts and datapack updates.

9.3.2 Consequently, changing an initial value in the source **does not affect a world that already has a value**. To set a value on every load, assign it in a `[Load]` method.

9.3.3 **Static `NString`, `NArray`**: initialized at load only when the storage path does not exist (same rule as 9.3.1).

9.3.4 **Static objects** (`static Vec v = new Vec(…)`): the constructor runs once, the first time the pack loads in a world.

9.3.5 **`const` and tables** are compile-time values. The storage copy of a table is rewritten at every load.

9.3.6 **Local variables**: one fixed holder per method, initialized each time the declaration runs. If the method is called again while paused in `Wait()`, the two runs share the locals. For recursive calls see 10.7; for entity waits see 10.5.4.

9.3.7 To reset the MC# state of a world, run `/scoreboard objectives remove mcs.<ns>` and `/data remove storage <ns>:mcs`, then `/reload`.

### 9.4 Calling convention

A method becomes one function; parameters and the return value are passed in fixed holders. 9.4.1–9.4.4 are **normative**: other datapacks, commands, `[McsPack]` ([language guide](language.md#calling-other-datapacks)) and the runtime mod (`/mcsi`) call MC# methods by this convention. 9.4.5 onwards is **informative**.

9.4.1 **Prefix and function path.** The prefix `<p>` of a method is its name in snake_case. A method in a class is preceded by the class path (as in 9.2.1) and `.`. A generic method is followed by `_<type arguments>`; a constructor is named `ctor`. A method with array parameters has one copy per combination of arrays, with `__<array>` for each at the end (`sum__grid`); those names are informative and such a method has no fixed prefix. The function path is `<ns>:<p>` with `.` replaced by `/`. 9.2.3 applies to collisions.

| Method | `<p>` | Function |
|---|---|---|
| top-level `Main()` | `main` | `<ns>:main` |
| top-level `Half(Q16 x)` | `half` | `<ns>:half` |
| `static class Geo { static int AddTwo(int a, int b) }` | `geo.add_two` | `<ns>:geo/add_two` |

9.4.2 **Score parameters.** A parameter `x` of type `int`, `bool`, `Milli` or `Q16` is the holder `$<p>.x` (objective `mcs.<ns>`), represented as in 7.1 (`bool` 0/1, `Milli` ×1000, `Q16` ×65536). The caller sets all parameter holders, including those with default values, then runs the function. The function is not guaranteed to leave them unchanged. Arguments are passed by value: `ref` and `out` parameters, `ref` locals and `ref` returns are errors (`in` is allowed).

9.4.3 **Score return value.** For a return type of `int`, `bool`, `Milli` or `Q16`, the result is in `$<p>#ret` when the function ends. The function's `/return` value is unspecified.

9.4.4 **Execution context.** A static method runs in the caller's context (`@s`, position) and finishes within the tick, except that with `Wait()` only the part up to the first `Wait()` runs and the rest later (10.5). A method with a return value cannot use `Wait()`.

  > Example: calling `Geo.AddTwo(40, 2)` by command
  > ```
  > scoreboard players set $geo.add_two.a mcs.<ns> 40
  > scoreboard players set $geo.add_two.b mcs.<ns> 2
  > function <ns>:geo/add_two
  > scoreboard players get $geo.add_two#ret mcs.<ns>      # 42
  > ```

9.4.5 (informative) **Strings and arrays.** An `NString` parameter is copied to `v.<p>.<x>` in storage `<ns>:mcs`. An `NArray` parameter is copied there too and copied back after the call (behaves like a reference, clause 12). A returned `NString` or `NArray` is in `v.<p>_ret`.

9.4.6 (informative) **Objects.** A class parameter is copied field by field to `$<p>.<x>.<field>` and copied back. A returned object is in `$<p>#ret.<field>`. An instance method of an ordinary class has its receiver copied to `$<p>#this.<field>`, and copied back if the method may change it. Virtual calls are resolved at compile time.

9.4.7 (informative) **Entities.** Entity parameters are passed by adding the tag `mcs.<ns>.<p>.<x>` to the argument. A returned entity gets the tag `mcs.<ns>.ret.<p>`. An instance method of an entity class runs with `execute as <receiver> at @s run function <ns>:<p>` (10.6.2).

9.4.8 (informative) **Control flow.** A `return` not at the end sets the flag `$<p>#ctl`, and later statements run only while it is 0. Sub-functions below a method's path (`<ns>:<p>/_if0`, `_loop1`, `_wait2`, …) are parts of the method and shall not be called separately.

9.4.9 (informative) **Re-entry.** Each method has one set of parameters, locals and temporaries. Only calls within a cycle of the call graph are protected by the stack of 10.7. Otherwise, calling a running method again (for instance while it is paused in `Wait()`, or from a command) shares the holders.

9.4.10 (informative) An **`[Inline]`** method produces no function; it is expanded at each call site (13.2) and cannot be called from outside.

9.4.13 **Macro arguments.** A static method with `[Macro]` (1.20.2+) is called with `function <ns>:<path> {x:…}` instead: the function at 9.4.1 is a function macro that sets the parameter holders from arguments of the same names and runs the body. `int`, `bool`, enum, `Milli`, `Q16` and `NString` parameters are arguments, all of them required; a player or entity parameter is `@s`. 9.4.2 does not apply to calls of such a method from outside.

9.4.12 A lambda that runs **later** (an `action` of `Timer.After` / `Timer.Every`, `onUpdate` / `onDone` of `Tween.Start`) may read local variables and parameters of type `int`, `bool`, `Milli` and `Q16` of the method around it. It sees the **values they had when the call ran** (a copy), not later changes, and a write inside the lambda does not reach the outside. Such a lambda may also use entities of that method (parameters, looked-up or spawned entities, `foreach` variables, `this`): it acts on the entities they stood for when the call ran, and does nothing to one that is gone. A `Position` that follows such an entity is an error. For `Timer.After` the delay must be a constant. A lambda stored for many objects (`onEnter`, `onLeave` of `Zone.Box`, every handler of `Interactable.Spawn` / `Attach`, `onClick` of a `Dialog` button) cannot use such variables, nor `this`, arrays, objects, run-time strings or looked-up entities of that method (a `Player` parameter, for example): that is a compile error. Constants and fixed selectors (`Player.Named("Steve")`) can be used. A lambda that runs at once (`Execute.As(…).Run`, `Run` of an entity or player) keeps reading the variables themselves.

9.4.11 (informative) Built with the MC# runtime (`"runtime"` not `off`, 26.1+), `data/<ns>/mcs/symbols.json` records each method's name, function path, parameters and return holder.

---

### 9.5 volatile

9.5.1 A static field or local variable of type `int`, `bool`, `Milli` or `Q16` may be declared `volatile`: its score may be changed or reset from outside the program. `volatile` on anything else is an error.

9.5.2 Each read of it in the source reads the score once, and each assignment writes the finished value once, in the order of evaluation. A score without a value reads as 0. `++` and `--` are one command each.

## 10 Execution model

### 10.1 Load order

10.1.1 Every load shall run in this order:

1. creation of objectives (9.1)
2. initialization of static fields (9.3.1–9.3.4). **The order among fields is unspecified**; an initial value shall not depend on another static field.
3. `[Load]` methods, in source order (6.1.2)
4. `Main()`

10.1.2 On 1.21.9 and later, if the program uses the world spawn position or creates entities or blocks, the implementation force-loads the spawn chunk and runs `Main()` after it is loaded. `Main()` may then run on a later tick than the load.

10.1.3 `Main()` and `[Load]` run again at every `/reload`.

### 10.2 Default execution context

10.2.1 Code run by load, tick or `/schedule` has the **server** as executor and the overworld's **world spawn** as position. `@s` selects nothing.

10.2.2 `Position.Here` is the position of the current context (`~ ~ ~`).

### 10.3 Tick order

10.3.1 Each tick shall run in this order:

1. the event dispatch function (when `[OnJoin]` and the like exist)
2. `[Tick]` methods, in source order
3. `/schedule` functions due that tick (including the rest of `Wait()`)

10.3.2 Within a method, statements run in source order, each ending before the next begins (except `Wait()`, 10.5).

### 10.4 Events

10.4.1 An event method runs once for each player the event happened to, **as that player (`@s`), at that player's position**.

10.4.2 Events are handled in step 1 of 10.3.1 of the tick in which they happen. Several methods for one event run in source order.

### 10.5 Wait

10.5.1 `Wait(n)` pauses the current method and runs the rest `n` ticks later with `/schedule`. **The caller does not wait** and continues with its next statement.

10.5.2 Entity waits: a `Wait()` directly in the following code waits per `@s` entity: (a) an instance method of an entity class, (b) the body of a `foreach` over `Entities.All<T>(…)`, (c) the `Run` lambda of an `Execute` chain that changes the executor, (d) an event method with a `Player` parameter. Other `Wait()` calls follow 10.5.3.

10.5.3 Code after any other `Wait()` runs in the default context of 10.2.1. Executor, position and `Player.Self` do not carry over. Entity variables (tags), static fields and local numbers do.

10.5.4 An entity wait keeps `@s` and, per entity, the `int`, `bool`, `Milli` and `Q16` locals and parameters declared up to that point. The resumed code runs as that entity, at its position and rotation at the time it resumes. Using any other local value (string, array, object, another entity) or an outer `this` after the wait is an error.

10.5.5 If the entity is not selected on the tick it should resume (dead, unloaded, disconnected), the rest does not run. When a run of the same method (or `foreach` or lambda body) on the same entity reaches a `Wait()`, the earlier wait there is cancelled.

10.5.6 `Wait()` cannot be used in `switch`, in `foreach` over arrays or compile-time lists, in lambdas other than those of 10.5.2 (c), in `[Inline]` methods, in methods returning a value, or in recursive methods (error). A loop containing `Wait()` cannot use `break` or `continue`; a `foreach` with an entity wait cannot use `return`, `break` or `continue`.

### 10.6 Entity context

10.6.1 The body of `foreach (var e in Entities.All<T>(…))` runs once per selected entity, **as that entity**; with `at: true` also at its position. `break` cannot be used in it.

10.6.2 An instance method of an entity class runs as that entity, at its position.

### 10.7 Recursion

10.7.1 A call within a cycle of the call graph saves the caller's locals, parameters and temporaries (including `NString` and `NArray` values) on `<ns>:mcs stack` and restores them after the call. Entity parameters (tags) are not saved. The implementation may omit values that are not used after the call.

10.7.2 All calls run within the same tick. If the commands of one tick exceed `maxCommandChainLength` (default 65536), Minecraft does not run the rest, and the program state is then unspecified.

### 10.8 Upgrading and removing

10.8.1 The data version of a pack with `[Upgrade(n)]` methods is the largest `n`. A load that creates the pack's objective (a new install) records the version and runs no upgrade. Any other load runs, once each and in ascending order, the methods whose `n` is greater than the recorded version (0 if none), before `[Load]` and `Main()`.

10.8.2 `<ns>:__uninstall` runs the `[OnUninstall]` methods first, then removes scheduled functions, entities the pack summoned, and the boss bars, teams, objectives, storage entries and `mcs.<ns>.` tags the pack made. Blocks, world settings and what `asm` did are not undone.

---

## 11 Statements

11.1 Supported statements: `if`/`else`, `while`, `do`-`while`, `for`, `foreach`, `switch`, `break`, `continue`, `return`, expression statements, local declarations, `asm`.

11.2 `switch` works only on integers and enums. `break` may only be the last statement of a section. A `switch` on a constant keeps only the matching section.

11.3 `foreach`:

| Over | Meaning |
|---|---|
| `Entities.All<T>(…)` | runs as each entity (10.6) |
| `T[]` array | run-time loop; `break` and `continue` allowed |
| `NArray<T>` | run-time loop |
| table, `Unroll.Range(a, b)` | expanded at compile time (13.4) |

---

## 12 Classes and objects

12.1 Fields of ordinary classes and structs are flattened into scores. `NString` and `NArray` fields are in storage. A struct is a value: assigning it or passing it to a method copies it.

12.2 Object references are **fixed at compile time**. `Vec b = a;` makes `b` the same object as `a`. A call gives the object itself if every `return` of the method gives the same static object, `this`, parameter or object in one of these and no assignment gives that field another object, and a copy otherwise. An assignment that would make a reference point to different objects depending on a run-time condition is an error. There is no `null`.

12.3 Object fields are embedded. A class cannot have a field of its own type.

12.4 **Write-back rule.** An instance call `o.M(…)` copies `o` into the method's `this` frame and, if the method **may** change `this`, shall copy it back after the call. A method may change `this` if its body contains any of:
  - assignment, `++` or `--` of an own field
  - element assignment to an own `NArray` field, or a mutating call on it (`Add`, `Insert`, `RemoveAt`, `Pop`, `Clear`)
  - a call of an own instance method, or of one on an own object field
  - passing `this`, or an own field of object or `NArray` type, to another method

12.5 When a method changes an object or `NArray` it received, the caller's object shall reflect the change after the call.

12.6 Virtual calls are resolved at compile time from the actual class of the object.

12.7 An override of `ToString()` shall be a single expression (`=> $"…"`), evaluated where the object is printed.

12.8 Entity, block and item objects can be summoned, placed or given **only once**. Doing it twice in one method is an error; where only run time can tell (as in a loop), the second and later attempts do nothing and print a message. `Clone()` makes a new object.

---

## 13 Compile-time evaluation

### 13.1 Principle

13.1.1 `if`, `switch`, `?:` and loops decided by compile-time constants (3.9) are resolved during translation. Commands of the side not taken are not in the datapack.

### 13.2 [Inline]

13.2.1 An `[Inline]` method does not become a function; its body is expanded at every call.

13.2.2 Parameter binding:

| Argument | Value of the parameter |
|---|---|
| compile-time constant | that constant (3.9 (b)); branches and interpolations in the body are resolved at compile time |
| run-time value | evaluated once at the call and kept in a temporary score |

13.2.3 The argument of a `string` parameter is always a compile-time constant (7.2.1, 7.2.3). A `string` parameter in `asm $"…"` therefore **never makes a macro line**, and works on 1.20.1.

13.2.4 A method with a `string` parameter shall be `[Inline]`.

13.2.5 An `[Inline]` method may return a value in its last statement, including `string`, `Text` and `Button`.

### 13.3 Command interpolation (`asm $"…"`)

13.3.1 For each hole `{expression}`:

| Expression | Result |
|---|---|
| compile-time constant | inserted as text (13.3.2) |
| run-time value | the whole command becomes a macro line (1.20.2+) |

13.3.2 How constants are written:

| Type | Form | Example |
|---|---|---|
| `int` | decimal integer | `4` |
| `bool` | `true` / `false` | `true` |
| `Milli`, `Q16` literal | the literal's decimal form | `0.37`, `0.15` |
| computed `Milli` | at most three decimals | `0.75` |
| computed `Q16` | at most eight decimals (see 7.1.3) | `0.1499939` |
| `string` | as is | `stone` |

13.3.3 Run-time `Milli` and `Q16` values are inserted as the decimal form of a Java `double` (for example −0.205 → `-0.20500000000000002`), a number Minecraft accepts for positions and rotations.

13.3.4 If a macro line is needed and the target range includes versions before 1.20.2, the implementation shall issue an error naming the version (4.3).

### 13.4 Expansion

13.4.1 `foreach (int i in Unroll.Range(a, b))` copies the body for `i = a, a+1, …, b-1`. `a` and `b` shall be compile-time constants.

13.4.2 `foreach` over a table also copies the body for each element, the iteration variable being that element as a constant.

13.4.3 Reading a table with a constant index gives a constant; with a run-time index it uses storage and a macro (1.20.2+).

---

## 14 Versions

14.1 Supported target versions are 1.20.1 – 26.4.1. Others are an error.

14.2 For the first version of each pack format group the symbol `MC_<version>_OR_GREATER` is defined (`mcs --versions`), for use with `#if`.

14.3 Block, item, entity and effect IDs are checked against the game data of each target version. A missing ID is an error naming the version. Renamed IDs are mapped automatically.

14.4 IDs in namespaces other than `minecraft:` are an error.

14.5 This document defines **MC# language 3.9**. 3.9 adds the libraries RecipeLib, LootLib, AdvancementLib and TestLib, and the event `[OnAdvancement]`; `[Test]` methods and the calls of `Assert` and `Sim` are part of a program only when its tests are run. 3.8 adds the library FontLib and lets `Item.Lore` and the text of a `TextDisplay` be a `Text`. 3.7 adds no syntax: an implementation may leave out local variables that nothing reads (9.2.4) and may compute arithmetic in any way that gives the results of clause 8. 3.6 adds `[Macro]` methods (9.4.13), run-time paths in `Storage` and `Nbt`, `Storage.Append` / `Prepend` and copies between storages, entities and blocks, `Scores`, run-time volume and pitch, `Slot.Mainhand`, and dialog buttons with `close: false`. 3.5 adds the libraries DialogLib and RayLib, array parameters of methods and constructors, and constructor chaining (`: this(…)`, `: base(…)`); constructors of base classes without parameters now run for derived classes (D.10). 3.4 adds the library MPostLib. 3.3 adds the libraries ModelLib and CoordLib. 3.2 adds the libraries InteractLib, ZoneLib and TimeLib, lets `[Entity]` classes extend `BlockDisplay`, `ItemDisplay` and `TextDisplay` (and take `Tag =`), adds `Player.Id` / `Player.ById`, and gives lambdas that run later a copy of the local variables they read (9.4.12; before 3.2 they silently read the last value, so a program that relied on that is now a compile error). 3.1 lets `Exec.Run` take an interpolated string with run-time values (function macros, 1.20.2+), lets `ItemDisplay` items carry components (`"paper[item_model=\"ns:m\"]"`), and turns an `NString` field of an entity class into a compile error. 3.0 changes the default meaning of `int` `/` and `%` to floor division (the 2.x behaviour is `"division": "csharp"`); 3.0 also adds `volatile` (9.5). 2.0 added the `#/` and `~/` operators. A language version is `<major>.<minor>`. A new minor version adds features without changing the meaning of conforming programs; only a new major version may change it.

14.6 An implementation defines `MCS_<major>_<minor>_OR_GREATER` for every language version up to the one it implements (`MCS_1_0_OR_GREATER`, `MCS_2_0_OR_GREATER` and `MCS_3_0_OR_GREATER`, `MCS_3_1_OR_GREATER`, `MCS_3_2_OR_GREATER`, `MCS_3_3_OR_GREATER`, `MCS_3_4_OR_GREATER`, `MCS_3_5_OR_GREATER`, `MCS_3_6_OR_GREATER`, `MCS_3_7_OR_GREATER`, `MCS_3_8_OR_GREATER` and `MCS_3_9_OR_GREATER` for 3.9). `mcs --version` prints the language version.

14.7 `"language"` in `mcs.json` (or `--language`) is the language version a project requires. It is an error if higher than the implementation's, or not of the form `<major>.<minor>`. If `"division"` is not set and the required version is below 3.0, `int` `/` and `%` are the C# division of 8.1.3.

---

## 15 Diagnostics

15.1 Errors have the form `file(line,column): error MCS: message`. With any error, the exit code is 1 and no datapack is written.

15.2 Warnings have the form `warning MCS:` and do not stop the build.

15.3 Errors that apply to some versions only are prefixed `[version, …]`.

---

## 16 Implementation limits

| Item | Limit |
|---|---|
| length of `T[]` | 16384 |
| points of `Particle.Line`, `Particle.Circle` | 512 (coordinates are compile-time constants) |
| commands per tick | `maxCommandChainLength` (game rule, default 65536) |
| divisors for exact `Milli` division | `\|b\| ≤ 2147.483` |
| `Q16` values | ±32768 |

---

## Annex A (normative) Reserved names

Programs shall not create or change these, which the implementation uses.

- identifiers beginning with `__`, and `__Global`
- objectives: `mcs.<ns>`, `<ns>.ev.*`
- storage: `<ns>:mcs` (programs use `<ns>:data` of `NbtLib`)
- functions: `<ns>:__*` (`__load`, `__math/…`, `__events/…`, `__macro/…`, `__sinit/…`, `__arr/…`)
- tags: `mcs.<ns>.*`
- holders: names beginning with `$`, `#<integer>`

---

## Annex B (informative) Execution context of library calls

| Call | Who / where / to whom |
|---|---|
| `m.Console.WriteLine(x)` | `tellraw @a`: all players |
| `Sound.Play(id, pos, …)` | plays at `pos`; heard by all players in range |
| `Sound.PlayTo(players, id, …)` | at the position of each of `players`, heard by that player only (`execute as <players> at @s run playsound … @s ~ ~ ~`) |
| `Sound.Stop(players[, id])` | stops all sound categories for `players` |
| event methods | as the player, at the player's position (10.4) |
| after `Wait()` in a static method | as the server, at world spawn (10.5.3) |
| after an entity wait | as the entity, at its position (10.5.4) |
| `[Load]`, `[Tick]`, `Main()` | as the server, at world spawn (10.2) |

Signatures, default values and all enum values (such as `SoundSource`) are in the [API reference](api.md).

---

## Annex C (informative) What the simulator can check

`mcs run` builds a datapack and runs it without Minecraft ([tutorial 8](tutorial/08-testing.md)).

| Can check | Cannot check (the command is printed as `> …`) |
|---|---|
| scores (32-bit wrapping, division rules), storage, macros, `/compute` | blocks, other dimensions, entity NBT |
| order of function calls, `/schedule`, `#tick`, `#load`, `/reload` | sounds, particles, effects |
| `execute if/unless/as/store/at/positioned/rotated/facing/anchored`, selectors (`type`, `tag`, `name`, `scores`, `limit`, `distance`, `sort`, `gamemode`, `x y z dx dy dz`), entity positions and rotation (`move`, `look`, `tp`), `if dimension` (the Overworld only) | mob behaviour |
| scripted players: join, death, statistics, `/trigger`, right-click, inventory | real player input |

The simulator marks commands Minecraft would reject with `! <error>`. The `--real` test runs the same datapack on a real server and fails if its scores differ from the simulator's.

---

## Annex D (informative) Defects fixed in this edition

Each is checked by `tests/cases/regressions.mcs` (D.9 by `and_store.mcs`, D.10 and D.12 by `ctor_chain.mcs`, D.11 by `array_params.mcs`, D.7 by `tests/errors/by_reference.mcs`, D.8 by `tests/cases/timelib_capture.mcs` and `tests/errors/capture_*.mcs`).

| # | Defect | Previous behaviour | Rule |
|---|---|---|---|
| D.1 | SNBT of `Entities.Spawn`, `Merge` | **all** trailing `}` were cut: `{data:{a:1}}` → `{data:{a:1}` | — |
| D.2 | changes to an `NArray` field in an instance method | `Items.Add(x)` and changes made by helpers did not reach the object | 12.4 |
| D.3 | static fields of nested classes with the same name | `Lamps.State.lit` and `Doors.State.lit` shared one holder | 9.2.2 |
| D.4 | reading an unset external score | assignment kept the old value; `==0` and `!=0` disagreed | 7.4 |
| D.5 | `Milli` `*`, `/` | raw values were multiplied first and overflowed above about 2147 (`3000f * 2` → 1705.032) | 8.2 |
| D.6 | constant `Milli`/`Q16` arguments of `[Inline]` in commands | the raw score was inserted (`0.37f` → `370`) | 13.3.2 |
| D.7 | `ref` / `out` parameters | compiled, and what the method wrote was lost | 9.4.2 |
| D.8 | local variables read by a lambda that runs later | compiled, and every run read the last value (`Later(3); Later(5);` ran both with 5) | 9.4.12 |
| D.9 | `a && b` stored in a variable or argument | when `a` was false, Minecraft stored nothing and the old value stayed | — |
| D.10 | base constructors | a base class's constructor without parameters did not run for a derived class | 12 |
| D.11 | local arrays of recursive methods | with optimization on, elements were not saved across the recursive call | 10.7 |
| D.12 | constants in constructors of static objects | read as 0 the first time the pack loaded | 9.3.4 |
| D.13 | entities used by a `Timer` or `Tween` lambda | the entity of the latest call; in timers `this` and `foreach` variables did nothing | 9.4.12 |
| D.14 | entities (not players) passed to a method a second time | the parameter could stand for the entity of an earlier call | 9.4 |
| D.15 | entities, arrays and `this` in zone and interactable handlers | compiled, and used those of the latest call | 9.4.12 |
| D.16 | strings, positions, entities and other compile-time variables assigned in an `if`, `switch`, loop or lambda and read after it | the assigned value, whether or not the branch ran; now an error | 13 |
| D.17 | entity variables after a recursive call, and swapped entity arguments (`F(b, a)` in `F(a, b)`) | those of the inner call | 9.4 |
| D.18 | `Timer.Cancel` in the timer's own `Timer.Every` action | the timer went on | 9.4.12 |
| D.19 | instance methods as an action (`Timer.After(5, Bump)`), and `this` of a class that is not an entity in a later lambda | compiled, and did nothing or used the latest object; now an error | 9.4.12 |
| D.20 | a loop whose body has a `switch` with `break`; `return` in a `foreach` over a table or `Unroll.Range` | the loop ran once; the later copies still ran | 13.4 |
| D.21 | properties of items, blocks, texts and buttons set in a branch, or after a `Wait()` | used also where the branch had not run (now an error), or before the wait | 13 |
| D.22 | recursion inside a `foreach` over entities | the later entities saw values of the inner call | 9.4 |
| D.23 | names with letters outside ASCII in function paths, tags and objectives | written as they are, which Minecraft refuses; now `u` and the character code | 9.2.4 |

**Upgrading from an earlier edition:** D.3 changed the holder names of static fields in **nested** classes (for example `$static.state.lit` → `$static.lamps.state.lit`). Static fields of top-level classes and top-level fields are unchanged. In an existing world, renamed fields start again from their initial value (9.3.1).

---

## Annex E (informative) Rules and tests

`python3 tests/run.py` runs these tests on every version layer. The examples of the tutorials and cookbooks (`docs/(ko/)tutorial/examples/`, `docs/(ko/)cookbook/examples/`) are tests too, so printed output there is real output.

| Rules | Tests |
|---|---|
| 9.4.1–9.4.3 calling convention | `callconv.mcs`, `interact.mcs` |
| 9.4.5–9.4.7, 10.7 objects, entities, recursion | `classes.mcs`, `entities.mcs`, `recursion.mcs` |
| 14.5–14.7 language version | `language.mcs`, `errors/language.mcs`, `division_language2.mcs` |
| 6.2.2, 9.2.1–9.2.2 static names | `regressions.mcs`, `tutorial/examples/t02_names.mcs` |
| 7.1, 8.1.1 integer wrapping | `numbers.mcs`, `basics.mcs` |
| 7.4 unset scores | `regressions.mcs`, `tutorial/examples/t03_order.mcs` |
| 8.1.2–8.1.4 division | `division.mcs`, `mcdivision.mcs`, `division_ops.mcs`, `division_floor.mcs`, `errors/division_floor_milli.mcs`, `tutorial/examples/t08_testing.mcs` |
| 8.2 Milli | `regressions.mcs`, `numbers.mcs`, `tutorial/examples/t04_decimals.mcs` |
| 8.3 Q16 | `numbers.mcs`, `math.mcs` |
| 9.4.2 no passing by reference | `errors/by_reference.mcs` |
| 9.5 volatile | `volatile.mcs`, `errors/volatile.mcs` |
| array and macro-read optimizations (no change in behaviour) | `opt_arrays.mcs`, `opt_reads.mcs` |
| 9.3 lifetimes, 10.1 load order | `tutorial/examples/t02_lifetime.mcs` |
| 10.3 tick order | `tick.mcs`, `tutorial/examples/t03_order.mcs` |
| 10.4 events | `events.mcs`, `tutorial/examples/t06_context.mcs` |
| 10.5 Wait | `wait.mcs`, `wait_entity.mcs`, `wait_event.mcs`, `wait_cooldown.mcs` |
| 10.8 upgrading and removing | `lifecycle.mcs`, `runtime/test/rtremove.mcs` |
| 10.7 recursion | `recursion.mcs`, `recursion_frames.mcs`, `recursion_frames_o0.mcs` |
| 8.5.3 compound assignment | `compound_order.mcs` |
| 12.1 structs, 12.2 returned objects | `structs.mcs`, `object_returns.mcs` |
| 12 classes | `classes.mcs`, `generics.mcs`, `regressions.mcs`, `tutorial/examples/t05_classes.mcs` |
| 12.8 single-use objects | `objects.mcs` |
| 13.2–13.4 compile time | `tables.mcs`, `regressions.mcs`, `tutorial/examples/t07_inline.mcs` |
| 9.4.12 lambdas that run later | `timelib_capture.mcs`, `errors/capture_zone.mcs`, `errors/capture_timer_runtime.mcs`, `tutorial/examples/t12_later.mcs` |
| libraries of 3.2 | `interactlib.mcs`, `zonelib.mcs`, `timelib.mcs`, `timelib_scores.mcs`, `display_entity.mcs`, `errors/item_model_old.mcs`, `tutorial/examples/t12_zone.mcs`, `cookbook/examples/r05_greeter.mcs`–`r07_fade.mcs` |
| libraries of 3.3 | `model.mcs`, `errors/model_*.mcs`, `coordlib.mcs`, `coordlib_calls.mcs`, `coordlib_world.mcs`, `errors/coord_*.mcs` |
| libraries of 3.4 | `mpostlib.mcs`, `mpostlib_264.mcs`, `errors/mpostlib*.mcs` |
| RecipeLib, LootLib, AdvancementLib, TestLib (3.9) | `datafiles.mcs`, `datafiles_items.mcs`, `errors/datafiles*.mcs`, `errors/testlib.mcs`; `mcs test`: `unit_tests` in `tests/run.py` |
| FontLib (3.8) | `animated_font.mcs`, `errors/animated_font*.mcs` |
| array parameters, constructor chaining | `array_params.mcs`, `array_alias.mcs`, `ctor_chain.mcs`, `errors/arrays.mcs` |
| DialogLib, RayLib | `dialog.mcs`, `dialog_text.mcs`, `raylib.mcs`, `raylib_player.mcs`, `errors/dialog*.mcs`, `errors/raylib.mcs` |
| clause 8 arithmetic, 9.2.4 unused local variables | `arithmetic.mcs`, `unused_locals.mcs` |
| 9.4.13 macro arguments, run-time paths, `close: false` | `macro_method.mcs`, `macro_player.mcs`, `runtime_paths.mcs`, `dialog_stay.mcs`, `slots_self.mcs`, `entity_any.mcs`, `errors/runtime_paths*.mcs`, `errors/dialog_stay.mcs` |
| Annex B sounds | `tutorial/examples/t06_context.mcs` |
| API reference matches the implementation | `docs/api.md` (the test runner compares it with `mcs --api-docs`) |
