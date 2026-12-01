// UYDURMA çift taraflı tarama belgesi üretir: test/ornek/Ornek_Tekstil_2026-10/Tarama_Cift_Tarafli.pdf
// Sayfalar yalnızca resimden oluşur (taranmış gibi): 1 fatura · 2 boş arka yüz (toz, arkadan geçen yazı)
// · 3 ters fatura · 4 boş arka yüz (gri, kenar gölgesi) · 5 yan dekont · 6 tek satırlık "Ek" sayfası.
// Kaynak resimler klasördeki uydurma PDF'lerden Evrak Masası'nın kendi pdf.js'iyle çizilir; maket gerekmez.
// Rastgelelik sabit tohumla: her çalıştırmada aynı dosya çıkar.
// Kullanım: node derle.js && CHR=<Chrome for Testing> PW=<playwright-core> node test/tarama.js
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const KOK = path.join(__dirname, '..');
const KLASOR = path.join(__dirname, 'ornek', 'Ornek_Tekstil_2026-10');
const b64 = (ad) => fs.readFileSync(path.join(KLASOR, ad)).toString('base64');

(async () => {
  const t = await chromium.launch({ executablePath: process.env.CHR });
  const p = await t.newPage();
  await p.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await p.evaluate(() => Motor.hazir);
  const sonuc = await p.evaluate(async (kaynak) => {
    let tohum = 20261201;
    const rnd = () => { tohum |= 0; tohum = (tohum + 0x6d2b79f5) | 0; let x = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const W = 1240, H = 1754; // A4, 150 dpi
    const bayt = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    async function ciz(s) {
      const pdf = await Motor.ac(bayt(s), () => null), sayfa = await pdf.getPage(1);
      const vp = sayfa.getViewport({ scale: W / sayfa.getViewport({ scale: 1 }).width });
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      await sayfa.render({ canvasContext: x, viewport: vp }).promise;
      return c;
    }
    function kagit({ ton = [247, 245, 239], yatay = false } = {}) {
      const c = document.createElement('canvas'); c.width = yatay ? H : W; c.height = yatay ? W : H;
      const x = c.getContext('2d'); x.fillStyle = `rgb(${ton})`; x.fillRect(0, 0, c.width, c.height);
      return { c, x };
    }
    function bitir({ c, x }, { toz = 40, golge = false } = {}) {
      const g = x.getImageData(0, 0, c.width, c.height), d = g.data;
      for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 10; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
      x.putImageData(g, 0, 0);
      x.fillStyle = 'rgb(70,70,70)';
      for (let i = 0; i < toz; i++) x.fillRect(Math.floor(rnd() * c.width), Math.floor(rnd() * c.height), 1, 1); // tek noktalık tarama tozu
      if (golge) { const gr = x.createLinearGradient(0, 0, c.width * 0.03, 0); gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, c.width * 0.03, c.height); }
      return c;
    }
    function icerik({ x, c }, kaynakC, { aci = 0, egim = 0.3, saydam = 1, ayna = false } = {}) {
      x.save();
      x.globalCompositeOperation = 'multiply'; x.globalAlpha = saydam;
      x.translate(c.width / 2, c.height / 2); x.rotate(((aci + egim) * Math.PI) / 180);
      if (ayna) x.scale(-1, 1);
      x.drawImage(kaynakC, -W / 2, -H / 2);
      x.restore();
    }
    const f1 = await ciz(kaynak.f1), f2 = await ciz(kaynak.f2), dk = await ciz(kaynak.dk);
    const sayfalar = [];
    // 1 fatura (ön yüz)
    let k = kagit(); icerik(k, f1); sayfalar.push(bitir(k));
    // 2 boş arka yüz: arkadan soluk geçen yazı + toz
    k = kagit(); icerik(k, f1, { saydam: 0.08, ayna: true, egim: -0.3 }); sayfalar.push(bitir(k, { toz: 70 }));
    // 3 ters taranmış fatura
    k = kagit(); icerik(k, f2, { aci: 180 }); sayfalar.push(bitir(k));
    // 4 boş arka yüz: daha gri kâğıt, solda tarayıcı gölgesi
    k = kagit({ ton: [236, 235, 230] }); sayfalar.push(bitir(k, { toz: 50, golge: true }));
    // 5 yan taranmış dekont (sağa döndürünce düzelir)
    k = kagit({ yatay: true }); icerik(k, dk, { aci: -90 }); sayfalar.push(bitir(k));
    // 6 az dolu ama boş olmayan sayfa: elle yazılmış tek satır ve paraf
    k = kagit();
    k.x.fillStyle = '#1e3a8a'; k.x.font = 'italic 60px "Snell Roundhand","Brush Script MT",cursive';
    k.x.fillText('Ek: 1 adet fatura sureti', 170, 330);
    k.x.font = 'italic 46px "Snell Roundhand","Brush Script MT",cursive';
    k.x.fillText('Örnek Tekstil — muhasebe', 170, 410);
    k.x.strokeStyle = '#1e3a8a'; k.x.lineWidth = 4; k.x.beginPath(); k.x.moveTo(760, 500);
    for (let i = 0; i < 9; i++) k.x.quadraticCurveTo(780 + i * 26, 450 + (i % 2) * 90, 800 + i * 26, 500);
    k.x.stroke();
    sayfalar.push(bitir(k));

    const { PDFDocument } = PDFLib;
    const doc = await PDFDocument.create();
    doc.setTitle('Tarama'); doc.setProducer('Örnek tarayıcı (uydurma test belgesi)'); doc.setCreator('Evrak Masası test/tarama.js');
    const tarih = new Date('2026-11-25T09:14:00Z'); doc.setCreationDate(tarih); doc.setModificationDate(tarih);
    for (const c of sayfalar) {
      const jpg = await doc.embedJpg(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.72))).arrayBuffer());
      const yatay = c.width > c.height, pw = yatay ? 841.89 : 595.28, ph = yatay ? 595.28 : 841.89;
      doc.addPage([pw, ph]).drawImage(jpg, { x: 0, y: 0, width: pw, height: ph });
    }
    const out = await doc.save();
    let s = ''; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
    return btoa(s);
  }, { f1: b64('Fatura_ORN2026000192.pdf'), f2: b64('Fatura_ORN2026000193.pdf'), dk: b64('Odeme_Dekontu_25112026.pdf') });
  const hedef = path.join(KLASOR, 'Tarama_Cift_Tarafli.pdf');
  fs.writeFileSync(hedef, Buffer.from(sonuc, 'base64'));
  console.log(hedef, (fs.statSync(hedef).size / 1024).toFixed(0) + ' KB');
  await t.close();
})();
