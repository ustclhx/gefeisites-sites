/* Ramadan timetable core: prayer-time table, formatting and .ics export.
 * Shared by the in-browser tool (build/build.ts bundles it into tools/ramadan-times/script.js)
 * and by the build and tests (they evaluate this file the same way). Needs the adhan library as `adhan`. */
var RamadanCore = (function (adhan) {
  'use strict';

  // Expected 1 Ramadan 1448 AH (Umm al-Qura calendar): Monday 8 February 2027. 30 rows; the month may end after 29.
  var START = { y: 2027, m: 1, d: 8 };
  var DAYS = 30;
  var HIJRI_YEAR = 1448;

  var METHODS = {
    isna: { label: 'ISNA (North America)', short: 'ISNA', angles: 'Fajr 15°, Isha 15°' },
    mwl: { label: 'Muslim World League', short: 'MWL', angles: 'Fajr 18°, Isha 17°' },
    ummalqura: { label: 'Umm al-Qura (Makkah)', short: 'Umm al-Qura', angles: 'Fajr 18.5°, Isha 120 min after Maghrib in Ramadan' },
    egyptian: { label: 'Egyptian General Authority', short: 'Egyptian', angles: 'Fajr 19.5°, Isha 17.5°' },
    karachi: { label: 'Karachi (Univ. of Islamic Sciences)', short: 'Karachi', angles: 'Fajr 18°, Isha 18°' },
  };
  var METHOD_ORDER = ['isna', 'mwl', 'ummalqura', 'egyptian', 'karachi'];
  var MADHABS = { shafi: "Shafi'i, Maliki, Hanbali", hanafi: 'Hanafi' };

  /** Default method by country code: what most mosques there publish. */
  function defaultMethod(cc) {
    if (cc === 'US' || cc === 'CA') return 'isna';
    if (['SA', 'AE', 'QA', 'KW', 'BH', 'OM', 'YE'].indexOf(cc) >= 0) return 'ummalqura';
    if (['EG', 'SD', 'LY', 'SY', 'LB', 'JO', 'PS', 'IQ', 'MY', 'SG', 'BN', 'ID'].indexOf(cc) >= 0) return 'egyptian';
    if (['PK', 'IN', 'BD', 'AF', 'LK', 'NP'].indexOf(cc) >= 0) return 'karachi';
    return 'mwl';
  }
  function defaultMadhab(cc) {
    return ['PK', 'IN', 'BD', 'AF', 'TR', 'UZ', 'KZ', 'KG', 'TJ', 'TM'].indexOf(cc) >= 0 ? 'hanafi' : 'shafi';
  }

  function params(method, madhab, coords) {
    var C = adhan.CalculationMethod;
    var p =
      method === 'isna' ? C.NorthAmerica() :
      method === 'ummalqura' ? C.UmmAlQura() :
      method === 'egyptian' ? C.Egyptian() :
      method === 'karachi' ? C.Karachi() :
      C.MuslimWorldLeague();
    // Umm al-Qura sets Isha 120 minutes after Maghrib during Ramadan (90 the rest of the year)
    if (method === 'ummalqura') p.ishaInterval = 120;
    p.madhab = madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
    p.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
    return p;
  }

  /** Calendar date (UTC parts) of Ramadan day i (0-based). */
  function dayDate(i) {
    var t = new Date(Date.UTC(START.y, START.m, START.d + i));
    return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
  }

  /** 30 rows of prayer times (absolute instants) for a city { lat, lon }. */
  function timetable(city, method, madhab) {
    var coords = new adhan.Coordinates(city.lat, city.lon);
    var p = params(method, madhab, coords);
    var rows = [];
    for (var i = 0; i < DAYS; i++) {
      var dt = dayDate(i);
      // adhan reads the local Y/M/D of this Date, so build it from local parts
      var pt = new adhan.PrayerTimes(coords, new Date(dt.y, dt.m, dt.d), p);
      rows.push({ day: i + 1, date: dt, fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr, asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha });
    }
    return rows;
  }

  var fmtCache = {};
  function fmt(key, opts) {
    if (!fmtCache[key]) fmtCache[key] = new Intl.DateTimeFormat('en-US', opts);
    return fmtCache[key];
  }
  /** Clock time in the city's own time zone (not the visitor's). */
  function formatTime(date, tz, h12) {
    if (!date || isNaN(date.getTime())) return '—';
    // some ICU versions put a narrow no-break space before AM/PM; keep one plain space everywhere
    return fmt('t|' + tz + '|' + (h12 ? 1 : 0), { timeZone: tz, hour: h12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: !!h12 }).format(date).replace(/[\u202f\u00a0]/g, ' ');
  }
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function weekday(dt) {
    return new Date(Date.UTC(dt.y, dt.m, dt.d)).getUTCDay();
  }
  function formatDate(dt) {
    return WD[weekday(dt)] + ', ' + MO[dt.m] + ' ' + dt.d;
  }
  function formatLongDate(dt) {
    return WEEKDAYS[weekday(dt)] + ', ' + MONTHS[dt.m] + ' ' + dt.d + ', ' + dt.y;
  }
  function duration(a, b) {
    if (!a || !b) return '—';
    var mins = Math.round((b.getTime() - a.getTime()) / 60000);
    return Math.floor(mins / 60) + 'h ' + (mins % 60 < 10 ? '0' : '') + (mins % 60) + 'm';
  }

  /** UTC offset (ms) of a time zone at an instant. */
  function tzOffset(at, tz) {
    var parts = fmt('o|' + tz, { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at));
    var v = {};
    for (var i = 0; i < parts.length; i++) v[parts[i].type] = Number(parts[i].value);
    return Date.UTC(v.year, v.month - 1, v.day, v.hour === 24 ? 0 : v.hour, v.minute, v.second) - at;
  }
  /** The instant of local midnight on a calendar date in a time zone. */
  function zonedMidnight(dt, tz) {
    var guess = Date.UTC(dt.y, dt.m, dt.d);
    var t = guess - tzOffset(guess, tz);
    return t - (tzOffset(t, tz) - tzOffset(guess, tz));
  }

  function slugify(s) {
    return String(s)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  // ---- labels people can read ----
  var REGION_ABBR = {
    US: { Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY' },
    CA: { Alberta: 'AB', 'British Columbia': 'BC', Manitoba: 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL', 'Nova Scotia': 'NS', Ontario: 'ON', 'Prince Edward Island': 'PE', Quebec: 'QC', Saskatchewan: 'SK' },
    AU: { 'Australian Capital Territory': 'ACT', 'New South Wales': 'NSW', 'Northern Territory': 'NT', Queensland: 'QLD', 'South Australia': 'SA', Tasmania: 'TAS', Victoria: 'VIC', 'Western Australia': 'WA' },
  };
  var SHORT_COUNTRY = { US: 'USA', GB: 'UK' };
  /** "New York, NY, USA", "Toronto, ON, Canada", "London, UK", "Lahore, Pakistan". */
  function cityLabel(name, region, cc, country) {
    var abbr = REGION_ABBR[cc] && REGION_ABBR[cc][region];
    if (REGION_ABBR[cc] && region && !abbr) throw new Error('No abbreviation for ' + region + ', ' + cc);
    return name + (abbr ? ', ' + abbr : '') + ', ' + (SHORT_COUNTRY[cc] || country);
  }
  var TZ_LOCALE = { GB: 'en-GB', AU: 'en-AU', CA: 'en-CA', NZ: 'en-NZ' };
  /** "New York local time (EST)", "Sydney local time (AEDT)", "Lahore local time (GMT+5)", as on the first day of Ramadan. */
  function tzLabel(cityName, tz, cc) {
    var at = new Date(zonedMidnight(START, tz) + 12 * 3600000);
    var parts = new Intl.DateTimeFormat(TZ_LOCALE[cc] || 'en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(at);
    var name = '';
    for (var i = 0; i < parts.length; i++) if (parts[i].type === 'timeZoneName') name = parts[i].value;
    name = name.replace(/^(GMT|UTC)[+-]0$/, '$1'); // some browsers say "GMT+0" where Node says "GMT"
    return cityName + ' local time' + (name ? ' (' + name + ')' : '');
  }

  // ---- share links: ?city=&method=&asr=&clock= ----
  /**
   * Query string for the address bar. Settings are written (all three, so the link does not depend on the
   * recipient's own saved choices) whenever any of them differs from the city's defaults.
   * The city is written unless the page itself is that city's page, or it was only guessed from the
   * time zone and nothing else was changed.
   * s: { city, method, madhab, h12, defaultMethod, defaultMadhab, cityPage, guessed }
   */
  function shareQuery(s) {
    var custom = s.method !== s.defaultMethod || s.madhab !== s.defaultMadhab || !s.h12;
    var parts = [];
    if (!s.cityPage && (custom || !s.guessed)) parts.push('city=' + encodeURIComponent(s.city));
    if (custom) parts.push('method=' + s.method, 'asr=' + s.madhab, 'clock=' + (s.h12 ? '12' : '24'));
    return parts.length ? '?' + parts.join('&') : '';
  }
  /**
   * Settings for a city. The method always follows the city's default unless the link names one, so the
   * table matches the city page's text; Asr school and 12/24-hour clock are personal habits and are
   * remembered (prefs: { asr, clock } from this device). query: readQuery() result.
   */
  function settingsFor(query, prefs, cc) {
    var asr = MADHABS[prefs.asr] ? prefs.asr : '';
    var clock = prefs.clock === '12' || prefs.clock === '24' ? prefs.clock : '';
    return {
      method: query.method || defaultMethod(cc),
      madhab: query.madhab || asr || defaultMadhab(cc),
      h12: (query.clock || clock || '12') === '12',
    };
  }
  /** Read a share link back; unknown or missing values come back empty. */
  function readQuery(search) {
    var p = new URLSearchParams(search);
    var method = p.get('method') || '';
    var asr = p.get('asr') || '';
    var clock = p.get('clock') || '';
    return {
      city: p.get('city') || '',
      method: METHODS[method] ? method : '',
      madhab: MADHABS[asr] ? asr : '',
      clock: clock === '12' || clock === '24' ? clock : '',
    };
  }

  // ---- .ics (RFC 5545) ----
  function icsText(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function icsStamp(d) {
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }
  /** Fold a content line to at most 75 octets per line (continuation lines start with one space). */
  function foldLine(line) {
    var out = [];
    var cur = '';
    var curBytes = 0;
    var limit = 75;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      var code = line.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < line.length) {
        ch += line[i + 1];
        i++;
      }
      var b = utf8Len(ch);
      if (curBytes + b > limit) {
        out.push(cur);
        cur = ' ';
        curBytes = 1;
      }
      cur += ch;
      curBytes += b;
    }
    out.push(cur);
    return out.join('\r\n');
  }
  function utf8Len(ch) {
    var c = ch.codePointAt(0);
    return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /**
   * Calendar file: per day a Suhoor event (30 minutes ending at Fajr, alarm 15 minutes before Fajr)
   * and an Iftar event (20 minutes from Maghrib, alarm 10 minutes before). Times are written in UTC.
   * o: { rows, cityName, cityId, method, madhab, host, siteName, now }
   */
  function buildIcs(o) {
    var L = [];
    var stamp = icsStamp(o.now || new Date());
    var where = o.cityName;
    var how = METHODS[o.method].short + ', ' + (o.madhab === 'hanafi' ? 'Hanafi' : "Shafi'i") + ' Asr';
    var note = 'Astronomical estimate. The start and end of Ramadan depend on the local moon sighting and your mosque\'s announcement.';
    L.push('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//' + icsText(o.siteName) + '//Ramadan ' + START.y + ' timetable//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH');
    L.push('X-WR-CALNAME:' + icsText('Ramadan ' + START.y + ' – ' + where));
    for (var i = 0; i < o.rows.length; i++) {
      var r = o.rows[i];
      var ymd = r.date.y + pad2(r.date.m + 1) + pad2(r.date.d);
      var desc = 'Ramadan day ' + r.day + ' (' + HIJRI_YEAR + ' AH) in ' + where + '. Calculated with ' + how + '. ' + note;
      if (r.fajr && !isNaN(r.fajr.getTime())) {
        L.push(
          'BEGIN:VEVENT',
          'UID:' + ymd + '-suhoor-' + o.cityId + '-' + o.method + '-' + o.madhab + '@' + o.host,
          'DTSTAMP:' + stamp,
          'DTSTART:' + icsStamp(new Date(r.fajr.getTime() - 30 * 60000)),
          'DTEND:' + icsStamp(r.fajr),
          'SUMMARY:' + icsText('Suhoor ends (Fajr) – day ' + r.day),
          'DESCRIPTION:' + icsText(desc),
          'LOCATION:' + icsText(where),
          'TRANSP:TRANSPARENT',
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'DESCRIPTION:' + icsText('Suhoor ends in 15 minutes'),
          'TRIGGER;RELATED=END:-PT15M',
          'END:VALARM',
          'END:VEVENT'
        );
      }
      if (r.maghrib && !isNaN(r.maghrib.getTime())) {
        L.push(
          'BEGIN:VEVENT',
          'UID:' + ymd + '-iftar-' + o.cityId + '-' + o.method + '-' + o.madhab + '@' + o.host,
          'DTSTAMP:' + stamp,
          'DTSTART:' + icsStamp(r.maghrib),
          'DTEND:' + icsStamp(new Date(r.maghrib.getTime() + 20 * 60000)),
          'SUMMARY:' + icsText('Iftar (Maghrib) – day ' + r.day),
          'DESCRIPTION:' + icsText(desc),
          'LOCATION:' + icsText(where),
          'TRANSP:TRANSPARENT',
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'DESCRIPTION:' + icsText('Iftar in 10 minutes'),
          'TRIGGER:-PT10M',
          'END:VALARM',
          'END:VEVENT'
        );
      }
    }
    L.push('END:VCALENDAR');
    return L.map(foldLine).join('\r\n') + '\r\n';
  }

  return {
    START: START,
    DAYS: DAYS,
    HIJRI_YEAR: HIJRI_YEAR,
    METHODS: METHODS,
    METHOD_ORDER: METHOD_ORDER,
    MADHABS: MADHABS,
    defaultMethod: defaultMethod,
    defaultMadhab: defaultMadhab,
    dayDate: dayDate,
    timetable: timetable,
    formatTime: formatTime,
    formatDate: formatDate,
    formatLongDate: formatLongDate,
    duration: duration,
    zonedMidnight: zonedMidnight,
    cityLabel: cityLabel,
    tzLabel: tzLabel,
    shareQuery: shareQuery,
    readQuery: readQuery,
    settingsFor: settingsFor,
    slugify: slugify,
    foldLine: foldLine,
    buildIcs: buildIcs,
  };
})(adhan);
