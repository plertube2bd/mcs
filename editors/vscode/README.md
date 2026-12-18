# MC# for VS Code

Errors while you type, syntax highlighting, snippets, `mcs.json` validation and a build-error matcher for [MC#](../../README.md) (`.mcs`).

- **Errors while you type:** after a short pause (and on save) the extension runs the compiler with `--check --stdin`, so the unsaved text is checked and nothing is written. If there is an `mcs.json` above the file, the whole project is checked and errors in other files show up too. The status bar shows `MC# ✓` or the error count.
- **Highlighting:** C# plus MC#-only syntax — `use X;`, `new Entity : Zombie x;`, `Wait()`, `class X : dummy`, and `asm` lines/blocks, whose contents are highlighted as mcfunction (commands, selectors, resource IDs, JSON, `$(macros)`).
- **Snippets:** `main`, `tick`, `load`, `asm`, `cw` (WriteLine), `wait`, `entityclass`, `foreache`, `dummy`, `mount`, `arr`, `board`, `bossbar`, `onevent`, `onrightclick`, `ontrigger`, `item`, `onrightclickobject`, `textdisplay`, `blockdisplay`.
- **`mcs.json`:** completion and validation of the project file.
- **Problem matcher `$mcs`:** turns `file(line,col): error MCS: …` into entries in the Problems panel.

### Settings

| Setting | Default | |
|---|---|---|
| `mcs.diagnostics` | `onType` | `onType`, `onSave` or `off` |
| `mcs.delay` | `600` | ms after the last keystroke before checking |
| `mcs.compiler` | (auto) | Command that starts the compiler, e.g. `dotnet /path/to/mcs.dll`. Auto: `src/Mcs.Compiler/bin/Release/net8.0/mcs.dll` in the workspace (run with `dotnet`, also `~/.dotnet/dotnet`), else the compiler the installers put in place, else `mcs` on the PATH |

Commands: **MC#: Check for errors**, **MC#: Show compiler output**.

## Install

The MC# installers (`install.sh`, `install.zsh`, `install.cmd`) offer to install this extension, and then the community extension [MC# Library Support](https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport) by commandberry (Core API completion and hover; see [compiling.md](../../docs/compiling.md#10-editor-support-vs-code) about using both). By hand:

```sh
python3 editors/vscode/install.py              # packages a .vsix and runs `code --install-extension`
python3 editors/vscode/install.py --code codium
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

## Component editors

Based on Datapack TextER and Item ComponentER ([vendor/](vendor/README.md)). They work on `.mcfunction`, datapack JSON and `.mcs` files.

| In a `.mcs` file | Editor | Open with |
|---|---|---|
| text components in `asm` and in `Text.Raw("…")` | text component editor | Ctrl+Alt+T, or Ctrl+click |
| items in `asm`, `new Item("…")`, `.Give("…")`, `.SetSlot(n, "…")` | item component editor | Ctrl+Alt+C |

Not seen: `asm $"…"`, interpolated strings, strings with escapes other than `\"` `\\` `\'`, and a second `asm` command on the same line after the first.

Building needs Node.js: `python3 editors/vscode/install.py` runs `npm ci` and `npm run build`; `npm test` runs the tests.
