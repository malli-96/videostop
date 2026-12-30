import { FILMY } from './filmy.js';
import { MODELY, vymysliOtazku, vyzkousej } from './ai.js';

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

function zapisHrany(film) {
  const klic = `videostop-hrane-${film.kat}`;
  const hrane = (nacti(trvale, klic) || []).filter((id) => id !== film.id);
  uloz(trvale, klic, [...hrane, film.id]);
}

/* ---------- Přehrávač ---------- */
let prehravac;
let pripraven;
let ukazka = null; // { film, konec(), chyba(), odPokusu, bezi }

function pripravPrehravac() {
  pripraven ??= new Promise((hotovo, selhalo) => {
    const limit = setTimeout(() => selhalo(new Error('youtube')), 20000);
    window.onYouTubeIframeAPIReady = () => {
      prehravac = new YT.Player('prehravac', {
        host: 'https://www.youtube-nocookie.com',
        playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => {
            clearTimeout(limit);
            const ramec = prehravac.getIframe();
            ramec.title = 'Filmová ukázka';
            ramec.tabIndex = -1;
            hotovo();
          },
          onError: () => ukazka?.chyba(),
        },
      });
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => selhalo(new Error('youtube'));
    document.head.append(s);
  });
  pripraven.catch(() => { pripraven = undefined; });
  return pripraven;
}

setInterval(() => {
  if (!ukazka || !prehravac?.getPlayerState) return;
  const { film } = ukazka;
  const cas = prehravac.getCurrentTime?.() ?? 0;
  const hraje = prehravac.getPlayerState() === YT.PlayerState.PLAYING;

  if (!ukazka.bezi) {
    if (hraje && cas >= film.start && cas < film.start + film.delka) {
      ukazka.bezi = true;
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

function zastavUkazku() {
  ukazka = null;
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

function tlacitka(hlavni, { znovu = false } = {}) {
  $('dal').textContent = hlavni || '';
  $('dal').hidden = !hlavni;
  $('dal').disabled = false;
  $('znovu').hidden = !znovu;
  if (hlavni) $('dal').focus({ preventScroll: true });
}

const odkazWiki = (film) => `https://${film.wiki.slice(0, 2)}.wikipedia.org/wiki/${encodeURIComponent(film.wiki.slice(3).replace(/ /g, '_'))}`;

function zacniHru(kat, pocet) {
  hra?.zrusAI?.abort();
  hra = { kat, pocet, zasoba: poradiFilmu(kat), odehrane: [], kolo: 0 };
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

function vezmiFilm() {
  hra.zrusAI?.abort();
  hra.film = hra.zasoba.shift();
  if (!hra.film) {
    hra.faze = 'chyba';
    opona([['otazka', 'Ukázky se nedaří přehrát.'], ['mensi', 'Zkontrolujte připojení a jestli prohlížeč neblokuje YouTube.']]);
    tlacitka('Zpět na začátek');
    return;
  }
  hra.otazka = null;
  hra.odhaleno = false;
  pustUkazku();
}

async function pustUkazku() {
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
    hra.zasoba.unshift(film);
    hra.faze = 'bezYoutube';
    opona([['otazka', 'YouTube se nepodařilo načíst.'], ['mensi', 'Zkontrolujte připojení nebo vypněte blokování reklam pro tuto stránku.']]);
    tlacitka('Zkusit znovu');
    return;
  }
  if (hra !== tatoHra || hra.faze !== 'ukazka') return;

  ukazka = {
    film,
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
    },
    chyba: () => { // video zmizelo nebo ho nelze vložit: vezme se jiný film
      zastavUkazku();
      if (hra.odhaleno) ukazOdpoved();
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
  prehravac.unMute();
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
  if (!aiAktivni()) {
    hra.otazka = Promise.resolve(overenaOtazka(film));
    return;
  }
  hra.zrusAI = new AbortController();
  const signal = AbortSignal.any([hra.zrusAI.signal, AbortSignal.timeout(45000)]);
  hra.otazka = vymysliOtazku(ctiAI(), film, signal).catch((e) => {
    console.warn('Otázka od AI se nepoužila:', e.message);
    return overenaOtazka(film);
  });
}

function ukazOdpoved() {
  const f = hra.film;
  hra.faze = 'odpoved';
  opona([['velke', f.nazev], ['mensi', [f.original, f.rok].filter(Boolean).join(', ')]], true);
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
  zaseknuto: () => pustUkazku(),
  bezYoutube: () => vezmiFilm(),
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

function zpetNaUvod() {
  hra?.zrusAI?.abort();
  hra = null;
  zastavUkazku();
  ukazObrazovku('uvod');
}

$('dal').addEventListener('click', () => kroky[hra?.faze]?.());
$('znovu').addEventListener('click', () => pustUkazku());
$('ukoncit').addEventListener('click', zpetNaUvod);
$('novaHra').addEventListener('click', () => ukazObrazovku('uvod'));

/* ---------- Úvodní nastavení ---------- */
$('pocet').addEventListener('input', () => { $('pocetVypis').value = $('pocet').value; });
$('nastaveni').addEventListener('submit', (e) => {
  e.preventDefault();
  const kat = new FormData(e.target).get('kat');
  const pocet = Math.min(20, Math.max(1, Number($('pocet').value)));
  uloz(trvale, 'videostop-volba', { kat, pocet });
  zacniHru(kat, pocet);
});

const volba = nacti(trvale, 'videostop-volba');
if (volba) {
  document.querySelectorAll('[name=kat]').forEach((r) => { r.checked = r.value === volba.kat; });
  if (!document.querySelector('[name=kat]:checked')) document.querySelector('[name=kat]').checked = true;
  $('pocet').value = volba.pocet;
}
$('pocetVypis').value = $('pocet').value;

/* ---------- Nastavení AI ---------- */
const ctiAI = () => ({
  poskytovatel: $('aiPoskytovatel').value,
  model: $('aiModel').value.trim(),
  klic: $('aiKlic').value.trim(),
});
const aiAktivni = () => { const a = ctiAI(); return $('aiZap').checked && !!a.klic && !!a.model; };

function nabidkaModelu() {
  $('aiModely').replaceChildren(...MODELY[$('aiPoskytovatel').value].map((m) => new Option(m, m)));
}

function ulozAI() {
  const { poskytovatel, model, klic } = ctiAI();
  const pamatovat = $('aiPamatovat').checked;
  uloz(trvale, 'videostop-ai', { zap: $('aiZap').checked, poskytovatel, model, pamatovat });
  uloz(trvale, 'videostop-klic', pamatovat && klic ? klic : null);
  uloz(docasne, 'videostop-klic', klic || null);
  $('aiStav').textContent = aiAktivni() ? model : $('aiZap').checked ? 'chybí klíč nebo model' : 'vypnuto';
}

const ai = nacti(trvale, 'videostop-ai') || {};
$('aiPoskytovatel').value = ai.poskytovatel in MODELY ? ai.poskytovatel : 'anthropic';
$('aiModel').value = ai.model || MODELY[$('aiPoskytovatel').value][0];
$('aiZap').checked = !!ai.zap;
$('aiPamatovat').checked = !!ai.pamatovat;
$('aiKlic').value = nacti(docasne, 'videostop-klic') || nacti(trvale, 'videostop-klic') || '';
nabidkaModelu();
ulozAI();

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
    $('aiVysledek').textContent = `Funguje. Model ${a.model} odpověděl.`;
  } catch (e) {
    $('aiVysledek').textContent = e instanceof TypeError ? 'K poskytovateli se nepodařilo připojit.' : e.message;
  }
  $('aiTest').disabled = false;
});
