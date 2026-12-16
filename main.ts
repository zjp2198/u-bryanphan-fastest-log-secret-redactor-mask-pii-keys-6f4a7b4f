// Fastest Log Secret Redactor: mask API keys, emails and card numbers,
// in that exact order, leaving every other byte untouched.
//
// The three brief patterns, applied as three sequential passes:
//   1. /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g            -> [KEY]
//   2. /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g -> [EMAIL]
//   3. /\b(?:\d{4}[- ]?){3}\d{4}\b/g                -> [CARD]
//
// Speed notes, from timing the kit's 1.8 MB practice log locally:
// the plain three-replace version spends most of its time in pass 2,
// because the email pattern is attempted at almost every word and
// backtracks looking for an "@" that usually is not there. So pass 2
// is an "@"-anchored scan instead: indexOf finds each "@", the local
// part is the maximal run of local-part characters before it, and the
// domain end is what the regex's greedy domain plus backtracking
// would pick -- the rightmost dot in the domain run that is followed
// by at least two letters, taking all of those letters. A candidate
// with no local part is skipped without consuming the text after it,
// so a later "@" can still claim that text as its local part, exactly
// as the regex would; an accepted match resumes the search right
// after it and bounds the next local-part scan, again as the regex
// does. Passes 1 and 3 keep the native regex engine (hand scanners
// measured slower for both), with pass 3 unrolled.
//
// The input is valid UTF-8 and every character the patterns name is
// ASCII, so the text is handled as latin1: one byte per character,
// non-ASCII bytes pass through unchanged, and decoding/encoding is
// cheaper than UTF-8. Output bytes are therefore identical to
// running the three patterns on the decoded text.
//
// Reads the single /input/<id>.in and writes /output/<id>.out
// (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the directories,
// as the kit's local grader sets them); with no input directory
// (the brief's sample check) it uses stdin/stdout.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Character tables for the email scan: local part [A-Za-z0-9._%+-],
// domain [A-Za-z0-9.-], and letters. Table lookups measured a touch
// faster than range checks in the inner loops.
const LOCAL = new Uint8Array(128);
const DOMAIN = new Uint8Array(128);
const LETTER = new Uint8Array(128);
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz') {
  LOCAL[c.charCodeAt(0)] = 1;
  DOMAIN[c.charCodeAt(0)] = 1;
  LETTER[c.charCodeAt(0)] = 1;
}
for (const c of '0123456789') {
  LOCAL[c.charCodeAt(0)] = 1;
  DOMAIN[c.charCodeAt(0)] = 1;
}
for (const c of '._%+-') LOCAL[c.charCodeAt(0)] = 1;
DOMAIN[46] = 1; // .
DOMAIN[45] = 1; // -

function redactEmails(s) {
  let parts = null;
  let last = 0; // first index not yet copied to the output
  let bound = 0; // end of the last accepted match; local scans stop here
  let pos = 0;
  const n = s.length;
  for (;;) {
    const at = s.indexOf('@', pos);
    if (at < 0) break;
    // Maximal domain run [A-Za-z0-9.-]* after the "@".
    let j = at + 1;
    while (j < n) {
      const c = s.charCodeAt(j);
      if (c > 127 || !DOMAIN[c]) break;
      j++;
    }
    // Rightmost dot with at least one domain character before it and
    // at least two letters after it; the match ends after the letters.
    let end = -1;
    for (let p = j - 1; p >= at + 2; p--) {
      if (s.charCodeAt(p) !== 46) continue;
      let q = p + 1;
      while (q < j && LETTER[s.charCodeAt(q)]) q++;
      if (q - p - 1 >= 2) { end = q; break; }
    }
    if (end < 0) { pos = at + 1; continue; }
    // Maximal local-part run before the "@", not crossing bound.
    let i = at - 1;
    while (i >= bound) {
      const c = s.charCodeAt(i);
      if (c > 127 || !LOCAL[c]) break;
      i--;
    }
    const start = i + 1;
    if (start === at) { pos = end; continue; } // no local part: no email
    if (parts === null) parts = [];
    parts.push(s.slice(last, start), '[EMAIL]');
    last = bound = end;
    pos = end;
  }
  if (parts === null) return s;
  parts.push(s.slice(last));
  return parts.join('');
}

let inputPath = null;
let outputPath = null;
try {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const name = readdirSync(inDir)[0];
  if (name) {
    inputPath = inDir + '/' + name;
    outputPath = outDir + '/' + name.replace(/\.in$/, '.out');
  }
} catch {
  // No input directory: fall through to stdin/stdout.
}

const text = readFileSync(inputPath === null ? 0 : inputPath, 'latin1');
const out = redactEmails(
  text.replace(/(?:mfk|[sp]k)_[A-Za-z0-9_-]{12,}/g, '[KEY]')
).replace(/\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g, '[CARD]');

if (outputPath === null) {
  process.stdout.write(Buffer.from(out, 'latin1'));
} else {
  writeFileSync(outputPath, Buffer.from(out, 'latin1'));
}
