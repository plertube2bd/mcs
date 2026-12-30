# Datapack EditER

*Formerly Datapack TextER. TextER is now the name of its text component editor.*

**The best tool for editing Minecraft datapacks — WYSIWYG: what you see is what you get in the game.**

| TextER · Text components | Item ComponentER · Item components |
|:---|:---|
| [![TextER: Text components](images/texter.png)](images/texter.png) | [![Item ComponentER: Item components](images/item-componenter.png)](images/item-componenter.png) |
| **AdvancementER · Advancements**<br>[![AdvancementER: Advancements](images/advancementer.png)](images/advancementer.png) | **AdvancementER · Tree View**<br>[![AdvancementER: Tree View](images/advancement-tree.png)](images/advancement-tree.png) |
| **EnchantER · Enchantments**<br>[![EnchantER: Enchantments](images/enchanter.png)](images/enchanter.png) | **PredicatER · Predicates**<br>[![PredicatER: Predicates](images/predicater.png)](images/predicater.png) |
| **ModifiER · Item modifiers**<br>[![ModifiER: Item modifiers](images/modifier.png)](images/modifier.png) | **DialogER · Dialogs**<br>[![DialogER: Dialogs](images/dialoger.png)](images/dialoger.png) |

Edit the text components of Minecraft: Java Edition datapacks like a document, their context providers and `/compute` commands like a calculator, their item components with forms, their crafting recipes on a crafting table, their advancements as a graph, their enchantments with forms, their predicates as a tree, their item modifiers as a list of functions, their loot tables with chances and a simulation, their tags with everything of their registry beside them, their dimension types with a picture of the dimension, and their noises with the values they have in a world.

[한국어](#한국어)

![Editing text components of a datapack with Datapack EditER](gif.gif)

▶ [Watch the full video on YouTube](https://youtu.be/ZB28Wy_q8oI)

## How to use

1. Open an `.mcfunction` file or a datapack JSON file. Text components are underlined with dots.
2. **Ctrl+click** or **Ctrl+Alt+click** one. It opens in a new window.
3. Write and format the text.
4. Press **Ctrl+S**. Nothing is written to the file before that.
5. To work on several at once, Ctrl+click another one or press **+** at the top right of the window. Each opens in its own tab.

You can also right-click and choose **Edit Text Component**. Use this for a command whose text is not written yet, such as `tellraw @a ` (with a space at the end).

Bold text in the middle of a sentence becomes:

```json
[{"text":"","bold":false,"italic":false,"underlined":false,"strikethrough":false,"obfuscated":false,"color":"white"},{"text":"abc"},{"text":"de","bold":true},{"text":"fgh"}]
```

The first element turns off formatting that the game adds by itself, such as the italics and the color of item lore.

## Features

- Bold, italic, underline, strikethrough, obfuscated, the 16 named colors, custom colors, gradients and shadow colors (also as gradients)
- Insert Translate, Score, Selector, Keybind, Block, Entity, Storage, Atlas and Player. Double-click one to change it; the list at the top left of the form turns it into another kind. Sprites for Atlas can be chosen from a searchable list, with pictures if this version of Minecraft is installed; those of the resource packs in the open folders are under their namespace, beside the atlases. A red border means the game has no such sprite. What you write in the forms is completed: commands, selectors, score holders, objectives, tags, NBT paths, IDs of items, entities and dialogs, translation keys and more, from the game's data of your version and from your datapack's own files. No other extension is needed. Score and Entity get a red border when their selector can mean more than one target. A dark red capsule is one that Minecraft refuses, so that the whole file or function is not loaded.
- Item lore is edited as a whole, one line per lore line
- Find and replace with match case, whole word and regular expressions, and pasting without formatting
- The form for click events explains allow_op_features: since 26.3, a command, dialog or custom action on a sign only works when the sign has allow_op_features:true.
- Click and hover events. The text shown on hover is edited the same way, with everything the page can do.
- Fonts, and insertion (text put into the chat box on Shift+click)
- Other properties are kept
- The pages of a written book are in one tab: arrows below the page turn it, or add a page past either end, and ✕ deletes it. Saving writes all pages
- Commands are written on one line, JSON files over several lines

### Where it works

- Commands: `tellraw`, `title`, `bossbar`, `scoreboard`, `team`, item components (`give`, `item`, `clear`, ...), entity and block data (`summon`, `setblock`, `data`, ...), `dialog` and more
- JSON: advancements, loot tables, item modifiers, dialogs, enchantments, recipes, `pack.mcmeta` and more

In command storage, which can hold anything, only the components of items (`{id: …, components: {…}}`) and what is written as a text component (`{text: …, color: …}`) are detected. Other strings (`data merge storage test {text:""}`) have a blue wavy underline: hover over one to treat it as a text component and edit it. Function arguments, NBT path filters and commands inside strings are not detected.

## Calculator

For Minecraft 26.3 and later: **`context_float_provider`** / **`context_int_provider`** files, **`/compute`** commands and the **`compute`** source of `data modify` are edited like a calculator. You type math, and it writes the JSON.

| You type | Written |
|---|---|
| `(1+1)` | `{"type": "minecraft:add", "inputs": [1, 1]}` |
| `(2+7)*3` | `{"type": "minecraft:mul", "inputs": [{"type": "minecraft:add", "inputs": [2, 7]}, 3]}` |
| `8/2(2)` | `8 / (2 * 2)` → `= 2` |

- Open it with the **Open Float/Int calculator** CodeLens above a provider file or a `compute` line, by Ctrl+Alt+click or Ctrl+click on a value, with **Ctrl+Alt+Enter**, or from the **Context Providers** view in the Explorer. It opens like the text component editor: in its own window, or beside (`datapackTexter.calculator.openIn`). The calculator and the text component editor share one window: whichever opens first makes it, the other opens its tabs there, and closing the window closes them all.
- Plain math: `+ - * /`, `%`, `//` (floor_div), `^`, `|a|`, `sqrt`, `sin`, `cos`, `tan`, `cot`, `sec`, `csc` (written with `sin` and `cos`, as providers have no others), `ceil`, `floor`, `round`, `truncate`, `max`, `min`, `avg`, `length`, `floor_mod`, `uniform`, `binomial`, `constant`, `weighted_list`, `conditional`, `number_dispatcher`, `from_int`, `from_float`. Any two values with no operator between them multiply (numbers, capsules, functions, constants and brackets, on either side): `5(2)` is `5 * 2`, `5sin(5)` is `5 * sin(5)`, `sin(5)2` is `sin(5) * 2`, `2pi` is `2 * pi`, and `2[Score]`, `[Score](1+2)` or two capsules side by side are products too. These bind tighter than `*` and `/`.
- Game data are capsules: Storage, Score, Environment, Enchantment, Reference and conditions (Chance, Predicate). Double-click one to edit it. As in the text component editor, a dark red capsule is one Minecraft refuses (and with it the whole provider or function), and a red edge means it may give nothing, such as a storage nothing in the datapack writes or an objective it does not create; the mouse over it says why. Copying keeps capsules as capsules, so they come back as they were when pasted. Score and Storage suggest the objectives, score holders and storages of your datapack, the same as the text component editor.
- Every function is a button with a description; buttons that cannot be used where the cursor is are turned off. Mistakes are shown in red and cannot be saved.
- The result is shown next to the output (`= 27`, or the average and range of random values). It is a preview: `from_float` rounding, conditions other than `random_chance`, tags and macros may differ from the game.
- `/compute`: `float` or `integer` is chosen beside the command. Only that, the provider and the scale are replaced when saving; `execute … run compute …` works too. Broken `compute` lines are underlined in red.
- `data modify … set|append|merge|prepend|insert <index> compute …`: the same, without a scale, as the game has none there.
- Macros such as `$(base) * 2` are written as they are and count as 0 in the result. They are allowed only on lines starting with `$`, which is added or removed when saving.
- Find and replace work as in the text component editor (Ctrl+F, Ctrl+H, match case, whole word, regular expressions, in selection); a capsule counts as one thing that is not text. Save, undo, redo and the find keys follow `datapackTexter.shortcuts.*`.
- As in the text component editor, changes are written only with Ctrl+S and closing with unsaved changes asks first. Unlike the text component editor, whose tabs do not come back after a restart, an open calculator comes back with its unsaved changes.

The calculator was the extension Datapack ComputER, which is now part of Datapack EditER. Its settings (`datapackComputer.*`) are still read until the new ones are set; uninstall Datapack ComputER, or both do everything twice.

## Item components

For Minecraft 1.20.5 to 26.4: the **item components** of items in your datapack are edited with forms that know their required values, dependencies and versions.

| Goal | How |
|---|---|
| Edit an item in a document | The **Edit components** CodeLens above the item, the context menu, or **Ctrl+Alt+C** |
| Create a new item | Command palette → **Datapack EditER: Create New Item** (export as `/give`, recipe, loot table and more) |
| Add a single component | Command palette → **Datapack EditER: Quickly Add Item Component** |
| Change the version | `MC x.y.z` in the status bar |

- Items are found in `.mcfunction` files (`give`, `item replace … with`, the tool of `loot … mine/fish`, items inside SNBT such as `summon` and `data`, macros and line continuations) and in `data/**/*.json` (recipe results, advancement icons, `set_components`, villager trades, `components` of item predicates and more).
- The top of the editor shows the item as the game does in the inventory: its picture, its name below it, and, with the mouse over it, its tooltip drawn as in the game, with every line it shows (enchantments, attribute modifiers, potion effects, trim, banner patterns, lore, …; none when the game hides it). The picture follows `item_model`, item definitions, tints, trims, banner patterns and the enchantment glint; blocks, chests, heads, banners and shields are drawn in 3D, and a texture that is not there is shown as the magenta and black squares of the game. Textures come from the installed game of the version of the editor and from the resource packs of the workspace.
- The `container` component is shown in the window of its block (chest, shulker box, furnace, hopper, brewing stand, …) with the items in their slots. Double-click a slot to edit its item in a tab of its own; the changes go back into the container. Drag items between slots, copy them with Ctrl+C and Ctrl+V, and empty a slot with Delete.
- Changes in the editor are written to the document at once, and the editor follows changes in the document. Ctrl+S in the editor saves the document, Ctrl+Z and Ctrl+Y undo and redo. Each item opens in its own tab; the `+` button opens another item of the open files, or a new one.
- It opens like the text component editor and the calculator, and shares their window (`datapackTexter.items.openIn`). Its tabs do not come back after a restart.
- Adding a component fills in its required values and the components it needs (`food` → `consumable`, `max_damage` → `damage`, …), and keeps conflicting ones apart (`max_stack_size` of items with durability). Values are checked: types, ranges, counts, choices, IDs of vanilla and of your workspace, and the components and values of the version, which comes from `pack.mcmeta`. Problems are shown in the editor and in the document, with quick fixes (Ctrl+.).
- A text component of the item (custom name, item name, the lore, …) has **Edit in TextER** at the bottom of its card, which starts folded: the text component editor opens on it in the file.
- Rules between components are written by hand and do not cover all hard-coded behaviour. Item predicates of commands such as `clear` and `execute if items` cannot be edited, and editing `components` in JSON reformats that object.

The item component editor was the extension Item ComponentER, which is now part of Datapack EditER. Its settings (`itemComponenter.*`) are still read until the new ones are set; uninstall Item ComponentER, or both do everything twice.

## Recipes

Recipes (JSON in a `recipe` or `recipes` folder) are edited in the window of the block they are made in, drawn with the texture of the installed game: crafting on a crafting table, smelting, blasting and smoking in their furnaces, campfire cooking, stonecutting, smithing (transform and trim) on a smithing table, and brewing on a brewing stand, with the pictures and names of the items. The type is chosen at the top, among the types of the Minecraft version of the datapack; the other fields of a type (experience, cooking time, recipe book group and category, trim pattern, …) are below the window.

| Goal | How |
|---|---|
| Edit a recipe | The **Edit Recipe (RecipER)** CodeLens at the top of the file, the context menu, or the button at the top right of the text editor |
| Change a slot | Double-click it, or press Enter on it; type an item ID, a `#tag`, or alternatives joined by `\|` |
| Copy, paste, empty a slot | Click it to choose it (arrow keys move), then Ctrl+C, Ctrl+V or Delete |
| Edit the components of the result | **Edit components of the result** in the toolbar or in the dialog of the result: the item component editor opens on it (unsaved changes are saved first) |
| Change the Minecraft version | **Minecraft** at the top right, as in the text component editor (`datapackTexter.minecraftVersion`) |
| Write a new recipe | Open the editor on an empty file: an empty crafting table. Fill in the slots and the result and save; the recipe is written as the version of the datapack reads recipes |

- Every recipe type of Java Edition (crafting shaped, shapeless, transmute, dye, imbue, decorated pot and the special ones; smelting, blasting, smoking, campfire cooking; stonecutting; smithing transform and trim; brewing), each written as its version writes it (ingredients as IDs or as `{item}` objects, results with or without a count), and shaped and shapeless recipes of Bedrock Edition. Each recipe keeps the way it is written; the editor warns when the Minecraft version of the datapack does not read it. A tag takes turns showing its items, from the datapack and the game. Items stay in the slots they are put in, while the file keeps the pattern as small as the game does.
- Item IDs are completed as the fields of the text component editor are: the items of the version of the datapack, and for ingredients the item tags of the game and of the workspace (`#planks` or `#minecraft:planks`). Arrow keys choose, Enter or Tab puts one in (in the part between `|`), Escape closes the list.
- It opens and saves as the text component editor does: in the window it shares with the other editors (`datapackTexter.recipes.openIn`), changes stay in the editor until Ctrl+S, with undo and redo (the shortcuts of `datapackTexter.shortcuts`), and ● marks unsaved changes. Closing it with unsaved changes asks whether to save them, and after a restart the tab comes back with them. When the file is changed elsewhere the editor follows it, or, with unsaved changes, says that saving replaces that change. Saving changes only what differs, so comments and the layout of the rest stay.

The recipe editor was RecipER, which is now part of Datapack EditER; uninstall RecipER, or both do everything twice.

## Advancements

Advancements (JSON in an `advancement` or `advancements` folder) are edited as a graph that flows from left to right: the parent and the display lead into the advancement itself, its criteria come out of it, the criteria meet in requirements (one criterion of a requirement is enough, every requirement is needed), and the rewards follow.

| Goal | How |
|---|---|
| Edit an advancement | The **Edit Advancement (AdvancementER)** CodeLens at the top of the file, the context menu of the explorer, the button at the top right of the text editor, or **Open Advancement Editor** in the command palette (choose one, or make a new one) |
| Add a part | **+ Parent**, **+ Display**, **+ Criterion** (common triggers and a search) and **+ Rewards** in the toolbar, or the right-click menu |
| Link parts | Drag the right dot of a part onto another, or onto empty space for a new one; click a link and press Delete to cut it |
| Edit a part | Double-click it: its form opens. Changes show in the graph and the output at once; **OK** keeps them, **Cancel** (Esc) takes them back |
| Move around | Left drag selects, wheel-button drag pans, the wheel zooms, F fits; Ctrl+Z, Ctrl+Y, Ctrl+D duplicates criteria |
| Change the Minecraft version | **Minecraft** at the top right, as in the other editors (`datapackTexter.minecraftVersion`) |
| See how advancements are linked | **View as Tree** in the toolbar or above the file: the trees of the datapack, as in the game. Double-click one to edit it |
| Make a child | In the tree, drag the dot at the right of an advancement onto empty space |
| Arrange the tree | Drag advancements anywhere (Shift: with all under them), or a whole tree by its name. **Auto layout** places them as the game does again |

- The conditions of a criterion are a form made per trigger and per Minecraft version from the definitions of [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc): conditions that are set are rows, those that are not yet are `+ name` chips, and entities, items, blocks and their components have forms of their own. What the game would refuse (missing or unknown keys, wrong values) is pointed out as Spyglass does; **Raw** edits the JSON as it is.
- IDs are completed as in the other editors: items, triggers, parents, functions, recipes, loot tables and the other registries of the version, with what the datapack has. Several IDs are joined by commas; `datapackTexter.namespacedIds` says whether `minecraft:` is written.
- The tab background can be chosen from the pictures of the installed game with **Choose a picture**, as the Atlas of the text component editor (`datapackTexter.spriteLimit` pictures at once).
- **Edit** next to a parent opens it in its own window; a parent that is not in the datapack is made first, from the game's own for `minecraft:` advancements.
- It opens and saves as the other editors do: in the window it shares with them (`datapackTexter.advancements.openIn`), changes stay in the editor until Ctrl+S, ● marks unsaved changes, closing it with unsaved changes asks whether to save them, and after a restart the tab comes back with them. Where the parts are drawn is kept per file, not in the file.

The advancement editor was AdvancementER, which is now part of Datapack EditER; uninstall AdvancementER, or both do everything twice.

## Enchantments

EnchantER edits the enchantments of a datapack (JSON in an `enchantment` folder, Minecraft 1.21 and later) with the forms of the item component editor, made from the definitions of [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc) for the Minecraft version of the datapack.

| Goal | How |
|---|---|
| Edit an enchantment | The **Edit Enchantment (EnchantER)** CodeLens at the top of the file, the context menu of the explorer, or the button at the top right of the text editor |
| Add an effect | The list of effects in the **Effects** tab, as the list of components of the item component editor: a click adds the effect, or one more of it (an enchantment, unlike an item, may have an effect more than once) |
| Change the name, items, weight, level and slots | The **General** tab; the name (`description`) also opens in the text component editor with **Edit in TextER** |
| Change the experience costs | The **Costs** tab: the cost at level 1 and its increase per level |

- Each effect component is a card with its form, as the components of the item component editor are: entity effects, level-based values and conditions are chosen from what the version has, and **Raw** edits the JSON as it is. What the game would refuse is pointed out at the top.
- It opens and saves as the other editors do: in their window (`datapackTexter.enchantments.openIn`), changes stay until Ctrl+S with undo and redo, ● marks unsaved changes, closing it with unsaved changes asks whether to save them, and after a restart the tab comes back with them. Saving changes only what differs, so comments and the layout of the rest stay.

## Predicates

PredicatER edits the predicates of a datapack (JSON in a `predicate` folder, `predicates` before 1.21) as a tree of conditions, with the values of the chosen condition beside it. The forms are made from the definitions of [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc) for the Minecraft version of the datapack.

| Goal | How |
|---|---|
| Edit a predicate | The **Edit Predicate (PredicatER)** CodeLens at the top of the file, the context menu of the explorer, or the button at the top right of the text editor |
| Add a condition | **+** on an AND, OR or empty NOT, or **Add condition** below the tree; the list can be searched. An empty file starts with the first one |
| Change a condition | Click it: its values are on the right, and those it may also have below them under **Optional properties**. The type can be changed, and values both types have stay |
| Group conditions | **AND**, **OR** and **NOT** put the chosen condition into a new group; **Ungroup** takes the only one out of it |
| Move conditions | Drag them before, after or into others, or Alt+↑ / Alt+↓. The arrow keys choose, Delete deletes |
| Write a number as a formula | Choose the object with a `type` for a score, a chance or another number (26.3 and later); **Edit in ComputER** beside it opens it in the calculator, which saves it into the predicate |
| Edit a condition of another file | **Edit in PredicatER** in the advancement editor, the enchantment editor (requirements) and the calculator (conditions); it is saved into that file |
| Use another predicate | **Another predicate** in the list; **Open this predicate** opens it |

- What the game would refuse is marked in the tree and told beside the value, with fixes. **No problems** or the number of them is at the top.
- Conditions written for another version (`condition` and lists before 26.3, `type` and IDs since) can be rewritten for that of the datapack with one click.
- It opens and saves as the enchantment editor does (`datapackTexter.predicates.openIn`).

## Item modifiers

ModifiER edits the item modifiers of a datapack (JSON in an `item_modifier` folder, `item_modifiers` before 1.21) as the functions they apply. The functions there are in the Minecraft version of the datapack are listed at the left; those of the modifier are cards at the right, with forms made from the definitions of [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc).

| Goal | How |
|---|---|
| Edit an item modifier | The **Edit Item Modifier (ModifiER)** CodeLens at the top of the file, the context menu of the explorer, or the button at the top right of the text editor |
| Add a function | Click it in the list, which can be searched. Clicking it again adds another one |
| Apply several functions | Just add them: two or more are put into a `sequence` and applied from the top down |
| Change their order | Drag a card by its head, or **↑** and **↓** |
| Apply one only sometimes | **+ condition** in its card (**+ conditions** before 26.3), then **Edit in PredicatER**. **+ Condition for all** is for all of them (26.3 and later) |
| Edit names, components, numbers | **Edit in TextER**, **Edit in Item ComponentER** and **Edit in ComputER** open them in the editor made for them |
| Edit the functions inside of a function | **Edit in ModifiER** opens them in a tab of their own |

- Functions written for another version (`function`, `conditions` and lists before 26.3, `type` and `condition` since) can be rewritten for that of the datapack with one click.
- It opens and saves as the enchantment editor does (`datapackTexter.modifiers.openIn`).

## Loot tables

LootER edits the loot tables of a datapack (JSON in a `loot_table` folder, `loot_tables` before 1.21): the pools and their entries at the left, the properties of the chosen one beside them, chances and a simulation at the right.

| Goal | How |
|---|---|
| Edit a loot table | The **Edit Loot Table (LootER)** CodeLens at the top of the file, the context menu of the explorer, or the button at the top right of the text editor |
| Set up a pool or an entry | Click it. Drag it to move it, also into a group or another pool. **Delete** removes it, **Ctrl+C** and **Ctrl+V** copy it, also to another table |
| Set the chances | Move the slider of an entry, or type its weight |
| Edit conditions, functions, components | **Edit in PredicatER**, **ModifiER**, **Item ComponentER** |
| See what drops | Choose the runs and the luck, then **Run Simulation** |

- The simulation follows the rolls, weights, quality, conditions and counts of the game, and opens tags and other loot tables. Conditions only the game can test, such as who killed the mob, are listed to choose whether they pass.
- Tables written for another version can be rewritten for that of the datapack with one click.
- It opens and saves as the enchantment editor does (`datapackTexter.loots.openIn`).

## Tags

TagER edits the tags of a datapack (JSON in a `tags` folder). It knows the registry from the folder, such as `tags/item` or `tags/worldgen/biome`, and lists only what is in it: the IDs of the Minecraft version, and those of the open folders. **Edit in TagER** beside a tag in other editors opens it, or creates its file where you say.

| Goal | How |
|---|---|
| Edit a tag | The **Edit Tag (TagER)** CodeLens at the top of the file, the context menu of the explorer, or the button at the top right of the text editor |
| Add something | Search it by ID or by its name in the game and click **+**, or double-click it. **Add All** adds everything that is listed |
| Select several | Click one, then another with **Shift** for all between them, or with **Ctrl** for one more. **Add Selected** or Enter adds those at the left, **Delete** removes them from the tag |
| See more at once | The button at the top right of the tag values shows each in one line |
| Add an ID of another pack | **+ Add custom entry** |
| Add or remove what is found | **Ctrl+F**, as in VS Code, with regular expressions: **Add** and **Remove** do it with all results, **+** and **−** with the current one |
| Let it be missing | Turn **Required** off |
| Change the order | Drag the cards |

- Tags that contain each other are found, also over other tags of the game and the open folders, and shown with their way. Tags that would make a circle cannot be added from the list.
- Pictures come from the installed game and the resource packs of the workspace; registries without pictures have icons.
- It opens and saves as the enchantment editor does (`datapackTexter.tags.openIn`).

## World generation

WorldER is the series of editors for the world generation of a datapack. Their previews are moved with the mouse, or with **W**, **A**, **S** and **D**; in 3D **Space**, **Shift** and the wheel go up and down. The 3D worlds of DensitER, Noise SettER and DimensionER are loaded in chunks from near to far, as in the game: you are in them and look around with the mouse.

### Dimension types

Dimension TypER edits dimension types (JSON in a `dimension_type` folder): open one with the **Edit Dimension Type (Dimension TypER)** CodeLens at the top of the file, the context menu of the explorer, or the button at the top right of the text editor.

- **Preset** starts from a dimension of the game, as it is in the Minecraft version of the datapack.
- The values are in tabs: geometry, visuals, gameplay, time, spawning, and (1.21.11 and later) the environment attributes, each with the fields its type needs.
- The picture shows the height, the limit for portals, the ceiling, and the colors of the sky and the clouds, and follows what is typed.
- Heights the game would refuse are said below their field, also those the definitions do not tell of.
- It opens and saves as the enchantment editor does (`datapackTexter.dimensionTypes.openIn`).

### Noises

NoisER edits noises (JSON in `worldgen/noise`): the first octave and the amplitudes with sliders, or a noise of the game as a preset. The noise is shown in five ways, as it is in a world with the seed you give:

| View | Shows |
|---|---|
| 2D Map | The values from above; drag to go over the world, turn the wheel to see more or less, and point at a place for its value |
| Waveform | The values along X |
| Octaves | Each octave as a wave, with its length in blocks and its share of the noise |
| 3D Height Map | The values as heights; drag to turn it around, and drag with the wheel held down to go over the world |
| Distribution | How often each value is, with the mean, the standard deviation, the lowest and the highest |

- **Threshold** brings out where the noise is above or below a value, and says how much that is.
- The eye beside an octave hides it in the pictures, and **S** shows it alone; the file stays as it is.
- From 26.3 noises have another form (`base_octave`, `octave_count`, `amplitude_modifiers`). A file in the form of another version can be converted with one click, and keeps its values.

### Density Functions

DensitER edits density functions (JSON in `worldgen/density_function`), which say where the ground is and where there is air. The functions are blocks within each other, or a formula such as `[Noise: hills] * 0.8 + [Gradient]`.

- The picture shows a section of the world, with the noises and functions of the datapack and of the game: its values, ground and air, in 3D (blocks, a height map, a smooth surface, or slices through it; seamless, or cut to a cube), a waveform, the distribution, or each step on its own.
- The eye of a block shows that function alone; the file stays as it is.
- The name of a block changes its kind, or wraps it in another function.
- Double-click a capsule in a formula to edit it in a tab of its own. The tabs follow each other as you type, and **Ctrl+S** in any of them saves all.
- Splines have an editor of their own: drag the points and their handles, or type the numbers, also for curves within a curve. Slopes can be computed, smooth or without overshoot, and the graph shows where the inputs of the world are. The world before and after a change can be compared.
- A function of the game can be edited too: **Import** writes what it is into the file in place of its ID, **Copy to my file** makes a file of the datapack from it and uses that in all places. **Edit in NoisER** at a noise opens its file, or a copy of the one of the game.
- A file in the form before 26.3 can be converted with one click, and keeps its values.

### Noise Settings

Noise SettER edits noise settings (JSON in `worldgen/noise_settings`), which make the terrain of a dimension: its heights and sea, the density functions it is made of, and the surface rules that choose its blocks.

- The world is shown with its blocks and water: in 3D as in DensitER, as a section or from above, as the values of one function, or as maps of the climate. The surface rules are applied for the biome you choose.
- Surface rules are read from above: **If** conditions, then a block or more rules. Click a capsule to edit it, drag a rule to move it, and click a block in the section to go to the rule that places it. The eye of a rule brings out its blocks.
- Rules and conditions in files of their own (`worldgen/material_rule` and `worldgen/material_condition`, from 26.3 on) open in it too, and are shown in a world of the game: a rule with its blocks, a condition as the places where it holds. **Edit** at the ID of a rule or a condition opens its file, or takes what the game has into this one.
- A density function written out in the file opens in DensitER, and is saved back into the file; one of the game is written into the file first, so that the game's own stays as it is. The world follows what is changed there, also before it is saved.
- Caves have the water and lava of their aquifers, as the game computes them.
- Rules that never run, and heights the game would refuse, are said.

### Dimensions

DimensionER edits dimensions (JSON in a `dimension` folder): the dimension type, the noise settings and where the biomes are. **Edit in Dimension TypER** and **Edit in Noise SettER** open their files, or copies of those of the game. The sky, fog and light of the type are seen in the 3D world while they are changed; as in the game, those of a biome go before them.

- **Multi Noise** places biomes by climate. A chart shows which biome is where for two values of the climate.
- **Edit in Biome SourcER** opens the source of the biomes in a tab of its own: all biomes at the left, a large map of the climates in the middle, whose areas you drag and resize, and the exact values at the right. The wheel zooms the map, and pressed it moves it. Biomes of the game and of your data packs can be added. **Take the list** puts the list of the game into the file.
- **Flat** has an editor for layers: drag them, and set their blocks and thickness.
- The preview is that of Noise SettER, with a map of the biomes. Click the map to see which entry a place comes from.

### World Presets

PresetER edits world types (`worldgen/world_preset`) and presets of flat worlds (`worldgen/flat_level_generator_preset`).

- A world type has its dimensions at the left; the one you choose is shown and edited at the right, as in DimensionER.
- A flat preset has its layers at the left and their picture at the right. **Code** is the line that the game takes under Presets.
- A checkbox puts the preset into the list of the game where a world is created.

### Timelines

TimelinER edits timelines (`timeline`, since 1.21.11): how the sky, the light and rules such as burning monsters change over the day.

- Colors are gradients, numbers are curves and other values are blocks. Double-click a track to add a keyframe, drag it to move it, press Del to remove it.
- At the right, a place plays the day with the other timelines of its dimension. Space plays and pauses.
- **Dimensions** puts the timeline into the tag of a dimension; it works only there.

### Biomes

BiomER edits biomes (JSON in a `worldgen/biome` folder), from the CodeLens **Edit Biome (BiomER)**, or from **Edit in BiomER** in DimensionER. The preview is a world of this biome in 3D, with its trees, plants, colors, snow and weather, or a section of that world in 2D, by day, at sunset and at night.

- **Climate**: temperature and downfall, with what falls and from which height on it snows.
- **Visual Effects**: colors. One that is not set is that of the climate or the dimension.
- **Mob Spawning**: the mobs of each category with their share. A group is `4` or `1-4`.
- **Features**: add, remove, drag. A feature that other biomes have in another order is marked: the game makes no world with both.

### Features

FeaturER edits features (JSON in a `worldgen/configured_feature` folder, or `worldgen/feature` since 26.3) placed features (`worldgen/placed_feature`) and block state providers (`worldgen/block_state_provider`), from the CodeLens **Edit Feature (FeaturER)**, or from BiomER.

- Each type has its own form: the parts of a tree, the targets of an ore, the shares of a selector.
- **3D** shows what comes of it with the textures of the installed game. **Section** cuts it, **Statistics** counts the blocks of many seeds.
- Noises that choose blocks open in NoisER, and conditions in the PredicatER of WorldER, a tree of conditions as in PredicatER. What is changed there is seen here at once, and is saved with the file.
- The 3D picture is moved with W, A, S, D, Space and Shift, as the others are.
- A placed feature shows its steps, how many tries are left after each, and one chunk with it. **Distribution** shows at which heights it is.
- Structure files, such as fossils, have no 3D preview.

### Carvers

CarvER edits caves and canyons (`worldgen/carver`, or `worldgen/configured_carver` before 26.3), from the CodeLens above the file or from the Carvers of BiomER.

- What is carved is computed as the game does it, block by block, for a seed and a dimension.
- **3D** shows a box that is cut through a cave, the world from within the cave, or nothing but the caves, through which one flies as in spectator mode. In the world, **Exact** lets the official server of the game make it.
- **Side View** and **Top View** mark it in the ground and on the map, **Cross Section** shows one tunnel or room with its floor level, and **Height** where they begin and what part of each layer is gone.
- **Statistics** counts the caves that hang together, their ways to the surface and those that meet caves made by noise. A click shows one in 3D.
- **Compare** shows what is new and what is gone against the saved file, in all views.

### Structures

StructurER edits structures (`worldgen/structure`) and structure sets (`worldgen/structure_set`). TemplatER edits what they are made of: template pools (`worldgen/template_pool`) and processor lists (`worldgen/processor_list`). They open from the CodeLens above the file, or from each other.

- **3D** puts a jigsaw structure together for a seed as the game does, with the structure files of the datapack or of the installed game. **Depth** shows it growing, **From above** is its plan, **Jigsaw** the tree of its pieces, **Statistics** what many seeds come to.
- A structure set is a map of where its structures are for a seed. Biomes are not taken into account, so in a world some of them are missing.
- Each entry of a pool is shown by itself, with its jigsaw blocks and with or without its processors.
- A processor list is tried on a structure file. **Statistics** lists which blocks became which.
- Structures that only the code of the game makes, such as strongholds and mineshafts, have no 3D preview.

### World AnalyzER

**Open World AnalyzER** in the command palette opens a window with three parts. There are buttons to it in StructurER and DimensionER too.

**World RenderER** shows the world of a seed, in any dimension of the game or of the open data packs, with the textures of the installed game, its structures and its rare features. With **Exact** the official Minecraft server, which is downloaded once you agree to the [Minecraft EULA](https://aka.ms/MinecraftEULA), makes the chunks on your computer, and every tree, flower, ore and block is shown as it made them; in DimensionER, Noise SettER and BiomER too. This needs the Java that the Minecraft launcher installs. **Fullbright** lights caves as at noon, and **Time** sets the time of the day. **Light** is for slower computers: it runs no server, and shows the world approximately. **Open World** shows a world that you played, with what was built in it, and follows it while the game saves; it is only read.

- **3D** is the ground of the seed, with trees, plants and snow as they are in each biome. Trees and plants do not stand where the game puts them, and buildings are not shown.
- **2D** is a map: Terrain, Elevation, Biome, Temperature, Downfall, Continentalness, Erosion, Weirdness, or the values of a density function. **Structure** and **Slime Chunk** are drawn over it. A double click goes to that place in 3D.
- **Screenshot…** puts a picture of the game beside the 3D view, over it, or splits the two. Paste what **F3+C** copies in the game to stand and look the same way, and set the FOV of the game.

**Seed ReversER** looks for seeds.

1. Add conditions: a structure, a biome, a slime chunk or a feature (sulfur springs, dungeons, pumpkins, desert wells, geodes, lone trees) that is there, or not there, at a place or within a radius of it. The pin takes the place from the map.
2. **Search** lists the possible seeds. **View in RenderER** shows one, with your conditions on its map. With other conditions the seeds that were found before are tried first. When conditions were only added, those that did not fit are not looked at again.

- A structure or feature shows the biomes it is in. Where there are several kinds, as of ruined portals, choose the one for the biome of the place; they are found by the names of biomes too.
- Structures count only where the game finds a right biome for them. Their exact start may differ by the shape of the ground, and strongholds are moved up to 7 chunks. They have to be in a structure set to be found.
- Turn off **Generate Structures** for a world that was made without them.
- Features are looked for by blocks. The seed tells where they are tried; whether something stands there depends on the ground too.
- To find the seed of your own world, give the exact chunks of structures (radius 0). The bar shows how much of the 64 bits of a seed the conditions tell, and each condition its part: with about 48 bits of structures only few seeds are left, and features settle which whole seed it is. Below it are the seeds that are left and the longest time it takes to look at all of them, at the speed of your computer. A warning tells when nothing fits though it should. **Likely** marks seeds that the game may have chosen itself. **End Pillars** takes the heights of the ten pillars of the End, which tell 16 of the 48 bits of structures. If the seed was left blank when the world was made, check **The seed was left blank**: 65,536 times fewer seeds are looked at.
- Seeds that do not fit all conditions are listed at **Candidate seeds**, with the conditions they miss. Move the slider to see those that fit a share of them. With more than 15 Structure Seeds only seeds are looked for that miss one or two.
- **F3+C** in a condition takes the place that F3+C copied in the game. The button beside **Conditions** copies all of them as text, which **Paste conditions** reads again. Above the conditions, block and chunk coordinates are converted either way.

**Coordinate ResolvER** tells where some blocks are by how they lie: grass, dirt, sand, stone, netherrack and others are turned by their coordinates alone. **Save resource pack** makes a pack that puts an arrow on these blocks; turn it on in the game. Press **+** to put a block down, and press it again until it looks as in the game, with north at the top. For a screenshot that is there already, choose **Textures of the game**, or let an AI read it: send it the screenshot with the text file that is in the resource pack (or **Save AI prompt**), and paste its answer into the box. The AI has to be able to run Python. Each block halves the places that are left once or twice; about 16 blocks tell one place within 10,000 blocks. Give the heights as narrowly as you can. **Screenshot…** reads them for you, on your own computer: with the resource pack at once, and with the textures of the game after a click on each corner of one block.
- A biome alone takes longer to look for than a structure. With both, the structures are looked at first.

## Dialogs

DialogER shows a dialog (Minecraft 1.21.6 and later) as the game does, and edits it. **Edit Dialog (DialogER)** is above files in a `dialog` folder and above `dialog show` commands of functions.

| To | Do |
|---|---|
| Add a message, item, input or button | **+ Add element** at the lower left |
| Choose what to edit | Click it in the list or in the preview |
| Change the order | Drag it in the list |
| Style a text, change an item | **Edit in TextER**, **Edit in Item ComponentER** |
| Try the dialog | **Try** above the preview; a click on a button says what it runs |
| Use a macro (functions only) | Write `$(name)` in a text or number; the line gets its `$` when it is saved |

The preview is drawn with the installed game and the resource packs of the workspace. In a line that starts with `$`, the function fills every `$(name)` first, those of a command template too, so inputs of the player need a dialog in a JSON file.

## pack.mcmeta

**Auto Fill** at the top of a `pack.mcmeta` writes the formats of a version: choose **Data pack** or **Resource pack**, enter the version (`26.4`, or a snapshot such as `26.4-snapshot-3` or `25w31a`) and press Enter. An empty file gets this:

```json
{ "pack": { "pack_format": 129, "min_format": 129, "max_format": 129, "description": "" } }
```

- `min_format` and `max_format` are written since 1.21.9 (25w31a), as the game takes no pack without them; before that only `pack_format` is.
- In a file that has something already, only its formats change. Ctrl+Z takes it back.
- The versions since 1.14 are part of the extension; newer ones are fetched from [misode/mcmeta](https://github.com/misode/mcmeta) when the popup opens.

**Edit Filter (FiltER)** beside it opens FiltER, which hides files of the packs loaded before yours, those of the game too (Minecraft 1.19 and later).

| Goal | How |
|---|---|
| Hide files | Click a kind at the left, such as Recipes; in its card, **Hide all**, or choose files and folders in the field |
| Find a file | Type its name in the search at the left; click it to hide it, and again to show it |
| Hide files of other packs | **Own pattern**: regular expressions for the namespace and the path |

- The files are those of the version the pack is for. A pack for versions both before and since 1.21 gets patterns for both folder names (`^recipes?/`).
- It opens and saves as the enchantment editor does (`datapackTexter.filters.openIn`).

## Settings

| Setting | Description |
|---|---|
| `datapackTexter.language` | The language of the editor: Auto (by default; the language of VS Code if `lang/` has a file for it, otherwise English), or one of the files in `lang/` (`en_us` English, `ko_kr` 한국어, `ja_jp` 日本語, `zh_cn` 简体中文, `es_es` Español) |
| `datapackTexter.telemetry` | Send [usage statistics](#usage-statistics) every 30 minutes of use while VS Code's telemetry is on (true by default) |
| `datapackTexter.minecraftVersion` | The Minecraft version you are making a datapack for: Auto (by default) or 1.20.5 to 26.4 |
| `datapackTexter.textEditor.openIn` | Open the editor in a new window or beside the text editor |
| `datapackTexter.calculator.openIn` | Open the calculator in a new window or beside the text editor |
| `datapackTexter.namespacedIds` | Write new IDs with `minecraft:` (`minecraft:stick`, `minecraft:add`) rather than without it (true by default), in every editor: what completion puts in, the types of the calculator, and the components and items the item component editor adds. It was `datapackTexter.calculator.namespacedTypes`, which is read until this one is set |
| `datapackTexter.calculator.codeLens` | Show the "Open calculator" CodeLens (true by default) |
| `datapackTexter.calculator.samples` | Random samples used to preview random values, 50 to 20000 (2000 by default) |
| `datapackTexter.items.openIn` | Open the item component editor in a new window or beside the text editor |
| `datapackTexter.items.version` | The Minecraft version of the item component editor: auto (by default; from `pack.mcmeta`) or 1.20.5 to 26.4 |
| `datapackTexter.items.codeLens` / `completion` / `hover` / `diagnostics` / `hints` | The item component links above items, completion (turn it off if it overlaps with Spyglass), documentation on hover, problems, and hints among them (all true by default) |
| `datapackTexter.recipes.openIn` | Open the recipe editor in a new window or beside the text editor |
| `datapackTexter.recipes.codeLens` | Show "Edit Recipe (RecipER)" above recipe files (true by default) |
| `datapackTexter.advancements.openIn` | Open the advancement editor in a new window or beside the text editor |
| `datapackTexter.advancements.codeLens` | Show "Edit Advancement (AdvancementER)" above advancement files (true by default) |
| `datapackTexter.enchantments.openIn` | Open the enchantment editor in a new window or beside the text editor |
| `datapackTexter.enchantments.codeLens` | Show "Edit Enchantment (EnchantER)" above enchantment files (true by default) |
| `datapackTexter.predicates.openIn` | Open the predicate editor in a new window or beside the text editor |
| `datapackTexter.predicates.codeLens` | Show "Edit Predicate (PredicatER)" above predicate files (true by default) |
| `datapackTexter.modifiers.openIn` | Open the item modifier editor in a new window or beside the text editor |
| `datapackTexter.modifiers.codeLens` | Show "Edit Item Modifier (ModifiER)" above item modifier files (true by default) |
| `datapackTexter.filters.openIn` | Open the filter editor in a new window or beside the text editor |
| `datapackTexter.dialogs.openIn` | Open the dialog editor in a new window or beside the text editor |
| `datapackTexter.dialogs.codeLens` | Show "Edit Dialog (DialogER)" above dialog files and `dialog show` commands (true by default) |
| `datapackTexter.loots.openIn` | Open the loot table editor in a new window or beside the text editor |
| `datapackTexter.loots.codeLens` | Show "Edit Loot Table (LootER)" above loot table files (true by default) |
| `datapackTexter.tags.openIn` | Open the tag editor in a new window or beside the text editor |
| `datapackTexter.tags.codeLens` | Show "Edit Tag (TagER)" above tag files (true by default) |
| `datapackTexter.dimensionTypes.openIn` | Open the dimension type editor in a new window or beside the text editor |
| `datapackTexter.dimensionTypes.codeLens` | Show "Edit Dimension Type (Dimension TypER)" above dimension type files (true by default) |
| `datapackTexter.3d.inverted` | Turn the 3D pictures of WorldER against the mouse (false by default) |
| `datapackTexter.3d.renderDistance` | How far one sees in the 3D worlds of WorldER, in chunks (16 by default, 2 to 32) |
| `datapackTexter.2d.moveSpeed` | How many times as fast the keys move the 2D previews of WorldER (1 by default). In 3D the speed is set in the preview |
| `datapackTexter.noises.openIn` | Open the noise editor in a new window or beside the text editor |
| `datapackTexter.noises.codeLens` | Show "Edit Noise (NoisER)" above noise files (true by default) |
| `datapackTexter.densities.openIn` | Open the density function editor in a new window or beside the text editor |
| `datapackTexter.densities.codeLens` | Show "Edit Density Function (DensitER)" above density function files (true by default) |
| `datapackTexter.noiseSettings.openIn` | Open the noise settings editor in a new window or beside the text editor |
| `datapackTexter.noiseSettings.codeLens` | Show "Edit Noise Settings (Noise SettER)" above noise settings files (true by default) |
| `datapackTexter.dimensions.openIn` | Open the dimension editor in a new window or beside the text editor |
| `datapackTexter.dimensions.codeLens` | Show "Edit Dimension (DimensionER)" above dimension files (true by default) |
| `datapackTexter.biomes.openIn` | Open the biome editor in a new window or beside the text editor |
| `datapackTexter.biomes.codeLens` | Show "Edit Biome (BiomER)" above biome files (true by default) |
| `datapackTexter.features.openIn` | Open the feature editor in a new window or beside the text editor |
| `datapackTexter.presets.openIn` | Open the preset editor in a new window or beside the text editor |
| `datapackTexter.features.codeLens` | Show "Edit Feature (FeaturER)" above feature files (true by default) |
| `datapackTexter.presets.codeLens` | Show "Edit World Preset (PresetER)" above preset files (true by default) |
| `datapackTexter.timelines.openIn` | Open the timeline editor in a new window or beside the text editor |
| `datapackTexter.timelines.codeLens` | Show "Edit Timeline (TimelinER)" above timeline and world clock files (true by default) |
| `datapackTexter.biomeSources.openIn` | Open Biome SourcER in a new window or beside the text editor |
| `datapackTexter.worldPredicates.openIn` | Open the predicate editor of WorldER in a new window or beside the text editor |
| `datapackTexter.universal.font` | The font of the previews that show what the game shows (tooltips of items, the screen of DialogER): the font of VS Code (by default) or the font of Minecraft, read from the installed game. It was `datapackTexter.items.tooltipFont`, which is read until this one is set |
| `datapackTexter.tabIcons` | The icons of the tabs of the editors: the icon the file icon theme of VS Code gives the edited file (by default; themes drawn with a font, such as Seti, have none), or items of Minecraft read from the installed game: a book and quill (text components), a diamond pickaxe (item components), redstone dust (calculator), a crafting table (recipes), a grass block (advancements), an enchanted book (enchantments) |
| `datapackTexter.tabSize` | Spaces for each level of indentation in JSON files, 1 to 16 (4 by default) |
| `datapackTexter.maximizeDelay` | Seconds from when the editor window is created until it is maximized, 0.1 to 1.5 (0.2 by default, Windows only) |
| `datapackTexter.minecraftFolder` | The `.minecraft` folder, for the pictures of sprites (the usual place by default) |
| `datapackTexter.spriteLimit` | How many pictures the lists for Atlas and the tab background of the advancement editor show at once: 1 or more, or -1 for no limit (800 by default) |
| `datapackTexter.showLists` | Whether forms show lists below their fields, as for Score, Keybind and fonts (false by default). Completion while writing works either way |
| `datapackTexter.recentColors` | How many of the colors used last the color picker shows: 0 to 256 (16 by default) |

### Shortcuts

Every shortcut can be changed in the settings. Write it like `Ctrl+Shift+B`, separate several with `|`, or leave it empty for none. Opening with Ctrl+click and Ctrl+Alt+click is fixed.

| Setting | Action | Default |
|---|---|---|
| `datapackTexter.shortcuts.save` | Save | `Ctrl+S` |
| `datapackTexter.shortcuts.undo` | Undo | `Ctrl+Z` |
| `datapackTexter.shortcuts.redo` | Redo | `Ctrl+Y`, `Ctrl+Shift+Z` |
| `datapackTexter.shortcuts.bold` | Bold | `Ctrl+B` |
| `datapackTexter.shortcuts.italic` | Italic | `Ctrl+I` |
| `datapackTexter.shortcuts.underlined` | Underline | `Ctrl+U` |
| `datapackTexter.shortcuts.strikethrough` | Strikethrough | `Ctrl+Shift+X` |
| `datapackTexter.shortcuts.obfuscated` | Obfuscated | `Ctrl+Shift+O` |
| `datapackTexter.shortcuts.clear` | Clear formatting | `Ctrl+\` |
| `datapackTexter.shortcuts.pastePlain` | Paste without formatting | `Ctrl+Shift+V` |
| `datapackTexter.shortcuts.find` | Find | `Ctrl+F` |
| `datapackTexter.shortcuts.replace` | Find and replace | `Ctrl+H` |
| `datapackTexter.shortcuts.findNext` | Next match, in the find box | `Enter` |
| `datapackTexter.shortcuts.findPrevious` | Previous match, in the find box | `Shift+Enter` |
| `datapackTexter.shortcuts.replaceOne` | Replace one, in the replace box | `Enter` |
| `datapackTexter.shortcuts.replaceAll` | Replace all, in the find and the replace box, as in VS Code | `Ctrl+Alt+Enter` |
| `datapackTexter.shortcuts.closeFind` | Close the find widget | `Escape` |
| `datapackTexter.shortcuts.matchCase` | Match case | `Alt+C` |
| `datapackTexter.shortcuts.wholeWord` | Match whole word | `Alt+W` |
| `datapackTexter.shortcuts.regex` | Use regular expression | `Alt+R` |
| `datapackTexter.shortcuts.preserveCase` | Preserve case | `Alt+P` |
| `datapackTexter.shortcuts.findInSelection` | Find in selection | `Alt+L` |

### Minecraft versions

**Auto** takes the version from `pack_format` in the `pack.mcmeta` around the file. If that cannot be read, is not that of a release, or is older than 1.20.5, the newest version is used. You can choose another version at the top right of the editor or in the settings (`datapackTexter.minecraftVersion`).

- Before 1.21.5, components in items, entities and blocks are strings of JSON, and events are called `clickEvent` and `hoverEvent`. Both are read and written that way.
- Shadow colors need 1.21.4, the click events `show_dialog` and `custom` 1.21.6, Atlas and Player 1.21.9, and their fallback and NBT without coloring 26.1. What a version does not have is marked in red.
- The sprites of Atlas are those of the chosen version.

## Notes

- On macOS, Ctrl is Cmd, and the delete key removes what is chosen too. With a touchpad, hold Space and drag where the wheel button is dragged with a mouse.
- The editor window is maximized when it opens on Windows. For this, the extension runs a small PowerShell helper while VS Code is open.
- Data formats come from [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc), command syntax from [mcmeta](https://github.com/misode/mcmeta). The calculator follows `context_float.mcdoc` and `context_int.mcdoc` of vanilla-mcdoc, [misode's context provider generators](https://misode.github.io/context-float-provider/) and the [Minecraft Wiki on /compute](https://minecraft.wiki/w/Commands/compute).

- The texts of the extension are in `lang/` (`en_us.json`, `ko_kr.json`, `ja_jp.json`, `zh_cn.json`, `es_es.json`), under keys as Minecraft names them (`text.…`, `computer.…`, `component.…`, `recipe.…`, and `package.…` for the commands and settings). The names of the game (items, enchantments, …) come from the installed game, in the same language.
- Japanese, Simplified Chinese and Spanish were translated by AI and have not been checked by native speakers yet. If a text is wrong or reads oddly, please report it in the [issues](https://github.com/DDAVID050A/datapack-texter/issues) with the language, the text and a better one.
- To add a language, copy `lang/en_us.json` to `lang/<code>.json` with the code of the game (`ja_jp`, `de_de`, `zh_cn`, …), translate the texts, set `language.name` (as the language names itself) and `language.code`, and run `npm run build`. The build adds it to the `datapackTexter.language` setting and writes the `package.nls.<locale>.json` of the commands and settings; Auto picks it where VS Code is in that language. Keys left out stay English.

## Usage statistics

To see which editors are worth more work, Datapack EditER sends this every 30 minutes while an editor is used, **while the telemetry of VS Code is on**, and nothing else:

```json
{ "version": "1.11.2", "language": "en_us", "first": true, "editors": { "text": { "opens": 2, "minutes": 12, "first": true } } }
```

- `first` says whether it is the first report of the day (and the first with that editor), so that a day of use counts once. It is worked out on your computer.
- The server adds the **country** the request came from (told by Cloudflare) and the day. Reports are added to the sums of the day and not kept, and the sums are **deleted after a year**. Countries, languages, versions and editors are summed apart, which limits how specific they are.
- The code of the server **neither reads nor stores IP addresses**, and its logs are off. Cloudflare, which runs it, sees the address of every request, as any server does ([its privacy policy](https://www.cloudflare.com/privacypolicy/)).
- There is **no ID** of you or your computer, and nothing of your files, their names or paths, your settings or your projects.
- It follows the telemetry setting of VS Code: nothing is counted or sent while `telemetry.telemetryLevel` is not `all`. A notice says so once, before anything is sent. To send nothing while VS Code's telemetry is on, turn off `datapackTexter.telemetry`. If you declined or closed the question that 1.9.0 asked, nothing is sent. What was counted but not sent is deleted when it is turned off. What was sent cannot be found again to delete it, as nothing tells whose it is.
- The code: [`src/usage`](https://github.com/DDAVID050A/datapack-texter/tree/main/src/usage) and the server in [`telemetry`](https://github.com/DDAVID050A/datapack-texter/tree/main/telemetry).

## Acknowledgements

Special thanks to [Spyglass](https://github.com/SpyglassMC/Spyglass) and its documentation for providing essential resources and references that made the development of this extension possible.

The Spyglass project has been an invaluable resource for Minecraft datapack development.

---

This is not an official Minecraft product. It is not approved by or associated with Mojang or Microsoft.

---

## 한국어

*예전 이름은 Datapack TextER입니다. TextER는 이제 텍스트 편집 창의 이름입니다.*

**마인크래프트 데이터팩을 WYSIWYG(보이는 그대로 게임에 나오는) 방식으로 편집하는 최고의 도구.**

Minecraft: Java Edition 데이터팩의 Text Component를 문서처럼, context provider와 `/compute` 명령어를 계산기처럼, 아이템 구성 요소를 폼으로, 제작법을 제작대에서, 발전과제를 그래프로, 인챈트를 폼으로, 조건식을 트리로, 아이템 수정자를 함수 목록으로, 전리품 표를 확률과 시뮬레이션으로, 태그를 레지스트리의 목록에서 골라, 차원 유형을 차원의 그림과 함께, 노이즈를 세계에서 갖는 값을 보며 편집합니다.

▶ [전체 영상 보기 (YouTube)](https://youtu.be/ZB28Wy_q8oI)

### 사용 방법

1. `.mcfunction` 파일이나 데이터팩 JSON 파일을 엽니다. 텍스트 구성 요소에 점선 밑줄이 표시됩니다.
2. **Ctrl+클릭** 또는 **Ctrl+Alt+클릭**하면 새 창에서 열립니다.
3. 글을 쓰고 서식을 지정합니다.
4. **Ctrl+S**를 누릅니다. 그 전에는 파일에 반영되지 않습니다.
5. 여러 개를 함께 다루려면 다른 것을 Ctrl+클릭하거나 창 오른쪽 위의 **+**를 누릅니다. 각각 별도의 탭으로 열립니다.

우클릭 메뉴의 **텍스트 구성 요소 편집**으로도 열 수 있습니다. `tellraw @a `(끝에 공백)처럼 아직 내용이 없는 명령어는 이 방법을 쓰세요.

### 기능

- 굵게, 기울임, 밑줄, 취소선, 난독화, 기본 16색, 사용자 지정 색, 그라데이션, 그림자 색(그라데이션 포함)
- Translate, Score, Selector, Keybind, Block, Entity, Storage, Atlas, Player 삽입. 더블클릭하면 수정할 수 있고, 창 왼쪽 위의 목록에서 다른 종류로 바꿀 수 있습니다. Atlas의 스프라이트는 목록에서 검색해 고를 수 있고, 해당 버전의 마인크래프트가 설치되어 있으면 그림도 보입니다. 열린 폴더에 리소스팩이 있으면 아틀라스 옆의 목록에서 네임스페이스를 골라 그 스프라이트도 쓸 수 있습니다. 테두리가 빨간색이면 게임에 없는 스프라이트입니다. 입력 칸은 자동 완성됩니다: 명령어, 선택자, 점수 이름, 스코어보드, 태그, NBT 경로, 아이템·엔티티·대화 상자 ID, 번역 키 등을 해당 버전의 게임 자료와 데이터팩의 파일에서 찾아 보여 줍니다. 다른 확장은 필요하지 않습니다. Score와 Entity는 선택자가 둘 이상을 가리킬 수 있으면 테두리가 빨간색이 됩니다. 진한 빨간색 캡슐은 마인크래프트가 받아들이지 않아 파일이나 함수 전체가 무시되는 것입니다.
- 아이템 lore는 한 줄이 lore 한 줄이 되도록 전체를 한 번에 편집
- 찾기와 바꾸기(대소문자, 단어 단위, 정규식), 서식 없이 붙여넣기
- 클릭 이벤트 창에서 allow_op_features를 설명합니다: 26.3부터 표지판의 명령어·대화 상자·사용자 지정 동작은 표지판에 allow_op_features:true가 있어야 작동합니다.
- 클릭 이벤트와 호버 이벤트. 호버할 때 보이는 글자도 본문과 똑같이 모든 기능으로 편집할 수 있습니다.
- 글꼴(`font`)과 삽입 텍스트(`insertion`, Shift+클릭하면 채팅창에 입력되는 텍스트)
- 다른 속성은 그대로 유지
- 쓰인 책의 페이지는 한 탭에서 수정합니다. 아래 화살표로 페이지를 넘기고, 양 끝에서는 페이지를 추가하며, ✕로 삭제합니다. 저장하면 모든 페이지가 함께 저장됩니다
- 명령어는 한 줄, JSON은 여러 줄로 출력

### 계산기

마인크래프트 26.3 이상: **`context_float_provider`** / **`context_int_provider`** 파일, **`/compute`** 명령어, `data modify`의 **`compute`** source를 계산기처럼 편집합니다. 수식을 입력하면 JSON으로 써 줍니다.

| 입력 | 결과 |
|---|---|
| `(1+1)` | `{"type": "minecraft:add", "inputs": [1, 1]}` |
| `(2+7)*3` | `{"type": "minecraft:mul", "inputs": [{"type": "minecraft:add", "inputs": [2, 7]}, 3]}` |
| `8/2(2)` | `8 / (2 * 2)` → `= 2` |

- provider 파일이나 `compute` 줄 위의 **Float/Int 계산기 열기** CodeLens, 값에서 Ctrl+Alt+클릭 또는 Ctrl+클릭, **Ctrl+Alt+Enter**, 탐색기의 **Context Providers** 뷰로 엽니다. 텍스트 구성 요소 편집 창처럼 새 창이나 옆에 열립니다 (`datapackTexter.calculator.openIn`). 계산기와 텍스트 구성 요소 편집 창은 한 창을 함께 씁니다: 먼저 연 쪽이 창을 만들고, 다른 쪽은 그 창에 탭으로 열리며, 창을 닫으면 모두 닫힙니다.
- 일반 수식: `+ - * /`, `%`, `//`(floor_div), `^`, `|a|`, `sqrt`, `sin`, `cos`, `tan`·`cot`·`sec`·`csc`(provider에 없어서 `sin`과 `cos`로 바꿔 씀), `ceil`, `floor`, `round`, `truncate`, `max`, `min`, `avg`, `length`, `floor_mod`, `uniform`, `binomial`, `constant`, `weighted_list`, `conditional`, `number_dispatcher`, `from_int`, `from_float`. 두 값이 연산자 없이 붙어 있으면 곱셈입니다(숫자, 캡슐, 함수, 상수, 괄호, 어느 쪽이든): `5(2)`는 `5 * 2`, `5sin(5)`는 `5 * sin(5)`, `sin(5)2`는 `sin(5) * 2`, `2pi`는 `2 * pi`이고, `2[Score]`, `[Score](1+2)`, 나란히 붙은 캡슐 두 개도 곱셈입니다. 이런 곱셈은 `*` `/`보다 먼저 계산합니다.
- 게임 데이터는 캡슐입니다: Storage, Score, Environment, Enchantment, Reference, 조건(Chance, Predicate). 더블클릭하면 편집합니다. 텍스트 구성 요소 편집 창처럼 진한 빨간색 캡슐은 마인크래프트가 받아들이지 않아 provider나 함수 전체가 무시되는 것이고, 빨간 테두리는 데이터팩에서 쓰지 않는 스토리지나 만들지 않는 목표처럼 아무 값도 나오지 않을 수 있는 것입니다. 마우스를 올리면 이유가 나옵니다. 복사해도 캡슐 그대로 복사되어, 붙여 넣으면 다시 캡슐이 됩니다. Score와 Storage는 텍스트 구성 요소 편집 창과 같이 데이터팩의 목표, 점수 소유자, 스토리지를 자동 완성합니다.
- 모든 함수가 설명이 달린 버튼으로 있고, 커서 자리에서 쓸 수 없는 버튼은 꺼집니다. 틀린 곳은 빨간색으로 보이고 저장되지 않습니다.
- Output 옆에 결과값이 보입니다(`= 27`, 랜덤이면 평균과 범위). 미리보기이므로 `from_float`의 반올림, `random_chance` 외의 조건, 태그, 매크로는 게임과 다를 수 있습니다.
- `/compute`: 명령어 옆에서 `float`와 `integer`를 고를 수 있습니다. 저장하면 이것과 provider, scale만 바뀝니다. `execute … run compute …`도 됩니다. 틀린 `compute` 줄에는 빨간 밑줄이 생깁니다.
- `data modify … set|append|merge|prepend|insert <index> compute …`: 같은 방식이며, 게임에 없으므로 scale은 없습니다.
- `$(base) * 2` 같은 매크로는 그대로 쓰고, 결과값에서는 0으로 봅니다. `$`로 시작하는 줄에서만 쓸 수 있으며, 저장할 때 `$`를 붙이거나 뗍니다.
- 텍스트 구성 요소 편집 창과 같은 찾기/바꾸기를 씁니다(Ctrl+F, Ctrl+H, 대소문자 구분, 단어 단위, 정규식, 선택 영역에서). 캡슐은 글자가 아닌 한 덩어리로 봅니다. 저장, 실행 취소, 다시 실행, 찾기 단축키는 `datapackTexter.shortcuts.*`를 따릅니다.
- 텍스트 구성 요소 편집 창처럼 Ctrl+S를 눌러야 저장되고, 저장하지 않고 닫으면 먼저 묻습니다. 다시 시작하면 돌아오지 않는 텍스트 구성 요소 편집 창과 달리, 열려 있던 계산기는 저장하지 않은 내용과 함께 돌아옵니다.

계산기는 원래 Datapack ComputER라는 확장이었고, 이제 Datapack EditER에 들어 있습니다. 새 설정을 정하기 전까지는 예전 설정(`datapackComputer.*`)도 읽습니다. 같은 기능이 두 번씩 동작하지 않도록 Datapack ComputER는 제거하세요.

### 아이템 구성 요소

마인크래프트 1.20.5 ~ 26.4: 데이터팩에 있는 아이템의 **아이템 구성 요소**를, 필수 값·의존 관계·버전을 아는 폼으로 편집합니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 문서의 아이템 편집 | 아이템 위의 **구성 요소 편집** CodeLens, 우클릭 메뉴, 또는 **Ctrl+Alt+C** |
| 새 아이템 만들기 | 명령 팔레트 → **Datapack EditER: 새 아이템 만들기** (`/give`, 조합법, 루트 테이블 등으로 내보내기) |
| 구성 요소 하나만 추가 | 명령 팔레트 → **Datapack EditER: 아이템 구성 요소 빠르게 추가** |
| 버전 바꾸기 | 상태 표시줄의 `MC x.y.z` |

- `.mcfunction` 파일(`give`, `item replace … with`, `loot … mine/fish`의 도구, `summon`·`data` 등의 SNBT 안에 있는 아이템, 매크로와 줄 이어쓰기)과 `data/**/*.json`(조합법 결과, 발전 과제 아이콘, `set_components`, 주민 거래, 아이템 조건의 `components` 등)에서 아이템을 찾습니다.
- 편집 창 맨 위에 게임 인벤토리에서 보이는 그대로 아이템을 보여 줍니다: 그림, 그 아래의 이름, 그림에 마우스를 올리면 게임에서 보이는 모든 줄이 들어간 게임 그대로의 툴팁(인챈트, 속성 수정자, 물약 효과, 갑옷 장식, 현수막 무늬, 설명 등; 게임에서 숨기면 나오지 않음). 그림은 `item_model`, 아이템 정의, 색조, 갑옷 장식, 현수막 무늬, 인챈트 반짝임을 따르고, 블록·상자·머리·현수막·방패는 입체로 그립니다. 없는 텍스처는 게임처럼 자홍색과 검은색 격자로 보입니다. 텍스처는 편집 창 버전의 설치된 게임과 작업 영역의 리소스 팩에서 읽습니다.
- `container` 구성 요소는 그 블록의 창(상자, 셜커 상자, 화로, 호퍼, 양조기 등)에 아이템이 칸마다 들어간 모습으로 보입니다. 칸을 더블 클릭하면 그 칸의 아이템을 새 탭에서 편집하고, 바꾼 내용은 컨테이너로 돌아갑니다. 아이템을 끌어 다른 칸으로 옮기거나 Ctrl+C와 Ctrl+V로 복사하고, Delete 키로 칸을 비웁니다.
- 편집 창에서 바꾼 내용은 문서에 바로 들어가고, 문서를 고치면 편집 창도 바뀝니다. 편집 창에서 Ctrl+S를 누르면 문서가 저장되고, Ctrl+Z와 Ctrl+Y로 되돌리거나 다시 실행합니다. 아이템마다 탭으로 열리며, `+` 버튼으로 열린 파일의 다른 아이템이나 새 아이템을 엽니다.
- 텍스트 구성 요소 편집 창·계산기처럼 열리고 그 창을 함께 씁니다(`datapackTexter.items.openIn`). 다시 시작하면 탭이 돌아오지 않습니다.
- 구성 요소를 추가하면 필수 값과 함께 필요한 구성 요소(`food` → `consumable`, `max_damage` → `damage` 등)를 채우고, 충돌하는 것(내구도가 있는 아이템의 `max_stack_size`)을 맞춥니다. 형식, 범위, 개수, 선택지, 바닐라와 작업 영역의 ID, 그리고 `pack.mcmeta`에서 읽은 버전의 구성 요소와 값을 검사합니다. 문제는 편집 창과 문서에 표시되고 빠른 수정(Ctrl+.)으로 고칠 수 있습니다.
- 아이템의 텍스트 구성 요소(사용자 지정 이름, 아이템 이름, 설명(로어) 등) 카드(처음에는 접혀 있음) 맨 아래의 **TextER에서 수정**을 누르면 파일 안의 그 구성 요소를 텍스트 구성 요소 편집 창으로 엽니다.
- 구성 요소 사이의 규칙은 직접 작성한 것이라 하드코딩된 동작을 모두 다루지는 않습니다. `clear`, `execute if items` 같은 명령의 아이템 조건은 편집할 수 없고, JSON의 `components`를 편집하면 그 객체의 형식이 다시 정리됩니다.

아이템 구성 요소 편집 창은 원래 Item ComponentER라는 확장이었고, 이제 Datapack EditER에 들어 있습니다. 새 설정을 정하기 전까지는 Item ComponentER의 설정(`itemComponenter.*`)도 읽습니다. 두 확장이 같은 일을 두 번 하지 않도록 Item ComponentER는 제거하세요.

### 제작법

제작법(`recipe` 또는 `recipes` 폴더의 JSON)을 그 제작법을 쓰는 블록의 창에서 편집합니다. 창은 설치된 게임의 텍스처로 그립니다: 제작은 제작대, 굽기·제련·훈연은 화로·용광로·훈연기, 모닥불 요리, 석재 절단기, 대장장이 작업대(강화·장식), 양조는 양조기이며, 아이템 그림·이름도 함께 보여 줍니다. 종류는 위에서 데이터팩 마인크래프트 버전에 있는 것 중에서 고르고, 그 종류의 다른 값(경험치, 요리 시간, 레시피 책 그룹·분류, 장식 무늬 등)은 창 아래에서 정합니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 제작법 편집 | 파일 맨 위의 **제작법 수정 (RecipER)** CodeLens, 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼 |
| 칸 바꾸기 | 더블 클릭하거나 Enter; 아이템 ID, `#태그`, 또는 `\|`로 이은 대체 재료를 입력 |
| 칸 복사·붙여넣기·비우기 | 클릭해 선택(방향키로 이동)한 뒤 Ctrl+C, Ctrl+V, Delete |
| 결과의 구성 요소 편집 | 도구 모음이나 결과 칸 대화 상자의 **결과 구성 요소 편집**: 아이템 구성 요소 편집 창이 결과 아이템으로 열립니다(저장하지 않은 변경은 먼저 저장) |
| 마인크래프트 버전 바꾸기 | 오른쪽 위의 **Minecraft**, 텍스트 구성 요소 편집 창과 같음(`datapackTexter.minecraftVersion`) |
| 새 제작법 쓰기 | 빈 파일에서 편집 창을 열면 빈 제작대가 나옵니다. 칸과 결과를 채우고 저장하면 데이터팩 버전이 읽는 형식으로 제작법이 기록됩니다 |

- Java Edition의 모든 제작법 종류(제작대 배치형·무배치형·변환·염색·효과 부여·장식된 항아리·특수 제작, 굽기·제련·훈연·모닥불 요리, 석재 절단, 대장장이 작업대 강화·장식, 양조)를 각 버전이 쓰는 형식(재료를 ID 또는 `{item}` 객체로, 결과에 개수가 있거나 없게)으로 다루고, Bedrock Edition의 배치형·무배치형 제작법도 다룹니다. 제작법은 쓰여 있던 형식을 그대로 지키고, 데이터팩의 마인크래프트 버전이 그 형식을 읽지 않으면 알려 줍니다. 태그는 데이터팩과 게임에서 찾은 아이템을 돌아가며 보여 줍니다. 아이템은 넣은 칸에 그대로 있고, 파일에는 게임처럼 가장 작은 패턴으로 기록됩니다.
- 아이템 ID는 텍스트 구성 요소 편집 창의 입력 칸처럼 자동 완성됩니다: 데이터팩 버전의 아이템과, 재료 칸에서는 게임·작업 영역의 아이템 태그(`#planks` 또는 `#minecraft:planks`)입니다. 방향키로 고르고 Enter나 Tab으로 넣으며(`|`로 나뉜 부분에), Escape로 목록을 닫습니다.
- 텍스트 구성 요소 편집 창처럼 열고 저장합니다: 다른 편집 창과 함께 쓰는 창에 열리고(`datapackTexter.recipes.openIn`), 바꾼 내용은 Ctrl+S를 누를 때까지 편집 창에만 있으며, 실행 취소·다시 실행(`datapackTexter.shortcuts`의 단축키)을 쓸 수 있고, 저장하지 않은 변경은 ●로 표시됩니다. 저장하지 않고 닫으면 저장할지 묻고, 다시 시작해도 그 변경과 함께 탭이 돌아옵니다. 다른 곳에서 파일이 바뀌면 따라가고, 저장하지 않은 변경이 있으면 저장할 때 그 변경을 덮어쓴다고 알려 줍니다. 저장할 때는 달라진 곳만 바꾸므로 주석과 나머지 모양은 그대로입니다.

제작법 편집 창은 원래 RecipER였고, 이제 Datapack EditER에 들어 있습니다. 두 확장이 같은 일을 두 번 하지 않도록 RecipER는 제거하세요.

### 발전과제

발전과제(`advancement` 또는 `advancements` 폴더의 JSON)를 왼쪽에서 오른쪽으로 흐르는 그래프로 편집합니다: 부모와 표시가 발전과제 자체로 들어가고, 거기서 기준이 나오며, 기준은 요구사항에서 만나고(요구사항 하나 안의 기준은 하나만 달성하면 되고, 모든 요구사항을 달성해야 함), 그 뒤에 보상이 옵니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 발전과제 편집 | 파일 맨 위의 **발전과제 수정 (AdvancementER)** CodeLens, 탐색기 우클릭 메뉴, 텍스트 편집기 오른쪽 위의 버튼, 또는 명령 팔레트의 **Open Advancement Editor**(하나를 고르거나 새로 만들기) |
| 부분 추가 | 도구 모음의 **+ 부모**, **+ 표시**, **+ 기준**(자주 쓰는 트리거와 검색), **+ 보상**, 또는 우클릭 메뉴 |
| 연결 | 부분의 오른쪽 점을 다른 부분으로 끌거나, 빈 곳에 놓아 새로 만들기; 연결선을 클릭하고 Delete로 끊기 |
| 부분 수정 | 더블 클릭하면 폼이 열립니다. 바꾸는 동안 그래프와 출력에 바로 보이고, **확인**은 남기고 **취소**(Esc)는 되돌립니다 |
| 화면 다루기 | 좌클릭 드래그로 선택, 휠 버튼 드래그로 이동, 휠로 확대·축소, F로 화면 맞춤; Ctrl+Z, Ctrl+Y, Ctrl+D로 기준 복제 |
| 마인크래프트 버전 바꾸기 | 오른쪽 위의 **Minecraft**, 다른 편집 창과 같음(`datapackTexter.minecraftVersion`) |
| 발전과제들의 연결 보기 | 도구 모음이나 파일 위의 **Tree로 보기**: 데이터팩의 트리를 게임처럼 표시. 더블클릭하면 수정 |
| 자식 만들기 | 트리에서 발전과제 오른쪽의 점을 빈 곳으로 끌기 |
| 트리 배치 바꾸기 | 발전과제를 원하는 곳으로 끌기(Shift: 자식까지 함께). 트리 이름을 끌면 전체 이동. **자동 정렬**은 게임 배치로 되돌림 |

- 기준의 조건은 [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc)의 정의로 트리거·마인크래프트 버전마다 만든 폼입니다: 정한 조건은 줄로, 아직 없는 조건은 `+ 이름` 칩으로 나오고, 엔티티·아이템·블록과 그 구성 요소도 각자의 폼이 있습니다. 게임이 거부할 내용(빠진 키, 모르는 키, 잘못된 값)은 Spyglass처럼 알려 주고, **원본**으로 JSON을 그대로 고칠 수 있습니다.
- ID는 다른 편집 창처럼 자동 완성됩니다: 그 버전의 아이템, 트리거, 부모, 함수, 제작법, 전리품 테이블과 그 밖의 레지스트리, 그리고 데이터팩에 있는 것. 여러 ID는 쉼표로 잇고, `minecraft:`를 쓸지는 `datapackTexter.namespacedIds`를 따릅니다.
- 탭 배경은 **그림에서 고르기**로 설치된 게임의 그림에서 고를 수 있습니다. 텍스트 구성 요소 편집 창의 Atlas와 같습니다(한 번에 `datapackTexter.spriteLimit`개).
- 부모 옆의 **수정**은 부모를 따로 창에 엽니다. 데이터팩에 없는 부모는 먼저 만들며, `minecraft:` 발전과제는 게임의 원본 내용으로 만듭니다.
- 다른 편집 창처럼 열고 저장합니다: 함께 쓰는 창에 열리고(`datapackTexter.advancements.openIn`), 바꾼 내용은 Ctrl+S를 누를 때까지 편집 창에만 있으며, 저장하지 않은 변경은 ●로 표시됩니다. 저장하지 않고 닫으면 저장할지 묻고, 다시 시작해도 그 변경과 함께 탭이 돌아옵니다. 부분을 그린 위치는 파일마다 따로 기억하며 파일에는 쓰지 않습니다.

발전과제 편집 창은 원래 AdvancementER였고, 이제 Datapack EditER에 들어 있습니다. 두 확장이 같은 일을 두 번 하지 않도록 AdvancementER는 제거하세요.

### 인챈트

EnchantER는 데이터팩의 인챈트(`enchantment` 폴더의 JSON, 마인크래프트 1.21 이상)를 아이템 구성 요소 편집 창의 폼으로 편집합니다. 폼은 데이터팩의 마인크래프트 버전에 맞춰 [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc)의 정의로 만듭니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 인챈트 편집 | 파일 맨 위의 **인챈트 수정 (EnchantER)** CodeLens, 탐색기 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼 |
| 효과 추가 | **효과** 탭의 효과 목록(아이템 구성 요소 편집 창의 구성 요소 목록과 같음): 클릭하면 효과를 추가하거나, 이미 있으면 하나 더 추가 (인챈트는 아이템과 달리 같은 효과를 여러 번 가질 수 있음) |
| 이름·아이템·가중치·레벨·슬롯 바꾸기 | **기본 설정** 탭. 이름(`description`)은 **TextER에서 수정**으로 텍스트 구성 요소 편집 창에서도 열 수 있음 |
| 경험치 비용 바꾸기 | **비용** 탭: 1레벨 비용과 레벨당 증가량 |

- 효과 구성 요소마다 아이템 구성 요소 편집 창처럼 폼이 있는 카드로 나옵니다. 엔티티 효과·레벨 기반 값·조건은 그 버전에 있는 것 중에서 고르고, **원본**으로 JSON을 그대로 고칠 수 있습니다. 게임이 거부할 내용은 위쪽에 알려 줍니다.
- 다른 편집 창처럼 열고 저장합니다: 함께 쓰는 창에 열리고(`datapackTexter.enchantments.openIn`), 바꾼 내용은 Ctrl+S를 누를 때까지 편집 창에만 있으며 실행 취소·다시 실행을 쓸 수 있고, 저장하지 않은 변경은 ●로 표시됩니다. 저장하지 않고 닫으면 저장할지 묻고, 다시 시작해도 그 변경과 함께 탭이 돌아옵니다. 저장할 때는 달라진 곳만 바꾸므로 주석과 나머지 모양은 그대로입니다.

### 조건식

PredicatER는 데이터팩의 조건식(`predicate` 폴더의 JSON, 1.21 전에는 `predicates`)을 조건의 트리로 보여 주고, 고른 조건의 값을 옆에서 편집합니다. 폼은 데이터팩의 마인크래프트 버전에 맞춰 [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc)의 정의로 만듭니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 조건식 편집 | 파일 맨 위의 **조건식 수정 (PredicatER)** CodeLens, 탐색기 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼 |
| 조건 추가 | AND, OR, 빈 NOT의 **+** 또는 트리 아래의 **조건 추가**. 목록에서 검색할 수 있음. 빈 파일은 첫 조건부터 시작 |
| 조건 바꾸기 | 클릭하면 오른쪽에 값이 나오고, 더 넣을 수 있는 값은 그 아래 **선택 속성**에 있음. 종류를 바꾸면 양쪽에 다 있는 값은 남음 |
| 조건 묶기 | **AND**, **OR**, **NOT**은 고른 조건을 새 묶음에 넣고, **묶음 풀기**는 하나뿐인 조건을 꺼냄 |
| 조건 옮기기 | 다른 조건의 앞, 뒤, 안으로 끌어다 놓거나 Alt+↑ / Alt+↓. 화살표 키로 고르고 Delete로 삭제 |
| 숫자를 식으로 쓰기 | 점수, 확률 등의 숫자를 **객체 { type }** 으로 바꾸면 옆에 나오는 **ComputER에서 수정**(26.3 이상). 계산기에서 저장하면 조건식 파일에 들어감 |
| 다른 파일의 조건 편집 | 발전과제, 인챈트(`requirements`), 계산기의 조건에 있는 **PredicatER에서 수정**. 저장하면 그 파일에 들어감 |
| 다른 조건식 쓰기 | 목록의 **다른 조건식**. **이 조건식 열기**로 그 파일을 엶 |

- 게임이 거부할 내용은 트리에 표시하고 해당 값 옆에 고치는 방법과 함께 알려 줍니다. 위쪽에는 **문제 없음** 또는 문제 수가 나옵니다.
- 다른 버전의 형식으로 쓰인 조건(26.3 전의 `condition`과 목록, 26.3부터의 `type`과 ID)은 한 번에 데이터팩 버전의 형식으로 바꿀 수 있습니다.
- 인챈트 편집 창과 같은 방식으로 열고 저장합니다(`datapackTexter.predicates.openIn`).

### 아이템 수정자

ModifiER는 데이터팩의 아이템 수정자(`item_modifier` 폴더의 JSON, 1.21 전에는 `item_modifiers`)를 적용할 함수의 목록으로 편집합니다. 데이터팩의 마인크래프트 버전에 있는 함수가 왼쪽에 나오고, 추가한 함수는 오른쪽에 카드로 쌓입니다. 폼은 [vanilla-mcdoc](https://github.com/SpyglassMC/vanilla-mcdoc)의 정의로 만듭니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 아이템 수정자 편집 | 파일 맨 위의 **아이템 수정자 수정 (ModifiER)** CodeLens, 탐색기 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼 |
| 함수 추가 | 왼쪽 목록에서 클릭. 검색할 수 있고, 다시 클릭하면 하나 더 추가됨 |
| 여러 함수 적용 | 그냥 추가하면 됨. 두 개 이상이면 `sequence`로 묶이고 위에서부터 차례로 적용됨 |
| 순서 바꾸기 | 카드의 머리를 끌어다 놓거나 **↑**, **↓** |
| 조건을 만족할 때만 적용 | 카드의 **+ condition**(26.3 전에는 **+ conditions**)을 누른 뒤 **PredicatER에서 수정**. **+ 전체 조건**은 모든 함수에 적용(26.3 이상) |
| 이름, 구성 요소, 숫자 편집 | **TextER에서 수정**, **Item ComponentER에서 수정**, **ComputER에서 수정**이 각각의 편집 창에서 엶 |
| 함수 안의 함수 편집 | **ModifiER에서 수정**이 따로 탭을 엶 |

- 다른 버전의 형식으로 쓰인 함수(26.3 전의 `function`, `conditions`, 목록과 26.3부터의 `type`, `condition`)는 한 번에 데이터팩 버전의 형식으로 바꿀 수 있습니다.
- 인챈트 편집 창과 같은 방식으로 열고 저장합니다(`datapackTexter.modifiers.openIn`).

### 전리품 표

LootER는 데이터팩의 전리품 표(`loot_table` 폴더의 JSON, 1.21 전에는 `loot_tables`)를 편집합니다. 왼쪽에 풀과 항목, 가운데에 고른 것의 설정, 오른쪽에 확률과 시뮬레이션이 나옵니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 전리품 표 편집 | 파일 맨 위의 **전리품 표 수정 (LootER)** CodeLens, 탐색기 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼 |
| 풀이나 항목 설정 | 클릭. 끌면 묶음이나 다른 풀로도 옮겨지고, **Delete**로 삭제, **Ctrl+C**와 **Ctrl+V**로 복사(다른 전리품 표로도) |
| 확률 정하기 | 항목의 슬라이더를 움직이거나 가중치 입력 |
| 조건, 함수, 구성 요소 편집 | **PredicatER**, **ModifiER**, **Item ComponentER에서 수정** |
| 무엇이 나오는지 보기 | 횟수와 행운을 고르고 **시뮬레이션 실행** |

- 시뮬레이션은 게임의 뽑는 횟수, 가중치, 품질, 조건, 개수 계산을 따르고 태그와 다른 전리품 표도 펼칩니다. 누가 처치했는지처럼 게임 안에서만 알 수 있는 조건은 목록에서 만족 여부를 고릅니다.
- 다른 버전의 형식으로 쓰인 표는 한 번에 데이터팩 버전의 형식으로 바꿀 수 있습니다.
- 인챈트 편집 창과 같은 방식으로 열고 저장합니다(`datapackTexter.loots.openIn`).

### 태그

TagER는 데이터팩의 태그(`tags` 폴더의 JSON)를 편집합니다. `tags/item`, `tags/worldgen/biome` 같은 폴더에서 레지스트리를 인식해, 그 레지스트리에 속하는 것만 보여 줍니다. 마인크래프트 버전의 ID와 열려 있는 폴더의 ID가 함께 나옵니다. 다른 에디터에서 태그 옆의 **TagER에서 수정**을 누르면 그 태그가 열리고, 파일이 없으면 경로를 물어보고 만듭니다.

| 하고 싶은 것 | 방법 |
|---|---|
| 태그 편집 | 파일 맨 위의 **태그 수정 (TagER)** CodeLens, 탐색기 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼 |
| 추가 | ID나 게임 속 이름으로 검색해 **+**를 누르거나 더블클릭. **전체 추가**는 목록에 나온 것을 모두 추가 |
| 여러 개 선택 | 하나를 클릭하고 **Shift**+클릭하면 그 사이 전부, **Ctrl**+클릭하면 하나씩 더. 왼쪽에서는 **선택 추가**나 Enter로 추가, **Delete**로 태그에서 삭제 |
| 한 번에 더 많이 보기 | 태그 값 오른쪽 위의 버튼으로 한 줄씩 간단히 표시 |
| 다른 팩의 ID 추가 | **+ 직접 추가** |
| 찾은 것을 추가하거나 삭제 | VS Code와 같은 **Ctrl+F**(정규식 지원). **추가하기**와 **삭제하기**는 찾은 것 모두, **+**와 **−**는 현재 결과만 |
| 없어도 되게 하기 | **필수** 끄기 |
| 순서 바꾸기 | 카드를 끌기 |

- 서로를 포함하는 태그(순환 참조)를 게임과 열려 있는 폴더의 다른 태그까지 따라가며 찾아 경로와 함께 알려 줍니다. 순환이 되는 태그는 목록에서 추가할 수 없습니다.
- 그림은 설치된 게임과 작업 영역의 리소스팩에서 가져오며, 그림이 없는 레지스트리는 아이콘으로 표시합니다.
- 인챈트 편집 창과 같은 방식으로 열고 저장합니다(`datapackTexter.tags.openIn`).

### 세계 생성 (WorldER)

WorldER는 데이터팩의 세계 생성을 편집하는 편집기 시리즈입니다. 프리뷰는 마우스로, 또는 **W**, **A**, **S**, **D**로 움직이고, 3D에서는 **스페이스바**와 **Shift**, 휠로 높이를 바꿉니다. DensitER, Noise SettER, DimensionER의 3D 월드는 게임처럼 가까운 청크부터 불러오고, 그 안에서 마우스로 둘러봅니다.

**Dimension TypER**는 차원 유형(`dimension_type` 폴더의 JSON)을 편집합니다. 파일 맨 위의 **차원 유형 수정 (Dimension TypER)** CodeLens, 탐색기 우클릭 메뉴, 또는 텍스트 편집기 오른쪽 위의 버튼으로 엽니다.

- **프리셋**으로 게임의 차원에서 시작할 수 있습니다. 데이터팩의 마인크래프트 버전에 있는 값 그대로입니다.
- 값은 형태, 시각 효과, 게임플레이, 시간, 생성, 환경 속성(1.21.11부터) 탭에 나뉘어 있고, 속성마다 형식에 맞는 칸이 나옵니다.
- 그림은 높이, 차원문이 닿는 한계, 천장, 하늘과 구름의 색을 보여 주며, 입력하는 대로 바뀝니다.
- 게임이 받아들이지 않는 높이는 칸 아래에 알려 줍니다.
- 인챈트 편집 창과 같은 방식으로 열고 저장합니다(`datapackTexter.dimensionTypes.openIn`).

**NoisER**는 노이즈(`worldgen/noise`의 JSON)를 편집합니다. 첫 옥타브와 진폭을 슬라이더로 조절하거나, 게임의 노이즈를 프리셋으로 고를 수 있습니다. 입력한 시드의 세계에서 갖는 값 그대로 다섯 가지 방법으로 보여 줍니다.

| 보기 | 내용 |
|---|---|
| 2D 지도 | 위에서 본 값. 끌어서 이동, 휠로 확대·축소, 가리킨 곳의 값 표시 |
| 파형 | X축을 따라간 값 |
| 옥타브 | 옥타브마다의 물결과 길이(블록), 전체에서 차지하는 비중 |
| 3D 높이 지도 | 값을 높이로 표현. 끌어서 돌려 보고, 휠을 누른 채 끌어서 이동 |
| 분포 | 값마다 얼마나 자주 나오는지와 평균, 표준편차, 최솟값, 최댓값 |

- **기준값 강조**는 노이즈가 기준값 이상이거나 이하인 곳만 강조하고, 그 비율을 알려 줍니다.
- 옥타브 옆의 눈 아이콘은 그 옥타브를 미리 보기에서 숨기고, **S**는 그 옥타브만 보여 줍니다. 파일은 바뀌지 않습니다.
- 26.3부터 노이즈의 형식이 바뀌었습니다(`base_octave`, `octave_count`, `amplitude_modifiers`). 다른 버전의 형식으로 된 파일은 버튼 하나로 값을 유지한 채 바꿀 수 있습니다.

**DensitER**는 땅과 공기가 어디에 있을지 정하는 밀도 함수(`worldgen/density_function`의 JSON)를 편집합니다. 함수를 겹쳐 놓은 블록이나 `[Noise: hills] * 0.8 + [Gradient]` 같은 계산식으로 짤 수 있습니다.

- 세계의 단면을 밀도, 땅과 공기, 3D(복셀, 높이 지도, 등치면, 단면. 끝까지 이어서 또는 상자로 잘라서), 파형, 분포, 중간 결과로 보여 줍니다. 데이터팩과 게임의 노이즈와 함수가 그대로 반영됩니다.
- 블록의 눈 버튼을 누르면 그 함수만 미리 봅니다. 파일은 바뀌지 않습니다.
- 블록의 이름을 누르면 종류를 바꾸거나 다른 함수로 감쌀 수 있습니다.
- 계산식의 캡슐을 두 번 누르면 새 탭에서 수정합니다. 탭끼리 바로 반영되고, 어느 탭에서든 **Ctrl+S**를 누르면 함께 저장됩니다.
- 스플라인은 전용 곡선 편집기로 점과 기울기를 끌어 고칩니다. 곡선 안의 곡선도 편집할 수 있습니다. 기울기를 부드럽게 또는 오버슈트 없이 자동으로 계산하고, 입력이 몰리는 구간과 수정 전후의 지형을 볼 수 있습니다.
- 26.3 이전 형식의 파일은 값을 유지하며 한 번에 바꿀 수 있습니다.

**Noise SettER**는 차원의 지형을 만드는 노이즈 설정(`worldgen/noise_settings`의 JSON)을 편집합니다. 높이와 바다, 밀도 함수, 블록을 고르는 표면 규칙을 고치면서 블록과 물까지 있는 월드를 3D, 단면, 밀도, 기후로 볼 수 있습니다. 표면 규칙은 "If 조건 → 블록"을 위에서 아래로 읽는 목록이고, 단면에서 블록을 누르면 그 블록을 놓은 규칙으로 이동합니다. 26.3부터 따로 저장하는 규칙과 조건 파일(`worldgen/material_rule`, `worldgen/material_condition`)도 열어 수정할 수 있습니다.

**DimensionER**는 차원(`dimension` 폴더의 JSON)을 편집합니다. 차원 유형과 노이즈 설정은 각각의 편집기로 이어지고, 생물 군계 배치와 평지의 층은 여기서 고칩니다. 차원 유형의 하늘, 안개, 빛은 수정하는 동안 바로 3D 월드에 보이며, 게임처럼 생물 군계에 정한 것이 있으면 그것이 우선합니다.

- **Multi Noise**는 기후에 따라 생물 군계를 배치합니다. 기후 값 두 개를 축으로 한 표에서 어디에 어떤 생물 군계가 있는지 보입니다.
- **Biome SourcER에서 수정**은 생물 군계 배치를 따로 엽니다. 왼쪽에 생물 군계 목록, 가운데에 영역을 끌어 옮기고 크기를 바꾸는 큰 기후 지도, 오른쪽에 정확한 값이 있습니다. 지도는 휠로 확대·축소하고, 휠을 누른 채 끌어 움직입니다. 게임의 생물 군계와 데이터팩의 생물 군계를 추가할 수 있고, **목록 가져오기**로 게임의 목록을 가져와 고칠 수 있습니다.
- **Flat**은 층을 끌어 순서를 바꾸고 블록과 두께를 정합니다.
- 프리뷰는 Noise SettER와 같고 생물 군계 지도가 더 있습니다. 지도를 누르면 그곳을 정한 항목이 선택됩니다.

**PresetER**는 월드 유형(`worldgen/world_preset`)과 평지 프리셋(`worldgen/flat_level_generator_preset`)을 편집합니다.

- 월드 유형은 왼쪽에 차원 목록이 있고, 고른 차원을 오른쪽에서 DimensionER처럼 보고 고칩니다.
- 평지 프리셋은 왼쪽에 층, 오른쪽에 그 그림이 있습니다. **Code**는 게임의 프리셋 화면에 붙여 넣는 한 줄 코드입니다.
- 체크 하나로 월드 만들기 화면의 목록에 넣을 수 있습니다.

**TimelinER**는 하늘, 빛, 몬스터가 불타는지 같은 규칙이 하루 동안 변하는 방식(`timeline`, 1.21.11부터)을 편집합니다.

- 색은 그라데이션, 수치는 곡선, 나머지는 블록으로 보입니다. 트랙을 두 번 눌러 키프레임을 추가하고, 끌어서 옮기고, Del로 삭제합니다.
- 오른쪽 풍경이 같은 차원의 다른 타임라인까지 더해 하루를 재생합니다. Space로 재생하고 멈춥니다.
- **Dimensions**에서 고른 차원의 태그에 타임라인을 넣습니다. 그 차원에서만 작동합니다.

**BiomER**는 생물 군계(`worldgen/biome` 폴더의 JSON)를 편집합니다. **생물 군계 수정 (BiomER)** CodeLens나 DimensionER의 **BiomER에서 수정**으로 엽니다. 프리뷰는 이 생물 군계의 나무, 식물, 색, 눈, 날씨가 있는 3D 월드이며, 2D에서는 그 월드의 단면을 봅니다. 시간은 낮, 노을, 밤으로 바꿀 수 있습니다.

- **Climate**: 온도와 강수량을 조절하고, 비나 눈이 오는지와 눈이 오는 높이를 봅니다.
- **Visual Effects**: 색을 고칩니다. 정하지 않은 색은 기후나 차원의 색입니다.
- **Mob Spawning**: 분류마다 몹과 생성 비율을 봅니다. 한 번에 나오는 수는 `4`나 `1-4`로 씁니다.
- **Features**: 추가하고, 빼고, 끌어서 순서를 바꿉니다. 다른 생물 군계와 순서가 어긋나면 월드를 만들 수 없으므로 표시합니다.

**FeaturER**는 피처(`worldgen/configured_feature` 폴더의 JSON, 26.3부터는 `worldgen/feature`), 배치된 피처(`worldgen/placed_feature`), 블록 상태 제공자(`worldgen/block_state_provider`)를 편집합니다. **피처 수정 (FeaturER)** CodeLens나 BiomER에서 엽니다.

- 타입마다 화면이 다릅니다. 나무는 부분별로, 광석은 대상별로, 선택지는 비율로 고칩니다.
- **3D**는 설치된 게임의 텍스처로 결과를 보여 줍니다. **단면**은 잘라서 보여 주고, **통계**는 여러 시드의 블록 수를 셉니다.
- 블록을 고르는 노이즈는 NoisER로, 조건은 WorldER의 PredicatER(조건을 트리로 고치는 창)로 엽니다. 거기서 바꾼 내용은 여기에 바로 보이고, 파일과 함께 저장됩니다.
- 3D는 다른 3D처럼 W, A, S, D, 스페이스바, Shift로 움직입니다.
- 배치된 피처는 단계마다 남는 시도 횟수와, 한 청크에 놓인 모습을 보여 줍니다. **분포**는 높이별 밀도입니다.
- 화석처럼 구조물 파일로 만드는 피처는 3D 프리뷰가 없습니다.

**CarvER**는 동굴과 협곡(`worldgen/carver`, 26.3 전에는 `worldgen/configured_carver`)을 편집합니다. 파일 위의 CodeLens나 BiomER의 Carvers에서 엽니다.

- 파이는 블록은 시드와 디멘션에 맞춰 게임과 똑같은 방법으로 계산합니다.
- **3D**는 동굴만 보여 주어 관전자 모드처럼 벽을 뚫고 날아다닐 수 있고(**Cave**), 동굴을 가로질러 자른 상자(**Box**)와 땅까지 있는 월드(**World**)로도 볼 수 있습니다. 월드에서는 **Exact**로 게임의 공식 서버가 만든 모습을 볼 수 있습니다.
- **Side View**와 **Top View**는 땅의 단면과 지도 위에 표시하고, **Cross Section**은 통로나 방 하나의 단면과 바닥 높이를, **Height**는 시작 높이와 층마다 파인 비율을 보여 줍니다.
- **Statistics**는 서로 이어진 동굴의 수와 크기, 지상 입구, 노이즈 동굴과 만나는 비율을 셉니다. 동굴을 누르면 그 동굴을 3D에서 강조해 보여 줍니다.
- **전후 비교**를 켜면 저장된 파일과 비교해 새로 파인 곳과 없어진 곳을 모든 보기에서 색으로 보여 줍니다.

**StructurER**는 구조물(`worldgen/structure`)과 구조물 세트(`worldgen/structure_set`)를, **TemplatER**는 그 재료인 템플릿 풀(`worldgen/template_pool`)과 프로세서 목록(`worldgen/processor_list`)을 편집합니다. 파일 위의 CodeLens나 서로의 **수정** 버튼으로 엽니다.

- **3D**는 직소 구조물을 시드에 따라 게임과 같은 방식으로 조립합니다. 데이터팩과 설치된 게임의 구조물 파일을 씁니다. **Depth**로 자라는 과정을 보고, **평면**, 조각의 트리인 **Jigsaw**, 여러 시드의 **통계**도 볼 수 있습니다.
- 구조물 세트는 시드에 따라 생기는 위치를 지도로 보여 줍니다. 생물 군계는 따지지 않으므로 실제 월드에서는 일부가 없습니다.
- 풀은 항목마다 3D와 직소 블록을 보여 주고, 프로세서를 적용하기 전과 후를 비교할 수 있습니다.
- 프로세서 목록은 구조물 파일에 적용해 보여 줍니다. **통계**에 어떤 블록이 무엇으로 바뀌었는지 나옵니다.
- 요새나 폐광처럼 게임 코드로만 만드는 구조물은 3D 프리뷰가 없습니다.

**World AnalyzER**는 명령 팔레트의 **World AnalyzER 열기**나 StructurER, DimensionER의 버튼으로 엽니다. 안에 World RenderER, Seed ReversER, Coordinate ResolvER가 있습니다.

**World RenderER**는 시드의 월드를 설치된 게임의 텍스처로 보여 주며, 구조물과 드문 피처도 그립니다. **Exact**를 켜면 [Minecraft EULA](https://aka.ms/MinecraftEULA)에 동의한 뒤 한 번 내려받는 공식 서버가 이 컴퓨터에서 청크를 만들고, 나무, 꽃, 광물까지 모든 블록을 그대로 보여 줍니다. DimensionER, Noise SettER, BiomER의 3D도 같습니다. 런처가 설치하는 Java가 필요합니다. **Fullbright**는 동굴까지 한낮처럼 밝히고, **시간**으로 하루 중 시각을 정합니다. 사양이 낮은 컴퓨터에서는 **Light**로 서버 없이 근사 화면을 가볍게 볼 수 있습니다. **월드 열기**로 플레이한 월드를 지은 건물까지 볼 수 있고, 게임이 저장하면 바뀐 곳도 표시됩니다. 월드는 읽기만 합니다. 오버월드, 네더, 엔드와 데이터팩의 차원을 고를 수 있습니다.

- **3D**에는 시드의 지형과 생물 군계별 나무, 식물, 눈이 나옵니다. 나무와 식물의 자리는 게임과 다르고, 구조물 건물은 나오지 않습니다.
- **2D**는 지도입니다. Terrain, Elevation, Biome, Temperature, Downfall, Continentalness, Erosion, Weirdness, Density를 고르고, 그 위에 **Structure**와 **Slime Chunk**를 표시할 수 있습니다. 더블 클릭하면 그 자리를 3D로 봅니다.
- **스크린샷 불러오기**로 게임 화면을 3D와 나란히 놓거나, 겹치거나, 나눠서 비교합니다. 게임에서 **F3+C**로 복사한 내용을 붙여넣으면 같은 자리에서 같은 방향을 봅니다. 시야(FOV)도 게임과 똑같이 맞추세요.

**Seed ReversER**는 조건에 맞는 시드를 찾습니다.

1. 구조물, 생물 군계, 슬라임 청크, 피처(유황 온천, 던전, 호박밭, 사막 우물, 자수정 정동, 평원의 나무 등) 조건을 추가합니다. 좌표와 반경을 정하고, **있음**이나 **없음**을 고릅니다. 핀 버튼을 누르면 지도에서 자리를 고를 수 있습니다.
2. **검색**을 누르면 가능한 시드가 나옵니다. **RenderER에서 보기**를 누르면 그 월드가 나오고, 2D 지도에 조건이 함께 표시됩니다. 조건을 바꿔 다시 검색하면 이전 후보 시드부터 검사합니다. 조건을 추가만 했다면 이미 탈락한 시드는 다시 계산하지 않고 이어서 찾습니다.

- 구조물이나 피처를 고르면 생기는 생물 군계가 나옵니다. 무너진 차원문처럼 종류가 여러 개면 그 자리의 생물 군계에 맞는 것을 고르세요. 생물 군계 이름으로도 검색됩니다.
- 구조물은 어울리는 생물 군계에 있을 때만 셉니다. 지형에 따라 실제 시작 위치가 조금 다를 수 있고, 요새는 최대 7청크까지 옮겨집니다. 구조물 세트에 들어 있어야 찾을 수 있습니다.
- 구조물 생성을 끄고 만든 월드라면 **구조물 생성**을 끄세요.
- 피처는 블록 좌표로 찾습니다. 시드로 알 수 있는 것은 생성을 시도하는 위치이고, 실제로 생기는지는 지형에도 달려 있습니다.
- 내 월드의 시드를 찾으려면 구조물의 정확한 청크를 넣고 반경을 0으로 두세요. 막대는 시드 64비트 중 얼마나 알아냈는지, 각 조건은 그중 몇 비트인지 보여 줍니다. 구조물 정보가 48비트쯤 되면 대부분 몇 초 안에 찾고, 피처를 더하면 전체 시드까지 정해집니다. 그 아래에는 남은 시드 수와, 이 컴퓨터의 속도로 모두 확인하는 데 걸리는 최대 시간이 나옵니다. 나왔어야 할 시드가 하나도 없으면 잘못 넣은 조건이 있을 수 있다고 알려 줍니다. **유력**은 게임이 스스로 고를 수 있는 시드입니다. **엔드 기둥**에는 엔드 기둥 10개의 높이를 넣습니다. 구조물 정보 48비트 중 16비트를 알려 줍니다. 시드를 비워 두고 만든 월드라면 **시드를 비워 두고 만든 월드**를 켜세요. 확인할 시드가 65,536분의 1로 줄어듭니다.
- 모든 조건에 맞는 시드가 없으면 **후보 시드**에서 거의 맞는 시드와 맞지 않은 조건을 볼 수 있습니다. 슬라이더로 조건이 몇 % 이상 맞는 시드를 볼지 정하세요. 구조물이 맞는 후보(Structure Seed)가 15개를 넘으면 조건이 2개까지 안 맞는 시드만 찾습니다.
- 조건의 **F3+C** 버튼은 게임에서 F3+C로 복사한 좌표를 넣습니다. **조건** 옆의 버튼은 모든 조건을 텍스트로 복사하고, **조건 붙여넣기**로 다시 불러옵니다. 조건 위에서는 블록 좌표와 청크 좌표를 서로 바꿀 수 있습니다.

**Coordinate ResolvER**는 블록이 놓인 방향으로 좌표를 찾습니다. 잔디, 흙, 모래, 돌, 네더랙 등은 좌표만으로 방향이 정해집니다. **리소스팩 저장**으로 이 블록들에 화살표를 그리는 리소스팩을 만들어 게임에서 켜세요. 북쪽을 위로 두고 **+**를 눌러 블록을 놓은 뒤, 게임 화면과 같아 보일 때까지 다시 누르세요. 이미 찍어 둔 스크린샷이라면 **게임 텍스처**를 고르세요. AI에게 맡길 수도 있습니다. 리소스팩 안의 txt 파일(또는 **AI 프롬프트 저장**)을 스크린샷과 함께 보내고, 답변을 입력창에 붙여 넣으세요. Python을 실행할 수 있는 AI여야 합니다. 블록 하나마다 후보가 2~4분의 1로 줄고, 16개쯤이면 반경 10,000블록 안에서 한 곳으로 좁혀집니다. 높이 범위는 좁을수록 좋습니다. **스크린샷 불러오기**는 이 방향을 컴퓨터에서 바로 읽어 채웁니다. 리소스팩을 켠 사진은 바로 읽고, 게임 텍스처 사진은 블록 하나의 네 모서리를 누르면 읽습니다.
- 생물 군계만으로 찾으면 구조물보다 오래 걸립니다. 둘 다 있으면 구조물부터 거릅니다.

### 대화창

DialogER는 대화창(마인크래프트 1.21.6 이상)을 게임에서 보이는 모습 그대로 보여 주며 편집합니다. **대화창 수정 (DialogER)**은 `dialog` 폴더의 파일과 함수의 `dialog show` 명령어 위에 나옵니다.

| 하려는 일 | 방법 |
|---|---|
| 메시지, 아이템, 입력, 버튼 추가 | 왼쪽 아래의 **+ 요소 추가** |
| 고칠 부분 고르기 | 목록이나 미리보기에서 클릭 |
| 순서 바꾸기 | 목록에서 끌기 |
| 글 꾸미기, 아이템 바꾸기 | **TextER에서 수정**, **Item ComponentER에서 수정** |
| 대화창 시험 | 미리보기 위의 **사용해 보기**. 버튼을 누르면 실행될 내용이 나옴 |
| 매크로 쓰기 (함수만) | 글이나 숫자에 `$(이름)` 입력. 저장할 때 줄 앞에 `$`가 붙음 |

미리보기는 설치된 게임과 작업 영역의 리소스팩으로 그립니다. `$`로 시작하는 줄에서는 명령어 틀의 것까지 모든 `$(이름)`을 함수가 먼저 채우므로, 플레이어의 입력값을 쓰려면 대화창을 JSON 파일로 만드세요.

### pack.mcmeta

`pack.mcmeta` 맨 위의 **자동 채우기**가 버전에 맞는 값을 채웁니다. **데이터팩**이나 **리소스팩**을 고르고 버전(`26.4`, 스냅샷은 `26.4-snapshot-3`, `25w31a` 등)을 입력한 뒤 Enter를 누르세요. 빈 파일은 이렇게 채워집니다.

```json
{ "pack": { "pack_format": 129, "min_format": 129, "max_format": 129, "description": "" } }
```

- 1.21.9(25w31a)부터는 `min_format`과 `max_format`이 없으면 게임이 팩을 읽지 않으므로 함께 채웁니다. 그 전 버전은 `pack_format`만 채웁니다.
- 이미 내용이 있는 파일은 버전 값만 바뀝니다. Ctrl+Z로 되돌릴 수 있습니다.
- 1.14부터의 버전이 확장에 들어 있고, 그보다 새 버전은 팝업을 열 때 [misode/mcmeta](https://github.com/misode/mcmeta)에서 받아 옵니다.

옆의 **필터 수정 (FiltER)**은 FiltER를 엽니다. 내 팩보다 먼저 불러온 팩의 파일을 숨기며, 게임의 파일도 숨길 수 있습니다(마인크래프트 1.19 이상).

| 하고 싶은 것 | 방법 |
|---|---|
| 파일 숨기기 | 왼쪽에서 제작법 같은 종류를 클릭하고, 카드에서 **모두 숨기기**를 체크하거나 칸에서 파일과 폴더를 고름 |
| 파일 찾기 | 왼쪽 검색 칸에 이름을 입력. 클릭하면 숨기고, 다시 클릭하면 되돌림 |
| 다른 팩의 파일 숨기기 | **직접 입력**: 네임스페이스와 경로를 정규식으로 입력 |

- 팩의 버전에 있는 파일이 나옵니다. 1.21 전과 후를 모두 지원하는 팩은 두 폴더 이름에 다 맞는 규칙(`^recipes?/`)이 들어갑니다.
- 인챈트 편집 창과 같은 방식으로 열고 저장합니다(`datapackTexter.filters.openIn`).

### 설정

| 설정 | 설명 |
|---|---|
| `datapackTexter.language` | 편집창의 언어: Auto(기본값; VS Code의 언어로 하되, `lang/`에 그 언어 파일이 없으면 영어) 또는 `lang/`의 파일 중 하나(`en_us` English, `ko_kr` 한국어, `ja_jp` 日本語, `zh_cn` 简体中文, `es_es` Español) |
| `datapackTexter.telemetry` | 쓰는 동안 30분마다 [사용 통계](#사용-통계) 보내기. VS Code의 원격 분석이 켜져 있을 때만 (기본값 true) |
| `datapackTexter.minecraftVersion` | 데이터팩을 만들 마인크래프트 버전: Auto(기본값) 또는 1.20.5~26.4 |
| `datapackTexter.textEditor.openIn` | 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.calculator.openIn` | 계산기를 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.namespacedIds` | 새로 쓰는 ID를 `minecraft:`와 함께(`minecraft:stick`, `minecraft:add`) 쓰기 (기본값 true). 모든 편집 창에 적용: 자동 완성으로 넣는 ID, 계산기의 type, 아이템 구성 요소 편집 창이 추가하는 구성 요소와 아이템. 예전 `datapackTexter.calculator.namespacedTypes`는 이 설정을 정하기 전까지 읽음 |
| `datapackTexter.calculator.codeLens` | "계산기 열기" CodeLens 표시 (기본값 true) |
| `datapackTexter.calculator.samples` | 랜덤 값을 미리 볼 때 쓰는 샘플 수, 50~20000 (기본값 2000) |
| `datapackTexter.items.openIn` | 아이템 구성 요소 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.items.version` | 아이템 구성 요소 편집 창의 마인크래프트 버전: auto(기본값; `pack.mcmeta`에서 읽음) 또는 1.20.5~26.4 |
| `datapackTexter.items.codeLens` / `completion` / `hover` / `diagnostics` / `hints` | 아이템 위의 구성 요소 편집 링크, 자동 완성(Spyglass와 겹치면 끄기), 호버 설명, 문제 표시, 그중 안내 표시 (모두 기본값 true) |
| `datapackTexter.recipes.openIn` | 제작법 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.recipes.codeLens` | 제작법 파일 위에 "제작법 수정 (RecipER)" 표시 (기본값 true) |
| `datapackTexter.advancements.openIn` | 발전과제 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.advancements.codeLens` | 발전과제 파일 위에 "발전과제 수정 (AdvancementER)" 표시 (기본값 true) |
| `datapackTexter.enchantments.openIn` | 인챈트 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.enchantments.codeLens` | 인챈트 파일 위에 "인챈트 수정 (EnchantER)" 표시 (기본값 true) |
| `datapackTexter.predicates.openIn` | 조건식 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.predicates.codeLens` | 조건식 파일 위에 "조건식 수정 (PredicatER)" 표시 (기본값 true) |
| `datapackTexter.modifiers.openIn` | 아이템 수정자 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.modifiers.codeLens` | 아이템 수정자 파일 위에 "아이템 수정자 수정 (ModifiER)" 표시 (기본값 true) |
| `datapackTexter.filters.openIn` | 필터 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.dialogs.openIn` | 대화창 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.dialogs.codeLens` | 대화창 파일과 `dialog show` 명령어 위에 "대화창 수정 (DialogER)" 표시 (기본값 true) |
| `datapackTexter.loots.openIn` | 전리품 표 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.loots.codeLens` | 전리품 표 파일 위에 "전리품 표 수정 (LootER)" 표시 (기본값 true) |
| `datapackTexter.tags.openIn` | 태그 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.tags.codeLens` | 태그 파일 위에 "태그 수정 (TagER)" 표시 (기본값 true) |
| `datapackTexter.dimensionTypes.openIn` | 차원 유형 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.dimensionTypes.codeLens` | 차원 유형 파일 위에 "차원 유형 수정 (Dimension TypER)" 표시 (기본값 true) |
| `datapackTexter.3d.inverted` | WorldER의 3D 그림을 마우스와 반대 방향으로 돌리기 (기본값 false) |
| `datapackTexter.3d.renderDistance` | WorldER의 3D 월드에서 보이는 거리, 청크 단위 (기본값 16, 2~32) |
| `datapackTexter.2d.moveSpeed` | WorldER의 2D 프리뷰를 키로 움직이는 속도의 배율 (기본값 1). 3D의 속도는 프리뷰에서 정합니다 |
| `datapackTexter.noises.openIn` | 노이즈 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.noises.codeLens` | 노이즈 파일 위에 "노이즈 수정 (NoisER)" 표시 (기본값 true) |
| `datapackTexter.densities.openIn` | 밀도 함수 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.densities.codeLens` | 밀도 함수 파일 위에 "밀도 함수 수정 (DensitER)" 표시 (기본값 true) |
| `datapackTexter.noiseSettings.openIn` | 노이즈 설정 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.noiseSettings.codeLens` | 노이즈 설정 파일 위에 "노이즈 설정 수정 (Noise SettER)" 표시 (기본값 true) |
| `datapackTexter.dimensions.openIn` | 차원 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.dimensions.codeLens` | 차원 파일 위에 "차원 수정 (DimensionER)" 표시 (기본값 true) |
| `datapackTexter.biomes.openIn` | 생물 군계 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.biomes.codeLens` | 생물 군계 파일 위에 "생물 군계 수정 (BiomER)" 표시 (기본값 true) |
| `datapackTexter.features.openIn` | 피처 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.presets.openIn` | 프리셋 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.features.codeLens` | 피처 파일 위에 "피처 수정 (FeaturER)" 표시 (기본값 true) |
| `datapackTexter.presets.codeLens` | 프리셋 파일 위에 "월드 유형 수정 (PresetER)" 표시 (기본값 true) |
| `datapackTexter.timelines.openIn` | 타임라인 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.timelines.codeLens` | 타임라인과 월드 시계 파일 위에 "타임라인 수정 (TimelinER)" 표시 (기본값 true) |
| `datapackTexter.biomeSources.openIn` | Biome SourcER를 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.worldPredicates.openIn` | WorldER의 조건식 편집 창을 새 창 또는 텍스트 편집기 옆에 열기 |
| `datapackTexter.universal.font` | 게임 화면을 보여 주는 미리보기(아이템 툴팁, DialogER의 화면)의 글꼴: VS Code 글꼴(기본값) 또는 설치된 게임에서 읽은 마인크래프트 글꼴. 전에는 `datapackTexter.items.tooltipFont`였으며, 새 설정을 정하기 전까지는 그 값을 씀 |
| `datapackTexter.tabIcons` | 편집 창 탭의 아이콘: VS Code 파일 아이콘 테마가 편집 중인 파일에 주는 아이콘(기본값; Seti처럼 글꼴로 그리는 테마는 없음) 또는 설치된 게임에서 읽은 마인크래프트 아이템: 책과 깃펜(텍스트 구성 요소), 다이아몬드 곡괭이(아이템 구성 요소), 레드스톤 가루(계산기), 제작대(제작법), 잔디 블록(발전과제), 마법이 부여된 책(인챈트) |
| `datapackTexter.tabSize` | JSON 파일의 한 단계 들여쓰기 칸 수, 1~16 (기본값 4) |
| `datapackTexter.maximizeDelay` | 편집 창을 생성하고 최대화하기까지의 시간(초), 0.1~1.5 (기본값 0.2, Windows 전용) |
| `datapackTexter.minecraftFolder` | 스프라이트 그림을 읽을 `.minecraft` 폴더 (비워 두면 기본 위치) |
| `datapackTexter.spriteLimit` | Atlas 목록과 발전과제 탭 배경 목록에 한 번에 표시할 그림 수: 1 이상, -1이면 제한 없음 (기본값 800) |
| `datapackTexter.showLists` | Score, Keybind, 글꼴의 입력 칸 아래에 목록을 표시할지 여부 (기본값 false). 꺼도 입력 중 자동 완성은 작동 |
| `datapackTexter.recentColors` | 색 선택 창에 표시할 최근에 사용한 색의 개수: 0~256 (기본값 16) |

#### 단축키

모든 단축키를 설정에서 바꿀 수 있습니다. `Ctrl+Shift+B`처럼 쓰고, 여러 개는 `|`로 구분하며, 비워 두면 사용하지 않습니다. Ctrl+클릭과 Ctrl+Alt+클릭으로 여는 동작은 바꿀 수 없습니다.

| 설정 | 동작 | 기본값 |
|---|---|---|
| `datapackTexter.shortcuts.save` | 저장 | `Ctrl+S` |
| `datapackTexter.shortcuts.undo` | 실행 취소 | `Ctrl+Z` |
| `datapackTexter.shortcuts.redo` | 다시 실행 | `Ctrl+Y`, `Ctrl+Shift+Z` |
| `datapackTexter.shortcuts.bold` | 굵게 | `Ctrl+B` |
| `datapackTexter.shortcuts.italic` | 기울임 | `Ctrl+I` |
| `datapackTexter.shortcuts.underlined` | 밑줄 | `Ctrl+U` |
| `datapackTexter.shortcuts.strikethrough` | 취소선 | `Ctrl+Shift+X` |
| `datapackTexter.shortcuts.obfuscated` | 난독화 | `Ctrl+Shift+O` |
| `datapackTexter.shortcuts.clear` | 서식 지우기 | `Ctrl+\` |
| `datapackTexter.shortcuts.pastePlain` | 서식 없이 붙여넣기 | `Ctrl+Shift+V` |
| `datapackTexter.shortcuts.find` | 찾기 | `Ctrl+F` |
| `datapackTexter.shortcuts.replace` | 찾아 바꾸기 | `Ctrl+H` |
| `datapackTexter.shortcuts.findNext` | 다음 찾기(찾기 칸에서) | `Enter` |
| `datapackTexter.shortcuts.findPrevious` | 이전 찾기(찾기 칸에서) | `Shift+Enter` |
| `datapackTexter.shortcuts.replaceOne` | 하나 바꾸기(바꾸기 칸에서) | `Enter` |
| `datapackTexter.shortcuts.replaceAll` | 모두 바꾸기(VS Code처럼 찾기 칸과 바꾸기 칸에서) | `Ctrl+Alt+Enter` |
| `datapackTexter.shortcuts.closeFind` | 찾기 닫기 | `Escape` |
| `datapackTexter.shortcuts.matchCase` | 대소문자 구분 | `Alt+C` |
| `datapackTexter.shortcuts.wholeWord` | 단어 단위로 | `Alt+W` |
| `datapackTexter.shortcuts.regex` | 정규식 사용 | `Alt+R` |
| `datapackTexter.shortcuts.preserveCase` | 대소문자 보존 | `Alt+P` |
| `datapackTexter.shortcuts.findInSelection` | 선택 영역에서 찾기 | `Alt+L` |

#### 마인크래프트 버전

**Auto**는 파일이 속한 `pack.mcmeta`의 `pack_format`에서 버전을 읽습니다. 읽을 수 없거나, 정식 버전의 값이 아니거나, 1.20.5보다 낮으면 최신 버전을 씁니다. 편집기 오른쪽 위나 설정(`datapackTexter.minecraftVersion`)에서 다른 버전을 고를 수 있습니다.

- 1.21.5 이전에는 아이템, 엔티티, 블록의 구성 요소가 JSON 문자열이고 이벤트 이름이 `clickEvent`, `hoverEvent`입니다. 그 형식대로 읽고 씁니다.
- 그림자 색은 1.21.4, 클릭 이벤트 `show_dialog`와 `custom`은 1.21.6, Atlas와 Player는 1.21.9, 이들의 대체 텍스트와 NBT 색 없애기는 26.1부터 쓸 수 있습니다. 해당 버전에 없는 것은 빨간색으로 표시됩니다.
- Atlas에서 게임의 스프라이트는 선택한 버전의 것만 나옵니다.

### 알아둘 점

- macOS에서는 Ctrl 대신 Cmd를 쓰고, delete 키로도 선택한 것을 지웁니다. 터치패드에서는 휠 버튼으로 끄는 대신 스페이스바를 누르고 끕니다.
- Windows에서는 편집 창이 열릴 때 최대화됩니다. 이를 위해 VS Code가 켜져 있는 동안 작은 PowerShell 도우미를 실행합니다.
- 명령어 저장소에는 무엇이든 들어갈 수 있으므로 아이템(`{id: …, components: {…}}`)의 구성 요소와 텍스트 구성 요소 형태로 쓰인 값(`{text: …, color: …}`)만 감지합니다. 그 밖의 문자열(`data merge storage test {text:""}`)에는 파란 물결 밑줄이 표시되며, 마우스를 올리면 텍스트 구성 요소로 취급해 편집할 수 있습니다. 함수 인자, NBT 경로 필터, 문자열 안의 명령어는 감지하지 않습니다.
- 계산기는 vanilla-mcdoc의 `context_float.mcdoc`, `context_int.mcdoc`, [misode의 context provider 생성기](https://misode.github.io/context-float-provider/), [Minecraft Wiki의 /compute](https://minecraft.wiki/w/Commands/compute)를 따릅니다.

- 확장의 글은 마인크래프트처럼 `lang/`의 `en_us.json`, `ko_kr.json`, `ja_jp.json`, `zh_cn.json`, `es_es.json`에 키(`text.…`, `computer.…`, `component.…`, `recipe.…`, 명령·설정 이름은 `package.…`)별로 들어 있습니다. 아이템·인챈트 같은 게임 속 이름은 설치된 게임에서 같은 언어로 읽습니다.
- 일본어, 간체 중국어, 스페인어는 AI로 번역했으며 아직 원어민의 검토를 거치지 않았습니다. 틀리거나 어색한 번역은 [issues](https://github.com/DDAVID050A/datapack-texter/issues)에 언어, 해당 문장, 고친 문장과 함께 제보해 주세요.
- 언어를 추가하려면 `lang/en_us.json`을 게임의 언어 코드(`ja_jp`, `de_de`, `zh_cn` 등)로 `lang/<코드>.json`에 복사해 번역하고, `language.name`(그 언어로 쓴 이름)과 `language.code`를 정한 뒤 `npm run build`를 실행하면 됩니다. 빌드가 `datapackTexter.language` 설정에 추가하고 명령·설정 이름의 `package.nls.<로캘>.json`을 만듭니다. VS Code가 그 언어이면 Auto가 고릅니다. 빠진 키는 영어로 나옵니다.

### 사용 통계

어떤 편집 창에 더 힘을 쏟을지 알기 위해, Datapack EditER는 **VS Code의 원격 분석이 켜져 있을 때** 편집 창을 쓰는 동안 30분마다 아래 내용만 보냅니다.

```json
{ "version": "1.11.2", "language": "ko_kr", "first": true, "editors": { "text": { "opens": 2, "minutes": 12, "first": true } } }
```

- `first`는 그날의 첫 보고인지(그 편집 창으로는 처음인지)를 뜻합니다. 하루 사용을 한 번만 세기 위한 것이며, 컴퓨터 안에서 계산합니다.
- 서버는 요청이 온 **국가**(Cloudflare가 알려 줌)와 날짜를 더합니다. 보고는 그날의 합계에 더한 뒤 남기지 않고, 합계는 **1년이 지나면 지웁니다**. 국가, 언어, 버전, 편집 창을 따로따로 더하여 특정성을 제한했습니다.
- 서버 코드는 **IP 주소를 읽지도 저장하지도 않으며**, 로그도 꺼 두었습니다. 서버를 운영하는 Cloudflare는 다른 모든 서버처럼 요청의 IP를 보게 됩니다([Cloudflare 개인정보처리방침](https://www.cloudflare.com/privacypolicy/)).
- 사용자나 컴퓨터를 구분하는 **ID가 없고**, 파일 내용·이름·경로, 설정, 프로젝트에 관한 것은 보내지 않습니다.
- VS Code의 원격 분석 설정을 따릅니다. `telemetry.telemetryLevel`이 `all`이 아니면 세거나 보내지 않습니다. 보내기 전에 한 번 알림으로 알려 줍니다. VS Code의 원격 분석은 켜 두고 이것만 끄려면 `datapackTexter.telemetry`를 끄세요. 1.9.0에서 동의하지 않았거나 질문을 그냥 닫았다면 보내지 않습니다. 끄면 아직 보내지 않은 기록은 지워집니다. 이미 보낸 것은 누구 것인지 알 수 없어 따로 찾아 지울 수 없습니다.
- 코드: [`src/usage`](https://github.com/DDAVID050A/datapack-texter/tree/main/src/usage), 서버는 [`telemetry`](https://github.com/DDAVID050A/datapack-texter/tree/main/telemetry)

### 감사의 말

이 확장 프로그램을 개발하는 데 꼭 필요한 자료와 참고 문헌을 제공해 준 [Spyglass](https://github.com/SpyglassMC/Spyglass)와 그 문서에 깊이 감사드립니다.

Spyglass 프로젝트는 마인크래프트 데이터팩 개발에 더없이 소중한 자료입니다.

---

마인크래프트 공식 제품이 아니며 Mojang 및 Microsoft와 관련이 없습니다.
