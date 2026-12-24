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
    plugins: [protobufSlim],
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
