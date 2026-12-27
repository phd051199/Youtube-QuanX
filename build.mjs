import * as esbuild from 'esbuild'
import { existsSync, readFileSync, statSync } from 'node:fs'

const analyze = process.argv.includes('--analyze')
const check = process.argv.includes('--check')

const protobufSlim = {
  name: 'protobuf-slim',
  setup(build) {
    build.onLoad({ filter: /src[\\/]protobuf[\\/].*\.ts$/ }, args => {
      let source = readFileSync(args.path, 'utf8')

      source = source.replace(/super\("youtube\.[^"]+",/g, 'super("",')
      source = source.replace(
        /export const (\w+) = new (\w+)\$Type\(\);/g,
        'export const $1 = /* @__PURE__ */ new $2$Type();'
      )

      return { contents: source, loader: 'ts' }
    })
  }
}

/**
 * fflate builds a 32768-entry bit-reversal table at module scope with a
 * four-step bit-twiddle per entry. That table is a pure function of the index
 * (bitreverse(i, 15)), so a 256/128-entry lookup plus two shifts gives the
 * same values for a fraction of the startup cost. The table is only ever read
 * by the inflate/deflate code, so the rewrite is transparent.
 */
const FFLATE_REV_LOOP =
  /var rev = new u16\(32768\);\s*for \(var i = 0; i < 32768; \+\+i\) \{[\s\S]*?rev\[i\] = \(\(\(x & 0xFF00\) >> 8\) \| \(\(x & 0x00FF\) << 8\)\) >> 1;\s*\}/

const FFLATE_REV_FAST = `var rev = new u16(32768), _rlo = new u16(256), _rhi = new u16(128);
for (var _i = 0; _i < 256; ++_i) {
    for (var _x = _i, _r = 0, _b = 0; _b < 8; ++_b) _r = (_r << 1) | (_x & 1), _x >>= 1;
    _rlo[_i] = _r; if (_i < 128) _rhi[_i] = _r >> 1;
}
for (var i = 0; i < 32768; ++i) rev[i] = (_rlo[i & 255] << 7) | _rhi[i >> 8];`

const fflateSlim = {
  name: 'fflate-slim',
  setup(build) {
    build.onLoad({ filter: /fflate[\\/]esm[\\/]browser\.js$/ }, args => {
      const source = readFileSync(args.path, 'utf8')

      if (!FFLATE_REV_LOOP.test(source)) {
        console.error(`${args.path}: fflate bit-reversal loop not found`)

        return undefined
      }

      return {
        contents: source.replace(FFLATE_REV_LOOP, FFLATE_REV_FAST),
        loader: 'js'
      }
    })
  }
}

const common = {
  bundle: true,
  alias: { '@protobuf-ts/runtime': './src/common/protobuf-ts/runtime.ts' },
  format: 'iife',
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  sourcemap: false,
  target: 'es2020',
  ...(analyze ? { metafile: true } : {})
}

for (const name of ['response', 'request', 'ump']) {
  const outfile = `dist/youtube.${name}.js`
  const result = await esbuild.build({
    ...common,
    entryPoints: [`src/${name}.ts`],
    outfile,
    plugins: [protobufSlim, fflateSlim],
    ...(check ? { write: false } : {})
  })

  if (check) {
    const built = result.outputFiles?.[0]?.contents
    const current = existsSync(outfile) ? readFileSync(outfile) : undefined

    if (
      !built ||
      !current ||
      Buffer.compare(
        Buffer.from(built.buffer, built.byteOffset, built.byteLength),
        current
      ) !== 0
    ) {
      console.error(`${outfile} is out of date; run npm run build`)
      process.exitCode = 1
    }
  }

  if (!analyze) continue
  console.log(`\n${name}: ${statSync(outfile).size} bytes (${outfile})`)
  const inputs = Object.entries(result.metafile.outputs[outfile].inputs)
    .map(([file, info]) => [file, info.bytesInOutput])
    .sort((a, b) => b[1] - a[1])

  for (const [file, size] of inputs) {
    console.log(`  ${String(size).padStart(7)}  ${file}`)
  }
}
