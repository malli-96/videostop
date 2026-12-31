// Zvuk odpočtu a podkresová hudba. Obojí se počítá přímo v prohlížeči, žádné nahrávky se nestahují.

let zvuk; // AudioContext, vznikne až kliknutím (dřív prohlížeč zvuk nepovolí)
let smycka; // Promise s nahranou smyčkou hudby
let hudba = null; // { zdroj, hlasitost }

const HLASITOST_HUDBY = 0.25;

/** Volá se při kliknutí hráče, jinak by prohlížeč zvuk nepustil. */
export function odemkniZvuk() {
  const Kontext = window.AudioContext || window.webkitAudioContext;
  if (!Kontext) return;
  zvuk ??= new Kontext();
  if (zvuk.state !== 'running') zvuk.resume().catch(() => {});
  smycka ??= slozHudbu().catch(() => null);
}

document.addEventListener('visibilitychange', () => {
  if (!zvuk) return;
  (document.hidden ? zvuk.suspend() : zvuk.resume()).catch(() => {});
});

/* ---------- Odpočet: běžící promítačka a tiknutí na každou celou ---------- */
const OKENEK = 24; // za sekundu

function sum(kontext, sekund) {
  const b = kontext.createBuffer(1, Math.ceil(kontext.sampleRate * sekund), kontext.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

export function nahrajOdpocet(kontext, vystup, od, sekund) {
  const filtr = (typ, frekvence, q) => {
    const f = kontext.createBiquadFilter();
    f.type = typ;
    f.frequency.value = frekvence;
    f.Q.value = q;
    return f;
  };
  const sumeni = sum(kontext, sekund + 0.2);
  const pust = (uzly) => {
    const s = kontext.createBufferSource();
    s.buffer = sumeni;
    uzly.reduce((a, b) => { a.connect(b); return b; }, s).connect(vystup);
    s.start(od);
    s.stop(od + sekund);
  };

  // Tichý šum motoru
  const motor = kontext.createGain();
  motor.gain.value = 0.045;
  pust([filtr('lowpass', 700, 0.5), motor]);

  // Cvakání okének pásu, každé druhé o něco slabší
  const pas = kontext.createGain();
  pas.gain.setValueAtTime(0, od);
  for (let i = 0; i < sekund * OKENEK; i++) {
    const t = od + i / OKENEK;
    pas.gain.setValueAtTime(i % 2 ? 0.15 : 0.23, t);
    pas.gain.exponentialRampToValueAtTime(0.011, t + 0.028);
  }
  pust([filtr('bandpass', 1700, 0.8), pas]);

  // Tiknutí s každou číslicí
  for (let i = 0; i < sekund; i++) {
    for (const [frekvence, sila, dozvuk] of [[1000, 0.5, 0.07], [2600, 0.22, 0.025]]) {
      const ton = kontext.createOscillator();
      const obal = kontext.createGain();
      ton.frequency.value = frekvence;
      obal.gain.setValueAtTime(0.0001, od + i);
      obal.gain.exponentialRampToValueAtTime(sila, od + i + 0.002);
      obal.gain.exponentialRampToValueAtTime(0.0001, od + i + 0.002 + dozvuk);
      ton.connect(obal).connect(vystup);
      ton.start(od + i);
      ton.stop(od + i + 0.15);
    }
  }
}

/** Pustí zvuk odpočtu a vrátí funkci, která ho utne. */
export function zvukOdpoctu(sekund = 3) {
  if (zvuk?.state !== 'running') return () => {};
  const vystup = zvuk.createGain();
  vystup.connect(zvuk.destination);
  const od = zvuk.currentTime + 0.01;
  nahrajOdpocet(zvuk, vystup, od, sekund);
  const konec = setTimeout(() => vystup.disconnect(), (sekund + 0.5) * 1000);
  return () => { clearTimeout(konec); vystup.disconnect(); };
}

/* ---------- Podkresová hudba: klidné akordy a lehká melodie ---------- */
const DOBA = 2.5; // sekund na akord
const AKORDY = [ // basa, akord a tóny melodie (MIDI)
  [36, [55, 59, 64], [76, 79]],
  [33, [55, 60, 64], [72, 76]],
  [41, [57, 60, 64], [69, 77]],
  [43, [55, 59, 62], [74, 71]],
  [40, [55, 59, 62], [79, 74]],
  [33, [55, 60, 64], [76, 72]],
  [38, [53, 57, 60], [77, 69]],
  [43, [53, 57, 62], [74, 67]],
];
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

export async function slozHudbu() {
  const delka = DOBA * AKORDY.length;
  const f = 32000;
  // Nahrají se dvě kola a použije se druhé, aby dozvuky na konci navázaly na začátek.
  const studio = new OfflineAudioContext(1, 2 * delka * f, f);
  const vystup = studio.createBiquadFilter();
  vystup.type = 'lowpass';
  vystup.frequency.value = 1500;
  vystup.connect(studio.destination);

  const ton = (midi, od, nabeh, drzet, dozvuk, sila, typ) => {
    const o = studio.createOscillator();
    const g = studio.createGain();
    o.type = typ;
    o.frequency.value = hz(midi);
    g.gain.setValueAtTime(0, od);
    g.gain.linearRampToValueAtTime(sila, od + nabeh);
    g.gain.setTargetAtTime(0, od + nabeh + drzet, dozvuk);
    o.connect(g).connect(vystup);
    o.start(od);
    o.stop(od + nabeh + drzet + dozvuk * 7);
  };
  for (let i = 0; i < AKORDY.length * 2; i++) {
    const t = i * DOBA;
    const [basa, akord, melodie] = AKORDY[i % AKORDY.length];
    for (const k of [0, 0.625]) ton(basa, t + DOBA * k, 0.04, 0.5, 0.35, 0.1, 'sine');
    for (const n of akord) ton(n, t, 0.5, 1.6, 0.5, 0.04, 'triangle');
    // Osm dob na akord: rozložený akord s tóny melodie na druhé a páté
    [akord[0], melodie[0], akord[1], akord[2], melodie[1], akord[2], akord[1], null].forEach((n, k) => {
      if (n) ton(n < 67 ? n + 12 : n, t + (DOBA * k) / 8, 0.008, 0, 0.28, n >= 67 ? 0.05 : 0.026, 'sine');
    });
  }
  const nahravka = await studio.startRendering();
  const b = studio.createBuffer(1, Math.round(delka * f), f);
  b.copyToChannel(nahravka.getChannelData(0).subarray(Math.round(delka * f), 2 * Math.round(delka * f)), 0);
  return b;
}

let chceHudbu = false;

export async function pustHudbu() {
  if (chceHudbu) return;
  chceHudbu = true;
  const b = await smycka;
  if (!chceHudbu || hudba || !b) return;
  const zdroj = zvuk.createBufferSource();
  const hlasitost = zvuk.createGain();
  zdroj.buffer = b;
  zdroj.loop = true;
  hlasitost.gain.setValueAtTime(0, zvuk.currentTime);
  hlasitost.gain.linearRampToValueAtTime(HLASITOST_HUDBY, zvuk.currentTime + 1.5);
  zdroj.connect(hlasitost).connect(zvuk.destination);
  zdroj.start();
  hudba = { zdroj, hlasitost };
}

export function ztlumHudbu() {
  chceHudbu = false;
  if (!hudba) return;
  const { zdroj, hlasitost } = hudba;
  hudba = null;
  hlasitost.gain.cancelScheduledValues(zvuk.currentTime);
  hlasitost.gain.setTargetAtTime(0, zvuk.currentTime, 0.15);
  zdroj.stop(zvuk.currentTime + 1);
}
