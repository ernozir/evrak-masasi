// Küçült aracı (v0.5) için uçtan uca deneme.
// dist/Evrak-Masasi.html file:// ile açılır; yalnızca UYDURMA fikstürler kullanılır (test/ornek-kucult, test/ornek-bol, test/ornek, test/ornek-ek).
// test/ornek-kucult yoksa önce test/kucultfikstur.js çalıştırılır (büyük dosyalar depoya girmez).
// Kullanım: node derle.js && CHR=<Chrome for Testing> PW=<playwright-core> node test/kucult.js [ekran_klasoru]
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const KU = path.join(__dirname, 'ornek-kucult'), BOL = path.join(__dirname, 'ornek-bol'), ORN = path.join(__dirname, 'ornek', 'Ornek_Tekstil_2026-10'), EK = path.join(__dirname, 'ornek-ek');
const EKRAN = process.argv[2] || path.join(__dirname, 'ekran');
const INDIR = path.join(__dirname, 'cikti', 'kucult');
if (!fs.existsSync(path.join(KU, 'Antetli_Yazi_Ortak_Kaynak.pdf'))) execFileSync(process.execPath, [path.join(__dirname, 'kucultfikstur.js')], { stdio: 'inherit' });
fs.rmSync(INDIR, { recursive: true, force: true });
fs.mkdirSync(EKRAN, { recursive: true }); fs.mkdirSync(INDIR, { recursive: true });

let gecti = 0, kaldi = 0;
const kontrol = (ad, kosul, ek = '') => { if (kosul) { gecti++; console.log('  ✓', ad); } else { kaldi++; console.log('  ✗', ad, ek); } };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const MB = (n) => (n / 1048576).toFixed(2) + ' MB';
const zipAc = (zip, klasor) => JSON.parse(execFileSync('python3', ['-I', '-c',
  'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); h=z.testzip(); z.extractall(sys.argv[2]); print(json.dumps({"hata":h,"adlar":z.namelist()}))', zip, klasor]).toString());
const FIKSTUR = ['Taranmis_Faturalar_Kasim.pdf', 'Telefon_Fisleri.pdf', 'Katalog_2027.pdf', 'Kayipsiz_Tarama.pdf', 'Karma_Dokunulmaz.pdf', 'Uzun_Teblig_Nesne_Akisli.pdf', 'Antetli_Yazi_Ortak_Kaynak.pdf'].map((f) => path.join(KU, f));

(async () => {
  const kaynakIz = FIKSTUR.map(sha);
  const tarayici = await chromium.launch({ executablePath: process.env.CHR });
  const bag = await tarayici.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const p = await bag.newPage();
  const hatalar = [];
  const dinle = (pg) => { pg.on('pageerror', (e) => { hatalar.push(e.message); if (process.env.AYIKLA) console.log('     [pageerror]', e.stack); }); pg.on('console', (m) => { if (m.type() === 'error') { hatalar.push(m.text()); if (process.env.AYIKLA) console.log('     [konsol]', m.text(), JSON.stringify(m.location())); } }); };
  dinle(p);
  const ekran = (ad, pg = p) => pg.screenshot({ path: path.join(EKRAN, ad + '.png') });
  const bekle = (ms) => p.waitForTimeout(ms);
  const indir = async (tetik, ad, pg = p) => { const [d] = await Promise.all([pg.waitForEvent('download'), tetik()]); const yol = path.join(INDIR, ad || d.suggestedFilename()); await d.saveAs(yol); return { yol, ad: d.suggestedFilename() }; };
  // Seçili seviye (ya da üçü birden) hesaplanana kadar bekle
  const hazir = (hepsi = false, pg = p) => pg.waitForFunction((hepsi) => {
    const b = Belgeler.etkin, K = Kucult.KU;
    if (D.arac !== 'kucult' || !b?.pdf || !document.querySelector('#kuSahne')) return false;
    if (b.sifreli) return true;
    const s = Kucult.secim();
    return !s.bekliyor && (hepsi ? Kucult.SEVIYELER.every((x) => K.sonuc[x.id]) : !!K.sonuc[s.id]);
  }, hepsi, { timeout: 60000 });
  const dosyaSec = async (ad) => {
    await p.click(`.fcard[title*="${ad}"]`);
    await p.waitForFunction((a) => Belgeler.etkin.ad.startsWith(a) && Belgeler.etkin.pdf, ad, { timeout: 15000 });
    await bekle(200);
  };
  const kucultAc = async (hepsi) => { await p.click('.rbtn[data-arac-git="kucult"]'); await hazir(hepsi); await bekle(250); };
  const S = () => p.evaluate(() => { const K = Kucult.KU, o = {}; for (const s of Kucult.SEVIYELER) { const r = K.sonuc[s.id]; o[s.id] = r && !r.hata ? { boy: r.bytes.length, rapor: r.rapor, resimYok: !!r.resimYok } : r ? { hata: r.hata } : null; } return { ...o, sec: Kucult.secim(), seviye: K.seviye, hedef: K.hedefAcik, hedefMB: K.hedefMB }; });
  const kayitKapali = () => p.$eval('[data-ku="kaydet"]', (b) => b.disabled);
  const metin = (s) => p.textContent(s);

  // PDF çözümlemesi: sayfa sayısı, boyutları, dönüşleri, yazılar, yer imleri, işaretler, resimler; isteğe bağlı PSNR (1. sayfa, 150 dpi)
  const analiz = (kaynak, karsi) => p.evaluate(async ([kaynak, karsi]) => {
    const ub = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const al = (k) => (k.sonuc ? Kucult.KU.sonuc[k.sonuc].bytes.slice() : ub(k.b64));
    const bytes = al(kaynak);
    const { PDFDocument, PDFRawStream, PDFName, PDFRef } = PDFLib, N = (s) => PDFName.of(s);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false }), ctx = doc.context;
    const resim = [], maske = new Set();
    for (const [, o] of ctx.enumerateIndirectObjects()) if (o instanceof PDFRawStream) for (const k of ['SMask', 'Mask']) { const m = o.dict.get(N(k)); if (m instanceof PDFRef) maske.add(m.tag); }
    for (const [ref, o] of ctx.enumerateIndirectObjects()) {
      if (!(o instanceof PDFRawStream) || String(o.dict.get(N('Subtype'))) !== '/Image') continue;
      const cs = o.dict.lookup(N('ColorSpace'));
      resim.push({ w: o.dict.lookup(N('Width')).asNumber(), h: o.dict.lookup(N('Height')).asNumber(), filtre: String(o.dict.lookup(N('Filter')) || ''), cs: cs ? String(cs).slice(0, 30) : '', maske: maske.has(ref.tag), smask: !!o.dict.get(N('SMask')), boy: o.contents.length });
    }
    const pdf = await Motor.ac(bytes.slice(), () => null), yazi = [], donus = [], boyut = [], isaret = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const s = await pdf.getPage(i);
      donus.push(s.rotate); boyut.push(s.view.map(Math.round).join(','));
      yazi.push((await s.getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' '));
      for (const a of await s.getAnnotations()) if (a.subtype !== 'Link') isaret.push(a.subtype);
    }
    const yerimi = ((await pdf.getOutline()) || []).map((o) => o.title);
    let psnr = null;
    if (karsi) {
      const ciz = async (pd) => { const s = await pd.getPage(1), v = s.getViewport({ scale: 150 / 72 }), c = new OffscreenCanvas(Math.round(v.width), Math.round(v.height)), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await s.render({ canvasContext: g, viewport: v }).promise; return g.getImageData(0, 0, c.width, c.height).data; };
      const k = await Motor.ac(al(karsi), () => null);
      const a = await ciz(k), b = await ciz(pdf);
      Motor.birak(k);
      let t = 0, n = 0;
      for (let i = 0; i < Math.min(a.length, b.length); i += 4) for (let j = 0; j < 3; j++) { const d = a[i + j] - b[i + j]; t += d * d; n++; }
      psnr = Math.round(10 * Math.log10((255 * 255) / (t / n || 1e-9)) * 10) / 10;
    }
    Motor.birak(pdf);
    return { n: doc.getPageCount(), boyut, donus, yazi, yerimi, isaret, resim, psnr, bayt: bytes.length };
  }, [kaynak, karsi]);
  const dosya = (f) => ({ b64: fs.readFileSync(f).toString('base64') });

  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.evaluate(() => Motor.hazir);
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('evrak.yazar', '"Muhasebe"'); });

  // ---- 1) Yeri ----
  console.log('1) Yeri');
  kontrol('Başlangıç: Küçült kartı, 8 kart (v0.6: YENİ rozeti Ofis Dokunuşları\'da)', await p.isVisible('.task[data-act="kucultAc"]') && !(await metin('.task[data-act="kucultAc"]')).includes('YENİ') && (await p.$$('.task')).length === 8);
  kontrol('Başlangıç kartının açıklaması e-postadan söz ediyor', /e-postaya/.test(await metin('.task[data-act="kucultAc"]')));
  await ekran('40_baslangic_v05');
  kontrol('Sol şeritte Küçült, Böl\'ün altında', await p.evaluate(() => { const r = [...document.querySelectorAll('#rail .rbtn')].map((x) => x.dataset.aracGit); return r.indexOf('kucult') === r.indexOf('bol') + 1; }));
  await p.click('.rbtn[data-arac-git="kucult"]'); await bekle(200);
  kontrol('Belge yokken "Önce bir PDF açın"', (await metin('#center')).includes('Önce bir PDF açın'));
  const [s1] = await Promise.all([p.waitForEvent('filechooser'), p.click('#center [data-act="dosyaAc"]')]);
  await s1.setFiles([...FIKSTUR, path.join(BOL, 'Kasim_2026_Dosya.pdf'), path.join(ORN, 'Tarama_Cift_Tarafli.pdf'), path.join(EK, 'eImzali_Dekont.pdf')]);
  await p.waitForFunction(() => Belgeler.liste.length === 10, null, { timeout: 30000 });
  kontrol('Belge yokken Küçült\'ten dosya açınca Küçült\'te kalınıyor', await p.evaluate(() => D.arac === 'kucult'));
  await dosyaSec('Taranmis_Faturalar_Kasim'); await hazir();
  await p.keyboard.press('Control+k'); await p.keyboard.type('küçült'); await bekle(150);
  const palet = await p.$$eval('.palette .pitem span', (x) => x.map((y) => y.textContent));
  kontrol('Komut paleti: üç Küçült komutu', ['Bu belgeyi küçült', 'Küçült: hedef boyut (en fazla 10 MB)', 'Açık dosyaların hepsini küçült (ZIP)'].every((k) => palet.includes(k)), JSON.stringify(palet));
  await p.keyboard.press('Escape');

  // ---- 2) Seviyeler: taranmış faturalar ----
  console.log('2) Seviyeler');
  await p.evaluate(() => { localStorage.removeItem('evrak.kucultSeviye'); });
  await hazir(true); await bekle(300);
  let s = await S();
  const asilBoy = fs.statSync(FIKSTUR[0]).size;
  kontrol('Varsayılan seviye Dengeli, kartı seçili', s.sec.id === 'dengeli' && await p.isVisible('.kusev.on[data-kusev="dengeli"]'));
  kontrol('Üç kartta gerçek boyut', (await p.$$eval('.kusev .kuboy', (x) => x.map((y) => y.textContent))).every((t) => /\d.*(MB|KB)/.test(t)));
  kontrol(`Taranmış ${MB(asilBoy)}: Hafif > Dengeli > Güçlü`, s.hafif.boy > s.dengeli.boy && s.dengeli.boy > s.guclu.boy, `${MB(s.hafif.boy)} ${MB(s.dengeli.boy)} ${MB(s.guclu.boy)}`);
  kontrol('Dengeli ≤ 1,6 MB (%90+ küçük)', s.dengeli.boy <= 1.6 * 1048576 && s.dengeli.boy < asilBoy * 0.1, MB(s.dengeli.boy));
  kontrol('Rapor: 13 resmin 13\'ü küçüldü, atlanan yok', s.dengeli.rapor.resim === 13 && s.dengeli.rapor.degisen === 13 && !Object.keys(s.dengeli.rapor.atlanan).length);
  kontrol('Panel özeti: "13 resim küçültüldü", yazılar korunuyor', /13\s*resim küçültüldü/.test(await metin('#kuOzet')) && /Yazılar seçilebilir/.test(await metin('#kuOzet')));
  kontrol('Araç çubuğu ve durum çubuğu: önce → sonra', /→/.test(await metin('#toolbar h1')) && /→/.test(await metin('#status')));
  kontrol('Kaydedilecek ad: Taranmis_Faturalar_Kasim_kucuk.pdf', (await metin('#kuAd')) === 'Taranmis_Faturalar_Kasim_kucuk.pdf');
  await ekran('41_kucult_tarama');
  // Kalite: her seviye, 1. sayfa 150 dpi PSNR
  const esik = { hafif: 37, dengeli: 35, guclu: 28 }, kalite = {};
  for (const id of ['hafif', 'dengeli', 'guclu']) {
    const a = await analiz({ sonuc: id }, dosya(FIKSTUR[0]));
    kalite[id] = a;
    kontrol(`${id}: 13 sayfa, sayfa boyutları aynı, PSNR ${a.psnr} dB ≥ ${esik[id]}`, a.n === 13 && a.boyut.every((x) => x === '0,0,595,842') && a.psnr >= esik[id], JSON.stringify(a.boyut.slice(0, 2)));
  }
  const asilA = await analiz(dosya(FIKSTUR[0]));
  kontrol('Hiçbir resim büyümedi; Güçlü resimleri 110 dpi sınırında (A4 → en çok 1287 px)', kalite.guclu.resim.every((r, i) => r.w <= asilA.resim[i].w && r.h <= 1290) && kalite.hafif.resim.every((r) => r.h <= 2340), JSON.stringify(kalite.guclu.resim[0]));
  // Kısayollar 1/2/3
  await p.keyboard.press('1'); await bekle(250);
  kontrol('1 → Hafif seçili, tercih kalıcı', await p.isVisible('.kusev.on[data-kusev="hafif"]') && await p.evaluate(() => localStorage.getItem('evrak.kucultSeviye')) === '"hafif"');
  await p.keyboard.press('3'); await bekle(250);
  kontrol('3 → Güçlü seçili, alt bölüm boyutu güncel', await p.isVisible('.kusev.on[data-kusev="guclu"]') && (await metin('#kuAlt')).includes('Güçlü'));
  await p.keyboard.press('2'); await bekle(250);
  // Kaydet (Dengeli)
  const k1 = await indir(() => p.click('[data-ku="kaydet"]'));
  kontrol('Kaydet: Taranmis_Faturalar_Kasim_kucuk.pdf, boyutu kartla aynı', k1.ad === 'Taranmis_Faturalar_Kasim_kucuk.pdf' && fs.statSync(k1.yol).size === s.dengeli.boy, `${k1.ad} ${fs.statSync(k1.yol).size}`);
  await p.waitForFunction(() => Belgeler.etkin.ad === 'Taranmis_Faturalar_Kasim_kucuk.pdf' && Belgeler.etkin.pdf, null, { timeout: 15000 });
  kontrol('Kaydedilen dosya yeni sekmede Görüntüle\'de açıldı', await p.evaluate(() => D.arac === 'goruntule'));
  const k1A = await analiz(dosya(k1.yol), dosya(FIKSTUR[0]));
  kontrol(`Kaydedilen dosya pdf.js\'te açılıyor: 13 sayfa, PSNR ${k1A.psnr} dB`, k1A.n === 13 && k1A.psnr >= 35);

  // ---- 3) Önizleme: perde, büyüteç, sayfa ----
  console.log('3) Önizleme');
  await dosyaSec('Taranmis_Faturalar_Kasim.pdf'); await kucultAc();
  const perde = () => p.evaluate(() => ({ v: Kucult.KU.perde, clip: document.querySelector('#kuSahne .kuyeni').style.clipPath }));
  const pr0 = await perde();
  await p.keyboard.press('ArrowRight'); await bekle(100);
  const pr1 = await perde();
  kontrol('→ perdeyi kaydırıyor (%5), küçültülmüş yarı kırpılıyor', Math.abs(pr1.v - pr0.v - 0.05) < 1e-6 && pr1.clip && pr1.clip !== pr0.clip, `${pr0.v}→${pr1.v} ${pr1.clip}`);
  const sb = await p.$eval('#kuSahne', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await p.mouse.move(sb.x + sb.w * 0.5, sb.y + sb.h * 0.5); await p.mouse.down(); await p.mouse.move(sb.x + sb.w * 0.25, sb.y + sb.h * 0.5, { steps: 4 }); await p.mouse.up(); await bekle(100);
  kontrol('Perde sürüklenince %25\'e geliyor', Math.abs((await perde()).v - 0.25) < 0.03, String((await perde()).v));
  kontrol('Önizlemede iki tuval dolu (asıl ve küçültülmüş)', await p.evaluate(() => [...document.querySelectorAll('#kuSahne canvas.kuasil, #kuSahne canvas.kuyeni')].every((c) => c.width > 200)));
  await p.keyboard.press('ArrowRight', { delay: 10 }); for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowRight');
  // Yakınlaştırma (büyüteç yerine): perde yakında da çalışır
  const olc = () => p.evaluate(() => { const k = document.querySelector('#kuKaydir'), sa = document.querySelector('#kuSahne'), c = sa.querySelector('canvas.kuyeni');
    return { yuzde: document.querySelector('#toolbar .kuzoom .num').textContent, sw: sa.offsetWidth, kw: k.clientWidth, kayar: k.scrollWidth > k.clientWidth || k.scrollHeight > k.clientHeight, cw: c.width, sig: Kucult.KU.sigdir }; });
  const z0 = await olc();
  kontrol('Sığdırılmış önizleme kaymıyor', z0.sig && !z0.kayar && z0.sw <= z0.kw, JSON.stringify(z0));
  await p.keyboard.press('Control+='); await p.keyboard.press('Control+='); await p.keyboard.press('Control+=');
  await p.waitForFunction((w) => document.querySelector('#kuSahne canvas.kuyeni').width > w * 1.2 && document.querySelector('#kuSahne .kubekle').hidden, z0.cw, { timeout: 15000 }).catch(() => {});
  const z1 = await olc();
  kontrol('Ctrl +: önizleme büyüdü, yüzde arttı, alan kayıyor, tuval keskin çizildi', !z1.sig && parseInt(z1.yuzde.slice(1)) > parseInt(z0.yuzde.slice(1)) && z1.kayar && z1.sw > z0.sw && z1.cw > z0.cw * 1.2, JSON.stringify([z0, z1]));
  const kb = await p.$eval('#kuKaydir', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await p.mouse.move(kb.x + kb.w * 0.5, kb.y + kb.h * 0.5); await p.mouse.down(); await p.mouse.move(kb.x + kb.w * 0.3, kb.y + kb.h * 0.5, { steps: 4 }); await p.mouse.up(); await bekle(100);
  const pz = await p.evaluate(() => { const sa = document.querySelector('#kuSahne').getBoundingClientRect(), pr = document.querySelector('#kuSahne .kuperde').getBoundingClientRect(); return { v: Kucult.KU.perde, x: pr.left }; });
  kontrol('Yakındayken perde imlecin altına geliyor', Math.abs(pz.x - (kb.x + kb.w * 0.3)) < 3, JSON.stringify(pz));
  await p.$eval('#kuKaydir', (k) => { k.scrollTop = k.scrollHeight; }); await bekle(150);
  const et = await p.evaluate(() => { const k = document.querySelector('#kuKaydir').getBoundingClientRect(), e = document.querySelector('#kuSahne .kuet.sag').getBoundingClientRect(); return { k: [k.top, k.bottom], e: [e.top, e.bottom] }; });
  kontrol('Aşağı kaydırınca perde etiketleri görünür yerde kalıyor', et.e[0] >= et.k[0] && et.e[1] <= et.k[1], JSON.stringify(et));
  await ekran('42_kucult_yakin');
  await p.keyboard.press('Control+0'); await bekle(400);
  const z2 = await olc();
  kontrol('Ctrl 0: yeniden sığdırıldı', z2.sig && !z2.kayar && z2.yuzde === z0.yuzde, JSON.stringify(z2));
  await p.keyboard.press('b'); await bekle(100);
  kontrol('Küçült\'te büyüteç yok (B bir şey yapmaz, düğme yok)', !(await p.$('#toolbar [data-ku="buyutec"]')) && !(await p.$('#kuSahne .kulup')));
  await p.keyboard.press('PageDown'); await bekle(300);
  kontrol('PageDown: 2 / 13', /2\s*\/\s*13/.test(await metin('#toolbar .sayac')));
  await p.keyboard.press('PageUp'); await bekle(200);

  // ---- 4) Hedef boyut ----
  console.log('4) Hedef boyut');
  await p.check('#kuHedef'); await hazir(); await bekle(200);
  await p.click('[data-kuhedef="5"]'); await hazir(); await bekle(200);
  s = await S();
  kontrol('Hedef 5 MB → Hafif (sığan en kaliteli)', s.hedef && s.sec.id === 'hafif' && s.hafif.boy <= 5 * 1048576, JSON.stringify(s.sec));
  kontrol('Kartlarda "sığar" etiketi', (await p.$$('.kusev em.sigar')).length === 3);
  await p.fill('#kuHedefMB', '1'); await p.press('#kuHedefMB', 'Tab'); await hazir(); await bekle(200);
  s = await S();
  kontrol('Hedef 1 MB → Güçlü (Hafif ve Dengeli "sığmaz")', s.sec.id === 'guclu' && !s.sec.sigmadi && (await p.$$('.kusev em.sigmaz')).length === 2, JSON.stringify(s.sec));
  await p.fill('#kuHedefMB', '0.5'); await p.press('#kuHedefMB', 'Tab'); await hazir(); await bekle(300);
  await p.waitForSelector('[data-ku="bolAc"]', { timeout: 10000 }).catch(() => {}); // Böl'ün işe yarayıp yaramadığı hesaplanınca çıkar
  s = await S();
  kontrol('Hedef 0,5 MB: Güçlü bile sığmıyor, Böl önerisi görünüyor', s.sec.sigmadi && await p.isVisible('[data-ku="bolAc"]') && /Böl: 0,5 MB sınırıyla/.test(await metin('[data-ku="bolAc"]')), await metin('#insp'));
  await ekran('43_kucult_hedef_sigmaz');
  await p.click('[data-ku="bolAc"]');
  await p.waitForFunction(() => D.arac === 'bol' && Belgeler.etkin.pdf && document.querySelector('#blgrid .blkart'), null, { timeout: 20000 });
  const bl = await p.evaluate(() => ({ ad: Belgeler.etkin.ad, boy: Belgeler.etkin.boyut, sinir: Bol.BL.sinir, yontem: Bol.BL.yontem, degisti: Belgeler.etkin.degisti }));
  kontrol('Böl: küçültülmüş hâli (Güçlü) yeni sekmede, Boyut sınırı 0,5 MB', bl.ad === 'Taranmis_Faturalar_Kasim_kucuk.pdf' && bl.boy === s.guclu.boy && bl.sinir === 0.5 && bl.yontem === 'boyut', JSON.stringify(bl));
  // Resimsiz, ortak kaynaklı dosya (kullanıcı denemesi: 420 KB yazı, 0,2 MB hedef, Böl 5 parça 1,4 MB önermişti):
  // tek sayfa bile sınırı aşıyorsa Küçült Böl'ü önermez; Böl de "Küçült"e geri yollamaz.
  await dosyaSec('Antetli_Yazi_Ortak_Kaynak');
  await p.fill('#blSinir', '0.2'); await p.press('#blSinir', 'Tab');
  await p.waitForFunction(() => /indiremez/.test(document.querySelector('#blUyari')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const blU = await metin('#blUyari');
  kontrol('Böl 0,2 MB: "Sayfaların hepsi tek başına büyük; bölmek indiremez", Küçült düğmesi yok', /Sayfaların hepsi tek başına 0,2 MB'tan büyük; bölmek bunları sınırın altına indiremez/.test(blU) && /yazı tipleri/.test(blU) && !(await p.isVisible('[data-bl="kucult"]')), blU);
  await kucultAc();
  await p.fill('#kuHedefMB', '0.2'); await p.press('#kuHedefMB', 'Tab'); await hazir(); await bekle(200);
  await p.waitForFunction(() => /işe yaramaz/.test(document.querySelector('#insp .kusig')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  s = await S();
  const kuU = await metin('#insp .kusig');
  kontrol('Küçült 0,2 MB: sığmıyor, "Bölmek de işe yaramaz" ve sebebi; Böl düğmesi yok', s.sec.sigmadi && /Bölmek de işe yaramaz:.*en hafif sayfa bile tek başına 2\d\d KB/.test(kuU) && /ortak kullandığı/.test(kuU) && !(await p.isVisible('[data-ku="bolAc"]')), kuU);
  await ekran('49_kucult_bolmek_yaramaz');
  // Uyarılar uzun sayfa listesi dökmez: aralık ya da sayı
  const oz = await p.evaluate(() => [Bol.sayfaOzeti([4], 10), Bol.sayfaOzeti([0, 1, 2, 6], 10), Bol.sayfaOzeti([0, 2, 4, 6, 8], 20),
    Bol.sayfaOzeti([...Array(300).keys()].filter((i) => i % 30), 312), Bol.sayfaOzeti([0, 1, 2, 3, 4], 5)]);
  kontrol('Sayfa özeti kısa: "5. sayfa", "1-3, 7. sayfalar", "5 sayfa", "Sayfaların çoğu (290/312)", "Sayfaların hepsi"',
    JSON.stringify(oz) === JSON.stringify(['5. sayfa', '1-3, 7. sayfalar', '5 sayfa', 'Sayfaların çoğu (290/312)', 'Sayfaların hepsi']), JSON.stringify(oz));
  await p.click('.rbtn[data-arac-git="bol"]'); await p.waitForSelector('#blUyari');
  // Böl → Küçült: sayfa sınırdan büyükken uyarıdaki düğme
  await dosyaSec('Taranmis_Faturalar_Kasim.pdf');
  await p.waitForSelector('#blUyari'); await p.fill('#blSinir', '2'); await p.press('#blSinir', 'Tab'); await bekle(800);
  kontrol('Böl uyarısında "Küçült: en fazla 2 MB" düğmesi', await p.isVisible('[data-bl="kucult"]') && /en fazla 2 MB/.test(await metin('[data-bl="kucult"]')));
  await p.click('[data-bl="kucult"]'); await hazir(); await bekle(200);
  s = await S();
  kontrol('Böl\'den Küçült: hedef 2 MB → Dengeli', D_arac(await p.evaluate(() => D.arac)) && s.hedef && s.hedefMB === 2 && s.sec.id === 'dengeli', JSON.stringify(s.sec));
  await p.uncheck('#kuHedef'); await hazir(); await bekle(150);
  kontrol('Hedef kapatılınca seçili seviyeye dönülüyor', !(await S()).hedef && (await S()).sec.id === 'dengeli');
  // Görüntüle durum çubuğu ipucu
  await p.click('.rbtn[data-arac-git="goruntule"]'); await bekle(400);
  kontrol('Görüntüle: 10 MB\'tan büyük dosyada durum çubuğunda "Küçült"', await p.isVisible('#status .kuipucu-d'));
  await p.click('#status .kuipucu-d'); await hazir();
  kontrol('Durum çubuğundaki "Küçült" aracı açıyor', await p.evaluate(() => D.arac === 'kucult'));

  // ---- 5) Katalog: yazı, maske, yer imi, not ----
  console.log('5) Katalog');
  await dosyaSec('Katalog_2027'); await hazir();
  const kA = await analiz({ sonuc: 'dengeli' }, dosya(FIKSTUR[2])), kAsil = await analiz(dosya(FIKSTUR[2]));
  kontrol('Katalog: yazı harfi harfine aynı', JSON.stringify(kA.yazi) === JSON.stringify(kAsil.yazi) && kA.yazi.join('').length > 300);
  kontrol('Katalog: yer imleri (3) ve vurgu notu yerinde', JSON.stringify(kA.yerimi) === JSON.stringify(['Kapak', 'Fiyat listesi', 'Sipariş koşulları']) && kA.isaret.includes('Highlight'), JSON.stringify([kA.yerimi, kA.isaret]));
  const mk = kA.resim.filter((r) => r.maske), mkAsil = kAsil.resim.filter((r) => r.maske);
  kontrol('Şeffaflık maskesi dokunulmadan (gri, Flate)', mk.length === 1 && mk[0].filtre === '/FlateDecode' && JSON.stringify(mk) === JSON.stringify(mkAsil), JSON.stringify(mk));
  kontrol('Şeffaf grafik küçüldü ama maskesini koruyor', kA.resim.some((r) => r.smask && r.filtre === '/DCTDecode'));
  kontrol(`Katalog ${MB(kAsil.bayt)} → ${MB(kA.bayt)}, PSNR ${kA.psnr} dB`, kA.bayt < kAsil.bayt * 0.2 && kA.psnr >= 30);
  const k2 = await indir(() => p.keyboard.press('Control+s'));
  kontrol('Ctrl+S kaydediyor: Katalog_2027_kucuk.pdf', k2.ad === 'Katalog_2027_kucuk.pdf');

  // ---- 6) Kayıpsız tarama, dokunulmaz resimler, resimsiz ve zaten küçük dosyalar ----
  console.log('6) Özel durumlar');
  await dosyaSec('Kayipsiz_Tarama'); await kucultAc(true);
  s = await S();
  kontrol(`Kayıpsız (Flate, öngörücülü/öngörücüsüz/gri) ${MB(fs.statSync(FIKSTUR[3]).size)} → Dengeli ${MB(s.dengeli.boy)}`, s.dengeli.rapor.degisen === 3 && s.dengeli.boy <= 1.2 * 1048576);
  const kyA = await analiz({ sonuc: 'dengeli' }, dosya(FIKSTUR[3]));
  kontrol(`Kayıpsız: 1. sayfa PSNR ${kyA.psnr} dB, gri sayfa gri kaldı`, kyA.psnr >= 30 && kyA.resim.length === 3, JSON.stringify(kyA.resim.map((r) => r.cs)));
  await dosyaSec('Karma_Dokunulmaz'); await kucultAc(true);
  s = await S();
  kontrol('Karma: hiçbir resim değişmedi, boyut aynı', ['hafif', 'dengeli', 'guclu'].every((id) => s[id].rapor.degisen === 0 && s[id].boy === fs.statSync(FIKSTUR[4]).size));
  kontrol('Karma: rapor CMYK 1, siyah-beyaz 2, 16 bit 1, küçük resim 1', JSON.stringify(s.dengeli.rapor.atlanan) === JSON.stringify({ CMYK: 1, 'siyah-beyaz': 2, '16 bit': 1 }) && s.dengeli.rapor.ayni === 1, JSON.stringify(s.dengeli.rapor));
  kontrol('Karma: "zaten küçük" ve "olduğu gibi bırakıldı" yazıyor, Kaydet kapalı', /zaten küçük/.test(await metin('#kuOzet')) && /4\s*resim olduğu gibi bırakıldı/.test(await metin('#kuOzet')) && await kayitKapali());
  await ekran('45_kucult_dokunulmaz');
  // Nesne akışlı (PDF 1.5+) uzun yazılı dosya: küçültme dosyayı büyütmemeli (kullanıcı denemesinde mevzuat dosyası 4,2 → 5,9 MB olmuştu)
  await dosyaSec('Uzun_Teblig_Nesne_Akisli'); await kucultAc(true);
  s = await S();
  const ntBoy = fs.statSync(FIKSTUR[5]).size;
  kontrol(`Nesne akışlı uzun dosya ${MB(ntBoy)}: üç seviyede de küçülüyor (büyümüyor)`, ['hafif', 'dengeli', 'guclu'].every((id) => s[id].boy < ntBoy && s[id].rapor.degisen === 1), ['hafif', 'dengeli', 'guclu'].map((id) => MB(s[id].boy)).join(' '));
  const ntA = await analiz({ sonuc: 'dengeli' }), ntAsil = await analiz(dosya(FIKSTUR[5]));
  kontrol('Nesne akışlı: 240 sayfanın yazısı harfi harfine aynı, bağlantılar yerinde', ntA.n === 240 && JSON.stringify(ntA.yazi) === JSON.stringify(ntAsil.yazi));
  // Güvenlik ağı: kayıt geçici olarak eski yola (nesne akışları kapalı) çevrilir, dosya büyür → asıl hâli önerilir
  const ag = await p.evaluate(async (b) => {
    const v = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), eski = window.akisliKaydet;
    window.akisliKaydet = (doc) => doc.save({ useObjectStreams: false });
    try {
      const r = await Kucult.kucult(v, Kucult.SEVIYELER[0]);
      return { ayni: r.bytes === v, degisen: r.rapor.degisen, kazancYok: r.rapor.kazancYok, buyuyen: r.rapor.buyuyen, asil: v.length };
    } finally { window.akisliKaydet = eski; }
  }, fs.readFileSync(FIKSTUR[5]).toString('base64'));
  kontrol('Güvenlik ağı: sonuç büyüyorsa asıl dosya döner, "küçültüldü" denmez', ag.ayni && ag.degisen === 0 && ag.kazancYok === 1 && ag.buyuyen > ag.asil, JSON.stringify(ag));

  // Öbür araçlar da nesne akışlarını korur: Sayfalar, Böl, işaretli kayıt dosyayı şişirmemeli;
  // işaretler sıkıştırılmış akışta dursa da yeniden açılınca düzenlenebilir gelmeli (/EMIsaret imi).
  const na = await p.evaluate(async () => {
    const b = Belgeler.etkin, asil = b.bytes.length;
    const ham = (u, m) => baytAra(u, m);
    const sayfalar = await duzenBaytlari(b.kaynak || b.bytes, Array.from({ length: 240 }, (_, k) => ({ k, r: k === 0 ? 90 : 0 })));
    const bol = [await Bol.parcaBaytlari(b, Array.from({ length: 120 }, (_, k) => k)), await Bol.parcaBaytlari(b, Array.from({ length: 120 }, (_, k) => k + 120))];
    Isaret.kayitNoktasi(b);
    b.isaretler.push({ id: 'na1', tur: 'kutu', sayfa: 2, renk: '#e11d48', rects: [[60, 60, 200, 40]], metin: 'Madde 4 bak', yazar: 'Muhasebe', zaman: Date.now() }); b.degisti = true;
    const isaretli = await Isaret.kayitBaytlari(b, 'duzen');
    const bolIsaretli = await Bol.parcaBaytlari(b, [0, 1, 2]);
    b.isaretler.length = 0; b.degisti = false;
    // v0.4 ile kaydedilmiş gibi: im yok, nesne akışları kapalı (/EMVeri açıkta)
    const { PDFDocument, PDFName, PDFDict, PDFArray, PDFStream } = PDFLib, N = (s) => PDFName.of(s);
    const eskiDoc = await PDFDocument.load(isaretli, { updateMetadata: false });
    for (const pg of eskiDoc.getPages()) {
      const a = pg.node.lookup(N('Annots'));
      if (a instanceof PDFArray) for (let k = 0; k < a.size(); k++) { const d = a.lookup(k); const s = d instanceof PDFDict && d.lookup(N('AP'))?.lookup(N('N')); if (s instanceof PDFStream) s.dict.delete(N('EMIsaret')); }
    }
    const v04 = await eskiDoc.save({ useObjectStreams: false });
    const ac = async (u, ad) => {
      await dosyalariEkle([new File([u], ad, { type: 'application/pdf' })]);
      const y = Belgeler.liste.find((x) => x.ad === ad); await belgeYukle(y);
      return y.isaretler.map((a) => `${a.sayfa}:${a.metin}`);
    };
    return {
      asil, sayfalar: sayfalar.length, bol: bol[0].length + bol[1].length, isaretli: isaretli.length,
      imAcikta: ham(isaretli, '/EMIsaret'), veriAcikta: ham(isaretli, '/EMVeri'), bolIm: ham(bolIsaretli, '/EMIsaret'),
      v04Im: ham(v04, '/EMIsaret'), v04Veri: ham(v04, '/EMVeri'),
      geriIsaretli: await ac(isaretli, 'NA_isaretli.pdf'), geriBol: await ac(bolIsaretli, 'NA_bol.pdf'), geriV04: await ac(v04, 'NA_v04.pdf'),
    };
  });
  const sinir = na.asil * 1.1;
  kontrol(`Nesne akışlı: Sayfalar ${MB(na.sayfalar)}, Böl (2 parça) ${MB(na.bol)}, işaretli kayıt ${MB(na.isaretli)}; asıl ${MB(na.asil)}, hiçbiri şişmiyor`, na.sayfalar <= sinir && na.bol <= sinir * 1.15 && na.isaretli <= sinir, JSON.stringify(na));
  kontrol('İşaretin verisi sıkıştırılmış akışta, /EMIsaret imi açıkta (Böl parçasında da)', na.imAcikta && !na.veriAcikta && na.bolIm, JSON.stringify(na));
  kontrol('Yeniden açınca işaret düzenlenebilir: işaretli kayıt ve Böl parçası', JSON.stringify(na.geriIsaretli) === '["2:Madde 4 bak"]' && JSON.stringify(na.geriBol) === '["2:Madde 4 bak"]', JSON.stringify([na.geriIsaretli, na.geriBol]));
  kontrol('v0.4 ile kaydedilmiş işaretli dosya (im yok, veri açıkta) hâlâ okunuyor', !na.v04Im && na.v04Veri && JSON.stringify(na.geriV04) === '["2:Madde 4 bak"]', JSON.stringify(na.geriV04));
  await dosyaSec('Kasim_2026_Dosya'); await kucultAc(true);
  kontrol('Yalnız yazı: "küçültülecek resim yok", Kaydet kapalı', /küçültülecek resim yok/.test(await metin('#kuOzet')) && await kayitKapali());
  await dosyaSec('Tarama_Cift_Tarafli'); await kucultAc(true);
  s = await S();
  console.log(`     Tarama_Cift_Tarafli ${MB(fs.statSync(path.join(ORN, 'Tarama_Cift_Tarafli.pdf')).size)}: Hafif ${MB(s.hafif.boy)} (${s.hafif.rapor.degisen}) · Dengeli ${MB(s.dengeli.boy)} (${s.dengeli.rapor.degisen}) · Güçlü ${MB(s.guclu.boy)} (${s.guclu.rapor.degisen})`);
  kontrol('Zaten küçük tarama: hata yok, hiçbir seviye büyütmüyor, Kaydet durumu raporla tutarlı', ['hafif', 'dengeli', 'guclu'].every((id) => !s[id].hata && s[id].boy <= fs.statSync(path.join(ORN, 'Tarama_Cift_Tarafli.pdf')).size) && (await kayitKapali()) === !s.dengeli.rapor.degisen);
  await dosyaSec('eImzali_Dekont'); await kucultAc();
  kontrol('e-İmzalı dosyada uyarı', /e-İmzalı/.test(await metin('#insp')));

  // ---- 7) Sayfalar'da düzenlenmiş ve işaretli belge ----
  console.log('7) Düzen ve işaret');
  await dosyaSec('Telefon_Fisleri');
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart');
  await p.click('#pgrid .pkart[data-pk="0"]'); await p.keyboard.press('r'); await bekle(150);
  await p.click('#pgrid .pkart[data-pk="3"]'); await p.keyboard.press('Delete'); await bekle(250);
  await p.evaluate(() => { const b = Belgeler.etkin; Isaret.kayitNoktasi(b); b.isaretler.push({ id: 'ku1', tur: 'kutu', sayfa: 1, renk: '#e11d48', rects: [[60, 60, 200, 40]], metin: 'Tutar kontrol', yazar: 'Muhasebe', zaman: Date.now() }); b.degisti = true; });
  await kucultAc();
  kontrol('İşaret uyarısı panelde', /1 işaret var/.test(await metin('#insp')));
  s = await S();
  kontrol(`Telefon fişleri (5 sayfa kaldı): Dengeli ${MB(s.dengeli.boy)} ≤ 1 MB`, s.dengeli.rapor.degisen === 5 && s.dengeli.boy <= 1048576, JSON.stringify(s.dengeli.rapor));
  const k3 = await indir(() => p.click('[data-ku="kaydet"]'));
  const k3A = await analiz(dosya(k3.yol));
  kontrol('Küçültülmüş dosya ekrandaki düzende: 5 sayfa, 1. sayfa 90°', k3A.n === 5 && k3A.donus[0] === 90, JSON.stringify(k3A.donus));
  kontrol('İşaret küçültülmüş dosyada', k3A.isaret.length === 1, JSON.stringify(k3A.isaret));
  await p.waitForFunction(() => Belgeler.etkin.ad === 'Telefon_Fisleri_kucuk.pdf' && Belgeler.etkin.pdf, null, { timeout: 15000 });
  kontrol('Yeniden açılınca işaret düzenlenebilir (Evrak Masası işareti olarak okundu)', await p.evaluate(() => Belgeler.etkin.isaretler.length === 1 && Belgeler.etkin.isaretler[0].metin === 'Tutar kontrol'));

  // ---- 8) Dosya adı şablonu ----
  console.log('8) Ad şablonu');
  await dosyaSec('Katalog_2027.pdf'); await kucultAc();
  await p.fill('#kuSablon', '{AD} e-posta'); await bekle(150);
  kontrol('Şablon "{AD} e-posta" → Katalog_2027_e-posta.pdf (ASCII)', (await metin('#kuAd')) === 'Katalog_2027_e-posta.pdf', await metin('#kuAd'));
  await p.fill('#kuSablon', '{AD}_kucuk'); await bekle(150);

  // ---- 9) Toplu: ayrı sekmede 4 dosya (biri şifreli, biri yalnız yazı) ----
  console.log('9) Toplu');
  const t = await bag.newPage(); dinle(t);
  await t.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await t.evaluate(() => Motor.hazir);
  await t.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.removeItem('evrak.kucultHedefAcik'); localStorage.setItem('evrak.kucultSeviye', '"dengeli"'); });
  await t.reload(); await t.evaluate(() => Motor.hazir); await t.evaluate(() => { window.showSaveFilePicker = undefined; });
  const [s3] = await Promise.all([t.waitForEvent('filechooser'), t.click('.task[data-act="kucultAc"]')]);
  await s3.setFiles([FIKSTUR[1], FIKSTUR[3], path.join(BOL, 'Kasim_2026_Dosya.pdf')]);
  await t.waitForFunction(() => Belgeler.liste.length === 3 && D.arac === 'kucult', null, { timeout: 20000 });
  const [s4] = await Promise.all([t.waitForEvent('filechooser'), t.click('.tab.add')]);
  await s4.setFiles(path.join(EK, 'Sifreli_Tahakkuk.pdf'));
  await t.waitForSelector('#pdfSifre'); await t.fill('#pdfSifre', '1234'); await t.keyboard.press('Enter');
  await t.waitForFunction(() => Belgeler.liste.length === 4 && Belgeler.etkin.ad.startsWith('Sifreli') && Belgeler.etkin.pdf, null, { timeout: 15000 });
  await t.waitForTimeout(500);
  kontrol('Şifreli dosyada uyarı, Kaydet kapalı', /Şifreli PDF küçültülemez/.test(await t.textContent('#insp')) && await t.$eval('[data-ku="kaydet"]', (b) => b.disabled));
  kontrol('Birden çok dosya açıkken "Hepsini küçült" düğmesi', await t.isVisible('#toolbar [data-ku="toplu"]'));
  await t.click('#toolbar [data-ku="toplu"]');
  await t.waitForFunction(() => Kucult.KU.toplu?.bitti, null, { timeout: 60000 }); await t.waitForTimeout(300);
  const durumlar = await t.$$eval('#kuTablo tbody tr td.drm', (x) => x.map((y) => y.textContent.trim()));
  kontrol('Toplu tablo: 4 satır (2 küçüldü, 1 resimsiz, 1 şifreli)', durumlar.length === 4 && durumlar.filter((d) => d.startsWith('Küçültüldü')).length === 2 && durumlar.some((d) => /Resim yok/.test(d)) && durumlar.some((d) => /Şifreli/.test(d)), JSON.stringify(durumlar));
  kontrol('Alt bölüm: "ZIP olarak kaydet (3 dosya)"', /ZIP olarak kaydet \(3 dosya\)/.test(await t.textContent('#kuAlt')));
  await ekran('44_kucult_toplu', t);
  const z = await indir(() => t.click('#kuAlt [data-ku="kaydet"]'), null, t);
  const zz = zipAc(z.yol, path.join(INDIR, 'toplu'));
  kontrol(`ZIP: ${z.ad}, Python zipfile ile açılıyor`, /_kucuk\.zip$/.test(z.ad) && zz.hata === null, JSON.stringify(zz));
  kontrol('ZIP içinde 3 PDF, adlar ASCII: küçülenler _kucuk, resimsiz kendi adıyla', JSON.stringify(zz.adlar.slice().sort()) === JSON.stringify(['Kasim_2026_Dosya.pdf', 'Kayipsiz_Tarama_kucuk.pdf', 'Telefon_Fisleri_kucuk.pdf']) && zz.adlar.every((a) => /^[\x20-\x7e]+$/.test(a)), JSON.stringify(zz.adlar));
  kontrol('Resimsiz dosya ZIP\'te baytı baytına asıl hâliyle', sha(path.join(INDIR, 'toplu', 'Kasim_2026_Dosya.pdf')) === sha(path.join(BOL, 'Kasim_2026_Dosya.pdf')));
  await t.click('#insp [data-kusev="guclu"]');
  await t.waitForFunction(() => Kucult.KU.toplu?.bitti && Kucult.KU.seviye === 'guclu', null, { timeout: 60000 });
  kontrol('Toplu: seviye değişince yeniden hesaplanıyor (Güçlü)', /Güçlü/.test(await t.textContent('#status')));
  await t.click('#toolbar [data-ku="tek"]'); await t.waitForTimeout(300);
  kontrol('"Tek dosya" önizlemeye dönüyor', await t.isVisible('#kuSahne') || await t.isVisible('#insp .note.warn'));
  await t.close();

  // ---- 10) Koyu tema ve dar ekran ----
  console.log('10) Görünüm');
  await dosyaSec('Taranmis_Faturalar_Kasim.pdf'); await kucultAc();
  await p.click('[data-act="tema"]'); await bekle(400);
  kontrol('Koyu tema', await p.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await ekran('46_kucult_koyu');
  await p.click('[data-act="tema"]'); await bekle(200);
  await p.setViewportSize({ width: 1280, height: 800 }); await bekle(600);
  kontrol('1280 px: önizleme ve panel sığıyor (yatay kaydırma yok)', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#kuSahne').getBoundingClientRect().right <= document.querySelector('#insp').getBoundingClientRect().left + 1));
  await ekran('47_kucult_1280');
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.click('.rbtn[data-arac-git="giris"]').catch(() => p.evaluate(() => { D.arac = 'giris'; Uygulama.ciz(); }));
  await bekle(300);
  await ekran('48_baslangic_8_kart');

  // ---- 11) Asıl dosyalar, pypdf, konsol ----
  console.log('11) Son denetim');
  kontrol('Asıl fikstürlerin baytları değişmedi', FIKSTUR.map(sha).join() === kaynakIz.join());
  let py = null;
  try { py = JSON.parse(execFileSync('python3', ['-P', '-c', `
import sys, json, glob, os
from pypdf import PdfReader
out = []
for f in sorted(glob.glob(os.path.join(sys.argv[1], '**', '*.pdf'), recursive=True)):
    r = PdfReader(f); n = 0; ok = True
    for pg in r.pages:
        xo = pg.get('/Resources', {}).get('/XObject', {})
        for k in xo:
            o = xo[k].get_object()
            if o.get('/Subtype') == '/Image':
                d = o.get_data(); n += 1
                if not d or (o.get('/Filter') == '/DCTDecode' and d[:2] != b'\\xff\\xd8'): ok = False
    out.append([os.path.basename(f), len(r.pages), n, ok])
print(json.dumps(out))`, INDIR], { stdio: ['ignore', 'pipe', 'pipe'] }).toString()); } catch (e) { console.log('     (pypdf bulunamadı, bu denetim atlandı: pip install pypdf)'); }
  if (py) kontrol(`pypdf: ${py.length} çıktı açılıyor, resimler okunuyor`, py.length >= 5 && py.every(([, n, , ok]) => n > 0 && ok), JSON.stringify(py));
  kontrol('Konsolda hata yok', hatalar.length === 0, hatalar.slice(0, 5).join(' | '));

  console.log(`\nKüçült: ${gecti} geçti, ${kaldi} kaldı`);
  await tarayici.close();
  process.exit(kaldi ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
function D_arac(a) { return a === 'kucult'; }
