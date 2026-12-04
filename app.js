(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SQFT = 10.7639;
const TYPES = ['Granite', 'Quartzite', 'Marble', 'Dolomite', 'Limestone', 'Soapstone', 'Travertine', 'Onyx', 'Other'];
const FIN = ['Polished', 'Honed', 'Leathered', 'Brushed', 'Flamed', 'Other'];
const THK = ['2 cm', '3 cm', '1.2 cm', 'Other'];
const CUR = ['USD', 'EUR', 'BRL'];
const PM = { m2: 'per m²', sqft: 'per sq ft', bundle: 'per bundle', slab: 'per slab' };
const ST = { considering: 'Considering', shortlist: 'Shortlist', buy: 'Buy', pass: 'Pass', purchased: 'Purchased' };
const DEF = ['Fissures', 'Cracks', 'Pits', 'Resin heavy', 'Mesh back', 'Color variation', 'Off-size', 'Chips', 'Rust spots', 'Uneven polish', 'Bowed'];
const DAILY = { id: '', name: 'Day-to-day', cur: 'USD', rate: 1, dim: 'in', pmode: 'sqft' };

let bundles = [], trips = [], cur = '*', edit = null, photoBusy = 0, cmp = new Set(), editingTrip = null, cfCb = null;
const edAdded = new Set();          // photos added in the open editor and not saved yet
let queue = [];                     // Drive jobs waiting: {id, kind:'photo'|'sheet', bundleId, photoId, at, tries, err}
const syncMeta = new Map();         // bundleId -> {id:'b:'+bundleId, folder, photos:{photoId: driveFileId}}
const meta = { sync: { id: 'sync' }, sheets: { id: 'sheets', byDay: {} }, mode: { id: 'mode', role: 'owner' } };
let syncing = false, syncProg = '', lastErr = '';
// View-only phones read someone else's shared notebook and never change it.
// meta.mode = {role:'viewer', owner, pulled, modified, photos:{photoId: driveFileId}, sheets, today, root, missing}
const isSales = () => meta.mode.role === 'sales';                       // passcode view: no Google account
const salesLite = () => isSales() && !meta.mode.full;                   // older limited passcode view: no prices
const isViewer = () => meta.mode.role === 'viewer' || isSales();         // any read-only phone
const urls = new Map();             // photoId -> object URL

const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const toast = (m, act, fn) => {
  const t = $('toast'), a = $('toastAct');
  $('toastMsg').textContent = m; t.style.display = 'flex';
  a.style.display = act ? '' : 'none'; a.textContent = act || ''; a.onclick = fn || null;
  clearTimeout(toast.t); if (!act) toast.t = setTimeout(() => t.style.display = 'none', 3600);
};
const tripOf = id => trips.find(t => t.id === id) || DAILY;
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const usd = n => n ? '$' + Math.round(n).toLocaleString('en-US') : '—';
const usd2 = n => n ? '$' + n.toFixed(2) : '—';
const fmt = n => n ? Math.round(n).toLocaleString('en-US') : '—';
const opts = (sel, arr, lab) => { sel.innerHTML = arr.map(v => `<option value="${esc(v)}">${esc(lab ? lab[v] : v)}</option>`).join(''); };
const today = () => new Date().toLocaleDateString('en-CA');
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(t).toLocaleDateString(); };

/* ---------- photos on the device ---------- */
// On a view-only phone, a photo that isn't cached yet is downloaded from the owner's Drive and kept
// on the phone, so it still shows offline.
const phLoads = new Map();
async function phUrl(id) {
  if (urls.has(id)) return urls.get(id);
  if (phLoads.has(id)) return phLoads.get(id);
  const p = (async () => {
    let r = await DB.get('photos', id).catch(() => null);
    if (!r?.blob && isSales()) {
      if (!meta.mode.photos?.[id]) return phMiss(id, 'Not in Drive yet');
      if (!navigator.onLine) return '';
      try { r = { id, blob: await salesPhoto(id), created: Date.now() }; await DB.put('photos', r); } catch (e) { return phMiss(id, 'Didn’t load: ' + (e.code === 'offline' ? salesFail(e) : e.message)); }
    } else if (!r?.blob && isViewer()) {
      const did = meta.mode.photos?.[id];
      if (!did) return phMiss(id, 'Not in Drive yet');
      if (!Drive.token() || !navigator.onLine) return '';
      try { r = { id, blob: await Drive.download(did), created: Date.now() }; await DB.put('photos', r); } catch (e) { return phMiss(id, 'Didn’t load: ' + (e.message || e)); }
    }
    if (!r?.blob) return '';
    const u = URL.createObjectURL(r.blob); urls.set(id, u); return u;
  })();
  phLoads.set(id, p);
  try { return await p; } finally { phLoads.delete(id); }
}
const imgTag = (id, extra = '') => `<img data-ph="${esc(id)}"${urls.has(id) ? ` src="${urls.get(id)}"` : ''} ${extra}>`;
// Why a view-only phone couldn't show a photo, so it says so instead of leaving a blank space.
const phWhy = new Map();
function phMiss(id, why) { phWhy.set(id, why); console.warn('Photo', id, why); return ''; }
function hydrate(root) {
  root.querySelectorAll('img[data-ph]:not([src])').forEach(async im => {
    const id = im.dataset.ph, u = await phUrl(id);
    if (u) { im.src = u; phWhy.delete(id); return; }
    const why = phWhy.get(id);
    if (why && im.isConnected) { const d = document.createElement('span'); d.className = 'phmiss'; d.textContent = 'Photo ' + why.charAt(0).toLowerCase() + why.slice(1); im.replaceWith(d); }
  });
}
async function bigPhoto(id) { const u = await phUrl(id); if (u) { $('lbImg').src = u; $('lb').classList.add('on'); } }

/* ---------- numbers ---------- */
/* ---------- exchange rates ----------
   meta.fx = {rates: {EUR: 1.099, BRL: 0.1684}, date, source, at} — USD value of 1 unit, from the
   European Central Bank's daily reference rates (Frankfurter), with open.er-api.com as a fallback. */
const FX_MAX_AGE = 3 * 3600e3;
const fxRate = c => c === 'USD' ? 1 : num(meta.fx?.rates?.[c]);
const autoRate = t => t.cur !== 'USD' && t.auto !== false;   // trips update automatically unless you typed a rate
const fmtRate = r => r ? String(+(+r).toPrecision(4)) : '';
const fxWhen = () => meta.fx?.date ? new Date(meta.fx.date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
async function fetchRates() {
  const want = CUR.filter(c => c !== 'USD');
  const invert = src => Object.fromEntries(want.filter(c => src?.[c] > 0).map(c => [c, +(1 / src[c]).toFixed(6)]));
  try {
    const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${want.join(',')}`);
    if (r.ok) { const d = await r.json(); const rates = invert(d.rates); if (Object.keys(rates).length) return { rates, date: d.date, source: 'European Central Bank' }; }
  } catch {}
  const r = await fetch('https://open.er-api.com/v6/latest/USD');
  const d = await r.json();
  if (d.result !== 'success') throw new Error('No exchange rates available');
  return { rates: invert(d.rates), date: new Date(d.time_last_update_unix * 1000).toISOString().slice(0, 10), source: 'ExchangeRate-API' };
}
async function refreshRates(force) {
  if (refreshRates.busy || !navigator.onLine || isViewer()) return;   // view-only phones use the owner's rates
  if (!force && meta.fx?.at && Date.now() - meta.fx.at < FX_MAX_AGE) return;
  refreshRates.busy = true;
  try {
    const old = meta.fx?.rates || {}, fx = await fetchRates();
    meta.fx = { id: 'fx', ...fx, at: Date.now() }; await DB.put('meta', meta.fx);
    const moved = new Set(Object.keys(fx.rates).filter(c => fx.rates[c] !== old[c]));
    const affected = new Set();
    for (const t of trips) if (autoRate(t) && fx.rates[t.cur] && fx.rates[t.cur] !== t.rate) {
      t.rate = fx.rates[t.cur]; await DB.put('trips', t); affected.add(t.id);
    }
    // Bundles priced in a currency other than their trip's use the live rate directly.
    for (const b of bundles) if (b.cur !== 'USD' && b.cur !== tripOf(b.tripId).cur && moved.has(b.cur)) affected.add(b.tripId || '');
    if (affected.size && bundles.some(b => affected.has(b.tripId || ''))) {
      for (const tid of affected) await enqueueTripSheet(tid);
      await enqueueSnapshot(); setSync(); kick();
    }
    render(); if ($('tp').classList.contains('on')) { tpRender(); tFxNote(); } if (edit) edCalc();
  } catch {} finally { refreshRates.busy = false; }
}

function calc(b) {
  const t = tripOf(b.tripId);
  const rate = b.cur === 'USD' ? 1 : b.cur === t.cur ? (num(t.rate) || fxRate(t.cur)) : fxRate(b.cur);
  const L = num(b.len), W = num(b.wid), n = num(b.slabs);
  const slabM2 = b.dim === 'in' ? L * W / 1550.0031 : L * W / 10000;
  const m2 = slabM2 * n, sqft = m2 * SQFT, p = num(b.price);
  let local = 0;
  if (b.pmode === 'm2') local = p * m2; else if (b.pmode === 'sqft') local = p * sqft; else if (b.pmode === 'bundle') local = p; else if (b.pmode === 'slab') local = p * n;
  const total = local * rate;
  return { m2, sqft, local, total, psf: sqft ? total / sqft : 0, rate, rateKnown: !!rate };
}
const stars = q => q ? '★'.repeat(q) + '☆'.repeat(5 - q) : '';

function visible() {
  const q = $('q').value.trim().toLowerCase(), fs = $('fStatus').value;
  const r = bundles.filter(b => (cur === '*' || (b.tripId || '') === cur) && (!fs || b.status === fs) && (!q || [b.material, b.supplier, b.bundle, b.block, b.location, b.type, b.notes].join(' ').toLowerCase().includes(q)));
  const s = $('sort').value, c = new Map(r.map(b => [b.id, calc(b)]));
  const by = {
    new: (a, b) => (b.updated || 0) - (a.updated || 0), quality: (a, b) => (b.quality || 0) - (a.quality || 0),
    cheap: (a, b) => (c.get(a.id).psf || 1e9) - (c.get(b.id).psf || 1e9), total: (a, b) => c.get(b.id).total - c.get(a.id).total, area: (a, b) => c.get(b.id).sqft - c.get(a.id).sqft,
  };
  return r.sort(by[s]);
}

const queuedPhotos = () => new Set(queue.filter(j => j.kind === 'photo').map(j => j.photoId));
function driveNote(b, qp) {
  const ph = b.photos || [];
  if (!ph.length || !Drive.configured()) return '';
  const n = ph.filter(p => qp.has(p)).length;
  if (n) return ` · ${n} not in Drive yet`;
  const sm = syncMeta.get(b.id);
  return ph.every(p => sm?.photos?.[p]) ? ' · Drive ✓' : '';
}

function render() {
  const all = [{ id: '*', name: 'All' }, ...(salesLite() && !bundles.some(b => !b.tripId) ? [] : [DAILY]), ...trips];
  $('trips').innerHTML = all.map(t => `<button class="chip" data-trip="${esc(t.id)}" aria-pressed="${cur === t.id}">${esc(t.name)}</button>`).join('');
  const v = visible(), qp = queuedPhotos();
  const pick = v.filter(b => b.status === 'buy' || b.status === 'shortlist');
  const buy = v.filter(b => b.status === 'buy').map(calc);
  if (salesLite()) return renderSales(v);
  $('stats').innerHTML = `<div><b>${v.length}</b><span>bundles shown</span></div><div><b>${pick.length}</b><span>shortlist + buy</span></div>
    <div><b>${fmt(buy.reduce((a, c) => a + c.sqft, 0))}</b><span>sq ft marked buy</span></div><div><b>${usd(buy.reduce((a, c) => a + c.total, 0))}</b><span>USD marked buy</span></div>`;
  $('grid').innerHTML = v.map(b => {
    const c = calc(b), ph = (b.photos || [])[0], n = (b.photos || []).length;
    return `<article class="card" data-id="${esc(b.id)}" tabindex="0">
    <div class="ph">${ph ? imgTag(ph, 'alt="" loading="lazy"') : 'No photo yet'}</div>
    <button class="cmp" data-cmp="${esc(b.id)}" aria-pressed="${cmp.has(b.id)}" aria-label="Add to compare">${cmp.has(b.id) ? '✓' : '⇆'}</button>
    <div class="tagstrip"><span>${esc(b.bundle ? 'Bundle ' + b.bundle : 'No bundle #')}</span><span>${esc(b.slabs || '?')} slabs</span></div>
    <div class="bd"><div style="display:flex;justify-content:space-between;gap:8px;align-items:start"><h3>${esc(b.material || 'Unnamed')}</h3><span class="pill s-${esc(b.status)}">${esc(ST[b.status] || '')}</span></div>
    <div class="meta">${esc([b.type, b.thick, b.finish].filter(Boolean).join(' · '))}</div>
    <div class="meta">${esc([b.supplier, b.location].filter(Boolean).join(' — '))}</div>
    ${sizeLine(b) ? `<div class="meta">${sizeLine(b)}</div>` : ''}
    ${priceLine(b, c) ? `<div class="meta">${priceLine(b, c)}</div>` : ''}
    <div class="nums"><span><b>${fmt(c.sqft)}</b> sq ft${c.m2 && (b.dim === 'cm' || b.pmode === 'm2') ? ` <span class="meta">(${c.m2.toFixed(1)} m²)</span>` : ''}</span><span><b>${usd2(c.psf)}</b>/sq ft</span><span><b>${usd(c.total)}</b></span></div>
    <div style="display:flex;justify-content:space-between;gap:8px"><span class="stars" aria-label="Quality ${b.quality || 0} of 5">${stars(b.quality)}</span><span class="meta">${n} photo${n === 1 ? '' : 's'}${(b.defects || []).length ? ' · ' + b.defects.length + ' flag' + (b.defects.length === 1 ? '' : 's') : ''}${driveNote(b, qp)}</span></div></div></article>`;
  }).join('');
  hydrate($('grid'));
  const e = $('empty'); e.style.display = v.length ? 'none' : 'block';
  e.innerHTML = bundles.length ? 'No bundles match these filters.' : isViewer() ? 'Nothing here yet. The shared notebook appears once you’re connected to Google and the owner has synced.' : 'No bundles yet. Tap <b>+ Bundle</b> at the yard, snap the photos, and fill in what you see. Everything saves on this phone, with or without signal.';
  $('cmpBar').style.display = cmp.size ? 'flex' : 'none'; $('cmpGo').textContent = `Compare ${cmp.size} bundle${cmp.size === 1 ? '' : 's'}`;
}

/* ---------- editor ---------- */
function seg(el, map, key) { el.innerHTML = Object.entries(map).map(([k, l]) => `<button type="button" data-v="${esc(k)}" aria-pressed="${String(edit[key]) === k}">${esc(l)}</button>`).join(''); }
function edRender() {
  seg($('u_dim'), { cm: 'cm', in: 'inches' }, 'dim');
  seg($('u_q'), { 1: '1 Poor', 2: '2', 3: '3 OK', 4: '4', 5: '5 A-grade' }, 'quality');
  seg($('u_st'), ST, 'status');
  $('u_def').innerHTML = DEF.map(d => `<button type="button" data-d="${esc(d)}" aria-pressed="${(edit.defects || []).includes(d)}">${esc(d)}</button>`).join('');
  $('phs').innerHTML = (edit.photos || []).map((p, i) => `<figure>${imgTag(p, `data-big="${esc(p)}" alt="Photo ${i + 1}"`)}
    <div class="x">${i ? `<button type="button" data-cover="${i}">Cover</button>` : '<span></span>'}<button type="button" data-rm="${i}">Remove</button></div></figure>`).join('') +
    `<div class="addph" id="addph" role="button" tabindex="0">${photoBusy ? 'Saving ' + photoBusy + '…' : '+ Add photos'}</div>`;
  hydrate($('phs'));
  edCalc();
}
// Live conversions shown under the size and price inputs: cm → inches, m² → sq ft, foreign currency → USD.
const f1 = n => (+n.toFixed(1)).toLocaleString('en-US');
const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Card / compare lines. Slab size always ends in inches; price shows as entered, then in USD.
function sizeLine(b) {
  const L = num(b.len), W = num(b.wid);
  if (!L || !W) return '';
  return b.dim === 'cm' ? `${f1(L)} × ${f1(W)} cm · <b>${f1(L / 2.54)} × ${f1(W / 2.54)} in</b>` : `<b>${f1(L)} × ${f1(W)} in</b>`;
}
function priceLine(b, c) {
  const p = num(b.price), per = esc(PM[b.pmode] || '');
  if (!p) return '';
  const orig = `${p.toLocaleString('en-US')} ${esc(b.cur)} ${per}`;
  if (b.cur === 'USD') return b.pmode === 'm2' ? `${orig} = <b>${money(p / SQFT)} per sq ft</b>` : '';
  return c.rate ? `${orig} ≈ <b>${money(p * c.rate)} ${per}</b>` : `${orig} · no rate set`;
}
function convHints(c) {
  const L = num(edit.len), W = num(edit.wid), p = num(edit.price);
  let size = '';
  if (edit.dim === 'cm' && (L || W)) {
    size = L && W ? `<b>${f1(L / 2.54)} × ${f1(W / 2.54)} in</b> per slab · ${(L * W / 1e4).toFixed(2)} m² = <b>${f1(L * W / 1e4 * SQFT)} sq ft</b> each`
      : `<b>${f1((L || W) / 2.54)} in</b>`;
  }
  let price = '';
  if (p && (edit.cur !== 'USD' || edit.pmode === 'm2')) {
    if (!c.rate) price = `Set a ${esc(edit.cur)}→USD rate on the trip to see this in USD.`;
    else {
      const usdEach = p * c.rate, inUsd = edit.cur !== 'USD';
      price = edit.pmode === 'm2'
        ? (inUsd ? `<b>${money(usdEach)} per m²</b> · ` : '') + `<b>${money(usdEach / SQFT)} per sq ft</b>`
        : `<b>${money(usdEach)} ${esc(PM[edit.pmode] || '')}</b>`;
      if (inUsd) price = '≈ ' + price + ` <span class="note">at ${fmtRate(c.rate)}</span>`;
    }
  }
  $('convSize').innerHTML = size; $('convSize').hidden = !size;
  $('convPrice').innerHTML = price; $('convPrice').hidden = !price;
}
function edCalc() {
  readForm(); const c = calc(edit), t = tripOf(edit.tripId);
  convHints(c);
  $('calc').innerHTML = `<div><b>${c.m2 ? c.m2.toFixed(2) : '—'}</b><span>m² total</span></div><div><b>${fmt(c.sqft)}</b><span>sq ft total</span></div>
   <div><b>${usd2(c.psf)}</b><span>USD per sq ft</span></div><div><b>${c.local ? Math.round(c.local).toLocaleString('en-US') + ' ' + esc(edit.cur) : '—'}</b><span>bundle cost</span></div>
   <div><b>${usd(c.total)}</b><span>bundle in USD</span></div><div><b>${esc(edit.cur === 'USD' ? '—' : fmtRate(c.rate) || 'set rate')}</b><span>${esc(edit.cur)}→USD rate${edit.cur !== 'USD' && (edit.cur !== t.cur || autoRate(t)) && meta.fx ? ' · live ' + esc(fxWhen()) : ''}</span></div>`;
}
const F = ['material', 'type', 'supplier', 'location', 'bundle', 'block', 'finish', 'thick', 'len', 'wid', 'slabs', 'price', 'cur', 'pmode', 'notes', 'tripId'];
const fid = k => k === 'tripId' ? 'f_trip' : 'f_' + k;
function readForm() { for (const k of F) edit[k] = $(fid(k)).value; }
// New bundles go to the trip whose chip you're viewing; on "All", to the most recently added trip.
const newestTrip = () => trips.reduce((a, t) => (!a || (t.created || 0) >= (a.created || 0) ? t : a), null) || DAILY;
function openEd(b) {
  if (!b && isViewer()) return;
  const t = cur === '*' ? newestTrip() : tripOf(cur);
  edit = b ? structuredClone(b) : { id: null, tripId: t.id, cur: t.cur, dim: t.dim, pmode: t.pmode, status: 'considering', quality: 0, defects: [], photos: [], type: 'Quartzite', finish: 'Polished', thick: '3 cm' };
  edAdded.clear();
  $('edT').textContent = isViewer() ? 'Bundle' : b ? 'Edit bundle' : 'New bundle'; $('edDel').style.display = b ? '' : 'none';
  $('edClose').textContent = isViewer() ? 'Close' : 'Cancel';
  $('f_trip').innerHTML = [DAILY, ...trips].map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  for (const k of F) $(fid(k)).value = edit[k] ?? '';
  // View only: fields can be read and scrolled but not changed.
  for (const el of $('ed').querySelectorAll('.fields input, .fields textarea')) el.readOnly = isViewer();
  for (const el of $('ed').querySelectorAll('.fields select')) el.disabled = isViewer();
  edRender(); $('ed').classList.add('on'); $('ed').firstElementChild.scrollTop = 0;
}
async function closeEd(saved) {
  stopDictation();
  $('ed').classList.remove('on');
  if (!saved) for (const p of edAdded) await dropPhoto(p);
  edAdded.clear(); edit = null;
}
async function save() {
  if (isViewer()) return;
  if (photoBusy) return toast('Wait for photos to finish saving.');
  readForm();
  const id = edit.id || newId('b'), old = bundles.find(b => b.id === id);
  const body = { ...edit, id, updated: Date.now(), created: edit.created || Date.now() };
  $('edSave').disabled = true;
  try {
    await DB.put('bundles', body);
    bundles = old ? bundles.map(b => b.id === id ? body : b) : [...bundles, body];
    for (const p of old?.photos || []) if (!body.photos.includes(p)) await dropPhoto(p);
    await enqueuePhotos(body); await enqueueTripSheet(body.tripId);
    if (old && (old.tripId || '') !== (body.tripId || '')) await enqueueTripSheet(old.tripId);   // moved out of a trip
    await enqueueSnapshot();
    await closeEd(true); toast('Saved on this device'); askPersist(); render(); setSync(); kick();
  } catch (e) {
    toast(e?.name === 'QuotaExceededError' ? 'This device is out of storage space. Delete old bundles or photos, then save again.' : 'Save failed: ' + (e?.message || e) + '. Your entry is still open.');
  } finally { $('edSave').disabled = false; }
}
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file); const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', .82));
  } catch { return file; }
}
async function addPhotos(files) {
  if (isViewer()) return;
  for (const f of files) {
    photoBusy++; edRender();
    try {
      const blob = await shrink(f), id = newId('p');
      await DB.put('photos', { id, blob, created: Date.now() });
      edAdded.add(id);
      if (edit) edit.photos = [...(edit.photos || []), id];
    } catch (e) { toast(e?.name === 'QuotaExceededError' ? 'This device is out of storage space for photos.' : 'A photo could not be saved. Try adding it again.'); }
    finally { photoBusy--; if (edit) edRender(); }
  }
}

/* ---------- trips ---------- */
function tpRender() {
  if (salesLite()) { $('tpList').innerHTML = trips.map(t => `<div style="border-bottom:1px solid var(--line);padding:10px 0"><b>${esc(t.name)}</b> <span class="note">· ${bundles.filter(b => b.tripId === t.id).length} bundles</span></div>`).join('') || '<p class="note">No trips yet.</p>'; return; }
  $('tpList').innerHTML = trips.length ? trips.map(t => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--line);padding:10px 0">
   <div><b>${esc(t.name)}</b><div class="note">${esc(t.cur)}${t.cur === 'USD' ? '' : ` · 1 ${esc(t.cur)} = $${esc(fmtRate(t.rate) || '?')} · ${autoRate(t) ? 'auto-updated' + (meta.fx ? ' ' + esc(fxWhen()) : '') : 'fixed rate'}`} · ${esc(t.dim)} · ${esc(PM[t.pmode] || '')}</div></div>
   <button data-et="${esc(t.id)}">Edit</button></div>`).join('') : '<p class="note">No trips yet. "Day-to-day" (USD, inches, per sq ft) is always there.</p>';
}
// Trip form: the rate box follows the live rate while "auto" is ticked; typing a rate unticks it.
function tFxNote() {
  const c = $('t_cur').value, usdTrip = c === 'USD', live = fxRate(c), auto = $('t_auto').checked;
  $('t_autoRow').style.display = usdTrip ? 'none' : '';
  $('t_rate').disabled = usdTrip;
  if (usdTrip) { $('t_rate').value = 1; return; }
  if (auto && live) $('t_rate').value = fmtRate(live);
  $('t_fx').textContent = live
    ? `Today's rate: 1 ${c} = $${fmtRate(live)} (${meta.fx.source}, ${fxWhen()}).` + (auto ? ' Updates on its own when the app is online.' : ' Your rate stays fixed.')
    : navigator.onLine ? 'Getting today’s rate…' : 'Offline: enter a rate for now. It updates when you’re back online.';
  if (!live) refreshRates(true).then(() => { if (fxRate(c) && $('t_cur').value === c) tFxNote(); });
}
function tForm(t) {
  editingTrip = t?.id || null; $('t_name').value = t?.name || ''; $('t_cur').value = t?.cur || 'EUR'; $('t_rate').value = fmtRate(t?.rate);
  $('t_dim').value = t?.dim || 'cm'; $('t_pmode').value = t?.pmode || 'm2'; $('t_auto').checked = t ? t.auto !== false : true;
  tFxNote();
}
async function saveTrip() {
  if (isViewer()) return;
  const name = $('t_name').value.trim(); if (!name) return toast('Give the trip a name.');
  const c = $('t_cur').value, auto = c !== 'USD' && $('t_auto').checked;
  const rate = c === 'USD' ? 1 : (auto && fxRate(c)) || num($('t_rate').value);
  if (!rate) return toast(navigator.onLine ? 'Enter the exchange rate to USD.' : 'Offline: enter the exchange rate for now. It updates when you’re back online.');
  const id = editingTrip || newId('t'), old = trips.find(t => t.id === id);
  const t = { id, name, cur: c, rate, auto, dim: $('t_dim').value, pmode: $('t_pmode').value, created: old?.created || Date.now() };
  try {
    await DB.put('trips', t);
    trips = (old ? trips.map(x => x.id === id ? t : x) : [...trips, t]).sort((a, b) => (a.created || 0) - (b.created || 0));
    await enqueueTripSheet(id); await enqueueSnapshot(); tForm(); tpRender(); render(); setSync(); kick(); toast('Trip saved');
  } catch (e) { toast('Trip save failed: ' + (e?.message || e)); }
}

/* ---------- compare / csv ---------- */
function compare() {
  const list = bundles.filter(b => cmp.has(b.id)), cs = list.map(calc);
  const row = (l, f) => `<tr><th>${l}</th>${list.map((b, i) => `<td>${f(b, cs[i])}</td>`).join('')}</tr>`;
  if (salesLite()) {
    $('cpBody').innerHTML = `<table><tbody>${row('Photo', b => b.photos?.[0] ? imgTag(b.photos[0], `alt="" data-big="${esc(b.photos[0])}"`) : '—')}
     ${row('Material', b => `<b>${esc(b.material)}</b>`)}${row('Finish', b => esc([b.thick, b.finish].filter(Boolean).join(' · ')) || '—')}
     ${row('Slabs × size', b => `${esc(b.slabs || '?')} slabs<br>${sizeLine(b) || '—'}`)}${row('Sq ft', (b, c) => fmt(c.sqft))}
     ${row('Notes', b => esc(b.notes) || '—')}${row('Decision', b => `<span class="pill s-${esc(b.status)}">${esc(ST[b.status])}</span>`)}</tbody></table>`;
    hydrate($('cpBody')); $('cp').classList.add('on'); return;
  }
  $('cpBody').innerHTML = `<table><tbody>${row('Photo', b => b.photos?.[0] ? imgTag(b.photos[0], `alt="" data-big="${esc(b.photos[0])}"`) : '—')}
   ${row('Material', b => `<b>${esc(b.material)}</b>`)}${row('Supplier', b => esc(b.supplier))}${row('Bundle #', b => esc(b.bundle))}
   ${row('Type · finish', b => esc([b.type, b.thick, b.finish].filter(Boolean).join(' · ')))}
   ${row('Slabs × size', b => `${esc(b.slabs || '?')} slabs<br>${sizeLine(b) || '—'}`)}${row('Sq ft', (b, c) => fmt(c.sqft) + (c.m2 ? ` <span class="note">(${c.m2.toFixed(1)} m²)</span>` : ''))}
   ${row('Price', (b, c) => priceLine(b, c) || (num(b.price) ? `${money(num(b.price))} ${esc(PM[b.pmode] || '')}` : '—'))}
   ${row('USD / sq ft', (b, c) => usd2(c.psf))}${row('Bundle USD', (b, c) => usd(c.total))}${row('Quality', b => `<span class="stars">${stars(b.quality)}</span>`)}
   ${row('Flags', b => esc((b.defects || []).join(', ')) || '—')}${row('Notes', b => esc(b.notes) || '—')}${row('Decision', b => `<span class="pill s-${esc(b.status)}">${esc(ST[b.status])}</span>`)}</tbody></table>`;
  hydrate($('cpBody'));
  $('cp').classList.add('on');
}
const SHEET_FORMAT = 3;   // 1: locked sheets · 2: + Length (in), Width (in) · 3: renamed to Block & Bundle
const APP_NAME = 'Block & Bundle';
const toIn = (v, dim) => num(v) ? +(dim === 'cm' ? num(v) / 2.54 : num(v)).toFixed(1) : '';
function csvText(list) {
  const h = ['Trip', 'Material', 'Type', 'Supplier', 'Location', 'Bundle', 'Block', 'Finish', 'Thickness', 'Slabs', 'Length', 'Width', 'Unit', 'Length (in)', 'Width (in)', 'Sq ft', 'Price', 'Currency', 'Price per', 'Bundle USD', 'USD per sq ft', 'Quality', 'Defects', 'Status', 'Notes', 'Photos in Drive', 'Photo count', 'Updated'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = list.map(b => {
    const c = calc(b), f = syncMeta.get(b.id)?.folder;
    return [tripOf(b.tripId).name, b.material, b.type, b.supplier, b.location, b.bundle, b.block, b.finish, b.thick, b.slabs, b.len, b.wid, b.dim, toIn(b.len, b.dim), toIn(b.wid, b.dim), c.sqft.toFixed(1), b.price, b.cur, PM[b.pmode], c.total.toFixed(2), c.psf.toFixed(2), b.quality, (b.defects || []).join('; '), ST[b.status], b.notes, f ? 'https://drive.google.com/drive/folders/' + f : '', (b.photos || []).length, b.updated ? new Date(b.updated).toISOString().slice(0, 16).replace('T', ' ') : ''].map(q).join(',');
  });
  return { text: [h.map(q).join(','), ...rows].join('\n'), n: rows.length };
}
async function csv() {
  const { text, n } = csvText(visible());
  try { await navigator.clipboard.writeText(text); toast('Copied ' + n + ' rows. Paste into Excel or Sheets.'); } catch { toast('Copy was blocked by the browser.'); }
}

/* ---------- Drive sync queue ---------- */
async function enqueuePhotos(b) {
  const sm = syncMeta.get(b.id), have = new Set(queue.map(j => j.id));
  for (const p of b.photos || []) {
    if (sm?.photos?.[p] || have.has('p:' + p)) continue;
    const j = { id: 'p:' + p, kind: 'photo', bundleId: b.id, photoId: p, at: Date.now(), tries: 0 };
    await DB.put('queue', j); queue.push(j);
  }
}
// Sheet jobs: one per trip ("sheet:<tripKey>") plus one for the all-trips daily copy ("snapshot").
// Re-queuing replaces the waiting job, so a burst of edits still means one upload.
const tripKey = tid => tid || 'daily';
async function putJob(j) { await DB.put('queue', j); queue = queue.filter(x => x.id !== j.id).concat(j); }
const enqueueTripSheet = tid => putJob({ id: 'sheet:' + tripKey(tid), kind: 'tripSheet', trip: tripKey(tid), at: Date.now(), tries: 0 });
const enqueueData = () => putJob({ id: 'data', kind: 'data', at: Date.now(), tries: 0 });
// Any change to bundles or trips also refreshes the shared data file that view-only phones read.
const enqueueSnapshot = async () => { await putJob({ id: 'snapshot', kind: 'snapshot', at: Date.now(), tries: 0 }); await enqueueData(); };
async function dropJob(id) { await DB.del('queue', id); queue = queue.filter(j => j.id !== id); }
// "Sync now": a full refresh even when nothing is waiting. Uploads any photo that never reached Drive,
// retries failed jobs, and rewrites every trip sheet, today's copy and the shared data file.
async function syncAll() {
  if (syncing) return;
  for (const b of bundles) await enqueuePhotos(b);
  for (const j of queue) if (j.tries) { j.tries = 0; j.err = ''; await DB.put('queue', j); }
  const tids = [...trips.map(t => t.id), ...(bundles.some(b => !b.tripId) || meta.sheets.trips.daily ? [''] : [])];
  for (const tid of tids) await enqueueTripSheet(tid);
  await enqueueSnapshot();
  return runSync();
}
async function dropPhoto(p) {
  await DB.del('photos', p).catch(() => {}); await dropJob('p:' + p);
  const u = urls.get(p); if (u) { URL.revokeObjectURL(u); urls.delete(p); }
}
async function putSyncMeta(bid, sm) { sm.id = 'b:' + bid; syncMeta.set(bid, sm); await DB.put('meta', sm); }
let syncTimer = null;
const kick = (ms = 1500) => { clearTimeout(syncTimer); syncTimer = setTimeout(runSync, ms); };
const bundleFolderName = b => `${b.bundle || 'No bundle #'} — ${b.material || 'Unnamed'} — ${b.id.slice(-4)}`;
const fileSlug = s => String(s).replace(/[^\w.-]+/g, '_').slice(0, 40) || 'bundle';

async function syncPhoto(j, ctx) {
  const b = bundles.find(x => x.id === j.bundleId), rec = await DB.get('photos', j.photoId);
  if (!b || !rec?.blob || !(b.photos || []).includes(j.photoId)) return;   // stale job: photo or bundle gone
  const sm = structuredClone(syncMeta.get(b.id) || { folder: null, photos: {} });
  if (sm.folder && !ctx.checked.has(sm.folder)) {
    if (await Drive.alive(sm.folder)) ctx.checked.add(sm.folder);
    else {   // folder was deleted in Drive: start this bundle over
      sm.folder = null; sm.photos = {};
      await putSyncMeta(b.id, sm); await enqueuePhotos(b);
    }
  }
  if (!sm.folder) {
    const tk = b.tripId || 'daily';
    if (!ctx.trip.has(tk)) ctx.trip.set(tk, await Drive.ensureFolder(tripOf(b.tripId).name, ctx.photos));
    sm.folder = await Drive.ensureFolder(bundleFolderName(b), ctx.trip.get(tk));
    ctx.checked.add(sm.folder);
    await putSyncMeta(b.id, sm);
  }
  const i = b.photos.indexOf(j.photoId) + 1;
  const r = await Drive.upload({ name: `${fileSlug(b.bundle)}_${i}_${j.photoId.slice(-6)}.jpg`, parents: [sm.folder] }, rec.blob);
  sm.photos[j.photoId] = r.id;
  await putSyncMeta(b.id, sm);
  await enqueueData();   // view-only phones find photos through the data file
}
const sheetUrl = r => r.webViewLink || `https://docs.google.com/spreadsheets/d/${r.id}/edit`;
// Remember sheets the app wrote but couldn't re-lock, so the Drive panel can say so.
function noteLock(r, name) {
  const sh = meta.sheets; sh.unlocked ||= {};
  if (r.lockError) sh.unlocked[r.id] = { name, err: r.lockError }; else delete sh.unlocked[r.id];
}
const byCreated = (a, b) => (a.created || 0) - (b.created || 0);
const csvBlob = list => new Blob([csvText(list).text], { type: 'text/csv' });
const tripSheetName = key => `${APP_NAME} — ${tripOf(key === 'daily' ? '' : key).name}`;

// One Google Sheet per trip, in Block & Bundle › Sheets. Each keeps the same file (and link) for good;
// its content is replaced in place and its name follows the trip's name. The file is tagged with the
// trip's id (appProperties), so a renamed trip, or a new phone, still finds the same sheet.
async function syncTripSheet(j, ctx) {
  const key = j.trip, tid = key === 'daily' ? '' : key, sh = meta.sheets;
  if (tid && !trips.some(t => t.id === tid)) return;   // trip no longer exists
  const list = bundles.filter(b => (b.tripId || '') === tid).sort(byCreated);
  let ent = sh.trips[key];
  if (!tid && !list.length && !ent) return;             // no empty Day-to-day sheet until it has bundles
  if (!ent?.id) { const id = await Drive.findByProp('bbTrip', key, ctx.sheets); if (id) ent = { id }; }
  const name = tripSheetName(key), blob = csvBlob(list);
  const r = ent?.id && await Drive.alive(ent.id)
    ? await Drive.writeLocked({ name }, blob, ent.id)
    : await Drive.writeLocked({ name, parents: [ctx.sheets], mimeType: Drive.SHEET, appProperties: { bbTrip: key } }, blob);
  sh.trips[key] = { id: r.id, url: sheetUrl(r) };
  noteLock(r, name);
  await DB.put('meta', sh);
}

// Dated copy of every bundle across all trips, in Block & Bundle › Sheets › Daily copies.
// One per day, rewritten through the day; earlier days are left alone.
async function syncSnapshot(ctx) {
  const day = today(), name = `All trips — ${day}`, sh = meta.sheets;
  const list = [...bundles].sort((a, b) => tripOf(a.tripId).name.localeCompare(tripOf(b.tripId).name) || byCreated(a, b));
  const blob = csvBlob(list);
  let r = null; const ent = sh.byDay[day];
  if (ent?.id && await Drive.alive(ent.id)) {
    try { r = await Drive.writeLocked({ name }, blob, ent.id); } catch (e) { if (e.code !== 'http') throw e; }
  }
  if (!r) {
    ctx.daily ||= await Drive.ensureFolder('Daily copies', ctx.sheets);
    r = await Drive.writeLocked({ name, parents: [ctx.daily], mimeType: Drive.SHEET }, blob);
  }
  noteLock(r, name);
  sh.byDay[day] = { id: r.id, url: sheetUrl(r) };
  sh.last = { day, ...sh.byDay[day] };
  await DB.put('meta', sh);
}
/* ---------- view-only: read the shared notebook ---------- */
let pulling = false;
async function pullNotebook() {
  if (isSales()) return pullSales();
  if (pulling || !Drive.configured() || !navigator.onLine || !Drive.token()) { setSync(); return; }
  pulling = true; lastErr = ''; setSync();
  const m = meta.mode;
  try {
    const f = await Drive.findShared(DATA_NAME());
    m.missing = !f;
    if (f) {
      const o = f.owners?.[0];
      m.owner = o?.displayName || o?.emailAddress || 'the owner';
      if (f.modifiedTime !== m.modified) {
        const data = JSON.parse(await (await Drive.download(f.id)).text());
        await applyNotebook(data);
        Object.assign(m, { sheets: data.sheets || {}, today: data.today, root: data.root, modified: f.modifiedTime });
        if (data.fx) { meta.fx = { id: 'fx', ...data.fx, at: Date.now() }; await DB.put('meta', meta.fx); }
      }
      m.pulled = Date.now();
    }
    await DB.put('meta', m);
  } catch (e) {
    lastErr = e.code === 'auth' ? '' : (e.message || String(e));
  } finally {
    pulling = false; render(); setSync();
    if ($('tp').classList.contains('on')) tpRender();
  }
}

// Replace this phone's copy with a downloaded notebook, dropping cached photos it no longer has.
async function applyNotebook(data) {
  await DB.clear('bundles'); await DB.clear('trips');
  for (const b of data.bundles || []) await DB.put('bundles', b);
  for (const t of data.trips || []) await DB.put('trips', t);
  bundles = data.bundles || []; trips = (data.trips || []).sort(byCreated);
  Object.assign(meta.mode, { photos: data.photos || {}, updated: data.updated });
  if (data.sales) {   // passcode phones: the script says whether this is the full notebook, with the owner's rates
    meta.mode.full = !!data.full;
    if (data.fx) { meta.fx = { id: 'fx', ...data.fx, at: Date.now() }; await DB.put('meta', meta.fx); }
  }
  const keep = new Set(bundles.flatMap(b => b.photos || []));
  for (const k of await DB.keys('photos')) if (!keep.has(k)) { await DB.del('photos', k); const u = urls.get(k); if (u) { URL.revokeObjectURL(u); urls.delete(k); } }
  for (const id of [...cmp]) if (!bundles.some(b => b.id === id)) cmp.delete(id);
}

/* ---------- sales view: passcode, no Google account ----------
   The owner's Google Apps Script (sales-view.gs) reads the notebook from their Drive and sends only
   Shortlist / Buy / Purchased bundles, without prices, suppliers or yards. */
const salesUrl = () => (window.BB_CONFIG || {}).salesUrl || '';
const SALES_ERR = {
  code: 'That passcode didn’t work.', locked: 'Too many wrong passcodes. Try again in 15 minutes.',
  setup: 'The sales view isn’t finished being set up (no passcode set).', missing: 'The notebook hasn’t been synced to Google Drive yet.', nophoto: 'Photo not available.',
  server: 'The sales view hit a problem on Google’s side',
};
// fetch() fails the same way for "no signal" and for a reply the browser can't read (Apps Script
// sends an HTML error page with no CORS header when it crashes), so tell those apart by navigator.onLine.
const salesOffline = e => e.code === 'offline' && !navigator.onLine;
const salesFail = e => e.code === 'offline'
  ? (navigator.onLine ? 'Couldn’t reach the sales view. Check the passcode with whoever gave it to you, or try again in a minute.' : 'You need a connection to start.')
  : e.message;
async function salesCall(body, code = meta.mode.code) {
  let r;
  // A plain-text body keeps this a "simple" request, so the browser doesn't need a CORS preflight.
  try { r = await fetch(salesUrl(), { method: 'POST', body: JSON.stringify({ ...body, code }) }); }
  catch { throw Object.assign(new Error('No connection'), { code: 'offline' }); }
  if (!r.ok) throw new Error('Server error ' + r.status);
  const j = await r.json().catch(() => { throw new Error('Unexpected reply from the sales view'); });
  if (j.error) throw Object.assign(new Error((SALES_ERR[j.error] || j.error) + (j.detail ? ': ' + j.detail : '')), { code: j.error });
  return j;
}
// Photos come as base64. At most 3 at a time, which keeps well inside Apps Script's limits.
let salesBusy = 0; const salesWait = [];
async function salesPhoto(id) {
  if (salesBusy >= 3) await new Promise(res => salesWait.push(res));
  salesBusy++;
  try {
    const j = await salesCall({ a: 'photo', id });
    const bin = atob(j.b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: j.type || 'image/jpeg' });
  } finally { salesBusy--; salesWait.shift()?.(); }
}
async function pullSales() {
  if (pulling || !navigator.onLine || !salesUrl()) { setSync(); return; }
  pulling = true; lastErr = ''; setSync();
  const m = meta.mode;
  try {
    const data = await salesCall({ a: 'data' });
    m.badCode = false;
    const wasFull = !!m.full;
    if (data.updated !== m.updated || !bundles.length || !!data.full !== wasFull) await applyNotebook(data);
    m.pulled = Date.now();
    await DB.put('meta', m);
    if (!!m.full !== wasFull) return location.reload();   // switch between the limited and full layouts
  } catch (e) {
    if (e.code === 'code') { m.badCode = true; await DB.put('meta', m); }
    lastErr = salesOffline(e) ? '' : salesFail(e);
  } finally {
    pulling = false; render(); setSync();
    if ($('tp').classList.contains('on')) tpRender();
  }
}
// Cards for the sales view: photo, material, finish, size, notes and the decision. No prices.
function renderSales(v) {
  const n = s => v.filter(b => b.status === s).length;
  const sq = v.reduce((a, b) => a + calc(b).sqft, 0);
  $('stats').innerHTML = `<div><b>${v.length}</b><span>bundles shown</span></div><div><b>${n('buy')}</b><span>to buy</span></div>
    <div><b>${n('purchased')}</b><span>purchased</span></div><div><b>${fmt(sq)}</b><span>sq ft shown</span></div>`;
  $('grid').innerHTML = v.map(b => {
    const c = calc(b), ph = (b.photos || [])[0], k = (b.photos || []).length;
    return `<article class="card" data-id="${esc(b.id)}" tabindex="0">
    <div class="ph">${ph ? imgTag(ph, 'alt="" loading="lazy"') : 'No photo yet'}</div>
    <button class="cmp" data-cmp="${esc(b.id)}" aria-pressed="${cmp.has(b.id)}" aria-label="Add to compare">${cmp.has(b.id) ? '✓' : '⇆'}</button>
    <div class="tagstrip"><span>${esc(tripOf(b.tripId).name)}</span><span>${esc(b.slabs || '?')} slabs</span></div>
    <div class="bd"><div style="display:flex;justify-content:space-between;gap:8px;align-items:start"><h3>${esc(b.material || 'Unnamed')}</h3><span class="pill s-${esc(b.status)}">${esc(ST[b.status] || '')}</span></div>
    <div class="meta">${esc([b.thick, b.finish].filter(Boolean).join(' · '))}</div>
    ${sizeLine(b) ? `<div class="meta">${sizeLine(b)}</div>` : ''}
    <div class="nums"><span><b>${fmt(c.sqft)}</b> sq ft${c.m2 && b.dim === 'cm' ? ` <span class="meta">(${c.m2.toFixed(1)} m²)</span>` : ''}</span><span class="meta">${k} photo${k === 1 ? '' : 's'}</span></div>
    ${b.notes ? `<div class="meta" style="white-space:pre-line">${esc(b.notes.length > 160 ? b.notes.slice(0, 160) + '…' : b.notes)}</div>` : ''}</div></article>`;
  }).join('');
  hydrate($('grid'));
  const e = $('empty'); e.style.display = v.length ? 'none' : 'block';
  e.innerHTML = bundles.length ? 'No bundles match these filters.' : 'Nothing to show yet. Bundles appear here once they’re marked Shortlist, Buy or Purchased.';
  $('cmpBar').style.display = cmp.size ? 'flex' : 'none'; $('cmpGo').textContent = `Compare ${cmp.size} bundle${cmp.size === 1 ? '' : 's'}`;
}
async function becomeSales(code) {
  if (bundles.length) return toast('This phone already has its own bundles.');
  code = code.trim(); if (!code) return toast('Enter the passcode.');
  let data;
  try { data = await salesCall({ a: 'data' }, code); }
  catch (e) { return toast(salesFail(e)); }
  for (const s of ['queue', 'trips', 'photos']) await DB.clear(s);
  queue = []; Drive.disconnect();
  meta.mode = { id: 'mode', role: 'sales', code, pulled: Date.now() };
  await applyNotebook(data); await DB.put('meta', meta.mode);
  location.reload();
}
async function changeSalesCode(code) {
  code = code.trim(); if (!code) return toast('Enter the passcode.');
  try { await salesCall({ a: 'data' }, code); } catch (e) { return toast(salesFail(e)); }
  meta.mode.code = code; meta.mode.badCode = false; meta.mode.updated = null; await DB.put('meta', meta.mode);
  toast('Passcode updated'); pullSales();
}

// The shared data file: every trip and bundle, plus where each photo and sheet is in Drive.
// It sits in the Block & Bundle folder, so anyone the folder is shared with can view the notebook.
const DATA_NAME = () => `${APP_NAME} data.json`;
async function syncData(ctx) {
  const photos = {};
  for (const sm of syncMeta.values()) Object.assign(photos, sm.photos || {});
  const body = {
    app: APP_NAME, format: 1, updated: Date.now(), owner: Drive.email(),
    trips, bundles, photos, sheets: meta.sheets.trips, today: meta.sheets.last || null, root: ctx.root,
    fx: meta.fx ? { rates: meta.fx.rates, date: meta.fx.date, source: meta.fx.source } : null,
  };
  const blob = new Blob([JSON.stringify(body)], { type: 'application/json' });
  let id = meta.sync.dataId;
  if (id && !(await Drive.alive(id))) id = null;
  if (!id) id = await Drive.findFile(DATA_NAME(), ctx.root, 'application/json');
  const r = id ? await Drive.upload({ name: DATA_NAME() }, blob, id)
    : await Drive.upload({ name: DATA_NAME(), parents: [ctx.root], mimeType: 'application/json', description: 'Read by Block & Bundle on view-only phones. Don’t edit or move it.' }, blob);
  meta.sync.dataId = r.id; await DB.put('meta', meta.sync);
}

async function runSync() {
  if (isViewer()) return pullNotebook();
  if (syncing || !queue.length || !Drive.configured() || !navigator.onLine || !Drive.token()) { setSync(); return; }
  syncing = true; lastErr = ''; setSync();
  const rank = { photo: 0, tripSheet: 1, snapshot: 2, data: 3 };   // photos first, so sheets and the data file can link them
  const jobs = [...queue].sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3) || a.at - b.at);
  try {
    const root = await Drive.ensureRoot(APP_NAME, ['Bundle Book']);
    const ctx = { root, photos: await Drive.ensureFolder('Photos', root), sheets: await Drive.ensureFolder('Sheets', root), trip: new Map(), checked: new Set() };
    meta.sync.root = root;
    let i = 0;
    for (const j0 of jobs) {
      const j = queue.find(x => x.id === j0.id && x.at === j0.at); if (!j) continue;   // removed or replaced meanwhile
      syncProg = `${++i}/${jobs.length}`; setSync();
      try {
        if (j.kind === 'photo') await syncPhoto(j, ctx);
        else if (j.kind === 'tripSheet') await syncTripSheet(j, ctx);
        else if (j.kind === 'snapshot') await syncSnapshot(ctx);
        else if (j.kind === 'data') await syncData(ctx);
        if (queue.find(x => x.id === j.id)?.at === j.at) await dropJob(j.id);   // keep a newer sheet job queued during the run
      } catch (e) {
        if (e.code === 'auth' || e.code === 'offline') throw e;
        j.tries = (j.tries || 0) + 1; j.err = e.message; await DB.put('queue', j); lastErr = e.message;
      }
      if (j.kind === 'photo' && i % 3 === 0) render();
    }
    meta.sync.last = Date.now(); await DB.put('meta', meta.sync);
  } catch (e) {
    lastErr = e.code === 'auth' ? '' : (e.message || String(e));
  } finally {
    syncing = false; syncProg = ''; render(); setSync();
    if (queue.some(j => !j.tries) && navigator.onLine && Drive.token()) kick(800);
  }
}

const waitCounts = () => {
  const ph = queue.filter(j => j.kind === 'photo').length, sh = queue.filter(j => j.kind === 'tripSheet').length, snap = queue.some(j => j.kind === 'snapshot' || j.kind === 'data');
  const parts = [ph ? `${ph} photo${ph === 1 ? '' : 's'}` : '', sh ? `${sh} trip sheet${sh === 1 ? '' : 's'}` : (snap ? 'the latest changes' : '')].filter(Boolean);
  return { n: ph + sh + (snap && !sh ? 1 : 0), text: parts.join(' and ') };
};
const jobLabel = j => j.kind === 'photo' ? 'Photo for ' + (bundles.find(b => b.id === j.bundleId)?.material || 'a bundle')
  : j.kind === 'tripSheet' ? 'Sheet for ' + tripOf(j.trip === 'daily' ? '' : j.trip).name : j.kind === 'data' ? 'Shared data file' : 'Daily copy';

function setSync() {
  const { n, text: waiting } = waitCounts();
  let s, lbl, dot;
  if (isSales()) {
    const m = meta.mode, when = m.pulled ? ` · updated ${ago(m.pulled)}` : '';
    lbl = 'Shared';
    if (pulling) { s = 'Getting the latest…'; dot = 'wait'; }
    else if (m.badCode) { s = 'The passcode has changed. Tap Passcode to enter the new one.' + (bundles.length ? ' Showing the last copy.' : ''); lbl = 'Passcode'; dot = 'bad'; }
    else if (!navigator.onLine) { s = `Offline. Showing the last copy${when}.`; dot = 'wait'; }
    else { s = (m.full ? `View only: shared notebook${when}.` : `Bundles planned for purchase${when}.`) + (lastErr ? ' Last try failed: ' + lastErr : ''); dot = lastErr ? 'bad' : 'ok'; }
    $('status').textContent = s; $('driveLbl').textContent = lbl; $('driveDot').className = 'dot ' + dot;
    if ($('dv').classList.contains('on')) dvRender();
    return;
  }
  if (isViewer()) {
    const m = meta.mode, who = esc(m.owner || 'the owner'), when = m.pulled ? ` from ${ago(m.pulled)}` : '';
    lbl = 'Shared';
    if (pulling) { s = 'Getting the latest from Google Drive…'; dot = 'wait'; }
    else if (!Drive.token()) { s = (m.pulled ? `View only: ${who}'s notebook${when}. ` : '') + 'Connect Google to get the latest.'; lbl = 'Connect'; dot = 'bad'; }
    else if (m.missing) { s = 'No shared notebook found yet. Ask the owner to share the Block & Bundle folder with ' + (Drive.email() || 'your Google account') + '.'; dot = 'bad'; }
    else if (!navigator.onLine) { s = `Offline. View only: ${who}'s notebook${when}.`; dot = 'wait'; }
    else { s = `View only: ${who}'s notebook · updated ${ago(m.pulled)}.` + (lastErr ? ' Last try failed: ' + lastErr : ''); dot = lastErr ? 'bad' : 'ok'; }
    $('status').textContent = s; $('driveLbl').textContent = lbl; $('driveDot').className = 'dot ' + dot;
    if ($('dv').classList.contains('on')) dvRender();
    return;
  }
  if (!Drive.configured()) { s = 'Saved on this device. Drive sync is off until the Google client ID is set.'; lbl = 'Drive'; dot = ''; }
  else if (syncing) { s = `Sending to Google Drive… ${syncProg}`; lbl = 'Syncing…'; dot = 'wait'; }
  else if (!n && !meta.sync.last) { s = bundles.length ? 'Saved on this device.' : 'Everything you add saves on this device first.'; lbl = 'Drive'; dot = ''; }
  else if (!n) { s = 'Saved on this device and in Google Drive' + (meta.sync.last ? ' · synced ' + ago(meta.sync.last) : '') + '.'; lbl = 'Drive'; dot = 'ok'; }
  else if (!navigator.onLine) { s = `Offline. Saved on this device; ${waiting} will go to Drive when you're back online.`; lbl = `${n} waiting`; dot = 'wait'; }
  else if (!Drive.token()) { s = `Saved on this device. Connect Google Drive to send ${waiting}.`; lbl = 'Connect Drive'; dot = 'bad'; }
  else { s = `${waiting[0].toUpperCase() + waiting.slice(1)} waiting for Drive.` + (lastErr ? ' Last try failed: ' + lastErr : ''); lbl = `${n} waiting`; dot = lastErr ? 'bad' : 'wait'; }
  $('status').textContent = s; $('driveLbl').textContent = lbl; $('driveDot').className = 'dot ' + dot;
  if ($('dv').classList.contains('on')) dvRender();
}

/* ---------- Drive panel ---------- */
function dvRenderViewer() {
  const m = meta.mode, tok = !!Drive.token(), on = navigator.onLine;
  const sheetRows = [DAILY, ...trips].map(t => ({ t, ent: (m.sheets || {})[tripKey(t.id)] })).filter(x => x.ent);
  $('dvBody').innerHTML = `
   <p class="sub">${esc($('status').textContent)}</p>
   <div class="acts" style="margin-top:14px">
     <button class="pri" id="dvGo" ${on ? '' : 'disabled'}>${tok ? 'Get latest' : 'Connect Google'}</button>
     <button id="dvLeave" class="danger">Stop viewing</button>
   </div>
   <dl class="kv">
     <dt>Your account</dt><dd>${tok || Drive.email() ? esc(Drive.email() || 'Connected') + (tok ? '' : ' (sign-in expired)') : 'Not connected'}</dd>
     <dt>Notebook of</dt><dd>${esc(m.owner || 'Not found yet')}</dd>
     <dt>Last updated</dt><dd>${m.updated ? esc(new Date(m.updated).toLocaleString()) : '—'}</dd>
     <dt>Drive folder</dt><dd>${m.root ? `<a href="https://drive.google.com/drive/folders/${esc(m.root)}" target="_blank" rel="noopener">Block &amp; Bundle</a>` : '—'}</dd>
     <dt>Today's copy</dt><dd>${m.today ? `<a href="${esc(m.today.url)}" target="_blank" rel="noopener">All trips — ${esc(m.today.day)}</a>` : '—'}</dd>
   </dl>
   <h3>Trip sheets</h3>
   ${sheetRows.length ? sheetRows.map(({ t, ent }) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--line);padding:8px 0">
     <a href="${esc(ent.url)}" target="_blank" rel="noopener">${esc(t.name)}</a><button data-copy="${esc(ent.url)}" style="min-height:34px">Copy link</button></div>`).join('') : '<p class="note">None yet.</p>'}
   <p class="note" style="margin-top:16px">This phone shows someone else's notebook, view only. It gets the latest whenever it opens online (and every few minutes while open), and keeps a copy with photos for offline viewing. Google sign-in lasts about an hour; tap Connect Google to refresh it.</p>`;
  $('dvGo').onclick = () => tok ? pullNotebook() : Drive.connect('viewer');
  $('dvBody').querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Sheet link copied'); } catch { toast('Copy was blocked by the browser.'); } });
  $('dvLeave').onclick = () => confirmDel('Stop viewing this notebook?', 'The copy on this phone is removed. Nothing changes in Drive, and you can view it again any time.', leaveViewer);
}

// Switch this phone between its own notebook and viewing someone else's.
async function becomeViewer() {
  if (bundles.length) return toast('This phone already has its own bundles. View a shared notebook on a phone without any.');
  meta.mode = { id: 'mode', role: 'viewer' }; await DB.put('meta', meta.mode);
  for (const s of ['queue', 'trips', 'photos']) await DB.clear(s);
  queue = []; trips = [];
  Drive.disconnect();   // the viewer needs read access to shared files, so sign in again with that
  Drive.connect('viewer');
}
async function leaveViewer() {
  for (const s of ['bundles', 'trips', 'photos', 'queue']) await DB.clear(s);
  meta.mode = { id: 'mode', role: 'owner' }; await DB.put('meta', meta.mode);
  Drive.disconnect(); location.reload();
}

function dvRenderSales() {
  const m = meta.mode;
  $('dvT').textContent = 'Shared';
  $('dvBody').innerHTML = `
   <p class="sub">${esc($('status').textContent)}</p>
   <div class="acts" style="margin-top:14px">
     <button class="pri" id="dvGo" ${navigator.onLine ? '' : 'disabled'}>Get latest</button>
     <button id="dvLeave" class="danger">Stop viewing</button>
   </div>
   ${m.badCode ? `<h3 style="margin-top:16px">New passcode</h3><div style="display:flex;gap:8px"><input id="dvCode" type="password" autocomplete="off" placeholder="Passcode" style="flex:1"><button class="pri" id="dvCodeGo">Use it</button></div>` : ''}
   <dl class="kv">
     <dt>Showing</dt><dd>${m.full ? 'Every bundle and trip' : 'Shortlist, Buy and Purchased bundles'}</dd>
     <dt>Last updated</dt><dd>${m.updated ? esc(new Date(m.updated).toLocaleString()) : '—'}</dd>
     <dt>On this phone</dt><dd>${bundles.length} bundles, saved for offline viewing</dd>
   </dl>
   <p class="note">View only. It gets the latest whenever it opens online, and every few minutes while open.</p>`;
  $('dvGo').onclick = () => pullSales();
  const cg = $('dvCodeGo'); if (cg) cg.onclick = () => changeSalesCode($('dvCode').value);
  $('dvLeave').onclick = () => confirmDel('Stop viewing?', 'The copy on this phone is removed. You can view it again with the passcode.', leaveViewer);
}

async function dvRender() {
  $('dvT').textContent = 'Google Drive';
  if (isSales()) return dvRenderSales();
  if (isViewer()) return dvRenderViewer();
  const conf = Drive.configured(), tok = !!Drive.token(), on = navigator.onLine;
  const fails = queue.filter(j => j.tries && j.err);
  const wait = waitCounts().text;
  const last = meta.sheets.last, root = meta.sync.root;
  const sheetRows = [DAILY, ...trips].map(t => ({ t, ent: meta.sheets.trips[tripKey(t.id)] })).filter(x => x.ent || x.t.id);
  let est = '';
  try {
    const e = await navigator.storage?.estimate?.(), p = await navigator.storage?.persisted?.();
    if (e) est = `${(e.usage / 1048576).toFixed(1)} MB used${e.quota ? ' of ' + Math.round(e.quota / 1048576).toLocaleString() + ' MB available' : ''}${p === undefined ? '' : p ? ' · protected from clean-up' : ' · the browser may clear it if space runs low'}`;
  } catch {}
  $('dvBody').innerHTML = `
   <p class="sub">${esc($('status').textContent)}</p>
   ${conf ? '' : `<p class="note" style="margin-top:12px">To turn on Drive sync, put your OAuth client ID in <code>config.js</code> and add this address as an authorized redirect URI in Google Cloud: <code>${esc(Drive.redirectUri())}</code></p>`}
   <div class="acts" style="margin-top:14px">
     ${conf ? `<button class="pri" id="dvGo" ${on ? '' : 'disabled'}>${tok ? 'Sync now' : (Drive.email() ? 'Reconnect Google' : 'Connect Google Drive')}</button>` : ''}
     ${tok ? '<button id="dvOut">Disconnect</button>' : ''}
   </div>
   <dl class="kv">
     <dt>Account</dt><dd>${tok || Drive.email() ? esc(Drive.email() || 'Connected') + (tok ? '' : ' (sign-in expired)') : 'Not connected'}</dd>
     <dt>Waiting</dt><dd>${esc(wait || 'Nothing')}</dd>
     <dt>Last sync</dt><dd>${ago(meta.sync.last)}</dd>
     <dt>Drive folder</dt><dd>${root ? `<a href="https://drive.google.com/drive/folders/${esc(root)}" target="_blank" rel="noopener">Block &amp; Bundle</a> › Photos / Sheets` : 'Block &amp; Bundle › Photos / Sheets (made on first sync)'}</dd>
     <dt>Today's copy</dt><dd>${last ? `<a href="${esc(last.url)}" target="_blank" rel="noopener">All trips — ${esc(last.day)}</a>` : 'None yet'}</dd>
     <dt>On this device</dt><dd>${esc(est || 'Unknown')}</dd>
   </dl>
   <h3>Trip sheets</h3>
   ${sheetRows.length ? sheetRows.map(({ t, ent }) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--line);padding:8px 0">
     <div>${ent ? `<a href="${esc(ent.url)}" target="_blank" rel="noopener">${esc(t.name)}</a>` : `<b>${esc(t.name)}</b> <span class="note">· made on next sync</span>`}</div>
     ${ent ? `<button data-copy="${esc(ent.url)}" style="min-height:34px">Copy link</button>` : ''}</div>`).join('') : '<p class="note">Each trip gets its own sheet as soon as you create it. Day-to-day gets one when it has a bundle.</p>'}
   ${fails.length ? `<h3 style="margin-top:16px">Couldn't send</h3><ul class="note">${fails.map(j => `<li>${esc(jobLabel(j))}: ${esc(j.err)} (${j.tries} tr${j.tries === 1 ? 'y' : 'ies'})</li>`).join('')}</ul>` : ''}
   ${Object.keys(meta.sheets.unlocked || {}).length ? `<h3 style="margin-top:16px">Not locked</h3><ul class="note">${Object.values(meta.sheets.unlocked).map(u => `<li>${esc(u.name)}: Drive refused the lock (${esc(u.err)}). The next sync tries again.</li>`).join('')}</ul>` : ''}
   <p class="note" style="margin-top:16px">Each trip has its own Google Sheet in Block &amp; Bundle › Sheets, replaced with that trip's bundles on every sync. The sheets are locked, so they open view-only and changes are made here in the app. A sheet's link never changes, even if you rename the trip, so you can pull it into your own spreadsheet with <code>=IMPORTRANGE("link", "A1:AZ")</code>. A dated copy of all trips is kept in Sheets › Daily copies. Photos go to Photos › trip › bundle. Deleting a bundle here doesn't delete its copies in Drive.</p>
   <p class="note">Google sign-in lasts about an hour. After that, anything new waits here until you tap Reconnect.</p>
   <h3 style="margin-top:16px">Sharing</h3>
   <p class="note">To let someone view this notebook and its sheets:</p>
   <ol class="note" style="padding-left:20px;margin:4px 0">
     <li>In Google Drive, share the <b>Block &amp; Bundle</b> folder with them as <b>Viewer</b>.</li>
     <li>In Google Cloud, add their Google account as a <b>test user</b> for this app.</li>
     <li>On their phone, they install this app, tap <b>Drive</b> then <b>View a shared notebook</b>, and sign in.</li>
   </ol>
   <p class="note">They see your bundles and photos, view only, updated each time your phone syncs.</p>
   ${bundles.length ? '' : `<button id="dvView" style="margin-top:8px">View a shared notebook</button>
   ${salesUrl() ? `<h3 style="margin-top:16px">Have a passcode?</h3><p class="note">View the notebook with a passcode: no Google account needed.</p>
   <div style="display:flex;gap:8px"><input id="dvCode" type="password" autocomplete="off" placeholder="Passcode" style="flex:1"><button class="pri" id="dvCodeGo">View</button></div>` : ''}`}`;
  const cg = $('dvCodeGo'); if (cg) cg.onclick = () => becomeSales($('dvCode').value);
  const vw = $('dvView'); if (vw) vw.onclick = () => conf ? becomeViewer() : toast('Google sign-in isn’t set up in this copy of the app.');
  const go = $('dvGo'); if (go) go.onclick = () => tok ? syncAll() : Drive.connect();
  $('dvBody').querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Sheet link copied'); } catch { toast('Copy was blocked by the browser.'); } });
  const out = $('dvOut'); if (out) out.onclick = () => { Drive.disconnect(); setSync(); toast('Disconnected from Google Drive'); };
}

/* ---------- dictation (Web Speech API; usually needs a connection) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false;
const micLabel = () => { $('mic').textContent = listening ? '■ Stop dictating' : '🎙 Dictate'; };
function stopDictation() { if (rec && listening) try { rec.stop(); } catch {} }
if (SR) $('mic').style.display = '';
$('mic').onclick = () => {
  if (listening) return stopDictation();
  rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.continuous = true; rec.interimResults = false;
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) {
      const n = $('f_notes'), t = e.results[i][0].transcript.trim();
      if (t) n.value = (n.value ? n.value.trimEnd() + ' ' : '') + t;
    }
  };
  rec.onstart = () => { listening = true; micLabel(); };
  rec.onend = () => { listening = false; micLabel(); };
  rec.onerror = e => toast(e.error === 'not-allowed' ? 'Microphone access was denied.' : e.error === 'network' ? 'Dictation needs a connection on this phone.' : e.error === 'no-speech' ? 'Didn’t hear anything.' : 'Dictation stopped (' + e.error + ').');
  try { rec.start(); } catch {}
};

/* ---------- storage persistence ---------- */
let persistAsked = false;
async function askPersist() {
  if (persistAsked || !navigator.storage?.persist) return; persistAsked = true;
  try { if (!(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}

/* ---------- events ---------- */
const confirmDel = (t, m, cb) => { $('cfT').textContent = t; $('cfM').textContent = m; cfCb = cb; $('cf').classList.add('on'); };
opts($('f_type'), TYPES); opts($('f_finish'), FIN); opts($('f_thick'), THK); opts($('f_cur'), CUR); opts($('t_cur'), CUR);
opts($('f_pmode'), Object.keys(PM), PM); opts($('t_pmode'), Object.keys(PM), PM);
$('fStatus').innerHTML += Object.entries(ST).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
['q', 'fStatus', 'sort'].forEach(i => $(i).addEventListener('input', render));
$('trips').addEventListener('click', e => { const b = e.target.closest('[data-trip]'); if (b) { cur = b.dataset.trip; render(); } });
$('grid').addEventListener('click', e => {
  const c = e.target.closest('[data-cmp]');
  if (c) { e.stopPropagation(); const id = c.dataset.cmp; cmp.has(id) ? cmp.delete(id) : (cmp.size < 4 ? cmp.add(id) : toast('Compare up to 4 at a time.')); render(); return; }
  const a = e.target.closest('.card'); if (a) openEd(bundles.find(b => b.id === a.dataset.id));
});
$('grid').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('card')) openEd(bundles.find(b => b.id === e.target.dataset.id)); });
$('newBtn').onclick = () => openEd(null); $('edClose').onclick = () => closeEd(false); $('edSave').onclick = save;
$('ed').addEventListener('input', e => { if (edit && e.target.matches('input,select')) edCalc(); });
$('u_dim').onclick = e => { if (isViewer()) return; const b = e.target.closest('[data-v]'); if (b) { readForm(); edit.dim = b.dataset.v; edRender(); } };
$('u_q').onclick = e => { if (isViewer()) return; const b = e.target.closest('[data-v]'); if (b) { readForm(); edit.quality = +b.dataset.v; edRender(); } };
$('u_st').onclick = e => { if (isViewer()) return; const b = e.target.closest('[data-v]'); if (b) { readForm(); edit.status = b.dataset.v; edRender(); } };
$('u_def').onclick = e => { if (isViewer()) return; const b = e.target.closest('[data-d]'); if (!b) return; readForm(); const d = b.dataset.d, s = new Set(edit.defects || []); s.has(d) ? s.delete(d) : s.add(d); edit.defects = [...s]; edRender(); };
$('phs').onclick = e => {
  const t = e.target;
  if (isViewer() && !t.dataset.big) return;
  if (t.closest('#addph')) { if (!photoBusy) $('file').click(); return; }
  if (t.dataset.rm) { readForm(); edit.photos.splice(+t.dataset.rm, 1); edRender(); return; }
  if (t.dataset.cover) { readForm(); const i = +t.dataset.cover, [p] = edit.photos.splice(i, 1); edit.photos.unshift(p); edRender(); return; }
  if (t.dataset.big) bigPhoto(t.dataset.big);
};
$('phs').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'addph') $('file').click(); });
$('file').onchange = e => { readForm(); addPhotos([...e.target.files]); e.target.value = ''; };
$('lbX').onclick = $('lb').onclick = e => { if (e.target !== $('lbImg')) $('lb').classList.remove('on'); };
$('edDel').onclick = () => !isViewer() && confirmDel('Delete this bundle?', 'Its notes and photos are removed from this device. Copies already in Google Drive stay there.', async () => {
  try {
    const b = bundles.find(x => x.id === edit.id);
    await DB.del('bundles', b.id);
    for (const p of new Set([...(b.photos || []), ...edAdded])) await dropPhoto(p);
    for (const j of queue.filter(j => j.bundleId === b.id)) await dropJob(j.id);
    await DB.del('meta', 'b:' + b.id); syncMeta.delete(b.id);
    bundles = bundles.filter(x => x.id !== b.id); cmp.delete(b.id);
    await enqueueTripSheet(b.tripId); await enqueueSnapshot(); await closeEd(true); render(); setSync(); kick(); toast('Deleted');
  } catch (e) { toast('Delete failed: ' + (e?.message || e)); }
});
$('cfNo').onclick = () => $('cf').classList.remove('on'); $('cfYes').onclick = () => { $('cf').classList.remove('on'); cfCb && cfCb(); };
$('tripBtn').onclick = () => { tpRender(); tForm(); $('tp').classList.add('on'); }; $('tpClose').onclick = () => $('tp').classList.remove('on');
$('tpList').onclick = e => { if (isViewer()) return; const b = e.target.closest('[data-et]'); if (b) tForm(trips.find(t => t.id === b.dataset.et)); };
$('tSave').onclick = saveTrip; $('tNew').onclick = () => tForm();
$('t_cur').onchange = tFxNote;
$('t_auto').onchange = tFxNote;
$('t_rate').addEventListener('input', () => { if ($('t_auto').checked) { $('t_auto').checked = false; tFxNote(); } });
$('cmpGo').onclick = compare; $('cmpClear').onclick = () => { cmp.clear(); render(); }; $('cpClose').onclick = () => $('cp').classList.remove('on');
$('cpBody').onclick = e => { if (e.target.dataset.big) bigPhoto(e.target.dataset.big); };
$('csvBtn').onclick = csv;
$('driveBtn').onclick = () => { $('dv').classList.add('on'); dvRender(); }; $('dvClose').onclick = () => $('dv').classList.remove('on');
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  for (const s of ['lb', 'cf', 'cp', 'dv', 'tp', 'ed']) if ($(s).classList.contains('on')) { s === 'ed' ? closeEd(false) : $(s).classList.remove('on'); break; }
});
addEventListener('online', () => { setSync(); kick(500); refreshRates(); });
addEventListener('offline', setSync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { setSync(); kick(500); refreshRates(); } });
setInterval(() => { if (document.visibilityState === 'visible' && (queue.length || isViewer())) runSync(); else setSync(); }, 5 * 60e3);

/* ---------- install + updates ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('instBtn').style.display = ''; });
$('instBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('instBtn').style.display = 'none'; };
addEventListener('appinstalled', () => { $('instBtn').style.display = 'none'; });
if ('serviceWorker' in navigator) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const offer = w => toast('A new version of Block & Bundle is ready.', 'Reload', () => { reloading = true; w.postMessage('skipWaiting'); });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
  }).catch(() => {});
}

/* ---------- boot ---------- */
(async () => {
  const back = Drive.handleRedirect();
  try {
    let all;
    [bundles, trips, queue, all] = await Promise.all([DB.all('bundles'), DB.all('trips'), DB.all('queue'), DB.all('meta')]);
    trips.sort((a, b) => (a.created || 0) - (b.created || 0));
    for (const m of all) { if (m.id.startsWith('b:')) syncMeta.set(m.id.slice(2), m); else meta[m.id] = m; }
    meta.sheets.byDay ||= {}; meta.sheets.trips ||= {};
    document.body.classList.toggle('viewer', isViewer());
    document.body.classList.toggle('sales', salesLite());
    if (salesLite()) {
      for (const o of [...$('sort').options]) if (o.value === 'cheap' || o.value === 'total' || o.value === 'quality') o.remove();
      for (const o of [...$('fStatus').options]) if (o.value && !['shortlist', 'buy', 'purchased'].includes(o.value)) o.remove();
      $('q').placeholder = 'Search material, notes';
    }
    if (!isViewer()) {
      // Older versions queued one 'sheet' job; replace it with the per-trip jobs below.
      if (queue.some(j => j.kind === 'sheet')) { await dropJob('sheet'); await enqueueSnapshot(); }
      // Every trip gets its own sheet: queue one for any trip (or a non-empty Day-to-day) that doesn't have one yet.
      const want = [...trips.map(t => t.id), ...(bundles.some(b => !b.tripId) ? [''] : [])];
      for (const tid of want) if (!meta.sheets.trips[tripKey(tid)] && !queue.some(j => j.id === 'sheet:' + tripKey(tid))) await enqueueTripSheet(tid);
      // Sheets written by an older version (different columns, or before locking): rewrite them once.
      // Bump SHEET_FORMAT whenever the sheet columns change.
      if ((meta.sheets.format || 0) < SHEET_FORMAT) {
        for (const key of Object.keys(meta.sheets.trips)) await enqueueTripSheet(key === 'daily' ? '' : key);
        if (meta.sheets.byDay[today()]) await enqueueSnapshot();
        meta.sheets.format = SHEET_FORMAT; await DB.put('meta', meta.sheets);
      }
      // Versions before sharing never wrote the shared data file.
      if (!meta.sync.dataId && (bundles.length || trips.length) && !queue.some(j => j.id === 'data')) await enqueueData();
    }
  } catch (e) {
    $('status').textContent = 'This browser won’t let Block & Bundle store data (' + (e?.message || e) + '). Private browsing can cause this.';
    return;
  }
  render(); setSync(); refreshRates();
  if (back?.ok) { toast('Google Drive connected'); Drive.whoami().catch(() => {}).finally(() => kick(200)); }
  else if (back?.error) toast(back.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed (' + back.error + ').');
  else kick(1000);
})();
})();
