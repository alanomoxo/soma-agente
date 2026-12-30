---
name: openverse-audio
description: Find openly licensed music, sound effects and images with the Openverse API (api.openverse.org/v1), check the licence for commercial use and keep the attribution. Use when the user needs a soundtrack, a whoosh, click or impact sound, ambience or a free image for an animation.
version: 1
---

# Openverse: music, sound effects and images with a licence

Openverse indexes Creative Commons and public domain media. The API needs no key for light use (anonymous requests are rate limited and return at most 20 results a page).

## Search

```
GET https://api.openverse.org/v1/audio/?q=whoosh&category=sound_effect&license_type=commercial&page_size=20
GET https://api.openverse.org/v1/audio/?q=lofi%20beat&category=music&length=medium&license=cc0,by
GET https://api.openverse.org/v1/images/?q=paper%20texture&license_type=commercial,modification
```

Useful parameters:
- `q`: search words (English usually finds more).
- `license`: `cc0`, `pdm`, `by`, `by-sa`, `by-nc`, `by-nd`, `by-nc-sa`, `by-nc-nd` (comma separated).
- `license_type`: `commercial` (allows commercial use), `modification` (allows edits). For client work use `license_type=commercial,modification`.
- Audio: `category` = `music`, `sound_effect`, `podcast`, `audiobook`; `length` = `short` (<30 s), `medium`, `long`.
- `page`, `page_size`, `source` (e.g. `freesound`, `jamendo`, `wikimedia_audio`).

Each result has `title`, `creator`, `license`, `license_version`, `license_url`, `attribution` (a ready-made credit line), `url` (the file), `foreign_landing_url` (the original page), `duration` (milliseconds, audio), `filetype`.

## Where to run it

- Blender or Cinema 4D: the scripting tool with `urllib.request` (add a `User-Agent` header), then download the chosen file into the project folder the user picked.
- Other programs: give the user the search page, for example `https://openverse.org/search/audio?q=whoosh&license_type=commercial`, and the two or three best results with their links; once they download a file, import it.

Ask before downloading. Never send the user's personal data in the query.

## Choosing and crediting

- Present 3–5 options with title, creator, length and licence, then let the user pick.
- Prefer `cc0` and `pdm` (no credit needed). With `by` and `by-sa` the credit is required: keep the `attribution` text and put it in the video description or end credits; with `by-sa` the edit must keep the same licence. Avoid `nc` for anything commercial and `nd` when you will cut or remix.
- Open `foreign_landing_url` to confirm the licence on the original page before final delivery; the index can be out of date.
- Save a `CREDITOS.txt` next to the project with every third-party file used and its attribution.
- For sync, analyse the chosen track with the `librosa-beat-sync` skill.
