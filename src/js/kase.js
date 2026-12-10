'use strict';
// Ofis Dokunuşları (v0.6): kaşe, yazı kaşesi, imza, paraf, mühür, sayfa numarası ve filigran.
// Kaşe tasarlanır ya da hazır yazı kaşesi seçilir, imza fotoğraftan ya da çizerek eklenir; ayarlar bir kez yapılır,
// seçili sayfalara tek düğmeyle basılır ve yeni dosya olarak kaydedilir. Asıl dosya değişmez.
// Kaşe, imza ve logolar yalnızca bu bilgisayarda (IndexedDB "evrak-masasi" › "kitaplik") saklanır; hiçbir yere gönderilmez.
//
// Ortak düzen: her dokunuş, "görünen sayfa" düzleminde (sol üst köşe başlangıç, y aşağı, birim pt) yazı, kutu ve
// resim parçalarına ayrılır (sayfaOgeleri). Ekrandaki önizleme bu parçaları SVG olarak, PDF'e basma (basBaytlari)
// aynı parçaları pdf-lib ile çizer. Döndürülmüş (/Rotate) ve kırpılmış (CropBox) sayfada görünen düzlem PDF'in
// koordinatına bir dönüşüm matrisiyle çevrilir; kaşe her açıda görünen sayfanın aynı köşesinde, düz durur.

const Kase = (() => {
const MM = 72 / 25.4;
const RENK = { mavi: [0.13, 0.27, 0.68], kirmizi: [0.78, 0.12, 0.14], siyah: [0.1, 0.1, 0.12], gri: [0.55, 0.55, 0.6] };
const RENK_AD = { mavi: 'Mavi', kirmizi: 'Kırmızı', siyah: 'Siyah', gri: 'Gri' };
const KASE_RENKLERI = ['mavi', 'kirmizi', 'siyah'];
const cssRenk = (r) => `rgb(${RENK[r].map((v) => Math.round(v * 255)).join(',')})`;
const HAZIR_YAZILAR = ['GÖRÜLDÜ', 'ASLI GİBİDİR', 'ONAYLANDI', 'KONTROL EDİLDİ', 'TAHSİL EDİLDİ'];
const FILIGRAN_HAZIR = ['TASLAK', 'KOPYA', 'ÖRNEK', 'GİZLİ'];
const NUMARA_BICIM = [['n', '1'], ['nt', '1 / 40'], ['snt', 'Sayfa 1 / 40'], ['tire', '- 1 -'], ['ozel', 'Serbest kalıp…']];
const SABLON = {
  mm: { ad: 'Mali müşavir', genislik: 62, satirlar: [['Ad SOYAD', 9.5, 1], ['Serbest Muhasebeci Mali Müşavir', 8.2, 1], ['Mahalle, Cadde, No', 7.4, 0], ['İlçe / İL', 7.4, 0], ['Vergi Dairesi V.D. Vergi No', 7.8, 1]] },
  av: { ad: 'Avukat', genislik: 60, satirlar: [['Av. Ad SOYAD', 10, 1], ['… Barosu Sicil No', 7.8, 0], ['Mahalle, Cadde, No', 7.4, 0], ['İlçe / İL', 7.4, 0], ['Vergi Dairesi V.D. Vergi No', 7.6, 1]] },
  sirket: { ad: 'Şirket', genislik: 66, satirlar: [['ŞİRKET ADI TİC. LTD. ŞTİ.', 9, 1], ['Mahalle, Cadde, No', 7.4, 0], ['İlçe / İL · Telefon', 7.4, 0], ['Vergi Dairesi V.D. Vergi No', 7.8, 1], ['Ticaret Sicil No', 7.2, 0]] },
  bos: { ad: 'Boş', genislik: 60, satirlar: [['Birinci satır', 9.5, 1], ['İkinci satır', 7.6, 0]] },
};
const SABLON_KAYIT = '{AD}_kaseli';
const EN_KUCUK_PT = 5; // bundan küçük yazı basılı kaşede okunmaz

// Üç ayrı öğe: kişi / unvan kaşesi (kase), yazı kaşesi (yazi) ve imza. Her birinin kendi kutusu, konumu ve boyu var.
const VARSAYILAN = () => ({
// renk: bu yerdeki kaşenin basılacağı renk (setle birlikte saklanır); null ise kaşenin kendi rengi
// aci: kutunun ortası çevresinde saat yönünde derece (0 = düz)
// sayfa: öğenin basılacağı sayfalar: hepsi | ilk | son | aralik (aralik: "1, 3, 5" gibi; her öğenin kendi seçimi)
  kase: { acik: false, id: null, konum: { yatay: 'sag', dikey: 'alt', x: 15, y: 20 }, olcek: 1, renk: null, sayfa: 'hepsi', aralik: '', aci: 0 },
  yazi: { acik: true, id: 'hazir-asli', konum: { yatay: 'sag', dikey: 'alt', x: 15, y: 20 }, olcek: 1, renk: null, sayfa: 'hepsi', aralik: '', aci: 0 },
  imza: { acik: false, id: null, konum: { yatay: 'sag', dikey: 'alt', x: 20, y: 45 }, genislik: 40, sayfa: 'son', aralik: '', aci: 0 },
  // Paraf: imzadan bağımsız ikinci görsel (aynı kitaplıktan seçilir); kendi yeri, boyu ve sayfası var
  paraf: { acik: false, id: null, konum: { yatay: 'sag', dikey: 'alt', x: 12, y: 12 }, genislik: 22, sayfa: 'hepsi', aralik: '', aci: 0 },
  // Mühür: yalnızca fotoğraftan eklenir; kitaplıkta alt: 'muhur' ile ayrılır
  muhur: { acik: false, id: null, konum: { yatay: 'sol', dikey: 'alt', x: 25, y: 30 }, genislik: 35, sayfa: 'son', aralik: '', aci: 0 },
  numara: { acik: false, bicim: 'snt', kalip: 'EK-3 / {n}', dikey: 'alt', yatay: 'orta', kenar: 10, baslangic: 1, ilkAtla: false, ilkSay: true, boy: 9, renk: 'siyah' },
  filigran: { acik: false, yazi: 'TASLAK', tarih: false, yerlesim: 'capraz', saydam: 18, renk: 'gri' },
});
const IMZA_YER = ['imza', 'paraf', 'muhur']; // görsel taşıyan yerler; kitaplıktaki "imza" kayıtlarından seçilir
const OGE_YER = ['kase', 'yazi', 'imza', 'paraf', 'muhur'];
const imzaYeri = (y) => (IMZA_YER.includes(y) ? y : 'imza');
// Her bölümün kendi listesi: kitaplıkta alt: 'paraf' / 'muhur' ile ayrılır (alt yoksa imza).
// Paraftan silinen imzadan silinmez; biri ötekinin listesinde görünmez.
const gorselYeri = (k) => (k?.alt === 'paraf' || k?.alt === 'muhur' ? k.alt : 'imza');
const gorseller = (yer) => KS.kitaplik.filter((k) => k.tur === 'imza' && gorselYeri(k) === yer);
// Bölümdeki seçim kendi listesinden değilse (eski ayar ya da set) listenin ilkine geçer; liste boşsa bölüm kapanır
function gorselDuzelt(a) {
  for (const y of IMZA_YER) {
    const k = bul(a[y].id);
    if (!k || gorselYeri(k) !== y) a[y].id = gorseller(y)[0]?.id || null;
    if (!a[y].id) a[y].acik = false;
  }
}
const duzObje = (o) => o && typeof o === 'object' && !Array.isArray(o);
function birlestirAyar(v, k) {
  if (!duzObje(k)) return v;
  for (const a of Object.keys(v)) if (a in k) v[a] = duzObje(v[a]) ? birlestirAyar(v[a], k[a]) : k[a];
  return v;
}

// Eski ayar (kaşe ve yazı kaşesi tek yerdeydi): yazı kaşesi seçiliyse kendi yerine taşınır.
// Kitaplık yüklendikten sonra çağrılır (kaşenin türüne bakmak için).
function goc(a, ham) {
  if (!duzObje(ham) || 'yazi' in ham) return a;
  const k = KS.kitaplik.find((x) => x.id === a.kase.id);
  if (k?.alt === 'yazi') {
    Object.assign(a.yazi, { acik: a.kase.acik, id: k.id, konum: a.kase.konum, olcek: a.kase.olcek });
    Object.assign(a.kase, VARSAYILAN().kase);
  } else if (k?.ust?.acik) { // kişi kaşesinin "üstüne yazı kutusu" ayrı yazı kaşesi olur, kaşenin üstüne yerleşir
    const y = KS.kitaplik.find((x) => x.alt === 'yazi' && x.yazi === k.ust.yazi);
    Object.assign(a.yazi, { acik: !!(y && a.kase.acik), id: y?.id || a.yazi.id });
    KS.gocYer = !!y;
  } else a.yazi.acik = false;
  return a;
}
// Eski ayar: bütün dokunuşlar için ortak "Sayfalar" seçimi vardı (Tümü / İlk / Son / Aralık). Kaldırıldı;
// "Her sayfa" seçili öğeler o seçimi kendi seçimi olarak alır, böylece eski ayar ve setler aynı sayfalara basar.
function sayfalarGoc(a, ham) {
  const s = duzObje(ham) && duzObje(ham.sayfalar) ? ham.sayfalar : null;
  if (!s || !['ilk', 'son', 'aralik'].includes(s.secim)) return a;
  for (const y of OGE_YER) if ((a[y].sayfa || 'hepsi') === 'hepsi') { a[y].sayfa = s.secim; a[y].aralik = s.secim === 'aralik' ? s.aralik || '' : ''; }
  return a;
}
const setAyari = (s) => { const a = goc(sayfalarGoc(birlestirAyar(VARSAYILAN(), structuredClone(s.ayar)), s.ayar), s.ayar); gorselDuzelt(a); return a; };
const KS = {
  ham: depo.al('kaseAyar', null), sonSet: null, // sonSet: bu oturumda getirilen ya da kaydedilen set (yeniden açılışta hatırlanmaz)
  ayar: sayfalarGoc(birlestirAyar(VARSAYILAN(), depo.al('kaseAyar', null)), depo.al('kaseAyar', null)),
  sayfa: 0, secili: 'kase', geri: [], ileri: [], kitaplik: [], hazir: false, dbYok: false,
  olcek: 1, on: {}, kucuk: {}, surukle: null,
};
const A = () => KS.ayar;

// =====================================================================
// Yazı tipi: DejaVu Sans (Türkçe alt küme, derle.js gömer). Ölçü pdf-lib'in kendisiyle alınır:
// ekrandaki genişlik ile PDF'e basılan genişlik aynı olsun.
// =====================================================================
let yaziSoz = null, OLC = null;
const b64Bayt = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function yaziTipleri() {
  yaziSoz ??= (async () => {
    const ince = b64Bayt(window.YAZITIPI_TR.ince), kalin = b64Bayt(window.YAZITIPI_TR.kalin);
    const doc = await PDFLib.PDFDocument.create();
    doc.registerFontkit(window.fontkit);
    const fi = await doc.embedFont(ince, { subset: true }), fk = await doc.embedFont(kalin, { subset: true });
    const onbellek = new Map();
    OLC = (t, k, boy) => { const a = (k ? 'k' : 'i') + t; let w = onbellek.get(a); if (w == null) { w = (k ? fk : fi).widthOfTextAtSize(t, 1); onbellek.set(a, w); } return w * boy; };
    try { // önizleme aynı yazı tipiyle
      for (const [v, w] of [[ince, '400'], [kalin, '700']]) { const f = new FontFace('EMDejaVu', v, { weight: w }); await f.load(); document.fonts.add(f); }
    } catch (e) { console.warn('Önizleme yazı tipi yüklenemedi', e); }
    return { ince, kalin };
  })();
  return yaziSoz;
}

// =====================================================================
// Kitaplık: kaşeler, imzalar, hazır setler (IndexedDB "kitaplik")
// =====================================================================
const yeniId = (on) => on + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function tohumlar() {
  return HAZIR_YAZILAR.map((y, i) => ({
    id: ['hazir-goruldu', 'hazir-asli', 'hazir-onay', 'hazir-kontrol', 'hazir-tahsil'][i], tur: 'kase', alt: 'yazi', ad: y, renk: 'mavi',
    yazi: y, tarih: y === 'ASLI GİBİDİR' || y === 'TAHSİL EDİLDİ', tarihElle: '', yuvarlak: false, boy: 12, zaman: i + 1, hazir: true,
  }));
}
async function kt(mod, fn) {
  const d = await evrakDB();
  return new Promise((coz, red) => {
    const tx = d.transaction('kitaplik', mod), r = fn(tx.objectStore('kitaplik'));
    tx.oncomplete = () => coz(r?.result); tx.onerror = () => red(tx.error); tx.onabort = () => red(tx.error);
  });
}
function sirala() {
  const s = { kase: 0, imza: 1, set: 2 };
  // Her listede eklenme sırası: hazır kaşeler başta, yeni kaşe, kopya, imza ve set sona eklenir
  KS.kitaplik.sort((a, b) => (s[a.tur] - s[b.tur]) || ((a.alt === 'yazi') - (b.alt === 'yazi')) || (!!b.hazir - !!a.hazir) || ((a.zaman || 0) - (b.zaman || 0)));
}
async function kitaplikYukle() {
  try {
    if (!('indexedDB' in window)) throw new Error('IndexedDB yok');
    const l = (await kt('readonly', (s) => s.getAll())) || [];
    if (!depo.al('kaseTohum', false)) {
      const yeni = tohumlar().filter((k) => !l.some((x) => x.id === k.id));
      if (yeni.length) await kt('readwrite', (s) => { yeni.forEach((k) => s.put(k)); });
      l.push(...yeni); depo.yaz('kaseTohum', true);
    }
    KS.kitaplik = l; KS.dbYok = false;
  } catch (e) {
    console.warn('Kaşe kitaplığı açılamadı; yalnızca bu oturumda tutulur', e);
    if (!KS.kitaplik.length) KS.kitaplik = tohumlar();
    KS.dbYok = true;
  }
  sirala();
}
async function kayitYaz(k) {
  const i = KS.kitaplik.findIndex((x) => x.id === k.id);
  if (i >= 0) KS.kitaplik[i] = k; else KS.kitaplik.push(k);
  sirala();
  if (!KS.dbYok) try { await kt('readwrite', (s) => s.put(k)); } catch (e) { console.warn(e); bildirim('Kitaplığa yazılamadı: ' + (e.message || e), { tur: 'hata' }); }
}
async function kayitSil(id) {
  KS.kitaplik = KS.kitaplik.filter((x) => x.id !== id);
  if (!KS.dbYok) try { await kt('readwrite', (s) => s.delete(id)); } catch (e) { console.warn(e); }
}
const bul = (id) => KS.kitaplik.find((x) => x.id === id) || null;
const liste = (tur) => KS.kitaplik.filter((x) => x.tur === tur);
const YER_ALT = { kase: 'kisi', yazi: 'yazi' };
const kaseleri = (yer) => liste('kase').filter((x) => (x.alt === 'yazi' ? 'yazi' : 'kisi') === YER_ALT[yer]);
const yerOf = (k) => (k?.alt === 'yazi' ? 'yazi' : 'kase');
// Bir yerdeki (kase / yazi) seçili kaşe; türü uymuyorsa yok sayılır
const slotKase = (a, yer) => { const k = bul(a[yer].id); return k && yerOf(k) === yer ? k : null; };
// Kitaplıkta olmayan seçimi o türün ilk kaşesine çevirir (kişi kaşesi yoksa boş kalır)
// Basılacak kaşe: seçili kaşe, bu yer için seçilen renkle (kaşenin kitaplıktaki kaydı değişmez)
const etkinKase = (a, yer) => { const k = slotKase(a, yer); return k && a[yer].renk && a[yer].renk !== k.renk ? { ...k, renk: a[yer].renk } : k; };
function kimlikDuzelt(a) { for (const yer of ['kase', 'yazi']) if (!slotKase(a, yer)) a[yer].id = kaseleri(yer)[0]?.id || null; }

// =====================================================================
// Düzen: kaşe, imza, numara ve filigranın parçaları (görünen sayfa düzlemi, pt, y aşağı)
// Parçalar: {t:'yazi', x, y (taban çizgisi), boy, kalin, metin, renk, w, saydam?, aci?}
//           {t:'kutu', x, y, w, h, cizgi, renk, r?} · {t:'resim', x, y, w, h, veri (PNG adresi)}
// =====================================================================
const iki = (n) => String(n).padStart(2, '0');
const bugun = () => { const d = new Date(); return `${iki(d.getDate())}.${iki(d.getMonth() + 1)}.${d.getFullYear()}`; };
const tarihYaz = (elle) => (elle && elle.trim()) || bugun();

function yaziKutusu(yazi, tarih, renk, { boy = 12, cizgi = 1, yuvarlak = false, enAz = 36 } = {}) {
  const w = OLC(yazi, true, boy), tb = 7.5, tw = tarih ? OLC(tarih, true, tb) : 0;
  const G = Math.max(enAz * MM, w + 8 * MM, tw + 8 * MM), H = (tarih ? 14 : 10) * MM;
  const o = [{ t: 'kutu', x: 0, y: 0, w: G, h: H, cizgi, renk, r: yuvarlak ? 2 * MM : 0 }];
  o.push({ t: 'yazi', x: (G - w) / 2, y: tarih ? 5.6 * MM : H / 2 + boy * 0.36, boy, kalin: true, metin: yazi, renk, w });
  if (tarih) o.push({ t: 'yazi', x: (G - tw) / 2, y: H - 2.6 * MM, boy: tb, kalin: true, metin: tarih, renk, w: tw });
  return { w: G, h: H, ogeler: o, uyari: [] };
}
const kaydir = (ogeler, dx, dy, s = 1) => ogeler.map((o) => {
  const n = { ...o, x: dx + o.x * s, y: dy + o.y * s };
  if (o.t === 'yazi') { n.boy = o.boy * s; n.w = o.w * s; }
  else { n.w = o.w * s; n.h = o.h * s; if (o.t === 'kutu') { n.cizgi = o.cizgi * s; n.r = (o.r || 0) * s; } }
  return n;
});

// Kişi / unvan kaşesi: çerçevesiz (isteğe bağlı çerçeve), satırlar ortalı ya da sola, isteğe bağlı logo.
// "ASLI GİBİDİR" gibi yazılar ayrı bir yazı kaşesi olarak, kendi kutusuyla istenen yere konur.
function kisiKasesi(k, { yerTutucu = false } = {}) {
  const renk = k.renk, G = (k.genislik || 62) * MM, pad = 2 * MM, yan = 1 * MM, o = [], uyari = [];
  let y = pad;
  const satirlar = (k.satirlar || []).map((s) => ({ ...s, metin: (s.yazi || '').trim() || (yerTutucu ? s.ipucu || '' : ''), tutucu: !(s.yazi || '').trim() })).filter((s) => s.metin);
  const blokH = satirlar.reduce((t, s) => t + s.boy * 1.32, 0);
  let logo = null;
  if (k.logo?.veri) { const lh = Math.min(Math.max(blokH, 8 * MM), 18 * MM); logo = { h: lh, w: Math.min(lh * (k.logo.w / k.logo.h), G * 0.38) }; logo.h = logo.w * (k.logo.h / k.logo.w); }
  const xOff = yan + (logo ? logo.w + 2 * MM : 0), ic = G - xOff - yan;
  const blokBas = y; let kucuk = 0;
  satirlar.forEach((s, i) => {
    let boy = s.boy, w = OLC(s.metin, !!s.kalin, boy);
    if (w > ic) { boy = (boy * ic) / w; w = ic; if (!s.tutucu) kucuk++; if (boy < EN_KUCUK_PT && !s.tutucu) uyari.push(`${i + 1}. satır sığmıyor (${boy.toFixed(1).replace('.', ',')} pt)`); }
    y += boy * (i ? 1.0 : 0.95);
    o.push({ t: 'yazi', x: k.hiza === 'sol' ? xOff : xOff + (ic - w) / 2, y, boy, kalin: !!s.kalin, metin: s.metin, renk, w, saydam: s.tutucu ? 0.35 : undefined });
    y += boy * 0.32;
  });
  if (logo) o.push({ t: 'resim', x: yan, y: blokBas + Math.max(0, (y - blokBas - logo.h) / 2), w: logo.w, h: logo.h, veri: boyali(k.logo.veri, renk), logo: { veri: k.logo.veri, renk } });
  let H = Math.max(y + pad * 0.7, logo ? blokBas + logo.h + pad : 0, 6 * MM);
  if (k.cerceve) o.unshift({ t: 'kutu', x: 0, y: 0, w: G, h: H, cizgi: 0.8, renk, r: 0 });
  if (kucuk && !uyari.length) uyari.push(`${kucuk} satır sığması için küçültüldü`);
  return { w: G, h: H, ogeler: o, uyari };
}
function kaseDuzeni(k, sec) {
  if (!k) return null;
  if (k.alt === 'yazi') return yaziKutusu((k.yazi || '').trim() || ' ', k.tarih ? tarihYaz(k.tarihElle) : null, k.renk, { boy: k.boy || 12, yuvarlak: !!k.yuvarlak });
  return kisiKasesi(k, sec);
}

// Belgenin bütün sayfaları (0'dan). Hangi öğenin hangi sayfaya basılacağını öğenin kendi Sayfa seçimi belirler.
const secilenler = (a, n) => Array.from({ length: n }, (_, i) => i);
// Bir şey basılacak sayfa sayısı (alt çubuk): numara ya da filigran açıksa hepsi, değilse öğelerin sayfaları
function basilacakSayi(a, n) {
  if (a.numara.acik || (a.filigran.acik && (a.filigran.yazi || '').trim())) return n;
  const sec = secilenler(a, n), k = new Set();
  for (const y of OGE_YER) if (a[y].acik && (IMZA_YER.includes(y) ? bul(a[y].id) : etkinKase(a, y))) for (const i of ogeSayfalari(a[y], sec, n) || []) k.add(i);
  return k.size;
}
function numaraMetni(N, i, sec, n) {
  const k = sec.indexOf(i);
  if (k < 0 || (N.ilkAtla && k === 0)) return null;
  let no = i + 1, top = n;
  if (N.ilkAtla && !N.ilkSay) { no--; top--; }
  const b = (+N.baslangic || 1) - 1; no += b; top += b;
  if (N.bicim === 'n') return `${no}`;
  if (N.bicim === 'nt') return `${no} / ${top}`;
  if (N.bicim === 'tire') return `- ${no} -`;
  if (N.bicim === 'ozel') return (N.kalip || '{n}').replace(/\{n\}/g, no).replace(/\{top\}/g, top);
  return `Sayfa ${no} / ${top}`;
}
// Köşeye göre mm konumundan kutunun sol üst köşesi (sayfadan taşmaz)
function yerlestir(k, w, h, W, H) {
  let x = k.yatay === 'sol' ? k.x * MM : W - k.x * MM - w, y = k.dikey === 'ust' ? k.y * MM : H - k.y * MM - h;
  x = Math.max(0, Math.min(W - w, x)); y = Math.max(0, Math.min(H - h, y));
  return { x, y };
}
// Sürüklenen kutudan konum: en yakın köşe, o köşeye mm uzaklık (0,5 mm'ye yuvarlanır)
function kutudanKonum(b, W, H) {
  const yr = (v) => Math.max(0, Math.round((v / MM) * 2) / 2);
  const sol = b.x + b.w / 2 < W / 2, ust = b.y + b.h / 2 < H / 2;
  return { yatay: sol ? 'sol' : 'sag', dikey: ust ? 'ust' : 'alt', x: yr(sol ? b.x : W - b.x - b.w), y: yr(ust ? b.y : H - b.y - b.h) };
}
const yaziMerkez = (metin, kalin, boy, cx, cy, aci) => {
  const w = OLC(metin, kalin, boy), r = (aci * Math.PI) / 180, c = boy * 0.36;
  return { x: cx - Math.cos(r) * w / 2 + Math.sin(r) * c, y: cy + Math.sin(r) * w / 2 + Math.cos(r) * c, w };
};
function filigranOgeleri(F, W, H) {
  const metin = [(F.yazi || '').trim(), F.tarih ? bugun() : ''].filter(Boolean).join('  ');
  if (!metin) return [];
  const saydam = Math.max(0.05, Math.min(0.6, (+F.saydam || 18) / 100)), renk = F.renk, w1 = OLC(metin, true, 1), o = [];
  if (F.yerlesim === 'doseme') {
    const boy = Math.max(14, Math.min(30, Math.min(W, H) / 22)), aci = 30, w = w1 * boy, adX = w + 70, adY = boy * 4.2;
    const R = Math.hypot(W, H);
    for (let sy = -R, satir = 0; sy < R * 1.5; sy += adY, satir++) {
      for (let sx = -R + (satir % 2) * adX / 2; sx < R * 1.5; sx += adX) {
        const cx = W / 2 + (sx - W / 2), cy = H / 2 + (sy - H / 2);
        if (cx < -w || cx > W + w || cy < -w || cy > H + w) continue;
        const m = yaziMerkez(metin, true, boy, cx, cy, aci);
        o.push({ t: 'yazi', x: m.x, y: m.y, boy, kalin: true, metin, renk, w: m.w, saydam, aci });
      }
    }
    return o;
  }
  const capraz = F.yerlesim !== 'yatay', aci = capraz ? (Math.atan2(H, W) * 180) / Math.PI : 0;
  const uzun = capraz ? Math.hypot(W, H) * 0.8 : W * 0.8, boy = Math.min(uzun / w1, Math.min(W, H) * (capraz ? 0.3 : 0.25));
  const m = yaziMerkez(metin, true, boy, W / 2, H / 2, aci);
  return [{ t: 'yazi', x: m.x, y: m.y, boy, kalin: true, metin, renk, w: m.w, saydam, aci }];
}

// Bir sayfanın bütün parçaları ve sürüklenebilen kutular
// Öğenin kendi sayfa seçimi: hepsi, ilki, sonuncusu ya da kendi aralığındakiler ("1, 3, 5")
const ogeAraligi = (S, n) => { const r = Bol.araliklar(S.aralik || '', n); return r && r.length ? new Set(r.flat()) : null; };
function ogeSayfalari(S, sec, n) {
  if (S.sayfa === 'ilk') return [sec[0]];
  if (S.sayfa === 'son') return [sec[sec.length - 1]];
  if (S.sayfa === 'aralik') { const k = ogeAraligi(S, n); return k ? sec.filter((i) => k.has(i)) : null; }
  return sec;
}
const sayfadaMi = (S, i, sec, n) => (S.sayfa === 'ilk' ? i === sec[0] : S.sayfa === 'son' ? i === sec[sec.length - 1] : S.sayfa === 'aralik' ? !!ogeAraligi(S, n)?.has(i) : true);
// Açı: -180 … 180 arası tam derece. Döndürülen öğe bir grup olur: ekranda ve PDF'te kutunun ortası çevresinde döner
const aciOku = (S) => { let d = Math.round(+S.aci || 0) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return d; };
const donder = (ogeler, aci, k) => (aci ? [{ t: 'grup', aci, cx: k.x + k.w / 2, cy: k.y + k.h / 2, ogeler }] : ogeler);
function sayfaOgeleri(a, { i, n, W, H }) {
  const ogeler = [], kutular = {}, sec = secilenler(a, n);
  if (!sec || !sec.includes(i)) return { ogeler, kutular };
  if (a.filigran.acik) ogeler.push(...filigranOgeleri(a.filigran, W, H));
  if (a.numara.acik) {
    const N = a.numara, metin = numaraMetni(N, i, sec, n);
    if (metin) {
      const boy = +N.boy || 9, w = OLC(metin, false, boy), e = (+N.kenar || 10) * MM;
      const x = N.yatay === 'sol' ? e : N.yatay === 'sag' ? W - e - w : (W - w) / 2;
      const y = N.dikey === 'ust' ? e + boy * 0.72 : H - e;
      ogeler.push({ t: 'yazi', x, y, boy, kalin: false, metin, renk: N.renk, w });
      kutular.numara = { x, y: y - boy * 0.72, w, h: boy };
    }
  }
  for (const yer of ['kase', 'yazi']) {
    const kk = kaseKutusu(a, yer, W, H);
    if (!kk || !sayfadaMi(a[yer], i, sec, n)) continue;
    const aci = aciOku(a[yer]);
    ogeler.push(...donder(kaydir(kk.d.ogeler, kk.x, kk.y, kk.s), aci, kk));
    kutular[yer] = { x: kk.x, y: kk.y, w: kk.w, h: kk.h, s: kk.s, aci };
  }
  for (const yer of IMZA_YER) {
    const ik = imzaKutusu(a, W, H, yer);
    if (!ik || !sayfadaMi(a[yer], i, sec, n)) continue;
    const aci = aciOku(a[yer]);
    ogeler.push(...donder([{ t: 'resim', x: ik.x, y: ik.y, w: ik.w, h: ik.h, veri: ik.im.veri }], aci, ik));
    kutular[yer] = { x: ik.x, y: ik.y, w: ik.w, h: ik.h, aci };
  }
  return { ogeler, kutular };
}
// Bir kaşenin (kase / yazi) ve imzanın sayfadaki kutusu (sayfa seçiminden bağımsız)
function kaseKutusu(a, yer, W, H) {
  const S = a[yer], k = S.acik ? etkinKase(a, yer) : null;
  if (!k) return null;
  const d = kaseDuzeni(k), s = Math.max(0.2, +S.olcek || 1), w = d.w * s, h = d.h * s, p = yerlestir(S.konum, w, h, W, H);
  return { x: p.x, y: p.y, w, h, s, d };
}
function imzaKutusu(a, W, H, yer = 'imza') {
  const S = a[yer], im = S.acik ? bul(S.id) : null;
  if (!im) return null;
  const w = (+S.genislik || 40) * MM, h = w * (im.h / im.w), p = yerlestir(S.konum, w, h, W, H);
  return { x: p.x, y: p.y, w, h, im };
}
// Yeni açılan öğeye başlangıç yeri: yazı kaşesi kişi kaşesinin üstüne (üst üste binmesin), imza kaşenin ortasına.
// Kullanıcı sonra istediği gibi taşır; bu yalnızca ilk açılışta yapılır.
const cakisir = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
function yerAc(yer) {
  const b = Belgeler.etkin, a = A(), d = b?.boyutlar?.[KS.sayfa] || b?.boyutlar?.[0];
  if (!d) return;
  const W = d.w, H = d.h, kk = kaseKutusu(a, 'kase', W, H), yk = kaseKutusu(a, 'yazi', W, H);
  const sinirla = (v, w, M) => Math.max(0, Math.min(M - w, v));
  if ((yer === 'kase' || yer === 'yazi') && kk && yk && cakisir(kk, yk)) {
    let y = kk.y - yk.h - 3 * MM;
    if (y < 0) y = kk.y + kk.h + 3 * MM;
    a.yazi.konum = kutudanKonum({ x: sinirla(kk.x + (kk.w - yk.w) / 2, yk.w, W), y: sinirla(y, yk.h, H), w: yk.w, h: yk.h }, W, H);
  }
  if (yer === 'imza') {
    const ik = imzaKutusu(a, W, H), h = kk || yk;
    if (ik && h) a.imza.konum = kutudanKonum({ x: sinirla(h.x + (h.w - ik.w) / 2, ik.w, W), y: sinirla(h.y + h.h * 0.58 - ik.h / 2, ik.h, H), w: ik.w, h: ik.h }, W, H);
  }
}

// ---- Logo boyama: logo siyah-saydam maske olarak saklanır, kaşenin rengine boyanır ----
const BOYA = new Map();
function resimYukle(src) { return new Promise((coz, red) => { const im = new Image(); im.onload = () => coz(im); im.onerror = () => red(new Error('Resim açılamadı')); im.src = src; }); }
async function boyaliHazir(veri, renk) {
  const a = renk + '|' + veri;
  if (BOYA.get(a)?.veri) return BOYA.get(a).veri;
  const im = await resimYukle(veri), c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = cssRenk(renk); g.fillRect(0, 0, c.width, c.height);
  const v = c.toDataURL('image/png'); BOYA.set(a, { veri: v }); return v;
}
function boyali(veri, renk) {
  const a = renk + '|' + veri, b = BOYA.get(a);
  if (b?.veri) return b.veri;
  if (!b) { BOYA.set(a, {}); boyaliHazir(veri, renk).then(() => { if (D.arac === 'kase') yenile({ panel: true }); }, (e) => console.warn(e)); }
  return veri; // boyanana kadar siyah
}

// =====================================================================
// SVG önizleme
// =====================================================================
const sayi = (v) => Math.round(v * 100) / 100;
function svgOgeler(ogeler) {
  return ogeler.map((o) => {
    if (o.t === 'grup') return `<g transform="rotate(${sayi(o.aci)} ${sayi(o.cx)} ${sayi(o.cy)})">${svgOgeler(o.ogeler)}</g>`;
    if (o.t === 'yazi') {
      const don = o.aci ? ` transform="rotate(${sayi(-o.aci)} ${sayi(o.x)} ${sayi(o.y)})"` : '';
      return `<text x="${sayi(o.x)}" y="${sayi(o.y)}" font-size="${sayi(o.boy)}" font-weight="${o.kalin ? 700 : 400}" fill="${cssRenk(o.renk)}"${o.saydam != null ? ` fill-opacity="${o.saydam}"` : ''} textLength="${sayi(o.w)}" lengthAdjust="spacingAndGlyphs"${don}>${esc(o.metin)}</text>`;
    }
    if (o.t === 'kutu') return `<rect x="${sayi(o.x)}" y="${sayi(o.y)}" width="${sayi(o.w)}" height="${sayi(o.h)}" rx="${sayi(o.r || 0)}" fill="none" stroke="${cssRenk(o.renk)}" stroke-width="${sayi(o.cizgi)}"/>`;
    return `<image x="${sayi(o.x)}" y="${sayi(o.y)}" width="${sayi(o.w)}" height="${sayi(o.h)}" href="${o.veri}" preserveAspectRatio="none"/>`;
  }).join('');
}
function kaseMini(k) {
  const d = kaseDuzeni(k, { yerTutucu: true }), p = 2 * MM;
  return `<svg class="ksyazi" viewBox="${sayi(-p)} ${sayi(-p)} ${sayi(d.w + 2 * p)} ${sayi(d.h + 2 * p)}" preserveAspectRatio="xMidYMid meet">${svgOgeler(d.ogeler)}</svg>`;
}

// =====================================================================
// PDF'e basma
// =====================================================================
// Görünen düzlem (u sağa, v yukarı; görünen sayfanın sol alt köşesi başlangıç) → PDF koordinatı
function donusum(r, c) {
  if (r === 90) return [0, 1, -1, 0, c.x + c.width, c.y];
  if (r === 180) return [-1, 0, 0, -1, c.x + c.width, c.y + c.height];
  if (r === 270) return [0, -1, 1, 0, c.x, c.y + c.height];
  return [1, 0, 0, 1, c.x, c.y];
}
async function basBaytlari(kaynak, a = A()) {
  const { PDFDocument, rgb, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix } = PDFLib;
  const Y = await yaziTipleri();
  const doc = await PDFDocument.load(kaynak, { updateMetadata: false });
  doc.registerFontkit(window.fontkit);
  const F = { ince: await doc.embedFont(Y.ince, { subset: true }), kalin: await doc.embedFont(Y.kalin, { subset: true }) };
  const resimler = new Map(), sayfalar = doc.getPages(), n = sayfalar.length;
  let basilan = 0;
  for (let i = 0; i < n; i++) {
    const p = sayfalar[i], r = (((p.getRotation().angle % 360) + 360) % 360), c = p.getCropBox();
    const W = r % 180 ? c.height : c.width, H = r % 180 ? c.width : c.height;
    const { ogeler } = sayfaOgeleri(a, { i, n, W, H });
    if (!ogeler.length) continue;
    basilan++;
    p.node.normalize(); // sayfanın kendi içeriği q … Q arasına alınır: önceki dönüşümler kaşeye bulaşmaz
    p.pushOperators(pushGraphicsState(), concatTransformationMatrix(...donusum(r, c)));
    const ciz = async (o) => {
      if (o.t === 'grup') { // ekranda saat yönü = PDF'te (y yukarı) eksi açı; kutunun ortası çevresinde
        const f = (-o.aci * Math.PI) / 180, co = Math.cos(f), si = Math.sin(f), px = o.cx, py = H - o.cy;
        p.pushOperators(pushGraphicsState(), concatTransformationMatrix(co, si, -si, co, px - co * px + si * py, py - si * px - co * py));
        for (const q of o.ogeler) await ciz(q);
        p.pushOperators(popGraphicsState());
        return;
      }
      const renk = o.t === 'resim' ? null : rgb(...RENK[o.renk]);
      if (o.t === 'yazi') p.drawText(o.metin, { x: o.x, y: H - o.y, size: o.boy, font: o.kalin ? F.kalin : F.ince, color: renk, opacity: o.saydam, rotate: degrees(o.aci || 0) });
      else if (o.t === 'kutu') {
        if (o.r) { const { w, h } = o, rr = o.r; p.drawSvgPath(`M ${rr} 0 H ${w - rr} Q ${w} 0 ${w} ${rr} V ${h - rr} Q ${w} ${h} ${w - rr} ${h} H ${rr} Q 0 ${h} 0 ${h - rr} V ${rr} Q 0 0 ${rr} 0 Z`, { x: o.x, y: H - o.y, borderColor: renk, borderWidth: o.cizgi }); }
        else p.drawRectangle({ x: o.x, y: H - o.y - o.h, width: o.w, height: o.h, borderColor: renk, borderWidth: o.cizgi });
      } else {
        const veri = o.logo ? await boyaliHazir(o.logo.veri, o.logo.renk) : o.veri;
        if (!resimler.has(veri)) resimler.set(veri, await doc.embedPng(veri));
        p.drawImage(resimler.get(veri), { x: o.x, y: H - o.y - o.h, width: o.w, height: o.h });
      }
    };
    for (const o of ogeler) await ciz(o);
    p.pushOperators(popGraphicsState());
  }
  return { bytes: await akisliKaydet(doc), basilan };
}

// =====================================================================
// Ekran
// =====================================================================
const anahtar = (b) => `${b.id}|${b.uygulanan}|${b.isaretler.length ? JSON.stringify(b.isaretler) + Isaret.I.kayitModu : ''}`;
const adVer = (b) => (Bol.asciiAd(SABLON_KAYIT.replace(/\{AD\}/g, b.ad.replace(/\.pdf$/i, ''))) || 'Belge_kaseli') + '.pdf';
async function kaynakBaytlari(b) {
  await duzenHazir(b);
  return b.isaretler.length ? Isaret.kayitBaytlari(b, Isaret.I.kayitModu) : b.bytes;
}
function acikDokunuslar(a = A()) {
  const d = [];
  if (a.kase.acik && slotKase(a, 'kase')) d.push('Kaşe');
  if (a.yazi.acik && slotKase(a, 'yazi')) d.push('Yazı kaşesi');
  if (a.imza.acik && bul(a.imza.id)) d.push('İmza');
  if (a.paraf.acik && bul(a.paraf.id)) d.push('Paraf');
  if (a.muhur.acik && bul(a.muhur.id)) d.push('Mühür');
  if (a.numara.acik) d.push('Sayfa numarası');
  if (a.filigran.acik && (a.filigran.yazi || '').trim()) d.push('Filigran');
  return d;
}
const imzaliMi = (b) => { if (b._imzali == null && (b.kaynak || b.bytes)) b._imzali = !!baytAra(b.kaynak || b.bytes, '/ByteRange'); return b._imzali; };

function bosEkran(baslik, metin, dugme = true) {
  $('#toolbar').innerHTML = '<h1>Ofis Dokunuşları</h1><span class="tspace"></span>';
  const c = $('#center'); c.classList.remove('vsplit');
  c.innerHTML = `<div class="bos"><div class="ic">${ic('stamp')}</div><b>${baslik}</b><span>${metin}</span>
    ${dugme ? `<div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-act="dosyaAc">${ic('file')}Dosya aç</button></div>` : ''}</div>`;
  $('#insp').innerHTML = ''; Uygulama.durum('');
}

// Yeni açılan belge temiz başlar: hiçbir dokunuş açık değil, hiçbir set seçili değil.
// Seçilen kaşe, imza, yerler ve boyutlar hatırlanır; bölüm açılınca ya da set seçilince geri gelir.
function temizBasla(b) {
  if (!b || b._ksTemiz) return;
  b._ksTemiz = true;
  const a = A();
  for (const y of Object.keys(BOLUM_AD)) a[y].acik = false;
  KS.sonSet = null;
  depo.yaz('kaseAyar', a);
}

function kaseCiz() {
  const b = Belgeler.etkin;
  Uygulama.duzen('noleft');
  if (!b) return bosEkran('Önce bir PDF açın', 'Kaşe, imza, sayfa numarası ya da filigran eklemek istediğiniz PDF dosyasını açın. Asıl dosya değişmez; kaşeli hâli yeni dosya olarak kaydedilir.');
  const c = $('#center');
  if (!b.pdf || !b.duzen || duzenEski(b) || !KS.hazir) {
    $('#toolbar').innerHTML = `<h1>Ofis Dokunuşları</h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tspace"></span>`;
    c.classList.remove('vsplit');
    c.innerHTML = `<div class="bos">${b.hata ? `<div class="ic hata">${ic('alert')}</div><b>${esc(b.hata)}</b>` : '<div class="spin"></div><b>Hazırlanıyor…</b>'}<span>${esc(b.ad)}</span></div>`;
    $('#insp').innerHTML = '';
    if (!b.hata) Promise.all([duzenHazir(b), hazirla()]).then(() => { if (b === Belgeler.etkin && D.arac === 'kase') kaseCiz(); }).catch((e) => { console.error(e); if (b === Belgeler.etkin) Uygulama.ciz(); });
    return;
  }
  KS.cizilen = null;
  temizBasla(b);
  if (KS.belgeId !== b.id) { KS.belgeId = b.id; KS.sayfa = 0; KS.geri = []; KS.ileri = []; }
  KS.sayfa = Math.min(KS.sayfa, b.sayfaSayisi - 1);
  aracCubugu(b);
  c.classList.add('vsplit');
  c.innerHTML = `<div class="kson" id="ksOn"><div class="kssahne" id="ksSahne"><canvas></canvas><svg class="ksust" id="ksUst" xmlns="http://www.w3.org/2000/svg"></svg></div>
      <div class="kuipucu">${ic('info')}<span>Kaşeleri ve imzayı ayrı ayrı sürükleyin, köşesinden büyütün, üstteki tutamaçtan döndürün · ok tuşları 1 mm · sayfa <kbd>PageUp</kbd> <kbd>PageDown</kbd></span></div></div>
    <div class="ksserit" id="ksSerit"></div>`;
  sahneOlaylari();
  panelCiz(b); durumCiz(b);
  onizlemeCiz(); seritCiz(b);
}
let hazirSoz = null;
function hazirla() {
  hazirSoz ??= (async () => {
    await yaziTipleri(); await kitaplikYukle();
    const a = goc(A(), KS.ham);
    kimlikDuzelt(a);
    gorselDuzelt(a);
    if (KS.gocYer) { await duzenHazir(Belgeler.etkin).catch(() => {}); yerAc('yazi'); KS.gocYer = false; }
    depo.yaz('kaseAyar', a);
    KS.hazir = true;
  })().catch((e) => { hazirSoz = null; throw e; });
  return hazirSoz;
}

function aracCubugu(b) {
  const sol = ic('chev').replace('<svg', '<svg style="transform:rotate(90deg)"'), sag = ic('chev').replace('<svg', '<svg style="transform:rotate(-90deg)"');
  $('#toolbar').innerHTML = `<h1>Ofis Dokunuşları</h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tsep"></span>
    <button class="tb icon" data-ks="onceki" title="Önceki sayfa (PageUp)">${sol}</button><span class="sayac num">${KS.sayfa + 1} / ${b.sayfaSayisi}</span><button class="tb icon" data-ks="sonraki" title="Sonraki sayfa (PageDown)">${sag}</button>
    <span class="tspace"></span>
    <button class="tb icon" data-ks="geri" title="Geri al (Ctrl+Z)" ${KS.geri.length ? '' : 'disabled'}>${ic('undo')}</button><button class="tb icon" data-ks="ileri" title="Yinele (Ctrl+Y)" ${KS.ileri.length ? '' : 'disabled'}>${ic('redo')}</button>`;
}

// ---- Sağ panel ----
function seg(yol, deger, secenekler, ek = '') {
  return `<div class="seg ${ek}">${secenekler.map(([v, t]) => `<button class="${String(deger) === String(v) ? 'on' : ''}" data-kss="${yol}" data-v="${esc(v)}">${t}</button>`).join('')}</div>`;
}
function renkSeg(yol, deger, renkler, yer = '') {
  return `<div class="ksrenk">${renkler.map((r) => `<button class="${deger === r ? 'on' : ''}" data-kss="${yol}" data-v="${r}"${yer ? ` data-yer="${yer}"` : ''} title="${RENK_AD[r]}"><i style="background:${cssRenk(r)}"></i><span>${RENK_AD[r]}</span></button>`).join('')}</div>`;
}
function bolum(ad, baslik, ikon, acik, icerik, ek = '') {
  return `<div class="sect ksbol ${acik ? 'acik' : ''}" data-ksbol="${ad}"><h3><label class="ksanahtar" title="${acik ? 'Kapat' : 'Aç'}"><input type="checkbox" data-ksa="${ad}.acik" ${acik ? 'checked' : ''}><span></span></label><span class="ksbas">${ic(ikon)}${baslik}</span>${ek}</h3>${acik ? `<div class="ksic">${icerik}</div>` : ''}</div>`;
}
const KOSE_AD = { 'ust-sol': 'Sol üst', 'ust-sag': 'Sağ üst', 'alt-sol': 'Sol alt', 'alt-sag': 'Sağ alt' };
const konumYaz = (k) => `${KOSE_AD[k.dikey + '-' + k.yatay]} köşe · ${k.yatay === 'sol' ? 'soldan' : 'sağdan'} ${String(k.x).replace('.', ',')} mm, ${k.dikey === 'ust' ? 'üstten' : 'alttan'} ${String(k.y).replace('.', ',')} mm`;
const mmYaz = (pt) => String(Math.round((pt / MM) * 10) / 10).replace('.', ',');

function uyariHTML(b) {
  const u = [];
  if (b.sifreli) u.push(`<div class="note warn">${ic('lock')}<span><b>Şifreli PDF'e kaşe basılamaz.</b> Şifresiz bir kopyasıyla çalışın.</span></div>`);
  if (imzaliMi(b)) u.push(`<div class="note warn">${ic('shield')}<span><b>e-İmzalı dosya:</b> kaşe eklenen dosyada imza geçerli olmaz. Asıl dosya değişmez.</span></div>`);
  if (b.isaretler.length) u.push(`<div class="note info">${ic('highlighter')}<span><b>${b.isaretler.length} işaret var:</b> kaydedilen dosyaya “${Isaret.I.kayitModu === 'gom' ? 'Sayfaya göm' : 'Düzenlenebilir'}” biçimiyle eklenir.</span></div>`);
  return u.join('');
}
// Kaşe (kişi / unvan) ve yazı kaşesi bölümleri aynı kalıpla çizilir; her birinin kendi seçimi, kutusu ve konumu vardır
function kaseBolumu(a, yer) {
  const S = a[yer], kaseler = kaseleri(yer), k = etkinKase(a, yer), d = k ? kaseDuzeni(k) : null, s = +S.olcek || 1, ek = `data-yer="${yer}"`;
  const kucuk = k && d.ogeler.filter((o) => o.t === 'yazi').some((o) => o.boy * s < EN_KUCUK_PT);
  const bos = yer === 'kase' ? 'Henüz kaşeniz yok. Adınızı, unvanınızı ve adresinizi yazarak kaşenizi tasarlayın.' : 'Kitaplıktan bir yazı kaşesi seçin ya da yenisini oluşturun.';
  return `${kaseler.length ? `<div class="kskit">${kaseler.map((x) => `<button class="kskase ${x.id === S.id ? 'on' : ''}" data-kskase="${x.id}" title="${esc(x.ad)}">${kaseMini(x.id === S.id && k ? k : x)}</button>`).join('')}</div>` : `<div class="hint" style="margin-bottom:8px">${bos}</div>`}
    <div class="ksdug kstek"><button class="btn sm" data-ks="yeniKase" ${ek} title="${yer === 'kase' ? 'Yeni kaşe tasarla' : 'Yeni yazı kaşesi'}">${ic('plus')}Yeni</button><span class="ksbosluk"></span><button class="btn sm ikon" data-ks="duzenle" ${ek} ${k ? '' : 'disabled'} title="Seçili kaşeyi düzenle">${ic('pen')}</button><button class="btn sm ikon" data-ks="cogalt" ${ek} ${k ? '' : 'disabled'} title="Kopyasını oluştur">${ic('copy')}</button><button class="btn sm ikon" data-ks="kaseSil" ${ek} ${k ? '' : 'disabled'} title="Kitaplıktan sil">${ic('trash')}</button></div>
    ${k ? `<div class="kssat"><span class="ksetk">Renk</span>${renkSeg('kaseRenk', k.renk, KASE_RENKLERI, yer)}</div>
    <div class="kssat"><span class="ksetk">Sayfa</span>${seg(`${yer}.sayfa`, S.sayfa, SAYFA_SEC)}</div>${aralikGirdisi(yer, S)}
    <div id="ksSayfa_${yer}">${sayfaNotu(yer, Belgeler.etkin)}</div>
    ${aciSatiri(yer, S)}
    <div class="hint" id="${yer === 'kase' ? 'ksKaseKonum' : 'ksYaziKonum'}">${konumYaz(S.konum)} · ${mmYaz(d.w * s)} × ${mmYaz(d.h * s)} mm${s !== 1 ? ` <button class="lnk" data-ks="gercekBoy" ${ek}>gerçek boyut</button>` : ''}</div>
    ${d.uyari.length ? `<div class="note warn ksuy">${ic('alert')}<span>${esc(d.uyari.join(' · '))}</span></div>` : ''}
    ${kucuk ? `<div class="note warn ksuy">${ic('alert')}<span><b>Kaşe çok küçük:</b> yazısı okunmayabilir. Köşesinden büyütün.</span></div>` : ''}` : ''}`;
}
const GORSEL_NOT = {
  paraf: 'İmzadan bağımsız; kendi listesi, yeri ve sayfası var.',
  muhur: 'İmza ve paraftan bağımsız. Mührünüzü beyaz kâğıda basıp fotoğrafını seçin; kâğıt saydam yapılır.',
};
const GORSEL_BOS = {
  imza: 'Henüz imza yok. Beyaz kâğıda attığınız imzanın fotoğrafını seçin ya da burada çizin.',
  paraf: 'Henüz paraf yok. Parafınızı çizin ya da kâğıda attığınız parafın fotoğrafını seçin.',
  muhur: 'Henüz mühür yok. Beyaz kâğıda bastığınız mührün yakından fotoğrafını seçin.',
};
function imzaBolumu(a, yer = 'imza') {
  const S = a[yer], imzalar = gorseller(yer), im = bul(S.id), ek = `data-yer="${yer}"`, muhur = yer === 'muhur';
  return `${yer === 'imza' ? `<div class="note info ksenot">${ic('info')}<span>Eklenen imza, paraf ve mühür birer görseldir, e-imza yerine geçmez.</span></div>` : `<div class="hint" style="margin-bottom:8px">${GORSEL_NOT[yer]}</div>`}
    ${imzalar.length ? `<div class="kskit imzalar">${imzalar.map((x) => `<button class="kskase ${x.id === S.id ? 'on' : ''}" data-ksimza="${x.id}" ${ek} title="${esc(x.ad)}"><img src="${x.veri}" alt=""><small>${esc(x.ad)}</small></button>`).join('')}</div>` : `<div class="hint" style="margin-bottom:8px">${GORSEL_BOS[yer]}</div>`}
    <div class="ksdug kstek"><button class="btn sm" data-ks="imzaFoto" ${ek} title="${muhur ? 'Mühür fotoğrafı seçin' : `${OGE_AD[yer]} fotoğrafı seçin`}">${ic('image')}Fotoğraftan</button>${muhur ? '' : `<button class="btn sm" data-ks="imzaCiz" ${ek} title="${yer === 'paraf' ? 'Parafı' : 'İmzayı'} fareyle ya da parmakla çizin">${ic('highlighter')}Çiz</button>`}<span class="ksbosluk"></span><button class="btn sm ikon" data-ks="imzaDuzenle" ${ek} ${im ? '' : 'disabled'} title="${im?.cizim ? 'Çizimi ve adı düzenle' : 'Adını ve rengini düzenle'}">${ic('pen')}</button><button class="btn sm ikon" data-ks="imzaSil" ${ek} ${im ? '' : 'disabled'} title="Kitaplıktan sil">${ic('trash')}</button></div>
    ${im ? `<div class="kssat"><span class="ksetk">Sayfa</span>${seg(`${yer}.sayfa`, S.sayfa, SAYFA_SEC)}</div>${aralikGirdisi(yer, S)}
    <div id="ksSayfa_${yer}">${sayfaNotu(yer, Belgeler.etkin)}</div>
    ${aciSatiri(yer, S)}
    <div class="hint" id="ksKonum_${yer}">${konumYaz(S.konum)} · genişlik ${String(S.genislik).replace('.', ',')} mm</div>` : ''}`;
}
function numaraBolumu(a) {
  const N = a.numara;
  const konum = ['ust', 'alt'].map((d) => ['sol', 'orta', 'sag'].map((y) => `<button class="${N.dikey === d && N.yatay === y ? 'on' : ''}" data-ksnk="${d}-${y}" title="${d === 'ust' ? 'Üst' : 'Alt'} ${y === 'sol' ? 'sol' : y === 'sag' ? 'sağ' : 'orta'}"><i></i></button>`).join('')).join('');
  return `<div class="kssat"><span class="ksetk">Biçim</span><select class="inp" data-ksa="numara.bicim">${NUMARA_BICIM.map(([v, t]) => `<option value="${v}" ${N.bicim === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    ${N.bicim === 'ozel' ? `<div class="kssat"><span class="ksetk">Kalıp</span><input class="inp mono" data-ksa="numara.kalip" value="${esc(N.kalip)}" spellcheck="false"></div><div class="hint" style="margin:-4px 0 8px">{n} sayfa numarası, {top} toplam. Ör. EK-3 / {n}</div>` : ''}
    <div class="kssat"><span class="ksetk">Yer</span><div class="ksyer">${konum}</div><span class="ksetk ksic3">Başlangıç</span><input class="inp num kskisa" type="number" min="1" step="1" data-ksa="numara.baslangic" value="${N.baslangic}"></div>
    <div class="kssat"><span class="ksetk">Kenar</span><input class="inp num kskisa" type="number" min="3" max="60" step="1" data-ksa="numara.kenar" value="${N.kenar}"><span class="muted" style="margin-left:-4px">mm</span><span class="ksetk ksic3">Boyut</span><input class="inp num kskisa" type="number" min="6" max="24" step="0.5" data-ksa="numara.boy" value="${N.boy}"><span class="muted" style="margin-left:-4px">pt</span></div>
    <div class="kssat"><span class="ksetk">Renk</span>${renkSeg('numara.renk', N.renk, ['siyah', 'mavi', 'kirmizi'])}</div>
    <label class="check"><input type="checkbox" data-ksa="numara.ilkAtla" ${N.ilkAtla ? 'checked' : ''}><span><b>İlk sayfayı atla</b><small>Kapak ya da üst yazı numarasız kalır</small></span></label>
    ${N.ilkAtla ? `<label class="check ksic2"><input type="checkbox" data-ksa="numara.ilkSay" ${N.ilkSay ? 'checked' : ''}><span><b>Atlanan sayfa da sayılsın</b><small>${N.ilkSay ? 'İkinci sayfa 2 olur' : 'İkinci sayfa 1 olur'}</small></span></label>` : ''}`;
}
function filigranBolumu(a) {
  const F = a.filigran;
  return `<div class="ksdug ksfhazir">${FILIGRAN_HAZIR.map((y) => `<button class="btn sm ${F.yazi === y ? 'on' : ''}" data-kss="filigran.yazi" data-v="${y}">${y}</button>`).join('')}</div>
    <div class="kssat"><span class="ksetk">Yazı</span><input class="inp" data-ksa="filigran.yazi" value="${esc(F.yazi)}" placeholder="Ör. Yalnızca başvuru içindir" maxlength="60"></div>
    <label class="check"><input type="checkbox" data-ksa="filigran.tarih" ${F.tarih ? 'checked' : ''}><span><b>Tarih ekle</b></span></label>
    <div class="kssat"><span class="ksetk">Yerleşim</span>${seg('filigran.yerlesim', F.yerlesim, [['capraz', 'Çapraz'], ['yatay', 'Yatay'], ['doseme', 'Döşeme']])}</div>
    <div class="kssat"><span class="ksetk">Saydamlık</span><input type="range" min="10" max="40" step="1" data-ksa="filigran.saydam" value="${F.saydam}"><b class="num" id="ksSaydam">%${F.saydam}</b></div>
    <div class="kssat"><span class="ksetk">Renk</span>${renkSeg('filigran.renk', F.renk, ['gri', 'mavi', 'kirmizi', 'siyah'])}</div>
    <div class="hint">Filigran sayfanın üstüne yarı saydam basılır. Görünür bir işarettir, kilit değildir.</div>`;
}
// Öğenin hangi sayfalara basılacağı ("İmza 40. sayfaya basılır.")
const SAYFA_SEC = [['hepsi', 'Hepsi'], ['ilk', 'İlk'], ['son', 'Son'], ['aralik', 'Aralık']];
const OGE_AD = { kase: 'Kaşe', yazi: 'Yazı kaşesi', imza: 'İmza', paraf: 'Paraf', muhur: 'Mühür' };
const aciSatiri = (yer, S) => `<div class="kssat"><span class="ksetk">Açı</span><input class="inp num kskisa ksaci" type="number" min="-180" max="180" step="1" data-ksa="${yer}.aci" value="${aciOku(S)}"><span class="muted" style="margin-left:-4px">°</span>${aciOku(S) ? `<button class="lnk" data-ks="aciSifir" data-yer="${yer}">düz yap</button>` : '<span class="muted ksaciipucu">tutamaçla da döner</span>'}</div>`;
const aralikGirdisi = (yer, S) => (S.sayfa === 'aralik' ? `<div class="kssat"><span class="ksetk"></span><input class="inp mono" data-ksa="${yer}.aralik" value="${esc(S.aralik || '')}" placeholder="Ör. 1, 3, 5 ya da 2-4" spellcheck="false" autocomplete="off"></div>` : '');
// "1, 3 ve 5. sayfalara" / "40 sayfanın her birine"
function sayfaListesi(l) {
  if (l.length === 1) return `${l[0] + 1}. sayfaya`;
  if (l.length > 6) return `${l.length} sayfanın her birine`;
  const n = l.map((i) => i + 1);
  return `${n.slice(0, -1).join(', ')} ve ${n[n.length - 1]}. sayfalara`;
}
function sayfaNotu(yer, b) {
  const a = A(), S = a[yer], ad = OGE_AD[yer];
  if (!b || !S.acik || !(IMZA_YER.includes(yer) ? bul(S.id) : etkinKase(a, yer))) return '';
  const sec = secilenler(a, b.sayfaSayisi);
  if (!sec) return '';
  const l = ogeSayfalari(S, sec, b.sayfaSayisi);
  if (!l) return `<div class="hint ksuyari">${ic('alert')}${S.aralik?.trim() ? 'Aralık geçersiz.' : 'Sayfaları yazın.'} Ör. 1, 3, 5 ya da 2-4 (en çok ${b.sayfaSayisi})</div>`;
  const nere = sayfaListesi(l);
  return `<div class="hint">${ad} ${nere} basılır.</div>`;
}
// Son getirilen ya da kaydedilen set hatırlanır: ayarlar ondan ayrılınca seti bu ayarlarla güncelleme düğmesi çıkar
// Karşılaştırma ayarın görünen etkisine göre: kapalı bölümün ayrıntıları ve "kaşenin kendi rengi" ile aynı seçilmiş renk fark sayılmaz
function ayarOzu(a) {
  const o = structuredClone(a);
  for (const yer of ['kase', 'yazi']) { const k = o[yer].acik ? slotKase(o, yer) : null; if (!k) o[yer] = { acik: false }; else o[yer].renk = o[yer].renk || k.renk; }
  for (const y of IMZA_YER) if (!(o[y].acik && bul(o[y].id))) o[y] = { acik: false };
  if (!o.numara.acik) o.numara = { acik: false };
  if (!(o.filigran.acik && (o.filigran.yazi || '').trim())) o.filigran = { acik: false };
  for (const yer of OGE_YER) if (o[yer].acik !== false && o[yer].sayfa !== 'aralik') o[yer].aralik = '';
  return JSON.stringify(o);
}
// İki ayar arasındaki farklar, kısa adlarla ("imza yeri", "kaşe rengi" …): kullanıcı hangi setten ne kadar ayrıldığını görsün
const BOLUM_AD = { kase: 'kaşe', yazi: 'yazı kaşesi', imza: 'imza', paraf: 'paraf', muhur: 'mühür', numara: 'sayfa numarası', filigran: 'filigran' };
function ayarFarklari(a, b) {
  const x = JSON.parse(ayarOzu(a)), y = JSON.parse(ayarOzu(b)), f = [], es = (p, q) => JSON.stringify(p) === JSON.stringify(q);
  for (const yer of OGE_YER) {
    const p = x[yer], q = y[yer], ad = BOLUM_AD[yer], gorsel = IMZA_YER.includes(yer);
    if (p.acik !== q.acik) { f.push(`${ad} ${p.acik ? 'açık' : 'kapalı'}`); continue; }
    if (!p.acik) continue;
    if (p.id !== q.id) f.push(`${ad} seçimi`);
    if (!gorsel && p.renk !== q.renk) f.push(`${ad} rengi`);
    if (!es(p.konum, q.konum)) f.push(`${ad} yeri`);
    if (gorsel ? p.genislik !== q.genislik : p.olcek !== q.olcek) f.push(`${ad} boyutu`);
    if ((p.aci || 0) !== (q.aci || 0)) f.push(`${ad} açısı`);
    if (p.sayfa !== q.sayfa || (p.sayfa === 'aralik' && (p.aralik || '') !== (q.aralik || ''))) f.push(`${ad} sayfası`);
  }
  for (const yer of ['numara', 'filigran']) {
    const p = x[yer], q = y[yer];
    if (p.acik !== q.acik) f.push(`${BOLUM_AD[yer]} ${p.acik ? 'açık' : 'kapalı'}`);
    else if (!es(p, q)) f.push(`${BOLUM_AD[yer]} ayarları`);
  }
  return f;
}
const farkYaz = (f) => (f.length > 3 ? `${f.slice(0, 3).join(', ')} ve ${f.length - 3} ayar daha` : f.join(', '));
function setlerHTML(a) {
  // Hiçbir dokunuş açık değilse (yeni açılan belge) hiçbir set seçili görünmez
  const setler = liste('set'), simdi = ayarOzu(a), bos = !Object.keys(BOLUM_AD).some((y) => a[y].acik);
  const esit = bos ? null : setler.find((s) => ayarOzu(setAyari(s)) === simdi);
  if (esit) KS.sonSet = esit.id; // ayarlar bir setle aynıysa üzerinde çalışılan set odur
  const son = KS.sonSet && !bos ? bul(KS.sonSet) : null;
  const degisti = !!son && !esit, fark = degisti ? ayarFarklari(a, setAyari(son)) : [];
  const bar = !degisti ? '' : `<div class="kssetgun">${ic('info')}<span>Ayarlar mevcut setten farklı: ${esc(farkYaz(fark))}</span><button class="btn primary" data-ks="setGuncelle" title="“${esc(son.ad)}” setini bu ayarlarla güncelle">Güncelle</button></div>`;
  return `<div class="sect kssetler" id="ksSetler"><h3>Hazır setler<small>tek tıkla bütün ayarlar</small></h3>
    ${setler.length ? `<div class="kssetl">${setler.map((s) => `<span class="ksset ${s === esit ? 'on' : ''} ${degisti && s === son ? 'degisti' : ''}"><button data-ksset="${s.id}" title="${degisti && s === son ? 'Ayarlar bu setten farklı · tıklarsanız setteki ayarlar gelir' : s === esit ? 'Seçili · yeniden tıklarsanız seçim kalkar, bütün dokunuşlar kapanır' : 'Ayarları getir'}">${s === esit ? ic('check') : ''}${esc(s.ad)}</button><button class="x" data-kssetsil="${s.id}" title="Seti sil">${ic('x')}</button></span>`).join('')}</div>` : '<div class="hint" style="margin:0 0 6px">Ayarları yapıp bir ad verin; sonraki dosyada tek tıkla gelir.</div>'}
    ${bar}
    ${bos ? '' : `<button class="lnk" data-ks="setKaydet">${ic('plus')}Bu ayarları ${degisti ? 'yeni ' : ''}set olarak kaydet</button>`}</div>`;
}
function panelCiz(b = Belgeler.etkin) {
  const P = $('#insp'), a = A();
  if (!P || !b) return;
  const odak = document.activeElement;
  if (odak && P.contains(odak) && odak.matches('input[type=number],input.inp:not([type]),input[type=text],input[type=range]')) return altCiz(b); // yazarken panel baştan çizilmez
  const kaydirma = P.querySelector('.scroll')?.scrollTop || 0;
  P.innerHTML = `<div class="itabs"><button class="on">${ic('stamp')}Ofis Dokunuşları</button></div><div class="scroll">
    <div class="bluyari">${uyariHTML(b)}</div>
    ${setlerHTML(a)}
    <div class="ksgrup">Kaşe ve imza<small>seçtiğiniz sayfalara</small></div>
    ${bolum('kase', 'Kaşe', 'stamp', a.kase.acik, kaseBolumu(a, 'kase'))}
    ${bolum('yazi', 'Yazı kaşesi', 'type', a.yazi.acik, kaseBolumu(a, 'yazi'))}
    ${bolum('imza', 'İmza', 'pen', a.imza.acik, imzaBolumu(a, 'imza'))}
    ${bolum('paraf', 'Paraf', 'highlighter', a.paraf.acik, imzaBolumu(a, 'paraf'))}
    ${bolum('muhur', 'Mühür', 'image', a.muhur.acik, imzaBolumu(a, 'muhur'))}
    <div class="ksgrup">Sayfa numarası ve filigran<small>her sayfaya</small></div>
    ${bolum('numara', 'Sayfa numarası', 'hash', a.numara.acik, numaraBolumu(a))}
    ${bolum('filigran', 'Filigran', 'drop', a.filigran.acik, filigranBolumu(a))}
    <div class="sect kskitap"><h3>Kitaplık</h3>
      <div class="ksdug"><button class="btn sm" data-ks="disaVer">${ic('save')}Dışa ver</button><button class="btn sm" data-ks="iceAl">${ic('upload')}İçe al</button><button class="btn sm" data-ks="temizle">${ic('trash')}Temizle</button></div>
      <div class="hint">${KS.dbYok ? '<b>Tarayıcı deposu kullanılamıyor:</b> kaşe ve imzalar yalnızca bu oturumda tutulur. ' : ''}Kaşe ve imzalarınız yalnızca bu bilgisayarda, bu tarayıcıda saklanır. Bilgisayarı başkası da kullanıyorsa kitaplığı temizleyebilirsiniz.</div></div>
  </div><div class="foot" id="ksAlt"></div>`;
  P.querySelector('.scroll').scrollTop = kaydirma;
  altCiz(b);
}
function altCiz(b = Belgeler.etkin) {
  const F = $('#ksAlt');
  if (!F || !b) return;
  const d = acikDokunuslar(), n = b.sayfaSayisi;
  const hatali = OGE_YER.some((y) => A()[y].acik && A()[y].sayfa === 'aralik' && !ogeAraligi(A()[y], n));
  const kapali = !d.length || hatali || b.sifreli;
  F.innerHTML = `<div class="meta"><span>${d.length ? esc(d.join(' · ')) : 'Hiçbir dokunuş açık değil'}</span><b class="num" title="Bir şey basılacak sayfa">${d.length && !hatali ? `${basilacakSayi(A(), n)} / ${n}` : '—'}</b></div>
    <button class="btn primary block" data-ks="kaydet" ${kapali ? 'disabled' : ''} title="Ctrl+S">${ic('stamp')}Uygula ve kaydet</button>`;
  for (const yer of OGE_YER) { const n = $(`#ksSayfa_${yer}`); if (n) n.innerHTML = sayfaNotu(yer, b); }
  const st = $('#ksSetler'); if (st) st.outerHTML = setlerHTML(A());
}
function durumCiz(b = Belgeler.etkin) {
  if (!b) return;
  const d = acikDokunuslar();
  Uygulama.durum(`<span><b>${esc(b.ad)}</b></span><span><b class="num">${b.sayfaSayisi}</b> sayfa</span><span>${d.length ? esc(d.join(' · ')) : 'Dokunuş yok'}</span><span class="num">Kayıt: ${esc(adVer(b))}</span>`);
}

// ---- Önizleme: sayfa (pdf.js) + dokunuşlar (SVG) ----
let kuyruk = Promise.resolve();
const sirayla = (fn) => (kuyruk = kuyruk.then(fn, fn));
async function onizPdf(b) {
  const a = anahtar(b), O = KS.on;
  if (O.anahtar === a && (O.kendi || O.pdf === b.pdf)) return O.pdf;
  if (O.kendi) Motor.birak(O.pdf);
  if (b.isaretler.length) KS.on = { anahtar: a, pdf: await Motor.ac(await kaynakBaytlari(b), () => null), kendi: true };
  else KS.on = { anahtar: a, pdf: b.pdf, kendi: false };
  return KS.on.pdf;
}
let cizimNo = 0;
function onizlemeCiz() { const no = ++cizimNo; return sirayla(() => (no === cizimNo ? onizlemeCizIc(no) : null)); }
async function onizlemeCizIc(no) {
  const b = Belgeler.etkin, sahne = $('#ksSahne'), alan = $('#ksOn');
  if (!b?.pdf || !sahne || !alan) return;
  const i = KS.sayfa, d = b.boyutlar[i];
  const olcek = Math.max(0.1, Math.min((alan.clientWidth - 48) / d.w, (alan.clientHeight - 56) / d.h));
  KS.olcek = olcek;
  sahne.style.width = Math.floor(d.w * olcek) + 'px'; sahne.style.height = Math.floor(d.h * olcek) + 'px';
  ustCiz();
  const dpr = devicePixelRatio || 1, a = `${anahtar(b)}|${i}|${Math.floor(d.w * olcek)}|${dpr}`;
  if (KS.cizilen === a) return;
  try {
    const pdf = await onizPdf(b), pg = await pdf.getPage(i + 1), vp = pg.getViewport({ scale: olcek * dpr });
    const tmp = document.createElement('canvas'); tmp.width = Math.round(vp.width); tmp.height = Math.round(vp.height);
    const g = tmp.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, tmp.width, tmp.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise;
    if (no !== cizimNo) return;
    const cv = sahne.querySelector('canvas'); cv.width = tmp.width; cv.height = tmp.height; cv.getContext('2d').drawImage(tmp, 0, 0);
    KS.cizilen = a;
  } catch (e) { console.warn('Kaşe önizleme', e); }
}
function ustCiz(a = KS.surukle?.ayar || A()) {
  const b = Belgeler.etkin, svg = $('#ksUst');
  if (!b?.boyutlar || !svg) return;
  const i = KS.sayfa, d = b.boyutlar[i], { ogeler, kutular } = sayfaOgeleri(a, { i, n: b.sayfaSayisi, W: d.w, H: d.h });
  svg.setAttribute('viewBox', `0 0 ${sayi(d.w)} ${sayi(d.h)}`);
  const t = 9 / KS.olcek, cz = 1.2 / KS.olcek, kol = 16 / KS.olcek;
  // Seçili kutuda üst ortada döndürme tutamağı; döndürülmüş kutunun çerçevesi de döner
  const tut = (ad, k) => {
    if (!k) return '';
    const cx = k.x + k.w / 2, cy = k.y + k.h / 2, don = k.aci ? ` transform="rotate(${sayi(k.aci)} ${sayi(cx)} ${sayi(cy)})"` : '';
    const dondur = KS.secili === ad ? `<line class="kskol" x1="${sayi(cx)}" y1="${sayi(k.y)}" x2="${sayi(cx)}" y2="${sayi(k.y - kol)}" stroke-width="${sayi(cz)}"/><circle class="ksdon" data-don="${ad}" cx="${sayi(cx)}" cy="${sayi(k.y - kol)}" r="${sayi(t / 2)}" stroke-width="${sayi(cz)}"><title>Döndür · Shift ile 15° adım</title></circle>` : '';
    return `<g class="kstut ${KS.secili === ad ? 'sec' : ''}" data-tut="${ad}"${don}><rect class="kscer" x="${sayi(k.x)}" y="${sayi(k.y)}" width="${sayi(k.w)}" height="${sayi(k.h)}" stroke-width="${sayi(cz)}" stroke-dasharray="${sayi(4 / KS.olcek)} ${sayi(3 / KS.olcek)}"/><rect class="ksboy" data-boy="${ad}" x="${sayi(k.x + k.w - t / 2)}" y="${sayi(k.y + k.h - t / 2)}" width="${sayi(t)}" height="${sayi(t)}" rx="${sayi(t / 4)}" stroke-width="${sayi(cz)}"/>${dondur}</g>`;
  };
  svg.innerHTML = svgOgeler(ogeler) + OGE_YER.filter((x) => x !== KS.secili).map((x) => tut(x, kutular[x])).join('') + tut(KS.secili, kutular[KS.secili]); // seçili kutu en üstte: üst üste binince tutulabilsin
}

// ---- Alttaki sayfa şeridi: her sayfada dokunuşlar ----
let gozcu = null;
function seritCiz(b) {
  const S = $('#ksSerit');
  if (!S) return;
  const yuk = 118;
  S.innerHTML = b.boyutlar.map((d, i) => `<button class="kskart ${i === KS.sayfa ? 'on' : ''}" data-kssayfa="${i}" title="${i + 1}. sayfa"><span class="ksk" style="width:${Math.round((d.w / d.h) * yuk)}px;height:${yuk}px">${KS.kucuk[anahtar(b) + '|' + i] ? `<img src="${KS.kucuk[anahtar(b) + '|' + i]}" alt="">` : '<i class="spin"></i>'}<svg viewBox="0 0 ${sayi(d.w)} ${sayi(d.h)}"></svg></span><small class="num">${i + 1}</small></button>`).join('');
  seritYenile();
  gozcu?.disconnect();
  gozcu = new IntersectionObserver((g) => g.forEach((e) => { if (e.isIntersecting) { gozcu.unobserve(e.target); kucukIste(b, +e.target.dataset.kssayfa); } }), { root: S, rootMargin: '0px 400px' });
  $$('.kskart', S).forEach((k) => { if (!k.querySelector('img')) gozcu.observe(k); });
  S.querySelector('.kskart.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function kucukIste(b, i) {
  const a = anahtar(b) + '|' + i;
  if (KS.kucuk[a]) return;
  kuyruga(async () => {
    if (b !== Belgeler.etkin || D.arac !== 'kase') return;
    try {
      const pdf = await onizPdf(b), pg = await pdf.getPage(i + 1), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 240 / v1.height });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: g, viewport: vp }).promise;
      KS.kucuk[a] = c.toDataURL('image/jpeg', 0.8);
      const k = $(`#ksSerit .kskart[data-kssayfa="${i}"] .ksk`);
      if (k) { k.querySelector('.spin')?.remove(); k.insertAdjacentHTML('afterbegin', `<img src="${KS.kucuk[a]}" alt="">`); }
    } catch (e) { console.warn('Kaşe küçük resim', e); }
  });
}
let seritZaman = 0;
function seritYenile() {
  cancelAnimationFrame(seritZaman);
  seritZaman = requestAnimationFrame(() => {
    const b = Belgeler.etkin, S = $('#ksSerit');
    if (!b || !S) return;
    const a = A();
    $$('.kskart', S).forEach((k) => {
      const i = +k.dataset.kssayfa, d = b.boyutlar[i];
      k.classList.toggle('on', i === KS.sayfa);
      k.querySelector('svg').innerHTML = svgOgeler(sayfaOgeleri(a, { i, n: b.sayfaSayisi, W: d.w, H: d.h }).ogeler);
    });
  });
}

// ---- Sürükleme ve boyutlandırma ----
function sahneOlaylari() {
  const svg = $('#ksUst');
  if (!svg) return;
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const b = Belgeler.etkin, boy = e.target.closest('[data-boy]'), don = e.target.closest('[data-don]'), g = e.target.closest('[data-tut]');
    if (!g || !b) return;
    e.preventDefault();
    const i = KS.sayfa, d = b.boyutlar[i], { kutular } = sayfaOgeleri(A(), { i, n: b.sayfaSayisi, W: d.w, H: d.h });
    const ne = g.dataset.tut;
    if (!kutular[ne]) return;
    KS.secili = ne;
    KS.surukle = { ne, boy: !!boy, don: !!don, x0: e.clientX, y0: e.clientY, kutu: { ...kutular[ne] }, W: d.w, H: d.h, ayar: structuredClone(A()), oynadi: false };
    svg.setPointerCapture(e.pointerId);
    ustCiz();
  });
  svg.addEventListener('pointermove', (e) => {
    const S = KS.surukle;
    if (!S) return;
    const dx = (e.clientX - S.x0) / KS.olcek, dy = (e.clientY - S.y0) / KS.olcek, k = S.kutu;
    if (Math.abs(dx) + Math.abs(dy) > 0.5) S.oynadi = true;
    const T = S.ayar = structuredClone(A());
    if (S.don) {
      // Kutunun ortasından imlece açı; tutamaç üstte olduğu için +90°. 0/90/180'e yakınsa oturur, Shift ile 15° adım
      const m = svg.getScreenCTM().inverse(), q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
      let d = (Math.atan2(q.y - (k.y + k.h / 2), q.x - (k.x + k.w / 2)) * 180) / Math.PI + 90;
      d = e.shiftKey ? Math.round(d / 15) * 15 : Math.round(d);
      const yakin = Math.round(d / 90) * 90;
      if (!e.shiftKey && Math.abs(d - yakin) <= 3) d = yakin;
      T[S.ne].aci = aciOku({ aci: d });
    } else if (!S.boy) {
      const yeni = { x: Math.max(0, Math.min(S.W - k.w, k.x + dx)), y: Math.max(0, Math.min(S.H - k.h, k.y + dy)), w: k.w, h: k.h };
      T[S.ne].konum = kutudanKonum(yeni, S.W, S.H);
    } else {
      const en = Math.max(8 * MM, Math.min(S.W - k.x, k.w + Math.max(dx, dy * (k.w / k.h)))), oran = en / k.w;
      if (IMZA_YER.includes(S.ne)) T[S.ne].genislik = Math.round(Math.max(12, Math.min(160, (en / MM))) * 2) / 2;
      else T[S.ne].olcek = Math.round(Math.max(0.3, Math.min(3, k.s * oran)) * 100) / 100;
      T[S.ne].konum = kutudanKonum({ x: k.x, y: k.y, w: en, h: k.h * oran }, S.W, S.H);
    }
    ustCiz();
  });
  const bitir = () => {
    const S = KS.surukle;
    if (!S) return;
    KS.surukle = null;
    if (S.oynadi) { nokta(); KS.ayar = S.ayar; yenile({ panel: true }); } else ustCiz();
  };
  svg.addEventListener('pointerup', bitir);
  svg.addEventListener('pointercancel', bitir);
}

// =====================================================================
// Ayar değişiklikleri, geri al
// =====================================================================
function nokta() {
  KS.geri.push(JSON.stringify(A())); if (KS.geri.length > 80) KS.geri.shift();
  KS.ileri = [];
}
function geriAl() { if (!KS.geri.length) return; KS.ileri.push(JSON.stringify(A())); KS.ayar = JSON.parse(KS.geri.pop()); yenile({ panel: true }); }
function ileriAl() { if (!KS.ileri.length) return; KS.geri.push(JSON.stringify(A())); KS.ayar = JSON.parse(KS.ileri.pop()); yenile({ panel: true }); }
function yenile({ panel = false } = {}) {
  depo.yaz('kaseAyar', A());
  const b = Belgeler.etkin;
  if (D.arac !== 'kase' || !b?.pdf || !KS.hazir) return;
  ustCiz(); seritYenile();
  if (panel) panelCiz(b); else altCiz(b);
  durumCiz(b); aracCubugu(b);
}
const yolAl = (yol) => yol.split('.').reduce((o, k) => o?.[k], A());
function yolYaz(yol, v) {
  const p = yol.split('.'), son = p.pop(), o = p.reduce((x, k) => x[k], A()), eski = o[son];
  o[son] = typeof eski === 'number' ? (Number.isFinite(+v) ? +v : eski) : typeof eski === 'boolean' ? (v === true || v === 'true') : v;
}

// =====================================================================
// Kaşe tasarla
// =====================================================================
function yeniKase(alt = 'kisi', sablon = 'mm') {
  const S = SABLON[sablon];
  return {
    id: yeniId('k'), tur: 'kase', alt, ad: '', renk: 'mavi', zaman: Date.now(),
    satirlar: S.satirlar.map(([ipucu, boy, kalin]) => ({ yazi: '', ipucu, boy, kalin: !!kalin })), hiza: 'orta', genislik: S.genislik, cerceve: false, logo: null,
    yazi: 'ASLI GİBİDİR', tarih: true, tarihElle: '', yuvarlak: false, boy: 12,
  };
}
function sonModal() { const m = $$('.modal-scrim'); return m[m.length - 1]?.querySelector('.modal'); }
async function kaseTasarla(mevcut, ilk = {}) {
  const k = mevcut ? structuredClone(mevcut) : Object.assign(yeniKase(ilk.alt || 'kisi'), ilk.ek || {});
  if (k.alt === 'kisi' && !k.satirlar?.length) k.satirlar = yeniKase().satirlar;
  delete k.ust; // eski sürümdeki "üstüne yazı kutusu": artık ayrı bir yazı kaşesi olarak konur
  const soz = pencere({
    baslik: k.alt === 'yazi' ? (mevcut ? 'Yazı kaşesini düzenle' : 'Yeni yazı kaşesi') : (mevcut ? 'Kaşeyi düzenle' : 'Yeni kaşe'), genislik: 900,
    icerik: `<div class="kstas"><div class="kstason"><div class="kstaskag" id="ksTasOn"></div><div class="hint" id="ksTasOlcu"></div><div id="ksTasUyari"></div>
      <p class="hint">Kaşe sayfaya bu ölçüde, gerçek boyutunda basılır. Kaşe yalnızca bu bilgisayarda saklanır.</p></div><div class="kstasform" id="ksTasForm"></div></div>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: null }, { yazi: 'Kaydet', birincil: true, deger: () => k }],
  });
  const m = sonModal(), form = m.querySelector('#ksTasForm');
  const onizle = () => {
    const d = kaseDuzeni(k, { yerTutucu: true }), p = 3 * MM;
    m.querySelector('#ksTasOn').innerHTML = `<svg class="ksyazi" viewBox="${sayi(-p)} ${sayi(-p)} ${sayi(d.w + 2 * p)} ${sayi(d.h + 2 * p)}" style="width:${sayi(((d.w + 2 * p) / 72) * 96 * 1.6)}px">${svgOgeler(d.ogeler)}</svg>`;
    m.querySelector('#ksTasOlcu').textContent = `${mmYaz(d.w)} × ${mmYaz(d.h)} mm`;
    m.querySelector('#ksTasUyari').innerHTML = d.uyari.length ? `<div class="note warn">${ic('alert')}<span>${esc(d.uyari.join(' · '))}</span></div>` : '';
  };
  const formCiz = () => {
    const kisi = k.alt === 'kisi';
    form.innerHTML = `${kisi ? `<div class="field"><label>Şablon <small class="muted">(satırları doldurur)</small></label><div class="ksdug">${Object.entries(SABLON).map(([v, s]) => `<button type="button" class="btn sm" data-ktsab="${v}">${s.ad}</button>`).join('')}</div></div>
      <div class="field"><label>Satırlar</label><div class="kssatirlar">${k.satirlar.map((s, i) => `<div class="kssatir"><input class="inp" data-ktsat="${i}" value="${esc(s.yazi)}" placeholder="${esc(s.ipucu || '')}"><input class="inp num" type="number" min="5" max="20" step="0.1" data-ktboy="${i}" value="${s.boy}" title="Boyut (pt)"><button type="button" class="tb icon ${s.kalin ? 'on' : ''}" data-ktkalin="${i}" title="Kalın"><b>K</b></button><button type="button" class="tb icon" data-kttasi="${i}" data-yon="-1" title="Yukarı" ${i ? '' : 'disabled'}>${ic('chev').replace('<svg', '<svg style="transform:rotate(180deg)"')}</button><button type="button" class="tb icon" data-kttasi="${i}" data-yon="1" title="Aşağı" ${i < k.satirlar.length - 1 ? '' : 'disabled'}>${ic('chev')}</button><button type="button" class="tb icon" data-ktsil="${i}" title="Satırı sil">${ic('x')}</button></div>`).join('')}</div>
        <button type="button" class="lnk" data-ktekle="1">${ic('plus')}Satır ekle</button></div>
      <div class="field kssat2"><div><label>Hizalama</label><div class="seg">${[['orta', 'Ortalı'], ['sol', 'Sola']].map(([v, t]) => `<button type="button" class="${k.hiza === v ? 'on' : ''}" data-kthiza="${v}">${t}</button>`).join('')}</div></div>
        <div><label>Genişlik</label><div class="row" style="gap:6px"><input class="inp num" type="number" min="30" max="120" step="1" data-ktgen="1" value="${k.genislik}" style="width:76px"><span class="muted">mm</span></div></div></div>
      <div class="field"><label>Logo <small class="muted">(isteğe bağlı; beyazı saydam olur, kaşe renginde basılır)</small></label><div class="row" style="gap:8px">${k.logo ? `<img class="kslogo" src="${k.logo.veri}" alt="">` : ''}<button type="button" class="btn sm" data-ktlogo="1">${ic('image')}${k.logo ? 'Değiştir' : 'Logo seç'}</button>${k.logo ? `<button type="button" class="btn sm" data-ktlogosil="1">${ic('trash')}Kaldır</button>` : ''}</div></div>
      <label class="check"><input type="checkbox" data-ktcer="1" ${k.cerceve ? 'checked' : ''}><span><b>Çerçeve</b></span></label>`
      : `<div class="field"><label>Yazı</label><input class="inp" data-ktyazi="1" value="${esc(k.yazi)}" maxlength="40"><div class="ksdug" style="margin-top:6px">${HAZIR_YAZILAR.map((y) => `<button type="button" class="btn sm ${k.yazi === y ? 'on' : ''}" data-kthazir="${esc(y)}">${y}</button>`).join('')}</div></div>
      <label class="check"><input type="checkbox" data-kttarih="1" ${k.tarih ? 'checked' : ''}><span><b>Tarih</b></span></label>
      ${k.tarih ? `<div class="kssat"><span class="ksetk">Tarih</span><input class="inp" data-kttarihelle="1" value="${esc(k.tarihElle)}" placeholder="Basıldığı gün (${bugun()})"></div>` : ''}
      <label class="check"><input type="checkbox" data-ktyuv="1" ${k.yuvarlak ? 'checked' : ''}><span><b>Yuvarlak köşe</b></span></label>`}
      <div class="field"><label>Renk</label><div class="ksrenk">${KASE_RENKLERI.map((r) => `<button type="button" class="${k.renk === r ? 'on' : ''}" data-ktrenk="${r}"><i style="background:${cssRenk(r)}"></i>${RENK_AD[r]}</button>`).join('')}</div></div>
      <div class="field"><label>Kitaplıktaki adı</label><input class="inp" data-ktad="1" value="${esc(k.ad)}" placeholder="${esc(kisi ? (k.satirlar.find((s) => s.yazi.trim())?.yazi || 'Kaşem') : k.yazi)}" maxlength="40"></div>`;
    onizle();
  };
  form.addEventListener('input', (e) => {
    const t = e.target, d = t.dataset;
    if (d.ktsat !== undefined) k.satirlar[+d.ktsat].yazi = t.value;
    else if (d.ktboy !== undefined) { const v = +t.value; if (v >= 3 && v <= 30) k.satirlar[+d.ktboy].boy = v; }
    else if (d.ktgen) { const v = +t.value; if (v >= 20 && v <= 160) k.genislik = v; }
    else if (d.ktyazi) k.yazi = t.value;
    else if (d.kttarihelle) k.tarihElle = t.value;
    else if (d.ktad) k.ad = t.value;
    else return;
    onizle();
  });
  form.addEventListener('change', (e) => {
    const t = e.target, d = t.dataset;
    if (d.ktcer) k.cerceve = t.checked;
    else if (d.kttarih) k.tarih = t.checked;
    else if (d.ktyuv) k.yuvarlak = t.checked;
    else return;
    formCiz();
  });
  form.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.ktsab) { const S = SABLON[d.ktsab], dolu = k.satirlar.filter((s) => s.yazi.trim()); k.satirlar = S.satirlar.map(([ipucu, boy, kalin], i) => ({ yazi: dolu[i]?.yazi || '', ipucu, boy, kalin: !!kalin })); k.genislik = S.genislik; }
    else if (d.ktkalin !== undefined) k.satirlar[+d.ktkalin].kalin = !k.satirlar[+d.ktkalin].kalin;
    else if (d.kttasi !== undefined) { const i = +d.kttasi, j = i + +d.yon; [k.satirlar[i], k.satirlar[j]] = [k.satirlar[j], k.satirlar[i]]; }
    else if (d.ktsil !== undefined) { k.satirlar.splice(+d.ktsil, 1); if (!k.satirlar.length) k.satirlar.push({ yazi: '', ipucu: 'Satır', boy: 8, kalin: false }); }
    else if (d.ktekle) k.satirlar.push({ yazi: '', ipucu: 'Yeni satır', boy: 7.4, kalin: false });
    else if (d.kthiza) k.hiza = d.kthiza;
    else if (d.kthazir) k.yazi = d.kthazir;
    else if (d.ktrenk) k.renk = d.ktrenk;
    else if (d.ktlogosil) k.logo = null;
    else if (d.ktlogo) { const f = await dosyaIste('image/png,image/jpeg,.png,.jpg,.jpeg'); if (!f) return; try { k.logo = await logoHazirla(f); } catch (er) { return bildirim('Logo açılamadı: ' + er.message, { tur: 'hata' }); } }
    else return;
    formCiz();
  });
  formCiz();
  const r = await soz;
  if (!r) return null;
  if (r.alt === 'kisi') {
    if (!r.satirlar.some((s) => s.yazi.trim())) { bildirim('Kaşede yazı yok: en az bir satırı doldurun.', { tur: 'hata' }); return kaseTasarla(r); }
    r.satirlar = r.satirlar.filter((s) => s.yazi.trim());
  } else if (!(r.yazi || '').trim()) { bildirim('Yazı kaşesinin yazısı boş.', { tur: 'hata' }); return kaseTasarla(r); }
  r.ad = (r.ad || '').trim() || (r.alt === 'kisi' ? r.satirlar[0].yazi.trim() : r.yazi.trim());
  r.yazi = (r.yazi || '').trim(); delete r.hazir;
  if (!mevcut) r.zaman = Date.now();
  await kayitYaz(r);
  return r;
}

// ---- Dosya seçici (tek dosya) ----
function dosyaIste(accept) {
  return new Promise((coz) => {
    $('#ksDosya')?.remove();
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.id = 'ksDosya'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { coz(inp.files[0] || null); inp.remove(); });
    inp.addEventListener('cancel', () => { coz(null); inp.remove(); });
    inp.click();
  });
}
async function dosyaResmi(f, enCok) {
  const u = URL.createObjectURL(f);
  try {
    const im = await resimYukle(u), s = Math.min(1, enCok / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * s)); c.height = Math.max(1, Math.round(im.naturalHeight * s));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(u); }
}
// Saydamlık haritasından mürekkebin sınır kutusu (kenarda pay bırakılır)
function sinirKutusu(al, W, H, esik = 40, pay = 6) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (al[y * W + x] > esik) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  return { x: Math.max(0, x0 - pay), y: Math.max(0, y0 - pay), w: Math.min(W, x1 + pay + 1) - Math.max(0, x0 - pay), h: Math.min(H, y1 + pay + 1) - Math.max(0, y0 - pay) };
}
// Logo: koyu yerler mürekkep, beyaz saydam (siyah maske; basarken kaşe rengine boyanır)
async function logoHazirla(f) {
  const c = await dosyaResmi(f, 700), W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H), al = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) { const l = 0.299 * d.data[i * 4] + 0.587 * d.data[i * 4 + 1] + 0.114 * d.data[i * 4 + 2]; al[i] = Math.max(0, Math.min(255, ((235 - l) / 175) * 255)); }
  const s = sinirKutusu(al, W, H);
  if (!s) throw new Error('resimde koyu bir şekil bulunamadı');
  const o = document.createElement('canvas'); o.width = s.w; o.height = s.h;
  const od = o.getContext('2d').createImageData(s.w, s.h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) od.data[(y * s.w + x) * 4 + 3] = al[(y + s.y) * W + x + s.x];
  o.getContext('2d').putImageData(od, 0, 0);
  return { veri: o.toDataURL('image/png'), w: s.w, h: s.h };
}

// =====================================================================
// İmza: fotoğraftan ya da çizerek
// =====================================================================
// Fotoğraf: Fotoğraftan PDF'teki "Belge" görünümüyle kâğıt beyaza, mürekkep koyuya ayrılır; kâğıt saydam olur
function imzaAyikla(c) {
  const W = c.width, H = c.height, orj = c.getContext('2d').getImageData(0, 0, W, H).data;
  const g = document.createElement('canvas'); g.width = W; g.height = H; g.getContext('2d').drawImage(c, 0, 0);
  Kenar.gorunum(g, 'belge');
  const v = g.getContext('2d').getImageData(0, 0, W, H).data, al = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) al[i] = Math.max(0, Math.min(255, ((212 - v[i * 4]) / 130) * 255));
  const s = sinirKutusu(al, W, H, 60, 8);
  return s ? { W, H, al, orj, s } : null;
}
function imzaBoya(A_, renk) {
  const { W, al, orj, s } = A_, o = document.createElement('canvas'); o.width = s.w; o.height = s.h;
  const od = o.getContext('2d').createImageData(s.w, s.h), r = renk === 'asil' ? null : RENK[renk].map((x) => Math.round(x * 255));
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const j = (y + s.y) * W + x + s.x, k = (y * s.w + x) * 4;
    if (r) { od.data[k] = r[0]; od.data[k + 1] = r[1]; od.data[k + 2] = r[2]; } else { od.data[k] = orj[j * 4] * 0.8; od.data[k + 1] = orj[j * 4 + 1] * 0.8; od.data[k + 2] = orj[j * 4 + 2] * 0.8; }
    od.data[k + 3] = al[j] < 25 ? 0 : al[j];
  }
  o.getContext('2d').putImageData(od, 0, 0);
  return kucukTuval(o, 900);
}
function kucukTuval(c, enCok) {
  if (c.width <= enCok) return c;
  const s = enCok / c.width, o = document.createElement('canvas'); o.width = enCok; o.height = Math.max(1, Math.round(c.height * s));
  const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height);
  return o;
}
let imzaHedef = 'imza'; // yeni görsel hangi bölüme (imza / paraf) gider: düğmeye basılan bölüm
async function imzaKaydet(c, ad, ek = {}, eski = null) {
  const veri = { ad: (ad || '').trim() || eski?.ad || OGE_AD[imzaHedef], veri: c.toDataURL('image/png'), w: c.width, h: c.height, ...ek };
  if (eski) { await kayitYaz({ ...eski, ...veri }); nokta(); yenile({ panel: true }); bildirim('İmza güncellendi'); return eski; }
  const k = { id: yeniId('i'), tur: 'imza', ...veri, ...(imzaHedef !== 'imza' ? { alt: imzaHedef } : {}), zaman: Date.now() };
  await kayitYaz(k);
  const yer = imzaHedef, a = A(), ilk = !a[yer].acik || !bul(a[yer].id);
  nokta(); a[yer].id = k.id; a[yer].acik = true; KS.secili = yer;
  if (ilk) yerAc(yer);
  yenile({ panel: true });
  bildirim(`${OGE_AD[yer]} kitaplığa eklendi · yalnızca bu bilgisayarda saklanır`);
  return k;
}
async function imzaFoto() {
  const f = await dosyaIste('image/*');
  if (!f) return;
  let ay;
  const muhur = imzaHedef === 'muhur';
  try { mesgul(muhur ? 'Mühür ayıklanıyor…' : 'İmza ayıklanıyor…'); ay = imzaAyikla(await dosyaResmi(f, 1600)); } catch (e) { return bildirim('Fotoğraf açılamadı: ' + e.message, { tur: 'hata' }); } finally { mesgul(); }
  if (!ay) return bildirim(muhur ? 'Fotoğrafta mühür bulunamadı. Beyaz kâğıda basılmış mührün yakından fotoğrafını seçin.' : 'Fotoğrafta imza bulunamadı. Beyaz kâğıda koyu kalemle atılmış imzanın yakından fotoğrafını seçin.', { tur: 'hata' });
  let renk = muhur ? 'asil' : 'mavi'; // mühür kendi mürekkep renginde kalsın
  const soz = pencere({
    baslik: `Fotoğraftan ${OGE_AD[imzaHedef].toLocaleLowerCase('tr')}`, genislik: 560,
    icerik: `<p class="hint" style="margin-top:0">Kâğıt saydam yapıldı, görsel kendiliğinden kırpıldı.</p><div class="ksimzaon" id="ksImzaOn"></div>
      <div class="field"><label>Renk</label><div class="ksrenk">${[['mavi', 'Mavi'], ['siyah', 'Siyah'], ['kirmizi', 'Kırmızı'], ['asil', 'Fotoğraftaki gibi']].map(([v, t]) => `<button type="button" class="${v === renk ? 'on' : ''}" data-kir="${v}">${v !== 'asil' ? `<i style="background:${cssRenk(v)}"></i>` : ''}${t}</button>`).join('')}</div></div>
      <div class="field"><label>Kitaplıktaki adı</label><input class="inp" id="ksImzaAd" value="" placeholder="${OGE_AD[imzaHedef]}" maxlength="40" autocomplete="off"></div>
      <div class="note info">${ic('info')}<span>Eklenen imza, paraf ve mühür birer görseldir, e-imza yerine geçmez. Yalnızca bu bilgisayarda saklanır.</span></div>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: null }, { yazi: 'Kaydet', birincil: true, deger: (m) => m.querySelector('#ksImzaAd').value }],
    odak: '#ksImzaAd',
  });
  const m = sonModal(), ciz = () => { m.querySelector('#ksImzaOn').innerHTML = `<img src="${imzaBoya(ay, renk).toDataURL('image/png')}" alt="">`; };
  m.addEventListener('click', (e) => { const t = e.target.closest('[data-kir]'); if (!t) return; renk = t.dataset.kir; $$('[data-kir]', m).forEach((x) => x.classList.toggle('on', x === t)); ciz(); });
  ciz();
  const ad = await soz;
  if (ad == null) return;
  return imzaKaydet(imzaBoya(ay, renk), ad);
}
async function imzaCiz(eski = null) {
  const S = eski?.cizim ? structuredClone(eski.cizim) : { cizgiler: [], renk: 'mavi', kalin: 3 };
  const paraf = (eski ? gorselYeri(eski) : imzaHedef) === 'paraf'; // başlık ve metin hangi bölüm için çizildiğini söyler
  const soz = pencere({
    baslik: eski ? (paraf ? 'Parafı düzenle' : 'İmzayı düzenle') : (paraf ? 'Paraf çiz' : 'İmza çiz'), genislik: 700,
    icerik: `<p class="hint" style="margin-top:0">Fareyle, iz paneliyle ya da dokunmatik ekranda parmağınızla ${paraf ? 'parafınızı' : 'imzanızı'} atın.</p>
      <div class="ksciz"><canvas id="ksCizTuval"></canvas><span class="kscizgi"></span></div>
      <div class="row" style="gap:10px;margin:10px 0 12px;flex-wrap:wrap"><div class="ksrenk" style="flex:none;flex-wrap:nowrap">${['mavi', 'siyah'].map((r) => `<button type="button" class="${r === S.renk ? 'on' : ''}" data-kcr="${r}"><i style="background:${cssRenk(r)}"></i>${RENK_AD[r]}</button>`).join('')}</div>
        <div class="seg" style="width:200px">${[[2, 'İnce'], [3, 'Orta'], [4.5, 'Kalın']].map(([v, t]) => `<button type="button" class="${v === S.kalin ? 'on' : ''}" data-kck="${v}">${t}</button>`).join('')}</div>
        <span class="tspace" style="flex:1"></span><button type="button" class="btn sm" data-kcgeri="1" title="Son çizgiyi geri al">${ic('undo')}Geri al</button><button type="button" class="btn sm" data-kctemizle="1">${ic('eraser')}Temizle</button></div>
      <div class="field"><label>Kitaplıktaki adı</label><input class="inp" id="ksImzaAd" value="${esc(eski?.ad || '')}" placeholder="${paraf ? 'Paraf' : 'İmza'}" maxlength="40" autocomplete="off"></div>
      <div class="note info">${ic('info')}<span>Eklenen imza, paraf ve mühür birer görseldir, e-imza yerine geçmez. Yalnızca bu bilgisayarda saklanır.</span></div>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: null }, { yazi: 'Kaydet', birincil: true, deger: (m) => m.querySelector('#ksImzaAd').value }],
  });
  const m = sonModal(), cv = m.querySelector('#ksCizTuval'), CW = 640, CH = 220, dpr = 2;
  cv.width = CW * dpr; cv.height = CH * dpr; cv.style.width = CW + 'px'; cv.style.height = CH + 'px';
  if (eski) requestAnimationFrame(() => yeniden());
  const yolCiz = (g, olc) => {
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = cssRenk(S.renk); g.lineWidth = S.kalin * olc;
    for (const c of S.cizgiler) {
      g.beginPath();
      if (c.length === 1) { g.arc(c[0][0] * olc, c[0][1] * olc, (S.kalin * olc) / 2, 0, 7); g.fillStyle = g.strokeStyle; g.fill(); continue; }
      g.moveTo(c[0][0] * olc, c[0][1] * olc);
      for (let i = 1; i < c.length - 1; i++) g.quadraticCurveTo(c[i][0] * olc, c[i][1] * olc, ((c[i][0] + c[i + 1][0]) / 2) * olc, ((c[i][1] + c[i + 1][1]) / 2) * olc);
      g.lineTo(c[c.length - 1][0] * olc, c[c.length - 1][1] * olc); g.stroke();
    }
  };
  const yeniden = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); yolCiz(g, dpr); };
  let simdiki = null;
  const nokta_ = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * CW, ((e.clientY - r.top) / r.height) * CH]; };
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); simdiki = [nokta_(e)]; S.cizgiler.push(simdiki); yeniden(); });
  cv.addEventListener('pointermove', (e) => { if (!simdiki) return; const p = nokta_(e), s = simdiki[simdiki.length - 1]; if (Math.hypot(p[0] - s[0], p[1] - s[1]) > 1.2) { simdiki.push(p); yeniden(); } });
  const bit = () => { simdiki = null; };
  cv.addEventListener('pointerup', bit); cv.addEventListener('pointercancel', bit);
  m.addEventListener('click', (e) => {
    const t = e.target.closest('[data-kcr],[data-kck],[data-kctemizle],[data-kcgeri]');
    if (!t) return;
    if (t.dataset.kcgeri) S.cizgiler.pop();
    if (t.dataset.kcr) { S.renk = t.dataset.kcr; $$('[data-kcr]', m).forEach((x) => x.classList.toggle('on', x === t)); }
    if (t.dataset.kck) { S.kalin = +t.dataset.kck; $$('[data-kck]', m).forEach((x) => x.classList.toggle('on', x === t)); }
    if (t.dataset.kctemizle) S.cizgiler = [];
    yeniden();
  });
  const ad = await soz;
  if (ad == null) return;
  if (!S.cizgiler.length) return bildirim('İmza çizilmedi.', { tur: 'bilgi' });
  // Saydam PNG: 3 kat çözünürlükte çizilir, mürekkebe göre kırpılır
  const olc = 3, c = document.createElement('canvas'); c.width = CW * olc; c.height = CH * olc;
  const g = c.getContext('2d'); yolCiz(g, olc);
  const d = g.getImageData(0, 0, c.width, c.height).data, al = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < al.length; i++) al[i] = d[i * 4 + 3];
  const s = sinirKutusu(al, c.width, c.height, 10, 12);
  const o = document.createElement('canvas'); o.width = s.w; o.height = s.h; o.getContext('2d').drawImage(c, -s.x, -s.y);
  const cizim = { renk: S.renk, kalin: S.kalin, cizgiler: S.cizgiler.map((c) => c.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])) };
  return imzaKaydet(kucukTuval(o, 900), ad, { cizim }, eski);
}
// Düzenle: çizilmiş imzada çizim açılır; fotoğraftan gelen imza, paraf ya da mühürde adı ve rengi değişir
async function imzaDuzenle(d) {
  const im = bul(A()[imzaYeri(d?.yer)].id);
  if (!im) return;
  if (im.cizim) return imzaCiz(im);
  const renkler = [['', 'Olduğu gibi'], ['mavi', 'Mavi'], ['siyah', 'Siyah'], ['kirmizi', 'Kırmızı']];
  let renk = '';
  const soz = pencere({
    baslik: { paraf: 'Parafı düzenle', muhur: 'Mührü düzenle' }[imzaYeri(d?.yer)] || 'İmzayı düzenle', genislik: 520,
    icerik: `<div class="ksimzaon" id="ksImzaOn"><img src="${im.veri}" alt=""></div>
      <div class="field"><label>Renk</label><div class="ksrenk">${renkler.map(([v, t]) => `<button type="button" class="${v === renk ? 'on' : ''}" data-kir="${v}">${v ? `<i style="background:${cssRenk(v)}"></i>` : ''}${t}</button>`).join('')}</div></div>
      <div class="field"><label>Kitaplıktaki adı</label><input class="inp" id="ksImzaAd" value="${esc(im.ad)}" placeholder="İmza" maxlength="40" autocomplete="off"></div>
      <p class="hint">Fotoğraftan eklenen görselin çizgileri değiştirilemez; gerekirse yeni bir fotoğraf seçin.</p>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: null }, { yazi: 'Kaydet', birincil: true, deger: (m) => m.querySelector('#ksImzaAd').value }],
    odak: '#ksImzaAd',
  });
  const m = sonModal(), ciz = async () => { m.querySelector('#ksImzaOn img').src = renk ? await boyaliHazir(im.veri, renk) : im.veri; };
  m.addEventListener('click', (e) => { const t = e.target.closest('[data-kir]'); if (!t) return; renk = t.dataset.kir; $$('[data-kir]', m).forEach((x) => x.classList.toggle('on', x === t)); ciz(); });
  const ad = await soz;
  if (ad == null) return;
  const yeni = { ...im, ad: ad.trim() || im.ad };
  if (renk) yeni.veri = await boyaliHazir(im.veri, renk);
  await kayitYaz(yeni); nokta(); yenile({ panel: true }); bildirim('İmza güncellendi');
}

// =====================================================================
// Kitaplık: dışa ver, içe al, temizle; hazır setler
// =====================================================================
const KITAPLIK_BICIMI = 'evrak-masasi-kase-kitapligi';
async function disaVer() {
  const kayitlar = KS.kitaplik.filter((k) => ['kase', 'imza', 'set'].includes(k.tur));
  const veri = JSON.stringify({ bicim: KITAPLIK_BICIMI, surum: 1, program: SURUM, tarih: new Date().toISOString(), kayitlar });
  const ad = await dosyaKaydet(new Blob([veri], { type: 'application/json' }), 'Evrak-Masasi-Kase-Kitapligi.evrakkase', 'evrakkase');
  if (ad) bildirim(`Kitaplık kaydedildi: ${ad} · ${liste('kase').length} kaşe, ${liste('imza').length} imza, ${liste('set').length} set`);
}
async function iceAl() {
  const f = await dosyaIste('.evrakkase,application/json');
  if (!f) return;
  let j;
  try { j = JSON.parse(await f.text()); } catch { return bildirim('Bu dosya bir kaşe kitaplığı değil.', { tur: 'hata' }); }
  if (j?.bicim !== KITAPLIK_BICIMI || !Array.isArray(j.kayitlar)) return bildirim('Bu dosya bir Evrak Masası kaşe kitaplığı değil.', { tur: 'hata' });
  const gecerli = j.kayitlar.filter((k) => k && typeof k.id === 'string' && ['kase', 'imza', 'set'].includes(k.tur) && (k.tur !== 'imza' || /^data:image\/png;base64,/.test(k.veri)) && (!k.logo || /^data:image\/png;base64,/.test(k.logo.veri)));
  for (const k of gecerli) await kayitYaz(k);
  kimlikDuzelt(A());
  yenile({ panel: true });
  bildirim(`${gecerli.length} kayıt içe alındı`);
}
async function temizle() {
  const r = await pencere({
    baslik: 'Kitaplığı temizle',
    icerik: `<p>Bu bilgisayarda kayıtlı <b>${liste('kase').filter((k) => !k.hazir).length} kaşe, ${liste('imza').length} imza ve ${liste('set').length} hazır set</b> silinir. Hazır yazı kaşeleri yeniden gelir.</p><p>Bütün dokunuşlar kapanır; sayfa numarası ve filigran ayarları da ilk hâline döner.</p><p class="hint">Önce “Dışa ver” ile yedek alabilirsiniz. Bu işlem geri alınamaz.</p>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: false }, { yazi: 'Kitaplığı temizle', tehlike: true, birincil: true, deger: true }],
  });
  if (!r) return;
  try { if (!KS.dbYok) await kt('readwrite', (s) => s.clear()); } catch (e) { console.warn(e); }
  KS.kitaplik = []; depo.yaz('kaseTohum', false);
  await kitaplikYukle();
  // Ayarlar da ilk hâline döner: bütün bölümler kapalı (sayfa numarası ve filigran dahil), set seçili değil.
  // Filigran yazısı ya da numara kalıbı bu bilgisayarda kalmasın; silinen kayıtlara dönen geri alma da olmasın.
  KS.ayar = VARSAYILAN();
  for (const y of Object.keys(BOLUM_AD)) KS.ayar[y].acik = false;
  kimlikDuzelt(KS.ayar);
  KS.sonSet = null; KS.geri = []; KS.ileri = []; KS.secili = 'kase';
  yenile({ panel: true });
  bildirim('Kitaplık temizlendi · bütün dokunuşlar kapandı, ayarlar ilk hâline döndü');
}
async function setKaydet() {
  const oneri = acikDokunuslar().join(' + ') || 'Ayarlarım';
  const ad = await pencere({
    baslik: 'Hazır set olarak kaydet',
    // Ad alanı boş açılır, önerilen ad yalnızca ipucu: yazılan ad önerinin önüne eklenmesin. Boş bırakılırsa öneri kullanılır.
    icerik: `<p>Bütün bölümlerin ayarı ve sayfa seçimi bu adla kaydedilir. Sonraki dosyada adına tıklamanız yeter.</p><div class="field"><label>Setin adı</label><input class="inp" id="ksSetAd" value="" placeholder="${esc(oneri)}" maxlength="50" autocomplete="off" spellcheck="false"></div><div class="hint">Örneğin “Müşteri dosyası” ya da “Mahkemeye sunulacak”. Boş bırakırsanız “${esc(oneri)}” adıyla kaydedilir.</div>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: null }, { yazi: 'Kaydet', birincil: true, deger: (m) => m.querySelector('#ksSetAd').value.trim() || oneri }],
    odak: '#ksSetAd',
  });
  if (!ad) return;
  const s = { id: yeniId('s'), tur: 'set', ad, ayar: structuredClone(A()), zaman: Date.now() };
  await kayitYaz(s); sonSet(s.id);
  panelCiz(); bildirim(`“${ad}” seti kaydedildi`);
}
// Kopya adı: sondaki "(kopya)" ve "(2)" gibi ekler atılır, ilk boş numara verilir
function kopyaAdi(ad, kayitlar) {
  const kok = String(ad || '').replace(/(\s*\((kopya|\d+)\))+\s*$/i, '').trim() || 'Kaşe', adlar = new Set(kayitlar.map((x) => x.ad));
  let n = 2; while (adlar.has(`${kok} (${n})`)) n++;
  return `${kok} (${n})`;
}
function sonSet(id) { KS.sonSet = id; }
async function setGuncelle() {
  const s = KS.sonSet && bul(KS.sonSet);
  if (!s) return;
  await kayitYaz({ ...s, ayar: structuredClone(A()) });
  panelCiz(); bildirim(`“${s.ad}” seti bu ayarlarla güncellendi`);
}
// Seçili sete yeniden tıklanınca seçim kalkar: belge temiz başladığı hâle döner (Ctrl+Z ile geri gelir)
function setKaldir(s) {
  nokta();
  const a = A();
  for (const y of Object.keys(BOLUM_AD)) a[y].acik = false;
  sonSet(null);
  yenile({ panel: true });
  bildirim(`“${s.ad}” seçimi kaldırıldı · bütün dokunuşlar kapandı`);
}
function setUygula(id) {
  const s = bul(id);
  if (!s) return;
  if (Object.keys(BOLUM_AD).some((y) => A()[y].acik) && ayarOzu(A()) === ayarOzu(setAyari(s))) return setKaldir(s);
  nokta();
  KS.ayar = setAyari(s); sonSet(s.id);
  for (const yer of ['kase', 'yazi']) if (!slotKase(KS.ayar, yer)) KS.ayar[yer].acik = false;
  gorselDuzelt(KS.ayar);
  yenile({ panel: true });
  bildirim(`“${s.ad}” ayarları geldi`);
}

// =====================================================================
// Uygula ve kaydet
// =====================================================================
async function sonucuAc(veri, adi) {
  const f = new File([veri], adi, { type: 'application/pdf', lastModified: Date.now() });
  D.hedefArac = 'goruntule';
  await dosyalariEkle([f]);
}
async function kaydet() {
  const b = Belgeler.etkin;
  if (!b?.pdf || !KS.hazir) return;
  if (b.sifreli) return bildirim('Şifreli PDF\'e kaşe basılamaz. Şifresiz bir kopyasıyla çalışın.', { tur: 'hata' });
  if (!acikDokunuslar().length) return bildirim('Önce bir dokunuş açın: kaşe, imza, sayfa numarası ya da filigran.', { tur: 'bilgi' });
  if (!secilenler(A(), b.sayfaSayisi)) return bildirim('Sayfa aralığı geçersiz.', { tur: 'hata' });
  let r;
  mesgul('Kaşe basılıyor…');
  const t0 = performance.now();
  try { r = await basBaytlari(await kaynakBaytlari(b)); } catch (e) { console.error(e); return bildirim('Basılamadı: ' + (e.message || e), { tur: 'hata' }); } finally { mesgul(); }
  KS.son = { bytes: r.bytes, basilan: r.basilan, sure: performance.now() - t0 };
  const ad = await dosyaKaydet(r.bytes, adVer(b), 'pdf');
  if (ad == null) return;
  bildirim(`Kaydedildi: ${ad} · ${r.basilan} sayfaya basıldı`);
  return sonucuAc(r.bytes, ad);
}

// Başka yerden açar (Başlangıç, şerit, komut paleti). bolum: o bölüm açılır; tasarla: kaşe tasarla penceresi
function ac(ayar = {}) {
  if (!Belgeler.etkin) { D.hedefArac = 'kase'; return dosyaSec(); }
  if (ayar.bolum) { temizBasla(Belgeler.etkin); const a = A(); if (!a[ayar.bolum].acik) { nokta(); a[ayar.bolum].acik = true; depo.yaz('kaseAyar', a); } }
  D.arac = 'kase';
  Uygulama.ciz();
  if (ayar.tasarla) hazirla().then(() => EYLEM.yeniKase());
  if (ayar.imzaCiz) hazirla().then(() => { imzaHedef = 'imza'; imzaCiz(); });
}

// =====================================================================
// Olaylar
// =====================================================================
function sayfaGit(i) {
  const b = Belgeler.etkin;
  if (!b?.pdf) return;
  i = Math.max(0, Math.min(b.sayfaSayisi - 1, i));
  if (i === KS.sayfa) return;
  KS.sayfa = i;
  aracCubugu(b); onizlemeCiz(); seritYenile();
  $(`#ksSerit .kskart[data-kssayfa="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}
const EYLEM = {
  kaydet, geri: geriAl, ileri: ileriAl, onceki: () => sayfaGit(KS.sayfa - 1), sonraki: () => sayfaGit(KS.sayfa + 1),
  yeniKase: async (d) => {
    const yer = d?.yer === 'yazi' ? 'yazi' : 'kase', k = await kaseTasarla(null, { alt: YER_ALT[yer] });
    if (!k) return;
    const a = A(), ilk = !a[yer].acik || !slotKase(a, yer);
    nokta(); Object.assign(a[yer], { id: k.id, acik: true, renk: null }); KS.secili = yer;
    if (ilk) yerAc(yer);
    yenile({ panel: true }); bildirim(`${yer === 'yazi' ? 'Yazı kaşesi' : 'Kaşe'} kitaplığa eklendi · yalnızca bu bilgisayarda saklanır`);
  },
  duzenle: async (d) => { const yer = d?.yer || 'kase', m = etkinKase(A(), yer); if (!m) return; const k = await kaseTasarla(m); if (k) { nokta(); A()[yer].renk = null; yenile({ panel: true }); bildirim('Kaşe güncellendi'); } },
  cogalt: async (d) => { const yer = d?.yer || 'kase', m = etkinKase(A(), yer); if (!m) return; const k = { ...structuredClone(m), id: yeniId('k'), ad: kopyaAdi(m.ad, liste('kase')), zaman: Date.now() }; delete k.hazir; await kayitYaz(k); nokta(); A()[yer].id = k.id; A()[yer].renk = null; yenile({ panel: true }); },
  kaseSil: async (d) => {
    const yer = d?.yer || 'kase', m = slotKase(A(), yer);
    if (!m || !(await pencere({ baslik: 'Kaşeyi sil', icerik: `<p><b>${esc(m.ad)}</b> kitaplıktan silinsin mi?</p>`, dugmeler: [{ yazi: 'Vazgeç', deger: false }, { yazi: 'Sil', tehlike: true, birincil: true, deger: true }] }))) return;
    await kayitSil(m.id); nokta(); A()[yer].id = kaseleri(yer)[0]?.id || null; yenile({ panel: true });
  },
  imzaFoto: (d) => { imzaHedef = imzaYeri(d?.yer); return imzaFoto(); },
  imzaCiz: (d) => { imzaHedef = imzaYeri(d?.yer) === 'paraf' ? 'paraf' : 'imza'; return imzaCiz(); },
  imzaDuzenle,
  aciSifir: (d) => { if (!OGE_YER.includes(d?.yer)) return; nokta(); A()[d.yer].aci = 0; yenile({ panel: true }); },
  imzaSil: async (d) => {
    const yer = imzaYeri(d?.yer), m = bul(A()[yer].id);
    if (!m || !(await pencere({ baslik: 'İmzayı sil', icerik: `<p><b>${esc(m.ad)}</b> kitaplıktan silinsin mi?</p>`, dugmeler: [{ yazi: 'Vazgeç', deger: false }, { yazi: 'Sil', tehlike: true, birincil: true, deger: true }] }))) return;
    await kayitSil(m.id); nokta();
    for (const y of IMZA_YER) if (A()[y].id === m.id) { A()[y].id = gorseller(y)[0]?.id || null; if (!A()[y].id) A()[y].acik = false; }
    yenile({ panel: true });
  },
  gercekBoy: (d) => { nokta(); A()[d?.yer === 'yazi' ? 'yazi' : 'kase'].olcek = 1; yenile({ panel: true }); },
  disaVer, iceAl, temizle, setKaydet, setGuncelle,
};
function olaylariKur() {
  document.addEventListener('click', (e) => {
    if (D.arac !== 'kase' || e.target.closest('.modal')) return;
    const t = e.target.closest('[data-ks],[data-kss],[data-kskase],[data-ksimza],[data-ksnk],[data-ksset],[data-kssetsil],[data-kssayfa]');
    if (!t) return;
    const d = t.dataset;
    if (d.ks) { if (!t.disabled) EYLEM[d.ks]?.(d); return; }
    if (d.kssayfa !== undefined) return sayfaGit(+d.kssayfa);
    if (d.ksset) return setUygula(d.ksset);
    if (d.kssetsil) { const s = bul(d.kssetsil); return s && pencere({ baslik: 'Seti sil', icerik: `<p><b>${esc(s.ad)}</b> seti silinsin mi?</p>`, dugmeler: [{ yazi: 'Vazgeç', deger: false }, { yazi: 'Sil', tehlike: true, birincil: true, deger: true }] }).then((r) => r && kayitSil(s.id).then(() => { if (KS.sonSet === s.id) sonSet(null); panelCiz(); })); }
    nokta();
    if (d.kss === 'kaseRenk') { const yer = d.yer || 'kase', k = slotKase(A(), yer); if (k) A()[yer].renk = d.v === k.renk ? null : d.v; }
    else if (d.kss) yolYaz(d.kss, d.v);
    else if (d.kskase) { const yer = yerOf(bul(d.kskase)), S = A()[yer]; if (S.id !== d.kskase) S.renk = null; S.id = d.kskase; S.acik = true; KS.secili = yer; }
    else if (d.ksimza) { const yer = imzaYeri(d.yer); A()[yer].id = d.ksimza; A()[yer].acik = true; KS.secili = yer; }
    else if (d.ksnk) { const [dk, yt] = d.ksnk.split('-'); A().numara.dikey = dk; A().numara.yatay = yt; }
    yenile({ panel: true });
  });
  let alindi = null;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (D.arac !== 'kase' || !t.dataset?.ksa || t.type === 'checkbox' || t.tagName === 'SELECT') return;
    if (alindi !== t) { nokta(); alindi = t; }
    yolYaz(t.dataset.ksa, t.value);
    if (t.dataset.ksa === 'filigran.saydam') { const s = $('#ksSaydam'); if (s) s.textContent = '%' + t.value; }
    yenile();
  });
  document.addEventListener('focusout', (e) => { if (e.target === alindi) alindi = null; });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (D.arac !== 'kase' || !t.dataset?.ksa) return;
    if (t.type === 'checkbox' || t.tagName === 'SELECT') {
      nokta(); yolYaz(t.dataset.ksa, t.type === 'checkbox' ? t.checked : t.value);
      const yer = /^(kase|yazi|imza|paraf|muhur)\.acik$/.exec(t.dataset.ksa)?.[1];
      if (yer && t.checked) {
        if (IMZA_YER.includes(yer) && gorselYeri(bul(A()[yer].id)) !== yer) A()[yer].id = gorseller(yer)[0]?.id || null;
        KS.secili = yer; yerAc(yer);
      }
      yenile({ panel: true });
    } else if (/\.aci$/.test(t.dataset.ksa)) {
      // Alandan çıkınca açı -180…180 aralığına oturur; "düz yap" görünür ya da kalkar
      const yer = t.dataset.ksa.split('.')[0]; A()[yer].aci = aciOku(A()[yer]);
      yenile({ panel: true });
    }
  });
}
function kaydirKonum(dx, dy) {
  const a = A(), var_ = (x) => a[x].acik && (IMZA_YER.includes(x) ? bul(a[x].id) : slotKase(a, x));
  const ne = var_(KS.secili) ? KS.secili : OGE_YER.find(var_);
  if (!ne) return;
  const k = a[ne].konum;
  nokta();
  k.x = Math.max(0, k.x + (k.yatay === 'sol' ? dx : -dx)); k.y = Math.max(0, k.y + (k.dikey === 'ust' ? dy : -dy));
  yenile({ panel: true });
}
function tus(e) {
  const b = Belgeler.etkin, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (!b?.pdf || !KS.hazir) return;
  if (ctrl && k === 's') { e.preventDefault(); return kaydet(); }
  if (ctrl && k === 'z') { e.preventDefault(); return e.shiftKey ? ileriAl() : geriAl(); }
  if (ctrl && k === 'y') { e.preventDefault(); return ileriAl(); }
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); return Goruntule.dosyaDegistir(1); }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return Goruntule.dosyaDegistir(-1); }
  if (ctrl || e.altKey) return;
  if (e.key === 'PageDown') { e.preventDefault(); return sayfaGit(KS.sayfa + 1); }
  if (e.key === 'PageUp') { e.preventDefault(); return sayfaGit(KS.sayfa - 1); }
  const adim = e.shiftKey ? 5 : 1, ok = { ArrowLeft: [-adim, 0], ArrowRight: [adim, 0], ArrowUp: [0, -adim], ArrowDown: [0, adim] }[e.key];
  if (ok) { e.preventDefault(); return kaydirKonum(...ok); }
}
function yenidenBoyutla() { if (D.arac === 'kase' && Belgeler.etkin?.pdf && KS.hazir) onizlemeCiz(); }

return { ciz: kaseCiz, olaylariKur, tus, ac, kaydet, yenidenBoyutla, KS, hazirla, basBaytlari, sayfaOgeleri, sayfalarGoc, basilacakSayi, VARSAYILAN, kaseDuzeni, secilenler, numaraMetni, kitaplikYukle, adVer, MM, VARSAYILAN, setUygula, kopyaAdi, ayarFarklari };
})();
