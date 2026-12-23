import { readFileSync, statSync } from 'node:fs'
import * as esbuild from 'esbuild'

const analyze = process.argv.includes('--analyze')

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
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  sourcemap: false,
  target: 'esnext',
  ...(analyze ? { metafile: true } : {})
}

const onTheGoStub = {
  name: 'on-the-go-stub',
  setup(build) {
    build.onResolve({ filter: /^\.\/bundle$/ }, args =>
      args.importer.endsWith('onthego/resources.ts')
        ? { path: `${args.resolveDir}/bundle.empty.ts` }
        : undefined
    )
  }
}

for (const name of ['response', 'request', 'ump']) {
  const outfile = `dist/youtube.${name}.js`
  const result = await esbuild.build({
    ...common,
    entryPoints: [`src/${name}.ts`],
    outfile,
    plugins: [protobufSlim, ...(name === 'ump' ? [onTheGoStub] : [])]
  })
  if (!analyze) continue
  console.log(`\n${name}: ${statSync(outfile).size} bytes (${outfile})`)
  const inputs = Object.entries(result.metafile.outputs[outfile].inputs)
    .map(([file, info]) => [file, info.bytesInOutput])
    .sort((a, b) => b[1] - a[1])
  for (const [file, size] of inputs) {
    console.log(`  ${String(size).padStart(7)}  ${file}`)
  }
}
