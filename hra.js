import { FILMY } from './filmy.js';
import { MODELY, Chyba, vymysliOtazku, vyzkousej } from './ai.js';
import { vyrobKolo, vyzkousejYoutube } from './generuj.js';
import { odpovedJeVNazvu, kliceFilmu } from './text.js';
import { odemkniZvuk, zvukOdpoctu, pustHudbu, ztlumHudbu } from './zvuk.js';

const CEKANI_NA_AI = 12000; // pak nastoupí archiv; s načtením videa to dá zhruba 15 s
const CEKANI_NA_VIDEO = 12000;
const CEKANI_NA_OTAZKU = 8000;

const $ = (id) => document.getElementById(id);

/* ---------- Úložiště (může být v prohlížeči zakázané) ---------- */
const uloz = (kde, klic, hodnota) => { try { hodnota == null ? kde().removeItem(klic) : kde().setItem(klic, JSON.stringify(hodnota)); } catch { /* bez úložiště hra funguje dál */ } };
const nacti = (kde, klic) => { try { return JSON.parse(kde().getItem(klic)); } catch { return null; } };
const trvale = () => localStorage;
const docasne = () => sessionStorage;

/* ---------- Výběr filmů ---------- */
function zamichej(pole) {
  const p = [...pole];
  for (let i = p.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

/* ---------- Archiv: filmy z repozitáře a filmy, které hráč nechal vygenerovat ---------- */
const VLASTNI = 'videostop-archiv';
const vlastniFilmy = () => nacti(trvale, VLASTNI) || [];

function pridejDoArchivu(film) {
  const { hotova, navrhy, ...f } = film;
  if (!hotova) return;
  const klice = kliceFilmu(f);
  const jeZnamy = [...FILMY, ...vlastniFilmy()].some((x) => x.kat === f.kat && kliceFilmu(x).some((k) => klice.includes(k)));
  if (!jeZnamy) uloz(trvale, VLASTNI, [...vlastniFilmy(), { ...f, otazky: [[hotova.otazka, hotova.odpoved]] }]);
}

const zArchivu = (kat, odRoku) => [...FILMY, ...vlastniFilmy()].filter((f) => f.kat === kat && f.rok >= odRoku);

// Nejdřív filmy, které se dlouho nehrály, aby další hra byla jiná.
function poradiFilmu(kat, odRoku) {
  const hrane = nacti(trvale, `videostop-hrane-${kat}`) || [];
  const vse = zamichej(zArchivu(kat, odRoku));
  const nove = vse.filter((f) => !hrane.includes(f.id));
  const stare = hrane.map((id) => vse.find((f) => f.id === id)).filter(Boolean);
  return [...nove, ...stare];
}

const klicGenerovanych = (kat) => `videostop-generovane-${kat}`;

function zapisHrany(film) {
  if (film.hotova) {
    pridejDoArchivu(film);
    const nazvy = nacti(trvale, klicGenerovanych(film.kat)) || [];
    uloz(trvale, klicGenerovanych(film.kat), [...nazvy, film.nazev].slice(-150));
  }
  const klic = `videostop-hrane-${film.kat}`;
  const hrane = (nacti(trvale, klic) || []).filter((id) => id !== film.id);
  uloz(trvale, klic, [...hrane, film.id]);
}

/* ---------- Přehrávač ---------- */
let prehravac;
let pripraven;
let adresaPrehravace;
let rozhrani;
let ukazka = null; // { film, krok, konec(), chyba(), zaseknuto(), odPokusu, nactenaOd, bezi }

function nactiRozhrani() {
  rozhrani ??= new Promise((hotovo, selhalo) => {
    window.onYouTubeIframeAPIReady = hotovo;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { s.remove(); selhalo(new Error('youtube')); };
    document.head.append(s);
  });
  rozhrani.catch(() => { rozhrani = undefined; });
  return rozhrani;
}

// Přihlášení (a tím Premium) platí jen na youtube.com, jinak se použije adresa bez sledovacích cookies.
function pripravPrehravac() {
  const adresa = $('premium').checked ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';
  if (pripraven && adresa === adresaPrehravace) return pripraven;
  adresaPrehravace = adresa;
  const pokus = new Promise((hotovo, selhalo) => {
    setTimeout(() => selhalo(new Error('youtube')), 20000);
    nactiRozhrani().then(() => {
      prehravac?.destroy?.();
      const misto = document.createElement('div');
      misto.id = 'prehravac';
      document.querySelector('.vyrez').replaceChildren(misto);
      prehravac = new YT.Player(misto, {
        host: adresa,
        playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => {
            const ramec = prehravac.getIframe();
            ramec.title = 'Filmová ukázka';
            ramec.tabIndex = -1;
            hotovo();
          },
          onError: () => ukazka?.chyba(),
        },
      });
    }).catch(selhalo);
  });
  pripraven = pokus;
  pokus.catch(() => { if (pripraven === pokus) pripraven = undefined; });
  return pokus;
}

setInterval(() => {
  if (!ukazka || !prehravac?.getPlayerState) return;
  const { film } = ukazka;
  const cas = prehravac.getCurrentTime?.() ?? 0;
  const hraje = prehravac.getPlayerState() === YT.PlayerState.PLAYING;

  const naMiste = hraje && cas >= film.start - 0.5 && cas < film.start + film.delka;

  if (ukazka.krok === 'odpocet') return;
  if (ukazka.krok === 'nacitani') { // video se potichu rozběhne, zastaví a načte dopředu, pak začne odpočet
    if (naMiste && !ukazka.nactenaOd) {
      ukazka.nactenaOd = Date.now();
      prehravac.pauseVideo();
    }
    if (ukazka.nactenaOd) {
      const nacteno = (prehravac.getVideoLoadedFraction?.() ?? 0) * (prehravac.getDuration?.() ?? 0);
      if (nacteno >= film.start + 5 || Date.now() - ukazka.nactenaOd > 4000) odpocitej(ukazka);
    } else if (Date.now() - ukazka.odPokusu > (hraje ? 40000 : CEKANI_NA_VIDEO)) ukazka.zaseknuto(); // hraje, ale jinde: nejspíš reklama
    return;
  }
  if (!ukazka.bezi) {
    if (Date.now() - ukazka.odPokusu > 1000) $('odpocet').hidden = true; // pod ním je hláška o načítání
    if (naMiste) {
      ukazka.bezi = true;
      $('odpocet').hidden = true;
      $('opona').classList.add('pryc');
      zprava('');
      tlacitka('Ukončit ukázku');
    } else if (Date.now() - ukazka.odPokusu > 15000) {
      ukazka.zaseknuto();
    }
    return;
  }
  $('casProuzek').style.transform = `scaleX(${Math.min(1, Math.max(0, (cas - film.start) / film.delka))})`;
  if (cas >= film.start + film.delka || prehravac.getPlayerState() === YT.PlayerState.ENDED) {
    ukazka.konec();
  }
}, 100);

let utniOdpocet = () => {};

async function odpocitej(tato) {
  tato.krok = 'odpocet';
  $('odpocet').hidden = false;
  utniOdpocet = zvukOdpoctu();
  // Číslice i ručičku řídí jedna časová osa v CSS: přesně tři oběhy, pak ručička stojí.
  const animace = $('odpocet').getAnimations({ subtree: true }).map((a) => a.finished);
  await Promise.race([
    Promise.all([...animace, new Promise((r) => { setTimeout(r, 2900); })]),
    new Promise((r) => { setTimeout(r, 3500); }), // pro případ, že prohlížeč animace pozastaví
  ]).catch(() => { /* animace zrušená odchodem ze hry */ });
  if (ukazka !== tato) return;
  tato.krok = 'hrani';
  tato.odPokusu = Date.now();
  prehravac.unMute();
  prehravac.seekTo(tato.film.start, true);
  prehravac.playVideo();
}

function zastavUkazku() {
  ukazka = null;
  utniOdpocet();
  $('odpocet').hidden = true;
  prehravac?.pauseVideo?.();
  $('opona').classList.remove('pryc');
}

/* ---------- Průběh hry ---------- */
let hra = null; // { kat, pocet, zasoba, odehrane, kolo, film, faze, otazka }

const zprava = (text) => { $('zprava').textContent = text; };

function ukazObrazovku(id) {
  for (const o of ['uvod', 'hra', 'konec']) $(o).hidden = o !== id;
  scrollTo(0, 0);
}

function opona(casti, reseni = false) {
  const o = $('opona');
  o.classList.toggle('reseni', reseni);
  o.classList.remove('pryc');
  o.replaceChildren(...casti.filter(Boolean).map(([trida, text, odkaz]) => {
    const p = document.createElement('p');
    p.className = trida;
    if (odkaz) {
      const a = document.createElement('a');
      Object.assign(a, { href: odkaz, target: '_blank', rel: 'noopener', textContent: text });
      a.addEventListener('click', otevriClanek);
      p.append(a);
    } else p.textContent = text;
    return p;
  }));
}

function tlacitka(hlavni, { znovu = false, popisek = 'Přehrát znovu' } = {}) {
  $('znovu').textContent = popisek;
  $('dal').textContent = hlavni || '';
  $('dal').hidden = !hlavni;
  $('dal').disabled = false;
  $('znovu').hidden = !znovu;
  if (hlavni) $('dal').focus({ preventScroll: true });
}

/* ---------- Podkresová hudba ---------- */
let hudbaZapnuta = nacti(trvale, 'videostop-hudba') !== false;
const hrajHudbu = () => { if (hudbaZapnuta) pustHudbu(); };
const ukazHudbu = () => { $('hudba').setAttribute('aria-pressed', hudbaZapnuta); };
ukazHudbu();

$('hudba').addEventListener('click', () => {
  hudbaZapnuta = !hudbaZapnuta;
  uloz(trvale, 'videostop-hudba', hudbaZapnuta ? null : false);
  ukazHudbu();
  if (!hudbaZapnuta) ztlumHudbu();
  else if (['hadani', 'odpoved', 'cekani', 'otazka', 'reseni'].includes(hra?.faze)) hrajHudbu();
});
document.addEventListener('click', odemkniZvuk, true);

/* ---------- Článek z Wikipedie přímo ve hře ---------- */
function otevriClanek(e) {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return; // hráč chce novou kartu
  e.preventDefault();
  const ramec = document.createElement('iframe');
  ramec.title = 'Článek na Wikipedii';
  ramec.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
  ramec.src = e.currentTarget.href;
  $('clanekObsah').replaceChildren(ramec);
  history.pushState({ clanek: true }, ''); // aby fungovalo i tlačítko Zpět v prohlížeči
  $('clanek').showModal();
}
$('clanekZpet').addEventListener('click', () => $('clanek').close());
$('clanek').addEventListener('close', () => {
  $('clanekObsah').replaceChildren();
  if (history.state?.clanek) history.back();
});
addEventListener('popstate', () => { if (!history.state?.clanek && $('clanek').open) $('clanek').close(); });

const odkazWiki = (film) => `https://${film.wiki.slice(0, 2)}.wikipedia.org/wiki/${encodeURIComponent(film.wiki.slice(3).replace(/ /g, '_'))}`;

function zacniHru(rezim, kat, pocet, odRoku) {
  hra?.zrus.abort();
  const ai = ctiAI();
  const videne = new Set();
  const videny = (film) => kliceFilmu(film).some((k) => videne.has(k));
  hra = {
    kat, pocet, ai, videne, videny,
    rezimAI: rezim === 'generuj',
    aiOtazky: rezim === 'generuj' && !ai.klicYoutube,
    generuje: rezim === 'generuj' && !!ai.klicYoutube,
    generator: { odRoku, navrhy: [], vynechat: nacti(trvale, klicGenerovanych(kat)) || [], pouzity: videny },
    hotove: [], // vygenerované filmy, které čekají na své kolo
    zrus: new AbortController(),
    zasoba: poradiFilmu(kat, odRoku), odehrane: [], kolo: 0, zaseknute: 0,
  };
  $('postup').replaceChildren(...Array.from({ length: pocet }, () => document.createElement('li')));
  ukazObrazovku('hra');
  dalsiKolo();
}

function dalsiKolo() {
  hra.kolo += 1;
  hra.cekatDo = Date.now() + CEKANI_NA_AI;
  $('kolo').textContent = `Ukázka ${hra.kolo} z ${hra.pocet}`;
  [...$('postup').children].forEach((li, i) => { li.className = i < hra.kolo - 1 ? 'hotovo' : i === hra.kolo - 1 ? 'ted' : ''; });
  vezmiFilm();
}

const prestavka = (ms, signal) => new Promise((r) => {
  const t = setTimeout(r, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
});

// Generuje na pozadí celou hru, nejvýš dva filmy do zásoby. Čekání hráčů neomezuje jeho, ale jen vezmiFilm.
async function vyrabej(h) {
  if (h.vyrabi) return;
  h.vyrabi = true;
  let nezdary = 0;
  const chybi = () => h.pocet - h.kolo + (h.ceka ? 1 : 0);
  while (h === hra && h.generuje && h.hotove.length < Math.min(2, chybi())) {
    try {
      const film = await vyrobKolo(h.ai, h.kat, h.generator, h.zrus.signal);
      nezdary = 0;
      h.chybaAI = '';
      if (h === hra && !h.videny(film)) h.hotove.push(film);
    } catch (e) {
      if (h.zrus.signal.aborted) return;
      nezdary += 1;
      h.chybaAI = e instanceof Chyba ? e.message : 'Nepodařilo se spojit s AI, YouTube nebo Wikipedií.';
      console.warn('Generování selhalo:', h.chybaAI);
      if ((e.fatalni && !e.docasna) || nezdary >= 4) h.generuje = false;
      else await prestavka(e.docasna ? 20000 : 3000, h.zrus.signal);
    }
    h.probud?.();
  }
  h.vyrabi = false;
}

// Vrátí vygenerovaný film, nebo null, když ho AI do daného času nestihne.
async function pockejNaAI(h, doKdy) {
  h.ceka = true;
  vyrabej(h);
  while (h === hra && !h.hotove.length && h.generuje && Date.now() < doKdy) {
    await new Promise((r) => {
      h.probud = r;
      setTimeout(r, Math.min(1000, Math.max(0, doKdy - Date.now())));
    });
  }
  h.ceka = false;
  return h.hotove.shift() || null;
}

function filmZArchivu(h) {
  let film;
  do film = h.zasoba.shift(); while (film && h.videny(film));
  return film;
}

async function vezmiFilm({ jenArchiv = false } = {}) {
  const h = hra;
  ztlumHudbu();
  h.zrusAI?.abort();
  h.faze = 'generovani';
  h.film = null;
  let film = jenArchiv ? null : h.hotove.shift();
  if (!film && h.generuje && !jenArchiv) {
    $('casProuzek').style.transform = 'scaleX(0)';
    opona([['otazka', 'AI připravuje ukázku'], ['mensi', 'Když to nestihne během chvilky, pustí se ukázka z archivu.']]);
    tlacitka(null);
    film = await pockejNaAI(h, h.cekatDo);
    if (hra !== h) return;
  }
  film ||= filmZArchivu(h);
  if (!film && h.generuje) { // v archivu už nic z povolených let není
    film = await pockejNaAI(h, Infinity);
    if (hra !== h) return;
  }
  if (!film) {
    h.faze = 'chyba';
    opona([['otazka', 'Další ukázka není k dispozici.'], ['mensi', h.chybaAI || 'Zkuste nastavit starší rok, nebo zkontrolujte připojení a jestli prohlížeč neblokuje YouTube.']]);
    tlacitka(h.odehrane.length ? 'Ukončit soutěž' : 'Zpět na začátek');
    return;
  }
  h.film = film;
  kliceFilmu(film).forEach((k) => h.videne.add(k));
  h.otazka = null;
  h.odhaleno = false;
  pustUkazku(true);
  if (h.generuje && h.kolo < h.pocet) vyrabej(h);
}

async function pustUkazku(sOdpoctem = false) {
  const tatoHra = hra;
  const film = hra.film;
  hra.faze = 'ukazka';
  ztlumHudbu();
  $('casProuzek').style.transform = 'scaleX(0)';
  opona([['mensi', 'Ukázka se načítá…']]);
  tlacitka(null);
  zprava('');
  try {
    await pripravPrehravac();
  } catch {
    if (hra !== tatoHra) return;
    hra.faze = 'bezYoutube';
    opona([['otazka', 'YouTube se nepodařilo načíst.'], ['mensi', 'Zkontrolujte připojení nebo vypněte blokování reklam pro tuto stránku.']]);
    tlacitka('Zkusit znovu');
    return;
  }
  if (hra !== tatoHra || hra.faze !== 'ukazka') return;

  ukazka = {
    film,
    krok: sOdpoctem ? 'nacitani' : 'hrani',
    bezi: false,
    odPokusu: Date.now(),
    konec: () => {
      zastavUkazku();
      hra.zaseknute = 0;
      hra.konecUkazky = Date.now();
      hra.faze = 'hadani';
      $('casProuzek').style.transform = 'scaleX(1)';
      if (hra.odhaleno) { ukazOdpoved(); return; }
      hrajHudbu();
      opona([['velke', 'Který film to byl?']]);
      tlacitka('Ukázat odpověď', { znovu: true });
      pripravOtazku();
    },
    chyba: () => { // video zmizelo nebo ho nelze vložit: vezme se jiný film
      zastavUkazku();
      uloz(trvale, VLASTNI, vlastniFilmy().filter((f) => f.id !== film.id));
      if (hra.odhaleno) ukazOdpoved();
      else vezmiFilm();
    },
    zaseknuto: () => {
      zastavUkazku();
      hra.zaseknute += 1;
      if (!hra.odhaleno && hra.zaseknute < 3) { vezmiFilm({ jenArchiv: true }); return; }
      hra.zaseknute = 0;
      hra.faze = 'zaseknuto';
      opona([['otazka', 'Ukázka se nespustila sama.'], ['mensi', 'Prohlížeč ji možná zablokoval nebo je pomalé připojení.']]);
      tlacitka('Spustit ukázku', { znovu: false });
    },
  };
  // Užší obraz (4:3) dostane užší rámeček, aby se nahoře a dole neořízl.
  $('platno').style.setProperty('--sirka', `${Math.min(1, film.pomer / (16 / 9)) * 100}%`);
  if (sOdpoctem) prehravac.mute();
  else prehravac.unMute();
  prehravac.loadVideoById({ videoId: film.video, startSeconds: film.start });
}

function overenaOtazka(film) {
  const vhodne = film.otazky.filter((o) => !odpovedJeVNazvu(o[1], film));
  const [otazka, odpoved] = zamichej(vhodne.length ? vhodne : film.otazky)[0];
  return { otazka, odpoved, ai: false };
}

// Otázka od AI se chystá už během hádání, ať se na ni nečeká.
function pripravOtazku() {
  if (hra.otazka) return;
  const film = hra.film;
  if (film.hotova) {
    hra.otazka = Promise.resolve(film.hotova);
    return;
  }
  if (!hra.aiOtazky) {
    hra.otazka = Promise.resolve(overenaOtazka(film));
    return;
  }
  hra.zrusAI = new AbortController();
  const signal = AbortSignal.any([hra.zrus.signal, hra.zrusAI.signal, AbortSignal.timeout(45000)]);
  hra.otazka = vymysliOtazku(hra.ai, film, signal).catch((e) => {
    console.warn('Otázka od AI se nepoužila:', e.message);
    return overenaOtazka(film);
  });
}

function puvodUkazky(film) {
  if (!hra.rezimAI || hra.aiOtazky) return null;
  if (film.hotova) return ['mensi', 'Ukázku vybrala AI'];
  return ['mensi', hra.chybaAI && !hra.generuje ? `Ukázka z archivu. ${hra.chybaAI}` : 'Ukázka z archivu'];
}

function ukazOdpoved() {
  const f = hra.film;
  hra.faze = 'odpoved';
  hrajHudbu();
  opona([['velke', f.nazev], ['mensi', [f.original, f.rok].filter(Boolean).join(', ')], puvodUkazky(f)], true);
  tlacitka('Doplňující otázka', { znovu: true });
}

const kroky = {
  ukazka() { if (ukazka?.bezi) ukazka.konec(); },
  hadani() {
    hra.odhaleno = true;
    hra.odehrane.push(hra.film);
    zapisHrany(hra.film);
    ukazOdpoved();
  },
  async odpoved() {
    const tatoHra = hra;
    const film = hra.film;
    hra.faze = 'cekani';
    opona([['mensi', 'Připravuje se otázka…']]);
    tlacitka('Připravuje se…');
    $('dal').disabled = true;
    const o = await Promise.race([hra.otazka, prestavka(CEKANI_NA_OTAZKU, hra.zrus.signal).then(() => film.hotova || overenaOtazka(film))]);
    if (hra !== tatoHra || hra.film !== film) return;
    hra.vybrana = o;
    hra.faze = 'otazka';
    opona([['mensi', `${film.nazev} (${film.rok})`], ['otazka', o.otazka], o.ai && ['mensi', 'Otázku vymyslela AI']]);
    tlacitka('Ukázat odpověď');
  },
  otazka() {
    const o = hra.vybrana;
    hra.faze = 'reseni';
    opona([['puvodniOtazka', o.otazka], ['odpoved', o.odpoved], ['mensi', 'Ověřit na Wikipedii', odkazWiki(hra.film)]]);
    tlacitka(hra.kolo < hra.pocet ? 'Další ukázka' : 'Ukončit soutěž');
  },
  reseni() {
    if (hra.kolo < hra.pocet) dalsiKolo();
    else konecHry();
  },
  zaseknuto: () => pustUkazku(!hra.odhaleno),
  bezYoutube: () => pustUkazku(true),
  chyba: () => (hra.odehrane.length ? konecHry() : zpetNaUvod()),
};

function konecHry() {
  ztlumHudbu();
  hra.zrus.abort();
  hra.hotove.forEach(pridejDoArchivu);
  $('seznam').replaceChildren(...hra.odehrane.map((f) => {
    const li = document.createElement('li');
    const rok = document.createElement('span');
    rok.textContent = ` (${f.rok})`;
    li.append(f.nazev, rok);
    return li;
  }));
  hra = null;
  ukazObrazovku('konec');
  $('novaHra').focus();
}

function zpetNaUvod() {
  ztlumHudbu();
  hra?.zrus.abort();
  hra?.hotove.forEach(pridejDoArchivu);
  hra = null;
  zastavUkazku();
  naUvod();
}

function naUvod() {
  ukazPocty();
  ukazObrazovku('uvod');
}

$('dal').addEventListener('click', () => {
  // Dvojklik nebo klik přesně na konci ukázky nesmí rovnou prozradit film.
  if (Date.now() - hra?.konecUkazky < 600) return;
  kroky[hra?.faze]?.();
});
$('znovu').addEventListener('click', () => pustUkazku());
$('ukoncit').addEventListener('click', zpetNaUvod);
$('novaHra').addEventListener('click', naUvod);

/* ---------- Úvodní nastavení ---------- */
$('pocet').addEventListener('input', () => { $('pocetVypis').value = $('pocet').value; });
$('nastaveni').addEventListener('submit', (e) => {
  e.preventDefault();
  const volby = new FormData(e.target);
  const kat = volby.get('kat');
  const rezim = volby.get('rezim');
  if (rezim === 'generuj' && !aiPripravena()) {
    $('ai').open = true;
    $('aiVysledek').textContent = 'Ke generování vyplňte model a API klíč k AI.';
    (ctiAI().model ? $('aiKlic') : $('aiModel')).focus();
    return;
  }
  const odRoku = Number($('odRoku').value);
  let pocet = Math.min(20, Math.max(1, Number($('pocet').value)));
  uloz(trvale, 'videostop-volba', { rezim, kat, pocet, odRoku });
  if (rezim === 'archiv') pocet = Math.min(pocet, zArchivu(kat, odRoku).length);
  if (!pocet) return;
  zrusDoplneni?.abort();
  zacniHru(rezim, kat, pocet, odRoku);
});

const zvoleno = (jmeno) => document.querySelector(`[name=${jmeno}]:checked`).value;
const sklonuj = (n, jeden, dva, pet) => `${n} ${n === 1 ? jeden : n > 1 && n < 5 ? dva : pet}`;
let zrusDoplneni = null;

function ukazPocty() {
  $('odRokuVypis').value = $('odRoku').value;
  const n = zArchivu(zvoleno('kat'), Number($('odRoku').value)).length;
  const malo = zvoleno('rezim') === 'archiv' && n < Number($('pocet').value);
  $('vArchivu').textContent = `V archivu ${sklonuj(n, 'odpovídající film', 'odpovídající filmy', 'odpovídajících filmů')}.${!malo ? '' : n ? ` Hra bude mít jen ${sklonuj(n, 'kolo', 'kola', 'kol')}.` : ' Posuňte rok níž.'}`;
  $('velikostArchivu').textContent = FILMY.length + vlastniFilmy().length;
  const moje = vlastniFilmy().length;
  $('vlastniPocet').textContent = moje ? `Vlastních filmů v tomto prohlížeči: ${moje}.` : 'Zatím tu žádné vlastní filmy nemáte.';
  $('smazVlastni').hidden = !moje;
}
$('odRoku').max = $('odRokuMax').textContent = new Date().getFullYear() - 5;
$('nastaveni').addEventListener('input', ukazPocty);

const volba = nacti(trvale, 'videostop-volba');
if (volba) {
  document.querySelectorAll('[name=kat]').forEach((r) => { r.checked = r.value === volba.kat; });
  if (!document.querySelector('[name=kat]:checked')) document.querySelector('[name=kat]').checked = true;
  $('pocet').value = volba.pocet;
  if (volba.odRoku) $('odRoku').value = volba.odRoku;
  document.querySelector(`[name=rezim][value=${volba.rezim === 'generuj' ? 'generuj' : 'archiv'}]`).checked = true;
}
$('pocetVypis').value = $('pocet').value;
ukazPocty();

/* ---------- Nastavení AI ---------- */
const ctiAI = () => ({
  poskytovatel: $('aiPoskytovatel').value,
  model: $('aiModel').value.trim(),
  klic: $('aiKlic').value.trim(),
  klicYoutube: $('ytKlic').value.trim(),
});
const aiPripravena = () => { const a = ctiAI(); return !!a.klic && !!a.model; };

function ukazRezim() {
  const generuj = zvoleno('rezim') === 'generuj';
  $('ai').hidden = !generuj;
  if (generuj && !(aiPripravena() && ctiAI().klicYoutube)) $('ai').open = true;
}

function nabidkaModelu() {
  $('aiModely').replaceChildren(...MODELY[$('aiPoskytovatel').value].map((m) => new Option(m, m)));
}

function ulozAI() {
  const { poskytovatel, model, klic, klicYoutube } = ctiAI();
  const pamatovat = $('aiPamatovat').checked;
  uloz(trvale, 'videostop-ai', { poskytovatel, model, pamatovat });
  uloz(trvale, 'videostop-klic', pamatovat && klic ? klic : null);
  uloz(docasne, 'videostop-klic', klic || null);
  uloz(trvale, 'videostop-klic-yt', pamatovat && klicYoutube ? klicYoutube : null);
  uloz(docasne, 'videostop-klic-yt', klicYoutube || null);
  $('aiStav').textContent = !aiPripravena() ? 'chybí klíč nebo model' : klicYoutube ? model : `${model}, jen otázky`;
}

const ai = nacti(trvale, 'videostop-ai') || {};
$('aiPoskytovatel').value = ai.poskytovatel in MODELY ? ai.poskytovatel : 'anthropic';
$('aiModel').value = ai.model || MODELY[$('aiPoskytovatel').value][0];
$('aiPamatovat').checked = !!ai.pamatovat;
$('aiKlic').value = nacti(docasne, 'videostop-klic') || nacti(trvale, 'videostop-klic') || '';
$('ytKlic').value = nacti(docasne, 'videostop-klic-yt') || nacti(trvale, 'videostop-klic-yt') || '';
nabidkaModelu();
ulozAI();
ukazRezim();
document.querySelectorAll('[name=rezim]').forEach((r) => r.addEventListener('change', ukazRezim));

$('premium').checked = !!nacti(trvale, 'videostop-premium');
const ukazPremium = () => { $('premiumPopis').hidden = !$('premium').checked; };
ukazPremium();
$('premium').addEventListener('change', () => {
  uloz(trvale, 'videostop-premium', $('premium').checked || null);
  ukazPremium();
});

$('aiPoskytovatel').addEventListener('change', () => {
  nabidkaModelu();
  $('aiModel').value = MODELY[$('aiPoskytovatel').value][0];
  $('aiKlic').value = ''; // klíč jednoho poskytovatele nesmí odejít druhému
});
$('ai').addEventListener('input', ulozAI);
$('ai').addEventListener('change', ulozAI);
$('aiTest').addEventListener('click', async () => {
  const a = ctiAI();
  if (!a.klic || !a.model) { $('aiVysledek').textContent = 'Nejdřív vyplňte klíč a model.'; return; }
  $('aiTest').disabled = true;
  $('aiVysledek').textContent = 'Zkouším spojení…';
  try {
    await vyzkousej(a);
    if (a.klicYoutube) await vyzkousejYoutube(a.klicYoutube);
    $('aiVysledek').textContent = `Funguje. Model ${a.model} odpověděl${a.klicYoutube ? ' a YouTube klíč platí' : ', klíč k YouTube chybí'}.`;
  } catch (e) {
    $('aiVysledek').textContent = e instanceof TypeError ? 'Ke službě se nepodařilo připojit.' : e.message;
  }
  $('aiTest').disabled = false;
});

/* ---------- Doplnění archivu pro příští hry ---------- */
$('doplnit').addEventListener('click', async () => {
  if (zrusDoplneni) { zrusDoplneni.abort(); return; }
  const nastaveni = ctiAI();
  const stav = $('doplneniStav');
  if (!aiPripravena() || !nastaveni.klicYoutube) {
    stav.textContent = 'Nahoře zvolte „Vygenerovat nově“ a vyplňte klíč k AI i k YouTube.';
    return;
  }
  const kat = zvoleno('kat');
  const odRoku = Number($('odRoku').value);
  const cil = Number($('doplnitPocet').value);
  const zname = new Set(zArchivu(kat, 0).flatMap(kliceFilmu));
  const generator = { odRoku, navrhy: [], vynechat: zArchivu(kat, odRoku).map((f) => f.nazev), pouzity: (f) => kliceFilmu(f).some((k) => zname.has(k)) };
  const zrus = new AbortController();
  zrusDoplneni = zrus;
  $('doplnit').textContent = 'Zastavit doplňování';
  let hotovo = 0;
  let nezdary = 0;
  let duvod = '';
  while (hotovo < cil && nezdary < 3 && !zrus.signal.aborted) {
    stav.textContent = `Hledám film ${hotovo + 1} z ${cil}. Stránku nechte otevřenou.`;
    try {
      const film = await vyrobKolo(nastaveni, kat, generator, zrus.signal);
      kliceFilmu(film).forEach((k) => zname.add(k));
      pridejDoArchivu(film);
      hotovo += 1;
      nezdary = 0;
      ukazPocty();
    } catch (e) {
      if (zrus.signal.aborted) break;
      duvod = e instanceof Chyba ? e.message : 'Nepodařilo se spojit s AI, YouTube nebo Wikipedií.';
      if (e.fatalni && !e.docasna) break;
      nezdary += 1;
      await prestavka(e.docasna ? 20000 : 3000, zrus.signal);
    }
  }
  zrusDoplneni = null;
  $('doplnit').textContent = 'Doplnit archiv';
  const pridano = `Přidáno: ${sklonuj(hotovo, 'film', 'filmy', 'filmů')}.`;
  stav.textContent = hotovo >= cil || zrus.signal.aborted ? pridano : `${pridano} Dál to nešlo: ${duvod}`;
});

$('smazVlastni').addEventListener('click', () => {
  if (!confirm('Smazat všechny vlastní filmy z archivu v tomto prohlížeči?')) return;
  uloz(trvale, VLASTNI, null);
  ukazPocty();
});
