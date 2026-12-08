# Portfolio Site

My personal portfolio, [tcbarzyk.dev](https://tcbarzyk.dev). The whole site is one set of lines on a
canvas that takes a different shape on each page. It can be played as an instrument, and it has a
four-key rhythm game that plays osu!mania maps.

## Tech stack

- Astro
- TypeScript
- Canvas 2D and Web Audio

## Project structure

- `src/components/` — the page shell (`Hero.astro`) and the About, Experience, Projects and Contact views
- `src/lines/` — the line renderer, its shapes and its sounds
- `src/game/` — the rhythm game
- `src/data/` — the text on the pages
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
