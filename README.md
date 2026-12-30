# brick-sorter

Scan a photo of loose bricks, sort them by part and color, and get custom build ideas with step-by-step drawings.

A personal project. Works with LEGO® bricks; not affiliated with or endorsed by the LEGO Group.

## Set up

1. In this repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Merge to `main`. The site goes live at https://shkun.github.io/brick-sorter/ once the tests pass.
3. Create an API key at https://platform.claude.com/settings/keys and set a monthly spending limit.
4. Open the site, go to **Settings**, and paste the key. **Never put the key in this repo.**

## What is stored where

Everything is in the browser's own storage, on one device. Nothing is sent anywhere except photos and brick lists, which go to the Claude API when you scan or ask for builds.

- `brick-sorter:v1`: your bricks and saved builds
- `brick-sorter:key`: your API key (only until the tab closes if you uncheck "Remember it")
- `brick-sorter:workspace`: workspace ID, only for keys that need one
- `brick-sorter:model`, `brick-sorter:spent`: model choice and estimated spending

All sites under `shkun.github.io` share browser storage, so only host code you trust there. Clearing site data erases the collection, so use **Settings → Download backup**.

## Code

Plain HTML, CSS and JavaScript in `site/`, with no build step.

- `js/app.js`: screens, scanning, build ideas
- `js/blocks.js`: colors, part shapes, block drawings, and the check that a design can be built
- `js/claude.js`: Claude API calls, models and prices
- `js/store.js`: saved data

Run it with `python3 -m http.server -d site`. Test it with `pip install -r tests/requirements.txt`, `playwright install chromium`, then `pytest tests`. The tests use a pretend API and cost nothing.

## Later

- Next: fuller step-by-step building guide, beyond the current numbered steps and drawings.
- Sync between devices. Only `js/store.js` should need to change, plus a small server.
- Better part identification with Brickognize, and part numbers checked against Rebrickable.
