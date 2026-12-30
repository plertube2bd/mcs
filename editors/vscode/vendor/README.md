# Vendored editor

`texter/` is [Datapack EditER](https://github.com/DDAVID050A/datapack-texter) 2.1.3 by ddavid050a (commit `880f623`), MIT licensed and ported with
its author's permission. The item component editor, Item ComponentER before, is a part of it. See the LICENSE and the notice files in the folder
(`THIRD_PARTY_NOTICES.md`, `definitions/NOTICE.md`, `data/*/NOTICE.md`).

Changes from upstream (keep them when updating):

- **No usage statistics.** Upstream counts which editors are used and sends that to a server of its author. `src/usage/`, its setting, its texts and the
  `post` of `src/net.ts` are removed.
- Command, setting and view ids are `mcsTexter.*`, so the original can be installed beside MC#. Settings of the item editor that were made as
  `mcsItems.*` (MC# before 1.2) still count.
- Documents are read through `../src/mcsView.ts`, which shows a `.mcs` file as a function file (`asm`, `Text.Raw`, `new Item`, `Give`,
  `SetSlot`) and writes edits back in the literal's spelling: `src/text/feature.ts`, `src/text/panel.ts` and `src/item/ext/`.
- `.mcs` files take their Minecraft version from the lowest version in `mcs.json`'s `"minecraft"`: `src/text/definitions.ts`, `src/item/ext/context.ts`.
- The question whether to uninstall Item ComponentER is removed.
- Left out: `images/`, `sample/`, `telemetry/`, the changelog and the build script (`../scripts/build.mjs` does that).

To update: clone upstream, commit this folder (with the ids renamed back) on top of the commit above, and merge the new version. After that
`python3 ../scripts/manifest.py`, then `npm test` in `editors/vscode`.
