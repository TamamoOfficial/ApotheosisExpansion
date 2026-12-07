// Statically verifies NamedPiglinConversionMixin against the real compiled Minecraft/NeoForge artifact.
//
// Same reasoning as verify_nametag_mixin.js: a mixin mismatch either crashes at apply time
// (defaultRequire = 1) or silently never fires. Everything the mixin assumes is checked against bytecode.
//
// The 1.3.1 rewrite exists because 1.3.0 shipped a "fix" that left player-named piglins shivering in the
// Overworld: it cancelled isConverting at its HEAD, and the client renderer derives the conversion shake from
// that very method. The checks below are split between "the conversion still cannot happen" and "the shiver
// still gets a truthful answer", because guarding only the first is what let the bug through.
//
//   1. AbstractPiglin exists and declares isConverting returning boolean (the gate we reason about)
//   2. the name is the Mojang production name, so the no-refmap `remap = false` anchor can match at runtime
//   3. isConverting really is THE zombification gate: customServerAiStep calls it before counting
//      timeInOverworld, and the conversion fires past 300 ticks inside the same guard
//   4. the immunity flag the mixin now sets is the SYNCHED one: AbstractPiglin declares
//      setImmuneToZombification/isImmuneToZombification over an EntityDataAccessor, so the value reaches the
//      client - this is the property 1.3.0 lacked and the reason the shiver never stopped
//   5. PiglinRenderer.isShaking really does read isConverting, which is why the client kept complaining
//      (documents the bug, and would catch a future "just cancel isConverting again" regression)
//   6. Piglin and PiglinBrute both extend AbstractPiglin (the mixin covers both), while Hoglin keeps
//      its own isConverting and customServerAiStep and must NOT be a mixin target (scope: piglins only)
//   7. the mixin source: remap = false, @Shadow on the immunity check and the counter, plain CallbackInfo
//      (void target, not cancellable), tag check against PROTECTED_TAG, reversible via IMMUNE_MARKER_TAG,
//      and NO setReturnValue on isConverting
//   8. the config key exists and defaults to true, and the adventure section registers it
const { rel, javap, mcJar, check } = require('./lib_paths');
const { execFileSync } = require('child_process');
const fs = require('fs');

const JAVA = javap();
const JAR = mcJar();
const MIXIN_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'mixin', 'NamedPiglinConversionMixin.java');
const CONFIG_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'Config.java');
const PROTECT_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'NamedMobPeacefulProtection.java');

const runJavap = (...args) => execFileSync(JAVA, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

let fails = 0;
const ok = (state, message) => { if (!check(state, message)) fails++; };

// ---- 1/2. target class + production method name
console.log('1) AbstractPiglin.isConverting');
const abs = runJavap('-p', '-s', '-classpath', JAR, 'net.minecraft.world.entity.monster.piglin.AbstractPiglin');
ok(abs.includes('class net.minecraft.world.entity.monster.piglin.AbstractPiglin extends'), 'AbstractPiglin resolved');
ok(/public boolean isConverting\(\)/.test(abs), 'isConverting()Z declared with its production name (no-refmap anchor works)');
ok(/protected void finishConversion\(net.minecraft.server.level.ServerLevel\)/.test(abs), 'finishConversion(ServerLevel)V declared');
ok(abs.includes('timeInOverworld'), 'timeInOverworld field exists (the 300-tick counter)');

// ---- 3. isConverting really gates the conversion in customServerAiStep
// javap prints same-class calls without an owner ("Method isConverting:()Z") and cross-class calls
// with SLASHED binary names ("Method net/neoforged/..."), so the patterns below use those forms.
console.log('3) customServerAiStep calls the gate');
const body = runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.world.entity.monster.piglin.AbstractPiglin');
const aiStart = body.indexOf('protected void customServerAiStep();');
const ai = body.slice(aiStart, body.indexOf('lambda$customServerAiStep', aiStart));
ok(/invokevirtual .*Method isConverting:\(\)Z/.test(ai), 'customServerAiStep calls isConverting');
ok(/Field timeInOverworld:I/.test(ai), 'customServerAiStep touches timeInOverworld');
ok(/sipush\s+300/.test(ai), 'the threshold is 300 ticks');
ok(/EventHooks\.canLivingConvert:/.test(ai), 'the conversion branch posts LivingConversionEvent.Pre');
ok(ai.includes('Field net/minecraft/world/entity/EntityType.ZOMBIFIED_PIGLIN'), 'the branch converts to ZOMBIFIED_PIGLIN');
ok(/invokevirtual .*finishConversion:/.test(ai), 'and calls finishConversion on pass');

// ---- 4. the flag the mixin sets is replicated to the client
// This is the whole point of the 1.3.1 approach: DATA_IMMUNE_TO_ZOMBIFICATION is an EntityDataAccessor, and
// setImmuneToZombification writes it through SynchedEntityData, so the client renderer sees the same value.
console.log('4) immunity flag is synched data (reaches the client)');
ok(/public void setImmuneToZombification\(boolean\)/.test(abs), 'setImmuneToZombification(Z)V exists');
ok(/protected boolean isImmuneToZombification\(\)/.test(abs), 'isImmuneToZombification()Z exists (protected, so @Shadow is required)');
const setImm = body.slice(body.indexOf('public void setImmuneToZombification(boolean);'));
const setImmBody = setImm.slice(0, setImm.indexOf('protected boolean isImmuneToZombification'));
ok(/EntityDataAccessor/.test(abs) && abs.includes('DATA_IMMUNE_TO_ZOMBIFICATION'), 'DATA_IMMUNE_TO_ZOMBIFICATION is an EntityDataAccessor');
ok(/SynchedEntityData\.set:/.test(setImmBody), 'setImmuneToZombification writes it through SynchedEntityData (so it syncs to clients)');
ok(/SynchedEntityData\.get:/.test(body.slice(body.indexOf('protected boolean isImmuneToZombification();'))), 'isImmuneToZombification reads it back through SynchedEntityData');
// and the gate itself consults it
ok(/isImmuneToZombification:/.test(body.slice(body.indexOf('public boolean isConverting();'))), 'isConverting consults isImmuneToZombification');

// ---- 5. the client renderer derives the shiver from the same method (the 1.3.0 bug)
console.log('5) PiglinRenderer.isShaking reads isConverting (why the shiver survived 1.3.0)');
const renderer = runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.client.renderer.entity.PiglinRenderer');
ok(/protected boolean isShaking\(net\.minecraft\.world\.entity\.Mob\)/.test(renderer), 'PiglinRenderer.isShaking(Mob) exists');
const shaking = renderer.slice(renderer.indexOf('protected boolean isShaking(net.minecraft.world.entity.Mob)'));
const shakingBody = shaking.slice(0, shaking.indexOf('protected boolean isShaking(net.minecraft.world.entity.LivingEntity)'));
ok(/AbstractPiglin\.isConverting:/.test(shakingBody), 'the client shiver is gated on AbstractPiglin.isConverting');
ok(shakingBody.includes('HumanoidMobRenderer.isShaking'), 'and still honours the vanilla super check first');

// ---- 5b. "a named piglin must not shiver": the chain that has to hold for that
// The shiver is decided on the CLIENT. Two independent facts make the server-side immunity visible there:
//   (a) entity scoreboard tags are NOT synched, so the client cannot test PROTECTED_TAG itself;
//   (b) DATA_IMMUNE_TO_ZOMBIFICATION IS synched, and isConverting() consults it, and isShaking() consults
//       isConverting(). Setting the flag on the server therefore silences the renderer without a client mixin.
console.log('5b) the no-shiver chain (server flag -> synced -> client isConverting -> no shiver)');
const entityBody = runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.world.entity.Entity');
const addTagBody = entityBody.slice(entityBody.indexOf('public boolean addTag(java.lang.String);'));
const addTagOnly = addTagBody.slice(0, addTagBody.indexOf('public boolean removeTag'));
ok(!/SynchedEntityData/.test(addTagOnly), 'entity tags are NOT synched (the client cannot test the name tag itself)');
ok(/SynchedEntityData\.set:/.test(setImmBody), 'but setImmuneToZombification IS synched (so the flag reaches the renderer)');
// A 2-arg SynchedEntityData.set forwards to the 3-arg form, which marks the entry dirty and is what
// ServerEntity#sendChanges packs into ClientboundSetEntityDataPacket.
const sedBody = runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.network.syncher.SynchedEntityData');
const set2Start = sedBody.indexOf('public <T> void set(net.minecraft.network.syncher.EntityDataAccessor<T>, T);');
const set2 = sedBody.slice(set2Start, sedBody.indexOf('public <T> void set(net.minecraft.network.syncher.EntityDataAccessor<T>, T, boolean)', set2Start));
// javap prints the same-class call as "Method set:(...)V" with no owner, hence no SynchedEntityData prefix here.
ok(/iconst_0[\s\S]{0,120}invokevirtual .*Method set:\(Lnet\/minecraft\/network\/syncher\/EntityDataAccessor;Ljava\/lang\/Object;Z\)V/.test(set2), 'the 2-arg set forwards to the dirty-tracking 3-arg set (so it is actually transmitted)');
ok(/SynchedEntityData\.packDirty:/.test(runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.server.level.ServerEntity')), 'ServerEntity packs dirty data into a packet (the update really leaves the server)');
// And the renderer must NOT be reachable from any other shiver source: the super check is only isFullyFrozen.
ok(/protected boolean isShaking\(T\)[\s\S]{0,200}isFullyFrozen/.test(runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.client.renderer.entity.LivingEntityRenderer')), 'super isShaking only tests isFullyFrozen (no other shiver source to cancel)');

// ---- 6. class hierarchy / scope
console.log('6) scope: Piglin + PiglinBrute covered, Hoglin untouched');
const piglin = runJavap('-p', '-s', '-classpath', JAR, 'net.minecraft.world.entity.monster.piglin.Piglin');
const brute = runJavap('-p', '-s', '-classpath', JAR, 'net.minecraft.world.entity.monster.piglin.PiglinBrute');
const bruteBody = runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.world.entity.monster.piglin.PiglinBrute');
const hoglin = runJavap('-p', '-s', '-classpath', JAR, 'net.minecraft.world.entity.monster.hoglin.Hoglin');
ok(/class net\.minecraft\.world\.entity\.monster\.piglin\.Piglin extends net\.minecraft\.world\.entity\.monster\.piglin\.AbstractPiglin/.test(piglin), 'Piglin extends AbstractPiglin');
// Piglin DECLARES its own customServerAiStep (the brain tick), so the injection into the inherited method only
// fires because that override ends with `invokespecial AbstractPiglin.customServerAiStep`. Without this check a
// vanilla change that drops the super call would silently disable the whole feature for plain piglins.
const piglinBody = runJavap('-p', '-c', '-classpath', JAR, 'net.minecraft.world.entity.monster.piglin.Piglin');
ok(/AbstractPiglin\.customServerAiStep:/.test(piglinBody), 'Piglin.customServerAiStep calls super (the injection fires for plain piglins too)');
ok(/class net\.minecraft\.world\.entity\.monster\.piglin\.PiglinBrute extends net\.minecraft\.world\.entity\.monster\.piglin\.AbstractPiglin/.test(brute), 'PiglinBrute extends AbstractPiglin');
ok(/AbstractPiglin\.customServerAiStep:/.test(bruteBody), 'PiglinBrute delegates to AbstractPiglin.customServerAiStep (the injection fires for brutes too)');
ok(/boolean isConverting\(\)/.test(hoglin), 'Hoglin declares its OWN isConverting (not inherited, so this mixin cannot reach it, by design)');
ok(!/class net\.minecraft\.world\.entity\.monster\.hoglin\.Hoglin extends net\.minecraft\.world\.entity\.monster\.piglin\.AbstractPiglin/.test(hoglin), 'Hoglin does NOT extend AbstractPiglin');

// ---- 7. mixin source
console.log('7) mixin source');
const raw = fs.readFileSync(MIXIN_SRC, 'utf8');
const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
ok(src.includes('net.minecraft.world.entity.monster.piglin.AbstractPiglin'), 'mixin imports AbstractPiglin');
ok(/method = "customServerAiStep"/.test(src), 'mixin targets customServerAiStep (the conversion clock), not isConverting');
ok(!/method = "isConverting"/.test(src), 'mixin no longer cancels isConverting (that was the 1.3.0 shiver bug)');
ok(!/setReturnValue/.test(src), 'no setReturnValue anywhere: the handler never forges a return value');
ok(/remap = false/.test(src), 'mixin pins remap = false (no refmap in this project)');
ok(/CallbackInfo ci\b/.test(src), 'plain CallbackInfo: the target returns void');
ok(!/cancellable = true/.test(src), 'not cancellable (cancelling would skip the AI step)');
ok(/@Shadow[\s\S]*?isImmuneToZombification\(\)/.test(src), 'shadows the protected immunity check');
ok(/@Shadow[\s\S]*?timeInOverworld/.test(src), 'shadows the 300-tick counter');
ok(/setImmuneToZombification\(true\)/.test(src), 'turns vanilla immunity on instead of faking the gate');
ok(/setImmuneToZombification\(false\)/.test(src), 'and turns it back off when the protection is withdrawn');
ok(src.includes('Config.enableNamedPiglinNoZombify()'), 'handler respects its own config toggle');
ok(src.includes('NamedMobPeacefulProtection.PROTECTED_TAG'), 'gate keys off the player-name tag');
ok(src.includes('NamedMobPeacefulProtection.IMMUNE_MARKER_TAG'), 'and records ownership so immunity from NBT/portals is never revoked');

// the marker constant lives outside the mixin, so it is never merged into AbstractPiglin as a mixin field
console.log('8) marker constant lives on the helper, not in the mixin class');
const protect = fs.readFileSync(PROTECT_SRC, 'utf8');
ok(/public static final String IMMUNE_MARKER_TAG = "apotheosis_expansion\.named_immune"/.test(protect), 'IMMUNE_MARKER_TAG declared on NamedMobPeacefulProtection');
// The /tag argument type is StringArgumentType.word(), i.e. [0-9A-Za-z_.+-]; a colon would make the marker
// impossible to remove with /tag, which is how scripted setups undo it.
ok(/IMMUNE_MARKER_TAG = "[^"]*";/.test(protect) && !/IMMUNE_MARKER_TAG = "[^"]*:[^"]*";/.test(protect), 'marker uses /tag-compatible characters (no colon)');
ok(!/public static final String IMMUNE_MARKER_TAG/.test(src), 'the constant is NOT declared inside the mixin class');

// ---- 9. config wiring
console.log('9) config wiring');
const cfg = fs.readFileSync(CONFIG_SRC, 'utf8');
ok(/ENABLE_NAMED_PIGLIN_NO_ZOMBIFY/.test(cfg), 'Config declares ENABLE_NAMED_PIGLIN_NO_ZOMBIFY');
ok(cfg.includes('.define("enable_named_piglin_no_zombify", true)'), 'key defined in [adventure], default true');
ok(cfg.includes('.translation(KEY + "adventure.enable_named_piglin_no_zombify")'), 'explicit translation key set');
ok(/public static boolean enableNamedPiglinNoZombify\(\)/.test(cfg), 'typed getter exists');
const mixinJson = JSON.parse(fs.readFileSync(rel('src', 'main', 'resources', 'apotheosis_expansion.mixins.json'), 'utf8'));
ok(mixinJson.mixins.includes('NamedPiglinConversionMixin'), 'mixin registered in apotheosis_expansion.mixins.json');

// ---- 10. lang
console.log('10) lang keys');
for (const [f, expect] of [
  ['en_us.json', 'Named piglins never zombify'],
  ['zh_cn.json', '命名猪灵不变僵尸猪灵'],
]) {
  const lang = JSON.parse(fs.readFileSync(rel('src', 'main', 'resources', 'assets', 'apotheosis_expansion', 'lang', f), 'utf8'));
  const k = 'apotheosis_expansion.configuration.adventure.enable_named_piglin_no_zombify';
  ok(lang[k] === expect, f + ' titles the toggle');
  ok(typeof lang[k + '.tooltip'] === 'string' && lang[k + '.tooltip'].length > 40, f + ' has a tooltip');
}

console.log('');
if (fails) {
  console.log('FAILED: ' + fails + ' check(s)');
  process.exit(1);
}
console.log('All checks passed.');
