# CLAUDE.md

Guidance for Claude Code (and any other coding agent) working in this repository. Read it fully at the start of every session.

## Language rule

**Everything written in this repository must be in English**: code, identifiers, comments, commit messages, PR titles and descriptions, docs, test names, log messages and this file. This holds even when the user talks to you in another language: answer the user in their language, but write repository content in English.

The one exception is translation files: `resources/lang/*.json` other than `en.json` are managed by Crowdin. Never edit them.

## openfront-light: custom modifications (read first)

This checkout is **openfront-light**, a stripped-down fork of OpenFront meant to be self-hosted on a **private, non-public server**. It runs without the closed-source API, so everything that only makes sense on openfront.io (public matchmaking, ads, accounts, store, clans, leaderboards) is removed or hidden. The rest of this file describes upstream OpenFront; where it conflicts with this section, this section wins.

### Rule: document every modification here

**Every change made to this repository must be recorded in the changelog below, in the same commit as the change.** This applies to Claude and to any other agent or contributor. For each entry, give what was changed, why, and which files it touches, so a future upstream merge can tell a deliberate divergence from a bug. Also mark the code itself with an `openfront-light:` comment at each divergence from upstream, so `grep -rn "openfront-light:"` finds them all.

Guidelines for light changes:

- Prefer hiding an entry point or unmounting a component over deleting upstream modules, so upstream merges stay easy. Delete a module only when nothing needs it any more (e.g. the ad code).
- Keep the test suite green: update or remove the tests that asserted removed behaviour, and add tests for new light-specific behaviour.
- Remove UI text keys from `resources/lang/en.json` when they become unused (`tests/TranslationSystem.test.ts` enforces this). Never touch the other language files.

### Changelog

#### 1. No public lobbies: only solo and private games

- **Server**: `MasterLobbyService` takes a `schedulePublicLobbies` constructor flag (default `true`, so the upstream scheduler tests still run). `src/server/Master.ts` passes `false`, so the master never creates scheduled `ffa` / `team` / `special` lobbies and refuses a lobby coordinator's `createGame`. Hosted (private) lobbies are unaffected. Test: `tests/server/MasterLobbyServiceNoPublicLobbies.test.ts`.
- **Client home screen** (`src/client/GameModeSelector.ts`): only **Solo** (+ **Tutorial** for new players) and **Create Lobby** / **Join Lobby** remain. The public lobby cards, the "Upcoming" link to the lobby browser, the Ranked button, and the hosted-lobby badge on Join are removed. The exported gating helpers (`shouldBlockMultiplayerAction`, `shouldBlockJoin`, ...) are kept because `Main.ts` and `DetailedGameViewModal` use them. The public-lobby socket is still opened, but only for its "new build deployed, reload" signal; its lobby snapshots are ignored.
- **Private lobby modal** (`src/client/HostLobbyModal.ts`): the Private/Public listing toggle is no longer rendered (listing needs an API subscription and there is no lobby browser any more). The underlying code is left in place.
- Tests updated: `GameModeSelectorGatingWiring`, `GameModeSelectorRestart`, `ReachabilityGating` (lobby-card cases removed); `tests/client/TrustedJoinGate.test.ts` deleted (it only covered joining public cards from the home screen).

#### 2. No ads, promos or upstream tracking

- Deleted: `src/client/AdGatekeeper.ts`, `src/client/Admiral.ts`, `src/client/HomepagePromos.ts`, `src/client/hud/layers/InGamePromo.ts`, `tests/AdGatekeeper.test.ts`.
- `src/client/Main.ts`: `window.adsEnabled` is always `false`; the Admiral / ad-block gate wiring, the `HomepagePromos` and `FeaturedStream` imports, the Playwire `PageOS` page-view call and the `ramp` / `Bolt` / `PageOS` window typings are removed.
- `index.html`: removed the Playwire (`ramp.js`), Google Ad Manager (`googletag`), Google Ads / Analytics (`gtag`) and Cloudflare Web Analytics tags, the Playwire / Funding Choices CSS, and the `<homepage-promos>`, `<in-game-promo>` and `<featured-stream>` (Twitch) elements. The CrazyGames SDK and Turnstile scripts are kept (other code waits on them); CrazyGames midgame ads only fire on crazygames.com, so they never run here.
- `src/client/hud/GameRenderer.ts`: the `InGamePromo` layer is gone.
- `src/client/MenuChrome.ts`: no longer reopens `<homepage-promos>`.
- `src/client/components/PlayPage.ts`: removed the upstream news banner (`<news-box>`, fed by the API), the Twitch "Streaming Now" panel and the Steam wishlist widget. `src/client/components/Footer.ts`: removed the Steam wishlist button.
- `src/client/hud/layers/WinModal.ts`: removed the end-of-game promos (Steam wishlist, cosmetic store, Discord invite); new players who lose still get the tutorial video.
- Tests updated: `MenuChrome`, `MainInitialize` (`adsEnabled` is now `false`), `GameRendererCreate`, `WinModal`.

#### 3. No links to proprietary / API-backed pages in the menu

- `src/client/components/DesktopNavBar.ts` and `MobileNavBar.ts`: removed the **Store**, **Inventory**, **Leaderboard** and **Clans** links and the profile / login menu (`<nav-account-menu>`). What remains: Play, plus the news (local changelog), help and settings icons (`NavUtilityIcons`). The same account menu is removed from the mobile top bar in `PlayPage.ts`.
- The page components themselves (`store-modal`, `inventory-modal`, `clan-modal`, `account-modal`, ...) are still mounted in `index.html` and reachable by `#modal=` deep links; they are simply no longer linked.
- Footer community links (GitHub, Reddit, Discord, wiki) and the Terms / Privacy pages are kept.
- Tests updated: `NavBars.settings`, `PlayPageTopBar`, `InventoryNavigation`.
- Removed now-unused `en.json` keys: `main.clans`, `main.inventory`, `main.leaderboard`, the public-lobby `mode_selector.*` / `public_lobby.*` keys, and the win-modal promo keys.

#### 4. No server-list API: Create / Join lobby are never greyed out

- **Problem**: the client polls the closed-source API for the server list (`/cluster.json`). Without the API, every heartbeat failed, and after two failures (about 10 s) `backendUnreachableConfirmed()` became true and greyed out Create / Join lobby with "Can't reach OpenFront servers".
- **Fix** (`src/client/ServerList.ts`): a module flag `serverListApiEnabled`, `false` in the light build. `fetchOnce()` returns no list without touching the network, and `startServerListPolling()` starts no heartbeat. Reachability stays unknown (never "confirmed unreachable"), and `apply()` answers `"fallback"`, so every own-server call uses the page's own server from `BOOTSTRAP_CONFIG`, which is what an upstream page does when the API is down.
- `setServerListApiEnabledForTests(true)` turns the upstream behaviour back on. The suites written against it call it: `tests/client/ServerList.test.ts`, `DesktopStatusBar`, `DetailedGameViewModalGatingWiring`, `ReachabilityGating`, `LobbySocket`, `MainInitialize`. The light default is covered by `tests/client/ServerListLight.test.ts`.

#### 5. Quiet Vite dev warning for `resources/` imports

- In dev, Vite's `publicDir` is `resources/`, and the client deliberately imports files from it as modules through the `resources` alias (atlas metadata, `lang/en.json`, `version.txt`, `QuickChat.json`, `countries.json`, ...). Vite printed "Assets in public directory cannot be imported from JavaScript" for each one on every `npm run dev`.
- `vite.config.ts` sets a `customLogger` (`quietResourcesImportWarnings`) that drops only that warning, and only for paths under `/resources/`. All other Vite output is unchanged.

#### 6. No calls to the closed-source API, and no log noise about it

Every background call to the absent API failed and logged, on every start or every few seconds. The calls are now skipped, not just silenced:

- **Server** (`src/server/Worker.ts`): the ranked check-in loops (`startRankedCheckinLoops`, "Error polling 1v1/2v2 lobby") are no longer started, and the `PrivilegeRefresher` (`cosmetics.json` + `reserved_clan_tags`) is never `start()`ed, so `get()` answers with the fail-open checker, as it did when the fetch failed. The now-unused worker `MapPlaylist` is removed.
- **Server** (`src/server/GameServer.ts`): `defaultGameServerDeps().archive` is a no-op. Finished games are not POSTed to the API archive ("error archiving game record").
- **Client** (`src/client/ApiBase.ts`): new `apiEnabled()` switch, `false` in the light build. `userAuth()` (`src/client/Auth.ts`) answers "signed out" without trying `/auth/refresh`, and `fetchCosmetics()` (`src/client/Cosmetics.ts`) returns `null` without fetching. That removes the relayed "Refresh failed", "No JWT found and shouldRefresh is false" and "Error getting cosmetics" warnings. `setApiEnabledForTests(true)` restores the upstream path in the suites written against it (Auth*, Cosmetic*, `AuthLogoutAnnounce`, `GrantedSubscriptionPurchase`, `InventoryRetryCache`). The light default is covered by `tests/client/ApiDisabledLight.test.ts`.
- **Client join flow** (`src/client/JoinLobbyModal.ts`): when the game server says a lobby does not exist (finished and cleaned up, or a wrong id), upstream falls back to the API's game archive (`GET api.<domain>/game/<id>`, `localhost:8787` in dev) to open it as a replay. `checkArchivedGame()` now answers `"not_found"` without fetching when `apiEnabled()` is false, so the player sees "lobby not found" instead of a CORS / network error (visible from another machine with `npm run dev:host`). Test: `tests/client/JoinLobbyModal.test.ts` ("archive lookup without the API").
- **Startup noise**: `dotenv.config({ quiet: true })` in `Server.ts`, `Logger.ts` and `WorkerMetrics.ts` (no more "injected env ... tip: ..." banner per process), no "No OTLP endpoint ..., remote logging disabled" line in `Logger.ts` (the normal state here; "OTEL enabled" is still printed when it is on), and `index.html` adds `dev-mode` to `globalThis.litIssuedWarnings` so Lit's "Lit is in dev mode" notice is not relayed to the terminal (Lit's other dev warnings still show). `tests/RenderDesktopDescriptor.test.ts` no longer expects the OTLP line.
- Deliberately kept: Vite's `ws proxy error: ECONNREFUSED`, which can appear once when the browser connects in the ~2 s before the game server's workers listen. It is a real proxy error and would also report a crashed server.

#### 7. Light self-host image (`Dockerfile.light`)

- **Why**: the upstream image (nginx + supervisord + `tsx` + full `node_modules` + every map) is built for openfront.io. A private server for 2-3 games behind a PaaS such as Clever Cloud (one port, TLS at the platform) needs much less. Guide: `docs/SelfHost.md`.
- **Image**: `Dockerfile.light` (+ `Dockerfile.light.dockerignore`) builds the client, bundles the server with esbuild (`npm run build-server-light`, output `dist/server/Server.mjs`, gitignored), and ships only `static/` + `dist/` on `node:24-alpine`. Defaults: `GAME_ENV=prod`, `PORT=8080`, `WORKER_PROXY=inprocess`, `NUM_WORKERS=1`, `INSTANCE_LETTER=a`, the always-pass Turnstile test key. The upstream `Dockerfile` is unchanged.
- **Single port** (`src/server/InProcessWorkerProxy.ts`, mounted in `Master.ts`): with `WORKER_PROXY=inprocess` the master forwards `/wN/` HTTP and WebSocket upgrades to worker N and the create-game endpoints to a random worker, replacing the nginx routing. `ServerEnv.masterPort()` reads `PORT` (default 3000). Test: `tests/server/InProcessWorkerProxy.test.ts`.
- **No `join_verify` call** (`src/server/Worker.ts`): new `ServerEnv.apiEnabled()` (`false`, `setApiEnabledForTests`). Outside Dev, first joins used to call the API's `/join_verify` and fail open after the error. They are now screened locally with `censorPlayer()`, as in Dev.
- **Map subset**: build-time `OPENFRONT_MAPS` (map directory names; empty = all maps, the upstream behaviour). `parseMapSubset` / `filterMapAssets` in `src/server/PublicAssetManifest.ts` drop the other maps from the asset manifest and `static/` (Australia's preview terrain is always kept for the cosmetics preview). `vite.config.ts` bakes `__ENABLED_MAPS__`, read by `src/client/utilities/EnabledMaps.ts`, which filters `MapPicker.ts`, `getRandomMapType()` (`GameConfigHelpers.ts`) and the default map of `SinglePlayerModal.ts` / `HostLobbyModal.ts`. Tests: `tests/MapSubsetAssets.test.ts`, `tests/client/EnabledMaps.test.ts`.
- **README**: `README.md` is rewritten for openfront-light (concept, the prebuilt `ghcr.io/tekmath/openfront-light:latest` image and its maps, building your own image, environment variables). The upstream README is not kept.

#### 8. GitHub Actions: checks, then build and publish the light image

- `.github/workflows/ci.yml` is the only pipeline. On every PR and push it runs lint, the format check (Oxfmt since the upstream merge of entry 12; Prettier before), tests, typecheck + `build-server-light`, and the generated-maps check. When they all pass, it builds `Dockerfile.light` for `linux/amd64`. It pushes to GHCR (`ghcr.io/<owner>/openfront-light`, with a registry layer cache under `:buildcache`) only when a `v*` tag is pushed: `:<tag>`, plus `:latest` for non-pre-release tags. The image's `GIT_COMMIT` is the tag name. The maps come from the `OPENFRONT_MAPS` repository variable, with the prebuilt-image selection as the default. The `image` job and its build step are named from the same condition, so a PR or `main` run reads "Build image (no publish)" / "Build image" and a `v*` tag run reads "Build and publish image" / "Build and push image".
- Removed upstream workflows that deploy to or automate openfront.io: `deploy.yml`, `release.yml`, `pr-gate.yml`, `issue-lifecycle-*.yml`, `pr-author.yml`, `pr-close-on-label.yml`, `pr-description.yml`, `pr-stale.yml`, `cherry-pick-milestone.yml`, `claude-code-review.yml`. The upstream-specific issue templates (`database_request`, `new-contribution-template-*`) are removed too. `scripts/pr-gate/` and `scripts/issue-lifecycle/` are kept (`tests/PrGateRules.test.ts` still covers the former).
- `.github/PULL_REQUEST_TEMPLATE.md` and `CODEOWNERS` now describe this fork instead of upstream's approved-issue process and teams.

#### 9. Prebuilt release tarball (run without Docker)

- **Why**: platforms that run a plain Node process (Clever Cloud's Linux runtime through [cc-openfront](https://github.com/TekMath/cc-openfront), a VM, ...) should not need Docker, nor a 5-minute client build, to run a release. The tarball is exactly what the image ships.
- **`Dockerfile.light`**: new `FROM scratch AS artifact` stage between `build` and the runtime stage. It holds `static/`, `dist/`, `defaults.env`, `LICENSE`, `LICENSE-ASSETS` and `LICENSING.md`. The runtime stage stays last, so it remains the default target: a plain `docker build -f Dockerfile.light .` gives the same image ID as before (checked), and the `build` stage is unchanged.
- **`deploy/defaults.env`**: the image's `ENV` defaults for `node --env-file=defaults.env`, without `NODE_OPTIONS` (the heap cap goes on the command line, which also wins over `NODE_OPTIONS`). Node never overrides a variable already set in the environment, so platform values win (checked on Node 24.21). It sets `GIT_COMMIT=unknown` because `ServerEnv.gitCommit()` throws without it; launchers export the real value from `static/commit.txt`.
- **Docs**: `docs/SelfHost.md` ("Prebuilt tarball", Clever Cloud points to cc-openfront).
- **CI** (`.github/workflows/ci.yml`, `image` job, now `contents: write`): on a `v*` tag only, after the image push, it builds `--target artifact` with the same maps, `GIT_COMMIT`, platform and registry cache as the image, packs it as `openfront-light-<tag>.tar.gz` (one top-level folder `openfront-light-<tag>/`, for `--strip-components=1`) plus a `.sha256`, and runs `gh release create <tag> --generate-notes` with both files (`--prerelease` when the tag contains `-`). If the release already exists (created in the GitHub UI, which pushes the tag and so starts this run), it uploads both files to it with `gh release upload --clobber` instead, keeping its notes; the v1.0.0 runs failed on "a release with the same tag name already exists" before this. `README.md` documents the tarball and the release.

#### 10. Bare persistentID accepted as the auth token outside Dev

- **Problem**: on a deployed light server (`GAME_ENV=prod`), creating a lobby failed with `401 {"error":"Invalid creator token"}`. With no API, no client ever has a JWT (`userAuth()` answers "signed out", entry 6), so it sends its bare persistentID, and `verifyClientToken()` only accepted that in Dev ("persistent ID not allowed in production"). The same check guards WebSocket joins and rejoins. Local `npm run dev` hid it because it runs in Dev.
- **Fix** (`src/server/jwt.ts`): a persistentID token is accepted in Dev **or** when `ServerEnv.apiEnabled()` is false (the light default). JWTs are still verified when sent. Test: `tests/server/PersistentIdTokenLight.test.ts`.

#### 11. Absolute asset URLs in the game worker when `CDN_BASE` is empty

- **Problem**: on a deployed light server, starting any game (solo or multiplayer) hung on the loading screen. The browser console showed `Failed to execute 'fetch' on 'WorkerGlobalScope': Failed to parse URL from /_assets/maps/world/manifest.<hash>.json`. The game worker is an inlined Blob worker (`?worker&inline`, `src/core/worker/WorkerClient.ts`), which has no base URL to resolve relative URLs against. Upstream always sets `CDN_BASE` to an absolute origin in production; the light server serves its own assets with an empty `CDN_BASE`, so the worker got relative URLs. `npm run dev` hid it because Vite serves the worker from a real URL in dev.
- **Fix**: new `workerCdnBase()` in `src/core/AssetUrls.ts`; `WorkerClient` sends the page origin as the worker's `cdnBase` when `CDN_BASE` is empty. Test: `tests/AssetUrls.test.ts`.
- **Superseded** by the upstream merge (entry 12): upstream's engine no longer fetches anything. `src/client/WorkerClient.ts` loads the map files on the page (where a relative URL resolves) and hands them to the worker in its `init` message. `workerCdnBase()` and its test are removed.

#### 12. Merge of upstream `main` (November 2026)

- **What**: upstream `openfrontio/OpenFrontIO` `main` (488 commits, up to "Run the release rollout once when a draft is published (#6581)") merged into the fork. Upstream split `src/core` into npm workspace packages under `packages/` (`engine-api`, `engine-lib`, `engine`, `shared`, `zbin`), moved `WorkerClient` to `src/client/`, replaced ESLint + Prettier with Oxlint + Oxfmt, replaced the Go map generator with `scripts/gen-maps/`, and moved to TypeScript 7. Every light change above was carried over; where upstream moved a file, the `openfront-light:` change moved with it.
- **Ads and tracking (entry 2), again**: removed the new upstream ad code: the AdShield script, the RAMP hashed-email snippet and the Playwire safe-area overrides in `index.html`; `src/client/AdForensics.ts`, `GoogleTag.ts`, `HashedEmail.ts` (and `syncHashedEmail` in `Main.ts`) with their tests; the moved `tests/client/AdGatekeeper.test.ts` and `tests/client/HomepagePromos.test.ts`. Upstream's `pr-review-instructions.yml` workflow (a bot for upstream's review queue) is removed like the other PR bots (entry 8).
- **Home screen (entry 1)**: `GameModeSelector.ts` keeps the light layout and takes upstream's new lobby lock (`inLobby` / `joiningLobbyId`, `resetJoinState`, `releaseRefusedJoin`, `menu-restored`), the lazy modals (`whenModalLoaded`) and the Steam-only session seed. Upstream's new `tests/client/GameModeSelectorLock.test.ts` drops its lobby-card cases; `tests/client/RankedTrustLock.test.ts` (the removed Ranked button) is deleted. The `ios-add-to-home-screen-banner` is gone upstream too.
- **Win modal (entry 2)**: upstream rewrote `WinModal.ts` (player cards, XP, FFA rating, "Get the look"). `innerHtml()` keeps only the tutorial video for new players who lose, and `show()` no longer calls `loadPatternContent()`. The "Get the look" and pattern promotion suites are removed from `tests/client/WinModalCard.test.ts` and `tests/client/graphics/layers/WinModal.test.ts`.
- **Map subset (entry 7)**: upstream now lists maps through `listedMaps` (every map but hidden ones such as the tutorial map). `EnabledMaps.enabledMapTypes()` returns the embedded listed maps, `MapPicker.ts` and the new `AtlasMap.ts` filter `listedMaps`, and `SinglePlayerModal.ts` only reads the manifests of embedded maps for its achievement count. `Dockerfile.light` copies the workspace manifests and `packages/` (and no longer `eslint.config.js` / `zbin/`). `Dockerfile.light.dockerignore` now also excludes `scripts/replay/` and `scripts/split-packages/`, as upstream's `.dockerignore` does: the root `tsconfig.json` includes them and they import from `tests/` (excluded from the context), so the image build's `tsc --noEmit` failed on them.
- **Winner replay (entry 6)**: upstream replays disputed games in a child process (`WinnerReplay.ts`) only to decide what is archived. `GameServerDeps.archiveEnabled` (false in `defaultGameServerDeps`, true in `tests/util/GameServerHarness.ts`) makes `settleWinner()` skip it. Test: `tests/server/WinnerReplaySettle.test.ts` ("skips the replay when archiveEnabled is false").
- **Entry 11** is superseded (see there).
- **Tests**: the new upstream suites written against the API call `setApiEnabledForTests(true)` (`AuthCosmeticScope`, `AuthPortalLogin`, `CosmeticsStaleRefresh`, `CosmeticsTierListing`, `PendingPurchase`, `StoreTracking`, `CosmeticPurchaseInPlace`, `WinModalCard`); `Experiments.test.ts` mocks `apiEnabled: () => true`. `PlayPageTopBar` drops its Streaming Now strip case. `tests/core/editor/TerrainEdit.test.ts` gives its "Tutorial, painted as many overlapping strokes" case the 30 s timeout its siblings already have: it takes ~6.6 s under coverage on this fork's GitHub runners and failed CI on Vitest's 5 s default. That was not enough: the v0.36.0 tag runs failed on other 5 s timeouts each time (`ScenarioEditing`, `PlayerName`), so `vite.config.ts` now sets `testTimeout` to 30 s when `CI` is set; local runs keep Vitest's 5 s default. Unused `en.json` keys removed: `main.clans`, `main.inventory`, `main.leaderboard`, `mode_selector.{lobbies_unreachable,offline_lobbies,retry_lobbies,servers_unreachable}`, `public_lobby.{see_all,upcoming}`.
- **Account / API features hidden (entries 3 and 6)**: upstream added features served by the closed-source API. They stay inert without an account; the ones still visible to a signed-out player are hidden when `apiEnabled()` is false: the solo modal's "Sign in for achievements" button and its saved games and scenario panels (`SinglePlayerModal.ts`), and the XP and FFA rating panels of the end screen (`WinModal.ts`). The in-game "save game" row already needs a linked account (`SettingsModal.canSave()`).
- **No SEO**: `index.html` drops the canonical link, the description and Open Graph tags and the Schema.org JSON-LD (all advertising openfront.io); `resources/public/robots.txt` disallows every crawler, and the ad network's `resources/public/ads.txt` is deleted. Test: `tests/server/RenderHtml.test.ts` ("renders no SEO tags").
- **No game-portal script gating**: upstream's inline `__onPoki` / `__onViverse` / `__loadThirdPartyScript` scripts in `index.html` (they keep third-party scripts out of the Poki and VIVERSE iframes) are removed; the CrazyGames SDK is a plain `<script async>` again. The client's own portal detection (`src/client/poki/`, `ViverseSDK.ts`) is unchanged.
- **CI (entry 8)**: the format job runs `npm run format:check` (Oxfmt), the typecheck job runs `npm run typecheck` (root + every package), and the gen-maps job no longer sets up Go.

#### 13. Prebuilt maps: World 4000 and World 10000 instead of Giant World Map

- **Why**: upstream now marks Giant World Map `hidden` (`Maps.gen.ts`), so `listedMaps` leaves it out and the map picker never offered it: the prebuilt image and tarball carried 10 MB nobody could select. Upstream added two big world maps, World 4000 and World 10000.
- **Change**: the default `OPENFRONT_MAPS` of `.github/workflows/ci.yml` (used when the repository variable is unset) is now `world,world4000,world10000,europe,northamerica,southamerica,asia,africa`. World 10000 alone adds about 80 MB to the image and the tarball. `README.md` lists the new set.

#### 14. Troop plane: first custom weapon

- **What**: a new unit, `UnitType.TroopPlane` ("Troop Plane"), launched from the bottom bar (`UnitDisplay`, last tile, plane icon, hotkey `V`). It costs a flat 1M gold. The player picks a land tile they could attack; the preview shows a crosshair and a small drop-zone circle (`Config.troopPlaneDropRadius()`, 5 tiles) plus the enemy SAM ranges. On click the client sends the new `troop_plane` intent (`TroopPlaneIntentSchema`, appended last to the intent union so upstream intents keep their wire tags) with the attack ratio's share of the troops, like a boat. The plane takes off from the player's border tile closest to the target (`PlayerImpl.troopPlaneSpawn`, no building needed), flies a straight line (flat Bézier, `nukeSpeed(TroopPlane)` = 4 tiles/tick) and, on arrival, takes the drop tile and starts an attack from it with the carried troops (`TroopPlaneExecution`). If the tile became the player's own or a friend's meanwhile, the troops come home.
- **SAMs**: the plane carries a nuke state and a trajectory, so `SAMLauncherExecution` / `SAMMissileExecution` target and intercept it exactly like an atom bomb; an intercepted plane loses all its troops. Nuke blasts ignore it (it flies over them).
- **Airhead kept alive** (`PlayerExecution`, `Player.airheads()` / `addAirhead()` / `pruneAirheads()`): the cluster pass annexes any enclave surrounded by a single player. A landing deep in enemy land vanished on the next pass as soon as its attack ended or a stronger counter-attack cancelled it. On landing the drop tile is recorded on the player; a secondary cluster whose bounding box holds a drop tile the player still owns is spared, so the enemy has to conquer the airhead by attacking it. The airhead is forgotten once its drop tile falls. The list is in the player snapshot as an optional `airheads` field, written only when non-empty, so snapshots of games without a plane are unchanged. Boat landings never need this: a shore cluster is never "surrounded".
- **Rendering**: the plane is a new atlas column drawn at load time (`withTroopPlaneColumn` / `troopPlaneCellGrays` in `UnitPass.ts`; the atlas file is unchanged), coloured in the owner's colours instead of the nukes' flicker, rotated to its heading (4th instance byte + `unit.vert.glsl`), smoothed per frame and followed by an owner-coloured contrail (`TRAIL_TYPES`, `TrailManager`). The train-effect gate in `unit.frag.glsl` is now bounded so it does not catch the new column.
- **Files**: `packages/engine-api/src/{game/GameTypes.ts,Schemas.ts}`, `packages/engine-lib/src/{configuration/Config.ts,game/PackedUnitUpdates.ts}`, `packages/engine/src/{configuration/EngineConfig.ts,game/Game.ts,game/PlayerImpl.ts,execution/TroopPlaneExecution.ts,execution/ExecutionManager.ts,execution/SAMLauncherExecution.ts,execution/SAMMissileExecution.ts,execution/NukeExecution.ts,execution/PlayerExecution.ts,snapshot/ExecutionRegistry.ts}`, `src/client/{Transport.ts,InputHandler.ts,UserSettings.ts,UserSettingModal.ts,controllers/BuildPreviewController.ts,hud/layers/UnitDisplay.ts,components/OfIcon.ts}`, `src/client/render/{types/UnitType.ts,types/index.ts,frame/TrailManager.ts,gl/Renderer.ts,gl/passes/UnitPass.ts,gl/passes/CrosshairPass.ts,gl/shaders/unit/*.glsl}`, `resources/images/TroopPlaneIconWhite.svg`, `resources/lang/en.json` (`build_menu.desc.troop_plane`, `events_display.troop_plane_inbound`, `unit_type.troop_plane`, `user_setting.build_troop_plane`). Test: `tests/core/executions/TroopPlaneExecution.test.ts`.
- **AI** (`packages/engine/src/execution/nation/NationTroopPlaneBehavior.ts`, called last on each attack tick of `NationExecution`): Medium, Hard and Impossible nations (10 / 20 / 30 % odds per attack tick; Easy never) send a plane at a player they are at war with (attacking it or attacked by it), when they have twice its price in gold, no plane already in flight, and a fifth or more of the target's troops to spare (15 / 20 / 25 % of their own). The drop tile is sampled in the bounding box of the target's whole land (NationUtils samples the border's box, which is only the front line for a landlocked player), out of every hostile SAM's range, as deep as a 250-tile flight allows. The behaviour is stateless (own seed from tick and nation, made per call), so the nation's shared PseudoRandom and its snapshot are unchanged; only `tests/__snapshots__/NationGoldPerMinute.test.ts.snap` changes, because nations now spend gold on planes. Test: `tests/core/executions/NationTroopPlaneBehavior.test.ts`.
- **Attacks list** (`src/client/hud/layers/AttacksDisplay.ts`): planes in flight, mine and incoming, are listed with the boats, with the plane icon, the troops, the target and the ETA (from the motion plan); a plane row has no cancel button. Incoming planes are announced as `NAVAL_INVASION_INBOUND` units ("Airborne troops incoming from …").
- **Other entry points**: the build table (`BuildMenu.ts`), so the radial menu's attack submenu (`RadialMenuElements.ts`, `RADIAL_ATTACKS`) and the build menu offer the plane too (the bottom bar is hidden on small screens); both send it through `sendTroopPlane()`. The lobby's disabled-units toggles list it (`GameConfigSettings.ts`), and the help modal describes it (`HelpModal.ts`, `help_modal.build_troop_plane_desc`).
- **Not done**: no dedicated sound (an incoming plane plays the naval-invasion one).

#### Known remaining upstream behaviour

- Other API-backed features (store, clans, account pages, ...) still call the API when a player opens them through a `#modal=` deep link; they are not linked from the menu (see 3).
- `npm warn Unknown project config "allow-remote"` (and `allow-file`, `allow-directory`) comes from running npm 11: those `.npmrc` keys exist in npm 12, which the repo requires.
- `tests/DeployIdentity.test.ts > refuses letter "C"` fails on macOS on upstream `HEAD` too (unrelated to the light changes).

## What this project is

OpenFront.io is a real-time multiplayer territorial strategy game played in the browser (a fork and rewrite of WarFront.io). Players expand territory, build structures, form alliances, and fight on maps based on real-world geography.

- Upstream: `https://github.com/openfrontio/OpenFrontIO` (this checkout's `origin`).
- Maintainer with final authority on changes: evan (`@evanpelle`). See `CONTRIBUTING.md` for the approved-issue workflow. PRs without a linked `approved` issue get auto-closed (except small bug fixes).
- License: code is AGPL v3 (with Section 7 attribution terms), assets in `resources/` are CC BY-SA 4.0, and assets in `proprietary/` are All Rights Reserved. See `LICENSING.md`.

## Open source vs proprietary / closed source

Know which parts you can read and change here and which ones only exist elsewhere. **Never invent the behavior of a closed-source component.** If a task depends on one, say so and work only from the contract visible in this repo (Zod schemas, HTTP calls, docs).

### In this repo (open source, editable)

| Area                          | Path                                           |
| ----------------------------- | ---------------------------------------------- |
| Deterministic game simulation | `packages/engine*/` (npm workspaces)           |
| Client/server shared code     | `packages/shared/`                             |
| Browser client (UI + WebGL)   | `src/client/`                                  |
| Game server (lobbies, relay)  | `src/server/`                                  |
| Binary wire format library    | `packages/zbin/`                               |
| Map sources and generator     | `map-generator/`, `scripts/gen-maps/`          |
| Open assets (CC BY-SA 4.0)    | `resources/`                                   |
| Docker image, nginx, deploy   | `Dockerfile`, `nginx.conf`, `*.sh`             |
| CI and repo automation        | `.github/workflows/`, `scripts/`               |
| Tests                         | `tests/`                                       |
| Agent skills for this repo    | `.claude/skills/` (`run-openfront`, `release`) |

### In this repo but proprietary

- `proprietary/`: logos, favicon, the `OpenFront.ttf` font, and sounds/music. They are **All Rights Reserved** (see `proprietary/LICENSE`). The build resolves each asset from `resources/` first, then from `proprietary/` (`src/server/PublicAssetManifest.ts`, `vite.config.ts`). You may reference these files from code, but never copy them into `resources/`, relicense them, or re-export them.

### Not in this repo (closed source or private; you cannot access them)

| Component                     | What it does                                                                                                                                                                                                                                 | How this repo talks to it                                                                                                                                                                                             |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **API** (Cloudflare Worker)   | Auth (JWT issuing, refresh tokens, JWKS), accounts, stats, game archive, leaderboards, clans, friends, cosmetics, store/payments, server registry (instance letters, worker counts), matchmaking and ranked queues, R2 asset upload endpoint | HTTP JSON at `https://api.<DOMAIN>` (`http://localhost:8787` in dev). Schemas: `packages/shared/src/ApiSchemas.ts`, `ClanApiSchemas.ts`, `CosmeticSchemas.ts`, `StatsSchemas.ts`. Docs: `docs/API.md`, `docs/Auth.md` |
| **Lobby coordinator**         | One Durable Object per site that merges every master's public lobbies and schedules them                                                                                                                                                     | WebSocket from `src/server/LobbyCoordinatorClient.ts`, enabled by `LOBBY_COORDINATOR=api`                                                                                                                             |
| **Static site Worker**        | Serves the page shell from the CDN on the page host (`<subdomain>.<DOMAIN>`) under Server list v2                                                                                                                                            | `docs/MultiServer.md` ("Server list v2"), `src/server/RenderHtml.ts`, `packages/shared/src/ServerList.ts`                                                                                                             |
| **Infra repo**                | Infra docs (e.g. `docs/lobby-coordinator.md`) and Cloudflare setup                                                                                                                                                                           | Referenced in comments only                                                                                                                                                                                           |
| **openfront-desktop**         | Steam / desktop shell (Electron-style app, runtime asset updating)                                                                                                                                                                           | `/desktop/version.json` and `/desktop/release.json` (`src/server/DesktopRelease.ts`), `src/client/Desktop*.ts`, `SteamSDK.ts`                                                                                         |
| **CDN / R2 bucket, database** | Hashed static assets, premium cosmetics (skins, patterns, flags, effects)                                                                                                                                                                    | `CDN_BASE`, `update.sh` uploads assets via the API                                                                                                                                                                    |
| **Gatekeeper** (removed)      | Former anti-bot / rate-limit / fingerprinting module                                                                                                                                                                                         | Removed in #2012 because it was not AGPL compatible. `.gitmodules` and `src/server/README.md` are leftovers. The submodule does not exist; CI checks out with `submodules: false`                                     |
| Third parties                 | Cloudflare Turnstile, Stripe, Grafana Faro, OpenTelemetry collector, CrazyGames SDK, Steam, Crowdin                                                                                                                                          | Keys and URLs come from env vars (see below)                                                                                                                                                                          |

Local dev runs **without** the API: the client falls back to `http://localhost:8787` (or `localStorage.apiHost`), and the server accepts a bare `persistentID` as the auth token instead of a JWT (`src/server/jwt.ts`; JWTs are still verified when sent). Use `npm run dev:staging` or `npm run dev:prod` to point a local client at the real staging (`api.openfront.dev`) or production (`api.openfront.io`) API.

## Repository layout

```
.
├── packages/          npm workspaces, imported as @openfront/<pkg>/<path> (paths mirror packages/<pkg>/src/)
│   ├── engine-api/    The contract with the engine: intent/config schemas, game types, GameUpdates, worker protocol
│   ├── engine-lib/    Engine code that also runs outside it: tile grid, rules Config, PRNG, DetMath, snapshots
│   ├── engine/        The deterministic simulation (executions, *Impl, pathfinding, GameRunner, worker entry)
│   ├── shared/        Client/server code that isn't simulation: wire/HTTP schemas, ZbinWire, env, asset URLs
│   └── zbin/          Compact binary codec for zod schemas (self-contained, zod-only). See its README.md
├── src/
│   ├── client/        Browser app: Lit UI, WebGL2 renderer, input, sound, networking
│   └── server/        Node.js game server: master + worker processes (Express + ws)
├── map-generator/     Map sources (assets/maps/<map>/{image.png,info.json}); scripts/gen-maps/ builds them
├── resources/         Open assets: maps, lang/*.json, images, sprites, atlases, flags, sounds, fonts,
│                      public/ (served at site root), news.json, changelog.md, version.txt
├── proprietary/       All-rights-reserved assets (logos, font, sounds)
├── tests/             Vitest suites (+ perf/, replay/, matchmaking/ scripts)
├── docs/              Architecture.md, API.md, Auth.md, Maps.md, MultiServer.md, GameServerRefactor.md
├── scripts/           buildAssetHashes.ts (post-build), gen-maps/, pr-gate/ and issue-lifecycle/ (GitHub bots)
├── .github/workflows/ ci.yml only (openfront-light, see changelog entry 8)
├── .claude/skills/    run-openfront (drive the game in headless Chromium), release (cut a patch release)
├── index.html         App shell template (EJS placeholders filled by src/server/RenderHtml.ts)
├── vite.config.ts     Build + dev server (port 9000) + dev proxies + Vitest config
├── Dockerfile         Upstream multi-stage image: nginx + supervisord + node server
├── Dockerfile.light   openfront-light single-port image (changelog entry 7)
├── nginx.conf         In-container routing: master :3000, workers :3001+N via /wN/
└── build.sh / deploy.sh / build-deploy.sh / update.sh / setup.sh   Build, ship and host provisioning
```

There is a nested `src/client/render/CLAUDE.md` with detailed renderer guidance. Read it before touching `src/client/render/`.

## Where each kind of feature lives

| If you are working on...                                          | Look in                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new player action (intent)                                      | Schema in `packages/engine-api/src/Schemas.ts` → execution in `packages/engine/src/execution/` → wiring in `packages/engine/src/execution/ExecutionManager.ts` → client sender (`src/client/Transport.ts`) → server authorization (`src/server/IntentAuthorization.ts`) |
| Game rules, balance numbers, costs, timings                       | `packages/engine-lib/src/configuration/Config.ts`                                                                                                                                                                                                                       |
| Simulation orchestrator (turn in, tick, updates out)              | `packages/engine/src/GameRunner.ts`                                                                                                                                                                                                                                     |
| Game state model (players, units, tiles, alliances)               | `packages/engine/src/game/` (`Game.ts` interfaces, `GameImpl.ts`, `PlayerImpl.ts`, `UnitImpl.ts`, `AllianceImpl.ts`, `RailNetwork*.ts`)                                                                                                                                 |
| Attacks, boats, nukes, SAMs, warships, trade, trains              | `packages/engine/src/execution/*Execution.ts`                                                                                                                                                                                                                           |
| Alliances                                                         | `packages/engine/src/execution/alliance/`, `packages/engine/src/game/Alliance*Impl.ts`                                                                                                                                                                                  |
| AI nations and tribes (bots)                                      | `packages/engine/src/execution/NationExecution.ts`, `execution/nation/`, `TribeExecution.ts`, `TribeSpawner.ts`, `game/NationCreation.ts`                                                                                                                               |
| Pathfinding (land, water, rail, air)                              | `packages/engine/src/pathfinding/`                                                                                                                                                                                                                                      |
| Game updates sent from core to client                             | `packages/engine-api/src/game/GameUpdates.ts`                                                                                                                                                                                                                           |
| Save / snapshot / rejoin state                                    | `packages/engine/src/snapshot/`, `packages/engine-lib/src/snapshot/`                                                                                                                                                                                                    |
| Worker thread plumbing                                            | `packages/engine/src/worker/`, `packages/engine-api/src/worker/`, `src/client/WorkerClient.ts`                                                                                                                                                                          |
| Deterministic math and RNG                                        | `packages/engine-lib/src/DetMath.ts`, `PseudoRandom.ts`                                                                                                                                                                                                                 |
| Wire messages (WebSocket)                                         | `packages/shared/src/WireSchemas.ts` + `ZbinWire.ts` (built on `packages/zbin/`)                                                                                                                                                                                        |
| Maps (add or edit)                                                | `map-generator/assets/maps/<map>/{image.png,info.json}`, then `npm run gen-maps`. Never hand-edit `packages/engine-api/src/game/Maps.gen.ts` or `resources/maps/`                                                                                                       |
| Client entry point, boot, routing between pages                   | `src/client/Main.ts`, `ModalRouter.ts`, `Navigation.ts`, `Layout.ts`, `BootInterrupts.ts`                                                                                                                                                                               |
| Running a game on the client                                      | `src/client/ClientGameRunner.ts`, `src/client/view/` (client-side mirror of game state: `GameView`, `PlayerView`, `UnitView`)                                                                                                                                           |
| Map rendering (WebGL2 passes, shaders, themes)                    | `src/client/render/` (`gl/passes/`, `gl/shaders/*.glsl`, `gl/render-settings.json`, `gl/*-theme.json`)                                                                                                                                                                  |
| In-game HUD (sidebars, radial menu, build menu, chat, win modal)  | `src/client/hud/layers/`                                                                                                                                                                                                                                                |
| Input, camera, hover and selection logic                          | `src/client/InputHandler.ts`, `TransformHandler.ts`, `src/client/controllers/`                                                                                                                                                                                          |
| Menu pages and modals (lobby, account, store, clans, leaderboard) | `src/client/*Modal.ts`, `src/client/components/` (Lit components; `baseComponents/`, `clan/`, `leaderboard/`, `map/`, `ui/`)                                                                                                                                            |
| Styling                                                           | Tailwind CSS 4 in Lit components, `src/client/styles/`, `src/client/styles.css`, `src/client/theme/`                                                                                                                                                                    |
| Sound and music                                                   | `src/client/sound/`                                                                                                                                                                                                                                                     |
| Auth, API calls from the client                                   | `src/client/Auth.ts`, `Api.ts`, `ApiBase.ts`, `ClanApi.ts`, `FriendsApi.ts`                                                                                                                                                                                             |
| Cosmetics, store, payments, subscriptions                         | `src/client/Cosmetics.ts`, `Store.ts`, `Payments.ts`, `StripeInline.ts`, `SubscriptionModal.ts`, `packages/shared/src/CosmeticSchemas.ts`                                                                                                                               |
| Matchmaking and ranked                                            | `src/client/Matchmaking.ts`, `components/RankedModal.ts`, `src/server/RankedCheckin.ts`, `PoolRouting.ts`                                                                                                                                                               |
| Desktop / Steam / CrazyGames platform integrations                | `src/client/Desktop*.ts`, `Steam*.ts`, `CrazyGames*.ts`, `ClientPlatform.ts`, `src/server/DesktopRelease.ts`                                                                                                                                                            |
| Ads                                                               | Removed in openfront-light (changelog entries 2 and 12)                                                                                                                                                                                                                 |
| Server process model and HTTP routes                              | `src/server/Server.ts` (entry), `Master.ts` (port 3000, lobbies, app shell), `Worker.ts` (ports 3001+N, games)                                                                                                                                                          |
| Per-game server logic (turns, clients, desync, rejoin)            | `src/server/GameServer.ts`, `GameManager.ts`, `Client.ts`, `Roster.ts`, `Rejoin.ts`, `DesyncDetector.ts`, `Consensus.ts`                                                                                                                                                |
| Public lobbies and map rotation                                   | `src/server/MasterLobbyService.ts`, `WorkerLobbyService.ts`, `MapPlaylist.ts`, `LobbyCoordinatorClient.ts`                                                                                                                                                              |
| Admin bot HTTP API                                                | `src/server/AdminBotRoutes.ts`                                                                                                                                                                                                                                          |
| Multi-server identity and routing                                 | `src/server/ServerEnv.ts`, `ClusterCheckin.ts`, `packages/shared/src/ClusterConfig.ts`, `packages/shared/src/ServerList.ts`, `src/client/ServerList.ts`, `docs/MultiServer.md`                                                                                          |
| Server-side HTML and asset manifest                               | `src/server/RenderHtml.ts`, `PublicAssetManifest.ts`, `RuntimeAssetManifest.ts`, `packages/shared/src/AssetUrls.ts`                                                                                                                                                     |
| Name / chat moderation                                            | `src/server/Censor.ts`, `NameVisibility.ts`                                                                                                                                                                                                                             |
| Server logging, metrics, match telemetry                          | `src/server/Logger.ts`, `OtelResource.ts`, `WorkerMetrics.ts`, `src/server/telemetry/`                                                                                                                                                                                  |
| Client telemetry                                                  | `src/client/Telemetry.ts`, `GameMetrics.ts` (Grafana Faro)                                                                                                                                                                                                              |
| UI text                                                           | `resources/lang/en.json` + `translateText()`                                                                                                                                                                                                                            |

## Architecture

### Components

1. **The engine** (`packages/engine-api`, `engine-lib`, `engine`): the deterministic simulation. Pure TypeScript with **no external dependencies** beyond zod (and `zbin`). It must stay bit-identical on every client: seeded PRNG, `packages/engine-lib/src/DetMath.ts` instead of `Math.exp` / `log` / `pow` / `sin` / ... or `**` with an exponent other than 2 (Oxlint enforces this), no `Math.random()`, no `Date.now()`, no host APIs beyond `console`, `performance` and `TextEncoder` / `TextDecoder`, and no fetching: the engine's host passes it the map files in `init`. It runs in a Web Worker on each client. **Every change to the engine packages must include tests.**
   - Import graph (enforced by `tests/LayerBoundaries.test.ts`): `engine-api` imports only zod, `zbin` and `resources/*.json`; `engine-lib` adds `engine-api`; `engine` adds `engine-lib`. None of them may import `shared`, `src/client` or `src/server`. `shared` may import `engine-api` and `engine-lib`, never `engine`. `src/client` and `src/server` import `engine-api`, `engine-lib` and `shared`; the client loads `engine` only through `packages/engine/src/worker/Worker.worker.ts`, the server only through `packages/engine/src/WinnerReplay.ts`.
   - The homepage (`src/client/Main.ts` and its static imports) never statically imports the game client (`ClientGameRunner`, `Transport`, `hud/`, `render/`, `view/`, ...): it is a separate chunk loaded through `GameClientLoader`. Modals listed in `LazyModals.ts` are loaded on demand: open one with `whenModalLoaded(tag, open)` and import its class with `import type` only.
2. **`src/client/`**: Lit web components + Tailwind CSS 4 for the UI, a custom **WebGL2 renderer** for the map (`src/client/render/`, no Pixi.js), Howler.js for audio, and WebSocket communication.
3. **`src/server/`**: Node.js, Express 5 and `ws`. It coordinates lobbies and relays intents. It never runs the simulation for gameplay.
4. **API**: the closed-source Cloudflare Worker described above.

### Simulation flow (Intent → Execution)

The simulation runs **on every client**. The server only relays intents.

1. A player action makes the client create an **Intent**, which goes to the server.
2. The server bundles every intent of a tick into a **Turn** (every 100 ms, `ServerEnv.turnIntervalMs`) and relays it to all clients.
3. The client forwards the Turn to the core worker.
4. Core creates an **Execution** for each intent. Executions are the only thing allowed to mutate game state.
5. Core calls `executeNextTick()` and every execution runs.
6. Core sends **GameUpdates** back to the client, which renders them (the renderer runs at 60 fps and the simulation at about 10 Hz).

Clients send state hashes. The server detects desyncs (`DesyncDetector.ts`), so any non-determinism in core is a real bug.

### Wire format

Intents are Zod schemas in `packages/engine-api/src/Schemas.ts`; client/server messages and game records are in `packages/shared/src/WireSchemas.ts`. Every WebSocket frame uses the compact binary encoding in `packages/shared/src/ZbinWire.ts` (library: `packages/zbin/`, docs: `packages/zbin/README.md`). HTTP stays JSON. Changing a schema changes the wire format, so keep client and server in lockstep and check replay compatibility (`src/client/VersionedReplay.ts`).

### Server process model

`src/server/Server.ts` uses Node `cluster`:

- **Master** (port `3000`): serves the rendered `index.html` app shell and static files, the public lobby list, desktop release descriptors, cluster check-in with the API registry, and the lobby coordinator connection.
- **Workers** (ports `3001 + index`, count = `NUM_WORKERS`): host the games (WebSocket + game APIs). A game ID routes to worker `simpleHash(gameID) % NUM_WORKERS`, reached under the path prefix `/wN/`.
- The first character of every game ID is the deployment's **instance letter** (`INSTANCE_LETTER`), which is how a game ID names its server (see `docs/MultiServer.md`).

In production, nginx inside the container routes `/wN/...` to the right worker port and `/api/create_game` to a random worker (`generate-nginx-upstream.sh` writes the upstream from `NUM_WORKERS` at container start). In dev, `vite.config.ts` reproduces this with proxies (`/w0` and `/w1` are hard-coded, matching the dev default of 2 workers; a random-worker middleware handles `/api/create_game`).

### CDN / static assets

The game server only renders `index.html` and serves the WebSocket and game APIs. Every other asset (JS bundle, images, maps, worker) comes from a CDN bucket. `CDN_BASE` is empty in dev (same origin) and a full origin such as `https://cdn.example.com` in production (no path, no trailing slash). It is a Vite build-time variable and a server runtime env var. Asset hashes are produced by `scripts/buildAssetHashes.ts` after `vite build`.

## Running locally

### Prerequisites

- Node.js `>=24.15.0 <25` and npm `>=12.1.0 <13` (enforced by `engine-strict`). If Node ships an older npm: `npm install --global --ignore-scripts npm@12.1.0`.

### Install

```bash
npm run inst # = npm ci --ignore-scripts. NEVER use `npm install` / `npm i`.
```

`.npmrc` enforces `ignore-scripts`, `min-release-age=7` (no dependency release younger than 7 days) and bans git, remote, file and directory dependencies. Do not work around these rules. Adding or upgrading a dependency needs an explicit maintainer decision.

### Commands

```bash
npm run dev              # Client (Vite, http://localhost:9000) + server (master :3000, workers :3001-3002) with hot reload
npm run dev:host         # Same, exposed on the LAN (VITE_HOST=lan)
npm run dev:staging      # Local client/server against the staging API (api.openfront.dev)
npm run dev:prod         # Local client/server against the production API (api.openfront.io)
npm run start:client     # Vite only
npm run start:server-dev # Server only, with dev-safe env (GAME_ENV=dev, dummy keys, DOMAIN=localhost)
npm run start:server     # Server with the real env (used in the container)
npm run build-dev        # tsc --noEmit + vite build --mode development
npm run typecheck        # tsc for the root project and each package (what CI runs)
npm run build-prod       # tsc --noEmit + vite build + scripts/buildAssetHashes.ts (output in static/)
npm run tunnel           # build-prod then start:server

npm test              # Every Vitest project (client, client-forks, node)
npm run test:changed  # Only tests affected by changes since origin/main
npm run test:coverage # Tests with coverage (what CI runs)
npm run lint          # Oxlint
npm run lint:fix      # Oxlint with auto-fix
npm run format        # Oxfmt (CI runs `npm run format:check`)
npm run gen-maps      # Regenerate maps (scripts/gen-maps), then format (CI fails if the output is stale)

npm run perf             # Perf suites (tests/perf/); also perf:game, perf:client, perf:client-mem, perf:client-tick
npm run replay:game      # Replay a recorded game (tests/replay/)
npm run test:matchmaking # Matchmaking harness; also test:matchmaking:e2e, test:matchmaking:cancel
```

Run a single test:

```bash
npx vitest tests/YourTest.test.ts --run
npx vitest NationAllianceBehavior --run # match by name pattern
```

To launch and drive the real game (screenshots, clicking through lobbies, spawning, reading live sim state), use the `run-openfront` skill in `.claude/skills/run-openfront/`.

To replay a production game locally, check out the game's `gitCommit` (from `https://api.openfront.io/game/<gameId>`) and use `npm run dev:prod`.

## Environment variables

Local dev needs **no `.env` file**: `npm run dev` / `start:server-dev` inject safe defaults. `dotenv` loads `.env` if one exists (`.env*` is gitignored). `example.env` shows the deploy-side shape.

### Server runtime (read in `src/server/ServerEnv.ts` unless noted)

| Variable                                             | Required                | Purpose                                                                                              |
| ---------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `GAME_ENV`                                           | yes                     | `dev`, `staging` (preprod) or `prod` (`packages/shared/src/configuration/Env.ts`)                    |
| `DOMAIN`                                             | yes                     | JWT audience and page domain. The API is `api.<DOMAIN>`, or `localhost:8787` when `DOMAIN=localhost` |
| `GIT_COMMIT`                                         | yes                     | Build version (baked into the Docker image, `DEV` locally)                                           |
| `TURNSTILE_SITE_KEY`                                 | yes                     | Cloudflare Turnstile site key (dev uses the test key `1x00000000000000000000AA`)                     |
| `API_KEY`                                            | yes (deployed)          | Server-to-API secret (check-in, archive, asset upload)                                               |
| `ADMIN_BOT_API_KEY`                                  | yes (deployed)          | Auth for `src/server/AdminBotRoutes.ts`                                                              |
| `NUM_WORKERS`                                        | yes (deployed; dev = 2) | Worker process count. Must match nginx; only change it after the letter has drained                  |
| `INSTANCE_LETTER`                                    | yes (deployed; dev = a) | One lowercase letter that prefixes every game ID minted here                                         |
| `SUBDOMAIN`, `GAME_DOMAIN`, `GAME_HOST`, `SITE_HOST` | deployed                | Public game host and page host derivation (`docs/MultiServer.md`, "Two hostnames per deployment")    |
| `HOST`, `MACHINE`                                    | deployed                | Machine name reported at check-in                                                                    |
| `CDN_BASE`                                           | prod                    | CDN origin for hashed assets (empty = same origin)                                                   |
| `LOBBY_COORDINATOR`                                  | optional                | `api` joins the site's shared lobby roster; anything else keeps single-server scheduling             |
| `STRIPE_PUBLISHABLE_KEY`                             | optional                | Enables inline Stripe checkout                                                                       |
| `FARO_COLLECTOR_URL`                                 | optional                | Grafana Faro URL for browser telemetry (off when empty)                                              |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_AUTH_HEADER`    | optional                | Server OpenTelemetry export (never enabled in dev)                                                   |
| `ALLOWED_FLARES`                                     | optional                | Comma-separated list; when set, workers refuse anonymous (no-JWT) players (`src/server/Worker.ts`)   |
| `TELEMETRY_*`                                        | optional                | Private match telemetry (`src/server/telemetry/MatchTelemetryConfig.ts`, see `example.env`)          |
| `INSTANCE_ID`, `WORKER_ID`                           | internal                | Set by the master for its workers; do not set by hand                                                |

### Build time / dev server (`vite.config.ts`)

| Variable                                                                                                                      | Purpose                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `GAME_ENV`, `DOMAIN`, `TURNSTILE_SITE_KEY`, `CDN_BASE`, `FARO_COLLECTOR_URL`, `INSTANCE_ID`, `INSTANCE_LETTER`, `NUM_WORKERS` | Baked into the dev bootstrap config and proxies                   |
| `API_DOMAIN`                                                                                                                  | Points the local client at a real API (`dev:staging`, `dev:prod`) |
| `VITE_HOST=lan`                                                                                                               | Expose the Vite dev server on the LAN                             |
| `SKIP_BROWSER_OPEN=true`                                                                                                      | Do not open a browser on `npm run dev`                            |

In the browser, config comes from `window.BOOTSTRAP_CONFIG`, injected into `index.html` by `src/server/RenderHtml.ts` and read through `src/client/ClientEnv.ts`. Browser code never reads `process.env` directly, apart from the few keys `vite.config.ts` `define`s. Server code never reads `ClientEnv`.

### Deploy only (`build.sh`, `deploy.sh`, GitHub secrets and vars)

`GHCR_USERNAME`, `GHCR_REPO`, `GHCR_TOKEN`, `SSH_KEY` (or `SSH_PRIVATE_KEY` in CI), `SERVER_HOSTS_JSON` (`{"machine":"ip"}`) or legacy `SERVER_HOST_<NAME>`, `VERSION_TAG`, `DEPLOY_TARGETS_*` (CI vars). Provisioning a new host with `setup.sh` reads `.env.setup` (`OTEL_*`, etc.).

## Build and deployment

### Docker image (`Dockerfile`)

Upstream's image, kept unchanged. Multi-stage on `node:24-slim`: `npm ci` (with the `packages/*` workspace manifests), then `npm run build-prod` (outputs `static/`), then prod-only `node_modules`. The final image runs **supervisord** with **nginx** (port 80, routes to the master and workers) and **node** (`npm run start:server`). `resources/maps` is stripped from the image because the server never reads maps. `GIT_COMMIT` is a build arg.

### Scripts

- `build.sh <prod|staging> <version_tag>`: `docker buildx` for `linux/amd64` with registry cache, pushed to GHCR.
- `deploy.sh <prod|staging> <machine> <version_tag> <subdomain>`: resolves the machine through `SERVER_HOSTS_JSON`, computes the game and site hosts, copies `update.sh` over SSH (user `openfront`) and runs it with a generated env file under a host lock.
- `update.sh` (runs on the host): pulls the image, **uploads hashed assets to R2 through the API** before swapping, registers with the API registry (which assigns `INSTANCE_LETTER` / `NUM_WORKERS`), then starts the container behind **Traefik** with a `Host()` rule.
- `build-deploy.sh`: runs build and deploy in sequence.
- `setup.sh`: one-time Hetzner host provisioning (Docker, user, node exporter, OpenTelemetry).

Some shell blocks are delimited with `BEGIN ... (tested)` / `END` markers and extracted by tests (`tests/DeployIdentity.test.ts`, `UpdateTraefikHostRule.test.ts`, `UpdateRegister.test.ts`, `GenerateNginxUpstream.test.ts`). Keep the markers and update the tests when changing that logic.

### GitHub Actions (`.github/workflows/`)

openfront-light keeps a single workflow (see changelog entry 8):

- `ci.yml`: lint (`lint:github`), format check (Oxfmt), tests (`test:coverage`), typecheck + server bundle (`build-server-light`) and the "generated maps up to date" check, then the `image` job builds `Dockerfile.light`. The image is pushed to `ghcr.io/<owner>/openfront-light` only when a `v*` tag is pushed: it gets that tag, plus `latest` unless the tag is a pre-release (contains `-`). The same tag creates a GitHub release with the prebuilt tarball (`openfront-light-<tag>.tar.gz` + `.sha256`, changelog entry 9). On PRs and `main` it is only built. The embedded maps come from the repository variable `OPENFRONT_MAPS` (default: `world,world4000,world10000,europe,northamerica,southamerica,asia,africa`).

Upstream's `deploy.yml`, `release.yml` and PR / issue bot workflows target openfront.io infrastructure and are not used here.

Deploying, pushing images and running `deploy.sh` touch real infrastructure. Never run them unless the user explicitly asks.

## Conventions and rules

- **English only** in the repo (see top).
- **UI text**: all user-visible text goes through `translateText()` with a key added to `resources/lang/en.json` (kept sorted, enforced by `tests/EnJsonSorted.test.ts`). Do not edit other language files.
- **Engine determinism**: see Architecture. The package import graph is enforced by `tests/LayerBoundaries.test.ts`.
- **Tests**: Vitest. Only `tests/client/**` runs under jsdom; anything else that needs `document` / `window` starts with `// @vitest-environment jsdom`. Engine tests use `setup()` from `tests/util/Setup.ts`, which builds a real game from the maps in `tests/testdata/maps/`. Exercise the real simulation, not mocks. Server tests live in `tests/server/`, client tests in `tests/client/`.
- **Lint and format**: Oxlint + Oxfmt. The Husky pre-commit hook runs `lint-staged`. Run `npm run lint` and `npm run format` before finishing.
- **Generated files**: `packages/engine-api/src/game/Maps.gen.ts` and `resources/maps/*` come from `npm run gen-maps`. `static/`, `out/` and `src/assets/` are build outputs.
- **TypeScript**: `strictNullChecks` (not full `strict`), ESM (`"type": "module"`), path aliases `src/*` and `resources/*` plus the `@openfront/*` workspace packages, run with `tsx` on the server. Validate external data with Zod schemas.
- **Comments**: the codebase explains _why_ in detailed comments, especially in server and deploy code. Match that style and keep the comments accurate when you change behavior.
- **Contributions**: PRs need an `approved` issue, and AI-assisted PRs must be fully understood by the author (`CONTRIBUTING.md`). New contributors are limited to UI and small fixes.
- **Legal**: keep the "© OpenFront and Contributors" notices (footer and loading screen) required by the AGPL Section 7 terms. Never move `proprietary/` assets into open folders.

## Tech stack

- **Language**: TypeScript 7 (ESM), npm workspaces under `packages/`
- **Bundler / dev server**: Vite 8 (+ `@tailwindcss/vite`, `vite-plugin-html`)
- **Rendering**: custom WebGL2 renderer with GLSL shaders (`src/client/render/`)
- **UI**: Lit 3 (LitElement) + Tailwind CSS 4
- **Audio**: Howler.js
- **Schemas / validation**: Zod 4 + `zbin` binary codec
- **Server**: Node.js 24, Express 5, `ws`, `jose` (JWT), Winston + OpenTelemetry
- **Testing**: Vitest 4 (jsdom, `vitest-canvas-mock`)
- **Lint / format**: Oxlint, Oxfmt, Husky + lint-staged
- **Infra**: Docker (GHCR), nginx, supervisord, Traefik, Hetzner hosts, Cloudflare (API Worker, R2, CDN, Turnstile)

## Further reading

| File                          | Purpose                                                 |
| ----------------------------- | ------------------------------------------------------- |
| `docs/Architecture.md`        | Architecture overview                                   |
| `docs/MultiServer.md`         | Multi-server identity, routing, server list v2, rollout |
| `docs/Auth.md`                | JWT and refresh-token flow                              |
| `docs/API.md`                 | Public API endpoints (served by the closed-source API)  |
| `docs/Maps.md`                | Maps                                                    |
| `docs/GameServerRefactor.md`  | GameServer testing and refactor plan                    |
| `packages/zbin/README.md`     | Binary wire format                                      |
| `map-generator/README.md`     | Creating and generating maps                            |
| `src/client/render/CLAUDE.md` | Renderer pipeline and pass conventions                  |
| `CONTRIBUTING.md`             | Contribution workflow and governance                    |
| `LICENSING.md`                | License history, open vs proprietary assets             |
