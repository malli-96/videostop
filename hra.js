import { FILMY } from './filmy.js';
import { MODELY, Chyba, vymysliOtazku, vyzkousej } from './ai.js';
import { vyrobKolo, vyzkousejYoutube } from './generuj.js';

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

// Nejdřív filmy, které se dlouho nehrály, aby další hra byla jiná.
function poradiFilmu(kat) {
  const hrane = nacti(trvale, `videostop-hrane-${kat}`) || [];
  const vse = zamichej(FILMY.filter((f) => f.kat === kat));
  const nove = vse.filter((f) => !hrane.includes(f.id));
  const stare = hrane.map((id) => vse.find((f) => f.id === id)).filter(Boolean);
  return [...nove, ...stare];
}

const klicGenerovanych = (kat) => `videostop-generovane-${kat}`;

function zapisHrany(film) {
  if (film.hotova) {
    const nazvy = nacti(trvale, klicGenerovanych(film.kat)) || [];
    uloz(trvale, klicGenerovanych(film.kat), [...nazvy, film.nazev].slice(-150));
    return;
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
    } else if (Date.now() - ukazka.odPokusu > 15000) ukazka.zaseknuto();
    return;
  }
  if (!ukazka.bezi) {
    if (Date.now() - ukazka.odPokusu > 1000) $('odpocet').hidden = true; // pod ním je hláška o načítání
    if (naMiste) {
      ukazka.bezi = true;
      $('odpocet').hidden = true;
      $('opona').classList.add('pryc');
      zprava('');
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

async function odpocitej(tato) {
  tato.krok = 'odpocet';
  $('odpocet').hidden = false;
  for (const cislo of [3, 2, 1]) {
    $('odpocetCislo').textContent = cislo;
    await new Promise((r) => { setTimeout(r, 1000); });
    if (ukazka !== tato) return;
  }
  tato.krok = 'hrani';
  tato.odPokusu = Date.now();
  prehravac.unMute();
  prehravac.seekTo(tato.film.start, true);
  prehravac.playVideo();
}

function zastavUkazku() {
  ukazka = null;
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

const odkazWiki = (film) => `https://${film.wiki.slice(0, 2)}.wikipedia.org/wiki/${encodeURIComponent(film.wiki.slice(3).replace(/ /g, '_'))}`;

function zacniHru(rezim, kat, pocet, odRoku) {
  hra?.zrus.abort();
  const ai = ctiAI();
  hra = {
    kat, pocet, ai,
    aiOtazky: rezim === 'generuj',
    generuje: rezim === 'generuj' && !!ai.klicYoutube,
    generator: { odRoku, navrhy: [], vynechat: nacti(trvale, klicGenerovanych(kat)) || [] },
    zrus: new AbortController(),
    zasoba: poradiFilmu(kat), odehrane: [], kolo: 0, vadne: 0,
  };
  $('postup').replaceChildren(...Array.from({ length: pocet }, () => document.createElement('li')));
  ukazObrazovku('hra');
  dalsiKolo();
}

function dalsiKolo() {
  hra.kolo += 1;
  $('kolo').textContent = `Ukázka ${hra.kolo} z ${hra.pocet}`;
  [...$('postup').children].forEach((li, i) => { li.className = i < hra.kolo - 1 ? 'hotovo' : i === hra.kolo - 1 ? 'ted' : ''; });
  vezmiFilm();
}

// Další kolo se generuje už během hraní toho současného.
function chystejDalsi() {
  if (!hra.generuje || hra.pristi) return;
  hra.pristi = vyrobKolo(hra.ai, hra.kat, hra.generator, hra.zrus.signal);
  hra.pristi.catch(() => { /* chybu ukáže vezmiFilm, až na kolo dojde */ });
}

async function vezmiFilm() {
  hra.zrusAI?.abort();
  if (hra.generuje) {
    const tatoHra = hra;
    hra.faze = 'generovani';
    hra.film = null;
    $('casProuzek').style.transform = 'scaleX(0)';
    opona([['otazka', 'AI připravuje ukázku'], ['mensi', 'Vybírá film, hledá scénu a ověřuje otázku. Chvíli to potrvá.']]);
    tlacitka(null);
    chystejDalsi();
    try {
      const film = await hra.pristi;
      if (hra !== tatoHra) return;
      hra.film = film;
    } catch (e) {
      if (hra !== tatoHra) return;
      chybaGenerovani(e instanceof Chyba ? e.message : 'Nepodařilo se spojit s AI, YouTube nebo Wikipedií.');
      return;
    } finally {
      tatoHra.pristi = null;
    }
  } else {
    hra.film = hra.zasoba.shift();
  }
  if (!hra.film) {
    hra.faze = 'chyba';
    opona([['otazka', 'Ukázky se nedaří přehrát.'], ['mensi', 'Zkontrolujte připojení a jestli prohlížeč neblokuje YouTube.']]);
    tlacitka('Zpět na začátek');
    return;
  }
  hra.otazka = null;
  hra.odhaleno = false;
  pustUkazku(true);
}

function chybaGenerovani(text) {
  hra.faze = 'chybaGenerovani';
  opona([['otazka', 'Ukázku se nepodařilo vygenerovat.'], ['mensi', text]]);
  tlacitka('Zkusit znovu', { znovu: true, popisek: 'Dohrát z archivu' });
}

async function pustUkazku(sOdpoctem = false) {
  const tatoHra = hra;
  const film = hra.film;
  hra.faze = 'ukazka';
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
      hra.faze = 'hadani';
      $('casProuzek').style.transform = 'scaleX(1)';
      if (hra.odhaleno) { ukazOdpoved(); return; }
      opona([['velke', 'Který film to byl?']]);
      tlacitka('Ukázat odpověď', { znovu: true });
      pripravOtazku();
      if (hra.kolo < hra.pocet) chystejDalsi();
    },
    chyba: () => { // video zmizelo nebo ho nelze vložit: vezme se jiný film
      zastavUkazku();
      hra.vadne += 1;
      if (hra.odhaleno) ukazOdpoved();
      else if (hra.generuje && hra.vadne % 4 === 0) chybaGenerovani('Nalezená videa nejde ve hře přehrát.');
      else vezmiFilm();
    },
    zaseknuto: () => {
      zastavUkazku();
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
  const [otazka, odpoved] = film.otazky[Math.floor(Math.random() * film.otazky.length)];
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

function ukazOdpoved() {
  const f = hra.film;
  hra.faze = 'odpoved';
  opona([['velke', f.nazev], ['mensi', [f.original, f.rok].filter(Boolean).join(', ')], f.hotova && ['mensi', 'Ukázku vybrala AI']], true);
  tlacitka('Doplňující otázka', { znovu: true });
}

const kroky = {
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
    const o = await hra.otazka;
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
  chybaGenerovani: () => vezmiFilm(),
  chyba: () => zpetNaUvod(),
};

function konecHry() {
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

function dohrajZArchivu() {
  hra.generuje = false;
  hra.aiOtazky = false;
  const videne = hra.odehrane.map((f) => f.nazev);
  hra.zasoba = hra.zasoba.filter((f) => !videne.includes(f.nazev));
  vezmiFilm();
}

function zpetNaUvod() {
  hra?.zrus.abort();
  hra = null;
  zastavUkazku();
  ukazObrazovku('uvod');
}

$('dal').addEventListener('click', () => kroky[hra?.faze]?.());
$('znovu').addEventListener('click', () => (hra?.faze === 'chybaGenerovani' ? dohrajZArchivu() : pustUkazku()));
$('ukoncit').addEventListener('click', zpetNaUvod);
$('novaHra').addEventListener('click', () => ukazObrazovku('uvod'));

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
  const pocet = Math.min(20, Math.max(1, Number($('pocet').value)));
  const odRoku = Number($('odRoku').value);
  uloz(trvale, 'videostop-volba', { rezim, kat, pocet, odRoku });
  zacniHru(rezim, kat, pocet, odRoku);
});

const ukazRok = () => { $('odRokuVypis').value = $('odRoku').value; };
$('odRoku').max = $('odRokuMax').textContent = new Date().getFullYear() - 5;
$('odRoku').addEventListener('input', ukazRok);

const volba = nacti(trvale, 'videostop-volba');
if (volba) {
  document.querySelectorAll('[name=kat]').forEach((r) => { r.checked = r.value === volba.kat; });
  if (!document.querySelector('[name=kat]:checked')) document.querySelector('[name=kat]').checked = true;
  $('pocet').value = volba.pocet;
  if (volba.odRoku) $('odRoku').value = volba.odRoku;
  document.querySelector(`[name=rezim][value=${volba.rezim === 'generuj' ? 'generuj' : 'archiv'}]`).checked = true;
}
$('pocetVypis').value = $('pocet').value;
ukazRok();

/* ---------- Nastavení AI ---------- */
const ctiAI = () => ({
  poskytovatel: $('aiPoskytovatel').value,
  model: $('aiModel').value.trim(),
  klic: $('aiKlic').value.trim(),
  klicYoutube: $('ytKlic').value.trim(),
});
const aiPripravena = () => { const a = ctiAI(); return !!a.klic && !!a.model; };

function ukazRezim() {
  const generuj = document.querySelector('[name=rezim]:checked').value === 'generuj';
  $('ai').hidden = !generuj;
  $('stari').hidden = !generuj;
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
