# YouTube Enhance for Quantumult X

Ad removal, background playback, Premium logo and on-the-go controls for
YouTube and YouTube Music, written in TypeScript and bundled to three QuanX
scripts.

## Install (QuanX)

Add the rewrite resource to `[rewrite_remote]`:

```
https://raw.githubusercontent.com/phd051199/sgmodule/master/YouTube.txt
```

The resource carries its own `hostname` line, so no extra MITM entry is
needed. It wires three bundles from `dist/` (committed, loaded by QuanX):

| Bundle             | Hook                                           | Does                                                       |
| ------------------ | ---------------------------------------------- | ---------------------------------------------------------- |
| `youtube.response` | `http-response` on `youtubei.googleapis.com`   | decode protobuf, strip ads, patch player/settings, encode  |
| `youtube.request`  | `http-request` on `initplayback` / `log_event` | validate onesie key, drop headers that break the handshake |
| `youtube.ump`      | `http-response` on `initplayback`              | decrypt the UMP stream, clean the embedded watch responses |

`log_event` is hooked twice on purpose: the request side drops headers that
break the handshake, the response side only reads the onesie keys out of it.
The `&oad` `reject-dict` line turns off YouTube's own download-over-ads
path; nothing in `src/` handles it.

## Develop

```
npm install          # also regenerates src/protobuf from protobuf/ (postinstall)
npm run build        # → dist/*.js
npm run verify       # typecheck + lint + format + proto drift
```

`npm run build:analyze` prints what each bundle is made of.

## Layout

One module per concern; a directory only for a data pack or three or more
cohesive units. Dependencies point one way: the entries at the top of `src/`
→ `routes` → `features` → `common`, with `constants` a leaf every layer may
import, and `platform/` (the QuanX adapter and the persisted documents) at the
bottom.

```
src/
  request.ts    bundle entry: http-request on initplayback / log_event
  response.ts   bundle entry: http-response on youtubei.googleapis.com
  ump.ts        bundle entry: http-response on initplayback
  constants.ts  the YouTube identifiers and tunables, by section: header
                names, settings and icon ids, UMP part types, on-the-go field
                numbers and paths, $prefs keys
  routes/       request.ts (log_event / initplayback), transforms.ts (the
                treatments a message type gets, kept apart from the route
                table so the ump bundle can reuse them), response.ts (ROUTES:
                URL segment → protobuf type + treatment)
  features/
    ads/        markers.ts (byte markers), verdicts.ts (field-number and eml
                verdicts, cached), strip.ts (feed, Shorts and player rewrites)
    background.ts  player background ability + the Settings toggle
    guide.ts       Premium logo in the guide drawer
    onesie.ts      capture the onesie keys from the config response
    ump.ts         UMP framing, the onesie cipher, the stream rewriter
    onthego/    index.ts (orchestration), menu.ts, panel.ts, resources.ts,
                bundle.ts (the EKO layout pack), bundle.empty.ts (the pack's
                stand-in in the ump build)
  platform/     runtime.ts (globals, $done, runEntry), store.ts (the only code
                that touches $prefs: keys, ad verdicts, per-run Ctx),
                globals.d.ts
  common/       bytes.ts (varints, UTF-8, base64, protobuf wire format),
                object.ts (walks over decoded objects), crypto.ts (AES-128-CTR,
                HMAC-SHA256), url.ts (route path / segment), headers.ts
                (case-insensitive header lookup), protobuf-ts/runtime.ts (slim
                stand-in for @protobuf-ts/runtime)
  protobuf/     generated from protobuf/*.proto (tracked; `npm run verify` fails
                on drift)
protobuf/       .proto sources (only the fields the treatments touch)
dist/           build output, committed
```

## Rules of the road

- A treatment is `(msg, ctx) => boolean`; the dispatcher re-encodes only when
  one returned true, so a response nothing matched goes out byte for byte.
- Compositions (`routes/transforms.ts`) run every treatment and OR the results;
  a feature that can throw contains its own failure.
- `platform/store.ts` owns the persisted documents — their shapes and keys are
  shared with earlier releases, and renaming one loses every user's data.
  Features mutate the objects it hands out; onesie keys are written through
  where they change, the ad cache once at the end of a run.
- `features/onesie.ts` is never imported by the request hook (it would pull
  the `Config` message type into the 3 KB request bundle), and the ump entry
  imports its treatment from `transforms.ts`, never the route table.
- `constants.ts` holds protocol identifiers and tunables only. Data a single
  feature is built from stays with it: the ad marker list, the on-the-go
  transport buttons, the AES and SHA tables.
- Everything is synchronous; `runEntry` is the only error boundary.

## How it works

- **Response path**: `routePath` → last URL segment → `ROUTES` → decode with
  the matching `MessageType` → treatment → re-encode only if it changed.
- **Ads**: unknown protobuf fields are classified by raw byte markers, eml
  layout names, or payload inspection. Verdicts are cached in prefs under
  `YouTubeAdvertiseInfo`, so later responses skip the scan.
- **UMP**: `initplayback` responses carry an AES-CTR + HMAC-SHA256 onesie
  stream. The keys come from the `config` response (`YouTubeConfig`); the
  request hook makes sure a stale key never reaches playback, and a key that
  no longer decrypts is dropped so the next config response refills it.
- **On-the-go** (ported from gholts/surge, Apache-2.0): when the account is
  not offered the feature, the `next` response carries neither the overflow
  menu entry nor the engagement panel. Both are rebuilt from a bundled EKO
  layout (~20 KB, the bulk of the response bundle) plus the response's own
  framework updates. The ump build swaps the pack for an empty module: on
  initplayback the client already carries the layout.
