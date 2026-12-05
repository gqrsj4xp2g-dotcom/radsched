/* ─── DR CALENDAR ─── */
function renderDRCal(){
  const ym=document.getElementById('drc-mo').value||_todayLocalYM();
  const fp=document.getElementById('drc-phys');
  if(fp&&fp.options.length<2){
    // Include DR + MIXED + any IR physician who has at least one existing DR
    // shift, so admins can filter the DR calendar to view that IR physician's
    // DR coverage. (Keeps the dropdown uncluttered when IR physicians have
    // no DR shifts at all.)
    const irWithDR = new Set(S.drShifts.map(s => s.physId));
    const cands = S.physicians.filter(p => p.drFte > 0 || irWithDR.has(p.id));
    cands.sort((a,b) => (a.last||'').localeCompare(b.last||''));
    cands.forEach(p => {
      const o = document.createElement('option');
      o.value = p.id;
      const tag = p.role === 'IR' ? ' [IR]' : p.role === 'MIXED' ? ' [MIX]' : '';
      o.text = p.last + ', ' + p.first + tag;
      fp.appendChild(o);
    });
  }
  // Populate hospital + subspecialty dropdowns lazily (first render only).
  // Site list = (S.sites that the practice configured) ∪ (any site that
  // actually appears in DR shifts). Sub list = (S.drSubs) ∪ (any sub
  // referenced by an existing DR shift).
  const fsiteSel = document.getElementById('drc-site');
  if(fsiteSel && fsiteSel.options.length < 2){
    const sites = new Set();
    (S.sites || []).forEach(s => { if(s && s.name) sites.add(s.name); });
    (S.drShifts || []).forEach(s => { if(s.site) sites.add(s.site); });
    [...sites].sort().forEach(name => {
      const o = document.createElement('option'); o.value = name; o.text = name; fsiteSel.appendChild(o);
    });
  }
  const fsubSel = document.getElementById('drc-sub');
  if(fsubSel && fsubSel.options.length < 2){
    const subs = new Set();
    (S.drSubs || []).forEach(s => { if(s) subs.add(s); });
    (S.drShifts || []).forEach(s => { if(s.sub) subs.add(s.sub); });
    [...subs].sort().forEach(name => {
      const o = document.createElement('option'); o.value = name; o.text = name; fsubSel.appendChild(o);
    });
  }
  // Persist filter selections per-page so they survive nav-away.
  // Without this admins lose their physician/site/sub filter every
  // time they bounce out to fix a shift and come back. Stored in
  // localStorage; restored once on first render after options are
  // populated; written on every change.
  if(typeof _rsHydrateFilter === 'function'){
    _rsHydrateFilter(fp,       'rs.drc.f.phys');
    _rsHydrateFilter(fsiteSel, 'rs.drc.f.site');
    _rsHydrateFilter(fsubSel,  'rs.drc.f.sub');
    _rsHydrateFilter(document.getElementById('drc-shift'), 'rs.drc.f.shift');
  }
  const fpid=fp?.value?+fp.value:null;
  const fsh=document.getElementById('drc-shift')?.value||'';
  const fsite=fsiteSel?.value||'';
  const fsub=fsubSel?.value||'';
  // Apply the new filters to the same predicate used by the month grid
  // below + the new Day/Week/List renders. Returning a single predicate
  // means future filters (e.g., slotLabel) only need one edit.
  function _matchDRShift(s){
    if(fpid && s.physId !== fpid) return false;
    if(fsh && s.shift !== fsh) return false;
    if(fsite && s.site !== fsite) return false;
    if(fsub && s.sub !== fsub) return false;
    return true;
  }
  // View routing — Day / Week / Month / List. View + focus date are
  // persisted in localStorage. Month is default to keep existing
  // muscle memory.
  const drcView = (function(){ try{ return localStorage.getItem('rs.drc.view') || 'month'; }catch(_){ return 'month'; } })();
  const drcFocus = (function(){
    let v = ''; try{ v = localStorage.getItem('rs.drc.focusDate') || ''; }catch(_){}
    return v || fmtDate(new Date());
  })();
  // Toggle button styles + section visibility.
  const _sectionIds = { day:'drc-day-section', week:'drc-week-section', month:'drc-month-section', list:'drc-list-section' };
  Object.entries(_sectionIds).forEach(([k, id]) => {
    const el = document.getElementById(id);
    if(el) el.style.display = (k === drcView) ? '' : 'none';
  });
  document.querySelectorAll('button[data-drcview]').forEach(b => {
    const on = b.getAttribute('data-drcview') === drcView;
    b.style.fontWeight = on ? '700' : '500';
    b.style.background = on ? 'var(--blue-bg)' : 'var(--bg3)';
    b.style.color      = on ? 'var(--blue-t)'  : 'var(--txt2)';
    b.style.border     = '1px solid ' + (on ? 'var(--blue-t)' : 'var(--bdr)');
  });
  const focusEl = document.getElementById('drc-focus');
  if(focusEl && focusEl.value !== drcFocus) focusEl.value = drcFocus;
  // Render whichever view is active. Month + List always populate
  // their containers (month uses the existing cal-grid below; list
  // is built fresh into drc-list-section). Day + Week render into
  // their own sections.
  // rs-v144: the three views also get the page's filters, so they show the DR weekend call and DR
  // holiday call the Month view shows (_drCalCallOn) — they read S.drShifts only, and a holiday the
  // Month view showed ten holders for said "0 DR assignments".
  const _callF = { fpid, fsh, fsite, fsub };
  if(drcView === 'day'){
    _renderDRCalDayView(drcFocus, _matchDRShift, _callF);
  } else if(drcView === 'week'){
    _renderDRCalWeekView(drcFocus, _matchDRShift, _callF);
  } else if(drcView === 'list'){
    // List is scoped to the focus week (Sun–Sat) so it's never a
    // 200+ row dump. Step by week (handled in drcStepFocus).
    _renderDRCalListView(drcFocus, _matchDRShift, _callF);
  }
  // Month view always populates so switching to it is instant — the
  // existing rendering below runs unconditionally.
  const vm=vacMap();const cells=buildCal(ym);const today=fmtDate(new Date());
  const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  // ── Filter-hides-records banner ─────────────────────────────────
  // The 4 DR-calendar filters (phys / shift / site / sub) persist in
  // localStorage across navigations. Users often forget they left
  // a filter set, then import new shifts and panic that "nothing
  // shows up" — for example a stuck `shift=1st` filter hides every
  // 2nd/3rd shift even after a fresh import. This banner counts
  // how many shifts in the current month would show with no filters
  // active vs. how many do show under the active filters, and offers
  // a one-click clear. Only renders when filters actually hide
  // something — never gets in the way of normal use.
  try{
    const _bannerEl = document.getElementById('drc-filter-banner');
    if(_bannerEl){
      const monthAll = (S.drShifts || []).filter(s => s.date && s.date.startsWith(ym));
      const monthShown = monthAll.filter(_matchDRShift);
      const hidden = monthAll.length - monthShown.length;
      const anyFilterActive = !!(fpid || fsh || fsite || fsub);
      if(hidden > 0 && anyFilterActive){
        // Tally what's being hidden so the message is actionable.
        const hiddenSet = new Set(monthAll.filter(s => !_matchDRShift(s)).map(s => s.shift));
        const kindsList = [...hiddenSet].join(', ');
        const filterBits = [];
        if(fpid) filterBits.push('physician');
        if(fsh) filterBits.push(`shift=${fsh}`);
        if(fsite) filterBits.push(`site=${fsite}`);
        if(fsub) filterBits.push(`sub=${fsub}`);
        _bannerEl.innerHTML = `
          <div style="background:var(--amber-bg);border:1px solid var(--amber);border-radius:var(--rl);padding:10px 14px;margin-bottom:10px;display:flex;align-items:center;gap:12px;font-size:12px;color:var(--amber-t)">
            <span style="font-size:16px">⚠</span>
            <div style="flex:1">
              <strong>${hidden}</strong> shift${hidden===1?'':'s'} hidden by active filters (${escHtml(filterBits.join(', '))})
              ${kindsList ? `<br><span style="font-size:11px;opacity:0.85">Hidden shift types: ${escHtml(kindsList)}</span>` : ''}
            </div>
            <button onclick="_drcClearFilters()" style="background:#fff;border:1px solid var(--amber);color:var(--amber-t);font-size:12px;font-weight:600;padding:6px 12px;border-radius:6px;cursor:pointer">Clear filters</button>
          </div>`;
        _bannerEl.style.display = '';
      } else {
        _bannerEl.style.display = 'none';
        _bannerEl.innerHTML = '';
      }
    }
  }catch(e){
    if(typeof _logError === 'function') _logError('drc-filter-banner', e?.message||String(e), e);
  }
  document.getElementById('drc-head').innerHTML=DAYS.map(d=>`<div class="cal-hd">${d}</div>`).join('');
  document.getElementById('drc-body').innerHTML=cells.map(c=>{
    if(!c.day) return '<div class="cal-day other"></div>';
    let evs='';
    _shiftsOnDate('dr', c.date).filter(_matchDRShift).forEach(s=>{
      const cls=s.shift==='1st'?'e1':s.shift==='2nd'?'e2':s.shift==='3rd'?'e3':s.autoHome?'e-home-auto':'ehome';
      const p=_physById(s.physId);  // memoized O(1) — was O(N) .find()
      const nonAnc=p?.anchorSite&&s.site!==p.anchorSite?' eanc':'';
      const siteSh=(s.site||'').split(' ')[0];
      const subLbl=s.sub?s.sub.slice(0,6):'';
      // Admin-configured slot label (e.g. "chn 1", "chn 2") disambiguates
      // multiple positions at the same site/shift. Previously the chip
      // showed just the site short name, so two shifts at CHN looked
      // identical. Falls back to empty string when no label is set.
      const slotLbl = s.slotLabel ? ` · ${s.slotLabel}` : '';
      if(s.shift==='Home'||s.autoHome){
        evs+=`<div class="ev ${cls}${nonAnc}" title="${pnameHtml(s.physId)} — ${s.autoHome?'Auto-':''}Home">
          <div style="font-weight:700;font-size:11px">🏠 ${pshort(s.physId)}</div>
          <div style="font-size:9px;opacity:.8">${s.autoHome?'Auto-Home':'Home'}</div>
        </div>`;
      } else if(s.shift==='2nd' || s.shift==='3rd'){
        // 2nd / 3rd shifts are home-only by practice convention. Show
        // them with a clear "evening/night" badge instead of the
        // truncated site label which always resolves to "At" (from
        // "At Home / Remote") and confuses admins into thinking the
        // record didn't import.
        const badge = s.shift==='2nd' ? 'Evening' : 'Overnight';
        const wrvuG = (typeof getShiftWRVUGoal === 'function') ? getShiftWRVUGoal(s, s.physId, 'dr') : 0;
        const wrvuTip = wrvuG > 0 ? ` · wRVU goal ${wrvuG}` : '';
        // Escape every admin-editable string interpolated into a title
        // attribute — without this a notes value containing " would
        // break out of the attribute and execute injected HTML.
        evs+=`<div class="ev ${cls}${nonAnc}" title="${pnameHtml(s.physId)} — ${escHtml(s.shift)} Shift (Home)${escHtml(wrvuTip)}${s.notes?' · '+escHtml(s.notes):''}">
          <div style="font-weight:700;font-size:11px">🌙 ${pshort(s.physId)}</div>
          <div style="font-size:9px;opacity:.85">${escHtml(s.shift)} ${badge}${wrvuG > 0 ? ` · ${wrvuG}` : ''}</div>
        </div>`;
      } else {
        const wrvuG = (typeof getShiftWRVUGoal === 'function') ? getShiftWRVUGoal(s, s.physId, 'dr') : 0;
        const wrvuTip = wrvuG > 0 ? ` · wRVU goal ${wrvuG}` : '';
        evs+=`<div class="ev ${cls}${nonAnc}" title="${pnameHtml(s.physId)} — ${escHtml(s.shift)} Shift @ ${escHtml(s.site||'')}${s.slotLabel?' ['+escHtml(s.slotLabel)+']':''}${s.sub?' ('+escHtml(s.sub)+')':''}${escHtml(wrvuTip)}">
          <div style="font-weight:700;font-size:11px">${pshort(s.physId)}</div>
          <div style="font-size:9px;opacity:.85">${escHtml(s.shift)} Shift${wrvuG > 0 ? ` · ${wrvuG} wRVU` : ''}</div>
          <div style="font-size:9px;opacity:.7">${escHtml(siteSh)}${escHtml(slotLbl)}${subLbl?' · '+escHtml(subLbl):''}${_driveTimeBadge(s.physId,s.site,s.shift,s.date,'DR')}</div>
        </div>`;
      }
    });
    if(!fsh||fsh==='Weekend') _shiftsOnDate('wkn', c.date).filter(w => (!fpid||w.physId===fpid) && (!fsite||w.site===fsite) && !fsub).forEach(w=>{
      evs+=`<div class="ev ewk" title="${pnameHtml(w.physId)} — Weekend Call @ ${escHtml(w.site||'')}">
        <div style="font-weight:700;font-size:11px">${pshort(w.physId)}</div>
        <div style="font-size:9px;opacity:.85">Wknd Call</div>
        <div style="font-size:9px;opacity:.7">${escHtml((w.site||'').split(' ')[0])}</div>
      </div>`;
    });
    if(!fsh||fsh==='Holiday') S.holidays.filter(h => h.date===c.date && h.group==='DR' && (!fpid||h.physId===fpid) && !fsite && !fsub).forEach(h=>{
      evs+=`<div class="ev ehol" title="${pnameHtml(h.physId)} — Holiday Call: ${escHtml(h.name||'')}">
        <div style="font-weight:700;font-size:11px">🏖 ${pshort(h.physId)}</div>
        <div style="font-size:9px;opacity:.85">Hol Call</div>
        <div style="font-size:9px;opacity:.7">${escHtml((h.name||'').split(' ')[0])}</div>
      </div>`;
    });
    (vm[c.date]||[]).filter(pid=>{ const p=_physById(pid); return p && p.drFte>0; }).forEach(pid=>{
      evs+=`<div class="ev evac" title="${pnameHtml(pid)} — Vacation/Time Off">
        <div style="font-weight:700;font-size:11px">${pshort(pid)}</div>
        <div style="font-size:9px;opacity:.8">Time Off</div>
      </div>`;
    });
    S.openShifts.filter(o=>o.date===c.date&&!o.claimedBy&&o.group==='DR').forEach(()=>{evs+=`<div class="ev eopen">Open</div>`;});
    const _isSB=c.day&&!c.isWknd&&S.vacations.some(v=>v.type==='Vacation Sold Back'&&c.date>=v.start&&c.date<=v.end);
    // rs-v101: per-date annotation affordance. editCellAnnotation +
    // S.cellNotes existed (and persisted since rs-v64) but no calendar
    // ever surfaced the icon its comment promised. Note icon shows for
    // everyone when a note exists (hover = text); admins also get a
    // faint icon on empty days to add one. Editor enforces admin.
    const _note = (S.cellNotes||{})[c.date] || '';
    const _noteIcon = _note
      ? `<span onclick="editCellAnnotation('${c.date}')" title="${escHtml(_note)}" style="cursor:pointer;font-size:9px;margin-left:3px">📝</span>`
      : ((typeof _isAdminOrSU==='function'&&_isAdminOrSU())
          ? `<span onclick="editCellAnnotation('${c.date}')" title="Add note for ${c.date}" style="cursor:pointer;font-size:9px;margin-left:3px;opacity:.18">📝</span>`
          : '');
    return`<div class="cal-day${c.date===today?' today':''}${c.isWknd?' wknd':''}${_isSB?' sold-back':''}"><div class="cal-num">${c.day}${_noteIcon}${_isSB?'<span class="sold-back-banner"> SOLD BACK</span>':''}</div>${evs}</div>`;
  }).join('');
}

// ── DR calendar — Day / Week / List view renders ─────────────────
// All three use the same _matchDRShift predicate passed from
// renderDRCal so filters (physician / hospital / subspecialty /
// shift) apply uniformly across views.

function _renderDRCalDayView(focusISO, match, callF){
  const el = document.getElementById('drc-day-section');
  if(!el) return;
  const d = parseDateLocal(focusISO);
  const today = fmtDate(new Date());
  const dayLabel = d.toLocaleString('default', { weekday:'long', month:'long', day:'numeric', year:'numeric' });
  const isToday = focusISO === today;
  const shifts = (S.drShifts || []).filter(s => s.date === focusISO && match(s));
  // rs-v144: DR weekend call and DR holiday call of the day, as the Month view draws them
  const calls = (typeof _drCalCallOn === 'function') ? _drCalCallOn(focusISO, callF) : [];
  // Group rows by site → shift type for a readable single-day view.
  const groups = {};
  shifts.forEach(s => {
    const site = s.site || '—';
    if(!groups[site]) groups[site] = { '1st':[], '2nd':[], '3rd':[], 'Home':[], _other:[] };
    const bucket = groups[site][s.shift] ? s.shift : '_other';
    groups[site][bucket].push(s);
  });
  const siteKeys = Object.keys(groups).sort();
  let html = `<div class="card mb12" >
    <div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span>${escHtml(dayLabel)}</span>
      ${isToday ? '<span class="tag tb" style="font-size:10px">TODAY</span>' : ''}
      <span class="tag tg" style="font-size:10px">${shifts.length+calls.length} DR assignment${(shifts.length+calls.length)===1?'':'s'}</span>
    </div>`;
  if(!shifts.length && !calls.length){
    html += '<div class="note ni" style="font-size:12px">No DR assignments match the current filters for this day.</div>';
  } else {
    html += '<div style="display:flex;flex-direction:column;gap:14px">';
    if(calls.length && typeof _drCalCallDayHtml === 'function') html += _drCalCallDayHtml(calls);
    siteKeys.forEach(site => {
      const g = groups[site];
      const total = ['1st','2nd','3rd','Home','_other'].reduce((n,k)=>n+(g[k]?.length||0),0);
      html += `<div>
        <div style="font-weight:700;font-size:13px;margin-bottom:6px;color:var(--rs-ink-2);border-bottom:1px solid var(--bdr);padding-bottom:4px">🏥 ${escHtml(site)} <span style="font-weight:400;color:var(--rs-ink-3);font-size:11px">· ${total}</span></div>`;
      ['1st','2nd','3rd','Home','_other'].forEach(k => {
        if(!g[k] || !g[k].length) return;
        const label = k === '_other' ? 'Other' : (k === 'Home' ? 'Home / Remote' : `${k} shift`);
        const cls = k==='1st'?'tb':k==='2nd'?'tg':k==='3rd'?'ta':k==='Home'?'tpk':'tt';
        html += `<div style="margin-bottom:6px"><span class="tag ${cls}" style="font-size:10px;margin-right:6px">${escHtml(label)}</span><span style="font-size:12px">${g[k].map(s => {
          const p = _physById(s.physId);
          const pn = p ? `${p.last}, ${p.first}` : `Phys#${s.physId}`;
          const sub = s.sub ? ` <span style="color:var(--rs-ink-3);font-size:11px">· ${escHtml(s.sub)}</span>` : '';
          const slot = s.slotLabel ? ` <span style="color:var(--blue-t);font-size:10px;font-weight:700">🏷 ${escHtml(s.slotLabel)}</span>` : '';
          return `<span style="margin-right:10px">${escHtml(pn)}${sub}${slot}</span>`;
        }).join('')}</span></div>`;
      });
      html += `</div>`;
    });
    html += '</div>';
  }
  html += '</div>';
  el.innerHTML = html;
}

function _renderDRCalWeekView(focusISO, match, callF){
  const el = document.getElementById('drc-week-section');
  if(!el) return;
  const d = parseDateLocal(focusISO);
  const dow = d.getDay();
  const sunISO = addDays(focusISO, -dow);
  const today = fmtDate(new Date());
  const wkLabel = `${parseDateLocal(sunISO).toLocaleString('default',{month:'short',day:'numeric'})} – ${parseDateLocal(addDays(sunISO,6)).toLocaleString('default',{month:'short',day:'numeric',year:'numeric'})}`;
  let html = `<div class="card mb12" >
    <div class="card-title">Week of ${escHtml(wkLabel)}</div>
    <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">`;
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach((dn,i) => {
    const ds = addDays(sunISO, i);
    const dd = parseDateLocal(ds);
    const isToday = ds === today;
    const isWknd = i === 0 || i === 6;
    const shifts = (S.drShifts || []).filter(s => s.date === ds && match(s));
    // rs-v144: DR holiday call and DR weekend call of the day, first (a holiday date has little else)
    const calls = (typeof _drCalCallOn === 'function') ? _drCalCallOn(ds, callF) : [];
    // Compact item lines: up to 7 then "+N more".
    const items = calls.map(c => {
      const p = _physById(c.physId);
      const pn = p ? p.last : '?';
      return c.kind === 'hol'
        ? `<div class="ev ehol" style="font-size:9px;padding:2px 4px;font-weight:600" title="${escHtml('Holiday Call: '+c.name)}">🏖 Hol ${escHtml(pn)}</div>`
        : `<div class="ev ewk" style="font-size:9px;padding:2px 4px;font-weight:600" title="Weekend Call">Wknd ${escHtml(pn)}</div>`;
    }).concat(shifts.map(s => {
      const p = _physById(s.physId);
      const pn = p ? p.last : '?';
      const sh = s.shift === 'Home' ? '🏠' : s.shift;
      return `<div class="ev e${s.shift==='1st'?'1':s.shift==='2nd'?'2':s.shift==='3rd'?'3':'home'}" style="font-size:9px;padding:2px 4px;font-weight:600">${escHtml(sh)} ${escHtml(pn)}</div>`;
    }));
    const _nAll = items.length;
    items.length = Math.min(items.length, 7);
    html += `<div class="cal-day${isToday?' today':''}${isWknd?' wknd':''}" style="min-height:96px;padding:6px;cursor:pointer" onclick="drcSetFocus('${ds}'); drcSetView('day')">
      <div style="font-size:10px;color:var(--rs-ink-3);text-transform:uppercase;letter-spacing:.04em">${dn}</div>
      <div style="font-size:18px;font-weight:700;line-height:1">${dd.getDate()}</div>
      <div style="margin-top:4px;display:flex;flex-direction:column;gap:2px">
        ${items.join('') || '<div style="font-size:9px;color:var(--rs-ink-3);font-style:italic;margin-top:6px">—</div>'}
        ${_nAll > 7 ? `<div style="font-size:9px;color:var(--rs-ink-3)">+${_nAll-7} more</div>` : ''}
      </div>
    </div>`;
  });
  html += `</div>
    <div class="note ni" style="font-size:10.5px;margin-top:8px">Click any day to drill in to Day view.</div>
  </div>`;
  el.innerHTML = html;
}

function _renderDRCalListView(focusISO, match, callF){
  const el = document.getElementById('drc-list-section');
  if(!el) return;
  // Scope to focus week (Sun → Sat). Step by week using ‹ › so the
  // list never balloons into a full-month dump.
  const d = parseDateLocal(focusISO);
  const dow = d.getDay();
  const sunISO = addDays(focusISO, -dow);
  const satISO = addDays(sunISO, 6);
  const wkLabel = `${parseDateLocal(sunISO).toLocaleString('default',{month:'short',day:'numeric'})} – ${parseDateLocal(satISO).toLocaleString('default',{month:'short',day:'numeric',year:'numeric'})}`;
  // rs-v144: plus the week's DR weekend call and DR holiday call (one row per day), as the Month view shows
  const _callRows = [];
  if(typeof _drCalCallOn === 'function'){
    for(let i = 0; i < 7; i++) _drCalCallOn(addDays(sunISO, i), callF).forEach(c => _callRows.push({
      _call: c.kind, date: c.date, physId: c.physId, site: c.site || '', sub: c.sub || '', slotLabel: '',
      shift: (c.kind === 'hol' ? 'Hol Call' : 'Wknd Call') + (c.wshift ? ` · ${c.wshift === 'swing' ? 'Swing' : 'Day'}` : ''),
      notes: c.kind === 'hol' ? c.name : (c.notes || ''),
    }));
  }
  const rows = (S.drShifts || [])
    .filter(s => s.date && s.date >= sunISO && s.date <= satISO && match(s))
    .concat(_callRows)
    .sort((a,b) => a.date.localeCompare(b.date) || (a.shift||'').localeCompare(b.shift||''));
  if(!rows.length){
    el.innerHTML = `<div class="card"><div class="card-title">DR Assignments — Week of ${escHtml(wkLabel)}</div><div class="note ni">No DR assignments match the current filters for this week. Step ‹ › to browse other weeks.</div></div>`;
    return;
  }
  let html = `<div class="card"><div class="card-title">DR Assignments — Week of ${escHtml(wkLabel)} <span style="font-weight:400;color:var(--rs-ink-3);font-size:11px">· ${rows.length} row${rows.length===1?'':'s'}</span></div><div class="scroll-x"><table><thead><tr><th>Date</th><th>Day</th><th>Shift</th><th>Physician</th><th>Hospital</th><th>Subspecialty</th><th>Slot</th><th>Notes</th></tr></thead><tbody>`;
  rows.forEach(s => {
    const p = _physById(s.physId);
    const pn = p ? `${p.last}, ${p.first}` : `Phys#${s.physId}`;
    const dowName = parseDateLocal(s.date).toLocaleString('default', {weekday:'short'});
    const cls = s._call==='hol'?'tp':s._call==='wknd'?'tt':s.shift==='1st'?'tb':s.shift==='2nd'?'tg':s.shift==='3rd'?'ta':'tpk';
    html += `<tr><td>${escHtml(s.date)}</td><td>${escHtml(dowName)}</td><td><span class="tag ${cls}">${escHtml(s.shift||'')}</span></td><td>${escHtml(pn)}</td><td>${escHtml(s.site||'')}</td><td>${escHtml(s.sub||'')}</td><td>${escHtml(s.slotLabel||'')}</td><td style="color:var(--txt2);font-size:11px">${escHtml(s.notes||'')}</td></tr>`;
  });
  html += '</tbody></table></div></div>';
  el.innerHTML = html;
}

// ── DR calendar — view + focus controls ──────────────────────────
function drcSetView(v){
  if(!['day','week','month','list'].includes(v)) v = 'month';
  try{ localStorage.setItem('rs.drc.view', v); }catch(_){}
  if(typeof renderDRCal === 'function') renderDRCal();
}
function drcSetFocus(iso){
  if(!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
  try{ localStorage.setItem('rs.drc.focusDate', iso); }catch(_){}
  const moEl = document.getElementById('drc-mo');
  if(moEl) moEl.value = iso.slice(0, 7);
  if(typeof renderDRCal === 'function') renderDRCal();
}
function drcStepFocus(step){
  const view = (function(){ try{ return localStorage.getItem('rs.drc.view') || 'month'; }catch(_){ return 'month'; } })();
  if(step === 0){ drcSetFocus(fmtDate(new Date())); return; }
  const cur = (function(){ let v=''; try{v=localStorage.getItem('rs.drc.focusDate')||''}catch(_){} return v || fmtDate(new Date()); })();
  let next = cur;
  if(view === 'day')        next = addDays(cur, step);
  else if(view === 'week')  next = addDays(cur, 7 * step);
  else if(view === 'list')  next = addDays(cur, 7 * step);   // list is week-scoped → step by week
  else { const d = parseDateLocal(cur); d.setMonth(d.getMonth() + step); next = fmtDate(d); }
  drcSetFocus(next);
}
// Reset all four DR-calendar filters. Triggered by the
// "Clear filters" button on the filter-hides-records banner.
// Also clears the persisted localStorage values so the reset
// survives a page reload.
function _drcClearFilters(){
  ['drc-phys','drc-shift','drc-site','drc-sub'].forEach(id => {
    const el = document.getElementById(id);
    if(el){ el.value = ''; try{ el.dispatchEvent(new Event('change',{bubbles:true})); }catch(_){} }
  });
  ['rs.drc.f.phys','rs.drc.f.shift','rs.drc.f.site','rs.drc.f.sub'].forEach(k => {
    try{ localStorage.removeItem(k); }catch(_){}
  });
  if(typeof renderDRCal === 'function') renderDRCal();
  if(typeof _toast === 'function') _toast('Filters cleared.', 'ok');
}
// One-click diagnostic for "I imported 2nd/3rd shifts but I can't
// find them on the calendar" reports. Shows everything we need to
// know in a modal — what's in S, what month the cal is on, what
// filters are active, and a colored verdict on the most likely
// cause. No console required.
function _diagnoseDRImports(){
  const all = (S.drShifts || []);
  const byType = { '1st':[], '2nd':[], '3rd':[], 'Home':[], other:[] };
  all.forEach(s => { (byType[s.shift] || byType.other).push(s); });
  const ymView = document.getElementById('drc-mo')?.value || _todayLocalYM();
  const inMonth = type => byType[type].filter(s => (s.date||'').startsWith(ymView));
  const monthsWithType = type => {
    const ms = new Set(byType[type].map(s => (s.date||'').slice(0,7)).filter(Boolean));
    return [...ms].sort();
  };
  const fpid  = document.getElementById('drc-phys')?.value || '';
  const fsh   = document.getElementById('drc-shift')?.value || '';
  const fsite = document.getElementById('drc-site')?.value || '';
  const fsub  = document.getElementById('drc-sub')?.value || '';
  const hasFilter = !!(fpid || fsh || fsite || fsub);
  const monthAll = all.filter(s => (s.date||'').startsWith(ymView));
  const monthShown = monthAll.filter(s => {
    if(fpid && s.physId !== +fpid) return false;
    if(fsh && s.shift !== fsh) return false;
    if(fsite && s.site !== fsite) return false;
    if(fsub && s.sub !== fsub) return false;
    return true;
  });
  // Verdict logic — pick the single most likely cause
  let verdictHtml = '';
  if(monthAll.length === 0 && all.length > 0){
    // Records exist, but none in this month
    const ms2 = monthsWithType('2nd');
    const ms3 = monthsWithType('3rd');
    const allMonths = [...new Set([...ms2, ...ms3])].sort();
    verdictHtml = `<div style="background:var(--amber-bg);border:1px solid var(--amber);border-radius:var(--rl);padding:12px 14px;color:var(--amber-t)">
      <strong>⚠ Most likely cause: viewing the wrong month.</strong><br>
      The calendar is showing <strong>${escHtml(ymView)}</strong> but no DR shifts exist for that month.
      ${allMonths.length ? `<br>2nd/3rd shifts exist for these months: <strong>${escHtml(allMonths.join(', '))}</strong> — change the Month picker above to one of those.` : '<br>You have DR shifts in other months but no 2nd/3rd in your data — confirm the import actually included those rows.'}
    </div>`;
  } else if(monthAll.length > monthShown.length && hasFilter){
    verdictHtml = `<div style="background:var(--amber-bg);border:1px solid var(--amber);border-radius:var(--rl);padding:12px 14px;color:var(--amber-t)">
      <strong>⚠ Most likely cause: active filters are hiding records.</strong><br>
      ${monthAll.length - monthShown.length} of ${monthAll.length} shifts in ${escHtml(ymView)} are hidden.
      <br>Click <strong>Clear filters</strong> at the top of the calendar (yellow banner) to fix.
    </div>`;
  } else if(monthAll.length === 0 && all.length === 0){
    verdictHtml = `<div style="background:#fee;border:1px solid var(--red);border-radius:var(--rl);padding:12px 14px;color:var(--red-t)">
      <strong>✗ Critical: no DR shifts in S at all.</strong><br>
      Either the import didn't write to local state, or local state was reset.
      Check Settings → Backups for a recent restore point.
    </div>`;
  } else {
    verdictHtml = `<div style="background:var(--green-bg);border:1px solid var(--green);border-radius:var(--rl);padding:12px 14px;color:var(--green-t)">
      <strong>✓ Render path looks healthy.</strong><br>
      ${monthShown.length} of ${monthAll.length} shifts in ${escHtml(ymView)} are visible.
      If a specific record still isn't showing, paste its physId + date below.
    </div>`;
  }
  // Sample records to show the user
  const sample = (arr, n) => arr.slice(0, n).map(s => {
    const p = _physById(s.physId);
    const who = p ? `${p.last}, ${p.first}` : `#${s.physId}`;
    return `<tr><td style="padding:4px 8px">${escHtml(s.date||'')}</td><td style="padding:4px 8px">${escHtml(who)}</td><td style="padding:4px 8px">${escHtml(s.site||'')}</td><td style="padding:4px 8px">${escHtml(s.sub||'—')}</td><td style="padding:4px 8px;font-family:ui-monospace,monospace;font-size:10.5px">${escHtml((s.notes||'').slice(0,40))}</td></tr>`;
  }).join('') || '<tr><td colspan="5" style="padding:6px;color:var(--txt3);text-align:center">(none)</td></tr>';
  const html = `
    <div style="font-size:13px;line-height:1.5">
      ${verdictHtml}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px">
        <div>
          <div style="font-weight:700;margin-bottom:6px">📊 Counts (entire S)</div>
          <div style="background:var(--bg3);padding:10px;border-radius:6px;font-size:12px;font-family:ui-monospace,monospace">
            Total DR shifts: <strong>${all.length}</strong><br>
            1st shifts: ${byType['1st'].length}<br>
            <strong style="color:${byType['2nd'].length>0?'var(--green-t)':'var(--red-t)'}">2nd shifts: ${byType['2nd'].length}</strong><br>
            <strong style="color:${byType['3rd'].length>0?'var(--green-t)':'var(--red-t)'}">3rd shifts: ${byType['3rd'].length}</strong><br>
            Home shifts: ${byType['Home'].length}<br>
            Other: ${byType.other.length}
          </div>
        </div>
        <div>
          <div style="font-weight:700;margin-bottom:6px">📅 Active month (${escHtml(ymView)})</div>
          <div style="background:var(--bg3);padding:10px;border-radius:6px;font-size:12px;font-family:ui-monospace,monospace">
            In month total: <strong>${monthAll.length}</strong><br>
            1st: ${inMonth('1st').length}<br>
            <strong>2nd: ${inMonth('2nd').length}</strong><br>
            <strong>3rd: ${inMonth('3rd').length}</strong><br>
            Home: ${inMonth('Home').length}<br>
            <span style="color:${hasFilter?'var(--amber,#d97706)':'var(--txt3)'}">Visible after filters: <strong>${monthShown.length}</strong></span>
          </div>
        </div>
      </div>
      <div class="mt14">
        <div style="font-weight:700;margin-bottom:6px">🎛 Active filters</div>
        <div style="background:var(--bg3);padding:10px;border-radius:6px;font-size:12px">
          Physician: <strong>${escHtml(fpid?(_physById(+fpid)?.last||'#'+fpid):'(all)')}</strong> &middot;
          Shift: <strong>${escHtml(fsh||'(all)')}</strong> &middot;
          Site: <strong>${escHtml(fsite||'(all)')}</strong> &middot;
          Sub: <strong>${escHtml(fsub||'(all)')}</strong>
          ${hasFilter ? '<br><button onclick="_drcClearFilters();document.querySelector(\'.modal-wrap.open .modal-close\')?.click()" style="margin-top:8px;background:#fff;border:1px solid var(--amber);color:var(--amber-t);font-size:12px;font-weight:600;padding:6px 12px;border-radius:6px;cursor:pointer">Clear all filters now</button>' : ''}
        </div>
      </div>
      <div class="mt14">
        <div style="font-weight:700;margin-bottom:6px">🔬 Sample 2nd-shift records (first 5)</div>
        <div style="overflow-x:auto;background:var(--bg3);border-radius:6px">
          <table style="width:100%;font-size:12px;border-collapse:collapse">
            <thead><tr style="background:var(--bg4);text-align:left">
              <th style="padding:4px 8px">Date</th><th style="padding:4px 8px">Physician</th><th style="padding:4px 8px">Site</th><th style="padding:4px 8px">Sub</th><th style="padding:4px 8px">Notes</th>
            </tr></thead>
            <tbody>${sample(byType['2nd'], 5)}</tbody>
          </table>
        </div>
        <div style="font-weight:700;margin:14px 0 6px">🔬 Sample 3rd-shift records (first 5)</div>
        <div style="overflow-x:auto;background:var(--bg3);border-radius:6px">
          <table style="width:100%;font-size:12px;border-collapse:collapse">
            <thead><tr style="background:var(--bg4);text-align:left">
              <th style="padding:4px 8px">Date</th><th style="padding:4px 8px">Physician</th><th style="padding:4px 8px">Site</th><th style="padding:4px 8px">Sub</th><th style="padding:4px 8px">Notes</th>
            </tr></thead>
            <tbody>${sample(byType['3rd'], 5)}</tbody>
          </table>
        </div>
      </div>
      <div style="margin-top:14px;font-size:11px;color:var(--rs-ink-3);font-style:italic">
        If 2nd/3rd counts above are <strong>0</strong> but you expected imports, the rows never landed in S — re-run the Pick Sheet import and watch for errors in the success message. If counts are <strong>nonzero</strong> but visible-after-filters is 0, it's a filter problem.
      </div>
    </div>`;
  if(typeof _rsConfirm === 'function'){
    _rsConfirm({
      title: '🔍 DR Import Diagnostic',
      bodyHtml: html,
      confirmLabel: 'Close',
      cancelLabel: '',
    });
  } else {
    alert('Diagnostic:\n\nTotal DR: ' + all.length + '\n2nd: ' + byType['2nd'].length + '\n3rd: ' + byType['3rd'].length + '\nMonth ' + ymView + ': ' + monthAll.length);
  }
}
// Reset all four IR-calendar filters (group / phys / site / view).
// `view` resets to 'both' rather than empty because the dropdown
// has no blank state — its three options are both/call/shifts and
// 'both' is the neutral choice. Same persistence-clear pattern as
// the DR version.
function _ircClearFilters(){
  const grp = document.getElementById('irc-grp');
  if(grp){ grp.value = ''; try{ grp.dispatchEvent(new Event('change',{bubbles:true})); }catch(_){} }
  const phys = document.getElementById('irc-phys');
  if(phys){ phys.value = ''; try{ phys.dispatchEvent(new Event('change',{bubbles:true})); }catch(_){} }
  const site = document.getElementById('irc-site');
  if(site){ site.value = ''; try{ site.dispatchEvent(new Event('change',{bubbles:true})); }catch(_){} }
  const v = document.getElementById('irc-view');
  if(v){ v.value = 'both'; try{ v.dispatchEvent(new Event('change',{bubbles:true})); }catch(_){} }
  ['rs.irc.f.group','rs.irc.f.phys','rs.irc.f.site','rs.irc.f.view'].forEach(k => {
    try{ localStorage.removeItem(k); }catch(_){}
  });
  if(typeof renderIRCal === 'function') renderIRCal();
  if(typeof _toast === 'function') _toast('Filters cleared.', 'ok');
}
