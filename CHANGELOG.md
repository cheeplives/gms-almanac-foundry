# Changelog

## 0.2.0

GM-only material no longer goes into the world, where players' Foundry could read it.

- *Sync journal* writes only what every player may see. GM-only entries, GM notes, GM-only paragraphs and GM-only
  connections stay out of the journal. Foundry sends every journal page's text to every player's browser and hides
  GM-only pages and secret blocks only on screen, so a player who looked could read them.
- When the GM loads the world, the module takes out what earlier versions wrote for the GM: GM notes pages, GM-only
  entries' pages and secret blocks. It says what it removed. Nothing is lost: it is all still in GM's Almanac.
- The GM reads that material in the Almanac window instead: the *GM* button beside a name in the lookup, or a GM-only
  entry's own name, fetches the entry with its GM notes and shows it on the GM's screen only.
- For macros and other modules: `api.showGmView(entryId)` opens that window.

## 0.1.1

Safer handling of your API key and of what comes back from the site.

- Your API key is only sent to the address it was saved for. The address is a world setting, so if anyone changes it,
  your key stays in your browser and the window asks you before it is ever sent to the new address. A key you had
  already saved is tied to the address your world has when you first load this version.
- Notes from the site are cleaned to plain formatting (paragraphs, lists, tables, links) before they are written into
  the journal, so nothing in a note can run in your world.
- For macros and other modules: `api.client` is gone, as it handed out the key. Use `api.get(action, query)` and
  `api.post(action, body)` instead.

## 0.1.0

First version. Not yet run in a live Foundry world: see "Status" in the README.

- A window for the whole table with the campaign's date, shift, weather, moons and the clocks everyone can read.
  Only the GM needs an API key; players' windows read what the GM's client shares.
- The GM passes time from Foundry (*End shift*, *Pass time…*) and fills clocks.
- A chat line when time passes, and optionally Foundry's world time moves with it.
- *Sync journal* makes and updates a journal that mirrors the Encyclopedia, a page per entry, with GM-only entries,
  paragraphs and notes hidden from players by Foundry's own permissions.
- A lookup box that opens an entry's journal page.
- An API for macros and other modules, and two hooks.
