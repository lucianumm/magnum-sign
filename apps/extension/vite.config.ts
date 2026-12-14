import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
export default defineConfig(({ mode }) => {
  const desktop = mode === 'desktop'
  const outDir = desktop ? 'dist-desktop' : 'dist'
  const version = JSON.parse(readFileSync('public/manifest.json', 'utf8')).version
  const input: Record<string, string> = { popup: 'index.html' }
  if (!desktop) input.background = 'src/background/index.ts'
  return {
    define: { 'import.meta.env.VITE_CORE_VERSION': JSON.stringify(version) },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'local-pdf-assets',
        closeBundle() {
          if (desktop)
            for (const dir of ['icons', 'fonts'])
              cpSync('public/' + dir, outDir + '/' + dir, { recursive: true })
          for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
            cpSync('node_modules/pdfjs-dist/' + dir, outDir + '/pdfjs/' + dir, { recursive: true })
          mkdirSync(outDir + '/licenses', { recursive: true })
          const rows: string[] = []
          for (const name of [
            'react',
            'react-dom',
            'scheduler',
            'lucide-react',
            'zustand',
            'zod',
            'pdfjs-dist',
            'tailwindcss',
            '@fontsource-variable/inter',
          ]) {
            const pkg = JSON.parse(readFileSync('node_modules/' + name + '/package.json', 'utf8'))
            const file = name.replace('/', '-') + '.txt'
            rows.push([name, pkg.version, pkg.license, file].join(' | '))
            cpSync('node_modules/' + name + '/LICENSE', outDir + '/licenses/' + file)
          }
          writeFileSync(outDir + '/licenses/inventario.txt', rows.join('\n') + '\n')
          for (const [path, file] of [
            ['../../LICENSE', 'AGPL-3.0.txt'],
            ['../../NOTICE', 'Magnum-Sign.txt'],
            ['../../assets/Inter-OFL.txt', 'Inter.txt'],
            ['node_modules/pdfjs-dist/LICENSE', 'pdfjs.txt'],
            ['../../docs/LICENCAS.md', 'dependencias.txt'],
            ['../../docs/PRIVACIDADE.md', 'privacidade.txt'],
            ['../../docs/MANUAL.md', 'manual.txt'],
          ])
            cpSync(path, outDir + '/licenses/' + file)
        },
      },
    ],
    build: {
      outDir,
      copyPublicDir: !desktop,
      target: 'chrome140',
      assetsInlineLimit: 0,
      rollupOptions: { input, output: { entryFileNames: '[name].js' } },
    },
  }
})
