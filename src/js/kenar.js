'use strict';
// Fotoğraftaki kâğıdın (fiş, dekont) kenarlarını bulma, perspektif düzeltme ve görünüm süzgeçleri.
// Yapay zekâ ya da hazır görüntü kütüphanesi kullanılmaz; her şey bu bilgisayarda, düz JavaScript ile yapılır.
//
// Yöntem (kenarBul):
//  1. Fotoğraf 500 piksele küçültülür. Her nokta için "kâğıt puanı" = parlaklık − 1,2 × renk doygunluğu
//     (kâğıt açık ve renksiz; ahşap masa, kumaş, deri renkli ya da koyu).
//  2. Otsu yöntemiyle eşik seçilir → kâğıt / zemin maskesi.
//  3. En büyük bağlı bölge kâğıt sayılır; dış sınırının dışbükey zarfı çıkarılır.
//  4. Zarfın üzerinde, alanı en büyük yapan dört köşe seçilir.
// Bulunan köşeler her zaman elle düzeltilebilir (Fotoğraftan PDF ekranındaki tutamaçlar).

const Kenar = (() => {
  // 4 nokta çiftinden 3×3 dönüşüm (src → dst), 8×8 doğrusal denklem Gauss yöntemiyle çözülür
  function homografi(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) if (r !== c) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const h = b.map((v, i) => v / A[i][i]);
    return [...h, 1];
  }

  const tuval = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

  // Resmi (ImageBitmap / canvas / img) en uzun kenarı en çok `enFazla` piksel olacak şekilde tuvale çizer
  function kucult(kaynak, enFazla) {
    const w = kaynak.width, h = kaynak.height, o = Math.min(1, enFazla / Math.max(w, h));
    const c = tuval(w * o, h * o), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(kaynak, 0, 0, c.width, c.height);
    return c;
  }

  const tumu = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];

  // Döner: { kose: [[x,y]×4] (sol üst, sağ üst, sağ alt, sol alt; kaynak piksel), sure } ya da { bulunamadi: true }
  function kenarBul(kaynak) {
    const t0 = performance.now();
    const olc = 500 / Math.max(kaynak.width, kaynak.height);
    const k = kucult(kaynak, 500), w = k.width, h = k.height, n = w * h;
    const d = k.getContext('2d').getImageData(0, 0, w, h).data;
    const skor = new Uint8ClampedArray(n), hist = new Array(256).fill(0);
    for (let i = 0; i < n; i++) {
      const r = d[i * 4], gg = d[i * 4 + 1], bb = d[i * 4 + 2];
      skor[i] = 0.299 * r + 0.587 * gg + 0.114 * bb - 1.2 * (Math.max(r, gg, bb) - Math.min(r, gg, bb));
      hist[skor[i]]++;
    }
    // Otsu eşiği (bir aralıktaki noktaları iki sınıfa en iyi ayıran değer)
    function otsu(alt, ust) {
      let top = 0, say = 0;
      for (let i = alt; i <= ust; i++) { top += i * hist[i]; say += hist[i]; }
      let wB = 0, sB = 0, enIyi = 0, e = (alt + ust) >> 1;
      for (let t = alt; t <= ust; t++) {
        wB += hist[t]; if (!wB) continue;
        const wF = say - wB; if (!wF) break;
        sB += t * hist[t];
        const ara = wB * wF * (sB / wB - (top - sB) / wF) ** 2;
        if (ara > enIyi) { enIyi = ara; e = t; }
      }
      return e;
    }
    const esik = otsu(0, 255);
    // Eşiğin üstündeki en büyük bağlı bölge
    // Maske açma (aşındır + genişlet, kare yarıçap r): dokulu masadaki parlama ince, benekli parlak
    // çizgilerden oluşur ve fişe yapışıp onunla tek bölge olur; açma bu benekleri koparır. Kâğıt dolu bir
    // yüzey olduğundan dış sınırı yerinde kalır (yalnızca köşeleri r kadar yuvarlanır; köşeler doğrulardan bulunur).
    function ac(m, r) {
      const yatay = (a, b, hepsi) => { for (let y = 0; y < h; y++) { let t = 0; const o = y * w;
        for (let x = 0; x < w + r; x++) { if (x < w) t += a[o + x]; if (x - 2 * r - 1 >= 0) t -= a[o + x - 2 * r - 1];
          const c = x - r; if (c >= 0 && c < w) { const say = Math.min(c + r, w - 1) - Math.max(c - r, 0) + 1; b[o + c] = hepsi ? (t === say ? 1 : 0) : (t > 0 ? 1 : 0); } } } };
      const dikey = (a, b, hepsi) => { for (let x = 0; x < w; x++) { let t = 0;
        for (let y = 0; y < h + r; y++) { if (y < h) t += a[y * w + x]; if (y - 2 * r - 1 >= 0) t -= a[(y - 2 * r - 1) * w + x];
          const c = y - r; if (c >= 0 && c < h) { const say = Math.min(c + r, h - 1) - Math.max(c - r, 0) + 1; b[c * w + x] = hepsi ? (t === say ? 1 : 0) : (t > 0 ? 1 : 0); } } } };
      const a = new Uint8Array(n), b = new Uint8Array(n);
      yatay(m, a, true); dikey(a, b, true); yatay(b, a, false); dikey(a, b, false);
      for (let i = 0; i < n; i++) b[i] &= m[i]; // açma maskenin dışına taşmaz
      return b;
    }
    const acR = Math.max(1, Math.round(Math.min(w, h) / 125));
    function bolge(e, r) {
      const etiket = new Int32Array(n), yigin = [];
      let m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = skor[i] > e ? 1 : 0;
      if (r) m = ac(m, r);
      let enBuyuk = 0, enBuyukId = 0, id = 0;
      for (let s = 0; s < n; s++) {
        if (!m[s] || etiket[s]) continue;
        id++; let alan = 0; yigin.push(s); etiket[s] = id;
        while (yigin.length) {
          const p = yigin.pop(); alan++;
          const x = p % w, y = (p / w) | 0;
          if (x > 0 && m[p - 1] && !etiket[p - 1]) { etiket[p - 1] = id; yigin.push(p - 1); }
          if (x < w - 1 && m[p + 1] && !etiket[p + 1]) { etiket[p + 1] = id; yigin.push(p + 1); }
          if (y > 0 && m[p - w] && !etiket[p - w]) { etiket[p - w] = id; yigin.push(p - w); }
          if (y < h - 1 && m[p + w] && !etiket[p + w]) { etiket[p + w] = id; yigin.push(p + w); }
        }
        if (alan > enBuyuk) { enBuyuk = alan; enBuyukId = id; }
      }
      return { etiket, id: enBuyukId, alan: enBuyuk };
    }
    const alan = (kk) => Math.abs(kk.reduce((s, p, i) => { const m = kk[(i + 1) % 4]; return s + p[0] * m[1] - m[0] * p[1]; }, 0)) / 2;
    // Bölgenin satır uçları → dışbükey zarf (monotone chain) → alanı en büyük dört köşe
    // Dış sınır noktaları (her satırın ve sütunun uçları; içteki kesik çizgi, kıvrım sınırları alınmaz).
    // Her noktada kenarın keskinliği ölçülür: içerinin (2–6 px) en koyusu ile dışarının (2–6 px) en açığı
    // arasındaki fark. Kâğıdın kenarı keskin bir basamaktır; zemindeki parlamanın sınırı yumuşak bir geçiştir.
    // Köşeler yalnızca keskin noktalardan bulunur; parlama kâğıda yapışsa bile dörtgeni dışarı çekemez.
    function sinirNoktalari(etiket, id) {
      const nok = [], fark = [];
      const uc = (x0, y0, dx, dy, enKoyu) => { // 2–6 px boyunca en koyu (içeride) ya da en açık (dışarıda) değer
        let m = enKoyu ? 255 : 0, k = 0;
        for (let i = 2; i <= 6; i++) { const x = x0 + dx * i, y = y0 + dy * i; if (x >= 0 && y >= 0 && x < w && y < h) { const v = skor[y * w + x]; m = enKoyu ? Math.min(m, v) : Math.max(m, v); k++; } }
        return k ? m : null;
      };
      const ekle = (x, y, ix, iy, ux, uy) => { // (ix,iy) içteki son nokta, (ux,uy) dışarı doğru yön
        // İçerinin en koyusu dışarının en açığından ne kadar parlak: kâğıt kenarında büyük; benekli
        // (dokulu masada parlama) ya da yumuşak geçişli sınırda küçük ya da eksi
        const ic = uc(ix, iy, -ux, -uy, true), dis = uc(ix, iy, ux, uy, false);
        nok.push([x, y]); fark.push(ic == null || dis == null ? 0 : ic - dis);
      };
      for (let y = 0; y < h; y++) {
        let a = -1, z = -1;
        for (let x = 0; x < w; x++) if (etiket[y * w + x] === id) { if (a < 0) a = x; z = x; }
        if (a > 0) ekle(a, y, a, y, -1, 0); if (z >= 0 && z < w - 1) ekle(z + 1, y, z, y, 1, 0);
      }
      for (let x = 0; x < w; x++) {
        let a = -1, z = -1;
        for (let y = 0; y < h; y++) if (etiket[y * w + x] === id) { if (a < 0) a = y; z = y; }
        if (a > 0) ekle(x, a, x, a, 0, -1); if (z >= 0 && z < h - 1) ekle(x, z + 1, x, z, 0, 1);
      }
      const sirali = [...fark].sort((p, q) => p - q), ust = sirali[Math.floor(sirali.length * 0.75)] || 0;
      const keskin = nok.filter((_, i) => fark[i] >= ust * 0.5);
      return keskin.length >= 0.3 * nok.length && keskin.length >= 40 ? keskin : nok;
    }
    function dortgen(etiket, id, nok0) {
      const nok = nok0.slice();
      nok.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const cap = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const alt = [], ust = [];
      for (const p of nok) { while (alt.length >= 2 && cap(alt[alt.length - 2], alt[alt.length - 1], p) <= 0) alt.pop(); alt.push(p); }
      for (let i = nok.length - 1; i >= 0; i--) { const p = nok[i]; while (ust.length >= 2 && cap(ust[ust.length - 2], ust[ust.length - 1], p) <= 0) ust.pop(); ust.push(p); }
      const zarf = alt.slice(0, -1).concat(ust.slice(0, -1));
      const uc = (f) => zarf.reduce((m, p) => (f(p) > f(m) ? p : m));
      let q = [uc((p) => -p[0] - p[1]), uc((p) => p[0] - p[1]), uc((p) => p[0] + p[1]), uc((p) => -p[0] + p[1])];
      for (let tur = 0; tur < 6; tur++) {
        let degisti = false;
        for (let i = 0; i < 4; i++) for (const p of zarf) { const kk = q.slice(); kk[i] = p; if (alan(kk) > alan(q) + 0.5) { q = kk; degisti = true; } }
        if (!degisti) break;
      }
      return q;
    }
    // Bölge dörtgene ne kadar uyuyor (kesişim / birleşim; yazı boşlukları dolu sayılır) ve
    // sınırının ne kadarı fotoğrafın kenarında (kâğıt kadraja sığmamış ya da zemin kâğıt sanılmış)
    // Kenar desteği: dörtgenin her kenarı boyunca, 3 px içinde keskin sınır noktası olan yerlerin oranı
    // (kenar uzunluğuyla ağırlıklı). Doğru dörtgenin kenarları kâğıdın keskin sınırından geçer; parlama
    // karışmış dörtgenin bir kenarı fişin içinden ya da parlamanın yumuşak sınırından geçer.
    function destek(q, sinir) {
      const izl = new Uint8Array(n);
      for (const [x, y] of sinir) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const xx = Math.round(x) + dx, yy = Math.round(y) + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) izl[yy * w + xx] = 1; }
      let top = 0, var_ = 0;
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), N = Math.max(4, Math.round(L / 2));
        for (let k = 0; k <= N; k++) { const t = 0.08 + 0.84 * k / N, x = Math.round(a[0] + (b[0] - a[0]) * t), y = Math.round(a[1] + (b[1] - a[1]) * t);
          top++; if (x >= 0 && y >= 0 && x < w && y < h && izl[y * w + x]) var_++; }
      }
      return top ? var_ / top : 0;
    }
    function uyum(etiket, id, q) {
      const ic = (x, y) => { let isr = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (c > 0) isr |= 1; else if (c < 0) isr |= 2; } return isr !== 3; };
      let kesisim = 0, birlesim = 0, kenarda = 0, uc = 0;
      for (let y = 0; y < h; y++) {
        let a = -1, z = -1;
        for (let x = 0; x < w; x++) if (etiket[y * w + x] === id) { if (a < 0) a = x; z = x; }
        if (a >= 0) { uc += 2; if (a === 0) kenarda++; if (z === w - 1) kenarda++; }
        for (let x = 0; x < w; x++) { const b = a >= 0 && x >= a && x <= z, d = ic(x + 0.5, y + 0.5); if (b && d) kesisim++; if (b || d) birlesim++; }
      }
      for (let x = 0; x < w; x++) {
        let a = -1, z = -1;
        for (let y = 0; y < h; y++) if (etiket[y * w + x] === id) { if (a < 0) a = y; z = y; }
        if (a >= 0) { uc += 2; if (a === 0) kenarda++; if (z === h - 1) kenarda++; }
      }
      return { iou: birlesim ? kesisim / birlesim : 0, kenarPayi: uc ? kenarda / uc : 1 };
    }
    // Birkaç eşik denenir: Otsu eşiği zemindeki bir parlamayı da kâğıda katabilir; daha yüksek eşikte
    // parlama ayrılır. Dörtgene yeterince uyan (≥ 0,85) ilk bölgede durulur.
    let ustSayi = 0, kagitUst = esik;
    for (let t = 255; t > esik; t--) { ustSayi += hist[t]; if (ustSayi >= (n - hist.slice(0, esik + 1).reduce((a, b) => a + b, 0)) * 0.1) { kagitUst = t; break; } }
    // Son aday: açık bölgenin kendi içindeki Otsu eşiği (fiş beyaz bir kâğıdın üstündeyse ikisini ayırabilir)
    const esikler = [...new Set([...[0, 0.3, 0.5, 0.7].map((f) => Math.round(esik + (kagitUst - esik) * f)), otsu(esik + 1, 255)])].sort((a, b) => a - b);
    let secilen = null, temiz = null, acikZemin = false;
    // Her eşikte iki bölge denenir: olduğu gibi ve açılmış (benekli parlama koparılmış). Açma, fişi boydan
    // boya kesen ince bir kıvrım hattında fişin bir şeridini de koparabilir; ikisi de dörtgene iyi uyuyorsa
    // (≥ 0,85) büyük dörtgen, yoksa daha iyi uyan alınır.
    function deneme(e, r) {
      const b = bolge(e, r);
      if (b.alan < n * 0.03 || b.alan > n * 0.97) return null;
      const sinir = sinirNoktalari(b.etiket, b.id);
      const q0 = kenarlaraOtur(dortgen(b.etiket, b.id, sinir), sinir, w, h);
      return { b, q0, sinir, u: uyum(b.etiket, b.id, q0) };
    }
    for (const e of esikler) {
      const d0 = deneme(e, 0), d1 = deneme(e, acR);
      const iyi = (d) => d && d.u.kenarPayi <= 0.25;
      const dd = !iyi(d1) ? (d0 || d1) : !iyi(d0) ? d1
        : d0.u.iou >= 0.85 && d1.u.iou >= 0.85 ? (alan(d1.q0) > alan(d0.q0) ? d1 : d0)
        : d1.u.iou > d0.u.iou ? d1 : d0;
      if (!dd) continue;
      const { b, q0, u } = dd;
      if (u.kenarPayi > 0.25) { acikZemin = true; continue; } // fotoğrafın kenarlarına yayılmış: kâğıt değil (ör. fişin altındaki beyaz A4)
      const aday = { ...b, q: q0, iou: u.iou, qa: alan(q0), destek: destek(q0, dd.sinir) };
      // Kenarları keskin sınırla desteklenen (≥ 0,6) dörtgenler arasında en büyüğü seçilir: parlama karışmış
      // dörtgenin bir kenarı fişin içinden ya da parlamanın yumuşak sınırından geçer (destek düşer); kıvrımından
      // kesilmiş fiş parçası küçük kalır. Fişe yapışık parlama iou'yu düşürür ama desteği düşürmez.
      // (boyları %5 içinde olanlardan uyumu yüksek olan)
      if (aday.destek >= 0.6 && aday.iou >= 0.6 && (!temiz || aday.qa > temiz.qa * 1.05 || (aday.qa > temiz.qa * 0.95 && aday.iou > temiz.iou))) temiz = aday;
      // Temiz aday yoksa: daha yüksek eşik ancak belirgin daha iyi uyuyorsa (buruşuk fişte yüksek eşik fişi parçalar)
      if (!secilen || aday.iou > secilen.iou + 0.08) secilen = aday;
      if (temiz && temiz.iou >= 0.85) break;
    }
    if (temiz) secilen = temiz;
    // Kenarları desteklenen dörtgende uyum düşük olabilir (fişe yapışık parlama dörtgenin dışında kalır)
    if (!secilen || (secilen !== temiz && secilen.iou < 0.7)) return { bulunamadi: true, acikZemin: acikZemin && !secilen, sure: performance.now() - t0 };

    const q = secilen.q; // kenar doğrularına oturtulmuş
    // Köşeler merkeze doğru ~1,5 piksel çekilir: kenarda zeminden ince bir şerit kalmasın
    // ("Belge" görünümünde bu şerit siyah çizgi olarak görünüyordu)
    const m = [q.reduce((t, p) => t + p[0], 0) / 4, q.reduce((t, p) => t + p[1], 0) / 4];
    const ice = q.map(([x, y]) => { const d = Math.hypot(m[0] - x, m[1] - y) || 1; return [x + ((m[0] - x) / d) * 1.5, y + ((m[1] - y) / d) * 1.5]; });
    // Dörtgen bölgeyi iyi temsil etmiyorsa (ör. yırtık, katlanmış kâğıt) yine de önerilir; kullanıcı düzeltir
    return { kose: siraya(ice.map(([x, y]) => [x / olc, y / olc])), sure: performance.now() - t0, doluluk: secilen.iou };
  }

  // Dışbükey zarftan çıkan dörtgeni kâğıdın gerçek kenarlarına oturtur. Zemindeki bir parlama kâğıda değince
  // bölgeye katılır ve zarfın köşesini dışarı çeker; ama parlamanın sınırı düz bir çizgi değildir.
  // Her kenar için, o kenarın yakınındaki sınır noktalarına en çok noktadan geçen doğru aranır (RANSAC);
  // köşeler komşu doğruların kesişimidir. Güvenilir doğru bulunamazsa zarfın kenarı kalır.
  function kenarlaraOtur(q, sinir, w, h) {
    let tohum = 12345; const rnd = () => ((tohum = (tohum * 16807) % 2147483647) / 2147483647);
    const dogrular = q.map((a, i) => {
      const b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 20) return null;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, bant = 0.3 * L + 4;
      const aday = sinir.filter(([x, y]) => { const t = ((x - a[0]) * ux + (y - a[1]) * uy) / L, d = Math.abs((x - a[0]) * uy - (y - a[1]) * ux); return t > -0.05 && t < 1.05 && d < bant; });
      if (aday.length < 0.3 * L) return null;
      const tol = 2;
      let enIyi = null, enCok = 0;
      for (let k = 0; k < 400; k++) {
        const p1 = aday[(rnd() * aday.length) | 0], p2 = aday[(rnd() * aday.length) | 0];
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1], l = Math.hypot(dx, dy);
        if (l < 0.3 * L) continue;
        const nx = -dy / l, ny = dx / l;
        let say = 0; for (const [x, y] of aday) if (Math.abs((x - p1[0]) * nx + (y - p1[1]) * ny) < tol) say++;
        if (say > enCok) { enCok = say; enIyi = [p1, nx, ny]; }
      }
      if (!enIyi || enCok < 0.35 * L) return null;
      // İç noktalarla en küçük kareler (toplam): ağırlık merkezi + ana doğrultu
      const ic = aday.filter(([x, y]) => Math.abs((x - enIyi[0][0]) * enIyi[1] + (y - enIyi[0][1]) * enIyi[2]) < tol);
      const mx = ic.reduce((s, p) => s + p[0], 0) / ic.length, my = ic.reduce((s, p) => s + p[1], 0) / ic.length;
      let sxx = 0, sxy = 0, syy = 0;
      for (const [x, y] of ic) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
      const aci = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      return { p: [mx, my], d: [Math.cos(aci), Math.sin(aci)] };
    });
    const kesis = (A, B) => {
      const det = A.d[0] * B.d[1] - A.d[1] * B.d[0];
      if (Math.abs(det) < 0.15) return null; // neredeyse paralel
      const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / det;
      return [A.p[0] + t * A.d[0], A.p[1] + t * A.d[1]];
    };
    const zarfKenari = (i) => { const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { p: a, d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] }; };
    const ort = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
    const yeni = q.map((eski, i) => {
      const onceki = dogrular[(i + 3) % 4] || zarfKenari((i + 3) % 4), sonraki = dogrular[i] || zarfKenari(i);
      if (!dogrular[(i + 3) % 4] && !dogrular[i]) return eski;
      const p = kesis(onceki, sonraki);
      // Kesişim fotoğrafın dışına ya da zarf köşesinden çok uzağa düşerse güvenme
      if (!p || p[0] < -0.02 * w || p[1] < -0.02 * h || p[0] > 1.02 * w || p[1] > 1.02 * h || Math.hypot(p[0] - eski[0], p[1] - eski[1]) > 0.35 * ort) return eski;
      return p;
    });
    const isaret = yeni.map((p, i) => { const a = yeni[(i + 1) % 4], b = yeni[(i + 2) % 4]; return Math.sign((a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0])); });
    return isaret.every((s) => s === isaret[0] && s !== 0) ? yeni : q; // dışbükey değilse zarfa dön
  }

  // Köşeleri sol üst, sağ üst, sağ alt, sol alt sırasına koyar (elle sürüklenince karışabilir)
  function siraya(k) {
    const m = [k.reduce((s, p) => s + p[0], 0) / 4, k.reduce((s, p) => s + p[1], 0) / 4];
    const s = [...k].sort((a, b) => Math.atan2(a[1] - m[1], a[0] - m[0]) - Math.atan2(b[1] - m[1], b[0] - m[0]));
    // atan2 sırası: sol üst (−135°) başta olacak şekilde döndür
    const i = s.reduce((en, p, j) => (p[0] + p[1] < s[en][0] + s[en][1] ? j : en), 0);
    return [...s.slice(i), ...s.slice(0, i)];
  }

  // Dörtgeni dikdörtgene açar (ters eşleme + çift doğrusal örnekleme). enFazla: çıktının en uzun kenarı
  // Kâğıdın gerçek en/boy oranı (Zhang & He, "Whiteboard scanning", 2007): eğik çekimde kenar uzunlukları
  // yanıltır (yakın kenar uzun görünür). Fotoğraf merkezini kamera ekseni sayıp odak uzaklığını kestirir.
  // Kestirim güvenilmezse (neredeyse dik çekim, kırpılmış fotoğraf) null döner; o zaman kenar ortalaması kullanılır.
  function oranKestir(kose, FW, FH) {
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const [m1, m2, m4, m3] = kose.map(([x, y]) => [x - FW / 2, y - FH / 2, 1]);
    const p2 = dt(cr(m2, m4), m3), p3 = dt(cr(m3, m4), m2);
    if (!p2 || !p3) return null;
    const k2 = dt(cr(m1, m4), m3) / p2, k3 = dt(cr(m1, m4), m2) / p3;
    const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
    const payda = n2[2] * n3[2];
    if (Math.abs(payda) < 1e-9) return null;
    const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / payda, D = Math.max(FW, FH);
    if (!(f2 > (0.4 * D) ** 2 && f2 < (4 * D) ** 2)) return null; // telefon kameralarının aralığı dışında
    const oran = Math.sqrt((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / Math.sqrt((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2);
    return isFinite(oran) && oran > 0 ? oran : null;
  }

  function duzelt(kaynak, kose, enFazla = 2000) {
    const L = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    let W = Math.max(L(kose[0], kose[1]), L(kose[3], kose[2])), H = Math.max(L(kose[0], kose[3]), L(kose[1], kose[2]));
    const kestirim = oranKestir(kose, kaynak.width, kaynak.height), ort = W / H;
    // Kestirim kenar oranından çok farklıysa (yanlış köşe, kırpılmış fotoğraf) güvenme
    if (kestirim && Math.abs(Math.log(kestirim / ort)) < 0.4) { if (kestirim > ort) W = H * kestirim; else H = W / kestirim; }
    const o = Math.min(1, enFazla / Math.max(W, H));
    W = Math.max(1, Math.round(W * o)); H = Math.max(1, Math.round(H * o));
    const Hm = homografi(tumu(W, H), kose);
    const FW = kaynak.width, FH = kaynak.height;
    const fd = (kaynak.getContext ? kaynak : kucult(kaynak, Math.max(FW, FH))).getContext('2d').getImageData(0, 0, FW, FH).data;
    const c = tuval(W, H), g = c.getContext('2d'), out = g.createImageData(W, H), od = out.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const X = x + 0.5, Y = y + 0.5, w = Hm[6] * X + Hm[7] * Y + 1;
        const u = (Hm[0] * X + Hm[1] * Y + Hm[2]) / w - 0.5, v = (Hm[3] * X + Hm[4] * Y + Hm[5]) / w - 0.5;
        const x0 = Math.min(FW - 2, Math.max(0, Math.floor(u))), y0 = Math.min(FH - 2, Math.max(0, Math.floor(v)));
        const fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
        const i00 = (y0 * FW + x0) * 4, i01 = i00 + 4, i10 = i00 + FW * 4, i11 = i10 + 4, o4 = (y * W + x) * 4;
        for (let kk = 0; kk < 3; kk++) {
          od[o4 + kk] = (fd[i00 + kk] * (1 - fx) + fd[i01 + kk] * fx) * (1 - fy) + (fd[i10 + kk] * (1 - fx) + fd[i11 + kk] * fx) * fy;
        }
        od[o4 + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    return c;
  }

  // Tuvali 90° katlarında döndürür (yeni tuval döner)
  function dondur(c, aci) {
    const a = ((aci % 360) + 360) % 360;
    if (!a) return c;
    const yan = a % 180 !== 0, d = tuval(yan ? c.height : c.width, yan ? c.width : c.height), g = d.getContext('2d');
    g.translate(d.width / 2, d.height / 2); g.rotate((a * Math.PI) / 180);
    g.drawImage(c, -c.width / 2, -c.height / 2);
    return d;
  }

  // Görünüm süzgeçleri (tuvalin kendisini değiştirir):
  //  orijinal: dokunulmaz · gri: renksiz · belge: zemin ışığı bölünür, kâğıt beyaz, yazı koyu · sb: belge + siyah/beyaz
  function gorunum(c, tur) {
    if (!tur || tur === 'orijinal') return c;
    const W = c.width, H = c.height, g = c.getContext('2d'), s = g.getImageData(0, 0, W, H), sd = s.data;
    if (tur === 'gri') {
      for (let i = 0; i < W * H; i++) { const l = 0.299 * sd[i * 4] + 0.587 * sd[i * 4 + 1] + 0.114 * sd[i * 4 + 2]; sd[i * 4] = sd[i * 4 + 1] = sd[i * 4 + 2] = l; }
      g.putImageData(s, 0, 0);
      return c;
    }
    // 1) Kâğıdın ışığı (zemin): yazıdan büyük, gölgeden küçük ölçekte "kapama" (önce en açık, sonra en koyu
    //    komşu). Yazı çizgileri kaybolur, buruşukluk gölgeleri ve ışık farkı kalır. Sonra her nokta bu ışığa
    //    bölünür: gölgedeki kâğıt da beyaza döner, yazı koyu kalır.
    const k = kucult(c, 320), kw = k.width, kh = k.height, kn = kw * kh;
    const kd = k.getContext('2d').getImageData(0, 0, kw, kh);
    let a = new Float32Array(kn), b = new Float32Array(kn);
    for (let i = 0; i < kn; i++) a[i] = 0.299 * kd.data[i * 4] + 0.587 * kd.data[i * 4 + 1] + 0.114 * kd.data[i * 4 + 2];
    const r = Math.max(2, Math.round(Math.min(kw, kh) / 45));
    const suz = (kaynak, hedef, enAcik, yatay) => { // ayrılabilir en açık / en koyu süzgeç
      for (let y = 0; y < kh; y++) for (let x = 0; x < kw; x++) {
        let m = enAcik ? 0 : 255;
        for (let d = -r; d <= r; d++) {
          const xx = yatay ? Math.min(kw - 1, Math.max(0, x + d)) : x, yy = yatay ? y : Math.min(kh - 1, Math.max(0, y + d));
          const v = kaynak[yy * kw + xx]; m = enAcik ? (v > m ? v : m) : (v < m ? v : m);
        }
        hedef[y * kw + x] = m;
      }
    };
    suz(a, b, true, true); suz(b, a, true, false); suz(a, b, false, true); suz(b, a, false, false);
    for (let t = 0; t < 2; t++) { // hafif yumuşatma (3×3 ortalama, iki kez)
      for (let y = 0; y < kh; y++) for (let x = 0; x < kw; x++) {
        let top = 0, say = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < kw && yy < kh) { top += a[yy * kw + xx]; say++; } }
        b[y * kw + x] = top / say;
      }
      [a, b] = [b, a];
    }
    // Koyu baskılı alanlar (dekont başlık bandı, logo) gölge sanılıp beyaza dönmesin: zemin, kâğıdın
    // olağan ışığının %45'inden koyu sayılmaz (buruşukluk gölgesi bundan açık kalır)
    const sirali = Float32Array.from(a).sort(), kagitIsigi = sirali[Math.floor(kn * 0.95)];
    for (let i = 0; i < kn; i++) { const v = Math.max(a[i], kagitIsigi * 0.45, 1); kd.data[i * 4] = kd.data[i * 4 + 1] = kd.data[i * 4 + 2] = v; kd.data[i * 4 + 3] = 255; }
    k.getContext('2d').putImageData(kd, 0, 0);
    const z = tuval(W, H), zg = z.getContext('2d');
    zg.imageSmoothingQuality = 'high'; zg.drawImage(k, 0, 0, W, H);
    const zd = zg.getImageData(0, 0, W, H).data;
    // 2) Kâğıda oranla parlaklık; mürekkebin ne kadar koyu olduğu fotoğraftan ölçülür (en koyu %2)
    const n = W * H, oran = new Float32Array(n), hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
      const l = 0.299 * sd[i * 4] + 0.587 * sd[i * 4 + 1] + 0.114 * sd[i * 4 + 2];
      const v = Math.min(1, l / zd[i * 4]); oran[i] = v; hist[Math.min(255, (v * 255) | 0)]++;
    }
    let birikim = 0, murekkep = 0;
    for (let t = 0; t < 256; t++) { birikim += hist[t]; if (birikim >= n * 0.02) { murekkep = t / 255; break; } }
    murekkep = Math.min(0.6, murekkep);
    const beyaz = 0.88, sb = tur === 'sb', esik = murekkep + (beyaz - murekkep) * 0.62;
    for (let i = 0; i < n; i++) {
      const v = oran[i];
      const o = sb ? (v < esik ? 0 : 255) : 255 * Math.min(1, Math.max(0, (v - murekkep) / (beyaz - murekkep))) ** 1.25;
      sd[i * 4] = sd[i * 4 + 1] = sd[i * 4 + 2] = o;
    }
    g.putImageData(s, 0, 0);
    return c;
  }

  return { homografi, kenarBul, oranKestir, duzelt, dondur, gorunum, kucult, tumu, siraya };
})();
