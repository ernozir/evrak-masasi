// Evrak Masası logosu: lacivert zemin, turkuaz hale, evrak yığını ve onay rozeti (1024×1024 ızgara).
// Üç SVG üretir (src/pwa/):
//   ikon.svg       büyük ikon: macOS ızgarası (824'lük yuvarlak kare, kenar boşluğu ve gölgeyle)
//   ikon-kucuk.svg ≤ 64 px (sekme simgesi, program başlığı): kenar boşluğu yok, işaret büyük, ince ayrıntı atılmış
//   ikon-tam.svg   tam kare zemin (iOS ve Android köşeleri kendisi keser; işaret güvenli alanda)
// Kullanım: node araclar/logo.js   (ardından PNG'ler için araclar/ikon-uret.js)
const fs = require('fs'), path = require('path');

const DEFS = `<defs>
<filter id="golge" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity=".45"/></filter>
<filter id="kgolge" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="12" stdDeviation="16" flood-color="#020b18" flood-opacity=".55"/></filter>
<filter id="rgolge" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#04131f" flood-opacity=".5"/></filter>
<linearGradient id="zemin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#184570"/><stop offset=".55" stop-color="#0d2642"/><stop offset="1" stop-color="#081629"/></linearGradient>
<radialGradient id="hale" cx="512" cy="560" r="440" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#14b8a6" stop-opacity=".55"/><stop offset=".55" stop-color="#14b8a6" stop-opacity=".12"/><stop offset="1" stop-color="#14b8a6" stop-opacity="0"/></radialGradient>
<linearGradient id="kagit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#dbe6f2"/></linearGradient>
<linearGradient id="kagit2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9bfdb"/><stop offset="1" stop-color="#7d97b8"/></linearGradient>
<linearGradient id="kagit3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6f8db3"/><stop offset="1" stop-color="#4c6a90"/></linearGradient>
<linearGradient id="kivrim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef3f9"/><stop offset="1" stop-color="#b3c5db"/></linearGradient>
<linearGradient id="turkuaz" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#0ea5e9"/></linearGradient>
<clipPath id="kare"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>
</defs>`;

// Kıvrık köşeli sayfa: (x,y) sol üst, w×h, köşe k
const sayfa = (x, y, w, h, k, r = 30) =>
  `M${x + r} ${y}H${x + w - k}L${x + w} ${y + k}V${y + h - r}a${r} ${r} 0 0 1-${r} ${r}H${x + r}a${r} ${r} 0 0 1-${r}-${r}V${y + r}a${r} ${r} 0 0 1 ${r}-${r}Z`;
const kivrim = (x, y, w, k) => `M${x + w - k} ${y}V${y + k - 26}a26 26 0 0 0 26 26H${x + w}Z`;
const satir = (y, x2, renk, g) => `<path d="M378 ${y}H${x2}" stroke="${renk}" stroke-width="${g}" stroke-linecap="round"/>`;

function isaret(kucuk) {
  const X = 322, Y = 236, W = 380, H = 520, K = 112, R = kucuk ? 124 : 112;
  const s = sayfa(X, Y, W, H, K);
  const yazi = kucuk
    ? satir(330, 560, '#0d9488', 44) + satir(440, 640, '#c4d2e3', 40)
    : satir(318, 500, '#0d9488', 24) + [[400, 640], [452, 610], [504, 640], [556, 560]].map(([y, x]) => satir(y, x, '#c4d2e3', 20)).join('');
  const ic = `<g filter="url(#kgolge)">
<path d="${s}" fill="url(#kagit3)" transform="rotate(-15 512 640)"/>
<path d="${s}" fill="url(#kagit2)" transform="rotate(-7 512 640)"/>
<path d="${s}" fill="url(#kagit)"/>
<path d="${kivrim(X, Y, W, K)}" fill="url(#kivrim)" filter="url(#rgolge)"/>
</g>
${yazi}
<circle cx="672" cy="706" r="${R}" fill="url(#turkuaz)" filter="url(#kgolge)"/>
<circle cx="672" cy="706" r="${R}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="6"/>
<path d="m618 708 38 38 72-74" fill="none" stroke="#fff" stroke-width="${kucuk ? 40 : 32}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return kucuk ? `<g transform="translate(512 512) scale(1.16) translate(-512 -500)">${ic}</g>` : ic;
}

const zemin = (x, y, b, rx) => `<rect x="${x}" y="${y}" width="${b}" height="${b}" fill="url(#zemin)"/><rect x="${x}" y="${y}" width="${b}" height="${b}" fill="url(#hale)"/>` +
  (rx ? `<rect x="${x + 1.5}" y="${y + 1.5}" width="${b - 3}" height="${b - 3}" rx="${rx - 1}" fill="none" stroke="#fff" stroke-opacity=".09" stroke-width="3"/>` : '');
const yuvarlak = (ic) => `<rect x="100" y="100" width="824" height="824" rx="185" fill="#081629" filter="url(#golge)"/><g clip-path="url(#kare)">${ic}</g>`;
const svg = (viewBox, govde) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${DEFS}${govde}</svg>\n`;

const SURUMLER = {
  'ikon.svg': svg('0 0 1024 1024', yuvarlak(zemin(100, 100, 824, 185)) + isaret(false)),
  'ikon-kucuk.svg': svg('100 100 824 824', `<g clip-path="url(#kare)">${zemin(100, 100, 824, 185)}</g>` + isaret(true)),
  'ikon-tam.svg': svg('0 0 1024 1024', zemin(0, 0, 1024, 0) + isaret(false)),
};
const klasor = path.join(__dirname, '..', 'src', 'pwa');
for (const [ad, icerik] of Object.entries(SURUMLER)) {
  fs.writeFileSync(path.join(klasor, ad), icerik);
  console.log(`src/pwa/${ad} · ${icerik.length} bayt`);
}
