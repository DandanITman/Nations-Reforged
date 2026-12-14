# Contributing to Nations Reforged

Thanks for helping improve the game. You can [play the current version](https://dandanitman.github.io/Nations-Reforged/) without installing anything.

## Report a bug or suggest a change

[Open an issue](https://github.com/DandanITman/Nations-Reforged/issues). For a bug, include what you did, what happened, what you expected, and your browser. A screenshot, map seed and match settings help reproduce gameplay problems. For a large feature or balance change, discuss the idea in an issue before spending time on it.

## Work on the game

1. Fork the repository into your GitHub account and clone your fork.
2. Create a branch for your change.
3. Install Node.js 24, then run `npm ci` and `npm run dev`.
4. Open `http://localhost:5173/` in a desktop browser.

The [game design](docs/GDD.md) and [technical guide](docs/TECH.md) explain the simulation, renderer and UI. The [battle sandbox](http://localhost:5173/?battle=1) is useful for testing army commands while the development server is running.

## Before opening a pull request

Keep the change focused. Preserve existing behavior outside its scope, and add a regression test when it would catch a meaningful bug.

```sh
npm test
npm run build -- --base=/Nations-Reforged/
npm run preview -- --base=/Nations-Reforged/
```

Open `http://localhost:4173/Nations-Reforged/` to check the production build. Check the menu, start a match and try the behavior you changed. Include screenshots or a short recording for visible changes.

Push your branch to your fork and open a pull request against `main`. Describe the problem, your change and how you checked it. Maintainers review and merge pull requests. Contributors do not need direct write access to the main repository.

## Assets and licenses

Contributions of original project material use the [MIT license](LICENSE). Only contribute code or assets you have permission to share. Record the author, source, license and any modifications for third-party material. Keep [third-party notices](public/THIRD_PARTY_NOTICES.md), [sound credits](public/sfx/CREDITS.txt) and [sound sources](docs/SOUND_PICKS.md) up to date.

Do not commit dependency folders, generated builds, local saves, credentials or production video projects. The `.gitignore` covers the project's usual local files.

## Publishing

Pull requests run the **CI** workflow with read-only repository permissions. Pushes to `main` run tests, build the game for `/Nations-Reforged/` and deploy the `dist/` artifact through **Deploy to GitHub Pages**. The deployment job is the only job with Pages publishing permissions. The site can also be redeployed manually from that workflow on `main`.

GitHub repository settings must use **Pages → Source → GitHub Actions**. No custom domain or server is required. The `private` field in `package.json` prevents accidental publication to the npm package registry; it does not control the public GitHub repository or game site.
