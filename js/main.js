// Drishti — your newspaper, read section by section.
// Upload today's e-paper (PDF) or photos of the pages; every story is laid out by section with the paper's own photos.
import { PAPERS, today, loadPapers, removePaper, pageUrl, getPaper, markPaperRead, addPaper, resumePaper, isBusy, ensureBody, explainStory, polishStory } from './paper.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = { get: (k, d) => { try { const v = localStorage.getItem('drishti.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('drishti.' + k, JSON.stringify(v)); } catch {} } };
const S = { set: Object.assign({ key: '', size: 1 }, LS.get('paper.settings', {})) };
// keep a Gemini key saved by the earlier version of the app
if (!S.set.key) { const old = LS.get('settings', {}); if (old.key) S.set.key = old.key; }
const saveSet = () => { LS.set('paper.settings', S.set); document.documentElement.style.setProperty('--fs', S.set.size); };
document.documentElement.style.setProperty('--fs', S.set.size);

const ICON = {
  back: '<path d="M15 18l-6-6 6-6"/>', papers: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 8h3v9a2 2 0 0 1-2 2"/><path d="M7 9h7M7 12h7M7 15h4"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  up: '<path d="M12 16V4M6 10l6-6 6 6"/><path d="M4 20h16"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chev: '<path d="M9 6l6 6-6 6"/>', page: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M8 7h8M8 11h8M8 15h5"/>', spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-3.8M8.2 13l7.6 3.8"/>'
};
const ic = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }

// ---------- sections ----------
const SECS = [['front', 'Front page'], ['Mumbai', 'Mumbai'], ['India', 'India'], ['World', 'World'], ['Business', 'Business'], ['Sports', 'Sports'], ['Entertainment', 'Entertainment'], ['Opinion', 'Opinion'], ['Other', 'More news']];
const frontPage = (p) => { for (let i = 0; i < p.pages; i++) if (p.stories.filter((x) => x.pg === i).length >= 3) return i; return 0; };
const secOf = (p, x) => x.pg === frontPage(p) ? 'front' : SECS.some(([k]) => k === x.place) ? x.place : 'Other';
const wordsOf = (t) => (t || '').split(/\s+/).filter(Boolean).length;
const sents = (t) => (t || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+["’”]?(\s|$)|[^.!?]+$/g)?.map((x) => x.trim()) || [];
function lede(t, max) { let out = ''; for (const s of sents(t)) { if (out && wordsOf(out + ' ' + s) > max) break; out += (out ? ' ' : '') + s; } const w = (out || t || '').split(/\s+/).filter(Boolean); return w.length > max * 1.3 ? w.slice(0, max).join(' ') + '…' : w.join(' '); }
const excerpt = (x, max) => lede(x.b || x.s, max);
function ordered(p, sec) {
  const list = p.stories.filter((x) => secOf(p, x) === sec);
  return list.sort((a, b) => (b.imp + (b.pics?.length ? 0.6 : 0) + Math.min(wordsOf(b.b), 600) / 600) - (a.imp + (a.pics?.length ? 0.6 : 0) + Math.min(wordsOf(a.b), 600) / 600) || a.pg - b.pg);
}

// a photo cut out of the page: the page image shown through a window sized to the photo
const pic = (p, x, k = 0, cls = '') => { const b = x.pics?.[k]; if (!b) return ''; return `<div class="ph ${cls}" data-pbg="${p.id}:${x.pg}" data-box="${b.join(',')}"></div>`; };
async function hydrate() {
  for (const el of document.querySelectorAll('[data-pbg]')) {
    if (el.dataset.done) continue; el.dataset.done = 1;
    const [id, pg] = el.dataset.pbg.split(':'); const url = await pageUrl(id, Number(pg)); if (!url) { el.remove(); continue; }
    const [y0, x0, y1, x1] = el.dataset.box.split(',').map(Number).map((v, i) => v + (i < 2 ? 4 : -4));
    const im = new Image(); im.src = url; await im.decode().catch(() => {});
    const W = im.naturalWidth || 1000, H = im.naturalHeight || 1400; const bw = (x1 - x0) / 1000, bh = (y1 - y0) / 1000;
    if (bw <= 0 || bh <= 0) { el.remove(); continue; }
    el.style.aspectRatio = `${(bw * W).toFixed(1)} / ${(bh * H).toFixed(1)}`;
    el.style.backgroundImage = `url(${url})`;
    el.style.backgroundSize = `${(100 / bw).toFixed(3)}% ${(100 / bh).toFixed(3)}%`;
    el.style.backgroundPosition = `${bw < 1 ? ((x0 / 1000) / (1 - bw) * 100).toFixed(3) : 0}% ${bh < 1 ? ((y0 / 1000) / (1 - bh) * 100).toFixed(3) : 0}%`;
  }
  for (const im of document.querySelectorAll('img[data-pimg]')) { if (im.src) continue; const [id, i] = im.dataset.pimg.split(':'); const u = await pageUrl(id, Number(i)); if (u) im.src = u; }
}

// ---------- highlights ----------
const AUTO_HL = /(₹\s?[\d,.]+(?:\s?(?:crore|cr|lakh|bn|billion|million|mn))?|\bRs\.?\s?[\d,.]+(?:\s?(?:crore|cr|lakh))?|\b\d+(?:\.\d+)?\s?(?:%|per cent|percent)|\b\d[\d,.]*\s(?:crore|lakh|km|kg|tonnes|people|persons|deaths|dead|injured|years|days|hours|months|students|passengers|flats|seats)\b)/gi;
function hl(text, phrases) {
  let h = esc(text);
  const list = (phrases || []).filter((ph) => text.includes(ph)).sort((a, b) => b.length - a.length);
  if (list.length) { for (const ph of list) { const e = esc(ph); h = h.split(e).join(`\u0001${e}\u0002`); } return h.replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>'); }
  return h.replace(AUTO_HL, '<mark>$1</mark>');
}
const readPct = (p) => { const n = p.stories.length; const r = (p.readIds || []).filter((id) => p.stories.some((x) => x.id === id)).length; return { n, r, pct: n ? Math.round(r * 100 / n) : 0 }; };

// ---------- screens ----------
const topbar = (left = '') => `<header class="top"><div class="tl">${left || '<a href="#/" class="brand">Drishti</a>'}</div><div class="tr"><a href="#/papers" aria-label="Upload or change paper">${ic('papers', 22)}</a><a href="#/settings" aria-label="Settings">${ic('set', 21)}</a></div></header>`;
const back = (href, label) => `<a href="${href}" class="bk">${ic('back', 20)}<span>${esc(label)}</span></a>`;
const fmtDay = (p) => new Date(p.at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function statusLine(p) {
  if (p.status === 'ready' && !isBusy(p)) return '';
  const tot = p.total || p.pages, done = p.readPages.length;
  if (p.status === 'loading') return `<div class="status">Opening your paper…</div>`;
  if (isBusy(p) && done < tot) return `<div class="status">Reading page ${Math.min(done + 1, tot)} of ${tot} · ${p.stories.length} stories so far<div class="bar"><i style="width:${Math.round(done / Math.max(1, tot) * 100)}%"></i></div></div>`;
  if (p.status === 'paused' && done < tot) return `<div class="status warn">${esc(p.error || 'Paused')} <button data-act="resume" data-id="${p.id}">Continue</button></div>`;
  return '';
}

function uploadCard(big) {
  return `<div class="up ${big ? 'big' : ''}">
  ${big ? `<div class="up-t">Today’s paper, the easy way</div><p>Upload your e-paper and Drishti lays it out section by section, with the paper’s own photos.</p>` : '<div class="up-t sm">Add a newspaper</div>'}
  <label class="btn solid">${ic('up', 20)} Upload e-paper PDF<input type="file" accept="application/pdf,.pdf" data-upload hidden></label>
  <label class="btn line">${ic('cam', 20)} Photos of the pages<input type="file" accept="image/*" multiple data-upload hidden></label>
  <p class="hint">${S.set.key ? 'For photos, select all the pages together, in page order.' : 'The PDF works without any setup. Photos of pages need a free Gemini key in Settings.'}</p></div>`;
}

function viewHome() {
  const p = PAPERS.list[0];
  if (!p) return `${topbar()}<main class="wrap">${uploadCard(true)}</main>`;
  return viewPaper(p.id, 'front');
}

function viewPaper(pid, sec) {
  const p = getPaper(pid); if (!p) return viewHome();
  sec = sec ? decodeURIComponent(sec) : 'front';
  const counts = {}, rc = {}; for (const x of p.stories) { const k = secOf(p, x); counts[k] = (counts[k] || 0) + 1; if ((p.readIds || []).includes(x.id)) rc[k] = (rc[k] || 0) + 1; }
  if (!counts[sec] && sec !== 'front') sec = 'front';
  const tabs = SECS.filter(([k]) => counts[k] || k === 'front').map(([k, l]) => `<a href="#/p/${p.id}/${k}" class="${k === sec ? 'on' : ''}">${l}<em>${rc[k] || 0}/${counts[k] || 0}</em></a>`).join('');
  setTimeout(() => $('#tabs .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }), 0);
  const list = ordered(p, sec); const read = p.readIds || [];
  const rd = (x) => read.includes(x.id) ? ' rd' : '';
  const kick = (x) => `<div class="kick">${sec === 'front' ? esc(SECS.find(([k]) => k === (SECS.some(([k2]) => k2 === x.place) ? x.place : 'Other'))?.[1] || '') + ' · ' : ''}Page ${x.pg + 1}</div>`;
  // newspaper layout: lead story, then pairs side by side, then "In brief"
  const lead = list[0];
  const rest = list.slice(1);
  const feature = rest.filter((x) => x.pics?.length || x.imp >= 3 || wordsOf(x.b) > 220);
  const briefs = rest.filter((x) => !feature.includes(x));
  const pairs = []; for (let k = 0; k < feature.length; k += 2) pairs.push(feature.slice(k, k + 2));
  const card = (x) => `<a class="col${rd(x)}" href="#/s/${x.id}">${pic(p, x, 0, 'sm')}${kick(x)}<h3>${esc(x.h)}</h3><p>${esc(excerpt(x, 34))}</p></a>`;
  const body = !list.length ? `<div class="empty">${isBusy(p) ? 'Finding the stories…' : 'No stories in this section.'}</div>` : `
    <a class="lead${rd(lead)}" href="#/s/${lead.id}">${kick(lead)}<h2>${esc(lead.h)}</h2>${pic(p, lead, 0, 'lg')}<p class="deck">${esc(excerpt(lead, 60))}</p><span class="more">Read full story ${ic('chev', 15)}</span></a>
    ${pairs.map((pr) => `<div class="row2">${pr.map(card).join('')}${pr.length === 1 ? '<span></span>' : ''}</div>`).join('')}
    ${briefs.length ? `<div class="briefs"><div class="bh">In brief</div>${briefs.map((x) => `<a class="brief${rd(x)}" href="#/s/${x.id}"><h4>${esc(x.h)}</h4><p>${esc(excerpt(x, 26))}</p></a>`).join('')}</div>` : ''}`;
  return `${topbar()}<main class="wrap">
  <div class="mast"><div class="mname">${esc(p.name)}</div><div class="mdate">${fmtDay(p)} · ${p.total || p.pages} pages · ${p.stories.length} stories</div></div>
  ${(() => { const q = readPct(p); return q.n ? `<div class="prog"><div class="pr-t"><b>${q.pct}% read</b><span>${q.r} of ${q.n} stories${q.pct >= 100 ? ' · all done ✓' : ''}</span></div><div class="bar"><i style="width:${q.pct}%"></i></div></div>` : ''; })()}
  ${statusLine(p)}
  <nav class="tabs" id="tabs">${tabs}</nav>
  <section class="paper">${body}</section>
  <a class="pages-link" href="#/pg/${p.id}/${frontPage(p)}">${ic('page', 18)} See the original pages</a>
  </main>`;
}

function viewStory(sid) {
  const pid = (sid || '').split('-')[0]; const p = getPaper(pid); const x = p?.stories.find((y) => y.id === sid);
  if (!x) return `${topbar(back('#/', 'Back'))}<main class="wrap"><div class="empty">This story is no longer on this phone.</div></main>`;
  markPaperRead(p, sid);
  const sec = secOf(p, x); const secName = SECS.find(([k]) => k === sec)[1];
  const list = ordered(p, sec); const k = list.indexOf(x); const nx = list[k + 1], pv = list[k - 1];
  const paras = x.pol ? x.pol.paras : (x.b || '').split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
  const broken = !x.b || wordsOf(x.b) < 90;
  const key = S.set.key;
  // tidy the text (and pick highlights) with AI; first refill the text from the page picture if the PDF gave too little
  if (key && !x.pol) setTimeout(async () => {
    try {
      if (broken && !x.fixed) { await ensureBody(p, x, key, true); x.fixed = 1; x.pol = null; }
      await polishStory(p, x, key);
      if ($('#body')?.dataset.sid === x.id) { $('#body').innerHTML = bodyHtml(x.pol.paras, x.pol.hl); $('#pts').innerHTML = ptsHtml(x.pol.pts); $('#tidy')?.remove(); }
    } catch { $('#tidy')?.remove(); }
    if (nx && !nx.pol) polishStory(p, nx, key).catch(() => {});
  }, 0);
  return `${topbar(back(`#/p/${p.id}/${sec}`, secName))}<main class="wrap story">
  <div class="kick">${esc(secName)} · Page ${x.pg + 1}${x.k ? ' · ' + esc(x.k) : ''}</div>
  <h1>${esc(x.h)}</h1>
  <div class="byline">${esc(p.name)} · ${new Date(p.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
  ${pic(p, x, 0, 'lg')}
  <div id="pts">${x.pol ? ptsHtml(x.pol.pts) : ''}</div>
  ${key && !x.pol ? '<p class="tidy" id="tidy">Tidying the text and marking the key facts…</p>' : ''}
  <div class="body dc" id="body" data-sid="${x.id}">${paras.length ? bodyHtml(paras, x.pol?.hl) : `<p class="muted">${key ? 'Getting the text from the page…' : 'This story’s text could not be read from the PDF. Open the original page below.'}</p>`}</div>
  ${pic(p, x, 1, 'lg')}
  <div class="tools">${S.set.key ? `<button class="chip" data-act="explain" data-id="${x.id}">${ic('spark', 16)} Explain it simply</button>` : ''}<button class="chip" data-act="share" data-id="${x.id}">${ic('share', 16)} Share</button><a class="chip" href="#/pg/${p.id}/${x.pg}">${ic('page', 16)} Original page</a></div>
  <div id="ex">${x.ex ? exHtml(x.ex) : ''}</div>
  <nav class="nextprev">${pv ? `<a href="#/s/${pv.id}" class="np"><span>Previous</span><b>${esc(pv.h)}</b></a>` : '<span></span>'}${nx ? `<a href="#/s/${nx.id}" class="np r"><span>Next in ${esc(secName)}</span><b>${esc(nx.h)}</b></a>` : `<a href="#/p/${p.id}/${sec}" class="np r"><span>Done</span><b>Back to ${esc(secName)}</b></a>`}</nav>
  </main>`;
}
const bodyHtml = (paras, phrases) => paras.map((t) => `<p>${hl(t, phrases)}</p>`).join('');
const ptsHtml = (pts) => pts?.length ? `<div class="keypts"><div class="bh">Key points</div><ul>${pts.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : '';
const exHtml = (t) => `<div class="explain"><div class="bh">Explained simply</div>${t.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => /^(what happened|the background|background|why it matters( to you)?|what happens next)\s*:?$/i.test(l.replace(/[*#]/g, '')) ? `<h5>${esc(l.replace(/[*#:]/g, ''))}</h5>` : `<p>${esc(l.replace(/^[-*•]\s*/, ''))}</p>`).join('')}</div>`;

function viewPage(pid, i) {
  const p = getPaper(pid); if (!p) return viewHome(); i = Math.max(0, Math.min(Number(i) || 0, p.pages - 1));
  const strip = Array.from({ length: p.pages }, (_, k) => `<a href="#/pg/${pid}/${k}" class="${k === i ? 'on' : ''}"><img data-pimg="${pid}:${k}" alt=""><span>${k + 1}</span></a>`).join('');
  setTimeout(() => $('#strip .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }), 50);
  return `${topbar(back(`#/p/${pid}/front`, 'Back to sections'))}<main class="wrap pagev">
  <div class="pghead"><b>Page ${i + 1} of ${p.pages}</b>${p.stories.some((x) => x.pg === i) ? `<span>${p.stories.filter((x) => x.pg === i).length} stories</span>` : ''}</div>
  <div class="pgimg"><img data-pimg="${pid}:${i}" alt="Page ${i + 1}"></div>
  <div class="strip" id="strip">${strip}</div>
  ${p.stories.filter((x) => x.pg === i).map((x) => `<a class="brief" href="#/s/${x.id}"><h4>${esc(x.h)}</h4></a>`).join('')}</main>`;
}

function viewPapers() {
  const list = PAPERS.list.map((p) => `<div class="pp"><a href="#/p/${p.id}/front" class="pth"><img data-pimg="${p.id}:${frontPage(p)}" alt=""></a><a href="#/p/${p.id}/front" class="pinfo"><b>${esc(p.name)}</b><span>${p.day === today() ? 'Today' : new Date(p.at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · ${p.stories.length} stories · ${readPct(p).pct}% read</span>${statusLine(p)}</a><button data-act="del" data-id="${p.id}" aria-label="Delete">${ic('x', 18)}</button></div>`).join('');
  return `${topbar(back('#/', 'Back'))}<main class="wrap">${uploadCard(false)}${list ? `<div class="bh mt">Your papers</div>${list}<p class="hint">Papers stay on this phone for 7 days.</p>` : ''}</main>`;
}

function viewSettings() {
  return `${topbar(back('#/', 'Back'))}<main class="wrap set">
  <div class="bh">Text size</div><div class="sizes">${[0.9, 1, 1.12, 1.25].map((v) => `<button data-act="size" data-v="${v}" class="${S.set.size === v ? 'on' : ''}" style="font-size:${16 * v}px">Aa</button>`).join('')}</div>
  <div class="bh mt">Gemini key (optional)</div>
  <p class="hint">Not needed for e-paper PDFs. Add a free key from aistudio.google.com to read photos of pages, fill in any story whose text the PDF hides, and explain stories simply.</p>
  <input id="key" type="password" placeholder="Paste your Gemini API key" value="${esc(S.set.key)}"><button class="btn solid" data-act="savekey">Save key</button>
  </main>`;
}

// ---------- router ----------
function route() { return (location.hash || '#/').replace(/^#\/?/, '').split('/'); }
let busyRender = 0;
function render() {
  const [r, a, b] = route(); let html;
  if (r === 'p') html = viewPaper(a, b); else if (r === 's') html = viewStory(a); else if (r === 'pg') html = viewPage(a, b);
  else if (r === 'papers') html = viewPapers(); else if (r === 'settings') html = viewSettings(); else html = viewHome();
  $('#app').innerHTML = html; hydrate();
}
const onUpdate = () => { clearTimeout(busyRender); busyRender = setTimeout(() => { const [r] = route(); if (r === 's') return; const y = window.scrollY; render(); window.scrollTo(0, y); }, 400); };
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-upload]') || !e.target.files?.length) return;
  const files = [...e.target.files]; e.target.value = '';
  const isPdf = files.length === 1 && /pdf/i.test(files[0].type || files[0].name);
  if (!isPdf && !S.set.key) { toast('Photos of pages need a Gemini key. Add it in Settings, or upload the PDF.'); return; }
  addPaper(files, S.set.key, onUpdate);
  setTimeout(() => { const p = PAPERS.list[0]; if (p) location.hash = `#/p/${p.id}/front`; }, 300);
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return; const act = b.dataset.act, id = b.dataset.id;
  if (act === 'del') { const p = getPaper(id); if (p && confirm(`Delete ${p.name}?`)) { await removePaper(id); render(); } }
  else if (act === 'resume') { const p = getPaper(id); if (p) resumePaper(p, S.set.key, onUpdate); }
  else if (act === 'size') { S.set.size = Number(b.dataset.v); saveSet(); render(); }
  else if (act === 'savekey') { S.set.key = $('#key').value.trim(); saveSet(); toast(S.set.key ? 'Key saved' : 'Key removed'); }
  else if (act === 'explain') { const p = getPaper(id.split('-')[0]); const x = p?.stories.find((y) => y.id === id); if (!x) return; b.disabled = true; b.textContent = 'Explaining…'; try { await explainStory(p, x, S.set.key); $('#ex').innerHTML = exHtml(x.ex); b.remove(); } catch { toast('The AI is busy. Try again in a minute.'); b.disabled = false; b.textContent = 'Explain it simply'; } }
  else if (act === 'share') { const p = getPaper(id.split('-')[0]); const x = p?.stories.find((y) => y.id === id); if (!x) return; const t = `${x.h}\n\n${lede(x.b || x.s, 60)}\n\n— ${p.name}, page ${x.pg + 1}`; if (navigator.share) navigator.share({ title: x.h, text: t }).catch(() => {}); else window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank'); }
});

(async function start() {
  await loadPapers(); render();
  if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').catch(() => {}); let r = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!r) { r = true; location.reload(); } }); }
})();
