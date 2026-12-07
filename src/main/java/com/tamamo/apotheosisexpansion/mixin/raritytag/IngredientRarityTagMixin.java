package com.tamamo.apotheosisexpansion.mixin.raritytag;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import com.tamamo.apotheosisexpansion.raritytag.RarityTag;

import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.Ingredient;

/**
 * Makes an {@code Ingredient} written as {@code {"tag": "apoth:rarity/epic"}} match by rarity.
 *
 * <h2>Why {@code Ingredient} needs its own patch</h2>
 * {@code Ingredient#test} does not consult the tag by id. It iterates {@code getItems()} - the stack list expanded at
 * parse time - and compares each stack's <em>item</em> against the queried stack. An empty tag expands to one
 * "barrier" marker stack whose hover name is {@code "Empty Tag: ..."} ({@code Ingredient.TagValue#getItems}), so a
 * rarity-tag ingredient would be permanently empty no matter what {@code ItemStack#is} answers. Recipes, the
 * salvaging table and smithing all match through here, which makes this the single most important site.
 *
 * <h2>Why the raw field and not {@code getValues()}</h2>
 * {@code Ingredient#getValues()} is not a plain accessor: it starts with
 * {@code if (isCustom()) throw new IllegalStateException("Cannot retrieve values from custom ingredient!")}.
 * Calling it from an injection that runs on <em>every</em> failed {@code test()} crashed JEI's recipe load - 22
 * stack traces per launch, one per Botany Pots / Bookshelf custom ingredient - because those ingredients are
 * custom and therefore hit the throw. The field behind the accessor carries no such guard, so the mixin shadows
 * and reads it directly, and skips custom ingredients entirely: a custom ingredient has no {@code values} to
 * inspect, and it answers {@code test} from its own {@code ICustomIngredient#test} anyway.
 *
 * <h2>Why only "add true"</h2>
 * Vanilla's answer stays authoritative for everything else: the injection runs at {@code RETURN}, never prevents the
 * vanilla path from running, and only flips a {@code false} to {@code true} for this tag family.
 */
@Mixin(Ingredient.class)
public abstract class IngredientRarityTagMixin {

    /**
     * The parsed values, of which a tag ingredient holds exactly one {@code TagValue}.
     * <p>
     * Shadowed rather than read through {@code getValues()}: that method throws for custom ingredients, and this
     * field is what it returns for the non-custom case.
     */
    @Shadow
    private Ingredient.Value[] values;

    /** Turns a tag ingredient into a rarity match when the tag belongs to this family. */
    @Inject(method = "test(Lnet/minecraft/world/item/ItemStack;)Z", at = @At("RETURN"), cancellable = true)
    private void apotheosisExpansion$testRarityTag(ItemStack stack, CallbackInfoReturnable<Boolean> cir) {
        if (cir.getReturnValueZ() || stack == null || stack.isEmpty()) {
            return;
        }
        // A custom ingredient (Botany Pots, Bookshelf, ...) keeps its values in its own ICustomIngredient and sets
        // `values` to an empty array; reading it is harmless, but scanning it is pointless and it can never be one
        // of ours. Guarding also documents why the shadowed field is safe to touch.
        Ingredient self = (Ingredient) (Object) this;
        if (self.isCustom()) {
            return;
        }
        Ingredient.Value[] mine = this.values;
        if (mine == null) {
            return;
        }
        for (Ingredient.Value value : mine) {
            if (value instanceof Ingredient.TagValue tagValue && RarityTag.matches(stack, tagValue.tag())) {
                cir.setReturnValue(true);
                return;
            }
        }
    }

    /**
     * Keeps recipes that use a rarity tag out of the "incomplete" bucket.
     * <p>
     * {@code ShapedRecipe#isIncomplete} (and the {@code Recipe} default) treats an ingredient whose expansion is a
     * single "Empty Tag:" marker as broken and hides the recipe from the recipe book. A rarity tag is empty by design -
     * its members only exist at runtime - so without this the recipe would be silently invisible in the recipe book
     * and to recipe viewers, even though it crafts correctly.
     */
    @Inject(method = "hasNoItems", at = @At("RETURN"), cancellable = true)
    private void apotheosisExpansion$hasItemsWhenRarityTag(CallbackInfoReturnable<Boolean> cir) {
        if (!cir.getReturnValueZ()) {
            return;
        }
        if (((Ingredient) (Object) this).isCustom()) {
            return;
        }
        if (RarityTag.isRarityIngredient(this.values)) {
            cir.setReturnValue(false);
        }
    }
}
