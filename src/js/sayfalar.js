'use strict';
// Sayfalar aracı: sayfaları sil, döndür, sürükleyerek sırala, boş sayfaları bul.
//
// Belge değişmez; yalnızca "düzen" değişir: b.duzen = [{k: kaynaktaki sayfa, r: ek dönüş}].
// Küçük resimler kaynak sayfa başına bir kez çizilir, dönüş CSS ile gösterilir (sayfa yeniden çizilmez).
// Görüntüle'ye geçerken ya da kaydederken düzen PDF'e uygulanır (belgeler.js → duzenHazir).
// İşaretler sayfasıyla birlikte taşınır ve döner. Her işlem geri alınabilir (işaretlerle ortak yığın).

// Kendi kapsamında: goruntule.js'teki aynı adlı yardımcılarla (kartHTML, panelCiz…) çakışmasın.
const Sayfalar = (() => {
const SY = {
  secili: new Set(),   // kaynak sayfa numaraları (k)
  son: null,           // Shift ile aralık seçimi için son tıklanan k
  bosGoster: false,    // "Boş görünüyor" etiketleri gösterilsin mi
  tarama: null,        // { i, n, dur } boş sayfa taraması sürerken
  surukle: null,       // sürüklenen k
  gozlemci: null,
  belgeId: null,
  oran: {},
};
const KART_W = 150, KART_H = 196;
const BOS_ESIK = 0.0005;  // koyu nokta oranı bunun altındaysa sayfa "boş görünüyor" (boş taramalar 0, tek satırlık sayfa ~0,0014)
const BOS_KENAR = 0.06;   // kenarlardan atlanan pay (tarayıcı gölgesi, zımba izi)

const kaynakDuzeni = (b) => JSON.parse(b.uygulanan); // b.pdf hangi düzene göre açıldı
const gorunenBoyut = (b, d) => { const s = b.kboyut[d.k]; return d.r % 180 ? { w: s.h, h: s.w } : s; };
const duzenlenemez = (b) => !b?.pdf && !b?.duzen || b.sifreli;

// ---- Çizim ----
function sayfalarCiz() {
  const b = Belgeler.etkin;
  Uygulama.duzen('noleft');
  const tb = $('#toolbar'), c = $('#center');
  if (b?.id !== SY.belgeId) { SY.secili.clear(); SY.son = null; SY.bosGoster = false; SY.tarama = null; SY.belgeId = b?.id ?? null; }
  if (!b) {
    tb.innerHTML = '<h1>Sayfalar</h1><span class="tspace"></span>';
    c.classList.remove('vsplit');
    c.innerHTML = `<div class="bos"><div class="ic">${ic('grid')}</div><b>Açık belge yok</b><span>Sayfalarını düzenlemek istediğiniz PDF dosyasını açın ya da bu pencereye sürükleyin.</span>
      <div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-act="dosyaAc">${ic('file')}Dosya aç</button><button class="btn" data-act="klasorAc">${ic('folder')}Klasör aç</button></div></div>`;
    $('#insp').innerHTML = '';
    Uygulama.durum('');
    return;
  }
  if (!b.pdf || !b.duzen) {
    tb.innerHTML = `<h1>Sayfalar</h1><span class="tsep"></span><span class="muted">${esc(b.ad)}</span><span class="tspace"></span>`;
    c.classList.add('vsplit');
    c.innerHTML = `<div class="vscroll"><div class="bos">${b.hata ? `<div class="ic hata">${ic('alert')}</div><b>${esc(b.hata)}</b>` : '<div class="spin"></div><b>Açılıyor…</b>'}<span>${esc(b.ad)}</span></div></div>${Goruntule.seritHTML()}`;
    Goruntule.Seritler.bagla();
    if (!b.hata) belgeYukle(b).then(() => { if (b === Belgeler.etkin && D.arac === 'sayfalar') Uygulama.ciz(); }).catch(() => { if (b === Belgeler.etkin) Uygulama.ciz(); });
    return;
  }
  // Seçimde artık belgede olmayan (silinmiş) sayfa kalmasın
  const varolan = new Set(b.duzen.map((d) => d.k));
  [...SY.secili].forEach((k) => { if (!varolan.has(k)) SY.secili.delete(k); });

  aracCubugu(b);
  const eski = c.querySelector('.pgrid')?.scrollTop || 0;
  c.classList.add('vsplit');
  c.innerHTML = `<div class="pgrid ${duzenlenemez(b) ? 'kilitli' : ''}" id="pgrid">${b.duzen.map((d, i) => kartHTML(b, d, i)).join('')}<div class="pcizgi"></div></div>${Goruntule.seritHTML()}`;
  const g = c.querySelector('.pgrid');
  g.scrollTop = eski;
  Goruntule.Seritler.bagla();
  resimleriGozle(b, g);
  surukleKur(b, g);
  panelCiz(b);
  durumCiz(b);
  Goruntule.altHizala();
}

function isaretSayilari(b) {
  const m = new Map();
  b.isaretler.forEach((a) => m.set(a.sayfa, (m.get(a.sayfa) || 0) + 1));
  return m;
}
function kartHTML(b, d, i, say = isaretSayilari(b)) {
  const n = say.get(i) || 0, sec = SY.secili.has(d.k), bos = SY.bosGoster && b.bos[d.k] === true;
  return `<div class="pkart ${sec ? 'sec' : ''} ${bos ? 'bosk' : ''}" data-pk="${d.k}" draggable="${duzenlenemez(b) ? 'false' : 'true'}" title="Sayfa ${i + 1}">
    <span class="pcb">${sec ? ic('check') : ''}</span>
    <div class="phov"><button data-sdon="${d.k}" title="Sağa döndür (R)">${ic('rotr')}</button><button class="del" data-ssil="${d.k}" title="Sil (Delete)">${ic('trash')}</button></div>
    <div class="pcer" style="${cerceveStil(b, d)}">${resimHTML(b, d)}</div>
    ${bos ? `<span class="pflag">${ic('alert')}Boş görünüyor</span>` : ''}
    <span class="plbl num">${i + 1}${d.r % 360 ? ` · ${d.r}°` : ''}${n ? `<i class="tnb" title="${n} işaret">${n}</i>` : ''}</span></div>`;
}
// Çerçeve görünen boyutta; resim kaynak boyutunda çizilip ortada döndürülür.
function olcu(b, d) {
  const g = gorunenBoyut(b, d), s = Math.min(KART_W / g.w, KART_H / g.h), k = b.kboyut[d.k];
  return { cw: Math.round(g.w * s), ch: Math.round(g.h * s), iw: Math.round(k.w * s), ih: Math.round(k.h * s) };
}
function cerceveStil(b, d) { const o = olcu(b, d); return `width:${o.cw}px;height:${o.ch}px`; }
function resimHTML(b, d) {
  const o = olcu(b, d), src = b.kres[d.k];
  return `<span class="pres" style="width:${o.iw}px;height:${o.ih}px;transform:translate(-50%,-50%) rotate(${d.r}deg)">${src ? `<img src="${src}" alt="">` : ''}</span>`;
}

// Kaynak sayfanın küçük resmi (kaynaktaki yönüyle). b.pdf hangi düzene göre açıldıysa oradan bulunur.
async function kaynakResmi(b, k) {
  if (b.kres[k]) return b.kres[k];
  let ud = kaynakDuzeni(b), j = ud.findIndex((d) => d.k === k);
  if (j < 0) { await duzenHazir(b); ud = kaynakDuzeni(b); j = ud.findIndex((d) => d.k === k); }
  const pdf = await belgeYukle(b), sayfa = await pdf.getPage(j + 1);
  const donus = (((sayfa.rotate - ud[j].r) % 360) + 360) % 360;
  b.kres[k] = await sayfaResmi(b, j, 150, donus);
  return b.kres[k];
}
function resimleriGozle(b, g) {
  SY.gozlemci?.disconnect();
  SY.gozlemci = new IntersectionObserver((gs) => {
    for (const x of gs) {
      if (!x.isIntersecting) continue;
      const k = +x.target.dataset.pk;
      SY.gozlemci.unobserve(x.target);
      if (b.kres[k]) continue;
      kuyruga(async () => {
        if (Belgeler.etkin !== b || D.arac !== 'sayfalar') return;
        await kaynakResmi(b, k);
        const r = $(`#pgrid .pkart[data-pk="${k}"] .pres`);
        if (r) r.innerHTML = `<img src="${b.kres[k]}" alt="">`;
      });
    }
  }, { root: g, rootMargin: '400px 0px' });
  $$('.pkart', g).forEach((el) => { if (!b.kres[+el.dataset.pk]) SY.gozlemci.observe(el); });
}

function aracCubugu(b) {
  const n = SY.secili.size, kilit = duzenlenemez(b), yok = !n || kilit ? 'disabled' : '';
  const tumu = n === b.duzen.length;
  // Geri al / yinele başlığın hemen yanında (önceden sağ uçta, "Görüntüle" düğmesiyle birlikte kopuk duruyordu).
  // Seçili sayfayı açmak sağ paneldeki Seçim bölümünde (Enter ya da çift tık da açar).
  $('#toolbar').innerHTML = `<h1>Sayfalar <small>${b.duzen.length} sayfa</small></h1>
    <button class="tb icon" data-sy="geri" ${b.geriAl.length ? '' : 'disabled'} title="Geri al (Ctrl+Z)">${ic('undo')}</button><button class="tb icon" data-sy="ileri" ${b.ileriAl.length ? '' : 'disabled'} title="Yinele (Ctrl+Y)">${ic('redo')}</button>
    <span class="tsep"></span>
    <button class="tb" data-sy="tumu">${tumu ? 'Seçimi kaldır' : 'Tümünü seç'}</button><span class="tsep"></span>
    <button class="tb icon" data-sy="sola" ${yok} title="Sola döndür (Shift+R)">${ic('rotl')}</button>
    <button class="tb" data-sy="saga" ${yok} title="Sağa döndür (R)">${ic('rotr')}Döndür</button>
    <button class="tb danger" data-sy="sil" ${yok} title="Seçili sayfaları sil (Delete)">${ic('trash')}Sil</button>
    <button class="tb" data-sy="ayriPdf" ${yok} title="Seçili sayfaları yeni bir PDF yapar; bu belge değişmez (E)">${ic('extract')}Ayrı PDF yap</button><span class="tsep"></span>
    <button class="tb ${SY.bosGoster ? 'on' : ''}" data-sy="bosBul" ${kilit || SY.tarama ? 'disabled' : ''} title="Boş görünen sayfaları bulur; siz onaylamadan silmez">${ic('spark')}Boş sayfaları bul</button>
    <span class="tspace"></span>`;
}

function panelCiz(b) {
  const P = $('#insp');
  const sira = b.duzen.map((d, i) => (SY.secili.has(d.k) ? i + 1 : null)).filter(Boolean);
  const bosK = bosSayfalar(b);
  let bosHTML = '';
  if (SY.tarama) bosHTML = `<div class="note info">${ic('spark')}<span><b>Sayfalar taranıyor… ${SY.tarama.i} / ${SY.tarama.n}</b><br><button class="btn sm" style="margin-top:8px" data-sy="durdur">Durdur</button></span></div>`;
  else if (SY.bosGoster && bosK.length) bosHTML = `<div class="note warn">${ic('alert')}<span><b>${bosK.length} boş sayfa bulundu:</b> sayfa ${bosK.map((x) => x.i + 1).join(', ')}. Çift taraflı taramada oluşmuş olabilir; silmeden önce bakın.
      <span class="row" style="gap:6px;margin-top:8px"><button class="btn sm" data-sy="bosSil">${ic('trash')}Boş sayfaları sil</button><button class="btn sm" data-sy="bosBirak">Bırak</button></span></span></div>`;
  else if (SY.bosGoster) bosHTML = `<div class="note ok">${ic('check')}<span><b>Boş sayfa bulunamadı.</b></span></div>`;
  const kbd = (k) => k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ');
  P.innerHTML = `<div class="itabs"><button class="on">${ic('grid')}Sayfalar</button></div><div class="scroll">
    ${b.sifreli ? `<div class="sect"><div class="note warn">${ic('lock')}<span><b>Şifreli PDF'te sayfa düzenlenemez.</b> Şifresiz bir kopyasıyla çalışın.</span></div></div>` : ''}
    <div class="sect"><h3>Seçim <small>${sira.length} sayfa</small></h3><div class="fname num">${sira.length ? sira.join(', ') : 'Seçili sayfa yok'}</div>
      ${sira.length ? `<div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" data-sy="goruntule" title="Görüntüle'de aç (Enter)">${ic('eye')}${sira.length === 1 ? 'Sayfayı aç' : 'İlk seçili sayfayı aç'}</button>
        ${duzenlenemez(b) ? '' : `<button class="btn sm" data-sy="ayriPdf" title="Seçili sayfalar yeni bir PDF olur (E)">${ic('extract')}Ayrı PDF yap</button><button class="btn sm" data-sy="bolde" title="Seçimi Böl aracında aralık olarak açar">${ic('split')}Böl'de aç</button>`}</div>` : ''}
      <div class="hint">Tıklayarak seçin; Shift ile aralık, Ctrl (Mac'te Cmd) ile tek tek ekleyin. Sürükleyerek sırayı değiştirin.</div></div>
    ${bosHTML ? `<div class="sect">${bosHTML}</div>` : ''}
    <div class="sect"><h3>Kısayollar</h3><dl class="kv ksy">
      <dt>Sağa / sola döndür</dt><dd>${kbd('R')} ${kbd('Shift R')}</dd><dt>Sil</dt><dd>${kbd('Delete')}</dd>
      <dt>Geri al / yinele</dt><dd>${kbd('Ctrl Z')} ${kbd('Ctrl Y')}</dd><dt>Tümünü seç</dt><dd>${kbd('Ctrl A')}</dd><dt>Sayfayı aç</dt><dd>${kbd('Enter')}</dd><dt>Ayrı PDF yap</dt><dd>${kbd('E')}</dd></dl></div>
  </div><div class="foot"><div class="meta"><span>Sayfa düzeni</span><b>${duzenDuz(b) ? 'İlk hâliyle' : 'Değişti'}</b></div>${Isaret.panelAlt(b)}</div>`;
}
function durumCiz(b) {
  Uygulama.durum(`<span><b>${esc(b.ad)}</b></span><span><b class="num">${b.duzen.length}</b> sayfa</span><span><b class="num">${SY.secili.size}</b> seçili</span>${b.degisti ? '<span class="mod"><i></i>Kaydedilmemiş değişiklik</span>' : ''}`);
}
// Grid'i baştan çizmeden seçim, araç çubuğu, panel ve durum güncellenir
function hafifYenile(b = Belgeler.etkin) {
  $$('#pgrid .pkart').forEach((el) => {
    const sec = SY.secili.has(+el.dataset.pk);
    el.classList.toggle('sec', sec);
    el.querySelector('.pcb').innerHTML = sec ? ic('check') : '';
  });
  aracCubugu(b); panelCiz(b); durumCiz(b); Goruntule.Seritler.kartYenile(b); Goruntule.altHizala(); cerceveCiz();
}

// ---- İşlemler ----
function degisti(b, mesaj) {
  b.degisti = true;
  Isaret.I.secili = null;
  if (mesaj) bildirim(mesaj, { geriAl: () => Isaret.geriAl(b) });
}

// İşareti sayfasıyla birlikte döndürür. W, H: dönmeden önceki sayfa boyutu (sayfa birimi).
function isaretDondur(a, aci, W, H) {
  const p = aci === 90 ? ([x, y]) => [H - y, x] : ([x, y]) => [y, W - x];
  const r = aci === 90 ? ([x, y, w, h]) => [H - y - h, x, h, w] : ([x, y, w, h]) => [y, W - x - w, h, w];
  if (a.rects) a.rects = a.rects.map(r);
  if (a.yol) a.yol = a.yol.map(p);
  if (a.tur === 'not') { const m = p([a.x + 8, a.y + 8]); a.x = m[0] - 8; a.y = m[1] - 8; }
  else if (a.x != null) [a.x, a.y] = p([a.x, a.y]);
}

function dondur(ks, aci) {
  const b = Belgeler.etkin;
  if (duzenlenemez(b) || !ks.length) return;
  Isaret.kayitNoktasi(b);
  b.duzen.forEach((d, i) => {
    if (!ks.includes(d.k)) return;
    for (let t = 0; t < (aci === 180 ? 2 : 1); t++) {
      const { w, h } = gorunenBoyut(b, d), adim = aci === -90 ? -90 : 90;
      b.isaretler.filter((a) => a.sayfa === i).forEach((a) => isaretDondur(a, adim, w, h));
      d.r = (((d.r + adim) % 360) + 360) % 360;
    }
  });
  degisti(b);
  // Kartlar yerinde döner (yumuşak geçiş); grid baştan çizilmez
  const say = isaretSayilari(b);
  b.duzen.forEach((d, i) => {
    if (!ks.includes(d.k)) return;
    const el = $(`#pgrid .pkart[data-pk="${d.k}"]`);
    if (!el) return;
    const o = olcu(b, d), cer = el.querySelector('.pcer'), res = el.querySelector('.pres');
    cer.style.width = o.cw + 'px'; cer.style.height = o.ch + 'px';
    // Resim de yeni ölçüye küçülür/büyür: yan dönen sayfa kartın dışına taşmaz
    res.style.width = o.iw + 'px'; res.style.height = o.ih + 'px';
    const onceki = res.dataset.aci != null ? +res.dataset.aci : (d.r - (aci === -90 ? -90 : 90) + 360) % 360;
    const yeni = onceki + (aci === -90 ? -90 : 90) * (aci === 180 ? 2 : 1); // sürekli artan açı: hep kısa yoldan döner
    res.dataset.aci = yeni;
    res.style.transform = `translate(-50%,-50%) rotate(${yeni}deg)`;
    const n = say.get(i) || 0;
    el.querySelector('.plbl').innerHTML = `${i + 1}${d.r ? ` · ${d.r}°` : ''}${n ? `<i class="tnb" title="${n} işaret">${n}</i>` : ''}`;
  });
  hafifYenile(b);
}

// Sayfaları yeni düzene geçirir; işaretlerin sayfa numaraları yeni sıraya göre güncellenir, silinen sayfanınkiler gider.
function duzeneGec(b, yeni) {
  const yer = new Map(yeni.map((d, i) => [d.k, i]));
  b.isaretler = b.isaretler.filter((a) => {
    const k = b.duzen[a.sayfa]?.k;
    if (!yer.has(k)) return false;
    a.sayfa = yer.get(k);
    return true;
  });
  b.duzen = yeni;
}

async function sil(ks) {
  const b = Belgeler.etkin;
  if (duzenlenemez(b) || !ks.length) return;
  if (ks.length >= b.duzen.length) return bildirim('En az bir sayfa kalmalı. Bütün sayfaları silemezsiniz.', { tur: 'bilgi' });
  const silinen = new Set(ks);
  const isaretli = b.isaretler.filter((a) => silinen.has(b.duzen[a.sayfa]?.k));
  if (isaretli.length) {
    const sayfaNo = [...new Set(isaretli.map((a) => a.sayfa + 1))].sort((x, y) => x - y);
    const ok = await pencere({
      baslik: 'İşaretli sayfa silinecek',
      icerik: `<p>${sayfaNo.length === 1 ? `Sayfa ${sayfaNo[0]}'te` : `Sayfa ${sayfaNo.join(', ')}'te`} <b>${isaretli.length} işaret</b> var. Sayfayla birlikte silinecek.</p><p class="hint">Geri al ile ikisini birlikte geri getirebilirsiniz.</p>`,
      dugmeler: [{ yazi: 'Vazgeç', deger: false }, { yazi: 'Sayfayı ve işaretleri sil', tehlike: true, birincil: true, deger: true }],
    });
    if (!ok) return;
  }
  Isaret.kayitNoktasi(b);
  duzeneGec(b, b.duzen.filter((d) => !silinen.has(d.k)));
  ks.forEach((k) => SY.secili.delete(k));
  degisti(b, `${ks.length} sayfa silindi`);
  sayfalarCiz(); cerceveCiz();
}

// ks sayfalarını, şimdiki sıradaki "hedef" konumunun önüne taşır (seçili sayfalar birlikte ve kendi sıralarıyla).
function tasi(ks, hedef) {
  const b = Belgeler.etkin;
  if (duzenlenemez(b) || !ks.length) return;
  const set = new Set(ks);
  const giden = b.duzen.filter((d) => set.has(d.k));
  const kalan = b.duzen.filter((d) => !set.has(d.k));
  const yer = b.duzen.slice(0, hedef).filter((d) => !set.has(d.k)).length;
  const yeni = [...kalan.slice(0, yer), ...giden, ...kalan.slice(yer)];
  if (yeni.every((d, i) => d === b.duzen[i])) return;
  Isaret.kayitNoktasi(b);
  duzeneGec(b, yeni);
  degisti(b);
  sayfalarCiz(); cerceveCiz();
}

// ---- Boş sayfa bulma ----
function bosSayfalar(b) { return b.duzen.map((d, i) => ({ k: d.k, i })).filter((x) => b.bos[x.k] === true); }

// Sayfa boş mu? Yazı katmanında karakter varsa boş değildir. Yoksa sayfa küçük çizilir, kenarlar atlanır,
// zeminden belirgin koyu noktalar sayılır (tek başına duran tarama tozu sayılmaz). Arkadan geçen soluk
// yazı zeminden yeterince koyu olmadığı için sayılmaz.
async function bosMu(b, k) {
  if (b.bos[k] != null) return b.bos[k];
  let ud = kaynakDuzeni(b), j = ud.findIndex((d) => d.k === k);
  if (j < 0) { await duzenHazir(b); ud = kaynakDuzeni(b); j = ud.findIndex((d) => d.k === k); }
  const pdf = await belgeYukle(b), sayfa = await pdf.getPage(j + 1);
  const tc = await sayfa.getTextContent();
  if (tc.items.some((x) => /\S/.test(x.str || ''))) return (b.bos[k] = false);
  const v1 = sayfa.getViewport({ scale: 1 }), vp = sayfa.getViewport({ scale: 160 / v1.width });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await sayfa.render({ canvasContext: ctx, viewport: vp }).promise;
  const W = c.width, H = c.height, d = ctx.getImageData(0, 0, W, H).data;
  const mx = Math.round(W * BOS_KENAR), my = Math.round(H * BOS_KENAR);
  const lum = new Float32Array(W * H);
  for (let p = 0, q = 0; p < d.length; p += 4, q++) lum[q] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  const ic = [];
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) ic.push(lum[y * W + x]);
  const zemin = Float32Array.from(ic).sort()[Math.floor(ic.length / 2)];
  const koyu = (x, y) => lum[y * W + x] < zemin - 60;
  let say = 0;
  for (let y = my; y < H - my; y++) {
    for (let x = mx; x < W - mx; x++) {
      if (!koyu(x, y)) continue;
      let komsu = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && koyu(x + dx, y + dy)) komsu++;
      if (komsu >= 2) say++;
    }
  }
  SY.oran[b.id + ':' + k] = say / ic.length; // denetim ve test için
  return (b.bos[k] = say / ic.length < BOS_ESIK);
}

async function bosBul() {
  const b = Belgeler.etkin;
  if (duzenlenemez(b) || SY.tarama) return;
  SY.tarama = { i: 0, n: b.duzen.length, dur: false };
  SY.bosGoster = false;
  hafifYenile(b);
  const sira = b.duzen.map((d) => d.k);
  for (const k of sira) {
    if (SY.tarama.dur || Belgeler.etkin !== b) break;
    try { await bosMu(b, k); } catch (e) { console.warn('Boş sayfa denetimi', k, e); }
    SY.tarama.i++;
    if (D.arac === 'sayfalar' && Belgeler.etkin === b) panelCiz(b);
  }
  const durdu = SY.tarama.dur;
  SY.tarama = null;
  if (Belgeler.etkin !== b) return;
  SY.bosGoster = true;
  const bos = bosSayfalar(b);
  SY.secili = new Set(bos.map((x) => x.k));
  if (D.arac === 'sayfalar') sayfalarCiz();
  bildirim(durdu ? 'Tarama durduruldu' : bos.length ? `${bos.length} boş sayfa bulundu` : 'Boş sayfa bulunamadı', { tur: 'bilgi' });
}

// ---- Seçim ve olaylar ----
function kartTikla(e, k) {
  const b = Belgeler.etkin, sira = b.duzen.map((d) => d.k);
  if (e.shiftKey && SY.son != null && sira.includes(SY.son)) {
    const [a, z] = [sira.indexOf(SY.son), sira.indexOf(k)].sort((x, y) => x - y);
    if (!(e.ctrlKey || e.metaKey)) SY.secili.clear();
    sira.slice(a, z + 1).forEach((x) => SY.secili.add(x));
  } else if (e.ctrlKey || e.metaKey) {
    SY.secili.has(k) ? SY.secili.delete(k) : SY.secili.add(k);
    SY.son = k;
  } else {
    SY.secili = new Set([k]);
    SY.son = k;
  }
  hafifYenile(b);
}
function goruntuledeAc(k) {
  const b = Belgeler.etkin;
  const i = b.duzen.findIndex((d) => d.k === k);
  D.arac = 'goruntule';
  G.sayfa = Math.max(0, i);
  Uygulama.ciz();
  setTimeout(() => Goruntule.sayfayaGit(G.sayfa, false), 60);
}
const seciliSirali = (b) => b.duzen.filter((d) => SY.secili.has(d.k)).map((d) => d.k);
// Seçili sayfaların görünen sıradaki yerleri (0 tabanlı, belgedeki sırayla; seçim sırası önemsiz)
const seciliYerler = (b) => b.duzen.map((d, i) => (SY.secili.has(d.k) ? i : -1)).filter((i) => i >= 0);

// Seçili sayfalar yeni bir PDF olur (Böl aracının bölme çekirdeğiyle); bu belge değişmez
function ayriPdf() {
  const b = Belgeler.etkin;
  if (!b?.duzen) return;
  if (duzenlenemez(b)) return bildirim('Şifreli PDF’ten sayfa alınamaz. Şifresiz bir kopyasıyla çalışın.', { tur: 'hata' });
  return Bol.ayriPdfKaydet(b, seciliYerler(b));
}

const SY_EYLEM = {
  tumu: () => { const b = Belgeler.etkin; SY.secili = SY.secili.size === b.duzen.length ? new Set() : new Set(b.duzen.map((d) => d.k)); hafifYenile(b); },
  saga: () => dondur(seciliSirali(Belgeler.etkin), 90),
  sola: () => dondur(seciliSirali(Belgeler.etkin), -90),
  sil: () => sil(seciliSirali(Belgeler.etkin)),
  bosBul, durdur: () => { if (SY.tarama) SY.tarama.dur = true; },
  bosSil: () => sil(bosSayfalar(Belgeler.etkin).map((x) => x.k)).then(() => { SY.bosGoster = false; if (D.arac === 'sayfalar') sayfalarCiz(); }),
  bosBirak: () => { SY.bosGoster = false; SY.secili.clear(); sayfalarCiz(); },
  geri: () => Isaret.geriAl(), ileri: () => Isaret.ileriAl(),
  goruntule: () => { const b = Belgeler.etkin; goruntuledeAc(seciliSirali(b)[0] ?? b.duzen[0].k); },
  ayriPdf, bolde: () => Bol.ac({ yontem: 'aralik', aralik: Bol.secimdenAralik(seciliYerler(Belgeler.etkin)) }),
};

function olaylariKur() {
  document.addEventListener('click', (e) => {
    if (D.arac !== 'sayfalar' || e.target.closest('.modal')) return;
    const t = e.target.closest('[data-sy],[data-sdon],[data-ssil],.pkart,#pgrid');
    if (!t) return;
    if (t.dataset.sy) { if (!t.disabled) SY_EYLEM[t.dataset.sy]?.(); return; }
    if (t.dataset.sdon) { e.stopPropagation(); return dondur([+t.dataset.sdon], 90); }
    if (t.dataset.ssil) { e.stopPropagation(); return sil([+t.dataset.ssil]); }
    if (t.classList.contains('pkart')) return kartTikla(e, +t.dataset.pk);
    if (t.id === 'pgrid' && SY.secili.size) { SY.secili.clear(); hafifYenile(); } // boş yere tıklandı
  });
  document.addEventListener('dblclick', (e) => {
    const k = e.target.closest('#pgrid .pkart')?.dataset.pk;
    if (k != null && !e.target.closest('.phov')) goruntuledeAc(+k);
  });
}

// Uygulama kısayolları (Sayfalar ekranındayken)
function tus(e) {
  const b = Belgeler.etkin, ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (!b?.duzen) return;
  if (ctrl && k === 's') { e.preventDefault(); return Isaret.isaretleriKaydet(); }
  if (ctrl && k === 'z') { e.preventDefault(); return e.shiftKey ? Isaret.ileriAl() : Isaret.geriAl(); }
  if (ctrl && k === 'y') { e.preventDefault(); return Isaret.ileriAl(); }
  if (ctrl && k === 'a') { e.preventDefault(); SY.secili = new Set(b.duzen.map((d) => d.k)); return hafifYenile(b); }
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); return Goruntule.dosyaDegistir(1); }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return Goruntule.dosyaDegistir(-1); }
  if (ctrl || e.altKey) return;
  if (k === 'r') { e.preventDefault(); return dondur(seciliSirali(b), e.shiftKey ? -90 : 90); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return sil(seciliSirali(b)); }
  if (e.key === 'Enter' && SY.secili.size) { e.preventDefault(); return goruntuledeAc(seciliSirali(b)[0]); }
  if (k === 'e' && SY.secili.size) { e.preventDefault(); return ayriPdf(); }
  if (e.key === 'Escape') { SY.secili.clear(); SY.bosGoster = false; return sayfalarCiz(); }
}

// ---- Sürükle-bırak ----
function surukleKur(b, g) {
  const cizgi = g.querySelector('.pcizgi');
  let hedef = null;
  const konumBul = (e) => {
    const kartlar = $$('.pkart', g);
    let en = null, enUzak = Infinity;
    kartlar.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
      const dy = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      const u = dy * 3 + dx; // aynı satır öncelikli
      if (u < enUzak) { enUzak = u; en = { el, i, r }; }
    });
    if (!en) return null;
    const sonra = e.clientX > en.r.left + en.r.width / 2;
    return { konum: en.i + (sonra ? 1 : 0), el: en.el, sonra };
  };
  g.addEventListener('dragstart', (e) => {
    const el = e.target.closest('.pkart');
    if (!el || duzenlenemez(b)) return;
    const k = +el.dataset.pk;
    if (!SY.secili.has(k)) { SY.secili = new Set([k]); SY.son = k; hafifYenile(b); }
    SY.surukle = k;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'evrak-sayfa');
    requestAnimationFrame(() => $$('.pkart.sec', g).forEach((x) => x.classList.add('tasiniyor')));
  });
  g.addEventListener('dragover', (e) => {
    if (SY.surukle == null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const gr = g.getBoundingClientRect();
    if (e.clientY < gr.top + 50) g.scrollTop -= 14; else if (e.clientY > gr.bottom - 50) g.scrollTop += 14;
    hedef = konumBul(e);
    if (!hedef) return;
    const r = hedef.el.getBoundingClientRect();
    const x = (hedef.sonra ? r.right + 6 : r.left - 8) - gr.left + g.scrollLeft;
    cizgi.style.cssText = `display:block;left:${x}px;top:${r.top - gr.top + g.scrollTop + 4}px;height:${r.height - 8}px`;
  });
  g.addEventListener('drop', (e) => {
    if (SY.surukle == null) return;
    e.preventDefault();
    const ks = seciliSirali(b);
    SY.surukle = null; cizgi.style.display = 'none';
    if (hedef) tasi(ks, hedef.konum);
  });
  g.addEventListener('dragend', () => { SY.surukle = null; cizgi.style.display = 'none'; $$('.tasiniyor', g).forEach((x) => x.classList.remove('tasiniyor')); });
}

return { ciz: sayfalarCiz, olaylariKur, tus, bosBul, bosMu, dondur, sil, tasi, ayriPdf, kaynakResmi, SY };
})();
