// node --test: core.mjs against a stand-in for GM's Almanac's API, with the real calendar engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AlmanacClient, siteBase, sameSite, cleanHtml, readState, tableState, journalPages, withoutAsides, withoutSecretBlocks, strayGmPages, gmView, lookup, when, shiftSeconds, ID } from '../scripts/core.mjs';

await import('../scripts/vendor/engine.js');   // a plain script, as Foundry loads it: it leaves globalThis.Engine
const E = globalThis.Engine;
const KEY = 'a'.repeat(64);
const calendar = () => structuredClone(E.PRESETS[Object.keys(E.PRESETS)[0]].calendar);

/** A fetch that answers from a table of actions and notes what was asked. */
function fakeSite(answers) {
  const asked = [];
  const fetch = async (url, opt) => {
    const u = new URL(url), a = u.searchParams.get('a');
    asked.push({ a, method: opt.method, key: opt.headers['X-Chronicle-Key'], body: opt.body ? JSON.parse(opt.body) : undefined, query: Object.fromEntries(u.searchParams) });
    const r = typeof answers[a] === 'function' ? answers[a](asked.at(-1)) : answers[a];
    if (!r) return { ok: false, status: 404, json: async () => ({ error: 'not_found', message: 'No such action' }) };
    return { ok: true, status: 200, json: async () => r };
  };
  return { fetch, asked };
}

test('the site address is taken however it was pasted', () => {
  for (const [typed, base] of [['https://x.test/almanac/', 'https://x.test/almanac'], ['x.test/almanac/index.html#/c/3/table', 'https://x.test/almanac'],
    ['http://x.test/api/index.php?a=campaign', 'http://x.test'], ['https://x.test/panel.html', 'https://x.test'], ['', '']]) assert.equal(siteBase(typed), base);
});

test('a call sends the key in its header, and an error carries the site\'s own words', async () => {
  const site = fakeSite({ campaign: { ok: 1 }, set_time: { ok: true } });
  const c = new AlmanacClient({ base: 'https://x.test/a/', key: KEY, fetch: site.fetch });
  assert.deepEqual(await c.get('campaign'), { ok: 1 });
  assert.deepEqual(site.asked[0], { a: 'campaign', method: 'GET', key: KEY, body: undefined, query: { a: 'campaign' } });
  await c.post('set_time', { current_shift: 9 });
  assert.deepEqual(site.asked[1].body, { current_shift: 9 });
  await assert.rejects(c.get('nope'), /No such action/);
  await assert.rejects(new AlmanacClient({ base: '', key: KEY, fetch: site.fetch }).get('campaign'), /Set the site address/);
  await assert.rejects(new AlmanacClient({ base: 'x.test', key: 'short', fetch: site.fetch }).get('campaign'), /Set the site address/);
  const down = new AlmanacClient({ base: 'x.test', key: KEY, fetch: async () => { throw new Error('offline'); } });
  await assert.rejects(down.get('campaign'), /can't be reached/);
});

test('the state is the date and shift in words, the weather, the moons and the running clocks', async () => {
  const cal = calendar(), spd = E.slotsPerDay(E.prep(structuredClone(cal)));
  const site = fakeSite({
    campaign: { role: 'gm', campaign: { id: 7, name: 'Reik', calendar: cal, settings: {}, current_shift: 2 * spd + 1 }, encyclopedia: [{ id: 1, name: 'Altdorf', category: 'location', aliases: ['The Capital'], is_secret: false }] },
    day: q => ({ day: { abs_day: Number(q.query.d), weather: { type: 'rain', temp: 12, wind: 0 } } }),
    clocks: { clocks: [{ id: 1, name: 'Siege', segments: 6, filled: 2, visibility: 'shown', archived: false }, { id: 2, name: 'Coup', segments: 4, filled: 1, visibility: 'secret', archived: false },
      { id: 3, name: 'Debt', segments: 4, filled: null, visibility: 'vague', archived: false }, { id: 4, name: 'Old', segments: 4, filled: 4, visibility: 'shown', archived: true }] },
  });
  const s = await readState(new AlmanacClient({ base: 'x.test', key: KEY, fetch: site.fetch }), E);
  const w = when(E, calendar(), 2 * spd + 1);
  assert.equal(s.label, w.label);
  assert.equal(s.label, `${E.shiftNames(E.prep(calendar()))[1]}, ${E.fmtDate(E.prep(calendar()), 2)}`);
  assert.equal(site.asked.find(x => x.a === 'day').query.d, '2');
  assert.match(s.weather, /12/);
  assert.deepEqual(s.clocks.map(k => k.name), ['Siege', 'Coup', 'Debt']);
  assert.deepEqual(s.entries, [{ id: 1, name: 'Altdorf', category: 'location', aliases: ['The Capital'], secret: false }]);
  // what goes to the table: only the clocks everyone can read, and no Encyclopedia list
  const t = tableState(s);
  assert.deepEqual(t.clocks.map(k => k.name), ['Siege']);
  assert.equal(t.entries, undefined);
  assert.equal(t.label, s.label);
  assert.equal(tableState(null), null);
});

test('n shifts are their share of a day in seconds', () => {
  assert.equal(shiftSeconds(1, 4), 21600);
  assert.equal(shiftSeconds(-2, 4), -43200);
  assert.equal(shiftSeconds(3, 24), 10800);
});

test('the journal has a page per entry with only what players may see, and pages keep their ids from one sync to the next', () => {
  let n = 0;
  const newId = () => `id${String(++n).padStart(14, '0')}`;
  const enc = {
    entries: [
      { id: 1, name: 'Altdorf', category: 'location', aliases: ['The Capital'], notes: '<p>Seat of the Emperor.</p><aside>The cult meets here.</aside><p>Big.</p>', gm_notes: '<p>Plague in spring</p>', is_secret: false },
      { id: 2, name: 'Gunther', category: 'person', notes: '<p>Makes swords.</p>', is_secret: false },
      { id: 3, name: 'Cult of {Change}', notes: '<p>Very secret.</p>', is_secret: true },
    ],
    relations: [{ from_id: 2, to_id: 1, type_id: 5, note: 'since <1490>', is_secret: false }, { from_id: 3, to_id: 1, type_id: 6, note: null, is_secret: false },
      { from_id: 2, to_id: 1, type_id: 7, note: 'informant', is_secret: true }, { from_id: 2, to_id: 99, type_id: 5 }],
    relation_types: [{ id: 5, label: 'Resident of', inverse_label: 'Has resident' }, { id: 6, label: 'Hides in', inverse_label: 'Hides' }, { id: 7, label: 'Spies on', inverse_label: 'Watched by' }, { id: null, label: 'Ally of', inverse_label: '' }],
  };
  const first = journalPages(enc, [], newId);
  assert.equal(first.update.length, 0);
  assert.deepEqual(first.create.map(p => p.name), ['Altdorf', 'Gunther']);
  const [altdorf, gunther] = first.create;
  assert.equal(altdorf.ownership.default, -1);
  assert.deepEqual(altdorf.flags[ID], { entryId: 1, gm: false });
  assert.ok(altdorf.text.content.includes(`Has resident @UUID[.${gunther._id}]{Gunther}: since &lt;1490&gt;`));
  assert.ok(gunther.text.content.includes(`Resident of @UUID[.${altdorf._id}]{Altdorf}`));
  // nothing GM-only is anywhere in the world: no GM paragraph, GM notes, GM-only entry or GM-only connection
  const all = first.create.map(p => p.text.content).join('\n');
  for (const gm of ['cult meets', 'secret', 'Plague', 'Cult', 'Spies', 'Watched', 'informant', 'aside']) assert.ok(!all.includes(gm), gm);
  assert.ok(altdorf.text.content.includes('<p>Seat of the Emperor.</p><p>Big.</p>'));

  // a world synced by an earlier version: its GM notes page and the cult's page go, the rest keep their ids
  const existing = [...first.create.map(p => ({ id: p._id, entryId: p.flags[ID].entryId, gm: false })), { id: 'oldGm', entryId: 1, gm: true }, { id: 'oldCult', entryId: 3, gm: false }];
  enc.entries = [enc.entries[0], enc.entries[2], { id: 4, name: 'Nuln', notes: '', is_secret: false }];
  const second = journalPages(enc, existing, newId);
  assert.deepEqual(second.update.map(p => p._id), [altdorf._id]);
  assert.deepEqual(second.create.map(p => p.name), ['Nuln']);
  assert.deepEqual(second.remove, [gunther._id, 'oldGm', 'oldCult']);
  assert.ok(!second.update[0].text.content.includes('Gunther'));
});

test('GM-only paragraphs come out whole, nested or not, with whatever follows them kept', () => {
  assert.equal(withoutAsides('<p>a</p><aside>x<aside>y</aside>z</aside><p>b</p>'), '<p>a</p><p>b</p>');
  assert.equal(withoutAsides('<aside>never closed<p>c</p>'), '');
  assert.equal(withoutAsides('</aside><p>d</p>'), '<p>d</p>');
  assert.equal(withoutAsides(null), '');
});

test('what earlier versions wrote for the GM is found: GM notes pages, GM-only pages and secret blocks', () => {
  const plan = strayGmPages([
    { id: 'a', gm: false, ownership: -1, content: '<p>Open</p>' },
    { id: 'b', gm: true, ownership: 0, content: '<p>Plague</p>' },
    { id: 'c', gm: false, ownership: 0, content: '<p>Cult</p>' },
    { id: 'd', gm: false, ownership: -1, content: '<p>Seat</p><section class="secret" id="secret-x1"><p>The cult meets here.</p></section><p>Big</p>' },
  ]);
  assert.deepEqual(plan.remove, ['b', 'c']);
  assert.deepEqual(plan.update, [{ _id: 'd', 'text.content': '<p>Seat</p><p>Big</p>' }]);
  assert.deepEqual(strayGmPages([]), { remove: [], update: [] });
  assert.equal(withoutSecretBlocks('<section class="secret" id="s"><p>x</p></section>y'), 'y');
});

test('the GM view has the GM notes, GM paragraphs and GM-only connections, cleaned', () => {
  const enc = {
    entries: [{ id: 1, name: 'Altdorf', category: 'location', notes: '<p>Seat</p><aside onclick="x()">Cult here<script>1</script></aside>', gm_notes: '<p>Plague</p><img src=x onerror=alert(1)>', is_secret: false },
      { id: 3, name: 'Cult <b>', notes: '<p>Hidden</p>', is_secret: true }],
    relations: [{ from_id: 3, to_id: 1, type_id: 6, note: 'below', is_secret: true }],
    relation_types: [{ id: 6, label: 'Hides in', inverse_label: 'Hides' }],
  };
  const v = gmView(enc, 1);
  assert.equal(v.name, 'Altdorf');
  assert.ok(v.html.includes('<aside>Cult here</aside>'));
  assert.ok(v.html.includes('<h2>GM notes</h2><p>Plague</p>'));
  assert.ok(v.html.includes('Hides Cult &lt;b&gt;: below <em>(GM only)</em>'));
  assert.ok(!/onerror|onclick|<script|<img/i.test(v.html), v.html);
  assert.equal(gmView(enc, 3).secret, true);
  assert.match(gmView(enc, 3).html, /GM-only entry/);
  assert.equal(gmView(enc, 99), null);
});

test('the lookup finds an entry by its name or another name, exact matches first', () => {
  const entries = [{ id: 1, name: 'Fordham', aliases: [] }, { id: 2, name: 'Burnt Ford', aliases: ['The Crossing'] }, { id: 3, name: 'Ford', aliases: [] }];
  assert.deepEqual(lookup(entries, 'ford').map(e => e.name), ['Ford', 'Fordham', 'Burnt Ford']);
  assert.deepEqual(lookup(entries, 'crossing').map(e => e.name), ['Burnt Ford']);
  assert.deepEqual(lookup(entries, '  '), []);
});

test('a key is for one address: the same site however it is typed, and no other', () => {
  assert.equal(sameSite('https://x.test/almanac/', 'x.test/almanac/index.html#/c/3'), true);
  assert.equal(sameSite('https://X.test/almanac', 'https://x.test/almanac'), true);
  assert.equal(sameSite('https://x.test/almanac', 'https://x.test.evil.example/almanac'), false);
  assert.equal(sameSite('https://x.test/almanac', 'http://x.test/almanac'), false);
  assert.equal(sameSite('https://x.test/almanac', 'https://x.test/other'), false);
  assert.equal(sameSite('', ''), false);
  assert.equal(sameSite('https://x.test', ''), false);
});

test('notes from the site are cleaned to plain formatting before they reach a journal page', () => {
  assert.equal(cleanHtml('<p>Hi <strong>there</strong></p><aside>Hidden</aside>'), '<p>Hi <strong>there</strong></p><aside>Hidden</aside>');
  assert.equal(cleanHtml('<p onclick="x()" style="color:red">A<script>alert(1)</script>B</p>'), '<p>AB</p>');
  assert.equal(cleanHtml('<img src=x onerror=alert(1)><svg><a href="javascript:1">x</a></svg>ok'), 'ok');
  assert.equal(cleanHtml('<a href="javascript:alert(1)">x</a> <a href="https://e.test/?a=1&amp;b=2" onmouseover="x">y</a>'), '<a>x</a> <a href="https://e.test/?a=1&amp;b=2">y</a>');
  assert.equal(cleanHtml('<a href=" java\nscript:alert(1)">x</a>'), '<a>x</a>');
  assert.equal(cleanHtml('<div class="secret">x</div><span>y</span><br/><hr>'), 'xy<br><hr>');
  assert.equal(cleanHtml('1 < 2 and <b'), '1 &lt; 2 and &lt;b');
  assert.equal(cleanHtml('<p title="a>b">t</p><p title=\'x>y\'>u</p>'), '<p>t</p><p>u</p>');
  assert.equal(cleanHtml('<scr<script>x</script>ipt>alert(1)</script>'), 'alert(1)');   // pieced back together, it is still only text
  assert.equal(cleanHtml('<iframe src="//e.test">in<!-- c --><style>p{}</style>out'), '');
  assert.equal(cleanHtml(null), '');
  // and so the journal's pages hold nothing the site slipped into a note
  const plan = journalPages({ entries: [{ id: 1, name: 'Inn', notes: '<p>Fine</p><img src=x onerror=alert(1)><aside onclick="x()">Cellar<script>1</script></aside>', gm_notes: '<p>GM</p><iframe src="//e.test"></iframe>' }] }, [], (() => { let n = 0; return () => `id${++n}`; })());
  const html = plan.create.map(p => p.text.content).join('\n');
  assert.ok(!/onerror|onclick|<script|<img|<iframe/i.test(html), html);
  assert.equal(html, '<p>Fine</p>');
});
