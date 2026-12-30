import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

// Grok Build packages only the selected app folder. Generate a standalone
// public storefront from the shared Tige source, never the portfolio or CRM.
const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, 'apps/tige/public')
const staging = await mkdtemp(join(tmpdir(), 'tige-host-'))
const built = join(staging, 'vite')
const snapshot = join(staging, 'public')
const photographs = ['peonies', 'ranunculus', 'white', 'anthurium', 'orchid', 'vase', 'macarons', 'candle']

try {
  await build({ root, mode: 'tige-hosted', build: { outDir: built, emptyOutDir: true } })
  await mkdir(join(snapshot, 'images/fleurs'), { recursive: true })
  await cp(join(built, 'assets'), join(snapshot, 'assets'), { recursive: true })
  for (const name of photographs) {
    await cp(join(root, `public/images/fleurs/${name}.webp`), join(snapshot, `images/fleurs/${name}.webp`))
  }
  await cp(join(root, 'public/tige.svg'), join(snapshot, 'tige.svg'))
  await cp(join(root, 'docs/shop-image-credits.md'), join(snapshot, 'credits.txt'))
  const index = await readFile(join(built, 'fleurs/index.html'), 'utf8')
  await writeFile(join(snapshot, 'index.html'), index.replace('</head>', `  <meta property="og:title" content="Tige — Fleuriste à Paris" />
    <meta property="og:description" content="Découvrez les bouquets et simulez une commande sur la vitrine Tige." />
  </head>`))
  await rm(output, { recursive: true, force: true })
  await cp(snapshot, output, { recursive: true })
  console.log('Prepared the standalone Tige storefront in apps/tige/public')
} finally {
  await rm(staging, { recursive: true, force: true })
}
