// rs-v144, package 3 — the DR side and the reports treat a holiday block exactly as the Holiday Call page defines it.
// Audit ids (rs-v140 deep check):
//  • F03 / A1-4 / a2-F2  MLK Jr. Day, Presidents' Day and Veterans Day were blacked out by the "universal holiday"
//                        fallback although nothing defines them: no DR shifts, no IR call, a hand-added shift refused
//                        with the name of a definition that does not exist. The fallback is the six call holidays' own days.
//  • F14                 the DR weekend builders gave a DR holiday holder the weekend before / after their holiday weekend.
//  • F19                 DR Auto-Assign → Preview posted open shifts to the Shift Market (a preview that wrote S).
//  • F10                 DR Calendar Day / Week / List showed "0 DR assignments" on a holiday the Month view showed 10 holders for.
//  • F20                 Monthly Coverage Report Card reported every holiday date as an uncovered day.
//  • F06                 dashboard coverage banner: one pool's holder covered every pool; a holiday nobody holds was a
//                        regular Saturday / Sunday / weekday gap.
//  • F23                 Assignments → Filter Year was a fixed 2024–2027 list.
//  • F15                 "Bring existing holidays in line" and ↔ Reassign told nobody about the call they add or take away.
// Every test fails on rs-v141 (the release before).
const { test, expect } = require('@playwright/test');
const { SRC, boot } = require('./holiday-v144-p2-lib');

const PRELUDE = `
  const F = {}; for (const k of Object.keys(SRC)) F[k] = new Function('return ' + SRC[k])();
  const wait = ms => new Promise(res => setTimeout(res, ms));
  const asked = [], said = [], toasts = [], sent = [];
  let answer = () => true;
  window.confirm = m => { asked.push(String(m)); return !!answer(String(m)); };
  window.alert = m => { said.push(String(m)); };
  window.prompt = (m, d) => d;
  _rsConfirm = async () => true;
  { const t0 = _toast; _toast = (m, k) => { toasts.push(String(m)); try { t0(m, k); } catch (_) {} }; }
  _notify = async (kind, o) => { sent.push({ kind, physId: o.physId, subject: String(o.subject), body: String(o.body) }); };
  const T = s => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const go = pg => nav(pg, document.querySelector('.snav-item[data-pg="' + pg + '"]'));
  const setv = (id, v) => { const e = document.getElementById(id); if (!e) return; if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === String(v))) e.add(new Option(String(v), String(v))); e.value = String(v); };
  const quiet = fn => { const r0 = _isRestoring; _isRestoring = true; try { fn(); } finally { _isRestoring = r0; } if (typeof _markDateIdxDirty === 'function') _markDateIdxDirty(); if (typeof _invalidateCountCaches === 'function') _invalidateCountCaches(); };
  // DR Auto-Assign → Preview for one month
  const aaPreview = async (ym, typ) => { go('auto-assign'); await wait(20); setv('aa-mo', ym); setv('aa-type', typ); setv('aa-period', 'month'); previewAA(); await wait(60); };
  // Thanksgiving 2027 fully held: DR 10 (Neuro day + swing, General 4 + 4), as Settings → Holiday Call Needs asks
  const holdDR = name => {
    F.a3Hold(name, 2027, 301, 'DR', { sub: 'Neuroradiology', wshift: 'day' }); F.a3Hold(name, 2027, 302, 'DR', { sub: 'Neuroradiology', wshift: 'swing' });
    [304, 305, 306, 206].forEach(p => F.a3Hold(name, 2027, p, 'DR', { wshift: 'day' })); [307, 308, 309, 310].forEach(p => F.a3Hold(name, 2027, p, 'DR', { wshift: 'swing' }));
  };
`;
const run = (page, body, extra) => page.evaluate(new Function('args', `return (async ({ SRC, X }) => { ${PRELUDE} ${body} })(args);`), { SRC, X: extra || null });

// ───────────────────────────── F03 / A1-4 / a2-F2 ─────────────────────────────

test('F03 / A1-4 / a2-F2: MLK Jr. Day, Presidents\' Day, Juneteenth, Columbus Day and Veterans Day are regular days — staffed, addable by hand, audited, on call', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.a3Build({});
    const out = {};
    // Mon Jan 18, 2027 · Mon Feb 15, 2027 · Mon Jun 19, 2028 · Mon Oct 11, 2027 · Thu Nov 11, 2027 · Fri Nov 10, 2028 (Veterans Day observed)
    const days = ['2027-01-18', '2027-02-15', '2028-06-19', '2027-10-11', '2027-11-11', '2028-11-10'];
    out.defined = days.filter(d => S.holidayDefs.some(h => h.dates.includes(d)));
    out.blackout = days.filter(d => isHolidayBlackout(d));
    out.reason = days.map(d => _holidayReasonFor(d)).filter(Boolean).map(x => x.source + ':' + x.name);
    // DR Auto-Assign, January 2027 weekdays
    await aaPreview('2027-01', 'weekday');
    const pv = S.aaPreview || [];
    const hosp = d => pv.filter(a => a.date === d && a.type === 'wd').map(a => a.site).sort().join(',');
    out.aa = { total: pv.length, fri15: hosp('2027-01-15'), mlk18: hosp('2027-01-18'), all18: pv.filter(a => a.date === '2027-01-18').length };
    // by hand: DR Schedule Builder → a 1st shift for 304 on MLK Day
    go('dr-builder'); await wait(20);
    setv('sb-phys', 304); setv('sb-date', '2027-01-18'); setv('sb-shift', '1st'); setv('sb-site', 'CHN');
    const n0 = S.drShifts.length; said.length = 0; addDRShift();
    out.manual = { added: S.drShifts.length - n0, said: said.join(' ') };
    quiet(() => { S.drShifts = []; });
    // Unfilled Slots, nothing scheduled
    const uf = _scanUnfilled({ fromYM: '2027-01', months: 2, cat: 'dr' });
    out.uf = { fri15: uf.filter(x => x.date === '2027-01-15').length, mlk18: uf.filter(x => x.date === '2027-01-18').length, pres15: uf.filter(x => x.date === '2027-02-15').length };
    // IR weekday call slots of the year (the IR Call Builder's own list) and the IR shift builder's workdays
    const slots = _irYearSlots('daily', 2027, 'North');
    out.irSlots = ['2027-01-18', '2027-02-15', '2027-11-11'].filter(d => slots.includes(d));
    out.irSlotCount = slots.length;
    out.irUnfilled = _scanUnfilled({ fromYM: '2027-11', months: 1, cat: 'ircall', group: 'South' }).some(x => x.date === '2027-11-11');
    // the IR Call Builder, November 2027 weekday call: somebody is on call Thu Nov 11 in each group, as on Wed Nov 10
    const calls = await F.iraa(2027, 'month', '2027-11', 'daily', 'both');
    const on = d => ['North', 'South'].map(g => calls.filter(a => a.irGroup === g && a.date === d).length).join('/');
    out.irCall = { wed10: on('2027-11-10'), vet11: on('2027-11-11'), thanksgiving: on('2027-11-25') };
    // Veterans Day 2028 is a Saturday: the DR weekend builder staffs that weekend like any other
    quiet(() => { let id = 900; officialUSHolidays(2028).forEach(h => S.holidayDefs.push({ id: id++, name: h.name, year: 2028, dates: h.dates.slice(), drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' })); });
    const wk = _wkndPlanRange('2028-11-01', '2028-11-30');
    out.wk2028 = [...new Set(wk.plan.concat(wk.gaps).map(a => a.satDate))].sort();
    out.ufWk = _scanUnfilled({ fromYM: '2028-11', months: 1, cat: 'wknd' }).some(x => x.date === '2028-11-11');
    return out;
  `);
  expect(r.defined).toEqual([]);                                  // none of them is a holiday of this practice
  expect(r.aa.total).toBeGreaterThan(50); expect(r.aa.fri15).toBe('CHE,CHN,CHS,Riverview,STFS');   // control: the preview built the month, one 1st shift per hospital
  expect(r.uf.fri15).toBeGreaterThan(0);
  // rs-v141: blackout = [Jan 18, Feb 15, Nov 11, Nov 10 2028] ("universal:MLK Jr. Day" …)
  expect(r.blackout).toEqual([]);
  expect(r.reason).toEqual([]);
  expect(r.aa.mlk18).toBe(r.aa.fri15);                            // DR Auto-Assign staffs every hospital on MLK Monday, like the Friday before (rs-v141: nobody)
  expect(r.aa.all18).toBeGreaterThan(5);                          // … and the at-home readers
  // rs-v141: refused with '2027-01-18 is part of "MLK Jr. Day" (Holiday Call → Define Holidays)…' — a definition that does not exist
  expect(r.manual).toEqual({ added: 1, said: '' });
  expect(r.uf.mlk18).toBe(r.uf.fri15);                            // the Unfilled audit lists them (rs-v141: 0)
  expect(r.uf.pres15).toBe(r.uf.fri15);
  expect(r.irSlots).toEqual(['2027-01-18', '2027-02-15', '2027-11-11']);   // regular IR weekday call (rs-v141: none of the three)
  expect(r.irSlotCount).toBe(204);                                // Mon–Thu of 2027 minus Thanksgiving, Labor Day, Memorial Day and Jul 5 (rs-v141: 201)
  expect(r.irUnfilled).toBe(true);                                // nobody on IR call Thu Nov 11 → Unfilled Slots says so
  expect(r.irCall).toEqual({ wed10: '1/1', vet11: '1/1', thanksgiving: '0/0' });   // rs-v141: vet11 '0/0' — nobody on IR call that night, in no report
  expect(r.wk2028).toEqual(['2028-11-04', '2028-11-11', '2028-11-18']);    // rs-v141: Nov 11–12 skipped, and no gap posted
  expect(r.ufWk).toBe(true);
});

test('F03: the fallback is the six call holidays\' own days — an undefined one is kept clear and named as NOT defined; the live practice\'s switch is unchanged', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.a3Build({ withOldNY: false });
    const out = {};
    const allDays = y => { const l = []; for (let d = y + '-01-01'; d <= y + '-12-31'; d = addDays(d, 1)) l.push(d); return l; };
    // the fallback's days of 2027 and 2028, and each call holiday's own days as the official import defines them
    out.fallback = [2027, 2028].map(y => allDays(y).filter(d => _universalHolidayFor(d)));
    out.own = [2027, 2028].map(y => [...new Set(officialUSHolidays(y - 1).concat(officialUSHolidays(y)).flatMap(h => h.days))].filter(d => +d.slice(0, 4) === y).sort());
    out.names = [...new Set(allDays(2027).map(d => _universalHolidayFor(d)).filter(Boolean))].sort();
    // Thanksgiving and Christmas 2027 are NOT defined (the admin has not got to them); Labor Day is
    quiet(() => { S.holidayDefs = S.holidayDefs.filter(d => d.name !== 'Thanksgiving' && d.name !== 'Christmas Day'); });
    out.undefinedStillClear = isHolidayBlackout('2027-11-25') && isHolidayBlackout('2027-12-25');
    out.gapFriday = isHolidayBlackout('2027-11-26');                 // not part of anything: a regular day
    out.observedFriday = isHolidayBlackout('2027-12-24');            // an observed day belongs to a DEFINED block only
    const why = d => typeof _holBlackoutWhy === 'function' ? _holBlackoutWhy(d) : '(rs-v141 has no such wording)';
    out.why = [why('2027-11-25'), why('2027-09-06'), why('2027-11-26')];
    go('dr-builder'); await wait(20);
    const tryAdd = d => { setv('sb-phys', 304); setv('sb-date', d); setv('sb-shift', '1st'); setv('sb-site', 'CHN'); said.length = 0; const n0 = S.drShifts.length; addDRShift(); return { added: S.drShifts.length - n0, said: said.join(' ') }; };
    out.addUndefined = tryAdd('2027-11-25');
    out.addDefined = tryAdd('2027-09-06');
    // DR Auto-Assign (weekend), December 2027: the skipped Christmas weekend is not named as a definition
    await aaPreview('2027-12', 'weekend');
    out.aaNote = T(document.getElementById('aa-box').querySelector('.note.ni') && document.getElementById('aa-box').querySelector('.note.ni').textContent);
    out.aaXmas = (S.aaPreview || []).filter(a => a.type === 'wk' && a.satDate === '2027-12-25').length;
    // The live practice: cfg.skipUniversalHolidays === false — only what it DEFINES is a holiday. Unchanged.
    quiet(() => { S.cfg = Object.assign({}, S.cfg, { skipUniversalHolidays: false }); });
    out.live = { thanksgivingUndefined: isHolidayBlackout('2027-11-25'), mlk: isHolidayBlackout('2027-01-18'), laborDefined: isHolidayBlackout('2027-09-06'), reason: _holidayReasonFor('2027-11-25'), why: why('2027-11-25') };
    out.liveAdd = tryAdd('2027-11-25');
    return out;
  `);
  // exactly the own days: Jan 1 · Memorial Day · Jul 4 · Labor Day · Thanksgiving · Dec 25 · Dec 31
  // rs-v141: also Jan 18, Feb 15, Nov 11 and the observed Mon Jul 5 / Fri Dec 24, and not New Year's Eve as such
  expect(r.fallback[0]).toEqual(['2027-01-01', '2027-05-31', '2027-07-04', '2027-09-06', '2027-11-25', '2027-12-25', '2027-12-31']);
  expect(r.fallback).toEqual(r.own);
  expect(r.names).toEqual(['Christmas Day', 'Independence Day', 'Labor Day', 'Memorial Day', "New Year's Day", "New Year's Eve", 'Thanksgiving']);
  expect(r.undefinedStillClear).toBe(true);
  expect(r.gapFriday).toBe(false);
  expect(r.observedFriday).toBe(false);
  // the words: a definition is named as a definition; an undefined call holiday is said to be NOT defined
  expect(r.why[0]).toBe('Thanksgiving, a call holiday this practice has not defined yet — Holiday Call → Define Holidays → Import official holidays adds it, and its call is assigned there');
  expect(r.why[1]).toBe('part of "Labor Day" (Holiday Call → Define Holidays)');
  expect(r.why[2]).toBe('');
  expect(r.addUndefined.added).toBe(0);
  // rs-v141: '2027-11-25 is part of "Thanksgiving" (Holiday Call → Define Holidays)…' although no such definition exists
  expect(r.addUndefined.said).toBe('2027-11-25 is Thanksgiving, a call holiday. This practice has not defined it yet, so nobody holds its call: define it on Holiday Call → Define Holidays (Import official holidays adds it) and assign holiday call there. Regular day shifts are not scheduled on a call holiday.');
  expect(r.addDefined).toEqual({ added: 0, said: '2027-09-06 is part of "Labor Day" (Holiday Call → Define Holidays). Regular day shifts cannot be scheduled on defined holidays — use the Holiday Call tab to assign coverage.' });
  expect(r.aaXmas).toBe(0);
  expect(r.aaNote).toContain('Sat 2027-12-25 + Sun 2027-12-26 → Christmas Day, a call holiday this practice has not defined yet');
  expect(r.aaNote).not.toContain('part of "Christmas Day"');
  // the live practice
  expect(r.live).toEqual({ thanksgivingUndefined: false, mlk: false, laborDefined: true, reason: null, why: '' });
  expect(r.liveAdd).toEqual({ added: 1, said: '' });
});

// ───────────────────────────── F14 ─────────────────────────────

test('F14: a DR holiday holder is not given the regular weekend before or after their holiday weekend — weekend builder, DR Auto-Assign, by hand', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    // DR pool: 301 (holds Thanksgiving 2027 for DR: Thu Nov 25 + Sat–Sun Nov 27–28) and 302; one weekend Day slot per weekend
    F.a3Build({ nDr: 2, holNeeds: { '': { day: 1, swing: 0 } }, wkndNeeds: { '': { day: 1, swing: 0 } }, withOldNY: false });
    quiet(() => { S.physicians = S.physicians.filter(p => p.role !== 'MIXED'); });
    F.a3Hold('Thanksgiving', 2027, 301, 'DR', { wshift: 'day' });
    quiet(() => {});
    const out = {};
    out.pool = S.physicians.filter(p => p.drFte > 0).map(p => p.id);
    out.adjacent = { before: _hasAdjacentWeekend(301, '2027-11-20'), after: _hasAdjacentWeekend(301, '2027-12-04'), twoWeeks: _hasAdjacentWeekend(301, '2027-11-13'), other: _hasAdjacentWeekend(302, '2027-11-20') };
    const wk = _wkndPlanRange('2027-11-15', '2027-12-10');
    out.plan = wk.plan.map(a => a.satDate + ':' + a.physId).sort();
    out.gaps = wk.gaps.map(g => g.satDate);
    // DR Auto-Assign (type: weekend) uses the same guard
    await aaPreview('2027-11', 'weekend');
    out.aa = (S.aaPreview || []).filter(a => a.type === 'wk').map(a => a.satDate + ':' + a.physId).sort();
    // by hand: DR Weekend Call → Assign, 301 on Sat Nov 20
    go('dr-weekends'); await wait(20);
    setv('wk-phys', 301); setv('wk-date', '2027-11-20'); setv('wk-wshift', 'day'); setv('wk-sub', '');
    said.length = 0; const n0 = S.weekendCalls.length; addWkCall();
    out.manual = { added: S.weekendCalls.length - n0, said: said.join(' ') };
    // an imported-history record of a holiday is not a weekend to protect
    quiet(() => { S.holidays.forEach(h => { h.notes = 'Imported history — sheet'; }); });
    out.historyOnly = _hasAdjacentWeekend(301, '2027-11-20');
    return out;
  `);
  expect(r.pool).toEqual([301, 302]);
  // rs-v141: adjacent = { before: false, after: false, … } — only S.weekendCalls was read
  expect(r.adjacent).toEqual({ before: true, after: true, twoWeeks: false, other: false });
  // rs-v141: plan = ['2027-11-20:301', '2027-12-04:302']
  expect(r.plan).toEqual(['2027-11-20:302', '2027-12-04:302']);   // 302 takes both (two weeks apart); the block weekend is holiday call's
  expect(r.gaps).toEqual([]);
  // DR Auto-Assign: Nov 6 → 301, Nov 13 → 302, and Nov 20 is nobody's (302 has Nov 13, 301 has the holiday weekend): a gap, not 301
  expect(r.aa).toEqual(['2027-11-06:301', '2027-11-13:302']);     // rs-v141: + '2027-11-20:301'
  expect(r.manual.added).toBe(0);                                 // rs-v141: added without a word
  expect(r.manual.said).toBe('Back-to-back weekend call not allowed: D301 holds DR holiday call (Thanksgiving) on the weekend of Sat–Sun Nov 27–28, 2027.');
  expect(r.historyOnly).toBe(false);
});

// ───────────────────────────── F19 ─────────────────────────────

test('F19: DR Auto-Assign → Preview changes nothing (no open shifts, no ids, no save); Apply posts the gaps, once', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    // Weekend Call Needs ask for one Body MRI reader each weekend; nobody on the roster reads Body MRI → every weekend is a gap
    F.a3Build({ withOldNY: false, wkndNeeds: { 'Body MRI': { day: 1, swing: 0 } } });
    const out = {};
    const snap = () => ({ open: S.openShifts.length, id: S.nextId, dirty: _dirtySeq, wk: S.weekendCalls.length, dr: S.drShifts.length });
    const delta = (a, b) => ({ open: b.open - a.open, ids: b.id - a.id, saves: b.dirty - a.dirty, wk: b.wk - a.wk, dr: b.dr - a.dr });
    const box = () => T(document.getElementById('aa-box').textContent);
    const applyShown = () => document.getElementById('aa-apply').style.display !== 'none';
    // ── weekend call, November 2027 ──
    let a = snap();
    await aaPreview('2027-11', 'weekend');
    await aaPreview('2027-11', 'weekend');                         // and a second look
    out.preview = delta(a, snap());
    out.previewBox = (box().match(/\\d+ gaps? — [^.]*\\.[^.]*\\./) || [''])[0];
    out.title = (box().match(/FTE Attainment — (\\w+ \\d{4})/) || [])[1];
    out.applyShown = applyShown();
    a = snap(); applyAA(); await wait(40);
    out.apply = delta(a, snap());
    out.posted = S.openShifts.map(o => o.date + ' ' + o.shiftType + ' ' + o.sub + ' ' + o.wshift + ' ' + (o.claimedBy == null ? 'open' : 'claimed'));
    out.applyBox = box();
    // again: the three are on the market already → nothing more is posted, and the preview says so
    await aaPreview('2027-11', 'weekend');
    out.againBox = (box().match(/\\d+ gaps? — [^.]*\\.[^.]*\\./) || [''])[0];
    out.againApplyShown = applyShown();
    a = snap(); applyAA(); await wait(40);
    out.again = delta(a, snap());
    // ── weekday site slots: CHN asks for a Body MRI reader in week 1 of each month ──
    quiet(() => { S.openShifts = []; S.siteSlotsSubs = { 'CHN|1|1st': { 'Body MRI': 1 } }; S.wkndNeeds = {}; });
    a = snap();
    await aaPreview('2027-11', 'weekday');
    out.wdPreview = delta(a, snap());
    out.wdGaps = +(box().match(/(\\d+) gaps? — nobody is eligible/) || [0, 0])[1];
    out.wdPlanned = (S.aaPreview || []).length;
    // a preview that is thrown away (Reset empties it) posts nothing
    quiet(() => { S.aaPreview = []; });
    a = snap(); toasts.length = 0; applyAA(); await wait(20);
    out.afterReset = Object.assign(delta(a, snap()), { toast: toasts.join(' ') });
    await aaPreview('2027-11', 'weekday');
    a = snap(); applyAA(); await wait(40);
    out.wdApply = delta(a, snap());
    out.wdPosted = S.openShifts.map(o => o.shiftType + '|' + o.site + '|' + o.sub + '|' + o.group);
    return out;
  `);
  // rs-v141: the first preview posted 3 "Weekend Call" open shifts and took 3 ids; the box said "3 gap(s) — open shifts created."
  expect(r.preview).toEqual({ open: 0, ids: 0, saves: 0, wk: 0, dr: 0 });
  expect(r.previewBox).toBe('3 gaps — nobody is eligible. Apply posts them to the Shift Market as open shifts.');
  expect(r.title).toBe('November 2027');                          // rs-v141: "October 2027" in every US time zone (new Date('2027-11-01') is UTC midnight)
  expect(r.applyShown).toBe(true);                                // gaps alone can be applied (posted)
  expect(r.apply.open).toBe(3); expect(r.apply.ids).toBe(3); expect(r.apply.wk).toBe(0);
  expect(r.posted).toEqual(['2027-11-06 Weekend Call Body MRI day open', '2027-11-13 Weekend Call Body MRI day open', '2027-11-20 Weekend Call Body MRI day open']);
  expect(r.applyBox).toBe('0 shifts applied. 3 gaps with nobody eligible: 3 open shifts posted to the Shift Market.');
  expect(r.againBox).toBe('3 gaps — nobody is eligible. Open shifts for them are on the Shift Market already, so Apply posts nothing more.');
  expect(r.againApplyShown).toBe(false);
  expect(r.again.open).toBe(0);
  // weekday slots
  expect(r.wdGaps).toBeGreaterThan(0);
  expect(r.wdPlanned).toBeGreaterThan(50);
  expect(r.wdPreview).toEqual({ open: 0, ids: 0, saves: 0, wk: 0, dr: 0 });     // rs-v141: one "1st Shift" open shift per gap, at preview
  expect(r.afterReset).toEqual({ open: 0, ids: 0, saves: 0, wk: 0, dr: 0, toast: 'Run Preview first to see what will be assigned.' });
  expect(r.wdApply.open).toBe(r.wdGaps);
  expect(r.wdApply.dr).toBe(r.wdPlanned);
  expect(r.wdPosted).toContain('1st Shift|CHN|Body MRI|DR');      // the slot nobody can read, and any slot left when everyone is at target
  expect(r.wdPosted.every(x => /^1st Shift\|[^|]+\|[^|]*\|DR$/.test(x))).toBe(true);
});

// ───────────────────────────── F10 ─────────────────────────────

test('F10: DR Calendar — Day, Week and List views show the holiday call and weekend call the Month view shows, under the same filters', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page, [2027, 10, 22]);
  const r = await run(page, `
    F.a3Build({});
    holdDR('Thanksgiving');
    F.a3Hold('Thanksgiving', 2027, 203, 'IR-South');
    quiet(() => { S.weekendCalls.push({ id: 880001, physId: 311, satDate: '2027-11-20', sunDate: '2027-11-21', wshift: 'day', sub: '', site: '', ctype: 'Primary', notes: 'Auto' }); });
    _resyncAllHolidaysCore(); quiet(() => {});
    const out = {};
    go('dr-cal'); await wait(30);
    document.getElementById('drc-mo').value = '2027-11'; renderDRCal();
    const cellOf = n => [...document.querySelectorAll('#drc-body .cal-day')].find(c => T(c.querySelector('.cal-num') && c.querySelector('.cal-num').textContent).replace(/\\D/g, '') === String(n));
    const chips = (n, re) => [...cellOf(n).querySelectorAll('.ev')].map(e => T(e.textContent)).filter(t => re.test(t)).length;
    out.month = { thu: chips(25, /Hol Call/), sat: chips(27, /Hol Call/), wkSat: chips(20, /Wknd Call/), fri: chips(26, /Hol Call/) };
    const view = v => { drcSetView(v); return T(document.getElementById('drc-' + v + '-section').textContent); };
    drcSetFocus('2027-11-25');
    const day = view('day');
    out.day = { tag: (day.match(/(\\d+) DR assignments?/) || [])[1], head: /Holiday call — Thanksgiving · 10/.test(day), names: ['D301', 'D302', 'D304', 'M206', 'D310'].filter(n => day.includes(n)),
      neuro: /D301, T · Neuroradiology/.test(day), empty: /No DR assignments match/.test(day), irHolder: day.includes('I203') };
    const week = view('week');
    out.week = { hol: (week.match(/Hol /g) || []).length, more: (week.match(/\\+(\\d+) more/g) || []), d301: week.includes('Hol D301') };
    const list = view('list');
    const listRows = [...document.querySelectorAll('#drc-list-section tbody tr')].map(tr => [...tr.children].map(td => T(td.textContent)).join(' | '));
    out.list = { holRows: listRows.filter(t => /Hol Call/.test(t)).length, firstHol: listRows.find(t => /Hol Call/.test(t)), wkSun: listRows.filter(t => /Wknd Call/.test(t)) };
    // the regular weekend before: DR weekend call
    drcSetFocus('2027-11-20');
    const sat = view('day');
    out.satDay = { tag: (sat.match(/(\\d+) DR assignments?/) || [])[1], wk: /Weekend call · 1/.test(sat) && sat.includes('D311') };
    out.satWeek = view('week').includes('Wknd D311');
    // filters, as on the Month view: Shift = Holiday shows holiday call only; Shift = 1st hides it; a physician filter narrows it
    drcSetFocus('2027-11-25');
    const withShift = v => { document.getElementById('drc-shift').value = v; renderDRCal(); return T(document.getElementById('drc-day-section').textContent); };
    drcSetView('day');
    out.fHoliday = (withShift('Holiday').match(/(\\d+) DR assignments?/) || [])[1];
    out.f1st = /No DR assignments match/.test(withShift('1st'));
    withShift('');
    setv('drc-phys', 301); renderDRCal();
    out.fPhys = (T(document.getElementById('drc-day-section').textContent).match(/(\\d+) DR assignments?/) || [])[1];
    setv('drc-phys', ''); document.getElementById('drc-phys').value = ''; renderDRCal();
    drcSetView('month');
    return out;
  `);
  expect(r.month).toEqual({ thu: 10, sat: 10, wkSat: 1, fri: 0 });  // control: the Month view (the gap Friday is a regular day)
  // rs-v141: "Thursday, November 25, 2027 0 DR assignments — No DR assignments match the current filters for this day."
  expect(r.day).toEqual({ tag: '10', head: true, names: ['D301', 'D302', 'D304', 'M206', 'D310'], neuro: true, empty: false, irHolder: false });
  expect(r.week.d301).toBe(true);                                 // rs-v141: "—" for every day of the week
  expect(r.week.hol).toBe(14);                                    // 7 chips shown for Thu and for Sat …
  expect(r.week.more).toEqual(['+3 more', '+3 more']);            // … and "+3 more" each
  expect(r.list.holRows).toBe(20);                                // Thu Nov 25 and Sat Nov 27, ten holders each (rs-v141: "No DR assignments…")
  expect(r.list.firstHol).toBe('2027-11-25 | Thu | Hol Call · Day | D301, T |  | Neuroradiology |  | Thanksgiving');
  expect(r.list.wkSun).toEqual(['2027-11-21 | Sun | Wknd Call · Day | D311, T |  |  |  | Auto']);   // the Sunday of the weekend call before
  expect(r.satDay).toEqual({ tag: '1', wk: true });               // DR weekend call was missing from the three views as well
  expect(r.satWeek).toBe(true);
  expect(r.fHoliday).toBe('10');
  expect(r.f1st).toBe(true);
  expect(r.fPhys).toBe('1');
});

// ───────────────────────────── F20 ─────────────────────────────

test('F20: Monthly Coverage Report Card — a held holiday block is covered; an open pool makes its dates uncovered and is named', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.a3Build({ withOldNY: false });
    holdDR('Thanksgiving');
    F.a3Hold('Thanksgiving', 2027, 203, 'IR-South'); F.a3Hold('Thanksgiving', 2027, 26388, 'IR-North');
    _resyncAllHolidaysCore();
    // November 2027: every regular weekday has a 1st-shift DR, every regular weekend has DR weekend call
    quiet(() => {
      let id = 810000;
      const block = new Set(S.holidayDefs.find(d => d.name === 'Thanksgiving').dates);
      for (let d = '2027-11-01'; d <= '2027-11-30'; d = addDays(d, 1)) {
        const dow = parseDateLocal(d).getDay();
        if (block.has(d)) continue;
        if (dow >= 1 && dow <= 5) S.drShifts.push({ id: id++, physId: 311, date: d, shift: '1st', site: 'CHN', sub: '', notes: 'x' });
        if (dow === 6) S.weekendCalls.push({ id: id++, physId: 312, satDate: d, sunDate: addDays(d, 1), wshift: 'day', sub: '', notes: 'x' });
      }
    });
    const out = {};
    const card = () => { const rc = _computeMonthlyReportCard('2027-11'); return { cov: rc.coverage.covered + '/' + rc.coverage.total, open: (rc.coverage.holidayOpen || []).map(h => h.date + ' ' + h.text),
      lines: _formatMonthlyReportMarkdown(rc).split('\\n').filter(l => /Coverage|Holiday call not held/.test(l)) }; };
    out.held = card();
    out.holders = S.holidays.filter(h => h.date === '2027-11-25').length;
    // IR North's holder gone: the three block dates are not fully held
    const keep = S.holidays.slice();
    quiet(() => { S.holidays = S.holidays.filter(h => h.group !== 'IR-North'); });
    out.noNorth = card();
    // one DR General swing reader short
    quiet(() => { S.holidays = keep.filter(h => h.physId !== 310); });
    out.drShort = card();
    // a holder of Thursday only: Saturday and Sunday are not held for IR South
    quiet(() => { S.holidays = keep.filter(h => !(h.physId === 203 && h.date !== '2027-11-25')); });
    out.partial = card();
    // nobody at all
    quiet(() => { S.holidays = []; });
    out.none = card();
    // the page
    quiet(() => { S.holidays = keep.filter(h => h.group !== 'IR-North'); });
    go('tools'); await wait(30);
    setv('rc-month', '2027-11'); previewMonthlyReportCard();
    out.page = T(document.getElementById('rc-result').textContent);
    return out;
  `);
  expect(r.holders).toBe(12);
  // rs-v141: 27/30 whether or not anybody held the holiday (the holiday dates were never read)
  expect(r.held.cov).toBe('30/30');
  expect(r.held.lines).toEqual(['**Coverage**   ✓  30/30 days fully covered (100%)']);
  expect(r.noNorth.cov).toBe('27/30');
  expect(r.noNorth.open).toEqual(['2027-11-25 IR North', '2027-11-27 IR North', '2027-11-28 IR North']);
  expect(r.noNorth.lines[1]).toBe('   ⚠ Holiday call not held — Thanksgiving, Thu Nov 25 + Sat–Sun Nov 27–28, 2027: IR North');
  expect(r.drShort.cov).toBe('27/30');
  expect(r.drShort.open[0]).toBe('2027-11-25 DR (1 of 10 slots)');
  expect(r.partial.cov).toBe('28/30');                             // Thursday is held; Sat–Sun are not
  expect(r.partial.open).toEqual(['2027-11-27 IR South', '2027-11-28 IR South']);
  expect(r.none.cov).toBe('27/30');
  expect(r.none.open[0]).toBe('2027-11-25 DR (10 of 10 slots), IR North and IR South');
  expect(r.page).toContain('27/30 days fully covered (90%)');
  expect(r.page).toContain('Holiday call not held — Thanksgiving, Thu Nov 25 + Sat–Sun Nov 27–28, 2027: IR North');
});

// ───────────────────────────── F06 ─────────────────────────────

test('F06: dashboard coverage banner — a block is judged per pool (DR needs, each IR group with a slot), and the gap Friday as a regular day', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page, [2027, 10, 22]);                                // today: Mon Nov 22, 2027
  const r = await run(page, `
    F.a3Build({ withOldNY: false });
    F.a3Hold('Thanksgiving', 2027, 203, 'IR-South');               // IR South only; DR (10 slots) and IR North are open
    _resyncAllHolidaysCore(); quiet(() => {});
    const out = {};
    const block = ['2027-11-25', '2027-11-27', '2027-11-28'];
    const scan = () => _scanCoverageGaps().filter(g => g.date >= '2027-11-25' && g.date <= '2027-11-28').map(g => g.date + ' | ' + g.kind + ' | ' + g.label);
    out.southOnly = scan();
    // the banner itself
    go('dashboard'); await wait(60);
    _renderCoverageGapBanner(true);
    out.banner = T(document.getElementById('dash-coverage-gaps').textContent);
    out.bannerTarget = (document.querySelector('#dash-coverage-gaps button.bsm[onclick*="holidays"]') || {}).textContent || '';
    // DR fully held and IR North held: only the gap Friday is left
    holdDR('Thanksgiving'); F.a3Hold('Thanksgiving', 2027, 26388, 'IR-North');
    _resyncAllHolidaysCore(); quiet(() => {});
    out.allHeld = scan();
    // IR South's holder holds Thursday only: Saturday and Sunday are open for IR South
    quiet(() => { S.holidays = S.holidays.filter(h => !(h.physId === 203 && h.date !== '2027-11-25')); });
    out.partial = scan();
    return out;
  `);
  // rs-v141: none of the three block dates was flagged — IR South's holder "covered" DR and IR North too
  expect(r.southOnly).toEqual([
    '2027-11-25 | holiday | Thanksgiving: holiday call is not held for DR (10 of 10 slots) and IR North',
    '2027-11-26 | weekday | 6 site(s) with no 1st shift: CHN, CHE, Riverview…',
    '2027-11-27 | holiday | Thanksgiving: holiday call is not held for DR (10 of 10 slots) and IR North',
    '2027-11-28 | holiday | Thanksgiving: holiday call is not held for DR (10 of 10 slots) and IR North',
  ]);
  expect(r.banner).toContain('Thanksgiving: holiday call is not held for DR (10 of 10 slots) and IR North');
  expect(r.bannerTarget).toContain('View');                       // its button opens the Holiday Call page
  expect(r.allHeld).toEqual(['2027-11-26 | weekday | 6 site(s) with no 1st shift: CHN, CHE, Riverview…']);
  expect(r.partial).toEqual([
    '2027-11-26 | weekday | 6 site(s) with no 1st shift: CHN, CHE, Riverview…',
    '2027-11-27 | holiday | Thanksgiving: holiday call is not held for IR South',
    '2027-11-28 | holiday | Thanksgiving: holiday call is not held for IR South',
  ]);
});

test('F06b: dashboard coverage banner — a holiday nobody holds is a holiday without a holder, not a regular weekend / weekday; so is an undefined call holiday', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page, [2027, 7, 20]);                                 // today: Fri Aug 20, 2027
  const r = await run(page, `
    F.a3Build({ withOldNY: false });
    const out = {};
    const scan = () => _scanCoverageGaps().filter(g => g.date >= '2027-09-04' && g.date <= '2027-09-06').map(g => g.date + ' | ' + g.kind + ' | ' + g.label);
    out.holders = S.holidays.filter(h => ['2027-09-04', '2027-09-05', '2027-09-06'].includes(h.date)).length;
    out.labor = scan();
    // the practice has not defined Labor Day at all: the builders keep Mon Sep 6 clear (the fallback) — say THAT
    quiet(() => { S.holidayDefs = S.holidayDefs.filter(d => d.name !== 'Labor Day'); });
    out.undefinedMon = scan().filter(x => x.startsWith('2027-09-06'));
    // the live practice (switch off): an undefined Labor Day is a regular Monday there
    quiet(() => { S.cfg = Object.assign({}, S.cfg, { skipUniversalHolidays: false }); });
    out.liveMon = scan().filter(x => x.startsWith('2027-09-06'));
    return out;
  `);
  expect(r.holders).toBe(0);
  // rs-v141: "Saturday with no call", "Sunday with no call", and for Labor Day itself "6 site(s) with no 1st shift…"
  expect(r.labor).toEqual([
    '2027-09-04 | holiday | Labor Day: holiday call is not held for DR (10 of 10 slots), IR North and IR South',
    '2027-09-05 | holiday | Labor Day: holiday call is not held for DR (10 of 10 slots), IR North and IR South',
    '2027-09-06 | holiday | Labor Day: holiday call is not held for DR (10 of 10 slots), IR North and IR South',
  ]);
  expect(r.undefinedMon).toEqual(['2027-09-06 | holiday | Labor Day is not defined as a holiday yet, so nobody holds its call (Holiday Call → Define Holidays)']);
  expect(r.liveMon).toEqual(['2027-09-06 | weekday | 6 site(s) with no 1st shift: CHN, CHE, Riverview…']);
});

// ───────────────────────────── F23 ─────────────────────────────

test('F23: Assignments → Filter Year lists the years in the data plus next year, and keeps the year picked', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);                                                // today: Nov 30, 2026
  const r = await run(page, `
    F.a3Build({ withOldNY: false });
    F.a3Hold('Thanksgiving', 2027, 203, 'IR-South');
    const out = {};
    const opts = () => [...document.getElementById('holf-yr').options].map(o => o.value + ':' + o.textContent);
    go('holidays'); await wait(30);
    holTab('assignments'); await wait(10); renderHolTable();
    out.y2027 = opts();
    // the 2028 holidays are rolled over and drawn
    quiet(() => { let id = 900; officialUSHolidays(2028).forEach(h => S.holidayDefs.push({ id: id++, name: h.name, year: 2028, dates: h.dates.slice(), drSlots: 1, irSlotsByGroup: { North: 1, South: 1 }, notes: 'Official' })); });
    F.a3Hold('Thanksgiving', 2028, 205, 'IR-South');
    quiet(() => { S.holidays.push({ id: 880100, name: 'Thanksgiving', year: 2025, date: '2025-11-27', physId: 201, group: 'IR-South', notes: 'Imported history — sheet' }); });
    renderHolTable();
    out.withData = opts();
    document.getElementById('holf-yr').value = '2028'; renderHolTable();
    out.picked = { value: document.getElementById('holf-yr').value, rows: [...document.querySelectorAll('#hol-tbody tr')].map(tr => T(tr.children[1] && tr.children[1].textContent)) };
    renderHolTable();
    out.stillPicked = document.getElementById('holf-yr').value;
    document.getElementById('holf-yr').value = ''; renderHolTable();
    out.all = document.querySelectorAll('#hol-tbody tr').length;
    return out;
  `);
  expect(r.y2027).toEqual([':All', '2027:2027']);                 // rs-v141: All, 2024, 2025, 2026, 2027 whatever the data holds
  expect(r.withData).toEqual([':All', '2025:2025', '2027:2027', '2028:2028']);
  expect(r.picked).toEqual({ value: '2028', rows: ['2028-11-23', '2028-11-25', '2028-11-26'] });
  expect(r.stillPicked).toBe('2028');
  expect(r.all).toBe(7);
});

// ───────────────────────────── F15 ─────────────────────────────

test('F15: "Bring existing holidays in line" and ↔ Reassign tell the physicians whose call they add or take away — one message each', async ({ page }) => {
  test.setTimeout(120000);
  await boot(page);
  const r = await run(page, `
    F.a3Build({ holNeeds: { '': { day: 1, swing: 0 } }, withOldNY: false });
    const out = {};
    // the live shape before the mishap: Thanksgiving 2027 Thursday-only, held by 103840 (IR South) and 301 (DR);
    // 205 has the regular IR South weekend of Fri Nov 26, 302 the regular DR weekend call of Sat Nov 27
    quiet(() => {
      S.holidayDefs.find(d => d.name === 'Thanksgiving').dates = ['2027-11-25'];
      S.holidays = [{ id: 106058, year: 2027, name: 'Thanksgiving', date: '2027-11-25', physId: 103840, group: 'IR-South', notes: 'Auto-lottery (weighted)' },
        { id: 106060, year: 2027, name: 'Thanksgiving', date: '2027-11-25', physId: 301, group: 'DR', sub: '', wshift: 'day', notes: 'Auto-lottery (weighted)' }];
      S.irCalls = [{ id: 106059, date: '2027-11-25', physId: 103840, irGroup: 'South', callType: 'daily', site: '', notes: 'Thanksgiving (Holiday)' },
        { id: 106103, date: '2027-11-26', physId: 205, irGroup: 'South', callType: 'weekend', site: '', notes: 'Auto' }];
      S.weekendCalls = [{ id: 106200, physId: 302, satDate: '2027-11-27', sunDate: '2027-11-28', wshift: 'day', sub: '', site: '', ctype: 'Primary', notes: 'Auto' }];
    });
    go('holidays'); await wait(30);
    holTab('define'); await wait(10);
    const plan = previewHolAlign();
    await applyHolAlign(); await wait(60);
    out.proposed = plan.weekend.map(w => w.name + ': +' + w.add.join(','));
    out.holderDates = S.holidays.filter(h => h.physId === 103840).map(h => h.date).sort();
    out.weekendCall = S.irCalls.filter(c => c.callType === 'weekend' && c.date === '2027-11-26').map(c => c.physId + ':' + c.notes);
    out.drWeekend = S.weekendCalls.length;
    out.align = sent.map(m => ({ kind: m.kind, physId: m.physId, subject: m.subject, lines: m.body.split('\\n').filter(l => l.startsWith('  • ')).map(l => l.slice(4)) })).sort((a, b) => a.physId - b.physId);
    // ── ↔ Reassign: Labor Day 2027 (Sat–Mon Sep 4–6), IR South, from 205 to 203 — the whole block ──
    F.a3Hold('Labor Day', 2027, 205, 'IR-South');
    _resyncAllHolidaysCore(); quiet(() => {});
    holTab('assignments'); await wait(10); renderHolTable();
    sent.length = 0;
    const row = S.holidays.find(h => h.name === 'Labor Day' && h.physId === 205);
    reassignHoliday(row.id); await wait(20);
    document.getElementById('hol-reassign-sel').value = '203';
    doReassignHoliday(row.id); await wait(40);
    out.reassigned = S.holidays.filter(h => h.name === 'Labor Day').map(h => h.date + ':' + h.physId).sort();
    out.reassign = sent.map(m => ({ kind: m.kind, physId: m.physId, lines: m.body.split('\\n').filter(l => l.startsWith('  • ')).map(l => l.slice(4)) })).sort((a, b) => a.physId - b.physId);
    // a history record handed to someone else is a correction of the record: nobody is written to
    quiet(() => { S.holidays.push({ id: 880200, name: 'Thanksgiving', year: 2025, date: '2025-11-27', physId: 201, group: 'IR-South', notes: 'Imported history — sheet' }); });
    renderHolTable(); sent.length = 0;
    reassignHoliday(880200); await wait(20);
    document.getElementById('hol-reassign-sel').value = '200';
    doReassignHoliday(880200); await wait(40);
    out.history = { now: S.holidays.find(h => h.id === 880200).physId, sent: sent.length };
    return out;
  `);
  expect(r.proposed).toEqual(['Thanksgiving: +2027-11-27,2027-11-28']);
  expect(r.holderDates).toEqual(['2027-11-25', '2027-11-27', '2027-11-28']);          // 103840 now holds the weekend too …
  expect(r.weekendCall).toEqual(['103840:Thanksgiving (Holiday)']);                   // … in place of 205's regular weekend call
  expect(r.drWeekend).toBe(0);                                                        // … and 302's regular DR weekend call went
  // rs-v141: nothing was sent
  expect(r.align).toEqual([
    { kind: 'holiday', physId: 205, subject: 'Holiday call update — 1 change to your call',
      lines: ['Removed: your regular IR South weekend call of Fri Nov 26, 2027 (Fri→Mon). It is part of the Thanksgiving holiday block, which I103840, T holds.'] },
    { kind: 'holiday', physId: 301, subject: 'Holiday call update — 1 change to your call',
      lines: ['Added to your holiday call: Thanksgiving [DR] — Sat–Sun Nov 27–28, 2027 (you already hold Thu Nov 25, 2027). Whoever holds a holiday holds its whole block.'] },
    { kind: 'holiday', physId: 302, subject: 'Holiday call update — 1 change to your call',
      lines: ['Removed: your regular DR weekend call of Sat–Sun Nov 27–28, 2027. DR holiday call (Thanksgiving) covers that weekend.'] },
    { kind: 'holiday', physId: 103840, subject: 'Holiday call update — 1 change to your call',
      lines: ['Added to your holiday call: Thanksgiving [IR South] — Sat–Sun Nov 27–28, 2027 (you already hold Thu Nov 25, 2027). Whoever holds a holiday holds its whole block.'] },
  ]);
  expect(r.reassigned).toEqual(['2027-09-04:203', '2027-09-05:203', '2027-09-06:203']);
  expect(r.reassign).toEqual([
    { kind: 'holiday', physId: 203, lines: ['Assigned to you: Labor Day [IR South] — Sat–Mon Sep 4–6, 2027 (reassigned from I205, T).'] },
    { kind: 'holiday', physId: 205, lines: ['No longer yours: Labor Day [IR South] — Sat–Mon Sep 4–6, 2027 (reassigned to I203, T).'] },
  ]);
  expect(r.history).toEqual({ now: 200, sent: 0 });
});
