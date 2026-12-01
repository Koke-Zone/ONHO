/* Booking wizard — category → space → date → time → details → request */
(function () {
  const root = document.querySelector('[data-booker]');
  if (!root) return;
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const D = JSON.parse($('[data-bk-data]').textContent);
  const csrf = window.ONHO.csrf;
  const TYPE_FOR = { workstation: 'workstation', alcove: 'alcove', meeting: 'meeting' };
  const LABEL = { workstation: 'Workstation', alcove: 'Private Alcove', meeting: 'Meeting Room' };
  const rs = D.reschedule;
  const S = { cat: null, space: null, date: null, time: null, hours: null, passHours: 8, pay: 'pass', guests: 0, month: null, days: {} };

  const step = (name) => $(`[data-s="${name}"]`);
  const unlock = (name, on = true) => step(name).classList.toggle('locked', !on);
  const done = (name, on = true) => step(name).classList.toggle('done', on);
  const fmtDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const remaining = (cat) => (D.wallet[cat] || {}).remaining || 0;
  const variants = (cat) => (D.wallet[cat] || {}).variants || {};

  // ---------- step 1: category ----------
  $$('[data-cat]').forEach((b) => b.addEventListener('click', () => pickCat(b.dataset.cat)));
  function pickCat(cat) {
    S.cat = cat; S.space = null; S.time = null;
    $$('[data-cat]').forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
    const hasPass = remaining(cat) > 0;
    const nopass = $('[data-nopass]');
    nopass.hidden = hasPass || cat === 'meeting';
    $('[data-buy-link]').href = cat === 'meeting' ? '/plans/meetingpass#passes' : '/plans/daypass#passes';
    done('cat');
    if (!hasPass && cat !== 'meeting') { ['space', 'date', 'time', 'details'].forEach((s) => unlock(s, false)); renderSummary(); return; }
    renderRooms();
    unlock('space');
  }

  // ---------- step 2: space ----------
  function renderRooms() {
    const rooms = D.spaces.filter((s) => s.type === TYPE_FOR[S.cat]);
    $('[data-rooms]').innerHTML = rooms.map((s) => `
      <button type="button" class="room-card" data-room="${s.id}">
        <img src="${(s.images || [])[0] || ''}" alt="" loading="lazy" data-fb="missing">
        <div><div class="t">${s.name}</div><div class="s">${s.capacity_label || ''}${s.type === 'meeting' && s.hourly_rate ? ' · $' + Math.round(s.hourly_rate) + '/hr' : ''}</div></div>
      </button>`).join('');
    $$('[data-room]').forEach((b) => b.addEventListener('click', () => pickSpace(Number(b.dataset.room))));
    if (rooms.length === 1) pickSpace(rooms[0].id);
  }
  function pickSpace(id) {
    S.space = D.spaces.find((s) => s.id === id);
    $$('[data-room]').forEach((b) => b.classList.toggle('on', Number(b.dataset.room) === id));
    done('space');
    unlock('date');
    setupDuration();
    setupGuests();
    if (S.date) loadSlots();
    renderSummary();
    if (!S.month) loadDays();
  }

  // ---------- step 3: calendar ----------
  async function loadDays() {
    const res = await fetch('/account/api/days', { headers: { Accept: 'application/json' } });
    const data = await res.json();
    data.days.forEach((d) => (S.days[d.date] = d));
    S.month = data.days[0].date.slice(0, 7);
    renderCal();
  }
  function renderCal() {
    const [y, m] = S.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const daysIn = new Date(y, m, 0).getDate();
    $('[data-cal-title]').textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const today = Object.keys(S.days)[0];
    let html = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('');
    for (let i = 0; i < first.getDay(); i++) html += '<div></div>';
    for (let d = 1; d <= daysIn; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const info = S.days[iso];
      const ok = info && info.open;
      html += `<button type="button" data-day="${iso}" ${ok ? '' : 'disabled'} class="${iso === today ? 'today' : ''} ${iso === S.date ? 'on' : ''}" aria-label="${fmtDate(iso)}${ok ? '' : ' (unavailable)'}" ${info && info.reason ? `title="${info.reason}"` : ''}>${d}</button>`;
    }
    $('[data-cal-grid]').innerHTML = html;
    $$('[data-day]').forEach((b) => b.addEventListener('click', () => pickDate(b.dataset.day)));
    const months = [...new Set(Object.keys(S.days).map((k) => k.slice(0, 7)))];
    $('[data-cal-prev]').disabled = months.indexOf(S.month) <= 0;
    $('[data-cal-next]').disabled = months.indexOf(S.month) >= months.length - 1;
  }
  $('[data-cal-prev]').addEventListener('click', () => { const ms = [...new Set(Object.keys(S.days).map((k) => k.slice(0, 7)))]; S.month = ms[Math.max(0, ms.indexOf(S.month) - 1)]; renderCal(); });
  $('[data-cal-next]').addEventListener('click', () => { const ms = [...new Set(Object.keys(S.days).map((k) => k.slice(0, 7)))]; S.month = ms[Math.min(ms.length - 1, ms.indexOf(S.month) + 1)]; renderCal(); });
  function pickDate(iso) {
    S.date = iso; S.time = null;
    $$('[data-day]').forEach((b) => b.classList.toggle('on', b.dataset.day === iso));
    done('date');
    unlock('time');
    loadSlots();
    renderSummary();
  }

  // ---------- step 4: duration + time ----------
  function setupDuration() {
    const wrap = $('[data-dur]');
    const label = $('[data-dur-label]');
    let opts = [];
    if (S.cat === 'meeting') {
      label.textContent = 'How many hours?';
      const min = remaining('meeting') > 0 ? D.rules.meeting_min_hours_pass : D.rules.meeting_min_hours_paid;
      for (let h = min; h <= 12; h++) opts.push({ v: h, t: h + (h > 1 ? ' hours' : ' hour') });
      if (rs) opts = [{ v: Number(rs.units), t: rs.units + ' hours' }].concat(opts.filter((o) => o.v !== Number(rs.units)));
      S.hours = S.hours && opts.some((o) => o.v === S.hours) ? S.hours : (rs ? Number(rs.units) : Math.max(min, 2));
    } else {
      label.textContent = 'Which pass?';
      const v = variants(S.cat);
      opts = Object.keys(v).map(Number).sort().map((h) => ({ v: h, t: (h === 12 ? 'Full Day · 12 hrs' : 'Day Pass · ' + h + ' hrs') + ` (${v[h]} left)` }));
      if (!opts.length) opts = [{ v: 8, t: 'Day Pass · 8 hrs' }];
      S.passHours = opts.some((o) => o.v === S.passHours) ? S.passHours : opts[0].v;
      S.hours = S.passHours;
    }
    wrap.innerHTML = opts.map((o) => `<button type="button" class="pill ${o.v === S.hours ? 'on' : ''}" data-h="${o.v}">${o.t}</button>`).join('');
    $$('[data-h]').forEach((b) => b.addEventListener('click', () => {
      S.hours = Number(b.dataset.h); if (S.cat !== 'meeting') S.passHours = S.hours;
      $$('[data-h]').forEach((x) => x.classList.toggle('on', x === b));
      S.time = null; loadSlots(); renderSummary();
    }));
  }
  async function loadSlots() {
    if (!S.space || !S.date) return;
    const box = $('[data-slots]');
    box.innerHTML = '<p class="muted small">Checking availability…</p>';
    const q = new URLSearchParams({ space: S.space.id, date: S.date, hours: S.hours });
    if (rs) q.set('exclude', rs.ref);
    const res = await fetch('/account/api/availability?' + q, { headers: { Accept: 'application/json' } });
    const data = await res.json();
    if (!data.open) { box.innerHTML = `<p class="muted small">${data.reason || 'Closed on this day.'}</p>`; return; }
    const free = data.slots.filter((s) => s.available);
    $('[data-hours-note]').textContent = `Open ${data.opens} – ${data.closes}. ${free.length ? free.length + ' start times available.' : 'Fully booked — try another day.'}`;
    box.innerHTML = data.slots.map((s) => `<button type="button" class="slot" data-time="${s.time}" ${s.available ? '' : 'disabled'} aria-label="${s.label} to ${s.end_label}${s.available ? '' : ' unavailable'}">${s.label}<small>to ${s.end_label}</small></button>`).join('');
    $$('[data-time]').forEach((b) => b.addEventListener('click', () => {
      S.time = b.dataset.time; $$('[data-time]').forEach((x) => x.classList.toggle('on', x === b));
      done('time'); unlock('details'); renderSummary();
    }));
  }

  // ---------- step 5: details ----------
  function setupGuests() {
    const sel = $('[data-guests]');
    const max = Math.max(0, Number(S.space.guests_allowed || 0));
    $('[data-guests-wrap]').hidden = max === 0;
    $('[data-guest-hint]').textContent = S.space.type === 'alcove' ? '(alcoves: you + 1 guest)' : `(up to ${S.space.capacity} people)`;
    sel.innerHTML = Array.from({ length: max + 1 }, (_, i) => `<option value="${i}">${i === 0 ? 'Just me' : i + ' guest' + (i > 1 ? 's' : '')}</option>`).join('');
    sel.onchange = () => { S.guests = Number(sel.value); renderSummary(); };
  }
  $$('[data-pay]').forEach((r) => r.addEventListener('change', () => { S.pay = r.value; renderSummary(); }));

  // ---------- summary + submit ----------
  function renderSummary() {
    const set = (k, v) => ($(`[data-sum-${k}]`, document).textContent = v);
    set('space', S.space ? S.space.name : (S.cat ? LABEL[S.cat] : '—'));
    set('date', S.date ? fmtDate(S.date) : '—');
    if (S.time) {
      const [h, m] = S.time.split(':').map(Number);
      const f = (hh, mm) => { const d = new Date(2000, 0, 1, hh, mm); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
      const end = h + Number(S.hours) + m / 60;
      set('time', `${f(h, m)} – ${f(Math.floor(end), Math.round((end % 1) * 60))}`);
    } else set('time', '—');
    let uses = '—', left = '—';
    const payWrap = $('[data-paywrap]');
    if (S.cat === 'meeting' && S.hours) {
      const have = remaining('meeting');
      const enough = have >= S.hours;
      payWrap.hidden = rs ? true : false;
      $('[data-pay-pass]').textContent = enough ? `Use ${S.hours} of my ${have} hours` : `Use meeting hours (${have} available — not enough)`;
      $('[data-pay-paid]').textContent = `Pay $${Math.round((S.space ? S.space.hourly_rate || D.rules.meeting_hourly_rate : D.rules.meeting_hourly_rate) * S.hours)} ($${Math.round(S.space ? S.space.hourly_rate || 85 : 85)}/hr)`;
      const passRadio = $('[data-pay][value=pass]'), paidRadio = $('[data-pay][value=paid]');
      passRadio.disabled = !enough;
      if (!enough) S.pay = 'paid';
      else if (!S._payTouched && S.pay !== 'paid') S.pay = 'pass';
      passRadio.checked = S.pay === 'pass'; paidRadio.checked = S.pay === 'paid';
      if (S.pay === 'pass') { uses = `${S.hours} meeting hour${S.hours > 1 ? 's' : ''}`; left = `${have - S.hours} hours`; } else { uses = `Pay $${Math.round((S.space ? S.space.hourly_rate || 85 : 85) * S.hours)} at checkout`; left = `${have} hours (unchanged)`; }
      if (rs) { uses = 'Same as before'; left = '—'; }
    } else if (S.cat === 'meeting') {
      payWrap.hidden = true;
      uses = 'Choose a duration'; left = `${remaining('meeting')} hours available`;
    } else if (S.cat) {
      payWrap.hidden = true; S.pay = 'pass';
      const v = variants(S.cat)[S.passHours] || 0;
      uses = rs ? 'Same day pass' : `1 ${S.passHours === 12 ? 'Full Day' : 'Day'} Pass`;
      left = rs ? '—' : `${Math.max(0, v - 1)} ${S.passHours === 12 ? 'full days' : 'days'}`;
    }
    set('uses', uses); set('left', left);
    $('[data-bk-submit]', document).disabled = !(S.space && S.date && S.time);
    if (S.space && S.date && S.time) done('details');
  }
  $$('[data-pay]').forEach((r) => r.addEventListener('click', () => (S._payTouched = true)));

  $('[data-bk-submit]', document).addEventListener('click', async () => {
    const btn = $('[data-bk-submit]', document);
    const err = $('[data-bk-error]', document);
    err.hidden = true; btn.disabled = true; btn.textContent = 'Sending…';
    const body = { space_id: S.space.id, date: S.date, time: S.time, hours: S.hours, pass_hours: S.passHours, guests: S.guests, notes: $('[data-notes]').value, pay: S.pay };
    if (rs) body.reschedule = rs.ref;
    try {
      const res = await fetch('/account/book', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not book that slot.');
      window.location.href = data.redirect;
    } catch (e) {
      err.textContent = e.message; err.hidden = false;
      btn.disabled = false; btn.textContent = rs ? 'Confirm New Time' : 'Request Booking';
      loadSlots();
    }
  });

  // ---------- preselect ----------
  if (rs) {
    pickCat(rs.category);
    pickSpace(rs.space_id);
    $$('[data-cat]').forEach((b) => (b.disabled = b.dataset.cat !== rs.category));
  } else if (D.preselect.space) {
    const sp = D.spaces.find((s) => s.slug === D.preselect.space);
    if (sp) { pickCat(sp.type); if (!step('space').classList.contains('locked')) pickSpace(sp.id); }
  } else if (D.preselect.category) pickCat(D.preselect.category);
  else {
    // jump straight to whatever the customer already has credit for
    const auto = ['meeting', 'alcove', 'workstation'].find((c) => remaining(c) > 0);
    if (auto) pickCat(auto);
  }
  renderSummary();
})();
