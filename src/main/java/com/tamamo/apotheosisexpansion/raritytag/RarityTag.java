package com.tamamo.apotheosisexpansion.raritytag;

import java.util.List;

import org.slf4j.Logger;

import com.mojang.logging.LogUtils;
import com.tamamo.apotheosisexpansion.Config;

import dev.shadowsoffire.apotheosis.affix.AffixHelper;
import dev.shadowsoffire.apotheosis.loot.LootRarity;
import dev.shadowsoffire.placebo.reload.DynamicHolder;
import net.minecraft.core.HolderSet;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.tags.TagKey;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;

/**
 * The {@code #apoth:rarity/<rarity>} item tag family.
 *
 * <h2>What the tags are</h2>
 * One {@link TagKey} per Apotheosis loot rarity: {@code #apoth:rarity/common}, {@code #apoth:rarity/uncommon},
 * {@code #apoth:rarity/rare}, {@code #apoth:rarity/epic}, {@code #apoth:rarity/mythic}. The namespace is {@code apoth}
 * - a plain data pack namespace ({@code data/apoth/tags/item/rarity/*.json}), not a mod id - and {@code rarity/} is
 * the path prefix inside it. That split is what allows the short spelling {@code #apoth:rarity/epic} while keeping
 * every tag of the family under one path segment, so {@link #rarityPathOf} can reject any other tag after a single
 * namespace comparison plus one {@code startsWith}.
 *
 * <h2>Why the tag files exist but list nothing</h2>
 * An item tag is a property of the <em>registered</em> {@link Item}: the pack loader resolves it once into a
 * {@code HolderSet<Item>}. The rarity is a data component on the {@link ItemStack}. A diamond sword carrying a mythic
 * affix is literally the same {@code Item} as a plain one, so no data file can express "this stack, not that one".
 *
 * <p>The shipped files have an empty {@code values} array on purpose. They make the names <em>resolvable</em>, which
 * matters even though every match happens at runtime:
 * <ul>
 * <li>the {@code /clear @s <predicate>} argument parser throws {@code ERROR_UNKNOWN_TAG} for an unregistered id;</li>
 * <li>{@code BuiltInRegistries.ITEM.getTagOrEmpty} and third-party parsers (KubeJS, recipe viewers) behave the same
 * way - an unknown tag is an error, an empty one is a legitimate empty set.</li>
 * </ul>
 *
 * <h2>Where the runtime answer is plugged in</h2>
 * Every path that can answer "is this stack in this tag" is intercepted, because none of them share an implementation:
 * <ul>
 * <li>{@code ItemStack#is(TagKey)} - the direct query. Vanilla delegates to {@code Holder.Reference#is}, which only
 * knows the statically bound set.</li>
 * <li>{@code ItemStack#is(HolderSet)} - what {@code ItemPredicate#test} and the command predicate parser call.</li>
 * <li>{@code ItemStack#getTags()} - what mods use to enumerate an item's tags.</li>
 * <li>{@code Ingredient#test} - compares {@code getItems()} stacks by <em>item identity</em>, so a tag ingredient
 * never consults the tag at all. Recipes and the salvaging table match through here.</li>
 * <li>{@code Ingredient#hasNoItems} - {@code ShapedRecipe#isIncomplete} uses it, and an empty tag would otherwise
 * mark every recipe that references one as incomplete (hidden from the recipe book).</li>
 * </ul>
 *
 * <p>There is one path that cannot be intercepted at all: a mod that lists tags by reading
 * {@code Item#builtInRegistryHolder().tags()} directly (CoFH Core's "hold Ctrl for tags" block does exactly this).
 * That is a property of the registered item, not of the stack, so {@link RarityTagTooltip} renders the line itself.
 *
 * <h2>What is deliberately NOT done</h2>
 * Nothing is written into {@code Holder.Reference#tags()}: that set is bound once at registry freeze and the game
 * assumes it never changes. Consulting the component instead also keeps the answer correct when the rarity changes on
 * an already-built stack (reforging, supremacy, malice) - a bound tag could never do that.
 */
public final class RarityTag {

    private static final Logger LOGGER = LogUtils.getLogger();

    /**
     * Namespace of the shipped tag files: the {@code apoth} in {@code #apoth:rarity/epic}.
     * <p>
     * Deliberately its own namespace rather than this mod's id, so that a pack wanting the shorter spelling does not
     * have to know which mod provides the content.
     */
    public static final String NAMESPACE = "apoth";

    /**
     * Path prefix inside {@link #NAMESPACE}: the {@code rarity/} in {@code #apoth:rarity/epic}.
     * <p>
     * Kept as a separate constant because both halves are needed in different places - the registry lookup needs the
     * full path, while the family check compares the prefix to reject every other tag cheaply.
     */
    public static final String PATH_PREFIX = "rarity/";

    /**
     * Rarities Apotheosis 8.9.0 ships, each with a tag file under
     * {@code data/apoth/tags/item/rarity/}.
     * <p>
     * A data pack that adds its own rarity should ship an equally-named empty tag file, or anything resolving
     * {@code #apoth:rarity/<name>} by id (commands, third-party parsers) will reject it. {@link #matches} would still
     * work, since it never asks the registry.
     */
    public static final List<String> BUILTIN_RARITIES =
        List.of("common", "uncommon", "rare", "epic", "mythic");

    /**
     * Cached config value.
     * <p>
     * The mixins below run on paths that execute <em>before</em> the config is loaded - item registration queries
     * tags, and {@code ModConfigSpec.ConfigValue#get()} throws {@code IllegalStateException} until the file has been
     * read. {@code null} therefore means "not known yet, treat as off"; {@link #invalidate()} lets the config listener
     * drop the cache on every load and reload.
     */
    private static volatile Boolean enabledCache;

    /** Set once when a lookup fails so the log gets one diagnostic instead of one per tag query. */
    private static final java.util.concurrent.atomic.AtomicBoolean warned =
        new java.util.concurrent.atomic.AtomicBoolean();

    private RarityTag() {}

    /** Re-reads the toggle on the next query. Called from the config load/reload listener. */
    public static void invalidate() {
        enabledCache = null;
        warned.set(false);
    }

    /** Whether the family is on; safe to call from anywhere, including before the config exists. */
    public static boolean enabled() {
        Boolean cached = enabledCache;
        if (cached != null) {
            return cached;
        }
        try {
            boolean value = Config.enableRarityTags();
            enabledCache = value;
            return value;
        }
        catch (IllegalStateException e) {
            // Config not loaded yet: answer "off" without caching, so the first post-load query reads the real value.
            return false;
        }
    }

    /** The tag for a rarity id, e.g. {@code apotheosis:epic} becomes {@code #apoth:rarity/epic}. */
    public static TagKey<Item> key(ResourceLocation rarityId) {
        return TagKey.create(Registries.ITEM,
            ResourceLocation.fromNamespaceAndPath(NAMESPACE, PATH_PREFIX + rarityId.getPath()));
    }

    /**
     * Extracts the rarity path from a tag, or {@code null} when the tag is not part of this family.
     * <p>
     * Returns the <em>bare rarity name</em> ({@code "epic"}), with the {@code rarity/} prefix stripped, so callers can
     * compare it against {@code LootRarity#getId().getPath()} directly.
     * <p>
     * This is the cheap gate in front of every mixin: the overwhelming majority of tag queries in a running game are
     * for vanilla tags and leave after one namespace comparison.
     */
    public static String rarityPathOf(TagKey<Item> tag) {
        if (tag == null) {
            return null;
        }
        ResourceLocation id = tag.location();
        if (!NAMESPACE.equals(id.getNamespace())) {
            return null;
        }
        String path = id.getPath();
        return path.startsWith(PATH_PREFIX) ? path.substring(PATH_PREFIX.length()) : null;
    }

    /** Whether the tag belongs to this family, regardless of any stack. */
    public static boolean isRarityTag(TagKey<Item> tag) {
        return rarityPathOf(tag) != null;
    }

    /**
     * The rarity path this stack carries, or {@code null} when it carries none.
     * <p>
     * Path-only variant used by {@link RarityTagTooltip}: it needs the name, not a {@link TagKey}, and building one
     * just to read its location back would be wasted work on a render path.
     */
    public static String rarityPathOfStack(ItemStack stack) {
        if (stack == null || stack.isEmpty() || !enabled()) {
            return null;
        }
        try {
            DynamicHolder<LootRarity> rarity = AffixHelper.getRarity(stack);
            if (rarity == null || !rarity.isBound() || !AffixHelper.hasAffixes(stack)) {
                return null;
            }
            ResourceLocation id = rarity.getId();
            return id == null ? null : id.getPath();
        }
        catch (RuntimeException | LinkageError e) {
            warnOnce(e);
            return null;
        }
    }

    /** The rarity path a {@link HolderSet} stands for, or {@code null} when it is not one of our named tag sets. */
    public static String rarityPathOf(HolderSet<Item> set) {
        if (set == null) {
            return null;
        }
        return set.unwrapKey().map(RarityTag::rarityPathOf).orElse(null);
    }

    /**
     * The tag this stack carries because of its rarity, or {@code null} when it carries none.
     * <p>
     * Requires <em>both</em> a bound rarity and at least one affix. That mirrors Apotheosis' own
     * {@code apotheosis:affix} ingredient, and keeps a socket-only item - which does receive a rarity component from
     * the loot pipeline - from claiming an affix tag it has no affixes for.
     */
    public static TagKey<Item> tagOf(ItemStack stack) {
        if (stack == null || stack.isEmpty() || !enabled()) {
            return null;
        }
        try {
            DynamicHolder<LootRarity> rarity = AffixHelper.getRarity(stack);
            if (rarity == null || !rarity.isBound()) {
                return null;
            }
            if (!AffixHelper.hasAffixes(stack)) {
                return null;
            }
            ResourceLocation id = rarity.getId();
            return id == null ? null : key(id);
        }
        catch (RuntimeException | LinkageError e) {
            // Reached during very early loading, when Apotheosis' components, its dynamic registries or the tag
            // registry itself may still be unbuilt. A tag query must never be the thing that crashes the game, so a
            // failure here means "not in the family" and nothing more. Logged once, not per call.
            warnOnce(e);
            return null;
        }
    }

    /** Keeps a persistent failure from flooding the log at tag-query rate. */
    private static void warnOnce(Throwable t) {
        if (warned.compareAndSet(false, true)) {
            LOGGER.warn("[ApotheosisExpansion] Rarity item tag lookup unavailable; rarity tags will not match", t);
        }
    }

    /**
     * Whether the stack belongs to the given rarity tag.
     * <p>
     * Called from mixins on hot paths ({@code ItemStack#is}, {@code Ingredient#test}), so it stays allocation-free
     * after the gate: the affix map is cached on the stack ({@code AffixHelper} goes through {@code CachedObject}),
     * and {@code DynamicHolder#getId} is a field read.
     */
    public static boolean matches(ItemStack stack, TagKey<Item> tag) {
        return matches(stack, rarityPathOf(tag));
    }

    /**
     * Path form of {@link #matches(ItemStack, TagKey)}, shared with the {@link HolderSet} overload.
     * <p>
     * Compares the <em>rarity's path</em> rather than building a {@link TagKey} for the stack and comparing those: the
     * answer only depends on the path, and this way one {@code ResourceLocation} lookup is saved per query.
     */
    public static boolean matches(ItemStack stack, String rarityPath) {
        if (rarityPath == null || stack == null || stack.isEmpty() || !enabled()) {
            return false;
        }
        String own = rarityPathOfStack(stack);
        return rarityPath.equals(own);
    }

    /**
     * Whether an {@code Ingredient}'s parsed values reference this tag family.
     * <p>
     * Used by the ingredient mixin's {@code hasNoItems} patch: a recipe whose ingredient is one of these tags must not
     * be reported as incomplete just because the tag expands to the "Empty Tag" marker stack.
     */
    public static boolean isRarityIngredient(net.minecraft.world.item.crafting.Ingredient.Value[] values) {
        if (values == null || !enabled()) {
            return false;
        }
        for (net.minecraft.world.item.crafting.Ingredient.Value value : values) {
            if (value instanceof net.minecraft.world.item.crafting.Ingredient.TagValue tagValue
                && isRarityTag(tagValue.tag())) {
                return true;
            }
        }
        return false;
    }

    /** Logs the family once per data reload, so a pack that adds rarities shows up rather than silently not matching. */
    public static void logActive() {
        if (enabled()) {
            LOGGER.debug("[ApotheosisExpansion] Rarity item tags active: {}",
                BUILTIN_RARITIES.stream().map(r -> "#" + NAMESPACE + ":" + PATH_PREFIX + r).toList());
        }
    }
}
