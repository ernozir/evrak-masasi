// Ofis Dokunuşları (v0.6) için UYDURMA belgeler üretir: test/ornek-dokunus/  (.gitignore'da, depoya girmez; test/dokunus.js eksikse çalıştırır)
//  - Karisik_Sayfalar.pdf : 8 sayfa: A4 dik, A4 yan, A5, Letter, A4 /Rotate 90, 180, 270 ve CropBox'ı kaydırılmış A4
//                           (her sayfanın içeriği kendi düzleminde "Sayfa k" yazar; içerik CTM'yi kapatmadan bırakır: kaşeye bulaşmamalı)
//  - imza_foto.jpg        : beyaz kâğıda atılmış uydurma imzanın "telefon fotoğrafı" (tohumlu eğriler, kâğıt gölgesi ve gürültü)
// Gerçek kişi, kaşe ya da imza kullanılmaz. Python gerekmez: resim Chrome'da canvas ile çizilir.
// Kullanım: node derle.js && CHR=<Chrome for Testing> PW=<playwright-core> node test/dokunusfikstur.js
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const CIKTI = path.join(__dirname, 'ornek-dokunus');

(async () => {
  fs.rmSync(CIKTI, { recursive: true, force: true });
  fs.mkdirSync(CIKTI, { recursive: true });
  const t = await chromium.launch({ executablePath: process.env.CHR });
  const p = await t.newPage();
  p.on('pageerror', (e) => console.log('  [HATA]', e.message));
  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.waitForFunction(() => window.PDFLib);
  const yaz = (ad, b64) => { const f = path.join(CIKTI, ad); fs.writeFileSync(f, Buffer.from(b64, 'base64')); console.log(`  ${ad.padEnd(24)} ${Math.round(fs.statSync(f).size / 1024)} KB`); };

  yaz('Karisik_Sayfalar.pdf', await p.evaluate(async () => {
    const { PDFDocument, StandardFonts, rgb, degrees, pushGraphicsState, concatTransformationMatrix } = PDFLib;
    const doc = await PDFDocument.create(), f = await doc.embedFont(StandardFonts.Helvetica);
    doc.setTitle('Karışık sayfalar (uydurma)'); doc.setProducer('Evrak Masası test');
    const A4 = [595.28, 841.89], A5 = [419.53, 595.28], LT = [612, 792];
    const SAYFALAR = [['A4 dik', A4, 0], ['A4 yan', [A4[1], A4[0]], 0], ['A5', A5, 0], ['Letter', LT, 0], ['A4 Rotate 90', A4, 90], ['A4 Rotate 180', A4, 180], ['A4 Rotate 270', A4, 270], ['A4 CropBox', A4, 0, [36, 48, 520, 760]]];
    SAYFALAR.forEach(([ad, [w, h], r, kirp], k) => {
      const s = doc.addPage([w, h]);
      if (r) s.setRotation(degrees(r));
      if (kirp) s.setCropBox(...kirp);
      s.drawRectangle({ x: 20, y: 20, width: w - 40, height: h - 40, borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 1 });
      s.drawText(`Sayfa ${k + 1} · ${ad}`, { x: 60, y: h - 90, size: 20, font: f, color: rgb(0.1, 0.1, 0.1) });
      for (let i = 0; i < 12; i++) s.drawText('Ornek satir ' + (i + 1) + ' - uydurma icerik, gercek belge degildir.', { x: 60, y: h - 140 - i * 22, size: 11, font: f, color: rgb(0.35, 0.35, 0.35) });
      // Kapatılmamış dönüşüm: sayfanın içeriği q açmadan ölçek bırakır (bazı üreticilerin dosyalarındaki gibi)
      s.pushOperators(concatTransformationMatrix(0.5, 0, 0, 0.5, 0, 0));
    });
    const u8 = await doc.save();
    let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }));

  yaz('imza_foto.jpg', await p.evaluate(async () => {
    let tohum = 61;
    const rnd = () => { tohum |= 0; tohum = (tohum + 0x6d2b79f5) | 0; let x = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const W = 1600, H = 1000, c = new OffscreenCanvas(W, H), g = c.getContext('2d');
    // Kâğıt: hafif sarımsı, sol üstten gölge
    const z = g.createLinearGradient(0, 0, W, H); z.addColorStop(0, '#cfcac0'); z.addColorStop(0.45, '#f3f0e9'); z.addColorStop(1, '#ebe7de');
    g.fillStyle = z; g.fillRect(0, 0, W, H);
    // İmza: tohumlu eğriler (el yazısı benzeri halkalar + alt çizgi), lacivert tükenmez
    g.strokeStyle = 'rgb(28,40,98)'; g.lineCap = 'round'; g.lineJoin = 'round';
    let x = 380, y = 560;
    g.lineWidth = 7; g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 9; i++) {
      const dx = 70 + rnd() * 50, yuk = 120 + rnd() * 140;
      g.bezierCurveTo(x + dx * 0.2, y - yuk, x + dx * 0.9, y - yuk * 0.9, x + dx * 0.6, y + 10);
      g.bezierCurveTo(x + dx * 0.4, y + 60 * rnd(), x + dx * 0.8, y + 40, x + dx, y - 5 + rnd() * 20);
      x += dx; y += (rnd() - 0.5) * 30;
    }
    g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(330, 660); g.bezierCurveTo(700, 610, 1000, 700, 1290, 600); g.stroke();
    // Gürültü
    const d = g.getImageData(0, 0, W, H), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const n = (rnd() + rnd() - 1) * 14; a[i] += n; a[i + 1] += n; a[i + 2] += n; }
    g.putImageData(d, 0, 0);
    const u8 = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer());
    let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }));
  await t.close();
})();
