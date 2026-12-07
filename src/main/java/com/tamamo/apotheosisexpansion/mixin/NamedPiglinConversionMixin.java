package com.tamamo.apotheosisexpansion.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import com.tamamo.apotheosisexpansion.Config;
import com.tamamo.apotheosisexpansion.NamedMobPeacefulProtection;

import net.minecraft.world.entity.monster.piglin.AbstractPiglin;

/**
 * Stops a player-named piglin / piglin brute from zombifying when it lingers in the Overworld (or End).
 *
 * <p><b>The vanilla rule being extended.</b> {@code AbstractPiglin#isConverting} gates the whole conversion:
 * <pre>
 *   return !this.level().dimensionType().piglinSafe() &amp;&amp; !this.isImmuneToZombification() &amp;&amp; !this.isNoAi();
 * </pre>
 * and {@code customServerAiStep} counts {@code timeInOverworld} up on that gate alone, converting at 300 ticks
 * (15 seconds). Only two things ever set {@code isImmuneToZombification}: the {@code IsImmuneToZombification} NBT
 * flag (read back in {@code readAdditionalSaveData}) and {@code PiglinConverter} for piglins that arrive through a
 * nether portal. A name tag is not one of them, so a pet piglin walked over to the Overworld still becomes a
 * zombified piglin after fifteen seconds and the player loses the mob they named.
 *
 * <p><b>Why the tag instead of {@code hasCustomName}.</b> Exactly the reasoning of
 * {@link NamedMobPeacefulProtection}: Apotheosis stamps generated names on invaders, spawn eggs can carry a name
 * component and {@code convertTo} copies names, so a plain name check would switch off zombification for mobs the
 * player never touched. The {@code apotheosis_expansion.named} scoreboard tag is only ever applied by a player
 * using a name tag, and it is also what {@code /data get entity} and {@code /tag} expose for scripted setups.
 *
 * <h2>Why 1.3.1 changes the approach: the "named piglin still shivers" bug</h2>
 * <b>1.3.0 injected at {@code @At("HEAD")} of {@code isConverting} and forced the answer to {@code false}.</b> The
 * conversion stopped, but the mob kept shivering - which is exactly what was reported. The decisive reason is that
 * <b>entity scoreboard tags are not synched</b>:
 * <ul>
 * <li>{@code Entity#addTag} only adds a string to the local {@code tags} set and never touches
 * {@code SynchedEntityData}, so {@code apotheosis_expansion.named} exists <em>only on the server</em> - the client's
 * copy of the same entity never carries it;</li>
 * <li>the mixin applies on both sides, but on the client {@code getTags().contains(PROTECTED_TAG)} is always false,
 * so the client's {@code isConverting()} computes {@code true} by the unmodified vanilla rule (the Overworld really
 * is not {@code piglinSafe});</li>
 * <li>and the renderer reads exactly that value:
 * <pre>
 *   PiglinRenderer#isShaking         (client) super.isShaking(mob) || isConverting()
 *   PiglinAi#getSoundForActivity     (server) prefer PIGLIN_RETREAT while isConverting()
 * </pre></li>
 * </ul>
 * So the server said "not converting" while the client said "converting". The former was a forged return value,
 * the latter was the renderer's truth, and the shiver had no reason to ever end.
 *
 * <p><b>The fix: change the state, not the method - and change a state that is synched.</b>
 * {@code DATA_IMMUNE_TO_ZOMBIFICATION} is a
 * {@code SynchedEntityData} entry, so it replicates to nearby clients by itself - the same mechanism the portal
 * already uses. Setting it for a tagged piglin makes the <em>unmodified</em> {@code isConverting} expression return
 * false on both sides, which gives:
 * <ul>
 * <li><b>no conversion:</b> the server takes vanilla's {@code else} branch and resets {@code timeInOverworld} to 0
 * every tick, so the 300-tick threshold is never reached;</li>
 * <li><b>no shiver:</b> the client receives the same flag, so its {@code isConverting()} is false too and
 * {@code PiglinRenderer#isShaking} stops asking for the conversion animation immediately. This is the "must not
 * shiver" requirement, and it needs no client-side mixin: the renderer is silenced through the flag it already
 * reads. The super check cannot override it either - {@code LivingEntityRenderer#isShaking} only tests
 * {@code isFullyFrozen};</li>
 * <li><b>normal AI:</b> {@code PiglinAi} stops picking the pre-conversion retreat behaviour, so the mob behaves
 * like any ordinary piglin instead of a doomed one.</li>
 * </ul>
 *
 * <p><b>Reversible, because immunity is owned by someone else too.</b> A piglin can already be immune from NBT or
 * from a portal, and this mod must not silently revoke an immunity it never granted. When the handler finds the mob
 * <em>already</em> immune it records nothing; when it is the one turning immunity on it also adds
 * {@link NamedMobPeacefulProtection#IMMUNE_MARKER_TAG}. Removing the name tag or switching the toggle off therefore
 * restores exactly the previous state and no more, and resets the clock to a clean 15 seconds.
 *
 * <p><b>Why {@code @At("HEAD")} of {@code customServerAiStep}.</b> The flag must be correct before the
 * {@code isConverting} call inside that same method, otherwise a piglin that was already past 300 ticks could
 * convert on the very tick its name tag is applied. This method runs only on the server - it is reached through
 * {@code Mob#serverAiStep} - so the client copy is never touched here; it receives the flag through the synched data
 * update, which is the entire point of using the vanilla field.
 *
 * <p><b>Not cancellable.</b> The handler only synchronises a flag and never cancels, so {@code Monster#customServerAiStep}
 * (the AI step) still runs. The callback is plain {@link CallbackInfo} because the target returns {@code void}.
 *
 * <p><b>Covers piglin brutes too.</b> {@code PiglinBrute#customServerAiStep} ends with an {@code invokespecial} to
 * {@code AbstractPiglin#customServerAiStep}, so both types are handled without touching the subclass.
 *
 * <p><b>Scope stays piglin-only.</b> Hoglin declares its own {@code isConverting} and takes
 * {@code customServerAiStep} from {@code Monster}, so this mixin structurally cannot reach it; the feature is about
 * piglins, as asked.
 *
 * <p><b>{@code remap = false}.</b> Same reason as every other mixin here (CreativeTargetFilter spells it out):
 * this project compiles with plain {@code javac} and ships no refmap, so a remapped name would be looked up in
 * Mixin's non-existent mapping table and fail at apply time. {@code customServerAiStep} and {@code timeInOverworld}
 * are written in production names, which are also the names the dev Minecraft jar carries.
 */
@Mixin(AbstractPiglin.class)
public abstract class NamedPiglinConversionMixin {

    /**
     * The conversion gate itself. Shadowed instead of calling the public {@code isConverting}, because that method
     * would be the expression we are trying to reason about: reading the underlying flag keeps the handler's own
     * decision independent of any other mixin that might touch that method. Honours the target's {@code protected}
     * and is matched by name against the real field, so a vanilla rename fails loudly at apply time.
     */
    @Shadow
    protected abstract boolean isImmuneToZombification();

    /** The 300-tick conversion counter, cleared when this mod gives the protection up. */
    @Shadow
    private int timeInOverworld;

    @Inject(method = "customServerAiStep", at = @At("HEAD"), remap = false)
    private void apotheosisExpansion$namedPiglinNeverZombifies(CallbackInfo ci) {
        AbstractPiglin self = (AbstractPiglin) (Object) this;

        boolean shouldBeImmune = Config.enableNamedPiglinNoZombify()
            && self.getTags().contains(NamedMobPeacefulProtection.PROTECTED_TAG);

        if (shouldBeImmune) {
            // Only claim ownership when vanilla was not already holding the flag: immunity from NBT or from a portal
            // predates this mod and must survive the name tag being removed again.
            if (!this.isImmuneToZombification()) {
                self.setImmuneToZombification(true);
                self.addTag(NamedMobPeacefulProtection.IMMUNE_MARKER_TAG);
            }
            return;
        }

        // Protection withdrawn (tag removed, or its own toggle switched off): undo only what this mod did.
        if (self.getTags().contains(NamedMobPeacefulProtection.IMMUNE_MARKER_TAG)) {
            self.setImmuneToZombification(false);
            self.removeTag(NamedMobPeacefulProtection.IMMUNE_MARKER_TAG);
            this.timeInOverworld = 0;
        }
    }
}
