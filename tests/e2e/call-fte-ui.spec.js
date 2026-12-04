// Call FTE by group — the physician profile and the Settings switch.
//
// The profile (editPhys / addPhys, saved by _saveEditPhys / addPhys) labels the IR FTE "IR FTE (daily work)"
// and, next to the IR group and the call-pool picker, has a "Call FTE by group" table: Group · Call FTE ·
// From · To · ✕ and "+ Add row". No rows = call follows the IR FTE in the IR group, which the empty-state
// sentence says. Under the rows a live summary for this year and next ("2027: North 0.50 (Jan–Jun) + Western
// 0.25 (Jul–Dec) → 0.374 call FTE · weekday limit … · weekend maximum 3") that never writes S. Save checks the
// rows (_callFteValidate): errors block with the rows marked, a total over 1.0 asks first. The Physicians list
// shows the call-FTE summary when it differs from the IR FTE. Settings has the switch "Weekday call: each pool
// covers its own weekdays, shared by call FTE" (cfg.irDailyOwnPool, absent = on); the weekday-maximum field
// says what it still does while the switch is on (holds a pool with less than 1.0 call FTE in all).
//
// Synthetic practice shaped like the live roster on 2026-12-03 (ids, FTEs, start dates); names are made up.
// The clock is pinned to 2026-12-03, so "this year and next" are 2026 and 2027.
const { test, expect } = require('@playwright/test');
const { openApp, launchSyntheticUser } = require('./helpers');

// Runs in the page.
function buildPractice(o) {
  o = o || {};
  _isRestoring = true;
  S.irGroups = (o.groups || ['North', 'South', 'Western']).slice();
  S.sites = [['CHN', 'North'], ['CHE', 'North'], ['Riverview', 'North'], ['CHS', 'South'], ['STFS', 'South'], ['Fran-Western', 'Western'], ['At Home / Remote', '']]
    .map(([name, irGroup]) => ({ name, irGroup, irAnchors: [], irFillins: [] }));
  // [id, last, irFte, drFte, group, start, prim, pools]
  const roster = [
    [26386, 'Nadler', 0.75, 0, 'North', '2024-07-08', 'Riverview', ['Western', 'South']],
    [26388, 'Novak', 1, 0, 'North', '', 'CHN', ['South', 'Western']],
    [26389, 'Nash', 1, 0, 'North', '', 'CHN', ['Western', 'South']],
    [26391, 'Noble', 1, 0, 'North', '2024-04-01', 'CHE', ['Western', 'South']],
    [26392, 'Norris', 0.5, 0, 'North', '', 'CHN', ['South', 'Western']],
    [106061, 'Nguyen', 1, 0, 'North', '', '', ['Western', 'South']],
    [200, 'Sato', 1, 0, 'South', '2025-07-05', 'CHS', []],
    [203, 'Stone', 1, 0, 'South', '', 'STFS', []],
    [206, 'Soto', 0.5, 0.5, 'South', '', 'CHS', []],
    [26500, 'Sharp', 0.2, 0, 'South', '2024-12-01', 'CHS', []],
    [103840, 'Starr', 1, 0, 'South', '2027-05-01', '', []],
    [106404, 'Sloan', 1, 0, 'South', '', '', ['North', 'Western']],
  ];
  S.physicians = roster.map(([id, last, irFte, drFte, irGroup, start, prim, pools]) => Object.assign({
    id, first: 'T', last, degree: 'MD', role: drFte > 0 ? 'MIXED' : 'IR', drFte, irFte, irGroup, irSitePrim: prim || null,
    drSubs: [], irSubs: [], address: '', shiftElig: { s1: true, wknd: false }, irCallBlackouts: [], siteRules: [], tbRules: [],
    dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [], irCallPools: pools.slice(),
  }, start ? { startDate: start } : {}));
  S.physicians.push({ id: 900, first: 'T', last: 'Dryden', degree: 'MD', role: 'DR', drFte: 1, irFte: 0, irGroup: null, drSubs: [], irSubs: [], shiftElig: { s1: true }, allowedSites: [] });
  S.irCalls = []; S.vacations = []; S.holidays = []; S.holidayDefs = []; S.irShifts = []; S.drShifts = []; S.weekendCalls = [];
  S.natLangRules = []; S.tumorBoards = []; S.clinics = []; S.openShifts = [];
  S.nextId = 90000;
  S.cfg = Object.assign({}, S.cfg, { irDailyMaxYr: 30, irWkndMaxYr: 7, irDailyMax: 30, irWkndMax: 7, irMax: 30 });
  if (o.ownPool === undefined) delete S.cfg.irDailyOwnPool; else S.cfg.irDailyOwnPool = o.ownPool;
  S.auditLog = [];
  _isRestoring = false;
  if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty();
  if (typeof _repopulateIRGroupSelects === 'function') _repopulateIRGroupSelects();
  nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]'));
}
const BUILD = buildPractice.toString();
const build = (page, o) => page.evaluate(({ src, o }) => new Function('return ' + src)()(o), { src: BUILD, o: o || {} });

const rowsLoc = page => page.locator('#p-callfte .cfte-row');
const formRows = page => page.$$eval('#p-callfte .cfte-row', els => els.map(e => [e.querySelector('.cfte-group').value, e.querySelector('.cfte-fte').value, e.querySelector('.cfte-from').value, e.querySelector('.cfte-to').value]));
const stored = (page, id) => page.evaluate(i => { const p = S.physicians.find(x => x.id === i); return p.hasOwnProperty('irCallFte') ? JSON.parse(JSON.stringify(p.irCallFte)) : 'absent'; }, id);
const audits = (page, action) => page.evaluate(a => (S.auditLog || []).filter(x => x.action === a).map(x => x.detail), action);
// What the page holds that an edit could change, and the save counter.
const snap = page => page.evaluate(() => ({ seq: _dirtySeq, phys: JSON.stringify(S.physicians), cfg: JSON.stringify(S.cfg), audit: (S.auditLog || []).length }));

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 3, 12));
  await openApp(page, '/index.html?e2e=call-fte-ui');
  await launchSyntheticUser(page, 'superuser');
});

test('profile: add call-FTE rows, the summary follows them without writing anything, save, reopen and see them; the list shows it', async ({ page }) => {
  await build(page);
  await page.evaluate(() => editPhys(26392));                     // Norris: IR FTE 0.5 in North, no rows
  await expect(page.locator('label[for="p-irfte"]')).toHaveText('IR FTE (daily work)');
  await expect(page.locator('#p-callfte-w')).toBeVisible();
  await expect(page.locator('#p-callfte-empty')).toHaveText('Takes call in North at the IR FTE (0.5). Add a row to set call by group and dates.');
  const sum = page.locator('#p-callfte-sum');
  await expect(sum.locator('[data-year="2026"]')).toHaveText(/^2026: North 0\.50 → 0\.50 call FTE · weekday limit \d+ · weekend maximum 4$/);
  await expect(sum.locator('[data-year="2027"]')).toHaveText(/^2027: North 0\.50 → 0\.50 call FTE · weekday limit \d+ · weekend maximum 4$/);
  const legacy2027 = await sum.locator('[data-year="2027"]').textContent();
  // The empty state follows the IR FTE and IR group as they are typed.
  await page.fill('#p-irfte', '0.6');
  await expect(page.locator('#p-callfte-empty')).toHaveText('Takes call in North at the IR FTE (0.6). Add a row to set call by group and dates.');
  await page.fill('#p-irfte', '0.5');
  await expect(page.locator('#p-callfte-empty')).toContainText('(0.5)');
  const s0 = await snap(page);

  // The first row is the IR group at the IR FTE, open-ended: nothing changes until it is edited.
  await page.click('#p-callfte-add');
  expect(await formRows(page)).toEqual([['North', '0.5', '', '']]);
  await expect(page.locator('#p-callfte-empty')).toHaveCount(0);
  await expect(sum.locator('[data-year="2027"]')).toHaveText(legacy2027);
  // North ends June 30; the next row starts the day after, in a group not used yet; pick Western at 0.25.
  await rowsLoc(page).nth(0).locator('.cfte-to').fill('2027-06-30');
  await page.click('#p-callfte-add');
  expect(await formRows(page)).toEqual([['North', '0.5', '', '2027-06-30'], ['South', '', '2027-07-01', '']]);
  // incomplete row: the summary waits and says what is missing
  await expect(page.locator('#p-callfte-msg')).toContainText('Row 2: call FTE must be more than 0 and at most 1.');
  await expect(page.locator('#p-callfte-msg')).toHaveClass(/hint/);
  await rowsLoc(page).nth(1).locator('.cfte-group').selectOption('Western');
  await rowsLoc(page).nth(1).locator('.cfte-fte').fill('0.25');
  await expect(sum.locator('[data-year="2027"]')).toHaveText(/^2027: North 0\.50 \(Jan–Jun\) \+ Western 0\.25 \(Jul–Dec\) → 0\.374 call FTE · weekday limit \d+ · weekend maximum 3$/);
  await expect(sum.locator('[data-year="2026"]')).toHaveText(/^2026: North 0\.50 → 0\.50 call FTE/);
  await expect(page.locator('#p-callfte-msg')).toBeEmpty();
  // Editing wrote nothing: no save queued, no physician field, no audit entry.
  const s1 = await snap(page);
  expect(s1).toEqual(s0);

  await page.click('#phys-submit-btn');
  expect(await stored(page, 26392)).toEqual([{ group: 'North', fte: 0.5, from: '', to: '2027-06-30' }, { group: 'Western', fte: 0.25, from: '2027-07-01', to: '' }]);
  expect(await page.evaluate(() => { const p = S.physicians.find(x => x.id === 26392); return [p.irFte, p.irGroup, p.irCallPools]; })).toEqual([0.5, 'North', ['South', 'Western']]);
  expect(await audits(page, 'phys.irCallFte')).toEqual([{ id: 26392, from: null, to: 'North 0.5 –2027-06-30; Western 0.25 2027-07-01–' }]);
  // The editor is back to "Add Physician" with no rows.
  await expect(page.locator('#phys-form-title')).toHaveText('Add Physician');
  expect(await rowsLoc(page).count()).toBe(0);
  // The list shows the call FTE (it differs from the IR FTE) for Norris only.
  const norris = page.locator('#phys-list .row', { hasText: 'Norris' });
  await expect(norris.locator('.cfte-list')).toContainText('2027: North 0.50 (Jan–Jun) + Western 0.25 (Jul–Dec) → 0.374 call FTE');
  await expect(norris.locator('.cfte-list')).toContainText('2026: North 0.50 → 0.50 call FTE');
  await expect(page.locator('#phys-list .cfte-list')).toHaveCount(1);

  // Reopen: the rows come back as saved, with their summary.
  await page.evaluate(() => editPhys(26392));
  expect(await formRows(page)).toEqual([['North', '0.5', '', '2027-06-30'], ['Western', '0.25', '2027-07-01', '']]);
  await expect(sum.locator('[data-year="2027"]')).toContainText('North 0.50 (Jan–Jun) + Western 0.25 (Jul–Dec) → 0.374 call FTE');
  // Saving again unchanged changes nothing and writes no audit entry.
  await page.click('#phys-submit-btn');
  expect((await audits(page, 'phys.irCallFte')).length).toBe(1);

  // Rows that come to the same as the IR FTE are not listed; the default row is not even stored.
  await page.evaluate(() => { S.physicians.find(x => x.id === 26388).irCallFte = [{ group: 'North', fte: 1, from: '', to: '2027-03-31' }, { group: 'North', fte: 1, from: '2027-04-01', to: '' }]; renderPhysicians(); });
  await expect(page.locator('#phys-list .cfte-list')).toHaveCount(1);
  await page.evaluate(() => editPhys(26389));
  await page.click('#p-callfte-add');
  await page.click('#phys-submit-btn');
  expect(await stored(page, 26389)).toBe('absent');
  expect((await audits(page, 'phys.irCallFte')).length).toBe(1);

  // Adding a physician with rows stores them and audits the change.
  await page.fill('#p-first', 'Ann'); await page.fill('#p-last', 'Newrows');
  await page.selectOption('#p-role', 'IR'); await page.fill('#p-irfte', '1'); await page.selectOption('#p-irgrp', 'South');
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(0).locator('.cfte-fte').fill('0.8');
  await page.click('#phys-submit-btn');
  const added = await page.evaluate(() => JSON.parse(JSON.stringify(S.physicians.find(x => x.last === 'Newrows'))));
  expect(added.irCallFte).toEqual([{ group: 'South', fte: 0.8, from: '', to: '' }]);
  expect(added.irFte).toBe(1);
  expect((await audits(page, 'phys.irCallFte')).slice(-1)[0]).toEqual({ id: added.id, from: null, to: 'South 0.8 –' });
  expect(await rowsLoc(page).count()).toBe(0);                     // the next physician starts with none
});

test('profile: two rows of the same group covering the same dates are refused — rows marked, nothing saved', async ({ page }) => {
  await build(page);
  await page.evaluate(() => editPhys(26392));
  await page.fill('#p-first', 'Changed');                          // must not be saved either
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(0).locator('.cfte-to').fill('2027-06-30');
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(1).locator('.cfte-group').selectOption('North');
  await rowsLoc(page).nth(1).locator('.cfte-fte').fill('0.5');
  await rowsLoc(page).nth(1).locator('.cfte-from').fill('2027-06-01');
  const s0 = await snap(page);
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss(); });
  await page.click('#phys-submit-btn');
  const msg = page.locator('#p-callfte-msg');
  await expect(msg).toHaveClass(/err/);
  await expect(msg).toContainText('Not saved — fix the call FTE rows:');
  await expect(msg).toContainText('Rows 1 and 2: two North rows cover the same dates (the beginning to 2027-06-30 and 2027-06-01 to open-ended) — make them one row, or change the dates.');
  await expect(page.locator('#p-callfte .cfte-row.cfte-bad')).toHaveCount(2);
  expect(dialogs).toBe(0);
  expect(await snap(page)).toEqual(s0);                            // nothing changed, no save queued
  expect(await stored(page, 26392)).toBe('absent');
  expect(await page.evaluate(() => S.physicians.find(x => x.id === 26392).first)).toBe('T');
  await expect(page.locator('#p-edit-id')).toHaveValue('26392');   // still editing, rows kept
  expect((await formRows(page)).length).toBe(2);
  // Fixing the dates clears the marks; the save goes through.
  await rowsLoc(page).nth(1).locator('.cfte-from').fill('2027-07-01');
  await expect(page.locator('#p-callfte .cfte-row.cfte-bad')).toHaveCount(0);
  await expect(msg).toBeEmpty();
  await page.click('#phys-submit-btn');
  expect(await stored(page, 26392)).toEqual([{ group: 'North', fte: 0.5, from: '', to: '2027-06-30' }, { group: 'North', fte: 0.5, from: '2027-07-01', to: '' }]);
  expect(await page.evaluate(() => S.physicians.find(x => x.id === 26392).first)).toBe('Changed');

  // A new physician with an unfinished row is not added.
  const n0 = await page.evaluate(() => S.physicians.length);
  await page.fill('#p-first', 'Bad'); await page.fill('#p-last', 'Row');
  await page.selectOption('#p-role', 'IR'); await page.fill('#p-irfte', '1');
  await page.click('#p-callfte-add'); await page.click('#p-callfte-add');   // second row: no call FTE yet
  await page.click('#phys-submit-btn');
  await expect(msg).toContainText('Row 2: call FTE must be more than 0 and at most 1.');
  expect(await page.evaluate(() => S.physicians.length)).toBe(n0);
});

test('profile: a call FTE over 1.0 in total is a warning that asks first — declined keeps the profile, accepted saves', async ({ page }) => {
  await build(page);
  await page.evaluate(() => editPhys(26389));                     // Nash: IR FTE 1 in North
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(0).locator('.cfte-fte').fill('0.75');
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(1).locator('.cfte-group').selectOption('Western');
  await rowsLoc(page).nth(1).locator('.cfte-fte').fill('0.5');
  await rowsLoc(page).nth(1).locator('.cfte-from').fill('2027-07-01');
  const warn = 'From 2027-07-01 the call FTE adds up to 1.25 (North 0.75 + Western 0.50) — more than 1.0.';
  await expect(page.locator('#p-callfte-msg')).toHaveClass(/warn/);
  await expect(page.locator('#p-callfte-msg')).toContainText(warn);
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toContainText('North 0.75 + Western 0.50 (Jul–Dec)');
  // decline
  let asked = null;
  page.once('dialog', d => { asked = d.message(); d.dismiss(); });
  const s0 = await snap(page);
  await page.click('#phys-submit-btn');
  await expect.poll(() => asked).toContain(warn);
  expect(asked).toContain('Save anyway?');
  expect(await snap(page)).toEqual(s0);
  expect(await stored(page, 26389)).toBe('absent');
  await expect(page.locator('#p-edit-id')).toHaveValue('26389');
  // accept
  page.once('dialog', d => d.accept());
  await page.click('#phys-submit-btn');
  expect(await stored(page, 26389)).toEqual([{ group: 'North', fte: 0.75, from: '', to: '' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }]);
});

test('profile: removing every row returns to the empty state and the IR-FTE behaviour; DR-only drops the rows', async ({ page }) => {
  await build(page);
  const before = await page.evaluate(() => { const p = _physById(26392); return { y: _callFteYear(p, 2027), w: _irCallMaxYear(p, 'weekend', 2027), d: _irCallMaxYear(p, 'daily', 2027) }; });
  await page.evaluate(() => {
    S.physicians.find(x => x.id === 26392).irCallFte = [{ group: 'South', fte: 1, from: '', to: '2027-06-30' }, { group: 'Western', fte: 0.5, from: '2027-07-01', to: '' }];
    renderPhysicians();
  });
  const changed = await page.evaluate(() => { const p = _physById(26392); return { y: _callFteYear(p, 2027), w: _irCallMaxYear(p, 'weekend', 2027) }; });
  expect(changed.y).not.toBeCloseTo(before.y, 3);
  await page.evaluate(() => editPhys(26392));
  expect((await formRows(page)).length).toBe(2);
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toContainText('South 1.00 (Jan–Jun) + Western 0.50 (Jul–Dec)');
  // ✕ on each row; focus stays in the table, then on "+ Add row"
  await rowsLoc(page).nth(0).locator('.cfte-x').click();
  expect(await formRows(page)).toEqual([['Western', '0.5', '2027-07-01', '']]);
  expect(await page.evaluate(() => document.activeElement.getAttribute('aria-label'))).toBe('Remove row 1');
  await rowsLoc(page).nth(0).locator('.cfte-x').click();
  expect(await page.evaluate(() => document.activeElement.id)).toBe('p-callfte-add');
  await expect(page.locator('#p-callfte-empty')).toHaveText('Takes call in North at the IR FTE (0.5). Add a row to set call by group and dates.');
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toHaveText(/^2027: North 0\.50 → 0\.50 call FTE/);
  await page.click('#phys-submit-btn');
  expect(await stored(page, 26392)).toBe('absent');
  expect(await audits(page, 'phys.irCallFte')).toEqual([{ id: 26392, from: 'South 1 –2027-06-30; Western 0.5 2027-07-01–', to: null }]);
  const after = await page.evaluate(() => { const p = _physById(26392); return { y: _callFteYear(p, 2027), w: _irCallMaxYear(p, 'weekend', 2027), d: _irCallMaxYear(p, 'daily', 2027) }; });
  expect(after).toEqual(before);
  await expect(page.locator('#phys-list .cfte-list')).toHaveCount(0);

  // A physician switched to DR only loses their rows (DR takes no IR call).
  await page.evaluate(() => { S.physicians.find(x => x.id === 26388).irCallFte = [{ group: 'Western', fte: 0.5, from: '', to: '' }]; editPhys(26388); });
  await page.selectOption('#p-role', 'DR');
  await expect(page.locator('#p-callfte-w')).toBeHidden();
  await page.click('#phys-submit-btn');
  expect(await stored(page, 26388)).toBe('absent');
});

test('Settings: the weekday own-pool switch is on when absent, round-trips, and the weekday maximum says it then only holds a pool with less than 1.0 call FTE', async ({ page }) => {
  await build(page);                                               // cfg.irDailyOwnPool absent
  await page.evaluate(() => { nav('settings', document.querySelector('.snav-item[data-pg="settings"]')); renderSettings(); });
  const cb = page.locator('#cfg-ir-ownpool'), note = page.locator('#cfg-ir-daily-off');
  await expect(page.locator('#cfg-ir-ownpool-w')).toContainText('Weekday call: each pool covers its own weekdays, shared by call FTE');
  await expect(cb).toBeChecked();
  await expect(note).toBeVisible();
  await expect(note).toContainText('this maximum then only holds a pool with less than 1.0 call FTE in all');
  expect(await page.locator('#cfg-ir-daily').evaluate(e => e.style.opacity)).toBe('');   // not dimmed: it is used
  expect(await page.evaluate(() => 'irDailyOwnPool' in S.cfg)).toBe(false);   // showing it writes nothing

  await cb.uncheck();
  expect(await page.evaluate(() => S.cfg.irDailyOwnPool)).toBe(false);
  await expect(note).toBeHidden();
  expect(await audits(page, 'cfg.irDailyOwnPool')).toEqual([{ from: true, to: false }]);
  expect(await page.evaluate(() => JSON.parse(JSON.stringify(_buildPersistedPayload('online'))).cfg.irDailyOwnPool)).toBe(false);
  // another Settings field saved later leaves the switch alone
  await page.fill('#cfg-ir-wknd', '8'); await page.dispatchEvent('#cfg-ir-wknd', 'change');
  expect(await page.evaluate(() => [S.cfg.irWkndMaxYr, S.cfg.irDailyOwnPool])).toEqual([8, false]);
  // shown again from the stored value
  await page.evaluate(() => { nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); nav('settings', document.querySelector('.snav-item[data-pg="settings"]')); renderSettings(); });
  await expect(cb).not.toBeChecked();
  // the profile summary says "weekday maximum" while it is off
  await page.evaluate(() => { nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); editPhys(26392); });
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toHaveText('2027: North 0.50 → 0.50 call FTE · weekday maximum 15 · weekend maximum 4');
  await page.evaluate(() => { cancelEditPhys(); nav('settings', document.querySelector('.snav-item[data-pg="settings"]')); renderSettings(); });

  await cb.check();
  expect(await page.evaluate(() => S.cfg.irDailyOwnPool)).toBe(true);
  await expect(note).toBeVisible();
  expect(await audits(page, 'cfg.irDailyOwnPool')).toEqual([{ from: true, to: false }, { from: false, to: true }]);
  await page.evaluate(() => { nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); editPhys(26392); });
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toHaveText(/^2027: North 0\.50 → 0\.50 call FTE · weekday limit \d+ · weekend maximum 4$/);
});

test('phone width (390 px): the profile with call-FTE rows and the Settings switch never scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await build(page, { groups: ['North', 'South', 'Western', 'A very long call group name for the phone layout'] });
  await page.evaluate(() => {
    S.physicians.find(x => x.id === 26392).irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '2027-06-30' }, { group: 'A very long call group name for the phone layout', fte: 0.375, from: '2027-07-01', to: '2027-12-31' }];
    editPhys(26392);
  });
  await page.click('#p-callfte-add');
  expect((await formRows(page))[2]).toEqual(['South', '', '2028-01-01', '']);   // a group not used yet, from the day after the row above
  await rowsLoc(page).nth(2).locator('.cfte-fte').fill('0.25');
  await page.locator('#p-callfte-w').scrollIntoViewIfNeeded();
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toBeVisible();
  const fit = () => page.evaluate(() => {
    const vw = document.documentElement.clientWidth, w = document.getElementById('p-callfte-w').getBoundingClientRect();
    const kids = [...document.querySelectorAll('#p-callfte-w *')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect());
    const rows = [...document.querySelectorAll('#p-callfte .cfte-row')].map(r => { const c = [...r.children].map(x => x.getBoundingClientRect()); return { right: Math.max(...c.map(x => x.right)), left: Math.min(...c.map(x => x.left)) }; });
    return { vw, scroll: document.documentElement.scrollWidth, body: document.body.scrollWidth, boxRight: w.right, maxRight: Math.max(...kids.map(k => k.right)), minLeft: Math.min(...kids.map(k => k.left)), rows,
      headShown: getComputedStyle(document.querySelector('#p-callfte .cfte-head')).display !== 'none', lblShown: getComputedStyle(document.querySelector('#p-callfte .cfte-lbl')).display !== 'none' };
  });
  const f = await fit();
  expect(f.scroll).toBeLessThanOrEqual(f.vw + 1);
  expect(f.body).toBeLessThanOrEqual(f.vw + 1);
  expect(f.maxRight).toBeLessThanOrEqual(f.vw + 0.5);
  expect(f.minLeft).toBeGreaterThanOrEqual(-0.5);
  f.rows.forEach(r => expect(r.right).toBeLessThanOrEqual(f.boxRight + 0.5));
  expect(f.rows.length).toBe(3);
  expect(f.headShown).toBe(false);                                 // labels sit in each row instead
  expect(f.lblShown).toBe(true);
  // the long group name is selectable and the row still fits
  expect(await rowsLoc(page).nth(1).locator('.cfte-group').inputValue()).toBe('A very long call group name for the phone layout');
  // Settings at phone width
  await page.evaluate(() => { cancelEditPhys(); nav('settings', document.querySelector('.snav-item[data-pg="settings"]')); renderSettings(); });
  await page.locator('#cfg-ir-ownpool-w').scrollIntoViewIfNeeded();
  const s = await page.evaluate(() => ({ vw: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
    right: Math.max(...[...document.querySelectorAll('#cfg-ir-ownpool-w, #cfg-ir-ownpool-w *, #cfg-ir-daily-off')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect().right)) }));
  expect(s.scroll).toBeLessThanOrEqual(s.vw + 1);
  expect(s.right).toBeLessThanOrEqual(s.vw + 0.5);
});

test('group names in the rows, the summary and the list are text, never markup', async ({ page }) => {
  const evil = '<img src=x onerror="window.__cfteXss=1">';
  await build(page, { groups: ['North', 'South', evil] });
  await page.evaluate(g => { S.physicians.find(x => x.id === 26392).irCallFte = [{ group: g, fte: 0.5, from: '', to: '' }]; renderPhysicians(); editPhys(26392); }, evil);
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toContainText(evil + ' 0.50');
  await expect(page.locator('#phys-list .cfte-list')).toContainText(evil);
  expect(await rowsLoc(page).nth(0).locator('.cfte-group').inputValue()).toBe(evil);
  // a stored row naming a group that no longer exists is shown, marked, and refused until fixed
  await page.evaluate(() => { S.physicians.find(x => x.id === 26392).irCallFte = [{ group: 'Gone <b>x</b>', fte: 0.5, from: '', to: '' }]; editPhys(26392); });
  await expect(rowsLoc(page).nth(0).locator('.cfte-group option:checked')).toHaveText('Gone <b>x</b> (not a call group)');
  await page.click('#phys-submit-btn');
  await expect(page.locator('#p-callfte-msg')).toContainText('Row 1: “Gone <b>x</b>” is not a call group any more (Settings → IR Groups).');
  expect(await page.evaluate(() => [document.querySelectorAll('img[src="x"], #p-callfte-w b, #phys-list .cfte-list b').length, window.__cfteXss || 0])).toEqual([0, 0]);
});

test('Physicians list: stored call-FTE rows that cannot be used are flagged, with what counts meanwhile; the profile says which row and why', async ({ page }) => {
  await build(page, { ownPool: true });
  await page.evaluate(() => {
    S.physicians.find(x => x.id === 26391).irCallFte = [{ group: 'North', fte: 0.6, from: '2027-08-01', to: '2027-03-31' }];   // From after To
    S.physicians.find(x => x.id === 26389).irCallFte = [{ group: 'East', fte: 0.5, from: '', to: '' }];                            // a group that no longer exists
    S.physicians.find(x => x.id === 26392).irCallFte = [{ group: 'North', fte: 0.5, from: '', to: '' }, { group: 'South', fte: 'x', from: '', to: '' }];
    renderPhysicians();
  });
  const row = name => page.locator('#phys-list .row', { hasText: name });
  await expect(row('Noble').locator('.cfte-list-warn')).toHaveText('⚠ 1 call FTE row cannot be used (a group that no longer exists, or an FTE or date that is not valid) — call follows the IR FTE (1) in North until the profile is fixed.');
  await expect(row('Nash').locator('.cfte-list-warn')).toContainText('call follows the IR FTE (1) in North');
  await expect(row('Norris').locator('.cfte-list-warn')).toContainText('only the other rows count');
  await expect(row('Novak').locator('.cfte-list-warn')).toHaveCount(0);
  await page.evaluate(() => editPhys(26391));
  await expect(page.locator('#p-callfte-msg')).toContainText('Row 1: “From” (2027-08-01) is after “To” (2027-03-31).');
});

test('profile (switch on): a pool with less than 1.0 call FTE in all is flagged under the summary as the rows are typed, without writing anything', async ({ page }) => {
  await build(page);
  await page.evaluate(() => editPhys(26389));                     // Nash: IR FTE 1 in North, no rows
  const s0 = await snap(page);
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(0).locator('.cfte-fte').fill('0.75');
  await page.click('#p-callfte-add');
  await rowsLoc(page).nth(1).locator('.cfte-group').selectOption('Western');
  await rowsLoc(page).nth(1).locator('.cfte-fte').fill('0.25');
  const note = page.locator('#p-callfte-sum .cfte-short[data-short-year="2027"]');
  await expect(note).toHaveCount(1);
  await expect(note).toContainText('2027: Western has less than 1.0 call FTE in all on');
  await expect(note).toContainText('(as little as 0.25)');
  await expect(page.locator('#p-callfte-sum [data-year="2027"]')).toContainText('North 0.75 + Western 0.25 → 1.00 call FTE · weekday limit');
  expect(await snap(page)).toEqual(s0);
  await rowsLoc(page).nth(1).locator('.cfte-fte').fill('1');      // 1.0 in Western: nothing to flag
  await expect(page.locator('#p-callfte-sum .cfte-short')).toHaveCount(0);
});
