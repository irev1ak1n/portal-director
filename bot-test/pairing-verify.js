'use strict'
/*
 * Checks the saved data of a pairing benchmark run: every pair points at a real Nether portal, no Nether portal is used
 * twice, no two Nether portals overlap, and (with --restart) a fresh start loads all of it without errors.
 *
 *   node pairing-verify.js <server dir> [--restart]
 */
const fs = require('node:fs')
const path = require('node:path')
const { TestServer } = require('./lib/server')

const dir = path.resolve(process.argv[2] || '')
const data = path.join(dir, 'plugins', 'PortalDirector')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let bad = 0
const check = (name, ok, detail = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''))
  if (!ok) bad++
}

function portalsOf (file) {
  const out = []
  let cur = null
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    let m = line.match(/^- id: (\d+)/)
    if (m) { cur = { id: +m[1] }; out.push(cur); continue }
    m = line.match(/^  (x|y|z): (-?\d+)/)
    if (m && cur) cur[m[1]] = +m[2]
    m = line.match(/^  axis: (\w+)/)
    if (m && cur) cur.axis = m[1]
  }
  return out
}

function pairsOf (file) {
  const out = {}
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^  (.+)\|(\d+): (\d+)$/)
    if (m) out[m[1] + '/' + m[2]] = +m[3]
  }
  return out
}

async function main () {
  const over = portalsOf(path.join(data, 'scenes', 'default.yml'))
  const nether = portalsOf(path.join(data, 'nether', 'links.yml'))
  const pairs = pairsOf(path.join(data, 'nether', 'pairs.yml'))
  const partners = Object.values(pairs)
  const netherIds = new Set(nether.map(p => p.id))

  check('every pair points at a Nether portal that exists', partners.every(id => netherIds.has(id)))
  check('no Nether portal is the partner of two Overworld portals', new Set(partners).size === partners.length, `${partners.length} pairs`)
  check('every Nether portal belongs to a pair', nether.length === partners.length, `${nether.length} portals, ${partners.length} pairs`)
  check('every pair belongs to an Overworld portal that exists', Object.keys(pairs).every(k => over.some(p => p.id === +k.split('/')[1])))

  let overlaps = 0
  for (let i = 0; i < nether.length; i++) {
    for (let j = i + 1; j < nether.length; j++) {
      const a = nether[i]
      const b = nether[j]
      if (Math.abs(a.x - b.x) < 5 && Math.abs(a.z - b.z) < 5 && Math.abs(a.y - b.y) < 6) overlaps++
    }
  }
  check('no two Nether portals overlap', overlaps === 0, overlaps + ' overlapping pairs')

  if (process.argv.includes('--restart')) {
    const srv = new TestServer({ dir, jar: 'server.jar', memory: '2000M' })
    process.env.PD_JAVA = process.env.PD_JAVA || process.env.PD_JAVA21
    srv.start()
    await srv.waitForLine(/Done \(/, 300000, 0, 'server start')
    await sleep(2000)
    const text = srv.lines.join('\n')
    check('the server starts and the plugin loads the saved pairs', /PortalDirector ready/.test(text))
    check('no error about the saved Nether data', !/Could not load the Nether portal pairs|set aside|Could not read/.test(text))
    await srv.stop(90000)
  }

  console.log(bad === 0 ? 'ALL PASS' : bad + ' FAILED')
  process.exit(bad === 0 ? 0 : 1)
}

main().catch(e => { console.error(e); process.exit(1) })
