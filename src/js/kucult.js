'use strict';
// Küçült (v0.5): PDF dosyasındaki resimleri yeniden sıkıştırarak dosyayı küçültür.
// Yazılar, yazı tipleri, çizimler, yer imleri, notlar ve bağlantılar olduğu gibi kalır; değişen yalnızca resimlerdir.
// Her şey bu bilgisayarda, tarayıcının içinde yapılır; dosya hiçbir yere gönderilmez. Asıl dosya değişmez.
//
// Nasıl?
//  1) Her sayfanın içerik akışı okunur (q, Q, cm, Do): her resmin sayfada en büyük kaç punto çizildiği bulunur.
//     (pdf.js'in işlem listesi de bunu verir ama resimleri çözdüğü için 7 kat yavaş; fizibilite 07.12.)
//  2) Resim çözülür (JPEG: tarayıcının kendi çözücüsü; Flate: DecompressionStream + PNG öngörücüsü),
//     çizim boyutu × seviyenin dpi'si kadar piksele indirilir ve JPEG olarak aynı nesne numarasına yeniden yazılır.
//  3) Başka bir resmin şeffaflık maskesi olan resimlere, CMYK, JPEG 2000 ve siyah-beyaz sıkıştırmalara dokunulmaz.

const Kucult = (() => {
const { PDFName, PDFRawStream, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString } = PDFLib;
const N = (s) => PDFName.of(s);
const SEVIYELER = [
  { id: 'hafif', ad: 'Hafif', dpi: 200, kalite: 0.85, aciklama: 'Baskıya ve arşive uygun' },
  { id: 'dengeli', ad: 'Dengeli', dpi: 150, kalite: 0.75, aciklama: 'Ekranda asılından ayırt edilmez' },
  { id: 'guclu', ad: 'Güçlü', dpi: 110, kalite: 0.6, aciklama: 'En küçük; büyütünce bulanık' },
];
const SEV = Object.fromEntries(SEVIYELER.map((s) => [s.id, s]));
const SABLON = '{AD}_kucuk';
const KU_PIKSEL = 16e6; // önizleme tuvali en çok ~16 MP (yakınlaştırınca bellek için)
const KU_ADIMLAR = [25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300];

const KU = {
  belgeId: null, anahtar: null,
  seviye: SEV[depo.al('kucultSeviye', 'dengeli')] ? depo.al('kucultSeviye', 'dengeli') : 'dengeli',
  hedefAcik: depo.al('kucultHedefAcik', false), hedefMB: depo.al('kucultHedef', 10),
  sonuc: {},          // seviye → { bytes, rapor, sure } | { hata }
  is: null,           // sürmekte olan hesap (anahtar)
  ilerleme: null,     // { id, i, n }
  kaynak: null,       // { anahtar, bytes }
  sayfa: 0, perde: 0.5, sigdir: true, yuzde: 100, // önizleme ölçeği: sığdır ya da gerçek boyutun yüzdesi
  on: {},             // önizleme: { asil:{pdf, anahtar}, yeni:{pdf, id}, olcek }
  mod: 'tek',         // 'tek' | 'toplu'
  toplu: null,
};

// =====================================================================
// Çekirdek: resimleri yeniden sıkıştırma
// =====================================================================
const ad = (o) => (o instanceof PDFName ? o.decodeText() : null);

function renkUzayi(ctx, cs) {
  cs = ctx.lookup(cs);
  if (cs instanceof PDFName) {
    const a = ad(cs);
    return a === 'DeviceRGB' ? { n: 3 } : a === 'DeviceGray' ? { n: 1 } : a === 'DeviceCMYK' ? { cmyk: true } : null;
  }
  if (cs instanceof PDFArray) {
    const t = ad(ctx.lookup(cs.get(0)));
    if (t === 'ICCBased') { const n = ctx.lookup(cs.get(1))?.dict?.get(N('N'))?.asNumber?.(); return n === 4 ? { cmyk: true } : n === 1 || n === 3 ? { n } : null; }
    if (t === 'CalRGB') return { n: 3 };
    if (t === 'CalGray') return { n: 1 };
    if (t === 'Indexed') {
      const taban = renkUzayi(ctx, cs.get(1));
      if (!taban || taban.cmyk || taban.indeks) return taban?.cmyk ? { cmyk: true } : null;
      const lk = ctx.lookup(cs.get(3));
      const tablo = lk instanceof PDFHexString || lk instanceof PDFString ? lk.asBytes() : lk instanceof PDFRawStream && !lk.dict.get(N('Filter')) ? lk.contents : null;
      if (!tablo) return null;
      return { n: 1, indeks: { taban: taban.n, tablo } };
    }
  }
  return null;
}
async function inflate(u8) {
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}
// PNG öngörücüsünü (Predictor ≥ 10) geri alır
function pngCoz(veri, w, renk, bpc) {
  const bpp = Math.max(1, (renk * bpc) >> 3), satir = Math.ceil((w * renk * bpc) / 8), satirSay = Math.floor(veri.length / (satir + 1));
  const cik = new Uint8Array(satir * satirSay), onceki = new Uint8Array(satir);
  for (let y = 0, i = 0; y < satirSay; y++) {
    const f = veri[i++], s = cik.subarray(y * satir, (y + 1) * satir);
    for (let x = 0; x < satir; x++) {
      const a = x >= bpp ? s[x - bpp] : 0, b = onceki[x], c = x >= bpp ? onceki[x - bpp] : 0, r = veri[i + x];
      let v = r;
      if (f === 1) v = r + a; else if (f === 2) v = r + b; else if (f === 3) v = r + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = r + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      s[x] = v & 255;
    }
    onceki.set(s); i += satir;
  }
  return cik;
}
const FILTRE_ADI = { JPXDecode: 'JPEG 2000', JBIG2Decode: 'siyah-beyaz sıkıştırma', CCITTFaxDecode: 'siyah-beyaz sıkıştırma' };
// Resim akışını çözer → { bmp, w, h, n, kayipsiz } ya da { atla: neden }
async function coz(ctx, st) {
  const d = st.dict, g = (k) => ctx.lookup(d.get(N(k)));
  if (String(g('ImageMask')) === 'true') return { atla: 'siyah-beyaz' };
  if (g('Decode')) return { atla: 'başka biçim' };
  let f = g('Filter');
  if (f instanceof PDFArray) f = f.size() === 1 ? ctx.lookup(f.get(0)) : null;
  const filtre = f ? ad(f) : null;
  if (filtre && FILTRE_ADI[filtre]) return { atla: FILTRE_ADI[filtre] };
  const w = g('Width')?.asNumber?.(), h = g('Height')?.asNumber?.(), bpc = g('BitsPerComponent')?.asNumber?.() ?? 8;
  if (!w || !h) return { atla: 'başka biçim' };
  const cs = renkUzayi(ctx, d.get(N('ColorSpace')));
  if (cs?.cmyk) return { atla: 'CMYK' };
  if (!cs) return { atla: 'başka biçim' };
  if (filtre === 'DCTDecode') {
    // imageOrientation: none → JPEG'in içindeki döndürme bilgisi uygulanmaz (PDF okuyucular da uygulamaz)
    const bmp = await createImageBitmap(new Blob([st.contents], { type: 'image/jpeg' }), { imageOrientation: 'none' });
    return { bmp, w, h, n: cs.n };
  }
  if (filtre !== 'FlateDecode' && filtre !== null) return { atla: 'başka biçim' };
  if (bpc === 16) return { atla: '16 bit' };
  if (bpc !== 8 && !cs.indeks) return { atla: 'siyah-beyaz' };
  let ham = filtre ? await inflate(st.contents) : st.contents;
  const parms = g('DecodeParms');
  const pred = parms instanceof PDFDict ? parms.get(N('Predictor'))?.asNumber?.() ?? 1 : 1;
  if (pred >= 10) ham = pngCoz(ham, w, cs.n, bpc);
  else if (pred !== 1) return { atla: 'başka biçim' };
  const rgba = new Uint8ClampedArray(w * h * 4);
  if (cs.indeks) {
    const { taban, tablo } = cs.indeks, satir = Math.ceil((w * bpc) / 8), m = (1 << bpc) - 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const bit = x * bpc, v = (ham[y * satir + (bit >> 3)] >> (8 - bpc - (bit & 7))) & m, o = (y * w + x) * 4;
      if (taban === 3) { rgba[o] = tablo[v * 3]; rgba[o + 1] = tablo[v * 3 + 1]; rgba[o + 2] = tablo[v * 3 + 2]; } else rgba[o] = rgba[o + 1] = rgba[o + 2] = tablo[v];
      rgba[o + 3] = 255;
    }
  } else if (cs.n === 3) {
    if (ham.length < w * h * 3) return { atla: 'başka biçim' };
    for (let i = 0, j = 0; i < w * h; i++, j += 3) { const o = i * 4; rgba[o] = ham[j]; rgba[o + 1] = ham[j + 1]; rgba[o + 2] = ham[j + 2]; rgba[o + 3] = 255; }
  } else {
    if (ham.length < w * h) return { atla: 'başka biçim' };
    for (let i = 0; i < w * h; i++) { const o = i * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = ham[i]; rgba[o + 3] = 255; }
  }
  return { bmp: await createImageBitmap(new ImageData(rgba, w, h)), w, h, n: cs.n, kayipsiz: true };
}

// ---- Resimlerin sayfada çizildiği en büyük boyut (punto), nesne numarasıyla ----
async function akisMetni(ctx, st) {
  const f = ctx.lookup(st.dict.get(N('Filter')));
  const fa = f instanceof PDFArray ? f.asArray().map((x) => ad(ctx.lookup(x))) : f ? [ad(f)] : [];
  let b = st.contents;
  for (const x of fa) { if (x === 'FlateDecode') b = await inflate(b); else return ''; }
  let t = '';
  for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return t;
}
const carp = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const SIMGE = /\((?:\\.|[^\\)])*\)|<<|>>|<[^<>]*>|\/[^\s/[\]()<>{}%]+|[-+]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"*]+|%[^\n]*/g;
async function cizimBoyutlari(doc) {
  const ctx = doc.context, enb = new Map();
  async function gez(metin, kaynak, m0, derin) {
    const xo = kaynak && ctx.lookup(kaynak.get(N('XObject')));
    let m = m0, son = null;
    const yigin = [], sayi = [], re = new RegExp(SIMGE.source, 'g');
    let k;
    while ((k = re.exec(metin))) {
      const x = k[0];
      if (/^[-+.\d]/.test(x)) { sayi.push(+x); continue; }
      if (x[0] === '/') { son = x.slice(1); continue; }
      if (x === 'q') yigin.push(m);
      else if (x === 'Q') m = yigin.pop() || m;
      else if (x === 'cm' && sayi.length >= 6) m = carp(m, sayi.slice(-6));
      else if (x === 'ID') { const e = metin.indexOf('EI', re.lastIndex); re.lastIndex = e < 0 ? metin.length : e + 2; }
      else if (x === 'Do' && xo && son) {
        const ref = xo.get(N(decodeURIComponent(son.replace(/#([0-9A-Fa-f]{2})/g, '%$1'))));
        const st = ctx.lookup(ref);
        if (st instanceof PDFRawStream) {
          const tip = ad(st.dict.get(N('Subtype')));
          if (tip === 'Image' && ref instanceof PDFRef) {
            const gx = Math.hypot(m[0], m[1]), gy = Math.hypot(m[2], m[3]), e = enb.get(ref.tag) || { gx: 0, gy: 0 };
            enb.set(ref.tag, { gx: Math.max(e.gx, gx), gy: Math.max(e.gy, gy) });
          } else if (tip === 'Form' && derin < 8) {
            const fm = ctx.lookup(st.dict.get(N('Matrix')));
            const mm = fm instanceof PDFArray ? carp(m, fm.asArray().map((v) => ctx.lookup(v).asNumber())) : m;
            await gez(await akisMetni(ctx, st), ctx.lookup(st.dict.get(N('Resources'))) || kaynak, mm, derin + 1);
          }
        }
      }
      if (!/^[-+.\d/]/.test(x)) { sayi.length = 0; son = x === 'Do' ? null : son; }
    }
  }
  for (const p of doc.getPages()) {
    const c = ctx.lookup(p.node.get(N('Contents')));
    const akislar = c instanceof PDFArray ? c.asArray().map((r) => ctx.lookup(r)) : c ? [c] : [];
    let metin = '';
    for (const a of akislar) if (a instanceof PDFRawStream) metin += (await akisMetni(ctx, a)) + '\n';
    await gez(metin, p.node.Resources(), [1, 0, 0, 1, 0, 0], 0);
  }
  return enb;
}

// bytes: PDF · sev: { dpi, kalite } · ilerle(i, n) → { bytes, rapor, sure }
// rapor: resim (maskeler hariç), degisen, ayni (yeni hâli küçük değildi), atlanan { neden: sayı }
async function kucult(bytes, sev, ilerle) {
  const t0 = performance.now();
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const rapor = { resim: 0, degisen: 0, ayni: 0, atlanan: {}, once: 0, sonra: 0 };
  const maskeler = new Set(), resimler = [];
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue;
    for (const k of ['SMask', 'Mask']) { const m = o.dict.get(N(k)); if (m instanceof PDFRef) maskeler.add(m.tag); }
    if (ad(o.dict.get(N('Subtype'))) === 'Image') resimler.push([ref, o]);
  }
  const hedefler = resimler.filter(([ref]) => !maskeler.has(ref.tag));
  rapor.resim = hedefler.length;
  if (!hedefler.length) return { bytes, rapor, sure: Math.round(performance.now() - t0), resimYok: true };
  const cizim = await cizimBoyutlari(doc);
  const enUzun = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight()))) / 72;
  let i = 0;
  for (const [ref, st] of hedefler) {
    ilerle?.(++i, hedefler.length);
    const atla = (neden) => { rapor.atlanan[neden] = (rapor.atlanan[neden] || 0) + 1; };
    let r;
    try { r = await coz(ctx, st); } catch (e) { console.warn('Küçült: resim çözülemedi', e); r = { atla: 'başka biçim' }; }
    if (r.atla) { atla(r.atla); continue; }
    // Hedef piksel: çizildiği en büyük boyut × dpi (sayfada bulunamazsa sayfanın uzun kenarı × dpi); büyütme yok
    const c = cizim.get(ref.tag);
    let s;
    if (c && c.gx > 0 && c.gy > 0) s = Math.max((c.gx / 72) * sev.dpi / r.w, (c.gy / 72) * sev.dpi / r.h);
    else s = (enUzun * sev.dpi) / Math.max(r.w, r.h);
    s = Math.min(1, s);
    const W = Math.max(1, Math.round(r.w * s)), H = Math.max(1, Math.round(r.h * s));
    const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    if (r.n === 1) g.filter = 'grayscale(1)';
    g.drawImage(r.bmp, 0, 0, W, H);
    r.bmp.close();
    const yeni = new Uint8Array(await (await cv.convertToBlob({ type: 'image/jpeg', quality: sev.kalite })).arrayBuffer());
    const eski = st.contents.length;
    rapor.once += eski;
    if (yeni.length > eski * 0.9) { rapor.sonra += eski; rapor.ayni++; continue; }
    const dict = ctx.obj({ Type: 'XObject', Subtype: 'Image', Width: W, Height: H, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Length: yeni.length });
    for (const k of ['SMask', 'Interpolate', 'Intent', 'OC', 'Metadata']) { const v = st.dict.get(N(k)); if (v) dict.set(N(k), v); }
    ctx.assign(ref, PDFRawStream.of(dict, yeni));
    rapor.degisen++; rapor.sonra += yeni.length;
  }
  if (!rapor.degisen) return { bytes, rapor, sure: Math.round(performance.now() - t0) };
  artiklariAt(doc);
  // Nesne akışları açık (akisliKaydet, belgeler.js): kapatılırsa PDF 1.5+ dosyalar şişer
  const out = await akisliKaydet(doc);
  // Güvenlik ağı: sonuç asıldan küçük değilse asıl dosya en küçüğüdür; büyümüş dosya önerilmez
  if (out.length >= bytes.length) {
    return { bytes, rapor: { ...rapor, degisen: 0, kazancYok: rapor.degisen, buyuyen: out.length }, sure: Math.round(performance.now() - t0) };
  }
  return { bytes: out, rapor, sure: Math.round(performance.now() - t0) };
}

// =====================================================================
// Yardımcılar
// =====================================================================
const anahtar = (b) => `${b.id}|${b.uygulanan}|${b.isaretler.length ? JSON.stringify(b.isaretler) + Isaret.I.kayitModu : ''}`;
const temelAd = (b) => Bol.asciiAd(b.ad.replace(/\.pdf$/i, '')) || 'Belge';
const sablon = () => depo.al('kucultSablon', SABLON);
const adVer = (b) => (Bol.asciiAd(sablon().replace(/\{AD\}/g, b.ad.replace(/\.pdf$/i, ''))) || temelAd(b) + '_kucuk') + '.pdf';
const yuzde = (once, sonra) => Math.round((1 - sonra / once) * 100);
const hedefBayt = () => KU.hedefMB * 1048576;
const mbYaz = (v) => String(v).replace('.', ',') + ' MB';
const bekle0 = () => new Promise((r) => setTimeout(r, 0));

// Küçültülecek baytlar: ekranda ne görünüyorsa o (Sayfalar düzeni ve işaretler, seçili kayıt biçimiyle)
async function kaynakBaytlari(b) {
  const a = anahtar(b);
  if (KU.kaynak?.anahtar === a) return KU.kaynak.bytes;
  await duzenHazir(b);
  const bytes = b.isaretler.length ? await Isaret.kayitBaytlari(b, Isaret.I.kayitModu) : b.bytes;
  KU.kaynak = { anahtar: a, bytes };
  return bytes;
}

// Gösterilen / kaydedilecek seviye. Hedef boyut açıksa sınıra sığan en kaliteli seviye.
function secim() {
  if (!KU.hedefAcik) return { id: KU.seviye };
  for (const s of SEVIYELER) {
    const r = KU.sonuc[s.id];
    if (!r || r.hata) return { id: s.id, bekliyor: !r };
    if (r.bytes.length <= hedefBayt()) return { id: s.id };
  }
  return { id: 'guclu', sigmadi: true };
}

function sifirla(b) {
  const a = b ? anahtar(b) : null;
  if (KU.anahtar === a && KU.belgeId === b?.id) return;
  KU.belgeId = b?.id ?? null; KU.anahtar = a;
  KU.sonuc = {}; KU.is = null; KU.ilerleme = null; KU.kaynak = null;
  if (KU.belgeId !== KU.on.belgeId) KU.sayfa = 0;
  onizlemeBirak();
  KU.on.belgeId = KU.belgeId;
}

// Seviyeleri sırayla hesaplar: önce gösterilen, sonra diğerleri (arka planda)
function hesapBaslat(b) {
  const a = anahtar(b);
  if (KU.is === a) return;
  KU.is = a;
  (async () => {
    let kaynak;
    try { kaynak = await kaynakBaytlari(b); } catch (e) {
      if (KU.is !== a) return; // bu arada başka belgeye geçildi: eski belgenin hatası yeni belgeye yazılmaz
      console.error(e);
      for (const s of SEVIYELER) KU.sonuc[s.id] = { hata: e.message || String(e) };
      return guncelle();
    }
    const sira = KU.hedefAcik ? SEVIYELER.map((s) => s.id) : [KU.seviye, ...SEVIYELER.map((s) => s.id).filter((x) => x !== KU.seviye)];
    for (const id of sira) {
      if (KU.is !== a) return;
      if (KU.sonuc[id]) continue;
      KU.ilerleme = { id, i: 0, n: 0 };
      guncelle();
      try {
        let son = 0;
        const r = await kucult(kaynak, SEV[id], (i, n) => { KU.ilerleme = { id, i, n }; if (performance.now() - son > 120) { son = performance.now(); ilerlemeCiz(); } });
        if (KU.is !== a) return;
        KU.sonuc[id] = r;
      } catch (e) {
        console.error('Küçült', id, e);
        if (KU.is !== a) return;
        KU.sonuc[id] = { hata: /encrypt/i.test(e.message) ? 'Şifreli PDF küçültülemez' : e.message || String(e) };
      }
      KU.ilerleme = null;
      guncelle();
      await bekle0();
    }
  })();
}
// Hesap bitti / ilerledi: ekranı tazele (kullanıcı başka araçtaysa dokunma)
function guncelle() {
  const b = Belgeler.etkin;
  if (D.arac !== 'kucult' || KU.mod !== 'tek' || !b || anahtar(b) !== KU.anahtar) return;
  panelCiz(b); durumCiz(b); aracCubugu(b);
  onizlemeCiz();
}
function ilerlemeCiz() {
  const P = KU.ilerleme;
  if (!P) return;
  const el = $(`#insp .kusev[data-kusev="${P.id}"] .kubar i`);
  if (el && P.n) el.style.width = Math.round((P.i / P.n) * 100) + '%';
  const y = $('#kuOn .kubekle small');
  if (y && P.n) y.textContent = `${SEV[P.id].ad}: ${P.i} / ${P.n} resim`;
}

// =====================================================================
// Çizim
// =====================================================================
function bosEkran(tb, c, ikon, baslik, metin, dugme = true) {
  tb.innerHTML = '<h1>Küçült</h1><span class="tspace"></span>';
  c.classList.remove('vsplit');
  c.innerHTML = `<div class="bos"><div class="ic">${ic(ikon)}</div><b>${baslik}</b><span>${metin}</span>
    ${dugme ? `<div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-act="dosyaAc">${ic('file')}Dosya aç</button></div>` : ''}</div>`;
  $('#insp').innerHTML = '';
  Uygulama.durum('');
}

function kucultCiz() {
  const b = Belgeler.etkin;
  Uygulama.duzen('noleft');
  const tb = $('#toolbar'), c = $('#center');
  if (KU.mod === 'toplu') return topluCiz();
  if (!b) { sifirla(null); return bosEkran(tb, c, 'shrink', 'Önce bir PDF açın', 'Küçültmek istediğiniz PDF dosyasını açın ya da bu pencereye sürükleyin. Asıl dosya değişmez; küçültülmüş hâli yeni dosya olarak kaydedilir.'); }
  if (!b.pdf || !b.duzen || duzenEski(b)) {
    tb.innerHTML = `<h1>Küçült</h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tspace"></span>`;
    c.classList.add('vsplit');
    c.innerHTML = `<div class="vscroll"><div class="bos">${b.hata ? `<div class="ic hata">${ic('alert')}</div><b>${esc(b.hata)}</b>` : '<div class="spin"></div><b>Açılıyor…</b>'}<span>${esc(b.ad)}</span></div></div>${Goruntule.seritHTML()}`;
    Goruntule.Seritler.bagla();
    $('#insp').innerHTML = '';
    if (!b.hata) duzenHazir(b).then(() => { if (b === Belgeler.etkin && D.arac === 'kucult') kucultCiz(); }).catch(() => { if (b === Belgeler.etkin) Uygulama.ciz(); });
    return;
  }
  sifirla(b);
  KU.sayfa = Math.min(KU.sayfa, b.sayfaSayisi - 1);
  if (!b.sifreli) hesapBaslat(b);
  aracCubugu(b);
  c.classList.add('vsplit');
  c.innerHTML = `<div class="kuon" id="kuOn"><div class="kukaydir" id="kuKaydir"><div class="kusahne" id="kuSahne"><canvas class="kuasil"></canvas><canvas class="kuyeni"></canvas>
      <div class="kuperde"><i></i><span class="kuet sol">Asıl</span><span class="kuet sag">Küçültülmüş</span></div>
      <div class="kubekle" hidden><span class="spin"></span><b>Küçültülüyor…</b><small></small></div></div></div>
      <div class="kuipucu">${ic('info')}<span>Perdeyi sürükleyin ya da ← → · yakınlaştır <kbd>Ctrl +</kbd> <kbd>Ctrl −</kbd> · sayfa <kbd>PageUp</kbd> <kbd>PageDown</kbd></span></div></div>${Goruntule.seritHTML()}`;
  Goruntule.Seritler.bagla();
  sahneOlaylari();
  panelCiz(b);
  durumCiz(b);
  Goruntule.altHizala();
  onizlemeCiz();
}

function aracCubugu(b) {
  const s = secim(), r = KU.sonuc[s.id];
  const sol = ic('chev').replace('<svg', '<svg style="transform:rotate(90deg)"'), sag = ic('chev').replace('<svg', '<svg style="transform:rotate(-90deg)"');
  $('#toolbar').innerHTML = `<h1>Küçült <small>${boyutYaz(b.boyut)}${r?.bytes ? ` → ${boyutYaz(r.bytes.length)}` : ''}</small></h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tsep"></span>
    <button class="tb icon" data-ku="onceki" title="Önceki sayfa (PageUp)">${sol}</button><span class="sayac num">${KU.sayfa + 1} / ${b.sayfaSayisi}</span><button class="tb icon" data-ku="sonraki" title="Sonraki sayfa (PageDown)">${sag}</button>
    <span class="tspace"></span>
    <div class="zoom kuzoom"><button data-ku="uzaklas" title="Uzaklaştır (Ctrl −)">${ic('minus')}</button><span class="num">%${kuYuzde()}</span><button data-ku="yakinlas" title="Yakınlaştır (Ctrl +): küçük yazıya perdeyle yakından bakın">${ic('plus')}</button></div>
    <button class="tb icon ${KU.sigdir ? 'on' : ''}" data-ku="sigdir" title="Sayfayı sığdır (Ctrl 0)">${ic('fit')}</button>
    ${Belgeler.liste.length > 1 ? `<button class="tb" data-ku="toplu" title="Açık bütün dosyaları aynı seviyede küçültüp tek ZIP olarak kaydeder">${ic('layers')}Hepsini küçült</button>` : ''}`;
}

function uyariHTML(b) {
  const u = [];
  if (b.sifreli) u.push(`<div class="note warn">${ic('lock')}<span><b>Şifreli PDF küçültülemez.</b> Şifresiz bir kopyasıyla çalışın.</span></div>`);
  if (b._imzali == null && (b.kaynak || b.bytes)) b._imzali = !!baytAra(b.kaynak || b.bytes, '/ByteRange');
  if (b._imzali) u.push(`<div class="note warn">${ic('shield')}<span><b>e-İmzalı dosya:</b> küçültülen dosyada imza geçerli olmaz. Asıl dosya değişmez.</span></div>`);
  if (b.isaretler.length) u.push(`<div class="note info">${ic('highlighter')}<span><b>${b.isaretler.length} işaret var:</b> küçültülen dosyaya “${Isaret.I.kayitModu === 'gom' ? 'Sayfaya göm' : 'Düzenlenebilir'}” biçimiyle eklenir (Görüntüle › Kaydet'ten değiştirilir).</span></div>`);
  return u.join('');
}
function seviyeHTML(b, s, sec) {
  const r = KU.sonuc[s.id], calisiyor = KU.ilerleme?.id === s.id;
  let boy = '', alt = s.aciklama, durum = '';
  if (r?.hata) { boy = '—'; alt = 'Hesaplanamadı'; }
  else if (r) {
    boy = boyutYaz(r.bytes.length);
    const y = yuzde(b.boyut, r.bytes.length);
    alt = `${s.aciklama}${y > 0 ? ` · <b>%${y}</b> küçük` : ''}`;
    if (KU.hedefAcik) durum = r.bytes.length <= hedefBayt() ? `<em class="sigar">${ic('check')}sığar</em>` : '<em class="sigmaz">sığmaz</em>';
  } else boy = calisiyor ? '<span class="spin"></span>' : '<span class="kubekliyor">sırada</span>';
  return `<button class="kusev ${sec.id === s.id ? 'on' : ''}" data-kusev="${s.id}" title="${s.ad}: ${s.dpi} dpi (${SEVIYELER.indexOf(s) + 1})">
    <span class="kust"><b>${s.ad}</b>${durum}<span class="kuboy num">${boy}</span></span><small>${alt}</small>
    ${calisiyor ? '<span class="kubar"><i></i></span>' : ''}</button>`;
}
function ozetHTML(b, sec) {
  const r = KU.sonuc[sec.id];
  if (!r) return '<div class="hint">Hesaplanıyor…</div>';
  if (r.hata) return `<div class="note warn">${ic('alert')}<span><b>Küçültülemedi:</b> ${esc(r.hata)}</span></div>`;
  const R = r.rapor, s = [];
  if (r.resimYok) return `<div class="note info">${ic('info')}<span><b>Bu dosyada küçültülecek resim yok.</b> Boyutunu yazılar ve yazı tipleri oluşturuyor; Küçült yalnızca resimleri küçültür.</span></div>`;
  if (!R.degisen && R.kazancYok) {
    s.push(`<div class="note info">${ic('info')}<span><b>Bu dosya bu seviyede küçülmüyor.</b> ${R.kazancYok} resim küçüldü ama kazanç dosyanın toplam boyutunu düşürmeye yetmedi; asıl hâli zaten en küçüğü. Boyutunu çoğunlukla yazılar ve yazı tipleri oluşturuyor.</span></div>`);
  } else if (!R.degisen) {
    s.push(`<div class="note info">${ic('info')}<span><b>Bu dosya zaten küçük.</b> Resimleri bu seviyede daha fazla küçülmüyor${sec.id !== 'guclu' ? '; Güçlü seviyeyi deneyin' : ''}.</span></div>`);
  } else s.push(`<div class="kuoz">${ic('check')}<span><b>${R.degisen}</b> resim küçültüldü${R.ayni ? ` · ${R.ayni} resim zaten küçüktü, olduğu gibi kaldı` : ''}</span></div>`);
  s.push(`<div class="kuoz">${ic('check')}<span>Yazılar seçilebilir ve aranabilir kalır; yer imleri, notlar ve bağlantılar yerinde.</span></div>`);
  const atl = Object.entries(R.atlanan);
  if (atl.length) s.push(`<div class="kuoz bilgi">${ic('info')}<span><b>${atl.reduce((t, [, n]) => t + n, 0)}</b> resim olduğu gibi bırakıldı (${atl.map(([k, n]) => `${k}: ${n}`).join(', ')}).</span></div>`);
  return s.join('');
}
// Hedefe sığmayınca: Böl işe yarar mı? Her sayfa tek başına ayrı dosya olsa kaç bayt (Böl'ün tahmini).
// Sayfaların ortak kullandığı yazı tipleri her parçaya ayrı girer; tek sayfa bile sığmıyorsa Böl önerilmez.
function bolTahmini() {
  const r = KU.sonuc.guclu;
  if (!r?.bytes) return null;
  const k = `${KU.anahtar}|${r.bytes.length}`;
  if (KU.bolTahmin?.k !== k) {
    const T = KU.bolTahmin = { k, sayfalar: null };
    Bol.tekSayfalar(r.bytes).then((s) => { T.sayfalar = s; }, (e) => { console.warn('Böl tahmini', e); T.sayfalar = []; })
      .finally(() => { if (KU.bolTahmin === T) guncelle(); });
  }
  return KU.bolTahmin.sayfalar;
}
function sigmazHTML() {
  const bas = `<b>${mbYaz(KU.hedefMB)} sınırına inmiyor:</b> en küçük hâli (Güçlü) ${boyutYaz(KU.sonuc.guclu.bytes.length)}.`;
  const dugme = `<br><button class="btn sm" data-ku="bolAc">${ic('split')}Böl: ${mbYaz(KU.hedefMB)} sınırıyla</button>`;
  const notu = (ic1) => `<div class="note info kusig">${ic('info')}<span>${ic1}</span></div>`;
  const ts = bolTahmini(), sinir = hedefBayt();
  if (!ts) return notu(`${bas} Bölmenin işe yarayıp yaramayacağına bakılıyor…`);
  if (!ts.length) return notu(`${bas} Parçalara bölerek gönderebilirsiniz.${dugme}`);
  const asan = ts.map((s, i) => (s.boy > sinir ? i : -1)).filter((i) => i >= 0);
  const enAz = Math.min(...ts.map((s) => s.boy));
  const yaziTipi = ts.every((s) => s.resim < 0.25) ? ' Boyutu resimler değil, sayfaların ortak kullandığı yazı tipleri oluşturuyor.' : '';
  if (asan.length === ts.length) return notu(`${bas} <b>Bölmek de işe yaramaz:</b> en hafif sayfa bile tek başına ${boyutYaz(enAz)}.${yaziTipi} Sınırı yükseltmeniz gerekir.`);
  // Sayfaların çoğu tek başına sınırı aşıyorsa Böl'ü önermek yanıltır: parçaların çoğu yine sınırın üstünde kalır
  if (asan.length > ts.length / 2) return notu(`${bas} <b>Bölmek de pek işe yaramaz:</b> sayfaların çoğu (${asan.length}/${ts.length}) tek başına bile sınırı aşar.${yaziTipi} Sınırı yükseltmeniz gerekir.`);
  const uyar = asan.length ? `<br><small>${Bol.sayfaOzeti(asan, ts.length)} tek başına bile sınırı aşar.</small>` : '';
  return notu(`${bas} Parçalara bölerek gönderebilirsiniz.${uyar}${dugme}`);
}
function hedefHTML(sec) {
  const hazir = [5, 10, 20];
  const sig = sec.sigmadi ? sigmazHTML() : '';
  return `<label class="check"><input type="checkbox" id="kuHedef" ${KU.hedefAcik ? 'checked' : ''}><span><b>Hedef boyut</b><small>Sınıra sığan en kaliteli seviye seçilir</small></span></label>
    ${KU.hedefAcik ? `<div class="row kuhedef" style="gap:8px"><span class="muted" style="white-space:nowrap">En fazla</span><div class="seg" style="flex:1">${hazir.map((v) => `<button class="${+KU.hedefMB === v ? 'on' : ''}" data-kuhedef="${v}">${v} MB</button>`).join('')}</div>
      <input class="inp num" id="kuHedefMB" type="number" min="0.1" step="0.5" value="${KU.hedefMB}" style="width:70px" title="Elle (MB)"></div>${sig}` : ''}`;
}
function panelCiz(b) {
  const P = $('#insp'), sec = secim();
  const odak = document.activeElement;
  if (odak && P.contains(odak) && odak.matches('input[type=number],input.mono')) return altCiz(b); // yazarken panel baştan çizilmez
  const kaydirma = P.querySelector('.scroll')?.scrollTop || 0;
  P.innerHTML = `<div class="itabs"><button class="on">${ic('shrink')}Küçült</button></div><div class="scroll">
    <div class="sect bluyari">${uyariHTML(b)}</div>
    <div class="sect"><h3>Ne kadar küçülsün?</h3><div class="kuseviyeler">${SEVIYELER.map((s) => seviyeHTML(b, s, sec)).join('')}</div>
      <div class="kuhedefk">${hedefHTML(sec)}</div></div>
    <div class="sect"><h3>Sonuç</h3><div id="kuOzet">${ozetHTML(b, sec)}</div></div>
    <div class="sect"><h3>Dosya adı</h3><input class="inp mono" id="kuSablon" value="${esc(sablon())}" spellcheck="false">
      <div class="hint">${'{AD}'} asıl dosyanın adıdır. Kaydedilecek ad: <span class="mono" id="kuAd">${esc(adVer(b))}</span></div></div>
  </div><div class="foot" id="kuAlt"></div>`;
  P.querySelector('.scroll').scrollTop = kaydirma;
  altCiz(b);
}
function altCiz(b) {
  const F = $('#kuAlt');
  if (!F) return;
  const sec = secim(), r = KU.sonuc[sec.id];
  const kapali = !r || r.hata || !r.rapor?.degisen || b.sifreli;
  F.innerHTML = `<div class="meta"><span>${SEV[sec.id].ad}${KU.hedefAcik ? ' (hedef boyut)' : ''}</span><b class="num">${boyutYaz(b.boyut)} → ${r?.bytes ? boyutYaz(r.bytes.length) : '…'}</b></div>
    <button class="btn primary block" data-ku="kaydet" ${kapali ? 'disabled' : ''} title="Ctrl+S">${ic('shrink')}${!r ? 'Hesaplanıyor…' : 'Küçült ve kaydet'}</button>`;
  Goruntule.altHizala();
}
function durumCiz(b) {
  const sec = secim(), r = KU.sonuc[sec.id];
  Uygulama.durum(`<span><b>${esc(b.ad)}</b></span><span><b class="num">${b.sayfaSayisi}</b> sayfa</span><span class="num">${boyutYaz(b.boyut)}${r?.bytes ? ` → <b>${boyutYaz(r.bytes.length)}</b>` : ''}</span><span>${SEV[sec.id].ad}</span>`);
}

// ---- Önizleme: asıl | küçültülmüş, perde ve yakınlaştırma ----
// Ölçek: sığdır (sayfa alana sığar) ya da Görüntüle'deki gibi gerçek boyutun yüzdesi. Yakınlaşınca alan kayar, perde aynı çalışır.
function sigdirOlcek(b) {
  const alan = $('#kuOn'), d = b.boyutlar[KU.sayfa];
  if (!alan || !d) return 1;
  return Math.max(0.1, Math.min((alan.clientWidth - 56) / d.w, (alan.clientHeight - 64) / d.h));
}
function kuOlcek(b) { return KU.sigdir ? sigdirOlcek(b) : (KU.yuzde / 100) * PX; }
const kuYuzde = () => { const b = Belgeler.etkin; return b?.boyutlar ? Math.round((kuOlcek(b) / PX) * 100) : 100; };
function yakinlastir(yon) {
  const b = Belgeler.etkin;
  if (!b?.pdf || KU.mod !== 'tek') return;
  const simdi = kuYuzde();
  KU.yuzde = yon > 0 ? (KU_ADIMLAR.find((a) => a > simdi) || 300) : ([...KU_ADIMLAR].reverse().find((a) => a < simdi) || 25);
  KU.sigdir = false;
  aracCubugu(b); onizlemeCiz();
}
function sigdir() { const b = Belgeler.etkin; KU.sigdir = true; if (b?.pdf) { aracCubugu(b); onizlemeCiz(); } }
// Önizleme çizimleri sırayla çalışır: yeni bir çizim, öncekinin hâlâ kullandığı PDF'i kapatmasın
let kuyruk = Promise.resolve();
const sirayla = (fn) => (kuyruk = kuyruk.then(fn, fn));
function onizlemeBirak() {
  const O = KU.on;
  KU.on = { belgeId: O.belgeId };
  sirayla(() => { if (O.asil?.kendi) Motor.birak(O.asil.pdf); if (O.yeni) Motor.birak(O.yeni.pdf); });
}
async function asilPdf(b) {
  const O = KU.on, a = anahtar(b);
  // Etkin olmayan sekmenin PDF'i bellekten bırakılıp yeniden açılabilir (belgeBosalt): eski nesne kullanılmasın
  if (O.asil?.anahtar === a && (O.asil.kendi || O.asil.pdf === b.pdf)) return O.asil.pdf;
  if (O.asil?.kendi) Motor.birak(O.asil.pdf);
  // İşaret varsa asıl da işaretleriyle çizilsin (iki yarı aynı içerikte)
  if (b.isaretler.length) { const pdf = await Motor.ac(await kaynakBaytlari(b), () => null); O.asil = { anahtar: a, pdf, kendi: true }; }
  else O.asil = { anahtar: a, pdf: b.pdf, kendi: false };
  return O.asil.pdf;
}
async function yeniPdf(id) {
  const O = KU.on, r = KU.sonuc[id];
  if (!r?.bytes) return null;
  if (O.yeni?.id === id && O.yeni.bytes === r.bytes) return O.yeni.pdf;
  if (O.yeni) Motor.birak(O.yeni.pdf);
  O.yeni = { id, bytes: r.bytes, pdf: await Motor.ac(r.bytes.slice(), () => null) };
  return O.yeni.pdf;
}
let cizimNo = 0;
function onizlemeCiz() {
  const no = ++cizimNo;
  return sirayla(() => (no === cizimNo ? onizlemeCizIc(no) : null));
}
async function onizlemeCizIc(no) {
  const b = Belgeler.etkin, sahne = $('#kuSahne'), alan = $('#kuOn');
  if (!b?.pdf || !sahne || !alan) return;
  const sec = secim(), i = KU.sayfa;
  const d = b.boyutlar[i];
  const olcek = kuOlcek(b);
  const cw = Math.floor(d.w * olcek), ch = Math.floor(d.h * olcek);
  const yer = sahne.style.width !== cw + 'px' || sahne.style.height !== ch + 'px';
  if (yer) { // ölçek değişti: görünen yerin ortası aynı kalsın
    const k = $('#kuKaydir'), ox = (k.scrollLeft + k.clientWidth / 2) / Math.max(1, k.scrollWidth), oy = (k.scrollTop + k.clientHeight / 2) / Math.max(1, k.scrollHeight);
    sahne.style.width = cw + 'px'; sahne.style.height = ch + 'px';
    k.classList.toggle('yakin', cw > k.clientWidth || ch > k.clientHeight);
    k.scrollLeft = ox * k.scrollWidth - k.clientWidth / 2; k.scrollTop = oy * k.scrollHeight - k.clientHeight / 2;
    const z = $('#toolbar .kuzoom .num'); if (z) z.textContent = '%' + Math.round((olcek / PX) * 100);
  }
  perdeYerlestir();
  const dpr = devicePixelRatio || 1;
  const anahtarC = `${KU.anahtar}|${i}|${cw}x${ch}|${dpr}`;
  const ciz = async (pdf, cv, kat = Math.min(dpr * olcek, Math.sqrt(KU_PIKSEL / (d.w * d.h)))) => {
    const pg = await pdf.getPage(i + 1), vp = pg.getViewport({ scale: kat });
    const tmp = document.createElement('canvas');
    tmp.width = Math.round(vp.width); tmp.height = Math.round(vp.height);
    const g = tmp.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, tmp.width, tmp.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise;
    if (no !== cizimNo && cv) return null;
    if (cv) { cv.width = tmp.width; cv.height = tmp.height; cv.getContext('2d').drawImage(tmp, 0, 0); }
    return tmp;
  };
  const cvA = sahne.querySelector('.kuasil'), cvY = sahne.querySelector('.kuyeni'), bek = sahne.querySelector('.kubekle');
  try {
    if (yer || KU.on.cizilenA !== anahtarC) {
      await ciz(await asilPdf(b), cvA);
      if (no !== cizimNo) return;
      KU.on.cizilenA = anahtarC;
    }
    const r = KU.sonuc[sec.id];
    if (!r?.bytes) {
      bek.hidden = false; cvY.style.visibility = 'hidden';
      bek.querySelector('b').textContent = r?.hata ? 'Küçültülemedi' : 'Küçültülüyor…';
      ilerlemeCiz();
      return;
    }
    const anahtarY = anahtarC + '|' + sec.id + '|' + r.bytes.length;
    if (KU.on.cizilenY !== anahtarY) {
      const pdf = await yeniPdf(sec.id);
      if (no !== cizimNo) return;
      await ciz(pdf, cvY);
      if (no !== cizimNo) return;
      KU.on.cizilenY = anahtarY;
    }
    bek.hidden = true; cvY.style.visibility = '';
    KU.on.olcek = olcek;
  } catch (e) { console.warn('Küçült önizleme', e); }
}
function perdeYerlestir() {
  const s = $('#kuSahne');
  if (!s) return;
  const x = Math.round(KU.perde * 1000) / 10;
  s.querySelector('.kuyeni').style.clipPath = `inset(0 0 0 ${x}%)`;
  s.querySelector('.kuperde').style.left = x + '%';
  perdeDikey();
}
// Yakındayken perdenin etiketleri ve tutamacı görünen bölgede kalsın (sayfanın üstü ve ortası kaydırılınca görünmez)
function perdeDikey() {
  const s = $('#kuSahne'), k = $('#kuKaydir');
  if (!s || !k) return;
  const ust = Math.max(0, k.scrollTop - s.offsetTop), gor = Math.min(s.offsetHeight, k.scrollTop + k.clientHeight - s.offsetTop) - ust;
  s.style.setProperty('--ety', ust + 10 + 'px');
  s.style.setProperty('--tuty', ust + gor / 2 + 'px');
}
function sahneOlaylari() {
  const s = $('#kuSahne');
  if (!s) return;
  let surukle = false;
  const konum = (e) => { const r = s.getBoundingClientRect(); return [Math.max(0, Math.min(r.width, e.clientX - r.left)), Math.max(0, Math.min(r.height, e.clientY - r.top)), r.width]; };
  s.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    surukle = true; s.setPointerCapture(e.pointerId);
    const [x, , w] = konum(e); KU.perde = x / w; perdeYerlestir();
  });
  s.addEventListener('pointermove', (e) => {
    const [x, , w] = konum(e);
    if (surukle) { KU.perde = x / w; perdeYerlestir(); }
  });
  s.addEventListener('pointerup', () => { surukle = false; });
  $('#kuKaydir').addEventListener('scroll', perdeDikey, { passive: true });
  // Ctrl + tekerlek: yakınlaştır (Görüntüle'deki gibi)
  $('#kuKaydir').addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    clearTimeout(sahneOlaylari._t);
    sahneOlaylari._t = setTimeout(() => yakinlastir(e.deltaY < 0 ? 1 : -1), 60);
  }, { passive: false });
}

// =====================================================================
// İşlemler
// =====================================================================
function seviyeSec(id) {
  if (!SEV[id]) return;
  KU.seviye = id; depo.yaz('kucultSeviye', id);
  if (KU.hedefAcik) { KU.hedefAcik = false; depo.yaz('kucultHedefAcik', false); }
  guncelleHepsi();
}
function guncelleHepsi() {
  const b = Belgeler.etkin;
  if (KU.mod === 'toplu') return topluCiz();
  if (!b?.pdf) return;
  if (!b.sifreli) hesapBaslat(b);
  guncelle();
}
function sayfaGit(yon) {
  const b = Belgeler.etkin;
  if (!b?.pdf) return;
  const i = Math.max(0, Math.min(b.sayfaSayisi - 1, KU.sayfa + yon));
  if (i === KU.sayfa) return;
  KU.sayfa = i;
  aracCubugu(b); onizlemeCiz();
}

async function sonucuAc(veri, adi, hedefArac = 'goruntule') {
  const f = new File([veri], adi, { type: 'application/pdf', lastModified: Date.now() });
  D.hedefArac = hedefArac;
  await dosyalariEkle([f]);
}
async function kaydet() {
  const b = Belgeler.etkin;
  if (KU.mod === 'toplu') return topluKaydet();
  if (!b?.pdf) return;
  if (b.sifreli) return bildirim('Şifreli PDF küçültülemez. Şifresiz bir kopyasıyla çalışın.', { tur: 'hata' });
  const sec = secim(), r = KU.sonuc[sec.id];
  if (!r) return bildirim('Hesaplanıyor, birazdan tekrar deneyin.', { tur: 'bilgi' });
  if (r.hata) return bildirim('Küçültülemedi: ' + r.hata, { tur: 'hata' });
  if (!r.rapor.degisen) return bildirim(r.resimYok ? 'Bu dosyada küçültülecek resim yok.' : 'Bu dosya zaten küçük.', { tur: 'bilgi' });
  const sonuc = await dosyaKaydet(r.bytes, adVer(b), 'pdf');
  if (sonuc == null) return;
  bildirim(`Kaydedildi: ${sonuc} · ${boyutYaz(b.boyut)} → ${boyutYaz(r.bytes.length)}`);
  return sonucuAc(r.bytes, sonuc);
}
// Hedef boyuta sığmadı: küçültülmüş hâli yeni sekmede açılır, Böl "Boyut sınırı" ile hazır gelir
async function bolAc() {
  const b = Belgeler.etkin, r = KU.sonuc.guclu;
  if (!b || !r?.bytes) return;
  const veri = r.rapor.degisen ? r.bytes : await kaynakBaytlari(b);
  Bol.BL.sinir = KU.hedefMB; depo.yaz('bolSinir', KU.hedefMB);
  await sonucuAc(veri, r.rapor.degisen ? adVer(b) : b.ad, 'bol');
  Bol.ac({ yontem: 'boyut' });
  bildirim(`Küçültülmüş hâli (henüz kaydedilmedi) açıldı · Böl: ${mbYaz(KU.hedefMB)} sınırı`, { tur: 'bilgi' });
}

// Başka yerden Küçült'ü açar (Başlangıç, komut paleti, Böl'deki uyarı, Görüntüle durum çubuğu)
function ac(ayar = {}) {
  if (ayar.hedefMB) { KU.hedefAcik = true; KU.hedefMB = ayar.hedefMB; depo.yaz('kucultHedefAcik', true); depo.yaz('kucultHedef', ayar.hedefMB); }
  else if (ayar.hedef) { KU.hedefAcik = true; depo.yaz('kucultHedefAcik', true); }
  if (ayar.seviye && SEV[ayar.seviye]) { KU.seviye = ayar.seviye; KU.hedefAcik = false; depo.yaz('kucultSeviye', ayar.seviye); depo.yaz('kucultHedefAcik', false); }
  KU.mod = ayar.toplu ? 'toplu' : 'tek';
  if (!Belgeler.etkin) { D.hedefArac = 'kucult'; return dosyaSec(); }
  D.arac = 'kucult';
  Uygulama.ciz();
}

// =====================================================================
// Toplu küçültme: açık bütün dosyalar, tek ZIP
// =====================================================================
function topluAnahtar() { return `${Belgeler.liste.map((b) => anahtar(b)).join(',')}|${KU.hedefAcik ? 'h' + KU.hedefMB : KU.seviye}`; }
async function belgeBaytlari(b) {
  if (b.isaretler.length || (b.duzen && !duzenDuz(b))) {
    await duzenHazir(b);
    return b.isaretler.length ? Isaret.kayitBaytlari(b, Isaret.I.kayitModu) : b.bytes;
  }
  return b.bytes || new Uint8Array(await b.dosya.arrayBuffer());
}
function topluBaslat() {
  const a = topluAnahtar();
  if (KU.toplu?.anahtar === a) return;
  const T = { anahtar: a, satirlar: Belgeler.liste.map((b) => ({ b, durum: 'sirada' })), bitti: false };
  KU.toplu = T;
  (async () => {
    for (const s of T.satirlar) {
      if (KU.toplu !== T) return;
      s.durum = 'calisiyor'; topluTazele();
      try {
        if (s.b.sifreli) throw new Error('encrypted');
        const kaynak = await belgeBaytlari(s.b);
        s.once = s.b.boyut;
        s.imzali = !!baytAra(kaynak, '/ByteRange');
        const sira = KU.hedefAcik ? SEVIYELER : [SEV[KU.seviye]];
        let r;
        for (const sev of sira) {
          r = await kucult(kaynak, sev, (i, n) => { s.ilerleme = `${i} / ${n} resim`; topluTazele(true); });
          s.seviye = sev.id;
          if (!KU.hedefAcik || r.bytes.length <= hedefBayt()) break;
        }
        s.sonuc = r;
        s.durum = r.resimYok ? 'resimyok' : r.rapor.degisen ? 'ok' : 'kucuk';
        s.sigmadi = KU.hedefAcik && r.bytes.length > hedefBayt();
      } catch (e) {
        console.warn('Toplu küçült', s.b.ad, e);
        s.durum = /encrypt/i.test(e.message) ? 'sifreli' : 'hata';
        s.hata = e.message;
      }
      s.ilerleme = null;
      topluTazele();
      await bekle0();
    }
    T.bitti = true;
    topluTazele();
  })();
}
const DURUM = { sirada: 'Sırada', calisiyor: 'Küçültülüyor…', ok: 'Küçültüldü', kucuk: 'Zaten küçük · asıl hâliyle', resimyok: 'Resim yok · asıl hâliyle', sifreli: 'Şifreli · atlandı', hata: 'Açılamadı · atlandı' };
function topluSatirHTML(s, i) {
  const r = s.sonuc, sonra = r ? (s.durum === 'ok' ? r.bytes.length : s.once) : null;
  const sinif = { ok: 'ok', kucuk: 'gri', resimyok: 'gri', sifreli: 'uyari', hata: 'uyari' }[s.durum] || '';
  return `<tr class="${sinif}" data-kutop="${i}"><td class="ad"><div class="fi">${ic('file')}<b>${esc(s.b.ad)}</b></div></td><td class="num">${boyutYaz(s.b.boyut)}</td>
    <td class="num">${sonra != null ? `<b>${boyutYaz(sonra)}</b>` : ''}</td><td class="num">${s.durum === 'ok' ? `%${yuzde(s.once, sonra)}` : ''}</td>
    <td class="drm"><span>${s.durum === 'calisiyor' ? `<span class="spin"></span>${s.ilerleme || DURUM.calisiyor}` : DURUM[s.durum]}${s.durum === 'ok' && KU.hedefAcik ? ` · ${SEV[s.seviye].ad}` : ''}${s.sigmadi ? ' · <em class="sigmaz">hedefe sığmadı</em>' : ''}${s.imzali ? ' · <em class="sigmaz">e-imza geçersiz olur</em>' : ''}</span></td></tr>`;
}
function topluToplam() {
  const T = KU.toplu, giren = T.satirlar.filter((s) => s.sonuc && !['sifreli', 'hata'].includes(s.durum));
  const once = giren.reduce((t, s) => t + s.once, 0), sonra = giren.reduce((t, s) => t + (s.durum === 'ok' ? s.sonuc.bytes.length : s.once), 0);
  return { giren, once, sonra, degisen: giren.filter((s) => s.durum === 'ok').length };
}
let topluZaman = 0;
function topluTazele(hafif) {
  if (D.arac !== 'kucult' || KU.mod !== 'toplu') return;
  if (hafif && performance.now() - topluZaman < 150) return;
  topluZaman = performance.now();
  const g = $('#kuTablo tbody');
  if (g) g.innerHTML = KU.toplu.satirlar.map(topluSatirHTML).join('');
  topluAltCiz();
}
function topluCiz() {
  Uygulama.duzen('noleft');
  const c = $('#center');
  topluBaslat();
  const n = Belgeler.liste.length;
  $('#toolbar').innerHTML = `<h1>Küçült <small>${n} dosya</small></h1><span class="tsep"></span><span class="muted">${Belgeler.klasor ? esc(Belgeler.klasor) : 'Açık dosyalar'}</span><span class="tspace"></span>
    <button class="tb" data-ku="tek" title="Tek dosyanın önizlemesine dön">${ic('eye')}Tek dosya</button>`;
  c.classList.remove('vsplit');
  c.innerHTML = `<div class="kutoplu"><div class="card"><h4>Açık dosyaların hepsi · ${n}</h4>
    <table class="kutablo" id="kuTablo"><thead><tr><th>Dosya</th><th>Önce</th><th>Sonra</th><th>Kazanç</th><th>Durum</th></tr></thead><tbody>${KU.toplu.satirlar.map(topluSatirHTML).join('')}</tbody></table>
    <p class="hint">Küçülmeyen dosyalar ZIP'e asıl hâliyle girer; şifreli dosyalar atlanır. Asıl dosyalar değişmez.</p></div></div>`;
  const P = $('#insp'), sec = { id: KU.hedefAcik ? null : KU.seviye };
  P.innerHTML = `<div class="itabs"><button class="on">${ic('shrink')}Küçült</button></div><div class="scroll">
    <div class="sect"><h3>Ne kadar küçülsün?</h3><div class="seg kutopseg">${SEVIYELER.map((s) => `<button class="${sec.id === s.id ? 'on' : ''}" data-kusev="${s.id}" title="${s.aciklama}">${s.ad}</button>`).join('')}</div>
      <div class="kuhedefk">${hedefHTML({})}</div>
      <div class="hint">${KU.hedefAcik ? 'Her dosya için sınıra sığan en kaliteli seviye seçilir.' : SEV[KU.seviye].aciklama + '.'}</div></div>
    <div class="sect"><h3>Dosya adları</h3><input class="inp mono" id="kuSablon" value="${esc(sablon())}" spellcheck="false"><div class="hint">Küçülen her dosya bu adla ZIP'e girer; küçülmeyenler kendi adıyla.</div></div>
  </div><div class="foot" id="kuAlt"></div>`;
  topluAltCiz();
  Uygulama.durum(`<span><b>${n}</b> dosya</span><span>${KU.hedefAcik ? `Hedef ${mbYaz(KU.hedefMB)}` : SEV[KU.seviye].ad}</span>`);
}
function topluAltCiz() {
  const F = $('#kuAlt');
  if (!F || !KU.toplu) return;
  const T = KU.toplu, t = topluToplam();
  F.innerHTML = `<div class="meta"><span>${T.bitti ? `Toplam · ${t.giren.length} dosya` : `Küçültülüyor… ${T.satirlar.filter((s) => s.sonuc || ['sifreli', 'hata'].includes(s.durum)).length} / ${T.satirlar.length}`}</span><b class="num">${t.once ? `${boyutYaz(t.once)} → ${boyutYaz(t.sonra)}` : '…'}</b></div>
    <button class="btn primary block" data-ku="kaydet" ${!T.bitti || !t.giren.length ? 'disabled' : ''} title="Ctrl+S">${ic('zip')}${T.bitti ? `ZIP olarak kaydet (${t.giren.length} dosya)` : 'Küçültülüyor…'}</button>`;
  Goruntule.altHizala();
}
async function topluKaydet() {
  const T = KU.toplu;
  if (!T?.bitti) return bildirim('Küçültülüyor, birazdan tekrar deneyin.', { tur: 'bilgi' });
  const t = topluToplam();
  if (!t.giren.length) return bildirim('Kaydedilecek dosya yok.', { tur: 'bilgi' });
  const adlar = new Set(), dosyalar = [];
  for (const s of t.giren) {
    let a = s.durum === 'ok' ? adVer(s.b) : (Bol.asciiAd(s.b.ad.replace(/\.pdf$/i, '')) || 'Belge') + '.pdf';
    for (let k = 2; adlar.has(a.toLowerCase()); k++) a = a.replace(/(_\d+)?\.pdf$/i, `_${k}.pdf`);
    adlar.add(a.toLowerCase());
    dosyalar.push({ ad: a, veri: s.durum === 'ok' ? s.sonuc.bytes : await belgeBaytlari(s.b) });
  }
  const zip = zipYaz(dosyalar);
  const sonuc = await dosyaKaydet(zip, `${Bol.asciiAd(Belgeler.klasor || 'Belgeler') || 'Belgeler'}_kucuk.zip`, 'zip');
  if (sonuc == null) return;
  bildirim(`Kaydedildi: ${sonuc} · ${dosyalar.length} dosya, ${boyutYaz(t.once)} → ${boyutYaz(zip.size)}`);
}

// =====================================================================
// Olaylar
// =====================================================================
const EYLEM = {
  kaydet, bolAc, onceki: () => sayfaGit(-1), sonraki: () => sayfaGit(1), yakinlas: () => yakinlastir(1), uzaklas: () => yakinlastir(-1), sigdir,
  toplu: () => { KU.mod = 'toplu'; kucultCiz(); }, tek: () => { KU.mod = 'tek'; kucultCiz(); },
};
function hedefDegistir(mb) {
  if (!(mb > 0)) return;
  KU.hedefMB = mb; depo.yaz('kucultHedef', mb);
  guncelleHepsi();
}
function olaylariKur() {
  document.addEventListener('click', (e) => {
    if (D.arac !== 'kucult' || e.target.closest('.modal')) return;
    const t = e.target.closest('[data-ku],[data-kusev],[data-kuhedef]');
    if (!t) return;
    const d = t.dataset;
    if (d.ku) { if (!t.disabled) EYLEM[d.ku]?.(); return; }
    if (d.kusev) return seviyeSec(d.kusev);
    if (d.kuhedef) return hedefDegistir(+d.kuhedef);
  });
  document.addEventListener('change', (e) => {
    if (D.arac !== 'kucult') return;
    const t = e.target;
    if (t.id === 'kuHedef') { KU.hedefAcik = t.checked; depo.yaz('kucultHedefAcik', t.checked); return guncelleHepsi(); }
    if (t.id === 'kuHedefMB') { t.blur(); return hedefDegistir(+t.value); }
  });
  document.addEventListener('input', (e) => {
    if (D.arac !== 'kucult' || e.target.id !== 'kuSablon') return;
    depo.yaz('kucultSablon', e.target.value.trim() || SABLON);
    const b = Belgeler.etkin, el = $('#kuAd');
    if (b && el) el.textContent = adVer(b);
  });
}
function tus(e) {
  const b = Belgeler.etkin, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && k === 's') { e.preventDefault(); return kaydet(); }
  if (KU.mod === 'toplu' || !b?.pdf) return;
  if (ctrl && (k === '+' || k === '=')) { e.preventDefault(); return yakinlastir(1); }
  if (ctrl && k === '-') { e.preventDefault(); return yakinlastir(-1); }
  if (ctrl && k === '0') { e.preventDefault(); return sigdir(); }
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); return Goruntule.dosyaDegistir(1); }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return Goruntule.dosyaDegistir(-1); }
  if (ctrl || e.altKey) return;
  if (['1', '2', '3'].includes(e.key)) { e.preventDefault(); return seviyeSec(SEVIYELER[+e.key - 1].id); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    KU.perde = Math.max(0, Math.min(1, KU.perde + (e.key === 'ArrowRight' ? 0.05 : -0.05)));
    return perdeYerlestir();
  }
  if (e.key === 'PageDown') { e.preventDefault(); return sayfaGit(1); }
  if (e.key === 'PageUp') { e.preventDefault(); return sayfaGit(-1); }
}
function yenidenBoyutla() { if (D.arac === 'kucult' && KU.mod === 'tek') { onizlemeCiz(); Goruntule.altHizala(); } }

return { ciz: kucultCiz, olaylariKur, tus, ac, kaydet, yenidenBoyutla, yakinlastir, sigdir, KU, SEVIYELER, secim,
  kucult, cizimBoyutlari, adVer };
})();
