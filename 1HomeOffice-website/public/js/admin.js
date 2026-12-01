/* 1HomeOffice admin — schema-driven JSON editor, media picker, confirmations */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const csrf = window.ONHO.csrf;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  // ---------- confirmations ----------
  document.addEventListener('submit', (e) => {
    const f = e.target;
    const msg = f.dataset.confirm || (e.submitter && e.submitter.dataset.confirm);
    if (msg && !window.confirm(msg)) e.preventDefault();
  }, true);

  // ---------- media picker ----------
  let picker = null, pickCb = null;
  async function openPicker(cb) {
    pickCb = cb;
    if (!picker) {
      picker = h(`<dialog class="picker"><div class="ph"><strong>Media Library</strong><div class="flex"><label class="btn btn-primary btn-sm">Upload<input type="file" multiple accept="image/*,video/mp4" hidden data-up></label><button class="btn btn-ghost btn-sm" type="button" data-x>Close</button></div></div><div class="pb"><div class="media-grid" data-g></div></div></dialog>`);
      document.body.appendChild(picker);
      $('[data-x]', picker).onclick = () => picker.close();
      $('[data-up]', picker).onchange = async (e) => { await uploadFiles(e.target.files); loadPicker(); };
    }
    await loadPicker();
    picker.showModal();
  }
  async function loadPicker() {
    const res = await fetch('/admin/media?format=json', { headers: { Accept: 'application/json' } });
    const { items } = await res.json();
    $('[data-g]', picker).innerHTML = items.length ? items.map((m) => `<figure data-url="${esc(m.url)}">${/video/.test(m.mime) ? `<video src="${esc(m.url)}" muted></video>` : `<img src="${esc(m.url)}" alt="">`}<figcaption>${esc(m.filename)}</figcaption></figure>`).join('') : '<p class="muted">No uploads yet — use Upload above. You can also paste any image URL into the field.</p>';
    $$('figure', picker).forEach((f) => (f.onclick = () => { pickCb && pickCb(f.dataset.url); picker.close(); }));
  }
  async function uploadFiles(files) {
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('files', f));
    const res = await fetch('/admin/media/upload', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' }, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { window.ONHO.toast(data.error || 'Upload failed', 'error'); return []; }
    return data.items || [];
  }

  // ---------- JSON editor ----------
  function fieldHtml(def, val, lookups) {
    const id = 'f' + Math.random().toString(36).slice(2, 9);
    const label = `<span class="lbl">${esc(def.label || def.key)}</span>`;
    const t = def.type || 'text';
    if (t === 'bool') return `<div class="f" data-k="${def.key}" data-t="bool"><label class="check"><input type="checkbox" ${val ? 'checked' : ''}> ${esc(def.label)}</label></div>`;
    if (t === 'textarea' || t === 'md' || t === 'code') return `<label class="f" data-k="${def.key}" data-t="${t}">${label}<textarea class="${t}" rows="${t === 'textarea' ? 3 : 7}">${esc(val)}</textarea>${t === 'md' ? '<span class="help">Markdown: **bold**, - bullet, [link](/url), ## heading</span>' : ''}</label>`;
    if (t === 'lines') return `<label class="f" data-k="${def.key}" data-t="lines">${label}<textarea rows="5">${esc((val || []).join('\n'))}</textarea></label>`;
    if (t === 'number') return `<label class="f" data-k="${def.key}" data-t="number">${label}<input type="number" step="any" value="${val ?? ''}"></label>`;
    if (t === 'color') return `<label class="f" data-k="${def.key}" data-t="color">${label}<span class="flex"><input type="color" value="${esc(val || '#000000')}"><code>${esc(val || '')}</code></span></label>`;
    if (t === 'date') return `<label class="f" data-k="${def.key}" data-t="text">${label}<input type="date" value="${esc(val)}"></label>`;
    if (t === 'datetime') return `<label class="f" data-k="${def.key}" data-t="text">${label}<input type="datetime-local" value="${esc(val)}"></label>`;
    if (t === 'password') return `<label class="f" data-k="${def.key}" data-t="text">${label}<input type="password" autocomplete="new-password"></label>`;
    if (t === 'select') {
      let opts = (def.options || []).map((o) => `<option ${String(o) === String(val ?? '') ? 'selected' : ''}>${esc(o)}</option>`).join('');
      if (def.lookup) opts = `<option value="">${esc(def.blank || '— none —')}</option>` + (lookups[def.key] || []).map((o) => `<option value="${o.id}" ${String(o.id) === String(val ?? '') ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
      return `<label class="f" data-k="${def.key}" data-t="select">${label}<select>${def.lookup ? '' : '<option value=""></option>'}${opts}</select></label>`;
    }
    if (t === 'image') return `<div class="f" data-k="${def.key}" data-t="image">${label}<div class="img-field"><span class="pv" style="background-image:url('${esc(val)}')"></span><input type="text" value="${esc(val)}" placeholder="https://… or choose from library"><button type="button" class="btn btn-ghost btn-xs" data-pick>Library</button><label class="btn btn-ghost btn-xs">Upload<input type="file" hidden accept="image/*,video/mp4" data-upl></label></div></div>`;
    if (t === 'hours') {
      const closed = !val || !val[0];
      return `<div class="f" data-k="${def.key}" data-t="hours">${label}<div class="hours"><input type="time" value="${closed ? '08:00' : esc(val[0])}" ${closed ? 'disabled' : ''}><span>to</span><input type="time" value="${closed ? '20:00' : esc(val[1])}" ${closed ? 'disabled' : ''}><label class="check"><input type="checkbox" data-closed ${closed ? 'checked' : ''}> Closed</label></div></div>`;
    }
    if (t === 'group') return `<div class="f" data-k="${def.key}" data-t="group">${label}<div class="group"><div class="fields">${def.fields.map((f) => fieldHtml(f, (val || {})[f.key], lookups)).join('')}</div></div></div>`;
    if (t === 'list' || t === 'images') {
      const sub = t === 'images' ? [{ key: 'src', label: 'Image', type: 'image' }] : def.fields;
      const items = (val || []).map((v) => (t === 'images' ? { src: v } : v));
      return `<div class="f" data-k="${def.key}" data-t="${t}" data-item-label="${esc(def.itemLabel || (t === 'images' ? 'src' : ''))}">${label}<div class="list"><div class="lh"><span class="small muted">${items.length} item${items.length === 1 ? '' : 's'}</span><button type="button" class="btn btn-ghost btn-xs" data-add>+ Add</button></div><div class="list-items">${items.map((v, i) => itemHtml(sub, v, def, lookups, i)).join('')}</div><template>${itemHtml(sub, {}, def, lookups, -1)}</template></div></div>`;
    }
    return `<label class="f" data-k="${def.key}" data-t="text">${label}<input type="${t === 'url' ? 'text' : 'text'}" value="${esc(val)}" ${def.required ? 'required' : ''}></label>`;
  }
  function itemHtml(sub, v, def, lookups, i) {
    const lbl = def.itemLabel && v ? v[def.itemLabel] : '';
    return `<div class="list-item ${i >= 0 && i < 999 && (def._many || false) ? 'collapsed' : ''}"><div class="ih"><span class="lbl">${esc(lbl || (i >= 0 ? 'Item ' + (i + 1) : 'New item'))}</span><button type="button" data-up title="Move up">↑</button><button type="button" data-down title="Move down">↓</button><button type="button" data-dup title="Duplicate">⧉</button><button type="button" data-del title="Remove">✕</button></div><div class="fields">${sub.map((f) => fieldHtml(f, (v || {})[f.key], lookups)).join('')}</div></div>`;
  }

  function readFields(container) {
    const out = {};
    $$(':scope > .f', container).forEach((f) => {
      const k = f.dataset.k, t = f.dataset.t;
      if (t === 'bool') out[k] = $('input', f).checked;
      else if (t === 'number') { const v = $('input', f).value; out[k] = v === '' ? null : Number(v); }
      else if (t === 'lines') out[k] = $('textarea', f).value.split('\n').map((x) => x.trim()).filter(Boolean);
      else if (t === 'textarea' || t === 'md' || t === 'code') out[k] = $('textarea', f).value;
      else if (t === 'select') out[k] = $('select', f).value;
      else if (t === 'color') out[k] = $('input[type=color]', f).value;
      else if (t === 'image') out[k] = $('input[type=text]', f).value.trim();
      else if (t === 'hours') out[k] = $('[data-closed]', f).checked ? null : $$('input[type=time]', f).map((x) => x.value);
      else if (t === 'group') out[k] = readFields($('.group > .fields', f));
      else if (t === 'list' || t === 'images') {
        const items = $$(':scope > .list > .list-items > .list-item', f).map((it) => readFields($(':scope > .fields', it)));
        out[k] = t === 'images' ? items.map((x) => x.src).filter(Boolean) : items;
      } else out[k] = $('input', f).value;
    });
    return out;
  }

  function bind(root) {
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const item = b.closest('.list-item');
      if (b.matches('[data-add]')) {
        const list = b.closest('.list');
        const tpl = $(':scope > template', list);
        const node = tpl.content.firstElementChild.cloneNode(true);
        $(':scope > .list-items', list).appendChild(node);
        node.scrollIntoView({ block: 'nearest' });
        const first = $('input,textarea', node); first && first.focus();
      } else if (b.matches('[data-del]') && item) { if (confirm('Remove this item?')) item.remove(); }
      else if (b.matches('[data-up]') && item && item.previousElementSibling) item.parentNode.insertBefore(item, item.previousElementSibling);
      else if (b.matches('[data-down]') && item && item.nextElementSibling) item.parentNode.insertBefore(item.nextElementSibling, item);
      else if (b.matches('[data-dup]') && item) {
        const clone = item.cloneNode(true);
        $$('input,textarea,select', item).forEach((src, i) => { const dst = $$('input,textarea,select', clone)[i]; if (src.type === 'checkbox') dst.checked = src.checked; else dst.value = src.value; });
        item.after(clone);
      } else if (b.matches('[data-pick]')) {
        const fld = b.closest('.img-field');
        openPicker((url) => { $('input[type=text]', fld).value = url; $('.pv', fld).style.backgroundImage = `url('${url}')`; });
      } else return;
      e.preventDefault();
    });
    root.addEventListener('click', (e) => {
      const ih = e.target.closest('.ih');
      if (ih && !e.target.closest('button')) ih.parentElement.classList.toggle('collapsed');
    });
    root.addEventListener('change', async (e) => {
      if (e.target.matches('[data-upl]')) {
        const fld = e.target.closest('.img-field');
        const items = await uploadFiles(e.target.files);
        if (items[0]) { $('input[type=text]', fld).value = items[0].url; $('.pv', fld).style.backgroundImage = `url('${items[0].url}')`; }
      }
      if (e.target.matches('[data-closed]')) $$('input[type=time]', e.target.closest('.hours')).forEach((x) => (x.disabled = e.target.checked));
      if (e.target.matches('input[type=color]')) e.target.nextElementSibling.textContent = e.target.value;
    });
    root.addEventListener('input', (e) => {
      if (e.target.matches('.img-field input[type=text]')) e.target.closest('.img-field').querySelector('.pv').style.backgroundImage = `url('${e.target.value}')`;
      const item = e.target.closest('.list-item');
      if (item) {
        const f = item.closest('[data-item-label]');
        const key = f && f.dataset.itemLabel;
        if (key) { const src = $(`:scope > .fields > [data-k="${key}"] input, :scope > .fields > [data-k="${key}"] textarea`, item); if (src && src === e.target) $(':scope > .ih .lbl', item).textContent = e.target.value || 'Item'; }
      }
    });
  }

  $$('[data-je]').forEach((wrap) => {
    const schema = JSON.parse($('script[data-schema]', wrap).textContent);
    const value = JSON.parse($('script[data-value]', wrap).textContent || '{}') || {};
    const lookups = $('script[data-lookups]', wrap) ? JSON.parse($('script[data-lookups]', wrap).textContent) : {};
    const host = $('[data-je-fields]', wrap);
    host.innerHTML = schema.map((f) => fieldHtml(f, value[f.key], lookups)).join('');
    // collapse long lists by default
    $$('.list-items', host).forEach((l) => { const items = $$(':scope > .list-item', l); if (items.length > 4) items.forEach((i) => i.classList.add('collapsed')); });
    bind(host);
    const form = wrap.closest('form');
    form.addEventListener('submit', (e) => {
      const data = readFields(host);
      const missing = schema.find((f) => f.required && (data[f.key] === '' || data[f.key] == null));
      if (missing) { e.preventDefault(); window.ONHO.toast(`${missing.label} is required.`, 'error'); return; }
      $('input[name=__json]', form).value = JSON.stringify(data);
    });
  });

  // simple media library page uploads
  const lib = $('[data-media-upload]');
  if (lib) lib.addEventListener('change', async (e) => { await uploadFiles(e.target.files); location.reload(); });

  // bulk select
  const all = $('[data-check-all]');
  if (all) all.addEventListener('change', () => $$('input[name=ids]').forEach((c) => (c.checked = all.checked)));

  // copy to clipboard
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) { navigator.clipboard.writeText(c.dataset.copy); window.ONHO.toast('Copied: ' + c.dataset.copy); }
  });
})();
