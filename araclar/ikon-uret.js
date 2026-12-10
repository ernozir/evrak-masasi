// src/pwa/ikon*.svg'den uygulama simgelerini üretir (PNG). Logo değişince bir kez çalıştırılır:
//   node araclar/logo.js && CHR=<Chrome for Testing> PW=<playwright-core> node araclar/ikon-uret.js
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW);
const KLASOR = path.join(__dirname, '..', 'src', 'pwa');
const oku = (f) => fs.readFileSync(path.join(KLASOR, f), 'utf8');

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHR });
  const uret = async (ad, boy, svg) => {
    const p = await b.newPage({ viewport: { width: boy, height: boy } }); // her simge için temiz sayfa
    await p.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${boy}px;height:${boy}px}</style>${svg}`);
    await p.screenshot({ path: path.join(KLASOR, ad), omitBackground: true });
    await p.close();
    console.log(ad);
  };
  // "any": macOS ızgarasındaki yuvarlak kare (kenar boşluğu ve gölgeyle)
  for (const boy of [192, 512]) await uret(`ikon-${boy}.png`, boy, oku('ikon.svg'));
  // iOS ve Android ("maskable") köşeleri kendisi keser: tam kare zemin, işaret güvenli alanda
  await uret('apple-touch-icon.png', 180, oku('ikon-tam.svg'));
  await uret('ikon-maskable-512.png', 512, oku('ikon-tam.svg'));
  await b.close();
})();
