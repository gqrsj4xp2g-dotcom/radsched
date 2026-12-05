// The widget reads its physician's schedule, credit history and productivity settings.
// Every object returned to the device is constructed from explicitly named fields.
type Row = Record<string, any>;

function fields(row: Row | undefined, names: string[]): Row {
  const output: Row = Object.create(null);
  for (const name of names) {
    const value = row?.[name];
    if (typeof value === 'string' || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))) output[name] = value;
  }
  return output;
}

export function projectWidgetCredit(credit: Row) {
  return fields(credit, ['id', 'physId', 'ts', 'hours', 'reason']);
}

export function projectWidgetData(practice: Row, physicianId: number | string) {
  const numericId = Number(physicianId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) throw new Error('invalid paired physician');
  function mine(name: string, keys: string[], idKey = 'physId'): Row[] {
    const rows = Array.isArray(practice[name]) ? practice[name] : [];
    return rows.filter((row: Row) => row && Number(row[idKey]) === numericId)
      .map((row: Row) => ({ ...fields(row, keys), [idKey]: physicianId }));
  }

  const drShifts = mine('drShifts', ['date', 'shift', 'site', 'sub', 'wRVUGoal']);
  const irShifts = mine('irShifts', ['date', 'shift', 'site', 'wRVUGoal']);
  const schedule = [...drShifts, ...irShifts];
  const labels = [...new Set(schedule.map(s => s.shift).filter(s => typeof s === 'string'))];
  const goals = [...new Set(['1st', 'IR daily', 'IR weekend', 'Weekend Call', 'Holiday',
    ...labels, ...irShifts.map(s => 'IR ' + (s.shift || ''))])];
  const config = practice.cfg || {};
  const shiftTimes: Row = Object.create(null);
  const timeLabels = new Set([...labels, ...irShifts.map(s => 'IR ' + (s.shift || ''))]);
  for (const label of timeLabels) {
    const window = practice.shiftTimes?.[label] || config.shiftTimes?.[label];
    if (window) shiftTimes[label] = fields(window, ['start', 'end', 'dep', 'ret']);
  }

  // Older schedules used driveTimes[physicianId][site]; expose both formats
  // through the current physician|site format understood by existing widgets.
  const driveTimes: Row = Object.create(null);
  const ownDrives = practice.driveTimes || {};
  const siteLabels = new Map<string, Set<string>>();
  for (const [shifts, prefix] of [[drShifts, ''], [irShifts, 'IR ']] as const) {
    for (const shift of shifts) {
      if (typeof shift.site !== 'string') continue;
      const assigned = siteLabels.get(shift.site) ?? new Set<string>();
      if (typeof shift.shift === 'string') assigned.add(prefix + shift.shift);
      siteLabels.set(shift.site, assigned);
    }
  }
  for (const [site, assigned] of siteLabels) {
    const key = physicianId + '|' + site;
    const record = ownDrives[key] ?? (Object.hasOwn(ownDrives[physicianId] || {}, site) ? ownDrives[physicianId][site] : null);
    if (typeof record === 'number' && Number.isFinite(record)) {
      // Historical numeric entries represented the total travel minutes.
      driveTimes[key] = { mins: record / 2 };
    } else if (record && typeof record === 'object') {
      const byShift: Row = Object.create(null);
      for (const label of assigned) {
        if (typeof label === 'string' && Object.hasOwn(record.byShift || {}, label)) {
          byShift[label] = fields(record.byShift[label], ['outMins', 'retMins']);
        }
      }
      driveTimes[key] = { ...fields(record, ['mins']), byShift };
    }
  }

  return {
    physicians: mine('physicians', ['first', 'last', 'color', 'wRVUMultiplier', 'debulkingEligible'], 'id'),
    vacations: mine('vacations', ['start', 'end']),
    drShifts, irShifts,
    irCalls: mine('irCalls', ['date', 'callType', 'wRVUGoal']),
    weekendCalls: mine('weekendCalls', ['satDate', 'sunDate', 'wRVUGoal']),
    holidays: mine('holidays', ['date', 'name', 'wRVUGoal']),
    physicianCredits: mine('physicianCredits', ['id', 'ts', 'hours', 'reason']),
    driveTimes,
    cfg: {
      ...fields(config, ['driveTimeWRVUPerHour', 'creditHoursToWRVU']),
      wRVUDefaults: fields(config.wRVUDefaults, goals),
      creditTargets: fields(config.creditTargets, ['weekly', 'monthly']),
      shiftTimes,
    },
  };
}
