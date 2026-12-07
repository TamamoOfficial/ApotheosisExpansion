package com.tamamo.apotheosisexpansion;

import javax.annotation.Nullable;

import com.tamamo.apotheosisexpansion.spawnerrune.SpawnerRuneTooltips;

import net.minecraft.client.Minecraft;
import net.minecraft.world.level.Level;
import net.neoforged.bus.api.EventPriority;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.fml.ModContainer;
import net.neoforged.neoforge.client.event.RecipesUpdatedEvent;
import net.neoforged.neoforge.client.event.RenderTooltipEvent;
import net.neoforged.neoforge.client.gui.ConfigurationScreen;
import net.neoforged.neoforge.client.gui.IConfigScreenFactory;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.player.ItemTooltipEvent;

/**
 * Client-only wiring, kept in its own class so the dedicated-server class loader never has to resolve
 * {@code net.minecraft.client} or {@code net.neoforged.neoforge.client} types.
 * <p>
 * Referenced only behind an {@code FMLEnvironment.dist.isClient()} check in the mod constructor.
 */
final class ClientIntegration {

    private ClientIntegration() {}

    /**
     * Registers NeoForge's generic config screen for this mod.
     * <p>
     * {@code ModListScreen} enables the "Config" button only when
     * {@code IConfigScreenFactory.getForMod(...)} is present, and NeoForge registers that extension point exclusively
     * for its own container. Registering {@code ConfigurationScreen::new} here reuses the built-in screen, so the
     * toggles appear in the mod list with no custom GUI code.
     */
    static void registerConfigScreen(ModContainer container) {
        container.registerExtensionPoint(IConfigScreenFactory.class, ConfigurationScreen::new);
    }

    /**
     * Registers the spawner-rune tooltip listeners.
     * <p>
     * {@link RecipesUpdatedEvent} is a client-only event, which is why this wiring lives here rather than in the shared
     * integration class: registering it from common code would make a dedicated server resolve a client event class.
     * <p>
     * Only called after {@code SpawnerRuneIntegration.isAvailable()}, so the listener bodies - which reference Apothic
     * Spawners types - are never reached on a pack that lacks that mod.
     */
    static void registerSpawnerRuneTooltips() {
        // A plain listener object rather than lambdas passed to addListener.
        //
        // The generic form `addListener(EventPriority, Class, Consumer<T>)` infers T from the lambda's parameter, and
        // that inference does not reliably pin the event class when the consumer is a lambda - the listener ends up
        // registered but never matches. A @SubscribeEvent method has the event type in its signature, which the bus
        // reads reflectively, so there is nothing to infer.
        NeoForge.EVENT_BUS.register(new Object() {

            @SubscribeEvent(priority = EventPriority.LOW)
            public void onTooltip(ItemTooltipEvent event) {
                SpawnerRuneTooltips.append(event.getToolTip(), event.getItemStack(), levelFor(event));
            }

            @SubscribeEvent
            public void onRecipesUpdated(RecipesUpdatedEvent event) {
                SpawnerRuneTooltips.invalidate();
            }
        });
    }

    /**
     * Reserves the rarity-tag line in the item tooltip, and joins it to CoFH Core's tag block when that is on screen.
     *
     * <h2>Why a tooltip line is needed at all</h2>
     * Every programmatic query is answered at runtime from the stack's rarity component, but a <em>tag listing</em>
     * tooltip is built from {@code Item#builtInRegistryHolder().tags()} - a property of the registered item. No mixin
     * on {@code ItemStack} can reach that, so on a real client the CoFH Core "hold Ctrl for tags" block listed
     * {@code #c:tools} and friends but never {@code #apoth:rarity/epic}. Adding the line ourselves makes the family
     * visible regardless of which mod draws the rest of the list.
     *
     * <h2>Why there are two listeners rather than one</h2>
     * The line has to be added in {@code ItemTooltipEvent} (that is where tooltip text is decided) but has to be
     * <em>placed</em> in {@code GatherComponents} (that is where the final element order exists, after CoFH has added
     * its block). See {@link com.tamamo.apotheosisexpansion.raritytag.CoFHItemTagBlock} for why the block cannot be
     * joined any earlier. Either listener alone leaves the line in a readable but wrong-looking place; together they
     * produce one line inside the block.
     */
    static void registerRarityTagTooltip() {
        NeoForge.EVENT_BUS.register(new Object() {

            // LOW priority so the line lands after other mods' tooltip additions rather than interrupting them.
            @SubscribeEvent(priority = EventPriority.LOW)
            public void onTooltip(ItemTooltipEvent event) {
                com.tamamo.apotheosisexpansion.raritytag.RarityTagTooltip.append(
                    event.getToolTip(), event.getItemStack(), event.getFlags());
            }

            /**
             * Moves the line above into CoFH Core's own "Item Tags" block.
             *
             * <h2>Why a second event is needed at all</h2>
             * The line added above is already in the list by the time CoFH builds its block, but CoFH builds that block
             * in {@link ItemTooltipEvent} from the statically bound item tags and simply appends its entries - there is
             * no insertion point to hook, at any priority. {@code GatherComponents} is the next stage and hands over the
             * finished element list, which is the earliest place the two can be re-ordered without touching CoFH.
             *
             * <p>LOW as well, so every other tooltip listener has already added its lines and the block has its final
             * shape before this moves anything.
             */
            @SubscribeEvent(priority = EventPriority.LOW)
            public void onGatherComponents(RenderTooltipEvent.GatherComponents event) {
                com.tamamo.apotheosisexpansion.raritytag.CoFHItemTagBlock.merge(
                    event.getTooltipElements(), event.getItemStack());
            }
        });
    }

    /**
     * Resolves the level the recipes should be read from.
     *
     * <h2>Why the tooltip context is not enough</h2>
     * A tooltip is gathered with one of two {@code Item.TooltipContext}s: {@code of(Level)}, which exposes a level, and
     * {@code of(HolderLookup.Provider)}, which does not. Vanilla screens use the first, but recipe viewers do not -
     * EMI builds its ingredient tooltips through the registries-only form, and the same is true of the startup search
     * tree. Taking {@code context.level()} alone therefore makes the rune stats vanish exactly where a player looks for
     * them (the EMI/JEI panel), which is what happened in testing.
     * <p>
     * The client level is the one that actually holds the synced recipe manager, so it is the correct fallback: the
     * tooltip context is only asked first so that a future caller passing an explicit level keeps control.
     *
     * @return the context's level when it has one, otherwise the client's current level, or null before a world loads
     */
    @Nullable
    private static Level levelFor(ItemTooltipEvent event) {
        Level fromContext = event.getContext().level();
        return fromContext != null ? fromContext : Minecraft.getInstance().level;
    }
}
