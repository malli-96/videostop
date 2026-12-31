// Porovnávání názvů a odpovědí bez ohledu na diakritiku, velikost písmen a interpunkci.

export const norma = (s) => ` ${(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
export const obsahuje = (text, cast) => norma(cast).trim() !== '' && norma(text).includes(norma(cast));

const slova = (s) => norma(s).trim().split(' ').filter((w) => /^\d+$/.test(w) || w.length >= 3);
const BEZNA = new Set(['the', 'and', 'pro', 'jak', 'pod', 'nad', 'dva', 'tri', 'muz', 'zena', 'film']);

/** Je odpověď (třeba i skloňovaná) součástí názvu filmu? Pak ji hráči znají z prvního řešení. */
export function odpovedJeVNazvu(odpoved, film) {
  const nazev = [...slova(film.nazev), ...slova(film.original)].filter((w) => !BEZNA.has(w));
  return slova(odpoved).filter((w) => !BEZNA.has(w)).some((a) => nazev.some((b) => {
    if (a === b) return true;
    let spolecne = 0;
    while (spolecne < a.length && a[spolecne] === b[spolecne]) spolecne++;
    return spolecne >= Math.max(4, Math.min(a.length, b.length) - 1);
  }));
}

/** Klíče, podle kterých se pozná, že jde o tentýž film. */
export const kliceFilmu = (f) => [norma(f.nazev), norma(f.original), f.wiki && `w:${norma(f.wiki)}`].filter((k) => k && k.trim());
