import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
export default defineConfig({plugins:[react(),tailwindcss(),{name:'local-pdf-assets',closeBundle(){
  for(const dir of ['cmaps','standard_fonts','wasm','iccs'])cpSync('node_modules/pdfjs-dist/'+dir,'dist/pdfjs/'+dir,{recursive:true})
  mkdirSync('dist/licenses',{recursive:true})
  const rows:string[]=[]
  for(const name of ['react','react-dom','scheduler','lucide-react','zustand','zod','pdfjs-dist','tailwindcss','@fontsource-variable/inter']){
    const pkg=JSON.parse(readFileSync('node_modules/'+name+'/package.json','utf8'))
    const file=name.replace('/','-')+'.txt'
    rows.push([name,pkg.version,pkg.license,file].join(' | '))
    cpSync('node_modules/'+name+'/LICENSE','dist/licenses/'+file)
  }
  writeFileSync('dist/licenses/inventario.txt',rows.join('\n')+'\n')
  for(const [path,file] of [['../../LICENSE','AGPL-3.0.txt'],['../../NOTICE','Magnum-Sign.txt'],['../../assets/Inter-OFL.txt','Inter.txt'],['node_modules/pdfjs-dist/LICENSE','pdfjs.txt'],['../../docs/LICENCAS.md','dependencias.txt'],['../../docs/PRIVACIDADE.md','privacidade.txt'],['../../docs/MANUAL.md','manual.txt']])cpSync(path,'dist/licenses/'+file)
}}],build:{target:'chrome140',assetsInlineLimit:0,rollupOptions:{input:{popup:'index.html',background:'src/background/index.ts'},output:{entryFileNames:'[name].js'}}}})
