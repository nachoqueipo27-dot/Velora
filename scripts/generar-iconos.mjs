import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'fs'
import { execSync } from 'child_process'

// Ícono del programa: la V de barras sobre el cuadrado terracota.
// Fuente única: docs/marca/velora-icono.svg (logo de diciembre 2026; dibujo original en velora-logo-original.jpg).
//
// Uso: node scripts/generar-iconos.mjs
//  1. Limpia el SVG (saca el bloque <metadata> que trae el editor) → public/velora-logo.svg (favicon).
//  2. Lo pasa a PNG de 1024 × 1024 → src-tauri/icons/source-1024.png.
//  3. Corre `npx tauri icon` con esa fuente: regenera todo src-tauri/icons (.ico, .icns, PNG).
//  4. Revisa que el .ico tenga 16, 24, 32, 48, 64 y 256.

const crudo = readFileSync('docs/marca/velora-icono.svg', 'utf8')
const limpio = crudo
  .replace(/<metadata>[\s\S]*?<\/metadata>/g, '')
  .replace(/\s+xmlns:c2pa="[^"]*"/g, '')
  .trim()
writeFileSync('public/velora-logo.svg', limpio.replace('<defs>', '<title>Velora</title><defs>') + '\n')
console.log('Favicon: public/velora-logo.svg')

await sharp(Buffer.from(limpio), { density: 1024 * 72 / 100 })
  .resize(1024, 1024)
  .png()
  .toFile('src-tauri/icons/source-1024.png')
console.log('Fuente: src-tauri/icons/source-1024.png')

execSync('npx tauri icon src-tauri/icons/source-1024.png', { stdio: 'inherit' })

// Tamaños dentro del .ico (cabecera ICONDIR: reservado, tipo, cantidad; 16 bytes por entrada).
const ico = readFileSync('src-tauri/icons/icon.ico')
const cantidad = ico.readUInt16LE(4)
const tamanos = []
for (let i = 0; i < cantidad; i++) tamanos.push(ico[6 + i * 16] || 256)
tamanos.sort((a, b) => a - b)
console.log(`icon.ico: ${tamanos.join(', ')} px`)
const faltan = [16, 24, 32, 48, 64, 256].filter(t => !tamanos.includes(t))
if (faltan.length) { console.error(`Faltan en el .ico: ${faltan.join(', ')}`); process.exit(1) }
