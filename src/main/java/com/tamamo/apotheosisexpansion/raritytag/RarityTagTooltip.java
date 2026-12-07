package com.tamamo.apotheosisexpansion.raritytag;

import java.util.List;

import net.minecraft.ChatFormatting;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;

/**
 * Adds the rarity tag to the item tooltip, for viewers that build their tag list from the <em>item</em>.
 *
 * <h2>Why this exists</h2>
 * The mod's rarity tags are answered at runtime from the {@link ItemStack}'s rarity component, which is why every
 * {@code ItemStack}-based query is intercepted. Tag-listing tooltips are the exception: CoFH Core's
 * {@code "hold Ctrl for tags"} block (and any mod written the same way) reads
 * {@code Item#builtInRegistryHolder().tags()} - a property of the registered {@link Item} that no mixin on
 * {@code ItemStack} can influence. On a real client that produced a tooltip listing
 * {@code #c:tools}, {@code #minecraft:enchantable/durability} and friends but never {@code #apoth:rarity/epic}, which
 * looked exactly like the feature being broken.
 *
 * <h2>Why the line is appended here rather than pushed into that mod's list</h2>
 * Writing into another mod's computed tooltip list means depending on its handler order, its config toggle and the
 * exact position of its block - all of which differ per mod. Appending one clearly-labelled line is independent of who
 * else is installed and cannot corrupt anyone else's formatting.
 *
 * <p>For CoFH Core specifically, where the line <em>should</em> sit inside the block, the appended line is picked up one
 * stage later and moved into place by {@link CoFHItemTagBlock}; this class stays the single place that decides
 * <em>what</em> the line says.
 *
 * <h2>When nothing is added</h2>
 * Only when the stack has no rarity tag (not affixed, socket-only, or the feature is off). The feature toggle is
 * honoured through {@link RarityTag#enabled()}, so switching {@code enable_rarity_tags} off removes both the matching
 * and this line.
 */
public final class RarityTagTooltip {

    /** Translucent grey, matching vanilla's own secondary tooltip lines. */
    private static final ChatFormatting TAG_COLOR = ChatFormatting.DARK_GRAY;

    private RarityTagTooltip() {}

    /**
     * The line this stack should show, or {@code null} when it should show none.
     * <p>
     * Split out from {@link #append} so {@link CoFHItemTagBlock} can recognise the line by exactly the text that was
     * appended - building the string twice from two places is how the two halves drift apart.
     *
     * @param stack the stack being described
     * @return e.g. {@code #apoth:rarity/epic}, or {@code null}
     */
    public static String lineText(ItemStack stack) {
        if (stack == null || stack.isEmpty() || !RarityTag.enabled()) {
            return null;
        }
        String rarityPath = RarityTag.rarityPathOfStack(stack);
        if (rarityPath == null) {
            return null;
        }
        // rarityPathOfStack yields the bare rarity name ("epic"); the tag is namespace + family prefix + that name.
        ResourceLocation id = ResourceLocation.fromNamespaceAndPath(RarityTag.NAMESPACE, RarityTag.PATH_PREFIX + rarityPath);
        return "#" + id;
    }

    /**
     * Appends the rarity tag line, if the stack has one.
     *
     * @param tooltip the tooltip lines being built, modified in place
     * @param stack   the stack being described
     * @param flag    the tooltip context; advanced tooltips are required for tag lines, matching vanilla's behaviour
     */
    public static void append(List<Component> tooltip, ItemStack stack, TooltipFlag flag) {
        if (tooltip == null || !flag.isAdvanced()) {
            return;
        }
        String text = lineText(stack);
        if (text == null) {
            return;
        }
        MutableComponent line = Component.literal(text).withStyle(TAG_COLOR);
        // Guard against duplicates: a viewer that later gains runtime-tag support would otherwise show it twice.
        if (!tooltip.contains(line)) {
            tooltip.add(line);
        }
    }
}
