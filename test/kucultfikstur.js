// Küçült aracı (v0.5) için UYDURMA belgeler üretir: test/ornek-kucult/  (büyük dosyalar · .gitignore'da, depoya girmez)
//  - Taranmis_Faturalar_Kasim.pdf : 13 sayfa, 300 dpi renkli tarama (JPEG, gürültülü). Örnek Tekstil (VKN 4820193576), uydurma alıcılar
//  - Telefon_Fisleri.pdf          : 6 sayfa, 12 MP telefon fotoğrafı (test/ornek-foto'daki uydurma fişlerden büyütülmüş)
//  - Katalog_2027.pdf             : Chrome'un PDF'i: gerçek yazı + büyük fotoğraf (JPEG) + şeffaf grafik (PNG → SMask), yer imi ve vurgu işareti
//  - Kayipsiz_Tarama.pdf          : 3 sayfa kayıpsız tarama (Flate): öngörücüsüz RGB, PNG öngörücülü RGB, öngörücülü gri
//  - Karma_Dokunulmaz.pdf         : dokunulmaması gereken resimler: CMYK, 1 bit, ImageMask, 16 bit, küçük Indexed, satır içi resim
//  - Uzun_Teblig_Nesne_Akisli.pdf : 240 sayfa yazı, PDF 1.5 nesne akışlı (binlerce küçük nesne sıkıştırılmış)
//  - Antetli_Yazi_Ortak_Kaynak.pdf: 5 sayfa, resimsiz; her sayfa aynı büyük vektör anteti kullanır (gömülü yazı tipi gibi ortak kaynak)
// Gerçek mükellef belgesi kullanılmaz. Python gerekmez: resimler Chrome'da canvas ile çizilir.
// Kullanım: node derle.js && CHR=<Chrome for Testing> PW=<playwright-core> node test/kucultfikstur.js
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const CIKTI = path.join(__dirname, 'ornek-kucult');
const FOTO = path.join(__dirname, 'ornek-foto');
const MB = (n) => (n / 1048576).toFixed(2) + ' MB';

(async () => {
  fs.rmSync(CIKTI, { recursive: true, force: true });
  fs.mkdirSync(CIKTI, { recursive: true });
  const t = await chromium.launch({ executablePath: process.env.CHR });
  const p = await t.newPage();
  p.on('pageerror', (e) => console.log('  [HATA]', e.message));
  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.waitForFunction(() => window.PDFLib);
  const yaz = (ad, b64) => { const f = path.join(CIKTI, ad); fs.writeFileSync(f, Buffer.from(b64, 'base64')); console.log(`  ${ad.padEnd(32)} ${MB(fs.statSync(f).size)}`); };

  // Ortak yardımcılar sayfaya bir kez yüklenir
  await p.evaluate(() => {
    let tohum = 7;
    window.rnd = () => { tohum |= 0; tohum = (tohum + 0x6d2b79f5) | 0; let x = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    window.gurultu = (g, w, h, sd) => {
      const d = g.getImageData(0, 0, w, h), a = d.data;
      for (let i = 0; i < a.length; i += 4) { const n = (rnd() + rnd() + rnd() - 1.5) * sd * 2; a[i] += n; a[i + 1] += n + (rnd() - 0.5) * sd; a[i + 2] += n + (rnd() - 0.5) * sd; }
      g.putImageData(d, 0, 0);
    };
    window.b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    window.ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    window.blobU8 = async (b) => new Uint8Array(await b.arrayBuffer());
    window.para = (v) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Resimleri A4 sayfalara ortalayarak koyar
    window.resimliPdf = async (jpgler) => {
      const doc = await PDFLib.PDFDocument.create();
      doc.setTitle('Uydurma örnek belge'); doc.setProducer('Evrak Masası test fikstürü');
      for (const j of jpgler) {
        const img = await doc.embedJpg(j), A4 = [595.28, 841.89], pg = doc.addPage(A4);
        const s = Math.min(A4[0] / img.width, A4[1] / img.height), w = img.width * s, h = img.height * s;
        pg.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
      }
      return doc.save();
    };
  });

  // 1) Taranmış faturalar: 2480×3508 (A4, 300 dpi), kâğıt rengi, kaşe, hafif eğiklik, bulanıklık, gürültü, kenar gölgesi
  yaz('Taranmis_Faturalar_Kasim.pdf', await p.evaluate(async () => {
    const ALICI = ['Deneme Gıda Ltd. Şti.', 'Örnek Mobilya A.Ş.', 'Kurgu Yapı Tic. Ltd. Şti.', 'Taslak Kırtasiye', 'Model Otomotiv San. A.Ş.'];
    const URUN = ['Pamuklu kumaş (top)', 'Penye kumaş 30/1', 'Astar kumaş', 'Dikiş ipliği (koli)', 'Fermuar 20 cm (adet)', 'Etiket baskı', 'Kargo ve ambalaj', 'Düğme (paket)'];
    const W = 2480, H = 3508, jpgler = [];
    for (let no = 1; no <= 13; no++) {
      const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d');
      g.fillStyle = '#f7f4ec'; g.fillRect(0, 0, W, H);
      g.save(); g.translate(W / 2, H / 2); g.rotate((rnd() - 0.5) * 0.02); g.translate(-W / 2, -H / 2);
      g.filter = 'blur(0.7px)';
      const yazi = (x, y, s, pt, renk = '#1e1e28', kalin = false) => { g.font = `${kalin ? 'bold ' : ''}${Math.round(pt * 300 / 72)}px Arial`; g.fillStyle = renk; g.fillText(s, x, y); };
      g.fillStyle = '#1e468c'; g.fillRect(180, 170, 340, 160); yazi(215, 290, 'ÖT', 30, '#fff', true);
      yazi(580, 240, 'Örnek Tekstil San. ve Tic. Ltd. Şti.', 14, '#1e1e28', true);
      yazi(580, 310, 'Organize Sanayi Bölgesi 3. Cadde No: 12 · Bursa · VKN 4820193576', 10, '#32323c');
      yazi(180, 520, 'SATIŞ FATURASI', 18, '#14141e', true);
      const fno = `ORN2026000${300 + no}`;
      let y = 680;
      for (const [a, v] of [['Fatura No', fno], ['Tarih', `${String((no % 27) + 1).padStart(2, '0')}.11.2026`], ['Alıcı', ALICI[no % 5]], ['Alıcı VKN', String(9100000000 + no * 7919)], ['Vergi Dairesi', 'Uludağ']]) {
        yazi(180, y, a, 10, '#3c3c46'); yazi(700, y, ': ' + v, 10); y += 70;
      }
      y += 60; g.fillStyle = '#e1e6f0'; g.fillRect(180, y, 2120, 70);
      for (const [x, s] of [[200, 'Açıklama'], [1250, 'Miktar'], [1550, 'Birim fiyat'], [1950, 'Tutar']]) yazi(x, y + 50, s, 10);
      y += 130; let top = 0;
      const satir = 6 + Math.floor(rnd() * 7);
      for (let i = 0; i < satir; i++) {
        const m = 1 + Math.floor(rnd() * 40), f = 50 + Math.floor(rnd() * 2450) + Math.floor(rnd() * 100) / 100, tt = m * f; top += tt;
        for (const [x, s] of [[200, URUN[Math.floor(rnd() * URUN.length)]], [1250, String(m)], [1550, para(f)], [1950, para(tt) + ' TL']]) yazi(x, y, s, 8, '#191923');
        g.fillStyle = '#c8c8cd'; g.fillRect(180, y + 30, 2120, 2); y += 80;
      }
      y += 40;
      for (const [a, v] of [['Ara toplam', top], ['KDV %20', top * 0.2], ['Genel toplam', top * 1.2]]) { yazi(1550, y, a, 10); yazi(1950, y, para(v) + ' TL', 10); y += 70; }
      // kaşe
      g.save(); g.translate(1850, y + 400); g.rotate((rnd() - 0.5) * 0.8); g.strokeStyle = 'rgba(40,70,170,.8)';
      g.lineWidth = 14; g.beginPath(); g.arc(0, 0, 330, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 260, 0, Math.PI * 2); g.stroke();
      g.textAlign = 'center'; yazi(0, -10, 'ÖRNEK TEKSTİL', 11, 'rgba(40,70,170,.85)', true); yazi(0, 70, 'VKN 4820193576', 8, 'rgba(40,70,170,.85)');
      g.restore();
      yazi(180, 3380, `Bu belge eğitim amaçlı uydurma bir örnektir. e-Arşiv değildir. Sayfa 1/1 · ${fno}`, 6, '#5a5a64');
      g.restore(); g.filter = 'none';
      gurultu(g, W, H, 3.4);
      const gol = g.createLinearGradient(0, 0, 40, 0); gol.addColorStop(0, 'rgba(0,0,0,.25)'); gol.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gol; g.fillRect(0, 0, 40, H);
      jpgler.push(await blobU8(await cv.convertToBlob({ type: 'image/jpeg', quality: 0.94 })));
    }
    return b64(await resimliPdf(jpgler));
  }));

  // 2) Telefon fotoğrafları: 4032×3024, sensör gürültüsü
  const fotolar = ['Fis_Market_08112026.jpg', 'Fis_Kirtasiye_05112026.jpg', 'Dekont_Banka_25112026.jpg', 'Fis_Parlama_26112026.jpg', 'Fis_Burusuk_19112026.jpg', 'Fis_A4_Uzerinde_30112026.jpg']
    .map((a) => fs.readFileSync(path.join(FOTO, a)).toString('base64'));
  yaz('Telefon_Fisleri.pdf', await p.evaluate(async (fotolar) => {
    const jpgler = [];
    for (const f of fotolar) {
      const bmp = await createImageBitmap(new Blob([ub64(f)], { type: 'image/jpeg' }));
      const yatay = bmp.width > bmp.height, W = yatay ? 4032 : 3024, H = yatay ? 3024 : 4032;
      const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, W, H); bmp.close();
      gurultu(g, W, H, 4);
      jpgler.push(await blobU8(await cv.convertToBlob({ type: 'image/jpeg', quality: 0.93 })));
    }
    return b64(await resimliPdf(jpgler));
  }, fotolar));

  // 3) Katalog: önce resimler (sayfada), sonra HTML → Chrome PDF, sonra pdf-lib ile yer imi + vurgu
  const res = await p.evaluate(async () => {
    const W = 3000, H = 2000, cv = new OffscreenCanvas(W, H), g = cv.getContext('2d');
    const d = g.createImageData(W, H), a = d.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H, i = (y * W + x) * 4, n = (rnd() - 0.5) * 12;
      a[i] = 180 + 60 * Math.sin(9 * u + 4 * v) + n; a[i + 1] = 120 + 80 * Math.cos(7 * v) * u + n; a[i + 2] = 90 + 100 * v * (1 - u) + n; a[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    const foto = b64(await blobU8(await cv.convertToBlob({ type: 'image/jpeg', quality: 0.95 })));
    const c2 = new OffscreenCanvas(2400, 1400), g2 = c2.getContext('2d');
    [40, 75, 55, 95, 70, 110, 85].forEach((v, i) => { g2.fillStyle = 'rgba(13,148,136,.9)'; g2.fillRect(150 + i * 310, 1300 - v * 10, 230, v * 10); });
    const d2 = g2.getImageData(0, 0, 2400, 1400);
    for (let i = 0; i < d2.data.length; i += 4) if (d2.data[i + 3]) { const n = (rnd() - 0.5) * 6; d2.data[i] += n; d2.data[i + 1] += n; d2.data[i + 2] += n; }
    g2.putImageData(d2, 0, 0);
    const grafik = b64(await blobU8(await c2.convertToBlob({ type: 'image/png' })));
    return { foto, grafik };
  });
  const kp = await t.newPage();
  const satir = (k, ad, fiyat) => `<tr><td>${k}</td><td>${ad}</td><td class="r">${fiyat}</td></tr>`;
  await kp.setContent(`<!doctype html><meta charset="utf-8"><style>
    body{font:12px/1.5 Arial,sans-serif;color:#1e293b;margin:0} .s{page-break-after:always;padding:36px 44px} h1{font-size:26px;margin:0 0 4px;color:#0f766e} h2{font-size:17px;color:#0f766e}
    img{width:100%;display:block;border-radius:6px} table{width:100%;border-collapse:collapse} td,th{border-bottom:1px solid #cbd5e1;padding:5px 6px;text-align:left} .r{text-align:right}
    .k{font-size:10px;color:#64748b;margin-top:24px}</style>
    <div class="s"><h1>Örnek Tekstil · Ürün Kataloğu 2027</h1><p>Örnek Tekstil San. ve Tic. Ltd. Şti. · Bursa · VKN 4820193576</p>
      <img src="data:image/jpeg;base64,${res.foto}"><p>Pamuklu ve penye kumaşlarımız Bursa'daki tesisimizde dokunur ve boyanır. Bu katalog eğitim amaçlı uydurma bir örnektir.</p>
      <p class="k">Fiyatlar KDV hariçtir. Uydurma veri.</p></div>
    <div class="s"><h2>Fiyat listesi</h2><table><tr><th>Kod</th><th>Ürün</th><th class="r">Fiyat (TL)</th></tr>
      ${satir('PK-100', 'Pamuklu kumaş, top 50 m', '4.250,00')}${satir('PN-301', 'Penye kumaş 30/1, kg', '312,50')}${satir('AS-020', 'Astar kumaş, top 100 m', '3.180,00')}
      ${satir('DI-500', 'Dikiş ipliği, koli 48 adet', '1.040,00')}${satir('FR-020', 'Fermuar 20 cm, 100 adet', '275,00')}${satir('ET-001', 'Dokuma etiket, 1000 adet', '890,00')}</table>
      <h2>Satış grafiği</h2><img src="data:image/png;base64,${res.grafik}"></div>
    <div class="s"><h2>Sipariş koşulları</h2><p>Siparişler yazılı olarak alınır. Ödeme 30 gün vadelidir. Teslim Bursa depo çıkışlıdır.</p>
      <p>İade süresi 14 gündür. Kumaş renklerinde ±%3 ton farkı olabilir.</p><p class="k">Bu sayfa eğitim amaçlı uydurma bir örnektir.</p></div>`);
  const kpdf = await kp.pdf({ format: 'A4', printBackground: true });
  await kp.close();
  yaz('Katalog_2027.pdf', await p.evaluate(async (k) => {
    const { PDFDocument, PDFName, PDFHexString, PDFNumber } = PDFLib;
    const doc = await PDFDocument.load(ub64(k)), ctx = doc.context, pg = doc.getPage(0);
    const ann = ctx.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [40, 760, 330, 790], QuadPoints: [40, 790, 330, 790, 40, 760, 330, 760], C: [1, 0.8, 0], Contents: PDFHexString.fromText('Kontrol edildi'), F: 4 });
    pg.node.set(PDFName.of('Annots'), ctx.obj([ctx.register(ann)]));
    const ol = ctx.obj({ Type: 'Outlines' }), olRef = ctx.register(ol), ogeler = [];
    [['Kapak', 0], ['Fiyat listesi', 1], ['Sipariş koşulları', 2]].forEach(([ad, s]) => ogeler.push(ctx.register(ctx.obj({ Title: PDFHexString.fromText(ad), Parent: olRef, Dest: [doc.getPage(s).ref, PDFName.of('Fit')] }))));
    ogeler.forEach((r, i) => { const o = ctx.lookup(r); if (i) o.set(PDFName.of('Prev'), ogeler[i - 1]); if (i < ogeler.length - 1) o.set(PDFName.of('Next'), ogeler[i + 1]); });
    ol.set(PDFName.of('First'), ogeler[0]); ol.set(PDFName.of('Last'), ogeler.at(-1)); ol.set(PDFName.of('Count'), PDFNumber.of(ogeler.length));
    doc.catalog.set(PDFName.of('Outlines'), olRef);
    doc.setTitle('Örnek Tekstil Ürün Kataloğu 2027 (uydurma)');
    return b64(await doc.save());
  }, kpdf.toString('base64')));

  // 4) Kayıpsız tarama: Flate ile sıkıştırılmış ham resimler (öngörücüsüz, PNG "Up" öngörücülü, gri)
  yaz('Kayipsiz_Tarama.pdf', await p.evaluate(async () => {
    const { PDFDocument, PDFName, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = PDFLib;
    const deflate = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const doc = await PDFDocument.create(), ctx = doc.context, W = 1654, H = 2339; // A4, 200 dpi
    for (const [tur, ad] of [['rgb', 'Kayıpsız tarama · öngörücüsüz'], ['rgbp', 'Kayıpsız tarama · PNG öngörücülü'], ['gri', 'Kayıpsız tarama · gri, öngörücülü']]) {
      const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d');
      g.fillStyle = '#f5f3ee'; g.fillRect(0, 0, W, H); g.fillStyle = '#1e1e28';
      g.font = 'bold 64px Arial'; g.fillText('Örnek Tekstil · ' + ad, 120, 200);
      g.font = '34px Arial';
      for (let i = 0; i < 40; i++) g.fillText(`Satır ${i + 1}: Pamuklu kumaş sevkiyatı · irsaliye ORN-${4000 + i} · ${para(1000 + i * 137.5)} TL`, 120, 330 + i * 46);
      g.fillStyle = 'rgba(40,70,170,.8)'; g.beginPath(); g.arc(1300, 2150, 140, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#5a5a64'; g.font = '24px Arial'; g.fillText('Bu belge eğitim amaçlı uydurma bir örnektir.', 120, 2280);
      gurultu(g, W, H, 2.2);
      const rgba = g.getImageData(0, 0, W, H).data, n = tur === 'gri' ? 1 : 3, satirB = W * n;
      const ham = new Uint8Array(W * H * n);
      for (let i = 0, j = 0; i < rgba.length; i += 4) { if (n === 1) ham[j++] = (rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) | 0; else { ham[j++] = rgba[i]; ham[j++] = rgba[i + 1]; ham[j++] = rgba[i + 2]; } }
      let veri = ham;
      const dict = { Type: 'XObject', Subtype: 'Image', Width: W, Height: H, ColorSpace: n === 1 ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode' };
      if (tur !== 'rgb') {
        veri = new Uint8Array((satirB + 1) * H);
        for (let y = 0; y < H; y++) {
          veri[y * (satirB + 1)] = 2; // Up
          for (let x = 0; x < satirB; x++) veri[y * (satirB + 1) + 1 + x] = (ham[y * satirB + x] - (y ? ham[(y - 1) * satirB + x] : 0)) & 255;
        }
        dict.DecodeParms = { Predictor: 15, Colors: n, BitsPerComponent: 8, Columns: W };
      }
      const z = await deflate(veri);
      dict.Length = z.length;
      const ref = ctx.register(ctx.stream(z, dict));
      const pg = doc.addPage([595.28, 841.89]);
      const ad2 = pg.node.newXObject('Tarama', ref);
      pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(595.28, 0, 0, 841.89, 0, 0), drawObject(ad2), popGraphicsState());
    }
    return b64(await doc.save());
  }));

  // 5) Dokunulmaz resimler: hepsi atlanmalı ya da asıl hâliyle kalmalı
  yaz('Karma_Dokunulmaz.pdf', await p.evaluate(async () => {
    const { PDFDocument, PDFName, StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = PDFLib;
    const deflate = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const doc = await PDFDocument.create(), ctx = doc.context, pg = doc.addPage([595.28, 841.89]);
    const f = await doc.embedFont(StandardFonts.Helvetica);
    pg.drawText('Karma belge: kucultulmeyecek resimler (uydurma ornek)', { x: 40, y: 800, size: 13, font: f });
    const koy = async (adi, ham, dict, x, y, w, h) => {
      const z = dict.Filter === 'FlateDecode' ? await deflate(ham) : ham;
      const ref = ctx.register(ctx.stream(z, { Type: 'XObject', Subtype: 'Image', ...dict, Length: z.length }));
      const k = pg.node.newXObject(adi, ref);
      pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(w, 0, 0, h, x, y), drawObject(k), popGraphicsState());
      pg.drawText(adi, { x, y: y - 14, size: 9, font: f });
    };
    // CMYK, 1200×900, gürültülü (büyük)
    { const w = 1200, h = 900, a = new Uint8Array(w * h * 4); for (let i = 0; i < a.length; i++) a[i] = ((i % 4) * 40 + (i / (w * 4) | 0) / 4 + rnd() * 60) & 255;
      await koy('CMYK', a, { Width: w, Height: h, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'FlateDecode' }, 40, 560, 250, 188); }
    // 1 bit siyah-beyaz, 2000×2000
    { const w = 2000, h = 2000, a = new Uint8Array((w / 8) * h); for (let i = 0; i < a.length; i++) a[i] = rnd() < 0.5 ? 0xff : (rnd() * 256) | 0;
      await koy('BirBit', a, { Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode' }, 310, 560, 188, 188); }
    // ImageMask (şablon), 800×800
    { const w = 800, h = 800, a = new Uint8Array((w / 8) * h); for (let i = 0; i < a.length; i++) a[i] = (i % 7) ? 0xaa : 0x55;
      await koy('Maske', a, { Width: w, Height: h, ImageMask: true, BitsPerComponent: 1, Filter: 'FlateDecode' }, 40, 330, 150, 150); }
    // 16 bit RGB, 300×300
    { const w = 300, h = 300, a = new Uint8Array(w * h * 6); for (let i = 0; i < a.length; i++) a[i] = (rnd() * 256) | 0;
      await koy('OnAltiBit', a, { Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 16, Filter: 'FlateDecode' }, 220, 330, 150, 150); }
    // Küçük Indexed (4 renk paleti), 64×64 — çözülür ama JPEG'i küçük çıkmaz → asıl hâliyle
    { const w = 64, h = 64, a = new Uint8Array(w * h); for (let i = 0; i < a.length; i++) a[i] = ((i % w) >> 4) & 3;
      const pal = PDFLib.PDFHexString.of('0f766ef59e0b1e293bf1f5f9');
      await koy('Indexed', a, { Width: w, Height: h, ColorSpace: ['Indexed', 'DeviceRGB', 3, pal], BitsPerComponent: 8, Filter: 'FlateDecode' }, 400, 330, 120, 120); }
    // Satır içi resim (BI … ID … EI): XObject değildir, dokunulmaz
    const hex = Array.from({ length: 16 }, (_, i) => (i * 16).toString(16).padStart(2, '0')).join('');
    const icerik = new TextEncoder().encode(`q 120 0 0 120 40 150 cm BI /W 4 /H 4 /CS /G /BPC 8 /F /AHx ID ${hex}> EI Q`);
    pg.node.addContentStream(ctx.register(ctx.stream(icerik)));
    pg.drawText('Satir ici resim (BI/ID/EI)', { x: 40, y: 136, size: 9, font: f });
    return b64(await doc.save());
  }));

  // 6) Uzun tebliğ: PDF 1.5 nesne akışlı (binlerce küçük nesne sıkıştırılmış akışlarda), çok sayfa yazı + küçük bir logo.
  //    Nesne akışları açılırsa dosya büyür; Küçült bunu yapmamalı (kullanıcı denemesinde 397 sayfalık mevzuat dosyası büyümüştü).
  yaz('Uzun_Teblig_Nesne_Akisli.pdf', await p.evaluate(async () => {
    const { PDFDocument, StandardFonts, PDFName, PDFString } = PDFLib;
    const doc = await PDFDocument.create(), ctx = doc.context;
    const f = await doc.embedFont(StandardFonts.TimesRoman), fb = await doc.embedFont(StandardFonts.TimesRomanBold);
    const cv = new OffscreenCanvas(1200, 900), g = cv.getContext('2d');
    g.fillStyle = '#0f766e'; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#fff'; g.font = 'bold 300px Arial'; g.fillText('ÖT', 250, 580);
    gurultu(g, 1200, 900, 5);
    const logo = await doc.embedJpg(await blobU8(await cv.convertToBlob({ type: 'image/jpeg', quality: 0.92 })));
    const SOZ = ['vergi', 'matrah', 'teslim', 'hizmet', 'istisna', 'indirim', 'iade', 'beyan', 'mukellef', 'fatura', 'tutar', 'oran', 'donem', 'belge', 'kapsam'];
    for (let s = 1; s <= 240; s++) {
      const pg = doc.addPage([595.28, 841.89]);
      if (s === 1) pg.drawImage(logo, { x: 40, y: 760, width: 64, height: 48 });
      pg.drawText(`ORNEK GENEL UYGULAMA TEBLIGI (uydurma) - Bolum ${Math.ceil(s / 12)}.${s}`, { x: 120, y: 790, size: 11, font: fb });
      for (let i = 0; i < 52; i++) {
        const satir = Array.from({ length: 12 }, () => SOZ[Math.floor(rnd() * SOZ.length)]).join(' ');
        pg.drawText(`${s}.${i + 1}. ${satir}.`, { x: 40, y: 740 - i * 13.4, size: 9.5, font: f });
      }
      // Her sayfada madde başlarına iç bağlantılar: binlerce küçük sözlük (nesne akışlarına girer)
      const ann = [];
      for (let k = 0; k < 18; k++) ann.push(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 735 - k * 40, 300, 745 - k * 40], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of(`#madde-${s}-${k}`) } })));
      pg.node.set(PDFName.of('Annots'), ctx.obj(ann));
    }
    doc.setTitle('Ornek Genel Uygulama Tebligi (uydurma)');
    return b64(await doc.save({ useObjectStreams: true }));
  }));

  // 7) Antetli yazı: resim yok; boyutun çoğu 5 sayfanın ortak kullandığı tek bir kaynak (yoğun vektör güvenlik deseni).
  //    Gömülü yazı tipleri gibi: bölünce her parça onu ayrı taşır. 0,2 MB hedefe ne Küçült ne Böl indirebilir
  //    (kullanıcı denemesinde 420 KB'lık bir yazı Böl'de 5 parça, 1,4 MB önerilmişti).
  yaz('Antetli_Yazi_Ortak_Kaynak.pdf', await p.evaluate(async () => {
    const { PDFDocument, StandardFonts, PDFName } = PDFLib;
    const doc = await PDFDocument.create(), ctx = doc.context;
    const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
    const ops = ['q 0.05 w 0.06 0.46 0.43 RG'];
    for (let c = 0; c < 1900; c++) { // gilyoş: iç içe eğriler, rastgele kaymalı (iyi sıkışmaz)
      const r0 = 20 + c * 0.03, a0 = rnd() * 6.283;
      ops.push(`${(297.6 + r0 * Math.cos(a0)).toFixed(3)} ${(780 + r0 * 0.25 * Math.sin(a0)).toFixed(3)} m`);
      for (let k = 1; k <= 20; k++) { const a = a0 + k * 0.33, r = r0 + 8 * Math.sin(7 * a + c) + rnd() * 3; ops.push(`${(297.6 + r * 6 * Math.cos(a)).toFixed(3)} ${(780 + r * 0.9 * Math.sin(a)).toFixed(3)} l`); }
      ops.push('S');
    }
    ops.push('Q');
    const antet = ctx.register(ctx.flateStream(ops.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 700, 595.28, 841.89] }));
    const KONU = ['Mukellefiyet kaydi', 'Adres degisikligi', 'Faaliyet kodu', 'Sube acilisi', 'Terk bildirimi'];
    for (let s = 0; s < 5; s++) {
      const pg = doc.addPage([595.28, 841.89]);
      const ad = pg.node.newXObject('Antet', antet);
      pg.pushOperators(PDFLib.pushGraphicsState(), PDFLib.drawObject(ad), PDFLib.popGraphicsState());
      pg.drawText(`ORNEK TEKSTIL A.S. - ${KONU[s]} (uydurma)`, { x: 50, y: 680, size: 13, font: fb });
      for (let i = 0; i < 40; i++) pg.drawText(`${i + 1}. Bu metin uydurmadir; VKN 4820193576, donem 2026/${(s % 12) + 1}, sira ${i + 1}.`, { x: 50, y: 650 - i * 14, size: 10, font: f });
    }
    doc.setTitle('Antetli yazi (uydurma)');
    return b64(await doc.save());
  }));

  fs.writeFileSync(path.join(CIKTI, 'okubeni.txt'), 'Bu klasördeki PDF dosyaları test/kucultfikstur.js ile üretilen UYDURMA örneklerdir. Gerçek belge değildir. Büyük oldukları için depoya girmez (.gitignore).\n');
  await t.close();
})();
