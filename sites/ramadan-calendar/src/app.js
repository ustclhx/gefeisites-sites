/* Ramadan timetable tool (runs in the visitor's browser; `root` is the [data-gf-tool] element).
 * CITY_DATA and RamadanCore are prepended by build/build.ts. */
var C = RamadanCore;
var D = CITY_DATA;
var PAGES = (root.getAttribute('data-pages') || '').split(',').filter(Boolean);
var PREFS_KEY = 'rt-prefs';

function q(sel) {
  return root.querySelector(sel);
}
function qa(sel) {
  return Array.prototype.slice.call(root.querySelectorAll(sel));
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function norm(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---- cities ----
var cities = D.cities.map(function (c, i) {
  var country = D.countries[c[3]];
  return { id: c[0], name: c[1], region: c[2], cc: country[0], country: country[1], lat: c[4], lon: c[5], tz: D.timezones[c[6]], rank: i };
});
var byId = {};
cities.forEach(function (c) {
  c.label = C.cityLabel(c.name, c.region, c.cc, c.country);
  c.key = norm(c.name + ' ' + c.region + ' ' + c.country);
  c.nameKey = norm(c.name);
  byId[c.id] = c;
});

function search(text) {
  var t = norm(text);
  if (!t) return [];
  var starts = [];
  var words = [];
  var rest = [];
  for (var i = 0; i < cities.length; i++) {
    var c = cities[i];
    if (c.nameKey.indexOf(t) === 0) starts.push(c);
    else if ((' ' + c.key).indexOf(' ' + t) >= 0) words.push(c);
    else if (c.key.indexOf(t) >= 0) rest.push(c);
  }
  return starts.concat(words, rest).slice(0, 8);
}

// ---- state ----
var prefs = {};
try {
  prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
  delete prefs.method; // older versions remembered the method; it now always follows the city
} catch (e) {
  prefs = {};
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (e) {
    /* private mode: keep going without saving */
  }
}

var shared = C.readQuery(location.search);
var pageCity = root.getAttribute('data-city');
var fixedPage = root.getAttribute('data-fixed') === '1';
var state = { city: null, method: '', madhab: '', h12: true, guessed: false };

function initialCity() {
  if (pageCity && fixedPage && byId[pageCity]) return byId[pageCity];
  if (shared.city && byId[shared.city]) return byId[shared.city];
  if (prefs.city && byId[prefs.city]) return byId[prefs.city];
  // gentle default: the biggest listed city in the visitor's own time zone (no location prompt)
  var tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch (e) {
    tz = '';
  }
  for (var i = 0; i < cities.length; i++)
    if (cities[i].tz === tz) {
      state.guessed = true;
      return cities[i];
    }
  return byId[pageCity] || byId['new-york'] || cities[0];
}


// ---- rendering ----
var table = q('[data-table] tbody');
var rows = [];

function todayIndex(city) {
  var now = Date.now();
  for (var i = 0; i < C.DAYS; i++) {
    var dt = C.dayDate(i);
    var start = C.zonedMidnight(dt, city.tz);
    var next = C.zonedMidnight(C.dayDate(i + 1), city.tz);
    if (now >= start && now < next) return i;
  }
  return -1;
}

// "Mon, Feb 8": the weekday sits above the date on phones so the first five columns fit the screen
function dateCell(dt) {
  var parts = C.formatDate(dt).split(', ');
  return '<span class="rt-wd">' + esc(parts[0]) + '</span> ' + esc(parts[1]);
}

function render() {
  var city = state.city;
  var msg = q('[data-msg]');
  try {
    rows = C.timetable(city, state.method, state.madhab);
  } catch (e) {
    rows = [];
    msg.textContent = 'Could not calculate times for this city. Try another city or method.';
    return;
  }
  var t = function (d) {
    return C.formatTime(d, city.tz, state.h12);
  };
  var today = todayIndex(city);
  var html = '';
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var cls = (i === today ? 'is-today' : '') + (r.day === 30 ? ' is-maybe' : '');
    html +=
      '<tr' + (cls.trim() ? ' class="' + cls.trim() + '"' : '') + '>' +
      '<th scope="row"><span class="rt-day">' + r.day + (r.day === 30 ? '*' : '') + '</span></th>' +
      '<td class="rt-date">' + dateCell(r.date) + '</td>' +
      '<td class="rt-key">' + t(r.fajr) + '</td>' +
      '<td class="rt-key">' + t(r.maghrib) + '</td>' +
      '<td class="rt-fast">' + C.duration(r.fajr, r.maghrib) + '</td>' +
      '<td>' + t(r.sunrise) + '</td>' +
      '<td>' + t(r.dhuhr) + '</td>' +
      '<td>' + t(r.asr) + '</td>' +
      '<td>' + t(r.isha) + '</td>' +
      '</tr>';
  }
  if (table) table.innerHTML = html;

  var m = C.METHODS[state.method];
  var asrLabel = state.madhab === 'hanafi' ? 'Hanafi Asr' : "Standard Asr (Shafi'i, Maliki, Hanbali)";
  qa('[data-city-name]').forEach(function (el) {
    el.textContent = city.name;
  });
  qa('[data-city-label]').forEach(function (el) {
    el.textContent = city.label;
  });
  qa('[data-method-label]').forEach(function (el) {
    el.textContent = m.label + ' · ' + m.angles + ' · ' + asrLabel;
  });
  qa('[data-tz-label]').forEach(function (el) {
    el.textContent = 'Times shown in ' + C.tzLabel(city.name, city.tz, city.cc);
  });

  var idx = today >= 0 ? today : 0;
  var r0 = rows[idx];
  q('[data-today-head]').textContent = (today >= 0 ? 'Today · day ' + (idx + 1) : 'First fast') + ' · ' + C.formatDate(r0.date);
  q('[data-today-suhoor]').textContent = t(r0.fajr);
  q('[data-today-iftar]').textContent = t(r0.maghrib);
  q('[data-today-fast]').textContent = C.duration(r0.fajr, r0.maghrib);

  var input = q('#rt-city');
  if (document.activeElement !== input) input.value = city.label;
  q('[data-method]').value = state.method;
  qa('[data-asr]').forEach(function (el) {
    el.checked = el.value === state.madhab;
  });
  qa('[data-clock]').forEach(function (el) {
    el.checked = el.value === (state.h12 ? '12' : '24');
  });
  qa('[data-pick]').forEach(function (el) {
    el.setAttribute('aria-pressed', el.getAttribute('data-pick') === city.id ? 'true' : 'false');
  });
  var note = q('[data-city-note]');
  note.textContent = state.guessed ? 'Picked from your device’s time zone. Search to change it.' : '';
  msg.textContent = '';
  syncUrl();
  tick();
}

// The address bar always holds a link that opens these exact times (canonical stays the clean page address).
function queryFor(city, cityPage) {
  return C.shareQuery({
    city: city.id,
    method: state.method,
    madhab: state.madhab,
    h12: state.h12,
    defaultMethod: C.defaultMethod(city.cc),
    defaultMadhab: C.defaultMadhab(city.cc),
    cityPage: cityPage,
    guessed: state.guessed,
  });
}
function syncUrl() {
  var query = queryFor(state.city, fixedPage);
  if (query === location.search || (!query && !location.search)) return;
  history.replaceState(null, '', location.pathname + query + location.hash);
}

// ---- countdown to the first Fajr of Ramadan (when the first fast begins) in the chosen city ----
var cd = {
  days: q('[data-cd-days]'),
  hours: q('[data-cd-hours]'),
  mins: q('[data-cd-mins]'),
  secs: q('[data-cd-secs]'),
  label: q('[data-cd-label]'),
  box: q('[data-countdown]'),
};
function two(n) {
  return (n < 10 ? '0' : '') + n;
}
function tick() {
  if (!state.city || !cd.box) return;
  var start = rows.length ? rows[0].fajr.getTime() : C.zonedMidnight(C.START, state.city.tz);
  var end = C.zonedMidnight(C.dayDate(C.DAYS), state.city.tz);
  var now = Date.now();
  if (now < start) {
    var s = Math.floor((start - now) / 1000);
    cd.days.textContent = Math.floor(s / 86400);
    cd.hours.textContent = two(Math.floor((s % 86400) / 3600));
    cd.mins.textContent = two(Math.floor((s % 3600) / 60));
    cd.secs.textContent = two(s % 60);
    cd.label.textContent = 'until the first fast begins at Fajr in ' + state.city.name + ' (' + C.formatTime(rows[0].fajr, state.city.tz, state.h12) + ', ' + C.formatDate(rows[0].date) + ')';
    cd.box.removeAttribute('data-state');
  } else if (now < end) {
    var i = todayIndex(state.city);
    cd.box.setAttribute('data-state', 'during');
    cd.label.textContent = 'Ramadan Mubarak: day ' + (i + 1) + ' of the month in ' + state.city.name;
  } else {
    cd.box.setAttribute('data-state', 'after');
    cd.label.textContent = 'Ramadan ' + C.START.y + ' has ended. Eid Mubarak!';
  }
}
setInterval(tick, 1000);

// ---- choosing a city ----
function choose(city, how) {
  if (pageCity && fixedPage && city.id !== pageCity) {
    prefs.city = city.id;
    savePrefs();
    // the new city opens with its own default method; Asr and clock come from the saved habits
    location.href = PAGES.indexOf(city.id) >= 0 ? '/city/' + city.id : '/?city=' + encodeURIComponent(city.id);
    return;
  }
  if (how !== 'guess' && how !== 'init') {
    // a link's settings belong to the city it was shared for
    if (state.city && state.city.id !== city.id) shared = { city: '', method: '', madhab: '', clock: '' };
    prefs.city = city.id;
    savePrefs();
  }
  state.city = city;
  state.guessed = how === 'guess';
  var set = C.settingsFor(shared, prefs, city.cc);
  state.method = set.method;
  state.madhab = set.madhab;
  state.h12 = set.h12;
  render();
  q('#rt-city').value = city.label;
}

var input = q('#rt-city');
var list = q('#rt-city-list');
var found = [];
var active = -1;
function closeList() {
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  active = -1;
}
function showList() {
  found = search(input.value);
  if (!input.value.trim()) {
    closeList();
    return;
  }
  list.innerHTML = found.length
    ? found
        .map(function (c, i) {
          return '<li role="option" id="rt-opt-' + i + '" data-i="' + i + '" aria-selected="false"><span class="rt-opt-name">' + esc(c.name) + '</span> <span class="rt-opt-place">' + esc((c.region ? c.region + ', ' : '') + c.country) + '</span></li>';
        })
        .join('')
    : '<li class="rt-empty" aria-disabled="true">No city matches. Try the nearest large city.</li>';
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  active = -1;
}
function setActive(i) {
  var items = qa('#rt-city-list [role=option]');
  if (!items.length) return;
  active = (i + items.length) % items.length;
  items.forEach(function (el, k) {
    el.setAttribute('aria-selected', k === active ? 'true' : 'false');
  });
  input.setAttribute('aria-activedescendant', items[active].id);
  items[active].scrollIntoView({ block: 'nearest' });
}
input.addEventListener('input', showList);
input.addEventListener('focus', function () {
  input.select();
});
input.addEventListener('keydown', function (e) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (list.hidden) showList();
    setActive(active + 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setActive(active - 1);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    var c = found[active >= 0 ? active : 0];
    if (c) {
      closeList();
      choose(c, 'search');
      input.blur();
    }
  } else if (e.key === 'Escape') {
    closeList();
    input.value = state.city.label;
  }
});
input.addEventListener('blur', function () {
  setTimeout(function () {
    closeList();
    if (state.city) input.value = state.city.label;
  }, 150);
});
list.addEventListener('mousedown', function (e) {
  var li = e.target.closest('[data-i]');
  if (!li) return;
  e.preventDefault();
  closeList();
  choose(found[Number(li.getAttribute('data-i'))], 'search');
  input.blur();
});
// quick picks scroll sideways on phones: drop the right-edge fade once the last city is in view
var quick = q('.rt-quick');
function quickEnd() {
  if (quick.scrollLeft + quick.clientWidth >= quick.scrollWidth - 2) quick.setAttribute('data-end', '');
  else quick.removeAttribute('data-end');
}
quick.addEventListener('scroll', quickEnd, { passive: true });
window.addEventListener('resize', quickEnd);
quickEnd();
qa('[data-pick]').forEach(function (b) {
  b.addEventListener('click', function () {
    var c = byId[b.getAttribute('data-pick')];
    if (c) choose(c, 'pick');
  });
});

// ---- settings ----
q('[data-method]').addEventListener('change', function (e) {
  // not remembered: each city opens with its own default; the address bar carries this choice
  state.method = e.target.value;
  render();
});
qa('[data-asr]').forEach(function (el) {
  el.addEventListener('change', function () {
    state.madhab = el.value;
    prefs.asr = el.value;
    savePrefs();
    render();
  });
});
qa('[data-clock]').forEach(function (el) {
  el.addEventListener('change', function () {
    state.h12 = el.value === '12';
    prefs.clock = el.value;
    savePrefs();
    render();
  });
});

// ---- print / calendar ----
q('[data-print]').addEventListener('click', function () {
  window.print();
});
q('[data-ics]').addEventListener('click', function () {
  var city = state.city;
  var text = C.buildIcs({
    rows: rows,
    cityName: city.label,
    cityId: city.id,
    method: state.method,
    madhab: state.madhab,
    host: location.hostname || 'localhost',
    siteName: root.getAttribute('data-site') || 'Ramadan timetable',
  });
  var name = 'ramadan-' + C.START.y + '-' + city.id + '.ics';
  var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  q('[data-msg]').textContent = 'Saved ' + name + ': open it to add ' + rows.length * 2 + ' Suhoor and Iftar reminders to your calendar.';
});

// ---- start ----
var first = initialCity();
choose(first, state.guessed ? 'guess' : 'init');
root.setAttribute('data-ready', '1');
