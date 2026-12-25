# MC# for Claude Code

AI assistants know Minecraft commands well and MC# hardly at all, so they tend to wrap everything in `asm`. This plugin teaches Claude the language and its libraries.

```
/plugin install mcs --marketplace plertube2bd/mcs
```

From a checkout: `/plugin marketplace add ./` in the repository, then `/plugin install mcs@mcs`. Needs Claude Code, `mcs` on PATH and Python 3 (as `python3`).

| Part | What it does |
|---|---|
| `/mcs <task>` | Writes or changes MC# code. Claude also loads it by itself when it works on `.mcs` files |
| `/mcs check [files]` | Lists the `asm` of a project that has an MC# API, without changing anything |
| After each edit of a `.mcs` file | Tells Claude which `asm` lines **it just wrote** have an MC# API. Older lines are left alone; nothing is blocked |
| At the start of a session | Tells Claude that the project is MC# |

`asm` that is needed stays: a comment `// asm: <reason>` on its line (or on the line above) keeps it out of the check.

The check also works without Claude: `python3 skills/mcs/scripts/asm_check.py src/`. It only looks at commands, not at what the program means, so read its output as hints.

## Changing it

- `skills/mcs/SKILL.md`: what Claude reads. `skills/mcs/examples/`: programs it can look at. `RULES` in `asm_check.py`: the commands with an API.
- A new library or API: add it to the table in `SKILL.md` and to `RULES`, and raise `version` in `.claude-plugin/plugin.json` (installed copies update only then).
- `python3 tests/claude_code_test.py` compiles the examples and checks that the names in the table exist in `docs/api.md`.
