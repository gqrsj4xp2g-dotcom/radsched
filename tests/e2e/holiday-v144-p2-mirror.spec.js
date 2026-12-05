// rs-v144, package 2 (part 1 of 2) — the IR calendar mirror follows the POOL the holiday assignment names, and
// nothing changes holiday call behind the Holiday Call page's back. Audit ids (rs-v140 deep check):
//  • A1-3 / a2-F3  the mirror filed the call under the physician's own group; a holder who changed group took the
//                  other group's holiday call at the next load.
//  • a2-F8         two holders of one pool on one IR call slot: "whichever row is stored last" was on the calendar,
//                  both got a paired shift, nothing said so. Live, this season: IR South's Christmas weekend 2026
//                  ("Christmas" → 205, "Christmas Day" → 206) and IR South Thu Dec 31, 2026 ("New Year's Eve" → 201,
//                  "NY" → 203).
//  • a2-F9         the holiday holder's paired procedure shift ignored their call-day site rule.
//  • A1-11         a holder whose IR FTE went to 0 kept the "(Holiday)" calls and the paired shift for good.
//  • A1-6 / a2-F7  a holiday call edited or removed on the IR call list was accepted and undone at the next load.
//  • a2-F10 / F21  the IR week grid did not know holiday blocks; a fifth, unlabelled weekday cell.
//  • F18           the DR side of the sync deleted evening / overnight (2nd / 3rd) shifts on every block date.
// Every test fails on rs-v141 (the release before).
const { test, expect } = require('@playwright/test');
const { DEFS, ROWS, NORTH, SRC, boot } = require('./holiday-v144-p2-lib');
const { bootA1, defY, rowsY, XM27, TG27 } = require('./holiday-v144-a1-lib');

// In the page: the helpers of the lib, and quiet dialogs that log what was asked. A question about an assignment
// the physician already has ("… already has a … holiday assignment on … Add anyway?") is answered No.
const PRELUDE = `
  const F = {}; for (const k of Object.keys(SRC)) F[k] = new Function('return ' + SRC[k])();
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const asked = [], said = [], toasts = [];
  let answer = m => !/already has an? .*holiday assignment/.test(m);
  window.confirm = m => { asked.push(String(m)); return !!answer(String(m)); };
  window.alert = m => { said.push(String(m)); };
  const dec = h => { const t = document.createElement('textarea'); t.innerHTML = String(h || '').replace(/<[^>]+>/g, ' '); return t.value; };
  _rsConfirm = async o => { asked.push('DIALOG: ' + String((o && o.title) || '') + ' ' + dec(o && o.bodyHtml)); return true; };
  { const t0 = _toast; _toast = (m, t) => { toasts.push(String(m)); try { return t0(m, t); } catch (_) {} }; }
  _notify = async () => {};
  const T = s => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const holCalls = (g, d0, d1) => S.irCalls.filter(c => c.irGroup === g && /\\(Holiday\\)/.test(c.notes || '') && c.date >= d0 && c.date <= d1).map(c => c.callType + ' ' + c.date + ' ' + c.physId).sort();
`;
const run = (page, body, extra) => page.evaluate(new Function('args', `return (async ({ SRC, DEFS, ROWS, NORTH, X }) => { ${PRELUDE} ${body} })(args);`), { SRC, DEFS, ROWS, NORTH, X: extra || null });

test('A1-3 / a2-F3: a North physician assigned IR South\'s Thanksgiving is on SOUTH\'s calendar, North\'s holder keeps theirs, and a load changes nothing', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    // South's Thanksgiving 2027 (Thu + Sat–Sun) is open; North's is held by 106062. 26388 is North and also takes South call.
    F.buildLive({ tg: 'block', tgHolder: null, north: NORTH, phys: list => { list.find(p => p.id === 26388).irCallPools = ['South']; } }, DEFS, ROWS);
    const slots = () => ({ North: holCalls('North', '2027-11-25', '2027-11-26'), South: holCalls('South', '2027-11-25', '2027-11-26') });
    const out = { before: slots() };
    await F.assignHol(26388, 'Thanksgiving', 2027, 'IR-South', ['2027-11-25', '2027-11-27', '2027-11-28']);
    out.asked = asked.find(m => /is not in the IR South group/.test(m)) || '';
    out.rows = S.holidays.filter(h => h.name === 'Thanksgiving' && h.year === 2027).map(h => h.group + ' ' + h.date + ' ' + h.physId).sort();
    out.after = slots();
    out.shift = S.irShifts.filter(s => s.physId === 26388 && s.date === '2027-11-25').map(s => s.site + '|' + s.irGroup);
    out.reload = await F.reload();
    out.afterLoad = slots();
    return out;
  `);
  expect(r.before).toEqual({ North: ['daily 2027-11-25 106062', 'weekend 2027-11-26 106062'], South: [] });
  expect(r.asked).toContain('is not in the IR South group');                 // the app's own cross-pool question
  expect(r.rows).toEqual(['IR-North 2027-11-25 106062', 'IR-North 2027-11-27 106062', 'IR-North 2027-11-28 106062',
    'IR-South 2027-11-25 26388', 'IR-South 2027-11-27 26388', 'IR-South 2027-11-28 26388']);
  // rs-v141: North [daily 26388, weekend 26388] (106062's holiday call deleted), South [] — and it stayed so after a load
  const want = { North: ['daily 2027-11-25 106062', 'weekend 2027-11-26 106062'], South: ['daily 2027-11-25 26388', 'weekend 2027-11-26 26388'] };
  expect(r.after, 'IR holiday calls right after the assignment').toEqual(want);
  expect(r.shift, 'the paired shift is at the physician\'s own site, in their own group').toEqual(['CHN|North']);
  expect(r.afterLoad, 'IR holiday calls after the next load').toEqual(want);
  expect(r.reload, 'the next load writes and saves nothing').toMatchObject({ saves: 0, same: true });
});

test('a2-F3: a physician with no primary group who takes call in South holds South\'s Thanksgiving: the IR calendar shows them', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'block', tgHolder: null, north: NORTH, sync: false, phys: list => { list.push(Object.assign({}, list.find(p => p.id === 203), { id: 900001, last: 'X900001', irGroup: '', irSitePrim: '', irCallPools: ['South'] })); } }, DEFS, ROWS);
    // the rows as the lottery writes them (one per date), then what a load does
    _isRestoring = true; ['2027-11-25', '2027-11-27', '2027-11-28'].forEach((date, i) => S.holidays.push({ id: 995000 + i, year: 2027, name: 'Thanksgiving', date, physId: 900001, group: 'IR-South', notes: 'Auto-lottery (weighted)' })); _isRestoring = false;
    _resyncAllHolidaysCore(); _markDateIdxDirty();
    const out = { south: holCalls('South', '2027-11-25', '2027-11-26'), north: holCalls('North', '2027-11-25', '2027-11-26') };
    out.reload = await F.reload(); out.southAfterLoad = holCalls('South', '2027-11-25', '2027-11-26');
    return out;
  `);
  // rs-v141: South [] — a holder with no group of their own was not mirrored at all
  expect(r.south).toEqual(['daily 2027-11-25 900001', 'weekend 2027-11-26 900001']);
  expect(r.north).toEqual(['daily 2027-11-25 106062', 'weekend 2027-11-26 106062']);
  expect(r.southAfterLoad).toEqual(r.south);
  expect(r.reload.saves).toBe(0);
});

test('A1-3: a holiday holder moved South → North on the Physicians page is told, keeps SOUTH\'s holiday call, and North\'s holder stays on North\'s', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'block', tgHolder: 103840, north: NORTH }, DEFS, ROWS);
    if (typeof _repopulateIRGroupSelects === 'function') _repopulateIRGroupSelects();
    const slots = () => ({ North: holCalls('North', '2027-11-25', '2027-11-26'), South: holCalls('South', '2027-11-25', '2027-11-26') });
    const out = { before: slots() };
    nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); await wait(40);
    editPhys(103840); await wait(20);
    const g = document.getElementById('p-irgrp');
    if (![...g.options].some(o => o.value === 'North')) { const o = document.createElement('option'); o.value = 'North'; o.textContent = 'North'; g.appendChild(o); }
    g.value = 'North';
    toasts.length = 0;
    submitPhys(); await wait(40);
    out.group = S.physicians.find(p => p.id === 103840).irGroup;
    out.told = toasts.find(m => /holiday call/i.test(m)) || '';
    out.audit = (S.auditLog || []).some(e => e.action === 'phys.irGroupWithHolidayCall');
    out.rows = S.holidays.filter(h => h.physId === 103840 && h.name === 'Thanksgiving').map(h => h.group + ' ' + h.date).sort();
    out.reload1 = await F.reload();
    out.afterLoad = slots();
    out.reload2 = await F.reload();
    // A1-11: the holder has left the pool — deleting the assignment still takes the pool's holiday calls and the paired shift
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(40);
    holTab('assignments', document.querySelectorAll('#hol-tabs .tab')[1]); await wait(30);
    for (let i = 0; i < 4; i++) { const h = S.holidays.find(x => x.physId === 103840 && x.name === 'Thanksgiving' && x.year === 2027); if (!h) break; await deleteHoliday(h.id); await wait(40); }
    out.afterDelete = { slots: slots(), shifts: S.irShifts.filter(s => s.physId === 103840 && s.date === '2027-11-25').length };
    return out;
  `);
  expect(r.group).toBe('North');
  expect(r.before).toEqual({ North: ['daily 2027-11-25 106062', 'weekend 2027-11-26 106062'], South: ['daily 2027-11-25 103840', 'weekend 2027-11-26 103840'] });
  // the admin is told what happens to the holiday call (rs-v141: nothing was said)
  expect(r.told).toMatch(/S103840 holds holiday call: Thanksgiving 2027 for IR South \(Thu Nov 25 \+ Sat–Sun Nov 27–28, 2027\)\. It stays the call of the pool it was assigned for/);
  expect(r.told).toMatch(/↔ Reassign on Holiday Call → Assignments/);
  expect(r.audit).toBe(true);
  expect(r.rows).toEqual(['IR-South 2027-11-25', 'IR-South 2027-11-27', 'IR-South 2027-11-28']);   // nobody's assignment changed
  // rs-v141: at the next load 103840 took NORTH's Thanksgiving call (106062 off the calendar) and the load saved
  expect(r.afterLoad).toEqual(r.before);
  expect(r.reload2, 'a second load writes nothing').toMatchObject({ saves: 0, same: true });
  expect(r.afterDelete).toEqual({ slots: { North: r.before.North, South: [] }, shifts: 0 });
});

test('a2-F8: this season\'s two collisions (IR South Christmas weekend 2026, Dec 31, 2026) — one holder on the calendar whatever the order of the rows, no paired shift for the other, and the conflict is shown on the Holiday tab, the IR calendar and Tools', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'thu', tgHolder: null }, DEFS, ROWS);                    // the live data, after a load
    const out = {};
    const cal = () => Object.fromEntries(S.irCalls.filter(c => /\\(Holiday\\)/.test(c.notes || '')).map(c => [c.irGroup + ' ' + c.callType + ' ' + c.date, c.physId]));
    const C = cal();
    out.calendar = { christmasWeekendSouth: C['South weekend 2026-12-25'], dec31South: C['South daily 2026-12-31'], dec24South: C['South daily 2026-12-24'] };
    out.pairedDec31South = S.irShifts.filter(s => s.date === '2026-12-31' && /holiday-sync/.test(s.notes || '') && [201, 203].includes(s.physId)).map(s => s.physId).sort();
    out.rows0 = S.holidays.length;
    // the same rows in another order: nothing moves, nothing is saved
    { const r0 = _isRestoring; _isRestoring = true; S.holidays = S.holidays.slice().reverse(); _isRestoring = r0; }
    out.reload = await F.reload();
    const C2 = cal();
    out.flipped = Object.keys(C).filter(k => C[k] !== C2[k]).map(k => k + ': ' + C[k] + ' → ' + C2[k]);
    // what rs-v141 left behind: a paired shift for the holder who is NOT on call (201 on Dec 31) is taken back, once
    _isRestoring = true; S.irShifts.push({ id: 998001, physId: 201, date: '2026-12-31', shift: '1st', site: 'CHS', sub: '', notes: 'Auto-paired with IR call (holiday-sync)', irGroup: 'South' }); _isRestoring = false; _markDateIdxDirty();
    const rl = await F.reload();
    out.leftover = { gone: !S.irShifts.some(s => s.id === 998001), saved: rl.saves > 0, thenQuiet: (await F.reload()).saves };
    out.rowsKept = S.holidays.length === out.rows0;
    // Holiday Call → Assignments
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(40);
    holTab('assignments', document.querySelectorAll('#hol-tabs .tab')[1]); await wait(30);
    const box = document.querySelector('#holt-assignments .hol-conflicts');
    out.notice = box ? T(box.textContent) : '';
    out.keepButtons = box ? [...box.querySelectorAll('button')].map(b => T(b.textContent)) : [];
    out.rowTags = document.querySelectorAll('#hol-tbody .hol-conflict-tag').length;
    // IR calendar, December 2026
    nav('ir-cal', document.querySelector('.snav-item[data-pg="ir-cal"]')); await wait(40);
    document.getElementById('irc-mo').value = '2026-12'; renderIRCal(); await wait(20);
    const cell = n => [...document.querySelectorAll('#irc-body .cal-day')].find(c => T(c.querySelector('.cal-num') && c.querySelector('.cal-num').textContent) === String(n));
    const marked = n => [...cell(n).querySelectorAll('.ev')].filter(e => e.querySelector('.irc-hol-conflict')).map(e => e.getAttribute('title'));
    out.cal25 = marked(25); out.cal31 = marked(31); out.cal24 = marked(24);
    // Tools → sanity checks
    const chk = _SANITY_CHECKS.find(c => c.id === 'holiday-ir-two-holders');
    out.sanity = chk ? chk.fn() : null;
    return out;
  `);
  // who is on the calendar: the one who already was (the live calendar: 206 and 203); 205 keeps Thu Dec 24
  expect(r.calendar).toEqual({ christmasWeekendSouth: 206, dec31South: 203, dec24South: 205 });
  // rs-v141: both 201 and 203 got an "Auto-paired with IR call (holiday-sync)" procedure shift on Dec 31
  expect(r.pairedDec31South, 'only the holder who is on call has the paired shift').toEqual([203]);
  // rs-v141: the reversed rows put 201 on Dec 31 instead and cost 2 saves
  expect(r.flipped, 'holders that change when the same rows are stored in another order').toEqual([]);
  expect(r.reload, 'a load with the same rows in another order saves nothing').toMatchObject({ saves: 0, same: true });
  expect(r.leftover).toEqual({ gone: true, saved: true, thenQuiet: 0 });
  expect(r.rowsKept, 'nobody\'s assignment rows were deleted').toBe(true);
  // shown: the Holiday tab
  expect(r.notice).toMatch(/2 IR holiday calls have two holders\./);
  expect(r.notice).toMatch(/IR South — the weekend call of Fri Dec 25, 2026 \(Fri→Mon\): S205, T through “Christmas” \(Fri–Sun Dec 25–27\) and S206, T through “Christmas Day” \(Fri–Sun Dec 25–27\)\. On the IR calendar now: S206, T\./);
  expect(r.notice).toMatch(/IR South — the call of Thu Dec 31, 2026: S201, T through “New Year's Eve” \(Thu Dec 31\) and S203, T through “NY” \(Thu Dec 31\)\. On the IR calendar now: S203, T\./);
  expect(r.keepButtons).toEqual(['Keep S205', 'Keep S206', 'Keep S201', 'Keep S203']);
  expect(r.rowTags).toBe(8);                                       // 205 ×3 + 206 ×3 on the weekend, 201 + 203 on Dec 31
  // shown: the IR calendar chips (the call chip and both holders' "Hol Call" chips) and their tooltips
  expect(r.cal25.length).toBe(3);
  r.cal25.forEach(t => expect(t).toMatch(/Two holders for this holiday call: S205, T and S206, T\. The IR calendar shows S206, T\. Pick one on Holiday Call → Assignments\./));
  expect(r.cal31.length).toBe(3);
  expect(r.cal24).toEqual([]);                                     // Thu Dec 24 has one holder
  // shown: Tools
  expect(r.sanity).toMatchObject({ status: 'warn', count: 2 });
  expect(r.sanity.detail).toMatch(/IR South, the call of Thu Dec 31, 2026: 2 holders — S201, T \(“New Year's Eve”: Thu Dec 31, 2026\) and S203, T \(“NY”: Thu Dec 31, 2026\)\. The IR calendar shows S203, T\./);
});

test('a2-F8: "Keep" settles a collision — the owner picks, only then the other holder\'s days on that call go, in one undo step', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'thu', tgHolder: null }, DEFS, ROWS);
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(40);
    holTab('assignments', document.querySelectorAll('#hol-tabs .tab')[1]); await wait(30);
    const snap = () => JSON.stringify([S.holidays, S.irCalls, S.irShifts]);
    const s0 = snap();
    const btn = [...document.querySelectorAll('#holt-assignments .hol-conflict-keep')].find(b => /Keep S205/.test(b.textContent));
    asked.length = 0; _undoLastSnapAt = 0;
    const steps0 = _undoStack.length;
    if (btn) btn.click(); await wait(120);                               // rs-v141: there is no notice and no button
    const out = { dialog: asked[0] || '' };
    out.wk = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2026-12-25').map(c => c.physId + ':' + c.notes);
    out.rows206 = S.holidays.filter(h => h.physId === 206 && h.year === 2026).length;
    out.rows205 = S.holidays.filter(h => h.physId === 205 && h.year === 2026).map(h => h.date).sort();
    out.left = typeof _holIRConflicts === 'function' ? _holIRConflicts().map(s => s.key) : null;
    out.notice = T((document.querySelector('#holt-assignments .hol-conflicts') || {}).textContent);
    out.audit = (S.auditLog || []).filter(e => e.action === 'holiday.conflictKeep').length;
    const kept = snap();
    out.undoSteps = _undoStack.length - steps0;
    undoLastEdit(); await wait(60);
    out.undone = snap() === s0;
    // again, then a load: nothing left to write
    renderHolTable(); _undoLastSnapAt = 0;
    { const b2 = [...document.querySelectorAll('#holt-assignments .hol-conflict-keep')].find(b => /Keep S205/.test(b.textContent)); if (b2) b2.click(); await wait(120); }
    out.again = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2026-12-25').map(c => c.physId);
    out.reload = (await F.reload()).saves;
    return out;
  `);
  expect(r.dialog).toMatch(/S205, T keeps IR South, the weekend call of Fri Dec 25, 2026 \(Fri→Mon\)\. This removes S206, T's “Christmas Day” assignment for Fri–Sun Dec 25–27, 2026\./);
  expect(r.wk).toEqual(['205:Christmas (Holiday)']);
  expect(r.rows206).toBe(0);
  expect(r.rows205).toEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  expect(r.left).toEqual(['South|daily|2026-12-31']);
  expect(r.notice).toMatch(/One IR holiday call has two holders\./);
  expect(r.audit).toBe(1);
  expect(r.undoSteps).toBe(1);
  expect(r.undone, 'one Undo puts the assignment, the call and the shifts back').toBe(true);
  expect(r.again).toEqual([205]);
  expect(r.reload, 'a load after the pick writes nothing').toBe(0);
});

test('a2-F9: the holiday call\'s paired shift honours the physician\'s call-day site rule (primary Riverview, "IR call → CHN"), as every regular call\'s does', async ({ page }) => {
  test.setTimeout(240000);
  await boot(page);
  const r = await run(page, `
    const rule = list => { list.find(p => p.id === 26386).callDayRules = [{ id: 1, callType: 'ir-call', requiredSite: 'CHN', notes: 'on call → CHN' }]; };
    const siteOn = (pid, d) => S.irShifts.filter(s => s.physId === pid && s.date === d && s.shift !== 'Home').map(s => s.site);
    const ok = d => callDayRulesOk(S.physicians.find(p => p.id === 26386), { physId: 26386, date: d, site: siteOn(26386, d)[0], shift: '1st', kind: 'ir-shift', irGroup: 'North' });
    const out = {};
    // the load-time mirror
    F.buildLive({ tg: 'block', tgHolder: 103840, phys: rule, north: [['Thanksgiving', 2027, 26386]] }, DEFS, ROWS);
    out.onLoad = { call: S.irCalls.filter(c => c.physId === 26386 && c.date === '2027-11-25').map(c => c.callType + ' ' + c.notes), site: siteOn(26386, '2027-11-25'), ruleOk: ok('2027-11-25') };
    out.note = S.irShifts.filter(s => s.physId === 26386 && s.date === '2027-11-25').map(s => s.notes);
    // the Assign form
    F.buildLive({ tg: 'block', tgHolder: 103840, phys: rule }, DEFS, ROWS);
    await F.assignHol(26386, 'Thanksgiving', 2027, 'IR-North', ['2027-11-25', '2027-11-27', '2027-11-28']);
    out.onAssign = { site: siteOn(26386, '2027-11-25'), ruleOk: ok('2027-11-25') };
    // control — the IR Call Builder (the choice was factored out of its Apply): regular calls still pair at CHN
    await F.iraa(2027, 'month', '2027-03', 'daily', 'North'); await F.iraaApply();
    const reg = S.irCalls.filter(c => c.physId === 26386 && c.callType === 'daily' && !/\\(Holiday\\)/.test(c.notes || ''));
    out.regular = { calls: reg.length, sites: [...new Set(reg.flatMap(c => siteOn(26386, c.date)))], ruleOk: reg.every(c => ok(c.date)) };
    // a physician with no such rule keeps the primary site
    out.plain = S.irCalls.filter(c => c.physId === 26391 && c.callType === 'daily').slice(0, 3).flatMap(c => siteOn(26391, c.date));
    return out;
  `);
  expect(r.onLoad.call).toEqual(['daily Thanksgiving (Holiday)']);
  // rs-v141: site ['Riverview'], ruleOk false
  expect(r.onLoad, 'paired shift created by the load-time mirror').toMatchObject({ site: ['CHN'], ruleOk: true });
  expect(r.note).toEqual(['Auto-paired with IR call (holiday-sync)']);
  expect(r.onAssign, 'paired shift created when the holiday is assigned').toEqual({ site: ['CHN'], ruleOk: true });
  expect(r.regular.calls).toBeGreaterThan(0);
  expect(r.regular).toMatchObject({ sites: ['CHN'], ruleOk: true });
  expect(r.plain.length).toBeGreaterThan(0);
  expect([...new Set(r.plain)]).toEqual(['CHE']);
});

test('A1-11: a holder whose IR FTE was set to 0 — deleting the assignment takes the "(Holiday)" calls and the paired shift with it', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'block', tgHolder: 103840 }, DEFS, ROWS);
    const mine = () => ({ calls: S.irCalls.filter(c => c.physId === 103840 && c.date >= '2027-11-25' && c.date <= '2027-11-26').map(c => c.callType + ' ' + c.date + ' ' + c.notes).sort(),
      shifts: S.irShifts.filter(s => s.physId === 103840 && s.date === '2027-11-25').map(s => s.notes) });
    const out = { before: mine() };
    _isRestoring = true; S.physicians.find(p => p.id === 103840).irFte = 0; _isRestoring = false;
    // what the Physicians page tells the admin on that save
    out.note = typeof _holGroupChangeNote === 'function' ? _holGroupChangeNote(S.physicians.find(p => p.id === 103840), 'South', 1) : '';
    out.reloadFte0 = (await F.reload()).same;                         // the assignment stands: its call stays as it is
    out.afterFte0 = mine();
    nav('holidays', document.querySelector('.snav-item[data-pg="holidays"]')); await wait(40);
    holTab('assignments', document.querySelectorAll('#hol-tabs .tab')[1]); await wait(30);
    for (let i = 0; i < 4; i++) { const h = S.holidays.find(x => x.physId === 103840 && x.name === 'Thanksgiving' && x.year === 2027); if (!h) break; await deleteHoliday(h.id); await wait(40); }
    out.rows = S.holidays.filter(x => x.physId === 103840 && x.name === 'Thanksgiving').length;
    out.after = mine();
    await F.reload(); out.afterLoad = mine();
    return out;
  `);
  expect(r.before).toEqual({ calls: ['daily 2027-11-25 Thanksgiving (Holiday)', 'weekend 2027-11-26 Thanksgiving (Holiday)'], shifts: ['Auto-paired with IR call (holiday-sync)'] });
  expect(r.reloadFte0).toBe(true);
  expect(r.afterFte0).toEqual(r.before);
  expect(r.rows).toBe(0);
  // rs-v141: both "(Holiday)" calls and the paired shift stayed on the IR calendar for good
  expect(r.after, 'IR calendar right after the assignment is deleted').toEqual({ calls: [], shifts: [] });
  expect(r.afterLoad, 'IR calendar after the next load').toEqual({ calls: [], shifts: [] });
  // and the admin was told, when the IR FTE went to 0, that the holiday call stays until it is reassigned or deleted
  expect(r.note).toBe('S103840 still holds holiday call: Thanksgiving 2027 for IR South (Thu Nov 25 + Sat–Sun Nov 27–28, 2027). With no IR FTE it stays on the IR calendar as it is until you reassign (↔) or delete (✕) it on Holiday Call → Assignments.');
});

test('A1-6 / a2-F7: editing or removing a holiday call on the IR call list (or the week grid) is refused with a pointer to Holiday Call → Assignments; a leftover "(Holiday)" call can still be removed', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.buildLive({ tg: 'block', tgHolder: 103840 }, DEFS, ROWS);
    const cal = () => ({ wk: (S.irCalls.find(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26') || {}).physId || null,
      thu: (S.irCalls.find(c => c.irGroup === 'South' && c.callType === 'daily' && c.date === '2027-11-25') || {}).physId || null });
    // a leftover: tagged "(Holiday)" with no assignment behind it, and a regular call (controls)
    _isRestoring = true;
    S.irCalls.push({ id: 997001, physId: 205, date: '2027-11-09', callType: 'daily', irGroup: 'South', site: '', notes: 'Veterans Day (Holiday)' });
    S.irCalls.push({ id: 997002, physId: 201, date: '2027-11-10', callType: 'daily', irGroup: 'South', site: '', notes: 'Auto' });
    _isRestoring = false; _markDateIdxDirty();
    const out = { before: cal() };
    nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]')); await wait(40);
    irBuilderTab('list', document.querySelectorAll('#page-ir-builder .tabs .tab')[2]); await wait(20);
    document.getElementById('irl-mo').value = '2027-11'; renderIRList(); await wait(20);
    const wk = S.irCalls.find(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26');
    const thu = S.irCalls.find(c => c.irGroup === 'South' && c.callType === 'daily' && c.date === '2027-11-25');
    const btn = (fn, id) => !!document.querySelector('#irl-tbody button[onclick="' + fn + '(' + id + ')"]');
    out.offered = { holEdit: btn('startEditIRCall', wk.id), holRemove: btn('removeIRCall', thu.id), link: document.querySelectorAll('#irl-tbody .irl-hol-link').length,
      leftoverRemove: btn('removeIRCall', 997001), regularEdit: btn('startEditIRCall', 997002) };
    // the functions behind the buttons refuse too
    said.length = 0;
    startEditIRCall(wk.id); await wait(20);
    out.editOpened = !!document.getElementById('irle-phys-' + wk.id);
    saveEditIRCall(wk.id); await wait(20);
    removeIRCall(thu.id); await wait(20);
    out.said = said.slice();
    // Sick Day → cover: the same holiday call is not handed to someone else behind the Holiday Call page's back
    { const tmp = document.createElement('select'); tmp.id = 'sick-cover-0'; tmp.innerHTML = '<option value="205">x</option>'; tmp.value = '205'; document.body.appendChild(tmp);
      said.length = 0; _applySickCover(103840, 0, { kind: 'irCall', id: wk.id, date: '2027-11-26', label: 'IR Call (weekend)' }); await wait(20); tmp.remove();
      out.sickSaid = said.slice(); }
    out.afterTry = cal();
    out.pairedShift = S.irShifts.filter(s => s.physId === 103840 && s.date === '2027-11-25').length;
    out.reload = await F.reload();
    out.afterLoad = cal();
    // week grid: the holiday call has no ✕ / Remove
    document.getElementById('irb-week').value = '2027-11-22'; document.getElementById('irb-grp').value = 'South';
    irBuilderTab('weekly', document.querySelectorAll('#page-ir-builder .tabs .tab')[0]); renderIRWeekBuilder(); await wait(30);
    const host = document.getElementById('irb-week-content');
    out.gridRemove = [...host.querySelectorAll('[onclick]')].filter(e => new RegExp('removeIRCall\\\\((' + wk.id + '|' + thu.id + ')\\\\)').test(e.getAttribute('onclick'))).length;
    // the link opens Holiday Call → Assignments
    document.getElementById('irl-mo').value = '2027-11'; renderIRList();
    { const lk = document.querySelector('#irl-tbody .irl-hol-link'); if (lk) lk.click(); await wait(60); }
    out.landed = document.getElementById('page-holidays').classList.contains('on') && document.getElementById('holt-assignments').style.display !== 'none';
    // controls: the leftover and the regular call are removed as before
    removeIRCall(997001); removeIRCall(997002); await wait(20);
    out.controlsGone = !S.irCalls.some(c => c.id === 997001 || c.id === 997002);
    return out;
  `);
  expect(r.before).toEqual({ wk: 103840, thu: 103840 });
  // rs-v141: ✏ and X were offered on the holiday calls, and both functions went through without a word
  expect(r.offered).toEqual({ holEdit: false, holRemove: false, link: 2, leftoverRemove: true, regularEdit: true });
  expect(r.editOpened).toBe(false);
  expect(r.said.length).toBe(3);
  r.said.forEach(m => expect(m).toMatch(/This is S103840, T's holiday call \(Thanksgiving, IR South\)\. Holiday call is changed on Holiday Call → Assignments — ↔ Reassign or ✕ there act on the whole block — and the IR calendar follows it\./));
  expect(r.sickSaid.length).toBe(1);
  expect(r.sickSaid[0]).toMatch(/This is S103840, T's holiday call \(Thanksgiving, IR South\)\. Holiday call is changed on Holiday Call → Assignments/);
  expect(r.afterTry).toEqual(r.before);
  expect(r.pairedShift).toBe(1);
  expect(r.reload, 'the next load has nothing to put back').toMatchObject({ saves: 0, same: true });
  expect(r.afterLoad).toEqual(r.before);
  expect(r.gridRemove).toBe(0);
  expect(r.landed).toBe(true);
  expect(r.controlsGone).toBe(true);
});

test('a2-F10 / F21: the IR week grid shows a block\'s slots as holiday call ("not assigned yet" or the holder), asks before a regular call goes on an open one, refuses on a held one, and has four weekday cells for four headings', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    const grid = async (monday, grp) => {
      nav('ir-builder', document.querySelector('.snav-item[data-pg="ir-builder"]')); await wait(30);
      irBuilderTab('weekly', document.querySelectorAll('#page-ir-builder .tabs .tab')[0]);
      document.getElementById('irb-week').value = monday; document.getElementById('irb-grp').value = grp; renderIRWeekBuilder(); await wait(30);
      const host = document.getElementById('irb-week-content'), tbl = host.querySelector('table'), row = tbl.querySelector('tbody tr');
      // the cell of a date: by its data-date, or (rs-v141 has none) by its position under the Mon–Thu headings
      const cell = d => row.querySelector('td[data-date="' + d + '"]') || (() => { const i = (parseDateLocal(d).getTime() - parseDateLocal(monday).getTime()) / 864e5; return i >= 0 && i < 4 ? row.children[1 + Math.round(i)] : null; })();
      const wkCard = host.querySelector('[data-wk="' + grp + '"]') || host.querySelectorAll('.card')[1];
      return { host, heads: tbl.querySelectorAll('thead th').length - 1, cells: row.children.length - 1, cell, wkCard,
        text: d => T(cell(d) && cell(d).textContent), picker: d => !!(cell(d) && cell(d).querySelector('select')), wk: T(wkCard && wkCard.textContent) };
    };
    const out = {};
    // ── an open block: Thanksgiving 2027 (Thu + Sat–Sun), nobody drawn for South ──
    F.buildLive({ tg: 'block', tgHolder: null }, DEFS, ROWS);
    let g = await grid('2027-11-22', 'South');
    out.open = { heads: g.heads, cells: g.cells, thu: g.text('2027-11-25'), wed: g.text('2027-11-24'), thuPicker: g.picker('2027-11-25'), wk: g.wk,
      friCell: g.cells > 4, links: g.host.querySelectorAll('.irb-hol-link').length };
    // "Assign … weekend call" on the open block asks first — No: nothing is added
    document.getElementById('irwk-phys-South').value = '201';
    asked.length = 0; answer = () => false;
    addIRWeekend('South', '2027-11-26'); await wait(30);
    out.askedWk = asked.slice(); out.addedAfterNo = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26').length;
    // the Thursday picker asks too
    asked.length = 0;
    { const sel = document.createElement('select'); sel.innerHTML = '<option value="201">x</option>'; sel.value = '201'; addIRCallFromGrid(sel, '2027-11-25', 'daily', 'South'); await wait(30); }
    out.askedThu = asked.slice(); out.thuAfterNo = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'daily' && c.date === '2027-11-25').length;
    // Yes: it is added as a regular call, and the grid says what it is
    answer = () => true; asked.length = 0;
    g = await grid('2027-11-22', 'South'); { const e = document.getElementById('irwk-phys-South'); if (e) e.value = '201'; }
    addIRWeekend('South', '2027-11-26'); await wait(30);
    out.addedAfterYes = S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26').map(c => c.physId + ' "' + c.notes + '"');
    g = await grid('2027-11-22', 'South'); out.wkRegular = g.wk;
    // … and when the holiday is assigned later, the regular call it takes the place of is named (it went without a word)
    answer = m => !/already has an? .*holiday assignment/.test(m); toasts.length = 0;
    await F.assignHol(103840, 'Thanksgiving', 2027, 'IR-South', ['2027-11-25', '2027-11-27', '2027-11-28']);
    out.replaced = { toast: toasts.find(m => /took the place/.test(m)) || '', audit: (S.auditLog || []).filter(e => e.action === 'holiday.replacedRegularCall').length,
      wk: S.irCalls.filter(c => c.irGroup === 'South' && c.callType === 'weekend' && c.date === '2027-11-26').map(c => c.physId + ' "' + c.notes + '"') };
    answer = () => true;
    // a regular weekend is not asked about
    asked.length = 0; g = await grid('2027-11-15', 'South'); out.regularWeek = { wk: g.wk, hol: g.host.querySelectorAll('.irb-hol').length };
    // ── the block held: 103840 holds South's Thanksgiving ──
    F.buildLive({ tg: 'block', tgHolder: 103840 }, DEFS, ROWS);
    g = await grid('2027-11-22', 'South');
    out.held = { thu: g.text('2027-11-25'), thuPicker: g.picker('2027-11-25'), wk: g.wk, wkPicker: !!document.getElementById('irwk-phys-South'), monAfter: g.text('2027-11-29') };
    said.length = 0; asked.length = 0;
    // (the card has no picker on a held block; the function behind the button refuses all the same)
    { const tmp = document.createElement('select'); tmp.id = 'irwk-phys-South'; tmp.innerHTML = '<option value="201">x</option>'; tmp.value = '201'; document.body.appendChild(tmp);
      addIRWeekend('South', '2027-11-26'); await wait(20); tmp.remove(); }
    { const sel = document.createElement('select'); sel.innerHTML = '<option value="201">x</option>'; sel.value = '201'; addIRCallFromGrid(sel, '2027-11-25', 'daily', 'South'); await wait(20); }
    out.refused = said.slice();
    // the Add IR Call form
    irBuilderTab('add', document.querySelectorAll('#page-ir-builder .tabs .tab')[1]); await wait(20);
    const set = (id, v) => { const e = document.getElementById(id); if (e) { if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === String(v))) { const o = document.createElement('option'); o.value = String(v); o.textContent = String(v); e.appendChild(o); } e.value = String(v); } };
    set('ird-phys', 201); set('ird-date', '2027-11-25'); set('ird-ctype', 'daily'); set('ird-grp', 'South');
    said.length = 0; addIRCallManual(); await wait(20);
    out.refusedForm = said.slice();
    out.heldCalls = holCalls('South', '2027-11-25', '2027-11-26').concat(S.irCalls.filter(c => c.irGroup === 'South' && !/\\(Holiday\\)/.test(c.notes || '') && c.date >= '2027-11-25' && c.date <= '2027-11-26').map(c => 'REGULAR ' + c.date));
    // a holiday Monday (Memorial Day 2027, Sat May 29 – Mon May 31, held by 200): the Monday cell is holiday call
    g = await grid('2027-05-31', 'South');
    out.memorialMon = { text: g.text('2027-05-31'), picker: g.picker('2027-05-31'), tue: g.text('2027-06-01'), tuePicker: g.picker('2027-06-01') };
    return out;
  `);
  // F21 — rs-v141: 4 headings, 5 cells (the fifth an unlabelled Friday "daily call" picker)
  expect(r.open.heads).toBe(4);
  expect(r.open.cells).toBe(4);
  expect(r.open.friCell).toBe(false);
  // a2-F10 — the open block is shown as holiday call (rs-v141: "— unassigned —" and "Assign Weekend Call", like any week)
  expect(r.open.thu).toMatch(/Thanksgiving — holiday call — not assigned yet\. Assign it on Holiday Call → Assignments\./);
  expect(r.open.wed).not.toMatch(/holiday/i);
  expect(r.open.thuPicker).toBe(true);
  expect(r.open.wk).toMatch(/South Group — IR Holiday Weekend Call/);
  expect(r.open.wk).toMatch(/Thanksgiving — holiday call — not assigned yet\./);
  expect(r.open.wk).toMatch(/Assign a regular weekend call anyway…/);
  expect(r.open.links).toBe(2);
  // … and a regular call there is asked about first (rs-v141: saved with no question)
  expect(r.askedWk.length).toBe(1);
  expect(r.askedWk[0]).toMatch(/The weekend of Fri Nov 26, 2027 \(Fri→Mon\) is holiday call for IR South \(Thanksgiving\) — not assigned yet\.[\s\S]*A regular call put here does not count as the holiday, and whoever is given the holiday later takes its place\.[\s\S]*Add a regular call anyway\?/);
  expect(r.addedAfterNo).toBe(0);
  expect(r.askedThu[0]).toMatch(/Thu Nov 25, 2027 is holiday call for IR South \(Thanksgiving\) — not assigned yet\./);
  expect(r.thuAfterNo).toBe(0);
  expect(r.addedAfterYes).toEqual(['201 ""']);
  expect(r.wkRegular).toMatch(/This is a regular call on a holiday weekend\. It does not count as the holiday, and whoever is given the holiday call takes its place\./);
  expect(r.replaced.toast).toBe("Holiday call took the place of a regular IR call: S201, T's IR South weekend call of Fri Nov 26, 2027. Regular rotation does not hold a holiday block's call.");
  expect(r.replaced.audit).toBe(1);
  expect(r.replaced.wk).toEqual(['103840 "Thanksgiving (Holiday)"']);
  expect(r.regularWeek.hol).toBe(0);
  expect(r.regularWeek.wk).toMatch(/South Group — IR Weekend Call/);
  // the held block: named, no picker, no Remove; the manual paths refuse and point to the Holiday Call page
  expect(r.held.thu).toMatch(/Thanksgiving — held by S103840, T\. Change it on Holiday Call → Assignments\./);
  expect(r.held.thuPicker).toBe(false);
  expect(r.held.wk).toMatch(/Thanksgiving — held by S103840, T \(Fri→Mon holiday weekend call\)\./);
  expect(r.held.wk).toMatch(/🏖 Holiday Call →/);
  expect(r.held.wk).not.toMatch(/Remove/);
  expect(r.held.wkPicker).toBe(false);
  expect(r.held.monAfter).not.toMatch(/holiday/i);                   // the Monday after a Thu + Sat–Sun block is a regular day
  expect(r.refused.length).toBe(2);
  expect(r.refused[0]).toMatch(/The weekend of Fri Nov 26, 2027 \(Fri→Mon\) is holiday call for IR South \(Thanksgiving\), held by S103840, T\. Holiday call is changed on Holiday Call → Assignments, not here\./);
  expect(r.refused[1]).toMatch(/Thu Nov 25, 2027 is holiday call for IR South \(Thanksgiving\), held by S103840, T\./);
  expect(r.refusedForm.length).toBe(1);
  expect(r.refusedForm[0]).toMatch(/Thu Nov 25, 2027 is holiday call for IR South \(Thanksgiving\), held by S103840, T\./);
  expect(r.heldCalls).toEqual(['daily 2027-11-25 103840', 'weekend 2027-11-26 103840']);
  expect(r.memorialMon.text).toMatch(/Memorial Day — held by S200, T \(Fri→Mon holiday weekend call\)\./);
  expect(r.memorialMon.picker).toBe(false);
  expect(r.memorialMon.tue).not.toMatch(/holiday/i);
  expect(r.memorialMon.tuePicker).toBe(true);
});

test('F18: the holiday sync leaves evening / overnight (2nd / 3rd) shifts on block dates alone; a non-holder\'s day shift still goes', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    const base = { first: 'T', drSubs: [], irSubs: [], address: '', irCallBlackouts: [], siteRules: [], tbRules: [], dayConditions: [], callDayRules: [], siteSeqRules: [], allowedSites: [], seqRules: null, drHomePctPref: null };
    const night = Object.assign({}, base, { id: 350, last: 'Night', role: 'DR', drFte: 1, irFte: 0, shiftElig: { s1: false, s2: false, s3: true, home: true, wknd: false } });
    F.a3Build({ withOldNY: false, extraPhys: [night] });
    // Thanksgiving 2027 (Thu Nov 25 + Sat–Sun Nov 27–28) held for DR: Neuro 1 day / 1 swing, General 4 / 4
    F.a3Hold('Thanksgiving', 2027, 301, 'DR', { sub: 'Neuroradiology', wshift: 'day' }); F.a3Hold('Thanksgiving', 2027, 302, 'DR', { sub: 'Neuroradiology', wshift: 'swing' });
    [304, 305, 306, 206].forEach(p => F.a3Hold('Thanksgiving', 2027, p, 'DR', { wshift: 'day' })); [307, 308, 309, 310].forEach(p => F.a3Hold('Thanksgiving', 2027, p, 'DR', { wshift: 'swing' }));
    _isRestoring = true; let id = 820000;
    for (let d = '2027-11-22'; d <= '2027-11-28'; d = addDays(d, 1)) {
      S.drShifts.push({ id: id++, physId: 350, date: d, shift: '3rd', site: 'At Home / Remote', sub: '', notes: 'night' });   // overnight, outside the holiday pool
      S.drShifts.push({ id: id++, physId: 316, date: d, shift: '2nd', site: 'At Home / Remote', sub: '', notes: 'evening' });
      S.drShifts.push({ id: id++, physId: 315, date: d, shift: 'Home', site: 'At Home / Remote', sub: '', notes: 'home' });
      S.drShifts.push({ id: id++, physId: 314, date: d, shift: '1st', site: 'CHN', sub: '', notes: 'day' });                     // a non-holder's hospital day shift
    }
    _isRestoring = false; _markDateIdxDirty();
    const on = (pid, sh) => S.drShifts.filter(s => s.physId === pid && s.shift === sh).map(s => s.date.slice(5)).sort();
    const out = { inPool: _holPoolPhysicians('DR').some(p => p.id === 350) };
    _resyncAllHolidaysCore(); _markDateIdxDirty();                          // every load / update from another device
    out.load = { third: on(350, '3rd'), second: on(316, '2nd'), home: on(315, 'Home'), day: on(314, '1st') };
    // the assignment-time path (_syncHolDRDates), on fresh shifts
    _isRestoring = true;
    ['2027-11-25', '2027-11-27', '2027-11-28'].forEach(d => { if (!S.drShifts.some(s => s.physId === 314 && s.date === d)) S.drShifts.push({ id: id++, physId: 314, date: d, shift: '1st', site: 'CHN', sub: '', notes: 'day' }); });
    _isRestoring = false; _markDateIdxDirty();
    _syncHolDRDates(301, ['2027-11-25', '2027-11-27', '2027-11-28'], 'Thanksgiving'); _markDateIdxDirty();
    out.assign = { third: on(350, '3rd'), second: on(316, '2nd'), day: on(314, '1st') };
    return out;
  `);
  const week = ['11-22', '11-23', '11-24', '11-25', '11-26', '11-27', '11-28'], offBlock = ['11-22', '11-23', '11-24', '11-26'];
  expect(r.inPool).toBe(false);                                   // 350 neither takes holiday call nor counts in the pool
  // rs-v141: third = second = ['11-22','11-23','11-24','11-26'] — Thu, Sat and Sun nights gone at every load, no trace
  expect(r.load.third, 'overnight shifts after a load').toEqual(week);
  expect(r.load.second, 'evening shifts after a load').toEqual(week);
  expect(r.load.home).toEqual(week);
  expect(r.load.day, 'what holiday DR call replaces still goes: the day shift of a non-holder').toEqual(offBlock);
  expect(r.assign.third).toEqual(week);
  expect(r.assign.second).toEqual(week);
  expect(r.assign.day).toEqual(offBlock);
});

// ── rs-v144 fix stage: the attack on the merged holiday batch (mirror) ────────────────────────────────────────
// Each of these failed on the merged batch before the fix stage (window.A1: holiday-v144-a1-lib.js).
//  • v144-A1-04 / 04b  a holder whose IR FTE went to 0: a notes edit took their call for good; a second holder
//                      of their slot was not shown as a conflict ("Keep" now puts the kept one on the call).
//  • v144-A1-05        a call-FTE-only holder whose rows were removed was told nothing.
//  • v144-A1-06        an IR pool with two holiday slots, both held, was flagged as a two-holder conflict.
//  • v144-A1-09        every load audited the same skipped shift pairing again.
//  • v144-A1-10        removing the physician on a two-holder slot left it empty until the next load.

test('v144-A1-04: a holder whose IR FTE went to 0 keeps the holiday call on the IR calendar through a notes edit, as the Physicians note promises', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    const p = _physById(1); _isRestoring = true; p.irFte = 0; p.role = 'MIXED'; p.drFte = 1; _isRestoring = false;
    out.note = _holGroupChangeNote(p, 'South', 1);
    out.load = await P.load();
    out.on0 = P.onCall(['2027-11-25'], 'South');
    await P.nav('assignments');
    startEditHoliday(9000); await P.wait(10);
    document.getElementById('hol-edit-notes-9000').value = 'covering for the group';
    P.gesture(); saveEditHoliday(9000); await P.wait(10);
    out.rows = S.holidays.map(h => `${h.physId} ${h.date} ${h.group}`);
    out.on1 = P.onCall(['2027-11-25'], 'South');
    out.reload = await P.load();
    out.on2 = P.onCall(['2027-11-25'], 'South');
    out.unfilledSouth = S.holidayDefs.flatMap(d => _holOpenIRCall(d).filter(o => o.pool === 'South').map(o => o.kind));
    return out;
  }, { defs: [defY(1, 'Thanksgiving', 2027, ['2027-11-25'])], rows: rowsY(9000, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South') });
  expect(r.note).toContain('With no IR FTE it stays on the IR calendar as it is until you reassign');
  expect(r.on0).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect(r.rows).toEqual(['1 2027-11-25 IR-South']);
  // rs-v144 merged batch, before the fix: '—' — saveEditHoliday removes the call (_removeHolidayIRCall finds it whatever the IR FTE) and
  // _syncHolidayToIRCall / the slot plan skip a physician who is not _irCallPhys, so nothing puts it back,
  // ever; the Holiday page and Unfilled still call IR South's Thanksgiving held.
  expect(r.on1).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect(r.on2).toEqual({ '2027-11-25': '1:daily:HOLIDAY' });
  expect(r.unfilledSouth).toEqual([]);
});

test('v144-A1-04b: a second holder added on the slot of a holder whose IR FTE went to 0 is shown as a two-holder conflict', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    const p = _physById(1); _isRestoring = true; p.irFte = 0; p.role = 'MIXED'; p.drFte = 1; _isRestoring = false;
    await P.nav('assignments');
    P.answer = m => !/OK: replace/.test(m);                         // whole block: yes · replace: no · add anyway: yes
    P.assign(2, '2027-12-24', 'IR-South', 'Christmas Eve', 2027);
    out.addAnyway = P.asked.some(m => /OK: add anyway/.test(m));
    out.rows = P.rows('IR-South');
    out.on = P.onCall(['2027-12-24'], 'South');
    out.conflicts = _holIRConflicts().length;
    out.notice = ((document.getElementById('hol-conflicts') || {}).textContent || '').trim();
    // the owner keeps S1 (IR FTE 0): S1 is on the call (the slot is not left empty), and loads leave it there
    P.gesture(); await holConflictKeep('South', 'weekend', '2027-12-24', 1);
    out.kept = P.onCall(['2027-12-24'], 'South');
    out.keptRows = P.rows('IR-South');
    out.keptConflicts = _holIRConflicts().length;
    out.keptLoad = await P.load();
    out.keptOn2 = P.onCall(['2027-12-24'], 'South');
    return out;
  }, {
    defs: [defY(1, 'Christmas Day', 2027, XM27), defY(2, 'Christmas Eve', 2027, ['2027-12-23', '2027-12-24'])],
    rows: rowsY(9000, 'Christmas Day', 2027, XM27, 1, 'IR-South'),
  });
  expect(r.addAnyway).toBe(true);
  expect(r.rows).toEqual(['1:2027-12-24', '1:2027-12-25', '1:2027-12-26', '2:2027-12-23', '2:2027-12-24']);
  expect(r.on).toEqual({ '2027-12-24': '2:weekend:HOLIDAY' });   // "the one assigned last", as the confirm said
  // rs-v144 merged batch, before the fix: 0 and no notice — S1 still holds the whole Christmas weekend, but is not in _holIRSlotPlan.
  expect(r.conflicts).toBe(1);
  expect(r.notice).toContain('two holders');
  expect(r.kept).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
  expect(r.keptRows).toEqual(['1:2027-12-24', '1:2027-12-25', '1:2027-12-26', '2:2027-12-23']);
  expect(r.keptConflicts).toBe(0);
  expect(r.keptLoad).toEqual({ saves: 0, same: true, audit: 0 });
  expect(r.keptOn2).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
});

test('v144-A1-05: a call-FTE-only holder whose call-FTE rows are removed on the Physicians page is told the holiday call stays (as for IR FTE → 0), with an audit entry', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    // C21: IR FTE 0, IR group South, call FTE 0.5 in North (rows) — a call-FTE-only holder of IR North
    P.build({ defs, rows, sync: true, phys: (L, base) => L.push(Object.assign({}, base, { id: 21, last: 'C21', role: 'IR', drFte: 0, irFte: 0, irGroup: 'South', irSitePrim: 'CHS', irCallFte: [{ group: 'North', fte: 0.5, from: '', to: '' }], shiftElig: { s1: true } })) });
    out.on0 = P.onCall(['2027-12-24'], 'North');
    nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); await P.wait(40);
    editPhys(21); await P.wait(20);
    out.formRows = document.querySelectorAll('#p-callfte .cfte-row').length;
    document.querySelector('#p-callfte .cfte-row .cfte-x').click(); await P.wait(20);
    P.toasts.length = 0;
    submitPhys(); await P.wait(40);
    out.stored = _physById(21).irCallFte || 'absent';
    out.irCallPhys = _irCallPhys(_physById(21));
    out.told = P.toasts.find(t => /holiday call/i.test(t)) || '';
    out.audit = P.audits(/irGroupWithHolidayCall/);
    out.onAfter = P.onCall(['2027-12-24'], 'North');               // the call stays as it is
    // the same through Physicians → bulk import: C21's rows moved from North to South (still takes call)
    const c21 = { id: 21, last: 'C21', role: 'IR', drFte: 0, irFte: 0, irGroup: 'South', irSitePrim: 'CHS', irCallFte: [{ group: 'North', fte: 0.5, from: '', to: '' }], shiftElig: { s1: true } };
    P.build({ defs, rows, sync: true, phys: (L, base) => L.push(Object.assign({}, base, c21)) });
    _xlPhysData = { willCreate: [], willUpdate: [{ _existingId: 21, irCallFte: [{ group: 'South', fte: 0.5, from: '', to: '' }] }] };
    await applyPhysImport(); await P.wait(20);
    out.importTold = P.toasts.find(t => /holiday call/i.test(t)) || '';
    out.importAudit = (S.auditLog || []).filter(a => (a.action || a.type || a.kind) === 'phys.irGroupWithHolidayCall').length;
    out.importOn = P.onCall(['2027-12-24'], 'North');
    return out;
  }, { defs: [defY(1, 'Christmas Day', 2027, XM27)], rows: rowsY(9000, 'Christmas Day', 2027, XM27, 21, 'IR-North') });
  expect(r.on0).toEqual({ '2027-12-24': '21:weekend:HOLIDAY' });
  expect(r.formRows).toBe(1);
  expect(r.stored).toBe('absent');
  expect(r.irCallPhys).toBe(false);                                 // no IR call any more, exactly like IR FTE → 0
  // rs-v144 merged batch, before the fix: no toast, no audit — _holGroupChangeNote's "gone" test is prevIrFte > 0, and this holder's was 0.
  expect(r.told).toContain('holds holiday call');
  expect(r.audit).toEqual(['phys.irGroupWithHolidayCall']);
  expect(r.onAfter).toEqual({ '2027-12-24': '21:weekend:HOLIDAY' });
  // bulk import, rows moved out of the holiday's pool: said and audited (it was silent), the call stays in North
  expect(r.importTold).toContain('no longer has call FTE in IR North');
  expect(r.importAudit).toBe(1);
  expect(r.importOn).toEqual({ '2027-12-24': '21:weekend:HOLIDAY' });
});

test('v144-A1-06: an IR pool with two holiday slots, both filled (as Auto-Assign now fills them), is not flagged as a two-holder conflict with "Keep" buttons', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    await P.nav('assignments');
    out.open = _holOpenCount(S.holidayDefs[0], 'IR-South');
    out.unfilled = _holOpenIRCall(S.holidayDefs[0]).length;
    out.conflicts = _holIRConflicts().map(s => s.key);
    out.keep = document.querySelectorAll('#hol-conflicts .hol-conflict-keep').length;
    out.sanity = (_SANITY_CHECKS.find(c => c.id === 'holiday-ir-two-holders').fn() || {}).status;
    out.check = P.check();
    out.load = await P.load();
    return out;
  }, { defs: [defY(1, 'Thanksgiving', 2027, TG27, { irSlotsByGroup: { South: 2 } })], rows: rowsY(9000, 'Thanksgiving', 2027, TG27, 1, 'IR-South').concat(rowsY(9100, 'Thanksgiving', 2027, TG27, 2, 'IR-South')) });
  expect(r.open).toBe(0);                                           // 2 slots, 2 holders: full, by the page's own count
  expect(r.unfilled).toBe(0);
  // rs-v144 merged batch, before the fix: both slots listed as conflicts, 4 "Keep" buttons (each deletes a holder the draw put there), sanity 'warn'.
  expect(r.conflicts).toEqual([]);
  expect(r.keep).toBe(0);
  expect(r.sanity).toBe('ok');
  expect(r.check).toEqual([]);
  expect(r.load).toEqual({ saves: 0, same: true, audit: 0 });
});

test('v144-A1-09: a load writes no audit entry when nothing changed — a holiday holder with a DR shift on the holiday weekday', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, phys: L => { const p = L.find(x => x.id === 1); p.role = 'MIXED'; p.drFte = 0.5; p.irFte = 0.5; } });
    _isRestoring = true; S.drShifts = [{ id: 7001, physId: 1, date: '2027-11-25', shift: '1st', site: 'CHS', sub: '' }]; _isRestoring = false;
    out.l1 = await P.load(); out.l2 = await P.load(); out.l3 = await P.load();
    out.audits = P.audits();
    return out;
  }, { defs: [defY(1, 'Thanksgiving', 2027, ['2027-11-25'])], rows: rowsY(9000, 'Thanksgiving', 2027, ['2027-11-25'], 1, 'IR-South') });
  expect(r.l2.saves).toBe(0);
  // rs-v144 merged batch, before the fix: audit 1 at every load ('irCall.autoPairSkipped', each also inserted into radscheduler_audit).
  expect(r.l2.audit).toBe(0);
  expect(r.l3.audit).toBe(0);
});

test('v144-A1-10: removing the physician who is on a two-holder slot puts the other holder on it at once — the next load saves nothing', async ({ page }) => {
  await bootA1(page);
  const r = await page.evaluate(async ({ defs, rows }) => {
    const P = window.A1, out = {};
    P.build({ defs, rows, sync: true });
    out.on0 = P.onCall(['2027-12-24'], 'South');
    nav('physicians', document.querySelector('.snav-item[data-pg="physicians"]')); await P.wait(30);
    P.gesture(); removePhys(2); await P.wait(30);
    out.on1 = P.onCall(['2027-12-24'], 'South');
    out.check = P.check();
    out.load = await P.load();
    return out;
  }, {
    defs: [defY(1, 'Christmas Day', 2027, XM27), defY(2, 'Christmas Eve', 2027, ['2027-12-23', '2027-12-24'])],
    rows: rowsY(9000, 'Christmas Day', 2027, XM27, 1, 'IR-South').concat(rowsY(9100, 'Christmas Eve', 2027, ['2027-12-23', '2027-12-24'], 2, 'IR-South')),
  });
  expect(r.on0).toEqual({ '2027-12-24': '2:weekend:HOLIDAY' });
  // rs-v144 merged batch, before the fix: '—' until the next load, which then gives it to S1 and saves (no message, no audit).
  expect(r.on1).toEqual({ '2027-12-24': '1:weekend:HOLIDAY' });
  expect(r.check).toEqual([]);
  expect(r.load.saves).toBe(0);
});
