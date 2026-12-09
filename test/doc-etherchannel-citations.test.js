'use strict';
// The two citations in `docs/CLI.md`'s EtherChannel paragraph, pinned where the checker cannot see them.
//
// `scripts/check-doc-citations.js` judges a line only when it carries exactly one `file.js:NNN` and exactly
// one `symbol()` in backticks (judgeLine() returns null otherwise, and the run counts it as "left to a
// reader"). The paragraph at `docs/CLI.md` around line 3460 carries four citations - `engine/cli.js`,
// `engine/lag.ts:239`, `engine/simulator.js`, `engine/lag.ts:407` - so every one of them is unjudged, and
// `--strict` stays green whatever they say. Measured on 2026-12-09: `engine/cli.js:5957` was an `if
// (family === 'ipv6')` branch and `engine/simulator.js:4078` was `_flowFailure()`; the `hashPolicy: 'l2'`
// write is at 6033 and the `selectMember()` call the paragraph describes is at 4145.
//
// The paragraph makes two claims about code, and each names one line. This file reads the sentence out of
// the doc, resolves the line it points at, and requires that line to hold the thing the sentence says.
// A citation that drifts is then a red test rather than a reader landing in an unrelated function.
const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const ROOT = path.join(__dirname, '..');
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'CLI.md'), 'utf8').split('\n');

function lineMentioning(needle) {
  for (let i = 0; i < doc.length; i++) if (doc[i].indexOf(needle) !== -1) return { n: i + 1, text: doc[i] };
  return null;
}

// A sentence in this paragraph wraps across three lines, so a citation that belongs to the words found
// here may sit on the next line or the one after. The window is the wrapped sentence, not the paragraph.
function citedNear(where, file) {
  for (let i = where.n - 1; i < Math.min(doc.length, where.n + 2); i++) {
    // Plain string search: the file name needs no regex, and a pattern built from it once ate itself.
    const at = doc[i].indexOf('`' + file + ':');
    if (at === -1) continue;
    const rest = doc[i].slice(at + file.length + 2);
    const digits = rest.slice(0, rest.search(/[^0-9]/));
    if (digits) return { n: Number(digits), text: doc[i] };
  }
  return null;
}

function sourceAt(file, line) {
  const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  return lines[line - 1];
}

console.log('\nThe `hashPolicy` the paragraph says `channel-group` writes is the line it cites:');
{
  const where = lineMentioning("`'l2'` written when `channel-group` creates the bundle");
  ok(!!where, 'docs/CLI.md still carries the sentence about the l2 write', where ? String(where.n) : 'not found');
  const cite = where ? citedNear(where, 'engine/cli.js') : null;
  ok(!!cite, 'and it still cites a line in engine/cli.js', cite ? String(cite.n) : 'not found');
  const cited = cite ? cite.n : null;
  const src = cited ? sourceAt('engine/cli.js', cited) : '';
  ok(/hashPolicy:\s*'l2'/.test(src), 'the cited line is the `hashPolicy: \'l2\'` write', 'engine/cli.js:' + cited + ' -> ' + src.trim());
  ok(/channel-group|existing \|\|/.test(src), 'and it is the creation the sentence describes', src.trim());
}

console.log('\nThe `selectMember()` call the paragraph says hashes every frame is the line it cites:');
{
  const where = lineMentioning('the data path hashes every frame onto one member with it');
  ok(!!where, 'docs/CLI.md still carries the sentence about the data path', where ? String(where.n) : 'not found');
  const cite = where ? citedNear(where, 'engine/simulator.js') : null;
  ok(!!cite, 'and it still cites a line in engine/simulator.js', cite ? String(cite.n) : 'not found');
  const cited = cite ? cite.n : null;
  const src = cited ? sourceAt('engine/simulator.js', cited) : '';
  ok(/selectMember\s*\(/.test(src), 'the cited line calls `selectMember()`', 'engine/simulator.js:' + cited + ' -> ' + src.trim());
  ok(/hashPolicy/.test(src), 'and it passes the group\'s hash policy to it', src.trim());
}

console.log('\n' + (failed ? 'FAILED' : 'ok') + ' - ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
