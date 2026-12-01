/* 1HomeOffice — public site behaviour (no framework) */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const csrf = (window.ONHO || {}).csrf;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- toast ----------
  function toast(msg, type = 'success', actions = '') {
    let wrap = $('.flash-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'flash-wrap'; wrap.setAttribute('role', 'status'); document.body.appendChild(wrap); }
    const el = document.createElement('div');
    el.className = 'flash ' + type;
    el.innerHTML = `<span>${msg}${actions}</span><button type="button" aria-label="Dismiss" data-dismiss>×</button>`;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 7000);
  }
  window.ONHO = Object.assign(window.ONHO || {}, { toast });
  document.addEventListener('click', (e) => { const d = e.target.closest('[data-dismiss]'); if (d) d.parentElement.remove(); });
  $$('.flash-wrap .flash').forEach((f) => setTimeout(() => f.remove(), 8000));

  // ---------- announcement ----------
  const ann = $('[data-announce]');
  if (ann) {
    const items = $$('.announce-item', ann);
    let i = 0;
    const show = (n) => { items[i].classList.remove('on'); i = (n + items.length) % items.length; items[i].classList.add('on'); };
    if (items.length > 1) {
      let t = setInterval(() => show(i + 1), 5000);
      const reset = () => { clearInterval(t); t = setInterval(() => show(i + 1), 5000); };
      ann.querySelector('[data-ann-next]').addEventListener('click', () => { show(i + 1); reset(); });
      ann.querySelector('[data-ann-prev]').addEventListener('click', () => { show(i - 1); reset(); });
    }
  }

  // ---------- drawer ----------
  const drawer = $('[data-drawer]');
  const toggle = $('[data-drawer-open]');
  if (drawer && toggle) {
    const open = (v) => { drawer.classList.toggle('open', v); drawer.setAttribute('aria-hidden', String(!v)); toggle.setAttribute('aria-expanded', String(v)); document.body.style.overflow = v ? 'hidden' : ''; if (v) $('.close', drawer).focus(); };
    toggle.addEventListener('click', () => open(true));
    $$('[data-drawer-close]', drawer).forEach((b) => b.addEventListener('click', () => open(false)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.classList.contains('open')) open(false); });
  }

  // ---------- modals ----------
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]');
    if (o) { const d = $(o.dataset.open); if (d && d.showModal) d.showModal(); }
    const c = e.target.closest('[data-close]');
    if (c) { const d = c.closest('dialog'); if (d) d.close(); }
  });

  // ---------- hero slider ----------
  $$('[data-slider]').forEach((root) => {
    const slides = $$('.slide', root);
    const dots = $$('.slider-dots button', root);
    const count = $('[data-count]', root);
    const interval = Number(root.dataset.interval || 7000);
    let i = 0, timer = null, paused = reduce;
    root.style.setProperty('--dur', interval / 1000 + 's');
    const go = (n) => {
      slides[i].classList.remove('on'); dots[i] && dots[i].classList.remove('on');
      const v0 = $('video', slides[i]); if (v0) v0.pause();
      i = (n + slides.length) % slides.length;
      slides[i].classList.add('on');
      if (dots[i]) { dots[i].classList.remove('on'); void dots[i].offsetWidth; dots[i].classList.add('on'); }
      const v = $('video', slides[i]); if (v) { v.currentTime = 0; v.play().catch(() => {}); }
      if (count) count.textContent = String(i + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
    };
    const start = () => { clearInterval(timer); if (!paused) timer = setInterval(() => go(i + 1), interval); };
    dots.forEach((d, n) => d.addEventListener('click', () => { go(n); start(); }));
    const nx = $('[data-next]', root), pv = $('[data-prev]', root), pa = $('[data-pause]', root);
    nx && nx.addEventListener('click', () => { go(i + 1); start(); });
    pv && pv.addEventListener('click', () => { go(i - 1); start(); });
    pa && pa.addEventListener('click', () => { paused = !paused; pa.textContent = paused ? '▶' : '❚❚'; pa.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow'); root.style.setProperty('--dur', paused ? '0s' : interval / 1000 + 's'); start(); });
    root.addEventListener('mouseenter', () => clearInterval(timer));
    root.addEventListener('mouseleave', start);
    let x0 = null;
    root.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    root.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) { go(i + (dx < 0 ? 1 : -1)); start(); } x0 = null; });
    // only the visible slide's video should load/play
    slides.forEach((s, n) => { const v = $('video', s); if (v && n !== 0) v.pause(); });
    start();
  });

  // ---------- tabs ----------
  $$('[data-tabs]').forEach((root) => {
    const tabs = $$('[role="tab"]', root).filter((t) => t.closest('[data-tabs]') === root);
    tabs.forEach((t) => t.addEventListener('click', () => {
      tabs.forEach((x) => { x.setAttribute('aria-selected', 'false'); const p = document.getElementById(x.getAttribute('aria-controls')); if (p) p.hidden = true; });
      t.setAttribute('aria-selected', 'true');
      const p = document.getElementById(t.getAttribute('aria-controls')); if (p) p.hidden = false;
    }));
  });

  // ---------- galleries ----------
  $$('[data-gallery]').forEach((g) => {
    const main = $('.main img, .main video', g);
    $$('.thumbs button', g).forEach((b) => b.addEventListener('click', () => {
      $$('.thumbs button', g).forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      if (main) { main.classList.remove('img-missing'); main.src = b.dataset.src; }
    }));
  });

  // ---------- qty steppers ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.qty [data-step]');
    if (!b) return;
    const input = $('input', b.closest('.qty'));
    input.value = Math.max(Number(input.min || 1), Number(input.value || 1) + Number(b.dataset.step));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // ---------- add to cart (AJAX) ----------
  function serialize(form) {
    const out = {};
    new FormData(form).forEach((v, k) => {
      const m = k.match(/^(\w+)\[(.+)\]$/);
      if (m) { out[m[1]] = out[m[1]] || {}; out[m[1]][m[2]] = v; } else out[k] = v;
    });
    return out;
  }
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-add-to-cart]');
    if (!form) return;
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = $('button[type=submit]', form);
    btn && (btn.disabled = true);
    try {
      const res = await fetch('/cart/add', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(serialize(form)) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add to cart.');
      let badge = $('[data-cart-count]');
      if (!badge) { const a = $('a[href="/cart"].icon-btn'); badge = document.createElement('span'); badge.className = 'count'; badge.dataset.cartCount = ''; a && a.appendChild(badge); }
      badge.textContent = data.count;
      toast('Added to your cart.', 'success', ' <a href="/cart"><strong>View cart</strong></a> · <a href="/checkout"><strong>Checkout →</strong></a>');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn && (btn.disabled = false);
    }
  });

  // ---------- uploads (copy documents + photo products) ----------
  async function upload(file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' }, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed.');
    return data;
  }
  $$('[data-dropzone]').forEach((dz) => {
    const input = $('[data-file]', dz);
    const form = dz.closest('form');
    const handle = async (file) => {
      if (!file) return;
      if (file.size > 9 * 1024 * 1024) return toast('That file is over 9MB.', 'error');
      $('[data-dz-title]', dz).textContent = 'Uploading ' + file.name + '…';
      try {
        const r = await upload(file);
        form.elements.file_url.value = r.url;
        form.elements.file_name.value = r.name;
        if (form.elements.pages) form.elements.pages.value = r.pages;
        dz.classList.add('done');
        $('[data-dz-title]', dz).textContent = '✓ ' + r.name;
        $('[data-dz-sub]', dz).textContent = (r.pages ? r.pages + ' page' + (r.pages > 1 ? 's' : '') + ' · ' : '') + 'Click to replace';
        form.dispatchEvent(new Event('change'));
      } catch (err) {
        $('[data-dz-title]', dz).textContent = 'Click or drop your file to upload';
        toast(err.message, 'error');
      }
    };
    input.addEventListener('change', () => handle(input.files[0]));
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', (e) => handle(e.dataTransfer.files[0]));
  });
  // photo products must have an upload before add-to-cart
  $$('[data-pdp-form]').forEach((f) => f.addEventListener('submit', (e) => {
    if (f.elements.file_url && !f.elements.file_url.value) { e.preventDefault(); e.stopImmediatePropagation(); toast('Please upload your photo first.', 'error'); }
  }, true));

  // ---------- copy configurator ----------
  const cf = $('[data-copy-form]');
  if (cf) {
    const pricing = JSON.parse($('[data-copy-pricing]', cf).textContent || '{}');
    const money = (n) => '$' + n.toFixed(2);
    const calc = () => {
      const o = {}; $$('[data-opt]', cf).forEach((s) => (o[s.dataset.opt] = s.value));
      const pages = Number(cf.elements.pages.value || 0);
      const copies = Math.max(1, Number(cf.elements.copies.value || 1));
      $('[data-pages]', cf).textContent = pages;
      const ready = pages > 0 && Object.values(o).every(Boolean);
      $('[data-copy-submit]', cf).disabled = !ready;
      if (!ready) { $('[data-copy-total]', cf).textContent = pages ? 'Choose all five options to see your price.' : 'Upload a file and choose your options to see the price.'; return; }
      let p = Number((pricing.base || {})[o.size + '|' + o.color] || 0);
      p *= Number((pricing.paper_multiplier || {})[o.paper] || 1);
      if (o.side === 'Double Side') p *= Number(pricing.double_side_multiplier || 1.8);
      p += Number((pricing.punch_fee_per_page || {})[o.punch] || 0);
      p = Math.min(Number(pricing.max_price || 3.5), Math.max(Number(pricing.min_price || 0.25), Math.round(p * 100) / 100));
      const total = p * pages * copies;
      $('[data-copy-unit]', cf).textContent = money(p);
      $('[data-copy-total]', cf).innerHTML = `<strong>${pages * copies} pages</strong> (${pages} × ${copies} cop${copies > 1 ? 'ies' : 'y'}) × ${money(p)} = <strong>${money(total)}</strong>${pricing.service_fee ? ` <span class="muted">+ ${money(Number(pricing.service_fee))} service fee per order</span>` : ''}`;
    };
    cf.addEventListener('change', calc);
    cf.addEventListener('input', calc);
    cf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('[data-copy-submit]', cf); btn.disabled = true;
      try {
        const res = await fetch('/cart/add', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(serialize(cf)) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        window.location.href = '/cart';
      } catch (err) { toast(err.message || 'Could not add to cart.', 'error'); btn.disabled = false; }
    });
    calc();
  }

  // ---------- AJAX forms with inline success ----------
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-ajax-form]');
    if (!form) return;
    if (form.hasAttribute('data-wizard') && !form.dataset.final) return; // wizard controls submit
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = $('button[type=submit]', form);
    btn && (btn.disabled = true);
    try {
      const res = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json', 'X-CSRF-Token': csrf }, body: new FormData(form) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      form.outerHTML = `<div class="form-success"><div class="tick">✓</div><h3>Thank you — we’ve got it!</h3><p class="muted">Reference <strong>${data.ref}</strong>. Our team will reply shortly — usually the same business day. A confirmation is on its way to your inbox.</p></div>`;
    } catch (err) {
      toast(err.message, 'error');
      btn && (btn.disabled = false);
    }
  });

  // inquiry form: filter rooms by category
  $$('[data-inquiry]').forEach((f) => {
    const cat = $('[data-cat]', f), sp = $('[data-space]', f);
    const map = { 'Meeting Room': 'meeting', Alcoves: 'alcove', Workstation: 'workstation', Events: 'event' };
    const sync = () => { const t = map[cat.value]; $$('option[data-type]', sp).forEach((o) => { o.hidden = Boolean(t) && o.dataset.type !== t; }); if (sp.selectedOptions[0] && sp.selectedOptions[0].hidden) sp.value = ''; };
    cat.addEventListener('change', sync); sync();
  });

  // ---------- design wizard ----------
  $$('[data-wizard]').forEach((form) => {
    const panels = $$('.wz-panel', form);
    const steps = $$('.wizard-steps li', form);
    const prev = $('[data-wz-prev]', form), next = $('[data-wz-next]', form), submit = $('[data-wz-submit]', form), err = $('[data-wz-error]', form);
    let i = 0;
    const show = (n) => {
      panels.forEach((p, k) => (p.hidden = k !== n));
      steps.forEach((s, k) => { s.classList.toggle('on', k === n); s.classList.toggle('done', k < n); });
      prev.hidden = n === 0; next.hidden = n === panels.length - 1; submit.hidden = n !== panels.length - 1;
      i = n; err.hidden = true;
      form.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    };
    const valid = () => {
      const fields = $$('input,select,textarea', panels[i]).filter((f) => !f.closest('[hidden]'));
      for (const f of fields) if (!f.checkValidity()) { err.textContent = 'Please complete the required fields on this step.'; err.hidden = false; f.reportValidity(); return false; }
      return true;
    };
    next.addEventListener('click', () => { if (valid()) show(i + 1); });
    prev.addEventListener('click', () => show(i - 1));
    form.addEventListener('submit', (e) => { if (!valid()) { e.preventDefault(); e.stopImmediatePropagation(); } else form.dataset.final = '1'; }, true);
    const toggle = (sel, on) => $$(sel, form).forEach((el) => { el.hidden = !on; });
    form.addEventListener('change', (e) => {
      if (e.target.matches('[data-need]')) toggle('[data-redesign]', e.target.value === 'Redesign');
      if (e.target.matches('[data-refs]')) toggle('[data-show-refs]', e.target.value === 'Yes');
      if (e.target.matches('[data-print]')) toggle('[data-printopt]', e.target.value === 'Yes');
      if (e.target.matches('[data-delivery]')) toggle('[data-deliveryopt]', e.target.value.startsWith('Yes'));
    });
    show(0);
  });
})();
