const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const read = name => readFileSync(path.join(root, name), 'utf8');
const renderer = read('widget/src/renderer.js');
const snippets = [
  renderer.slice(renderer.indexOf('function fmtDate('), renderer.indexOf('function escHtml(')),
  renderer.slice(renderer.indexOf('function rosterDayOffset('), renderer.indexOf('function _creditWRVUToday(')),
  renderer.slice(renderer.indexOf('function _shiftElapsedFraction('), renderer.indexOf('function _expectedWRVUByNow(')),
];
const widget = vm.createContext({});
for (const snippet of snippets) vm.runInContext(snippet, widget);
const source = read('edge-functions/widget-data/index.ts');
const feed = vm.createContext({});
vm.runInContext(stripTypeScriptTypes(source.slice(source.indexOf('function _icsEscape('), source.indexOf('Deno.serve('))), feed);

const state = {
  irCalls: [{id: 8, physId: 4, date: '2026-10-30', callType: 'weekend'}],
  drShifts: [{id: 9, physId: 4, date: '2026-10-31', shift: '3rd'}],
  cfg: { shiftTimes: {'IR Call': {dep: '18:15', ret: '07:45'}}, wRVUDefaults: {'3rd': 20} },
};

test('subscription preserves the local Fri–Mon interval and includes calls already in progress at the window boundary', () => {
  const middle = new Date('2026-12-01T12:00:00Z'); // Window begins Nov 1.
  const ics = feed.buildICSForPhysician(state, 4, 'Synthetic', middle);
  assert.match(ics, /UID:irc-8@[^\r]+\r\nDTSTAMP:[^\r]+\r\nDTSTART:20261030T181500\r\nDTEND:20261102T074500/);
  assert.doesNotMatch(feed.buildICSForPhysician(state, 5, 'Control', middle), /UID:irc-8/);
  assert.doesNotMatch(feed.buildICSForPhysician(state, 4, 'Synthetic', new Date('2026-12-03T12:00:00Z')), /UID:irc-8/);
});

for (const zone of ['UTC', 'America/Indiana/Indianapolis']) {
  test('desktop roster dates and overnight pace across the fall clock change in ' + zone, () => {
    const previous = process.env.TZ;
    process.env.TZ = zone;
    try {
      for (const [day, expected] of [['2026-10-29', false], ['2026-10-30', true], ['2026-11-01', true], ['2026-11-02', true], ['2026-11-03', false]]) {
        const now = new Date(day + 'T12:00:00');
        assert.equal(widget.computeDayDigest(state, 4, day, now).onCall, expected);
      }
      const now = new Date('2026-11-01T02:00:00');
      const digest = widget.computeDayDigest(state, 4, '2026-11-01', now);
      const night = digest.shifts.find(s => s.kind === 'DR');
      assert.ok(night);
      assert.equal(widget._shiftElapsedFraction(night, now.getTime()), zone === 'UTC' ? 3/8 : 4/9);
      assert.equal(widget.computeDayDigest(state, 4, '2026-11-01', new Date('2026-11-01T07:00:00')).shifts.some(s => s.kind === 'DR'), false);
    } finally {
      if (previous == null) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}
