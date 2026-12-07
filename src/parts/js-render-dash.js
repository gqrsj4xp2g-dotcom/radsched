/* ─── DASHBOARD ─── */
function renderDash(){
  if(!CU)return;
  if(!_dashYm){const now=new Date();_dashYm=fmtDate(new Date(now.getFullYear(),now.getMonth(),1)).slice(0,7);}
  const ym=_dashYm;
  const[y,m]=ym.split('-').map(Number);
  const monthName=new Date(y,m-1,1).toLocaleString('default',{month:'long',year:'numeric'});
  const ml=document.getElementById('dash-month-label');if(ml)ml.textContent=monthName;
  // Null guard — renderDash can fire from page transitions before
  // the dashboard DOM is mounted (rare but documented in the field).
  const gr=document.getElementById('dash-greet');
  const isAdm=(typeof _isAdminOrSU==='function')?_isAdminOrSU():(CU.role==='admin'||CU.role==='superuser');
  const viewLabel=CU.role==='superuser'?'Superuser view.':(isAdm?'Admin view.':'');
  if(gr) gr.textContent=[`Welcome back, ${CU.first}.`, viewLabel].filter(Boolean).join(' ');
  const roleHome = document.getElementById('dash-role-home');
  if(roleHome){
    const today = fmtDate(new Date());
    const openCount = (S.openShifts||[]).filter(o=>!o.claimedBy).length;
    const pendingSwaps = (S.swapRequests||[]).filter(s => !s.status || s.status === 'pending').length;
    const runtimeErrors = (typeof _errorLog !== 'undefined' && Array.isArray(_errorLog)) ? _errorLog.length : 0;
    const mkCard = (label, value, detail, action) => `<div class="rs-role-card"${action ? ` style="cursor:pointer" onclick="${action}"` : ''}>
      <div class="rs-role-label">${escHtml(label)}</div>
      <div class="rs-role-value">${escHtml(String(value))}</div>
      <div class="rs-role-detail">${escHtml(detail||'')}</div>
    </div>`;
    if(isAdm){
      roleHome.style.display = '';
      roleHome.innerHTML = `<div class="rs-role-panel">
        <div class="rs-role-head">
          <div>
            <div class="rs-role-title">Operations snapshot</div>
            <div class="rs-role-sub">The few things most likely to need attention today.</div>
          </div>
          <button class="bsm" onclick="nav('tools',document.querySelector('.snav-item[data-pg=&quot;tools&quot;]'),'ops')">System health</button>
        </div>
        <div class="rs-role-grid">
          ${mkCard('Open shifts', openCount, 'Unclaimed coverage slots', `nav('open-shifts',document.querySelector('.snav-item[data-pg=&quot;open-shifts&quot;]'))`)}
          ${mkCard('Pending swaps', pendingSwaps, 'Requests awaiting review', `nav('swaps',document.querySelector('.snav-item[data-pg=&quot;swaps&quot;]'))`)}
          ${mkCard('Runtime errors', runtimeErrors, runtimeErrors ? 'Review the error log' : 'No captured browser errors', `nav('tools',document.querySelector('.snav-item[data-pg=&quot;tools&quot;]'),'ops')`)}
          ${mkCard('Last saved', S?._lastSaved ? S._lastSaved.toLocaleTimeString() : 'not yet', _hasUnsavedChanges ? 'Unsaved edits are queued' : 'Save queue is clear', '')}
        </div>
      </div>`;
    } else {
      const myId = CU?.physId;
      const items = [];
      if(myId != null){
        (S.drShifts||[]).forEach(s => { if(s.physId === myId && s.date >= today) items.push({date:s.date, label:`${s.shift||''} DR`, detail:s.site||s.sub||''}); });
        (S.irShifts||[]).forEach(s => { if(s.physId === myId && s.date >= today) items.push({date:s.date, label:`${s.shift||''} IR`, detail:s.site||''}); });
        (S.irCalls||[]).forEach(c => { if(c.physId === myId && c.date >= today) items.push({date:c.date, label:'IR call', detail:c.callType||c.irGroup||''}); });
        (S.weekendCalls||[]).forEach(w => { const d = w.physId === myId && _wkCallDays(w).find(d => d >= today); if(d) items.push({date:d, label:'Weekend call', detail:w.site||''}); });
      }
      items.sort((a,b)=>String(a.date).localeCompare(String(b.date)));
      const next = items[0];
      roleHome.style.display = '';
      roleHome.innerHTML = `<div class="rs-role-panel">
        <div class="rs-role-head">
          <div>
            <div class="rs-role-title">Your schedule at a glance</div>
            <div class="rs-role-sub">${next ? `Next assignment is ${escHtml(next.date)}.` : 'No upcoming assignments found.'}</div>
          </div>
          <button class="bsm" onclick="nav('my-schedule',document.querySelector('.snav-item[data-pg=&quot;my-schedule&quot;]'))">My schedule</button>
        </div>
        <div class="rs-role-grid">
          ${mkCard('Next assignment', next ? next.date : 'clear', next ? `${next.label}${next.detail ? ' · ' + next.detail : ''}` : 'Enjoy the quiet calendar', `nav('my-schedule',document.querySelector('.snav-item[data-pg=&quot;my-schedule&quot;]'))`)}
          ${mkCard('Open shifts', openCount, openCount ? 'Available to claim' : 'No open shifts right now', `nav('open-shifts',document.querySelector('.snav-item[data-pg=&quot;open-shifts&quot;]'))`)}
          ${mkCard('Swaps', pendingSwaps, pendingSwaps ? 'Practice requests in progress' : 'No pending swaps', `nav('swaps',document.querySelector('.snav-item[data-pg=&quot;swaps&quot;]'))`)}
        </div>
      </div>`;
    }
  }
  // The "More analytics" details wrapper is what gets toggled now —
  // dash-admin-section lives INSIDE it. Setting block on the inner
  // section would override <details> open/closed behavior.
  // For non-admin users, ALSO clear the inner innerHTML so the
  // physician's DOM doesn't carry weight for sections they can't
  // see — better screen-reader semantics + smaller DOM on low-end
  // devices (UX audit finding #12).
  ['dash-more-details'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.display=isAdm?'':'none';});
  if(!isAdm){
    ['dash-admin-section','dash-fairness','dash-equity-heatmap','dash-dr-recent','dash-ir-recent','dash-activity'].forEach(id => {
      const el = document.getElementById(id); if(el && el.innerHTML) el.innerHTML = '';
    });
  }
  // Practice-wide announcements (banners). Each user can dismiss them
  // independently — dismissals stored in localStorage so they persist
  // across reloads but don't bloat the shared S state.
  try{ _renderAnnouncements(); }catch(e){ if(typeof _logError === 'function') _logError('_renderAnnouncements', e.message, e); }
  // Today's-coverage widget (rendered before per-month metrics).
  try{ _renderTodayCoverage(isAdm); }catch(e){ if(typeof _logError === 'function') _logError('_renderTodayCoverage', e.message, e); }
  // Proactive coverage-gap banner: scans next 30 days for unfilled
  // critical slots (1st-shift weekday DR coverage, weekend call,
  // holiday coverage). Hidden when zero gaps.
  try{ _renderCoverageGapBanner(isAdm); }catch(e){ if(typeof _logError === 'function') _logError('_renderCoverageGapBanner', e.message, e); }
  // Workload Fairness Scoreboard (transparency: each physician's call /
  // shift / weekend load vs FTE-adjusted expected). Rendered below the
  // dashboard's main grid so it doesn't crowd the top.
  try{ _renderFairnessScoreboard(isAdm); }catch(e){ if(typeof _logError === 'function') _logError('_renderFairnessScoreboard', e.message, e); }
  // On-Call Confirmation widget — admins see who is on tonight + whether
  // they've acknowledged the reminder push. Physicians see their own card
  // only (with a self-acknowledge button). Hidden when no one is on call.
  try{ _renderOnCallConfirmation(isAdm); }catch(e){ if(typeof _logError === 'function') _logError('_renderOnCallConfirmation', e.message, e); }
  // Equity Heatmap — forward-looking 90-day view of FTE-adjusted balance.
  // Surfaces imbalances forming BEFORE they're disputes. Admin-only.
  try{ if(isAdm) _renderEquityHeatmap(); }catch(e){ if(typeof _logError === 'function') _logError('_renderEquityHeatmap', e.message, e); }

  // First-run wizard — refined design. Persistent until every required
  // setup step is complete; disappears the moment the last check turns
  // green. Now also tracks sub-specialties and basic shift caps so a
  // brand-new practice doesn't try to auto-assign with caps of 0.
  const setupBanner = document.getElementById('dash-setup-banner');
  if(setupBanner){
    const realSites = (S.sites||[]).filter(s => s.name !== 'At Home / Remote');
    const hasPhys = (S.physicians||[]).length > 0;
    const hasSubs = (S.drSubs||[]).length > 0 || (S.irSubs||[]).length > 0;
    const cfg = S.cfg || {};
    const hasCaps = (cfg.wdMax > 0 || cfg.irDailyMax > 0);
    // ── Additional onboarding signals (audit gap fix) ───────────────
    // Without these, the wizard reported "complete" while the
    // auto-assigner silently produced 'No shifts could be generated'.
    // Each signal is a cheap O(1) count on existing state.
    const hasDRSlots = Object.keys(S.siteSlots||{}).some(k => +S.siteSlots[k] > 0);
    const hasIRSlots = Object.keys(S.irShiftSlots||{}).some(k => +S.irShiftSlots[k] > 0);
    const hasHolidayDefs = ((S.holidayDefs||[]).length > 0);
    const hasAnchors = (S.physicians||[]).some(p => p.anchorSite);
    const allDone = realSites.length && hasPhys && hasSubs && hasCaps && hasDRSlots && hasIRSlots;
    if(isAdm && !allDone){
      const steps = [
        {done: realSites.length>0,        label:'Add your hospital sites',         target:'site-slots'},
        {done: (S.irGroups||[]).length>0, label:'Configure IR groups',             target:'ir-slots'},
        {done: hasSubs,                   label:'Define your sub-specialties',     target:'settings'},
        {done: hasPhys,                   label:'Add your physicians',             target:'physicians'},
        {done: hasDRSlots,                label:'Configure DR shift slots per site', target:'site-slots'},
        {done: hasIRSlots,                label:'Configure IR shift slots per group', target:'ir-shift-slots'},
        {done: hasCaps,                   label:'Set monthly shift caps',          target:'settings'},
      ];
      // "Encouraged" follow-up steps — surfaced after the required
      // checklist so admins know they aren't done-done yet. These don't
      // block `allDone` because the practice IS usable without them.
      const optionalSteps = [
        {done: hasHolidayDefs, label:'Define holidays for the current year', target:'holidays'},
        {done: hasAnchors,     label:'Set anchor sites on physicians (for compliance)', target:'physicians'},
      ];
      const completedCount = steps.filter(s => s.done).length;
      const optDone = optionalSteps.filter(s => s.done).length;
      const progressPct = Math.round((completedCount / steps.length) * 100);
      setupBanner.style.display = '';
      setupBanner.innerHTML = `
        <div class="rs-quickstart">
          <div class="rs-quickstart-head">
            <div>
              <div class="rs-quickstart-title">Set up your practice</div>
              <div class="rs-quickstart-sub">${completedCount} of ${steps.length} required complete · <span class="rs-quickstart-optional-count">${optDone}/${optionalSteps.length} optional</span></div>
            </div>
            <div class="rs-quickstart-count">${progressPct}%</div>
          </div>
          <div class="rs-quickstart-progress" aria-label="${completedCount} of ${steps.length} required complete"><span style="width:${progressPct}%"></span></div>
          ${steps.map((s,i) => `
            <div class="rs-quickstart-step ${s.done?'done':''}" onclick="${s.done?'':`nav('${s.target}',document.querySelector('.snav-item[data-pg=&quot;${s.target}&quot;]'))`}">
              <div class="rs-quickstart-check">${s.done ? '✓' : ''}</div>
              <div class="rs-quickstart-name">${escHtml(s.label)}</div>
              <div class="rs-quickstart-arrow">${s.done ? '' : '→'}</div>
            </div>`).join('')}
          <div class="rs-quickstart-section-label">Recommended next</div>
          ${optionalSteps.map((s,i) => `
            <div class="rs-quickstart-step optional ${s.done?'done':''}" onclick="${s.done?'':`nav('${s.target}',document.querySelector('.snav-item[data-pg=&quot;${s.target}&quot;]'))`}">
              <div class="rs-quickstart-check">${s.done ? '✓' : ''}</div>
              <div class="rs-quickstart-name">${escHtml(s.label)}</div>
              <div class="rs-quickstart-arrow">${s.done ? '' : '→'}</div>
            </div>`).join('')}
        </div>`;
    } else {
      setupBanner.style.display = 'none';
      setupBanner.innerHTML = '';
    }
  }
  const drPs=S.physicians.filter(p=>p.role!=='IR');
  const irPs=S.physicians.filter(p=>p.irFte>0);
  const open=S.openShifts.filter(o=>!o.claimedBy).length;
  const anchPhys=S.physicians.filter(p=>p.anchorSite);
  const anchOk=anchPhys.filter(p=>{const c=ancComp(p.id,ym);return c&&c.ok;}).length;
  const _adminPages=new Set(['physicians','phys-sched','anchor-report','fte','shift-tally','auto-assign','ir-auto','ir-rebalance','ir-shift-auto','user-mgmt','settings','practices','site-slots','ir-slots','ir-shift-slots','dr-builder','dr-weekends','wk-aa','ir-shifts','ir-builder','ai-agent','import','vac-pick','vacations','unfilled']);
  // Null guard — see dash-greet comment above.
  const dm=document.getElementById('dash-metrics');
  if(dm) dm.innerHTML=[
    {l:'DR Physicians',v:drPs.length,s:'incl. mixed',pg:'physicians'},
    {l:'IR Physicians',v:irPs.length,s:'incl. mixed',pg:'ir-cal'},
    {l:'Open Shifts',v:open,s:'unclaimed',pg:'open-shifts'},
    {l:'Anchor Compliant',v:`${anchOk}/${anchPhys.length}`,s:monthName,pg:'anchor-report'},
  ].filter(m=>isAdm||!_adminPages.has(m.pg))
   .map(m=>`<div class="met" style="cursor:pointer" onclick="nav('${m.pg}',document.querySelector('[onclick*=${JSON.stringify(m.pg).slice(1,-1)}]'))" title="Go to ${m.pg}">
    <div class="met-lbl">${m.l}</div><div class="met-val">${m.v}</div><div class="met-sub">${m.s}</div></div>`).join('');
  const ancHtml=anchPhys.map(p=>{const c=ancComp(p.id,ym);const pct=c?c.pct:0;
    // escHtml on p.last / anchorSite — admin-editable strings; without
    // it, a name like `<img onerror=…>` would execute on every dash render.
    return`<div class="mb8"><div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:2px">
      <span class="txt2">${escHtml(p.last)} <span style="color:var(--txt3);font-size:10px">(${escHtml((p.anchorSite||'').split(' ')[0])})</span></span>
      <span style="font-weight:700;color:${pct>=S.cfg.anchorPct?'var(--green)':pct>=40?'var(--amber)':'var(--red)'}">${pct}%</span>
    </div>${ancBar(pct)}</div>`;}).join('');
  document.getElementById('dash-anc').innerHTML=ancHtml||'<p style="color:var(--txt3);font-size:12px">No anchor sites configured.</p>';
  // Each holiday block (name+year+group) = 1 assignment regardless of how many
  // dates it spans. A multi-day holiday like Thanksgiving shouldn't count 4x.
  const hc={};
  const _hcSeen=new Set();
  S.holidays.forEach(h=>{
    // rs-v144: the Year a holiday COUNTS under (_holRowYear), as the Counter files it — a New Year's
    // still filed under its January year counted here as one more holiday.
    const key=`${h.physId}|${_holCountName(h.name)}|${_holRowYear(h)}|${h.group}`;
    if(_hcSeen.has(key)) return;
    _hcSeen.add(key);
    if(!hc[h.physId])hc[h.physId]=0;
    hc[h.physId]++;
  });
  document.getElementById('dash-hols').innerHTML=Object.entries(hc).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([id,n])=>
    `<div class="row"><span style="flex:1;font-size:12px">${pnameHtml(+id)}</span><span class="tag tp">${n} holidays</span></div>`
  ).join('')||'<p style="color:var(--txt3);font-size:12px">None recorded.</p>';
  document.getElementById('dash-open').innerHTML=S.openShifts.filter(o=>!o.claimedBy).slice(0,4).map(o=>
    // shiftType/sub are admin-editable; escape before innerHTML.
    `<div class="row" style="cursor:pointer" onclick="nav('open-shifts',document.querySelector('[onclick*=open-shifts]'))">
      <span style="font-size:12px;flex:1">${escHtml(o.date)}</span><span class="tag ta">${escHtml(o.shiftType)}</span>
      <span class="muted-xs">${escHtml(o.sub||'')}</span></div>`
  ).join('')||'<p style="color:var(--green-t);font-size:12px">All covered!</p>';
  // Dashboard vacation widget: was full-array sort on every render
  // (dashboard renders 6+ times/minute on a busy admin tab). Filter
  // first to upcoming-only, THEN sort the smaller subset. A 500-row
  // S.vacations cuts to typically ~20 upcoming, sort cost drops 95%.
  const _vacUpcoming = (S.vacations || []).filter(v => v.start >= ym + '-01');
  _vacUpcoming.sort((a, b) => a.start > b.start ? 1 : -1);
  document.getElementById('dash-vac').innerHTML = _vacUpcoming.slice(0,4).map(v=>
    `<div class="row"><span style="flex:1;font-size:12px">${pnameHtml(v.physId)}</span><span class="tag tr">${escHtml(v.type)}</span><span class="muted-xs">${escHtml(v.start)}</span></div>`
  ).join('')||'<p style="color:var(--txt3);font-size:12px">None upcoming.</p>';
  if(isAdm){
    const drA=document.getElementById('dash-anc-mo');if(drA)drA.textContent=monthName;
    const drR=document.getElementById('dash-dr-recent');
    if(drR)drR.innerHTML=S.drShifts.filter(s=>s.date.startsWith(ym)).slice(0,5).map(s=>{
      const cls=s.shift==='1st'?'tb':s.shift==='2nd'?'tg':s.shift==='3rd'?'ta':'tpk';
      return`<div class="row"><span style="font-size:12px;flex:1">${pnameHtml(s.physId)}</span><span class="tag ${cls}">${escHtml(s.shift)}</span><span class="muted-xs">${escHtml(s.date.slice(5))}</span></div>`;
    }).join('')||'<p style="color:var(--txt3);font-size:12px">No shifts.</p>';
    const irR=document.getElementById('dash-ir-recent');
    if(irR)irR.innerHTML=S.irCalls.filter(c=>c.date.startsWith(ym)).slice(0,5).map(c=>{
      const cls=irGroupColorClass(c.irGroup);
      return`<div class="row"><span style="font-size:12px;flex:1">${pnameHtml(c.physId)}</span><span class="tag ${cls}">${escHtml(c.irGroup||'')}</span><span class="muted-xs">${escHtml(c.date.slice(5))} ${escHtml(c.callType||'')}</span></div>`;
    }).join('')||'<p style="color:var(--txt3);font-size:12px">No IR calls.</p>';
    // rs-v100: 24h activity feed — renderer existed but was never
    // called and its container never added. Admin-only (audit data).
    try{ if(typeof _renderRecentActivity === 'function') _renderRecentActivity(); }catch(e){ if(typeof _logError === 'function') _logError('_renderRecentActivity', e?.message||String(e), e); }
  }
}
