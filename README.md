# YouTube Enhance for Quantumult X

Ad removal, background playback and Premium logo for YouTube and YouTube
Music, written in TypeScript and bundled to three QuanX scripts.

## Install (QuanX)

Add the rewrite resource to `[rewrite_remote]`:

```
https://raw.githubusercontent.com/phd051199/sgmodule/master/YouTube.txt
```

The resource carries its own `hostname` line, so no extra MITM entry is
needed. It wires three bundles from `dist/` (committed, loaded by QuanX):

| Bundle             | Hook                                                                         | Does                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `youtube.response` | `http-response` on youtubei.googleapis.com and youtubei-att.googleapis.com   | decode protobuf or JSON, strip ads, patch player/settings, encode only on change                                                      |
| `youtube.request`  | `http-request` on `ad_break`, `initplayback`, `log_event`, `browse`, `guide` | answer `ad_break` with an empty protobuf response, validate the onesie handshake, drop stale request headers, bust conditional caches |
| `youtube.ump`      | `http-response` on `initplayback`                                            | decrypt the UMP stream, clean the embedded watch responses                                                                            |

`ad_break` is answered locally with an empty protobuf response. `browse` and
`guide` requests lose `If-None-Match` / `If-Modified-Since` (and gain
`Cache-Control: no-cache`) so responses always arrive fresh enough to clean.
`log_event` is hooked on both sides: the request side drops
`x-youtube-hot-hash-data` while no onesie key is cached (and
`content-encoding` when the hook exposes a request body), the response side
only reads the onesie keys out of it. The `&oad` `reject-dict` line turns off
YouTube's own download-over-ads path; the `pagead`, `pcs` and `stats/ads`
`reject` lines block web ad endpoints before any script runs.

## Develop

```
npm install          # also regenerates src/protobuf from protobuf/ (postinstall)
npm run build        # → dist/*.js
npm run verify       # typecheck + lint + format + proto drift + dist drift + tests
```

`npm run build:analyze` prints what each bundle is made of. `npm test` runs
`node --test` against the built bundles in `dist/` with mocked QuanX globals.

## Layout

One module per concern; a directory only for a data pack or three or more
cohesive units. Dependencies point one way: the entries at the top of `src/`
→ `routes` → `features` → `common`, with `constants` a leaf every layer may
import, and `platform/` (the QuanX adapter and the persisted documents) at the
bottom.

```
src/
  request.ts    bundle entry: http-request on ad_break / initplayback / log_event / browse / guide
  response.ts   bundle entry: http-response on youtubei API routes
  ump.ts        bundle entry: http-response on initplayback
  constants.ts  the YouTube identifiers and tunables, by section: header
                names, settings and icon ids, UMP part types, ad cache
                version, $prefs keys
  routes/       request.ts (ad_break / log_event / initplayback / cache-bust),
                transforms.ts (the treatments a message type gets, kept apart
                from the route table so the ump bundle can reuse them),
                response.ts (ROUTES: URL segment → protobuf type + treatment)
  features/
    ads/        markers.ts (byte markers and shared template/renderer names),
                verdicts.ts (field-number and eml verdicts, cached),
                envelope.ts (feed ad envelope cleaner), json.ts (JSON player
                ad strip + background grant), strip.ts (feed, Shorts and
                player rewrites)
    background.ts  player background ability + the Settings toggle
    guide.ts       Premium logo in the guide drawer
    onesie.ts      capture the onesie keys from the config response
    ump.ts         UMP framing, the onesie cipher, bounded gzip and the
                   stream rewriter
  platform/     runtime.ts (globals, $done, runEntry), store.ts (the only code
                that touches $prefs: keys, ad verdicts, per-run Ctx),
                globals.d.ts
  common/       bytes.ts (varints, UTF-8, base64, protobuf wire format),
                object.ts (walks over decoded objects), crypto.ts (AES-128-CTR,
                HMAC-SHA256), url.ts (route path / segment), headers.ts
                (case-insensitive header lookup), limits.ts (body, field, depth
                and UMP caps), protobuf-ts/runtime.ts (slim stand-in for
                @protobuf-ts/runtime)
  protobuf/     generated from protobuf/*.proto (tracked; `npm run verify` fails
                on drift)
protobuf/       .proto sources (only the fields the treatments touch)
test/           node:test suites running the built bundles against QuanX mocks
dist/           build output, committed
```

## Rules of the road

- A treatment is `(msg, ctx) => boolean`; the dispatcher re-encodes only when
  one returned true, so a response nothing matched goes out byte for byte.
- Compositions (`routes/transforms.ts`) run every treatment and OR the results;
  a feature that can throw contains its own failure.
- `platform/store.ts` owns the persisted documents — their shapes and keys are
  shared with earlier releases, and renaming one loses every user's data.
  Reads validate the stored JSON and fall back to empty state instead of
  throwing. Features mutate the objects it hands out; onesie keys are written
  through where they change, the ad cache once at the end of a run.
- Bump `ADS_VERSION` in `constants.ts` whenever the marker or verdict logic
  changes so older cached verdicts are discarded once.
- In the UMP path, limit errors and unsupported compression keep the cached
  key and pass the response through unchanged; decrypt or parse failures drop
  the key so the next config response refills it.
- `features/onesie.ts` is never imported by the request hook (it would pull
  the `Config` message type into the request bundle), and the ump entry
  imports its treatment from `transforms.ts`, never the route table.
- `constants.ts` holds protocol identifiers and tunables only. Data a single
  feature is built from stays with it: the ad marker list, the AES and SHA
  tables.
- Everything is synchronous; `runEntry` is the only error boundary.
- Never trust an offset `scanVarint` / `skipField` hands back: a length varint
  can decode to a huge or negative span, so a loop that follows it can spin
  forever without ever throwing. Bound every scan against the buffer and stop
  when it does not advance.

## How it works

- **Response path**: `routePath` → last URL segment → `ROUTES` → decode with
  the matching `MessageType` (or `JSON.parse` when the body starts with `{`) →
  treatment → re-encode only if it changed.
- **Ads**: unknown protobuf fields are classified by raw byte markers, eml
  layout names, or payload inspection; feed payloads also clean the embedded
  ad envelope and drop emptied sections. Verdicts are cached in prefs under
  `YouTubeAdvertiseInfo`, so later responses skip the scan. Shorts ads are
  dropped by flag or marker; player ads by field/JSON key.
- **UMP**: `initplayback` responses carry an AES-CTR + HMAC-SHA256 onesie
  stream. The keys come from the `config` response (`YouTubeConfig`); the
  request hook makes sure a stale key never reaches playback, and a key that
  no longer decrypts is dropped so the next config response refills it.
  Gzip payloads are decompressed with a hard output cap to reject bombs.
