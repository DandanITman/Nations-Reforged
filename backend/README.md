# Multiplayer lobby

## Play locally

Use Node.js 24 at the repository root.

```sh
npm ci
npm run dev
```

Open the printed localhost address in two independent browser windows. Choose **Multiplayer** and use different player names. Create a two-player room in one window, then join in the other. Once the guest is ready, the host can start. Keep both windows visible while testing.

On Windows, [Play multiplayer.cmd](Play%20multiplayer.cmd) starts the development server on port 5187 and opens the lobby once dependencies are installed. Press Ctrl+C in the launcher to stop.

Vite dev and preview serve a local WebSocket lobby at `/multiplayer?v=1` when `VITE_MULTIPLAYER_URL` is unset. Its rooms last until that server stops. A second computer needs an HTTPS game URL and a reachable secure lobby. A localhost invitation only works on the same machine.

## Room access

- **Open** rooms appear in the directory. Their six-character code is public.
- **Password** rooms appear with a lock. Players need either the password or the complete invite link. Only a salted password verifier is stored.
- **Invite only** rooms are hidden and require the complete link. The link carries a random secret in the URL fragment. Anyone with the link can use it until it is replaced or the game starts.

Before starting, the host can replace the invite link or change access. Both actions invalidate previous invite secrets. Existing members keep their seats. Each browser receives a separate seat token for reconnecting. After a socket closes the seat is held for 60 seconds. A deliberate exit releases it immediately. A started game accepts only returning members.

## Match rules

The host can change **Peace time** and **Neutral raiders** before starting. The directory shows custom settings, and guests can see the host's choices in the room. A change clears guest readiness.

Deploy the updated lobby Worker alongside the game to enable these controls online. An older server or player limits a room to the default rules. A player with an older game must refresh before joining or resuming a room that uses custom rules.

Host and guest must run the same version of the game. The host turns away a tab from before an update and names the player who must refresh the page (`BUILD` in `src/multiplayer/Session.ts`, the save version).

## During play

The host controls pause and speed. Opening the game menu leaves the other players running. A guest sends orders and receives a filtered view of the battlefield. The host runs AI, economy and combat. The host is trusted, so these rooms are for casual games. Local saves and loads are disabled during online play.

While the match is running, guests receive encrypted recovery points roughly every 3.5 seconds. On host refresh, departure or expiration of the host's reconnect window, the lobby gives the next connected player the recovery key. The successor rebuilds the match from the last checkpoint and checks its world fingerprint. This can rewind a few seconds and takes longer in late games. A missing checkpoint or a replay mismatch, including a difference between browser engines, can prevent takeover. Use the same browser version for the best chance of recovery.

## Connect a hosted game

For the itch.io ZIP, set `VITE_MULTIPLAYER_PAGE=https://dandanitman.github.io/Nations-Reforged/?multiplayer=1` when building with `--base=./`. Multiplayer opens the hosted lobby in a new tab so the Worker can keep its existing origin restriction. Leave that variable unset for Pages and local play.

GitHub Pages serves the game files. The WebSocket endpoint runs independently on a Cloudflare Worker. The configured SQLite Durable Object keeps a shared directory, room settings and private reconnect and recovery credentials. The browsers exchange orders, world updates and encrypted migration checkpoints through WebRTC. The service never runs a game simulation.

1. Set `ALLOWED_ORIGINS` in [wrangler.jsonc](wrangler.jsonc) to the exact browser origins that will host the game, separated by commas. The default is the project's GitHub Pages origin. Do not include paths or trailing slashes. To test a remote Worker from a local build, also allow that exact localhost origin.
2. Verify the Worker bundle locally with `npx wrangler@4 deploy --dry-run --config backend/wrangler.jsonc`. This step does not publish.
3. To publish the lobby, authenticate with `npx wrangler@4 login` and run `npx wrangler@4 deploy --config backend/wrangler.jsonc`. This creates the Worker and its Durable Object binding on your Cloudflare account.
4. The [Pages workflow](../.github/workflows/pages.yml) defaults to the deployed Nations Reforged lobby. To change the endpoint, set the repository's Actions variable `VITE_MULTIPLAYER_URL` to a public address such as `wss://nations-reforged-lobby.YOUR-SUBDOMAIN.workers.dev/multiplayer` and rebuild the game. The browser adds the protocol version. For other hosts, supply the same variable at build time.
5. Verify with two browsers on separate networks. Check password rejection, invite entry and a successful match before sharing the build. Static hosting alone cannot accept the WebSocket upgrade.

## TURN relay

Without credentials clients try direct WebRTC via STUN. This can expose the peers' IP addresses to each other and may fail across restrictive networks. To enable the fallback and relay-only routing for open matches, create a [Cloudflare TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/) and store both values as Worker secrets.

```sh
npx wrangler@4 secret put TURN_KEY_ID --config backend/wrangler.jsonc
npx wrangler@4 secret put TURN_KEY_API_TOKEN --config backend/wrangler.jsonc
```

Never place these secrets in a `VITE_` variable. The Worker issues four-hour credentials only after room authorization. If credential generation fails, the client receives STUN only. Verify the selected ICE candidate pair in the browser's WebRTC diagnostics. For open matches with TURN available it should use a relay. Monitor [relay bandwidth](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) and [Worker usage](https://developers.cloudflare.com/durable-objects/platform/pricing/) before opening access widely.

## Checks

Run `npm test -- tests/multiplayerLobby.test.ts` for lobby behavior and `npm run typecheck` for the shared message types and both server adapters. For a production-style local check, run `npm run build -- --base=/Nations-Reforged/` and `npm run preview -- --base=/Nations-Reforged/`.
