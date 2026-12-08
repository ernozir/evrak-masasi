'use strict';
// Açık belgeler: dosya/klasör açma, sürükle-bırak, belge yükleme ve küçük resimler.
// Dosyalar yalnızca bu bilgisayarda, tarayıcının belleğinde okunur; hiçbir yere gönderilmez.

const Belgeler = {
  liste: [],      // {id, ad, yol, boyut, dosya, bytes, pdf, boyutlar, kapak, kucukler, metinler, isaretler, digerNotlar, degisti, ...}
  etkin: null,
  klasor: null,   // açılan klasörün adı (şeritte gösterilir)
};
let belgeSayaci = 0;

function belgeOlustur(dosya) {
  return {
    id: ++belgeSayaci, ad: dosya.name, yol: dosya.webkitRelativePath || dosya._yol || dosya.name, boyut: dosya.size, dosya,
    bytes: null, pdf: null, sayfaSayisi: null, boyutlar: null, kapak: null, kucukler: [], metinler: [],
    isaretler: [], digerNotlar: null, degisti: false, sifreli: false, hata: null, geriAl: [], ileriAl: [], yukleniyor: null,
    // Sayfa düzeni (Sayfalar aracı): kaynak = ilk açılıştaki baytlar (işaretler ayıklanmış),
    // duzen = [{k: kaynaktaki sayfa, r: ek dönüş}], uygulanan = bytes/pdf'in hangi düzene göre kurulduğu.
    kaynak: null, duzen: null, uygulanan: null, kboyut: null, kres: [], bos: {},
    // Yer imleri (PDF'in içindekiler bölümü): null = henüz okunmadı. solSekme: sol panelde açık sekme
    anahat: null, solSekme: dosya._solSekme || null,
  };
}

const pdfMi = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

// files: File listesi. secenek.klasor: klasör adı; secenek.degistir: mevcut listeyi değiştir.
async function dosyalariEkle(files, { klasor = null, degistir = false, klasorTutamac = null } = {}) {
  const hepsi = [...files];
  const pdfler = hepsi.filter(pdfMi).sort((a, b) => siralayici.compare(a.webkitRelativePath || a._yol || a.name, b.webkitRelativePath || b._yol || b.name));
  if (!pdfler.length) {
    bildirim(hepsi.length ? 'Seçilenler arasında PDF dosyası yok.' : 'Dosya seçilmedi.', { tur: 'bilgi' });
    return;
  }
  if (degistir) {
    if (!(await kaydedilmemisOnay(Belgeler.liste))) return;
    Belgeler.liste.forEach(belgeBosalt);
    Belgeler.liste = [];
  }
  if (klasor) Belgeler.klasor = klasor;
  else if (degistir) Belgeler.klasor = null;
  const yeni = pdfler.map(belgeOlustur);
  Belgeler.liste.push(...yeni);
  const atlanan = hepsi.length - pdfler.length;
  if (atlanan && klasor) bildirim(`${pdfler.length} PDF açıldı · ${atlanan} PDF olmayan dosya atlandı`, { tur: 'bilgi' });
  // Son açılanlar (ayar açıksa ve tarayıcı erişim tutamacı verdiyse)
  if (klasor && klasorTutamac) Son.ekle({ tur: 'klasor', ad: klasor, tutamac: klasorTutamac });
  else pdfler.forEach((f) => f._tutamac && Son.ekle({ tur: 'dosya', ad: f.name, boyut: f.size, tutamac: f._tutamac }));
  await belgeAc(yeni[0]);
}

async function kaydedilmemisOnay(liste) {
  const kirli = liste.filter((b) => b.degisti);
  if (!kirli.length) return true;
  const r = await pencere({
    baslik: 'Kaydedilmemiş değişiklikler var',
    icerik: `<p>${kirli.length === 1 ? `<b>${esc(kirli[0].ad)}</b> dosyasında` : `<b>${kirli.length} dosyada</b>`} kaydedilmemiş değişiklik var (işaret ya da sayfa düzeni). Devam ederseniz kaybolur.</p>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: false }, { yazi: 'Kaydetmeden devam et', tehlike: true, birincil: true, deger: true }],
  });
  return !!r;
}

function belgeBosalt(b) {
  Motor.birak(b.pdf);
  b.pdf = null;
}
// Sayfa düzeni ilk açılıştaki gibi mi (silinen, taşınan, döndürülen sayfa yok)?
function duzenDuz(b) {
  return !b.duzen || (b.duzen.length === b.kboyut.length && b.duzen.every((d, i) => d.k === i && !(d.r % 360)));
}
// Etkin olmayan belgenin baytları bellekten bırakılabilir mi? (sonra dosyadan yeniden okunur)
function baytBirakilabilir(b) {
  return !b.degisti && !b.isaretler.length && duzenDuz(b);
}
function baytBirak(b) { b.bytes = null; b.kaynak = null; }

// Belgeyi pdf.js ile açar; sayfa ölçülerini ve önceki Evrak Masası işaretlerini hazırlar.
function belgeYukle(b) {
  if (b.pdf) return Promise.resolve(b.pdf);
  if (b.yukleniyor) return b.yukleniyor;
  b.yukleniyor = (async () => {
    try {
      if (!b.bytes) b.bytes = new Uint8Array(await b.dosya.arrayBuffer());
      if (!b.ayiklandi) { b.ayiklandi = true; await isaretleriAyikla(b); }
      if (!b.kaynak) b.kaynak = b.bytes;
      const pdf = await Motor.ac(b.bytes, (yanlis) => sifreSor(b, yanlis));
      b.sifreli = pdf._sifreli;
      if (!b.boyutlar) {
        b.boyutlar = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const vp = (await pdf.getPage(i)).getViewport({ scale: 1 });
          b.boyutlar.push({ w: vp.width, h: vp.height });
        }
      }
      b.sayfaSayisi = pdf.numPages;
      if (!b.duzen) { // ilk açılış: düzen = kaynaktaki sıra
        b.kboyut = b.boyutlar.map((d) => ({ ...d }));
        b.duzen = b.boyutlar.map((_, k) => ({ k, r: 0 }));
        b.uygulanan = JSON.stringify(b.duzen);
      }
      b.pdf = pdf;
      b.hata = null;
      if (b.dosya._tutamac) Son.guncelle(b.dosya._tutamac, { sayfa: pdf.numPages });
      return pdf;
    } catch (e) {
      b.hata = e?.name === 'PasswordException' ? 'Şifre girilmedi' : 'Dosya açılamadı (bozuk ya da PDF değil)';
      console.warn(b.ad, e);
      throw e;
    } finally {
      b.yukleniyor = null;
    }
  })();
  return b.yukleniyor;
}

async function sifreSor(b, yanlis) {
  return pencere({
    baslik: 'Şifreli PDF',
    icerik: `<p><b>${esc(b.ad)}</b> şifreyle korunuyor.${yanlis ? ' <span style="color:var(--danger)">Şifre yanlış.</span>' : ''}</p>
      <div class="field"><label>Şifre</label><input class="inp" type="password" id="pdfSifre" autocomplete="off"></div>
      <p class="hint">Şifre yalnızca dosyayı bu bilgisayarda açmak için kullanılır; hiçbir yere kaydedilmez.</p>`,
    dugmeler: [{ yazi: 'Vazgeç', deger: null }, { yazi: 'Aç', birincil: true, deger: (k) => k.querySelector('#pdfSifre').value }],
    odak: '#pdfSifre',
  });
}

// ---- Sayfa düzenini uygulama ----
// Düzen değiştiyse kaynak baytlardan yeni PDF kurulur (pdf-lib, aynı belge içinde: yer imleri, form
// alanları ve belge bilgileri korunur) ve pdf.js'te yeniden açılır. Düzen değişmediyse hiçbir şey yapmaz.
function duzenEski(b) { return !!b.duzen && b.uygulanan !== JSON.stringify(b.duzen); }
async function duzenHazir(b) {
  if (!duzenEski(b)) return belgeYukle(b);
  if (b._uyguluyor) return b._uyguluyor;
  b._uyguluyor = (async () => {
    const anahtar = JSON.stringify(b.duzen);
    const bytes = duzenDuz(b) ? b.kaynak : await duzenBaytlari(b.kaynak, b.duzen);
    belgeBosalt(b);
    Object.assign(b, { bytes, uygulanan: anahtar, boyutlar: null, metinler: [], kucukler: [], kapak: null, _kapakIstendi: false, digerNotlar: null, arama: null, anahat: null, _anahatIstendi: false });
    return belgeYukle(b);
  })();
  try { return await b._uyguluyor; } finally { b._uyguluyor = null; }
}

async function duzenBaytlari(kaynak, duzen) {
  const { PDFDocument, degrees } = PDFLib;
  const doc = await PDFDocument.load(kaynak, { updateMetadata: false });
  const sayfalar = doc.getPages();
  const istenen = duzen.map((d) => d.k);
  let simdiki = sayfalar.map((_, k) => k);
  // 1) Silinenler (sondan başa)
  for (let i = simdiki.length - 1; i >= 0; i--) if (!istenen.includes(simdiki[i])) { doc.removePage(i); simdiki.splice(i, 1); }
  // 2) Sıra: her yere istenen sayfa getirilir
  istenen.forEach((k, i) => {
    const j = simdiki.indexOf(k);
    if (j === i) return;
    doc.removePage(j); simdiki.splice(j, 1);
    doc.insertPage(i, sayfalar[k]); simdiki.splice(i, 0, k);
  });
  // 3) Dönüş: kaynaktaki açıya eklenir (yalnızca sayfanın yönü değişir; içerik yeniden çizilmez)
  duzen.forEach((d) => {
    if (!(d.r % 360)) return;
    const s = sayfalar[d.k];
    s.setRotation(degrees((((s.getRotation().angle + d.r) % 360) + 360) % 360));
  });
  artiklariAt(doc);
  return akisliKaydet(doc);
}

// Silinen sayfaların artık nesnelerini atar: pdf-lib kendisi atmıyor, dosya küçülmüyordu.
// Belgenin kökünden ulaşılabilen nesneler işaretlenir, gerisi silinir.
function artiklariAt(doc) {
  const { PDFRef, PDFDict, PDFArray, PDFStream } = PDFLib;
  const ctx = doc.context, gorulen = new Set(), yigin = [];
  const t = ctx.trailerInfo;
  [t.Root, t.Info, t.Encrypt, t.ID].forEach((o) => o && yigin.push(o));
  while (yigin.length) {
    let o = yigin.pop();
    if (o instanceof PDFRef) { if (gorulen.has(o.tag)) continue; gorulen.add(o.tag); o = ctx.lookup(o); if (!o) continue; }
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) for (const [, v] of o.entries()) yigin.push(v);
    else if (o instanceof PDFArray) for (const v of o.asArray()) yigin.push(v);
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!gorulen.has(ref.tag)) ctx.delete(ref);
}

// Bütün araçların kaydı: nesne akışları açık, PDF 1.5+ dosyalar şişmez (397 sayfalık bir dosya
// akışlar açılınca 4,2 → 5,9 MB oluyordu). Evrak Masası işaretlerinin verisi (/EMVeri) sıkıştırılmış
// akışa girer; dosya yeniden açılınca bulunabilsin diye işaretin görünüm akışına /EMIsaret imi konur.
// Akış sözlükleri nesne akışına hiç girmez, im dosyada açıkça aranabilir.
async function akisliKaydet(doc) {
  const { PDFName, PDFDict, PDFArray, PDFStream, PDFBool } = PDFLib;
  const N = (s) => PDFName.of(s);
  let akisli = true;
  for (const p of doc.getPages()) {
    const a = p.node.lookup(N('Annots'));
    if (!(a instanceof PDFArray)) continue;
    for (let k = 0; k < a.size(); k++) {
      const d = a.lookup(k);
      if (!(d instanceof PDFDict) || !d.has(N('EMVeri'))) continue;
      const ap = d.lookup(N('AP'));
      const s = ap instanceof PDFDict ? ap.lookup(N('N')) : null;
      if (s instanceof PDFStream) s.dict.set(N('EMIsaret'), PDFBool.True);
      else akisli = false; // görünümü olmayan (bozuk) işaret: eski yol, veri açıkta kalsın
    }
  }
  return doc.save({ useObjectStreams: akisli });
}

// Sayfayı küçük resim olarak çizer (JPEG adresi döner). genislik: CSS pikseli.
// donus verilirse sayfa o açıyla çizilir (Sayfalar aracı kaynaktaki yönüyle çizip CSS ile döndürür).
async function sayfaResmi(b, i, genislik, donus = null) {
  const pdf = await belgeYukle(b);
  const sayfa = await pdf.getPage(i + 1);
  const rotation = donus == null ? sayfa.rotate : donus;
  const vp1 = sayfa.getViewport({ scale: 1, rotation });
  const vp = sayfa.getViewport({ scale: (genislik * 2) / vp1.width, rotation });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await sayfa.render({ canvasContext: ctx, viewport: vp }).promise;
  return c.toDataURL('image/jpeg', 0.82);
}

// Küçük resim kuyruğu: aynı anda tek iş, sırayla (arayüz donmasın).
const resimKuyrugu = { is: Promise.resolve() };
function kuyruga(fn) {
  const p = resimKuyrugu.is.then(fn, fn);
  resimKuyrugu.is = p.catch(() => {});
  return p;
}

// Şeritteki kart için ilk sayfanın resmi. Etkin olmayan belge resimden sonra bellekten bırakılır.
function kapakHazirla(b) {
  if (b.kapak || b.hata || b._kapakIstendi) return;
  b._kapakIstendi = true;
  kuyruga(async () => {
    try {
      b.kapak = await sayfaResmi(b, 0, 64);
      if (b !== Belgeler.etkin && !b.degisti) { belgeBosalt(b); if (baytBirakilabilir(b)) baytBirak(b); }
    } catch { /* hata b.hata'da */ }
    Seritler.kartYenile(b);
  });
}

// ---- Seçiciler: dosya ve klasör pencereleri ----
// Son açılanlar açıksa tarayıcının dosya seçicisi kullanılır (showOpenFilePicker / showDirectoryPicker):
// eski <input type=file> yöntemi, dosyayı sonra yeniden açmak için gereken erişim tutamacını vermez.
const SECICI_TURLERI = [{ description: 'PDF ve fotoğraflar', accept: { 'application/pdf': ['.pdf'], 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'] } }];
async function dosyaSec({ klasor = false } = {}) {
  if (Son.acik() && (klasor ? window.showDirectoryPicker : window.showOpenFilePicker)) {
    try {
      if (klasor) {
        const h = await window.showDirectoryPicker({ id: 'evrak', mode: 'read' });
        return dosyalariEkle(await tutamacOku(h, h.name + '/'), { klasor: h.name, degistir: true, klasorTutamac: h });
      }
      const hs = await window.showOpenFilePicker({ id: 'evrak', multiple: true, types: SECICI_TURLERI, excludeAcceptAllOption: false });
      const dosyalar = await Promise.all(hs.map(async (h) => { const f = await h.getFile(); f._tutamac = h; return f; }));
      return gelenDosyalar(dosyalar);
    } catch (e) {
      if (e?.name === 'AbortError') return;
      console.warn('Dosya seçici açılamadı, eski yönteme geçiliyor:', e);
    }
  }
  const inp = document.createElement('input');
  inp.type = 'file';
  if (klasor) inp.webkitdirectory = true;
  else { inp.multiple = true; inp.accept = 'application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png,.heic,.heif'; }
  inp.style.display = 'none';
  inp.id = klasor ? 'klasorGirdi' : 'dosyaGirdi';
  document.getElementById(inp.id)?.remove();
  document.body.appendChild(inp);
  inp.addEventListener('change', () => {
    const f = [...inp.files];
    const ad = klasor && f[0] ? (f[0].webkitRelativePath || '').split('/')[0] : null;
    if (klasor) dosyalariEkle(f, { klasor: ad, degistir: true });
    else gelenDosyalar(f);
    inp.remove();
  });
  inp.click();
}

// Açılan / bırakılan dosyaları doğru araca yönlendirir:
//  Birleştir açıksa → listeye eklenir · yalnız fotoğraf → Fotoğraftan PDF · PDF + fotoğraf karışık → Birleştir · PDF → açılır
function gelenDosyalar(dosyalar) {
  const resimler = dosyalar.filter((f) => Birlestir.resimMi(f)), pdfler = dosyalar.filter(pdfMi);
  if (D.arac === 'birlestir') return Birlestir.ekle(dosyalar);
  if (D.arac === 'fotograf' && resimler.length) {
    if (pdfler.length) bildirim(`${pdfler.length} PDF atlandı: PDF'leri birleştirmek için Birleştir aracını kullanın`, { tur: 'bilgi' });
    return Fotograf.ekle(resimler);
  }
  if (resimler.length && !pdfler.length) return Fotograf.ekle(resimler);
  if (resimler.length && pdfler.length) return Birlestir.ekle(dosyalar);
  return dosyalariEkle(dosyalar);
}

// ---- Sürükle-bırak (dosya ve klasör) ----
// Klasör tutamacının içindeki bütün dosyalar (alt klasörler dahil)
async function tutamacOku(klasor, yol) {
  const sonuc = [];
  for await (const h of klasor.values()) {
    if (h.kind === 'file') { const f = await h.getFile(); f._yol = yol + f.name; sonuc.push(f); }
    else if (h.kind === 'directory') sonuc.push(...(await tutamacOku(h, yol + h.name + '/')));
  }
  return sonuc;
}

async function girdiOku(giris, yol = '') {
  if (giris.isFile) {
    return new Promise((coz) => giris.file((f) => { f._yol = yol + f.name; coz([f]); }, () => coz([])));
  }
  if (giris.isDirectory) {
    const okuyucu = giris.createReader();
    const hepsi = [];
    for (;;) {
      const parca = await new Promise((coz) => okuyucu.readEntries(coz, () => coz([])));
      if (!parca.length) break;
      hepsi.push(...parca);
    }
    const sonuc = [];
    for (const g of hepsi) sonuc.push(...(await girdiOku(g, yol + giris.name + '/')));
    return sonuc;
  }
  return [];
}

function birakmaKur() {
  let sayac = 0;
  const kaplama = $('#birak');
  addEventListener('dragenter', (e) => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; sayac++; kaplama.classList.add('on'); });
  addEventListener('dragleave', () => { if (--sayac <= 0) { sayac = 0; kaplama.classList.remove('on'); } });
  addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  // Bırakılan klasörün içi önce tarayıcının dosya erişim yöntemiyle (getAsFileSystemHandle) okunur.
  // Eski yöntem (webkitGetAsEntry → readEntries), çift tıklanan file:// sayfasında Chrome'da
  // "EncodingError" verip boş dönüyordu: klasör bırakınca "Dosya seçilmedi" uyarısı çıkıyordu.
  addEventListener('drop', async (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault(); sayac = 0; kaplama.classList.remove('on');
    // DataTransfer ilk await'ten sonra boşalır: her şey şimdi alınır
    const ogeler = [...e.dataTransfer.items].filter((it) => it.kind === 'file');
    const tutamacSozleri = ogeler.map((it) => { try { return it.getAsFileSystemHandle?.() || null; } catch { return null; } });
    const girisler = ogeler.map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
    const duzDosyalar = [...e.dataTransfer.files];
    let dosyalar = [], klasorAdi = null, klasorTutamac = null;
    const tutamaclar = (await Promise.all(tutamacSozleri.map((p) => p && p.catch(() => null)))).filter(Boolean);
    try {
      for (const h of tutamaclar) {
        if (h.kind === 'directory') { if (!klasorAdi) { klasorAdi = h.name; klasorTutamac = h; } dosyalar.push(...(await tutamacOku(h, h.name + '/'))); }
        else { const f = await h.getFile(); f._yol = f.name; f._tutamac = h; dosyalar.push(f); }
      }
    } catch (er) { console.warn('Klasör tutamaçla okunamadı, eski yönteme geçiliyor:', er); dosyalar = []; }
    if (!dosyalar.length && girisler.length) { // tutamaç desteklenmiyorsa eski yöntem
      klasorAdi = girisler.find((g) => g.isDirectory)?.name || null;
      for (const g of girisler) dosyalar.push(...(await girdiOku(g)));
    }
    if (!dosyalar.length && !klasorAdi) dosyalar = duzDosyalar;
    if (!dosyalar.length && klasorAdi) {
      return bildirim(`“${klasorAdi}” klasörü okunamadı. Başlangıç ekranındaki “Klasör aç” düğmesiyle açabilirsiniz.`, { tur: 'hata' });
    }
    if (klasorAdi) dosyalariEkle(dosyalar, { klasor: klasorAdi, degistir: true, klasorTutamac });
    else gelenDosyalar(dosyalar);
  });
}
