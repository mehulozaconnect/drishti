// Splits a newspaper PDF page into stories using the PDF's own text: font sizes and positions.
// Works on the phone in milliseconds, no AI needed. Items: [x, yTop, width, size, text] in page units.

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

export function looksReadable(items) {
  const txt = items.map((t) => t[4]).join(' ');
  if (txt.length < 400) return false;
  const good = (txt.match(/[A-Za-z0-9 ,.'’"“”\-:;()₹%]/g) || []).length;
  return good / txt.length > 0.85 && /\b(the|and|of|to|in)\b/i.test(txt);
}

// PDFs often split one printed line into several pieces (bold words, kerning). Join them back into whole lines.
function joinLines(items) {
  let its = items.filter((t) => t[4] && t[4].trim()).map((t) => [...t]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  // text drawn twice in the same place (outline / shadow effects): keep one copy
  const seen = new Map(); const keep = [];
  for (const t of [...its].sort((a, b) => b[4].length - a[4].length)) {
    const key = Math.round(t[1] / 2); let dup = false;
    for (const k2 of [key - 2, key - 1, key, key + 1, key + 2]) for (const o of seen.get(k2) || []) { const tol = Math.max(1.5, o[3] * 0.15); if (Math.abs(o[3] - t[3]) < o[3] * 0.08 && Math.abs(o[1] - t[1]) < o[3] * 0.2 && t[0] >= o[0] - tol && t[0] + t[2] <= o[0] + o[2] + tol && o[4].includes(t[4].trim())) { dup = true; break; } }
    if (dup) continue; keep.push(t); if (!seen.has(key)) seen.set(key, []); seen.get(key).push(t);
  }
  its = keep.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const lines = []; let band = [];
  for (const t of its) {
    const [x, y, w, sz] = t;
    band = band.filter((l) => y - l[1] < sz * 1.2);
    const l = band.find((l) => Math.abs(l[1] - y) < sz * 0.22 && Math.abs(l[3] - sz) < sz * 0.12 && x >= l[0] + l[2] - sz * 0.6 && x - (l[0] + l[2]) < sz * 0.5);
    if (l && x < l[0] + l[2] - sz * 0.3) { // overlaps text already on the line: the same words printed again
      if (t[4].trim().startsWith(l[4].trim()) || t[4].trim().length > l[4].trim().length * 1.5) { l[4] = t[4]; l[2] = Math.max(l[2], x + w - l[0]); }
      continue;
    }
    if (l) {
      const gap = x - (l[0] + l[2]);
      const sep = /\s$/.test(l[4]) || /^\s/.test(t[4]) || gap < sz * 0.12 ? '' : ' ';
      l[4] += sep + t[4]; l[2] = x + w - l[0];
    } else { const nl = [x, y, w, sz, t[4]]; lines.push(nl); band.push(nl); }
  }
  for (const l of lines) l[4] = l[4].replace(/\s+/g, ' ');
  // the same words printed twice on top of each other (shadow or outline effects) count once
  const out = [];
  for (const l of lines) { if (out.some((o) => o[4] === l[4] && Math.abs(o[0] - l[0]) < l[3] * 0.4 && Math.abs(o[1] - l[1]) < l[3] * 0.4)) continue; out.push(l); }
  return out;
}

export function parsePage(rawItems, W, H) {
  if (!rawItems?.length) return [];
  const items = joinLines(rawItems);
  // body text size: the size that carries the most characters
  const bySize = {};
  for (const t of items) { const k = Math.round(t[3] * 2) / 2; bySize[k] = (bySize[k] || 0) + t[4].length; }
  const B = Number(Object.entries(bySize).sort((a, b) => b[1] - a[1])[0][0]);
  const isHead = (t) => t[3] >= B * 1.4 && t[4].trim().length >= 2;
  const isDrop = (t) => t[3] >= B * 1.6 && /^[A-Z]$/.test(t[4].trim());

  // 1) headline blocks: big text close together
  const heads = items.filter((t) => isHead(t) && !isDrop(t)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const blocks = [];
  for (const t of heads) {
    const [x, y, w, s] = t;
    const b = blocks.find((k) => {
      if (Math.abs(k.s - s) > k.s * 0.3) return false;
      const last = k.items[k.items.length - 1];
      const sameLine = Math.abs(y - last[1]) < s * 0.22;
      if (Math.abs(k.s - s) > k.s * 0.12) return false;
      if (sameLine) return x - (last[0] + last[2]) < s * 0.35 && x >= last[0]; // next word on the same line (a column gutter is wider)
      const cx = x + w / 2, kc = (k.x0 + k.x1) / 2;
      return y > last[1] && y - k.y1 <= s * 0.9 && x < k.x1 && x + w > k.x0 && (Math.abs(x - k.x0) < s * 1.5 || Math.abs(cx - kc) < s * 1.5 || Math.abs(x + w - k.x1) < s * 1.5); // next line of the same headline
    });
    if (b) { b.items.push(t); b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + w); b.y1 = Math.max(b.y1, y + s); }
    else blocks.push({ items: [t], x0: x, x1: x + w, y0: y, y1: y + s, s });
  }
  for (const b of blocks) {
    b.items.sort((p, q) => (Math.abs(p[1] - q[1]) < b.s * 0.5 ? p[0] - q[0] : p[1] - q[1]));
    b.text = b.items.map((t) => t[4]).join(' ').replace(/\s+/g, ' ').replace(/(\w)- (\w)/g, '$1$2').trim();
  }
  // drop mastheads, page furniture and stray big words
  const heads2 = blocks.filter((b) => b.text.length >= 14 && b.text.length <= 200 && b.text.split(' ').length >= 3 && b.text.split(' ').length <= 18 && !(b.text.split(' ').length > 12 && b.s < B * 2.3) && !(b.text.split(' ').length > 9 && b.s < B * 2) && !(b.y0 < H * 0.08 && b.text === b.text.toUpperCase() && b.text.split(' ').length <= 5) && !/^(continued|contd|page \d+)/i.test(b.text));

  // a smaller line right under a headline and starting at its left edge is its deck (sub-headline), not a new story
  for (const d of heads2) for (const h of heads2) {
    if (h === d || h.deckOf || d.s >= h.s * 0.8) continue;
    if (d.y0 >= h.y1 - d.s * 0.3 && d.y0 - h.y1 <= d.s * 1.3 && d.x0 >= h.x0 - B * 1.5 && d.x1 <= h.x1 + B * 1.5) { d.deckOf = h; h.deck = (h.deck ? h.deck + ' ' : '') + d.text; h.y1 = Math.max(h.y1, d.y1); break; }
  }
  for (let k = heads2.length - 1; k >= 0; k--) if (heads2[k].deckOf) heads2.splice(k, 1);
  // 2) every body line goes to the nearest headline above it whose width covers it
  const body = items.filter((t) => (!isHead(t) || isDrop(t)) && t[3] <= B * 1.35 || isDrop(t));
  const stories = heads2.map((h) => ({ h, items: [] }));
  for (const t of body) {
    const xc = t[0] + Math.min(t[2], B * 6) / 2;
    let best = null;
    for (const st of stories) {
      const h = st.h; const pad = B * 1.5;
      if (h.y1 - B * 0.6 <= t[1] && xc >= h.x0 - pad && xc <= h.x1 + pad && (!best || h.y1 > best.h.y1)) best = st;
    }
    if (best && t[1] - best.h.y1 < H * 0.6) best.items.push(t);
  }

  // 3) order each story's text: columns left to right, lines top to bottom
  const out = [];
  for (const st of stories) {
    const EMAIL = /@\s?(timesofindia|timesgroup|mid-day|hindustantimes|htlive|expressindia|indianexpress)|^\s*@/i;
    const mails = st.items.filter((t) => EMAIL.test(t[4]));
    let its = st.items.filter((t) => !EMAIL.test(t[4]) && !/^\s*for more,|^\s*\(?p\s?\d+\)?\s*$/i.test(t[4]) && !mails.some((m) => Math.abs(m[0] - t[0]) < B * 3 && m[1] - t[1] > 0 && m[1] - t[1] < m[3] * 2.6 && t[4].length < 32));
    if (!its.length) continue;
    // keep only the story's own body text: same type size (drops captions, photo credits, pull-quotes), no page furniture
    const drops = its.filter(isDrop);
    const sz = {}; for (const t of its) if (!isDrop(t)) { const k = Math.round(t[3] * 4) / 4; sz[k] = (sz[k] || 0) + t[4].length; }
    const bs = Number(Object.entries(sz).sort((a, b) => b[1] - a[1])[0]?.[0] || B);
    its = its.filter((t) => !isDrop(t) && Math.abs(t[3] - bs) <= bs * 0.12 && !/^\s*(continued (on|from)|contd\.? (on|from)|cont'?d (on|from)|see page|turn to|pics?\s*:|photos?\s*:|photo\s*credit|courtesy\s*:)/i.test(t[4]) && !/^\s*(pics?|photos?)\s*:/i.test(t[4]));
    // horoscopes, puzzles and similar page furniture are not part of a news story: cut them off
    const ZOD = /^\s*(ARIES|TAURUS|GEMINI|CANCER|LEO|VIRGO|LIBRA|SCORPIO|SAGITTARIUS|CAPRICORN|AQUARIUS|PISCES)\s*[:(]/;
    const zs = its.filter((t) => ZOD.test(t[4]));
    if (zs.length >= 3) { const zy = Math.min(...zs.map((t) => t[1])), zx0 = Math.min(...zs.map((t) => t[0])) - B * 2; its = its.filter((t) => !(t[1] >= zy - B && t[0] >= zx0)); }
    if (its.some((t) => /^\s*(SUDOKU|SPELLATHON|CROSSWORD|HITORI|KAKURO)\b/.test(t[4]))) continue;
    // a drop cap belongs to the first line just to its right
    for (const d of drops) { const L = its.filter((t) => t[0] > d[0] && t[0] - (d[0] + d[2]) < d[3] && t[1] >= d[1] - d[3] * 0.3 && t[1] < d[1] + d[3]).sort((a, b) => a[1] - b[1])[0]; if (L) L[4] = d[4].trim() + L[4].replace(/^\s+/, ''); }
    if (!its.length) continue;
    const lineW = median(its.filter((t) => t[2] > B * 6).map((t) => t[2])) || B * 15;
    its.sort((a, b) => a[0] - b[0]);
    const cols = [];
    for (const t of its) { const c = cols.find((c) => Math.abs(c.x - t[0]) < lineW * 0.45); if (c) c.items.push(t); else cols.push({ x: t[0], items: [t] }); }
    cols.sort((a, b) => a.x - b.x);
    let text = ''; let prev = null;
    for (const c of cols) {
      c.items.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      for (const t of c.items) {
        const s = t[4];
        if (prev) {
          const gap = t[1] - prev[1];
          if (prev.drop) text += '';
          else if (prev.col === c && (gap > prev[3] * 1.9 || (t[0] - c.x > prev[3] * 0.8 && t[0] - c.x < prev[3] * 4 && /[.!?"”’]$/.test(text.trim())))) text += '\n\n';
          else if (/-$/.test(text) && /^[a-z]/.test(s)) text = text.slice(0, -1);
          else if (!/\s$/.test(text)) text += ' ';
        }
        text += s;
        prev = t; prev.col = c; prev.drop = false;
      }
    }
    text = text.replace(/^(?:[A-Z][\w.’'-]+\s){1,3}(?=(?:[A-Z][a-z]+\s?){1,2}:\s)/, '');
    if (st.h.deck) text = st.h.deck + '\n\n' + text;
    text = text.replace(/[ \t]+/g, ' ').replace(/ ?\n\n ?/g, '\n\n').replace(/\n{3,}/g, '\n\n').trim();
    const words = text.split(/\s+/).length;
    if (words < 35) continue;
    const all = [...st.h.items, ...its];
    const x0 = Math.min(...all.map((t) => t[0])), x1 = Math.max(...all.map((t) => t[0] + t[2])), y0 = Math.min(...all.map((t) => t[1])), y1 = Math.max(...all.map((t) => t[1] + t[3]));
    const r = st.h.s / B;
    out.push({ h: st.h.text, b: text, box: [Math.round((y0 / H) * 1000), Math.round((x0 / W) * 1000), Math.round((y1 / H) * 1000), Math.round((x1 / W) * 1000)], imp: r >= 3.4 ? 5 : r >= 2.5 ? 4 : r >= 1.9 ? 3 : 2, words });
  }
  return out;
}

// a quick plain summary when the AI is not available
export function firstSentences(t, n = 2) {
  const s = t.replace(/\n+/g, ' ').match(/[^.!?]+[.!?]+(\s|$)/g) || [t.slice(0, 220)];
  return s.slice(0, n).join('').trim().slice(0, 320);
}
const MUM = /\b(mumbai|bmc|thane|navi mumbai|malad|andheri|borivali|bandra|dadar|powai|goregaon|kandivali|vasai|virar|kalyan|western railway|central railway|local train|metro)\b/i;
export function guessPlace(h, b) {
  const t = h + ' ' + b.slice(0, 600);
  if (MUM.test(t)) return 'Mumbai';
  if (/\b(sensex|nifty|rbi|gdp|ipo|shares|market|rupee|bank|inflation|tax|crore profit)\b/i.test(t)) return 'Business';
  if (/\b(cricket|ipl|match|cup|league|football|tennis|olympic|wicket)\b/i.test(t)) return 'Sports';
  if (/\b(film|actor|actress|bollywood|movie|box office|ott|series)\b/i.test(t)) return 'Entertainment';
  if (/\b(US|UN|UK|UAE|EU)\b/.test(t) || /\b(america|american|china|chinese|pakistan|russia|ukraine|iran|israel|trump|nato|gaza|europe|japan|bangladesh|nepal|sri lanka|washington|london|beijing)\b/i.test(t)) return 'World';
  return 'India';
}

// which part of the paper a page is, from the small header at its top (e.g. TIMES CITY, NATION, SPORT)
// The paper's own section labels, printed at the top of each page (TOI, HT, Mid-day, FPJ, IE, Mirror)
const PAGE_SECS = [
  ['Mumbai', /\b(times\s+city|hello\s+mumbai|mumbai\s+live|mumbai\s+news|ht\s+mumbai|city\s+news|mumbai\s+mirror\s+city|metro)\b/i],
  ['India', /\b(times\s+nation|nation|national|india\s+news|country)\b/i],
  ['World', /\b(times\s+global|global|world|international|abroad)\b/i],
  ['Business', /\b(times\s+business|business|biz|economy|markets|money|personal\s+finance)\b/i],
  ['Sports', /\b(times\s+sport|sports?)\b/i],
  ['Entertainment', /\b(bombay\s+times|delhi\s+times|back\s+beat|mumbai\s+is\s+talking\s+about|variety\/leisure|variety|leisure|entertainment|bollywood|showbiz|cinema|lifestyle)\b/i],
  ['Opinion', /\b(a\s+thought\s+for\s+today|in\s+all\s+politics|editorial|edit\s+page|opinion|op-?ed|the\s+speaking\s+tree|letters\s+to\s+the\s+editor)\b/i]
];
const EDITION = /the times of india,?\s*(mumbai|delhi|pune|bengaluru|kolkata|chennai)?|times of india|hindustan times|mumbai mirror|mid-day|free press journal|indian express|economic times|maharashtra times|bennett, coleman.*|tuesday|monday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|\bpages?\s*\d+|\bvol\.?\s*\d+|price/gi;
export function pageSection(items, H) {
  const top = items.filter((t) => t[1] < H * 0.07).map((t) => t[4]).join(' ').replace(EDITION, ' ');
  // labels set in big letters can come apart ("T IMES CITY"), so also look at the words squashed together
  const sq = top.replace(/[^a-z/]/gi, '').toUpperCase();
  for (const [name, re] of [['Mumbai', /TIMESCITY|HELLOMUMBAI|MUMBAILIVE/], ['India', /TIMESNATION/], ['World', /TIMESGLOBAL/], ['Business', /TIMESBUSINESS|BUSINESSTIMES/], ['Sports', /TIMESSPORT/], ['Entertainment', /BOMBAYTIMES|DELHITIMES|BACKBEAT|MUMBAIISTALKINGABOUT|VARIETY\/?LEISURE/], ['Opinion', /ATHOUGHTFORTODAY|INALLPOLITICS|THESPEAKINGTREE/]]) if (re.test(sq)) return name;
  for (const [name, re] of PAGE_SECS) if (re.test(top)) return name;
  return '';
}
// section labels printed part-way down a page ("TIMES NATION | Delimitation Debate" on a sports page)
const ZONE_SQ = [['Mumbai', /^TIMESCITY/], ['India', /^TIMESNATION/], ['World', /^TIMESGLOBAL/], ['Business', /^TIMESBUSINESS|^BUSINESSTIMES/], ['Sports', /^TIMESSPORT/], ['Entertainment', /^BOMBAYTIMES|^BACKBEAT|^MUMBAIISTALKINGABOUT/], ['Opinion', /^ATHOUGHTFORTODAY|^INALLPOLITICS/]];
export function pageZones(items, H) {
  const rows = [];
  for (const t of [...items].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    if (t[3] < 12) continue;
    const r = rows.find((r) => Math.abs(r.y - t[1]) < t[3] * 0.4); if (r) r.t.push(t); else rows.push({ y: t[1], t: [t] });
  }
  const zones = [];
  for (const r of rows) {
    if (r.y < H * 0.07) continue; // the page's own top label is handled by pageSection
    r.t.sort((a, b) => a[0] - b[0]);
    const sq = r.t.map((t) => t[4]).join('').replace(/[^a-z]/gi, '').toUpperCase();
    for (const [name, re] of ZONE_SQ) if (re.test(sq)) { zones.push([r.y, name]); break; }
  }
  return zones;
}
export const MUMBAI_RE = MUM;
