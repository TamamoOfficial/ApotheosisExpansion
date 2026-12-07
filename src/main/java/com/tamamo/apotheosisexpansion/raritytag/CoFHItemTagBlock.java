package com.tamamo.apotheosisexpansion.raritytag;

import java.util.List;
import java.util.Optional;

import com.mojang.datafixers.util.Either;

import net.minecraft.ChatFormatting;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FormattedText;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.network.chat.TextColor;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.world.inventory.tooltip.TooltipComponent;
import net.minecraft.world.item.ItemStack;

/**
 * Moves the rarity-tag line into CoFH Core's own "Item Tags" block instead of leaving it at the end of the tooltip.
 *
 * <h2>Why the line needs moving at all</h2>
 * {@link RarityTagTooltip} already appends {@code #apoth:rarity/epic} to the tooltip, which makes the tag visible but
 * not part of the list: CoFH prints a grey {@code "Item Tags"} header followed by one indented dark-grey line per tag,
 * so a line appended afterwards reads as a stray extra line below the whole block.
 *
 * <h2>Why it cannot be fixed in the same handler CoFH uses</h2>
 * CoFH builds that block in {@code ItemTooltipEvent} at the default priority, from
 * {@code Item#builtInRegistryHolder().tags()} - a statically bound set no {@code ItemStack} mixin can extend (see
 * {@link RarityTag}). Registering another {@code ItemTooltipEvent} listener only appends <em>after</em> its block, at any
 * priority: the handler has already run and there is no list to join. The list is therefore re-ordered one stage later,
 * in {@code RenderTooltipEvent.GatherComponents}, where NeoForge hands over the finished
 * {@code List<Either<FormattedText, TooltipComponent>>} for the tooltip about to be drawn.
 *
 * <h2>How the block is recognised - by translation key, not by its words</h2>
 * CoFH adds the header as {@code Component.translatable("info.cofh.item_tags")} in {@link ChatFormatting#GRAY}, and each
 * tag as a {@link Component} literal {@code "  " + TagKey.location()} - two spaces and the id, with <em>no</em>
 * {@code '#'} - styled {@link ChatFormatting#DARK_GRAY}. Both are read off {@code cofh_core-1.21.1-11.0.2.0}
 * ({@code CoreClientEvents#handleItemTooltipEvent}: the {@code "  \u0001"} concat recipe, the
 * {@code TagKey.location()} then {@code ResourceLocation.toString()} mapping, and the two {@code ChatFormatting} field
 * reads, with {@code info.cofh.item_tags} in its {@code zh_cn}/{@code en_us} lang files). Matching the key rather than
 * the rendered words keeps this working in every language (「物品标签」/「Item Tags」/…).
 *
 * <p>Every step tolerates absence: no CoFH, its {@code Show Item Tags} toggle off, Ctrl not held, or a stack with no
 * rarity tag all mean "nothing to do", and the line stays exactly where {@link RarityTagTooltip} put it. A future CoFH
 * that renames the key or restyles its entries therefore degrades to today's behaviour instead of corrupting the
 * tooltip.
 */
public final class CoFHItemTagBlock {

    /** Header CoFH prints above its item-tag list. */
    static final String ITEM_TAGS_KEY = "info.cofh.item_tags";

    /**
     * Two spaces, matching CoFH's indentation of its own entries.
     * <p>
     * 中文：缩进是「属于这个块」的视觉信号，少了它就还是一行游离的补充说明。
     */
    private static final String INDENT = "  ";

    /** Colour CoFH gives its tag entries; the second half of the entry test, since an indent alone is too weak. */
    private static final ChatFormatting ENTRY_COLOR = ChatFormatting.DARK_GRAY;

    private CoFHItemTagBlock() {}

    /**
     * Re-inserts the rarity line right after the last tag of CoFH's block, in place.
     *
     * <p>The element is <em>moved</em>, never copied: the list already holds the line that
     * {@link RarityTagTooltip#append} added, so inserting another one here is exactly how a tooltip ends up showing the
     * same tag twice.
     *
     * @param elements the tooltip elements NeoForge is about to render, modified in place
     * @param stack    the stack the tooltip describes
     */
    public static void merge(List<Either<FormattedText, TooltipComponent>> elements, ItemStack stack) {
        if (elements == null || elements.size() < 2) {
            return;
        }
        // Null when the toggle is off, the stack carries no rarity, or advanced tooltips are closed - in each of those
        // cases there is no line to move, so this must stay a no-op.
        String ownText = RarityTagTooltip.lineText(stack);
        if (ownText == null) {
            return;
        }
        int own = indexOfOwnLine(elements, ownText);
        if (own < 0) {
            return;
        }
        int header = headerIndex(elements);
        if (header < 0) {
            // No item-tag block (CoFH absent, its toggle off, or Ctrl not held): leave the line at the end.
            //
            // Deliberately no block-tag fallback: putting an item tag under CoFH's "Block Tags" header would group it
            // with the wrong family, which is worse than showing it as its own line.
            return;
        }
        int end = entryEnd(elements, header);
        if (end < 0) {
            // A header with no entries is not something CoFH's own code produces; treat it as "no block" rather than
            // guess where its last sibling would have been.
            return;
        }
        if (own > header && own < end) {
            return; // Already inside the block - another listener may have moved it first.
        }
        // CoFH renders an entry as "  namespace:path"; vanilla's own advanced-tooltip lines spell it "#namespace:path".
        // The insert copies whichever shape the siblings actually use, so the line cannot look foreign in the block.
        String blockText = INDENT + (hashedEntries(elements, header) ? ownText : stripHash(ownText));
        if (blockHas(elements, header, end, blockText)) {
            // The block already lists this rarity (another listener added it, or a future CoFH does it natively).
            // Keeping the appended copy as well would print the tag twice in one tooltip, so the copy goes.
            elements.remove(own);
            return;
        }
        elements.remove(own);
        // The block shifts down by one when the line was above it, so the insertion point is recomputed afterwards.
        elements.add(own < end ? end - 1 : end, Either.left(Component.literal(blockText).withStyle(ENTRY_COLOR)));
    }

    /** {@code "#apoth:rarity/epic"} becomes {@code "apoth:rarity/epic"}. */
    private static String stripHash(String text) {
        return text.startsWith("#") ? text.substring(1) : text;
    }

    /**
     * Whether the block's entries are spelled with a leading {@code '#'}.
     * <p>
     * Read off the first entry rather than assumed, because the two spellings both exist in the wild: CoFH 11.0.2.0
     * prints {@code "  minecraft:enchantable/durability"} (its concat recipe is {@code "  "} plus the id), while
     * vanilla's advanced tooltip prints {@code "#minecraft:..."}. Guessing wrong would make the rarity line the only
     * one in the block with a different shape.
     */
    private static boolean hashedEntries(List<Either<FormattedText, TooltipComponent>> elements, int header) {
        Component first = componentAt(elements.get(header + 1));
        return first != null && first.getString().startsWith(INDENT + "#");
    }

    /**
     * Finds the line {@link RarityTagTooltip#append} added.
     * <p>
     * Matched against the bare spelling, which no entry inside the block can equal: those all carry the indent. The
     * moved copy is indented too, so a second merge pass on the same list finds nothing to move and adds nothing.
     */
    private static int indexOfOwnLine(List<Either<FormattedText, TooltipComponent>> elements, String ownText) {
        for (int i = elements.size() - 1; i >= 0; i--) {
            Component component = componentAt(elements.get(i));
            if (component != null && ownText.equals(component.getString())) {
                return i;
            }
        }
        return -1;
    }

    /** Index of CoFH's item-tag header, or -1 when the block is not on screen. */
    private static int headerIndex(List<Either<FormattedText, TooltipComponent>> elements) {
        for (int i = 0; i < elements.size(); i++) {
            Component component = componentAt(elements.get(i));
            if (component != null && component.getContents() instanceof TranslatableContents contents
                && ITEM_TAGS_KEY.equals(contents.getKey())) {
                return i;
            }
        }
        return -1;
    }

    /** Exclusive end of the tag entries that follow {@code header}, or -1 when there are none. */
    private static int entryEnd(List<Either<FormattedText, TooltipComponent>> elements, int header) {
        int i = header + 1;
        while (i < elements.size() && isTagEntry(elements.get(i))) {
            i++;
        }
        return i > header + 1 ? i : -1;
    }

    /**
     * Whether {@code blockText} already appears between {@code header} and {@code end}.
     * <p>
     * Compared on text alone, not colour: a duplicate is a duplicate even if whatever added it picked another grey.
     */
    private static boolean blockHas(List<Either<FormattedText, TooltipComponent>> elements, int header, int end,
        String blockText) {
        for (int i = header + 1; i < end; i++) {
            Component component = componentAt(elements.get(i));
            if (component != null && blockText.equals(component.getString())) {
                return true;
            }
        }
        return false;
    }

    /**
     * Whether an element is one of CoFH's tag entries: an indented, dark-grey, non-translatable literal.
     * <p>
     * The colour is part of the test because an indent alone is weak - a wrapped text line may start with spaces too -
     * while CoFH never gives GRAY to an entry and never gives DARK_GRAY to its header.
     */
    private static boolean isTagEntry(Either<FormattedText, TooltipComponent> element) {
        Component component = componentAt(element);
        if (component == null || !component.getString().startsWith(INDENT)) {
            return false;
        }
        // A translatable component is a header (the next block's title), never an entry.
        if (component.getContents() instanceof TranslatableContents) {
            return false;
        }
        TextColor color = component.getStyle().getColor();
        return color != null && color.equals(TextColor.fromLegacyFormat(ENTRY_COLOR));
    }

    /**
     * The component behind a tooltip element, or {@code null} for a {@code TooltipComponent} and for a plain
     * {@code FormattedText} that is not a {@code Component}.
     * <p>
     * Both lines this class looks for are components by construction, so nothing is lost by ignoring the rest.
     */
    private static Component componentAt(Either<FormattedText, TooltipComponent> element) {
        if (element == null) {
            return null;
        }
        Optional<FormattedText> left = element.left();
        return left.isPresent() && left.get() instanceof Component component ? component : null;
    }
}
