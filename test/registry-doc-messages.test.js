'use strict';
// docs/DEVICE_REGISTRY.md prints the loader's own sentences in a table, and nothing executed them.
// One had been wrong since 2026-11-10: the row for `portTemplate.count: 0` quoted
// `"portTemplate.count" must be a positive whole number, got 0`, and #1320 gave the count an upper
// bound that day, so devices/registry.js has said `must be a whole number from 1 to 512, got 0`
// ever since. DEVICE_SCHEMA.md was updated in that commit; this page kept the older sentence,
// because a quoted message is the one kind of prose nobody re-reads when the message changes.
//
// So the table is executed here: every row is built as a real file in a throwaway catalogue, run
// through the real loader, and the sentence the loader prints has to be the sentence the row
// prints. The row count is asserted too, so a row added without a fixture fails here instead of
// sitting wrong until someone tries it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadCatalog } = require(path.join(__dirname, '..', 'devices', 'registry.js'));

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  <- ' + detail : '')); }
}

const ROOT = path.join(__dirname, '..');
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'DEVICE_REGISTRY.md'), 'utf8');

// The section, cut at the next heading, so a later table cannot be mistaken for this one.
const start = doc.indexOf('## When a spec is wrong');
ok(start !== -1, 'the "When a spec is wrong" section is still there');
const rest = doc.slice(start + 1);
const end = rest.indexOf('\n## ');
const section = end === -1 ? rest : rest.slice(0, end);

function unquote(cell) {
  return cell.replace(/`/g, '').replace(/\s+/g, ' ').trim();
}

// | the file | what the loader says |
const rows = [];
for (const line of section.split('\n')) {
  const m = /^\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/.exec(line);
  if (!m) continue;
  if (/^-+$/.test(m[1].replace(/:/g, ''))) continue;   // the separator
  if (m[1] === 'the file') continue;                    // the header
  rows.push({ file: unquote(m[1]), says: unquote(m[2]) });
}
ok(rows.length === 8, 'the table still has its eight rows (' + rows.length + ')');

// One fixture per row, keyed by the words the document uses to describe the file. A row whose
// description changes to something this file does not know fails as an uncovered row, so the two
// cannot drift apart quietly.
const FIXTURES = [
  { file: 'truncated JSON', name: 'box.json',
    body: '{"vendor":"acme","model":"M","interfaces":[' },
  { file: '"interfaces": "nope"', name: 'istr.json',
    body: '{"vendor":"acme","model":"M","interfaces":"nope"}' },
  { file: '"interfaces": [] with no template', name: 'empty.json',
    body: '{"vendor":"acme","model":"M","interfaces":[]}' },
  { file: '"interfaces": [null]', name: 'nullport.json',
    body: '{"vendor":"acme","model":"M","interfaces":[null]}' },
  { file: '"portTemplate": { "count": 0 }', name: 'count0.json',
    body: '{"vendor":"acme","model":"M","portTemplate":{"prefix":"Gi0/0/","start":1,"count":0}}' },
  { file: 'no model', name: 'nomodel.json',
    body: '{"vendor":"acme","interfaces":[{"name":"a","type":"ethernet"}]}' },
  { file: 'no ports declared at all', name: 'noports.json',
    body: '{"vendor":"acme","model":"M"}' },
  { file: 'a JSON array', name: 'arr.json',
    body: '[{"vendor":"acme","model":"M"}]' }
];

// The loader prefixes its sentence with the file it read; the page elides that prefix to `...`.
// Both sides are cut down to the sentence, so a row that quotes the message right but is about the
// wrong file still fails, and a row that carries only the sentence compares like with like.
// `String.fromCharCode(92)` is a backslash, spelled that way so the line needs no escaping.
function sentenceOf(text, dir) {
  const slash = function (v) { return String(v).split(String.fromCharCode(92)).join('/'); };
  let s = slash(text);
  const prefix = slash(dir) + '/';
  if (s.toLowerCase().indexOf(prefix.toLowerCase()) === 0) s = s.slice(prefix.length);
  return s.replace(/^(\.\.\.\/)?acme\/[^:]+\.json: /, '').trim();
}

console.log('');
console.log('Every row is a file the loader really refuses, in the sentence the row prints:');
for (const fx of FIXTURES) {
  const row = rows.find(function (r) { return r.file === fx.file; });
  ok(!!row, 'the table still has the row "' + fx.file + '"');
  if (!row) continue;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-regdoc-'));
  fs.mkdirSync(path.join(dir, 'acme'));
  fs.writeFileSync(path.join(dir, 'acme', fx.name), fx.body);
  const spec = loadCatalog(dir);
  if (spec.length !== 1 || !spec[0].error) {
    failed++;
    console.error('  \u2717 ' + fx.name + ' loaded instead of being refused');
    fs.rmSync(dir, { recursive: true, force: true });
    continue;
  }
  const quoted = sentenceOf(row.says, dir);
  const printed = sentenceOf(spec[0].error, dir);
  ok(quoted === printed, fx.file + ' -- the row quotes the loader',
    'row says "' + quoted + '", loader says "' + printed + '"');
  fs.rmSync(dir, { recursive: true, force: true });
}

// Every row has a fixture, so a ninth row cannot be added unexecuted.
const uncovered = rows.filter(function (r) {
  return !FIXTURES.some(function (f) { return f.file === r.file; });
});
ok(uncovered.length === 0,
  'every row is covered by a fixture (' + (rows.length - uncovered.length) + '/' + rows.length + ')',
  uncovered.map(function (r) { return r.file; }).join(' | '));

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
