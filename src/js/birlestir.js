'use strict';
// Birleştir aracı: birden çok PDF'i (ve fotoğrafı) tek PDF yapar.
//  - Beyanname paketi: dosyalar adlarına ve ilk sayfalarının yazısına göre tanınır, Beyanname → Tahakkuk →
//    Dekont → Ekler → Fotoğraflar sırasına dizilir. Dosya adı belgelerden okunan VKN ve dönemle önerilir.
//  - Her dosya için yer imi eklenir (Acrobat, Edge, Mac Önizleme ve Evrak Masası'nın kenar çubuğunda görünür).
//  - Evrak Masası'nda açık ve işaretli belgeler seçili kayıt biçimiyle (Düzenlenebilir / Sayfaya göm) eklenir.
// Dosyalar yalnızca bu bilgisayarda okunur; hiçbir yere gönderilmez.

const Birlestir = (() => {
const BR = {
  ogeler: [],
  sira: depo.al('birlestirSira', 'paket'), // 'paket' | 'serbest'
  yerImi: true,
  a4: true,
  surukle: null,
  sayac: 0,
};
const SABLON = { paket: '{VKN}_{DÖNEM}_{TÜR}_Paketi', serbest: 'Birlestirilmis_{TARİH}' };
const sablon = () => depo.al('sablon.' + BR.sira, SABLON[BR.sira]);

const resimMi = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
const heicMi = (f) => /hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);

// ---- Tür tanıma ----
const TIPLER = [
  // [ad, dosya adı, ilk sayfa yazısı (büyük harf), rozet rengi]
  ['Beyanname', /beyan/i, /BEYANNAMES[İI]/, '#2563eb'],
  ['Tahakkuk', /tahakkuk/i, /TAHAKKUK F[İI]Ş/, '#7c3aed'],
  ['Dekont', /dekont|[oö]deme|makbuz/i, /DEKONT|ÖDEME BELGES[İI]|MAKBUZ/, '#15803d'],
  ['Fatura', /fatura/i, /\bFATURA\b/, '#b45309'],
];
const SIRA = { Beyanname: 0, Tahakkuk: 1, Dekont: 2, Fatura: 3, Ek: 3, 'Fotoğraf': 4 };
const RENK = { Ek: '#64748b', 'Fotoğraf': '#0891b2' };
TIPLER.forEach((t) => { RENK[t[0]] = t[3]; });

function tipBul(ad, yazi) {
  for (const t of TIPLER) if (t[1].test(ad)) return t[0];
  for (const t of TIPLER) if (t[2].test(yazi)) return t[0];
  return 'Ek';
}

const AYLAR = ['OCAK', 'ŞUBAT', 'MART', 'NİSAN', 'MAYIS', 'HAZİRAN', 'TEMMUZ', 'AĞUSTOS', 'EYLÜL', 'EKİM', 'KASIM', 'ARALIK'];
const VERGILER = [
  [/MUHTASAR VE PR[İI]M H[İI]ZMET/, 'MuhSGK'], [/MUHTASAR/, 'Muhtasar'], [/GEÇ[İI]C[İI] VERG[İI]/, 'Gecici'],
  [/KURUMLAR VERG[İI]S[İI]/, 'Kurumlar'], [/GEL[İI]R VERG[İI]S[İI]/, 'Gelir'], [/DAMGA VERG[İI]S[İI] BEYANNAMES/, 'Damga'],
  [/2 NUMARALI KATMA|KDV ?2\b/, 'KDV2'], [/KATMA DE[ĞG]ER VERG[İI]S[İI]/, 'KDV'], [/ÖZEL TÜKET[İI]M/, 'OTV'], [/KONAKLAMA VERG/, 'Konaklama'],
];
// ASCII'ye çevir (dosya adında sorun çıkmasın): "ÖRNEK TEKSTİL" → "Ornek_Tekstil"
const ascii = (s) => s.replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => ({ ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' })[c]);
const basHarf = (w) => w.charAt(0) + w.slice(1).toLocaleLowerCase('tr-TR');

// Belgenin yazısından VKN, dönem, vergi türü ve unvan
function bilgiOku(yazi) {
  const Y = yazi.toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ');
  const b = {};
  const v = Y.match(/(?:VERG[İI] K[İI]ML[İI]K (?:NO|NUMARASI)|\bVKN|T\.? ?C\.? K[İI]ML[İI]K (?:NO|NUMARASI))\s*[:.]?\s*((?:\d ?){10,11})/);
  if (v) b.vkn = v[1].replace(/\D/g, '');
  const a = Y.match(new RegExp(`\\b(${AYLAR.join('|')})\\s+(20\\d\\d)\\b`));
  const d = Y.match(/DÖNEM[İI]?\s*[:.]?\s*(\d{1,2})\s*[/.-]\s*(20\d\d)/);
  if (d && +d[1] >= 1 && +d[1] <= 12) b.donem = `${d[2]}-${String(d[1]).padStart(2, '0')}`;
  else if (a) b.donem = `${a[2]}-${String(AYLAR.indexOf(a[1]) + 1).padStart(2, '0')}`;
  for (const [re, ad] of VERGILER) if (re.test(Y)) { b.vergi = ad; break; }
  const u = Y.match(/(?:SOYADI \(UNVANI\)|UNVANI|MÜKELLEF(?:[İI]N)?(?: ADI SOYADI\/UNVANI)?)\s*[:.]?\s*([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ0-9&.]*(?: [A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ0-9&.]*)?)/);
  if (u) b.unvan = ascii(u[1].split(' ').filter((w) => /^[A-ZÇĞİÖŞÜ]{2,}$/.test(w)).map(basHarf).join('_'));
  return b;
}

// Pakette kullanılacak alanlar: Beyanname > Tahakkuk > Dekont > diğerleri
function paketBilgisi() {
  const sirali = [...BR.ogeler].filter((o) => o.bilgi).sort((x, y) => SIRA[x.tip] - SIRA[y.tip]);
  const al = (k) => sirali.find((o) => o.bilgi[k])?.bilgi[k] || '';
  const mukellef = BR.ogeler.filter((o) => ['Beyanname', 'Tahakkuk', 'Dekont'].includes(o.tip) && o.bilgi?.vkn);
  const vknler = [...new Set(mukellef.map((o) => o.bilgi.vkn))];
  const bugun = new Date(), p = (n) => String(n).padStart(2, '0');
  return { VKN: al('vkn'), DONEM: al('donem'), TUR: al('vergi'), UNVAN: al('unvan'), TARIH: `${bugun.getFullYear()}-${p(bugun.getMonth() + 1)}-${p(bugun.getDate())}`, vknler };
}
const ALANLAR = [['VKN', 'VKN'], ['DÖNEM', 'DONEM'], ['TÜR', 'TUR'], ['UNVAN', 'UNVAN'], ['TARİH', 'TARIH']];
const alanAnahtari = (ad) => ascii(ad.toLocaleUpperCase('tr-TR'));
// Şablondan dosya adı. html=true: eksik alanlar kehribar renkle gösterilir
function adUret(html = false) {
  const B = paketBilgisi();
  const eksik = [];
  let ad = sablon().replace(/\{([^}]+)\}/g, (m, k) => {
    const v = B[alanAnahtari(k)];
    if (v == null) return m; // bilinmeyen alan olduğu gibi kalır
    if (!v) { eksik.push(k); return html ? `\u0001${k}\u0002` : ''; }
    return v;
  });
  ad = ad.replace(/[\\/:*?"<>|]+/g, '-');
  if (!html) {
    ad = ad.replace(/_{2,}/g, '_').replace(/^[_\-. ]+|[_\-. ]+$/g, '') || 'Birlestirilmis';
    return { ad: ad + '.pdf', eksik };
  }
  return { ad: esc(ad).replace(/\u0001([^\u0002]*)\u0002/g, '<mark class="eksik">{$1}</mark>') + '.pdf', eksik };
}

// ---- Sayfa aralığı: "" = tüm sayfalar, "1-2, 5", "3-" ----
function aralikCoz(metin, n) {
  const s = (metin || '').trim();
  if (!s || /^t[üu]m/i.test(s)) return [...Array(n).keys()];
  const sonuc = [];
  for (const parca of s.split(/[,;]+/)) {
    const p = parca.trim();
    if (!p) continue;
    const m = p.match(/^(\d+)\s*(?:-\s*(\d*))?$/);
    if (!m) return null;
    const a = +m[1], z = m[2] === undefined ? a : m[2] === '' ? n : +m[2];
    if (a < 1 || z > n || a > z) return null;
    for (let i = a; i <= z; i++) sonuc.push(i - 1);
  }
  return sonuc.length ? sonuc : null;
}
const secilenler = (o) => (o.tur === 'foto' ? [0] : o.sayfaSayisi ? aralikCoz(o.aralik, o.sayfaSayisi) : null);

// ---- Ekleme ve inceleme ----
function ogeOlustur(f, belge = null) {
  return {
    id: ++BR.sayac, tur: resimMi(f) ? 'foto' : 'pdf', ad: f.name, boyut: f.size, dosya: f, belge,
    bytes: null, sayfaSayisi: null, aralik: '', tip: null, bilgi: null, kres: [], imzali: false, sifreli: false,
    hata: null, hazir: false, eklenme: BR.sayac,
  };
}

async function ekle(dosyalar, { belgeler = [] } = {}) {
  const hepsi = [...dosyalar];
  const heic = hepsi.filter(heicMi);
  const uygun = hepsi.filter((f) => !heicMi(f) && (pdfMi(f) || resimMi(f)));
  const yeni = [...uygun.map((f) => ogeOlustur(f)), ...belgeler.map((b) => ogeOlustur(b.dosya, b))];
  if (heic.length) Fotograf.heicUyar(heic.length);
  else if (!yeni.length) bildirim(hepsi.length ? 'Seçilenler arasında PDF ya da fotoğraf yok.' : 'Dosya seçilmedi.', { tur: 'bilgi' });
  BR.ogeler.push(...yeni);
  D.arac = 'birlestir';
  sirala();
  Uygulama.ciz();
  for (const o of yeni) await incele(o);
}

async function incele(o) {
  try {
    if (o.tur === 'foto') {
      const bm = await createImageBitmap(o.dosya);
      const c = Kenar.kucult(bm, 120);
      bm.close?.();
      o.kres = [c.toDataURL('image/jpeg', 0.8)];
      o.sayfaSayisi = 1; o.tip = 'Fotoğraf';
      o.hazir = true;
      return;
    }
    const b = o.belge;
    o.bytes = b ? (b.bytes || (b.bytes = new Uint8Array(await b.dosya.arrayBuffer()))) : new Uint8Array(await o.dosya.arrayBuffer());
    o.sifreli = baytAra(o.bytes, '/Encrypt');
    o.imzali = baytAra(o.bytes, '/ByteRange');
    let pdf;
    try { pdf = await Motor.ac(o.bytes, async () => null); }
    catch (e) {
      if (e?.name === 'PasswordException' || o.sifreli) { o.sifreli = true; o.sayfaSayisi = 0; o.tip = tipBul(o.ad, ''); o.hazir = true; return; }
      throw e;
    }
    try {
      o.sayfaSayisi = b?.duzen ? b.duzen.length : pdf.numPages;
      const yazi = [];
      for (let i = 1; i <= Math.min(2, pdf.numPages); i++) yazi.push((await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
      const metin = yazi.join(' ');
      o.tip = tipBul(o.ad, metin.toLocaleUpperCase('tr-TR'));
      o.bilgi = bilgiOku(metin);
      o.hazir = true;
      if (BR.sira === 'paket') sirala();
      yenile();
      // İlk sayfaların küçük resimleri (en çok 5)
      for (let i = 0; i < Math.min(5, pdf.numPages); i++) {
        const s = await pdf.getPage(i + 1), vp1 = s.getViewport({ scale: 1 }), vp = s.getViewport({ scale: 92 / vp1.width });
        const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await s.render({ canvasContext: g, viewport: vp }).promise;
        o.kres.push(c.toDataURL('image/jpeg', 0.8));
      }
    } finally { Motor.birak(pdf); }
    if (!b) o.bytes = null; // birleştirirken dosyadan yeniden okunur (çok dosyada bellek dolmasın)
  } catch (e) {
    console.warn(o.ad, e);
    o.hata = 'Dosya açılamadı (bozuk ya da PDF değil)';
    o.hazir = true;
  } finally { yenile(); }
}

function sirala() {
  if (BR.sira !== 'paket') return;
  BR.ogeler.sort((x, y) => (SIRA[x.tip] ?? 3) - (SIRA[y.tip] ?? 3) || x.eklenme - y.eklenme);
}

function acikBelgelerdenEkle() {
  const eklenmis = new Set(BR.ogeler.map((o) => o.belge).filter(Boolean));
  const liste = Belgeler.liste.filter((b) => !eklenmis.has(b));
  if (!liste.length) return bildirim(Belgeler.liste.length ? 'Açık belgelerin hepsi zaten listede.' : 'Açık belge yok.', { tur: 'bilgi' });
  ekle([], { belgeler: liste });
}
function buBelgeyiEkle(b = Belgeler.etkin) {
  if (!b) return;
  if (BR.ogeler.some((o) => o.belge === b)) { D.arac = 'birlestir'; return Uygulama.ciz(); }
  ekle([], { belgeler: [b] });
}

// ---- Birleştirme ----
const A4 = [595.28, 841.89], KENAR = 28.35; // 1 cm
async function fotoGom(doc, o) {
  const buf = new Uint8Array(await o.dosya.arrayBuffer());
  const yon = Fotograf.exifOku(buf).yon;
  let resim;
  if (/jpe?g/i.test(o.dosya.type || o.ad) && yon <= 1) resim = await doc.embedJpg(buf); // yeniden sıkıştırılmaz
  else { // PNG ya da yan çekilmiş fotoğraf: tarayıcı doğru yönde çizer, JPEG'e çevrilir
    const bm = await createImageBitmap(o.dosya);
    const c = Kenar.kucult(bm, 3000); bm.close?.();
    resim = await doc.embedJpg(new Uint8Array(await (await new Promise((coz) => c.toBlob(coz, 'image/jpeg', 0.9))).arrayBuffer()));
  }
  let [W, H] = BR.a4 ? (resim.width > resim.height ? [A4[1], A4[0]] : A4) : [resim.width * 0.48, resim.height * 0.48]; // 150 dpi
  const o2 = BR.a4 ? Math.min((W - 2 * KENAR) / resim.width, (H - 2 * KENAR) / resim.height) : W / resim.width;
  const s = doc.addPage([W, H]);
  s.drawImage(resim, { x: (W - resim.width * o2) / 2, y: (H - resim.height * o2) / 2, width: resim.width * o2, height: resim.height * o2 });
  return s;
}

function yerImleriYaz(doc, basliklar) {
  const { PDFName, PDFHexString, PDFNumber } = PDFLib;
  if (!basliklar.length) return;
  const ctx = doc.context, kok = ctx.nextRef(), refler = basliklar.map(() => ctx.nextRef());
  basliklar.forEach((bs, i) => {
    const d = ctx.obj({ Title: PDFHexString.fromText(bs.ad), Parent: kok, Dest: [bs.sayfa.ref, PDFName.of('Fit')] });
    if (i > 0) d.set(PDFName.of('Prev'), refler[i - 1]);
    if (i < refler.length - 1) d.set(PDFName.of('Next'), refler[i + 1]);
    ctx.assign(refler[i], d);
  });
  ctx.assign(kok, ctx.obj({ Type: 'Outlines', First: refler[0], Last: refler[refler.length - 1], Count: PDFNumber.of(refler.length) }));
  doc.catalog.set(PDFName.of('Outlines'), kok);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

async function birlestirBaytlari() {
  const { PDFDocument } = PDFLib;
  const doc = await PDFDocument.create();
  const basliklar = [];
  for (const o of kullanilacak()) {
    let ilk;
    if (o.tur === 'foto') ilk = await fotoGom(doc, o);
    else {
      const b = o.belge;
      // Açık belgedeki işaretler ve sayfa düzeni seçili kayıt biçimiyle eklenir
      const bytes = b && (b.isaretler.length || !duzenDuz(b)) ? await Isaret.kayitBaytlari(b, Isaret.I.kayitModu)
        : b ? (b.bytes || new Uint8Array(await b.dosya.arrayBuffer())) : new Uint8Array(await o.dosya.arrayBuffer());
      const kaynak = await PDFDocument.load(bytes, { updateMetadata: false });
      const sayfalar = await doc.copyPages(kaynak, secilenler(o));
      sayfalar.forEach((s) => doc.addPage(s));
      ilk = sayfalar[0];
    }
    basliklar.push({ ad: `${o.tip} · ${o.ad.replace(/\.[^.]+$/, '')}`, sayfa: ilk });
  }
  if (BR.yerImi) yerImleriYaz(doc, basliklar);
  doc.setProducer('Evrak Masası'); doc.setCreator('Evrak Masası');
  doc.setTitle(adUret().ad.replace(/\.pdf$/i, ''));
  return akisliKaydet(doc); // işaretli belgelerin işaretleri birleşik dosyada da düzenlenebilir kalsın
}

const kullanilacak = () => BR.ogeler.filter((o) => o.hazir && !o.hata && !o.sifreli && secilenler(o));
const sorunlu = () => BR.ogeler.filter((o) => o.hazir && !o.hata && !o.sifreli && o.tur === 'pdf' && !secilenler(o));

async function birlestirKaydet() {
  if (BR.ogeler.some((o) => !o.hazir)) return bildirim('Dosyalar inceleniyor, birazdan tekrar deneyin.', { tur: 'bilgi' });
  if (sorunlu().length) return bildirim('Sayfa aralığı geçersiz: ' + sorunlu().map((o) => o.ad).join(', '), { tur: 'hata' });
  const liste = kullanilacak();
  if (!liste.length) return bildirim('Birleştirilecek dosya yok.', { tur: 'bilgi' });
  let bytes;
  try {
    Uygulama.mesgul('Birleştiriliyor…');
    bytes = await birlestirBaytlari();
  } catch (e) {
    console.error(e);
    return bildirim('Birleştirilemedi: ' + (e.message || e), { tur: 'hata' });
  } finally { Uygulama.mesgul(false); }
  const ad = adUret().ad;
  const sonuc = await dosyaKaydet(bytes, ad, 'pdf');
  if (sonuc == null) return;
  bildirim(`Kaydedildi: ${sonuc} · ${liste.length} dosya, ${sayfaToplami()} sayfa`);
  // Sonuç yeni sekmede açılır; yer imleri sol panelde görünür
  const f = new File([bytes], sonuc, { type: 'application/pdf', lastModified: Date.now() });
  f._solSekme = 'yerimi';
  D.hedefArac = 'goruntule';
  await dosyalariEkle([f]);
}

const sayfaToplami = () => kullanilacak().reduce((s, o) => s + secilenler(o).length, 0);
function tahminiBoyut() {
  return kullanilacak().reduce((s, o) => s + (o.tur === 'foto' || !o.sayfaSayisi ? o.boyut : o.boyut * Math.max(0.15, secilenler(o).length / o.sayfaSayisi)), 0);
}

// ---- Çizim ----
function kartHTML(o, i) {
  const rozet = o.tip ? `<span class="rozet" style="--r:${RENK[o.tip] || RENK.Ek}">${o.tip}</span>` : '<span class="rozet bekle">inceleniyor…</span>';
  const meta = o.tur === 'foto' ? `fotoğraf · ${boyutYaz(o.boyut)}` : `${o.sayfaSayisi != null ? o.sayfaSayisi + ' sayfa · ' : ''}${boyutYaz(o.boyut)}`;
  const uyarilar = [];
  if (o.hata) uyarilar.push(['hata', 'alert', o.hata]);
  if (o.sifreli) uyarilar.push(['hata', 'lock', 'Şifreli: birleştirilemez. Önce şifresiz bir kopyasını kaydedin.']);
  if (o.imzali) uyarilar.push(['uyari', 'shield', 'e-İmzalı: birleştirince imza geçersiz olur (asıl dosya değişmez).']);
  if (o.belge?.isaretler.length) uyarilar.push(['bilgi', 'highlighter', `${o.belge.isaretler.length} işaret: “${Isaret.I.kayitModu === 'gom' ? 'Sayfaya göm' : 'Düzenlenebilir'}” olarak eklenir.`]);
  if (o.tur === 'foto') uyarilar.push(['bilgi', 'camera', 'Kenarları düzeltmek için Fotoğraftan PDF aracını kullanın.']);
  const gecersiz = o.tur === 'pdf' && o.sayfaSayisi && !secilenler(o);
  const kapali = o.hata || o.sifreli;
  return `<div class="bkart ${kapali ? 'kapali' : ''}" data-bo="${o.id}" draggable="true">
    <span class="bgrip" title="Sürükleyerek sırayı değiştirin">${ic('grip')}</span>
    <span class="bno">${i + 1}</span>
    <div class="bbilgi"><b title="${esc(o.ad)}">${esc(o.ad)}</b><small>${meta} ${rozet}</small>
      ${uyarilar.map(([t, ik, m]) => `<span class="buyari ${t}">${ic(ik)}${esc(m)}</span>`).join('')}</div>
    <div class="bres">${o.kres.map((u) => `<img src="${u}" alt="">`).join('')}</div>
    ${o.tur === 'pdf' && !kapali ? `<input class="inp baralik ${gecersiz ? 'gecersiz' : ''}" data-baralik="${o.id}" value="${esc(o.aralik)}" placeholder="Tüm sayfalar" title="Hangi sayfalar alınsın? Ör. 1-2, 5" spellcheck="false">` : '<span class="baralik bos"></span>'}
    <button class="tb icon bsil" data-bsil="${o.id}" title="Listeden çıkar">${ic('x')}</button>
  </div>`;
}

function birlestirCiz() {
  Uygulama.duzen('noleft');
  const n = BR.ogeler.length, sayfa = sayfaToplami();
  $('#toolbar').innerHTML = `<h1>Birleştir ${n ? `<small>${n} dosya · ${sayfa} sayfa</small>` : ''}</h1><span class="tsep"></span>
    <button class="tb" data-br="ekle" title="PDF ya da fotoğraf ekle">${ic('plus')}Dosya ekle</button>
    <button class="tb" data-br="acik" ${Belgeler.liste.length ? '' : 'disabled'} title="Evrak Masası'nda açık olan belgeleri ekle">${ic('layers')}Açık belgelerden${Belgeler.liste.length ? ` <small class="say">${Belgeler.liste.length}</small>` : ''}</button>
    <span class="tsep"></span>
    <button class="tb" data-br="adaGore" ${n > 1 ? '' : 'disabled'} title="Dosya adına göre sırala (Serbest sıraya geçer)">${ic('sliders')}Ada göre sırala</button>
    <span class="tspace"></span>
    ${n ? `<button class="tb danger" data-br="temizle" title="Listeyi boşalt (dosyalarınız silinmez)">${ic('trash')}Listeyi boşalt</button>` : ''}`;
  const c = $('#center');
  c.classList.remove('vsplit');
  const eski = c.querySelector('.blist')?.parentElement?.scrollTop || 0;
  c.innerHTML = n ? `<div class="bliste-kap"><div class="blist" id="blist">${BR.ogeler.map(kartHTML).join('')}<div class="bcizgi"></div></div>
      <button class="bdrop" data-br="ekle">${ic('upload')}<b>Başka dosyaları buraya bırakın</b><span>PDF ve fotoğraflar (JPG, PNG) sırayla eklenir · sürükleyerek sırayı değiştirin</span></button></div>`
    : `<div class="bos"><div class="ic">${ic('merge')}</div><b>Birleştirilecek dosyaları ekleyin</b><span>Beyanname, tahakkuk ve dekontu sürükleyip bırakın; program türlerini tanıyıp sıraya dizer.</span>
      <div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-br="ekle">${ic('plus')}Dosya ekle</button>${Belgeler.liste.length ? `<button class="btn" data-br="acik">${ic('layers')}Açık belgelerden (${Belgeler.liste.length})</button>` : ''}</div></div>`;
  c.scrollTop = eski;
  if (n) surukleKur(c.querySelector('#blist'));
  panelCiz();
  Uygulama.durum(n ? `<span><b class="num">${n}</b> dosya</span><span><b class="num">${sayfa}</b> sayfa</span><span>≈ ${boyutYaz(tahminiBoyut())}</span>` : '');
}

function panelCiz() {
  const P = $('#insp');
  if (P.contains(document.activeElement) && document.activeElement.matches('input')) { altCiz(); return; } // yazarken bozma
  const B = paketBilgisi(), on = (k) => (BR.sira === k ? 'on' : '');
  const uyarilar = [];
  if (B.vknler.length > 1) uyarilar.push(`<div class="note warn">${ic('alert')}<span><b>Paket iki farklı VKN içeriyor:</b> ${B.vknler.join(', ')}. Dosyaların aynı mükellefe ait olduğunu kontrol edin.</span></div>`);
  const imzali = BR.ogeler.filter((o) => o.imzali).length;
  if (imzali) uyarilar.push(`<div class="note warn">${ic('shield')}<span><b>${imzali} e-imzalı dosya:</b> birleştirilmiş dosyada imza geçerli olmaz. Asıl dosyalar değişmez.</span></div>`);
  const ad = adUret(true);
  P.innerHTML = `<div class="itabs"><button class="on">${ic('merge')}Birleştir</button></div><div class="scroll">
    <div class="sect"><h3>Sıra</h3>
      <button class="bsecim ${on('paket')}" data-bsira="paket">${ic('pkg')}<span><b>Beyanname paketi</b><small>Beyanname → Tahakkuk → Dekont → Ekler. Dosyalar adlarına ve içeriklerine göre tanınır.</small></span></button>
      <button class="bsecim ${on('serbest')}" data-bsira="serbest">${ic('layers')}<span><b>Serbest sıra</b><small>Eklediğiniz ya da sürüklediğiniz sırayla birleştirilir.</small></span></button></div>
    <div class="sect"><h3>Dosya adı</h3>
      <input class="inp mono" id="bSablon" value="${esc(sablon())}" spellcheck="false">
      <div class="chips bchips">${ALANLAR.map(([g]) => `<button class="token" data-balan="${g}">{${g}}</button>`).join('')}<button class="lnk" data-br="sablonSifirla" title="Önerilen şablona dön">Sıfırla</button></div>
      <label class="bklbl">Önizleme</label><div class="bonizleme mono" id="bOnizleme">${ad.ad}</div>
      <div class="hint" id="bEksik">${ad.eksik.length ? `Bulunamayan: ${ad.eksik.map((k) => `{${k}}`).join(', ')}. Şablona elle yazabilirsiniz.` : 'Alanlar belgelerin yazısından okunur (VKN, dönem, vergi türü, unvan).'}</div></div>
    <div class="sect"><h3>Seçenekler</h3>
      <label class="check"><input type="checkbox" data-bsecenek="yerImi" ${BR.yerImi ? 'checked' : ''}><span><b>Her dosya için yer imi ekle</b><small>PDF okuyucuda “Tahakkuk”, “Dekont” gibi başlıklarla gezinilir</small></span></label>
      <label class="check"><input type="checkbox" data-bsecenek="a4" ${BR.a4 ? 'checked' : ''}><span><b>Fotoğrafları A4'e sığdır</b><small>Farklı boyutlu sayfalar aynı ölçüde görünür</small></span></label></div>
    ${uyarilar.length ? `<div class="sect">${uyarilar.join('')}</div>` : ''}
  </div><div class="foot" id="bAlt"></div>`;
  altCiz();
}
function altCiz() {
  const F = $('#bAlt');
  if (!F) return;
  const n = kullanilacak().length, bekle = BR.ogeler.some((o) => !o.hazir), kotu = sorunlu().length;
  F.innerHTML = `<div class="meta"><span>Tahmini boyut</span><b>≈ ${boyutYaz(tahminiBoyut())}</b></div>
    <button class="btn primary block" data-br="kaydet" ${n && !bekle && !kotu ? '' : 'disabled'}>${ic('merge')}${bekle ? 'İnceleniyor…' : 'Birleştir ve kaydet'}</button>`;
}
// Kartlar yeniden çizilmeden küçük güncelleme (inceleme bitince)
function yenile() {
  if (D.arac !== 'birlestir') return;
  const odak = document.activeElement;
  if (odak?.dataset?.baralik) { altCiz(); return; }
  birlestirCiz();
}

// ---- Sürükle-bırak ile sıralama ----
function surukleKur(L) {
  const cizgi = L.querySelector('.bcizgi');
  let hedef = null;
  L.addEventListener('dragstart', (e) => {
    const k = e.target.closest?.('.bkart');
    if (!k || e.target.closest('input')) { e.preventDefault?.(); return; }
    BR.surukle = +k.dataset.bo;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'evrak-birlestir');
    requestAnimationFrame(() => k.classList.add('tasiniyor'));
  });
  L.addEventListener('dragover', (e) => {
    if (BR.surukle == null) return;
    e.preventDefault();
    const kartlar = $$('.bkart', L);
    let i = kartlar.findIndex((k) => { const r = k.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (i < 0) i = kartlar.length;
    hedef = i;
    const lr = L.getBoundingClientRect();
    const r = (kartlar[i] || kartlar[kartlar.length - 1]).getBoundingClientRect();
    const y = (kartlar[i] ? r.top - 6 : r.bottom + 5) - lr.top;
    cizgi.style.cssText = `display:block;top:${y}px`;
  });
  L.addEventListener('drop', (e) => {
    if (BR.surukle == null) return;
    e.preventDefault(); e.stopPropagation();
    tasi(BR.surukle, hedef);
    BR.surukle = null;
  });
  L.addEventListener('dragend', () => { BR.surukle = null; cizgi.style.display = 'none'; $$('.tasiniyor', L).forEach((x) => x.classList.remove('tasiniyor')); });
}
function tasi(id, hedef) {
  const i = BR.ogeler.findIndex((o) => o.id === id);
  if (i < 0 || hedef == null) return;
  const [o] = BR.ogeler.splice(i, 1);
  BR.ogeler.splice(hedef > i ? hedef - 1 : hedef, 0, o);
  if (BR.sira === 'paket') { BR.sira = 'serbest'; depo.yaz('birlestirSira', 'serbest'); bildirim('Sıra elle değişti: “Serbest sıra”ya geçildi', { tur: 'bilgi' }); }
  birlestirCiz();
}

// ---- Olaylar ----
function dosyaSecici() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = 'application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png,.heic,.heif';
  inp.id = 'birlestirGirdi'; inp.style.display = 'none';
  document.getElementById(inp.id)?.remove();
  document.body.appendChild(inp);
  inp.addEventListener('change', () => { ekle([...inp.files]); inp.remove(); });
  inp.click();
}
const EYLEM = {
  ekle: dosyaSecici, acik: acikBelgelerdenEkle, kaydet: birlestirKaydet,
  adaGore: () => { BR.sira = 'serbest'; depo.yaz('birlestirSira', 'serbest'); BR.ogeler.sort((x, y) => siralayici.compare(x.ad, y.ad)); birlestirCiz(); },
  temizle: () => { BR.ogeler = []; birlestirCiz(); },
  sablonSifirla: () => { depo.yaz('sablon.' + BR.sira, SABLON[BR.sira]); panelCiz(); },
};
function olaylariKur() {
  document.addEventListener('click', (e) => {
    if (D.arac !== 'birlestir' || e.target.closest('.modal')) return;
    const t = e.target.closest('[data-br],[data-bsil],[data-bsira],[data-balan]');
    if (!t) return;
    const d = t.dataset;
    if (d.br) { if (!t.disabled) EYLEM[d.br]?.(); return; }
    if (d.bsil) { BR.ogeler = BR.ogeler.filter((o) => o.id !== +d.bsil); return birlestirCiz(); }
    if (d.bsira) { BR.sira = d.bsira; depo.yaz('birlestirSira', BR.sira); sirala(); return birlestirCiz(); }
    if (d.balan) { // şablona alan ekle (imlecin olduğu yere)
      const inp = $('#bSablon'), s = inp.selectionStart ?? inp.value.length;
      inp.value = inp.value.slice(0, s) + `{${d.balan}}` + inp.value.slice(inp.selectionEnd ?? s);
      depo.yaz('sablon.' + BR.sira, inp.value); panelCiz();
    }
  });
  document.addEventListener('input', (e) => {
    if (D.arac !== 'birlestir') return;
    const t = e.target;
    if (t.id === 'bSablon') {
      depo.yaz('sablon.' + BR.sira, t.value);
      const a = adUret(true);
      $('#bOnizleme').innerHTML = a.ad;
      $('#bEksik').textContent = a.eksik.length ? `Bulunamayan: ${a.eksik.map((k) => `{${k}}`).join(', ')}. Şablona elle yazabilirsiniz.` : 'Alanlar belgelerin yazısından okunur (VKN, dönem, vergi türü, unvan).';
    }
    if (t.dataset.baralik) {
      const o = BR.ogeler.find((x) => x.id === +t.dataset.baralik);
      if (!o) return;
      o.aralik = t.value;
      t.classList.toggle('gecersiz', !secilenler(o));
      $('#toolbar h1 small') && ($('#toolbar h1 small').textContent = `${BR.ogeler.length} dosya · ${sayfaToplami()} sayfa`);
      altCiz();
    }
  });
  document.addEventListener('change', (e) => {
    if (D.arac !== 'birlestir') return;
    const t = e.target;
    if (t.dataset.bsecenek) { BR[t.dataset.bsecenek] = t.checked; altCiz(); }
    if (t.dataset.baralik) birlestirCiz();
  });
}
function tus(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); birlestirKaydet(); }
}

return { ciz: birlestirCiz, ekle, olaylariKur, tus, acikBelgelerdenEkle, buBelgeyiEkle, BR, bilgiOku, tipBul, aralikCoz, adUret, resimMi, heicMi };
})();
