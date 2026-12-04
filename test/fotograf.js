// Uydurma fiş ve dekont fotoğrafları üretir (Fotoğraftan PDF ve Birleştir testleri için).
// Telefonla çekilmiş gibi: eğik, perspektifli, düzensiz ışık ve gürültü; ahşap, açık gri ve koyu zemin.
// Hepsinde "UYDURMA ÖRNEK" yazar. Gerçek kişi, firma ya da belge yoktur.
// Çıktı: test/ornek-foto/ (JPEG'lere EXIF çekim tarihi ve yön eklenir; HEIC macOS'ta sips ile yapılır)
// Kullanım: CHR=<Chrome for Testing> PW=<playwright-core> node test/fotograf.js
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const { chromium } = require(process.env.PW);
const CIKTI = path.join(__dirname, 'ornek-foto');
fs.mkdirSync(CIKTI, { recursive: true });

// Kâğıdın köşeleri gerçek bir telefon kamerasıyla çekilmiş gibi hesaplanır (iğne deliği modeli):
// kâğıt masada durur, kamera biraz eğik ve dönüktür. Böylece fotoğraftaki dörtgen gerçek kâğıt oranını taşır
// ve programın oran kestirimi doğru ölçülebilir. Görünen fotoğraf 1500×1200; odak uzaklığı 1150 px (~26 mm).
const FOTO_W = 1500, FOTO_H = 1200, ODAK = 1150;
const KAGIT = { fis: [400, 860], dekont: [860, 620] };
function kameraKose(belge, { orta, boy, egimX = 0, egimY = 0, don = 0 }) {
  const [w, h] = KAGIT[belge === 'dekont' ? 'dekont' : 'fis'], r = (d) => (d * Math.PI) / 180;
  const [a, b, c] = [r(egimX), r(egimY), r(don)];
  const Rx = [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const Ry = [[Math.cos(b), 0, Math.sin(b)], [0, 1, 0], [-Math.sin(b), 0, Math.cos(b)]];
  const Rz = [[Math.cos(c), -Math.sin(c), 0], [Math.sin(c), Math.cos(c), 0], [0, 0, 1]];
  const carp = (A, B) => A.map((s) => B[0].map((_, j) => s.reduce((t, v, k) => t + v * B[k][j], 0)));
  const R = carp(Rz, carp(Ry, Rx));
  const Z = (ODAK * h) / boy, tx = ((orta[0] - FOTO_W / 2) * Z) / ODAK, ty = ((orta[1] - FOTO_H / 2) * Z) / ODAK;
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([X, Y]) => {
    const p = R.map((s) => s[0] * X + s[1] * Y);
    const x = p[0] + tx, y = p[1] + ty, z = p[2] + Z;
    return [+(FOTO_W / 2 + (ODAK * x) / z).toFixed(1), +(FOTO_H / 2 + (ODAK * y) / z).toFixed(1)];
  });
}
// Asıl köşeler (görünen fotoğrafta): sol üst, sağ üst, sağ alt, sol alt
const FOTOLAR = [
  { ad: 'Fis_Market_08112026.jpg', belge: 'fis', zemin: 'ahsap', kamera: { orta: [740, 640], boy: 900, egimX: 22, egimY: -10, don: 8 }, tarih: '2026:11:08 12:41:07' },
  { ad: 'Fis_Kirtasiye_05112026.jpg', belge: 'fis2', zemin: 'gri', kamera: { orta: [770, 610], boy: 960, egimX: -12, egimY: 6, don: -3 }, tarih: '2026:11:05 09:10:44' },
  { ad: 'Dekont_Banka_25112026.jpg', belge: 'dekont', zemin: 'koyu', kamera: { orta: [730, 600], boy: 720, egimX: 25, egimY: 8, don: 3 }, tarih: '2026:11:25 14:30:12', yon: 6 },
  { ad: 'Fis_Akaryakit.png', belge: 'fis3', zemin: 'ahsap', kamera: { orta: [780, 670], boy: 940, egimX: 15, egimY: -18, don: 5 } },
  // Buruşuk termal fiş, koyu zeminde; sol alt köşeye lamba ışığı vuruyor (zemin orada parlıyor)
  // Dokulu koyu masa; lamba ışığı fişin sol yanında geniş, açık gri bir parlama yapıyor ve fişe değiyor
  { ad: 'Fis_Parlama_26112026.jpg', belge: 'fis2', zemin: 'koyuDoku', parlama: { kose: 3, dx: -150, dy: -60, r: 360, guc: 175 }, kamera: { orta: [800, 600], boy: 900, egimX: 12, egimY: -6, don: 2 }, tarih: '2026:11:26 08:15:00' },
  // Fiş beyaz bir A4 kâğıdın üstünde; A4 kadrajı neredeyse dolduruyor, sağda masa, üstte lamba parlaması
  { ad: 'Fis_A4_Uzerinde_30112026.jpg', belge: 'fis', zemin: 'beyazKagit', parlama: { kose: 0, dx: -120, dy: -60, r: 380, guc: 60 }, kamera: { orta: [700, 640], boy: 700, egimX: 5, egimY: 3, don: 1 }, tarih: '2026:11:30 19:01:00' },
  // Koyu ahşap masa (uzun damarlar), buruşuk fiş; parlama damarları parlatıyor ve fişin sol yanına değiyor.
  // Fişi boydan boya kesen kıvrım hattı var: maske açması fişin üst şeridini koparmamalı.
  { ad: 'Fis_Damar_Parlama_30112026.jpg', tohum: 1914953642, belge: 'fis3', zemin: 'koyuDamar', burusuk: true, parlama: { kose: 3, dx: -60, dy: -230, r: 360, guc: 260, benek: true }, kamera: { orta: [790, 600], boy: 880, egimX: -9, egimY: 7, don: -2 }, tarih: '2026:11:30 13:05:00' },
  // Dokulu koyu masa, buruşuk fiş; lamba fişin sol yanında dolu, parlak bir leke yapıyor ve fişe yapışıyor.
  // Uyum lekeden düşer; daha yüksek eşik ise fişi kıvrımından keser: kesen eşik seçilmemeli.
  { ad: 'Fis_Parlak_Leke_01122026.jpg', belge: 'fis3', zemin: 'koyuDoku', burusuk: true, parlama: { kose: 3, dx: -60, dy: -230, r: 360, guc: 500, benek: true }, kamera: { orta: [790, 600], boy: 880, egimX: -9, egimY: 7, don: -2 }, tarih: '2026:12:01 12:40:00' },
  // Koyu damarlı masa, buruşuk fiş; lamba fişin sol yanında kâğıt kadar parlak bir disk yapıyor ve fişe yapışıyor.
  // Hiçbir eşik ayıramaz; düşük eşikte dörtgen diske uzanır. Kenarları keskin sınırla desteklenen dörtgen seçilmeli.
  { ad: 'Fis_Parlama_Diski_02122026.jpg', tohum: 1336145328, belge: 'fis4', zemin: 'koyuDamar', burusuk: true, parlama: { kose: 3, dx: -60, dy: -200, r: 250, guc: 900, benek: true }, kamera: { orta: [820, 600], boy: 900, egimX: 6, egimY: -5, don: 3 }, tarih: '2026:12:02 12:00:00' },
  { ad: 'Fis_Burusuk_19112026.jpg', belge: 'fis4', zemin: 'koyu', burusuk: true, parlama: { kose: 3, r: 170, guc: 165 }, kamera: { orta: [760, 610], boy: 930, egimX: 14, egimY: 9, don: -4 }, tarih: '2026:11:19 13:27:00' },
].map((F) => ({ ...F, kose: kameraKose(F.belge, F.kamera) }));

// EXIF (APP1): yön + çekim tarihi. Küçük TIFF yapısı elle yazılır.
function exifEkle(jpg, { tarih, yon = 1 }) {
  const t = Buffer.alloc(76);
  t.write('II', 0, 'latin1'); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4);
  t.writeUInt16LE(2, 8); // IFD0: 2 alan
  t.writeUInt16LE(0x0112, 10); t.writeUInt16LE(3, 12); t.writeUInt32LE(1, 14); t.writeUInt16LE(yon, 18);
  t.writeUInt16LE(0x8769, 22); t.writeUInt16LE(4, 24); t.writeUInt32LE(1, 26); t.writeUInt32LE(38, 30);
  t.writeUInt32LE(0, 34);
  t.writeUInt16LE(1, 38); // Exif IFD: 1 alan
  t.writeUInt16LE(0x9003, 40); t.writeUInt16LE(2, 42); t.writeUInt32LE(20, 44); t.writeUInt32LE(56, 48);
  t.writeUInt32LE(0, 52);
  t.write(tarih + '\0', 56, 'latin1');
  const govde = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(govde.length + 2) >> 8, (govde.length + 2) & 255]), govde]);
  return Buffer.concat([jpg.subarray(0, 2), app1, jpg.subarray(2)]);
}

(async () => {
  const tarayici = await chromium.launch({ executablePath: process.env.CHR });
  const p = await tarayici.newPage();
  await p.setContent('<meta charset=utf-8><body></body>');
  const sonuc = await p.evaluate((FOTOLAR) => {
    function homografi(src, dst) {
      const A = [], b = [];
      for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
      for (let c = 0; c < 8; c++) {
        let q = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[q][c])) q = r;
        [A[c], A[q]] = [A[q], A[c]]; [b[c], b[q]] = [b[q], b[c]];
        for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
      }
      const h = b.map((v, i) => v / A[i][i]); return [...h, 1];
    }
    const uygula = (H, x, y) => { const w = H[6] * x + H[7] * y + 1; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
    let tohum = 7; const rnd = () => ((tohum = (tohum * 16807) % 2147483647) / 2147483647); // aynı fotoğraflar her seferinde
    function kagit(tur) {
      const fis = tur !== 'dekont', c = document.createElement('canvas');
      c.width = fis ? 400 : 860; c.height = fis ? 860 : 620;
      const g = c.getContext('2d');
      g.fillStyle = fis ? '#fbfaf4' : '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#222'; g.textBaseline = 'top'; g.strokeStyle = '#444';
      const satir = (t, y, { b = false, s = 17, hiza = 'left', x = 24, f = 'Menlo, monospace' } = {}) => { g.font = `${b ? 'bold ' : ''}${s}px ${f}`; g.textAlign = hiza; g.fillText(t, hiza === 'center' ? c.width / 2 : hiza === 'right' ? c.width - 24 : x, y); };
      const cizgi = (y) => { g.setLineDash([6, 5]); g.beginPath(); g.moveTo(20, y); g.lineTo(c.width - 20, y); g.stroke(); g.setLineDash([]); };
      if (tur === 'dekont') {
        // Yazıcı kâğıdın kenarına basamaz: başlık bandının çevresinde beyaz pay kalır (gerçek dekontlardaki gibi)
        g.fillStyle = '#0b3b6e'; g.fillRect(22, 22, c.width - 44, 58); g.fillStyle = '#fff';
        satir('ÖRNEK BANK A.Ş.', 36, { b: true, s: 26, f: 'Arial', x: 40 }); satir('UYDURMA ÖRNEK · EĞİTİM', 42, { hiza: 'right', s: 15, f: 'Arial' });
        g.fillStyle = '#222';
        satir('VERGİ ÖDEME DEKONTU', 96, { b: true, s: 24, f: 'Arial', hiza: 'center' });
        [['İşlem tarihi', '25.11.2026 14:22'], ['Mükellef', 'ÖRNEK TEKSTİL SAN. VE TİC. A.Ş.'], ['VKN', '4820193576'], ['Vergi türü', '0015 KDV'], ['Dönem', '10/2026'], ['Tutar', '72.715,85 TL'], ['Referans', 'ODM-26112514220042']]
          .forEach(([a, v], i) => { satir(a, 160 + i * 46, { s: 19, f: 'Arial', x: 40 }); satir(v, 160 + i * 46, { s: 19, b: true, f: 'Arial', x: 300 }); g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(40, 192 + i * 46); g.lineTo(820, 192 + i * 46); g.stroke(); });
        satir('Bu belge eğitim için uydurulmuştur.', 540, { s: 15, f: 'Arial', hiza: 'center' });
        return c;
      }
      const ad = { fis: 'ÖRNEK MARKET', fis2: 'ÖRNEK KIRTASİYE', fis3: 'ÖRNEK AKARYAKIT', fis4: 'ÖRNEK LOKANTA' }[tur];
      const kalem = { fis: [['EKMEK', '*30,00'], ['SÜT 1L', '*65,00'], ['KAĞIT HAVLU', '*129,90']], fis2: [['A4 KAĞIT 500', '*189,90'], ['KLASÖR', '*74,50'], ['ZIMBA TELİ', '*22,00']], fis3: [['MOTORİN 31,2 LT', '*1.482,00'], ['', ''], ['', '']], fis4: [['GÜNÜN MENÜSÜ', '*240,00'], ['AYRAN', '*35,00'], ['ÇAY', '*20,00']] }[tur];
      satir(ad, 30, { b: true, s: 24, hiza: 'center' });
      satir('Örnek Mah. Deneme Sk. No:1', 66, { hiza: 'center', s: 15 });
      satir('Örnek VD 1112223334', 88, { hiza: 'center', s: 15 });
      satir(`TARİH ${{ fis: '08.11.2026', fis2: '05.11.2026', fis3: '12.11.2026', fis4: '19.11.2026' }[tur]}        12:41`, 130); satir('FİŞ NO: 0042', 154);
      cizgi(186);
      kalem.forEach(([a, t], i) => { if (!a) return; satir(a, 204 + i * 50); satir('1 x', 226 + i * 50, { s: 14 }); satir(t, 204 + i * 50, { hiza: 'right' }); });
      cizgi(370);
      satir('TOPKDV', 386, { b: true }); satir('*37,48', 386, { b: true, hiza: 'right' });
      satir('TOPLAM', 412, { b: true, s: 20 }); satir({ fis: '*224,90', fis2: '*286,40', fis3: '*1.482,00', fis4: '*295,00' }[tur], 412, { b: true, s: 20, hiza: 'right' });
      satir('Z NO:2118  EKÜ NO:0001', 470, { hiza: 'center', s: 14 });
      satir('MF ORN 20000042', 492, { hiza: 'center', s: 14 });
      satir('UYDURMA ÖRNEK · EĞİTİM', 780, { hiza: 'center', s: 13 });
      return c;
    }
    function zemin(tur, W, H) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      if (tur === 'ahsap') {
        g.fillStyle = '#7a5434'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 160; i++) { g.strokeStyle = `rgba(${40 + rnd() * 40},${25 + rnd() * 20},10,${0.15 + rnd() * 0.2})`; g.lineWidth = 2 + rnd() * 6; const y = rnd() * H; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W / 3, y + 20 * rnd(), W * 2 / 3, y - 20 * rnd(), W, y + 10); g.stroke(); }
      } else if (tur === 'beyazKagit') { // kadrajı dolduran A4 (ortasında katlama izi), sağ kenarda koyu masa
        g.fillStyle = '#1f2023'; g.fillRect(0, 0, W, H);
        g.fillStyle = '#d9d9d6'; g.fillRect(-20, -20, W - 70, H + 40);
        const gr = g.createLinearGradient(0, H * 0.55, 0, H * 0.62); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(0, H * 0.55, W - 90, H * 0.07);
      } else if (tur === 'koyuDamar') { // koyu ahşap masa: uzun, birbirine yakın açık damarlar (parlamada birbirine bağlanır)
        g.fillStyle = '#232428'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 2600; i++) { const x = rnd() * W * 1.2 - W * 0.1, y = rnd() * H * 1.2 - H * 0.1, a = -0.75 + rnd() * 0.12, l = 40 + rnd() * 140, v = 55 + rnd() * 55; g.strokeStyle = `rgba(${v},${v},${v + 4},${0.3 + rnd() * 0.4})`; g.lineWidth = 1 + rnd() * 2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l / 2 + (rnd() - 0.5) * 6, y + Math.sin(a) * l / 2 + (rnd() - 0.5) * 6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
      } else if (tur === 'koyuDoku') {
        g.fillStyle = '#26272b'; g.fillRect(0, 0, W, H);
        for (let i = 0; i < 9000; i++) { const x = rnd() * W, y = rnd() * H, a = -0.9 + rnd() * 0.3, l = 4 + rnd() * 18, v = 50 + rnd() * 60; g.strokeStyle = `rgba(${v},${v},${v + 4},${0.25 + rnd() * 0.35})`; g.lineWidth = 1 + rnd() * 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
      } else { g.fillStyle = tur === 'gri' ? '#c8c4bc' : '#2b2d31'; g.fillRect(0, 0, W, H); }
      return c;
    }
    return FOTOLAR.map((F) => {
      tohum = F.tohum || [...F.ad].reduce((t, c) => (t * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7; // her fotoğraf kendi adından: yeni fotoğraf eklemek diğerlerini değiştirmesin
      const W = 1500, H = 1200, z = zemin(F.zemin, W, H), g = z.getContext('2d');
      g.save(); g.filter = 'blur(14px)'; g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath();
      F.kose.forEach(([x, y], i) => (i ? g.lineTo(x + 12, y + 16) : g.moveTo(x + 12, y + 16))); g.closePath(); g.fill(); g.restore();
      const k = kagit(F.belge), kd = k.getContext('2d').getImageData(0, 0, k.width, k.height);
      if (F.burusuk) { // kıvrım çizgileri: bir yanı gölgede (keskin kenar, yavaş açılan), gerçek buruşuk fişteki gibi
        const kv = [];
        for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI, px = rnd() * k.width, py = rnd() * k.height; kv.push({ nx: Math.cos(a), ny: Math.sin(a), d0: px * Math.cos(a) + py * Math.sin(a), g: 0.22 + rnd() * 0.25, s: 12 + rnd() * 30 }); }
        for (let y = 0; y < k.height; y++) for (let x = 0; x < k.width; x++) {
          let m = 1;
          for (const c of kv) { const d = x * c.nx + y * c.ny - c.d0; if (d > 0) m *= 1 - c.g * Math.exp(-d / c.s); }
          const i = (y * k.width + x) * 4; for (let q = 0; q < 3; q++) kd.data[i + q] *= m;
        }
      }
      const Hi = homografi(F.kose, [[0, 0], [k.width, 0], [k.width, k.height], [0, k.height]]);
      const img = g.getImageData(0, 0, W, H);
      const xs = F.kose.map((q) => q[0]), ys = F.kose.map((q) => q[1]), kagitMi = new Uint8Array(W * H);
      for (let y = Math.floor(Math.min(...ys)); y < Math.ceil(Math.max(...ys)); y++)
        for (let x = Math.floor(Math.min(...xs)); x < Math.ceil(Math.max(...xs)); x++) {
          const [u, v] = uygula(Hi, x + 0.5, y + 0.5);
          if (u < 0 || v < 0 || u >= k.width || v >= k.height) continue;
          const si = (Math.floor(v) * k.width + Math.floor(u)) * 4, di = (y * W + x) * 4;
          for (let q = 0; q < 3; q++) img.data[di + q] = kd.data[si + q];
          kagitMi[y * W + x] = 1;
        }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, isik = 0.78 + 0.22 * (1 - (x + y) / (W + H)), n = (rnd() - 0.5) * 14;
        if (F.parlama) { // lamba parlaması: köşenin biraz dışında, zemini ve kâğıdı aydınlatır
          const [px, py] = F.kose[F.parlama.kose], dx = F.parlama.dx ?? -40, dy = F.parlama.dy ?? 30, e = F.parlama.guc * Math.exp(-(((x - px - dx) ** 2 + (y - py - dy) ** 2) / F.parlama.r ** 2));
          // benekli: masadaki açık çizgiler çok, aralarındaki koyu zemin az parlar (gerçek fotoğraftaki gibi)
          const t = Math.min(1, Math.max(0, (img.data[i] - 38) / 60)), k = !F.parlama.benek ? 1 : kagitMi[y * W + x] ? 0.4 : 0.3 + 1.6 * t;
          for (let q = 0; q < 3; q++) img.data[i + q] += e * k;
        }
        img.data[i] = img.data[i] * isik + n; img.data[i + 1] = img.data[i + 1] * isik * 0.99 + n; img.data[i + 2] = img.data[i + 2] * isik * 0.94 + n;
      }
      g.putImageData(img, 0, 0);
      let cikti = z;
      if (F.yon === 6) { // yan çekilmiş: dosyada 90° sola dönük saklanır, EXIF yönü 6 ile dik görünür
        cikti = document.createElement('canvas'); cikti.width = H; cikti.height = W;
        const cg = cikti.getContext('2d'); cg.translate(0, W); cg.rotate(-Math.PI / 2); cg.drawImage(z, 0, 0);
      }
      if (/\.png$/.test(F.ad)) { // PNG büyük olur (gürültü): yarı boyutta saklanır
        const y = document.createElement('canvas'); y.width = cikti.width / 2; y.height = cikti.height / 2;
        y.getContext('2d').drawImage(cikti, 0, 0, y.width, y.height);
        return y.toDataURL('image/png').split(',')[1];
      }
      return cikti.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
  }, FOTOLAR);
  const kayit = {};
  FOTOLAR.forEach((F, i) => {
    let b = Buffer.from(sonuc[i], 'base64');
    if (F.tarih) b = exifEkle(b, { tarih: F.tarih, yon: F.yon || 1 });
    fs.writeFileSync(path.join(CIKTI, F.ad), b);
    const olc = /\.png$/.test(F.ad) ? 0.5 : 1;
    kayit[F.ad] = { kose: F.kose.map(([x, y]) => [x * olc, y * olc]), oran: KAGIT[F.belge === 'dekont' ? 'dekont' : 'fis'][0] / KAGIT[F.belge === 'dekont' ? 'dekont' : 'fis'][1], tarih: F.tarih || null, yon: F.yon || 1 };
    console.log(F.ad, (b.length / 1024).toFixed(0) + ' KB');
  });
  // iPhone fotoğrafı (HEIC): uyarı testi için küçük bir dosya
  try {
    const kucuk = path.join(CIKTI, '_kucuk.jpg');
    execFileSync('sips', ['-Z', '320', path.join(CIKTI, FOTOLAR[0].ad), '--out', kucuk], { stdio: 'ignore' });
    execFileSync('sips', ['-s', 'format', 'heic', kucuk, '--out', path.join(CIKTI, 'IMG_0042.heic')], { stdio: 'ignore' });
    fs.unlinkSync(kucuk);
    console.log('IMG_0042.heic', (fs.statSync(path.join(CIKTI, 'IMG_0042.heic')).size / 1024).toFixed(1) + ' KB');
  } catch (e) { console.log('HEIC üretilemedi (sips yalnızca macOS’ta var):', e.message); }
  fs.writeFileSync(path.join(CIKTI, 'koseler.json'), JSON.stringify(kayit, null, 1));
  fs.writeFileSync(path.join(CIKTI, 'okubeni.txt'), 'Bu klasördeki fotoğraflar test/fotograf.js ile üretilmiş UYDURMA örneklerdir.\nGerçek kişi, firma ya da belge yoktur. koseler.json: kâğıdın asıl köşeleri (test için).\n');
  await tarayici.close();
})();
