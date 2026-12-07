# Feature Details

[中文](FEATURES.md) | **English**

[← Back to README](../README_en.md)

This document explains the **implementation** and **design trade-offs** behind each module.
For a quick overview of what the mod does, see the [README](../README_en.md).

---

## Contents

- [1. Crafted gear rolls affixes](#1-crafted-gear-rolls-affixes)
- [2. Spawn egg unlock](#2-spawn-egg-unlock)
- [3. Fix: anvil repair-combine re-rolls affixes](#3-fix-anvil-repair-combine-re-rolls-affixes)
- [4. Gem drop tuning](#4-gem-drop-tuning)
- [5. Thermal integration](#5-thermal-integration)
- [6. Mekanism Additions integration](#6-mekanism-additions-integration)
- [7. Mekanism: Tools integration](#7-mekanism-tools-integration)
- [8. Ars Nouveau integration](#8-ars-nouveau-integration)
- [9. AllTheModium integration](#9-allthemodium-integration)
- [10. Vanilla bosses](#10-vanilla-bosses)
- [11. Fix: bosses no longer target creative/spectator players](#11-fix-bosses-no-longer-target-creativespectator-players)
- [12. Interaction with Apotheosis boss spawners](#12-interaction-with-apotheosis-boss-spawners)
- [13. Shared monster budget for grouped players](#13-shared-monster-budget-for-grouped-players)
- [14. Spawner rune tooltips](#14-spawner-rune-tooltips)
- [15. Gem compendium (JEI/EMI)](#15-gem-compendium-jeiemi)
- [16. Adventure: two protections for player-named mobs](#16-adventure-two-protections-for-player-named-mobs)
- [17. The max hunger attribute (max_food)](#17-the-max-hunger-attribute-maxfood)
- [18. Rarity item tags (apoth:rarity)](#18-rarity-item-tags-apothrarity)

---

## 1. Crafted gear rolls affixes

Equipment the player **crafts by hand** automatically receives Apotheosis affixes and gem sockets.

### Triggers when

- the item came from player crafting (crafting table, smithing table, ...)
- the item is equipment (something that can carry affixes)
- the feature is enabled in config

### Rarity range

`min_rarity` / `max_rarity` bound the roll, defaulting to `apotheosis:common` … `apotheosis:rare`.
Set `respect_world_tier = true` to additionally clamp the upper bound to the player's current world tier.

### Skip rule

With `skip_if_already_affixed = true` (the default) items that already carry affixes are left alone.

### Why the hook is `AbstractContainerMenu.clicked`

`ItemCraftedEvent` fires unreliably for some crafting paths — shift-crafting and recipe-book autofill
in particular. `clicked` is the single choke point for "player took something out of a container",
so it catches every case.

---

## 2. Spawn egg unlock

Vanilla spawners hard-reject the **Warden** and **Elder Guardian** spawn eggs.
`SpawnerUnlockHandler` removes that restriction. The two unlocks are separate switches.

---

## 3. Fix: anvil repair-combine re-rolls affixes

### Root cause

Vanilla `RepairItemRecipe#assemble` builds a brand-new `ItemStack(item)` and carries over only durability
and curse enchantments. Every Apotheosis component — affixes, rarity, sockets — is dropped, so
`skip_if_already_affixed` sees a clean new item and the output **re-rolls its affixes**. Merging two
fully-affixed pickaxes wipes the rolls the player worked for.

### Fix

Snapshot the crafting grid at `HEAD` of `clicked`, ask the recipe manager which recipe **actually
matched**, and branch on that at `TAIL`:

| Matched recipe | Treatment |
|---|---|
| `RepairItemRecipe` (vanilla repair combine) | **Never re-rolled.** Affixed inputs → inherit the best one; plain inputs → output stays plain |
| Any other recipe (shaped / shapeless / modded / other custom) | Rolls normally, still bounded by `skip_if_already_affixed` |

### Why the recipe is identified, not guessed

The first implementation only asked "is the output the same item as an input?". That also matches
ordinary shaped and shapeless recipes, while the repair recipe is the one recipe that **consumes both
inputs and rebuilds a plain stack**. Guessing meant affixes could leak from a consumed ingredient onto
a genuinely new craft.

### Why a combine output must never be rolled (the reported exploit)

Treating a merge output as a "newly crafted item" means **two cheap plain damaged tools mint one
affixed item on every merge**. That is both a free affix source and a way around everything
`skip_if_already_affixed` exists to prevent. Therefore:

- "a merge never re-rolls" is **not configurable** — a bug fix a player can switch off is not a fix;
- `inherit_on_repair_combine` only decides whether the inputs' data is carried over. With it off the
  output is plain, not re-rolled.

---

## 4. Gem drop tuning

Migrated from the Gem Tweaks mod. Scales, by multiplier:

- each gem's **drop weight** (`gem_weight_multipliers`)
- each drop source's **trigger chance** (`gem_drop_chance_multiplier`)

`gem_weight_multipliers` is a list of `"id=multiplier"` strings. On first launch it is seeded with
every loaded gem id at 1.0, and newly added gems are appended automatically.

**When it applies**: scheduled both on data-pack sync and on config reload;
`GemWeightTweaker` / `GemChanceTweaker` patch Apotheosis' `Gem.weights` and `GemLootModifier.entries`
by reflection.

---

## 5. Thermal integration

Adds Apotheosis Invaders for the Thermal elementals.

### Apotheosis has no such integration

Searching the whole codebase for `thermal` / `cofh` / `basalz` / `blizz` / `blitz` returns **nothing**.

### What is added

| File | Entity | Biome |
|---|---|---|
| `thermal/basalz_peaks.json` | Basalz | Stony Peaks |
| `thermal/basalz_caves.json` | Basalz | Lush Caves |
| `thermal/basalz_nether.json` | Basalz | Basalt Deltas |
| `thermal/blizz.json` | Blizz | Snowy biomes |
| `thermal/blitz_badlands.json` | Blitz | Badlands |
| `thermal/blitz_savanna.json` | Blitz | Savanna |
| `thermal/blitz_sandy.json` | Blitz | Sandy biomes |

**Numbers**: weights 40–60, rarity bounded by each biome's world-tier curve.

Badlands is intentionally covered **twice** (`blitz_badlands` weight 50 + `blitz_sandy` weight 40):
Badlands is both a badlands and a sandy biome, so both entries match and Blitz shows up more often there.

---

## 6. Mekanism Additions integration

Adds Apotheosis Invaders for the Mekanism Additions baby mobs.

### Where the entities live

After Mekanism v10 (1.15+) the entity content moved into the official addon `mekanismadditions`.
The baby mobs live **there**, not in the main Mekanism jar — so this integration depends on
`mekanismadditions`, not `mekanism`.

### Weights

One third of the matching adult invader; the baby Wither Skeleton uses one quarter.

| Baby | Weight | Biome |
|---|---|---|
| Baby Enderman | 17 | Overworld / The End |
| Baby Skeleton | 33 | Overworld |
| Baby Stray | 40 | Overworld / cold biomes |
| Baby Bogged | 40 | Overworld / wet biomes |
| Baby Wither Skeleton | 25 | Nether Fortress |

### The one omission: Baby Creeper

Apotheosis has **no creeper invader** to scale from, so there is no baseline weight and the entry is
skipped.

### Baby Wither Skeleton: how fortress spawning actually works

An easy thing to get wrong: Wither Skeletons spawned by a Nether Fortress report
`MobSpawnType.NATURAL`, **not** `STRUCTURE`.

A structure's `spawn_overrides` only replaces the biome spawn table; at runtime it still goes through
`NaturalSpawner` → `finalizeSpawn(NATURAL)`. That means Apotheosis' invader gate **does** see them,
and a plain data file works.

---

## 7. Mekanism: Tools integration

Three pieces of content for the material gear in `mekanismtools`: **affix loot pools**, **salvaging
recipes** and **invader gear sets**. Plus a separate fix: Mekanism's own **energy gear** no longer receives
crafted affixes by default.

### The module, and how it is gated

`mekanismtools` is a separate mod from the `mekanismadditions` module in section 6 - a different mod id.
All three groups therefore carry `neoforge:mod_loaded: mekanismtools` and vanish when it is absent; the
energy-gear group carries `neoforge:mod_loaded: mekanism` instead. Each group has its own condition type in
this mod, and changing one **needs a data reload** (F3+T or rejoining a world).

### Why "affix compatibility" needed almost no code

Apotheosis resolves `LootCategory.forItem` through NeoForge's `ItemAbility`. Walking the class hierarchy of
all 72 items in Mekanism: Tools shows the categories were **already working**:

| Item | Extends | Resolves to |
|---|---|---|
| Sword | `SwordItem` | `melee_weapon` |
| Axe | `AxeItem` | `melee_weapon` (via attack damage > 1) |
| Pickaxe / shovel | `PickaxeItem` / `ShovelItem` | `breaker` |
| Paxel | `DiggerItem` | `breaker` (has pickaxe/shovel/axe/sword abilities; highest priority match) |
| Shield | `ShieldItem` | `shield` |
| The four armour pieces | `ArmorItem` | `helmet` / `chestplate` / `leggings` / `boots` |
| **Hoe** | `HoeItem` | **`none`** (vanilla hoes too) |

So a player crafting these items **already** received affixes from the `[crafting]` feature. What was
actually missing is **loot**: the sets are not in `apotheosis:affix_loot_entries`, so they can never drop as
affixed loot from chests or bosses.

Hoes are skipped by agreement: Apotheosis has no hoe category at all, and inventing one would create a
category no vanilla item uses.

### 1. Affix loot pools

One file per item (`AffixLootEntry`'s codec holds a single `stack`), grouped into per-material folders:

```
data/apotheosis/affix_loot_entries/mekanism_tools/
├── lapis_lazuli/      10 items
├── bronze/            10 items
├── steel/             10 items
├── osmium/            10 items
├── refined_glowstone/ 10 items
├── refined_obsidian/  10 items
└── vanilla_paxels/     6 items (wood/stone/gold/iron/diamond/netherite)
```

66 entries in total. The **weight is 2** per item per tier, deliberately restrained: the existing tiers
total haven 280 / frontier 720 / ascent 940 / summit 1005 / pinnacle 545, so +2 per item keeps the sets
visible without diluting the vanilla and Twilight Forest entries.

Tiers follow the material's real power level, benchmarked against the vanilla entries Apotheosis ships:

| Material | Tiers | Reference |
|---|---|---|
| Lapis Lazuli | haven + frontier | early material (~160 durability) |
| Bronze | haven + frontier + ascent | iron-equivalent (~375) |
| Steel | frontier + ascent + summit | slightly above diamond (500) |
| Osmium | ascent + summit + pinnacle | diamond-equivalent (1024) |
| Refined Glowstone | ascent + summit + pinnacle | high damage, mid durability (1105) |
| Refined Obsidian | summit + pinnacle | the set's strongest (1200, +8 damage) |

### 2. Salvaging recipes

The salvaging table is **purely recipe driven**: `apotheosis:salvaging` takes an `input` Ingredient and a
list of `outputs` with `min~max` ranges. The yield is then scaled by the item's **remaining durability**
(`SalvagingMenu.getSalvageCounts`), so a heavily damaged item simply yields less - that is Apotheosis'
own mechanic, not something this mod adds.

The shape is **copied from Apotheosis itself**: one recipe puts every item of a category into a single
`input` array, exactly like upstream's `iron_armor` (all four iron pieces in one recipe) and `iron_tools`
(all five iron tools in one recipe). 24 recipes in total: six materials x three categories (armour / tools /
shield), plus six vanilla-material paxels.

The grouping is mandatory: Apotheosis returns **every** matching recipe and sums them, so one item must never
appear in two recipes or its yield doubles.

Yields follow the ratios Apotheosis already ships for vanilla (armour 1-3, tools 0-1):

| Category | Items in the group | Output | Count |
|---|---|---|---|
| Armour | helmet / chestplate / leggings / boots | matching ingot | 1-3 |
| Tools | sword / pickaxe / axe / shovel / paxel | matching ingot | 0-1 |
| Shield | shield | matching ingot | 1-2 (costs four ingots plus a shield) |

The paxel sits in the tools group, mirroring upstream's `iron_tools`, which also puts the hoe in the same
group as the rest.

The lapis set returns `minecraft:lapis_lazuli` (there is no Mekanism lapis ingot); the six vanilla-material
paxels each return their own vanilla material (planks / cobblestone / gold / iron / diamond / netherite scrap),
which is exactly why they cannot share a recipe.

### 3. Invader gear sets

`GearSet` has no tier field - the tier **is the directory it lives in** (a subfolder of `gear_sets`) - so
each material gets one file per applicable tier, 16 in total.

The key design decision: **reuse the existing `<tier>_melee` tags** rather than inventing a
`mekanism_melee` tag. Invaders declare which sets they accept by tag (`"#haven_melee"`), and a set joins a
pool by listing it in its own `tags`. Reusing the existing tags means **not a single invader file changes**;
a new tag would mean editing 60+ invader files - a much larger and riskier diff for the same result.

Melee only, never `_ranged`: Mekanism: Tools ships **no bow** (the electric bow lives in the main Mekanism
mod, out of scope here), so joining a ranged pool would hand a ranged invader a melee weapon it cannot use
at range.

Shields are not worn (empty `offhands`): Apotheosis' own melee sets have no offhand entries, mobs cannot
block, and a shield in hand is pure clutter. Shields still drop and still salvage.

Set weight is 30 (existing sets sit between 5 and 80). The effect is **more variety**, not every boss
wearing osmium - Apotheosis still rolls one set per mob from the tier's whole pool.

### 4. The energy-gear block

This uncovered a **pre-existing problem**. Mekanism's MekaSuit, MekaTool, atomic disassembler, electric bow,
jetpacks, free runners, scuba gear, hazmat suit, elytra, flamethrower and canteen are all `ArmorItem` /
`DiggerItem` subclasses, so Apotheosis classifies them as ordinary armour and tools. Crafting one attached
**durability-scaled** affixes from the `[crafting]` feature - on gear that runs on energy and has no
durability at all.

The fix is Apotheosis' own mechanism: a **loot-category data map** pinning these items to `apotheosis:none`
- exactly what Apotheosis already does for `minecraft:shulker_shell`. `none` means "Apotheosis does not
touch this item".

```
data/apotheosis/data_maps/item/loot_category_overrides.json
```

Two easy mistakes, both avoided:

1. It attaches to the `minecraft:item` registry, not Apotheosis' `loot_category` registry. A data map
   attaches a value to entries of a registry; here the entries are items and the value is the category. The
   folder is therefore `data_maps/item/`.
2. The file must be named `loot_category_overrides` in the `apotheosis` namespace. `DataMapLoader` resolves
   the data map type by file id, so any other namespace is logged as "non-existent data map type" and skipped.

This does not overwrite Apotheosis' own file: NeoForge reads the whole resource stack and merges, and this
data map has no custom merger, so only the **same item key** is overridden. Apotheosis' own
`minecraft:iron_sword` / `minecraft:shulker_shell` survive untouched, and the validator asserts the two key
sets stay disjoint.

### One leak found and fixed on the way

The block exposed a hole in `CraftedAffixRoller.applySocketsOnly`: when the item's category was `none` it
still fell through to the "rarity gave no sockets, use the configured range" fallback - so with
`[crafting] allow_non_equipment = true`, blocks and energy gear could receive gem sockets. Both paths now
agree that a `none` category means untouched.

### How it is validated

`node build/validate_mek_tools.js` checks against **real jars**, never against itself:

| Check | Ground truth |
|---|---|
| Item ids exist | the Mekanism: Tools jar's lang keys (72 items) |
| Ingot outputs exist | the main Mekanism jar's lang keys |
| Conditions are registered | this mod's `ThermalCompat` registry |
| Field names are right | `javap` of the Placebo / Apotheosis codecs |
| The matrix is complete | the generator's material x kind matrix |
| No duplicate salvage inputs | a duplicate would double the yield |
| The data map does not collide | the real file inside the Apotheosis jar |
| The output is current | re-running the generator and diffing |

The data itself comes from `node build/gen_mek_tools.js` (107 files: 66 loot entries, 24 salvaging recipes, 16 gear sets, 1 data map); the matrix lives in that script as the
single source of truth, so "in the loot pool but missing from salvaging" cannot happen unnoticed.

---

## 8. Ars Nouveau integration

Adds Apotheosis Invaders for the three Wilden mobs.

### How these mobs actually spawn

Not through `biome_modifier` — they are listed in the **`spawn_overrides` of the three Wilden Den
structures**. Same mechanism as Nether Fortresses: entering the structure replaces the biome spawn
table, and spawning runs as `NATURAL`.

### What is added

| File | Entity | Constraint |
|---|---|---|
| `ars_nouveau/wilden_hunter.json` | Wilden Hunter | `ars_nouveau:archwood_biome` |
| `ars_nouveau/wilden_stalker.json` | Wilden Stalker | `ars_nouveau:archwood_biome` |
| `ars_nouveau/wilden_guardian.json` | Wilden Guardian | `#c:is_tree/coniferous` |

### One documented deviation: `haven` is unusable

The plan was to cover `haven ~ ascent`, but Apotheosis' dimension data sets the **`haven` invader
chance to 0.0** — listing it would mean never firing. The entries therefore use
`frontier` + `ascent` only.

---

## 9. AllTheModium integration

Adds an Apotheosis Invader for the Piglich.

### How it spawns

The Piglich only spawns inside the **Ancient Pyramid** structure, via `spawn_overrides`:

```json
"spawn_overrides": {
  "monster": {
    "spawns": [{ "type": "allthemodium:piglich", "weight": 4500, "minCount": 1, "maxCount": 1 }]
  }
}
```

The pyramid only generates in `allthemodium:soul_sand_valley`, inside the `allthemodium:the_other`
dimension. Same mechanism as fortresses, spawning as `NATURAL`, so **a plain data file is enough**.

### Random gear: why an event hook is needed

AllTheModium **1.20.x** gave the Piglich a 50% chance per armour piece:

```java
protected void populateDefaultEquipementSlots(DifficultyInstance diff) {
    if (this.isAdult()) {
        this.maybeWearArmor(EquipmentSlot.HEAD,  new ItemStack(ALLTHEMODIUM_HELMET));
        ...
    }
}
private void maybeWearArmor(EquipmentSlot slot, ItemStack stack) {
    if (this.level.random.nextFloat() < 0.5F) { this.setItemSlot(slot, stack); }
}
```

**The 1.21.1 rewrite removed that along with the baby variant** — `finalizeSpawn` is now an empty
override, so the mob arrives naked. Apotheosis' `GearSet.apply` cannot express "maybe nothing" either,
since it draws one winner per slot unconditionally.

`PiglichGearHook` restores the behaviour on `FinalizeSpawnEvent`:

1. **Independent 50% roll per slot** for the four ATM armour pieces
2. **Main hand: 40% ATM sword / 60% netherite sword** (mirrors 1.20.x `createSpawnWeapon`)
3. **Gear is applied before `initBoss` runs** — the order matters, or the affixes land on nothing

Only the `allthemodium` tier is used, never vibranium or unobtainium.

### Numbers

The Piglich is already extreme (9999 health, 24 armour, 24 toughness, 12 attack):

| Rarity | Health | Attack multiplier | Armour |
|---|---|---|---|
| epic | +160 – 300 | ×1.6 – 2.3 | +8 |
| mythic | +275 – 450 | ×2.75 – 3.63 | +25 |

Knockback resistance is clamped to the 1.0 cap.

---

## 10. Vanilla bosses

Turns the **Warden, Wither and Ender Dragon** into Apotheosis bosses.

### Why event hooks and not data files

Apotheosis only picks invaders inside `FinalizeSpawnEvent`, and only for
`NATURAL`/`CHUNK_GENERATION`. None of the three qualifies:

| Entity | How it enters the world | Spawn type |
|---|---|---|
| Warden | `SculkShriekerBlockEntity` → `SpawnUtil.trySpawnMob` | **`TRIGGERED`** |
| Wither | `WitherSkullBlock` then `addFreshEntity` | never calls `finalizeSpawn` |
| Ender Dragon | `EndDragonFight.createNewDragon` then `addFreshEntity` | never calls `finalizeSpawn` |

The data files are therefore **stat carriers only**: code looks them up by id and calls
`Invader#initBoss` on the already-created entity.

### The three bosses

**Warden** (`FinalizeSpawnEvent`, `TRIGGERED`)

- Rolled on every successful shrieker summon, **10%**
- Tier **Ascent – Pinnacle**
- Rarities `epic` / `mythic` only

**Wither** (`EntityJoinLevelEvent`)

- Rolled when a player builds one, **10%**
- **Overworld**: Ascent – Summit
- **Nether**: Ascent – Pinnacle
- **Any other dimension**: stays vanilla

**Ender Dragon** (`EntityJoinLevelEvent`)

- **Only the first dragon of the save**, always the highest available rarity
- Ancient Reforging installed → `ancientreforging:ancient`, otherwise `apotheosis:mythic`

### How "first dragon" is decided

The vanilla kill-dragon advancement **cannot distinguish the first kill** (it only matches
`player_killed_entity` plus the entity type, so the second and third also fire).
The real flag is `EndDragonFight.previouslyKilled`:

```java
if (fight.hasPreviouslyKilledDragon()) {
    return;   // not the first — leave it vanilla
}
```

It is **read, never written**, so other mods' dragon-egg logic is untouched — vanilla still decides
whether the egg drops.

### Choosing the Ancient rarity at runtime

`ancientreforging` is optional, so `ancientreforging:ancient` may not exist. Hence two data files:

| File | Rarity | Condition |
|---|---|---|
| `vanilla_bosses/ender_dragon.json` | `apotheosis:mythic` | unconditional (fallback) |
| `vanilla_bosses/ender_dragon_ancient.json` | `ancientreforging:ancient` | `mod_loaded(ancientreforging)` |

At runtime the code queries `RarityRegistry.INSTANCE.getValue()`: if the ancient rarity is present it
is used, otherwise the mythic entry.

**Why this cannot be a data condition**: conditions and rarities are resolved in the **same registry
pass**, so a condition cannot observe the final rarity set.

### Dragons and equipment

`EnderDragon` extends `Mob` only (not `Monster`), but it **overrides no equipment methods**, so gear
lands in `armorItems` normally and both attributes and affixes **do apply**. Three known traits:

- invisible on the model (the dragon uses custom rendering with no armour layer)
- not dropped on death (the dragon has its own death handling)
- armour value genuinely applies (`getArmorValue()` → `Attributes.ARMOR`)

---

## 11. Fix: bosses no longer target creative/spectator players

### Symptom

Apotheosis invader bosses actively target creative and spectator players; vanilla mobs never do.

### Root cause: vanilla filtering is bypassed by `setTarget`

Vanilla AI is correct: `NearestAttackableTargetGoal` filters with
`TargetingConditions.forCombat()`, and `Player.canBeSeenAsEnemy()` returns
`!getAbilities().invulnerable && …`. Creative and spectator are both `invulnerable`, so vanilla never
picks them.

Apotheosis instead calls `Mob.setTarget(player)` directly at spawn time, bypassing that filter. There
are two call sites and both are incomplete:

**Gap 1 — natural spawn**

```java
if (rules.autoAggro().orElse(...) && !player.isCreative()) {   // blocks creative, not spectator
    boss.setTarget(player);
}
```

**Gap 2 — boss spawner block**

```java
level.getEntities(PLAYER, aabb, EntitySelector.NO_CREATIVE_OR_SPECTATOR)...  // filtered here
...
entity.setTarget(player);   // forty ticks later, assigned unconditionally
```

### Fix

Both `setTarget` calls are intercepted with `@Redirect` and skipped using **the same predicate vanilla
uses**:

```java
if (target instanceof Player player && !EntitySelector.NO_CREATIVE_OR_SPECTATOR.test(player)) {
    return;   // let vanilla AI keep ignoring them
}
```

A no-op for survival players — difficulty and behaviour are unchanged.

### On `remap = false`

This project is compiled with plain `javac` and ships **no refmap**. The runtime is
`Service=ModLauncher`, and NeoForge 1.21.1 production uses official names, so
`net.minecraft.world.entity.Mob;setTarget(...)` matches directly; `remap = false` states "do not
remap" explicitly and avoids a missing-refmap warning.

---

## 12. Interaction with Apotheosis boss spawners

### How Apotheosis spawners work

A boss spawner block **randomly draws** an invader from the registry. This mod's integration entries
live in that same registry, so they must be excluded — otherwise a spawner could produce, say, a
Basalz boss, which is not the intent.

### How this mod avoids polluting that pool

`BossSpawnerTileMixin` redirects the spawner's draw and `InvaderSpawnerFilter` decides whether an
entry belongs to this mod:

```java
private static final Set<String> OWN_FOLDERS = Set.of(
    "thermal", "mekanism", "ars_nouveau", "allthemodium", "vanilla_bosses");
```

On a hit it **re-rolls** (up to 8 attempts); if every attempt lands on our entries the original result
is kept, which beats spawning nothing (the block has already been destroyed by
`setBlockAndUpdate(AIR)`).

Only the spawner block is affected. Natural spawning, commands, the summoner item and gateways are
untouched.

### Data folder naming

The five data folders use plain mod names, matching Apotheosis' own
(`overworld` / `the_nether` / `the_end` / `twilight`):

```
data/apotheosis/apothic_invaders/
├── thermal/          Basalz / Blizz / Blitz
├── mekanism/         five baby mobs
├── ars_nouveau/      Wilden Hunter / Stalker / Guardian
├── allthemodium/     Piglich
└── vanilla_bosses/   Warden / Wither / Ender Dragon
```

**Adding a new integration folder means adding it to `OWN_FOLDERS`**, or that group will leak into
spawners. `build/test_filter_predicate.js` checks both directions: every folder on disk must be in the
set, and every set member must exist on disk.

---

## 13. Shared monster budget for grouped players

### How the vanilla cap works

The spawn budget is enforced in **two** places at once, and relaxing only one of them changes nothing:

| Scope | Location | Rule |
|---|---|---|
| Per player | `LocalMobCapCalculator.canSpawn` | Each player within 128 blocks gets 70; spawning is allowed when **any** of them has room |
| Per level | `NaturalSpawner.SpawnState.canSpawnForCategory` | `70 × (union of every player's 17×17 spawn boxes) / 289` |

The second one is the trap: it uses the **union**. Two players standing together have almost entirely
overlapping boxes, so the union stays near 289 — and the cap stays at **one player's worth (70)**. That
is why two players idling on one platform gain nothing.

### What this mod changes

Both limits are multiplied by the same factor:

```
multiplier = 1 + bonus × (n - 1)          n = nearby players sharing a world tier
```

With the default `bonus = 0.5`:

| Same-tier players | Multiplier | Monster cap |
|---|---|---|
| 1 | ×1.0 | 70 (vanilla) |
| 2 | ×1.5 | **105** |
| 3 | ×2.0 | **140** |
| 4 | ×2.5 | 175 |

To reach 140 with only two players, set `mob_cap_bonus_per_player` to `1.0`.

### Why only same-tier players count

Apotheosis already picks mob strength from the **nearest** player's world tier (invader chance, tier
augments, elite weights). Counting all players would let a haven player standing next to a pinnacle
player raise the budget too, which contradicts that model. Restricting to one tier keeps both systems
consistent: **same-tier groups are rewarded, mixed-tier groups are not.** If several tiers are nearby,
the **largest single group** is used.

### Hostile mobs only

`MobCapScaler.scaleCap` returns the base value unchanged for `category.isFriendly()`. Animals and water
creatures keep their own vanilla caps — widening those would only let passive farms eat into the hostile
budget through unrelated bookkeeping.

### Spawners are untouched

`BaseSpawner` uses its own `MaxNearbyEntities` (default 6) and never passes through the
`NaturalSpawner` cap check. This change does not touch it either.

### Implementation

| Class | Role |
|---|---|
| `spawn/MobCapScaler` | Multiplier math, same-tier grouping, per-(level, tick, chunk) memo |
| `mixin/spawn/LocalMobCapCalculatorMixin` | Pushes the chunk's multiplier at the head of `canSpawn` |
| `mixin/spawn/MobCountsMixin` | Redirects `getMaxInstancesPerChunk()` — the per-player 70 |
| `mixin/spawn/SpawnStateMixin` | Redirects the same call — the level-wide 70 |

The multiplier travels through a `ThreadLocal<Deque<Double>>`: `MobCounts` is a package-private nested
class that only receives a `MobCategory` and has no access to the chunk, so the outer method computes it
and the nested one reads it back. A deque rather than a single value keeps the outer frame intact if a
spawn callback re-enters spawning.

The multiplier **stays fractional**. Rounding it first would turn a 0.5 bonus at two players into ×2
(140) instead of the documented ×1.5 (105).

### HUD mods and the displayed cap

MiniHUD and Servux **do not read** the result of the spawn check. Each recomputes the same formula:

```java
int capacity = category.getMaxInstancesPerChunk() * spawnableChunks / 289;
```

So after the cap is widened they keep printing `x/70` — the panel disagrees with the world.

`sync_mob_cap_to_hud` (**cold switch, off by default**) redirects that single
`getMaxInstancesPerChunk()` call inside their code, via the separate
`apotheosis_expansion.compat.mixins.json`. Their own arithmetic (multiply by chunk count,
divide by 289) is left intact:

| Target | Class → method | Role |
|---|---|---|
| MiniHUD | `MobCapDataHandler` → `lambda$updateIntegratedServerMobCaps$1` | Single-player / integrated-server local calculation |
| Servux | `DataLoggerMobCaps` → `getResult` | Server push, which MiniHUD prefers over its own numbers |

**With the switch off there is no side effect at all**: the bridge returns `null` and each handler
falls back to `receiver.getMaxInstancesPerChunk()`, i.e. the unpatched value.

**Why a separate config plus a plugin**: these two mixins target classes that live in other mods.
When the target mod is absent, Mixin cannot resolve the class. `CompatMixinPlugin` consults
`ModList` in `shouldApplyMixin`, so an uninstalled mod means the mixin is **never attempted** and
no error is produced.

**Display granularity**: the per-dimension maximum — the highest multiplier any player in that
dimension can reach — matching the HUD's own level-wide granularity, not the value for the block
under your feet. Friendly categories are not scaled, exactly as on the spawn side.

### Fake players and HUD compat: three traps that only show up at runtime

All three compile cleanly and start cleanly, and their symptoms look alike. Recorded here so they are not repeated.

#### 1. A mixin package must not contain ordinary classes

Mixin treats the config's `package` as a package **it owns**. Every class inside is parsed as a mixin, and
**direct references to it are forbidden**, producing at runtime:

```
IllegalClassLoadError: ... is in a defined mixin package ... and cannot be referenced directly
```

The crash lands in `ServerChunkCache.tickChunks` - only when spawning happens - so **the title screen is
perfectly fine**. "The game launches" therefore proves nothing about whether the injection works.

`LocalMobCapAccess`, `MobCapHudBridge` and `CompatMixinPlugin` therefore live under `spawn/` and `compat/`;
`mixin/` holds nothing but `@Mixin` classes. Section 1 of `build/verify_hud_compat.js` enforces this.

#### 2. Never probe for a target class with `Class.forName`

`CompatMixinPlugin` has to tell whether a third-party mod is present. The first version only asked
`ModList.isLoaded`, which is not yet populated when a Mixin plugin runs, so **all three targets returned false**
and every compat mixin silently stopped applying.

The second version added `Class.forName(className, false, loader)` as a fallback - **a worse mistake**: it
**defines and loads** the class, and once a class is in the loader's cache Mixin can never transform it again.
The plugin then correctly reported `enabled` while `Mixing ... into ...` never happened, and because the config
is `"required": false`, **nothing was logged at all**.

The correct check reads the resource and defines nothing:

```java
String resource = className.replace('.', '/') + ".class";
return loader.getResource(resource) != null;
```

`verify_hud_compat.js` strips comments and searches for `Class.forName` to keep this from coming back.

#### 3. A fake player's world tier defaults to `HAVEN`

A fake is a real `ServerPlayer` that never logs in, so its `WorldTier` attachment keeps the default `HAVEN`.
The shared cap only counts players of the **same tier**, so a fake standing next to you changes nothing.

With `fake_players_inherit_world_tier` on, tiers are inherited in this order:

| Priority | Source | May overwrite an existing tier |
|---|---|---|
| 0 | The **issuer** of `/player ... spawn` (captured at command HEAD by `CarpetPlayerCommandMixin`; command blocks included) | yes |
| 1 | An online real player with the same name | yes |
| 2 | An online real player with the same UUID (carpet shadow players) | yes |
| 3 | The nearest real player in the same dimension | no - fills in the default only |

Source 3 is a pure guess, used only to fill an unset tier; otherwise a fake parked on a shared platform would
change owner whenever someone walked past.

**Note**: the tier is written to `playerdata`, so it updates on the next spawn - existing fakes do not change.

### Diagnostics

| Switch | Log tag | Purpose |
|---|---|---|
| `debug_mob_cap` | `ApotheosisExpansion/MobCap` | Per chunk per tick: nearby player tiers, group size, multiplier |
| always on | `ApotheosisExpansion/FakeTier` | Tier inheritance: from whom, via which source, result |
| `debug_mob_cap` | `ApotheosisExpansion/HudHook` | Proof of life for MiniHUD's cap read (present = injection installed and called) |

The `HudHook` line matters most: if it never appears, the injection did not apply or the HUD never runs that
calculation - at which point "the display logic must be wrong" is no longer a valid hypothesis.

### The cross-tier counting switch

By default only **same-tier** players count, matching Apotheosis' own tier model. With
`mob_cap_count_all_tiers` on, every non-spectator player in range counts instead - the literal
`70 × (1 + 0.5 × (nearby - 1))`:

| Case | Off (default) | On |
|---|---|---|
| 1 haven + 2 frontier | counts the 2 frontier players → x1.5 (105) | counts all 3 → x2.0 (140) |

Both modes share the same formula and the `mob_cap_max_players` ceiling, and both ignore spectators and
friendly categories.

### Hot reload: an in-game edit applies immediately

None of the cap options require a restart, a relog, or `/reload`.

> **Note**: `/reload` reloads **data packs** (`MinecraftServer.reloadResources` rebuilds
> `ReloadableServerResources`). It does **not** reload a mod's TOML config.

Three paths all work:

1. **In-game config screen** - change the value, hit Done/Save, it applies at once
2. **Edit the toml file and save it** - NeoForge's `ConfigTracker` installs a file watcher and fires
   `ModConfigEvent.Reloading`
3. No command is needed for either

This works because of three deliberate choices:

| Choice | Why |
|---|---|
| Options are **not** marked `worldRestart`/`gameRestart` | otherwise NeoForge keeps the old cached value until a restart |
| Every use reads `Config.xxx()`, nothing is copied into a static field | otherwise the value freezes at class-init time |
| Every config change calls `MobCapScaler.clearCache()`, and the memo key carries a **generation counter** | see below |

**The generation counter** is the subtle part. Clearing the map is not sufficient: a chunk can be queried
twice within one tick, so a value written before the clear would still look structurally valid and keep
being served. Folding `GENERATION++` into the key makes the old entry **impossible to match** instead of
relying on clear-then-read ordering.

`build/test_hot_reload.js` guards all of this: no restart markers, no static caching, and a memo key that
carries a generation counter which `clearCache` increments.

**Fake player tiers are the one exception**: `fake_players_inherit_world_tier` is evaluated when a fake
**joins**, so flipping the switch needs a **re-spawn** of that fake - not a caching problem, the event
simply only happens once.

---

## 14. Spawner rune tooltips

Current Apotheosis replaced "feed a pile of items to the spawner" with **runes**: each upgrade rune
(Frontier / Ascent / Summit / Pinnacle) is really a recipe that *sets* five spawner stats to fixed values.
The item itself only says one line - "Slightly improves a Mob Spawner" - and the numbers live in the
JEI/EMI **uses** page, where they only appear after opening that page and hovering each line.

### Where the numbers come from

**Nothing is hard-coded; the recipes are read.** Each rune is one `apothic_spawners:spawner_modifier` recipe:

```json
{
  "type": "apothic_spawners:spawner_modifier",
  "mainhand": { "item": "apotheosis:frontier_spawner_upgrade_rune" },
  "stat_changes": [
    { "type": "apothic_spawners:min_delay",           "mode": "set", "value": 150 },
    { "type": "apothic_spawners:max_delay",           "mode": "set", "value": 600 },
    { "type": "apothic_spawners:spawn_count",         "mode": "set", "value": 7   },
    { "type": "apothic_spawners:max_nearby_entities", "mode": "set", "value": 12  },
    { "type": "apothic_spawners:req_player_range",    "mode": "set", "value": 24  }
  ]
}
```

The client already receives that recipe table from the server (it is what JEI renders the uses page from), so
the tooltip asks `RecipeManager.getAllRecipesFor(...)` for the recipes whose main hand is this rune and decodes
their `StatModifier` list. **A data pack change therefore changes the display**: a pack that retunes the
numbers, or another mod that ships its own runes, needs no change here.

That is also why the values cannot go stale - every draw reads the currently active recipes.

### How the three kinds of value are shown

| Recipe form | Tooltip |
|---|---|
| `"mode": "set"`, numeric | `Min Spawn Delay: 150` (green) |
| `"mode": "set"`, boolean | `Enables: Ignore Light` / `Disables: Ignore Light` |
| default `add` mode | `+2 Spawn Range (max 32)` |

Stat names and value units (ticks, percentages, roman numerals for levels) are reused from Apothic Spawners'
own `SpawnerStat#name()` and `#formatValue()`, so the translation and the formatting live in exactly one place.

**Bounds are shown too**, because they are part of the real behaviour: the spawn-range rune adds 2 per use and
stops at 32, so printing only "+2" would suggest it stacks forever. The echoing rune's `max: 3` behaves the
same way.

### Only the "main hand alone" form is described

The same rune can have several recipes: the shipped one, plus the `spawner_modifiers/_inverse/` entry that puts
quartz in the off hand and turns the effect back off. Only the recipe with an **empty off hand** is described;
listing both would make the tooltip contradict itself (on and off at once).

### Caching and reloads

A tooltip is re-gathered every frame, so the scan is memoised per **item**. The memo is dropped at two moments:

| Event | Why it is needed |
|---|---|
| `RecipesUpdatedEvent` | the client received a new recipe table (join, `/reload`); the old scan is stale at once |
| `OnDatapackSyncEvent` | a data pack reload finished; on an integrated server the client memo must be dropped too |

The config switch needs **no** invalidation - every draw reads `Config.enableSpawnerRuneTooltips()`, so it is
hot-reloadable.

### Optional dependency isolation

Apothic Spawners is optional. Any class that mentions `dev.shadowsoffire.apothic_spawners` throws
`NoClassDefFoundError` as soon as it is linked, so every such reference is confined to
`spawnerrune/SpawnerRuneTooltips.java`, while `spawnerrune/SpawnerRuneIntegration.java` (which holds none of that
mod's types) asks `ModList` first:

```java
if (FMLEnvironment.dist.isClient() && SpawnerRuneIntegration.isAvailable()) {
    ClientIntegration.registerSpawnerRuneTooltips();
}
```

The client-only `RecipesUpdatedEvent` can therefore only be registered in `ClientIntegration` - registering it
from common code would make a dedicated server resolve a client event class.

Without Apothic Spawners the option does not appear under `[spawner]`, the feature does not exist, and nothing
logs an error.

`build/verify_spawner_rune_tooltips.js` guards these invariants statically: the API still exists, the four
upgrade runes still set all five stats, no Apothic Spawners type appears outside `spawnerrune/`, and the cache
invalidation really is wired to events.

---

## 15. Gem compendium (JEI/EMI)

Apotheosis' Patchouli entry only says gems "may be found in chest loot and rarely from mobs" - **which gem
drops in which dimension, from which world tier it starts dropping, and what each purity's bonus actually
is** live only in data files, with no way to look any of it up in game. This section adds a gem compendium to
JEI and to EMI that lays those three facts out.

### Page contents

**One page per gem** (not one per purity - that would pile dozens of near-identical entries into the category
list):

- **Drops from**: which dimensions the gem can drop in (core gems drop everywhere, the overworld set only in
  the overworld, the end set only in the end...; modded dimensions such as `twilightforest:twilight_forest`
  are shown by id), and which world tiers (tiers with weight 0 are not shown - that tier never rolls the gem);
- **Extra gates**: gems restricted by biome or game stages say so explicitly; a page never silently omits a
  gate the player cannot pass;
- **Bonus table**: one row per bonus, and within the row only the *numbers* at each purity in the game's own order
  (cracked to perfect, only purities at or above the gem's `min_purity`), joined by "/" with the shared wording
  printed once - e.g. "Melee Weapons: +1 / +2 / +3.5 / +5 / +7 / +10 Attack Damage". The compression cuts at digit
  boundaries so "10%" is never split into "1 / 0%". A purity a bonus does not cover prints "-", so the columns
  never shift; a bonus that does not scale with purity prints one value with no slashes. The wording and numbers
  **are exactly what Apotheosis' own tooltip shows** - the page calls `GemBonus#getSocketBonusTooltip` instead of
  re-implementing the formats.

### Where the data comes from

**Nothing is hard-coded; the pages read the loaded gem registry.** They are built when the viewer rebuilds
its index (world join, `/reload`, F3+T) from `GemRegistry`, so: a pack that retunes weights or constraints,
another mod that ships its own gems, or this mod's own `gem_weight_multipliers` zeroing a gem out - the
compendium always shows **the rules that are actually in effect right now**.

### With both JEI and EMI installed: EMI only

EMI ships the JEMI bridge, which imports JEI plugin pages **verbatim** into its own index. Registering both
halves would list every gem page twice. So the arbitration rule is:

| Installed | Result |
| --- | --- |
| JEI only | JEI pages |
| EMI only | EMI pages |
| **both** | **EMI pages only; the JEI plugin stays completely silent** |

The decision lives in `GemCompendiumGate`: a class-resource probe first (never `Class.forName`, the same
approach every other integration in this mod uses), with `ModList` as a second opinion. The JEI plugin class
is still instantiated by JEI - that is how annotation discovery works - but every registration method asks
`useJei()` first and returns without registering anything when both viewers are present.

### Reaching a page

- JEI: the gem item itself is the page's input and (invisible) output slot, so U/R on any gem lands on its
  pages; the layout reuses JEI's own information page (170x125, slot row on top, scrolling text box below);
- EMI: the same output link (a page's output slot is its gem), long pages paginate automatically, and the
  prev/next buttons are the ones EMI's own information pages use.

`gems.enable_gem_compendium` (default on) switches the whole feature off; the key only appears in the config
file on a client that has JEI or EMI installed - a dedicated server, or a client with neither viewer, never
registers it. Changes take effect after F3+T or rejoining a world.

`build/verify_gem_compendium.js` guards these invariants statically: the EMI-wins arbitration covers every
registration entry point, the probe targets really exist in the JEI/EMI jars, the discovery annotations are on
the compiled classes, every translation key the pages use resolves in both language files, and the
dimension/tier/min-purity rules are checked against all 23 gems shipped in the Apotheosis jar.

---

## 16. Adventure: two protections for player-named mobs

The two switches under `[adventure]` solve one class of problem: **a mob the player personally named
with a name tag should not be silently deleted or replaced by a global vanilla rule**. Both share the
same condition - the entity tag `apotheosis_expansion.named`, applied by `NameTagItemMixin` at the
moment a player successfully uses a name tag.

### Why a tag and not `hasCustomName`

`hasCustomName` means far more than "a player named this": Apotheosis stamps a generated name on every
invader and elite, spawn eggs can carry a name component, and slime split children inherit the parent's
name. A name-based rule would protect mobs the player never touched. The scoreboard tag, by contrast, is
vanilla, persists in the save, shows up in `/data get entity`, can be added or removed by `/tag`, and in
this mod the name tag is its only writer.

### 15.1 Named mobs survive Peaceful (`enable_named_peaceful_protection`)

Vanilla `Mob#checkDespawn` tests Peaceful *before* it ever looks at the persistence flag:

```java
if (this.level().getDifficulty() == Difficulty.PEACEFUL && this.shouldDespawnInPeaceful()) {
    this.discard();              // <- this branch ignores isPersistenceRequired
} else if (!this.isPersistenceRequired() && ...) {
    ...distance culling...       // <- what setPersistenceRequired from a name tag feeds
}
```

So a name tag does nothing against a switch to Peaceful. The fix uses NeoForge's own
`MobDespawnEvent`: `checkDespawn` starts with `EventHooks.checkMobDespawn(this)`, whose contract
explicitly includes "may be used to keep mobs from despawning in peaceful mode"; returning `DENY`
skips the deletion. The handler runs at `LOWEST` priority because this is a Result-style event (every
handler writes the same field and the last writer wins); this mod only ever raises `DENY`, never
`ALLOW`, so being last takes nothing away from anyone.

### 15.2 Named piglins never zombify (`enable_named_piglin_no_zombify`)

Piglin conversion knows nothing about player intent. `AbstractPiglin#isConverting` is just three tests:

```java
return !this.level().dimensionType().piglinSafe()   // neither the Overworld nor the End is safe
    && !this.isImmuneToZombification()              // only the NBT field IsImmuneToZombification ...
    && !this.isNoAi();                              // ... and a nether portal grant immunity
```

`customServerAiStep` counts `timeInOverworld` up while that gate holds and converts past 300 ticks
(15 seconds). Lead a pet piglin through a portal into the Overworld and it becomes a zombified piglin -
gear, tags and AI all replaced - fifteen seconds later.

`NamedPiglinConversionMixin` now flips *vanilla's own immunity flag* (`setImmuneToZombification(true)`)
at the head of `customServerAiStep`. That is the 1.3.1 change, and it is the only place this feature can
correctly act.

**The 1.3.0 defect: a named piglin kept shivering.** That build injected at the head of `isConverting` and
forced `false` for a tagged mob. The conversion stopped, but the mob kept shaking. The real cause is that
**entity tags are not synched**:

- `Entity#addTag` only adds a string to the local `tags` set and never touches `SynchedEntityData`, so
  `apotheosis_expansion.named` exists **only on the server**; the client's copy of the entity never has it;
- the mixin applies on both sides, but on the client `getTags().contains(PROTECTED_TAG)` is always false, so
  the client's `isConverting()` computes **true** by the unmodified vanilla rule (the Overworld really is not
  `piglinSafe`);
- and `PiglinRenderer#isShaking` reads exactly that value:

```java
PiglinRenderer#isShaking      // client:  super.isShaking(mob) || (mob instanceof AbstractPiglin p && p.isConverting())
PiglinAi#getSoundForActivity  // server:  prefers PIGLIN_RETREAT while isConverting()
```

So the server said "not converting" while the client said "converting": the former was a forged return value,
the latter was the renderer's truth, and the shiver therefore had no reason to ever end.

**The fix: change the state, not the method - and change a state that is synched.**
`DATA_IMMUNE_TO_ZOMBIFICATION` is a `SynchedEntityData` entry (`EntityDataSerializers.BOOLEAN`) that travels
in `ClientboundSetEntityDataPacket`; it is the flag a nether portal already uses. Setting it for a tagged
piglin makes the **unmodified** `isConverting` return false on both sides:

- the server takes vanilla's `else` branch and zeroes `timeInOverworld` every tick, so the 300-tick threshold
  is never reached;
- the client receives the same flag, so `isConverting()` is false there too and `PiglinRenderer#isShaking`
  stops asking for the conversion shake at once - **"must not shiver" is guaranteed by this step, with no
  separate client mixin**;
- `PiglinAi` no longer picks the pre-conversion retreat, so the piglin keeps its normal behaviour.

**Reversible.** A piglin may already be immune (NBT field or portal), and this mod must not revoke an
immunity it never granted. The handler only adds an `apotheosis_expansion.named_immune` marker when *it* is
the one turning immunity on; if the mob is already immune, nothing is recorded. Removing the name tag or
switching the toggle off undoes only this mod's own change and resets the clock to a clean 15 seconds. The
marker obeys `/tag`'s `StringArgumentType.word()` character set (`[0-9A-Za-z_.+-]`, no colon), so scripts can
clear it by hand.

Scope is the piglin family only, as requested: `AbstractPiglin` covers piglin and piglin brute.
Hoglin declares its own `isConverting` instead of inheriting this one, so the mixin structurally
cannot reach it. `remap = false` for the usual project-wide reason: the build ships no refmap, so
anchors must be written in production names.

### Hot reload

Both features read the config live (per event / per tick): saving the TOML is enough, no `/reload`,
and the change applies to mobs already in the world immediately.

`build/verify_named_piglin_mixin.js` guards every assumption of the second feature statically: the
production name `isConverting()Z`, that `customServerAiStep` really gates on it at threshold 300, that the
immunity flag goes through `SynchedEntityData` (i.e. actually reaches the client), that
`PiglinRenderer#isShaking` does read `isConverting` (the origin of the 1.3.0 shiver), that Hoglin is not on
the inheritance path, the injector shape (plain `CallbackInfo`, not cancellable, no `setReturnValue`), and
the config-key / mixin-registration / lang-key wiring.

---

## 17. The max hunger attribute (`max_food`)

Armour can roll a "max hunger +N" affix. This is the only new **attribute** the mod adds, and the only feature that
has to edit vanilla `FoodData` - the reason is the next section.

### 17.1 Why vanilla cannot do this

1.21.1 has no hunger-related attribute: none in `Attributes`, and NeoForge's `NeoForgeMod` adds only `swim_speed`,
`nametag_distance` and `creative_flight`. The whole hunger model is two plain fields on `FoodData`:

```java
private int foodLevel = 20;
private float saturationLevel;
```

The ceiling of 20 is a **literal in the logic**, not a lookup:

| Site | Hard-coded |
|---|---|
| `FoodData.add()` | `Mth.clamp(sum, 0, 20)` |
| `FoodData.add()` | saturation `clamp(…, 0.0F, (float) foodLevel)` |
| `FoodData.needsFood()` | `foodLevel < 20` |
| `FoodData.tick()` | saturated regen `foodLevel >= 20`, normal regen `>= 18` |
| `Player.aiStep()` | Peaceful refill `saturation < 20.0F` |

`FoodConstants.MAX_FOOD` / `MAX_SATURATION` are **dead constants** in 21.1 - a full-text scan finds only the
declarations, never a read (only `saturationByModifier` is used). So the constants cannot be changed either, and
there is no datapack path (attributes are a built-in registry). Registering the attribute without patching produces
"tooltip says +4, one carrot later you are back at 20", which is worse than nothing.

### 17.2 What was added

1. **`apotheosis_expansion:max_food`** (`ModAttributes`): default 20, range 1-1024, `setSyncable(true)`. Syncing is
   required because `FoodData.add()` also runs on the client, and a client still clamping to 20 would fight the
   server's value.

2. **`EntityAttributeModificationEvent` adds it to `EntityType.PLAYER`**. This is **load-bearing, not decoration**:
   `AttributeSupplier.createInstance` returns `null` for an unknown attribute, and
   `LivingEntity.collectEquipmentChanges` reads

   ```java
   if (attributeinstance != null) { attributeinstance.addTransientModifier(...); }
   ```

   - a missing instance means the modifier is **silently dropped**: the affix renders, the tooltip is right, and
   nothing happens. Reading the value directly would instead throw `IllegalArgumentException` from
   `AttributeSupplier.getAttributeInstance`, so every read goes through `ModAttributes.maxFood(player)`, which never
   throws and falls back to 20.

3. **`FoodDataMixin`** replaces the four literals with `@ModifyConstant` (the `20` in `add`, the `20` in `needsFood`,
   and the `20` and `18` in `tick`). The `18` is converted as "two below full" to preserve the vanilla relationship;
   left as an absolute 18, a player with a 30 ceiling would use the fast, saturation-free regeneration branch from 20
   upward. Each of those four methods contains its target literal exactly once, so no `ordinal` is needed - and
   adding one would be unsafe.

4. **`PlayerFoodMixin`** pushes the owner into `FoodData` at `RETURN` of `Player.<init>`. `FoodData` has no Player
   field of its own (none of its five fields is Player-typed), and `tick(Player)` only runs on the logical server, so
   the client's copy - the one driving the hunger bar - would never get an owner. The constructor hook covers that
   window.

5. **A re-clamp at the head of `tick`**. This is not a duplicate of the clamps in `add`, which only run while eating.
   Removing a `+max_food` item leaves the player at "30 of a now-20 bar": `needsFood()` says they are not hungry, so
   `canEat` refuses every item and there is no way to eat back down. It also covers a save written while the affix was
   equipped.

6. **The affix JSON `gourmand.json`**: type `apotheosis:attribute`, the four armour categories, and a
   `min/max/step` block for common through mythic. `AttributeAffix`'s `attribute` field is a plain
   `Holder<Attribute>` and does not care which attribute it is, so once the attribute exists this is pure data - no
   Java needed.

### 17.3 Why there is no "max saturation" attribute

Vanilla bounds saturation by `Mth.clamp(…, 0.0F, (float) foodLevel)` - **the current food level itself, not 20**. So
raising `max_food` already raises the saturation bound to the new ceiling. A saturation attribute above 20 would do
nothing at all, and one below 20 would only ever be a nerf. In 21.1 the attribute has no implementable meaning.

### 17.4 HUD: two implementations, one denominator

`Gui.renderFood()` is `for (int j = 0; j < 10; j++)` - a fixed ten drumsticks, with nowhere to draw anything above
20. The value itself does reach the client through `ClientboundSetHealthPacket` (`food` is a VarInt, `saturation` a
float, neither truncates); only the rendering is missing.

**With Classic Bar installed**: it already cancels `VanillaGuiLayers.FOOD_LEVEL` and draws its own bars, so this
mod's HUD layer never runs. Its `Hunger` overlay had `maxHunger` / `maxSat` as the literal 20; they now read the same
attribute, making `getBarWidth` `WIDTH * hunger / maxFood` - exactly how its own `Health` overlay divides by
`getMaxHealth()`. **One slot, no second bar**: Classic Bar's design is one slot per stat, full at that stat's
maximum, so the ceiling is a denominator and not an extra slot. The attribute is looked up by id from
`BuiltInRegistries.ATTRIBUTE` (`compat/HungerCapacity`): no `compileOnly`, no reflection, and a clean fall back to 20
when the companion mod is absent.

**Without Classic Bar**: `FoodHudLayer` wraps `FOOD_LEVEL` with `wrapLayer` and stacks rows (ten icons per row, ten
pixels per row), advancing `rightHeight` per row so the air bar and the item name keep stacking above it. **At the
default ceiling of 20 it delegates straight to the vanilla layer**, so a player who never rolls the affix sees
byte-for-byte vanilla rendering - which is the only reason `wrapLayer` was chosen over `replaceLayer`.

Both implementations share one rule: at `ModAttributes.maxFood(player) <= 20`, draw the vanilla result. The layout
differs because the presentation does (icon rows versus a single bar); the meaning does not.

### 17.5 Still unhandled

`LocalPlayer.hasEnoughFoodToStartSprinting()` tests an absolute `> 6.0F`, which misbehaves if the ceiling is ever set
below 10. Since the ceiling only ever rises in normal play, this is visible only under extreme configuration. HUD mods
that compute percentages against 20 (AppleSkin and friends) will also be off - that is their compatibility surface,
not this mod's.

### Verification

`build/verify_max_food.js` statically guards the whole chain: each of the four literals appears **exactly once** in
its method (otherwise `@ModifyConstant` needs an ordinal and quietly mis-targets on the next MC update), the
saturation clamp is genuinely not a literal `20.0f` (otherwise the "no saturation patch needed" reasoning is void),
the `tick(Player)` descriptor, `Player` having exactly one constructor with the `FoodData` initialiser inside it,
`FoodData` genuinely having no Player field, the attribute being syncable and wired to PLAYER, both mixins being
listed, the main class calling `register`, and the affix JSON's rarity keys all existing in the Apotheosis jar with
integral `StepFunction` ranges.

---

## 18. Rarity item tags (`apoth:rarity`)

An item carrying Apotheosis affixes **dynamically** belongs to an item tag named after its rarity, usable from data
packs, recipes, loot and commands:

```
#apoth:rarity/common
#apoth:rarity/uncommon
#apoth:rarity/rare
#apoth:rarity/epic
#apoth:rarity/mythic
```

### 18.1 Why a data file cannot do this

An item tag is a property of the **registered** `Item`: the pack loader resolves it once into a `HolderSet<Item>`, and
`ItemStack#is(TagKey)` ends up at `Item#builtInRegistryHolder().is(tag)`. Rarity is a **component on the `ItemStack`**
(`apotheosis:rarity`). The same diamond sword is the **same `Item`** whether it is plain or mythic, so no `values`
list can express "this one is epic, that one is not".

The files can therefore only make the *names* resolvable; membership has to be decided at runtime.

### 18.2 Why the tag files still exist (and are empty)

Even with every match at runtime, the names must be findable in the registry, or two vanilla parsers reject the whole
file:

| Parser | Consequence of an unknown tag |
|---|---|
| `Ingredient.CODEC_NONEMPTY` | the **recipe fails to load** |
| `ComponentPredicateParser` (`/clear @s <predicate>`, ...) | throws `ERROR_UNKNOWN_TAG`; the command is unusable |

That is why `getTagOrEmpty` means "unknown = error, empty = a legitimate empty set". This mod therefore ships a
`{"values": []}` file per vanilla rarity under `data/apoth/tags/item/rarity/`.

A tag is made of two parts: the namespace `apoth` and the path prefix `rarity/`. Keeping them separate puts the whole
family under one path segment, so a family check costs one namespace comparison plus one `startsWith("rarity/")`.
`apoth` is a **data pack namespace**, not a mod id (any namespace may carry tags), which is what keeps the spelling
`#apoth:rarity/epic` far shorter than a mod-prefixed one.

### 18.3 Which call sites are intercepted

Five paths answer "is this stack in that tag" and **none of them share an implementation**, so all are intercepted:

| Call site | Used by | Why vanilla falls short |
|---|---|---|
| `ItemStack#is(TagKey)` | the direct query | goes through `Holder.Reference#is`, the statically bound set |
| `ItemStack#is(HolderSet)` | `ItemPredicate#test`, command predicates, advancements | goes through `HolderSet#contains`, also static |
| `ItemStack#getTags()` | recipe-book search index (`SessionSearchTrees`), mods enumerating tags | returns the `Item`'s tag stream |
| `Ingredient#test` | **recipes, salvaging**, smithing | iterates `getItems()` and compares by *item* - it never looks at the tag id |
| `Ingredient#hasNoItems` | `ShapedRecipe#isIncomplete` | an empty tag expands to the `Empty Tag:` barrier marker, so the recipe is judged incomplete and **hidden from the recipe book** |

`Ingredient#test` matters most: even if `is(TagKey)` answered correctly, a recipe would not match, because the tag was
expanded into an item list at parse time. `hasNoItems` is the easiest to miss in the other direction - everything
works, but the recipe is **invisible** in the recipe book and to JEI/EMI.

### 18.4 "Carries affixes" is part of the test

A stack qualifies only when its rarity is bound **and** it has at least one affix. That mirrors Apotheosis' own
`apotheosis:affix` ingredient, and stops a socket-only item (the loot pipeline gives it a rarity component too) from
claiming an affix tag.

### 18.5 Why `Holder.Reference#tags()` is left alone

That set is bound once in `bindTags` and the game assumes it never changes afterwards; writing to it is a data race on
the registry. Answering from the component also means the tag moves **immediately** when reforging, supremacy or malice
changes the rarity - something a static binding could never do.

### 18.6 Usage

A recipe (written like any other tag):

```json
{
    "type": "minecraft:crafting_shapeless",
    "ingredients": [
        { "tag": "apoth:rarity:epic" },
        { "item": "minecraft:nether_star" }
    ],
    "result": { "id": "minecraft:diamond", "count": 1 }
}
```

A command:

```
/clear @s #apoth:rarity:epic
```

**Semantic boundary**: a rarity tag means "**any item of this rarity that carries affixes**", not "this specific item
at this rarity". Combine it with another condition when the item type matters, e.g.:

```json
{
    "type": "neoforge:components",
    "items": "#c:tools/swords",
    "components": { "apotheosis:rarity": "apotheosis:epic" }
}
```

### 18.7 Rarities added by a data pack

A pack adding its own `my_pack:fabled` rarity should also ship
`data/apoth/tags/item/rarity/fabled.json` (contents `{"values": []}`). The runtime match never consults the registry,
so the file is not needed for matching - it exists so that parsers resolving tags **by id** (commands, third-party
mods) accept the name.

### 18.8 How CoFH Core displays the tag

With CoFH Core installed, holding `Ctrl` shows its own tag block: a grey "Item Tags" header followed by one indented
dark-grey line per tag. It reads `Item#builtInRegistryHolder().tags()`, so `#apoth:rarity/*` can never appear there
natively.

This mod supplies the line and puts it **inside that block** instead of leaving it as a stray line below:

| Stage | What happens | Why it has to be there |
|---|---|---|
| `ItemTooltipEvent` (LOW) | appends `#apoth:rarity/<rarity>` | this is where the tooltip's **text** is decided |
| `RenderTooltipEvent.GatherComponents` (LOW) | **moves** that line to the end of the block | CoFH finished building the block in the previous stage, and it has no insertion point |

The details that matter:

- the block is found by **translation key** `info.cofh.item_tags`, never by the rendered words
  (「物品标签」/「Item Tags」 change with the language)
- an entry is recognised by its two-space indent plus the dark grey colour, exactly the shape CoFH emits
- **CoFH's entries carry no `#`**: it renders `"  " + TagKey.location()`, i.e. `"  c:tools"`, while the `#c:tools`
  lines in vanilla's advanced tooltip come from a different code path. The inserted line copies whatever spelling the
  block actually uses, so it never becomes the one line with an extra `#`
- the line is **moved**, not added: it is already in the list, so inserting another would show the tag twice
- if the block already lists that rarity (another listener, or a future CoFH doing it natively), only this mod's copy
  is removed - never two lines side by side
- no CoFH, CoFH's `Show Item Tags` off, Ctrl not held, or a plain item: all four are silent no-ops
- switching `enable_rarity_tags` off removes the line, hot

### 18.9 Verification

`build/verify_rarity_tags.js` statically guards the whole chain: both target classes resolve, all five `@Inject`
members exist with their descriptors, each target's return count (`@At("RETURN")` hits **every** return), `is(TagKey)`
genuinely going through `builtInRegistryHolder` and **never reading components** (which is why vanilla cannot work),
`Ingredient#test` genuinely comparing by item identity, `hasNoItems` genuinely being what `isIncomplete` consults,
`TagValue` genuinely producing the `Empty Tag:` barrier marker, all five tag files being valid JSON with an empty
`values` array, both mixins listed in the config, and the toggle agreeing with its accessor.

The CoFH half is guarded by two scripts:

- `build/verify_cofh_rarity_tag.js` - checks every assumption in the table above against the **real CoFH jar**: the
  handler is a `public static` `ItemTooltipEvent` listener, the header is `info.cofh.item_tags` **and translated** in
  both `en_us` and `zh_cn` (without a translation CoFH degrades to a `literal`, and the block would stop being
  recognisable), entries are `"  " + TagKey.toString()` in dark grey, they go through `List.add(Object)` only (so there
  is no index to insert at), and `GatherComponents` exposes the mutable
  `List<Either<FormattedText, TooltipComponent>>`. Without CoFH installed the CoFH part is SKIPped - the runtime
  behaviour is a no-op there - while our own sources are still checked.
- `build/test_cofh_rarity_tag.js` - compiles the **real `CoFHItemTagBlock.java`** against a set of minimal stand-ins and
  runs a behaviour table: move rather than copy, drop our copy when the block already lists the rarity, a block at
  index 0 with the line above it (the index shift after removal), the line landing after the **last** entry rather than
  in the middle, and silent no-ops for a missing block, a missing rarity, and an empty list.
