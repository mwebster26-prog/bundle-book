/**
 * Block & Bundle — sales view (passcode, no Google account needed).
 *
 * Paste this whole file into a new project at https://script.google.com, signed in as the
 * account whose phone syncs the notebook. Setup steps are in README.md ("Sales view").
 *
 * It runs as you, reads "Block & Bundle data.json" from your Drive, and answers only
 * requests that carry the passcode. Your Drive folder stays private.
 *
 * With FULL_VIEW = true (below), passcode phones see the whole notebook, view only: every bundle
 * and trip, prices in USD, supplier, yard, bundle/block numbers, quality, defects, notes and photos.
 * Anyone with the passcode sees all of that, so share it only with people you'd show your prices to.
 *
 * With FULL_VIEW = false they get ONLY:
 *   - bundles marked Shortlist, Buy or Purchased
 *   - photos, material, finish, thickness, slab size and count, notes, decision, trip name
 *   - the name of every trip, including trips with nothing marked yet
 * and prices, currency, supplier, yard, bundle/block numbers, quality and defects never leave Drive.
 *
 * The passcode is a Script Property named PASSCODE (Project Settings › Script Properties).
 * Change it there at any time; phones with the old one stop updating straight away.
 */

const DATA_NAME = 'Block & Bundle data.json';
const FULL_VIEW = true;        // false: the limited sales view described above
const SHOW = ['shortlist', 'buy', 'purchased'];
const BUNDLE_FIELDS = ['id', 'tripId', 'material', 'finish', 'thick', 'len', 'wid', 'dim', 'slabs', 'notes', 'photos', 'status', 'updated'];
const MAX_FAILS = 30;          // wrong passcodes allowed per 15 minutes, across all phones

function doGet() {
  return json({ app: 'Block & Bundle sales view', ok: true });
}

// The app sends {code, a: 'data'} or {code, a: 'photo', id} as a plain-text POST body,
// so the passcode never appears in a URL.
function doPost(e) {
  // Any failure comes back as JSON. An uncaught error would make Google send an HTML error page,
  // which the phone can't read, so it would look like there's no connection.
  try { return answer(e); }
  catch (err) { console.error(err); return json({ error: 'server', detail: String(err && err.message || err) }); }
}

// Run this once from the editor (select "authorize", then Run) if phones say the script can't read Drive.
function authorize() {
  DriveApp.getFilesByName(DATA_NAME).hasNext();
  CacheService.getScriptCache().get('fails');
}

function answer(e) {
  let p = {};
  try { p = JSON.parse((e.postData && e.postData.contents) || '{}'); } catch (err) {}
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fails') || 0);
  if (fails >= MAX_FAILS) return json({ error: 'locked' });
  const code = PropertiesService.getScriptProperties().getProperty('PASSCODE');
  if (!code) return json({ error: 'setup' });
  if (String(p.code || '') !== code) { cache.put('fails', String(fails + 1), 900); return json({ error: 'code' }); }

  const data = salesData(cache);
  if (!data) return json({ error: 'missing' });

  if (p.a === 'photo') {
    const fileId = data.photos[p.id];          // only photos of bundles in the sales view
    if (!fileId) return json({ error: 'nophoto' });
    const blob = DriveApp.getFileById(fileId).getBlob();
    return json({ type: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) });
  }
  return json(data);
}

// The filtered notebook. Cached for a minute so a burst of photo requests reads Drive once.
function salesData(cache) {
  const hit = cache.get('data');
  if (hit) return JSON.parse(hit);
  let newest = null;
  const it = DriveApp.getFilesByName(DATA_NAME);
  while (it.hasNext()) {
    const f = it.next();
    const owner = f.getOwner();
    if (f.isTrashed() || !owner || owner.getEmail() !== Session.getEffectiveUser().getEmail()) continue;
    if (!newest || f.getLastUpdated() > newest.getLastUpdated()) newest = f;
  }
  if (!newest) return null;
  const all = JSON.parse(newest.getBlob().getDataAsString());

  if (FULL_VIEW) {
    // Everything Google viewers get, except Drive folder and sheet links (passcode phones can't open them).
    const full = { app: 'Block & Bundle', sales: true, full: true, updated: all.updated || newest.getLastUpdated().getTime(),
                   trips: all.trips || [], bundles: all.bundles || [], photos: all.photos || {}, fx: all.fx || null };
    try { cache.put('data', JSON.stringify(full), 60); } catch (err) {}   // over 100 KB: just skip the cache
    return full;
  }

  const bundles = (all.bundles || []).filter(b => SHOW.indexOf(b.status) >= 0).map(b => {
    const o = {};
    BUNDLE_FIELDS.forEach(k => { if (b[k] !== undefined) o[k] = b[k]; });
    return o;
  });
  // Every trip is listed, even one with nothing marked yet (name and date only, no currency or rate).
  const trips = (all.trips || []).map(t => ({ id: t.id, name: t.name, created: t.created }));
  const photos = {};
  bundles.forEach(b => (b.photos || []).forEach(id => { if (all.photos && all.photos[id]) photos[id] = all.photos[id]; }));

  const out = { app: 'Block & Bundle', sales: true, updated: all.updated || newest.getLastUpdated().getTime(), trips: trips, bundles: bundles, photos: photos };
  try { cache.put('data', JSON.stringify(out), 60); } catch (err) {}   // over 100 KB: just skip the cache
  return out;
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
