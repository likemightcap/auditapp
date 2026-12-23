import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Compile the very same self-contained document for the embedded viewer and
// its HTML download. No CDN, javascript import map or server is needed offline.
export function viewerDocument(): Plugin {
  const id = 'virtual:home-layout-viewer'
  return {
    name: 'home-layout-viewer',
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    async load(source) {
      if (source !== '\0' + id) return
      const dir = resolve('src/model3d/viewer')
      const script = resolve(dir, 'controller.js')
      const template = resolve(dir, 'template.html')
      this.addWatchFile(template)
      this.addWatchFile(script)
      this.addWatchFile(resolve(dir, 'materials.js'))
      const bundle = await build({
        entryPoints: [script],
        bundle: true,
        write: false,
        minify: true,
        format: 'iife',
        target: 'es2020',
        legalComments: 'inline',
      })
      const license = await Promise.all(
        [
          'three/LICENSE',
          '@fontsource/ibm-plex-mono/LICENSE',
          '@fontsource-variable/manrope/LICENSE',
          'polyclip-ts/LICENSE',
          'bignumber.js/LICENCE.md',
          'splaytree-ts/LICENSE',
        ].map((name) => readFile(resolve('node_modules', name), 'utf8')),
      )
      const font = async (file: string) => (await readFile(resolve('node_modules', file))).toString('base64')
      const html = (await readFile(template, 'utf8'))
        .replace('__FONT__', await font('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'))
        .replace(
          '__MONO__',
          await font('@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2'),
        )
        .replace('__CREDITS__', () => license.join('\n').replaceAll('--', '—'))
        .replace('__APP__', () => bundle.outputFiles[0].text.replaceAll('</script', '<\\/script'))
      return 'export default ' + JSON.stringify(html)
    },
  }
}
