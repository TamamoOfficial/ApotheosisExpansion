// Minimal Java lexer for the verify scripts: strips comments but KEEPS string literals.
//
// A regex pass cannot do this: the sources being checked contain "data/.../item/*.json" inside string literals,
// and "*​/json" opens what a naive /* block-comment test would treat as the start of a comment. Everything after it
// would then be dropped, so checks looking for code in the second half of the file silently failed.
//
// Returns the same text with comments replaced by a single space and every literal left untouched, so offset-based
// searching still works on the surrounding code.
function stripComments(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];

    // line comment
    if (c === '/' && d === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      out.push(' ');
      continue;
    }
    // block comment
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      out.push(' ');
      continue;
    }
    // text block
    if (c === '"' && d === '"' && src[i + 2] === '"') {
      const start = i;
      i += 3;
      while (i < n && !(src[i] === '"' && src[i + 1] === '"' && src[i + 2] === '"')) i++;
      i += 3;
      out.push(src.slice(start, i));
      continue;
    }
    // string literal
    if (c === '"' || c === "'") {
      const quote = c;
      const start = i;
      i++;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === quote) { i++; break; }
        i++;
      }
      out.push(src.slice(start, i));
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join('');
}

module.exports = { stripComments };
