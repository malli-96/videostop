# Videostop

Hra na hádání filmů podle krátkých ukázek. Běží celá v prohlížeči, bez serveru.

Hráč zvolí českou nebo světovou kinematografii a 1–20 otázek. Každé kolo má čtyři kroky, na další se vždy čeká na pokyn: ukázka (17–18 s, před ní filmový odpočet 3–2–1), název filmu, doplňující otázka, odpověď.

## Soubory

| Soubor | Obsah |
| --- | --- |
| `filmy.js` | Databáze filmů: YouTube ID, začátek a délka ukázky, poměr stran, otázky a článek, podle kterého jsou ověřené |
| `hra.js` | Průběh hry a přehrávač |
| `generuj.js` | Živé generování: návrh filmu, hledání ukázky na YouTube a její kontrola |
| `ai.js` | Spojení s AI (Anthropic nebo OpenRouter) a otázky z Wikipedie |
| `zvuk.js` | Zvuk odpočtu a podkresová hudba, obojí se počítá v prohlížeči bez nahrávek |
| `text.js` | Porovnávání názvů a odpovědí, rozpoznání stejného filmu |
| `index.html`, `styl.css` | Stránka a vzhled |

## Přidání filmu

Do `filmy.js` přidejte řádek podle vzoru. `kat` je `cz` nebo `svet`, `pomer` je poměr stran videa (1.78 pro 16:9, 1.33 pro 4:3), `wiki` má tvar `cs:Název článku`. Zkontrolujte, že se v ukázce neobjeví název filmu.

## Archiv a generování

Na začátku hráč volí, odkud kola budou:

- **Z archivu:** ukázky a otázky z `filmy.js`, bez klíčů. Přidávají se k nim filmy, které si hráč sám vygeneroval; ty zůstávají uložené jen v jeho prohlížeči.
- **Vygenerovat nově:** AI navrhne film, ten se ověří na Wikipedii a ve Wikidatech (rok, země, jazyk), YouTube Data API najde scény, AI z nich podle názvu a snímků jednu vybere a z článku vznikne otázka. Otázka se použije, jen když je její citace v článku doslova a potvrdí ji druhý dotaz. Co neprojde, zahodí se a zkusí se jiný film. Automatická kontrola není stoprocentní.

Nejstarší rok filmu platí pro archiv i pro generování. Stejný film se v jedné hře neopakuje.

Generuje se na pozadí během celé hry. Když hráči už jen čekají, hra počká na novou ukázku nejvýš 12 sekund a pak pustí jednu z archivu; generování další mezitím pokračuje. Tlačítkem **Doplnit archiv** si hráč může připravit nové ukázky na příště.

Ke generování je potřeba klíč k AI (Anthropic nebo OpenRouter, model s podporou obrázků) a klíč k YouTube Data API v3. Bez klíče k YouTube se ukázky berou z archivu a generují se jen otázky. Klíče zadává hráč ve hře, do repozitáře nikdy nepatří. Klíč k YouTube je vhodné v Google Cloud omezit na adresu hry a na YouTube Data API v3.

## Místní spuštění

```
python -m http.server 8123
```

Ukázky se přehrávají z YouTube, repozitář žádné video neobsahuje. Práva k nim patří jejich vlastníkům.
