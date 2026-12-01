// Today's Paper: newspapers you upload (e-paper PDF or photos of pages), read page by page on this phone.
// Pages and stories stay on this phone (IndexedDB). E-paper PDFs are split into stories on the phone;
// photos are read by Gemini with your own key, which also writes the simple summaries.
import { parsePage, looksReadable, firstSentences, guessPlace, pageSection, pageZones, MUMBAI_RE } from './layout.js';

const DB = 'drishti-paper';
let dbp;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('papers', { keyPath: 'id' }); d.createObjectStore('pages'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode); const req = fn(t.objectStore(store)); t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); });
}

export const PAPERS = { list: [], busy: new Set() };
export const today = () => new Date(Date.now() + 5.5 * 3.6e6).toISOString().slice(0, 10);

export async function loadPapers() {
  try {
    const all = await tx('papers', 'readonly', (s) => s.getAll()) || [];
    const cut = Date.now() - 8 * 864e5;
    for (const p of all.filter((p) => p.at < cut)) await removePaper(p.id, p);
    PAPERS.list = all.filter((p) => p.at >= cut).sort((a, b) => b.at - a.at);
    for (const p of PAPERS.list) if (p.text?.some(Boolean) && (p.v || 1) < 11) { const keep = {}; const readH = new Set(p.stories.filter((x) => (p.readIds || []).includes(x.id)).map((x) => x.h)); for (const x of p.stories) keep[x.h] = x; p.readIds = []; for (let i = 0; i < p.pages; i++) if (p.text[i] && p.tl[i]) { p.labels[i] = ''; parseLocal(p, i); } for (const x of p.stories) { const k = keep[x.h]; if (k) { if (k.w) Object.assign(x, { s: k.s, w: k.w, k: k.k, imp: k.imp, place: k.place }); if (k.pol) x.pol = k.pol; if (k.ex) x.ex = k.ex; } if (readH.has(x.h)) p.readIds.push(x.id); } p.v = 11; savePaper(p); }
    for (const p of PAPERS.list) if (p.status === 'reading' || p.status === 'loading') { p.status = p.pages && p.readPages.length >= p.pages ? 'ready' : 'paused'; p.error = p.status === 'paused' ? 'Reading stopped when the app was closed.' : ''; }
  } catch (e) { console.warn('papers', e); }
  return PAPERS.list;
}
const savePaper = (p) => tx('papers', 'readwrite', (s) => s.put(JSON.parse(JSON.stringify(p))));
export async function removePaper(id, known) {
  const p = known || PAPERS.list.find((x) => x.id === id);
  await tx('papers', 'readwrite', (s) => s.delete(id));
  if (p) await tx('pages', 'readwrite', (s) => { for (let i = 0; i < (p.pages || 0); i++) s.delete(id + ':' + i); });
  PAPERS.list = PAPERS.list.filter((x) => x.id !== id);
}
const urls = {};
export async function pageUrl(id, i) {
  const k = id + ':' + i; if (urls[k]) return urls[k];
  const b = await tx('pages', 'readonly', (s) => s.get(k));
  return b ? (urls[k] = URL.createObjectURL(b)) : '';
}
export const getPaper = (id) => PAPERS.list.find((p) => p.id === id);
export function markPaperRead(p, sid) { p.readIds = p.readIds || []; if (!p.readIds.includes(sid)) { p.readIds.push(sid); savePaper(p); } }

// ---------- turning files into page images ----------
const PDFJS = new URL('./vendor/', import.meta.url).href;
async function pdfPages(file, onPage) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const n = Math.min(doc.numPages, 60);
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const v = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(3, 2000 / v.width) });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    // the PDF's own text with positions (0-1000 on both axes), so story text never has to be retyped by the AI
    let tl = [];
    try {
      const tc = await page.getTextContent();
      for (const t of tc.items) {
        if (!t.str || !t.str.trim()) continue;
        const [a, b, c2, d, e, f] = t.transform; if (Math.abs(b) > 0.01 || Math.abs(c2) > 0.01) continue; // skip rotated text
        const size = Math.hypot(c2, d) || Math.abs(d) || t.height || 8;
        const [x, yb] = v.convertToViewportPoint(e, f);
        tl.push([Math.round(x * 10) / 10, Math.round((yb - size * 0.85) * 10) / 10, Math.round((t.width || 0) * 10) / 10, Math.round(size * 10) / 10, t.str]);
      }
    } catch {}
    // where the photos sit on the page (from the PDF's drawing instructions), so each story can show its own picture
    let imgs = [];
    try {
      const ops = await page.getOperatorList(); const O = pdfjs.OPS;
      let m = [1, 0, 0, 1, 0, 0]; const st = [];
      const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
      const PAINT = new Set([O.paintImageXObject, O.paintJpegXObject, O.paintInlineImageXObject, O.paintImageXObjectRepeat].filter((x) => x != null));
      for (let k = 0; k < ops.fnArray.length; k++) {
        const fn = ops.fnArray[k], a = ops.argsArray[k];
        if (fn === O.save) st.push(m); else if (fn === O.restore) m = st.pop() || m;
        else if (fn === O.transform) m = mul(m, a);
        else if (fn === O.paintFormXObjectBegin) { st.push(m); if (Array.isArray(a?.[0]) && a[0].length === 6) m = mul(m, a[0]); }
        else if (fn === O.paintFormXObjectEnd) m = st.pop() || m;
        else if (PAINT.has(fn)) {
          const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => v.convertToViewportPoint(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]));
          const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
          const b = [Math.min(...ys) / v.height, Math.min(...xs) / v.width, Math.max(...ys) / v.height, Math.max(...xs) / v.width].map((q) => Math.round(Math.max(0, Math.min(1, q)) * 1000));
          const area = (b[2] - b[0]) * (b[3] - b[1]) / 1e6;
          if (area > 0.006 && area < 0.5 && b[2] - b[0] > 40 && b[3] - b[1] > 40) imgs.push(b);
        }
      }
    } catch (e) { console.warn('images', e); }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    await onPage(blob, i - 1, n, tl, [v.width, v.height], imgs);
    page.cleanup();
  }
}
async function photoBlob(file) {
  const bmp = await createImageBitmap(file);
  const sc = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
}
const toB64 = (blob) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });

// ---------- Gemini ----------
async function gemini(key, parts, json, maxOut, lite) {
  const models = lite ? ['gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.0-flash-lite', 'gemini-2.0-flash', 'gemini-2.5-flash'] : ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite'];
  for (let attempt = 0; attempt < 4; attempt++) {
    let limited = false;
    for (const model of models) {
      const cfg = { temperature: 0.1, maxOutputTokens: maxOut, ...(json ? { responseMimeType: 'application/json' } : {}) };
      if (/2\.5|latest/.test(model)) cfg.thinkingConfig = { thinkingBudget: 0 };
      let r;
      try { r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts }], generationConfig: cfg }) }); }
      catch { throw new Error('offline'); }
      if (r.status === 429 || r.status === 503) { limited = true; continue; }
      if (r.status === 400 || r.status === 403) { const t = await r.text(); if (/API key/i.test(t)) throw new Error('key'); continue; }
      if (!r.ok) continue;
      const j = await r.json();
      const out = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (!out) continue;
      if (!json) return out.trim();
      try { return JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()); } catch { continue; }
    }
    if (!limited) break;
    if (attempt >= 1) break; // do not keep the reader waiting
    await new Promise((r) => setTimeout(r, 20000)); // free limit: wait once and try again
  }
  throw new Error('limit');
}
// Step 1 (fast): find the stories on a page. No full text here, so each page takes seconds.
const FIND = `You are looking at one page of an Indian newspaper. Find every news story, column and article on it. Skip advertisements, classifieds, obituaries, mastheads, page indexes, weather boxes, puzzles and horoscopes.
Return only JSON: {"paper":"newspaper name if printed on this page, else empty","label":"what this page is in 1-2 words, e.g. Front page, Mumbai, Nation, World, Business, Sports, Entertainment, Editorial","stories":[{"h":"headline as printed","k":"topic in 1-2 words","s":"what happened, in two short simple sentences","w":"why it matters to a reader in Mumbai, one short sentence","place":"Mumbai|India|World|Business|Sports|Entertainment|Other","imp":1-5 (5 = lead story of the page, 1 = small brief),"box":[ymin,xmin,ymax,xmax] (the whole story incl. headline and text, each 0-1000),"pic":[ymin,xmin,ymax,xmax] of the story's main photo if it has one (not ads or logos), else null}]}
Use only what is printed. Do not invent anything.`;
async function findStories(key, blob) {
  return gemini(key, [{ inline_data: { mime_type: 'image/jpeg', data: await toB64(blob) } }, { text: FIND }], true, 6000);
}
const clampBox = (b) => Array.isArray(b) && b.length === 4 && b.every((x) => typeof x === 'number') ? b.map((x) => Math.max(0, Math.min(1000, Math.round(x)))) : null;
// Step 2 (only when you open a story without PDF text, e.g. a photo): type out the full text from a crop of the page
export async function ensureBody(p, x, key, force) {
  if (x.b && !force) return x.b;
  const blob = await tx('pages', 'readonly', (s) => s.get(p.id + ':' + x.pg));
  let img = blob;
  if (x.box) {
    const bmp = await createImageBitmap(blob); const [y0, x0, y1, x1] = x.box; const pad = 15;
    const sx = Math.max(0, (x0 - pad) / 1000) * bmp.width, sy = Math.max(0, (y0 - pad) / 1000) * bmp.height;
    const sw = Math.min(1, (x1 + pad) / 1000) * bmp.width - sx, sh = Math.min(1, (y1 + pad) / 1000) * bmp.height - sy;
    const c = document.createElement('canvas'); c.width = Math.round(sw); c.height = Math.round(sh);
    c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    img = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  }
  const t = await gemini(key, [{ inline_data: { mime_type: 'image/jpeg', data: await toB64(img) } }, { text: `Type out the full text of the news story titled "${x.h}" from this newspaper clipping, in reading order, joining text across columns. Fix broken hyphenation. Separate paragraphs with a blank line. Leave out the headline, photo captions and anything that belongs to other stories. Return plain text only.` }], false, 8000);
  x.b = t; await savePaper(p); return t;
}

function addStories(p, i, list) {
  p.stories = p.stories.filter((x) => x.pg !== i);
  list.forEach((x, k) => p.stories.push({ id: `${p.id}-${i}-${k}`, pg: i, h: x.h, k: x.k || '', b: x.b || '', s: x.s || '', w: x.w || '', place: x.place || 'Other', imp: x.imp || 2, box: x.box || null, pics: x.pics || [] }));
}
// which story a photo belongs to: the one whose columns cover it, sitting inside it or just above/below it
function photoOwner(im, stories) {
  const [y0, x0, y1, x1] = im; const w = x1 - x0, h = y1 - y0, area = w * h;
  let best = null, bestScore = 0;
  for (const st of stories) {
    if (!st.box) continue; const [b0, a0, b1, a1] = st.box; const bw = a1 - a0, barea = bw * (b1 - b0);
    if (area > barea * 1.6 || w > bw * 1.25) continue; // a picture bigger than the story belongs to something else (often a whole feature)
    const ix = Math.max(0, Math.min(x1, a1) - Math.max(x0, a0)), iy = Math.max(0, Math.min(y1, b1) - Math.max(y0, b0));
    let sc = 0;
    if ((ix * iy) / area >= 0.6 && (y0 + y1) / 2 <= b0 + (b1 - b0) * 0.62) sc = 3; // the photo sits inside the story, in its upper part (ads sit at the bottom)
    else if (ix / w >= 0.85 && y1 <= b0 + 15 && b0 - y1 < 30) sc = 2; // directly above the headline, same columns
    else continue;
    sc += (st.imp || 2) * 0.1;
    if (sc > bestScore) { bestScore = sc; best = st; }
  }
  return best;
}
// PDF page with real text: split on the phone, instantly
function parseLocal(p, i) {
  const [W, H] = p.dims[i];
  const sec = pageSection(p.tl[i], H);
  if (sec && !p.labels[i]) p.labels[i] = sec;
  // a page without its own label continues the section before it (papers run sections page after page)
  let secUse = sec; if (!secUse) { for (let k = i - 1; k >= 0 && k >= i - 3; k--) if (p.secLabels?.[k]) { secUse = p.secLabels[k]; break; } }
  // an unlabelled page that is mostly money news is the business page
  const BIZ = /\b(sensex|nifty|stake|shares?|stocks?|ipo|investors?|crore|cr|economy|gdp|iip|inflation|rbi|sebi|board|acquire|acquisition|merger|revenue|profits?|quarter|q[1-4]|trade talks|refinery|markets?|company|firm|ceo|valuation|funding|startup|tariffs?|exports?)\b/gi;
  const found0 = parsePage(p.tl[i], W, H); const found = found0;
  if (!sec && found0.length >= 3 && found0.filter((x) => ((x.h + ' ' + x.b.slice(0, 500)).match(BIZ) || []).length >= 3).length >= found0.length * 0.5) secUse = 'Business';
  p.secLabels = p.secLabels || []; p.secLabels[i] = sec;
  const list = found.map((x) => ({ ...x, s: firstSentences(x.b), place: sec ? sec : secUse === 'Business' || ((x.h + ' ' + x.b.slice(0, 500)).match(BIZ) || []).length >= 4 ? 'Business' : MUMBAI_RE.test(x.h + ' ' + x.b.slice(0, 300)) ? 'Mumbai' : secUse && secUse !== 'Mumbai' ? secUse : guessPlace(x.h, x.b), pics: [] }));
  // a section label part-way down the page applies to the stories below it
  const zones = pageZones(p.tl[i], H);
  if (zones.length) for (const x of list) { const top = (x.box?.[0] || 0) / 1000 * H; const z = zones.filter(([y]) => y <= top + 5).pop(); if (z) x.place = z[1]; }
  for (const im of p.imgs?.[i] || []) { const st = photoOwner(im, list); if (st && st.pics.length < 2) st.pics.push(im); }
  addStories(p, i, list);
  if (!p.readPages.includes(i)) p.readPages.push(i);
}
// AI touch: simple summary, why it matters, topic and importance (text only, small and fast)
async function enrichPage(p, key, i) {
  const st = p.stories.filter((x) => x.pg === i); if (!st.length) { p.enriched.push(i); return; }
  const list = st.map((x, k) => ({ i: k, h: x.h, t: x.b.slice(0, 700) }));
  const res = await gemini(key, [{ text: `These are the news stories from one page of an Indian newspaper. For each, write in very simple everyday English:
"s": what happened, two short sentences; "w": why it matters to a reader living in Mumbai, one short sentence; "k": topic in 1-2 words; "place": Mumbai, India, World, Business, Sports, Entertainment or Other; "imp": importance 1-5.
Also give "label": what this page is in 1-2 words (Front page, Mumbai, Nation, World, Business, Sports, Entertainment, Editorial...).
Return only JSON: {"label":"","stories":[{"i":0,"s":"","w":"","k":"","place":"","imp":3}]}
Use only facts in the text.

${JSON.stringify(list)}` }], true, 4000, true);
  if (res.label) p.labels[i] = String(res.label).slice(0, 30);
  for (const r of res.stories || []) { const x = st[r.i]; if (!x) continue; if (r.s) x.s = String(r.s); if (r.w) x.w = String(r.w); if (r.k) x.k = String(r.k); if (r.place && !p.secLabels?.[i]) x.place = r.place; if (r.imp) x.imp = Math.max(1, Math.min(5, Number(r.imp) || x.imp)); }
  p.enriched.push(i);
}
// photo, or a PDF without usable text: Gemini finds the stories in the picture
async function readVision(p, key, i) {
  const blob = await tx('pages', 'readonly', (s) => s.get(p.id + ':' + i));
  const res = await findStories(key, blob);
  if (i === 0 && res.paper && res.paper.length < 60) p.name = res.paper.trim();
  p.labels[i] = (res.label || '').slice(0, 30);
  addStories(p, i, (res.stories || []).filter((x) => x.h).map((x) => ({ h: String(x.h).trim(), k: String(x.k || ''), s: String(x.s || ''), w: String(x.w || ''), place: x.place || 'Other', imp: Math.max(1, Math.min(5, Number(x.imp) || 2)), box: clampBox(x.box), pics: clampBox(x.pic) ? [clampBox(x.pic)] : [] })));
  if (!p.readPages.includes(i)) p.readPages.push(i);
  p.enriched.push(i);
}
const errText = (e) => e.message === 'key' ? 'Your Gemini key was not accepted. Check it in Settings.' : e.message === 'offline' ? 'You went offline. Tap Continue to finish.' : 'Google’s free AI limit was reached for now. Tap Continue later to finish.';

// pages are handled while the rest are still opening; AI jobs run 3 at a time
async function run(p, key, onUpdate, feeder) {
  PAPERS.busy.add(p.id);
  p.enriched = p.enriched || []; p.status = 'reading'; p.error = ''; await savePaper(p); onUpdate();
  const queue = []; const waiters = []; let feeding = !!feeder, stop = false;
  const push = (i) => { queue.push(i); while (waiters.length) waiters.shift()(); };
  const plan = (i) => { if (p.text?.[i]) { if (!p.readPages.includes(i)) parseLocal(p, i); if (key && !p.enriched.includes(i)) push(i); } else if (!p.readPages.includes(i) || !p.enriched.includes(i)) push(i); };
  for (let i = 0; i < p.pages; i++) plan(i);
  const worker = async () => {
    while (!stop) {
      if (!queue.length) { if (!feeding) return; await new Promise((r) => waiters.push(r)); continue; }
      const i = queue.shift();
      try { if (p.text?.[i]) await enrichPage(p, key, i); else await readVision(p, key, i); }
      catch (e) { if (!p.text?.[i]) p.error = errText(e); if (e.message === 'key' || e.message === 'offline') stop = true; if (e.message === 'limit' && p.text?.[i]) stop = true; }
      await savePaper(p); onUpdate();
    }
  };
  const workers = key ? [worker(), worker(), worker()] : [];
  if (feeder) {
    try { await feeder((i) => { plan(i); savePaper(p); onUpdate(); }); }
    catch (e) { console.warn(e); p.error = 'Could not open every page of this file.'; }
    feeding = false; while (waiters.length) waiters.shift()();
  }
  await Promise.all(workers);
  p.status = p.readPages.length >= p.pages ? 'ready' : 'paused';
  if (p.status === 'ready' && !p.text?.some(Boolean)) p.error = '';
  if (p.status === 'paused' && !key) p.error = 'Photo pages need your free Gemini key. Add it in Settings, then tap Continue.';
  await savePaper(p); PAPERS.busy.delete(p.id); onUpdate();
}

export async function addPaper(files, key, onUpdate) {
  const isPdf = files.length === 1 && /pdf/i.test(files[0].type || files[0].name);
  const id = 'p' + Date.now();
  const p = { id, name: isPdf ? files[0].name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').slice(0, 50) : 'My newspaper', at: Date.now(), day: today(), pages: 0, readPages: [], labels: [], stories: [], readIds: [], tl: [], dims: [], imgs: [], text: [], enriched: [], v: 11, status: 'loading', error: '' };
  PAPERS.list.unshift(p); onUpdate();
  const feeder = async (push) => {
    if (isPdf) await pdfPages(files[0], async (blob, i, n, tl, dims, imgs) => { await tx('pages', 'readwrite', (s) => s.put(blob, id + ':' + i)); p.tl[i] = tl; p.dims[i] = dims; p.imgs[i] = imgs; p.text[i] = looksReadable(tl); p.pages = i + 1; p.total = n; push(i); });
    else for (const [i, f] of [...files].entries()) { const b = await photoBlob(f); await tx('pages', 'readwrite', (s) => s.put(b, id + ':' + i)); p.pages = i + 1; p.total = files.length; push(i); }
  };
  await run(p, key, onUpdate, feeder);
  if (!p.pages) { await removePaper(id); p.error = 'Could not open this file. Try the PDF again, or photos of the pages.'; onUpdate(); }
}
export async function resumePaper(p, key, onUpdate) { if (PAPERS.busy.has(p.id)) return; await run(p, key, onUpdate, null); }
export const isBusy = (p) => PAPERS.busy.has(p.id);

// a detailed, simple explainer of one paper story, kept with the story
export async function explainStory(p, x, key) {
  if (x.ex) return x.ex;
  const t = await gemini(key, [{ text: `Explain this newspaper story to a busy reader in Mumbai in simple, everyday English. Use these short sections, each 2-4 sentences, as plain text with the section name on its own line:
What happened
The background
Why it matters to you
What happens next
Use only facts in the story; if a section has nothing, skip it.

HEADLINE: ${x.h}
STORY: ${x.b.slice(0, 7000)}` }], false, 1500, true);
  x.ex = t.trim(); await savePaper(p); return x.ex;
}

export const savePaperPublic = (p) => savePaper(p);
export async function pageDims(p, i) { if (p.dims?.[i]) return p.dims[i]; const b = await tx('pages', 'readonly', (s) => s.get(p.id + ':' + i)); if (!b) return [1000, 1400]; const bm = await createImageBitmap(b); p.dims = p.dims || []; p.dims[i] = [bm.width, bm.height]; return p.dims[i]; }

// tidy one story for reading: proper paragraphs, stray bits removed, key facts to highlight, 3 key points
export async function polishStory(p, x, key) {
  if (x.pol) return x.pol;
  const res = await gemini(key, [{ text: `Below is the text of one newspaper story, pulled out of an e-paper PDF. It may have broken line order, a misplaced first letter, photo captions, photo credits, "continued on" notes, pull-quotes or bits of OTHER stories mixed in.
Clean it for reading WITHOUT rewriting: keep the reporter's own sentences and wording; only fix order, join broken lines, split into natural paragraphs (3-5 sentences each), and drop anything that is not part of the story titled "${x.h}".
Also give:
"hl": up to 8 short phrases copied exactly from the cleaned text that a reader must notice (key numbers, amounts, dates, names, decisions);
"pts": 3 key takeaways, each under 16 words, in simple English.
Return only JSON: {"paras":["..."],"hl":["..."],"pts":["..."]}

TEXT:
${(x.b || '').slice(0, 9000)}` }], true, 6000, true);
  const paras = (res.paras || []).map((t) => String(t).trim()).filter(Boolean);
  if (!paras.length) throw new Error('empty');
  x.pol = { paras, hl: (res.hl || []).map(String).filter((h) => h.length > 1 && h.length < 80), pts: (res.pts || []).map(String).slice(0, 3) };
  await savePaper(p); return x.pol;
}
