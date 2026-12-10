// v0.3 uçtan uca deneme: Birleştir (beyanname paketi, dosya adı şablonu, yer imleri), Fotoğraftan PDF
// (kenar bulma, köşe tutamacı, görünüm, yerleşim, EXIF, HEIC), son açılan dosyalar, yer imleri sekmesi
// ve v0.2'den sonra fark edilen iki arayüz düzeltmesi.
// Önce: node test/fotograf.js (fotoğraflar) · python3 test/ek_ornekler.py (şifreli / e-imzalı örnek)
// Kullanım: CHR=<Chrome for Testing> PW=<playwright-core> node test/birlestir.js [ekran_klasoru]
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const ORN = path.join(__dirname, 'ornek', 'Ornek_Tekstil_2026-10');
const FOTO = path.join(__dirname, 'ornek-foto');
const EK = path.join(__dirname, 'ornek-ek');
const EKRAN = process.argv[2] || path.join(__dirname, 'ekran');
const INDIR = path.join(__dirname, 'cikti', 'birlestir');
fs.mkdirSync(EKRAN, { recursive: true }); fs.mkdirSync(INDIR, { recursive: true });
const KOSE = JSON.parse(fs.readFileSync(path.join(FOTO, 'koseler.json'), 'utf8'));

let gecti = 0, kaldi = 0;
const kontrol = (ad, kosul, ek = '') => { if (kosul) { gecti++; console.log('  ✓', ad); } else { kaldi++; console.log('  ✗', ad, ek); } };

(async () => {
  const tarayici = await chromium.launch({ executablePath: process.env.CHR });
  const bag = await tarayici.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const p = await bag.newPage();
  const hatalar = [];
  p.on('pageerror', (e) => hatalar.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') hatalar.push(m.text()); });
  const ekran = (ad) => p.screenshot({ path: path.join(EKRAN, ad + '.png') });
  const bekle = (ms) => p.waitForTimeout(ms);
  const indir = async (tetik, ad) => { const [d] = await Promise.all([p.waitForEvent('download'), tetik()]); const yol = path.join(INDIR, ad); await d.saveAs(yol); return { yol, ad: d.suggestedFilename() }; };
  const sec = async (dugme, dosyalar) => { const [s] = await Promise.all([p.waitForEvent('filechooser'), p.click(dugme)]); await s.setFiles(dosyalar); };
  // Kaydedilen PDF'i programın pdf.js'iyle okur: sayfa ölçüleri, ilk yazılar, yer imleri, işaretler
  const pdfOku = (yol) => p.evaluate(async (b64) => {
    const pdf = await Motor.ac(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), () => null);
    const sayfalar = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const s = await pdf.getPage(i), vp = s.getViewport({ scale: 1 });
      const tc = await s.getTextContent(), an = await s.getAnnotations();
      sayfalar.push({ w: Math.round(vp.width), h: Math.round(vp.height), yazi: tc.items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').slice(0, 50), isaret: an.map((a) => a.subtype) });
    }
    const ana = (await pdf.getOutline()) || [];
    const yerImleri = [];
    for (const x of ana) yerImleri.push({ ad: x.title, sayfa: await pdf.getPageIndex(x.dest[0]) });
    await pdf.destroy();
    return { sayfalar, yerImleri };
  }, fs.readFileSync(yol).toString('base64'));

  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.evaluate(() => Motor.hazir);
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('evrak.yazar', '"Muhasebe"'); });

  // ---- 1. Başlangıç ve sol şerit ----
  kontrol('Sol şeritte Birleştir ve Fotoğraftan PDF', await p.isVisible('.rbtn[data-arac-git="birlestir"]') && await p.isVisible('.rbtn[data-arac-git="fotograf"]'));
  // v0.6: "YENİ" rozeti Küçült'ten Ofis Dokunuşları kartına geçti
  kontrol('Başlangıç: Birleştir ve Fotoğraftan PDF kartları ("YENİ" rozeti Ofis Dokunuşları\'da)', await p.isVisible('.task[data-act="birlestirAc"]') && await p.isVisible('.task[data-act="fotografAc"]') && (await p.textContent('.task[data-act="kaseAc"]')).includes('YENİ') && !(await p.textContent('.task[data-act="kucultAc"]')).includes('YENİ'));
  kontrol('Son açılanlar varsayılan kapalı: Başlangıç\'ta liste yok', !(await p.$('.sonkart')));
  await ekran('24_baslangic_v03');

  // ---- 2. Birleştir: belge açık değilken dosya ekle, tür tanıma, paket sırası ----
  await p.click('.task[data-act="birlestirAc"]');
  kontrol('Birleştir belge açık değilken açılıyor', await p.isVisible('.bos [data-br="ekle"]'));
  await sec('.bos [data-br="ekle"]', [path.join(ORN, 'Odeme_Dekontu_25112026.pdf'), path.join(FOTO, 'Fis_Market_08112026.jpg'), path.join(ORN, 'Tahakkuk_Fisi_10-2026.pdf'), path.join(ORN, 'KDV_Beyannamesi_Ekim2026.pdf')]);
  await p.waitForFunction(() => Birlestir.BR.ogeler.length === 4 && Birlestir.BR.ogeler.every((o) => o.hazir), null, { timeout: 20000 });
  await bekle(400);
  const kartlar = () => p.$$eval('#blist .bkart', (k) => k.map((x) => [x.querySelector('.bbilgi b').textContent, x.querySelector('.rozet')?.textContent, x.querySelector('.bbilgi small').textContent.match(/^(\d+) sayfa|fotoğraf/)?.[0]]));
  const k1 = await kartlar();
  kontrol('4 kart, tür rozetleri ve sayfa sayıları', JSON.stringify(k1.map((k) => [k[1], k[2]])) === JSON.stringify([['Beyanname', '2 sayfa'], ['Tahakkuk', '1 sayfa'], ['Dekont', '1 sayfa'], ['Fotoğraf', 'fotoğraf']]), JSON.stringify(k1));
  kontrol('Beyanname paketi karışık eklenenleri Beyanname → Tahakkuk → Dekont → Fotoğraf dizdi', k1[0][0].startsWith('KDV_Beyannamesi') && k1[3][0].startsWith('Fis_Market'));
  kontrol('Dosya adı önizlemesi 4820193576_2026-10_KDV_Paketi.pdf', (await p.textContent('#bOnizleme')) === '4820193576_2026-10_KDV_Paketi.pdf', await p.textContent('#bOnizleme'));
  kontrol('Araç çubuğunda 4 dosya · 5 sayfa', (await p.textContent('#toolbar h1')).includes('4 dosya · 5 sayfa'));
  await ekran('18_birlestir');

  // ---- 3. Şablon: alan ekleme ve eksik alan ----
  await p.fill('#bSablon', '{UNVAN}_{DÖNEM}_{TÜR}_{SUBE}');
  kontrol('Şablon değişince önizleme canlı: Ornek_Tekstil_2026-10_KDV_{SUBE}', (await p.textContent('#bOnizleme')).startsWith('Ornek_Tekstil_2026-10_KDV_{SUBE}'), await p.textContent('#bOnizleme'));
  await p.click('[data-br="sablonSifirla"]');
  kontrol('Sıfırla: önerilen şablona döndü', (await p.inputValue('#bSablon')) === '{VKN}_{DÖNEM}_{TÜR}_Paketi');

  // ---- 4. Sürükleyerek sıralama → Serbest sıra ----
  await p.dragAndDrop('#blist .bkart:nth-of-type(4) .bgrip', '#blist .bkart:nth-of-type(1)', { targetPosition: { x: 300, y: 8 } });
  await bekle(300);
  const k2 = await kartlar();
  kontrol('Sürükle-bırak: fotoğraf başa geldi', k2[0][1] === 'Fotoğraf', JSON.stringify(k2.map((k) => k[1])));
  kontrol('Elle sıralayınca "Serbest sıra"ya geçti', await p.evaluate(() => Birlestir.BR.sira === 'serbest') && await p.isVisible('.bsecim.on[data-bsira="serbest"]'));
  await p.click('[data-bsira="paket"]'); await bekle(200);
  kontrol('Beyanname paketi seçilince sıra yeniden dizildi', (await kartlar())[0][1] === 'Beyanname');

  // ---- 5. Sayfa aralığı ----
  const aralik = '#blist .bkart:nth-of-type(1) .baralik';
  await p.fill(aralik, '9'); await bekle(150);
  kontrol('Geçersiz aralık ("9"): alan kırmızı, düğme kapalı', await p.$eval(aralik, (e) => e.classList.contains('gecersiz')) && await p.isDisabled('[data-br="kaydet"]'));
  await p.fill(aralik, '2'); await bekle(150);
  kontrol('Aralık "2": toplam 4 sayfa', (await p.textContent('#toolbar h1')).includes('4 sayfa'));
  await p.fill(aralik, ''); await bekle(150);

  // ---- 6. Birleştir ve kaydet: sayfalar, yazılar, yer imleri ----
  const paket = await indir(() => p.click('[data-br="kaydet"]'), 'paket.pdf');
  kontrol('Önerilen adla kaydedildi', paket.ad === '4820193576_2026-10_KDV_Paketi.pdf', paket.ad);
  const P1 = await pdfOku(paket.yol);
  kontrol('Birleştirilmiş dosya 5 sayfa', P1.sayfalar.length === 5, P1.sayfalar.length);
  kontrol('Sayfa yazıları doğru sırada (beyanname, beyanname, tahakkuk, dekont)', /KATMA DEĞER VERGİSİ/.test(P1.sayfalar[0].yazi) && /BEYANNAMES/.test(P1.sayfalar[1].yazi) && /TAHAKKUK/.test(P1.sayfalar[2].yazi) && /BANK/.test(P1.sayfalar[3].yazi), P1.sayfalar.map((s) => s.yazi.slice(0, 20)).join(' | '));
  kontrol('Fotoğraf sayfası A4 (yatay fotoğraf → yatay A4)', [P1.sayfalar[4].w, P1.sayfalar[4].h].sort().join() === '595,842', JSON.stringify(P1.sayfalar[4]));
  kontrol('4 yer imi doğru sayfalarda (0, 2, 3, 4)', JSON.stringify(P1.yerImleri.map((y) => y.sayfa)) === '[0,2,3,4]' && P1.yerImleri[1].ad === 'Tahakkuk · Tahakkuk_Fisi_10-2026', JSON.stringify(P1.yerImleri));

  // ---- 7. Sonuç yeni sekmede, yer imleri sol panelde ----
  await p.waitForFunction(() => Belgeler.etkin?.ad === '4820193576_2026-10_KDV_Paketi.pdf' && D.arac === 'goruntule' && document.querySelector('#left .ybag'), null, { timeout: 15000 });
  kontrol('Kaydedilen dosya yeni sekmede açıldı, Yer imleri sekmesi seçili', await p.isVisible('.lsek [data-lsek="yerimi"].on') && (await p.$$('#left .ybag')).length === 4);
  await p.click('#left .ybag[data-yi="2"]'); await bekle(900);
  kontrol('Yer imine tıklayınca Dekont sayfasına gitti', await p.evaluate(() => G.sayfa === 3), await p.evaluate(() => G.sayfa));
  await ekran('21_yer_imleri');
  await p.click('.lsek [data-lsek="sayfa"]'); await bekle(200);
  kontrol('Sayfalar sekmesine dönülebiliyor', (await p.$$('#left .thumb')).length === 5);

  // ---- 8. İşaretli açık belge: işaret birleştirilmiş dosyaya geçiyor ----
  await sec('.tab.add', [path.join(ORN, 'Tahakkuk_Fisi_10-2026.pdf')]);
  await p.waitForFunction(() => Belgeler.etkin?.ad === 'Tahakkuk_Fisi_10-2026.pdf' && Belgeler.etkin.pdf, null, { timeout: 10000 });
  await p.evaluate(() => { const b = Belgeler.etkin; Isaret.kayitNoktasi(b); b.isaretler.push({ id: 'test1', tur: 'kutu', sayfa: 0, renk: '#e11d48', rects: [[60, 60, 200, 40]], metin: '', yazar: 'Muhasebe', zaman: Date.now() }); b.degisti = true; Uygulama.ciz(); });
  await p.click('.rbtn[data-arac-git="birlestir"]');
  await p.click('[data-br="temizle"]');
  await p.click('.bos [data-br="acik"]');
  await p.waitForFunction(() => Birlestir.BR.ogeler.length === 2 && Birlestir.BR.ogeler.every((o) => o.hazir), null, { timeout: 15000 });
  await bekle(300);
  kontrol('"Açık belgelerden" iki açık belgeyi ekledi; işaret uyarısı görünüyor', (await p.textContent('#blist')).includes('1 işaret'));
  const isaretli = await indir(() => p.click('[data-br="kaydet"]'), 'isaretli.pdf');
  const P2 = await pdfOku(isaretli.yol);
  kontrol('Açık belgedeki kutu işareti birleştirilmiş dosyada (Düzenlenebilir: Square notu)', P2.sayfalar.some((s) => s.isaret.includes('Square')), JSON.stringify(P2.sayfalar.map((s) => s.isaret)));
  await p.waitForFunction(() => D.arac === 'goruntule', null, { timeout: 10000 });

  // ---- 9. Şifreli ve e-imzalı dosya uyarıları ----
  await p.click('.rbtn[data-arac-git="birlestir"]');
  await p.click('[data-br="temizle"]');
  await sec('.bos [data-br="ekle"]', [path.join(EK, 'Sifreli_Tahakkuk.pdf'), path.join(EK, 'eImzali_Dekont.pdf'), path.join(FOTO, 'IMG_0042.heic')]);
  await bekle(300);
  kontrol('HEIC Birleştir\'de de açıklayıcı uyarı veriyor', (await p.textContent('.modal')).includes('En Uyumlu'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => Birlestir.BR.ogeler.length === 2 && Birlestir.BR.ogeler.every((o) => o.hazir), null, { timeout: 15000 });
  await bekle(300);
  const metin = await p.textContent('#blist');
  kontrol('Şifreli dosya uyarısı ve kapalı kart', metin.includes('Şifreli: birleştirilemez') && !!(await p.$('.bkart.kapali')));
  kontrol('e-İmzalı dosya uyarısı (kartta ve panelde)', metin.includes('e-İmzalı') && (await p.textContent('#insp')).includes('e-imzalı'));
  await p.click('[data-br="temizle"]');

  // ---- 10. Fotoğraftan PDF: kenar bulma, EXIF, HEIC ----
  await p.click('.rbtn[data-arac-git="fotograf"]');
  await sec('.bos [data-ft="ekle"]', ['Fis_Market_08112026.jpg', 'Fis_Akaryakit.png', 'Dekont_Banka_25112026.jpg', 'Fis_Kirtasiye_05112026.jpg', 'IMG_0042.heic'].map((f) => path.join(FOTO, f)));
  await p.waitForSelector('.modal'); await bekle(200);
  kontrol('HEIC: iPhone ayarını anlatan uyarı', (await p.textContent('.modal')).includes('Ayarlar → Kamera → Biçimler → En Uyumlu'));
  await ekran('23_heic');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => Fotograf.FT.ogeler.length === 4 && Fotograf.FT.ogeler.every((o) => o.hazir), null, { timeout: 30000 });
  await bekle(300);
  const fo = await p.evaluate((KOSE) => Fotograf.FT.ogeler.map((o) => {
    const k = KOSE[o.ad].kose, hata = Math.max(...o.kose.map((q, i) => Math.hypot(q[0] - k[i][0], q[1] - k[i][1])));
    const L = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), gercekOran = KOSE[o.ad].oran; // fikstürdeki kâğıdın gerçek oranı
    const d = Fotograf.duzResim(o);
    return { ad: o.ad, hataYuzde: (hata / Math.max(o.w, o.h)) * 100, oranFark: Math.abs(d.oran / gercekOran - 1) * 100, w: o.w, h: o.h, exif: o.exifTarih, bulunamadi: o.bulunamadi };
  }), KOSE);
  kontrol('HEIC atlandı, 4 fotoğraf eklendi', fo.length === 4);
  kontrol('Kenarlar bulundu: dört fotoğrafta köşe hatası < %1 (ahşap, gri, koyu zemin, PNG)', fo.every((f) => !f.bulunamadi && f.hataYuzde < 1), JSON.stringify(fo.map((f) => [f.ad, f.hataYuzde.toFixed(2)])));
  kontrol('Düzeltilmiş resmin oranı kâğıdın gerçek oranına ±%2 yakın (eğik çekimde de)', fo.every((f) => f.oranFark < 2), JSON.stringify(fo.map((f) => f.oranFark.toFixed(1))));
  kontrol('EXIF çekim tarihine göre sıralandı: Kırtasiye (05.11) → Market (08.11) → Dekont (25.11) → PNG (dosya tarihi)', JSON.stringify(fo.map((f) => f.ad.split(/[_.]/)[1])) === '["Kirtasiye","Market","Banka","Akaryakit"]', JSON.stringify(fo.map((f) => f.ad)));
  kontrol('EXIF yönü 6 olan (yan çekilmiş) dekont dik geldi (1500×1200)', fo[2].w === 1500 && fo[2].h === 1200 && fo[2].exif, JSON.stringify(fo[2]));
  await p.click('#fseri .fk[data-fsec]:nth-of-type(2)'); await bekle(200);
  await ekran('19_fotograf');

  // ---- 11. Belge görünümü ----
  const parlak = await p.evaluate(() => {
    const o = Fotograf.FT.ogeler[1], c = Fotograf.duzResim(o).c, g = c.getContext('2d');
    const kenar = g.getImageData(Math.round(c.width * 0.05), Math.round(c.height * 0.75), Math.round(c.width * 0.9), Math.round(c.height * 0.12)).data; // fişin boş alt bölümü
    let t = 0; for (let i = 0; i < kenar.length; i += 4) t += kenar[i];
    const hepsi = g.getImageData(0, 0, c.width, c.height).data; let koyu = 0;
    for (let i = 0; i < hepsi.length; i += 4) if (hepsi[i] < 80) koyu++;
    return { kagit: t / (kenar.length / 4), koyu: koyu / (hepsi.length / 4) };
  });
  kontrol('Belge görünümü: kâğıt beyaz (ortalama > 240), yazı koyu (siyah noktalar var)', parlak.kagit > 240 && parlak.koyu > 0.01, JSON.stringify(parlak));

  // ---- 12. Köşe tutamacı ve büyüteç ----
  const once = await p.evaluate(() => JSON.stringify(Fotograf.FT.ogeler[1].kose));
  const tut = await p.$('.fkutu .ktut[data-kt="0"]'), tb = await tut.boundingBox();
  await p.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await p.mouse.down();
  await p.mouse.move(tb.x + 20, tb.y + 26, { steps: 4 });
  const buyutec = await p.isVisible('.buyutec');
  await p.mouse.up(); await bekle(300);
  const sonra = await p.evaluate(() => ({ k: JSON.stringify(Fotograf.FT.ogeler[1].kose), elle: Fotograf.FT.ogeler[1].elle }));
  kontrol('Köşe tutamacı sürüklenince köşe değişti, büyüteç göründü', buyutec && sonra.k !== once && sonra.elle);
  await p.click('[data-ft="kose"]'); await bekle(200);
  kontrol('"Köşeleri ayarla" büyük görünümü açıyor', await p.isVisible('.fkutu.buyuk'));
  await ekran('20_kose_ayarla');
  await p.click('[data-ft="sifirla"]'); await bekle(200);
  kontrol('"Bulunan köşeler" geri getiriyor', await p.evaluate((o) => JSON.stringify(Fotograf.FT.ogeler[1].kose) === o && !Fotograf.FT.ogeler[1].elle, once));
  await p.click('[data-ft="bitti"]');

  // ---- 13. Döndür, yerleşim, PDF oluştur ----
  await p.keyboard.press('r'); await bekle(200);
  kontrol('R ile döndürme (90°)', await p.evaluate(() => Fotograf.FT.ogeler[1].donus === 90));
  await p.keyboard.press('Shift+R'); await bekle(200);
  await p.click('[data-fsb="4"]'); await bekle(200);
  kontrol('Bir sayfaya 4 fiş → 4 fotoğraf 1 sayfa', (await p.textContent('#insp .foot')).includes('1 sayfa'));
  const f4 = await indir(() => p.click('[data-ft="olustur"]'), 'fisler4.pdf');
  const P3 = await pdfOku(f4.yol);
  kontrol('PDF: 1 sayfa, A4 (595×842), ad çekim tarihlerinden', P3.sayfalar.length === 1 && P3.sayfalar[0].w === 595 && P3.sayfalar[0].h === 842 && /^Fisler_2026-11-05_/.test(f4.ad), f4.ad);
  await p.waitForFunction(() => D.arac === 'goruntule' && /^Fisler_/.test(Belgeler.etkin?.ad), null, { timeout: 10000 });
  kontrol('Fotoğraflardan yapılan PDF yeni sekmede açıldı', true);
  await p.click('.rbtn[data-arac-git="fotograf"]');
  kontrol('Fotoğraflar araçta duruyor (geri dönünce)', (await p.$$('#fseri .fk[data-fsec]')).length === 4);
  await p.click('[data-fsb="1"]'); await p.click('[data-fsy="fis"]'); await bekle(200);
  const fs1 = await indir(() => p.click('[data-ft="olustur"]'), 'fisler_fis.pdf');
  const P4 = await pdfOku(fs1.yol);
  kontrol('Fiş boyutu: 4 sayfa, fiş sayfası dar ve uzun', P4.sayfalar.length === 4 && P4.sayfalar[0].h > P4.sayfalar[0].w * 1.7, JSON.stringify(P4.sayfalar.map((s) => [s.w, s.h])));
  await p.click('.rbtn[data-arac-git="fotograf"]');
  await p.click('[data-fsy="a4"]');
  await p.click('#fseri .fk[data-fsec]:nth-of-type(1)'); await p.keyboard.press('Delete'); await bekle(200);
  kontrol('Delete seçili fotoğrafı çıkardı', (await p.$$('#fseri .fk[data-fsec]')).length === 3);

  // ---- 13b. Gerçek denemede görülenler (03.12): buruşuk fiş kararıyordu, parlayan köşe dışarı kaçıyordu ----
  await sec('#toolbar [data-ft="ekle"]', [path.join(FOTO, 'Fis_Burusuk_19112026.jpg')]);
  await p.waitForFunction(() => Fotograf.FT.ogeler.length === 4 && Fotograf.FT.ogeler.every((o) => o.hazir), null, { timeout: 15000 });
  const bur = () => p.evaluate((K) => {
    const o = Fotograf.FT.ogeler.find((x) => x.ad === 'Fis_Burusuk_19112026.jpg'), k = K.kose;
    const hata = Math.max(...o.kose.map((q, i) => Math.hypot(q[0] - k[i][0], q[1] - k[i][1]))) / Math.max(o.w, o.h) * 100;
    const c = Fotograf.duzResim(o, true), g = c.getContext('2d');
    const olc = (y0, y1) => { const d = g.getImageData(Math.round(c.width * 0.06), Math.round(c.height * y0), Math.round(c.width * 0.88), Math.round(c.height * (y1 - y0))).data; let koyu = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) koyu++; return (koyu / (d.length / 4)) * 100; };
    return { hata, bos: olc(0.62, 0.88), yazi: olc(0.02, 0.57) }; // bos: fişin yazısız alt bölümü
  }, KOSE['Fis_Burusuk_19112026.jpg']);
  const b1 = await bur();
  kontrol('Parlayan zeminde (sol alt köşeye ışık vuruyor) köşe hatası < %1', b1.hata < 1, b1.hata.toFixed(2));
  kontrol('Buruşuk fiş, Belge görünümü: kıvrım gölgeleri kararmıyor (boş bölümde koyu < %3; eski yöntemde %18–23), yazı duruyor', b1.bos < 3 && b1.yazi > 3, JSON.stringify(b1));
  await p.click('[data-fgor="sb"]'); await bekle(300);
  const b2 = await bur();
  kontrol('Buruşuk fiş, Siyah-beyaz: gölgeler siyah bant olmuyor (koyu < %3; eski yöntemde %23), yazı duruyor', b2.bos < 3 && b2.yazi > 3, JSON.stringify(b2));
  const burSira = await p.evaluate(() => Fotograf.FT.ogeler.findIndex((x) => x.ad === 'Fis_Burusuk_19112026.jpg'));
  await p.click(`#fseri .fk[data-fsec]:nth-of-type(${burSira + 1})`); await bekle(300);
  await ekran('26_burusuk_sb');
  await p.click('[data-fgor="belge"]'); await bekle(200);
  // Dokulu koyu masada fişe değen geniş parlama; fiş beyaz A4 kâğıdın üstünde (kullanıcının ikinci denemesi)
  await sec('#toolbar [data-ft="ekle"]', [path.join(FOTO, 'Fis_Parlama_26112026.jpg'), path.join(FOTO, 'Fis_A4_Uzerinde_30112026.jpg')]);
  await p.waitForFunction(() => Fotograf.FT.ogeler.length === 6 && Fotograf.FT.ogeler.every((o) => o.hazir), null, { timeout: 20000 });
  const pa = await p.evaluate((K) => {
    const o = Fotograf.FT.ogeler.find((x) => x.ad === 'Fis_Parlama_26112026.jpg'), k = K.kose;
    const a4 = Fotograf.FT.ogeler.find((x) => x.ad === 'Fis_A4_Uzerinde_30112026.jpg');
    return { hata: Math.max(...o.kose.map((q, i) => Math.hypot(q[0] - k[i][0], q[1] - k[i][1]))) / Math.max(o.w, o.h) * 100, a4: { bulunamadi: a4.bulunamadi, acikZemin: a4.acikZemin, sira: Fotograf.FT.ogeler.indexOf(a4) } };
  }, KOSE['Fis_Parlama_26112026.jpg']);
  kontrol('Fişe değen geniş parlama (dokulu koyu masa): köşe hatası < %1', pa.hata < 1, pa.hata.toFixed(2));
  await p.click(`#fseri .fk[data-fsec]:nth-of-type(${pa.a4.sira + 1})`); await bekle(300);
  kontrol('Beyaz A4 üstündeki fiş: anlamsız dörtgen yerine "zemin de açık renkli" uyarısı', pa.a4.bulunamadi && pa.a4.acikZemin && (await p.textContent('.fsah small.uyari')).includes('zemin de açık renkli'), JSON.stringify(pa.a4));
  await ekran('27_acik_zemin');
  // Kullanıcının üçüncü denemesi: koyu masada parlama fişin sol yanına yapışıyor, fiş buruşuk
  await sec('#toolbar [data-ft="ekle"]', [path.join(FOTO, 'Fis_Damar_Parlama_30112026.jpg'), path.join(FOTO, 'Fis_Parlak_Leke_01122026.jpg'), path.join(FOTO, 'Fis_Parlama_Diski_02122026.jpg')]);
  await p.waitForFunction(() => Fotograf.FT.ogeler.length === 9 && Fotograf.FT.ogeler.every((o) => o.hazir), null, { timeout: 20000 });
  const yap = await p.evaluate((K) => Object.fromEntries(Object.entries(K).map(([ad, k]) => {
    const o = Fotograf.FT.ogeler.find((x) => x.ad === ad);
    return [ad, Math.max(...o.kose.map((q, i) => Math.hypot(q[0] - k.kose[i][0], q[1] - k.kose[i][1]))) / Math.max(o.w, o.h) * 100];
  })), { 'Fis_Damar_Parlama_30112026.jpg': KOSE['Fis_Damar_Parlama_30112026.jpg'], 'Fis_Parlak_Leke_01122026.jpg': KOSE['Fis_Parlak_Leke_01122026.jpg'], 'Fis_Parlama_Diski_02122026.jpg': KOSE['Fis_Parlama_Diski_02122026.jpg'] });
  kontrol('Damarlı masada fişe yapışan benekli parlama, fişi boydan boya kesen kıvrım: köşe hatası < %1', yap['Fis_Damar_Parlama_30112026.jpg'] < 1, yap['Fis_Damar_Parlama_30112026.jpg'].toFixed(2));
  kontrol('Buruşuk fişe yapışık dolu parlama lekesi (yüksek eşik fişi kesmemeli): köşe hatası < %1', yap['Fis_Parlak_Leke_01122026.jpg'] < 1, yap['Fis_Parlak_Leke_01122026.jpg'].toFixed(2));
  kontrol('Fişe yapışık, kâğıt kadar parlak parlama diski (kenarları desteklenen dörtgen seçilmeli): köşe hatası < %1', yap['Fis_Parlama_Diski_02122026.jpg'] < 1, yap['Fis_Parlama_Diski_02122026.jpg'].toFixed(2));
  const lekeSira = await p.evaluate(() => Fotograf.FT.ogeler.findIndex((x) => x.ad === 'Fis_Parlama_Diski_02122026.jpg'));
  await p.click(`#fseri .fk[data-fsec]:nth-of-type(${lekeSira + 1})`); await bekle(300);
  await ekran('28_parlama_diski');

  // ---- 14. Koyu tema ekran görüntüsü ----
  await p.click('.rbtn[data-arac-git="birlestir"]');
  await sec('.bos [data-br="ekle"]', ['KDV_Beyannamesi_Ekim2026.pdf', 'Tahakkuk_Fisi_10-2026.pdf', 'Odeme_Dekontu_25112026.pdf', 'Satis_Faturalari_Ekim.pdf'].map((f) => path.join(ORN, f)));
  await p.waitForFunction(() => Birlestir.BR.ogeler.length === 4 && Birlestir.BR.ogeler.every((o) => o.hazir && o.kres.length), null, { timeout: 20000 });
  await p.click('[data-act="tema"]'); await bekle(300);
  await ekran('22_birlestir_koyu');
  kontrol('Fatura rozeti ve Ek sırası (faturalar dekonttan sonra)', (await kartlar())[3][1] === 'Fatura');
  await p.click('[data-act="tema"]');

  // ---- 15. v0.2'den sonra fark edilenler: Sayfalar araç çubuğu, Görüntüle sol panel başlığı ----
  await p.click('.tab[data-sekmeye="belge"]');
  await p.waitForSelector('#left .ph.lhead');
  const baslik = await p.evaluate(() => { const h = document.querySelector('#left .ph.lhead'); return { boy: h.getBoundingClientRect().height, metin: h.textContent.trim() }; });
  kontrol('Görüntüle sol panel başlığı tek satır ("Düzenle" simge düğmesi)', baslik.boy < 34 && !baslik.metin.includes('Düzenle'), JSON.stringify(baslik));
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart');
  const cubuk = await p.evaluate(() => [...document.querySelectorAll('#toolbar > *')].map((e) => e.dataset.sy || e.tagName));
  kontrol('Sayfalar: geri al / yinele başlığın yanında, sağda kopuk "Görüntüle" yok', cubuk[1] === 'geri' && cubuk[2] === 'ileri' && !cubuk.includes('goruntule'), JSON.stringify(cubuk));
  await p.click('#pgrid .pkart'); await bekle(150);
  kontrol('Seçili sayfayı açma düğmesi sağ panelde', await p.isVisible('#insp [data-sy="goruntule"]'));

  // ---- 16. Sürükle-bırak yönlendirme ve son açılan dosyalar (CDP ile gerçek dosya bırakılır) ----
  const p2 = await bag.newPage();
  p2.on('pageerror', (e) => hatalar.push(e.message));
  await p2.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p2.evaluate(() => Motor.hazir);
  const cdp = await bag.newCDPSession(p2);
  const birak = async (...yollar) => { for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 420, data: { items: [], files: yollar, dragOperationsMask: 1 } }); };
  await birak(path.join(FOTO, 'Fis_Market_08112026.jpg'), path.join(FOTO, 'Fis_Kirtasiye_05112026.jpg'));
  await p2.waitForFunction(() => D.arac === 'fotograf' && Fotograf.FT.ogeler.length === 2, null, { timeout: 10000 }).catch(() => {});
  kontrol('Yalnız fotoğraf bırakılınca Fotoğraftan PDF açıldı', await p2.evaluate(() => D.arac === 'fotograf' && Fotograf.FT.ogeler.length === 2));
  await p2.click('.rbtn[data-arac-git="giris"]');
  await birak(path.join(ORN, 'Tahakkuk_Fisi_10-2026.pdf'), path.join(FOTO, 'Fis_Akaryakit.png'));
  await p2.waitForFunction(() => D.arac === 'birlestir' && Birlestir.BR.ogeler.length === 2, null, { timeout: 10000 }).catch(() => {});
  kontrol('PDF + fotoğraf karışık bırakılınca Birleştir açıldı', await p2.evaluate(() => D.arac === 'birlestir' && Birlestir.BR.ogeler.length === 2));
  // Son açılanlar kapalıyken tarayıcı deposuna yazılmaz
  await p2.click('.rbtn[data-arac-git="giris"]');
  await birak(path.join(ORN, 'Gecici_Mizan_Ekim2026.pdf'));
  await p2.waitForFunction(() => Belgeler.liste.length === 1, null, { timeout: 10000 });
  const idbBos = await p2.evaluate(async () => (await indexedDB.databases()).every((d) => d.name !== 'evrak-masasi'));
  kontrol('Ayar kapalıyken IndexedDB\'ye hiçbir şey yazılmadı', idbBos);
  // Ayarlar'dan aç
  await p2.click('.rbtn[data-act="ayarlar"]'); await p2.check('#ayarSon'); await p2.click('.modal .btn.primary'); await bekle(300);
  await p2.click('.tab[data-sekmeye="giris"]'); await bekle(200);
  kontrol('Ayar açılınca Başlangıç\'ta "Son çalışılan dosyalar" kartı', await p2.isVisible('.sonkart'));
  await birak(path.join(ORN, 'Odeme_Dekontu_25112026.pdf'));
  await p2.waitForFunction(() => Son.liste.length === 1 && Son.liste[0].sayfa === 1, null, { timeout: 10000 }).catch(() => {});
  kontrol('Bırakılan dosya listeye girdi (ad, boyut, sayfa)', await p2.evaluate(() => Son.liste[0]?.ad === 'Odeme_Dekontu_25112026.pdf' && Son.liste[0].sayfa === 1 && !!Son.liste[0].tutamac), await p2.evaluate(() => JSON.stringify(Son.liste.map((x) => [x.tur, x.ad, x.sayfa]))));
  await birak(ORN);
  await p2.waitForFunction(() => Son.liste.some((x) => x.tur === 'klasor'), null, { timeout: 10000 }).catch(() => {});
  kontrol('Bırakılan klasör de listeye girdi', await p2.evaluate(() => Son.liste.some((x) => x.tur === 'klasor' && x.ad === 'Ornek_Tekstil_2026-10')));
  await p2.reload(); await p2.evaluate(() => Motor.hazir); await p2.waitForSelector('.sonkart .recent tr', { timeout: 5000 }).catch(() => {});
  kontrol('Sayfa yeniden açılınca liste duruyor (dosya + klasör)', (await p2.$$('.sonkart .recent tr')).length === 2);
  await p2.screenshot({ path: path.join(EKRAN, '25_son_acilanlar.png') });
  await p2.click('.sonkart tr[data-son^="dosya:"]');
  await p2.waitForFunction(() => Belgeler.etkin?.ad === 'Odeme_Dekontu_25112026.pdf', null, { timeout: 10000 }).catch(() => {});
  kontrol('Listeden tıklayınca dosya yeniden açıldı', await p2.evaluate(() => Belgeler.etkin?.ad === 'Odeme_Dekontu_25112026.pdf'));
  await p2.click('.tab[data-sekmeye="giris"]');
  await p2.click('.sonkart [data-act="sonTemizle"]'); await bekle(300);
  kontrol('Temizle listeyi boşalttı', await p2.evaluate(async () => (await Son.yukle()).length === 0) && !(await p2.$('.sonkart .recent')));
  await p2.close();

  kontrol('Konsol hatası yok', !hatalar.length, hatalar.join(' | '));
  console.log(`\n${gecti} geçti, ${kaldi} kaldı`);
  await tarayici.close();
  process.exit(kaldi ? 1 : 0);
})();
