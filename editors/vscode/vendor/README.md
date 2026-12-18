# Vendored editors

Both are MIT licensed (see the LICENSE and notice files in each folder) and were ported with their author's permission.

| Folder | Based on | Commit |
|---|---|---|
| `texter/` | [Datapack TextER](https://github.com/DDAVID050A/datapack-texter) by ddavid050a | `1fe33a74bbc78bd0f5fb924bb7cd5a1dacb72f45` |
| `componenter/` | [Item ComponentER](https://github.com/DDAVID050A/item-componenter) (data from vanilla-mcdoc, © SpyglassMC) | `8d6f1fd0794186445bcbefe7f8ea3ddc245c5c62` |

Changes from upstream (keep them when updating):

- Command, setting and view ids are `mcsTexter.*` / `mcsItems.*`, so the originals can be installed beside MC#.
- Documents are read through `../src/mcsView.ts`, which shows a `.mcs` file as a function file (`asm`, `Text.Raw`, `new Item`, `Give`, `SetSlot`) and writes edits back in the literal's spelling.
- `.mcs` files take their Minecraft version from the lowest version in `mcs.json`'s `"minecraft"`.

After updating: `python3 ../scripts/manifest.py`, then `npm test` in `editors/vscode`.
