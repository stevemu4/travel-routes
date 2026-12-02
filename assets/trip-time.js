/* Shared browser/test rules for daylight and day timelines. No network, no DOM. */
(function (scope) {
  'use strict';
  const RAD = Math.PI / 180;
  const DAY_MS = 86400000;

  // NOAA/"sunrise equation" approximation, accurate to about a minute at 64°N in October.
  // Returns UTC epoch milliseconds, or {polar:'day'|'night'} when the sun does not cross the horizon.
  function sunTimes(lat, lng, date) {
    const midnight = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(midnight) || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const n = midnight / DAY_MS - 10957 + 0.0008;
    const j = n - lng / 360;
    const m = (357.5291 + 0.98560028 * j) % 360;
    const c = 1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD);
    const lambda = (m + c + 180 + 102.9372) % 360;
    const transit = 2451545 + j + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
    const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosHour = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
    if (cosHour > 1) return { polar: 'night' };
    if (cosHour < -1) return { polar: 'day' };
    const hour = Math.acos(cosHour) / RAD / 360;
    const toMs = julian => Math.round((julian - 2440587.5) * DAY_MS);
    return { sunrise: toMs(transit - hour), sunset: toMs(transit + hour) };
  }

  // Minutes after local midnight for an instant, in an IANA timezone.
  function localMinutes(ms, timeZone) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
    const get = type => Number(parts.find(part => part.type === type).value);
    return get('hour') * 60 + get('minute');
  }
  const parseClock = text => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const formatClock = minutes => { const v = ((Math.round(minutes) % 1440) + 1440) % 1440; return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0'); };
  const formatDuration = minutes => { const v = Math.abs(Math.round(minutes)); return (v >= 60 ? Math.floor(v / 60) + ' 小时' : '') + (v % 60 || v < 60 ? (v >= 60 ? ' ' : '') + (v % 60) + ' 分' : ''); };

  // A skipped stop keeps both of its road legs: saving only the visit is the conservative estimate,
  // because the data records leg times, not a road network.
  function buildTimeline(day, options) {
    const start = parseClock(options && options.start) ?? parseClock(day.start) ?? 510;
    const skipped = new Set(options && options.skipped || []);
    const sunset = options && Number.isFinite(options.sunset) ? options.sunset : null;
    const sunrise = options && Number.isFinite(options.sunrise) ? options.sunrise : null;
    let clock = start, driveTotal = 0, stayTotal = 0, darkDrive = 0, carried = 0;
    const timed = day.s.some(stop => Number.isInteger(stop.drive) || Number.isInteger(stop.stay));
    const rows = day.s.map((stop, index) => {
      const drive = Number.isInteger(stop.drive) ? stop.drive : 0;
      const stay = Number.isInteger(stop.stay) ? stop.stay : 0;
      const last = index === day.s.length - 1;
      if (skipped.has(index) && !last) { carried += drive; return { index, skipped: true, drive, stay, optional: stop.pri === 'opt' }; }
      const leg = drive + carried; carried = 0;
      const departPrevious = clock;
      clock += leg; driveTotal += leg;
      if (sunset !== null) darkDrive += Math.max(0, Math.min(clock, departPrevious + leg) - Math.max(departPrevious, sunset));
      const arrive = clock, close = parseClock(stop.close);
      clock += stay; stayTotal += stay;
      return { index, skipped: false, drive: leg, stay, arrive, leave: clock, optional: stop.pri === 'opt', bed: Boolean(stop.bed),
        afterSunset: sunset !== null && arrive > sunset && !stop.bed, beforeSunrise: sunrise !== null && arrive < sunrise,
        afterClose: close !== null && arrive > close, close };
    });
    const active = rows.filter(row => !row.skipped), end = active.length ? active[active.length - 1].arrive : start;
    const margin = sunset === null ? null : sunset - end;
    // Suggest the longest optional visits first until the day ends before sunset.
    const suggestions = [];
    if (margin !== null && margin < 0) {
      let need = -margin;
      for (const row of active.filter(row => row.optional && row.stay > 0).sort((a, b) => b.stay - a.stay)) {
        if (need <= 0) break;
        suggestions.push(row.index); need -= row.stay;
      }
    }
    return { timed, start, end, rows, driveTotal, stayTotal, darkDrive: Math.round(darkDrive), margin, suggestions,
      resolved: margin === null || margin >= 0 || suggestions.reduce((n, i) => n + rows[i].stay, 0) >= -margin };
  }

  function haversineKm(a, b) {
    const dLat = (b[0] - a[0]) * RAD, dLng = (b[1] - a[1]) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // One shared verdict keeps the wording identical on the trip page and in tests.
  function auroraVerdict(night) {
    if (!night || !Number.isFinite(night.cloud)) return { level: 'unknown', text: '暂无预报' };
    const kp = Number.isFinite(night.kp) ? night.kp : null;
    if (night.cloud <= 35 && kp !== null && kp >= 2) return { level: 'go', text: '值得等' };
    if ((night.cloud <= 35 && (kp === null || kp < 2)) || (night.cloud <= 70 && kp !== null && kp >= 3)) return { level: 'maybe', text: '碰运气' };
    return { level: 'sleep', text: '可以早睡' };
  }

  const api = { sunTimes, localMinutes, parseClock, formatClock, formatDuration, buildTimeline, haversineKm, auroraVerdict };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else scope.TravelTime = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
