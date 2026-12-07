// Statically verifies that the rarity-tag line really lands inside CoFH Core's "Item Tags" block.
//
// This feature is unusually hard to validate without launching the game: it depends on the exact shape of another
// mod's tooltip code and on an element order that only exists at render time. Every assumption the merge makes is
// therefore pinned against CoFH's real bytecode:
//
//   1. the mods directory is readable, and CoFH's handler class resolves
//   2. the handler is still a public static @SubscribeEvent method on ItemTooltipEvent
//   3. the block header is the translatable "info.cofh.item_tags", added in GRAY
//   4. each tag entry is "  " + TagKey.toString(), in DARK_GRAY - the "  #..." shape the merge looks for
//   5. the block is built in ItemTooltipEvent, not in GatherComponents (why a second listener is needed)
//   6. entries go through List.add(Object) only, with no insertion point to hook
//   7. NeoForge's GatherComponents hands over a mutable element list plus the stack, with no copy in between
//   8. our sources agree: move instead of copy, match by translation key, wired to both events behind isClient()
//
// Usage: node build/verify_cofh_rarity_tag.js
// A missing CoFH Core makes the runtime behaviour a documented no-op, so sections 1-6 are SKIPped instead of failed.
// Section 7-8 are checked unconditionally, because they are about our own code and the NeoForge contract.
const { javap, mcJar, rel, check } = require('./lib_paths');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

let fails = 0;
const ok = (state, message) => { if (!check(state, message)) fails++; };
const skip = (message) => console.log('  SKIP ' + message);

const JAVA = javap();
const MC_JAR = mcJar();
const MODS_DIR = process.env.MC_MODS_DIR || 'F:/MC Launcher/.minecraft/versions/1.21.1/mods';

const runJavap = (...args) =>
  execFileSync(JAVA, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const RARITY_DIR = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'raritytag');
const BLOCK_SRC = path.join(RARITY_DIR, 'CoFHItemTagBlock.java');
const TOOLTIP_SRC = path.join(RARITY_DIR, 'RarityTagTooltip.java');
const CLIENT_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'ClientIntegration.java');
const MAIN_SRC = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'ApotheosisExpansion.java');

/** Strips comments but keeps string literals; see java_lexer.js for why a regex cannot do both. */
const { stripComments: code } = require('./java_lexer');

/** Newest CoFH Core jar in the mods directory, or null. */
function findCoFH() {
  if (!fs.existsSync(MODS_DIR)) return null;
  const hit = fs.readdirSync(MODS_DIR)
    .filter(f => /\.jar$/i.test(f) && f.toLowerCase().startsWith('cofh_core'))
    .sort()
    .pop();
  return hit ? path.join(MODS_DIR, hit) : null;
}

/**
 * Body of one method, as `javap -c` prints it.
 * Anchored on a declaration line so a call site mentioning the name cannot be picked up by accident.
 */
function methodBody(classPath, className, methodName) {
  const out = runJavap('-p', '-c', '-classpath', classPath, className);
  const start = out.search(new RegExp('^  (?:public|protected|private|static|final)[^\\n]*\\b' + methodName + '\\(', 'm'));
  if (start < 0) return null;
  const after = out.slice(start);
  const next = after.slice(1).search(/\n  (?:public|protected|private|static|final)[^\n]*\(/);
  return next > 0 ? after.slice(0, next + 1) : after;
}

/** Utf8 pool entries of a class, in index order. */
function constantStrings(classPath, className) {
  return runJavap('-v', '-p', '-classpath', classPath, className)
    .split(/\r?\n/)
    .map(line => line.match(/^\s+#\d+ = Utf8\s+(.*)$/))
    .filter(Boolean)
    .map(m => m[1]);
}

/**
 * One text entry out of a jar, or null when it cannot be read.
 * Uses the JDK's own jar tool, which ships next to javap and needs no extra dependency.
 */
function jarEntry(jarPath, entryName) {
  const jarTool = JAVA.replace(/javap(\.exe)?$/i, process.platform === 'win32' ? 'jar.exe' : 'jar');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cofh-lang-'));
  try {
    execFileSync(jarTool, ['xf', jarPath, entryName], { cwd: tmp, stdio: 'ignore' });
    const file = path.join(tmp, entryName);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  }
  catch {
    return null;
  }
  finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const COFH = findCoFH();
console.log('CoFH Core jar: ' + (COFH || '(none in ' + MODS_DIR + ')'));

if (COFH) {
  const CLASS = 'cofh.core.client.event.CoreClientEvents';

  // ---- 1. presence ---------------------------------------------------------------
  console.log('1) CoFH presence');
  ok(fs.existsSync(MODS_DIR), 'mods directory exists (' + MODS_DIR + ')');
  let resolves = true;
  try { runJavap('-p', '-classpath', COFH, CLASS); }
  catch { resolves = false; }
  ok(resolves, CLASS + ' resolves in ' + path.basename(COFH));
  if (!resolves) {
    skip('remaining CoFH checks need a readable CoreClientEvents');
  }
  else {
    const verbose = runJavap('-v', '-p', '-classpath', COFH, CLASS);
    const handler = methodBody(COFH, CLASS, 'handleItemTooltipEvent');

    // ---- 2. the handler ---------------------------------------------------------
    console.log('2) tooltip handler');
    ok(!!handler, 'handleItemTooltipEvent exists');
    ok(!!handler && handler.includes('ItemTooltipEvent.getToolTip'),
      'it edits ItemTooltipEvent.getToolTip() - the pre-render tooltip text');
    ok(!!handler && handler.includes('getFlags'),
      'and gates on TooltipFlag, so it only shows with Ctrl / advanced tooltips');
    // A @SubscribeEvent method is public static; an override would be an instance method.
    const handlerDecl = verbose.slice(verbose.indexOf('public static void handleItemTooltipEvent'));
    ok(handlerDecl.startsWith('public static void handleItemTooltipEvent')
      && /flags: \(0x0009\) ACC_PUBLIC, ACC_STATIC/.test(handlerDecl),
      'it is public static (a bus listener, not an override)');

    // ---- 3. the header ----------------------------------------------------------
    console.log('3) block header');
    const pool = constantStrings(COFH, CLASS);
    ok(pool.includes('info.cofh.item_tags'),
      'the class references the translatable key info.cofh.item_tags');
    ok(!!handler && handler.includes('String           // info.cofh.item_tags')
      || (!!handler && /ldc.*info\.cofh\.item_tags/.test(handler)),
      'the header is that literal string, resolved through StringHelper.getTextComponent');
    ok(!!handler && handler.includes('ChatFormatting.GRAY'), 'the header is GRAY');

    // The key must also be translated. StringHelper.getTextComponent falls back to Component.literal(rawKey) when the
    // lang entry is missing, and a literal is NOT a TranslatableContents - the merge would then never find the header
    // and the line would silently stay outside the block. That makes this a real failure mode, not a formality.
    for (const lang of ['en_us', 'zh_cn']) {
      const json = jarEntry(COFH, 'assets/cofh_core/lang/' + lang + '.json');
      ok(json !== null, 'lang ' + lang + '.json is readable from the jar');
      let parsed = null;
      try { parsed = json === null ? null : JSON.parse(json); } catch { /* reported next */ }
      const value = parsed && parsed['info.cofh.item_tags'];
      ok(typeof value === 'string',
        lang + ' translates info.cofh.item_tags' + (typeof value === 'string' ? ' ("' + value + '")' : ''));
    }

    // ---- 4. entry shape ---------------------------------------------------------
    console.log('4) entry shape');
    // The entry text is built inside the forEach lambdas, not in the handler body itself, so these are read off the
    // whole class dump rather than off `handler`.
    ok(!!handler && handler.includes('Collectors.toSet'),
      'the ids come from a Set collected off Holder.Reference.tags() (statically bound)');
    ok(/TagKey\.location:/.test(verbose), 'each entry text is built from TagKey.location()');
    ok(/ChatFormatting\.DARK_GRAY/.test(verbose), 'entries are coloured DARK_GRAY');
    ok(/ChatFormatting\.GRAY/.test(verbose) && /ChatFormatting\.DARK_GRAY/.test(verbose),
      'headers and entries use two different colours, so the two are distinguishable at render time');
    // The indent is a StringConcatFactory recipe: "  \u0001" means "two spaces then the argument".
    const bootstrap = verbose.slice(verbose.indexOf('BootstrapMethods:'));
    ok(/\/\/   \\u0001/.test(bootstrap) || /makeConcatWithConstants[\s\S]{0,200}   \\u0001/.test(bootstrap),
      'a concat recipe is "  " + argument, so entries are indented by two spaces');
    // THE load-bearing detail: there is no '#' in that recipe. CoFH prints "  namespace:path", while vanilla's own
    // advanced-tooltip lines print "#namespace:path". Assuming the hash would make every entry test fail at runtime and
    // the line would silently stay outside the block - the exact bug this assertion exists to prevent.
    ok(!/\/\/ #\\u0001|\/\/ # /.test(bootstrap),
      'the recipe contains no "#": CoFH spellings have no hash, unlike vanilla tag lines');
    ok(!pool.includes('#'),
      'and the "#" is not a literal of its own anywhere in the class');
    ok(pool.length > 0, 'constant pool readable (' + pool.length + ' Utf8 entries)');

    // ---- 5. not in GatherComponents ---------------------------------------------
    console.log('5) why a second listener is required');
    const render = methodBody(COFH, CLASS, 'handleRenderTooltipEvent');
    ok(!!render, 'handleRenderTooltipEvent exists (the GatherComponents listener)');
    ok(!!render && !render.includes('info.cofh.item_tags'),
      'it never adds the tag block, so the block is already final by the time we see the list');
    ok(/INVIS_STYLE/.test(verbose),
      'it only strips INVIS_STYLE siblings from the title line, which is unrelated to tags');

    // ---- 6. no insertion point --------------------------------------------------
    console.log('6) no insertion point to hook');
    ok(!!handler && handler.includes('List.add:(Ljava/lang/Object;)Z'),
      'entries are added through List.add(Object)');
    // List.add(int, Object) DOES appear in the class - for the item-description line at index 1 - so the check is
    // scoped to the tag block: between the item_tags header and the end of the method, only add(Object) is used.
    const itemTagsRegion = (() => {
      const at = (handler || '').indexOf('info.cofh.item_tags');
      return at < 0 ? '' : handler.slice(at);
    })();
    ok(itemTagsRegion.includes('List.add:(Ljava/lang/Object;)Z'),
      'the tag entries themselves go through add(Object)');
    ok(!itemTagsRegion.includes('List.add:(ILjava/lang/Object;)V'),
      'and never through add(int, Object), so no entry has an index to position at');
    ok(!!handler && handler.includes('Stream.forEach'),
      'the whole set is streamed in one go, so there is no per-entry code to patch');
  }
}
else {
  console.log('CoFH Core is not installed here: the feature is a documented no-op at runtime,');
  console.log('so sections 1-6 are skipped. Sections 7-8 still check our sources against NeoForge.');
  skip('sections 1-6 need cofh_core (set MC_MODS_DIR, or install CoFH Core)');
}

// ---- 7. the NeoForge contract -----------------------------------------------------
console.log('7) GatherComponents contract');
const GC = 'net.neoforged.neoforge.client.event.RenderTooltipEvent$GatherComponents';
let gcApi = '';
try { gcApi = runJavap('-p', '-classpath', MC_JAR, GC); }
catch { gcApi = ''; }
ok(!!gcApi, GC + ' resolves');
ok(/getTooltipElements\(\);/.test(gcApi), 'exposes getTooltipElements()');
// javap prints the full generic signature; only the element type matters to the merge.
ok(/Either<net\.minecraft\.network\.chat\.FormattedText, net\.minecraft\.world\.inventory\.tooltip\.TooltipComponent>/
  .test(gcApi), 'typed as List<Either<FormattedText, TooltipComponent>> (the type the merge operates on)');
ok(gcApi.includes('getItemStack'),
  'and carries the ItemStack, so the merge needs no state cached between frames');

// In-place reordering is only possible because the event's list is the one that gets rendered. CoFH itself calls
// List.set(0, ...) on it, which is proof the list is mutable rather than a defensive copy.
const hooks = (() => {
  try { return runJavap('-p', '-c', '-classpath', MC_JAR, 'net.neoforged.neoforge.client.ClientHooks'); }
  catch { return ''; }
})();
ok(hooks.includes('GatherComponents.isCanceled'), 'ClientHooks honours isCanceled after posting the event');
ok(hooks.includes('GatherComponents.getTooltipElements'),
  'and reads the elements straight off the event, with no copy in between');
ok(hooks.includes('GatherComponents.setMaxWidth') || hooks.includes('getMaxWidth'),
  'the event also carries the width, i.e. it is the render-time stage, not the text-building one');

// ---- 8. our sources ---------------------------------------------------------------
console.log('8) our implementation');
ok(fs.existsSync(BLOCK_SRC), 'CoFHItemTagBlock exists');
const block = code(fs.readFileSync(BLOCK_SRC, 'utf8'));
const tooltip = code(fs.readFileSync(TOOLTIP_SRC, 'utf8'));
const client = code(fs.readFileSync(CLIENT_SRC, 'utf8'));
const main = code(fs.readFileSync(MAIN_SRC, 'utf8'));

// The whole point: move, never copy. Inserting while the appended line survives is how a tag shows up twice.
ok(/elements\.remove\(/.test(block), 'the merge removes the appended line before inserting the block copy');
ok(/elements\.add\(/.test(block), 'and inserts exactly one replacement');
ok(!/elements\.add\(elements\.size\(\)/.test(block), 'nothing is appended at the end (that would duplicate the line)');

// Matching by translation key, never by rendered words: the words change per language.
ok(block.includes('"info.cofh.item_tags"'), 'the block header is matched by its translation key');
ok(/TranslatableContents/.test(block), 'read through TranslatableContents');
ok(!/Item Tags"|物品标签"/.test(block), 'never by comparing the rendered words (language dependent)');

// Entry shape must be the one CoFH actually emits: an indent plus the colour, and NOT a hard-coded '#'.
ok(/INDENT\s*=\s*" {2}"/.test(block), 'entries are recognised by the same two-space indent CoFH uses');
ok(/ChatFormatting\.DARK_GRAY/.test(block), 'and by the DARK_GRAY colour CoFH gives entries');
ok(!/ENTRY_MARK\s*=\s*INDENT\s*\+/.test(block),
  'no "  #" entry mark is assumed: CoFH prints "  namespace:path" with no hash');
ok(/hashedEntries\(/.test(block) && /stripHash\(/.test(block),
  'the inserted line copies the block\'s actual spelling (hashed or not) instead of imposing one');
ok(/blockHas\(/.test(block), 'a block that already lists the rarity is detected');
ok(/if \(blockHas\([\s\S]{0,200}elements\.remove\(own\)/.test(block),
  'and then the appended copy is removed rather than kept alongside it');

// Insertion point: end of the block, recomputed after the removal shifted the indices.
ok(/elements\.add\(own < end \? end - 1 : end/.test(block),
  'the line is inserted at the end of the block, adjusted for the removal that shifted it');
ok(/own > header && own < end/.test(block),
  'a line already inside the block is left alone, so merging twice cannot stack copies');

// Absence tolerance: no CoFH, toggle off, no Ctrl, no rarity - all no-ops, never exceptions.
ok(!/throw new/.test(block), 'no path throws: a CoFH change must not break the tooltip');
ok(/elements == null \|\| elements\.size\(\) < 2/.test(block), 'a tooltip too short to hold a block is skipped early');
ok(/header < 0\) \{[\s\S]{0,400}return;/.test(block), 'a missing block leaves the line where it was');

// One source of truth for the line's text.
ok(/static String lineText\(ItemStack stack\)/.test(tooltip), 'RarityTagTooltip exposes the text it appends');
ok(/RarityTagTooltip\.lineText\(/.test(block), 'and the merge reads it from there instead of rebuilding it');
ok(/RarityTag\.enabled\(\)/.test(tooltip), 'the feature toggle is still honoured');
ok(/flag\.isAdvanced\(\)/.test(tooltip), 'and advanced tooltips are still required');

// Wiring: both stages, both LOW, behind the client gate.
ok(/@SubscribeEvent\(priority = EventPriority\.LOW\)[\s\S]{0,200}onTooltip\(ItemTooltipEvent event\)/.test(client),
  'ClientIntegration listens to ItemTooltipEvent at LOW (the line is added there)');
ok(/@SubscribeEvent\(priority = EventPriority\.LOW\)[\s\S]{0,200}onGatherComponents\(RenderTooltipEvent\.GatherComponents event\)/.test(client),
  'and to GatherComponents at LOW (the line is positioned there)');
ok(/CoFHItemTagBlock\.merge\(/.test(client), 'which is where the merge runs');
ok(/static void registerRarityTagTooltip\(\)[\s\S]*CoFHItemTagBlock\.merge/.test(client),
  'both listeners live in registerRarityTagTooltip, so one call wires the feature');
ok(/FMLEnvironment\.dist\.isClient\(\)[\s\S]{0,600}registerRarityTagTooltip/.test(main),
  'registration stays behind the isClient() gate (GatherComponents is a client-only type)');

console.log(fails === 0 ? '\nall checks passed' : '\n' + fails + ' check(s) failed');
process.exit(fails === 0 ? 0 : 1);
