// Böl aracı için UYDURMA belgeler üretir: test/ornek-bol/
//  - Kasim_2026_Dosya.pdf (40 sayfa, yer imli): 1–2 KDV beyannamesi · 3 tahakkuk · 4 açıklama notu (iç) · 5 ödeme dekontu
//    · 6 geçici mizan (iç) · 7 kapanış kontrol listesi (iç) · 8–40 otuz üç satış faturası (ORN2026000201–233, beş uydurma alıcı)
//  - Kasim_2026_Dosya_yerimsiz.pdf: aynı dosya, yer imi yok (belge başlarını yazıdan bulma testi)
//  - Tarama_Ayracli.pdf: taranmış gibi 6 sayfa, belgeler arasında boş ayraç sayfası (toz, gölge, arkadan geçen yazı)
// Gerçek mükellef belgesi kullanılmaz. Faturalar tasarım maketindeki şablondan, alıcı adı değiştirilerek basılır.
// Kullanım: node derle.js && MAKET=<maket.html> CHR=<Chrome for Testing> PW=<playwright-core> node test/bolfikstur.js
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const MAKET = process.env.MAKET;
if (!MAKET) { console.error('MAKET ortam değişkenine maket.html yolunu verin.'); process.exit(1); }
const KOK = path.join(__dirname, '..');
const ORN = path.join(__dirname, 'ornek', 'Ornek_Tekstil_2026-10');
const CIKTI = path.join(__dirname, 'ornek-bol');
const TEMEL = '.doc{position:relative;width:595px;height:842px;box-sizing:border-box;overflow:hidden;color:#1e293b;font:9.5px/1.45 "Helvetica Neue",Arial,sans-serif;padding:42px 44px}';
const ALICILAR = [
  ['DENEME GIDA LTD. ŞTİ.', 'Osmangazi / BURSA · VKN 1234500987'],
  ['ÖRNEK MOBİLYA A.Ş.', 'İnegöl / BURSA · VKN 1234500995'],
  ['TASLAK OTOMOTİV LTD. ŞTİ.', 'Nilüfer / BURSA · VKN 1234501002'],
  ['NUMUNE TEKSTİL TİC. LTD. ŞTİ.', 'Merkezefendi / DENİZLİ · VKN 1234501010'],
  ['PROVA ELEKTRİK SAN. A.Ş.', 'Kartal / İSTANBUL · VKN 1234501028'],
];
const b64 = (f) => fs.readFileSync(f).toString('base64');

(async () => {
  fs.rmSync(CIKTI, { recursive: true, force: true });
  fs.mkdirSync(CIKTI, { recursive: true });
  const t = await chromium.launch({ executablePath: process.env.CHR });
  const m = await t.newPage();
  await m.goto('file://' + MAKET);
  const css = await m.evaluate(() => [...document.styleSheets[0].cssRules].map((r) => r.cssText).filter((x) => x.startsWith('.doc')).join('\n'));
  const p = await t.newPage();
  // 33 fatura (her biri bir sayfa)
  const govde = [];
  for (let n = 201; n <= 233; n++) {
    const [ad, adres] = ALICILAR[(n - 201) % ALICILAR.length];
    let h = await m.evaluate((n) => DOCS.fatura(n), n);
    h = h.replace('DENEME GIDA LTD. ŞTİ.', ad).replace('Osmangazi / BURSA · VKN 1234500987', adres);
    govde.push(`<div class="doc d-fatura">${h}</div>`);
  }
  await p.setContent(`<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:0}body{margin:0}${TEMEL}.doc{zoom:1.3333;page-break-after:always}${css}</style>${govde.join('')}`);
  const faturalar = await p.pdf({ format: 'A4', printBackground: true });
  // İç kullanım: kapanış kontrol listesi
  await p.setContent(`<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:0}body{margin:0;font:14px/1.7 Arial,sans-serif;color:#1e293b}section{padding:26mm 24mm}h1{font-size:22px;color:#0b1f36;margin:0 0 4px}.m{color:#64748b;margin:0 0 18px}li{margin:6px 0}</style>
    <section><h1>KAPANIŞ KONTROL LİSTESİ</h1><p class="m">Ekim 2026 dönemi · Örnek Tekstil San. ve Tic. A.Ş. · İç kullanım, müşteriye gönderilmez</p><ol>
    <li>KDV beyannamesi verildi, tahakkuk fişi alındı.</li><li>Ödeme dekontu dosyaya eklendi (25.11.2026).</li><li>Satış faturaları listesi beyannameyle karşılaştırıldı.</li>
    <li>Geçici mizan kontrol edildi; 191 ve 391 hesapları kapatıldı.</li><li>Faturalar müşterilere ayrı ayrı gönderilecek.</li></ol><p class="m">Bu belge test için uydurulmuştur.</p></section>`);
  const kontrol = await p.pdf({ format: 'A4', printBackground: true });

  // Birleştirme, yer imleri ve tarama: programın kendi pdf-lib ve pdf.js'iyle
  const d = await t.newPage();
  await d.goto('file://' + path.join(KOK, 'dist', 'Evrak-Masasi.html'));
  await d.evaluate(() => Motor.hazir);
  const kaynak = { beyan: b64(path.join(ORN, 'KDV_Beyannamesi_Ekim2026.pdf')), tah: b64(path.join(ORN, 'Tahakkuk_Fisi_10-2026.pdf')), acik: b64(path.join(ORN, 'Aciklama_Notu_KDV.pdf')),
    dek: b64(path.join(ORN, 'Odeme_Dekontu_25112026.pdf')), miz: b64(path.join(ORN, 'Gecici_Mizan_Ekim2026.pdf')), kon: kontrol.toString('base64'), fat: faturalar.toString('base64'),
    f191: b64(path.join(ORN, 'Fatura_ORN2026000191.pdf')) };
  const sonuc = await d.evaluate(async ({ k, alicilar }) => {
    const { PDFDocument, PDFName, PDFHexString, PDFNumber } = PDFLib;
    const bayt = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    const tarih = new Date('2026-11-26T10:00:00Z');
    // --- Kasım dosyası ---
    async function kur(yerImi) {
      const doc = await PDFDocument.create();
      doc.setTitle('Kasım 2026 dosyası'); doc.setProducer('Örnek muhasebe programı (uydurma test belgesi)'); doc.setCreator('Evrak Masası test/bolfikstur.js');
      doc.setCreationDate(tarih); doc.setModificationDate(tarih);
      const ekle = async (s) => { const src = await PDFDocument.load(bayt(s)); const ps = await doc.copyPages(src, src.getPageIndices()); ps.forEach((x) => doc.addPage(x)); return ps; };
      const beyan = await ekle(k.beyan), tah = await ekle(k.tah), acik = await ekle(k.acik), dek = await ekle(k.dek), miz = await ekle(k.miz), kon = await ekle(k.kon), fat = await ekle(k.fat);
      if (!yerImi) return doc.save();
      const agac = [['KDV beyannamesi · Ekim 2026', beyan[0]], ['Tahakkuk fişi', tah[0]], ['Açıklama notu (iç)', acik[0]], ['Ödeme dekontu', dek[0]], ['Geçici mizan (iç)', miz[0]],
        ['Kapanış kontrol listesi (iç)', kon[0]], ['Satış faturaları', fat[0], fat.map((s, i) => [`ORN2026000${201 + i} · ${alicilar[i % alicilar.length]}`, s])]];
      const ctx = doc.context, kok = ctx.nextRef();
      const yaz = (liste, ebeveyn) => {
        const refs = liste.map(() => ctx.nextRef()); let toplam = 0;
        liste.forEach(([ad, sayfa, cocuk], i) => {
          const o = ctx.obj({ Title: PDFHexString.fromText(ad), Parent: ebeveyn, Dest: [sayfa.ref, PDFName.of('Fit')] });
          if (i > 0) o.set(PDFName.of('Prev'), refs[i - 1]);
          if (i < refs.length - 1) o.set(PDFName.of('Next'), refs[i + 1]);
          if (cocuk) { const c = yaz(cocuk, refs[i]); o.set(PDFName.of('First'), c.refs[0]); o.set(PDFName.of('Last'), c.refs[c.refs.length - 1]); o.set(PDFName.of('Count'), PDFNumber.of(-c.toplam)); }
          ctx.assign(refs[i], o); toplam++;
        });
        return { refs, toplam };
      };
      const r = yaz(agac, kok);
      ctx.assign(kok, ctx.obj({ Type: 'Outlines', First: r.refs[0], Last: r.refs[r.refs.length - 1], Count: PDFNumber.of(r.toplam) }));
      doc.catalog.set(PDFName.of('Outlines'), kok);
      return doc.save();
    }
    const kasim = await kur(true), yerimsiz = await kur(false);

    // --- Boş sayfa ayraçlı tarama (tarama.js'teki yöntem) ---
    let tohum = 20261204;
    const rnd = () => { tohum |= 0; tohum = (tohum + 0x6d2b79f5) | 0; let x = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const W = 1240, H = 1754;
    async function ciz(s) {
      const pdf = await Motor.ac(bayt(s), () => null), sayfa = await pdf.getPage(1);
      const vp = sayfa.getViewport({ scale: W / sayfa.getViewport({ scale: 1 }).width });
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      await sayfa.render({ canvasContext: x, viewport: vp }).promise;
      return c;
    }
    const kagit = (ton = [247, 245, 239]) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = `rgb(${ton})`; x.fillRect(0, 0, W, H); return { c, x }; };
    function bitir({ c, x }, { toz = 40, golge = false } = {}) {
      const g = x.getImageData(0, 0, c.width, c.height), dd = g.data;
      for (let i = 0; i < dd.length; i += 4) { const n = (rnd() - 0.5) * 10; dd[i] += n; dd[i + 1] += n; dd[i + 2] += n; }
      x.putImageData(g, 0, 0);
      x.fillStyle = 'rgb(70,70,70)';
      for (let i = 0; i < toz; i++) x.fillRect(Math.floor(rnd() * c.width), Math.floor(rnd() * c.height), 1, 1);
      if (golge) { const gr = x.createLinearGradient(0, 0, c.width * 0.03, 0); gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, c.width * 0.03, c.height); }
      return c;
    }
    function icerik({ x, c }, kc, { egim = 0.3, saydam = 1, ayna = false } = {}) {
      x.save(); x.globalCompositeOperation = 'multiply'; x.globalAlpha = saydam;
      x.translate(c.width / 2, c.height / 2); x.rotate((egim * Math.PI) / 180); if (ayna) x.scale(-1, 1);
      x.drawImage(kc, -W / 2, -H / 2); x.restore();
    }
    const f191 = await ciz(k.f191), th = await ciz(k.tah), dk = await ciz(k.dek), mz = await ciz(k.miz);
    const sayfalar = [];
    let s = kagit(); icerik(s, f191); sayfalar.push(bitir(s));
    s = kagit(); icerik(s, f191, { saydam: 0.08, ayna: true, egim: -0.3 }); sayfalar.push(bitir(s, { toz: 70 })); // ayraç: arkadan geçen yazı + toz
    s = kagit(); icerik(s, th, { egim: -0.4 }); sayfalar.push(bitir(s));
    s = kagit(); icerik(s, dk, { egim: 0.5 }); sayfalar.push(bitir(s));
    s = kagit([236, 235, 230]); sayfalar.push(bitir(s, { toz: 50, golge: true })); // ayraç: gri kâğıt, tarayıcı gölgesi
    s = kagit(); icerik(s, mz); sayfalar.push(bitir(s));
    const doc = await PDFDocument.create();
    doc.setTitle('Tarama'); doc.setProducer('Örnek tarayıcı (uydurma test belgesi)'); doc.setCreator('Evrak Masası test/bolfikstur.js');
    doc.setCreationDate(tarih); doc.setModificationDate(tarih);
    for (const c of sayfalar) {
      const jpg = await doc.embedJpg(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.72))).arrayBuffer());
      doc.addPage([595.28, 841.89]).drawImage(jpg, { x: 0, y: 0, width: 595.28, height: 841.89 });
    }
    return { kasim: b64(kasim), yerimsiz: b64(yerimsiz), tarama: b64(await doc.save()) };
  }, { k: kaynak, alicilar: ALICILAR.map((a) => a[0].replace(/ (LTD\. ŞTİ\.|A\.Ş\.|TİC\.|SAN\.).*$/, '').split(' ').map((w) => w[0] + w.slice(1).toLocaleLowerCase('tr-TR')).join(' ')) });
  fs.writeFileSync(path.join(CIKTI, 'Kasim_2026_Dosya.pdf'), Buffer.from(sonuc.kasim, 'base64'));
  fs.writeFileSync(path.join(CIKTI, 'Kasim_2026_Dosya_yerimsiz.pdf'), Buffer.from(sonuc.yerimsiz, 'base64'));
  fs.writeFileSync(path.join(CIKTI, 'Tarama_Ayracli.pdf'), Buffer.from(sonuc.tarama, 'base64'));
  fs.writeFileSync(path.join(CIKTI, 'okubeni.txt'), 'Bu klasördeki belgeler test için uydurulmuştur (Örnek Tekstil, VKN 4820193576; alıcılar da uydurmadır).\n');
  await t.close();
  for (const f of fs.readdirSync(CIKTI)) console.log(f, (fs.statSync(path.join(CIKTI, f)).size / 1024).toFixed(0) + ' KB');
})();
