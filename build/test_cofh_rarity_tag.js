// Behavioural test for CoFHItemTagBlock.merge - the index arithmetic that static checks cannot prove.
//
// The merge runs on a real List<Either<FormattedText, TooltipComponent>> at render time, so its failure modes are silent:
// an off-by-one leaves the line one slot away from the block, and a copy instead of a move shows the tag twice. Neither
// crashes anything, so neither would be noticed without a test.
//
// The merge's own source is compiled unchanged against minimal stand-ins for the four type families it touches
// (Component / FormattedText / Style / TextColor / TranslatableContents, Either, TooltipComponent, ItemStack), so the
// logic under test is the shipped logic. The stand-ins are 20 lines each and implement only what the merge reads.
//
// Cases:
//   1. happy path: the line moves from the end into the block
//   2. a line already inside the block is untouched (idempotent)
//   3. no block on screen: the line stays where it was
//   4. no line to move (toggle off / no rarity / not advanced): list unchanged
//   5. block at index 0 with the line above it (the index shift after removal)
//   6. the line lands after the LAST entry, not in the middle
//   7. a TooltipComponent inside the block does not confuse the matcher
//   8. empty / single-element lists are no-ops rather than exceptions
//
// Usage: node build/test_cofh_rarity_tag.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { rel } = require('./lib_paths');

let fails = 0;
const ok = (state, message) => {
  console.log((state ? '  PASS ' : '  FAIL ') + message);
  if (!state) fails++;
};

/** JDK 21 javac, same lookup compile.js uses. */
function findJavac() {
  const candidates = [
    process.env.JAVAC,
    'C:/Program Files/Eclipse Adoptium/jdk-21.0.11.10-hotspot/bin/javac.exe',
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'javac.exe'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (/javac\s+21/.test(execFileSync(candidate, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))) {
        return candidate;
      }
    }
    catch { /* try the next candidate */ }
  }
  throw new Error('No javac 21 found. Set JAVAC to a JDK 21 javac.');
}

const JAVAC = findJavac();
const JAVA = JAVAC.replace(/javac(\.exe)?$/i, process.platform === 'win32' ? 'java.exe' : 'java');

// ---------------------------------------------------------------------------------------------------------------
// Stand-ins. Each mirrors only the members the merge touches; anything else on the real class is irrelevant to it.
// ---------------------------------------------------------------------------------------------------------------
const STUBS = {

  'net/minecraft/ChatFormatting.java': `
package net.minecraft;

public enum ChatFormatting {
    GRAY, DARK_GRAY;
}`,

  'net/minecraft/network/chat/TextColor.java': `
package net.minecraft.network.chat;

import net.minecraft.ChatFormatting;

public final class TextColor {
    private final ChatFormatting source;
    private TextColor(ChatFormatting source) { this.source = source; }
    public static TextColor fromLegacyFormat(ChatFormatting formatting) { return new TextColor(formatting); }
    @Override public boolean equals(Object other) {
        return other instanceof TextColor c && c.source == source;
    }
    @Override public int hashCode() { return source.hashCode(); }
}`,

  'net/minecraft/network/chat/Style.java': `
package net.minecraft.network.chat;

import net.minecraft.ChatFormatting;

public final class Style {
    private final TextColor color;
    private Style(TextColor color) { this.color = color; }
    public static Style withColor(ChatFormatting formatting) {
        return new Style(TextColor.fromLegacyFormat(formatting));
    }
    public TextColor getColor() { return color; }
}`,

  'net/minecraft/network/chat/ComponentContents.java': `
package net.minecraft.network.chat;

public interface ComponentContents {
}`,

  'net/minecraft/network/chat/contents/TranslatableContents.java': `
package net.minecraft.network.chat.contents;

import net.minecraft.network.chat.ComponentContents;

public final class TranslatableContents implements ComponentContents {
    private final String key;
    public TranslatableContents(String key) { this.key = key; }
    public String getKey() { return key; }
}`,

  'net/minecraft/network/chat/FormattedText.java': `
package net.minecraft.network.chat;

public interface FormattedText {
}`,

  'net/minecraft/network/chat/Component.java': `
package net.minecraft.network.chat;

public class Component implements FormattedText {
    private final String text;
    private final ComponentContents contents;
    // Mutable, because the merge's entry test reads the colour set by withStyle().
    private Style style;

    protected Component(String text, Style style, ComponentContents contents) {
        this.text = text;
        this.style = style;
        this.contents = contents;
    }

    public static MutableComponent literal(String text) {
        return MutableComponent.plain(text);
    }

    public static MutableComponent translatable(String key) {
        return MutableComponent.translatableKey(key);
    }

    public String getString() { return text; }
    public Style getStyle() { return style; }
    public ComponentContents getContents() { return contents; }

    /** The only mutator the merge relies on: restyling a line to match its neighbours. */
    public MutableComponent withStyle(net.minecraft.ChatFormatting formatting) {
        this.style = Style.withColor(formatting);
        return (MutableComponent) this;
    }
}`,

  'net/minecraft/network/chat/MutableComponent.java': `
package net.minecraft.network.chat;

import net.minecraft.ChatFormatting;
import net.minecraft.network.chat.contents.TranslatableContents;

public class MutableComponent extends Component {

    private MutableComponent(String text, Style style, ComponentContents contents) {
        super(text, style, contents);
    }

    static MutableComponent plain(String text) {
        // Literals default to DARK_GRAY because that is the colour of every tag entry CoFH emits and of the line
        // RarityTagTooltip appends - the two shapes the merge's entry test distinguishes.
        return new MutableComponent(text, Style.withColor(ChatFormatting.DARK_GRAY), EMPTY);
    }

    static MutableComponent translatableKey(String key) {
        // The header is GRAY in CoFH, which is one half of how a header is told apart from its entries.
        return new MutableComponent(key, Style.withColor(ChatFormatting.GRAY), new TranslatableContents(key));
    }

    private static final ComponentContents EMPTY = new ComponentContents() {};
}`,

  'harness/Either.java': `
package harness;

import java.util.Optional;

/** Stand-in for com.mojang.datafixers.util.Either: only left() is read by the merge. */
final class Either<L, R> {
    private final L left;
    private final R right;
    private Either(L left, R right) { this.left = left; this.right = right; }
    static <L, R> Either<L, R> left(L value) { return new Either<>(value, null); }
    static <L, R> Either<L, R> right(R value) { return new Either<>(null, value); }
    Optional<L> left() { return Optional.ofNullable(left); }
}`,

  'harness/TooltipComponent.java': `
package harness;

/** Stand-in: the merge only ever reports this as "not a Component". */
final class TooltipComponent {
}`,

  'harness/ItemStack.java': `
package harness;

/** Stand-in: the merge only asks lineText() for the text. */
final class ItemStack {
    private final String rarity;
    ItemStack(String rarity) { this.rarity = rarity; }
    String rarity() { return rarity; }
}`,

  'harness/RarityTagTooltip.java': `
package harness;

/** Stand-in for RarityTagTooltip.lineText: same contract, null meaning "no line". */
final class RarityTagTooltip {
    static String lineText(ItemStack stack) { return stack == null ? null : stack.rarity(); }
}`,
};

/** The driver: builds tooltips out of sentinels and asserts the merged text. */
const DRIVER = `
package harness;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FormattedText;

public final class Driver {

    static int fails;

    /**
     * Tooltip from sentinels:
     *   "L:text" -> a plain component
     *   "H:key"  -> a translatable component
     *   "<tip>"  -> a TooltipComponent element
     */
    static List<Either<FormattedText, TooltipComponent>> list(Object... parts) {
        List<Either<FormattedText, TooltipComponent>> out = new ArrayList<>();
        for (Object part : parts) {
            String s = (String) part;
            if (s.equals("<tip>")) {
                out.add(Either.right(new TooltipComponent()));
            }
            else if (s.startsWith("L:")) {
                out.add(Either.left(Component.literal(s.substring(2))));
            }
            else if (s.startsWith("H:")) {
                out.add(Either.left(Component.translatable(s.substring(2))));
            }
            else {
                throw new IllegalArgumentException("unsigned sentinel: " + s);
            }
        }
        return out;
    }

    /**
     * Renders the list back into sentinel form, so an expectation reads like the input that produced it.
     * A translatable component keeps its "H:" marker: whether the header is still recognized as translatable is
     * exactly what several cases are about.
     */
    static List<String> texts(List<Either<FormattedText, TooltipComponent>> elements) {
        List<String> out = new ArrayList<>();
        for (Either<FormattedText, TooltipComponent> element : elements) {
            Optional<FormattedText> left = element.left();
            if (left.isPresent() && left.get() instanceof Component c) {
                boolean translatable = c.getContents() instanceof net.minecraft.network.chat.contents.TranslatableContents;
                out.add((translatable ? "H:" : "L:") + c.getString());
            }
            else {
                out.add("<tip>");
            }
        }
        return out;
    }

    static void check(String name, List<Either<FormattedText, TooltipComponent>> elements,
                      String rarity, String expected) {
        CoFHItemTagBlock.merge(elements, new ItemStack(rarity));
        String actual = String.join(" | ", texts(elements));
        boolean pass = actual.equals(expected);
        System.out.println((pass ? "  PASS " : "  FAIL ") + name);
        if (!pass) {
            System.out.println("        expected: " + expected);
            System.out.println("        actual  : " + actual);
            fails++;
        }
    }

    public static void main(String[] args) {
        // CoFH 11.0.2.0 spellings: entries are "  namespace:path" with NO '#', header is the translatable key.
        check("moves the line to the end of the block (CoFH spelling, no hash)",
            list("L:Diamond Sword", "H:info.cofh.item_tags",
                 "L:  c:tools", "L:  minecraft:enchantable/durability", "L:#apoth:rarity/epic"),
            "#apoth:rarity/epic",
            "L:Diamond Sword | H:info.cofh.item_tags | L:  c:tools"
                + " | L:  minecraft:enchantable/durability | L:  apoth:rarity/epic");

        // Vanilla-style entries DO carry '#'. The inserted line must copy that shape, not impose CoFH's.
        check("follows a hashed block's spelling when its entries use '#'",
            list("L:Diamond Sword", "H:info.cofh.item_tags",
                 "L:  #c:tools", "L:#apoth:rarity/epic"),
            "#apoth:rarity/epic",
            "L:Diamond Sword | H:info.cofh.item_tags | L:  #c:tools | L:  #apoth:rarity/epic");

        check("drops the appended copy when the block already lists that rarity",
            list("L:Diamond Sword", "H:info.cofh.item_tags", "L:  c:tools",
                 "L:  apoth:rarity/epic", "L:#apoth:rarity/epic"),
            "#apoth:rarity/epic",
            "L:Diamond Sword | H:info.cofh.item_tags | L:  c:tools | L:  apoth:rarity/epic");

        check("leaves the line alone when CoFH shows no block",
            list("L:Diamond Sword", "L:#apoth:rarity/epic"),
            "#apoth:rarity/epic",
            "L:Diamond Sword | L:#apoth:rarity/epic");

        check("is a no-op when the stack has no rarity",
            list("L:Diamond Sword", "H:info.cofh.item_tags", "L:  c:tools"),
            null,
            "L:Diamond Sword | H:info.cofh.item_tags | L:  c:tools");

        check("handles a block at index 0 with the line above it",
            list("L:#apoth:rarity/epic", "H:info.cofh.item_tags", "L:  c:tools"),
            "#apoth:rarity/epic",
            "H:info.cofh.item_tags | L:  c:tools | L:  apoth:rarity/epic");

        check("lands after the last entry, not the first",
            list("H:info.cofh.item_tags", "L:  a:a", "L:  b:b", "L:  c:c",
                 "L:#apoth:rarity/epic", "L:other line"),
            "#apoth:rarity/epic",
            "H:info.cofh.item_tags | L:  a:a | L:  b:b | L:  c:c"
                + " | L:  apoth:rarity/epic | L:other line");

        check("stops at a non-text element inside the block",
            list("H:info.cofh.item_tags", "L:  a:a", "<tip>", "L:#apoth:rarity/epic"),
            "#apoth:rarity/epic",
            "H:info.cofh.item_tags | L:  a:a | L:  apoth:rarity/epic | <tip>");

        // A second block header ends the first block, so the line must not be pushed past it.
        check("does not reach past the next block's header",
            list("H:info.cofh.item_tags", "L:  a:a", "H:info.cofh.block_tags", "L:  b:b",
                 "L:#apoth:rarity/epic"),
            "#apoth:rarity/epic",
            "H:info.cofh.item_tags | L:  a:a | L:  apoth:rarity/epic"
                + " | H:info.cofh.block_tags | L:  b:b");

        check("is a no-op on an empty list", list(), "#apoth:rarity/epic", "");
        check("is a no-op on a single element", list("L:#apoth:rarity/epic"), "#apoth:rarity/epic",
            "L:#apoth:rarity/epic");

        System.out.println(fails == 0 ? "all behaviour checks passed" : fails + " behaviour check(s) failed");
        System.exit(fails == 0 ? 0 : 1);
    }
}`;

console.log('compiling the merge against stand-ins...');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cofh-merge-test-'));

try {
  // 1. stand-ins
  for (const [relPath, source] of Object.entries(STUBS)) {
    const file = path.join(tmp, relPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source);
  }

  // 2. the shipped merge, rewritten only where it names types that the stand-ins replace in a different package
  const REAL = rel('src', 'main', 'java', 'com', 'tamamo', 'apotheosisexpansion', 'raritytag', 'CoFHItemTagBlock.java');
  let src = fs.readFileSync(REAL, 'utf8');
  src = src.replace('package com.tamamo.apotheosisexpansion.raritytag;', 'package harness;');
  src = src.replace(/^import com\.mojang\.datafixers\.util\.Either;$[\r\n]+/m, '');
  src = src.replace(/^import net\.minecraft\.world\.inventory\.tooltip\.TooltipComponent;$[\r\n]+/m, '');
  src = src.replace(/^import net\.minecraft\.world\.item\.ItemStack;$[\r\n]+/m, '');
  // The merge's imports of the real types are kept as-is; only the ones in the stand-ins' packages are dropped above.
  fs.writeFileSync(path.join(tmp, 'harness', 'CoFHItemTagBlock.java'), src);

  // 3. the driver
  fs.writeFileSync(path.join(tmp, 'harness', 'Driver.java'), DRIVER);

  const sources = [
    ...Object.keys(STUBS).map(p => path.join(tmp, p)),
    path.join(tmp, 'harness', 'CoFHItemTagBlock.java'),
    path.join(tmp, 'harness', 'Driver.java'),
  ];
  execFileSync(JAVAC, ['-d', path.join(tmp, 'out'), ...sources], { encoding: 'utf8', stdio: 'pipe' });

  console.log('running behaviour checks...\n');
  const run = execFileSync(JAVA, ['-cp', path.join(tmp, 'out'), 'harness.Driver'], { encoding: 'utf8' });
  process.stdout.write(run);
  if (!/all behaviour checks passed/.test(run)) fails++;
}
catch (error) {
  ok(false, 'the harness compiled and ran');
  if (error.stdout) process.stdout.write(error.stdout);
  if (error.stderr) process.stdout.write(error.stderr);
}
finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(fails === 0 ? '\nCOFH MERGE OK' : '\n' + fails + ' FAILURE(S)');
process.exit(fails === 0 ? 0 : 1);
