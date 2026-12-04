'use strict';
// Fotoğraftan PDF: telefonla çekilmiş fiş ve dekont fotoğraflarını düzgün bir PDF yapar.
//  1. Fotoğraf  → kâğıdın kenarları kendiliğinden bulunur (kenar.js); köşeler tutamaçlarla düzeltilebilir.
//  2. Düzeltilmiş → kâğıt kesilir, perspektif düzeltilir, görünüm uygulanır (Belge: kâğıt beyaz, yazı koyu).
//  3. PDF sayfası → bir sayfaya 1, 2 ya da 4 fiş; A4 ya da fiş boyutunda sayfa.
// Fotoğraflar yalnızca bu bilgisayarda işlenir; hiçbir yere gönderilmez. Yazı tanıma (OCR) yoktur.

const Fotograf = (() => {
const FT = {
  ogeler: [],
  secili: null,                                  // seçili fotoğrafın id'si
  gorunum: depo.al('foto.gorunum', 'belge'),     // orijinal | belge | gri | sb
  oto: depo.al('foto.oto', true),                // kenarları otomatik düzelt
  sayfaBasina: depo.al('foto.sayfaBasina', 1),   // 1 | 2 | 4
  sayfa: depo.al('foto.sayfa', 'a4'),            // a4 | fis
  tarihSirala: true,
  duzenle: false,                                // büyük köşe ayarlama görünümü
  surukle: null,
  sayac: 0,
  kuyruk: Promise.resolve(),
};
const GORUNUMLER = [['orijinal', 'Orijinal'], ['belge', 'Belge'], ['gri', 'Gri'], ['sb', 'Siyah-beyaz']];
const GORUNUM_ACIKLAMA = {
  orijinal: 'Fotoğraf olduğu gibi kalır (yalnızca kesilir ve düzeltilir).',
  belge: '“Belge” kâğıdı beyazlatır, yazıyı koyulaştırır; termal fişlerde okunurluğu artırır.',
  gri: 'Renkler kaldırılır; damga ve imzalar griye döner.',
  sb: 'Yalnız siyah ve beyaz: en küçük dosya. Soluk yazılar kaybolabilir.',
};

// ---- EXIF: çekim tarihi ve yön (küçük okuyucu, kütüphane yok) ----
function exifOku(buf) {
  const s = { tarih: null, yon: 1 };
  try {
    const v = new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
    if (v.getUint16(0) !== 0xffd8) return s;
    let p = 2;
    while (p + 4 < v.byteLength) {
      const m = v.getUint16(p), uz = v.getUint16(p + 2);
      if (m === 0xffe1 && v.getUint32(p + 4) === 0x45786966) { // "Exif"
        const t = p + 10, le = v.getUint16(t) === 0x4949;
        const u16 = (o) => v.getUint16(t + o, le), u32 = (o) => v.getUint32(t + o, le);
        const metin = (o, n) => { let r = ''; for (let i = 0; i < n - 1; i++) r += String.fromCharCode(v.getUint8(t + o + i)); return r; };
        const ifd = (o, cb) => { const n = u16(o); for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; cb(u16(e), e); } };
        let exifIfd = 0, tarih = null, tarih0 = null;
        ifd(u32(4), (etiket, e) => {
          if (etiket === 0x0112) s.yon = u16(e + 8);
          if (etiket === 0x8769) exifIfd = u32(e + 8);
          if (etiket === 0x0132) tarih0 = metin(u32(e + 8), 20);
        });
        if (exifIfd) ifd(exifIfd, (etiket, e) => { if (etiket === 0x9003) tarih = metin(u32(e + 8), 20); });
        const m2 = (tarih || tarih0 || '').match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
        if (m2) s.tarih = new Date(+m2[1], m2[2] - 1, +m2[3], +m2[4], +m2[5], +m2[6]).getTime();
        return s;
      }
      if (m === 0xffda) break; // görüntü verisi başladı
      p += 2 + uz;
    }
  } catch { /* bozuk EXIF: varsayılanlar */ }
  return s;
}

const heicMi = (f) => /hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);
const resimMi = (f) => /^image\/(jpeg|png|webp)/.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
function heicUyar(n) {
  pencere({
    baslik: 'iPhone fotoğrafı (HEIC) açılamıyor',
    genislik: 480,
    icerik: `<p>${n > 1 ? `<b>${n} fotoğraf</b>` : 'Bu fotoğraf'} iPhone'un HEIC biçiminde. Tarayıcılar bu biçimi açamıyor; diğer fotoğraflar eklendi.</p>
      <p><b>Çözüm yolları:</b></p>
      <ul class="liste"><li>iPhone'da <b>Ayarlar → Kamera → Biçimler → En Uyumlu</b> seçin; bundan sonraki fotoğraflar JPEG olur.</li>
      <li>Fotoğrafı kendinize WhatsApp ya da e-postayla gönderin; JPEG olarak gelir.</li>
      <li>Mac'te fotoğrafı Önizleme ile açıp <b>Dosya → Dışa Aktar → JPEG</b> seçin.</li></ul>`,
    dugmeler: [{ yazi: 'Tamam', birincil: true, deger: true }],
  });
}

// ---- Ekleme ve işleme ----
async function ekle(dosyalar) {
  const hepsi = [...dosyalar];
  const heic = hepsi.filter(heicMi), uygun = hepsi.filter((f) => !heicMi(f) && resimMi(f));
  const atlanan = hepsi.length - heic.length - uygun.length;
  D.arac = 'fotograf';
  const yeni = uygun.map((f) => ({ id: ++FT.sayac, ad: f.name, boyut: f.size, dosya: f, tarih: f.lastModified || Date.now(), exifTarih: false, kose: null, bulunan: null, bulunamadi: false, elle: false, donus: 0, hazir: false, hata: null }));
  FT.ogeler.push(...yeni);
  if (yeni.length && !FT.secili) FT.secili = yeni[0].id;
  if (heic.length) heicUyar(heic.length);
  else if (!yeni.length) bildirim(atlanan ? 'Seçilenler arasında fotoğraf yok (JPG, PNG).' : 'Dosya seçilmedi.', { tur: 'bilgi' });
  else if (atlanan) bildirim(`${atlanan} dosya fotoğraf olmadığı için atlandı`, { tur: 'bilgi' });
  Uygulama.ciz();
  for (const o of yeni) FT.kuyruk = FT.kuyruk.then(() => isle(o)).catch(() => {});
  await FT.kuyruk;
}

async function isle(o) {
  try {
    const buf = new Uint8Array(await o.dosya.arrayBuffer());
    const ex = exifOku(buf);
    if (ex.tarih) { o.tarih = ex.tarih; o.exifTarih = true; }
    o.yon = ex.yon;
    const bm = await createImageBitmap(o.dosya); // tarayıcı EXIF yönünü uygular (yan çekilmiş fotoğraf dik gelir)
    o.kaynak = Kenar.kucult(bm, 3000);           // 12 MP fotoğraf küçültülür (bellek); fiş için fazlasıyla yeterli
    bm.close?.();
    o.onizleme = Kenar.kucult(o.kaynak, 1000);
    o.onizlemeUrl = o.onizleme.toDataURL('image/jpeg', 0.85);
    o.w = o.kaynak.width; o.h = o.kaynak.height;
    const k = Kenar.kenarBul(o.onizleme), olc = o.kaynak.width / o.onizleme.width;
    if (k.bulunamadi) { o.bulunamadi = true; o.acikZemin = !!k.acikZemin; o.bulunan = Kenar.tumu(o.w, o.h); }
    else o.bulunan = k.kose.map(([x, y]) => [x * olc, y * olc]);
    o.kose = FT.oto ? o.bulunan.map((p) => [...p]) : Kenar.tumu(o.w, o.h);
    o.hazir = true;
  } catch (e) {
    console.warn(o.ad, e);
    o.hata = 'Fotoğraf açılamadı';
    o.hazir = true;
  }
  sirala();
  if (D.arac === 'fotograf') fotografCiz();
}

function sirala() { if (FT.tarihSirala) FT.ogeler.sort((a, b) => a.tarih - b.tarih || a.id - b.id); }
const hazirlar = () => FT.ogeler.filter((o) => o.hazir && !o.hata);
const seciliOge = () => FT.ogeler.find((o) => o.id === FT.secili) || FT.ogeler[0] || null;

// Düzeltilmiş resim (önizleme ya da tam boy). Önizleme önbelleğe alınır.
function duzResim(o, tam = false) {
  const anahtar = JSON.stringify([o.kose, o.donus, FT.gorunum]);
  if (!tam && o._duz?.anahtar === anahtar) return o._duz;
  const kaynak = tam ? o.kaynak : o.onizleme, olc = kaynak.width / o.kaynak.width;
  const c = Kenar.gorunum(Kenar.dondur(Kenar.duzelt(kaynak, o.kose.map(([x, y]) => [x * olc, y * olc]), tam ? 2400 : 760), o.donus), FT.gorunum);
  if (tam) return c;
  o._duz = { anahtar, c, url: c.toDataURL('image/jpeg', 0.85), oran: c.width / c.height };
  return o._duz;
}

// ---- Sayfa yerleşimi ----
const A4 = [595.28, 841.89], KENAR = 28.35, ARA = 14.17; // 1 cm kenar, 0,5 cm ara
const sayfaBasina = () => (FT.sayfa === 'fis' ? 1 : FT.sayfaBasina);
function sayfalar() {
  const h = hazirlar(), n = sayfaBasina(), s = [];
  for (let i = 0; i < h.length; i += n) s.push(h.slice(i, i + n));
  return s;
}
// Bir sayfadaki hücreler: [x, y, w, h] (PDF birimi, sol alt köşe başlangıç)
function hucreler(n) {
  const [W, H] = A4, ic = [W - 2 * KENAR, H - 2 * KENAR];
  if (n === 1) return [[KENAR, KENAR, ic[0], ic[1]]];
  if (n === 2) { const w = (ic[0] - ARA) / 2; return [[KENAR, KENAR, w, ic[1]], [KENAR + w + ARA, KENAR, w, ic[1]]]; }
  const w = (ic[0] - ARA) / 2, h = (ic[1] - ARA) / 2;
  return [[KENAR, KENAR + h + ARA, w, h], [KENAR + w + ARA, KENAR + h + ARA, w, h], [KENAR, KENAR, w, h], [KENAR + w + ARA, KENAR, w, h]];
}
const sigdir = (rw, rh, [x, y, w, h]) => { const o = Math.min(w / rw, h / rh); return [x + (w - rw * o) / 2, y + (h - rh * o), rw * o, rh * o]; }; // üste yaslı

function sayfaOnizleme(sayfa) {
  const olc = 260 / A4[0];
  const c = document.createElement('canvas'); c.width = 260 * 2; c.height = Math.round(A4[1] * olc) * 2;
  const g = c.getContext('2d'); g.scale(2, 2); g.fillStyle = '#fff'; g.fillRect(0, 0, 260, A4[1] * olc);
  const hs = hucreler(sayfaBasina());
  sayfa.forEach((o, i) => {
    const d = duzResim(o), [x, y, w, h] = sigdir(d.c.width, d.c.height, hs[i]);
    g.drawImage(d.c, x * olc, (A4[1] - y - h) * olc, w * olc, h * olc);
  });
  return c.toDataURL('image/jpeg', 0.85);
}

// ---- PDF oluşturma ----
async function pdfBaytlari() {
  const { PDFDocument } = PDFLib;
  const doc = await PDFDocument.create();
  const jpg = async (c) => doc.embedJpg(new Uint8Array(await (await new Promise((coz) => c.toBlob(coz, 'image/jpeg', FT.gorunum === 'orijinal' ? 0.88 : 0.82))).arrayBuffer()));
  for (const sayfa of sayfalar()) {
    if (FT.sayfa === 'fis') { // fiş boyutunda sayfa: 150 dpi, en geniş A4 kadar
      const c = duzResim(sayfa[0], true), r = await jpg(c);
      let W = c.width * 0.48, H = c.height * 0.48;
      if (W > A4[0]) { H *= A4[0] / W; W = A4[0]; }
      doc.addPage([W, H]).drawImage(r, { x: 0, y: 0, width: W, height: H });
      continue;
    }
    const s = doc.addPage(A4), hs = hucreler(sayfaBasina());
    for (let i = 0; i < sayfa.length; i++) {
      const c = duzResim(sayfa[i], true), r = await jpg(c);
      const [x, y, w, h] = sigdir(c.width, c.height, hs[i]);
      s.drawImage(r, { x, y, width: w, height: h });
    }
  }
  doc.setProducer('Evrak Masası'); doc.setCreator('Evrak Masası');
  return doc.save();
}

function onerilenAd() {
  const t = hazirlar().map((o) => o.tarih).sort((a, b) => a - b);
  const g = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  if (!t.length) return 'Fisler.pdf';
  const a = g(t[0]), z = g(t[t.length - 1]);
  return `Fisler_${a}${z !== a ? '_' + z : ''}.pdf`;
}

async function pdfOlustur() {
  if (FT.ogeler.some((o) => !o.hazir)) return bildirim('Fotoğraflar hazırlanıyor, birazdan tekrar deneyin.', { tur: 'bilgi' });
  if (!hazirlar().length) return bildirim('PDF yapılacak fotoğraf yok.', { tur: 'bilgi' });
  let bytes;
  try {
    Uygulama.mesgul('PDF hazırlanıyor…');
    await new Promise((r) => setTimeout(r, 30)); // gösterge çizilsin
    bytes = await pdfBaytlari();
  } catch (e) {
    console.error(e);
    return bildirim('PDF yapılamadı: ' + (e.message || e), { tur: 'hata' });
  } finally { Uygulama.mesgul(false); }
  const sonuc = await dosyaKaydet(bytes, onerilenAd(), 'pdf');
  if (sonuc == null) return;
  bildirim(`Kaydedildi: ${sonuc} · ${hazirlar().length} fotoğraf, ${sayfalar().length} sayfa`);
  const f = new File([bytes], sonuc, { type: 'application/pdf', lastModified: Date.now() });
  D.hedefArac = 'goruntule';
  await dosyalariEkle([f]);
}

function tahminiBoyut() {
  // Önizlemenin JPEG boyutundan tam boya oranla (±%30)
  return hazirlar().reduce((s, o) => {
    if (!o._duz) return s + o.boyut * 0.4;
    const onz = o._duz.url.length * 0.75, olc = Math.min(2400, Math.max(o.w, o.h)) / 760;
    return s + onz * olc * olc * 0.7;
  }, 0);
}

// ---- Çizim ----
function tutamaclarHTML(o) {
  const pct = (p) => `left:${(p[0] / o.w) * 100}%;top:${(p[1] / o.h) * 100}%`;
  return `<svg class="kcer" viewBox="0 0 ${o.w} ${o.h}" preserveAspectRatio="none"><polygon points="${o.kose.map((p) => p.join(',')).join(' ')}"/></svg>
    ${o.kose.map((p, i) => `<i class="ktut" data-kt="${i}" style="${pct(p)}" title="Sürükleyerek köşeyi ayarlayın"></i>`).join('')}`;
}

function aracCubugu() {
  const o = seciliOge(), yok = o?.hazir && !o.hata ? '' : 'disabled';
  $('#toolbar').innerHTML = `<h1>Fotoğraftan PDF ${FT.ogeler.length ? `<small>${FT.ogeler.length} fotoğraf</small>` : ''}</h1><span class="tsep"></span>
    <button class="tb" data-ft="ekle" title="Fiş, dekont fotoğrafı ekle (JPG, PNG)">${ic('plus')}Fotoğraf ekle</button><span class="tsep"></span>
    <button class="tb icon" data-ft="sola" ${yok} title="Sola döndür (Shift+R)">${ic('rotl')}</button>
    <button class="tb icon" data-ft="saga" ${yok} title="Sağa döndür (R)">${ic('rotr')}</button>
    <button class="tb ${FT.duzenle ? 'on' : ''}" data-ft="kose" ${yok} title="Köşeleri büyük görünümde ayarlayın">${ic('crop')}Köşeleri ayarla</button>
    <button class="tb danger" data-ft="cikar" ${o ? '' : 'disabled'} title="Seçili fotoğrafı listeden çıkar (Delete)">${ic('trash')}Çıkar</button>
    <span class="tspace"></span>`;
}

function fotografCiz() {
  Uygulama.duzen('noleft');
  aracCubugu();
  const c = $('#center'), o = seciliOge();
  c.classList.remove('vsplit');
  if (!FT.ogeler.length) {
    FT.duzenle = false;
    c.innerHTML = `<div class="bos"><div class="ic">${ic('camera')}</div><b>Fiş ve dekont fotoğraflarını ekleyin</b><span>Fotoğrafları bu pencereye sürükleyin. Kâğıdın kenarları bulunur, eğiklik düzeltilir, düzgün bir PDF yapılır.</span>
      <div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-ft="ekle">${ic('plus')}Fotoğraf ekle</button></div>
      <span class="hint">JPG ve PNG · iPhone'un HEIC fotoğrafları için <button class="lnk" data-ft="heic">ne yapmalı?</button></span></div>`;
    panelCiz();
    Uygulama.durum('');
    return;
  }
  if (FT.duzenle && o?.hazir && !o.hata) {
    c.innerHTML = `<div class="fduzen"><div class="fduzen-ust"><b>Köşeleri ayarlayın</b><span>Dört turkuaz noktayı kâğıdın köşelerine sürükleyin.</span><span class="tspace"></span>
        <button class="btn sm" data-ft="sifirla" title="Programın bulduğu köşelere dön">${ic('undo')}Bulunan köşeler</button>
        <button class="btn sm" data-ft="tumu" title="Kesmeden fotoğrafın tamamını kullan">${ic('fit')}Tüm fotoğraf</button>
        <button class="btn sm primary" data-ft="bitti">${ic('check')}Bitti</button></div>
      <div class="fduzen-alan"><div class="fkutu buyuk" data-fk="${o.id}"><img src="${o.onizlemeUrl}" alt="">${tutamaclarHTML(o)}</div></div></div>`;
  } else {
    FT.duzenle = false;
    const sayfaList = sayfalar(), si = sayfaList.findIndex((s) => s.includes(o)), d = o?.hazir && !o.hata ? duzResim(o) : null;
    const kenarYazi = !o?.hazir ? 'Hazırlanıyor…' : o.hata ? o.hata : o.elle ? 'Köşeler elle ayarlandı · sürükleyerek değiştirebilirsiniz'
      : o.bulunamadi ? (o.acikZemin ? 'Kenar bulunamadı: zemin de açık renkli · köşeleri elle sürükleyin ya da fişi koyu bir zeminde çekin' : 'Kenar bulunamadı · köşeleri elle sürükleyin') : FT.oto ? 'Fiş kenarları bulundu · köşeleri sürükleyebilirsiniz' : 'Otomatik düzeltme kapalı · tüm fotoğraf';
    c.innerHTML = `<div class="falan">
      <div class="fsahne">
        <div class="fsah"><label>1 · Fotoğraf</label><div class="fcer">${o?.hazir && !o.hata ? `<div class="fkutu" data-fk="${o.id}"><img src="${o.onizlemeUrl}" alt="">${tutamaclarHTML(o)}</div>` : '<div class="spin"></div>'}</div><small class="${o?.bulunamadi && !o.elle ? 'uyari' : ''}">${kenarYazi}</small></div>
        <span class="fok">${ic('arrow')}</span>
        <div class="fsah"><label>2 · Düzeltilmiş</label><div class="fcer">${d ? `<img class="fduz" src="${d.url}" alt="">` : ''}</div><small>${d ? `Kesildi, düzeltildi · ${GORUNUMLER.find((g) => g[0] === FT.gorunum)[1]}` : ''}</small></div>
        <span class="fok">${ic('arrow')}</span>
        <div class="fsah"><label>3 · PDF sayfası</label><div class="fcer">${si >= 0 ? `<img class="fsayfa ${FT.sayfa === 'fis' ? 'fis' : ''}" src="${FT.sayfa === 'fis' ? d.url : sayfaOnizleme(sayfaList[si])}" alt="">` : ''}</div><small>${si >= 0 ? `Sayfa ${si + 1} / ${sayfaList.length}` : ''}</small></div>
      </div>
      <div class="fseri" id="fseri">${FT.ogeler.map((x, i) => `<button class="fk ${x === o ? 'on' : ''}" data-fsec="${x.id}" draggable="true" title="${esc(x.ad)} · ${zamanYaz(x.tarih)}${x.exifTarih ? ' (çekim)' : ''}">
          ${x.hazir && !x.hata ? `<img src="${duzResim(x).url}" alt="">` : x.hata ? ic('alert') : '<i class="spin"></i>'}<span class="fno">${i + 1}</span>${x.bulunamadi && !x.elle ? `<span class="fuyari" title="Kenar bulunamadı">${ic('alert')}</span>` : ''}</button>`).join('')}
        <button class="fk ekle" data-ft="ekle" title="Fotoğraf ekle">${ic('plus')}</button><div class="fcizgi"></div></div>
    </div>`;
    seriSurukleKur(c.querySelector('#fseri'));
  }
  tutamacKur(c.querySelector('.fkutu'));
  panelCiz();
  Uygulama.durum(o ? `<span>Fotoğraf <b class="num">${FT.ogeler.indexOf(o) + 1} / ${FT.ogeler.length}</b></span><span>${esc(o.ad)}${o.w ? ` · ${o.dosyaW || o.w}×${o.dosyaH || o.h}` : ''}</span><span>${zamanYaz(o.tarih)}${o.exifTarih ? ' (çekim tarihi)' : ' (dosya tarihi)'}</span>` : '');
}

function panelCiz() {
  const P = $('#insp'), on = (a, b) => (a === b ? 'on' : '');
  const n = hazirlar().length, s = sayfalar().length;
  P.innerHTML = `<div class="itabs"><button class="on">${ic('camera')}Fotoğraftan PDF</button></div><div class="scroll">
    <div class="sect"><h3>Görünüm</h3><div class="gtiles">${GORUNUMLER.map(([k, ad]) => `<button class="gtile ${on(FT.gorunum, k)}" data-fgor="${k}"><i class="gi ${k}"></i><span>${ad}</span></button>`).join('')}</div>
      <div class="hint">${GORUNUM_ACIKLAMA[FT.gorunum]}</div></div>
    <div class="sect"><div class="row between"><h3 style="margin:0">Kenarları otomatik düzelt</h3><button class="sw ${FT.oto ? 'on' : ''}" data-ft="oto" role="switch" aria-checked="${FT.oto}" title="Aç / kapat"></button></div>
      <div class="hint">Fiş kâğıdı bulunur, masa arka planı kesilir, eğiklik giderilir. Elle ayarladığınız köşeler korunur.</div></div>
    <div class="sect"><h3>Bir sayfaya kaç fiş?</h3><div class="gtiles uc ${FT.sayfa === 'fis' ? 'pasif' : ''}">${[1, 2, 4].map((k) => `<button class="gtile ${on(sayfaBasina(), k)}" data-fsb="${k}"><i class="yi y${k}">${'<b></b>'.repeat(k)}</i><span>${k} fiş</span></button>`).join('')}</div>
      <div class="hint">${FT.sayfa === 'fis' ? 'Fiş boyutunda her fotoğraf ayrı sayfa olur.' : sayfaBasina() === 4 ? 'Muhasebe klasörü için 4 fiş / A4 kâğıt tasarrufu sağlar.' : sayfaBasina() === 2 ? 'İki fiş yan yana.' : 'Her fiş ayrı A4 sayfada, ortalanmış.'}</div></div>
    <div class="sect"><h3>Sayfa</h3><div class="seg">${[['a4', 'A4'], ['fis', 'Fiş boyutu']].map(([k, a]) => `<button class="${on(FT.sayfa, k)}" data-fsy="${k}">${a}</button>`).join('')}</div></div>
    <div class="sect"><label class="check"><input type="checkbox" data-ftarih ${FT.tarihSirala ? 'checked' : ''}><span><b>Fotoğrafları tarihe göre sırala</b><small>Fotoğrafın çekildiği zamana göre (yoksa dosya tarihi)</small></span></label></div>
    <div class="sect"><div class="note info">${ic('info')}<span>Fotoğraftan yapılan PDF'te yazı aranamaz ve seçilemez (yazı tanıma yok).</span></div></div>
  </div><div class="foot"><div class="meta"><span>${n} fotoğraf → <b>${s} sayfa</b></span><b>≈ ${boyutYaz(tahminiBoyut())}</b></div>
    <button class="btn primary block" data-ft="olustur" ${n && !FT.ogeler.some((o) => !o.hazir) ? '' : 'disabled'}>${ic('file')}PDF oluştur ve kaydet</button></div>`;
}

// ---- Köşe tutamaçları (büyüteçle) ----
function tutamacKur(kutu) {
  if (!kutu) return;
  const o = FT.ogeler.find((x) => x.id === +kutu.dataset.fk);
  if (!o) return;
  let k = null, buyutec = null;
  const yaz = () => {
    kutu.querySelector('polygon').setAttribute('points', o.kose.map((p) => p.join(',')).join(' '));
    kutu.querySelectorAll('.ktut').forEach((t, i) => { t.style.left = (o.kose[i][0] / o.w) * 100 + '%'; t.style.top = (o.kose[i][1] / o.h) * 100 + '%'; });
  };
  const buyutecCiz = (e) => {
    if (!buyutec) { buyutec = document.createElement('canvas'); buyutec.className = 'buyutec'; buyutec.width = buyutec.height = 240; document.body.appendChild(buyutec); }
    const g = buyutec.getContext('2d'), p = o.kose[k], olc = o.onizleme.width / o.w, r = 26; // önizlemede 52 px → 240 px
    g.fillStyle = '#111'; g.fillRect(0, 0, 240, 240);
    g.drawImage(o.onizleme, p[0] * olc - r, p[1] * olc - r, 2 * r, 2 * r, 0, 0, 240, 240);
    g.strokeStyle = '#2ee6c8'; g.lineWidth = 2; g.beginPath(); g.moveTo(120, 96); g.lineTo(120, 144); g.moveTo(96, 120); g.lineTo(144, 120); g.stroke();
    buyutec.style.left = e.clientX + (e.clientX > innerWidth - 200 ? -150 : 30) + 'px';
    buyutec.style.top = e.clientY - 150 + 'px';
  };
  kutu.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('.ktut');
    if (!t) return;
    e.preventDefault();
    k = +t.dataset.kt; t.setPointerCapture(e.pointerId); kutu.classList.add('suruk');
    buyutecCiz(e);
  });
  kutu.addEventListener('pointermove', (e) => {
    if (k == null) return;
    const r = kutu.getBoundingClientRect();
    o.kose[k] = [Math.min(o.w, Math.max(0, ((e.clientX - r.left) / r.width) * o.w)), Math.min(o.h, Math.max(0, ((e.clientY - r.top) / r.height) * o.h))];
    yaz(); buyutecCiz(e);
  });
  const birak = () => {
    if (k == null) return;
    k = null; kutu.classList.remove('suruk'); buyutec?.remove(); buyutec = null;
    o.kose = Kenar.siraya(o.kose); o.elle = true;
    fotografCiz();
  };
  kutu.addEventListener('pointerup', birak);
  kutu.addEventListener('pointercancel', birak);
}

// ---- Alttaki dizide sürükleyerek sıralama ----
function seriSurukleKur(S) {
  if (!S) return;
  const cizgi = S.querySelector('.fcizgi');
  let hedef = null;
  S.addEventListener('dragstart', (e) => {
    const k = e.target.closest?.('.fk[data-fsec]');
    if (!k) return;
    FT.surukle = +k.dataset.fsec;
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'evrak-foto');
  });
  S.addEventListener('dragover', (e) => {
    if (FT.surukle == null) return;
    e.preventDefault();
    const ks = $$('.fk[data-fsec]', S);
    let i = ks.findIndex((k) => { const r = k.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    if (i < 0) i = ks.length;
    hedef = i;
    const sr = S.getBoundingClientRect(), r = (ks[i] || ks[ks.length - 1]).getBoundingClientRect();
    cizgi.style.cssText = `display:block;left:${(ks[i] ? r.left - 6 : r.right + 4) - sr.left + S.scrollLeft}px;top:${r.top - sr.top + 4}px;height:${r.height - 8}px`;
  });
  S.addEventListener('drop', (e) => {
    if (FT.surukle == null) return;
    e.preventDefault(); e.stopPropagation();
    const i = FT.ogeler.findIndex((o) => o.id === FT.surukle);
    const [o] = FT.ogeler.splice(i, 1);
    FT.ogeler.splice(hedef > i ? hedef - 1 : hedef, 0, o);
    FT.surukle = null;
    if (FT.tarihSirala) { FT.tarihSirala = false; bildirim('Sıra elle değişti: tarihe göre sıralama kapatıldı', { tur: 'bilgi' }); }
    fotografCiz();
  });
  S.addEventListener('dragend', () => { FT.surukle = null; cizgi.style.display = 'none'; });
}

// ---- Olaylar ----
function dosyaSecici() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.heic,.heif';
  inp.id = 'fotoGirdi'; inp.style.display = 'none';
  document.getElementById(inp.id)?.remove();
  document.body.appendChild(inp);
  inp.addEventListener('change', () => { ekle([...inp.files]); inp.remove(); });
  inp.click();
}
function dondur(aci) { const o = seciliOge(); if (!o?.hazir || o.hata) return; o.donus = (((o.donus + aci) % 360) + 360) % 360; fotografCiz(); }
function cikar() {
  const o = seciliOge();
  if (!o) return;
  const i = FT.ogeler.indexOf(o);
  FT.ogeler.splice(i, 1);
  FT.secili = FT.ogeler[Math.min(i, FT.ogeler.length - 1)]?.id ?? null;
  FT.duzenle = false;
  fotografCiz();
}
function sec(yon) {
  const i = FT.ogeler.indexOf(seciliOge()), y = FT.ogeler[i + yon];
  if (y) { FT.secili = y.id; fotografCiz(); $('#fseri .fk.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
const EYLEM = {
  ekle: dosyaSecici, olustur: pdfOlustur, sola: () => dondur(-90), saga: () => dondur(90), cikar,
  kose: () => { FT.duzenle = !FT.duzenle; fotografCiz(); }, bitti: () => { FT.duzenle = false; fotografCiz(); },
  sifirla: () => { const o = seciliOge(); o.kose = o.bulunan.map((p) => [...p]); o.elle = false; fotografCiz(); },
  tumu: () => { const o = seciliOge(); o.kose = Kenar.tumu(o.w, o.h); o.elle = true; fotografCiz(); },
  oto: () => {
    FT.oto = !FT.oto; depo.yaz('foto.oto', FT.oto);
    FT.ogeler.forEach((o) => { if (o.hazir && !o.hata && !o.elle) o.kose = FT.oto ? o.bulunan.map((p) => [...p]) : Kenar.tumu(o.w, o.h); });
    fotografCiz();
  },
  heic: () => heicUyar(1),
};
function olaylariKur() {
  document.addEventListener('click', (e) => {
    if (D.arac !== 'fotograf' || e.target.closest('.modal')) return;
    const t = e.target.closest('[data-ft],[data-fsec],[data-fgor],[data-fsb],[data-fsy]');
    if (!t) return;
    const d = t.dataset;
    if (d.ft) { if (!t.disabled) EYLEM[d.ft]?.(); return; }
    if (d.fsec) { FT.secili = +d.fsec; return fotografCiz(); }
    if (d.fgor) { FT.gorunum = d.fgor; depo.yaz('foto.gorunum', d.fgor); return fotografCiz(); }
    if (d.fsb) { if (FT.sayfa === 'fis') return; FT.sayfaBasina = +d.fsb; depo.yaz('foto.sayfaBasina', FT.sayfaBasina); return fotografCiz(); }
    if (d.fsy) { FT.sayfa = d.fsy; depo.yaz('foto.sayfa', d.fsy); return fotografCiz(); }
  });
  document.addEventListener('change', (e) => {
    if (D.arac !== 'fotograf' || !e.target.matches('[data-ftarih]')) return;
    FT.tarihSirala = e.target.checked; sirala(); fotografCiz();
  });
  document.addEventListener('dblclick', (e) => {
    if (D.arac === 'fotograf' && e.target.closest('#fseri .fk[data-fsec]')) { FT.duzenle = true; fotografCiz(); }
  });
}
function tus(e) {
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && k === 's') { e.preventDefault(); return pdfOlustur(); }
  if (ctrl || e.altKey) return;
  if (k === 'r') { e.preventDefault(); return dondur(e.shiftKey ? -90 : 90); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return cikar(); }
  if (e.key === 'ArrowRight') { e.preventDefault(); return sec(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); return sec(-1); }
  if (e.key === 'Escape' || (e.key === 'Enter' && FT.duzenle)) { if (FT.duzenle) { FT.duzenle = false; fotografCiz(); } }
}

return { ciz: fotografCiz, ekle, olaylariKur, tus, exifOku, heicUyar, heicMi, resimMi, FT, duzResim, sayfalar };
})();
