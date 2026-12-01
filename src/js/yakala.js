'use strict';
// Alan yakala (Görüntüle): sayfada bir alan çizilir → panoya resim olarak kopyalanır ya da PNG kaydedilir.
// Ekran görüntüsü değildir: seçilen alan sayfadan yüksek çözünürlükle yeniden çizilir (yakınlaştırmadan
// bağımsız, net). Sayfadaki işaretler (vurgu, not, kalem…) resme dahildir. Her şey bu bilgisayarda yapılır.

const Yakala = (() => {
  const OLCEK = 3;          // ~216 dpi: WhatsApp, e-posta ve Word için yeterince net
  let etkin = null;         // { b, i, r: [x, y, w, h] sayfa birimi, kutu, menu }

  function kapat() {
    if (!etkin) return;
    etkin.kutu?.remove(); etkin.menu?.remove();
    etkin = null;
    removeEventListener('keydown', tus, true);
  }

  function basla(b, el, i, P, e) {
    e.preventDefault();
    kapat();
    const [x0, y0] = P(e);
    const s = el.getBoundingClientRect().width / b.boyutlar[i].w;
    const kutu = document.createElement('div');
    kutu.className = 'ykutu';
    el.appendChild(kutu);
    let r = [x0, y0, 0, 0];
    const ciz = () => Object.assign(kutu.style, { left: r[0] * s + 'px', top: r[1] * s + 'px', width: r[2] * s + 'px', height: r[3] * s + 'px' });
    const mv = (ev) => { const [x, y] = P(ev); r = [Math.min(x0, x), Math.min(y0, y), Math.abs(x - x0), Math.abs(y - y0)]; ciz(); };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      if (r[2] < 6 || r[3] < 6) { kutu.remove(); return; }
      etkin = { b, i, r, kutu };
      menuGoster();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  function menuGoster() {
    const q = etkin.kutu.getBoundingClientRect();
    const m = document.createElement('div');
    m.className = 'ymenu';
    m.innerHTML = `<button class="btn primary sm" data-y="kopyala" title="Panoya kopyala (Ctrl+C / Enter)">${ic('copy')}Kopyala</button>
      <button class="btn sm" data-y="kaydet" title="PNG olarak kaydet">${ic('save')}Kaydet</button>
      <button class="tb icon" data-y="kapat" title="Vazgeç (Esc)">${ic('x')}</button>`;
    document.body.appendChild(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    const left = Math.min(innerWidth - w - 8, Math.max(8, q.right - w));
    const top = q.bottom + h + 12 < innerHeight ? q.bottom + 8 : Math.max(8, q.top - h - 8);
    Object.assign(m.style, { left: left + 'px', top: top + 'px' });
    m.addEventListener('pointerdown', (e) => e.stopPropagation());
    m.addEventListener('click', (e) => {
      const k = e.target.closest('[data-y]')?.dataset.y;
      if (k === 'kopyala') kopyala(); else if (k === 'kaydet') kaydet(); else if (k === 'kapat') kapat();
    });
    etkin.menu = m;
    addEventListener('keydown', tus, true);
  }

  function tus(e) {
    if (!etkin) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); kapat(); }
    else if (e.key === 'Enter' || (ctrl && e.key.toLowerCase() === 'c')) { e.preventDefault(); e.stopPropagation(); kopyala(); }
  }

  // Seçilen alanın PNG'si. Sayfada işaret varsa işaretler sayfaya gömülmüş geçici bir kopyadan çizilir.
  async function resim({ b, i, r }) {
    let pdf = b.pdf, gecici = null;
    if (b.isaretler.some((a) => a.sayfa === i)) {
      const bytes = await Isaret.gomuluBaytlar(b);
      gecici = pdf = await Motor.ac(bytes, () => null);
    }
    try {
      const sayfa = await pdf.getPage(i + 1), vp = sayfa.getViewport({ scale: OLCEK });
      const tam = document.createElement('canvas');
      tam.width = Math.ceil(vp.width); tam.height = Math.ceil(vp.height);
      const tx = tam.getContext('2d'); tx.fillStyle = '#fff'; tx.fillRect(0, 0, tam.width, tam.height);
      await sayfa.render({ canvasContext: tx, viewport: vp }).promise;
      const [x, y, w, h] = r.map((v) => Math.round(v * OLCEK));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.min(w, tam.width - x)); c.height = Math.max(1, Math.min(h, tam.height - y));
      c.getContext('2d').drawImage(tam, x, y, c.width, c.height, 0, 0, c.width, c.height);
      return await new Promise((coz) => c.toBlob(coz, 'image/png'));
    } finally { if (gecici) Motor.birak(gecici); }
  }

  async function kopyala() {
    if (!etkin) return;
    const is = etkin;
    try {
      // Resim hazırlanırken tıklamanın izni kaybolmasın diye panoya söz (Promise) verilir
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': resim(is) })]);
      kapat();
      bildirim('Panoya kopyalandı. WhatsApp, e-posta ya da Word\'e yapıştırabilirsiniz.');
    } catch (e) {
      console.warn('Panoya kopyalanamadı', e);
      bildirim('Panoya kopyalanamadı. Kaydet ile PNG dosyası olarak kaydedebilirsiniz.', { tur: 'hata' });
    }
  }

  async function kaydet() {
    if (!etkin) return;
    const is = etkin;
    Uygulama.mesgul('Resim hazırlanıyor…');
    let blob;
    try { blob = await resim(is); } finally { Uygulama.mesgul(false); }
    kapat();
    const ad = `${is.b.ad.replace(/\.pdf$/i, '')}_s${is.i + 1}_alan.png`;
    const sonuc = await dosyaKaydet(blob, ad, 'png');
    if (sonuc) bildirim(`Kaydedildi: ${sonuc}`);
  }

  // Sayfa kayınca ya da başka yere tıklanınca menü kapanır
  addEventListener('pointerdown', (e) => { if (etkin && !e.target.closest('.ymenu')) kapat(); }, true);
  document.addEventListener('scroll', () => kapat(), true);

  return { basla, kapat, resim, get etkin() { return etkin; } };
})();
