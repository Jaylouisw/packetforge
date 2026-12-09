'use strict';
// The citations a doc line pairs with a symbol, judged — the ones `judgeLine()` leaves to a reader (#2150).
//
// `scripts/check-doc-citations.js` judges a line only when it carries exactly ONE `file:NNN` and exactly ONE
// `symbol()`. A line that cites several things at once — most of `docs/SIMULATION.md`'s tables do — is counted
// into "left to a reader" and never looked at, which is how a range can stay three hundred lines off for a
// month without a single run noticing.
//
// Not every multi-ref line can be judged: a sentence may name a region, a test body, or a helper defined
// elsewhere, and guessing the pairing there would accuse correct prose. But a doc that writes the citation
// and the symbol *touching* has done the pairing itself. This file judges exactly those, with the checker's
// own verdict (the ref and the symbol are handed to `judgeLine()` as a one-pair line), and leaves every other
// line alone.
//
// Red on origin/main when it was written: `docs/SIMULATION.md`'s rate/duplex row cited `engine/cli.js:4861-4948`
// for `_speed()` and `engine/cli.js:4968-5007` for `_duplex()`. Neither range has held those functions since
// #1986/#2018-#2131 landed above them; 4861 is inside OSPF interface config and 4968 is the area-id check, and
// the two functions sit at 5096 and 5203.
const fs = require('fs');
const path = require('path');
const citations = require('../scripts/check-doc-citations.js');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.error('  ✗ ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const ROOT = path.join(__dirname, '..');
function readFile(p) { return fs.readFileSync(p, 'utf8'); }

function docFiles() {
  return ['README.md'].concat(
    fs.readdirSync(path.join(ROOT, 'docs'))
      .filter(function (f) { return /\.md$/.test(f); })
      .map(function (f) { return 'docs/' + f; })
  ).filter(function (f) { return fs.existsSync(path.join(ROOT, f)); });
}

// A citation and a symbol are *paired* when only backticks, spaces and one closing bracket sit between them,
// in either order: `` `…:5096-5183` `_speed()` `` or `` `_emitFrame()` `…:3559-3565` ``.
const REF = /([A-Za-z0-9_./-]+\.(?:js|json|md|yml|html|css)):(\d+)(?:-(\d+))?/g;
const SYM_AFTER = /^[`)\s]*`([A-Za-z_][A-Za-z0-9_]*)\(\)/;
const SYM_BEFORE = /`([A-Za-z_][A-Za-z0-9_]*)\(\)`[`)\s]*$/;

function pairsOn(line) {
  const out = [];
  const refs = [];
  REF.lastIndex = 0;
  let m;
  while ((m = REF.exec(line)) !== null) refs.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  for (const ref of refs) {
    const after = line.slice(ref.end).match(SYM_AFTER);
    const before = line.slice(0, ref.start).match(SYM_BEFORE);
    const sym = after ? after[1] : (before ? before[1] : null);
    if (sym) out.push({ ref: ref.text, sym: sym });
  }
  return out;
}

console.log('\nEvery citation a doc line pairs with a symbol is judged by the checker:');
{
  const bad = [];
  let judged = 0, pairCount = 0;
  for (const rel of docFiles()) {
    const lines = readFile(path.join(ROOT, rel)).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const pair of pairsOn(lines[i])) {
        pairCount++;
        // Hand the checker the pair as an ordinary one-citation, one-symbol line: the pairing is this
        // file's, the judgement (definition, call site, body, drift) stays the checker's.
        const verdict = citations.judgeLine(pair.ref + ' `' + pair.sym + '()`', readFile);
        if (!verdict) continue;   // overloaded or undefined symbol, or a path nothing resolves: not judged
        judged++;
        if (!verdict.ok) {
          bad.push(rel + ':' + (i + 1) + '  ' + pair.ref + ' is ' + verdict.distance + ' lines from ' +
            pair.sym + '() at line ' + verdict.def);
        }
      }
    }
  }
  console.log('    (' + judged + ' of ' + pairCount + ' explicitly paired citations judged)');
  for (const b of bad) console.error('      ' + b);
  ok(bad.length === 0,
    'no explicitly paired citation is more than ' + citations.DRIFT + ' lines from the symbol it names');
  ok(judged >= 20, 'and the rule is looking at a real body of citations, not one lucky line', String(judged));
}

// The rate/duplex row of docs/SIMULATION.md is the line that was wrong: which cells it has, what each must
// hold, and the numbers it carried before this file existed.
console.log('\nThe rate/duplex row names the code that forces a rate and a duplex:');
{
  const doc = readFile(path.join(ROOT, 'docs', 'SIMULATION.md')).split(/\r?\n/);
  const rowIdx = doc.findIndex(function (l) { return /A port's rate and duplex are pinnable from the console/.test(l); });
  ok(rowIdx >= 0, 'the rate/duplex row is still in docs/SIMULATION.md' +
    (rowIdx >= 0 ? ' (line ' + (rowIdx + 1) + ')' : ''));
  const row = rowIdx >= 0 ? doc[rowIdx] : '';

  const cli = readFile(path.join(ROOT, 'engine', 'cli.js')).split(/\r?\n/);
  function defOf(sym) { return citations.definitionLine(cli, sym); }

  const all = [];
  const re = /engine\/cli\.js:(\d+)(?:-(\d+))?/g;
  let m;
  while ((m = re.exec(row)) !== null) all.push({ a: Number(m[1]), b: m[2] ? Number(m[2]) : Number(m[1]) });
  ok(all.length === 3, 'the row carries three engine/cli.js citations', String(all.length));

  const dispatch = all[0], speedCell = all[1], duplexCell = all[2];
  const dispatchText = dispatch ? cli.slice(dispatch.a - 1, dispatch.b).join('\n') : '';
  ok(/head === 'speed'/.test(dispatchText) && /this\._speed\(/.test(dispatchText),
    'the first citation is the console branch that dispatches `speed`', dispatchText.trim().slice(0, 60));
  ok(/head === 'duplex'/.test(dispatchText) && /this\._duplex\(/.test(dispatchText),
    'and the same range is the branch that dispatches `duplex`');

  ok(speedCell !== undefined && speedCell.a === defOf('_speed'),
    'the `_speed()` citation starts where `_speed()` is defined (row says ' + (speedCell || {}).a +
    ', definition at ' + defOf('_speed') + ')');
  ok(duplexCell !== undefined && duplexCell.a === defOf('_duplex'),
    'the `_duplex()` citation starts where `_duplex()` is defined (row says ' + (duplexCell || {}).a +
    ', definition at ' + defOf('_duplex') + ')');

  // And the check can fail: the numbers the row carried are nobody's body today.
  ok(defOf('_speed') !== 4851 && defOf('_duplex') !== 4958,
    'the old _speed()/_duplex() numbers (4851/4958) do not define them any more');
  ok(dispatch !== undefined && dispatch.a !== 3585,
    'and the old dispatch number (3585) is not where the branches are');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
