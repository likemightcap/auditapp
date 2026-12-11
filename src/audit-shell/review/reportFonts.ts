import regular from '@fontsource/inter/files/inter-latin-400-normal.woff?inline'
import medium from '@fontsource/inter/files/inter-latin-500-normal.woff?inline'
import semibold from '@fontsource/inter/files/inter-latin-600-normal.woff?inline'
import bold from '@fontsource/inter/files/inter-latin-700-normal.woff?inline'
import type { FontBytes } from './report/kit'

const bytes = async (uri: string) => new Uint8Array(await (await fetch(uri)).arrayBuffer())

// Inter is bundled inline so the report renders identically offline.
export async function loadReportFonts(): Promise<FontBytes> {
  const [r, m, s, b] = await Promise.all([regular, medium, semibold, bold].map(bytes))
  return { regular: r, medium: m, semibold: s, bold: b }
}
