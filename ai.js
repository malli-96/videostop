// Spojení s modelem a generování doplňujících otázek. Model smí čerpat jen z článku na Wikipedii
// a otázka se použije, pouze když projde kontrolou citace i druhým nezávislým dotazem.

import { odpovedJeVNazvu } from './text.js';

export const MODELY = {
  anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'],
  openrouter: ['anthropic/claude-haiku-5.5', 'openai/gpt-5-nano', 'openai/gpt-5-mini', 'google/gemini-2.5-flash-lite'],
};

/** Chyba s textem pro hráče. Fatální se nemá hned zkoušet znovu (špatný klíč, limit), dočasná za chvíli pomine. */
export class Chyba extends Error {
  constructor(zprava, fatalni = false, docasna = false) { super(zprava); Object.assign(this, { fatalni, docasna }); }
}

const SCHEMA_OTAZKY = {
  type: 'object',
  properties: {
    otazka: { type: 'string' },
    odpoved: { type: 'string' },
    odpoved_v_clanku: { type: 'string' },
    citace: { type: 'string' },
  },
  required: ['otazka', 'odpoved', 'odpoved_v_clanku', 'citace'],
  additionalProperties: false,
};

const SCHEMA_KONTROLY = {
  type: 'object',
  properties: { potvrzeno: { type: 'boolean' } },
  required: ['potvrzeno'],
  additionalProperties: false,
};

export async function zeptej(nastaveni, prompt, schema, signal, obrazky = []) {
  const { poskytovatel, model, klic } = nastaveni;
  let odpoved;
  if (poskytovatel === 'anthropic') {
    odpoved = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': klic,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4000,
        messages: [{
          role: 'user',
          content: [
            ...obrazky.flatMap((o) => [{ type: 'text', text: o.popisek }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: o.data } }]),
            { type: 'text', text: prompt },
          ],
        }],
        output_config: { format: { type: 'json_schema', schema } },
      }),
    });
  } else {
    odpoved = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${klic}` },
      body: JSON.stringify({
        model,
        max_tokens: 4000,
        messages: [{
          role: 'user',
          content: [
            ...obrazky.flatMap((o) => [{ type: 'text', text: o.popisek }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${o.data}` } }]),
            { type: 'text', text: `${prompt}\n\nVrať pouze JSON podle tohoto schématu, bez dalšího textu:\n${JSON.stringify(schema)}` },
          ],
        }],
      }),
    });
  }

  if (!odpoved.ok) {
    if (odpoved.status === 401 || odpoved.status === 403) throw new Chyba('Poskytovatel klíč odmítl. Zkontrolujte, že je celý a platný.', true);
    if (odpoved.status === 404) throw new Chyba(`Model „${model}“ poskytovatel nezná.`, true);
    if (odpoved.status === 402) throw new Chyba('Na účtu poskytovatele není kredit.', true);
    if (odpoved.status === 429) throw new Chyba('Poskytovatel hlásí příliš mnoho požadavků. Zkuste to za chvíli.', true, true);
    const telo = await odpoved.json().catch(() => null);
    throw new Chyba(telo?.error?.message || `Poskytovatel vrátil chybu ${odpoved.status}.`);
  }

  const data = await odpoved.json();
  let text;
  if (poskytovatel === 'anthropic') {
    if (data.stop_reason !== 'end_turn') throw new Chyba('Model odpověď nedokončil.');
    text = data.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  } else {
    text = data.choices?.[0]?.message?.content || '';
  }
  const json = text.match(/\{[\s\S]*\}/);
  if (!json) throw new Chyba('Model nevrátil odpověď v očekávané podobě.');
  return JSON.parse(json[0]);
}

export async function vyzkousej(nastaveni) {
  await zeptej(nastaveni, 'Toto je zkouška spojení. Nastav potvrzeno na true.', SCHEMA_KONTROLY, AbortSignal.timeout(30000));
}

export async function nactiClanek(wiki, signal) {
  const jazyk = wiki.slice(0, 2);
  const parametry = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', prop: 'extracts',
    explaintext: '1', redirects: '1', titles: wiki.slice(3),
  });
  const r = await fetch(`https://${jazyk}.wikipedia.org/w/api.php?${parametry}`, { signal });
  if (!r.ok) throw new Chyba('Článek na Wikipedii se nepodařilo načíst.');
  const text = Object.values((await r.json()).query.pages)[0].extract || '';
  if (text.length < 1200) throw new Chyba('Článek je na otázku příliš krátký.');
  return text.slice(0, 30000);
}

const srovnej = (s) => s.toLowerCase().replace(/[\s\u00a0]+/g, ' ').replace(/[„“”"'’‘]/g, '').trim();

export function citaceSedi(clanek, o) {
  const citace = srovnej(o.citace || '');
  const odpoved = srovnej(o.odpoved_v_clanku || '');
  return citace.length >= 20 && odpoved.length > 0 && srovnej(clanek).includes(citace) && citace.includes(odpoved);
}

export async function vymysliOtazku(nastaveni, film, signal) {
  const clanek = await nactiClanek(film.wiki, signal);
  const o = await zeptej(nastaveni, `Připrav jednu kvízovou otázku v češtině k filmu „${film.nazev}“ (${film.rok}). Hráči už název filmu znají.

Pravidla:
- Vycházej výhradně z článku níže, nic nepřidávej z vlastní paměti.
- Otázka má jedinou správnou, krátkou a jednoznačnou odpověď (jméno, místo, věc, číslo).
- Vyber zajímavost z děje, obsazení nebo natáčení, kterou může znát běžný divák. Neptej se na tržby, hodnocení ani názory.
- Otázka nesmí obsahovat odpověď.
- Odpověď nesmí být název filmu ani jeho část, ani jméno postavy, po které se film jmenuje. Hráči název už znají.
${film.otazky.length ? `- Vyhni se těmto otázkám: ${film.otazky.map((q) => q[0]).join(' ')}\n` : ''}- citace: souvislý úsek článku opsaný doslova v původním jazyce, který odpověď dokazuje.
- odpoved_v_clanku: odpověď přesně tak, jak je napsaná uvnitř citace.
- odpoved: táž odpověď česky pro hráče.

<clanek>
${clanek}
</clanek>`, SCHEMA_OTAZKY, signal);

  if (!o.otazka || !o.odpoved || !citaceSedi(clanek, o)) throw new Chyba('Otázka neprošla kontrolou citace.');
  if (odpovedJeVNazvu(o.odpoved, film) || odpovedJeVNazvu(o.odpoved_v_clanku, film)) throw new Chyba('Odpověď na otázku prozrazuje už název filmu.');

  const kontrola = await zeptej(nastaveni, `Posuď kvízovou otázku k filmu „${film.nazev}“ (${film.rok}).
Citace z Wikipedie: ${o.citace}
Otázka: ${o.otazka}
Odpověď: ${o.odpoved}

Nastav potvrzeno na true jen tehdy, když citace sama jasně dokazuje, že odpověď je správná, a otázka nepřipouští jinou správnou odpověď. Při jakékoli pochybnosti nastav false.`, SCHEMA_KONTROLY, signal);
  if (kontrola.potvrzeno !== true) throw new Chyba('Otázka neprošla druhou kontrolou.');

  return { otazka: o.otazka, odpoved: o.odpoved, ai: true };
}
