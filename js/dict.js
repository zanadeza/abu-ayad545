// القاموس ومحرك البحث الذكي — © منصة أبو إياد الرقمية
import { normAr, normEn, stripTo, detectLang, lev } from './text.js';
import { arCandidates, enCandidates } from './stem.js';

export const dict = { entries: [], ar: new Map(), en: new Map(), names: new Map(), cats: [], meta: [], forms: null, heads: null };
export const knownAr = (t) => dict.ar.has(t) || !!dict.forms?.[t];

// فهرس التصريفات وجموع التكسير (أولاد ← ولد، مدارس ← مدرسة، يكتبون ← كتب)
export async function loadForms(file = 'data/forms.json') {
  try { const j = await (await fetch(file, { cache: 'no-cache' })).json(); if (j.forms) { dict.forms = j.forms; dict.heads = j.heads; dict.formsMeta = j.meta; } } catch {}
}
function formHeads(k) {
  if (!dict.forms) return [];
  const v = dict.forms[k];
  if (v == null) return [];
  return (Array.isArray(v) ? v : [v]).map(i => dict.heads[i]);
}
// كل أصول الكلمة العربية المحتملة بالترتيب: الكلمة ← صيغتها في الفهرس ← بعد حذف السوابق واللواحق
export function arRoots(word) {
  const out = [];
  for (const c of arCandidates(word)) {
    out.push(c);
    for (const h of formHeads(c)) out.push(h);
  }
  return [...new Set(out)];
}

function add(map, k, e) {
  if (!k) return;
  const l = map.get(k); if (l) { if (!l.includes(e)) l.push(e); } else map.set(k, [e]);
}
export async function loadDictionaries(files) {
  const all = []; dict.meta = [];
  const loaded = await Promise.all(files.map(f => fetch(f, { cache: 'no-cache' }).then(r => r.json()).catch(err => { console.warn('تعذر تحميل', f, err); return null; })));
  loaded.forEach((j, n) => {
    if (!j) return;
    const f = files[n];
    dict.meta.push({ file: f, ...(j.meta || {}), count: (j.entries || []).length });
    (j.entries || []).forEach((e, i) => { e.id = f + '#' + (e.id ?? i); all.push(e); });
  });
  index(all);
  return all.length;
}
export function index(entries) {
  dict.entries = entries; dict.ar.clear(); dict.en.clear(); dict.names.clear();
  const cats = new Map();
  for (const e of entries) {
    e._ar = normAr(e.ar);
    e._en = normEn(e.en); e._uk = e.uk ? normEn(e.uk) : '';
    add(dict.ar, e._ar, e);
    add(dict.en, e._en, e); add(dict.en, stripTo(e._en), e);
    if (e._uk) { add(dict.en, e._uk, e); add(dict.en, stripTo(e._uk), e); }
    if (e.alt) for (const a of e.alt) { const k = normEn(a); add(dict.en, k, e); add(dict.en, stripTo(k), e); }
    if (e.kind === 'name' && !dict.names.has(e._ar)) dict.names.set(e._ar, e);
    cats.set(e.cat, (cats.get(e.cat) || 0) + 1);
  }
  dict.cats = [...cats.entries()].map(([name, count]) => ({ name, count }));
}

export function lookup(text, from) {
  const k = from === 'ar' ? normAr(text) : normEn(text);
  if (!k) return [];
  return (from === 'ar' ? dict.ar : dict.en).get(k) || (from === 'en' ? dict.en.get(stripTo(k)) : null) || [];
}

// البحث عن أصل الكلمة المصرّفة (سيكتبون ← كتب)
export function lookupStem(text, from) {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  const cands = from === 'ar' ? arRoots(t).slice(1) : enCandidates(normEn(t)).slice(1);
  const map = from === 'ar' ? dict.ar : dict.en;
  // نفضّل القاموس الأساسي المراجَع (مثل يكتب = to write) ثم باقي القواعد
  let first = null;
  for (const c of cands.slice(0, 12)) {
    const h = map.get(c);
    if (!h?.length) continue;
    const cur = h.filter(e => !e.src);
    if (cur.length) return { hits: [...cur, ...h.filter(e => e.src)], base: c };
    first ||= { hits: h, base: c };
  }
  if (first) return first;
  for (const c of cands.slice(12)) { const h = map.get(c); if (h?.length) return { hits: h, base: c }; }
  return null;
}

// ===== البحث الذكي =====
function scoreKey(q, key, fuzzy = true) {
  if (!key) return 0;
  if (key === q) return 100;
  if (key.startsWith(q)) return 85 - Math.min(15, key.length - q.length);
  const words = key.split(' ');
  if (words.some(w => w === q)) return 80;
  if (words.some(w => w.startsWith(q))) return 70;
  if (key.includes(q)) return 60;
  if (fuzzy && q.length >= 3) {
    const max = q.length <= 5 ? 1 : 2;
    let best = 99;
    for (const w of [key, ...words]) best = Math.min(best, lev(q, w, max));
    if (best <= max) return 45 - best * 10;
  }
  return 0;
}
export function search(query, { cat = null, kind = null } = {}) {
  const lang = detectLang(query) || 'en';
  const q = lang === 'ar' ? normAr(query) : stripTo(normEn(query));
  const pool = dict.entries.filter(e => (!cat || e.cat === cat) && (!kind || e.kind === kind));
  if (!q) return { lang, q, results: pool.map(e => ({ e, s: 0 })) };
  const qAlt = lang === 'ar' ? q.replace(/^(وال|بال|فال|كال|لل|ال|و)/, '') : q;
  const KB = { word: 3, phrase: 1, term: 0 };
  const run = (fuzzy) => {
    const out = [];
    for (const e of pool) {
      let s;
      if (lang === 'ar') s = Math.max(scoreKey(q, e._ar, fuzzy), qAlt !== q && qAlt.length > 1 ? scoreKey(qAlt, e._ar, false) - 5 : 0);
      else s = Math.max(scoreKey(q, stripTo(e._en), fuzzy), e._uk ? scoreKey(q, stripTo(e._uk), false) : 0, e.alt && e.alt.some(a => normEn(a) === q) ? 78 : 0);
      if (s > 0) out.push({ e, s: s + (KB[e.kind] ?? 0) + (e.src ? 0 : 2) });
    }
    return out;
  };
  let out = run(false);
  // الكلمات المصرّفة: أضف نتائج أصل الكلمة
  if (!/\s/.test(q) && q.length >= 3) {
    const have = new Set(out.map(o => o.e));
    const cands = lang === 'ar' ? arRoots(q).slice(1, 16) : enCandidates(q).slice(1);
    cands.forEach((c, i) => {
      for (const e of (lang === 'ar' ? dict.ar : dict.en).get(c) || []) {
        if (cat && e.cat !== cat || kind && e.kind !== kind || have.has(e)) continue;
        have.add(e); out.push({ e, s: 74 - i + (KB[e.kind] ?? 0) + (e.src ? 0 : 2), stem: c });
      }
    });
  }
  if (out.length < 8 && q.length >= 3) { const extra = run(true).filter(o => !out.some(x => x.e === o.e)); out = out.concat(extra); }
  out.sort((a, b) => b.s - a.s || a.e.ar.length - b.e.ar.length);
  return { lang, q, results: out };
}
export function suggest(query) {
  const lang = detectLang(query) || 'en';
  const q = lang === 'ar' ? normAr(query) : normEn(query);
  let best = null, bd = 99;
  for (const e of dict.entries) {
    const k = lang === 'ar' ? e._ar : e._en;
    if (Math.abs(k.length - q.length) > 3) continue;
    const d = lev(q, k, 3);
    if (d < bd) { bd = d; best = e; }
  }
  return bd <= 3 ? best : null;
}

// ===== ترجمة أساسية كلمة بكلمة (عند عدم تثبيت المحرك الذكي) =====
const AR_PRE = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك'];
const AR_SUF = ['هما', 'كما', 'هم', 'هن', 'كم', 'نا', 'ها', 'ات', 'ون', 'ين', 'ان', 'ه', 'ك', 'ي'];
function arStem(tok) {
  if (dict.ar.has(tok)) return dict.ar.get(tok);
  for (const c of arRoots(tok).slice(1)) if (dict.ar.has(c)) return dict.ar.get(c);
  // تصريف الأفعال: أحب/تحب/نحب ← يحب
  if (/^[اتن]/.test(tok) && tok.length >= 3 && dict.ar.has('ي' + tok.slice(1))) return dict.ar.get('ي' + tok.slice(1));
  for (const p of AR_PRE) {
    if (tok.startsWith(p) && tok.length - p.length >= 2) {
      const r = tok.slice(p.length);
      if (dict.ar.has(r)) return dict.ar.get(r);
      for (const s of AR_SUF) if (r.endsWith(s) && r.length - s.length >= 2 && dict.ar.has(r.slice(0, -s.length))) return dict.ar.get(r.slice(0, -s.length));
    }
  }
  for (const s of AR_SUF) if (tok.endsWith(s) && tok.length - s.length >= 2 && dict.ar.has(tok.slice(0, -s.length))) return dict.ar.get(tok.slice(0, -s.length));
  return null;
}
function enStem(tok) {
  for (const k of enCandidates(tok)) if (k.length > 1 && dict.en.has(k)) return dict.en.get(k);
  const c = [tok, tok.replace(/'s$/, ''), tok.replace(/ies$/, 'y'), tok.replace(/es$/, ''), tok.replace(/s$/, ''), tok.replace(/ed$/, ''), tok.replace(/ed$/, 'e'), tok.replace(/ing$/, ''), tok.replace(/ing$/, 'e')];
  for (const k of c) if (k.length > 1 && dict.en.has(k)) return dict.en.get(k);
  return null;
}
// كلمات تدل على أن ما بعدها اسم شخص أو مكان (لحماية أسماء مثل سعيد وأمل وكريم من الترجمة كمعنى)
const PERSON_TRIG = new Set(['اسمي', 'اسمه', 'اسمها', 'انا', 'السيد', 'السيده', 'الاستاذ', 'الاستاذه', 'استاذ', 'الدكتور', 'الدكتوره', 'دكتور', 'ابو', 'ام', 'ابن', 'بن', 'بنت', 'صديقي', 'صديقتي', 'صاحبي', 'اخي', 'اختي', 'الشيخ', 'الحاج', 'الحاجه', 'عمي', 'خالي', 'جدي', 'زوجي', 'زوجتي', 'يا', 'و', 'مع', 'الطفل', 'الطفله', 'المهندس', 'الطالب', 'الطالبه', 'المعلم', 'المعلمه']);
const PLACE_TRIG = new Set(['من', 'الى', 'في', 'مدينه', 'بلد', 'زرت', 'اسكن', 'ساكن', 'عايش']);
function nameAt(toks, i) {
  for (const n of [3, 2, 1]) {
    if (i + n > toks.length) continue;
    const e = dict.names.get(toks.slice(i, i + n).join(' '));
    if (!e) continue;
    const prev = toks[i - 1] || '';
    if (!e.amb || PERSON_TRIG.has(prev) || (e.cat !== 'أسماء أشخاص' && PLACE_TRIG.has(prev))) return { e, n };
  }
  return null;
}
export function wordByWord(text, from, variant = 'us') {
  const toks = (from === 'ar' ? normAr(text) : normEn(text)).split(' ').filter(Boolean);
  const map = from === 'ar' ? dict.ar : dict.en;
  const out = []; let unknown = 0;
  for (let i = 0; i < toks.length;) {
    let hit = null, n = 0;
    if (from === 'ar') { const nm = nameAt(toks, i); if (nm) { out.push(nm.e.en); i += nm.n; continue; } }
    for (let len = Math.min(5, toks.length - i); len >= 2; len--) {
      const k = toks.slice(i, i + len).join(' ');
      if (map.has(k)) { hit = map.get(k); n = len; break; }
    }
    if (!hit && from === 'en' && ['the', 'a', 'an'].includes(toks[i])) { i++; continue; }
    if (!hit && from === 'ar' && toks[i].length > 2 && toks[i][0] === 'و' && !map.has(toks[i])) {
      const h = arStem(toks[i].slice(1)); if (h) { out.push('and'); hit = h; n = 1; }
    }
    if (!hit) { hit = from === 'ar' ? arStem(toks[i]) : enStem(toks[i]); n = 1; }
    if (hit) {
      const e = hit[0];
      out.push(from === 'ar' ? stripTo(variant === 'uk' && e.uk ? e.uk : e.en) : e.ar);
    } else { out.push(toks[i]); unknown++; }
    i += n;
  }
  return { text: out.join(' '), unknown, total: toks.length };
}
