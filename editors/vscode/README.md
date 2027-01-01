# MC# for VS Code

Completion, API search, tests, an asm converter, editors for data pack files, errors while you type, syntax highlighting, snippets, `mcs.json` validation and a build-error matcher for [MC#](../../README.md) (`.mcs`).

- **Errors while you type:** after a short pause (and on save) the extension runs the compiler with `--check --stdin`, so the unsaved text is checked and nothing is written. If there is an `mcs.json` above the file, the whole project is checked and errors in other files show up too. The status bar shows `MC# ✓` or the error count.
- **Completion, hovers and parameters:** your own variables, methods and types (in all files of the project) and the MC# API. Picking a type of a library that the file does not use yet adds the `use …;` line. Not inside `asm` commands.
- **Find variables and methods:** Go to Definition (F12), Find All References (Shift+F12), the outline and the highlighting of the same name.
- **API search:** the MC# icon in the activity bar, or Ctrl+Alt+A on a word. Search by name (`SetBlock`), Minecraft command (`/playsound`) or description, in English or Korean; **Insert** puts the call at the cursor and adds the `use …;` line.
- **Tests:** the [`[Test]` methods](../../docs/tutorial/08-testing.md) of the project are in the Testing view and have a run button beside them. A failed test shows the reason at its line. They run in the simulator, on every version layer.
- **Run and deploy:** the ▷ button above a `.mcs` file runs it in the simulator (`mcs run`); the rocket builds the project and puts it into a Minecraft world (`mcs build --deploy`).
- **asm → MC#:** **MC#: Convert asm to MC#** (also in the context menu, and in the light bulb for the asm at the cursor) turns simple commands such as `setblock`, `kill`, `tp`, `effect`, `time`, `gamerule` or `tellraw` into MC# code. You see the file before and after, and choose what to apply.
  - A command is converted only when the compiler makes the same commands out of both, on every Minecraft version of the project. So the project has to compile first, and a large one takes some seconds.
  - What stays `asm`: `execute`, macros, NBT, commands that the API writes differently, `asm $"…"`, asm outside of methods, and lines with a reason (`// asm: …`). For those with an API, **Show what else could be MC#** lists it in the Problems panel.
- **Highlighting:** C# plus MC#-only syntax — `use X;`, `new Entity : Zombie x;`, `Wait()`, `class X : dummy`, and `asm` lines/blocks, whose contents are highlighted as mcfunction (commands, selectors, resource IDs, JSON, `$(macros)`).
- **Snippets:** `main`, `tick`, `load`, `asm`, `cw` (WriteLine), `wait`, `entityclass`, `foreache`, `dummy`, `mount`, `arr`, `board`, `bossbar`, `onevent`, `onrightclick`, `ontrigger`, `item`, `onrightclickobject`, `textdisplay`, `blockdisplay`.
- **`mcs.json`:** completion and validation of the project file.
- **Problem matcher `$mcs`:** turns `file(line,col): error MCS: …` into entries in the Problems panel.

### Settings

| Setting | Default | |
|---|---|---|
| `mcs.diagnostics` | `onType` | `onType`, `onSave` or `off` |
| `mcs.delay` | `600` | ms after the last keystroke before checking |
| `mcs.languageServer` | `true` | Completion, hovers, definitions, references and the API search |
| `mcs.compiler` | (auto) | Command that starts the compiler, e.g. `dotnet /path/to/mcs.dll`. Auto: `src/Mcs.Compiler/bin/Release/net8.0/mcs.dll` in the workspace (run with `dotnet`, also `~/.dotnet/dotnet`), else the compiler inside the extension (packages for one platform, see below), else the compiler the installers put in place, else `mcs` on the PATH |

Commands: **MC#: Search the API**, **MC#: Convert asm to MC#**, **MC#: Run in the simulator**, **MC#: Build and put into Minecraft**, **MC#: Restart the language server**, **MC#: Check for errors**, **MC#: Show compiler output**. Completion, the API search, tests and the converter need a compiler that knows `mcs lsp`; an older one only shows errors. Tests and the simulator need Python 3, which the packages for one platform contain.

## Install

The MC# installers (`install.sh`, `install.zsh`, `install.cmd`) install this extension when VS Code is there. A build from source asks first, and then also offers the community extension [MC# Library Support](https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport) by commandberry (Core API completion and hover; see [compiling.md](../../docs/compiling.md#10-editor-support-vs-code) about using both). By hand:

```sh
python3 editors/vscode/install.py              # packages a .vsix and runs `code --install-extension`
python3 editors/vscode/install.py --code codium
```

A package that also works without .NET and Python, for one platform (`linux-x64` or `win32-x64`, about 65 MB; building it needs the .NET 10 SDK):

```sh
python3 editors/vscode/install.py --package --runtime win32-x64
```

Then run **Developer: Reload Window**. After changing the grammar, run the script again.

## Build task with errors in the Problems panel

`.vscode/tasks.json`:

```json
{
  "version": "2.0.0",
  "tasks": [
    { "label": "MC#: build file", "type": "shell", "command": "./mcs ${relativeFile}", "problemMatcher": "$mcs", "group": { "kind": "build", "isDefault": true } },
    { "label": "MC#: tests", "type": "shell", "command": "python3 tests/run.py", "problemMatcher": "$mcs", "group": "test" }
  ]
}
```

## Editors for data pack files

[Datapack EditER](https://github.com/DDAVID050A/datapack-texter) 2.1.3 by ddavid050a is built in ([vendor/](vendor/README.md)): text components, items, recipes, advancements, loot tables, predicates, item modifiers, enchantments, dialogs, tags, world generation and `pack.mcmeta`. Open a JSON file of a data pack and use the line above it, or the commands under **MC# Editor**. Its settings are `mcsTexter.*`.

The original sends usage statistics to its author; **this copy does not.** It uses the internet only for some features: the vanilla data pack (from [misode/mcmeta](https://github.com/misode/mcmeta) on GitHub) and the server of the game for the preview of real terrain (from Mojang).

Two of the editors also work in `.mcs` files:

| In a `.mcs` file | Editor | Open with |
|---|---|---|
| text components in `asm` and in `Text.Raw("…")` | text component editor | Ctrl+Alt+T, or Ctrl+click |
| items in `asm`, `new Item("…")`, `.Give("…")`, `.SetSlot(n, "…")` | item component editor | Ctrl+Alt+C |

Not seen: `asm $"…"`, interpolated strings, strings with escapes other than `\"` `\\` `\'`, and a second `asm` command on the same line after the first.

Building needs Node.js: `python3 editors/vscode/install.py` runs `npm ci` and `npm run build`; `npm test` runs the tests.
