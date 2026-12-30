import { access, readFile, readdir } from 'node:fs/promises'

const publicDir = new URL('./public/', import.meta.url)
const page = await readFile(new URL('index.html', publicDir), 'utf8')
const assets = [...page.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map(([, path]) => path)
if (!page.includes('Tige — Fleuriste à Paris') || !assets.some((path) => path.endsWith('.js'))) {
  throw new Error('The hosted Tige storefront snapshot is missing')
}
const publicFiles = await readdir(publicDir)
if (publicFiles.some((file) => !['assets', 'credits.txt', 'images', 'index.html', 'tige.svg'].includes(file))) {
  throw new Error('Unexpected public files in the storefront snapshot')
}
await Promise.all(assets.map((path) => access(new URL(path, publicDir))))
