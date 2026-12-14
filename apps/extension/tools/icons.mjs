import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs'

// A mesma matriz fornecida pela Lumen Axis é empacotada sem qualquer recurso remoto.
const master = readFileSync('../../assets/emblema.png')
function raster(src, width, padding = 0) {
  const size = width - padding * 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${width}">
    <image x="${padding}" y="${padding}" width="${size}" height="${size}" xlink:href="data:image/png;base64,${src.toString('base64')}"/>
  </svg>`
  return new Resvg(svg).render().asPng()
}
mkdirSync('public/icons', {recursive: true})
const images = new Map()
let previous = master
for (const size of [512,256,128,64,48,32,16]) {
  previous = raster(previous, size)
  images.set(size, previous)
}
for (const size of [16,32,48]) writeFileSync('public/icons/' + size + '.png', images.get(size))
// A loja recomenda uma margem transparente de 16 px para o ícone de 128.
writeFileSync('public/icons/128.png', raster(images.get(128), 128, 16))
writeFileSync('public/icons/emblema.png',images.get(128))
writeFileSync('../../assets/selo.png',images.get(128))
mkdirSync('public/fonts', {recursive: true})
cpSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/fonts/inter.woff2')

const sizes = [16,32,48,64,128,256]
const header = Buffer.alloc(6+16*sizes.length)
header.writeUInt16LE(1,2)
header.writeUInt16LE(sizes.length,4)
let next=header.length
const layers=sizes.map((width,i)=>{
  const png=images.get(width)
  const off=6+16*i
  header[off]=header[off+1]=width % 256
  header.writeUInt16LE(1,off+4)
  header.writeUInt16LE(32,off+6)
  header.writeUInt32LE(png.length,off+8)
  header.writeUInt32LE(next,off+12)
  next+=png.length
  return png
})
writeFileSync('../../assets/magnum-sign.ico',Buffer.concat([header,...layers]))
