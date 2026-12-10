// Ofis Dokunuşları aracı (v0.6) için uçtan uca deneme: kaşe tasarlama, imza (fotoğraf ve çizim), sayfa numarası, filigran,
// hazır set, hafıza (yeniden yükleme, dışa ver / temizle / içe al) ve kaydedilen PDF'in yeniden açılıp ölçülmesi.
// dist/Evrak-Masasi.html file:// ile açılır; yalnızca UYDURMA belgeler ve uydurma kaşe/imza kullanılır
// (test/ornek-bol, test/ornek-ek; test/ornek-dokunus yoksa önce test/dokunusfikstur.js çalıştırılır).
// Kullanım: node derle.js && CHR=<Chrome for Testing> PW=<playwright-core> node test/dokunus.js [ekran_klasoru]
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const DOK = path.join(__dirname, 'ornek-dokunus'), BOL = path.join(__dirname, 'ornek-bol'), EK = path.join(__dirname, 'ornek-ek');
const EKRAN = process.argv[2] || path.join(__dirname, 'ekran');
const INDIR = path.join(__dirname, 'cikti', 'dokunus');
if (!fs.existsSync(path.join(DOK, 'imza_foto.jpg'))) execFileSync(process.execPath, [path.join(__dirname, 'dokunusfikstur.js')], { stdio: 'inherit' });
fs.rmSync(INDIR, { recursive: true, force: true });
fs.mkdirSync(EKRAN, { recursive: true }); fs.mkdirSync(INDIR, { recursive: true });

let gecti = 0, kaldi = 0;
const kontrol = (ad, kosul, ek = '') => { if (kosul) { gecti++; console.log('  ✓', ad); } else { kaldi++; console.log('  ✗', ad, ek); } };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const KASIM = path.join(BOL, 'Kasim_2026_Dosya.pdf'), KARISIK = path.join(DOK, 'Karisik_Sayfalar.pdf'), EIMZA = path.join(EK, 'eImzali_Dekont.pdf'), FOTO = path.join(DOK, 'imza_foto.jpg');
const KASE = ['Ayşe ÖRNEKOĞLU', 'Serbest Muhasebeci Mali Müşavir', 'Deneme Mah. Örnek Cad. No: 1 D: 2', 'Çankaya / ANKARA', 'Deneme V.D. 1111111111']; // uydurma
const yakin = (a, b, t) => Math.abs(a - b) <= t;

(async () => {
  const kaynakIz = [KASIM, KARISIK, EIMZA, FOTO].map(sha);
  const tarayici = await chromium.launch({ executablePath: process.env.CHR });
  const bag = await tarayici.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const p = await bag.newPage();
  const hatalar = [];
  p.on('pageerror', (e) => { hatalar.push(e.message); if (process.env.AYIKLA) console.log('     [pageerror]', e.stack); });
  p.on('console', (m) => { if (m.type() === 'error') { hatalar.push(m.text()); if (process.env.AYIKLA) console.log('     [konsol]', m.text()); } });
  const ekran = (ad) => p.screenshot({ path: path.join(EKRAN, ad + '.png') });
  const bekle = (ms) => p.waitForTimeout(ms);
  const metin = (s) => p.textContent(s);
  const indir = async (tetik) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }).catch(async (e) => { console.log('     [indirme yok] bildirim:', await p.textContent('#toast'), '| etkin öğe:', await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))); throw e; }), tetik()]); const yol = path.join(INDIR, d.suggestedFilename()); await d.saveAs(yol); return { yol, ad: d.suggestedFilename() }; };
  const sec = async (tetik, dosyalar) => { const [s] = await Promise.all([p.waitForEvent('filechooser'), tetik()]); await s.setFiles(dosyalar); };
  const hazir = () => p.waitForFunction(() => D.arac === 'kase' && Kase.KS.hazir && Belgeler.etkin?.pdf && document.querySelector('#ksUst') && document.querySelector('#ksAlt'), null, { timeout: 30000 });
  const belgeGec = async (ad) => { await p.evaluate((a) => { D.arac = 'kase'; belgeAc(Belgeler.liste.find((b) => b.ad === a)); }, ad); await p.waitForFunction((a) => Belgeler.etkin.ad === a && Belgeler.etkin.pdf, ad); await hazir(); await bekle(300); };
  const kaseAc = async () => { await p.click('.rbtn[data-arac-git="kase"]'); await hazir(); await bekle(300); };
  const anahtar = (bolum) => p.click(`[data-ksbol="${bolum}"] .ksanahtar span`);
  const ayar = () => p.evaluate(() => JSON.parse(JSON.stringify(Kase.KS.ayar)));
  const bosAlan = () => p.click('#ksOn', { position: { x: 12, y: 12 } });

  // Kaydedilen PDF'in çözümlemesi (pdf.js ve pdf-lib, tarayıcıda): sayfa yazıları ve yönleri, yer imleri, mavi/kırmızı
  // mürekkebin görünen sayfadaki yeri (mm), resim ve saydamlık kaynakları, eklenen içerik akışındaki "re" sayısı
  const analiz = (b64, { sayfalar = null, renk = 'mavi', olcek = 3 } = {}) => p.evaluate(async ({ b64, sayfalar, renk, olcek }) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, PDFNumber } = PDFLib, N = (s) => PDFName.of(s);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const coz = async (st) => { const f = String(st.dict.get(N('Filter')) || ''); if (!/Flate/.test(f)) return new TextDecoder('latin1').decode(st.contents); const ds = new Blob([st.contents]).stream().pipeThrough(new DecompressionStream('deflate')); return new TextDecoder('latin1').decode(await new Response(ds).arrayBuffer()); };
    const pdf = await Motor.ac(bytes.slice(), () => null), out = [];
    const HEDEF = { mavi: [33, 69, 173], kirmizi: [199, 31, 36], siyah: [26, 26, 31] }[renk];
    for (let i = 1; i <= pdf.numPages; i++) {
      if (sayfalar && !sayfalar.includes(i)) { out.push(null); continue; }
      const s = await pdf.getPage(i), vp = s.getViewport({ scale: 1 }), v3 = s.getViewport({ scale: olcek });
      const tc = await s.getTextContent(), yazilar = tc.items.filter((x) => x.str.trim()).map((x) => {
        const [a, b, c, d, e, f] = x.transform, T = v3.transform, m = [T[0] * a + T[2] * b, T[1] * a + T[3] * b, T[0] * c + T[2] * d, T[1] * c + T[3] * d, T[0] * e + T[2] * f + T[4], T[1] * e + T[3] * f + T[5]];
        return { s: x.str, duz: m[0] > 0 && Math.abs(m[1]) < 1e-3 * Math.abs(m[0]) && Math.abs(m[2]) < 1e-3 * Math.abs(m[0]) && m[3] < 0, x: m[4] / olcek, y: m[5] / olcek, w: x.width };
      });
      // Raster: hedef renge yakın piksellerin sınır kutusu (görünen sayfa, pt)
      const c = new OffscreenCanvas(Math.round(v3.width), Math.round(v3.height)), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await s.render({ canvasContext: g, viewport: v3 }).promise;
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, sayi = 0, mavi = 0, kirmizi = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const k = (y * c.width + x) * 4, r = d[k], gg = d[k + 1], bb = d[k + 2];
        if (bb > 120 && bb - r > 60 && bb - gg > 40) mavi++;
        if (r > 140 && r - gg > 80 && r - bb > 80) kirmizi++;
        if (Math.abs(r - HEDEF[0]) + Math.abs(gg - HEDEF[1]) + Math.abs(bb - HEDEF[2]) < 70) { sayi++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      const pg = doc.getPage(i - 1), res = pg.node.Resources(), xo = res?.lookup(N('XObject')), gs = res?.lookup(N('ExtGState'));
      const resim = xo instanceof PDFDict ? xo.keys().map(String).filter((k) => /^\/Image-/.test(k)).length : 0;
      const ca = gs instanceof PDFDict ? gs.keys().map((k) => gs.lookup(k)).filter((o) => o instanceof PDFDict && o.get(N('ca'))).map((o) => o.lookup(N('ca')).asNumber()) : [];
      const ic = pg.node.Contents(), akislar = ic instanceof PDFArray ? ic.asArray().map((r) => doc.context.lookup(r)) : [ic];
      const son = akislar[akislar.length - 2] || akislar[akislar.length - 1]; // pdf-lib: [q, asıl…, Q, eklenen] → eklenen sondaki
      const ekli = await coz(akislar[akislar.length - 1]);
      out.push({ W: vp.width, H: vp.height, rotate: s.rotate, yazilar, kutu: sayi ? { x: x0 / olcek, y: y0 / olcek, w: (x1 - x0 + 1) / olcek, h: (y1 - y0 + 1) / olcek } : null, mavi, kirmizi, resim, ca, cizgi: (ekli.match(/(^|\s)S(?=\s|$)/g) || []).length, akis: akislar.length, son: !!son });
    }
    const say = (l) => (l || []).reduce((t, o) => t + 1 + say(o.items), 0), yerimi = say(await pdf.getOutline());
    Motor.birak(pdf);
    return { n: doc.getPageCount(), yerimi, sayfa: out };
  }, { b64, sayfalar, renk, olcek });
  const dosya64 = (f) => fs.readFileSync(f).toString('base64');
  const MMp = 72 / 25.4, mm = (pt) => pt / MMp;
  const yaziVar = (s, t) => s.yazilar.some((y) => y.s.includes(t));
  const yaziBul = (s, t) => s.yazilar.find((y) => y.s.includes(t));

  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.evaluate(() => Motor.hazir);
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('evrak.yazar', '"Muhasebe"'); });

  // ---- 1) Yeri ----
  console.log('1) Yeri');
  kontrol('Başlangıç: 8 kart, YENİ rozeti yalnız Ofis Dokunuşları\'nda', (await p.$$('.task')).length === 8 && (await metin('.task[data-act="kaseAc"]')).includes('YENİ') && /Ofis Dokunuşları/.test(await metin('.task[data-act="kaseAc"]')) && /paraf, mühür, sayfa numarası ve filigran/.test(await metin('.task[data-act="kaseAc"]')) && !(await metin('.task[data-act="kucultAc"]')).includes('YENİ'));
  kontrol('Kart: "Ofis Dokunuşları" · "Kaşe, imza, paraf, mühür, sayfa numarası ve filigran ekleyin"', /Kaşe, imza, paraf, mühür, sayfa numarası ve filigran ekleyin/.test(await metin('.task[data-act="kaseAc"]')));
  kontrol('Sol şeritte Ofis Dokunuşları, Küçült\'ün altında', await p.evaluate(() => { const r = [...document.querySelectorAll('#rail .rbtn')].map((x) => x.dataset.aracGit); return r.indexOf('kase') === r.indexOf('kucult') + 1; }));
  await ekran('50_baslangic_8_kart');
  await sec(() => p.click('.task[data-act="kaseAc"]'), [KASIM, KARISIK, EIMZA]);
  await p.waitForFunction(() => Belgeler.liste.length === 3, null, { timeout: 30000 });
  await hazir(); await bekle(600);
  kontrol('Belge yokken karttan dosya açınca Ofis Dokunuşları\'nda kalınıyor', await p.evaluate(() => D.arac === 'kase'));
  await belgeGec('Kasim_2026_Dosya.pdf');
  const temiz = () => p.evaluate(() => { const a = Kase.KS.ayar; return ['kase', 'yazi', 'imza', 'paraf', 'muhur', 'numara', 'filigran'].every((y) => !a[y].acik) && !document.querySelector('#insp [data-ksbol].acik'); });
  kontrol('Yeni açılan belge temiz başlıyor: hiçbir bölüm açık değil', await temiz());
  await anahtar('yazi'); await bekle(200);
  const kit0 = await p.evaluate(() => Kase.KS.kitaplik.map((k) => k.ad));
  kontrol('Kitaplıkta 5 hazır yazı kaşesi; ASLI GİBİDİR seçili', ['GÖRÜLDÜ', 'ASLI GİBİDİR', 'ONAYLANDI', 'KONTROL EDİLDİ', 'TAHSİL EDİLDİ'].every((y) => kit0.includes(y)) && await p.isVisible('.kskase.on[data-kskase="hazir-asli"]'), JSON.stringify(kit0));
  kontrol('Panelde ayrı bölümler: Kaşe (kapalı), Yazı kaşesi (açık), İmza; kartlarda ad yazısı yok', await p.evaluate(() => {
    const b = [...document.querySelectorAll('#insp [data-ksbol]')].map((x) => x.dataset.ksbol + (x.classList.contains('acik') ? '+' : '-'));
    return b.slice(0, 3).join(' ') === 'kase- yazi+ imza-' && !document.querySelector('[data-ksbol="yazi"] .kskase small');
  }));
  kontrol('Önizlemede kaşe (SVG) ve alttaki şeritte 40 sayfa', await p.evaluate(() => [...document.querySelectorAll('#ksUst text')].some((t) => t.textContent === 'ASLI GİBİDİR') && document.querySelectorAll('#ksSerit .kskart').length === 40));
  await p.keyboard.press('Control+k'); await p.keyboard.type('kaşe'); await bekle(150);
  const palet = await p.$$eval('.palette .pitem span', (x) => x.map((y) => y.textContent));
  kontrol('Komut paleti "kaşe": Kaşe ve imza ekle, Kaşe tasarla (Ofis Dokunuşları grubunda)', palet.includes('Kaşe ve imza ekle') && palet.includes('Kaşe tasarla') && /Ofis Dokunuşları/.test(await metin('.palette .plist')), JSON.stringify(palet));
  await p.keyboard.press('Escape'); await bekle(100);
  await p.keyboard.press('Control+k'); await p.keyboard.type('ofis'); await bekle(150);
  kontrol('Komut paleti "ofis": araç ve bütün dokunuşları', (await p.$$eval('.palette .pitem span', (x) => x.map((y) => y.textContent))).filter((x) => /Ofis Dokunuşları|Kaşe|İmza|Sayfa numarası|Filigran/.test(x)).length >= 6);
  await p.keyboard.press('Escape');
  kontrol('Ad: araç çubuğu ve sekme "Ofis Dokunuşları"; ana kartın açıklaması altı dokunuşu sayıyor', /Ofis Dokunuşları/.test(await metin('#toolbar h1')) && /Ofis Dokunuşları/.test(await metin('#insp .itabs')) && !/Kaşe ve İmza/.test(await metin('#toolbar') + await metin('#insp .itabs')));
  kontrol('Panel iki başlıkla: "Kaşe ve imza" kaşe…mühürün, "Sayfa numarası ve filigran" numara ve filigranın önünde', await p.evaluate(() => {
    const s = [...document.querySelectorAll('#insp .scroll > .ksgrup, #insp .scroll > [data-ksbol]')].map((e) => e.dataset.ksbol || '#' + e.firstChild.textContent);
    return s.join(',') === '#Kaşe ve imza,kase,yazi,imza,paraf,muhur,#Sayfa numarası ve filigran,numara,filigran';
  }));
  await p.keyboard.press('Control+k'); await p.keyboard.type('filigran'); await bekle(150);
  kontrol('Komut paleti: Filigran ekle', (await p.$$eval('.palette .pitem span', (x) => x.map((y) => y.textContent))).includes('Filigran ekle'));
  await p.keyboard.press('Escape');

  // ---- 2) Kaşe tasarla (uydurma mali müşavir kaşesi) ----
  console.log('2) Kaşe tasarla');
  await anahtar('kase'); await bekle(200);
  kontrol('Kaşe bölümü açılınca: "Henüz kaşeniz yok" ve Yeni kaşe düğmesi', /Henüz kaşeniz yok/.test(await metin('[data-ksbol="kase"]')) && await p.isVisible('[data-ksbol="kase"] [data-ks="yeniKase"]'));
  await p.click('[data-ksbol="kase"] [data-ks="yeniKase"]'); await p.waitForSelector('.modal [data-ktsat]');
  kontrol('Şablon: Mali müşavir satırları yer tutucu olarak geliyor', (await p.$$eval('[data-ktsat]', (x) => x.map((i) => i.placeholder))).join('|') === 'Ad SOYAD|Serbest Muhasebeci Mali Müşavir|Mahalle, Cadde, No|İlçe / İL|Vergi Dairesi V.D. Vergi No');
  const satirlar = await p.$$('[data-ktsat]');
  for (let i = 0; i < KASE.length; i++) await satirlar[i].fill(KASE[i]);
  await bekle(150);
  const tasOn = await p.$$eval('#ksTasOn text', (x) => x.map((t) => t.textContent));
  kontrol('Canlı önizleme: beş satır; kaşe türü ve "üstüne yazı kutusu" seçeneği yok', KASE.every((s) => tasOn.includes(s)) && !tasOn.includes('ASLI GİBİDİR') && !(await p.$('.modal [data-ktt]')) && !(await p.$('.modal [data-ktust]')), JSON.stringify(tasOn));
  kontrol('Ölçü: 62 mm genişlik, uyarı yok', /^62 ×/.test(await metin('#ksTasOlcu')) && !(await metin('#ksTasUyari')).trim(), await metin('#ksTasOlcu'));
  kontrol('Kişi kaşesinde çerçeve yok', (await p.$$('#ksTasOn rect')).length === 0);
  await ekran('51_kase_tasarla');
  await p.click('.modal .btn.primary'); await bekle(500);
  const kisi = await p.evaluate(() => Kase.KS.kitaplik.find((k) => k.alt === 'kisi'));
  kontrol('Kaydedildi: adı ilk satır, seçili ve açık', kisi && kisi.ad === KASE[0] && (await ayar()).kase.id === kisi.id && (await ayar()).kase.acik);
  kontrol('Panelde kaşe kartı (adsız) ve gerçek ölçü (62 × … mm)', await p.isVisible(`.kskase.on[data-kskase="${kisi.id}"]`) && !(await p.$(`.kskase[data-kskase="${kisi.id}"] small`)) && /62 ×/.test(await metin('#ksKaseKonum')), await metin('#ksKaseKonum'));
  const k2b = await p.evaluate(() => { const b = Belgeler.etkin, d = b.boyutlar[0], k = Kase.sayfaOgeleri(Kase.KS.ayar, { i: 0, n: 40, W: d.w, H: d.h }).kutular; return { kase: k.kase, yazi: k.yazi }; });
  kontrol('İki kaşe birlikte: yazı kaşesi kendiliğinden kişi kaşesinin üstüne geçti, ortalı, üst üste binmiyor',
    k2b.kase && k2b.yazi && k2b.yazi.y + k2b.yazi.h <= k2b.kase.y && yakin(k2b.yazi.x + k2b.yazi.w / 2, k2b.kase.x + k2b.kase.w / 2, 1), JSON.stringify(k2b));

  // ---- 3) İmza: fotoğraftan ve çizerek ----
  console.log('3) İmza');
  await anahtar('imza'); await bekle(200);
  kontrol('İmza bölümünde sabit not: "e-imza yerine geçmez"', (await metin('[data-ksbol="imza"]')).includes('Eklenen imza, paraf ve mühür birer görseldir, e-imza yerine geçmez.'));
  await sec(() => p.click('[data-ks="imzaFoto"]'), FOTO);
  await p.waitForSelector('.modal #ksImzaOn img', { timeout: 20000 });
  await p.fill('#ksImzaAd', 'Uydurma imza (foto)');
  await ekran('52_imza_foto');
  await p.click('.modal .btn.primary'); await bekle(500);
  const fotoIm = await p.evaluate(async () => {
    const k = Kase.KS.kitaplik.find((x) => x.tur === 'imza'), im = new Image(); im.src = k.veri; await im.decode();
    const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, im.width, im.height).data; let saydam = 0, murekkep = 0, mavi = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] === 0) saydam++; if (d[i + 3] > 200) { murekkep++; if (d[i + 2] > d[i] + 60) mavi++; } }
    return { ad: k.ad, png: k.veri.startsWith('data:image/png'), w: im.width, h: im.height, kose: [0, im.width - 1, (im.height - 1) * im.width].map((j) => d[j * 4 + 3]), saydam: saydam / (d.length / 4), murekkep, mavi, sec: Kase.KS.ayar.imza.id === k.id };
  });
  kontrol('Fotoğraftan imza: PNG, kâğıt saydam (köşeler ve yüzeyin çoğu)', fotoIm.png && fotoIm.kose.every((a) => a === 0) && fotoIm.saydam > 0.6, JSON.stringify(fotoIm));
  kontrol('Mürekkep korunuyor ve maviye boyanıyor; kırpıldı (fotoğraftan küçük)', fotoIm.murekkep > 2000 && fotoIm.mavi / fotoIm.murekkep > 0.95 && fotoIm.w < 1300 && fotoIm.h < 700, JSON.stringify(fotoIm));
  await p.click('[data-ks="imzaCiz"]'); await p.waitForSelector('.modal #ksCizTuval');
  kontrol('İmza bölümünden açılan pencere: "İmza çiz", "imzanızı atın"', /^İmza çiz/.test((await metin('.modal')).trim()) && /imzanızı atın/.test(await metin('.modal')) && !/paraf/i.test(await metin('.modal .hint')), (await metin('.modal')).slice(0, 80));
  await p.click('.modal [data-kcr="siyah"]');
  const cv = await p.$eval('#ksCizTuval', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  for (const [a, b, c] of [[[0.15, 0.6], [0.3, 0.2], [0.45, 0.7]], [[0.45, 0.7], [0.6, 0.3], [0.8, 0.55]], [[0.2, 0.8], [0.5, 0.75], [0.85, 0.8]]]) {
    await p.mouse.move(cv.x + cv.w * a[0], cv.y + cv.h * a[1]); await p.mouse.down();
    await p.mouse.move(cv.x + cv.w * b[0], cv.y + cv.h * b[1], { steps: 8 }); await p.mouse.move(cv.x + cv.w * c[0], cv.y + cv.h * c[1], { steps: 8 }); await p.mouse.up();
  }
  await p.fill('#ksImzaAd', 'Uydurma imza (çizim)');
  await ekran('53_imza_ciz');
  await p.click('.modal .btn.primary'); await bekle(500);
  const cizIm = await p.evaluate(async () => {
    const k = Kase.KS.kitaplik.find((x) => x.tur === 'imza' && x.ad.includes('çizim')), im = new Image(); im.src = k.veri; await im.decode();
    const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, im.width, im.height).data; let dolu = 0, koyu = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { dolu++; if (d[i] < 60 && d[i + 2] < 70) koyu++; }
    return { png: k.veri.startsWith('data:image/png'), dolu, koyu, kose: d[3], sec: Kase.KS.ayar.imza.id === k.id };
  });
  kontrol('Çizilen imza: saydam PNG, siyah mürekkep, seçili', cizIm.png && cizIm.kose === 0 && cizIm.dolu > 500 && cizIm.koyu / cizIm.dolu > 0.9 && cizIm.sec, JSON.stringify(cizIm));
  kontrol('Üç ayrı bölüm: "İmza", "Paraf", "Mühür"; düğmeler tek satır', /İmza/.test(await metin('[data-ksbol="imza"]')) && /Paraf/.test(await metin('[data-ksbol="paraf"]')) && /Mühür/.test(await metin('[data-ksbol="muhur"]')) && /İmza/.test(await metin('[data-ksbol="imza"] .ksbas, [data-ksbol="imza"] h3, [data-ksbol="imza"]')) && await p.evaluate(() => { const d = document.querySelector('[data-ksbol="imza"] .ksdug'); return new Set([...d.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top))).size === 1; }));
  // Çizilmiş imzayı düzenle: çizgiler geri gelir; bir çizgi eklenir, ad değişir; aynı kayıt güncellenir
  const cizOnce = await p.evaluate(() => { const k = Kase.KS.kitaplik.find((x) => x.tur === 'imza' && x.ad.includes('çizim')); return { id: k.id, n: k.cizim?.cizgiler.length, renk: k.cizim?.renk, veri: k.veri.length }; });
  const renkTekSatir = async (sec) => { const v = p.viewportSize(); const sonuc = []; for (const w of [v.width, 520]) { await p.setViewportSize({ width: w, height: v.height }); await bekle(100); sonuc.push(await p.$$eval(sec, (b) => b.length > 1 && new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size === 1)); } await p.setViewportSize(v); await bekle(100); return sonuc.every(Boolean); };
  await p.click('[data-ks="imzaDuzenle"]'); await p.waitForSelector('.modal #ksCizTuval'); await bekle(150);
  kontrol('İmzayı düzenle (çizim): renkler yan yana, dar ekranda da', await renkTekSatir('.modal [data-kcr]'));
  const tuvalDolu = await p.$eval('#ksCizTuval', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
  const adOnce = await p.inputValue('#ksImzaAd');
  const cv2 = await p.$eval('#ksCizTuval', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await p.mouse.move(cv2.x + cv2.w * 0.1, cv2.y + cv2.h * 0.3); await p.mouse.down(); await p.mouse.move(cv2.x + cv2.w * 0.9, cv2.y + cv2.h * 0.25, { steps: 10 }); await p.mouse.up();
  await p.click('.modal [data-kcgeri]'); await p.mouse.move(cv2.x + cv2.w * 0.1, cv2.y + cv2.h * 0.3); await p.mouse.down(); await p.mouse.move(cv2.x + cv2.w * 0.95, cv2.y + cv2.h * 0.2, { steps: 10 }); await p.mouse.up();
  await p.fill('#ksImzaAd', 'Uydurma imza (çizim, düzenlendi)');
  await p.click('.modal .btn.primary'); await bekle(500);
  const cizSonra = await p.evaluate((id) => { const ks = Kase.KS.kitaplik.filter((x) => x.tur === 'imza'); const k = ks.find((x) => x.id === id); return { n: k.cizim.cizgiler.length, ad: k.ad, veri: k.veri.length, adet: ks.length, sec: Kase.KS.ayar.imza.id === id }; }, cizOnce.id);
  kontrol('Çizilmiş imza düzenleniyor: eski çizgiler ve ad açılır, "son çizgiyi sil" çalışır, aynı kayıt güncellenir', cizOnce.n === 3 && cizOnce.renk === 'siyah' && tuvalDolu > 2000 && adOnce === 'Uydurma imza (çizim)' && cizSonra.n === 4 && cizSonra.ad.includes('düzenlendi') && cizSonra.veri !== cizOnce.veri && cizSonra.adet === 2 && cizSonra.sec, JSON.stringify({ cizOnce, tuvalDolu, adOnce, cizSonra }));
  await p.click(`.imzalar .kskase:has-text("foto")`); await bekle(200);
  kontrol('Kitaplıkta iki imza; foto imza seçildi, "yalnız son sayfa" varsayılan', await p.evaluate(() => { const a = Kase.KS.ayar.imza, k = Kase.KS.kitaplik.find((x) => x.id === a.id); return Kase.KS.kitaplik.filter((x) => x.tur === 'imza').length === 2 && k.ad.includes('foto') && a.sayfa === 'son' && !('kaseyle' in a); }));
  await p.click('[data-ks="imzaDuzenle"]'); await p.waitForSelector('.modal [data-kir="siyah"]');
  kontrol('İmzayı düzenle (fotoğraf): renkler yan yana, dar ekranda da', await renkTekSatir('.modal [data-kir]'));
  kontrol('Fotoğraftan gelen imzada düzenleme: ad ve renk (çizim alanı yok)', !(await p.$('.modal #ksCizTuval')) && (await p.inputValue('#ksImzaAd')).includes('foto'));
  await p.click('.modal [data-kir="siyah"]'); await bekle(200); await p.click('.modal .btn.primary'); await bekle(400);
  kontrol('Renk değişti: foto imza artık siyah, adı aynı', await p.evaluate(async () => { const k = Kase.KS.kitaplik.find((x) => x.id === Kase.KS.ayar.imza.id), im = new Image(); im.src = k.veri; await im.decode(); const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, im.width, im.height).data; let m = 0, s = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { m++; if (d[i + 2] < 60) s++; } return k.ad.includes('foto') && m > 1000 && s / m > 0.9; }));
  const k3b = await p.evaluate(() => { const b = Belgeler.etkin, d = b.boyutlar[39], k = Kase.sayfaOgeleri(Kase.KS.ayar, { i: 39, n: 40, W: d.w, H: d.h }).kutular; return { kase: k.kase, imza: k.imza }; });
  kontrol('İmza ilk eklenince kişi kaşesinin ortasına yerleşti (kendi kutusuyla)', k3b.imza && k3b.kase && yakin(k3b.imza.x + k3b.imza.w / 2, k3b.kase.x + k3b.kase.w / 2, 1) && k3b.imza.y + k3b.imza.h / 2 > k3b.kase.y && k3b.imza.y + k3b.imza.h / 2 < k3b.kase.y + k3b.kase.h, JSON.stringify(k3b));

  // ---- 4) Sayfa numarası, filigran, hazır set ----
  console.log('4) Numara, filigran, set');
  await anahtar('numara'); await anahtar('filigran'); await bekle(300);
  await p.click('[data-ksbol="yazi"] [data-kss="kaseRenk"][data-v="kirmizi"]'); await bekle(200); // yazı kaşesi kırmızı: ölçümde kişi kaşesinden ayrılsın
  kontrol('Yazı kaşesinin rengi kendi bölümünden: kırmızı (ayarda); kişi kaşesi mavi; kitaplıktaki kaşe kaydı değişmedi', await p.evaluate((id) => { const a = Kase.KS.ayar; return a.yazi.renk === 'kirmizi' && !a.kase.renk && Kase.KS.kitaplik.find((k) => k.id === 'hazir-asli').renk === 'mavi' && Kase.KS.kitaplik.find((k) => k.id === id).renk === 'mavi'; }, kisi.id));
  kontrol('Seçili kartın önizlemesi seçilen renkte', await p.evaluate(() => [...document.querySelectorAll('[data-ksbol="yazi"] .kskase.on text')].every((t) => t.getAttribute('fill') === 'rgb(199,31,36)')));
  const a4 = await ayar();
  kontrol('Varsayılanlar: "Sayfa n / top" alt orta 10 mm; filigran TASLAK çapraz %18 gri', a4.numara.acik && a4.numara.bicim === 'snt' && a4.numara.dikey === 'alt' && a4.numara.yatay === 'orta' && a4.numara.kenar === 10 && a4.filigran.acik && a4.filigran.yazi === 'TASLAK' && a4.filigran.yerlesim === 'capraz' && a4.filigran.saydam === 18 && a4.filigran.renk === 'gri');
  kontrol('Alt bölüm: beş dokunuş, 40 / 40', /Kaşe · Yazı kaşesi · İmza · Sayfa numarası · Filigran/.test(await metin('#ksAlt')) && /40 \/ 40/.test(await metin('#ksAlt')), await metin('#ksAlt'));
  kontrol('Önizleme: son sayfada imza görünür, 1. sayfada yok', await p.evaluate(() => { const b = Belgeler.etkin, d = b.boyutlar; const s1 = Kase.sayfaOgeleri(Kase.KS.ayar, { i: 0, n: 40, W: d[0].w, H: d[0].h }), s40 = Kase.sayfaOgeleri(Kase.KS.ayar, { i: 39, n: 40, W: d[39].w, H: d[39].h }); return !s1.kutular.imza && !!s40.kutular.imza; }));
  await p.click('[data-ks="setKaydet"]'); await p.waitForSelector('#ksSetAd'); await bekle(150);
  const setAlan = await p.$eval('#ksSetAd', (i) => ({ deger: i.value, ipucu: i.placeholder, odak: document.activeElement === i }));
  kontrol('Set adı alanı boş ve odakta açılıyor; önerilen ad yalnızca ipucu', setAlan.deger === '' && setAlan.odak && /Kaşe · |Kaşe \+|Yazı kaşesi/.test(setAlan.ipucu), JSON.stringify(setAlan));
  await p.keyboard.type('Kaşe + aslı gibidir + imza'); // gerçek klavyeyle: yazılan ad önerinin önüne eklenmemeli
  kontrol('Klavyeyle yazılan ad alana olduğu gibi giriyor', (await p.$eval('#ksSetAd', (i) => i.value)) === 'Kaşe + aslı gibidir + imza');
  await p.keyboard.press('Enter'); await bekle(300);
  kontrol('Hazır set kaydedildi ve etkin görünüyor', await p.isVisible('.ksset.on:has-text("Kaşe + aslı gibidir + imza")'));
  await p.click('#ksSerit .kskart[data-kssayfa="39"]'); await bekle(800);
  await ekran('54_kase_hepsi_son_sayfa');
  await p.click('#ksSerit .kskart[data-kssayfa="0"]'); await bekle(600);
  await ekran('55_kase_hepsi');

  // ---- 5) Uygula ve kaydet (40 sayfa) ----
  console.log('5) Uygula ve kaydet');
  await bosAlan();
  const k1 = await indir(() => p.keyboard.press('Control+s'));
  kontrol('Ctrl+S: Kasim_2026_Dosya_kaseli.pdf indi', k1.ad === 'Kasim_2026_Dosya_kaseli.pdf', k1.ad);
  await p.waitForFunction(() => Belgeler.etkin.ad === 'Kasim_2026_Dosya_kaseli.pdf' && Belgeler.etkin.pdf && D.arac === 'goruntule', null, { timeout: 20000 });
  kontrol('Kaydedilen dosya yeni sekmede Görüntüle\'de açıldı', await p.evaluate(() => D.arac === 'goruntule' && Belgeler.liste.length === 4));
  const son = await p.evaluate(() => Kase.KS.son && { sure: Kase.KS.son.sure, basilan: Kase.KS.son.basilan });
  const boyA = fs.statSync(KASIM).size, boyB = fs.statSync(k1.yol).size;
  kontrol(`40 sayfaya basıldı · ${Math.round(son.sure)} ms · ${Math.round(boyA / 1024)} → ${Math.round(boyB / 1024)} KB (+${Math.round((boyB - boyA) / 1024)} KB)`, son.basilan === 40 && son.sure < 4000 && boyB - boyA < 200 * 1024);
  const K = await analiz(dosya64(k1.yol), { sayfalar: [1, 2, 39, 40] });
  kontrol('40 sayfa, 40 yer imi korundu', K.n === 40 && K.yerimi === 40, `${K.n} ${K.yerimi}`);
  const s1 = K.sayfa[0], s40 = K.sayfa[39];
  kontrol('Türkçe yazılar birebir geri okunuyor: kaşe satırları, ASLI GİBİDİR, TASLAK', KASE.every((t) => yaziVar(s1, t)) && yaziVar(s1, 'ASLI GİBİDİR') && yaziVar(s1, 'TASLAK'), JSON.stringify(s1.yazilar.map((y) => y.s).slice(-12)));
  kontrol('Sayfa numaraları: "Sayfa 1 / 40" ve "Sayfa 40 / 40"', yaziVar(s1, 'Sayfa 1 / 40') && yaziVar(s40, 'Sayfa 40 / 40'));
  kontrol('Kaşe yazıları düz (görünen sayfada yatay)', KASE.every((t) => yaziBul(s1, t)?.duz));
  kontrol('İmza resmi yalnızca son sayfada', s40.resim === 1 && s1.resim === 0 && K.sayfa[38].resim === 0, `${s1.resim} ${K.sayfa[38].resim} ${s40.resim}`);
  kontrol('Filigran saydamlığı: ExtGState ca 0,18', s1.ca.some((v) => yakin(v, 0.18, 1e-6)), JSON.stringify(s1.ca));
  kontrol('Kişi kaşesi çerçevesiz: eklenen akışta tek çizgi (yazı kaşesinin kutusu)', s1.cizgi === 1, String(s1.cizgi));
  const kr = (await analiz(dosya64(k1.yol), { sayfalar: [1], renk: 'kirmizi' })).sayfa[0].kutu;
  kontrol(`PDF'te yazı kaşesi (kırmızı) kişi kaşesinin (mavi) üstünde, ortalı: arada ${kr && mm(s1.kutu.y - kr.y - kr.h).toFixed(1)} mm`, kr && kr.y + kr.h < s1.kutu.y && yakin(kr.x + kr.w / 2, s1.kutu.x + s1.kutu.w / 2, 3), JSON.stringify({ kr, kk: s1.kutu }));
  const kk = s1.kutu;
  // Kaşenin kutusu 62 mm; çerçevesiz kişi kaşesinde mürekkep en uzun satır kadardır ve kutuda ortalanır, altta ~1,4 mm boşluk kalır
  const sagBos = mm(s1.W - kk.x - kk.w), altBos = mm(s1.H - kk.y - kk.h);
  kontrol(`Kaşe sağ altta: sağdan ${sagBos.toFixed(1)} mm (15 + ${((62 - mm(kk.w)) / 2).toFixed(1)} ortalama payı), alttan ${altBos.toFixed(1)} mm (20 + alt boşluk)`, yakin(sagBos, 15 + (62 - mm(kk.w)) / 2, 0.6) && altBos > 20 && altBos < 23.5);
  kontrol(`Kaşe genişliği ~62 mm (çerçevesiz, en uzun satır kadar): ${mm(kk.w).toFixed(1)} mm`, mm(kk.w) <= 62.4 && mm(kk.w) > 40);
  kontrol('Asıl dosya değişmedi', sha(KASIM) === kaynakIz[0]);

  // ---- 6) Konum: farklı boyut ve döndürülmüş sayfalar ----
  console.log('6) Konum: A4 dik/yan, A5, Letter, Rotate 90/180/270, CropBox');
  await belgeGec('Karisik_Sayfalar.pdf');
  kontrol('Başka bir belge ilk kez açılınca o da temiz başlıyor', await temiz());
  await anahtar('yazi'); await bekle(150); await p.click('.kskase[data-kskase="hazir-asli"]'); await anahtar('numara'); await bekle(300);
  const a6 = await ayar(), YK = a6.yazi.konum;
  kontrol(`Ayar: yalnız yazı kaşesi (ASLI GİBİDİR, sağ alt ${YK.x} / ${YK.y} mm) + numara; kişi kaşesi, imza, filigran kapalı`, a6.yazi.id === 'hazir-asli' && a6.yazi.acik && YK.yatay === 'sag' && YK.dikey === 'alt' && !a6.kase.acik && !a6.imza.acik && !a6.filigran.acik && a6.numara.acik);
  const onizleme = await p.evaluate(() => { const b = Belgeler.etkin; return b.boyutlar.map((d, i) => Kase.sayfaOgeleri(Kase.KS.ayar, { i, n: b.sayfaSayisi, W: d.w, H: d.h }).kutular.yazi); });
  await bosAlan();
  const k2 = await indir(() => p.keyboard.press('Control+s'));
  await p.waitForFunction(() => Belgeler.etkin.ad === 'Karisik_Sayfalar_kaseli.pdf' && Belgeler.etkin.pdf, null, { timeout: 20000 });
  const R = await analiz(dosya64(k2.yol), { renk: 'kirmizi' });
  const adlar = ['A4 dik', 'A4 yan', 'A5', 'Letter', 'A4 Rotate 90', 'A4 Rotate 180', 'A4 Rotate 270', 'A4 CropBox'];
  R.sayfa.forEach((s, i) => {
    const b = s.kutu, sag = b && mm(s.W - b.x - b.w), alt = b && mm(s.H - b.y - b.h), yuk = b && mm(b.h), on = onizleme[i];
    const ayni = b && on && yakin(b.x, on.x - 0.5, 1.5) && yakin(b.y, on.y - 0.5, 1.5) && yakin(b.w, on.w + 1, 1.5) && yakin(b.h, on.h + 1, 1.5);
    const asli = yaziBul(s, 'ASLI GİBİDİR'), no = yaziBul(s, `Sayfa ${i + 1} / 8`);
    kontrol(`${adlar[i].padEnd(14)} (${Math.round(s.W)}×${Math.round(s.H)}, rot ${s.rotate}): sağdan ${sag?.toFixed(1)} alttan ${alt?.toFixed(1)} mm, kutu ${yuk?.toFixed(1)} mm, yazı düz, önizlemeyle aynı, numara altta ortada`,
      b && yakin(sag, YK.x, 0.6) && yakin(alt, YK.y, 0.6) && yakin(yuk, 14 + 1 / MMp, 0.5) && asli?.duz && ayni && no?.duz && yakin(no.x + no.w / 2, s.W / 2, 2) && yakin(mm(s.H - no.y), 10, 0.5),
      JSON.stringify({ b, on, asli, no }));
  });
  kontrol('Asıl dosya değişmedi', sha(KARISIK) === kaynakIz[1]);

  // ---- 7) Sayfa seçimi ve numaralama ----
  console.log('7) Sayfa seçimi ve numaralama');
  await belgeGec('Kasim_2026_Dosya.pdf');
  kontrol('Genel "Sayfalar" bölümü kalktı: her öğe kendi Sayfa seçimiyle', !(await p.$('[data-kss="sayfalar.secim"]')) && !(await p.$('#ksSecOzet')) && !/bütün dokunuşlar için/.test(await metin('#insp')) && !('sayfalar' in await ayar()));
  kontrol('Eski ayar aktarılıyor: genel "Son" → "Her sayfa" öğeler "Son", kendi seçimi olan aynı; genel "Aralık" → öğenin aralığı; "Tümü" dokunmuyor', await p.evaluate(() => {
    const yap = () => { const a = structuredClone(Kase.KS.ayar); a.kase.sayfa = 'hepsi'; a.imza.sayfa = 'ilk'; a.paraf.sayfa = 'hepsi'; return a; };
    const s = Kase.sayfalarGoc(yap(), { sayfalar: { secim: 'son', aralik: '' } }), r = Kase.sayfalarGoc(yap(), { sayfalar: { secim: 'aralik', aralik: '1-3' } }), t = Kase.sayfalarGoc(yap(), { sayfalar: { secim: 'tumu' } });
    return s.kase.sayfa === 'son' && s.paraf.sayfa === 'son' && s.imza.sayfa === 'ilk' && r.kase.sayfa === 'aralik' && r.kase.aralik === '1-3' && r.imza.sayfa === 'ilk' && t.kase.sayfa === 'hepsi';
  }));
  await anahtar('imza'); await bekle(250);
  kontrol('İmza notu sade: "İmza 40. sayfaya basılır."', /^İmza 40\. sayfaya basılır\.$/.test((await metin('#ksSayfa_imza')).trim()), await metin('#ksSayfa_imza'));
  kontrol('Alt çubuk basılacak sayfayı sayıyor: yalnız imza (son) 1, + kaşe (ilk) 2, + numara 40', await p.evaluate(() => {
    const a = structuredClone(Kase.KS.ayar); for (const y of ['kase', 'yazi', 'imza', 'paraf', 'muhur', 'numara', 'filigran']) a[y].acik = false;
    a.imza.acik = true; a.imza.sayfa = 'son'; const s1 = Kase.basilacakSayi(a, 40);
    a.yazi.acik = true; a.yazi.sayfa = 'ilk'; const s2 = Kase.basilacakSayi(a, 40);
    a.numara.acik = true; return [s1, s2, Kase.basilacakSayi(a, 40)].join() === '1,2,40';
  }));
  // Kullanıcı durumu: kaşe yalnız son sayfada, paraf (imza) her sayfada
  const kaseAcikMi = await p.evaluate(() => Kase.KS.ayar.kase.acik); if (!kaseAcikMi) await anahtar('kase'); await bekle(150);
  kontrol('Kaşe bölümünde de "Sayfa" seçimi: Hepsi / İlk / Son / Aralık; panelden taşmıyor', (await p.$$eval('[data-ksbol="kase"] [data-kss="kase.sayfa"]', (x) => x.map((b) => b.textContent))).join('|') === 'Hepsi|İlk|Son|Aralık' && await p.evaluate(() => [...document.querySelectorAll('[data-kss$=".sayfa"]')].every((b) => { const r = b.getBoundingClientRect(), k = b.closest('[data-ksbol]').getBoundingClientRect(), g = b.parentElement.getBoundingClientRect(); return r.right <= g.right + 0.5 && g.right <= k.right && b.scrollWidth <= b.clientWidth + 1; })));
  await p.click('[data-kss="kase.sayfa"][data-v="son"]'); await p.click('[data-kss="imza.sayfa"][data-v="hepsi"]'); await bekle(250);
  const kp = await p.evaluate(() => { const b = Belgeler.etkin, a = Kase.KS.ayar; return b.boyutlar.map((d, i) => { const k = Kase.sayfaOgeleri(a, { i, n: b.sayfaSayisi, W: d.w, H: d.h }).kutular; return (k.kase ? 'K' : '-') + (k.imza ? 'I' : '-'); }); });
  kontrol('Kaşe "Son sayfa", paraf "Her sayfa", alt çubuk "40 / 40": kaşe yalnız 40. sayfada, paraf 40 sayfanın hepsinde', /40 \/ 40/.test(await metin('#ksAlt')) && kp.filter((x) => x[0] === 'K').length === 1 && kp[39] === 'KI' && kp.every((x) => x[1] === 'I'), kp.join(' '));
  kontrol('Notlar: "Kaşe 40. sayfaya basılır." / "İmza 40 sayfanın her birine basılır."', /^Kaşe 40\. sayfaya basılır\.$/.test((await metin('#ksSayfa_kase')).trim()) && /^İmza 40 sayfanın her birine basılır\.$/.test((await metin('#ksSayfa_imza')).trim()), (await metin('#ksSayfa_kase')) + ' / ' + (await metin('#ksSayfa_imza')));
  kontrol('Set farkı "kaşe sayfası" diye adlanıyor', await p.evaluate(() => { const a = structuredClone(Kase.KS.ayar), b = structuredClone(a); b.kase.sayfa = 'hepsi'; return Kase.ayarFarklari(a, b).includes('kaşe sayfası'); }));
  await p.click('[data-kss="kase.sayfa"][data-v="aralik"]'); await bekle(200);
  kontrol('Aralık seçilince yazma kutusu çıkıyor; boşken uyarı ve Uygula kapalı', await p.isVisible('[data-ksa="kase.aralik"]') && /Sayfaları yazın/.test(await metin('#ksSayfa_kase')) && await p.$eval('[data-ks="kaydet"]', (b) => b.disabled));
  await p.fill('[data-ksa="kase.aralik"]', '1, 3, 5'); await bekle(250);
  const kp2 = await p.evaluate(() => { const b = Belgeler.etkin, a = Kase.KS.ayar; return b.boyutlar.map((d, i) => (Kase.sayfaOgeleri(a, { i, n: b.sayfaSayisi, W: d.w, H: d.h }).kutular.kase ? i + 1 : 0)).filter(Boolean); });
  kontrol('Kaşe "1, 3, 5": yalnız 1, 3 ve 5. sayfalarda; not ve Uygula açık', kp2.join(',') === '1,3,5' && /^Kaşe 1, 3 ve 5\. sayfalara basılır\.$/.test((await metin('#ksSayfa_kase')).trim()) && !(await p.$eval('[data-ks="kaydet"]', (b) => b.disabled)), kp2.join(',') + ' / ' + await metin('#ksSayfa_kase'));
  kontrol('Yazarken kutu odakta kalıyor', await p.evaluate(() => document.activeElement?.dataset.ksa === 'kase.aralik'));
  await p.fill('[data-ksa="kase.aralik"]', '3-99'); await bekle(250);
  kontrol('Geçersiz aralıkta uyarı, Uygula kapalı', /Aralık geçersiz/.test(await metin('#ksSayfa_kase')) && await p.$eval('[data-ks="kaydet"]', (b) => b.disabled));
  kontrol('Set farkı: aralık değişince "kaşe sayfası"', await p.evaluate(() => { const a = structuredClone(Kase.KS.ayar), b = structuredClone(a); a.kase.aralik = '1, 3'; b.kase.aralik = '2'; return Kase.ayarFarklari(a, b).includes('kaşe sayfası'); }));
  await p.click('[data-kss="kase.sayfa"][data-v="hepsi"]'); await p.click('[data-kss="imza.sayfa"][data-v="son"]'); await bekle(200);
  // Paraf ayrı bölüm: imzadan bağımsız; paraf her sayfaya, imza yalnız son sayfaya
  const imzaOnce = await p.evaluate(() => Kase.KS.ayar.imza.id), imzaSayi = await p.evaluate(() => Kase.KS.kitaplik.filter((k) => k.tur === 'imza').length);
  await anahtar('paraf'); await bekle(200);
  kontrol('Paraf bölümünün kendi listesi var: başta boş ("Henüz paraf yok"), imzalar orada görünmüyor; varsayılan "Hepsi"', /Henüz paraf yok/.test(await metin('[data-ksbol="paraf"]')) && !(await p.$('[data-ksbol="paraf"] [data-ksimza]')) && await p.evaluate(() => !Kase.KS.ayar.paraf.id && Kase.KS.ayar.paraf.sayfa === 'hepsi'));
  await p.click('[data-ksbol="paraf"] [data-ks="imzaCiz"]'); await p.waitForSelector('.modal #ksCizTuval');
  kontrol('Paraf bölümünden açılan pencere: "Paraf çiz", "parafınızı atın"', /^Paraf çiz/.test((await metin('.modal h2, .modal h3, .modal .mbaslik, .modal')).trim()) && /parafınızı atın/.test(await metin('.modal')) && !/İmza ya da paraf/.test(await metin('.modal')), (await metin('.modal')).slice(0, 80));
  const cvp = await p.$eval('#ksCizTuval', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await p.mouse.move(cvp.x + cvp.w * 0.3, cvp.y + cvp.h * 0.6); await p.mouse.down(); await p.mouse.move(cvp.x + cvp.w * 0.5, cvp.y + cvp.h * 0.2, { steps: 8 }); await p.mouse.move(cvp.x + cvp.w * 0.7, cvp.y + cvp.h * 0.6, { steps: 8 }); await p.mouse.up();
  await p.fill('#ksImzaAd', 'Uydurma paraf'); await p.click('.modal .btn.primary'); await bekle(500);
  const pr = await p.evaluate(() => { const a = Kase.KS.ayar, k = Kase.KS.kitaplik.find((x) => x.id === a.paraf.id); return { ad: k?.ad, imza: a.imza.id, acik: a.paraf.acik }; });
  kontrol('Paraf bölümünde çizilen görsel parafa gidiyor; imza değişmiyor', pr.ad === 'Uydurma paraf' && pr.imza === imzaOnce && pr.acik, JSON.stringify(pr));
  await p.click('[data-ksbol="paraf"] [data-ks="imzaDuzenle"]'); await p.waitForSelector('.modal #ksCizTuval');
  kontrol('Çizilmiş parafı düzenlerken başlık "Parafı düzenle"', /Parafı düzenle/.test(await metin('.modal')) && !/İmzayı düzenle/.test(await metin('.modal')));
  await p.keyboard.press('Escape'); await bekle(200);
  kontrol('Paraf kitaplıkta "paraf" olarak ayrı: paraf listesinde yalnız o, imza listesinde yok', await p.evaluate(() => { const id = Kase.KS.ayar.paraf.id; return Kase.KS.kitaplik.find((k) => k.id === id).alt === 'paraf' && document.querySelectorAll('[data-ksbol="paraf"] [data-ksimza]').length === 1 && !document.querySelector(`[data-ksbol="imza"] [data-ksimza="${id}"]`); }));
  const pk = await p.evaluate(() => { const b = Belgeler.etkin, a = Kase.KS.ayar; return b.boyutlar.map((d, i) => { const k = Kase.sayfaOgeleri(a, { i, n: b.sayfaSayisi, W: d.w, H: d.h }).kutular; return (k.imza ? 'I' : '-') + (k.paraf ? 'P' : '-'); }); });
  kontrol('Paraf 40 sayfanın hepsinde, imza yalnız 40. sayfada; kutular ayrı yerde', pk.every((x) => x[1] === 'P') && pk.filter((x) => x[0] === 'I').length === 1 && pk[39] === 'IP' && await p.evaluate(() => { const b = Belgeler.etkin, d = b.boyutlar[39], k = Kase.sayfaOgeleri(Kase.KS.ayar, { i: 39, n: 40, W: d.w, H: d.h }).kutular; return k.imza.x !== k.paraf.x || k.imza.y !== k.paraf.y; }), pk.join(' '));
  kontrol('Notlar ve alt bölüm: "Paraf 40 sayfanın her birine basılır.", "… · Paraf"', /^Paraf 40 sayfanın her birine basılır\.$/.test((await metin('#ksSayfa_paraf')).trim()) && /İmza · Paraf/.test(await metin('#ksAlt')), await metin('#ksSayfa_paraf'));
  kontrol('Set farkı "paraf yeri" diye adlanıyor', await p.evaluate(() => { const a = structuredClone(Kase.KS.ayar), b = structuredClone(a); b.paraf.konum.x += 4; return Kase.ayarFarklari(a, b).includes('paraf yeri'); }));
  await p.click('[data-ksbol="paraf"] [data-ks="imzaSil"]'); await p.waitForSelector('.modal .btn.danger'); await p.click('.modal .btn.danger'); await bekle(400);
  kontrol('Paraftan silmek imzaya dokunmuyor: imza listesi ve seçimi aynı; paraf listesi boşalınca bölüm kapanıyor', await p.evaluate(([id, n]) => Kase.KS.ayar.imza.id === id && Kase.KS.kitaplik.filter((k) => k.tur === 'imza').length === n && !Kase.KS.ayar.paraf.acik && !Kase.KS.ayar.paraf.id, [imzaOnce, imzaSayi]));
  // Mühür ayrı bölüm: yalnız fotoğraftan; kitaplıkta ayrı listelenir
  await anahtar('muhur'); await bekle(200);
  kontrol('Mühür bölümü: "Fotoğraftan" var, "Çiz" yok; boşken mühür yok notu', await p.isVisible('[data-ksbol="muhur"] [data-ks="imzaFoto"]') && !(await p.$('[data-ksbol="muhur"] [data-ks="imzaCiz"]')) && /Henüz mühür yok/.test(await metin('[data-ksbol="muhur"]')));
  await sec(() => p.click('[data-ksbol="muhur"] [data-ks="imzaFoto"]'), FOTO); await p.waitForSelector('.modal #ksImzaOn img');
  kontrol('Fotoğraftan mühür penceresi: başlık "Fotoğraftan mühür", renk "Fotoğraftaki gibi" seçili', /Fotoğraftan mühür/.test(await metin('.modal')) && await p.isVisible('.modal [data-kir="asil"].on'));
  await p.fill('#ksImzaAd', 'Uydurma mühür'); await p.click('.modal .btn.primary'); await bekle(500);
  const mh = await p.evaluate(() => { const a = Kase.KS.ayar, k = Kase.KS.kitaplik.find((x) => x.id === a.muhur.id); return { alt: k?.alt, ad: k?.ad, acik: a.muhur.acik, sayfa: a.muhur.sayfa }; });
  kontrol('Mühür kitaplığa "muhur" olarak kaydedildi, mühür bölümünde seçili, varsayılan "Son"', mh.alt === 'muhur' && mh.ad === 'Uydurma mühür' && mh.acik && mh.sayfa === 'son', JSON.stringify(mh));
  kontrol('Mühür yalnız mühür bölümünde listeleniyor; imza ve paraf listesinde yok', await p.evaluate(() => { const id = Kase.KS.ayar.muhur.id; return !!document.querySelector(`[data-ksbol="muhur"] [data-ksimza="${id}"]`) && !document.querySelector(`[data-ksbol="imza"] [data-ksimza="${id}"]`) && document.querySelectorAll('[data-ksbol="muhur"] [data-ksimza]').length === 1; }));
  const mk = await p.evaluate(() => { const b = Belgeler.etkin, a = Kase.KS.ayar; return b.boyutlar.map((d, i) => (Kase.sayfaOgeleri(a, { i, n: b.sayfaSayisi, W: d.w, H: d.h }).kutular.muhur ? i + 1 : 0)).filter(Boolean); });
  kontrol('Mühür yalnız 40. sayfada; alt bölümde "Mühür"', mk.join(',') === '40' && /Mühür/.test(await metin('#ksAlt')), mk.join(','));
  await p.click('[data-ksbol="muhur"] [data-ks="imzaSil"]'); await p.waitForSelector('.modal .btn.danger'); await p.click('.modal .btn.danger'); await bekle(400);
  kontrol('Mühür silinince bölüm kapanıyor, imza yerinde', await p.evaluate(([id, n]) => !Kase.KS.ayar.muhur.acik && Kase.KS.ayar.imza.id === id && Kase.KS.kitaplik.filter((k) => k.tur === 'imza').length === n, [imzaOnce, imzaSayi]));
  if (!kaseAcikMi) await anahtar('kase'); await bekle(150);
  await anahtar('imza'); await bekle(200);
  kontrol('Kopya ve yeni kaşe iki listede de sona eklenir (eklenme sırası)', await p.evaluate(() => { const l = Kase.KS.kitaplik, sira = (f) => { const z = l.filter(f).filter((k) => !k.hazir).map((k) => k.zaman); return z.every((v, i) => !i || z[i - 1] <= v); }; return sira((k) => k.tur === 'kase' && k.alt !== 'yazi') && sira((k) => k.tur === 'kase' && k.alt === 'yazi') && sira((k) => k.tur === 'imza') && l.filter((k) => k.alt === 'yazi').slice(0, 5).every((k) => k.hazir); }));
  kontrol('Kopya adları: "(kopya)" birikmez, sıradaki numara', await p.evaluate(() => { const k = Kase.kopyaAdi, l = [{ ad: 'TAHSİL EDİLDİ (2)' }]; return k('TAHSİL EDİLDİ', []) === 'TAHSİL EDİLDİ (2)' && k('TAHSİL EDİLDİ', l) === 'TAHSİL EDİLDİ (3)' && k('TAHSİL EDİLDİ (2)', l) === 'TAHSİL EDİLDİ (3)' && k('TAHSİL EDİLDİ (kopya) (kopya)', []) === 'TAHSİL EDİLDİ (2)'; }));
  const numara = (deg) => p.evaluate(async (deg) => {
    const a = structuredClone(Kase.KS.ayar); Object.assign(a.numara, deg.numara || {}); a.kase.acik = false; a.yazi.acik = false; a.imza.acik = false; a.filigran.acik = false;
    const r = await Kase.basBaytlari(Belgeler.etkin.bytes, a), pdf = await Motor.ac(r.bytes.slice(), () => null), out = [];
    for (const i of deg.bak) { const t = await (await pdf.getPage(i)).getTextContent(); out.push(t.items.map((x) => x.str).filter((s) => /Sayfa|EK-|^\d+$|^- \d+ -$|\//.test(s)).join(' | ')); }
    Motor.birak(pdf); return { basilan: r.basilan, out };
  }, deg);
  let n7 = await numara({ bak: [4, 5] });
  kontrol('Numara her sayfada, belgedeki sırayla: 4. sayfa "Sayfa 4 / 40", 40 sayfaya basıldı', n7.basilan === 40 && n7.out[0].includes('Sayfa 4 / 40') && n7.out[1].includes('Sayfa 5 / 40'), JSON.stringify(n7));
  n7 = await numara({ numara: { ilkAtla: true, ilkSay: false, bicim: 'ozel', kalip: 'EK-3 / {n}' }, bak: [1, 2, 40] });
  kontrol('İlk sayfayı atla + serbest kalıp: 1. sayfa boş, 2. "EK-3 / 1", 40. "EK-3 / 39"', !/EK-3/.test(n7.out[0]) && n7.out[1].includes('EK-3 / 1') && n7.out[2].includes('EK-3 / 39'), JSON.stringify(n7));
  n7 = await numara({ numara: { baslangic: 5, bicim: 'tire' }, bak: [1, 40] });
  kontrol('Başlangıç 5 ve "- n -" biçimi: "- 5 -" … "- 44 -"', n7.out[0].includes('- 5 -') && n7.out[1].includes('- 44 -'), JSON.stringify(n7));

  // Filigran kartı: hazır yazılar tek satırda, "Tarih ekle" altında tarih yazmıyor
  if (!(await p.evaluate(() => Kase.KS.ayar.filigran.acik))) { await anahtar('filigran'); await bekle(200); }
  kontrol('Filigran: dört hazır yazı tek satırda, karttan taşmıyor; "Tarih ekle" altında tarih yok', await p.evaluate(() => {
    const d = [...document.querySelectorAll('[data-ksbol="filigran"] [data-kss="filigran.yazi"]')], k = document.querySelector('[data-ksbol="filigran"]').getBoundingClientRect();
    const tarih = document.querySelector('[data-ksa="filigran.tarih"]').closest('label');
    return d.length === 4 && new Set(d.map((b) => Math.round(b.getBoundingClientRect().top))).size === 1 && d.every((b) => b.getBoundingClientRect().right <= k.right - 4 && b.scrollWidth <= b.clientWidth + 1) && !tarih.querySelector('small') && !/\d{2}\.\d{2}\.\d{4}/.test(tarih.textContent);
  }));
  // ---- 8) Filigran yerleşimi ve renkler ----
  console.log('8) Filigran ve renkler');
  const filigran = (deg) => p.evaluate(async (deg) => {
    const a = structuredClone(Kase.KS.ayar); Object.assign(a.filigran, { acik: true }, deg); a.kase.acik = false; a.yazi.acik = false; a.imza.acik = false; a.numara.acik = false;
    const b = Belgeler.etkin, d = b.boyutlar[0], og = Kase.sayfaOgeleri(a, { i: 0, n: b.sayfaSayisi, W: d.w, H: d.h }).ogeler;
    return { adet: og.length, aci: og[0]?.aci, saydam: og[0]?.saydam, metin: og[0]?.metin };
  }, deg);
  const f1 = await filigran({ yerlesim: 'capraz' }), f2 = await filigran({ yerlesim: 'yatay' }), f3 = await filigran({ yerlesim: 'doseme', saydam: 30, yazi: 'KOPYA', tarih: true });
  kontrol(`Çapraz: tek yazı, köşegen açısı ${f1.aci?.toFixed(1)}° (A4: 54,7°)`, f1.adet === 1 && yakin(f1.aci, 54.7, 0.3));
  kontrol('Yatay: tek yazı, 0°', f2.adet === 1 && f2.aci === 0);
  kontrol(`Döşeme: ${f3.adet} yazı, 30°, saydamlık 0,30, tarihli`, f3.adet >= 12 && f3.aci === 30 && f3.saydam === 0.3 && /KOPYA {2}\d\d\.\d\d\.\d{4}/.test(f3.metin), JSON.stringify(f3));
  // Renk: kaşe kırmızı ve siyah, panelden
  await anahtar('kase'); await bekle(200);
  await p.click(`.kskase[data-kskase="${kisi.id}"]`); await bekle(150);
  await p.click('[data-ksbol="kase"] [data-kss="kaseRenk"][data-v="kirmizi"]'); await bekle(250);
  const renkli = async (renk) => {
    const b64 = await p.evaluate(async () => { const a = structuredClone(Kase.KS.ayar); a.numara.acik = false; a.filigran.acik = false; a.imza.acik = false; a.yazi.acik = false; const r = await Kase.basBaytlari(Belgeler.etkin.bytes, a); let s = ''; for (let i = 0; i < r.bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, r.bytes.subarray(i, i + 0x8000)); return btoa(s); });
    return (await analiz(b64, { sayfalar: [1], renk })).sayfa[0];
  };
  let rk = await renkli('kirmizi');
  kontrol('Kırmızı kaşe: kırmızı mürekkep var, mavi yok', rk.kirmizi > 500 && rk.mavi < 50 && rk.kutu, `${rk.kirmizi} ${rk.mavi}`);
  await p.click('[data-ksbol="kase"] [data-kss="kaseRenk"][data-v="siyah"]'); await bekle(250);
  rk = await renkli('siyah');
  kontrol('Siyah kaşe: kırmızı ve mavi yok', rk.kirmizi < 50 && rk.mavi < 50, `${rk.kirmizi} ${rk.mavi}`);
  kontrol('Renk ayarda tutuluyor (setle saklanır); kitaplıktaki kaşe kaydı mavi kaldı', await p.evaluate((id) => Kase.KS.ayar.kase.renk === 'siyah' && Kase.KS.kitaplik.find((k) => k.id === id).renk === 'mavi', kisi.id));
  await p.keyboard.press('Control+z'); await bekle(200);
  kontrol('Renk değişikliği Ctrl+Z ile geri alınıyor (siyah → kırmızı)', (await ayar()).kase.renk === 'kirmizi');
  await p.click('[data-ksbol="kase"] [data-kss="kaseRenk"][data-v="mavi"]'); await bekle(200);

  // ---- 9) Sürükle, boyutlandır, geri al ----
  console.log('9) Sürükle, boyutlandır, geri al');
  await p.click('#ksSerit .kskart[data-kssayfa="0"]'); await bekle(500);
  const kutu = () => p.$eval('#ksUst .kstut[data-tut="kase"] .kscer', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const sahne = await p.$eval('#ksSahne', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  let kb = await kutu();
  await p.mouse.move(kb.x + kb.w / 2, kb.y + kb.h / 2); await p.mouse.down();
  await p.mouse.move(sahne.x + sahne.w * 0.25, sahne.y + sahne.h * 0.2, { steps: 10 }); await p.mouse.up(); await bekle(300);
  let a9 = await ayar();
  kontrol(`Sürükleyince sol üst köşeye bağlandı (${a9.kase.konum.yatay}/${a9.kase.konum.dikey}, ${a9.kase.konum.x} / ${a9.kase.konum.y} mm)`, a9.kase.konum.yatay === 'sol' && a9.kase.konum.dikey === 'ust' && /Sol üst köşe/.test(await metin('#ksKaseKonum')));
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('Shift+ArrowDown'); await bekle(200);
  const a9b = await ayar();
  kontrol('Ok tuşları: sağa 1 mm, Shift ile aşağı 5 mm', yakin(a9b.kase.konum.x - a9.kase.konum.x, 1, 1e-9) && yakin(a9b.kase.konum.y - a9.kase.konum.y, 5, 1e-9));
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await bekle(300);
  a9 = await ayar();
  kontrol('Ctrl+Z üç kez: sağ alt, 15 / 20 mm\'ye döndü', a9.kase.konum.yatay === 'sag' && a9.kase.konum.dikey === 'alt' && a9.kase.konum.x === 15 && a9.kase.konum.y === 20, JSON.stringify(a9.kase.konum));
  await p.keyboard.press('Control+y'); await bekle(200);
  kontrol('Ctrl+Y: yinele', (await ayar()).kase.konum.dikey === 'ust');
  await p.keyboard.press('Control+z'); await bekle(200);
  kb = await kutu();
  await p.mouse.move(kb.x + kb.w - 1, kb.y + kb.h - 1); await p.mouse.down();
  await p.mouse.move(kb.x + kb.w * 0.2, kb.y + kb.h * 0.2, { steps: 8 }); await p.mouse.up(); await bekle(300);
  const a9c = await ayar();
  kontrol(`Köşesinden küçültülünce ölçek ${a9c.kase.olcek} ve "çok küçük" uyarısı`, a9c.kase.olcek < 0.5 && /Kaşe çok küçük/.test(await metin('[data-ksbol="kase"]')));
  await ekran('56_kase_kucuk_uyari');
  await p.click('[data-ks="gercekBoy"]'); await bekle(200);
  kontrol('"gerçek boyut" ölçeği 1 yapıyor, uyarı kalkıyor', (await ayar()).kase.olcek === 1 && !/Kaşe çok küçük/.test(await metin('[data-ksbol="kase"]')));
  // Yazı kaşesi ve imza ayrı kutular: kendi başlarına taşınır ve büyür, kişi kaşesi yerinde kalır
  const tutKutu = (ad) => p.$eval(`#ksUst .kstut[data-tut="${ad}"] .kscer`, (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const kOnce = JSON.stringify((await ayar()).kase);
  let yb = await tutKutu('yazi');
  await p.mouse.move(yb.x + yb.w / 2, yb.y + yb.h / 2); await p.mouse.down();
  await p.mouse.move(sahne.x + sahne.w * 0.2, sahne.y + sahne.h * 0.88, { steps: 10 }); await p.mouse.up(); await bekle(300);
  const a9d = await ayar();
  kontrol(`Yazı kaşesi ayrı taşınıyor: sol alta geçti (${a9d.yazi.konum.x} / ${a9d.yazi.konum.y} mm), kişi kaşesi yerinde`, a9d.yazi.konum.yatay === 'sol' && a9d.yazi.konum.dikey === 'alt' && JSON.stringify(a9d.kase) === kOnce && /Sol alt köşe/.test(await metin('#ksYaziKonum')));
  yb = await tutKutu('yazi');
  await p.mouse.move(yb.x + yb.w - 1, yb.y + yb.h - 1); await p.mouse.down();
  await p.mouse.move(yb.x + yb.w * 1.6, yb.y + yb.h * 1.6, { steps: 8 }); await p.mouse.up(); await bekle(300);
  const a9e = await ayar();
  kontrol(`Yazı kaşesi köşesinden büyüyor (ölçek ${a9e.yazi.olcek}), kişi kaşesinin ölçeği değişmiyor`, a9e.yazi.olcek > 1.3 && JSON.stringify(a9e.kase) === kOnce);
  await ekran('56b_ayri_kutular');
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await bekle(200);
  kontrol('Ctrl+Z iki kez: yazı kaşesi eski yerinde ve boyunda', JSON.stringify((await ayar()).yazi) === JSON.stringify(a9c.yazi));
  // Döndürme: seçili kutunun üstündeki tutamaç, paneldeki Açı alanı; ekranda ve PDF'te aynı açı
  yb = await tutKutu('yazi');
  await p.mouse.click(yb.x + yb.w / 2, yb.y + yb.h / 2); await bekle(200);
  kontrol('Seçili kutuda döndürme tutamağı var, seçili olmayanda yok', await p.isVisible('#ksUst [data-don="yazi"]') && !(await p.$('#ksUst [data-don="kase"]')));
  const dt = await p.$eval('#ksUst [data-don="yazi"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  yb = await tutKutu('yazi');
  await p.mouse.move(dt.x, dt.y); await p.mouse.down();
  await p.mouse.move(yb.x + yb.w / 2 + 120, yb.y + yb.h / 2 + 2, { steps: 10 }); await p.mouse.up(); await bekle(300);
  kontrol('Tutamaçla sağa çekince 90° (yakın açı 90°\'ye oturur); kişi kaşesi düz', (await ayar()).yazi.aci === 90 && !(await ayar()).kase.aci, String((await ayar()).yazi.aci));
  await p.keyboard.press('Control+z'); await bekle(200);
  kontrol('Ctrl+Z: açı yine 0', (await ayar()).yazi.aci === 0);
  await p.fill('[data-ksa="yazi.aci"]', '30'); await p.press('[data-ksa="yazi.aci"]', 'Tab'); await bekle(300);
  const don = await p.evaluate(async () => {
    const b = Belgeler.etkin, i = Kase.KS.sayfa, d = b.boyutlar[i], k = Kase.sayfaOgeleri(Kase.KS.ayar, { i, n: b.sayfaSayisi, W: d.w, H: d.h });
    const { bytes } = await Kase.basBaytlari((b.kaynak || b.bytes).slice(), Kase.KS.ayar);
    const pdf = await Motor.ac(bytes.slice(), () => null), tc = await (await pdf.getPage(i + 1)).getTextContent();
    const it = tc.items.find((x) => x.str.includes('ASLI')), [a_, b_] = it ? it.transform : [1, 0];
    return { aci: k.kutular.yazi.aci, grup: k.ogeler.some((o) => o.t === 'grup' && o.aci === 30), svg: !!document.querySelector('#ksUst g[transform^="rotate(30 "]'), pdfAci: Math.round((Math.atan2(b_, a_) * 180) / Math.PI), bulundu: !!it };
  });
  kontrol('Açı 30°: önizlemede döndürülmüş grup, PDF\'te yazı -30° (saat yönünde 30°)', don.aci === 30 && don.grup && don.svg && don.bulundu && don.pdfAci === -30, JSON.stringify(don));
  kontrol('Açı varken "düz yap" ve set farkı "yazı kaşesi açısı"', await p.isVisible('[data-ksbol="yazi"] [data-ks="aciSifir"]') && await p.evaluate(() => { const a = structuredClone(Kase.KS.ayar), b = structuredClone(a); b.yazi.aci = 0; return Kase.ayarFarklari(a, b).includes('yazı kaşesi açısı'); }));
  await p.click('[data-ksbol="yazi"] [data-ks="aciSifir"]'); await bekle(200);
  kontrol('"düz yap" açıyı 0 yapıyor', (await ayar()).yazi.aci === 0 && !(await p.$('#ksUst g[transform^="rotate("]')));
  await p.fill('[data-ksa="yazi.aci"]', '390'); await p.press('[data-ksa="yazi.aci"]', 'Tab'); await bekle(300);
  kontrol('390° yazılınca 30°\'ye iniyor; alan da 30 gösteriyor', (await ayar()).yazi.aci === 30 && await p.inputValue('[data-ksa="yazi.aci"]') === '30');
  await p.click('[data-ksbol="yazi"] [data-ks="aciSifir"]'); await bekle(200);
  await anahtar('imza'); await bekle(200);
  await p.click('#ksSerit .kskart[data-kssayfa="39"]'); await bekle(600);
  const ib = await tutKutu('imza');
  await p.mouse.move(ib.x + ib.w / 2, ib.y + ib.h / 2); await p.mouse.down();
  await p.mouse.move(sahne.x + sahne.w * 0.3, sahne.y + sahne.h * 0.15, { steps: 10 }); await p.mouse.up(); await bekle(300);
  const a9f = await ayar();
  kontrol(`İmza kaşenin üstünden tutulup ayrı taşınıyor: sol üst (${a9f.imza.konum.x} / ${a9f.imza.konum.y} mm), kaşe yerinde`, a9f.imza.konum.yatay === 'sol' && a9f.imza.konum.dikey === 'ust' && JSON.stringify(a9f.kase) === kOnce);
  await p.keyboard.press('Control+z'); await bekle(200);
  await p.click('#ksSerit .kskart[data-kssayfa="0"]'); await bekle(300);

  // ---- 10) e-İmzalı dosya ----
  console.log('10) Uyarılar');
  await belgeGec('eImzali_Dekont.pdf');
  kontrol('e-İmzalı dosyada uyarı', /e-İmzalı dosya:.*imza geçerli olmaz/.test(await metin('#insp .bluyari')));
  await ekran('57_eimza_uyari');

  // ---- 11) Hafıza: yeniden yükleme, dışa ver, temizle, içe al ----
  console.log('11) Hafıza');
  const kitaplikJSON = () => p.evaluate(() => JSON.stringify(Kase.KS.kitaplik.map((k) => ({ ...k })).sort((a, b) => (a.id < b.id ? -1 : 1))));
  // Kullanıcının bildirdiği durum: set getirilir, sonra değiştirilir, program yeniden açılır → açılışta "Seti güncelle" çıkmamalı
  await p.click('.ksset button[data-ksset]'); await bekle(250);
  await anahtar('filigran'); await bekle(250);
  kontrol('Bu oturumda değişince "Seti güncelle" var', await p.isVisible('[data-ks="setGuncelle"]'));
  const once = await kitaplikJSON();
  const ayarOnce = await ayar();
  await p.reload(); await p.evaluate(() => Motor.hazir); await p.evaluate(() => { window.showSaveFilePicker = undefined; });
  await sec(() => p.click('[data-act="dosyaAc"]'), [KASIM, KARISIK]);
  await p.waitForFunction(() => Belgeler.liste.length === 2 && Belgeler.etkin?.pdf, null, { timeout: 30000 });
  await kaseAc();
  kontrol('Yeniden yüklenince kaşe, iki imza ve set yerinde', (await kitaplikJSON()) === once, `${once.length} / ${(await kitaplikJSON()).length}`);
  const kapali = (a) => { a = structuredClone(a); for (const y of ['kase', 'yazi', 'imza', 'paraf', 'muhur', 'numara', 'filigran']) a[y].acik = false; return JSON.stringify(a); };
  kontrol('Seçilen kaşe, imza, yer ve boyutlar hatırlanıyor; bölümler kapalı', kapali(await ayar()) === kapali(ayarOnce) && await temiz());
  kontrol('Açılışta hiçbir set seçili değil, çubuk yok, boş ayar set olarak kaydedilemiyor', !(await p.isVisible('.ksset.on')) && !(await p.isVisible('.ksset.degisti')) && !(await p.isVisible('.kssetgun')) && !(await p.isVisible('[data-ks="setKaydet"]')), await metin('#ksSetler'));
  await p.click('.ksset button[data-ksset]'); await bekle(250);
  kontrol('Set tıklanınca bölümleri açılıyor ve set seçili görünüyor', await p.isVisible('.ksset.on') && await p.evaluate(() => Kase.KS.ayar.kase.acik));
  kontrol('Seçili set ipucu: yeniden tıklarsanız seçim kalkar', /seçim kalkar/.test(await p.getAttribute('.ksset.on button[data-ksset]', 'title')));
  await p.click('.ksset.on button[data-ksset]'); await bekle(250);
  kontrol('Seçili sete yeniden tıklayınca seçim kalkıyor: bütün bölümler kapalı, set seçili değil', await temiz() && !(await p.isVisible('.ksset.on')) && !(await p.isVisible('.kssetgun')));
  await p.keyboard.press('Control+z'); await bekle(250);
  kontrol('Ctrl+Z ile set yeniden seçili', await p.isVisible('.ksset.on') && await p.evaluate(() => Kase.KS.ayar.kase.acik));
  await anahtar('filigran'); await bekle(250);
  kontrol('Fark listesi: yer, renk, boyut, sayfa ayrı ayrı adlanıyor', await p.evaluate(() => { const a = structuredClone(Kase.KS.ayar), b = structuredClone(a); a.kase.acik = b.kase.acik = true; a.kase.id = b.kase.id = Kase.KS.kitaplik.find((k) => k.tur === 'kase' && k.alt !== 'yazi').id; b.kase.konum.x += 5; b.kase.renk = 'kirmizi'; b.kase.olcek = 1.2; b.kase.sayfa = 'ilk'; const f = Kase.ayarFarklari(a, b); return ['kaşe rengi', 'kaşe yeri', 'kaşe boyutu', 'kaşe sayfası'].every((x) => f.includes(x)) && f.length === 4; }));
  await anahtar('filigran'); await bekle(250);
  kontrol('Ayar sete yeniden uyunca set kendiliğinden işaretli, çubuk yok', await p.isVisible('.ksset.on') && !(await p.isVisible('[data-ks="setGuncelle"]')));
  await anahtar('filigran'); await bekle(250);
  kontrol('Bundan sonra değişince "Seti güncelle" çıkıyor', await p.isVisible('[data-ks="setGuncelle"]') && await p.isVisible('.ksset.degisti'));
  const kx = await indir(() => p.click('[data-ks="disaVer"]'));
  const dis = JSON.parse(fs.readFileSync(kx.yol, 'utf8'));
  kontrol('Dışa ver: Evrak-Masasi-Kase-Kitapligi.evrakkase, 6 kaşe + 2 imza + 1 set', kx.ad === 'Evrak-Masasi-Kase-Kitapligi.evrakkase' && dis.bicim === 'evrak-masasi-kase-kitapligi' && dis.kayitlar.filter((k) => k.tur === 'kase').length === 6 && dis.kayitlar.filter((k) => k.tur === 'imza').length === 2 && dis.kayitlar.filter((k) => k.tur === 'set').length === 1, `${kx.ad} ${dis.kayitlar.length}`);
  // Kullanıcı durumu: numara ve filigran açıkken Temizle; onlar da kapanmalı, ayarları ilk hâline dönmeli
  await p.evaluate(() => { const a = Kase.KS.ayar; a.numara.bicim = 'ozel'; a.numara.kalip = 'GİZLİ-EK / {n}'; a.filigran.yazi = 'GİZLİ MÜŞTERİ'; });
  for (const y of ['numara', 'filigran']) if (!(await p.evaluate((y) => Kase.KS.ayar[y].acik, y))) { await anahtar(y); await bekle(200); }
  kontrol('Alt çubuk: uzun dokunuş listesinde sayı ("x / y") tek satırda kalıyor', await p.evaluate(() => { const b = document.querySelector('#ksAlt .meta b.num'), r = b.getBoundingClientRect(), lh = parseFloat(getComputedStyle(b).lineHeight); return /\d+ \/ \d+/.test(b.textContent) && r.height < lh * 1.5; }));
  kontrol('Temizle öncesi: numara ve filigran açık', await p.evaluate(() => Kase.KS.ayar.numara.acik && Kase.KS.ayar.filigran.acik));
  await p.click('[data-ks="temizle"]'); await p.waitForSelector('.modal .btn.danger');
  kontrol('Temizle penceresi numara ve filigranın da sıfırlanacağını söylüyor', /sayfa numarası ve filigran ayarları da ilk hâline döner/.test(await metin('.modal')));
  await p.click('.modal .btn.danger'); await bekle(400);
  kontrol('Temizle: yalnız 5 hazır yazı kaşesi kaldı, imza kapandı', await p.evaluate(() => Kase.KS.kitaplik.length === 5 && Kase.KS.kitaplik.every((k) => k.hazir) && !Kase.KS.ayar.imza.acik && !Kase.KS.ayar.imza.id));
  kontrol('Temizle: bütün bölümler kapalı (numara ve filigran dahil), set seçili değil, alt çubuk boş', await temiz() && !(await p.isVisible('.ksset.on')) && /Hiçbir dokunuş açık değil/.test(await metin('#ksAlt')));
  kontrol('Temizle: numara kalıbı ve filigran yazısı ilk hâlinde; tarayıcıda da kalmadı', await p.evaluate(() => { const v = Kase.VARSAYILAN(), a = Kase.KS.ayar, d = localStorage.getItem('evrak.kaseAyar') || ''; return a.numara.kalip === v.numara.kalip && a.numara.bicim === v.numara.bicim && a.filigran.yazi === v.filigran.yazi && !d.includes('GİZLİ MÜŞTERİ') && !d.includes('GİZLİ-EK'); }));
  await p.keyboard.press('Control+z'); await bekle(250);
  kontrol('Temizle sonrası Ctrl+Z eski ayarları geri getirmiyor', await temiz() && await p.evaluate(() => Kase.KS.ayar.filigran.yazi !== 'GİZLİ MÜŞTERİ'));
  kontrol('Veritabanında da silindi', await p.evaluate(async () => (await new Promise((c) => { const r = indexedDB.open('evrak-masasi', 2); r.onsuccess = () => { const q = r.result.transaction('kitaplik').objectStore('kitaplik').count(); q.onsuccess = () => { c(q.result); r.result.close(); }; }; })) === 5));
  await sec(() => p.click('[data-ks="iceAl"]'), kx.yol); await bekle(600);
  kontrol('İçe al: kitaplık dışa verilenle birebir aynı', (await kitaplikJSON()) === once);

  // ---- 12) Hazır set: tek tık ----
  console.log('12) Hazır set: tek tık');
  await belgeGec('Karisik_Sayfalar.pdf');
  // Seti güncelleme: son getirilen set hatırlanır; ayar değişince "Seti güncelle" çıkar, yeni set gerekmez
  await p.click('.ksset button[data-ksset]'); await bekle(300);
  kontrol('Set getirilince güncelleme çubuğu yok', await p.isVisible('.ksset.on') && !(await p.isVisible('[data-ks="setGuncelle"]')));
  await anahtar('numara'); await bekle(250);
  kontrol('Ayar değişince: set kesik çizgili, "Ayarlar mevcut setten farklı" ve "Güncelle" düğmesi (adı ipucunda)', !(await p.isVisible('.ksset.on')) && await p.isVisible('.ksset.degisti') && /Ayarlar mevcut setten farklı/.test(await metin('.kssetgun')) && /Kaşe \+ aslı gibidir \+ imza/.test(await p.getAttribute('[data-ks="setGuncelle"]', 'title')) && /yeni set olarak kaydet/.test(await metin('[data-ks="setKaydet"]')));
  const setSay = await p.evaluate(() => Kase.KS.kitaplik.filter((k) => k.tur === 'set').length);
  await p.click('[data-ks="setGuncelle"]'); await bekle(300);
  const g12 = await p.evaluate(() => { const s = Kase.KS.kitaplik.filter((k) => k.tur === 'set'); return { n: s.length, numara: s[0].ayar.numara.acik, ad: s[0].ad }; });
  kontrol('"Seti güncelle": aynı set, aynı ad, yeni ayarla (numara kapalı); yeni set açılmadı; set yine etkin', g12.n === setSay && g12.ad === 'Kaşe + aslı gibidir + imza' && g12.numara === false && await p.isVisible('.ksset.on') && !(await p.isVisible('[data-ks="setGuncelle"]')), JSON.stringify(g12));
  kontrol('Güncelleme veritabanına da yazıldı', await p.evaluate(async () => (await new Promise((c) => { const r = indexedDB.open('evrak-masasi', 2); r.onsuccess = () => { const q = r.result.transaction('kitaplik').objectStore('kitaplik').getAll(); q.onsuccess = () => { c(q.result.find((k) => k.tur === 'set')?.ayar.numara.acik); r.result.close(); }; }; })) === false));
  await anahtar('numara'); await bekle(200); await p.click('[data-ks="setGuncelle"]'); await bekle(300); // eski hâline döndür
  await p.click('[data-ksbol="kase"] [data-kss="kaseRenk"][data-v="kirmizi"]'); await bekle(250);
  kontrol('Yalnız kaşenin rengi değişince de "Seti güncelle" çıkıyor', await p.isVisible('[data-ks="setGuncelle"]') && await p.isVisible('.ksset.degisti'));
  await p.click('[data-ksbol="kase"] [data-kss="kaseRenk"][data-v="mavi"]'); await bekle(250);
  kontrol('Renk sete uyan hâline dönünce çubuk kalkıyor, set yine etkin', !(await p.isVisible('[data-ks="setGuncelle"]')) && await p.isVisible('.ksset.on'));
  // İki set, iki renk: biri kırmızı kaşeyle kaydedilir; setler arasında geçince her biri kendi rengini getirir
  await p.click('[data-ksbol="kase"] [data-kss="kaseRenk"][data-v="kirmizi"]'); await bekle(200);
  await p.click('[data-ks="setKaydet"]'); await p.waitForSelector('#ksSetAd'); await bekle(150); await p.keyboard.type('Kırmızı kaşe'); await p.keyboard.press('Enter'); await bekle(300);
  await p.click('.ksset button[data-ksset]:has-text("Kaşe + aslı gibidir + imza")'); await bekle(250);
  const r1 = (await ayar()).kase.renk || 'mavi';
  await p.click('.ksset button[data-ksset]:has-text("Kırmızı kaşe")'); await bekle(250);
  const r2 = (await ayar()).kase.renk;
  kontrol(`İki set iki renk: birinci set ${r1}, ikinci set ${r2}; kaşe kaydı değişmedi`, r1 === 'mavi' && r2 === 'kirmizi' && await p.evaluate((id) => Kase.KS.kitaplik.find((k) => k.id === id).renk === 'mavi', kisi.id));
  await p.click('.ksset:has-text("Kırmızı kaşe") button.x'); await p.waitForSelector('.modal .btn.danger'); await p.click('.modal .btn.danger'); await bekle(300);
  await p.click('.ksset button[data-ksset]'); await bekle(250);
  await anahtar('numara'); await bekle(150); // ayarı bozalım
  kontrol('Ayar değişince set etkin görünmüyor', !(await p.isVisible('.ksset.on')));
  await p.click('.ksset button[data-ksset]'); await bekle(300);
  const a12 = await ayar();
  kontrol('Sete tıklayınca bütün ayarlar geldi', a12.kase.id === kisi.id && a12.kase.acik && a12.yazi.acik && a12.yazi.id === 'hazir-asli' && a12.imza.acik && a12.numara.acik && a12.filigran.acik && await p.isVisible('.ksset.on'));
  await bosAlan();
  const k3 = await indir(() => p.keyboard.press('Control+s'));
  const S12 = await analiz(dosya64(k3.yol), { olcek: 1.5 });
  kontrol('Tek tıkla 8 sayfanın hepsine kaşe ve numara; imza yalnız 8. sayfada', S12.sayfa.every((s, i) => yaziVar(s, KASE[0]) && yaziVar(s, `Sayfa ${i + 1} / 8`) && yaziBul(s, KASE[0]).duz && s.resim === (i === 7 ? 1 : 0)), JSON.stringify(S12.sayfa.map((s) => s.resim)));
  await ekran('58_karisik_kaseli');

  kontrol('Fikstürler değişmedi', [KASIM, KARISIK, EIMZA, FOTO].map(sha).every((h, i) => h === kaynakIz[i]));
  kontrol('Konsolda hata yok', hatalar.length === 0, hatalar.slice(0, 5).join(' | '));
  console.log(`\nOfis Dokunuşları: ${gecti} geçti, ${kaldi} kaldı`);
  await tarayici.close();
  process.exit(kaldi ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
