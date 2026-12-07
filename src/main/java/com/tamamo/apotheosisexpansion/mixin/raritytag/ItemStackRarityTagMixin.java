package com.tamamo.apotheosisexpansion.mixin.raritytag;

import java.util.stream.Stream;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import com.tamamo.apotheosisexpansion.raritytag.RarityTag;

import net.minecraft.core.HolderSet;
import net.minecraft.tags.TagKey;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;

/**
 * Makes {@code #apoth:rarity/<rarity>} answer from the stack's own rarity component.
 *
 * <p><b>Why a mixin and not a data file.</b> Vanilla resolves an item tag once, at registry freeze, into a
 * {@code HolderSet<Item>} - a set of <em>registered items</em>. The rarity lives on the {@link ItemStack} as a data
 * component, so "this diamond sword is epic" has no representation in a tag file. The tag files this mod ships are
 * empty by design; this mixin supplies the membership.
 *
 * <p><b>Why three targets.</b> The three ways to ask "is this stack in that tag" do not share code:
 * <ul>
 * <li>{@code is(TagKey)} - the direct query, delegating to {@code Holder.Reference#is};</li>
 * <li>{@code is(HolderSet)} - what {@code ItemPredicate#test} and the command predicate parser call, i.e. every
 * {@code /clear @s ...} and every advancement check;</li>
 * <li>{@code getTags()} - what {@link net.minecraft.client.multiplayer.SessionSearchTrees} (the recipe-book search
 * index) and mods enumerating tags use.</li>
 * </ul>
 * Patching only {@code is(TagKey)} would leave commands and the recipe book blind to the family.
 *
 * <p><b>Why {@code RETURN} with a replacement value and not {@code HEAD}.</b> {@code @Inject} at {@code HEAD} with
 * {@code cancellable} would have to reproduce vanilla's answer for the non-matching case, which duplicates logic that
 * can drift with an update. Injecting at {@code RETURN} and only <em>adding</em> {@code true} keeps vanilla's answer
 * authoritative and changes nothing for the ~all queries that are not for this family - {@link RarityTag#rarityPathOf}
 * rejects those on a single string comparison.
 *
 * <p><b>Why not {@code Holder.Reference#tags()}.</b> That set is populated during {@code bindTags} and the game
 * assumes it is immutable afterwards; writing into it would be a data race on the registry and would still be wrong,
 * because it is keyed on the item, not the stack.
 */
@Mixin(ItemStack.class)
public abstract class ItemStackRarityTagMixin {

    /**
     * {@code ItemStack#is(TagKey)} - the direct query.
     * <p>
     * Not cancellable in the vanilla sense: the injection runs after vanilla decided, and can only turn a "no" into a
     * "yes" for this tag family.
     */
    @Inject(method = "is(Lnet/minecraft/tags/TagKey;)Z", at = @At("RETURN"), cancellable = true)
    private void apotheosisExpansion$isInRarityTag(TagKey<Item> tag, CallbackInfoReturnable<Boolean> cir) {
        if (cir.getReturnValueZ()) {
            return;
        }
        if (RarityTag.matches((ItemStack) (Object) this, tag)) {
            cir.setReturnValue(true);
        }
    }

    /**
     * {@code ItemStack#is(HolderSet)} - the path {@code ItemPredicate} and command predicates take.
     * <p>
     * The set is identified by its tag key rather than by {@code contains}, since the whole point is that the set's
     * contents do not include this stack.
     */
    @Inject(method = "is(Lnet/minecraft/core/HolderSet;)Z", at = @At("RETURN"), cancellable = true)
    private void apotheosisExpansion$isInRarityTagSet(HolderSet<Item> set, CallbackInfoReturnable<Boolean> cir) {
        if (cir.getReturnValueZ()) {
            return;
        }
        String rarityPath = RarityTag.rarityPathOf(set);
        if (rarityPath != null && RarityTag.matches((ItemStack) (Object) this, rarityPath)) {
            cir.setReturnValue(true);
        }
    }

    /**
     * {@code ItemStack#getTags()} - the enumeration path.
     * <p>
     * Appends the stack's rarity tag to the item's static tags so tag-listing consumers see it. A new stream is
     * returned rather than consumed-and-replaced: the original is lazy and may be re-consumed by the caller.
     */
    @Inject(method = "getTags", at = @At("RETURN"), cancellable = true)
    private void apotheosisExpansion$rarityTags(CallbackInfoReturnable<Stream<TagKey<Item>>> cir) {
        TagKey<Item> tag = RarityTag.tagOf((ItemStack) (Object) this);
        if (tag != null) {
            cir.setReturnValue(Stream.concat(cir.getReturnValue(), Stream.of(tag)));
        }
    }
}
