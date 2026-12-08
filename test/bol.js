// Böl aracı (v0.4) ve Sayfalar › Ayrı PDF yap için uçtan uca deneme.
// dist/Evrak-Masasi.html file:// ile açılır; yalnızca UYDURMA fikstürler kullanılır (test/ornek-bol, test/ornek, test/ornek-ek).
// Önce: node test/bolfikstur.js (fikstürler) · Kullanım: CHR=<Chrome for Testing> PW=<playwright-core> node test/bol.js [ekran_klasoru]
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const BOL = path.join(__dirname, 'ornek-bol'), ORN = path.join(__dirname, 'ornek', 'Ornek_Tekstil_2026-10'), EK = path.join(__dirname, 'ornek-ek');
const EKRAN = process.argv[2] || path.join(__dirname, 'ekran');
const INDIR = path.join(__dirname, 'cikti', 'bol');
fs.rmSync(INDIR, { recursive: true, force: true });
fs.mkdirSync(EKRAN, { recursive: true }); fs.mkdirSync(INDIR, { recursive: true });

let gecti = 0, kaldi = 0;
const kontrol = (ad, kosul, ek = '') => { if (kosul) { gecti++; console.log('  ✓', ad); } else { kaldi++; console.log('  ✗', ad, ek); } };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
// ZIP: Python zipfile ile açılır (CRC denetimi), içi klasöre çıkarılır
const zipAc = (zip, klasor) => JSON.parse(execFileSync('python3', ['-I', '-c',
  'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); h=z.testzip(); z.extractall(sys.argv[2]); print(json.dumps({"hata":h,"adlar":z.namelist()}))', zip, klasor]).toString());

(async () => {
  const kaynakIz = [path.join(BOL, 'Kasim_2026_Dosya.pdf'), path.join(BOL, 'Kasim_2026_Dosya_yerimsiz.pdf')].map(sha);
  const tarayici = await chromium.launch({ executablePath: process.env.CHR });
  const bag = await tarayici.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const p = await bag.newPage();
  const hatalar = [];
  p.on('pageerror', (e) => hatalar.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') hatalar.push(m.text()); });
  const ekran = (ad) => p.screenshot({ path: path.join(EKRAN, ad + '.png') });
  const bekle = (ms) => p.waitForTimeout(ms);
  const indir = async (tetik, ad) => { const [d] = await Promise.all([p.waitForEvent('download'), tetik()]); const yol = path.join(INDIR, ad || d.suggestedFilename()); await d.saveAs(yol); return { yol, ad: d.suggestedFilename() }; };
  const H = () => p.evaluate(() => { const h = Bol.hesapla(Belgeler.etkin); return { n: h.parcalar.length, adlar: h.parcalar.map((x) => x.ad), sayfalar: h.parcalar.map((x) => x.sayfalar), disari: h.disari, bekliyor: h.bekliyor, hata: h.hata, tumu: h.tumu }; });
  const hazir = () => p.waitForFunction(() => Belgeler.etkin?.pdf && document.querySelector('#blgrid .blkart') && !Bol.hesapla(Belgeler.etkin).bekliyor, null, { timeout: 30000 });
  const yontem = async (y) => { await p.click(`[data-blyon="${y}"]`); await hazir(); await bekle(250); };
  const aralik = async (s) => { await p.fill('#blAralik', s); await bekle(200); };
  const kayitKapali = () => p.$eval('[data-bl="kaydet"]', (b) => b.disabled);
  const dosyaSec = async (ad) => {
    await p.click(`.fcard[title*="${ad}"]`);
    await p.waitForFunction((a) => Belgeler.etkin.ad.startsWith(a) && Belgeler.etkin.pdf, ad, { timeout: 15000 });
    if (await p.evaluate(() => D.arac === 'bol')) await hazir();
    await bekle(300);
  };
  // Kaydedilen PDF: sayfa sayısı, sayfa nesnesi sayısı (ikinci kopya var mı), yer imleri, bağlantılar, işaretler, yazılar, dönüşler
  const analiz = (dosya) => p.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const { PDFDocument, PDFDict, PDFArray, PDFName } = PDFLib, N = (s) => PDFName.of(s);
    const doc = await PDFDocument.load(bytes);
    const sayfaNesne = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && String(o.lookup(N('Type'))) === '/Page').length;
    const f = (o) => ({ ad: o.ad, s: o.sayfa, c: o.cocuk.map(f) });
    const yerimi = Bol.anahatOku(doc).map(f);
    const idx = new Map(doc.getPages().map((pg, i) => [pg.ref.toString(), i]));
    const bag = []; let isaret = 0;
    doc.getPages().forEach((pg) => {
      const a = pg.node.lookup(N('Annots'));
      if (!(a instanceof PDFArray)) return;
      for (let k = 0; k < a.size(); k++) {
        const d = a.lookup(k);
        if (String(d.lookup(N('Subtype'))) === '/Link') { const D = d.lookup(N('Dest')); bag.push(D instanceof PDFArray ? idx.get(D.get(0).toString()) ?? 'parca-disi' : d.lookup(N('A')) ? 'eylem' : 'yok'); } else isaret++;
      }
    });
    const pdf = await Motor.ac(bytes.slice(), () => null), yazi = [], donus = [];
    for (let i = 1; i <= pdf.numPages; i++) { const s = await pdf.getPage(i); donus.push(s.rotate); yazi.push((await s.getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').slice(0, 160)); }
    await pdf.destroy();
    return { n: doc.getPageCount(), sayfaNesne, yerimi, bag, isaret, yazi, donus, boyut: bytes.length };
  }, fs.readFileSync(dosya).toString('base64'));

  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.evaluate(() => Motor.hazir);
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('evrak.yazar', '"Muhasebe"'); });

  // ---- 1) Yeri: Başlangıç kartı, sol şerit, belge yokken boş ekran, komut paleti ----
  console.log('1) Yeri');
  kontrol('Başlangıç\'ta "Böl" kartı (v0.5: 7 kart)', await p.isVisible('.task[data-act="bolAc"]') && (await p.$$('.task')).length === 7);
  await ekran('30_baslangic_v04');
  kontrol('Sol şeritte Böl, Sayfalar\'ın altında', await p.evaluate(() => { const r = [...document.querySelectorAll('#rail .rbtn')].map((x) => x.dataset.aracGit); return r.indexOf('bol') === r.indexOf('sayfalar') + 1; }));
  await p.click('.rbtn[data-arac-git="bol"]'); await bekle(200);
  kontrol('Belge yokken "Önce bir PDF açın"', (await p.textContent('#center')).includes('Önce bir PDF açın'));
  kontrol('Durum çubuğunda v0.5', (await p.textContent('#status')).includes('v0.5'));

  const [s1] = await Promise.all([p.waitForEvent('filechooser'), p.click('#center [data-act="dosyaAc"]')]);
  await s1.setFiles([...['Kasim_2026_Dosya.pdf', 'Kasim_2026_Dosya_yerimsiz.pdf', 'Tarama_Ayracli.pdf'].map((f) => path.join(BOL, f)),
    ...['Tarama_Cift_Tarafli.pdf', 'Baglantili_Kapanis_Dosyasi.pdf', 'Ekim_2026_KDV_Paketi.pdf'].map((f) => path.join(ORN, f)),
    path.join(__dirname, 'cikti', 'birlestir', 'paket.pdf'), path.join(EK, 'eImzali_Dekont.pdf')]);
  await p.waitForFunction(() => Belgeler.liste.length === 8 && D.arac === 'bol', null, { timeout: 15000 });
  kontrol('Belge yokken Böl\'den dosya açınca Böl\'de kalınıyor', await p.evaluate(() => D.arac === 'bol'));
  await dosyaSec('Kasim_2026_Dosya.pdf');
  await p.keyboard.press('Control+k'); await p.keyboard.type('böl'); await bekle(150);
  const palet = await p.$$eval('.palette .pitem span', (x) => x.map((y) => y.textContent));
  kontrol('Komut paleti: Böl, Her sayfayı ayrı kaydet, Yer imlerine göre böl', ['Böl', 'Her sayfayı ayrı kaydet', 'Yer imlerine göre böl'].every((k) => palet.includes(k)), JSON.stringify(palet));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+k'); await p.keyboard.type('ayrı pdf'); await bekle(150);
  kontrol('Komut paleti: Seçilenleri ayrı PDF yap', (await p.$$eval('.palette .pitem span', (x) => x.map((y) => y.textContent))).includes('Seçilenleri ayrı PDF yap'));
  await p.keyboard.press('Escape');

  // ---- 2) Aralık ----
  console.log('2) Aralık');
  await yontem('aralik');
  kontrol('Aralık boşken bütün dosya tek kutu, Kaydet kapalı', (await H()).tumu && await kayitKapali());
  await aralik('1-3, 5, 8-10');
  let h = await H();
  kontrol('"1-3, 5, 8-10" → 3 parça', h.n === 3 && JSON.stringify(h.sayfalar) === '[[0,1,2],[4],[7,8,9]]', JSON.stringify(h.sayfalar));
  kontrol('Adlar şablondan: Kasim_2026_Dosya_01_s1-3 …', JSON.stringify(h.adlar) === '["Kasim_2026_Dosya_01_s1-3.pdf","Kasim_2026_Dosya_02_s5.pdf","Kasim_2026_Dosya_03_s8-10.pdf"]', JSON.stringify(h.adlar));
  kontrol('Izgarada 3 renkli kutu, dışarıda kalanlar soluk (4, 6–7, 11–40)', (await p.$$('#blgrid .blkutu:not(.disari)')).length === 3 && (await p.$$('#blgrid .blkutu.disari .blkart')).length === 33);
  kontrol('Durum çubuğu: 3 dosya · 33 sayfa dışarıda', /3\s*dosya/.test(await p.textContent('#status')) && /33\s*sayfa dışarıda/.test(await p.textContent('#status')));
  await p.waitForFunction(() => document.querySelectorAll('#blgrid .pres img').length >= 10, null, { timeout: 15000 }).catch(() => {});
  await ekran('31_bol_aralik');
  for (const yanlis of ['0', '41', '5-3', 'a']) {
    await aralik(yanlis);
    kontrol(`Geçersiz aralık "${yanlis}": alan kırmızı, Kaydet kapalı`, await p.$eval('#blAralik', (i) => i.classList.contains('gecersiz')) && await kayitKapali());
  }
  await aralik('1-3, 5, 8-10');
  await p.check('#blKalan'); await bekle(200);
  h = await H();
  kontrol('"Kalan sayfalar da ayrı" → 6 parça, dışarıda sayfa yok', h.n === 6 && h.disari === 0, JSON.stringify(h.sayfalar.map((x) => x.length)));
  await p.uncheck('#blKalan'); await bekle(150);

  // ---- 3) Makas ----
  console.log('3) Makas');
  await aralik('');
  await p.click('#blgrid .blkes[data-kes="4"]'); await bekle(200);
  kontrol('Makas: 4. sayfadan sonra kes → aralık "1-4, 5-40"', (await p.inputValue('#blAralik')) === '1-4, 5-40', await p.inputValue('#blAralik'));
  await p.click('#blgrid .blkes.ara[data-kes="4"]'); await bekle(200);
  kontrol('Parçalar arasındaki makasa tıklayınca birleşiyor (aralık boşaldı)', (await p.inputValue('#blAralik')) === '' && (await H()).tumu);
  await p.click('#blgrid .blkart[data-bi="7"]'); await p.keyboard.press('k'); await bekle(200);
  kontrol('K kısayolu: 8. sayfa seçiliyken → "1-7, 8-40"', (await p.inputValue('#blAralik')) === '1-7, 8-40', await p.inputValue('#blAralik'));

  // ---- 4) Her N sayfa ----
  console.log('4) Her N sayfa');
  await yontem('her');
  await p.click('[data-bln="1"]'); await bekle(300);
  h = await H();
  kontrol('Her sayfa ayrı: 40 parça, _01_s1 … _40_s40', h.n === 40 && h.adlar[0] === 'Kasim_2026_Dosya_01_s1.pdf' && h.adlar[39] === 'Kasim_2026_Dosya_40_s40.pdf', `${h.n} ${h.adlar[0]} ${h.adlar[39]}`);
  await ekran('33_bol_her_sayfa');
  await p.fill('#blN', '7'); await bekle(250);
  h = await H();
  kontrol('Her 7 sayfa: 6 parça (son parça 5 sayfa)', h.n === 6 && h.sayfalar[5].length === 5, JSON.stringify(h.sayfalar.map((x) => x.length)));
  await p.click('[data-bln="2"]'); await bekle(250);
  kontrol('Her 2 sayfa: 20 parça', (await H()).n === 20);
  await p.click('[data-bln="1"]'); await bekle(250);
  const hz = await indir(() => p.click('[data-bl="kaydet"]'));
  const zh = zipAc(hz.yol, path.join(INDIR, 'her'));
  kontrol('Her sayfa ayrı → tek ZIP: 40 dosya, CRC sağlam, adlar ASCII', hz.ad === 'Kasim_2026_Dosya_parcalar.zip' && zh.hata === null && zh.adlar.length === 40 && zh.adlar.every((a) => /^[\x20-\x7e]+$/.test(a)), `${hz.ad} ${zh.hata} ${zh.adlar.length}`);
  const her15 = await analiz(path.join(INDIR, 'her', 'Kasim_2026_Dosya_22_s22.pdf'));
  kontrol('22. sayfa dosyası: 1 sayfa, ÖRN2026000215 faturası, tek sayfa nesnesi', her15.n === 1 && her15.sayfaNesne === 1 && /ÖRN2026000215/.test(her15.yazi[0]), JSON.stringify(her15.yazi));
  kontrol('22. sayfa dosyasında yer imi: üst başlığı parçada olmayan "ORN2026000215 · Prova Elektrik" bir üst düzeye çıktı', her15.yerimi.length === 1 && her15.yerimi[0].ad === 'ORN2026000215 · Prova Elektrik' && her15.yerimi[0].s === 0 && !her15.yerimi[0].c.length, JSON.stringify(her15.yerimi));

  // ---- 5) Belgelere göre (yer imli) ----
  console.log('5) Belgelere göre');
  await yontem('belge');
  h = await H();
  const ilkYedi = ['KDV_Beyannamesi.pdf', 'Tahakkuk_Fisi.pdf', 'Aciklama_Notu.pdf', 'Odeme_Dekontu.pdf', 'Gecici_Mizan.pdf', 'Kapanis_Kontrol_Listesi.pdf', 'Fatura_ORN2026000201_Deneme_Gida.pdf'];
  kontrol('Yer imlerinden 39 belge (6 + 33 fatura)', h.n === 39 && h.sayfalar[0].length === 2, `${h.n}`);
  kontrol('Adlar: KDV_Beyannamesi, Tahakkuk_Fisi … Fatura_ORN2026000201_Deneme_Gida', JSON.stringify(h.adlar.slice(0, 7)) === JSON.stringify(ilkYedi), JSON.stringify(h.adlar.slice(0, 7)));
  kontrol('Son fatura: Fatura_ORN2026000233_Taslak_Otomotiv', h.adlar[38] === 'Fatura_ORN2026000233_Taslak_Otomotiv.pdf', h.adlar[38]);
  kontrol('Panelde "yer imlerinden alındı" notu', (await p.textContent('#blNot')).includes('yer imlerinden'));
  await ekran('32_bol_belgeler');
  // Makasla düzeltme (yöntem değişmez), Esc ile sıfırlama
  await p.click('#blgrid .blkes.ara[data-kes="2"]'); await bekle(200);
  h = await H();
  kontrol('Makas (belgelere göre): beyanname + tahakkuk birleşti → 38 parça, "Kesimleri sıfırla" görünüyor', h.n === 38 && h.sayfalar[0].length === 3 && await p.isVisible('[data-bl="duzeltSifirla"]'));
  await p.keyboard.press('Escape'); await bekle(200);
  kontrol('Esc: kesimler sıfırlandı → 39 parça', (await H()).n === 39);
  // Bir adı elle değiştir
  await p.fill('#blListe input[data-blad="2-2"]', 'Tahakkuk_Kasim'); await p.press('#blListe input[data-blad="2-2"]', 'Enter'); await p.click('#blgrid'); await bekle(200);
  kontrol('Ad listede elle değiştirilebiliyor', (await H()).adlar[1] === 'Tahakkuk_Kasim.pdf', (await H()).adlar[1]);
  const bz = await indir(() => p.click('[data-bl="kaydet"]'));
  const zb = zipAc(bz.yol, path.join(INDIR, 'belge'));
  kontrol('Belgelere göre ZIP: 39 dosya, CRC sağlam', zb.hata === null && zb.adlar.length === 39 && zb.adlar.includes('Tahakkuk_Kasim.pdf'), `${zb.adlar.length}`);
  const kdv = await analiz(path.join(INDIR, 'belge', 'KDV_Beyannamesi.pdf'));
  kontrol('KDV_Beyannamesi.pdf: 2 sayfa, yer imi "KDV beyannamesi · Ekim 2026", ikinci kopya yok', kdv.n === 2 && kdv.sayfaNesne === 2 && kdv.yerimi[0]?.ad === 'KDV beyannamesi · Ekim 2026' && /BEYANNAMES/.test(kdv.yazi[0]), JSON.stringify(kdv.yerimi));
  const f201 = await analiz(path.join(INDIR, 'belge', 'Fatura_ORN2026000201_Deneme_Gida.pdf'));
  kontrol('Fatura 201 dosyasında iç içe yer imi: "Satış faturaları" › "ORN2026000201 · Deneme Gıda"', f201.yerimi.length === 1 && f201.yerimi[0].ad === 'Satış faturaları' && f201.yerimi[0].c[0]?.ad === 'ORN2026000201 · Deneme Gıda', JSON.stringify(f201.yerimi));
  // Üst başlıklar
  await p.click('[data-blduzey="ust"]'); await hazir(); await bekle(200);
  h = await H();
  kontrol('Üst başlıklar: 7 parça, son parça "Satis_faturalari" 33 sayfa', h.n === 7 && h.adlar[6] === 'Satis_faturalari.pdf' && h.sayfalar[6].length === 33, JSON.stringify(h.adlar));
  await p.click('#blgrid .blkes.ara[data-kes="7"]'); await bekle(200); // kontrol listesini faturalarla birleştir, sonra tekrar ayır
  await p.click('#blgrid .blkes[data-kes="7"]'); await bekle(200);
  kontrol('Makas iki kez: aynı yere geri döndü (7 parça, değişiklik yok)', (await H()).n === 7 && !(await p.isVisible('[data-bl="duzeltSifirla"]')));
  // Tek parça kaydedilsin diye aralıkla yalnız fatura başlığı
  await p.click('[data-blduzey="alt"]'); await hazir();

  // ---- 13) Tek parça → PDF, yeni sekmede açılıyor ----
  console.log('13) Tek parça');
  await yontem('aralik');
  await aralik('8-40');
  const tek = await indir(() => p.click('[data-bl="kaydet"]'));
  await p.waitForFunction(() => Belgeler.liste.length === 9 && Belgeler.etkin.ad.startsWith('Kasim_2026_Dosya_01_s8-40'), null, { timeout: 10000 });
  const tekA = await analiz(tek.yol);
  kontrol('Tek parça PDF olarak indi: Kasim_2026_Dosya_01_s8-40.pdf, 33 sayfa', tek.ad === 'Kasim_2026_Dosya_01_s8-40.pdf' && tekA.n === 33 && tekA.sayfaNesne === 33, `${tek.ad} ${tekA.n}`);
  kontrol('Tek parçada yer imleri: "Satış faturaları" altında 33 fatura', tekA.yerimi.length === 1 && tekA.yerimi[0].c.length === 33, JSON.stringify(tekA.yerimi.map((y) => y.ad)));
  kontrol('Sonuç yeni sekmede, Görüntüle\'de açıldı', await p.evaluate(() => D.arac === 'goruntule' && Belgeler.etkin.ad === 'Kasim_2026_Dosya_01_s8-40.pdf'));

  // ---- 6) Belgelere göre (yer imsiz): sayfa yazısından ----
  console.log('6) Yer imsiz');
  await p.click('.rbtn[data-arac-git="bol"]');
  await dosyaSec('Kasim_2026_Dosya_yerimsiz');
  await yontem('belge');
  h = await H();
  kontrol('Yer imsiz: sayfa yazısından 39 belge, adlar aynı', h.n === 39 && JSON.stringify(h.adlar.slice(0, 7)) === JSON.stringify(ilkYedi), JSON.stringify(h.adlar.slice(0, 8)));
  kontrol('Panelde "yer imi yok … öneri" notu', (await p.textContent('#blNot')).includes('yer imi yok'));
  kontrol('Beyannamenin "(devam)" sayfası ayrılmadı', JSON.stringify(h.sayfalar[0]) === '[0,1]');
  await dosyaSec('Ekim_2026_KDV_Paketi');
  h = await H();
  kontrol('Ekim KDV paketi (8 s): 6 belge, yazısız sayfa dekonta eklendi', h.n === 6 && JSON.stringify(h.sayfalar[2]) === '[3,4]', JSON.stringify(h.adlar) + JSON.stringify(h.sayfalar));
  kontrol('Ekim paketinde iki fatura numarası ve alıcısıyla', h.adlar.filter((a) => /^Fatura_ORN\d{10}_[A-Z][a-z]+_[A-Z][a-z]+\.pdf$/.test(a)).length === 2, JSON.stringify(h.adlar));

  // ---- 7) Bölüm 3'ün paketi asıl dosyalarına ayrılıyor ----
  console.log('7) Bölüm 3 paketi');
  await dosyaSec('paket');
  h = await H();
  kontrol('Bölüm 3 paketi → asıl 4 dosya adıyla', JSON.stringify(h.adlar) === '["KDV_Beyannamesi_Ekim2026.pdf","Tahakkuk_Fisi_10-2026.pdf","Odeme_Dekontu_25112026.pdf","Fis_Market_08112026.pdf"]', JSON.stringify(h.adlar));

  // ---- 9) Boş sayfadan ----
  console.log('9) Boş sayfadan');
  await dosyaSec('Tarama_Ayracli');
  await yontem('belge');
  kontrol('Taranmış dosyada belgelere göre: "yazı bulunamadı" uyarısı', (await p.textContent('#blNot')).includes('bulunamadı'));
  await yontem('bos');
  h = await H();
  kontrol('Boş sayfadan: 3 parça, ayraçlar (2, 5) atıldı', h.n === 3 && JSON.stringify(h.sayfalar) === '[[0],[2,3],[5]]', JSON.stringify(h.sayfalar));
  await ekran('35_bol_bos_sayfa');
  const tz = await indir(() => p.click('[data-bl="kaydet"]'));
  const ztz = zipAc(tz.yol, path.join(INDIR, 'tarama'));
  kontrol('Tarama ZIP: 3 dosya', ztz.adlar.length === 3 && ztz.hata === null, JSON.stringify(ztz.adlar));

  // ---- 8) Boyut sınırı ----
  console.log('8) Boyut sınırı');
  await dosyaSec('Tarama_Cift_Tarafli');
  await yontem('boyut');
  await p.fill('#blSinir', '0.25'); await p.press('#blSinir', 'Tab'); await hazir(); await bekle(200);
  h = await H();
  kontrol('0,25 MB sınırla 600 KB taranmış dosya birden çok parçaya ayrıldı', h.n >= 3, `${h.n}`);
  await ekran('34_bol_boyut');
  await p.click('[data-blcikti="ayri"]');
  const gelen = [];
  const dinle = (d) => gelen.push(d);
  p.on('download', dinle);
  await p.click('[data-bl="kaydet"]');
  await p.waitForFunction((n) => document.querySelector('#toast')?.textContent.includes('İndirilenler'), h.n, { timeout: 15000 });
  await bekle(800);
  p.off('download', dinle);
  const boyutlar = [];
  for (const d of gelen) { const y = path.join(INDIR, 'boyut_' + d.suggestedFilename()); await d.saveAs(y); boyutlar.push(fs.statSync(y).size); }
  kontrol('"Ayrı ayrı": her parça ayrı indi', gelen.length >= h.n, `${gelen.length}/${h.n}`);
  kontrol('Hiçbir parça 0,25 MB sınırını aşmıyor', boyutlar.length && boyutlar.every((x) => x <= 0.25 * 1048576), JSON.stringify(boyutlar));
  await p.click('[data-blcikti="zip"]');
  await p.fill('#blSinir', '0.05'); await p.press('#blSinir', 'Tab'); await hazir(); await bekle(200);
  kontrol('Tek sayfası sınırı aşan dosyada uyarı', (await p.textContent('#blUyari')).includes('tek başına'));

  // ---- 10–11) Bağlantılar ve şişme ----
  console.log('10) Bağlantılar');
  await dosyaSec('Baglantili_Kapanis');
  const bg = await p.evaluate(async () => {
    const b = Belgeler.etkin, b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    return { iki: b64(await Bol.parcaBaytlari(b, [0, 1])), bir: b64(await Bol.parcaBaytlari(b, [0])), iki2: b64(await Bol.parcaBaytlari(b, [1])) };
  });
  for (const [k, v] of Object.entries(bg)) fs.writeFileSync(path.join(INDIR, `bag_${k}.pdf`), Buffer.from(v, 'base64'));
  const bIki = await analiz(path.join(INDIR, 'bag_iki.pdf')), bBir = await analiz(path.join(INDIR, 'bag_bir.pdf')), bIki2 = await analiz(path.join(INDIR, 'bag_iki2.pdf'));
  const icBag = (a) => a.bag.filter((x) => typeof x === 'number');
  kontrol('İki sayfa birlikte: iç bağlantı yeni sayfaya gidiyor', icBag(bIki).length > 0 && icBag(bIki).every((x) => x >= 0 && x < 2), JSON.stringify(bIki.bag));
  kontrol('Hedefi parçada olmayan bağlantı kaldırıldı (parça dışı bağlantı yok)', !bBir.bag.includes('parca-disi') && !bIki2.bag.includes('parca-disi') && icBag(bBir).length + icBag(bIki2).length < icBag(bIki).length + 1, JSON.stringify([bBir.bag, bIki2.bag]));
  const asil = fs.statSync(path.join(ORN, 'Baglantili_Kapanis_Dosyasi.pdf')).size;
  kontrol('Tek sayfalık parçalarda öbür sayfanın kopyası sürüklenmedi (1 sayfa nesnesi, asıl dosyadan küçük)', bBir.sayfaNesne === 1 && bIki2.sayfaNesne === 1 && bBir.boyut < asil && bIki2.boyut < asil, `${bBir.boyut} ${bIki2.boyut} / ${asil}`);

  // ---- 15) e-İmzalı ve şifreli ----
  console.log('15) e-İmza ve şifre');
  await dosyaSec('eImzali_Dekont');
  kontrol('e-İmzalı dosyada uyarı', (await p.textContent('#blUyari')).includes('e-İmzalı'));
  const [s2] = await Promise.all([p.waitForEvent('filechooser'), p.click('.tab.add')]);
  await s2.setFiles(path.join(EK, 'Sifreli_Tahakkuk.pdf'));
  await p.waitForSelector('#pdfSifre'); await p.fill('#pdfSifre', '1234'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => Belgeler.etkin.ad.startsWith('Sifreli') && Belgeler.etkin.pdf, null, { timeout: 10000 });
  await p.waitForSelector('#blUyari'); await bekle(300);
  kontrol('Şifreli dosyada uyarı, Kaydet kapalı', (await p.textContent('#blUyari')).includes('Şifreli') && await kayitKapali());

  // ---- 14) İşaretli ve Sayfalar'da düzenlenmiş belge ----
  console.log('14) İşaret ve düzen');
  await dosyaSec('Kasim_2026_Dosya_yerimsiz');
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart');
  await p.click('#pgrid .pkart[data-pk="0"]'); await p.keyboard.press('r'); await bekle(150);
  await p.click('#pgrid .pkart[data-pk="3"]'); await p.keyboard.press('Delete'); await bekle(250);
  await p.evaluate(() => { const b = Belgeler.etkin; Isaret.kayitNoktasi(b); b.isaretler.push({ id: 'bol1', tur: 'kutu', sayfa: 2, renk: '#e11d48', rects: [[60, 60, 200, 40]], metin: 'Kontrol', yazar: 'Muhasebe', zaman: Date.now() }); b.degisti = true; });
  await p.click('.rbtn[data-arac-git="bol"]'); await hazir();
  await yontem('aralik'); await aralik('1-3, 4');
  kontrol('İşaret uyarısı panelde', (await p.textContent('#blUyari')).includes('1 işaret'));
  const iz = await indir(() => p.click('[data-bl="kaydet"]'));
  const zi = zipAc(iz.yol, path.join(INDIR, 'isaretli'));
  const i1 = await analiz(path.join(INDIR, 'isaretli', zi.adlar[0])), i2 = await analiz(path.join(INDIR, 'isaretli', zi.adlar[1]));
  kontrol('Parçada Sayfalar düzeni: 1. sayfa 90° döndü', i1.donus[0] === 90, JSON.stringify(i1.donus));
  kontrol('Parçada işaret var (3. sayfa, tahakkuk)', i1.isaret === 1 && /TAHAKKUK/.test(i1.yazi[2]), `${i1.isaret}`);
  kontrol('Silinen açıklama notu parçada yok: 4. sayfa dekont', /DEKONT/.test(i2.yazi[0]), i2.yazi[0]);

  // ---- 16) Sayfalar › Ayrı PDF yap ----
  console.log('16) Ayrı PDF yap');
  await dosyaSec('Kasim_2026_Dosya.pdf');
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart'); await bekle(300);
  kontrol('Sayfalar araç çubuğunda "Ayrı PDF yap" (seçim yokken kapalı)', await p.$eval('#toolbar [data-sy="ayriPdf"]', (b) => b.disabled));
  await p.click('#pgrid .pkart[data-pk="6"]'); await p.click('#pgrid .pkart[data-pk="1"]', { modifiers: ['ControlOrMeta'] }); await p.click('#pgrid .pkart[data-pk="3"]', { modifiers: ['ControlOrMeta'] });
  kontrol('Seçim bölümünde "Ayrı PDF yap" ve "Böl\'de aç"', await p.isVisible('#insp [data-sy="ayriPdf"]') && await p.isVisible('#insp [data-sy="bolde"]'));
  await ekran('36_sayfalar_ayri_pdf');
  const ay = await indir(() => p.keyboard.press('e'));
  const ayA = await analiz(ay.yol);
  kontrol('E: 2, 4, 7 → Kasim_2026_Dosya_s2-4-7.pdf, 3 sayfa, belgedeki sırayla', ay.ad === 'Kasim_2026_Dosya_s2-4-7.pdf' && ayA.n === 3 && /devam/.test(ayA.yazi[0]) && /AÇIKLAMA/.test(ayA.yazi[1]) && /KONTROL/.test(ayA.yazi[2]), `${ay.ad} ${JSON.stringify(ayA.yazi.map((y) => y.slice(0, 30)))}`);
  await p.waitForFunction(() => Belgeler.etkin.ad === 'Kasim_2026_Dosya_s2-4-7.pdf', null, { timeout: 10000 });
  kontrol('Ayrı PDF yeni sekmede açıldı', true);
  // Böl'de aç
  await dosyaSec('Kasim_2026_Dosya.pdf');
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart');
  await p.click('#pgrid .pkart[data-pk="7"]'); await p.click('#pgrid .pkart[data-pk="9"]', { modifiers: ['Shift'] });
  await p.click('#insp [data-sy="bolde"]'); await hazir();
  kontrol('"Böl\'de aç": seçim aralık olarak geldi (8-10)', (await p.inputValue('#blAralik')) === '8-10' && (await H()).n === 1);
  // Görüntüle › küçük resimde sağ tık "Buradan böl"
  await p.click('.rbtn[data-arac-git="goruntule"]'); await p.waitForSelector('#left .thumb[data-goto="5"]');
  await p.click('#left .thumb[data-goto="5"]', { button: 'right' }); await hazir();
  kontrol('Görüntüle\'de sağ tık: 6. sayfadan böl → "1-5, 6-40"', (await p.inputValue('#blAralik')) === '1-5, 6-40');

  // ---- 17) Asıl dosyalar değişmedi ----
  kontrol('Asıl dosyaların baytları değişmedi', [path.join(BOL, 'Kasim_2026_Dosya.pdf'), path.join(BOL, 'Kasim_2026_Dosya_yerimsiz.pdf')].map(sha).join() === kaynakIz.join());
  kontrol('Açık belgenin kaynağı da değişmedi', await p.evaluate(async (bek) => {
    const b = Belgeler.liste.find((x) => x.ad === 'Kasim_2026_Dosya.pdf');
    const h = await crypto.subtle.digest('SHA-256', b.kaynak);
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('') === bek;
  }, kaynakIz[0]));

  // ---- 18) Koyu tema ve 1280 px ----
  await yontem('belge');
  await p.evaluate(() => { D.tema = 'koyu'; Uygulama.ciz(); }); await hazir(); await bekle(400);
  await ekran('37_bol_koyu');
  await p.evaluate(() => { D.tema = 'acik'; Uygulama.ciz(); });
  await p.setViewportSize({ width: 1280, height: 800 }); await bekle(500);
  await yontem('aralik'); await aralik('1-3, 5, 8-10'); await bekle(300);
  await ekran('38_bol_1280');
  const tasma = await p.evaluate(() => { const g = document.querySelector('#blgrid'); return g.scrollWidth > g.clientWidth + 2 || document.querySelector('#insp .scroll').scrollWidth > document.querySelector('#insp .scroll').clientWidth + 2; });
  kontrol('1280 px: ızgara ve panel yana taşmıyor', !tasma);

  kontrol('Konsolda hata yok', hatalar.length === 0, hatalar.join(' | '));
  console.log(`\n${gecti} geçti, ${kaldi} kaldı`);
  await tarayici.close();
  process.exit(kaldi ? 1 : 0);
})();
