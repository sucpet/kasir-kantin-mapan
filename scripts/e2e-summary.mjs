// Rangkum temuan tata letak dari test-results/audit.jsonl: masalah → perangkat mana saja
import fs from 'node:fs'
const rows = fs.readFileSync('test-results/audit.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l))
const map = new Map()
for (const r of rows) for (const i of [...r.issues, ...r.errors]) {
  const k = i.replace(/\(\d+(\.\.\d+)?( dari \d+)?\)|\(\d+×\d+px\)|\d+(\.\d)?px|\d+ tempat/g, '…')
  if (!map.has(k)) map.set(k, { sample: i, devices: new Set() })
  map.get(k).devices.add(r.project)
}
const total = new Set(rows.map(r => r.project)).size
for (const [, v] of [...map].sort((a, b) => b[1].devices.size - a[1].devices.size))
  console.log(`${v.devices.size}/${total}  ${v.sample}\n        ${[...v.devices].join(', ')}`)
console.log(`\n${rows.length} tes, ${map.size} jenis masalah`)
