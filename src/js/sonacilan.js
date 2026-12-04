'use strict';
// Son açılan dosyalar: Başlangıç'taki "Son çalışılan dosyalar" listesi.
// VARSAYILAN KAPALI (Ayarlar'dan açılır): ortak ofis bilgisayarında başkası listeyi görmesin.
// Açıkken yalnızca dosyanın adı, boyutu ve tarayıcının verdiği erişim tutamacı bu bilgisayarda, tarayıcının
// deposunda (IndexedDB, "evrak-masasi") tutulur. Dosyanın içeriği saklanmaz. Program diske kendiliğinden yazamaz.
// Tıklanınca tarayıcı bir kez "bu dosyayı görüntülesin mi?" diye sorar (tarayıcının kuralı).

const Son = (() => {
const EN_FAZLA = { dosya: 10, klasor: 3 };
let liste = [];            // bellekteki kopya (Başlangıç'ı beklemeden çizmek için)
const acik = () => depo.al('sonAcilan', false) && 'indexedDB' in window;

let dbSoz = null;
function db() {
  dbSoz ??= new Promise((coz, red) => {
    const r = indexedDB.open('evrak-masasi', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('son', { keyPath: 'anahtar' });
    r.onsuccess = () => coz(r.result);
    r.onerror = () => red(r.error);
  });
  return dbSoz;
}
async function islem(mod, fn) {
  const d = await db();
  return new Promise((coz, red) => {
    const tx = d.transaction('son', mod), st = tx.objectStore('son');
    const r = fn(st);
    tx.oncomplete = () => coz(r?.result);
    tx.onerror = () => red(tx.error);
  });
}

async function yukle() {
  if (!acik()) { liste = []; return liste; }
  try { liste = ((await islem('readonly', (st) => st.getAll())) || []).sort((a, b) => b.zaman - a.zaman); }
  catch (e) { console.warn('Son açılanlar okunamadı', e); liste = []; }
  return liste;
}

// Yazan işlemler sırayla çalışır: dosya hızlı yüklenince "sayfa sayısı" güncellemesi kayıttan önce gelmesin
let sira = Promise.resolve();
const sirala = (fn) => (sira = sira.then(fn, fn));

// kayit: { tur: 'dosya'|'klasor', ad, boyut?, sayfa?, tutamac }
function ekle(kayit) {
  if (!acik() || !kayit.tutamac) return Promise.resolve();
  return sirala(() => ekleSirada(kayit));
}
async function ekleSirada(kayit) {
  const anahtar = kayit.tur + ':' + kayit.ad + (kayit.tur === 'dosya' ? ':' + kayit.boyut : '');
  try {
    const eski = liste.find((x) => x.anahtar === anahtar);
    await islem('readwrite', (st) => st.put({ ...eski, ...kayit, anahtar, zaman: Date.now() }));
    await yukle();
    // Sınır: en yeni 10 dosya ve 3 klasör kalır
    const fazla = ['dosya', 'klasor'].flatMap((t) => liste.filter((x) => x.tur === t).slice(EN_FAZLA[t]));
    if (fazla.length) { await islem('readwrite', (st) => fazla.forEach((x) => st.delete(x.anahtar))); await yukle(); }
    if (D.arac === 'giris') Uygulama.ciz();
  } catch (e) { console.warn('Son açılanlara eklenemedi', e); }
}
function guncelle(tutamac, alanlar) {
  if (!acik() || !tutamac) return Promise.resolve();
  return sirala(() => guncelleSirada(tutamac, alanlar));
}
async function guncelleSirada(tutamac, alanlar) {
  for (const x of liste) {
    if (x.tur !== 'dosya' || !(await x.tutamac.isSameEntry?.(tutamac).catch(() => false))) continue;
    Object.assign(x, alanlar);
    await islem('readwrite', (st) => st.put(x)).catch(() => {});
  }
}
async function sil(anahtar) { await islem('readwrite', (st) => st.delete(anahtar)).catch(() => {}); await yukle(); }
async function temizle() {
  try { await islem('readwrite', (st) => st.clear()); } catch { /* depo yok */ }
  liste = [];
}

async function izinAl(h) {
  const s = { mode: 'read' };
  if ((await h.queryPermission?.(s)) === 'granted') return true;
  return (await h.requestPermission?.(s)) === 'granted';
}
async function ac(anahtar) {
  const x = liste.find((k) => k.anahtar === anahtar);
  if (!x) return;
  try {
    if (!(await izinAl(x.tutamac))) return bildirim('Dosyaya erişim izni verilmedi.', { tur: 'bilgi' });
    if (x.tur === 'klasor') {
      const dosyalar = await tutamacOku(x.tutamac, x.tutamac.name + '/');
      await dosyalariEkle(dosyalar, { klasor: x.tutamac.name, degistir: true, klasorTutamac: x.tutamac });
    } else {
      const f = await x.tutamac.getFile();
      f._tutamac = x.tutamac;
      await dosyalariEkle([f]);
    }
  } catch (e) {
    console.warn(e);
    if (e?.name === 'NotFoundError' || e?.name === 'NotReadableError') {
      await sil(anahtar);
      bildirim(`“${x.ad}” bulunamadı (taşınmış ya da silinmiş olabilir); listeden kaldırıldı.`, { tur: 'bilgi' });
      if (D.arac === 'giris') Uygulama.ciz();
    } else bildirim('Açılamadı: ' + (e.message || e), { tur: 'hata' });
  }
}

const gunYaz = (ms) => {
  const d = new Date(ms), b = new Date(), p = (n) => String(n).padStart(2, '0');
  const saat = `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (d.toDateString() === b.toDateString()) return 'Bugün ' + saat;
  b.setDate(b.getDate() - 1);
  if (d.toDateString() === b.toDateString()) return 'Dün ' + saat;
  return kisaZaman(ms);
};
function kartHTML() {
  if (!acik()) return '';
  return `<div class="card sonkart"><h4>Son çalışılan dosyalar ${liste.length ? `<button class="lnk" data-act="sonTemizle" title="Listeyi temizle">Temizle</button>` : ''}</h4>
    ${liste.length ? `<table class="recent">${liste.map((x) => `<tr data-son="${esc(x.anahtar)}" class="tikla" title="${esc(x.ad)}"><td><div class="fi ${x.tur}">${ic(x.tur === 'klasor' ? 'folder' : 'file')}<b class="ad">${esc(x.ad)}</b></div></td>
      <td class="m">${x.tur === 'klasor' ? 'klasör' : `${x.sayfa ? x.sayfa + ' sayfa · ' : ''}${boyutYaz(x.boyut)}`}</td><td class="m">${gunYaz(x.zaman)}</td></tr>`).join('')}</table>`
      : '<p class="hint" style="padding:0 16px 16px;margin:0">Açtığınız dosya ve klasörler burada listelenir. Tıklayınca tarayıcı bir kez izin ister.</p>'}</div>`;
}

return { acik, yukle, ekle, guncelle, sil, temizle, ac, kartHTML, get liste() { return liste; } };
})();
