# Portfolio Site

My personal portfolio, [tcbarzyk.dev](https://tcbarzyk.dev). The whole site is one set of lines on a
canvas that takes a different shape on each page. It can be played as an instrument, and it has a
four-key rhythm game that plays osu!mania maps, and a log of the albums I review: a crate of
sleeves to flip through, and a turntable where each groove of the record is a track.

## Tech stack

- Astro
- TypeScript
- Canvas 2D and Web Audio

## Project structure

- `src/components/` — the page shell (`Hero.astro`) and the About, Experience, Projects and Contact views
- `src/components/albums/` — the Albums page: the crate, the turntable and the painted sleeves
- `src/lines/` — the line renderer, its shapes and its sounds
- `src/game/` — the rhythm game
- `src/data/` — the text on the pages. Album reviews go in `src/data/albums.ts` (covers in
  `public/albums/`); until there is one, `npm run dev` shows made-up demo albums and the built site
  shows an empty crate
- `public/` — resume, project images and the icons

## Running it

```sh
npm install
npm run dev
```

## Build

```sh
npm run build
npm run preview
```
