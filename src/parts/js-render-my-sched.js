/* ─── MY SCHEDULE ─── */
function renderMySched(){
  if(!CU) return;
  const moEl=document.getElementById('my-mo');
  if(!moEl) return;
  if(!moEl.value){const now=new Date();moEl.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');}
  const ym=moEl.value;
  const [y,m]=ym.split('-').map(Number);
  const p=S.physicians.find(x=>x.id===CU.physId);
  if(!p){document.getElementById('my-content').innerHTML='<div class="note ni">No physician profile linked to your account. Contact an administrator.</div>';return;}
  const shifts=S.drShifts.filter(s=>s.physId===p.id&&s.date.startsWith(ym)&&!s.autoHome);
  const wk=S.weekendCalls.filter(s=>s.physId===p.id&&(s.satDate||s.date||'').startsWith(ym));
  const ir=S.irCalls.filter(s=>s.physId===p.id&&s.date.startsWith(ym)&&!_isHolidaySyncedCall(s));
  // rs-v144: the holder's holiday IR call — drawn on the grid and the list as holiday call (it was filtered
  // out: the gap Friday and the Monday of a Fri→Mon holiday call looked free). The tiles above count
  // regular call only, as before.
  const irHol=S.irCalls.filter(s=>s.physId===p.id&&_isHolidaySyncedCall(s)&&(s.date.startsWith(ym)||(s.callType==='weekend'&&addDays(s.date,3).startsWith(ym))));
  const irSh=(S.irShifts||[]).filter(s=>s.physId===p.id&&s.date.startsWith(ym));
  const hols=S.holidays.filter(h=>h.physId===p.id&&h.date.startsWith(ym));
  const vacs=S.vacations.filter(v=>v.physId===p.id&&v.start.slice(0,7)<=ym&&v.end.slice(0,7)>=ym);
  const c=ancComp(p.id,ym);
  const monthLabel=new Date(y,m-1,1).toLocaleString('default',{month:'long',year:'numeric'});

  let html=`<div class="g4 mb12" >
    <div class="met"><div class="met-lbl">DR Shifts</div><div class="met-val">${shifts.filter(s=>s.shift!=='Home').length}/${maxDR(p,'wd')}</div><div class="met-sub">this month</div></div>
    <div class="met"><div class="met-lbl">Weekend Calls</div><div class="met-val">${_wkndYearCount(p.id,String(y),null)}${_wkndYearCap(p,String(y))!=null?'/'+_wkndYearCap(p,String(y)):''}</div><div class="met-sub">${y} · ${wk.length} this month</div></div>
    ${_irCallPhys(p)?`<div class="met"><div class="met-lbl">IR Calls</div><div class="met-val">${_irCallYearCount(p.id,'daily',y)+_irCallYearCount(p.id,'weekend',y)}${isFinite(_irCallMaxYear(p,'daily',y)+_irCallMaxYear(p,'weekend',y))?'/'+(_irCallMaxYear(p,'daily',y)+_irCallMaxYear(p,'weekend',y)):''}</div><div class="met-sub">${y} · ${ir.length} this month</div></div>
    <div class="met"><div class="met-lbl">IR Shifts</div><div class="met-val">${irSh.length}</div><div class="met-sub">this month</div></div>`:''}
    ${c&&!c.noData?`<div class="met"><div class="met-lbl">⚓ Anchor</div><div class="met-val" style="color:${c.ok?'var(--green)':'var(--red)'}">${c.pct}%</div><div class="met-sub">≥${S.cfg.anchorPct}% target</div></div>`:''}
  </div>`;
  // Leave-type balance chips (Vacation / Sick / CME / Personal etc.).
  // Renders nothing if the physician has no allocations and no used days.
  try{
    if(typeof _renderMyLeaveBalances === 'function') html += _renderMyLeaveBalances();
  }catch(_){}
  if(c&&c.ok===false) html+=`<div class="note nw mb10" >⚓ Anchor alert: ${c.pct}% at ${c.anchor} — need ≥${S.cfg.anchorPct}%.</div>`;

  // ── Next 7 days (mobile-first) ────────────────────────────────────────
  // The single most-asked question of this app is "what am I doing the
  // next few days?" — so we surface that as a calm list above the full
  // calendar grid. Renders as a vertical stack of day cards on phone via
  // the rs-day media query; on desktop it's a horizontal flex.
  const today2 = fmtDate(new Date());
  const dayLabel = (ds) => {
    if(ds === today2) return 'Today';
    if(ds === addDays(today2, 1)) return 'Tomorrow';
    return parseDateLocal(ds).toLocaleString('default',{weekday:'long', month:'short', day:'numeric'});
  };
  const next7 = [];
  for(let i = 0; i < 7; i++){
    const ds = addDays(today2, i);
    const dShifts = (S.drShifts||[]).filter(s => s.physId === p.id && s.date === ds);
    const dIRSh   = (S.irShifts||[]).filter(s => s.physId === p.id && s.date === ds);
    const dIRC    = (S.irCalls||[]).filter(c => c.physId === p.id && (
      (c.callType==='daily' && c.date === ds) ||
      (c.callType==='weekend' && (ds === c.date || ds === addDays(c.date,1) || ds === addDays(c.date,2) || ds === addDays(c.date,3)))
    ));
    const dWk = (S.weekendCalls||[]).filter(w => w.physId === p.id && _wkCallDays(w).includes(ds));   // a half weekend: only the day held
    const dHol = (S.holidays||[]).filter(h => h.physId === p.id && h.date === ds);
    const dVac = vacSetHas(ds);
    next7.push({ds, dShifts, dIRSh, dIRC, dWk, dHol, dVac});
  }
  function vacSetHas(ds){
    return (S.vacations||[]).some(v => v.physId === p.id && v.start <= ds && v.end >= ds);
  }
  const next7Html = `
    <div class="mb14">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <div style="font-size:11px;font-weight:600;color:var(--rs-ink-3);text-transform:uppercase;letter-spacing:.06em">Next 7 days</div>
        <button class="bsm" onclick="openSwapSuggestModal()" title="See who could take any of your upcoming shifts">🔄 Find swap partner</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${next7.map(d => {
          const isToday = d.ds === today2;
          const items = [];
          d.dShifts.forEach(s => items.push(`${escHtml(s.shift)} · ${escHtml(s.site||'—')}${s.sub?' · '+escHtml(s.sub):''}`));
          d.dIRSh.forEach(s => items.push(`IR ${escHtml(s.shift)} · ${escHtml(s.site||'—')}`));
          d.dIRC.forEach(c => items.push(`IR ${c.callType==='weekend'?'Weekend':'Daily'} call${_isHolidaySyncedCall(c)?` — holiday call (${escHtml(_holCallHolidayName(c))})`:''}`));
          d.dWk.forEach(w => items.push('DR Weekend call' + escHtml(_wkCallHours(w))));
          d.dHol.forEach(h => items.push(`Holiday: ${escHtml(h.name||'')}`));
          if(d.dVac) items.push('Vacation / Time off');
          if(!items.length) items.push('Off');
          return `<div class="ms-day ${isToday?'today':''}">
            <div class="day-label">${escHtml(dayLabel(d.ds))}</div>
            <div class="day-num">${parseDateLocal(d.ds).getDate()}</div>
            ${items.map(it => `<div class="ms-shift">${it}</div>`).join('')}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  html += next7Html;

  const cells=buildCal(ym);
  const wkGrid=S.weekendCalls.filter(w=>w.physId===p.id&&_wkCallDays(w).some(d=>d.startsWith(ym)));   // a Sunday on the 1st too
  const today=fmtDate(new Date());
  const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const shiftsByDate={};
  shifts.forEach(s=>{if(!shiftsByDate[s.date])shiftsByDate[s.date]=[];shiftsByDate[s.date].push(s);});
  const vacSet=new Set();
  vacs.forEach(v=>{let d=parseDateLocal(v.start),e=parseDateLocal(v.end);while(d<=e){vacSet.add(fmtDate(d));d.setDate(d.getDate()+1);}});

  // View toggle — Day / Week / Month / List. Stored per user in
  // localStorage so the choice follows them across reloads. Default:
  // 'month' (preserves the original behaviour for first-time users).
  //
  // Focus date drives day/week views (which day/week to show). It's
  // independent of my-mo (which drives month/list views). Both are
  // visible in the header so users can quickly jump.
  const _curView = (function(){
    try{ return localStorage.getItem('rs.mysched.view') || 'month'; }
    catch(_){ return 'month'; }
  })();
  const _focusISO = (function(){
    let v = '';
    try{ v = localStorage.getItem('rs.mysched.focusDate') || ''; }catch(_){}
    return v || fmtDate(new Date());
  })();
  const _viewBtn = (v, label, icon) => {
    const on = _curView === v;
    return `<button class="bsm" data-msview="${v}" onclick="mySchedSetView('${v}')"
      style="font-weight:${on?'700':'500'};background:${on?'var(--blue-bg)':'var(--bg3)'};color:${on?'var(--blue-t)':'var(--txt2)'};border:1px solid ${on?'var(--blue-t)':'var(--bdr)'};padding:5px 11px;font-size:11px">${icon} ${label}</button>`;
  };
  html += `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
      <button class="bsm" onclick="mySchedStepFocus(-1)" title="Previous">‹</button>
      <button class="bsm fw6" onclick="mySchedStepFocus(0)" title="Today" >Today</button>
      <button class="bsm" onclick="mySchedStepFocus(1)" title="Next">›</button>
      <input type="date" id="my-focus" value="${escHtml(_focusISO)}" onchange="mySchedSetFocus(this.value)" style="font-size:12px;padding:4px 6px;margin-left:4px">
    </div>
    <div style="display:flex;gap:4px;align-items:center">
      <span style="font-size:10.5px;color:var(--rs-ink-3);text-transform:uppercase;letter-spacing:.06em;margin-right:6px">View</span>
      ${_viewBtn('day','Day','🗓')}
      ${_viewBtn('week','Week','📆')}
      ${_viewBtn('month','Month','📅')}
      ${_viewBtn('list','List','📊')}
    </div>
  </div>`;

  // ── Per-view rendering ───────────────────────────────────────────
  // Each view renders into its own section so mySchedSetView() can
  // toggle display without re-running data collection.

  // DAY view
  html += _renderMySchedDayView(_focusISO, p, _curView==='day');

  // WEEK view (Sun–Sat anchored on _focusISO)
  html += _renderMySchedWeekView(_focusISO, p, _curView==='week');

  // MONTH view (existing calendar grid — preserved exactly)
  html+=`<div id="mysched-grid-section" style="display:${_curView==='month'?'block':'none'}"><div class="card mb12" >
    <div class="card-title">${monthLabel}</div>
    <div class="cal-grid" style="margin-bottom:4px">${DAYS.map(d=>`<div class="cal-hd">${d}</div>`).join('')}</div>
    <div class="cal-grid">`;
  // Pre-compute this physician's Vacation-Sold-Back date set ONCE so
  // the per-cell render below is an O(1) Set lookup instead of an
  // S.vacations.some() full scan per calendar cell (was O(cells x
  // vacations) -- roughly 15K scans/render at 500 vacations).
  const _sbSet = new Set();
  (S.vacations||[]).forEach(v => {
    if(v.physId !== p.id || v.type !== 'Vacation Sold Back') return;
    try{
      let cur = parseDateLocal(v.start); const end = parseDateLocal(v.end || v.start);
      while(cur <= end){ _sbSet.add(fmtDate(cur)); cur.setDate(cur.getDate()+1); }
    }catch(_){}
  });
  cells.forEach(c=>{
    if(!c.day){html+='<div class="cal-day other"></div>';return;}
    let evs='';
    (shiftsByDate[c.date]||[]).forEach(s=>{
      const cls=s.shift==='1st'?'e1':s.shift==='2nd'?'e2':s.shift==='3rd'?'e3':'ehome';
      const anc=p.anchorSite&&s.site!==p.anchorSite?' eanc':'';
      const siteSh=escHtml((s.site||'').split(' ')[0]);
      // Slot label badge — shows the named position when admin set one.
      // Lets physicians know "you're at Reading-Room-A" not just "you're at Main".
      const slotBadge = s.slotLabel
        ? `<div style="font-size:9px;font-weight:700;color:var(--blue-t);background:rgba(96,165,250,0.15);padding:0 4px;border-radius:3px;display:inline-block;margin-top:1px">🏷 ${escHtml(s.slotLabel||'')}</div>`
        : '';
      if(s.shift==='Home'){
        evs+=`<div class="ev ${cls}${anc}" title="Home @ ${escHtml(s.site||'')}${s.slotLabel?' · '+escHtml(s.slotLabel):''}">
          <div style="font-weight:700;font-size:11px">🏠 Home</div>
          <div style="font-size:9px;opacity:.7">${siteSh}</div>
          ${slotBadge}
        </div>`;
      } else {
        evs+=`<div class="ev ${cls}${anc}" title="${escHtml(s.shift||'')} Shift @ ${escHtml(s.site||'')}${s.slotLabel?' · '+escHtml(s.slotLabel):''}">
          <div style="font-weight:700;font-size:11px">${escHtml(s.shift||'')} Shift</div>
          <div style="font-size:9px;opacity:.7">${siteSh}${s.sub?' · '+escHtml(s.sub.slice(0,6)):''}</div>
          ${slotBadge}
        </div>`;
      }
    });
    wkGrid.forEach(w=>{
      if(_wkCallDays(w).includes(c.date)){
        evs+=`<div class="ev ewk" title="Weekend Call @ ${escHtml(w.site||'')}">
          <div style="font-weight:700;font-size:11px">📞 Wknd Call</div>
          <div style="font-size:9px;opacity:.7">${escHtml((w.site||'').split(' ')[0]+_wkCallHours(w))}</div>
        </div>`;
      }
    });
    ir.forEach(ic=>{
      let show=false;
      if(ic.callType==='daily'&&ic.date===c.date) show=true;
      if(ic.callType==='weekend'){const wEnd=addDays(ic.date,3);if(c.date>=ic.date&&c.date<=wEnd)show=true;}
      if(!show) return;
      if(ic.callType==='weekend'){
        const isStart=ic.date===c.date;
        evs+=`<div class="ev ewk" title="Weekend Call (${escHtml(ic.irGroup||'')}) @ ${escHtml(ic.site||'')}">
          <div style="font-weight:700;font-size:11px">📞 ${isStart?'▶ ':''}Wknd Call</div>
          <div style="font-size:9px;opacity:.85">${escHtml(ic.irGroup||'')}</div>
          <div style="font-size:9px;opacity:.7">${escHtml((ic.site||'').split(' ')[0])}</div>
        </div>`;
      } else {
        // Daily (weekday) IR call covers the entire group — it is NOT
        // per-hospital. Previously the chip showed a hospital short name
        // on the third line, which was misleading: a physician on daily
        // call is the group's call coverage regardless of where they happen
        // to be physically doing procedure shifts that day. The chip now
        // represents the GROUP as the call owner, with the physician
        // prominent. Hospital info (if any) stays on the adjacent IR shift
        // chip where it belongs.
        evs+=`<div class="ev eir" title="Daily Call (${escHtml(ic.irGroup||'')})">
          <div style="font-weight:700;font-size:11px">📟 Daily Call</div>
          <div style="font-size:9px;opacity:.85">${escHtml(ic.irGroup||'')}</div>
        </div>`;
      }
    });
    // rs-v144: holiday IR call — every day the record covers (a weekend record: Fri→Mon)
    let _holCallDrawn=false;
    irHol.forEach(ic=>{
      const _wkH=ic.callType==='weekend';
      if(_wkH ? !(c.date>=ic.date&&c.date<=addDays(ic.date,3)) : ic.date!==c.date) return;
      _holCallDrawn=true;
      const _hn=escHtml(_holCallHolidayName(ic));
      evs+=`<div class="ev ehol ms-holcall" title="Holiday call — ${_hn} (IR ${escHtml(ic.irGroup||'')})${_wkH?`, ${escHtml(_holFmtDates([ic.date]))} → ${escHtml(_holFmtDates([addDays(ic.date,3)]))}`:''}">
        <div style="font-weight:700;font-size:11px">🏖 ${_wkH&&ic.date===c.date?'▶ ':''}Holiday Call</div>
        <div style="font-size:9px;opacity:.85">${_hn}</div>
        <div style="font-size:9px;opacity:.7">IR ${escHtml(ic.irGroup||'')}${_wkH?' · Fri→Mon':''}</div>
      </div>`;
    });
    irSh.filter(s=>s.date===c.date).forEach(s=>{
      const shCls=s.shift==='Home'?'ehome':s.shift==='1st'?'eir':s.shift==='2nd'?'e2':'e3';
      const siteSh=escHtml((s.site||'').split(' ')[0]);
      const _irSlotBadge = s.slotLabel
        ? `<div style="font-size:9px;font-weight:700;color:var(--purple-t,#a78bfa);background:rgba(167,139,250,0.15);padding:0 4px;border-radius:3px;display:inline-block;margin-top:1px">🏷 ${escHtml(s.slotLabel||'')}</div>`
        : '';
      if(s.shift==='Home'){
        evs+=`<div class="ev ${shCls}" title="IR Home @ ${escHtml(s.site||'')}${s.slotLabel?' · '+escHtml(s.slotLabel):''}">
          <div style="font-weight:700;font-size:11px">🏠 Home</div>
          <div style="font-size:9px;opacity:.7">IR · ${siteSh}</div>
          ${_irSlotBadge}
        </div>`;
      } else {
        const irShLbl=s.shift==='1st'?'Day Shift':s.shift+' Shift';
        // Title attribute interpolation requires escaping — a site/sub
        // with " in it otherwise breaks out of the attribute. Same
        // reason for the inner div content.
        evs+=`<div class="ev ${shCls}" title="IR ${escHtml(irShLbl)} @ ${escHtml(s.site||'')}${s.sub?' ('+escHtml(s.sub)+')':''}${s.slotLabel?' · '+escHtml(s.slotLabel):''}">
          <div style="font-weight:700;font-size:11px">${escHtml(irShLbl)}</div>
          <div style="font-size:9px;opacity:.85">IR · ${escHtml(siteSh||'')}</div>
          <div style="font-size:9px;opacity:.7">${s.sub?escHtml(s.sub.slice(0,6)):''}</div>
          ${_irSlotBadge}
        </div>`;
      }
    });
    // (an IR assignment whose holiday call chip is on this day already is not marked a second time)
    hols.filter(h=>h.date===c.date&&!(_holCallDrawn&&_holIsIRPool(h.group))).forEach(h=>evs+=`<div class="ev ehol" title="${escHtml(h.name||'')}">🏖</div>`);
    if(vacSet.has(c.date)) evs+=`<div class="ev evac" title="Off">Off</div>`;
    const isSB=_sbSet.has(c.date);
    html+=`<div class="cal-day${c.date===today?' today':''}${c.isWknd?' wknd':''}${isSB?' sold-back':''}" style="min-height:58px"><div class="cal-num">${c.day}</div>${evs}</div>`;
  });
  html+=`</div></div></div>`;  // close mysched-grid-section

  // LIST view — scoped to focus week (Sun → Sat) so it stays short.
  // Step ‹ › advances by week when in list mode (mySchedStepFocus
  // handles that).
  html += `<div id="mysched-list-section" style="display:${_curView==='list'?'block':'none'}">`;
  const _listFocusDow = parseDateLocal(_focusISO).getDay();
  const _listSunISO = addDays(_focusISO, -_listFocusDow);
  const _listSatISO = addDays(_listSunISO, 6);
  const _listWkLabel = `${parseDateLocal(_listSunISO).toLocaleString('default',{month:'short',day:'numeric'})} – ${parseDateLocal(_listSatISO).toLocaleString('default',{month:'short',day:'numeric',year:'numeric'})}`;
  const _wkRange = ds => ds >= _listSunISO && ds <= _listSatISO;
  const allEvts=[
    ...(S.drShifts||[]).filter(s => s.physId===p.id && _wkRange(s.date) && s.shift!=='Home' && !s.autoHome).map(s=>({date:s.date,type:s.shift+' Shift',site:s.site,detail:[s.sub||'—',s.slotLabel?'🏷 '+s.slotLabel:''].filter(Boolean).join(' · '),col:'tb'})),
    ...(S.weekendCalls||[]).filter(w => w.physId===p.id && _wkCallDays(w).some(_wkRange)).map(w=>({date:_wkCallDays(w)[0],type:'Weekend Call'+_wkCallHours(w),site:w.site,detail:w.sub||'—',col:'tg'})),
    ...(S.irCalls||[]).filter(i => i.physId===p.id && _wkRange(i.date) && !_isHolidaySyncedCall(i)).map(i=>({date:i.date,type:'IR '+i.callType+(i.callType==='weekend'?' (Fri→Mon)':''),site:i.site,detail:i.irGroup||'—',col:'tt'})),
    // rs-v144: holiday IR call, labelled as such (a Fri→Mon record whose Friday or Monday falls in this week)
    ...(S.irCalls||[]).filter(i => i.physId===p.id && _isHolidaySyncedCall(i) && (_wkRange(i.date) || (i.callType==='weekend' && _wkRange(addDays(i.date,3))))).map(i=>({date:i.date,type:'Holiday call: IR '+i.callType+(i.callType==='weekend'?' (Fri→Mon)':''),site:i.site,detail:_holCallHolidayName(i)+' · '+(i.irGroup||'—'),col:'tp'})),
    ...(S.irShifts||[]).filter(s => s.physId===p.id && _wkRange(s.date)).map(s=>({date:s.date,type:'IR '+(s.shift==='1st'?'Day':s.shift)+' Shift',site:s.site,detail:[s.sub||s.irGroup||'—',s.slotLabel?'🏷 '+s.slotLabel:''].filter(Boolean).join(' · '),col:'tt'})),
    ...(S.holidays||[]).filter(h => h.physId===p.id && _wkRange(h.date)).map(h=>({date:h.date,type:'Holiday: '+h.name,site:'—',detail:h.group,col:'tp'})),
  ].sort((a,b)=>a.date>b.date?1:-1);
  if(allEvts.length){
    html+=`<div class="card"><div class="card-title">My Assignments — Week of ${escHtml(_listWkLabel)} <span style="font-weight:400;color:var(--rs-ink-3);font-size:11px">· ${allEvts.length} item${allEvts.length===1?'':'s'}</span></div><div class="scroll-x"><table><thead><tr><th>Date</th><th>Type</th><th>Site</th><th>Detail</th></tr></thead><tbody>`;
    // Escape every cell — type/site/detail are concatenated from
    // admin-editable strings (h.name, s.sub, s.slotLabel, etc.) and
    // can contain HTML metacharacters or worse.
    html+=allEvts.map(a=>`<tr><td>${escHtml(a.date)}</td><td><span class="tag ${a.col}">${escHtml(a.type)}</span></td><td>${escHtml(a.site)}</td><td>${escHtml(a.detail)}</td></tr>`).join('');
    html+='</tbody></table></div></div>';
  } else html+=`<div class="card"><div class="card-title">My Assignments — Week of ${escHtml(_listWkLabel)}</div><div class="note ni">No shifts assigned this week. Step ‹ › to browse other weeks.</div></div>`;
  html += `</div>`;  // close mysched-list-section
  // rs-v100: "next 4 weeks workload" mini-widget. _renderMyWorkload was
  // fully implemented (its comment even says "called from renderMySched")
  // but neither the container nor the call ever existed — found by the
  // zero-reference sweep. Container only renders for linked physicians;
  // the renderer no-ops without CU.physId.
  if(CU?.physId) html += `<div class="card" id="my-workload" style="margin-top:12px"></div>`;
  document.getElementById('my-content').innerHTML=html;
  if(CU?.physId && typeof _renderMyWorkload === 'function'){
    try{ _renderMyWorkload(); }catch(e){ if(typeof _logError === 'function') _logError('_renderMyWorkload', e?.message||String(e), e); }
  }
}

// ── My-Schedule per-view renders ─────────────────────────────────
// Helper: gather every event (DR/IR shifts, IR calls, weekend calls,
// holidays, vacations) that touches a given date for the current
// physician. Used by Day + Week views.
function _mySchedDayEvents(physId, dateISO){
  const out = { shifts:[], irShifts:[], irCalls:[], weekendCalls:[], holidays:[], vacation:false };
  (S.drShifts||[]).forEach(s => { if(s.physId===physId && s.date===dateISO) out.shifts.push(s); });
  (S.irShifts||[]).forEach(s => { if(s.physId===physId && s.date===dateISO) out.irShifts.push(s); });
  (S.irCalls||[]).forEach(c => {
    if(c.physId !== physId) return;
    if(c.callType==='daily' && c.date===dateISO) out.irCalls.push(c);
    else if(c.callType==='weekend'){
      // Weekend call spans Fri→Mon (4 days from c.date).
      if(dateISO === c.date || dateISO === addDays(c.date,1) || dateISO === addDays(c.date,2) || dateISO === addDays(c.date,3)){
        out.irCalls.push(c);
      }
    }
  });
  (S.weekendCalls||[]).forEach(w => {
    if(w.physId===physId && _wkCallDays(w).includes(dateISO)) out.weekendCalls.push(w);
  });
  (S.holidays||[]).forEach(h => { if(h.physId===physId && h.date===dateISO) out.holidays.push(h); });
  (S.vacations||[]).forEach(v => {
    if(v.physId===physId && v.start<=dateISO && v.end>=dateISO) out.vacation = true;
  });
  return out;
}

function _renderMySchedDayView(focusISO, phys, visible){
  const today = fmtDate(new Date());
  const d = parseDateLocal(focusISO);
  const dayLabel = d.toLocaleString('default', { weekday:'long', month:'long', day:'numeric', year:'numeric' });
  const e = _mySchedDayEvents(phys.id, focusISO);
  const isToday = focusISO === today;
  const isWknd = d.getDay() === 0 || d.getDay() === 6;
  const _shiftTimes = (S.cfg && S.cfg.shiftTimes) || {};
  function timeLabelFor(code){
    const t = _shiftTimes[code];
    if(!t) return '';
    if(!t.dep && !t.ret) return '';
    return ' · ' + (t.dep || '?') + '→' + (t.ret || '?');
  }
  const rows = [];
  e.shifts.forEach(s => {
    const t = timeLabelFor(s.shift);
    rows.push({icon: s.shift==='Home'?'🏠':'🩻', kind:'DR ' + (s.shift||''), site: s.site||'—', detail: [s.sub||'', s.slotLabel?'🏷 '+s.slotLabel:'', s.notes||''].filter(Boolean).join(' · '), color:'tb', time: t});
  });
  e.irShifts.forEach(s => {
    const t = timeLabelFor('IR ' + (s.shift||''));
    rows.push({icon: s.shift==='Home'?'🏠':'🩺', kind:'IR ' + (s.shift||''), site: s.site||'—', detail: [s.sub||'', s.slotLabel?'🏷 '+s.slotLabel:''].filter(Boolean).join(' · '), color:'tt', time: t});
  });
  e.irCalls.forEach(c => rows.push({icon:'📟', kind:`IR ${c.callType||'daily'} call`, site: c.site||'—', detail: (c.irGroup||'—')+(_isHolidaySyncedCall(c)?` · holiday call (${_holCallHolidayName(c)})`:''), color:'tt'}));
  e.weekendCalls.forEach(w => rows.push({icon:'📟', kind:'DR Weekend call'+_wkCallHours(w), site:'—', detail:'—', color:'tg'}));
  e.holidays.forEach(h => rows.push({icon:'🎉', kind:'Holiday', site:'—', detail: h.name||'—', color:'tp'}));
  if(e.vacation) rows.push({icon:'🏖', kind:'Vacation / Off', site:'—', detail:'—', color:'tr'});
  const card = `<div id="mysched-day-section" style="display:${visible?'block':'none'}">
    <div class="card mb12" >
      <div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span>${escHtml(dayLabel)}</span>
        ${isToday ? '<span class="tag tb" style="font-size:10px">TODAY</span>' : ''}
        ${isWknd ? '<span class="tag tg" style="font-size:10px">Weekend</span>' : ''}
      </div>
      ${rows.length === 0
        ? '<div class="note ni" style="font-size:12px">No assignments. Day off.</div>'
        : `<div style="display:flex;flex-direction:column;gap:8px">${rows.map(r => `
            <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--bg3);border-radius:var(--r);border-left:3px solid var(--blue-t)">
              <div style="font-size:18px">${r.icon}</div>
              <div style="flex:1">
                <div style="font-weight:600;font-size:13px"><span class="tag ${r.color}" style="font-size:10px;margin-right:6px">${escHtml(r.kind)}</span>${escHtml(r.site)}${r.time?'<span style="font-size:11px;color:var(--txt3);margin-left:6px">'+escHtml(r.time)+'</span>':''}</div>
                ${r.detail ? `<div style="font-size:11px;color:var(--txt2);margin-top:2px">${escHtml(r.detail)}</div>` : ''}
              </div>
            </div>`).join('')}</div>`
      }
    </div>
  </div>`;
  return card;
}

function _renderMySchedWeekView(focusISO, phys, visible){
  // Week is Sun → Sat anchored on the week containing focusISO.
  const d = parseDateLocal(focusISO);
  const dow = d.getDay();   // 0 = Sun
  const sunISO = addDays(focusISO, -dow);
  const today = fmtDate(new Date());
  let html = `<div id="mysched-week-section" style="display:${visible?'block':'none'}">
    <div class="card mb12" >
      <div class="card-title">Week of ${escHtml(parseDateLocal(sunISO).toLocaleString('default',{month:'short',day:'numeric'}))} – ${escHtml(parseDateLocal(addDays(sunISO,6)).toLocaleString('default',{month:'short',day:'numeric',year:'numeric'}))}</div>
      <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">
        ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((dn,i) => {
          const ds = addDays(sunISO, i);
          const dd = parseDateLocal(ds);
          const isToday = ds === today;
          const isWknd = i === 0 || i === 6;
          const ev = _mySchedDayEvents(phys.id, ds);
          const items = [];
          ev.shifts.forEach(s => items.push({txt: (s.shift==='Home'?'🏠 ':'') + (s.shift||'') + (s.site?' · '+s.site.split(' ')[0]:''), cls: s.shift==='1st'?'e1':s.shift==='2nd'?'e2':s.shift==='3rd'?'e3':'ehome'}));
          ev.irShifts.forEach(s => items.push({txt:'IR ' + (s.shift==='Home'?'🏠':s.shift||'') + (s.site?' · '+s.site.split(' ')[0]:''), cls:'eir'}));
          ev.irCalls.forEach(c => items.push({txt:'📟 ' + (c.callType==='weekend'?'Wknd':'Daily') + ' call', cls:'ewk'}));
          ev.weekendCalls.forEach(w => items.push({txt:'📟 DR Wknd'+_wkCallHours(w), cls:'ewk'}));
          ev.holidays.forEach(h => items.push({txt:'🎉 ' + (h.name||'').slice(0,10), cls:'ehol'}));
          if(ev.vacation) items.push({txt:'🏖 Off', cls:'evac'});
          return `<div class="cal-day${isToday?' today':''}${isWknd?' wknd':''}" style="min-height:96px;padding:6px;cursor:pointer" onclick="mySchedSetFocus('${ds}'); mySchedSetView('day')">
            <div style="font-size:10px;color:var(--rs-ink-3);text-transform:uppercase;letter-spacing:.04em">${dn}</div>
            <div style="font-size:18px;font-weight:700;line-height:1">${dd.getDate()}</div>
            <div style="margin-top:4px;display:flex;flex-direction:column;gap:2px">
              ${items.length ? items.slice(0,5).map(it => `<div class="ev ${it.cls}" style="font-size:9px;padding:2px 4px;font-weight:600">${escHtml(it.txt)}</div>`).join('') : '<div style="font-size:9px;color:var(--rs-ink-3);font-style:italic;margin-top:6px">Off</div>'}
              ${items.length > 5 ? `<div style="font-size:9px;color:var(--rs-ink-3)">+${items.length-5} more</div>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="note ni" style="font-size:10.5px;margin-top:8px">Click any day to drill in to Day view.</div>
    </div>
  </div>`;
  return html;
}

// Persist + apply the My-Schedule view toggle (Day | Week | Month | List).
// Doesn't re-fetch — just flips the four sections' display. Updates
// button styling in place so scroll position survives the switch.
function mySchedSetView(v){
  if(!['day','week','month','list'].includes(v)) v = 'month';
  try{ localStorage.setItem('rs.mysched.view', v); }catch(_){}
  const map = {
    day:   document.getElementById('mysched-day-section'),
    week:  document.getElementById('mysched-week-section'),
    month: document.getElementById('mysched-grid-section'),
    list:  document.getElementById('mysched-list-section'),
  };
  Object.keys(map).forEach(k => { if(map[k]) map[k].style.display = (k === v) ? 'block' : 'none'; });
  document.querySelectorAll('button[data-msview]').forEach(b => {
    const on = b.getAttribute('data-msview') === v;
    b.style.fontWeight = on ? '700' : '500';
    b.style.background = on ? 'var(--blue-bg)' : 'var(--bg3)';
    b.style.color      = on ? 'var(--blue-t)'  : 'var(--txt2)';
    b.style.border     = '1px solid ' + (on ? 'var(--blue-t)' : 'var(--bdr)');
  });
}

// Set the focus date (used by Day + Week views) and re-render.
function mySchedSetFocus(iso){
  if(!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
  try{ localStorage.setItem('rs.mysched.focusDate', iso); }catch(_){}
  // Also sync my-mo so month/list views align if user switches.
  const moEl = document.getElementById('my-mo');
  if(moEl) moEl.value = iso.slice(0, 7);
  if(typeof renderMySched === 'function') renderMySched();
}

// Step prev/next by the unit appropriate to the current view.
//   step === -1  →  prev unit
//   step ===  0  →  jump to today
//   step ===  1  →  next unit
function mySchedStepFocus(step){
  const view = (function(){ try{ return localStorage.getItem('rs.mysched.view') || 'month'; }catch(_){ return 'month'; } })();
  if(step === 0){ mySchedSetFocus(fmtDate(new Date())); return; }
  const cur = (function(){
    let v = ''; try{ v = localStorage.getItem('rs.mysched.focusDate') || ''; }catch(_){}
    return v || fmtDate(new Date());
  })();
  let next = cur;
  if(view === 'day'){
    next = addDays(cur, step);
  } else if(view === 'week' || view === 'list'){
    // List view is week-scoped (per user feedback — full-month list was
    // too long), so step by week too.
    next = addDays(cur, 7 * step);
  } else {
    // month: advance by a month
    const d = parseDateLocal(cur);
    d.setMonth(d.getMonth() + step);
    next = fmtDate(d);
  }
  mySchedSetFocus(next);
}
