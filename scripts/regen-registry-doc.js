#!/usr/bin/env node
/**
 * Rewrite the catalogue totals in the pages that state them, from the catalogue.
 *
 * The pages in this tree that claim how big the catalogue is, and the wiki template they are built
 * from, are all written here:
 *
 *   docs/DEVICE_REGISTRY.md   "**N models across M vendors**" plus the largest-vendor/category table
 *   README.md                 the same sentence, in the vendors row of the feature table
 *   docs/CONNECTORS.md        "**N models built from S distinct port shapes**", and the pasted
 *                             output of `test/faceplate-catalogue.test.js` underneath it
 *   docs/wiki/Home.md         "**N device models from M vendors**"
 *   scripts/build-wiki.js     the template that page is built from, which carries the same sentence
 *   docs/BUG_REPORTS.md       the catalogue-size row of the table saying what the bug report fills in
 *   docs/SIMULATION.md        the firewall row's denominator, and the headline pair again in section 11
 *   docs/CLI.md               "of the N at this tree", in the spanning-tree paragraph
 *
 * The hand-typed copies went stale within hours of each other on 2026-11-16: the registry page was
 * regenerated to 2,214 models while README, CONNECTORS and the wiki still said 2,210 / 25,016 sockets
 * / 867 shapes, because two device pull requests had landed in between and only ran the generator - and
 * a later repair had to touch four pages and a template by hand to catch up. That is
 * the same failure the registry page had before it got a writer: prose about a directory, corrected by
 * hand, drifts faster than anyone reads it. So every page that states the number is written here, once,
 * and `--check` reports all of them:
 *
 *   node scripts/regen-registry-doc.js           # rewrite the pages
 *   node scripts/regen-registry-doc.js --check   # exit 1 if any page is stale, write nothing
 *
 * The label-to-key rule is exported, because the test asserting the table has to use the same one -
 * two copies of "what does this row mean" is how the `point-to-point` row stopped being checked at
 * all (its label resolves to `ptp` in the catalogue, not to `point-to-point`, so the test looked up a
 * category that does not exist, found zero models, and skipped the row). The port-shape rule lives in
 * `scripts/catalogue-shapes.js` for the same reason: the sweep in `test/faceplate-catalogue.test.js`
 * and the `--check` here must count the same thing, or the pasted block is always wrong.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOC = path.join(ROOT, 'docs', 'DEVICE_REGISTRY.md');
const README = path.join(ROOT, 'README.md');
const CONNECTORS = path.join(ROOT, 'docs', 'CONNECTORS.md');
const WIKI_HOME = path.join(ROOT, 'docs', 'wiki', 'Home.md');
// The wiki page is built from a template that lives in the builder itself, so the number a human edits is
// in a .js file. Both are rewritten: the template so the build keeps producing the right page, the page so
// a publish that has not run yet is not quoting yesterday's catalogue.
const WIKI_BUILDER = path.join(ROOT, 'scripts', 'build-wiki.js');
// BUG_REPORTS.md lists what the app puts into a bug report, and its catalogue-size row states how big the
// tree is so a reader knows what "no devices in the palette" means at zero. That row was written by hand
// and drifted on its own: #1681 swept every current count to 2,357 and left this one at 2,358 (#1690).
const BUG_REPORTS = path.join(ROOT, 'docs', 'BUG_REPORTS.md');
// SIMULATION.md and CLI.md state the size in passing, inside sentences about something else - the
// firewall row's "753 of the N device specs", the spanning-tree paragraph's "of the N at this tree".
// Both were outside this script and outside every test: five consecutive runs repaired the same
// arithmetic by hand (#2042, #2048, #2060, #2064, #2068) while `--check` said the pages were current.
const SIMULATION = path.join(ROOT, 'docs', 'SIMULATION.md');
const CLI_DOC = path.join(ROOT, 'docs', 'CLI.md');
// The registry page also states which hardware requests cannot be modelled yet and why. The issue
// threads for those requests cite `docs/DEVICE_REGISTRY.md` section "What is left open, and why" as
// the record - five separate threads did, and the section did not exist, because this page only ever
// wrote catalogue totals. The data lives in JSON so that adding or closing a request is one edit plus a
// regeneration, and the block below is regenerated rather than hand-corrected.
const OPEN_REQUESTS = path.join(ROOT, 'research', 'open-device-requests.json');
const OPEN_START = '<!-- open-requests:start -->';
const OPEN_END = '<!-- open-requests:end -->';

// A row's label is written for a reader; the catalogue's key is an identifier. Where the two differ,
// say so here rather than letting the lookup fail quietly.
const LABEL_ALIASES = {
  'point-to-point': 'ptp',
  'l3-switch': 'l3-switch',
  'iot': 'iot'
};

function keyForLabel(label) {
  const base = String(label).toLowerCase().replace(/\s+/g, '-');
  return LABEL_ALIASES[base] || base;
}

function catalogueCounts(devicesDir) {
  // Required lazily so `--check` can run from anywhere without a catalogue on disk in tests.
  const { loadCatalog, effectiveInterfaces } = require(path.join(ROOT, 'devices', 'registry.js'));
  const { shapeOf } = require(path.join(ROOT, 'scripts', 'catalogue-shapes.js'));
  const specs = loadCatalog(devicesDir || path.join(ROOT, 'devices')).filter(function (s) { return !s.error; });
  const byVendor = {}, byCategory = {};
  const shapes = new Set();
  let sockets = 0;
  for (const s of specs) {
    byVendor[s.vendor] = (byVendor[s.vendor] || 0) + 1;
    byCategory[s.category] = (byCategory[s.category] || 0) + 1;
    sockets += effectiveInterfaces(s).length;
    shapes.add(shapeOf(s));
  }
  return {
    total: specs.length, vendors: Object.keys(byVendor).length,
    sockets: sockets, shapes: shapes.size,
    byVendor, byCategory
  };
}

// What a row should say. Returns null when the row names nothing the catalogue holds, which is a row
// to delete rather than a number to invent.
function expectedCount(label, counts) {
  const key = keyForLabel(label);
  if (counts.byVendor[key] !== undefined) return counts.byVendor[key];
  if (counts.byCategory[key] !== undefined) return counts.byCategory[key];
  return null;
}

// "**N models across M vendors**" - the sentence on the registry page and in README.
function rewriteHeadline(doc, counts) {
  const changes = [];
  const out = doc.replace(/\*\*([\d,]+) models across ([\d,]+) vendors\*\*/, function (m, models, vendors) {
    const next = '**' + fmt(counts.total) + ' models across ' + fmt(counts.vendors) + ' vendors**';
    if (m !== next) changes.push('headline: ' + m + ' -> ' + next);
    return next;
  });
  return { doc: out, changes: changes };
}

function rewriteTables(doc, counts) {
  const changes = [];
  const out = doc.split('\n').map(function (line) {
    if (!/^\|/.test(line)) return line;
    const cells = line.split('|');
    // | vendor | models | | category | models |   -> ["", " vendor ", " models ", " ", " category ", " models ", ""]
    if (cells.length < 7) return line;
    let touched = false;
    for (const pair of [[1, 2], [4, 5]]) {
      const label = (cells[pair[0]] || '').trim();
      const value = (cells[pair[1]] || '').trim();
      if (!label || !/^\d+$/.test(value)) continue;
      const want = expectedCount(label, counts);
      if (want === null || want === Number(value)) continue;
      cells[pair[1]] = ' ' + want + ' ';
      changes.push(label + ': ' + value + ' -> ' + want);
      touched = true;
    }
    if (!touched) return line;
    return cells.map(function (c, i) {
      // keep the original spacing convention: "| a | b | | c | d |"
      if (i === 0 || i === cells.length - 1) return c;
      return c.startsWith(' ') ? c : ' ' + c;
    }).join('|');
  }).join('\n');
  return { doc: out, changes: changes };
}

// A table cell must not carry a pipe (it would split the row) or a line break (it would split the table).
const BS_PIPE = String.fromCharCode(92) + '|';
function mdCell(v) {
  return String(v === undefined ? '' : v).split('|').join(BS_PIPE).split(String.fromCharCode(10)).join(' ').trim();
}

// The largest-vendor/category table is two independent lists sharing rows, and the sentence above it
// promises both are "in descending order". rewriteTables() writes a count where it already stands and
// never moves a row, so a vendor that overtakes another keeps its old place and the promise goes stale
// silently - the eleven Aruba 2530s (#2067) took Aruba to 100 and left its row under Cisco's 89, which is
// the order the page then printed. The ranking is computed here instead of left to an editor: each column
// is ordered on its own and the two are paired by rank, which is the only pairing that can keep both
// columns descending at once. A row that fills only the vendor side (NETGEAR, TP-Link at this tree) is
// still a vendor and takes its rank with the rest.
function rewriteRanking(doc) {
  const NL = String.fromCharCode(10);
  const lines = doc.split(NL);
  const head = lines.findIndex(function (l) {
    const cells = l.split('|').map(function (c) { return c.trim(); });
    return cells.length > 5 && /vendor/.test(cells[1]) && /category/.test(cells[4]);
  });
  if (head === -1) return { doc: doc, changes: [] };
  let at = head + 1;
  if (at < lines.length && lines[at].indexOf('---') !== -1) at++;
  const start = at;
  const rows = [];
  while (at < lines.length && lines[at].charAt(0) === '|') {
    const cells = lines[at].split('|');
    if (cells.length < 6) return { doc: doc, changes: [] };
    const vLabel = (cells[1] || '').trim(), vCount = (cells[2] || '').trim();
    const cLabel = (cells[4] || '').trim(), cCount = (cells[5] || '').trim();
    if (!vLabel || !/^[0-9]+$/.test(vCount)) return { doc: doc, changes: [] };
    rows.push({ vendor: { label: vLabel, count: Number(vCount) },
                category: cLabel && /^[0-9]+$/.test(cCount) ? { label: cLabel, count: Number(cCount) } : null });
    at++;
  }
  if (rows.length < 4) return { doc: doc, changes: [] };
  const desc = function (a, b) { return b.count - a.count || a.label.localeCompare(b.label); };
  const vendors = rows.map(function (r) { return r.vendor; }).sort(desc);
  const categories = rows.map(function (r) { return r.category; }).filter(Boolean).sort(desc);
  const out = [];
  for (let i = 0; i < Math.max(vendors.length, categories.length); i++) {
    const v = vendors[i], c = categories[i];
    out.push('| ' + (v ? v.label : '') + ' | ' + (v ? v.count : '') + ' | | ' +
      (c ? c.label : '') + ' | ' + (c ? c.count : '') + ' |');
  }
  const before = lines.slice(start, at).join(NL);
  const after = out.join(NL);
  if (before === after) return { doc: doc, changes: [] };
  const next = lines.slice(0, start).concat(out, lines.slice(at)).join(NL);
  return { doc: next, changes: ['largest-vendor/category table: re-ranked so both columns descend'] };
}

// The open-request block, rendered from research/open-device-requests.json. Wrapped in markers so the
// section is replaced in place and never duplicated; a page without the markers gets it appended once.
function renderOpenRequests() {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(OPEN_REQUESTS, 'utf8'));
  } catch (e) {
    return null; // no data file, no section - never write a half-empty table
  }
  const requests = Array.isArray(data.requests) ? data.requests : [];
  const lines = [OPEN_START, '## What is left open, and why', ''];
  // The count is derived, not typed: the sentence said "Seven" for as long as it took two of the
  // seven to be closed by other work, and a page about staleness must not go stale about its own
  // length. Numbers up to ten are spelled out because the page reads as prose.
  const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const n = requests.length;
  const count = n < WORDS.length ? WORDS[n] : String(n);
  if (n === 0) {
    lines.push('The queue is clear: no device request is open and unbuildable today. The table below');
    lines.push('is generated from `research/open-device-requests.json` and is empty when nothing is');
    lines.push('waiting on a vendor.');
  } else {
    lines.push(count + (n === 1 ? ' hardware request is open' : ' hardware requests are open') +
      ' and cannot be modelled yet.');
    lines.push('Not one of them is blocked on research effort: in every case the vendor publishes the');
    lines.push('field *type* and not its *value*, and the value is what a spec needs. This table is');
    lines.push('generated from `research/open-device-requests.json` - `npm run regen:registry-doc` after');
    lines.push('editing it, and the issue threads stay the place where each one is argued. Every row');
    lines.push('below carries the `blocked-on-build` label on its issue, which is what stops');
    lines.push('`node scripts/request-queue.js` from counting it ready.');
    lines.push('');
    lines.push('| issue | model(s) | the field the vendor does not publish | what would unblock it |');
    lines.push('|---:|---|---|---|');
    for (const r of requests) {
      const cells = [String(r.issue), r.models, r.missing, r.unblock].map(mdCell);
      lines.push('| ' + cells.join(' | ') + ' |');
    }
  }
  if (requests.length) {
    lines.push('');
    lines.push('Sources last read for each, so the next pass starts from the end of this one rather than');
    lines.push('from the beginning:');
    lines.push('');
    for (const r of requests) {
      const urls = (r.sources || []).map(function (u) { return '<' + u + '>'; }).join(', ');
      lines.push('- **#' + r.issue + '** (' + (r.checked || 'date not recorded') + ') - ' + urls);
    }
  }
  lines.push(OPEN_END);
  return lines.join(String.fromCharCode(10));
}

function rewriteOpenRequests(doc) {
  const block = renderOpenRequests();
  if (block === null) return { doc: doc, changes: [] };
  const start = doc.indexOf(OPEN_START);
  const end = doc.indexOf(OPEN_END);
  if (start !== -1 && end !== -1 && end > start) {
    const current = doc.slice(start, end + OPEN_END.length);
    if (current === block) return { doc: doc, changes: [] };
    return { doc: doc.slice(0, start) + block + doc.slice(end + OPEN_END.length),
      changes: ['open requests: section rewritten from research/open-device-requests.json'] };
  }
  // Appended, not inserted: the catalogue-totals prose is the page's natural close and a reader who
  // scrolls past it has finished with the counting rules.
  const NL = String.fromCharCode(10);
  const tail = doc.slice(-1) === NL ? doc : doc + NL;
  return { doc: tail + NL + block + NL,
    changes: ['open requests: section added from research/open-device-requests.json'] };
}

// The registry page: the headline sentence, the table, and the open-request block.
function rewrite(doc, counts) {
  const head = rewriteHeadline(doc, counts);
  const table = rewriteTables(head.doc, counts);
  const ranked = rewriteRanking(table.doc);
  const open = rewriteOpenRequests(ranked.doc);
  return { doc: open.doc, changes: head.changes.concat(table.changes, ranked.changes, open.changes) };
}

// README states the same sentence; its other tables are not catalogue counts, so only the sentence is
// touched.
function rewriteReadme(doc, counts) {
  return rewriteHeadline(doc, counts);
}

// CONNECTORS states the model count and shape count in prose, then pastes the line
// `test/faceplate-catalogue.test.js` prints - which carries models, sockets and shapes.
function rewriteConnectors(doc, counts) {
  const changes = [];
  // A caller that only asked for the model counts (a fixture, an older harness) cannot be served the
  // shape sentence: it needs the sweep's numbers, not the directory's. Leave the page alone rather than
  // writing `undefined` into it.
  if (counts.shapes === undefined || counts.sockets === undefined) return { doc: doc, changes: [] };
  // The sentence wraps mid-phrase on the page, so the gap between "distinct" and "port shapes" is
  // matched and put back rather than normalised - rewriting it to a space would join two lines and
  // reflow the paragraph every time this runs.
  let out = doc.replace(/\*\*([\d,]+) models built from ([\d,]+) distinct(\s+)port shapes\*\*/,
    function (m, models, shapes, gap) {
      const next = '**' + fmt(counts.total) + ' models built from ' + fmt(counts.shapes) +
        ' distinct' + gap + 'port shapes**';
      if (m !== next) changes.push('prose: ' + m.replace(/\s+/g, ' ') + ' -> ' + next.replace(/\s+/g, ' '));
      return next;
    });

  out = out.replace(/\(([\d,]+) models, ([\d,]+) sockets, ([\d,]+) distinct port shapes\)/,
    function (m, models, sockets, shapes) {
      const next = '(' + counts.total + ' models, ' + counts.sockets + ' sockets, ' + counts.shapes +
        ' distinct port shapes)';
      if (m !== next) changes.push('pasted output: ' + m + ' -> ' + next);
      return next;
    });

  return { doc: out, changes: changes };
}

// The wiki states it as "**N device models from M vendors**".
function rewriteWiki(doc, counts) {
  const changes = [];
  const out = doc.replace(/\*\*([\d,]+) device models from ([\d,]+) vendors\*\*/,
    function (m, models, vendors) {
      const next = '**' + fmt(counts.total) + ' device models from ' + fmt(counts.vendors) + ' vendors**';
      if (m !== next) changes.push('wiki headline: ' + m + ' -> ' + next);
      return next;
    });
  return { doc: out, changes: changes };
}

// BUG_REPORTS states the size inside a sentence in the third cell of a three-column table, so the row is
// matched whole: the label picks the row, and the count is the one after "at 0 models than at".
function rewriteBugReports(doc, counts) {
  const changes = [];
  const out = doc.replace(/(\| Catalogue size \|[^\n]*?at 0 models than at )([\d,]+)( \|)/,
    function (m, lead, models, tail) {
      const next = lead + fmt(counts.total) + tail;
      if (m !== next) changes.push('catalogue size row: ' + models + ' -> ' + fmt(counts.total));
      return next;
    });
  return { doc: out, changes: changes };
}

// SIMULATION states it twice, in two different shapes: the firewall row gives a population and then the
// denominator ("753 of the 2,391 device specs declare the capability"), and section 11 gives the headline
// pair again ("**2,391 models across 258 vendors**", wrapped between the two on the page).
// The first number of each is a different
// population - the models that declare `firewall` - so only the denominator is written; the second pair
// wraps between "across" and the vendor count on the page, and the gap is matched and put back rather
// than normalised, or every run would join two lines and reflow the paragraph.
function rewriteSimulation(doc, counts) {
  const changes = [];
  let out = doc.replace(/([\d,]+)( of the )([\d,]+)( device specs declare the capability)/,
    function (m, pop, mid, total, tail) {
      const next = pop + mid + fmt(counts.total) + tail;
      if (m !== next) changes.push('capability denominator: ' + total + ' -> ' + fmt(counts.total));
      return next;
    });
  out = out.replace(/(\*\*[\d,]+ models across)(\s+)([\d,]+)( vendors\*\*)/g,
    function (m, head, gap, vendors, tail) {
      const next = '**' + fmt(counts.total) + ' models across' + gap + fmt(counts.vendors) + tail;
      if (m !== next) changes.push('headline pair: ' + m.replace(/\s+/g, ' ') + ' -> ' + next.replace(/\s+/g, ' '));
      return next;
    });
  return { doc: out, changes: changes };
}

// CLI.md's spanning-tree section: "1,026 of the 2,038 when #1399 was fixed, and 1,044 of the 2,391 at
// this tree". `at this tree` is this tree's idiom for the catalogue as it stands - the number before it
// is the size of the tree, not the size of any population - so it is the only one written. The
// historical pair keeps the count it was measured on, on purpose: it is a fact about #1399, not a claim
// about today.
function rewriteCli(doc, counts) {
  const changes = [];
  const out = doc.replace(/( of the )([\d,]+)( at this tree)/g, function (m, lead, total, tail) {
    const next = lead + fmt(counts.total) + tail;
    if (m !== next) changes.push('catalogue at this tree: ' + total + ' -> ' + fmt(counts.total));
    return next;
  });
  return { doc: out, changes: changes };
}

const PAGES = [
  { file: 'docs/DEVICE_REGISTRY.md', path: DOC, rewrite: rewrite },
  { file: 'README.md', path: README, rewrite: rewriteReadme },
  { file: 'docs/CONNECTORS.md', path: CONNECTORS, rewrite: rewriteConnectors },
  { file: 'docs/wiki/Home.md', path: WIKI_HOME, rewrite: rewriteWiki },
  { file: 'scripts/build-wiki.js', path: WIKI_BUILDER, rewrite: rewriteWiki },
  { file: 'docs/BUG_REPORTS.md', path: BUG_REPORTS, rewrite: rewriteBugReports },
  { file: 'docs/SIMULATION.md', path: SIMULATION, rewrite: rewriteSimulation },
  { file: 'docs/CLI.md', path: CLI_DOC, rewrite: rewriteCli }
];

function fmt(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function main(argv) {
  const check = argv.indexOf('--check') !== -1;
  const counts = catalogueCounts();
  let stale = 0, written = 0, pages = 0;

  for (const page of PAGES) {
    const before = fs.readFileSync(page.path, 'utf8');
    const { doc, changes } = page.rewrite(before, counts);
    if (changes.length === 0) continue;
    stale += changes.length;
    pages += 1;
    console.log(page.file + ':');
    for (const c of changes) console.log('  ' + c);
    if (!check) { fs.writeFileSync(page.path, doc); written += changes.length; }
  }

  if (stale === 0) {
    console.log('The catalogue pages are current: ' + fmt(counts.total) + ' models across ' +
      counts.vendors + ' vendors, ' + fmt(counts.sockets) + ' sockets, ' + counts.shapes +
      ' distinct port shapes.');
    return 0;
  }
  if (check) {
    console.error('\n' + stale + ' stale value(s) in ' + pages +
      ' page(s). Run: npm run regen:registry-doc');
    return 1;
  }
  console.log('\nWrote ' + written + ' value(s) across ' + pages + ' page(s): ' + fmt(counts.total) +
    ' models, ' + fmt(counts.sockets) + ' sockets, ' + counts.shapes + ' distinct port shapes.');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = {
  keyForLabel, catalogueCounts, expectedCount, rewrite, rewriteHeadline, rewriteReadme,
  rewriteConnectors, rewriteWiki, rewriteBugReports, rewriteSimulation, rewriteCli, mdCell, renderOpenRequests, rewriteOpenRequests, PAGES, LABEL_ALIASES
};
