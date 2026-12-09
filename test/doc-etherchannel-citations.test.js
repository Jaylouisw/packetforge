'use strict';
// The EtherChannel paragraph's four citations, resolved against the lines they name (#2136).
//
// The paragraph exists to stop `show etherchannel detail`'s refusal from overstating its case: it says the
// data path *does* hash a frame onto one member, and names the write and the call. Both numbers it named were
// wrong from the day they were typed (`engine/cli.js:5957` was a comment in the receipt block,
// `engine/simulator.js:4078` a hairpin filter), and `scripts/check-doc-citations.js` never judged them: its
// `judgeLine()` only looks at a line carrying exactly one `file:NNN` and one `symbol()`, and this paragraph
// has four refs and two symbols, so every one of them fell into "left to a reader".
//
// So this file does what the checker cannot: it reads the sentence out of docs/CLI.md, resolves the line each
// citation names, and requires that line to hold the write or the call the sentence describes. A renumbering
// that drifts by one is a failure, and the last two assertions prove that by resolving the old numbers.
const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const ROOT = path.join(__dirname, '..');
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'CLI.md'), 'utf8');
const docLines = doc.split(/\r?\n/);

// The paragraph, as one string: it wraps across three lines in the page.
const start = docLines.findIndex(function (l) { return /written when `channel-group` creates the bundle/.test(l); });
const paragraph = start >= 0 ? docLines.slice(start, start + 3).join(' ') : '';
ok(start >= 0, 'the EtherChannel paragraph is still in docs/CLI.md (line ' + (start + 1) + ')');

function lineAt(rel, n) {
  const file = path.join(ROOT, path.normalize(rel));
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  return (n >= 1 && n <= lines.length) ? lines[n - 1] : null;
}

// `file.ext:NNN` -> NNN, or null when the citation is absent. indexOf rather than a built regex, so the
// path needs no escaping.
function cited(text, rel) {
  const at = String(text).indexOf(rel + ':');
  if (at === -1) return null;
  const rest = String(text).slice(at + rel.length + 1);
  const m = rest.match(/^\d+/);
  return m ? Number(m[0]) : null;
}

// --- the write: `hashPolicy: 'l2'` on a group channel-group creates -------------
const cliLine = cited(paragraph, 'engine/cli.js');
ok(cliLine !== null, 'the paragraph cites engine/cli.js with a line number (' + cliLine + ')');
const cliText = cliLine === null ? null : lineAt('engine/cli.js', cliLine);
ok(cliText !== null && /hashPolicy:\s*'l2'/.test(cliText),
  'and that line writes the l2 policy on the new group',
  cliText === null ? 'no such line' : 'engine/cli.js:' + cliLine + ' = ' + String(cliText).trim().slice(0, 70));

// --- the call: selectMember(...) with the group's hash policy -------------------
const simLine = cited(paragraph, 'engine/simulator.js');
ok(simLine !== null, 'the paragraph cites engine/simulator.js with a line number (' + simLine + ')');
const simText = simLine === null ? null : lineAt('engine/simulator.js', simLine);
ok(simText !== null && /selectMember\(members,\s*frame,\s*cfg\.hashPolicy/.test(simText),
  'and that line hashes the frame with the group policy, via selectMember()',
  simText === null ? 'no such line' : 'engine/simulator.js:' + simLine + ' = ' + String(simText).trim().slice(0, 70));

// --- the two engine/lag.ts citations in the same sentence ----------------------
const lagDefault = cited(paragraph, 'engine/lag.ts');
const lagDefaultText = lagDefault === null ? '' : (lineAt('engine/lag.ts', lagDefault) || '');
ok(/DEFAULT_HASH_POLICY\s*(?::\s*string)?\s*=\s*'l3l4'/.test(lagDefaultText),
  'engine/lag.ts:' + lagDefault + ' is lag.ts own default policy, l3l4',
  lagDefaultText.trim().slice(0, 70));

const lagSelectAt = paragraph.indexOf('`selectMember()` at `engine/lag.ts:');
const lagSelect = lagSelectAt === -1 ? null : cited(paragraph.slice(lagSelectAt), 'engine/lag.ts');
const lagSelectText = lagSelect === null ? '' : (lineAt('engine/lag.ts', lagSelect) || '');
ok(/function selectMember\(/.test(lagSelectText),
  'engine/lag.ts:' + lagSelect + ' is selectMember() itself',
  lagSelectText.trim().slice(0, 70));

// --- and the check can fail: the numbers this page used to carry are refused ----
function holdsWrite(n) { return /hashPolicy:\s*'l2'/.test(lineAt('engine/cli.js', n) || ''); }
function holdsCall(n) { return /selectMember\(members,\s*frame,\s*cfg\.hashPolicy/.test(lineAt('engine/simulator.js', n) || ''); }
ok(!holdsWrite(5957) && cliLine !== null && !holdsWrite(cliLine + 1),
  'a write citation at the old number, or one past the right one, is refused');
ok(!holdsCall(4078) && simLine !== null && !holdsCall(simLine + 1),
  'and so is the simulator call, at the old number and one past the right one');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
