import { withExtraRegistries } from '../extraRegistries.ts';
import type { RawData } from '../item/core/data.ts';
import { compareVersions } from '../text/versions.ts';

/**
 * The registries of enchantments and predicates that the item data has not (data/enchantment/registries.json, from
 * mcmeta), under the names the schema uses too, and those of types that are only known as dispatches.
 */
export function addFormRegistries(raw: RawData, extra: RawData['registries']['reg']) {
  raw.registries.reg = withExtraRegistries(raw.registries.reg, extra);
  // mcmeta lists number providers in old versions only: the schema knows them in all.
  delete raw.registries.reg.loot_number_provider_type;
  addDispatchRegistries(raw);
}

/** The registries of the types of enchantment effects, which are the keys of their dispatches in the schema. */
const DISPATCH_REGISTRIES: Record<string, string> = {
  loot_number_provider_type: 'minecraft:number_provider',
  enchantment_effect_component_type: 'minecraft:effect_component',
  enchantment_entity_effect_type: 'minecraft:entity_effect',
  enchantment_value_effect_type: 'minecraft:value_effect',
  enchantment_level_based_value_type: 'minecraft:level_based_value',
  enchantment_location_based_effect_type: 'minecraft:location_based_effect',
};

/**
 * The item data has no registries of the types of enchantment effects: they are made from the schema, each
 * type in the versions that have it, so that a new effect has a real type and the types are suggested.
 */
export function addDispatchRegistries(raw: RawData) {
  const versions = raw.registries.versions.map((v) => v.id);
  const active = (x: { s?: string; u?: string }, v: string) => (!x.s || compareVersions(v, x.s) >= 0) && (!x.u || compareVersions(v, x.u) < 0);
  for (const [name, dispatch] of Object.entries(DISPATCH_REGISTRIES)) {
    const entries = raw.schema.disp[dispatch];
    if (raw.registries.reg[name] || !entries) continue;
    const groups: Record<string, string[]> = {};
    for (const [key, ds] of Object.entries(entries)) {
      if (key.startsWith('%')) continue;
      const on = versions.map((v) => ds.some((d) => active(d, v)));
      for (let i = 0; i < on.length; i++) {
        if (!on[i]) continue;
        let j = i;
        while (j + 1 < on.length && on[j + 1]) j++;
        (groups[`${i}-${j}`] ??= []).push(key);
        i = j;
      }
    }
    raw.registries.reg[name] = { v: `0-${versions.length - 1}`, g: Object.fromEntries(Object.entries(groups).map(([k, ids]) => [k, ids.sort().join(' ')])) };
  }
}
