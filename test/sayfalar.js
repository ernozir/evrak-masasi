// Sayfalar aracı (v0.2) ve v0.1 düzeltmeleri için uçtan uca deneme.
// dist/Evrak-Masasi.html file:// ile açılır, uydurma klasör yüklenir (Tarama_Cift_Tarafli.pdf dahil).
// Kullanım: CHR=<Chrome for Testing> PW=<playwright-core> node test/sayfalar.js [ekran_klasoru]
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const KLASOR = path.join(__dirname, 'ornek', 'Ornek_Tekstil_2026-10');
const EKRAN = process.argv[2] || path.join(__dirname, 'ekran');
const INDIR = path.join(__dirname, 'cikti', 'sayfalar');
fs.mkdirSync(EKRAN, { recursive: true }); fs.mkdirSync(INDIR, { recursive: true });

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
  const indir = async (tetik, ad) => { const [d] = await Promise.all([p.waitForEvent('download'), tetik()]); const yol = path.join(INDIR, ad); await d.saveAs(yol); return yol; };
  const kartlar = () => p.$$eval('#pgrid .pkart', (k) => k.map((x) => +x.dataset.pk));
  const dosyaSec = async (ad) => {
    await p.click(`.fcard[title*="${ad}"]`);
    await p.waitForFunction((a) => Belgeler.etkin.ad.startsWith(a) && Belgeler.etkin.duzen && document.querySelector('#pgrid .pkart, .vscroll .sayfa'), ad, { timeout: 10000 });
    await bekle(500);
  };
  // Kaydedilen PDF'i programın kendi pdf.js'iyle okur: sayfa sayısı, dönüşler, ilk yazılar, işaretler
  const pdfOku = (dosya) => p.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const pdf = await Motor.ac(bytes, () => null), out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const s = await pdf.getPage(i), vp = s.getViewport({ scale: 1 });
      const tc = await s.getTextContent(), an = await s.getAnnotations();
      out.push({
        donus: s.rotate, yazi: tc.items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').slice(0, 60),
        isaret: an.filter((a) => a.subtype === 'Highlight').map((a) => {
          const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1]), [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
          const r = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
          // vurgunun altında kalan yazı
          const alt = tc.items.filter((it) => {
            const [ax, ay] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
            const [bx, by] = vp.convertToViewportPoint(it.transform[4] + it.width * (it.transform[0] / Math.hypot(it.transform[0], it.transform[1]) || 0), it.transform[5] + it.width * (it.transform[1] / Math.hypot(it.transform[0], it.transform[1]) || 0));
            const cx = (ax + bx) / 2, cy = (ay + by) / 2;
            return cx >= r[0] - 2 && cx <= r[2] + 2 && cy >= r[1] - 6 && cy <= r[3] + 6;
          }).map((it) => it.str).join('');
          return { alt, emveri: !!a.contentsObj };
        }),
      });
    }
    await pdf.destroy();
    return out;
  }, fs.readFileSync(dosya).toString('base64'));

  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.evaluate(() => Motor.hazir);
  await p.evaluate(() => { window.showSaveFilePicker = undefined; localStorage.setItem('evrak.yazar', '"Muhasebe"'); });
  kontrol('Başlangıç ekranında "Sayfaları düzenle" kartı', await p.isVisible('.task[data-act="sayfalarAc"]'));
  kontrol('Sol şeritte Sayfalar', await p.isVisible('.rbtn[data-arac-git="sayfalar"]'));

  const [secici] = await Promise.all([p.waitForEvent('filechooser'), p.click('.bigdrop [data-act="klasorAc"]')]);
  await secici.setFiles(KLASOR);
  await p.waitForSelector('.vscroll .sayfa[data-i="0"] canvas', { timeout: 15000 });
  await bekle(500);

  // ---- v0.1 düzeltmesi: dosyalar arasında geçerken şerit yerinde kalır ----
  const yer = () => p.evaluate(() => ({ s: Math.round(document.querySelector('#center .fstrip').getBoundingClientRect().top), f: Math.round(document.querySelector('#insp .foot')?.getBoundingClientRect().top ?? -1) }));
  const once = await yer();
  let kaydi = false;
  for (let k = 0; k < 4; k++) {
    await p.keyboard.press('Alt+ArrowRight');
    const an = await yer();
    if (an.s !== once.s) kaydi = true;
    await bekle(500);
  }
  kontrol('Alt+→ ile geçerken şerit ortada görünmüyor', !kaydi, JSON.stringify(once));
  // ---- v0.1 düzeltmesi: şerit kapanınca Kaydet bölümü kaymaz ----
  const f1 = (await yer()).f;
  await p.click('.fstrip [data-act="serit"]'); await bekle(300);
  const f2 = (await yer()).f;
  await p.click('.fstrip [data-act="serit"]'); await bekle(300);
  kontrol('Şerit kapanınca Kaydet bölümü yerinde kalıyor', f1 === f2 && f1 > 0, `${f1} → ${f2}`);

  // ---- Sayfalar: tarama belgesi ----
  await dosyaSec('Tarama_Cift_Tarafli');
  await p.click('.rbtn[data-arac-git="sayfalar"]');
  await p.waitForSelector('#pgrid .pkart');
  await p.waitForFunction(() => document.querySelectorAll('#pgrid .pres img').length >= 6, null, { timeout: 15000 }).catch(() => {});
  kontrol('Tarama belgesi 6 kart', (await kartlar()).length === 6);
  kontrol('Şerit Sayfalar ekranında da altta', await p.isVisible('#center .fstrip'));
  await ekran('11_sayfalar');

  await p.click('[data-sy="bosBul"]');
  await p.waitForFunction(() => !Sayfalar.SY.tarama && Sayfalar.SY.bosGoster, null, { timeout: 20000 });
  await bekle(300);
  const bos = await p.evaluate(() => Object.entries(Belgeler.etkin.bos).filter(([, v]) => v).map(([k]) => +k));
  kontrol('Boş sayfalar: 2 ve 4 bulundu', JSON.stringify(bos) === '[1,3]', JSON.stringify(bos));
  kontrol('Tek satırlık "Ek" sayfası boş sayılmadı', await p.evaluate(() => Belgeler.etkin.bos[5] === false));
  kontrol('Bulunan sayfalar etiketli ve seçili', (await p.$$('#pgrid .pkart.bosk.sec')).length === 2);
  await ekran('12_bos_sayfa');
  const yanlis = await p.evaluate(async () => {
    const out = [];
    for (const b of Belgeler.liste) {
      if (b.ad.startsWith('Tarama')) continue;
      await belgeYukle(b);
      for (const d of b.duzen) if (await Sayfalar.bosMu(b, d.k)) out.push(b.ad + ' s' + (d.k + 1));
    }
    return out;
  });
  kontrol('Diğer 12 belgede yalnızca KDV paketinin 5. sayfası boş', JSON.stringify(yanlis) === '["Ekim_2026_KDV_Paketi.pdf s5"]', JSON.stringify(yanlis));

  await p.click('[data-sy="bosSil"]'); await bekle(300);
  kontrol('Boş sayfaları sil → 4 sayfa', JSON.stringify(await kartlar()) === '[0,2,4,5]', JSON.stringify(await kartlar()));
  await p.keyboard.press('Control+z'); await bekle(200);
  kontrol('Geri al → 6 sayfa', (await kartlar()).length === 6);
  await p.keyboard.press('Control+y'); await bekle(200);
  kontrol('Yinele → 4 sayfa', (await kartlar()).length === 4);
  kontrol('Sekmede "kaydedilmemiş" noktası', await p.isVisible('.tab .dot'));

  // Döndür: ters fatura iki kez R, yan dekont bir kez R, ilk sayfa Shift+R
  await p.click('#pgrid .pkart[data-pk="2"]'); await p.keyboard.press('r'); await bekle(150); await p.keyboard.press('r'); await bekle(150);
  await p.click('#pgrid .pkart[data-pk="4"]'); await p.keyboard.press('r'); await bekle(150);
  await p.click('#pgrid .pkart[data-pk="0"]'); await p.keyboard.press('Shift+R'); await bekle(150);
  let duzen = await p.evaluate(() => Belgeler.etkin.duzen.map((d) => d.r));
  kontrol('R ve Shift+R ile dönüş: [270, 180, 90, 0]', JSON.stringify(duzen) === '[270,180,90,0]', JSON.stringify(duzen));
  kontrol('Kartta açı yazıyor', (await p.textContent('#pgrid .pkart[data-pk="2"] .plbl')).includes('180°'));
  await p.keyboard.press('r'); await bekle(150);
  // Çoklu seçimde birlikte döndürme (Ctrl ile seçim) ve geri alma
  await p.click('#pgrid .pkart[data-pk="0"]'); await p.click('#pgrid .pkart[data-pk="5"]', { modifiers: ['ControlOrMeta'] });
  await p.click('[data-sy="saga"]'); await bekle(150);
  duzen = await p.evaluate(() => Belgeler.etkin.duzen.map((d) => d.r));
  kontrol('Ctrl ile iki sayfa seçilip birlikte döndürüldü', JSON.stringify(duzen) === '[90,180,90,90]', JSON.stringify(duzen));
  await p.click('[data-sy="geri"]'); await bekle(150);
  await ekran('13_dondur');
  const tKayit = await indir(() => p.click('#insp [data-act="kaydet"]'), 'tarama_duzenli.pdf');
  const tOku = await pdfOku(tKayit);
  kontrol('Kaydedilen tarama: 4 sayfa, dönüşler 0/180/90/0', JSON.stringify(tOku.map((s) => s.donus)) === '[0,180,90,0]', JSON.stringify(tOku.map((s) => s.donus)));
  kontrol('Kaydedince "kaydedilmemiş" kalktı', !(await p.isVisible('.tab .dot')));

  // ---- KDV paketi: sırala, işaretler, sil ----
  await dosyaSec('Ekim_2026_KDV_Paketi');
  kontrol('Dosya değişince Sayfalar ekranında kalındı', await p.evaluate(() => D.arac === 'sayfalar'));
  const kaynakYazi = await p.evaluate(async () => { const b = Belgeler.etkin; const s = await b.pdf.getPage(8); return (await s.getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').slice(0, 60); });
  // Tahakkuk sayfasına (3) "72.715,85" vurgusu: yazının gerçek yerine
  await p.evaluate(async () => {
    const b = Belgeler.etkin, s = await b.pdf.getPage(3), vp = s.getViewport({ scale: 1 });
    const it = (await s.getTextContent()).items.find((x) => x.str.includes('72.715,85'));
    const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]), h = Math.hypot(it.transform[2], it.transform[3]);
    Isaret.kayitNoktasi(b);
    b.isaretler.push({ id: 'test1', tur: 'hl', sayfa: 2, renk: '#facc15', rects: [[x - 1, y - h, it.width + 2, h * 1.25]], metin: 'Tahakkuk fişiyle karşılaştır', alinti: '72.715,85', yazar: 'Muhasebe', zaman: Date.now() });
    b.degisti = true;
    Uygulama.ciz();
  });
  await bekle(300);
  kontrol('İşaretli kartta rozet', (await p.textContent('#pgrid .pkart[data-pk="2"] .plbl')).includes('1'));
  // Son sayfayı (mizan) sürükleyerek başa al
  await p.dragAndDrop('#pgrid .pkart[data-pk="7"]', '#pgrid .pkart[data-pk="0"]', { targetPosition: { x: 12, y: 80 } });
  await bekle(300);
  kontrol('Sürükle-bırak: mizan başa geldi', (await kartlar())[0] === 7, JSON.stringify(await kartlar()));
  kontrol('İşaret sayfasıyla gitti (yeni sıra 4)', await p.evaluate(() => Belgeler.etkin.isaretler[0].sayfa === 3));
  // İki sayfa birlikte sona taşınır, kendi sıralarıyla
  await p.click('#pgrid .pkart[data-pk="0"]'); await p.click('#pgrid .pkart[data-pk="1"]', { modifiers: ['ControlOrMeta'] });
  await p.dragAndDrop('#pgrid .pkart[data-pk="0"]', '#pgrid .pkart[data-pk="6"]', { targetPosition: { x: 165, y: 80 } });
  await bekle(300);
  kontrol('Seçili iki sayfa birlikte sona taşındı', JSON.stringify(await kartlar()) === '[7,2,3,4,5,6,0,1]', JSON.stringify(await kartlar()));
  kontrol('İşaret yine doğru sayfada (yeni sıra 2)', await p.evaluate(() => Belgeler.etkin.isaretler[0].sayfa === 1));
  // İşaretli sayfayı silmeye çalış → sor → Vazgeç
  await p.click('#pgrid .pkart[data-pk="2"]'); await p.keyboard.press('Delete');
  await p.waitForSelector('.modal');
  kontrol('İşaretli sayfa silinirken onay soruluyor', (await p.textContent('.modal')).includes('1 işaret'));
  await p.click('.modal .mfoot button:has-text("Vazgeç")'); await bekle(200);
  kontrol('Vazgeç: sayfa ve işaret yerinde', (await kartlar()).length === 8 && await p.evaluate(() => Belgeler.etkin.isaretler.length === 1));
  // Boş sayfayı (5) sil; işaretli sayfayı sağa döndür
  await p.click('#pgrid .pkart[data-pk="4"]'); await p.keyboard.press('Delete'); await bekle(200);
  await p.click('#pgrid .pkart[data-pk="2"]'); await p.keyboard.press('r'); await bekle(200);
  kontrol('Bütün sayfalar silinemiyor', await p.evaluate(async () => { const b = Belgeler.etkin; await Sayfalar.sil(b.duzen.map((d) => d.k)); return b.duzen.length === 7; }));
  await ekran('14_isaretli_sirala');
  const kKayit = await indir(() => p.click('#insp [data-act="kaydet"]'), 'kdv_duzenli.pdf');
  const kOku = await pdfOku(kKayit);
  kontrol('Kaydedilen KDV paketi 7 sayfa, ilk sayfa mizan', kOku.length === 7 && kOku[0].yazi === kaynakYazi, kOku[0].yazi);
  kontrol('Döndürülen sayfada vurgu hâlâ "72.715,85" üzerinde', kOku[1].donus === 90 && kOku[1].isaret.length === 1 && kOku[1].isaret[0].alt.includes('72.715,85'), JSON.stringify(kOku[1]));
  kontrol('Diğer sayfalarda vurgu yok', kOku.filter((s) => s.isaret.length).length === 1);
  // Kaydedilen dosya yeniden açılınca işaret düzenlenebilir olarak doğru sayfada
  const yeniden = await p.evaluate(async (b64) => {
    const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'kdv_duzenli.pdf', { type: 'application/pdf' });
    await dosyalariEkle([f]);
    const b = Belgeler.liste.find((x) => x.ad === 'kdv_duzenli.pdf');
    await belgeYukle(b);
    return { n: b.sayfaSayisi, isaret: b.isaretler.map((a) => a.sayfa) };
  }, fs.readFileSync(kKayit).toString('base64'));
  kontrol('Yeniden açınca işaret 2. sayfada, düzenlenebilir', yeniden.n === 7 && JSON.stringify(yeniden.isaret) === '[1]', JSON.stringify(yeniden));
  await p.evaluate(() => belgeKapat(Belgeler.liste.find((x) => x.ad === 'kdv_duzenli.pdf')));
  await p.waitForFunction(() => !Belgeler.liste.some((x) => x.ad === 'kdv_duzenli.pdf'));

  // Görüntüle yeni düzenle açılıyor; arama doğru sayfayı buluyor
  await dosyaSec('Ekim_2026_KDV_Paketi');
  await p.click('.rbtn[data-arac-git="goruntule"]');
  await p.waitForFunction(() => !duzenEski(Belgeler.etkin) && document.querySelectorAll('.vscroll .sayfa').length === 7, null, { timeout: 10000 });
  kontrol('Görüntüle 7 sayfa ve 7 küçük resim', (await p.$$('#left .thumb')).length === 7);
  await p.click('[data-sekme="ara"]');
  await p.fill('#aramaKutusu', '72.715,85');
  await p.waitForFunction(() => G.arama.sonuclar.length > 0 && !G.arama.suruyor, null, { timeout: 8000 });
  const aramaSayfa = await p.evaluate(() => [...new Set(G.arama.sonuclar.map((s) => s.sayfa))]);
  kontrol('Arama yeni sıraya göre (tahakkuk artık 2. sayfa)', aramaSayfa.includes(1), JSON.stringify(aramaSayfa));
  // Ortak geri al: Görüntüle'de Ctrl+Z son sayfa işlemini (dönüş) geri alır
  await p.click('.vscroll'); await p.keyboard.press('Control+z');
  await p.waitForFunction(() => !duzenEski(Belgeler.etkin) && Belgeler.etkin.duzen.find((d) => d.k === 2).r === 0, null, { timeout: 10000 }).catch(() => {});
  kontrol("Görüntüle'de Ctrl+Z sayfa dönüşünü geri aldı", await p.evaluate(() => Belgeler.etkin.duzen.find((d) => d.k === 2).r === 0));
  // Küçük resim yeniden çizilene kadar bekle (eski, yatay resim bir an daha ekranda kalabilir)
  await p.waitForFunction(() => { const im = document.querySelector('#left .thumb[data-goto="1"] img'); return im && im.complete && im.naturalHeight > im.naturalWidth; }, null, { timeout: 8000 }).catch(() => {});
  const kucuk = await p.evaluate(() => { const im = document.querySelector('#left .thumb[data-goto="1"] img'); return im ? im.naturalHeight > im.naturalWidth : null; });
  kontrol('Sol paneldeki küçük resim geri alınan dönüşe göre yenilendi (dikey)', kucuk === true, String(kucuk));

  // ---- v0.1 düzeltmesi: işaretler kaldırılınca da kaydedilebilir ----
  await p.evaluate(() => { const b = Belgeler.etkin; Isaret.kayitNoktasi(b); b.isaretler = []; b.degisti = true; Uygulama.ciz(); });
  const bosKayit = await indir(() => p.click('#insp [data-act="kaydet"]'), 'kdv_isaretsiz.pdf').catch(() => null);
  kontrol('İşaret kalmayınca Kaydet çalışıyor', !!bosKayit);
  if (bosKayit) kontrol('Kaydedilen dosyada işaret yok', (await pdfOku(bosKayit)).every((s) => !s.isaret.length));

  // ---- Alan yakala: vurgulu tutarın çevresi çizilir → panoya PNG, ya da PNG kaydet ----
  await bag.grantPermissions(['clipboard-read', 'clipboard-write']);
  const hedefYer = await p.evaluate(async () => {
    const b = Belgeler.etkin, i = b.duzen.findIndex((d) => d.k === 2);
    const s = await b.pdf.getPage(i + 1), vp = s.getViewport({ scale: 1 });
    const it = (await s.getTextContent()).items.find((x) => x.str.includes('72.715,85'));
    const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]), h = Math.hypot(it.transform[2], it.transform[3]);
    Isaret.kayitNoktasi(b);
    b.isaretler.push({ id: 'y1', tur: 'hl', sayfa: i, renk: '#facc15', rects: [[x - 1, y - h, it.width + 2, h * 1.25]], metin: '', alinti: '72.715,85', yazar: 'Muhasebe', zaman: Date.now() });
    b.degisti = true;
    Goruntule.sayfayaGit(i, false);
    Isaret.tumKatmanlariCiz(b);
    await new Promise((r) => setTimeout(r, 500));
    const el = document.querySelector(`.vscroll .sayfa[data-i="${i}"]`), q = el.getBoundingClientRect(), k = q.width / b.boyutlar[i].w;
    const r = [x - 40, y - h - 20, it.width + 80, h + 40];
    return { x1: q.left + r[0] * k, y1: q.top + r[1] * k, x2: q.left + (r[0] + r[2]) * k, y2: q.top + (r[1] + r[3]) * k, w: r[2], h: r[3] };
  });
  const alanCiz = async () => {
    await p.click('[data-arac="yakala"]');
    await p.mouse.move(hedefYer.x1, hedefYer.y1); await p.mouse.down();
    await p.mouse.move(hedefYer.x2, hedefYer.y2, { steps: 8 }); await p.mouse.up();
    await p.waitForSelector('.ymenu', { timeout: 3000 });
  };
  await alanCiz();
  kontrol('Alan çizilince Kopyala / Kaydet menüsü çıktı', await p.isVisible('.ymenu [data-y="kopyala"]') && await p.isVisible('.ymenu [data-y="kaydet"]'));
  await ekran('16_alan_yakala');
  await p.click('.ymenu [data-y="kopyala"]');
  await p.waitForFunction(() => !Yakala.etkin, null, { timeout: 8000 });
  const pano = await p.evaluate(async () => {
    const [it] = await navigator.clipboard.read();
    const bmp = await createImageBitmap(await it.getType('image/png'));
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d');
    x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data;
    let sari = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 140) sari++;
    return { w: bmp.width, h: bmp.height, sari };
  }).catch((e) => ({ hata: e.message }));
  kontrol('Panoya PNG kopyalandı, yüksek çözünürlükte (3 kat)', Math.abs(pano.w - hedefYer.w * 3) < 12 && Math.abs(pano.h - hedefYer.h * 3) < 12, JSON.stringify(pano));
  kontrol('Kopyalanan resimde sarı vurgu da var', pano.sari > 200, JSON.stringify(pano));
  await alanCiz();
  const png = await indir(() => p.click('.ymenu [data-y="kaydet"]'), 'alan.png');
  kontrol('Kaydet: PNG dosyası indi', fs.readFileSync(png).subarray(1, 4).toString() === 'PNG');
  await p.keyboard.press('v');

  // ---- Silinen sayfaların verisi dosyadan atılıyor ----
  await dosyaSec('Satis_Faturalari_Ekim');
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart');
  const ilkBoyut = await p.evaluate(() => Belgeler.etkin.boyut);
  await p.click('#pgrid .pkart[data-pk="1"]'); await p.click('#pgrid .pkart[data-pk="4"]', { modifiers: ['Shift'] });
  await p.keyboard.press('Delete'); await bekle(200);
  const sKayit = await indir(() => p.click('#insp [data-act="kaydet"]'), 'satis_tek.pdf');
  const sBoyut = fs.statSync(sKayit).size;
  kontrol('Shift ile aralık seçildi, 4 sayfa silindi, dosya küçüldü', (await kartlar()).length === 1 && sBoyut < ilkBoyut, `${ilkBoyut} → ${sBoyut}`);
  // Resimli tarama: 6 sayfadan yalnızca 1 sayfa kalınca silinen resimler dosyadan gerçekten atılmalı
  const oran = await p.evaluate(async () => {
    const b = Belgeler.liste.find((x) => x.ad.startsWith('Tarama'));
    await belgeYukle(b);
    const tek = await duzenBaytlari(b.kaynak, [{ k: 5, r: 0 }]);
    return tek.length / b.kaynak.length;
  });
  kontrol('Silinen sayfaların resimleri dosyadan atılıyor (6 → 1 sayfa)', oran < 0.3, oran.toFixed(2));

  // ---- Şifreli belgede düğmeler kapalı (durum taklit edilir) ----
  await p.evaluate(() => { Belgeler.etkin.sifreli = true; Uygulama.ciz(); });
  kontrol('Şifreli PDF: Döndür/Sil/Boş bul kapalı, uyarı var', await p.isDisabled('[data-sy="bosBul"]') && (await p.textContent('#insp')).includes('Şifreli'));
  await p.evaluate(() => { Belgeler.etkin.sifreli = false; Uygulama.ciz(); });

  // ---- Yan çevrilen sayfa: kart taşmıyor; Görüntüle'de yazı seçilip vurgulanabiliyor ----
  await dosyaSec('Tahakkuk_Fisi');
  await p.click('.rbtn[data-arac-git="sayfalar"]'); await p.waitForSelector('#pgrid .pkart img');
  await p.click('#pgrid .pkart[data-pk="0"]'); await p.keyboard.press('r'); await bekle(500);
  const tasma = await p.evaluate(() => { const k = document.querySelector('#pgrid .pkart').getBoundingClientRect(), r = document.querySelector('#pgrid .pres').getBoundingClientRect(); return r.left >= k.left && r.right <= k.right && r.top >= k.top && r.bottom <= k.bottom; });
  kontrol('Yan çevrilen sayfa kartın içinde kalıyor', tasma);
  await p.click('[data-sy="goruntule"]');
  await p.waitForSelector('.vscroll .sayfa[data-i="0"] .textLayer span', { timeout: 10000 }); await bekle(600);
  const yanYer = await p.evaluate(async () => {
    const b = Belgeler.etkin, el = document.querySelector('.vscroll .sayfa[data-i="0"]'), q = el.getBoundingClientRect(), k = q.width / b.boyutlar[0].w;
    const s = await b.pdf.getPage(1), vp = s.getViewport({ scale: 1 });
    const it = (await s.getTextContent()).items.find((x) => x.str.includes('72.715,85'));
    const h = Math.hypot(it.transform[2], it.transform[3]);
    const [ax, ay] = vp.convertToViewportPoint(it.transform[4], it.transform[5] + h * 0.35), [bx, by] = vp.convertToViewportPoint(it.transform[4] + it.width, it.transform[5] + h * 0.35);
    const sp = [...el.querySelectorAll('.textLayer span')].find((x) => x.textContent.includes('72.715,85')).getBoundingClientRect();
    return { a: [q.left + ax * k, q.top + ay * k], z: [q.left + bx * k, q.top + by * k], span: [sp.left + sp.width / 2, sp.top + sp.height / 2] };
  });
  const orta = [(yanYer.a[0] + yanYer.z[0]) / 2, (yanYer.a[1] + yanYer.z[1]) / 2];
  kontrol('Yan sayfada yazı katmanı yazının üstünde', Math.hypot(orta[0] - yanYer.span[0], orta[1] - yanYer.span[1]) < 8, JSON.stringify(yanYer));
  // Gerçek fare sürüklemesiyle tutarı (yukarıdan aşağı, yazının içinden) seç, H ile vurgula
  const sr = await p.evaluate(() => { const q = [...document.querySelectorAll('.vscroll .sayfa[data-i="0"] .textLayer span')].find((x) => x.textContent.includes('72.715,85')).getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; });
  await p.mouse.move(sr[0] + sr[2] / 2, sr[1] + 1); await p.mouse.down();
  await p.mouse.move(sr[0] + sr[2] / 2, sr[1] + sr[3] - 1, { steps: 10 }); await p.mouse.up();
  const secilen = await p.evaluate(() => getSelection().toString());
  kontrol('Yan sayfada fareyle yazı seçilebiliyor', secilen.includes('2.715,8'), JSON.stringify(secilen));
  await p.keyboard.press('h'); await bekle(300);
  const yanIsaret = await p.evaluate(() => Belgeler.etkin.isaretler.map((a) => ({ alinti: a.alinti, r: a.rects?.[0] })));
  kontrol('Yan sayfada H ile vurgulandı (dikey vurgu)', yanIsaret.length === 1 && yanIsaret[0].alinti.includes('2.715,8') && yanIsaret[0].r[3] > yanIsaret[0].r[2], JSON.stringify(yanIsaret));
  await ekran('17_yan_sayfa_vurgu');

  // Koyu tema ekran görüntüsü
  await dosyaSec('Tarama_Cift_Tarafli');
  await p.click('[data-act="tema"]'); await bekle(500);
  await ekran('15_sayfalar_koyu');
  await p.click('[data-act="tema"]');

  // ---- Klasörü pencereye sürükleyip bırakma (file:// sürümünde "Dosya seçilmedi" diyordu) ----
  // Finder'dan sürükleme Chrome'un geliştirici arayüzüyle (CDP) gerçek klasör yolu verilerek taklit edilir.
  const p2 = await bag.newPage();
  p2.on('pageerror', (e) => hatalar.push(e.message));
  await p2.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p2.evaluate(() => Motor.hazir);
  const cdp = await bag.newCDPSession(p2);
  const birak = async (yol) => { for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 420, data: { items: [], files: [yol], dragOperationsMask: 1 } }); };
  await birak(KLASOR);
  await p2.waitForFunction(() => Belgeler.liste.length > 0, null, { timeout: 10000 }).catch(() => {});
  const surukleme = await p2.evaluate(() => ({ n: Belgeler.liste.length, klasor: Belgeler.klasor, bildirim: document.querySelector('#toast').textContent }));
  kontrol('Klasör pencereye bırakılınca 13 PDF açıldı', surukleme.n === 13 && surukleme.klasor === 'Ornek_Tekstil_2026-10', JSON.stringify(surukleme));
  await birak(path.join(__dirname, 'ornek-ek', 'Aciklama_Notu_satir_parcali.pdf'));
  await p2.waitForFunction(() => Belgeler.liste.length === 14, null, { timeout: 10000 }).catch(() => {});
  kontrol('Tek PDF bırakılınca listeye eklendi', await p2.evaluate(() => Belgeler.liste.length === 14 && Belgeler.etkin.ad.startsWith('Aciklama_Notu_satir')));
  await p2.close();

  kontrol('Konsol hatası yok', !hatalar.length, hatalar.join(' | '));
  console.log(`\n${gecti} geçti, ${kaldi} kaldı`);
  await tarayici.close();
  process.exit(kaldi ? 1 : 0);
})();
