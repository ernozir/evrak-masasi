'use strict';
// Böl aracı: açık PDF'i ayrı dosyalara böler.
//  - Yöntemler: Aralık ("1-3, 5, 8-10"), Her N sayfa, Belgelere göre (yer imleri ya da sayfa yazısı),
//    Boyut sınırı (5 / 10 / 20 MB), Boş sayfadan (ayraç sayfaları atılır).
//  - Izgarada her parça renkli bir kutudur; iki sayfanın arasına tıklayınca kesim eklenir ya da kalkar (makas).
//  - Her parça kaynaktan kopyalanır (pdf-lib copyPages): yer imleri, işaretler ve iç bağlantılar parçaya
//    göre düzeltilir, kopyalamanın sürüklediği fazlalık atılır. Asıl dosya değişmez.
//  - Tek parça PDF olarak, çok parça tek ZIP olarak (ya da ayrı ayrı) kaydedilir.
// Dosyalar yalnızca bu bilgisayarda işlenir; hiçbir yere gönderilmez.

const Bol = (() => {
const RENKLER = ['#0d9488', '#6366f1', '#d97706', '#e11d48', '#0284c7', '#7c3aed', '#16a34a', '#db2777'];
const SABLON = { sayfa: '{AD}_{NO}_s{SAYFALAR}', belge: '{BELGE}' };
const ALANLAR = ['AD', 'NO', 'SAYFALAR', 'BELGE', 'VKN', 'DÖNEM', 'TÜR', 'TARİH'];
const YONTEMLER = [
  ['aralik', 'Aralık', 'hash'], ['her', 'Her N sayfa', 'layers'], ['belge', 'Belgelere göre', 'file'],
  ['boyut', 'Boyut sınırı', 'shrink'], ['bos', 'Boş sayfadan', 'spark'],
];
const KART_W = 96, KART_H = 124;
const TABAN = 2000, PAY = 0.95; // boyut tahmini: dosya iskeleti ve %5 güvenlik payı

const BL = {
  belgeId: null,
  yontem: depo.al('bolYontem', 'aralik'),
  aralik: '', kalanAyri: false, n: 1, sinir: depo.al('bolSinir', 10), duzey: 'alt',
  duzelt: new Set(),   // makasla değiştirilen kesim yerleri (sayfa sırası: o sayfadan önce)
  adlar: new Map(),    // elle değiştirilen parça adları ("ilk-son" → ad)
  secili: null,        // ızgarada seçili sayfa (K: buradan kes)
  cikti: depo.al('bolCikti', 'zip'),
  kaynak: null,        // { anahtar, doc, agac, nesne, imzali, soz }
  metin: null,         // { anahtar, s: [sayfa yazıları], soz }
  analiz: {},          // yöntem → { anahtar, sonuc, i, n }
  gozlemci: null,
};

// ---- Küçük yardımcılar ----
const N = (s) => PDFLib.PDFName.of(s);
const TRH = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };
// Dosya adı ASCII olsun: Mac'in yerleşik unzip'i ve bazı portallar Türkçe harfli adları bozuyor
const asciiAd = (s) => String(s ?? '').replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TRH[c]).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^[_.-]+|[_.-]+$/g, '');
const basHarf = (w) => w.charAt(0) + w.slice(1).toLocaleLowerCase('tr-TR');
const temelAd = (b) => asciiAd(b.ad.replace(/\.pdf$/i, '')) || 'Belge';
const sayfaYazi = (g) => { const a = g[0] + 1, z = g[g.length - 1] + 1; return g.every((x, i) => x === g[0] + i) ? (a === z ? `${a}` : `${a}-${z}`) : g.map((x) => x + 1).join('_'); };
const aralikYaz = (gruplar) => gruplar.map((g) => sayfaYazi(g).replace(/_/g, ', ')).join(', ');
const anahtar = (b) => `${b.id}|${b.uygulanan}|${b.isaretler.length ? JSON.stringify(b.isaretler) + Isaret.I.kayitModu : ''}`;
const sayfaSayisi = (b) => b.duzen.length;

// ---- PDF çekirdeği ----
// Hedef çözme: /Dest, /A GoTo, adlandırılmış hedef (/Dests sözlüğü ya da /Names ağacı)
function adliHedef(doc, ad) {
  const { PDFDict, PDFArray } = PDFLib, kat = doc.catalog;
  const dd = kat.lookup(N('Dests'));
  if (dd instanceof PDFDict) { const v = dd.lookup(N(ad)); if (v) return v; }
  const names = kat.lookup(N('Names'));
  const agac = names instanceof PDFDict ? names.lookup(N('Dests')) : null;
  const ara = (dug, derin = 0) => {
    if (!(dug instanceof PDFDict) || derin > 30) return null;
    const nm = dug.lookup(N('Names'));
    if (nm instanceof PDFArray) for (let i = 0; i + 1 < nm.size(); i += 2) { const k = nm.lookup(i); if (k?.decodeText && k.decodeText() === ad) return nm.lookup(i + 1); }
    const kids = dug.lookup(N('Kids'));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) { const r = ara(kids.lookup(i), derin + 1); if (r) return r; }
    return null;
  };
  return ara(agac);
}
// Yer imi ya da bağlantı sözlüğünün hedefi → { ic: belge içi mi, sayfa: kaynak sayfa sırası | null, kalan: [/Fit …] }
function hedefCoz(doc, d, idx) {
  const { PDFDict, PDFArray, PDFRef, PDFNumber, PDFName, PDFString, PDFHexString } = PDFLib;
  let D = d.lookup(N('Dest')), ic = !!D;
  if (!D) { const A = d.lookup(N('A')); if (A instanceof PDFDict && String(A.lookup(N('S'))) === '/GoTo') { D = A.lookup(N('D')); ic = true; } }
  if (!ic) return { ic: false };
  if (D instanceof PDFName || D instanceof PDFString || D instanceof PDFHexString) D = adliHedef(doc, D instanceof PDFName ? D.decodeText() : D.decodeText());
  if (D instanceof PDFDict) D = D.lookup(N('D'));
  if (D instanceof PDFArray && D.size()) {
    const p = D.get(0), kalan = [];
    for (let i = 1; i < D.size(); i++) kalan.push(D.get(i));
    if (p instanceof PDFRef) return { ic, sayfa: idx.get(p.toString()) ?? null, kalan };
    if (p instanceof PDFNumber) return { ic, sayfa: p.asNumber(), kalan };
  }
  return { ic, sayfa: null, kalan: [] };
}
const sayfaHaritasi = (doc) => new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));

// Yer imi ağacı: [{ ad, sayfa, cocuk: [...] }]
function anahatOku(doc) {
  const { PDFDict, PDFRef } = PDFLib;
  const idx = sayfaHaritasi(doc), kok = doc.catalog.lookup(N('Outlines'));
  if (!(kok instanceof PDFDict)) return [];
  const gorulen = new Set();
  const oku = (r, derin) => {
    const out = [];
    while (r instanceof PDFRef && !gorulen.has(r.toString()) && derin < 20) {
      gorulen.add(r.toString());
      const d = doc.context.lookup(r);
      if (!(d instanceof PDFDict)) break;
      const t = d.lookup(N('Title'));
      out.push({ ad: t?.decodeText ? t.decodeText() : '', sayfa: hedefCoz(doc, d, idx).sayfa ?? null, cocuk: oku(d.get(N('First')), derin + 1) });
      r = d.get(N('Next'));
    }
    return out;
  };
  return oku(kok.get(N('First')), 0);
}
// İç içe yer imi yazar. agac: [{ ad, sayfa: PDFPage, cocuk }]
function anahatYaz(doc, agac) {
  const { PDFHexString, PDFNumber } = PDFLib;
  if (!agac.length) return 0;
  const ctx = doc.context, kok = ctx.nextRef();
  const yaz = (liste, ebeveyn) => {
    const refs = liste.map(() => ctx.nextRef());
    let toplam = 0;
    liste.forEach((o, i) => {
      const d = ctx.obj({ Title: PDFHexString.fromText(o.ad), Parent: ebeveyn, Dest: [o.sayfa.ref, N('Fit')] });
      if (i > 0) d.set(N('Prev'), refs[i - 1]);
      if (i < refs.length - 1) d.set(N('Next'), refs[i + 1]);
      if (o.cocuk.length) {
        const c = yaz(o.cocuk, refs[i]);
        d.set(N('First'), c.refs[0]); d.set(N('Last'), c.refs[c.refs.length - 1]);
        d.set(N('Count'), PDFNumber.of(-c.toplam)); // alt başlıklar kapalı açılır
      }
      ctx.assign(refs[i], d); toplam += 1;
    });
    return { refs, toplam };
  };
  const r = yaz(agac, kok);
  ctx.assign(kok, ctx.obj({ Type: 'Outlines', First: r.refs[0], Last: r.refs[r.refs.length - 1], Count: PDFNumber.of(r.toplam) }));
  doc.catalog.set(N('Outlines'), kok);
  return r.toplam;
}
// Parçaya düşen yer imleri: sayfası parçada olmayan başlığın çocukları bir üst düzeye çıkar
const suz = (liste, harita) => liste.flatMap((o) => { const c = suz(o.cocuk, harita); return o.sayfa != null && harita.has(o.sayfa) ? [{ ad: o.ad, sayfa: harita.get(o.sayfa), cocuk: c }] : c; });

// Bir parça: kaynaktaki sayfa sıraları → yeni PDF baytları
async function parcaYap(src, sira, { agac = [], baslik = '' } = {}) {
  const { PDFDocument, PDFArray, PDFDict } = PDFLib;
  const doc = await PDFDocument.create();
  const idx = sayfaHaritasi(src);
  // Bağlantı hedefleri kopyalamadan önce kaynakta çözülür (kopyada işaret sırası aynı kalır)
  const bilgi = sira.map((i) => {
    const a = src.getPage(i).node.lookup(N('Annots'));
    if (!(a instanceof PDFArray)) return [];
    return Array.from({ length: a.size() }, (_, k) => { const d = a.lookup(k); return d instanceof PDFDict && String(d.lookup(N('Subtype'))) === '/Link' ? hedefCoz(src, d, idx) : null; });
  });
  const sayfalar = await doc.copyPages(src, sira);
  sayfalar.forEach((p) => doc.addPage(p));
  const harita = new Map();
  sira.forEach((i, j) => { if (!harita.has(i)) harita.set(i, sayfalar[j]); });
  sayfalar.forEach((p, j) => {
    const a = p.node.lookup(N('Annots'));
    if (!(a instanceof PDFArray)) return;
    const yeni = [];
    for (let k = 0; k < a.size(); k++) {
      const d = a.lookup(k), h = bilgi[j][k];
      if (!(d instanceof PDFDict)) continue;
      // İşaretin sayfası kopyanın kendisi olsun: yoksa sayfanın ikinci bir kopyası dosyaya sürüklenir
      if (d.has(N('P'))) d.set(N('P'), p.ref);
      if (h && h.ic) {
        if (h.sayfa == null || !harita.has(h.sayfa)) continue; // hedefi bu parçada yok: bağlantı kaldırılır
        d.set(N('Dest'), doc.context.obj([harita.get(h.sayfa).ref, ...(h.kalan.length ? h.kalan : [N('Fit')])]));
        d.delete(N('A'));
      }
      yeni.push(a.get(k));
    }
    p.node.set(N('Annots'), doc.context.obj(yeni));
  });
  anahatYaz(doc, suz(agac, harita));
  if (baslik) doc.setTitle(baslik);
  doc.setProducer('Evrak Masası'); doc.setCreator('Evrak Masası');
  artiklariAt(doc); // kopyalamanın sürüklediği, hiçbir yerden erişilmeyen nesneler
  return akisliKaydet(doc);
}

// Boyut tahmini: her sayfanın eriştiği nesneler (yazı tipi gibi ortak nesneler parçada bir kez sayılır)
function sayfaNesneleri(doc) {
  const { PDFRef, PDFDict, PDFArray, PDFStream } = PDFLib;
  const ctx = doc.context, boy = new Map(), resim = new Set(); // resim: resim akışlarının anahtarları (Küçült yalnız bunları küçültür)
  const nesneBoyu = (o) => (o instanceof PDFStream ? (o.contents?.length ?? o.getContentsSize?.() ?? 0) + 80 : 40);
  const kumeler = doc.getPages().map((p) => {
    const gor = new Set(), yig = [];
    for (const [k, v] of p.node.entries()) if (k.asString() !== '/Parent') yig.push(v);
    const kay = p.node.Resources(); if (kay) yig.push(kay); // devralınan kaynaklar
    while (yig.length) {
      const o = yig.pop();
      if (o instanceof PDFRef) {
        const k = o.toString();
        if (gor.has(k)) continue;
        const v = ctx.lookup(o);
        if (v instanceof PDFDict && String(v.lookup(N('Type'))) === '/Page') continue;
        gor.add(k);
        if (!boy.has(k)) { boy.set(k, nesneBoyu(v)); if (v instanceof PDFStream && String(v.dict.get(N('Subtype'))) === '/Image') resim.add(k); }
        if (v) yig.push(v);
      } else if (o instanceof PDFDict) for (const [, v] of o.entries()) yig.push(v);
      else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) yig.push(o.get(i));
      else if (o instanceof PDFStream) yig.push(o.dict);
    }
    return gor;
  });
  return { kumeler, boy, resim };
}
function tahmin(nesne, sira) {
  if (!nesne) return null;
  const kume = new Set();
  let t = TABAN;
  for (const i of sira) for (const k of nesne.kumeler[i] || []) if (!kume.has(k)) { kume.add(k); t += nesne.boy.get(k); }
  return t;
}
// Sayfanın tahmini boyutunun ne kadarı resim? Resmi az olan sayfayı Küçült küçültemez (yazı tipleri, yazılar).
function resimPayi(nesne, i) {
  let r = 0;
  for (const k of nesne.kumeler[i] || []) if (nesne.resim.has(k)) r += nesne.boy.get(k);
  return r / tahmin(nesne, [i]);
}
const KUCULUR = 0.25; // sayfanın en az dörtte biri resimse Küçült işe yarayabilir
// Küçült için: her sayfa tek başına ayrı dosya olsa kaç bayt tutar, ne kadarı resim
async function tekSayfalar(bytes) {
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const nesne = sayfaNesneleri(doc);
  return nesne.kumeler.map((_, i) => ({ boy: tahmin(nesne, [i]), resim: resimPayi(nesne, i) }));
}

// Bölünecek baytlar: ekranda ne görünüyorsa o (Sayfalar düzeni ve işaretler, seçili kayıt biçimiyle)
function kaynakHazirla(b) {
  const a = anahtar(b);
  if (BL.kaynak?.anahtar === a && BL.kaynak.belgeId === b.id) return BL.kaynak.soz;
  const soz = (async () => {
    await duzenHazir(b);
    const bytes = b.isaretler.length ? await Isaret.kayitBaytlari(b, Isaret.I.kayitModu) : b.bytes;
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const K = { anahtar: anahtar(b), belgeId: b.id, doc, agac: anahatOku(doc), nesne: sayfaNesneleri(doc), soz: null };
    K.soz = Promise.resolve(K);
    if (BL.kaynak?.soz === soz) BL.kaynak = K;
    return K;
  })();
  BL.kaynak = { anahtar: a, belgeId: b.id, soz };
  soz.catch(() => { if (BL.kaynak?.soz === soz) BL.kaynak = null; });
  return soz;
}
const kaynakHazir = (b) => (BL.kaynak?.doc && BL.kaynak.anahtar === anahtar(b) && BL.kaynak.belgeId === b.id ? BL.kaynak : null);

// Sayfa yazıları (belge başı bulma ve ad alanları için)
function metinlerHazirla(b, ilerle) {
  const a = b.id + '|' + b.uygulanan;
  if (BL.metin?.anahtar === a) return BL.metin.soz;
  const M = { anahtar: a, s: [], hazir: false, i: 0 };
  M.soz = (async () => {
    await duzenHazir(b);
    const pdf = await belgeYukle(b);
    for (let i = 0; i < pdf.numPages; i++) {
      const tc = b.metinler[i] || (b.metinler[i] = await (await pdf.getPage(i + 1)).getTextContent());
      M.s[i] = tc.items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').trim();
      M.i = i + 1;
      if (ilerle && i % 8 === 7) ilerle(M.i, pdf.numPages);
    }
    M.hazir = true;
    return M;
  })();
  BL.metin = M;
  return M.soz;
}
const metinHazir = (b) => (BL.metin?.hazir && BL.metin.anahtar === b.id + '|' + b.uygulanan ? BL.metin : null);

// ---- Sayfa yazısından belge türü ve adı ----
const SIRKET_EKI = /^(LTD\.?|LİMİTED|ŞT[İI]\.?|ŞİRKETİ|A\.?Ş\.?|ANON[İI]M|T[İI]C\.?|T[İI]CARET|SAN\.?|SANAY[İI]|VE|İNŞ\.?|LTD\.ŞT[İI]\.?)$/;
function aliciBul(s) {
  const m = s.match(/\bSAYIN\b\s+(.*)/);
  if (!m) return '';
  const kel = [];
  for (const w of m[1].split(' ')) {
    if (!w || /[a-zçğıöşü]/.test(w) || /\d/.test(w) || /^(VKN|TCKN|VD|ADRES)\b/.test(w) || kel.length >= 8) break;
    kel.push(w);
  }
  return asciiAd(kel.filter((w) => !SIRKET_EKI.test(w) && /[A-ZÇĞİÖŞÜ]{2,}/.test(w)).slice(0, 3).map(basHarf).join('_'));
}
const BASLIKLAR = [
  [/BEYANNAMES[İI]/, 'Beyanname', (Y) => { const v = Birlestir.bilgiOku(Y).vergi; return v ? `${v}_Beyannamesi` : 'Beyanname'; }],
  [/TAHAKKUK F[İI]Ş/, 'Tahakkuk', () => 'Tahakkuk_Fisi'],
  [/DEKONT|ÖDEME BELGES[İI]|MAKBUZ/, 'Dekont', (Y) => (/ÖDEME DEKONT/.test(Y) ? 'Odeme_Dekontu' : /MAKBUZ/.test(Y) && !/DEKONT/.test(Y) ? 'Makbuz' : 'Dekont')],
  [/\bFATURA\b/, 'Fatura', (Y, s) => { const no = Y.match(/\bNO\s*[:.]?\s*([A-ZÇĞİÖŞÜ0-9]{3}\d{6,13})\b/); return ['Fatura', no && asciiAd(no[1]), aliciBul(s)].filter(Boolean).join('_'); }],
  [/M[İI]ZAN\b/, 'Mizan', (Y) => (/GEÇ[İI]C[İI] M[İI]ZAN/.test(Y) ? 'Gecici_Mizan' : 'Mizan')],
  [/AÇIKLAMA NOTU/, 'Aciklama', () => 'Aciklama_Notu'],
  [/KONTROL L[İI]STES[İI]/, 'Kontrol', (Y) => (/KAPANI[ŞS] KONTROL/.test(Y) ? 'Kapanis_Kontrol_Listesi' : 'Kontrol_Listesi')],
  [/B[İI]LANÇO\b/, 'Bilanco', () => 'Bilanco'],
  [/GEL[İI]R TABLOSU/, 'GelirTablosu', () => 'Gelir_Tablosu'],
  [/[İI]RSAL[İI]YE/, 'Irsaliye', () => 'Irsaliye'],
];
const DEVAM = /\(DEVAM\)|\bDEVAMI\b|SAYFA\s*[2-9]\s*\/\s*\d/;
// Sayfanın türü: başındaki yazıda en önce geçen başlık
function turBul(s) {
  s = s || '';
  const Y = s.toLocaleUpperCase('tr-TR'), bas = Y.slice(0, 400);
  let en = null;
  for (const [re, tur, ad] of BASLIKLAR) { const m = bas.match(re); if (m && (!en || m.index < en.yer)) en = { yer: m.index, tur, ad }; }
  const no = en?.tur === 'Fatura' ? (Y.match(/\bNO\s*[:.]?\s*([A-ZÇĞİÖŞÜ0-9]{3}\d{6,13})\b/) || [])[1] : null;
  return { yazili: s.replace(/\s/g, '').length > 20, tur: en?.tur || null, no, devam: DEVAM.test(bas), ad: en ? en.ad(Y, s) : '' };
}
// Yazıdan belge başları (öneri). Yazısız sayfa ve devam sayfası önceki belgeye eklenir.
function yazidanBaslar(metinler) {
  const baslar = [0];
  let onceki = turBul(metinler[0]);
  for (let i = 1; i < metinler.length; i++) {
    const t = turBul(metinler[i]);
    if (!t.yazili || !t.tur || t.devam) continue;
    if (t.tur !== onceki.tur || (t.tur === 'Fatura' && t.no && t.no !== onceki.no)) baslar.push(i);
    onceki = t;
  }
  return baslar;
}
const yerImiAdi = (s) => asciiAd(s.replace(/\([^)]*\)/g, ' ').replace(/·/g, ' ').split(/\s+/).filter(Boolean).join('_'));

// ---- Gruplar ----
// Aralık metni → sayfa grupları (0 tabanlı). Geçersizse null.
function araliklar(metin, n) {
  const out = [];
  for (const p of String(metin || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = p.match(/^(\d+)\s*(?:[-–]\s*(\d*))?$/);
    if (!m) return null;
    const a = +m[1], z = m[2] === undefined ? a : m[2] === '' ? n : +m[2];
    if (a < 1 || z > n || a > z) return null;
    out.push(Array.from({ length: z - a + 1 }, (_, i) => a - 1 + i));
  }
  return out;
}
const kosular = (sayfalar) => sayfalar.reduce((acc, i) => { const s = acc[acc.length - 1]; if (s && s[s.length - 1] === i - 1) s.push(i); else acc.push([i]); return acc; }, []);
// Uyarılar için kısa sayfa özeti: uzun sayı listesi yerine aralık ya da sayı ("1-3, 7. sayfalar", "Sayfaların çoğu (290/312)")
function sayfaOzeti(sayfalar, toplam) {
  const n = sayfalar.length;
  if (n === toplam) return 'Sayfaların hepsi';
  if (n === 1) return `${sayfalar[0] + 1}. sayfa`;
  const k = kosular(sayfalar);
  if (k.length <= 3) return `${k.map(sayfaYazi).join(', ')}. sayfalar`;
  return n > toplam / 2 ? `Sayfaların çoğu (${n}/${toplam})` : `${n} sayfa`;
}

// Makas: p sayfasından önce kes (aynı gruptaysa) ya da iki komşu grubu birleştir
function duzeltUygula(gruplar, duzelt) {
  const g = gruplar.map((x) => x.slice());
  for (const p of [...duzelt].sort((x, y) => x - y)) {
    const j = g.findIndex((x) => { const q = x.indexOf(p); return q > 0 && x[q - 1] === p - 1; });
    if (j >= 0) { const q = g[j].indexOf(p); g.splice(j, 1, g[j].slice(0, q), g[j].slice(q)); continue; }
    const a = g.findIndex((x) => x[x.length - 1] === p - 1), z = g.findIndex((x) => x[0] === p);
    if (a >= 0 && z >= 0 && a !== z) { g[a] = g[a].concat(g[z]); g.splice(z, 1); }
  }
  return g;
}

function analizAnahtari(b) {
  const ek = BL.yontem === 'belge' ? BL.duzey : BL.yontem === 'boyut' ? BL.sinir : '';
  return `${anahtar(b)}|${BL.yontem}|${ek}`;
}
// Uzun süren yöntemler (yer imi/yazı okuma, boyut tahmini, boş sayfa) arka planda hesaplanır
function analizBaslat(b) {
  const y = BL.yontem, a = analizAnahtari(b);
  if (BL.analiz[y]?.anahtar === a) return BL.analiz[y];
  const A = { anahtar: a, sonuc: null, i: 0, n: sayfaSayisi(b), hata: null };
  BL.analiz[y] = A;
  const bitti = () => { if (BL.analiz[y] === A && Belgeler.etkin === b && D.arac === 'bol') bolCiz(); };
  const ilerle = (i) => { A.i = i; if (BL.analiz[y] === A && Belgeler.etkin === b && D.arac === 'bol') notCiz(b); };
  (async () => {
    if (y === 'belge') {
      const K = await kaynakHazirla(b), M = await metinlerHazirla(b, ilerle);
      const n = sayfaSayisi(b), adlar = new Map();
      const dug = [];
      const gez = (l, d) => l.forEach((o) => { if (o.sayfa != null && o.sayfa < n) dug.push({ ...o, d }); gez(o.cocuk, d + 1); });
      gez(K.agac, 0);
      const secilen = BL.duzey === 'ust' ? dug.filter((o) => o.d === 0) : dug;
      let baslar, kaynak;
      if (secilen.length) {
        kaynak = 'yerimi';
        const enDerin = new Map();
        secilen.forEach((o) => { const v = enDerin.get(o.sayfa); if (!v || o.d >= v.d) enDerin.set(o.sayfa, o); });
        baslar = [...enDerin.keys()].sort((x, y2) => x - y2);
        if (baslar[0] !== 0) baslar.unshift(0);
        baslar.forEach((s) => {
          const o = enDerin.get(s), t = turBul(M.s[s]);
          let ad = '';
          if (o) {
            const sag = o.ad.includes('·') ? o.ad.split('·').pop().trim() : '';
            if (o.cocuk.length && BL.duzey === 'ust') ad = yerImiAdi(o.ad);   // başlığın altında birçok belge var
            else if (sag && !/\s/.test(sag)) ad = asciiAd(sag);              // Birleştir'in yer imi: "Tür · Dosya_Adi"
            else ad = t.ad || yerImiAdi(o.ad);
          } else ad = t.ad || 'Kapak';
          adlar.set(s, ad);
        });
      } else {
        baslar = yazidanBaslar(M.s);
        kaynak = M.s.some((x) => turBul(x).tur) ? 'yazi' : 'yok';
        baslar.forEach((s, j) => adlar.set(s, turBul(M.s[s]).ad || `Belge_${j + 1}`));
      }
      const gruplar = baslar.map((s, j) => Array.from({ length: (baslar[j + 1] ?? n) - s }, (_, k) => s + k));
      A.sonuc = { gruplar, adlar, kaynak, yerimiVar: dug.length > 0 };
    } else if (y === 'boyut') {
      const K = await kaynakHazirla(b), n = sayfaSayisi(b), sinir = BL.sinir * 1048576;
      const gruplar = [], buyuk = [];
      let cur = [];
      for (let i = 0; i < n; i++) {
        if (tahmin(K.nesne, [i]) > sinir) buyuk.push(i);
        if (cur.length && tahmin(K.nesne, [...cur, i]) > sinir * PAY) { gruplar.push(cur); cur = []; }
        cur.push(i);
      }
      if (cur.length) gruplar.push(cur);
      A.sonuc = { gruplar, buyuk, kucultYarar: buyuk.some((i) => resimPayi(K.nesne, i) >= KUCULUR) };
    } else if (y === 'bos') {
      const bos = [];
      for (let i = 0; i < b.duzen.length; i++) {
        if (BL.analiz[y] !== A) return;
        try { if (await Sayfalar.bosMu(b, b.duzen[i].k)) bos.push(i); } catch (e) { console.warn('Boş sayfa denetimi', i, e); }
        ilerle(i + 1);
      }
      const set = new Set(bos);
      A.sonuc = { gruplar: kosular([...Array(b.duzen.length).keys()].filter((i) => !set.has(i))), bos };
    }
  })().catch((e) => { console.error(e); A.hata = e.message || String(e); }).finally(bitti);
  return A;
}

// Şu anki ayarlarla çıkacak parçalar
function hesapla(b) {
  const n = sayfaSayisi(b), H = { parcalar: [], disari: 0, bekliyor: false, hata: null, bilgi: null, analiz: null, tumu: false };
  let gruplar;
  if (b.sifreli) { // şifreli dosya okunamaz: hesap başlatılmaz, Kaydet kapalı kalır
    Object.assign(H, { hata: 'sifreli', tumu: true, parcalar: adlariVer(b, [[...Array(n).keys()]]) });
    return H;
  }
  if (BL.yontem === 'aralik') {
    if (!BL.aralik.trim()) { gruplar = [[...Array(n).keys()]]; H.bos = true; }
    else {
      gruplar = araliklar(BL.aralik, n);
      if (!gruplar) { H.hata = 'aralik'; gruplar = []; }
      else if (BL.kalanAyri) {
        const var_ = new Set(gruplar.flat());
        gruplar = [...gruplar, ...kosular([...Array(n).keys()].filter((i) => !var_.has(i)))].sort((x, y) => x[0] - y[0]);
      }
    }
  } else if (BL.yontem === 'her') {
    const k = Math.max(1, Math.min(n, Math.floor(+BL.n) || 1));
    gruplar = Array.from({ length: Math.ceil(n / k) }, (_, j) => Array.from({ length: Math.min(k, n - j * k) }, (_, i) => j * k + i));
  } else {
    const A = analizBaslat(b);
    H.analiz = A;
    if (A.hata) { H.hata = 'analiz'; gruplar = []; }
    else if (!A.sonuc) { H.bekliyor = true; gruplar = [[...Array(n).keys()]]; }
    else gruplar = A.sonuc.gruplar;
  }
  if (!H.bekliyor && !H.hata) gruplar = duzeltUygula(gruplar, BL.duzelt);
  const icinde = new Set(gruplar.flat());
  H.disari = n - icinde.size;
  H.tumu = gruplar.length === 1 && gruplar[0].length === n && !BL.duzelt.size;
  H.parcalar = adlariVer(b, gruplar);
  return H;
}

// Ad şablonu: bölme yöntemine göre ayrı hatırlanır
const sablonTuru = () => (BL.yontem === 'belge' ? 'belge' : 'sayfa');
const sablon = () => depo.al('bolSablon.' + sablonTuru(), SABLON[sablonTuru()]);
const alanAnahtari = (k) => asciiAd(k.toLocaleUpperCase('tr-TR'));
const metinGerek = () => BL.yontem === 'belge' || /\{(BELGE|VKN|DÖNEM|DONEM|TÜR|TUR)\}/i.test(sablon());

function adlariVer(b, gruplar) {
  const M = metinHazir(b), A = BL.yontem === 'belge' ? BL.analiz.belge?.sonuc : null;
  if (metinGerek() && !M) metinlerHazirla(b).then(() => { if (Belgeler.etkin === b && D.arac === 'bol') bolCiz(); }).catch(() => {});
  const bugun = new Date(), p2 = (x) => String(x).padStart(2, '0');
  const TARIH = `${bugun.getFullYear()}-${p2(bugun.getMonth() + 1)}-${p2(bugun.getDate())}`;
  const hane = Math.max(2, String(gruplar.length).length);
  const kullanilan = new Map();
  return gruplar.map((g, j) => {
    const ilk = g[0], anah = `${ilk}-${g[g.length - 1]}`;
    let ad = BL.adlar.get(anah);
    if (ad == null) {
      const yazi = M ? (M.s[ilk] || '') + ' ' + (M.s[ilk + 1] || '') : '';
      const bilgi = yazi ? Birlestir.bilgiOku(yazi) : {};
      const belge = A?.adlar.get(ilk) || (M ? turBul(M.s[ilk]).ad : '') || '';
      const V = { AD: temelAd(b), NO: String(j + 1).padStart(hane, '0'), SAYFALAR: sayfaYazi(g), BELGE: belge, VKN: bilgi.vkn || '', DONEM: bilgi.donem || '', TUR: bilgi.vergi || '', TARIH };
      ad = sablon().replace(/\{([^}]+)\}/g, (m, k) => { const v = V[alanAnahtari(k)]; return v == null ? m : v; });
      ad = asciiAd(ad) || `${temelAd(b)}_${V.NO}`;
    } else ad = asciiAd(ad.replace(/\.pdf$/i, '')) || `${temelAd(b)}_${j + 1}`;
    // Aynı ad ikinci kez çıkarsa sonuna _2, _3…
    const say = (kullanilan.get(ad.toLowerCase()) || 0) + 1;
    kullanilan.set(ad.toLowerCase(), say);
    const son = say > 1 ? `${ad}_${say}` : ad;
    return { sayfalar: g, ad: son + '.pdf', anahtar: anah, renk: RENKLER[j % RENKLER.length], tahmin: tahmin(kaynakHazir(b)?.nesne, g) };
  });
}

// ---- Çizim ----
function bosEkran(tb, c, ikon, baslik, metin, dugme = true) {
  tb.innerHTML = '<h1>Böl</h1><span class="tspace"></span>';
  c.classList.remove('vsplit');
  c.innerHTML = `<div class="bos"><div class="ic">${ic(ikon)}</div><b>${baslik}</b><span>${metin}</span>
    ${dugme ? `<div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-act="dosyaAc">${ic('file')}Dosya aç</button></div>` : ''}</div>`;
  $('#insp').innerHTML = '';
  Uygulama.durum('');
}

function bolCiz() {
  const b = Belgeler.etkin;
  Uygulama.duzen('noleft');
  const tb = $('#toolbar'), c = $('#center');
  if (b?.id !== BL.belgeId) sifirla(b);
  if (!b) return bosEkran(tb, c, 'split', 'Önce bir PDF açın', 'Bölmek istediğiniz PDF dosyasını açın ya da bu pencereye sürükleyin. Asıl dosya değişmez; parçalar yeni dosya olarak kaydedilir.');
  if (!b.pdf || !b.duzen || duzenEski(b)) {
    tb.innerHTML = `<h1>Böl</h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tspace"></span>`;
    c.classList.add('vsplit');
    c.innerHTML = `<div class="vscroll"><div class="bos">${b.hata ? `<div class="ic hata">${ic('alert')}</div><b>${esc(b.hata)}</b>` : '<div class="spin"></div><b>Açılıyor…</b>'}<span>${esc(b.ad)}</span></div></div>${Goruntule.seritHTML()}`;
    Goruntule.Seritler.bagla();
    if (!b.hata) duzenHazir(b).then(() => { if (b === Belgeler.etkin && D.arac === 'bol') bolCiz(); }).catch(() => { if (b === Belgeler.etkin) Uygulama.ciz(); });
    return;
  }
  // Boyut tahmini için kaynak arka planda hazırlanır
  if (!kaynakHazir(b) && !b.sifreli) kaynakHazirla(b).then(() => { if (b === Belgeler.etkin && D.arac === 'bol') hafifYenile(); }).catch((e) => console.warn('Böl kaynağı', e));
  const H = hesapla(b);
  aracCubugu(b, H);
  const eski = c.querySelector('.blgrid')?.scrollTop || 0;
  c.classList.add('vsplit');
  c.innerHTML = `<div class="blgrid" id="blgrid">${izgaraHTML(b, H)}</div>${Goruntule.seritHTML()}`;
  const g = c.querySelector('.blgrid');
  g.scrollTop = eski;
  Goruntule.Seritler.bagla();
  resimleriGozle(b, g);
  panelCiz(b, H);
  durumCiz(b, H);
  Goruntule.altHizala();
}
// Yazarken (aralık, şablon, ad) panel baştan çizilmez; ızgara, liste, uyarılar ve alt kısım güncellenir
function hafifYenile() {
  const b = Belgeler.etkin;
  if (D.arac !== 'bol' || !b?.pdf || duzenEski(b)) return;
  const odak = document.activeElement;
  if (!$('#insp').contains(odak) || !odak.matches('input')) return bolCiz();
  const H = hesapla(b);
  aracCubugu(b, H);
  const g = $('#blgrid'), eski = g.scrollTop;
  g.innerHTML = izgaraHTML(b, H);
  g.scrollTop = eski;
  resimleriGozle(b, g);
  if (!odak.dataset.blad) { const L = $('#blListe'); if (L) L.innerHTML = listeHTML(b, H); }
  const U = $('#blUyari'); if (U) U.innerHTML = uyariHTML(b, H);
  notCiz(b, H);
  altCiz(b, H);
  durumCiz(b, H);
  const a = $('#blAralik'); if (a) a.classList.toggle('gecersiz', H.hata === 'aralik');
  const o = $('#blOnizleme'); if (o) o.textContent = H.parcalar[0]?.ad || '';
}

function aracCubugu(b, H) {
  const n = H.bekliyor ? '…' : H.parcalar.length;
  $('#toolbar').innerHTML = `<h1>Böl <small>${sayfaSayisi(b)} sayfa → ${n} dosya</small></h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tspace"></span>
    ${BL.duzelt.size ? `<button class="tb" data-bl="duzeltSifirla" title="Makasla yapılan değişiklikleri geri alır (Esc)">${ic('undo')}Kesimleri sıfırla</button>` : ''}
    <button class="tb" data-bl="sayfalar" title="Sayfaları silmek, döndürmek ya da sıralamak için">${ic('grid')}Sayfalar</button>`;
}

function olcu(b, d) {
  const k = b.kboyut[d.k], g = d.r % 180 ? { w: k.h, h: k.w } : k, s = Math.min(KART_W / g.w, KART_H / g.h);
  return { cw: Math.round(g.w * s), ch: Math.round(g.h * s), iw: Math.round(k.w * s), ih: Math.round(k.h * s) };
}
function kartHTML(b, i) {
  const d = b.duzen[i], o = olcu(b, d), src = b.kres[d.k];
  return `<div class="blkart ${BL.secili === i ? 'sec' : ''}" data-bi="${i}" data-bk="${d.k}" title="Sayfa ${i + 1}">
    <div class="blcer" style="width:${o.cw}px;height:${o.ch}px"><span class="pres" style="width:${o.iw}px;height:${o.ih}px;transform:translate(-50%,-50%) rotate(${d.r}deg)">${src ? `<img src="${src}" alt="">` : ''}</span></div>
    <span class="blno num">${i + 1}</span></div>`;
}
function izgaraHTML(b, H) {
  const n = sayfaSayisi(b), atama = new Array(n).fill(-1);
  if (H.bekliyor) {
    return `<div class="blkutu bekle"><div class="blbas"><span class="spin"></span><b>Hesaplanıyor…</b></div><div class="blic">${[...Array(n).keys()].map((i) => kartHTML(b, i)).join('')}</div></div>`;
  }
  H.parcalar.forEach((p, j) => p.sayfalar.forEach((i) => { if (atama[i] < 0) atama[i] = j; }));
  const kutular = [];
  for (let i = 0; i < n; i++) {
    const s = kutular[kutular.length - 1];
    if (s && s.j === atama[i] && s.sayfalar[s.sayfalar.length - 1] === i - 1) s.sayfalar.push(i);
    else kutular.push({ j: atama[i], sayfalar: [i] });
  }
  const hane = (x) => String(x + 1).padStart(Math.max(2, String(H.parcalar.length).length), '0');
  return kutular.map((k, ki) => {
    const p = H.parcalar[k.j], once = kutular[ki - 1];
    let ara = '';
    if (once) {
      ara = once.j >= 0 && k.j >= 0
        ? `<button class="blkes ara" data-kes="${k.sayfalar[0]}" title="Kesimi kaldır: iki parçayı birleştir">${ic('scissors')}</button>`
        : '<span class="blkes sabit"></span>';
    }
    if (k.j < 0) {
      return `${ara}<div class="blkutu disari"><div class="blbas"><b>Dışarıda kalır</b><small>${k.sayfalar.length} sayfa</small></div><div class="blic">${k.sayfalar.map((i) => kartHTML(b, i)).join('')}</div></div>`;
    }
    const icHTML = k.sayfalar.map((i, x) => (x ? `<button class="blkes" data-kes="${i}" title="Buradan kes (K)">${ic('scissors')}</button>` : '') + kartHTML(b, i)).join('');
    return `${ara}<div class="blkutu" style="--pr:${p.renk}"><div class="blbas" title="${esc(p.ad)}"><b>${hane(k.j)} · ${esc(p.ad.replace(/\.pdf$/i, ''))}</b><small>${p.sayfalar.length} sayfa${p.tahmin ? ` · ≈ ${boyutYaz(p.tahmin)}` : ''}</small></div><div class="blic">${icHTML}</div></div>`;
  }).join('');
}

function resimleriGozle(b, g) {
  BL.gozlemci?.disconnect();
  BL.gozlemci = new IntersectionObserver((gs) => {
    for (const x of gs) {
      if (!x.isIntersecting) continue;
      const k = +x.target.dataset.bk;
      BL.gozlemci.unobserve(x.target);
      if (b.kres[k]) continue;
      kuyruga(async () => {
        if (Belgeler.etkin !== b || D.arac !== 'bol') return;
        await Sayfalar.kaynakResmi(b, k);
        $$(`#blgrid .blkart[data-bk="${k}"] .pres`).forEach((r) => { r.innerHTML = `<img src="${b.kres[k]}" alt="">`; });
      });
    }
  }, { root: g, rootMargin: '400px 0px' });
  $$('.blkart', g).forEach((el) => { if (!b.kres[+el.dataset.bk]) BL.gozlemci.observe(el); });
}

function uyariHTML(b, H) {
  const u = [];
  if (b.sifreli) u.push(`<div class="note warn">${ic('lock')}<span><b>Şifreli PDF bölünemez.</b> Şifresiz bir kopyasıyla çalışın.</span></div>`);
  if (b._imzali == null && (b.kaynak || b.bytes)) b._imzali = !!baytAra(b.kaynak || b.bytes, '/ByteRange');
  if (b._imzali) u.push(`<div class="note warn">${ic('shield')}<span><b>e-İmzalı dosya:</b> bölünen dosyalarda imza geçerli olmaz. Asıl dosya değişmez.</span></div>`);
  if (b.isaretler.length) u.push(`<div class="note info">${ic('highlighter')}<span><b>${b.isaretler.length} işaret var:</b> parçalara “${Isaret.I.kayitModu === 'gom' ? 'Sayfaya göm' : 'Düzenlenebilir'}” biçimiyle eklenir (Görüntüle › Kaydet'ten değiştirilir).</span></div>`);
  const bs = BL.yontem === 'boyut' ? BL.analiz.boyut?.sonuc : null, buyuk = bs?.buyuk || [];
  const sinirYaz = String(BL.sinir).replace('.', ',') + ' MB';
  const kimler = sayfaOzeti(buyuk, sayfaSayisi(b));
  if (buyuk.length && bs.kucultYarar) u.push(`<div class="note warn">${ic('alert')}<span><b>${kimler} tek başına ${sinirYaz}'tan büyük.</b> Önce küçültmek gerekir.<br><button class="btn sm" data-bl="kucult" style="margin-top:6px">${ic('shrink')}Küçült: en fazla ${sinirYaz}</button></span></div>`);
  else if (buyuk.length) u.push(`<div class="note warn">${ic('alert')}<span><b>${kimler} tek başına ${sinirYaz}'tan büyük; bölmek bunları sınırın altına indiremez.</b> Boyutu ortak yazı tipleri oluşturuyor, Küçült de yardımcı olmaz. Sınırı yükseltin.</span></div>`);
  return u.join('');
}
function notHTML(b, H) {
  const A = H.analiz;
  if (H.hata === 'sifreli') return '';
  if (H.hata === 'analiz') return `<div class="note warn">${ic('alert')}<span><b>Hesaplanamadı:</b> ${esc(A?.hata || '')}</span></div>`;
  if (H.bekliyor) return `<div class="note info">${ic('spark')}<span><b>${BL.yontem === 'bos' ? 'Sayfalara bakılıyor' : BL.yontem === 'belge' ? 'Yer imleri ve sayfa yazıları okunuyor' : 'Sayfaların boyutu ölçülüyor'}… ${A?.i ? `${A.i} / ${A.n}` : ''}</b></span></div>`;
  let s = '';
  if (BL.yontem === 'aralik') {
    if (H.hata === 'aralik') s = `<div class="hint hata">Aralık anlaşılmadı. Örnek: <span class="mono">1-3, 5, 8-10</span> · sayfa sayısı ${sayfaSayisi(b)}.</div>`;
    else if (H.bos) s = '<div class="hint">Aralık yazın ya da ızgarada iki sayfanın arasına tıklayıp kesin.</div>';
    else s = `<div class="hint">Her aralık ayrı bir dosya olur.${BL.kalanAyri ? '' : ' Yazılmayan sayfalar dışarıda kalır.'}</div>`;
  } else if (BL.yontem === 'belge') {
    const R = BL.analiz.belge?.sonuc;
    if (R?.kaynak === 'yerimi') s = `<div class="hint">${ic('check')}Belge başları dosyanın yer imlerinden alındı. Adlar yer iminden ya da sayfanın yazısından.</div>`;
    else if (R?.kaynak === 'yazi') s = `<div class="note info">${ic('info')}<span><b>Dosyada yer imi yok;</b> belge başları sayfaların yazısından önerildi (beyanname, tahakkuk, dekont, fatura no…). Yanlışsa makasla düzeltin.</span></div>`;
    else if (R) s = `<div class="note warn">${ic('alert')}<span><b>Yer imi ve okunabilir yazı bulunamadı</b> (taranmış olabilir). “Boş sayfadan” ya da “Aralık” yöntemini deneyin.</span></div>`;
  } else if (BL.yontem === 'bos') {
    const bos = BL.analiz.bos?.sonuc?.bos || [];
    s = bos.length ? `<div class="hint">${bos.length} boş sayfa ayraç sayıldı ve atılacak: ${bos.map((i) => i + 1).join(', ')}.</div>` : `<div class="hint">Boş sayfa bulunamadı; dosya tek parça kalır.</div>`;
  } else if (BL.yontem === 'boyut') s = `<div class="hint">Boyutlar tahmindir; kaydederken her parça ölçülür, sınırı aşan parça ikiye bölünür.</div>`;
  if (BL.duzelt.size) s += `<div class="hint elle">${ic('scissors')}Elle ${BL.duzelt.size} değişiklik · <button class="lnk" data-bl="duzeltSifirla">Sıfırla</button></div>`;
  return s;
}
function notCiz(b = Belgeler.etkin, H = hesapla(b)) { const el = $('#blNot'); if (el) el.innerHTML = notHTML(b, H); }

function alanHTML() {
  const sec = (v, x) => (v === x ? 'on' : '');
  if (BL.yontem === 'aralik') return `<label class="bklbl" for="blAralik">Sayfa aralıkları</label>
    <input class="inp mono" id="blAralik" value="${esc(BL.aralik)}" placeholder="ör. 1-3, 5, 8-10" spellcheck="false" autocomplete="off">
    <label class="check" style="margin-top:8px"><input type="checkbox" id="blKalan" ${BL.kalanAyri ? 'checked' : ''}><span><b>Kalan sayfalar da ayrı dosya olsun</b><small>Yazılmayan sayfalar dışarıda kalmaz</small></span></label>`;
  if (BL.yontem === 'her') return `<label class="bklbl" for="blN">Her dosyada kaç sayfa?</label>
    <div class="row" style="gap:8px"><input class="inp num" id="blN" type="number" min="1" max="${sayfaSayisi(Belgeler.etkin)}" value="${BL.n}" style="width:90px">
    <div class="chips">${[[1, 'Her sayfa ayrı'], [2, '2'], [5, '5'], [10, '10']].map(([v, t]) => `<button class="token ${+BL.n === v ? 'on' : ''}" data-bln="${v}">${t}</button>`).join('')}</div></div>`;
  if (BL.yontem === 'belge') {
    const R = BL.analiz.belge?.sonuc;
    return R?.yerimiVar ? `<label class="bklbl">Yer imi düzeyi</label><div class="seg"><button class="${sec(BL.duzey, 'alt')}" data-blduzey="alt">En ayrıntılı</button><button class="${sec(BL.duzey, 'ust')}" data-blduzey="ust">Üst başlıklar</button></div>` : '';
  }
  if (BL.yontem === 'boyut') {
    const hazir = [5, 10, 20];
    return `<label class="bklbl">Her dosya en fazla</label>
    <div class="row" style="gap:8px"><div class="seg" style="flex:1">${hazir.map((v) => `<button class="${+BL.sinir === v ? 'on' : ''}" data-blsinir="${v}">${v} MB</button>`).join('')}</div>
    <input class="inp num" id="blSinir" type="number" min="0.1" step="0.5" value="${BL.sinir}" style="width:74px" title="Elle (MB)"></div>`;
  }
  return '<div class="hint">Boş görünen sayfalar (çift taraflı taramanın arka yüzü, ayraç sayfası) belge sınırı sayılır ve dosyalara girmez.</div>';
}
function listeHTML(b, H) {
  if (H.bekliyor) return '<div class="hint">Hesaplanıyor…</div>';
  if (!H.parcalar.length) return '<div class="hint">Çıkacak dosya yok.</div>';
  return H.parcalar.map((p, j) => `<div class="blsatir" style="--pr:${p.renk}"><i></i><input class="blad mono" data-blad="${p.anahtar}" value="${esc(p.ad.replace(/\.pdf$/i, ''))}" spellcheck="false" title="Adı değiştirmek için yazın"><small class="num">${p.sayfalar.length} s${p.tahmin ? ` · ${boyutYaz(p.tahmin)}` : ''}</small></div>`).join('');
}

function panelCiz(b, H) {
  const P = $('#insp');
  P.innerHTML = `<div class="itabs"><button class="on">${ic('split')}Böl</button></div><div class="scroll">
    <div id="blUyari" class="sect bluyari">${uyariHTML(b, H)}</div>
    <div class="sect"><h3>Nasıl bölünsün?</h3>
      <div class="blyon">${YONTEMLER.map(([id, ad, ikon]) => `<button class="${BL.yontem === id ? 'on' : ''}" data-blyon="${id}">${ic(ikon)}<span>${ad}</span></button>`).join('')}</div>
      <div class="blalan">${alanHTML()}</div><div id="blNot">${notHTML(b, H)}</div></div>
    <div class="sect"><h3>Çıkacak dosyalar <small>${H.bekliyor ? '' : H.parcalar.length}</small></h3><div class="blliste" id="blListe">${listeHTML(b, H)}</div></div>
    <div class="sect"><h3>Ad şablonu</h3>
      <input class="inp mono" id="blSablon" value="${esc(sablon())}" spellcheck="false">
      <div class="chips bchips">${ALANLAR.map((k) => `<button class="token" data-blalan="${k}">{${k}}</button>`).join('')}<button class="lnk" data-bl="sablonSifirla" title="Önerilen şablona dön">Sıfırla</button></div>
      <div class="hint">Türkçe harfler dosya adında İngilizce karşılığına çevrilir (ZIP her bilgisayarda düzgün açılsın). Bir dosyanın adını yukarıdaki listede değiştirebilirsiniz.</div></div>
  </div><div class="foot" id="blAlt"></div>`;
  altCiz(b, H);
}
function altCiz(b, H) {
  const F = $('#blAlt');
  if (!F) return;
  const n = H.parcalar.length, toplam = H.parcalar.reduce((s, p) => s + (p.tahmin || 0), 0);
  const kapali = !n || H.bekliyor || H.hata || b.sifreli || H.tumu;
  F.innerHTML = `<div class="meta"><span>${n > 1 ? 'Toplam' : 'Boyut'}</span><b>${toplam ? '≈ ' + boyutYaz(toplam) : '…'}${n ? ` · ${n} dosya` : ''}</b></div>
    ${n > 1 ? `<div class="seg blcikti"><button class="${BL.cikti === 'zip' ? 'on' : ''}" data-blcikti="zip">${ic('zip')}Tek ZIP</button><button class="${BL.cikti === 'ayri' ? 'on' : ''}" data-blcikti="ayri">Ayrı ayrı</button></div>` : ''}
    <button class="btn primary block" data-bl="kaydet" ${kapali ? 'disabled' : ''} title="${H.tumu ? 'Önce bir kesim yapın' : 'Ctrl+S'}">${ic('split')}${H.bekliyor ? 'Hesaplanıyor…' : n > 1 ? `Böl ve kaydet (${n} dosya)` : 'Böl ve kaydet'}</button>`;
  Goruntule.altHizala();
}
function durumCiz(b, H) {
  Uygulama.durum(`<span><b>${esc(b.ad)}</b></span><span><b class="num">${sayfaSayisi(b)}</b> sayfa</span>${H.bekliyor ? '' : `<span><b class="num">${H.parcalar.length}</b> dosya</span>`}${H.disari && !H.bekliyor ? `<span><b class="num">${H.disari}</b> sayfa dışarıda</span>` : ''}`);
}

// ---- İşlemler ----
function sifirla(b) {
  BL.belgeId = b?.id ?? null;
  BL.aralik = ''; BL.duzelt.clear(); BL.adlar.clear(); BL.secili = null;
  BL.analiz = {}; BL.kaynak = null; BL.metin = null;
}
function yontemSec(y) {
  if (BL.yontem === y) return;
  BL.yontem = y; depo.yaz('bolYontem', y);
  BL.duzelt.clear(); BL.adlar.clear();
  bolCiz();
}
// Makas: p sayfasından önce kesim ekle / kaldır
function kes(p) {
  const b = Belgeler.etkin;
  if (!b || p <= 0 || p >= sayfaSayisi(b)) return;
  const H = hesapla(b);
  if (H.bekliyor) return;
  const icinde = new Set(H.parcalar.flatMap((x) => x.sayfalar));
  if (!icinde.has(p) || !icinde.has(p - 1)) return bildirim('Dışarıda kalan sayfanın yanına kesim konmaz.', { tur: 'bilgi' });
  if (BL.yontem === 'aralik') {
    // Aralık yönteminde kesim doğrudan aralık metnine yansır
    const g = duzeltUygula(H.parcalar.map((x) => x.sayfalar), new Set([p]));
    BL.aralik = g.length === 1 && g[0].length === sayfaSayisi(b) ? '' : aralikYaz(g);
    BL.kalanAyri = false;
    BL.duzelt.clear();
  } else if (BL.duzelt.has(p)) BL.duzelt.delete(p);
  else BL.duzelt.add(p);
  bolCiz();
}
function sec(i) {
  BL.secili = BL.secili === i ? null : i;
  $$('#blgrid .blkart').forEach((el) => el.classList.toggle('sec', +el.dataset.bi === BL.secili));
}

// Belgeyi bölüp parçaların baytlarını döndürür. Boyut sınırını aşan parça ikiye bölünür.
async function bolBaytlari(b, gruplar, ilerle) {
  const K = await kaynakHazirla(b);
  const sinir = BL.yontem === 'boyut' ? BL.sinir * 1048576 : 0;
  const kuyruk = gruplar.map((g) => g.slice()), sonuc = [];
  for (let j = 0; j < kuyruk.length; j++) {
    ilerle?.(j + 1, kuyruk.length);
    const veri = await parcaYap(K.doc, kuyruk[j], { agac: K.agac });
    if (sinir && veri.length > sinir && kuyruk[j].length > 1) {
      const g = kuyruk[j], y = Math.ceil(g.length / 2);
      kuyruk.splice(j, 1, g.slice(0, y), g.slice(y)); j--; continue;
    }
    sonuc.push({ sayfalar: kuyruk[j], veri });
  }
  return sonuc;
}
// Ayrı PDF (Sayfalar aracı ve testler): verilen sayfalar (0 tabanlı, görünen sırayla) tek PDF
async function parcaBaytlari(b, sira, baslik = '') {
  const K = await kaynakHazirla(b);
  return parcaYap(K.doc, sira, { agac: K.agac, baslik });
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
async function kaydet() {
  const b = Belgeler.etkin;
  if (!b?.pdf) return;
  const H = hesapla(b);
  if (b.sifreli) return bildirim('Şifreli PDF bölünemez. Şifresiz bir kopyasıyla çalışın.', { tur: 'hata' });
  if (H.bekliyor) return bildirim('Hesaplanıyor, birazdan tekrar deneyin.', { tur: 'bilgi' });
  if (H.hata === 'aralik') return bildirim('Sayfa aralığı geçersiz.', { tur: 'hata' });
  if (!H.parcalar.length || H.tumu) return bildirim('Bölmek için aralık yazın ya da iki sayfanın arasına tıklayın.', { tur: 'bilgi' });
  let ciktilar;
  try {
    Uygulama.mesgul('Bölünüyor…');
    const yazi = $('#mesgul span');
    ciktilar = await bolBaytlari(b, H.parcalar.map((p) => p.sayfalar), (i, n) => { if (n > 3 && yazi) yazi.textContent = `Bölünüyor… ${i} / ${n}`; });
  } catch (e) {
    console.error(e);
    return bildirim('Bölünemedi: ' + (e.message || e), { tur: 'hata' });
  } finally { Uygulama.mesgul(false); }
  // Boyut sınırı yüzünden parça sayısı değiştiyse adlar yeniden verilir
  const adli = ciktilar.length === H.parcalar.length ? H.parcalar : adlariVer(b, ciktilar.map((c) => c.sayfalar));
  const dosyalar = ciktilar.map((c, j) => ({ ad: adli[j].ad, veri: c.veri }));
  const toplam = dosyalar.reduce((s, d) => s + d.veri.length, 0);
  if (dosyalar.length === 1) {
    const sonuc = await dosyaKaydet(dosyalar[0].veri, dosyalar[0].ad, 'pdf');
    if (sonuc == null) return;
    bildirim(`Kaydedildi: ${sonuc} · ${ciktilar[0].sayfalar.length} sayfa`);
    return sonucuAc(dosyalar[0].veri, sonuc);
  }
  if (BL.cikti === 'ayri') {
    for (const d of dosyalar) { indir(new Blob([d.veri], { type: 'application/pdf' }), d.ad); await bekle(180); }
    return bildirim(`${dosyalar.length} dosya İndirilenler klasörüne kaydedildi · ${boyutYaz(toplam)}`);
  }
  const zip = zipYaz(dosyalar);
  const sonuc = await dosyaKaydet(zip, `${temelAd(b)}_parcalar.zip`, 'zip');
  if (sonuc == null) return;
  bildirim(`Kaydedildi: ${sonuc} · ${dosyalar.length} dosya, ${boyutYaz(zip.size)}`);
}
// Tek dosyalık sonuç yeni sekmede açılır (asıl belge açık kalır)
async function sonucuAc(veri, ad) {
  const f = new File([veri], ad, { type: 'application/pdf', lastModified: Date.now() });
  f._solSekme = 'yerimi';
  D.hedefArac = 'goruntule';
  await dosyalariEkle([f]);
}

// Sayfalar › Ayrı PDF yap: seçili sayfalar (belgedeki sırayla) yeni PDF
async function ayriPdfKaydet(b, sira) {
  if (!sira.length) return bildirim('Önce sayfa seçin.', { tur: 'bilgi' });
  if (b.sifreli) return bildirim('Şifreli PDF’ten sayfa alınamaz. Şifresiz bir kopyasıyla çalışın.', { tur: 'hata' });
  const no = sira.map((i) => i + 1);
  const ad = `${temelAd(b)}_${no.length <= 8 ? 's' + no.join('-') : no.length + '_sayfa'}.pdf`;
  let veri;
  try {
    Uygulama.mesgul('Hazırlanıyor…');
    veri = await parcaBaytlari(b, sira, ad.replace(/\.pdf$/, ''));
  } catch (e) {
    console.error(e);
    return bildirim('Ayrı PDF yapılamadı: ' + (e.message || e), { tur: 'hata' });
  } finally { Uygulama.mesgul(false); }
  const sonuc = await dosyaKaydet(veri, ad, 'pdf');
  if (sonuc == null) return;
  bildirim(`Kaydedildi: ${sonuc} · ${sira.length} sayfa`);
  return sonucuAc(veri, sonuc);
}

// Başka yerden Böl'ü belirli bir ayarla açar (Sayfalar › Böl'de aç, Görüntüle › Buradan böl, komut paleti)
function ac(ayar = {}) {
  const b = Belgeler.etkin;
  if (!b) { D.hedefArac = 'bol'; return dosyaSec(); }
  if (b.id !== BL.belgeId) sifirla(b);
  if (ayar.yontem) { BL.yontem = ayar.yontem; depo.yaz('bolYontem', ayar.yontem); BL.duzelt.clear(); BL.adlar.clear(); }
  if (ayar.aralik != null) { BL.aralik = ayar.aralik; BL.kalanAyri = !!ayar.kalanAyri; }
  if (ayar.n != null) BL.n = ayar.n;
  D.arac = 'bol';
  Uygulama.ciz();
}
const secimdenAralik = (sira) => kosular(sira).map((g) => sayfaYazi(g)).join(', ');

// ---- Olaylar ----
const EYLEM = {
  kaydet, sayfalar: () => { D.arac = 'sayfalar'; Uygulama.ciz(); },
  kucult: () => Kucult.ac({ hedefMB: BL.sinir }),
  duzeltSifirla: () => { BL.duzelt.clear(); bolCiz(); },
  sablonSifirla: () => { depo.yaz('bolSablon.' + sablonTuru(), SABLON[sablonTuru()]); BL.adlar.clear(); bolCiz(); },
};
function olaylariKur() {
  document.addEventListener('click', (e) => {
    if (D.arac !== 'bol' || e.target.closest('.modal')) return;
    const t = e.target.closest('[data-bl],[data-blyon],[data-kes],[data-bi],[data-bln],[data-blsinir],[data-blduzey],[data-blcikti],[data-blalan]');
    if (!t) return;
    const d = t.dataset;
    if (d.bl) { if (!t.disabled) EYLEM[d.bl]?.(); return; }
    if (d.blyon) return yontemSec(d.blyon);
    if (d.kes) return kes(+d.kes);
    if (d.bi) return sec(+d.bi);
    if (d.bln) { BL.n = +d.bln; BL.duzelt.clear(); BL.adlar.clear(); return bolCiz(); }
    if (d.blsinir) { BL.sinir = +d.blsinir; depo.yaz('bolSinir', BL.sinir); BL.duzelt.clear(); BL.adlar.clear(); return bolCiz(); }
    if (d.blduzey) { BL.duzey = d.blduzey; BL.duzelt.clear(); BL.adlar.clear(); return bolCiz(); }
    if (d.blcikti) { BL.cikti = d.blcikti; depo.yaz('bolCikti', BL.cikti); return altCiz(Belgeler.etkin, hesapla(Belgeler.etkin)); }
    if (d.blalan) {
      const inp = $('#blSablon'), s = inp.selectionStart ?? inp.value.length;
      inp.value = inp.value.slice(0, s) + `{${d.blalan}}` + inp.value.slice(inp.selectionEnd ?? s);
      depo.yaz('bolSablon.' + sablonTuru(), inp.value); BL.adlar.clear(); bolCiz();
    }
  });
  document.addEventListener('dblclick', (e) => {
    if (D.arac !== 'bol') return;
    const i = e.target.closest('#blgrid .blkart')?.dataset.bi;
    if (i == null) return;
    D.arac = 'goruntule'; G.sayfa = +i; Uygulama.ciz();
    setTimeout(() => Goruntule.sayfayaGit(+i, false), 60);
  });
  document.addEventListener('input', (e) => {
    if (D.arac !== 'bol') return;
    const t = e.target;
    if (t.id === 'blAralik') { BL.aralik = t.value; BL.duzelt.clear(); BL.adlar.clear(); return hafifYenile(); }
    if (t.id === 'blN') { if (+t.value >= 1) { BL.n = Math.floor(+t.value); BL.duzelt.clear(); BL.adlar.clear(); hafifYenile(); } return; }
    if (t.id === 'blSablon') { depo.yaz('bolSablon.' + sablonTuru(), t.value); BL.adlar.clear(); return hafifYenile(); }
    if (t.dataset.blad) {
      BL.adlar.set(t.dataset.blad, t.value);
      const H = hesapla(Belgeler.etkin), j = H.parcalar.findIndex((p) => p.anahtar === t.dataset.blad);
      const bas = $$('#blgrid .blkutu:not(.disari) .blbas b')[j];
      if (bas && j >= 0) bas.textContent = `${String(j + 1).padStart(Math.max(2, String(H.parcalar.length).length), '0')} · ${H.parcalar[j].ad.replace(/\.pdf$/i, '')}`;
    }
  });
  document.addEventListener('change', (e) => {
    if (D.arac !== 'bol') return;
    const t = e.target;
    if (t.id === 'blKalan') { BL.kalanAyri = t.checked; return bolCiz(); }
    if (t.id === 'blSinir' && +t.value > 0) { BL.sinir = +t.value; depo.yaz('bolSinir', BL.sinir); BL.duzelt.clear(); BL.adlar.clear(); return bolCiz(); }
    if (t.dataset.blad) { t.blur(); bolCiz(); }
  });
  // Görüntüle'de sol paneldeki küçük resimde sağ tık: "Buradan böl"
  document.addEventListener('contextmenu', (e) => {
    const th = e.target.closest('#left .thumb[data-goto]');
    if (!th || D.arac !== 'goruntule' || !Belgeler.etkin?.pdf) return;
    e.preventDefault();
    const i = +th.dataset.goto, n = Belgeler.etkin.sayfaSayisi;
    if (i <= 0) return bildirim('İlk sayfadan önce kesilemez.', { tur: 'bilgi' });
    ac({ yontem: 'aralik', aralik: `1-${i}, ${i + 1}-${n}` });
    bildirim(`${i + 1}. sayfadan bölünüyor: iki dosya`, { tur: 'bilgi' });
  });
}
function tus(e) {
  const b = Belgeler.etkin, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && k === 's') { e.preventDefault(); return kaydet(); }
  if (!b?.pdf) return;
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); return Goruntule.dosyaDegistir(1); }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return Goruntule.dosyaDegistir(-1); }
  if (ctrl || e.altKey) return;
  if (k === 'k' && BL.secili != null) { e.preventDefault(); return kes(BL.secili); }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const n = sayfaSayisi(b), i = BL.secili == null ? 0 : Math.max(0, Math.min(n - 1, BL.secili + (e.key === 'ArrowRight' ? 1 : -1)));
    BL.secili = null; sec(i);
    $(`#blgrid .blkart[data-bi="${i}"]`)?.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (e.key === 'Escape') {
    if (BL.duzelt.size) { BL.duzelt.clear(); return bolCiz(); }
    if (BL.secili != null) { BL.secili = null; return sec(null); }
  }
}

return { ciz: bolCiz, olaylariKur, tus, ac, kaydet, ayriPdfKaydet, parcaBaytlari, bolBaytlari, hesapla, secimdenAralik, BL, tekSayfalar,
  anahatOku, turBul, yazidanBaslar, araliklar, asciiAd, sayfaOzeti };
})();
