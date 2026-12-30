# Videostop

Hra na hádání filmů podle krátkých ukázek. Běží celá v prohlížeči, bez serveru.

Hráč zvolí českou nebo světovou kinematografii a 1–20 otázek. Každé kolo má čtyři kroky, na další se vždy čeká na pokyn: ukázka (17–18 s), název filmu, doplňující otázka, odpověď.

## Soubory

| Soubor | Obsah |
| --- | --- |
| `filmy.js` | Databáze filmů: YouTube ID, začátek a délka ukázky, poměr stran, otázky a článek, podle kterého jsou ověřené |
| `hra.js` | Průběh hry a přehrávač |
| `ai.js` | Volitelné otázky od AI (Anthropic nebo OpenRouter) |
| `index.html`, `styl.css` | Stránka a vzhled |

## Přidání filmu

Do `filmy.js` přidejte řádek podle vzoru. `kat` je `cz` nebo `svet`, `pomer` je poměr stran videa (1.78 pro 16:9, 1.33 pro 4:3), `wiki` má tvar `cs:Název článku`. Zkontrolujte, že se v ukázce neobjeví název filmu.

## AI otázky

Hra je nepotřebuje. Klíč zadává hráč přímo ve hře a posílá se jen zvolenému poskytovateli; do repozitáře nikdy nepatří. Model vychází z článku na Wikipedii a otázka se použije, jen když je její citace v článku doslova a potvrdí ji druhý dotaz. Jinak se použije ručně ověřená otázka.

## Místní spuštění

```
python -m http.server 8123
```

Ukázky se přehrávají z YouTube, repozitář žádné video neobsahuje. Práva k nim patří jejich vlastníkům.
