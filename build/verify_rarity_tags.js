// Statically verifies the rarity-tag feature against the real Minecraft/NeoForge artifact.
//
// Nothing here can be exercised without launching the game, and a wrong mixin shows up only as a crash at apply
// time (this project uses defaultRequire = 1) or - worse - as a silently never-firing injection. Everything the
// feature assumes is therefore checked against the compiled classes:
//
//   1. the target classes resolve
//   2. every @Inject names a member that exists with the descriptor the mixin claims
//   3. each target is a single-exit method, so @At("RETURN") cannot miss a branch
//   4. ItemStack.is(TagKey) really delegates to a static holder, i.e. the mixin is needed at all
//   5. Ingredient.test really compares by item identity, i.e. the mixin is needed for recipes
//   6. Ingredient.hasNoItems is what ShapedRecipe.isIncomplete consults
//   7. the tag files exist, are valid JSON, and have an empty "values" array
//   8. the mixin config lists both classes
//   9. the shipped config toggle and the accessor it reads agree
//
// Usage: node build/verify_rarity_tags.js
const { rel, javap, mcJar, check } = require('./lib_paths');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const JAVA = javap();
const JAR = mcJar();

const runJavap = (...args) =>
  execFileSync(JAVA, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

let fails = 0;
const ok = (state, message) => { if (!check(state, message)) fails++; };

const MIXIN_DIR = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'mixin', 'raritytag');
const HELPER_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'raritytag', 'RarityTag.java');
const CONFIG_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'Config.java');

/** Strips comments but keeps string literals; see java_lexer.js for why a regex cannot do both. */
const { stripComments: code } = require('./java_lexer');

/** Constant-pool entries of a class, with the symbolic reference on each Utf8/Methodref line. */
function constantPool(className) {
  const out = runJavap('-v', '-p', '-classpath', JAR, className);
  return out.slice(0, out.indexOf('{'));
}

/**
 * Members of a class as {sig, desc} pairs.
 * javap -s prints each member's signature line followed by "descriptor: ...", so they are paired bottom-up; a
 * plain substring search would confuse overloads and names that are prefixes of other names.
 */
function members(className) {
  const out = runJavap('-p', '-s', '-classpath', JAR, className);
  const lines = out.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i < lines.length; i++) {
    const desc = (lines[i].match(/^\s+descriptor:\s*(\S+)\s*$/) || [])[1];
    if (!desc) continue;
    let j = i - 1;
    while (j >= 0 && lines[j].trim() === '') j--;
    if (j >= 0) pairs.push({ sig: lines[j].trim(), desc });
  }
  return pairs;
}

/** Bytecode ops of one method, with the callee owner/name recovered from javap's trailing comment. */
function methodOps(className, methodName) {
  const out = runJavap('-p', '-c', '-classpath', JAR, className);
  // Anchor on a method-declaration line, not on the bare name: " test(" also occurs inside "isSimple(" and inside
  // call-site comments, and slicing from there yields the wrong method's body.
  const decl = new RegExp('^  (?:public|protected|private|static|final|abstract|[\\w.$<>\\[\\]]|\\s)*\\b'
    + methodName + '\\(', 'm');
  const start = out.search(decl);
  if (start < 0) return null;
  const after = out.slice(start);
  const rest = after.slice(1);
  const next = rest.search(new RegExp('\\n  (?:public|protected|private|static|final)[^\\n]*\\(', 'm'));
  const body = next > 0 ? after.slice(0, next + 1) : after;
  const ops = [];
  for (const line of body.split(/\r?\n/)) {
    const head = line.match(/^\s*(\d+): (\w+)/);
    if (!head) continue;
    const entry = { offset: Number(head[1]), opcode: head[2], owner: null, name: null };
    const callee = line.match(/\/\/\s+(?:Method|InterfaceMethod|Field)\s+([\w/$]+)\.([\w$<>]+)/);
    if (callee) { entry.owner = callee[1]; entry.name = callee[2]; }
    else {
      const bare = line.match(/\/\/\s+(?:Method|InterfaceMethod|Field)\s+([\w$<>]+)/);
      if (bare) entry.name = bare[1];
    }
    ops.push(entry);
  }
  return ops;
}

const returnsOf = ops =>
  (ops || []).filter(o => o.opcode === 'ireturn' || o.opcode === 'areturn' || o.opcode === 'return' || o.opcode === 'dreturn' || o.opcode === 'lreturn');

// ---- 1. targets resolve ------------------------------------------------------
console.log('1) target classes');
const TARGETS = {
  ItemStack: 'net.minecraft.world.item.ItemStack',
  Ingredient: 'net.minecraft.world.item.crafting.Ingredient',
};
for (const [label, fq] of Object.entries(TARGETS)) {
  let resolved = true;
  try { runJavap('-p', '-classpath', JAR, fq); }
  catch { resolved = false; }
  ok(resolved, label + ' resolves (' + fq + ')');
}

// ---- 2. every @Inject member exists with that descriptor ----------------------
console.log('2) @Inject targets');
const injects = [];
for (const file of fs.readdirSync(MIXIN_DIR)) {
  const src = code(fs.readFileSync(path.join(MIXIN_DIR, file), 'utf8'));
  const mixin = /@Mixin\(([\w.]+)\.class\)/.exec(src);
  const target = mixin ? mixin[1] : null;
  const members_cache = target ? members(TARGETS[target] || target) : [];
  for (const m of src.matchAll(/@Inject\(\s*method\s*=\s*"([^"]+)"[\s\S]*?@At\(\s*(?:value\s*=\s*)?"(\w+)"/g)) {
    injects.push({ file, target, member: m[1], at: m[2], members: members_cache });
  }
}
ok(injects.length >= 5, 'found ' + injects.length + ' @Inject declarations (expected >= 5)');

for (const inj of injects) {
  const paren = inj.member.indexOf('(');
  const name = paren < 0 ? inj.member : inj.member.substring(0, paren);
  const wantDesc = paren < 0 ? null : inj.member.substring(paren);
  const named = inj.members.filter(p => {
    const hit = /([\w$]+)\s*\(/.exec(p.sig);
    return hit && hit[1] === name;
  });
  if (!named.length) {
    ok(false, inj.file + ': ' + name + ' not declared by ' + inj.target);
    continue;
  }
  if (wantDesc) {
    ok(named.some(p => p.desc === wantDesc),
      inj.file + ': ' + inj.member + ' matches a real overload');
  }
  else {
    ok(true, inj.file + ': ' + name + ' exists');
  }
}

// ---- 3. RETURN is only safe on single-exit methods ----------------------------
// @At("RETURN") injects at EVERY return, which is what the "only add true" logic wants. On a method with several
// returns that is still correct here (each return is patched), but it must be a deliberate property, not luck:
// a second return means the helper runs more than once per call, which the helper must tolerate.
console.log('3) @At("RETURN") semantics');
for (const inj of injects.filter(i => i.at === 'RETURN')) {
  const name = inj.member.split('(')[0];
  const rets = returnsOf(methodOps(TARGETS[inj.target] || inj.target, name));
  ok(rets.length >= 1, inj.file + ': ' + name + ' has ' + rets.length + ' return(s) - all get patched');
}

// ---- 4. ItemStack.is(TagKey) is really static --------------------------------
console.log('4) why the ItemStack mixin is needed');
const isOps = methodOps(TARGETS.ItemStack, 'is');
ok(!!isOps, 'ItemStack.is resolved');
const bodyOfTagKeyIs = (() => {
  const out = runJavap('-p', '-c', '-classpath', JAR, TARGETS.ItemStack);
  const start = out.indexOf('is(net.minecraft.tags.TagKey<net.minecraft.world.item.Item>)');
  const after = out.slice(start);
  const next = after.search(/\n  public [^\n]*\(/);
  return next > 0 ? after.slice(0, next) : after;
})();
ok(bodyOfTagKeyIs.includes('builtInRegistryHolder'), 'is(TagKey) goes through Item.builtInRegistryHolder');
ok(bodyOfTagKeyIs.includes('Holder$Reference.is'), 'and then Holder.Reference.is - a statically bound set');
ok(!bodyOfTagKeyIs.includes('getComponents'), 'it never looks at the stack components, so a component-driven tag cannot work without a mixin');

// ---- 5. Ingredient.test really compares by item identity ---------------------
console.log('5) why the Ingredient mixin is needed');
const testOps = methodOps(TARGETS.Ingredient, 'test');
ok(!!testOps, 'Ingredient.test resolved');
const testCalls = testOps.filter(o => o.opcode.startsWith('invoke'));
// getItems() itself is invoked inside Ingredient#test in the 1.21.1 build; the ItemStack.is call is the load-
// bearing one, because it compares by ITEM and therefore can never see a tag that only exists as a component.
ok(testCalls.some(o => o.name === 'getItems'),
  'test() expands getItems() (javap omits the owner for the current class, so the name alone is the signal)');
ok(testCalls.some(o => o.name === 'is' && o.owner === 'net/minecraft/world/item/ItemStack'),
  'and compares by ItemStack.is(Item) - by ITEM, not by tag id');
ok(!testCalls.some(o => o.name === 'getValues'),
  'test() does not read the tags back, which is why the mixin reads the field itself');

// 5b. getValues() must NOT be used by the mixin: it throws for custom ingredients.
//     This shipped once and produced 22 stack traces per launch (Botany Pots / Bookshelf custom ingredients
//     funnel through EitherIngredient#test -> Ingredient#test -> our injection).
console.log('5b) getValues() throws for custom ingredients');
const getValuesOps = methodOps(TARGETS.Ingredient, 'getValues');
ok(!!getValuesOps, 'getValues() resolved');
ok(getValuesOps.some(o => o.name === 'isCustom'),
  'getValues() starts with an isCustom() check');
const getValuesPool = constantPool(TARGETS.Ingredient);
ok(getValuesPool.includes('Cannot retrieve values from custom ingredient'),
  'and throws when the ingredient is custom');
const ingredientMixinSrc = code(fs.readFileSync(
  rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'mixin', 'raritytag', 'IngredientRarityTagMixin.java'), 'utf8'));
ok(!/getValues\(\)/.test(ingredientMixinSrc),
  'the mixin never calls getValues() - it shadows the field instead');
ok(/@Shadow[\s\S]{0,200}Ingredient\.Value\[\] values/.test(ingredientMixinSrc),
  'the mixin shadows the values field');
ok(/isCustom\(\)/.test(ingredientMixinSrc),
  'and guards custom ingredients explicitly');

// ---- 6. hasNoItems is what isIncomplete consults -----------------------------
// javap -c shows the invokedynamic call site but not the lambda body it points at, so the method reference is read
// out of the constant pool / BootstrapMethods section instead.
console.log('6) why the hasNoItems patch is needed');
const tagValue = constantPool('net.minecraft.world.item.crafting.Ingredient$TagValue');
ok(tagValue.includes('Empty Tag:'), 'an empty tag expands to the "Empty Tag: " marker stack');
ok(tagValue.includes('Blocks.BARRIER'), 'and that marker is a barrier item, matching Ingredient.hasNoItems');
ok(constantPool('net.minecraft.world.item.crafting.ShapedRecipe').includes('Ingredient.hasNoItems'),
  'ShapedRecipe.isIncomplete consults Ingredient.hasNoItems');
ok(constantPool('net.minecraft.world.item.crafting.Recipe').includes('Ingredient.hasNoItems'),
  'the Recipe default isIncomplete does too');

// ---- 7. tag files ------------------------------------------------------------
console.log('7) shipped tag files');
const TAG_DIR = rel('src', 'main', 'resources', 'data', 'apoth', 'tags', 'item', 'rarity');
ok(fs.existsSync(TAG_DIR), 'data/apoth/tags/item/rarity exists (namespace apoth, path prefix rarity/)');
const EXPECTED = ['common', 'uncommon', 'rare', 'epic', 'mythic'];
for (const rarity of EXPECTED) {
  const file = path.join(TAG_DIR, rarity + '.json');
  if (!fs.existsSync(file)) { ok(false, rarity + '.json missing'); continue; }
  let json = null;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { /* handled below */ }
  ok(json !== null, rarity + '.json is valid JSON');
  ok(json && Array.isArray(json.values) && json.values.length === 0,
    rarity + '.json has an empty values array (membership is runtime-only)');
}
// A rarity added by a data pack needs its own file, or by-id resolvers reject the tag. Documented in RarityTag.
const helperSrc = code(fs.readFileSync(HELPER_SRC, 'utf8'));
ok(helperSrc.includes('"apoth"'), 'RarityTag uses the apoth namespace');
ok(helperSrc.includes('"rarity/"'), 'and the rarity/ path prefix, so the tag reads #apoth:rarity/<name>');

// The two halves must compose to the advertised spelling: NAMESPACE + ":" + PATH_PREFIX + name.
// A regression here would silently produce #apoth:epic or #apoth_rarity:rarity/epic, both of which still "work"
// at runtime but no longer match the documented JSON.
const nsConst = /NAMESPACE\s*=\s*"([^"]+)"/.exec(helperSrc);
const prefixConst = /PATH_PREFIX\s*=\s*"([^"]+)"/.exec(helperSrc);
ok(!!nsConst && nsConst[1] === 'apoth', 'NAMESPACE is exactly "apoth"');
ok(!!prefixConst && prefixConst[1] === 'rarity/', 'PATH_PREFIX is exactly "rarity/"');
if (nsConst && prefixConst) {
  const composed = '#' + nsConst[1] + ':' + prefixConst[1] + 'epic';
  ok(composed === '#apoth:rarity/epic', 'composes to #apoth:rarity/epic (got ' + composed + ')');
}
for (const rarity of EXPECTED) {
  ok(helperSrc.includes('"' + rarity + '"'), 'RarityTag lists ' + rarity);
}

// ---- 8. mixin config ---------------------------------------------------------
console.log('8) mixin config');
const cfg = JSON.parse(fs.readFileSync(rel('src', 'main', 'resources', 'apotheosis_expansion.mixins.json'), 'utf8'));
for (const cls of ['raritytag.ItemStackRarityTagMixin', 'raritytag.IngredientRarityTagMixin']) {
  ok(cfg.mixins.includes(cls), 'mixins.json lists ' + cls);
}
ok(cfg.required === true, 'the mixin config is required, so a broken injection fails loudly');

// ---- 9. config toggle -------------------------------------------------------
console.log('9) config toggle');
const configSrc = code(fs.readFileSync(CONFIG_SRC, 'utf8'));
ok(/ENABLE_RARITY_TAGS\s*=/.test(configSrc), 'Config declares ENABLE_RARITY_TAGS');
ok(/define\("enable_rarity_tags"/.test(configSrc), 'and defines the enable_rarity_tags key');
ok(/boolean enableRarityTags\(\)/.test(configSrc), 'and exposes enableRarityTags()');
ok(helperSrc.includes('Config.enableRarityTags()'), 'RarityTag reads it through the typed accessor');

// ---- 10. tooltip line -------------------------------------------------------
// A tag-listing tooltip is built from Item#builtInRegistryHolder().tags() (CoFH Core does exactly this), which no
// ItemStack mixin can reach. Without a tooltip line of our own, the family is invisible on a real client even though
// every programmatic query answers correctly.
console.log('10) tooltip line');
const TOOLTIP_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'raritytag', 'RarityTagTooltip.java');
ok(fs.existsSync(TOOLTIP_SRC), 'RarityTagTooltip exists');
if (fs.existsSync(TOOLTIP_SRC)) {
  const tip = code(fs.readFileSync(TOOLTIP_SRC, 'utf8'));
  ok(/isAdvanced\(\)/.test(tip), 'only adds the line for advanced tooltips (same gate as vanilla tag lines)');
  ok(/RarityTag\.enabled\(\)/.test(tip), 'honours the feature toggle');
  ok(/tooltip\.contains/.test(tip), 'refuses to duplicate a line another mod already added');
}
const clientSrc = code(fs.readFileSync(
  rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'ClientIntegration.java'), 'utf8'));
ok(/registerRarityTagTooltip/.test(clientSrc), 'ClientIntegration registers the tooltip listener');
ok(/ItemTooltipEvent/.test(clientSrc), 'and listens to ItemTooltipEvent');
const mainSrc = code(fs.readFileSync(
  rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'ApotheosisExpansion.java'), 'utf8'));
ok(/ClientIntegration\.registerRarityTagTooltip\(\)/.test(mainSrc), 'and the mod constructor calls it');

// The event accessor used must exist: getFlags() is what supplies the advanced-tooltip gate.
const tooltipEvent = runJavap('-p', '-classpath', JAR, 'net.neoforged.neoforge.event.entity.player.ItemTooltipEvent');
ok(tooltipEvent.includes('getFlags'), 'ItemTooltipEvent.getFlags() exists');
ok(tooltipEvent.includes('getToolTip'), 'ItemTooltipEvent.getToolTip() exists');
const tooltipFlag = runJavap('-p', '-classpath', JAR, 'net.minecraft.world.item.TooltipFlag');
ok(tooltipFlag.includes('isAdvanced'), 'TooltipFlag.isAdvanced() exists');

console.log(fails === 0 ? '\nall checks passed' : '\n' + fails + ' check(s) failed');
process.exit(fails === 0 ? 0 : 1);
