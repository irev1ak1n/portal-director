'use strict'
/*
 * One pass through every feature, meant to run on every supported Paper version (see matrix.js). Real protocol clients join a
 * throwaway flat world. The server is restarted once and killed once. Nothing here is visual verification.
 * Where no client library speaks a version yet, the player checks are skipped and reported as skipped.
 */
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const mineflayer = require('@wp2508/mineflayer')
const { Vec3 } = require('vec3')
const { TestServer, SERVER_JAR, BOT_VERSION } = require('./lib/server')

const HOST = '127.0.0.1'
const PORT = +(process.env.PD_PORT || 25591)
const SERVER_DIR = path.resolve(process.env.PD_SERVER_DIR || path.join(__dirname, '..', '..', 'portal-director-test-server'))
const PLUGIN_DIR = path.join(SERVER_DIR, 'plugins', 'PortalDirector')

// Empty means no client library supports this server version.
const PLAYERS = process.env.PD_BOT_VERSION !== ''

const GROUND = -60
const SKY = 100

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const body = l => l.replace(/^\[[^\]]*\]: /, '')
const checks = []
const bots = new Map()
let srv

function check (name, ok, detail = '') {
  checks.push({ name, ok: !!ok })
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${ok || !detail ? '' : '  (' + String(detail).replace(/\n/g, ' | ').slice(-300) + ')'}`)
}

async function section (name, fn, { players = false } = {}) {
  console.log('--- ' + name)

  if (players && !PLAYERS) {
    console.log('  SKIP  needs a connected player')
    return
  }

  try {
    await fn()
  } catch (e) {
    check(name + ' ran to the end', false, e.message)
  }
}

// The marker is answered after the command, so a slow server cannot cut its output short.
async function run (cmd, wait = 300) {
  const from = srv.lines.length
  const tag = 'M' + Math.random().toString(36).slice(2, 9)
  srv.command(cmd)
  srv.command('say ' + tag)
  await srv.waitForLine(new RegExp(tag), 60000, from, 'a reply to ' + cmd)
  await sleep(wait)
  return srv.lines.slice(from).map(body).filter(l => !l.includes(tag)).join('\n')
}

async function until (cmd, regex, timeout = 60000) {
  const from = srv.lines.length
  srv.command(cmd)
  await srv.waitForLine(regex, timeout, from, `${regex} after "${cmd}"`)
  await sleep(200)
  return srv.lines.slice(from).map(body).join('\n')
}

async function waitFor (fn, ms = 15000, step = 250) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return true
    await sleep(step)
  }
  return false
}

// "execute if" answers at once. Console "say" lines can arrive out of order, so they are not used here.
async function blockIs (x, y, z, type, dimension = 'overworld') {
  const out = await until(`execute in minecraft:${dimension} if block ${x} ${y} ${z} minecraft:${type}`, /Test (passed|failed)/, 20000)
  return /Test passed/.test(out)
}

async function entityCount (selector) {
  const out = await until(`execute if entity ${selector}`, /Test (passed|failed)/, 20000)
  const m = out.match(/Test passed\D+(\d+)/)
  return m ? +m[1] : 0
}

async function position (name) {
  const out = await until(`data get entity ${name} Pos`, new RegExp(name + ' has the following entity data: '), 10000)
  const m = out.match(/\[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]/)
  return [+m[1], +m[2], +m[3]]
}

function scene () {
  const file = path.join(PLUGIN_DIR, 'scenes', 'default.yml')
  if (!fs.existsSync(file)) return []

  const portals = []
  let current = null
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    let m = line.match(/^- id: (\d+)/)
    if (m) {
      current = { id: +m[1] }
      portals.push(current)
      continue
    }
    m = line.match(/^ {2}(\w+): (.+)$/)
    if (m && current) current[m[1]] = /^-?\d+$/.test(m[2]) ? +m[2] : m[2]
    else if (/^\S/.test(line)) current = null
  }

  return portals.filter(p => p.axis)
}

const frameCorner = p => [p.x, p.y, p.z]

async function connect (name) {
  const bot = mineflayer.createBot({ host: HOST, port: PORT, username: name, auth: 'offline', version: BOT_VERSION, checkTimeoutInterval: 90000 })
  bot.messages = []
  bot.on('messagestr', m => bot.messages.push(m))
  bot.on('error', e => console.log(`    [${name}] client error: ${e.message}`))
  bot.on('kicked', reason => console.log(`    [${name}] kicked: ${JSON.stringify(reason).slice(0, 200)}`))
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(name + ' did not spawn')), 60000)
    bot.once('spawn', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  bots.set(name, bot)
  await sleep(1000)
  return bot
}

async function say (bot, text, regex, timeout = 15000) {
  const from = bot.messages.length
  bot.chat(text)
  await waitFor(() => bot.messages.slice(from).some(m => regex.test(m)), timeout)
  return bot.messages.slice(from).join('\n')
}

const seen = (bot, block) => bot.findBlocks({ matching: b => b && b.name === block, maxDistance: 160, count: 500 }).length
const sees = (viewer, name) => Object.values(viewer.entities).some(e => e.username === name)
const dimension = bot => String(bot.game && bot.game.dimension)

async function start () {
  srv = new TestServer({ dir: SERVER_DIR, jar: SERVER_JAR, memory: '1500M' }).start()
  await srv.waitForLine(/Done \(/, 300000, 0, 'server start')
}

async function stop () {
  for (const bot of bots.values()) bot.end()
  bots.clear()
  await sleep(500)
  await srv.stop()
}

async function main () {
  const properties = fs.readFileSync(path.join(SERVER_DIR, 'server.properties'), 'utf8')
  if (!properties.includes('server-ip=127.0.0.1') || !properties.includes('server-port=' + PORT)) {
    throw new Error('The test server must listen on 127.0.0.1:' + PORT)
  }

  await start()
  await run('forceload add -48 -48 96 96', 4000)

  await section('startup', async () => {
    check('the plugin enables', srv.lines.some(l => /PortalDirector ready/.test(l)))
    const out = await until('pd diagnostics', /Operations cut off/)
    check('the database is working', /Database: ok/.test(out), out)
    check('without WorldEdit, arena restore is off', /Arena restore: no WorldEdit/.test(out), out)
    check('/pd help answers', /\/pd create/.test(await run('pd help')))
    check('the alias /portaldirector answers', /\/pd create/.test(await run('portaldirector help')))
    check('an unknown subcommand is explained', /I don't know/.test(await run('pd nonsense')))
  })

  await run('op Admin', 200)
  const admin = PLAYERS ? await connect('Admin') : null
  const guest = PLAYERS ? await connect('Guest') : null

  await section('permissions and tab completion', async () => {
    for (const command of ['create', 'clear', 'group list', 'tnt status', 'sequence list', 'take list', 'reload', 'diagnostics']) {
      const out = await say(guest, '/pd ' + command, /permission/, 8000)
      check(`a player without permission cannot use /pd ${command}`, /You need the portaldirector\./.test(out), out)
    }
    check('/pd help is open to everyone', /\/pd create/.test(await say(guest, '/pd help', /\/pd create/)))

    const suggestions = (await admin.tabComplete('/pd ', true)).map(x => String(x.match || x))
    check('tab completion lists the subcommands', ['create', 'group', 'take', 'preview', 'tnt'].every(s => suggestions.includes(s)), suggestions.join(' '))
  }, { players: true })

  await section('settings and invalid input', async () => {
    check('a bad number is refused', !/set to|is now/i.test(await run('pd set count lots')))
    check('an unknown setting is refused', /no setting|don't know|unknown|Settings/i.test(await run('pd set bogus 4')))
    check('a bad direction is refused', /north|direction/i.test(await run('pd create portal Bad 0 100 0 sideways world')))
    check('nothing was built by bad input', scene().length === 0)
  })

  await section('single portal, Nether link and removal', async () => {
    let out = await until(`pd create portal Alpha 20 ${SKY} 20 north world`, /linked to the Nether portal|was built, but|Too close|would replace/)
    check('a named portal is built and linked', /linked to the Nether portal at/.test(out), out)
    await sleep(2000)
    const [p] = scene()
    check('it is saved in the scene file', !!p)
    const [x, y, z] = frameCorner(p)
    check('its frame is obsidian', await blockIs(x, y, z, 'obsidian'))
    check('its inside is portal blocks', await blockIs(x + 1, y + 1, z, 'nether_portal'))
    check('the list shows its Nether partner', /Alpha.*Nether/.test(await run('pd list')))
    check('a duplicate name is refused', /already/i.test(await run(`pd create portal alpha 40 ${SKY} 20 north world`)))
    check('a portal too close to another is refused', /Too close/i.test(await run(`pd create portal Beta 21 ${SKY} 20 north world`)))

    await run(`setblock 40 ${SKY + 1} 20 oak_planks`)
    out = await run(`pd create portal Beta 40 ${SKY} 20 north world`, 1500)
    check('player-built blocks are not replaced', /replace/i.test(out) && await blockIs(40, SKY + 1, 20, 'oak_planks'), out)
    await run(`setblock 40 ${SKY + 1} 20 air`)

    await until('pd remove Alpha', /Portal Alpha removed/)
    await sleep(2500)
    check('removing it clears the frame', await blockIs(x, y, z, 'air'))
    check('and forgets it', scene().length === 0)
  })

  await section('layouts, clear and ground restore', async () => {
    await run('pd set center 20 ' + GROUND + ' 20 world')
    await run('pd set radius 40')
    for (const layout of ['random', 'grid', 'square', 'wave']) {
      await run('pd set center 20 ' + SKY + ' 20 world')
      await run('pd set layout ' + layout)
      await run('pd set mode air')
      const out = await until(layout === 'random' ? 'pd create 4' : 'pd create', /Built \d+|would replace|Nothing was built|needs/, 120000)
      await sleep(2000)
      check(`the ${layout} layout builds`, /Built [1-9]/.test(out) && scene().length > 0, out)
      await until('pd clear', /Cleared:|nothing to remove/, 120000)
      await sleep(1500)
      check(`and /pd clear empties it (${layout})`, scene().length === 0)
    }

    await run('pd set center 20 ' + GROUND + ' 20 world')
    await run('pd set layout random')
    await run('pd set mode ground')
    await until('pd create 3', /Built \d+/, 120000)
    await sleep(2000)
    const built = scene()
    check('ground portals stand on the surface', built.length > 0 && built.every(p => p.y <= GROUND + 1), built.map(p => p.y).join(' '))
    const floor = built.map(p => [p.x, p.y, p.z])[0]
    await until('pd clear', /Cleared:/, 120000)
    await sleep(2000)
    let found = 'something else'
    for (const type of ['grass_block', 'dirt', 'obsidian', 'air']) {
      if (await blockIs(floor[0], GROUND - 1, floor[2], type)) found = type
    }
    check('clearing restores the flat ground', found === 'grass_block' && await blockIs(floor[0], floor[1] + 3, floor[2], 'air'),
      `${found} at ${floor[0]} ${GROUND - 1} ${floor[2]}, frame floor was ${floor[1]}`)
  })

  await section('delayed reveal, stop and a player leaving', async () => {
    await run('pd set layout random')
    await run('pd set center 20 ' + SKY + ' 20 world')
    await run('pd set mode air')
    await run('pd set generation delayed')
    await run('pd set generation delay 1')
    await run('pd set generation effects on')
    const watcher = PLAYERS ? await connect('Leaver') : null
    srv.command('pd create 8')
    await sleep(3500)
    if (watcher) watcher.end()
    bots.delete('Leaver')
    check('/pd stop cancels a running reveal', /Stopping/.test(await run('pd stop', 2500)))
    await sleep(1500)
    const kept = scene().length
    check('the portals already revealed are kept', kept > 0 && kept < 8, kept)
    await until('pd clear', /Cleared:/, 120000)
    await run('pd set generation instant')
    await run('pd set generation effects off')
  })

  // A stone road in the sky for the group checks.
  await run(`fill -8 ${SKY - 1} 56 40 ${SKY - 1} 64 stone`, 1500)
  await run(`setblock 8 ${SKY - 1} 60 obsidian`)

  let member
  await section('groups and join blocks', async () => {
    member = await connect('Member')
    await run('pd group create Cast')
    check('a join block is set', /now join Cast/.test(await run('pd group block obsidian Cast')))
    await run(`tp Member 5.5 ${SKY} 60.5 270 0`, 1500)
    member.look(-Math.PI / 2, 0, true)
    await sleep(500)
    member.setControlState('forward', true)
    await waitFor(async () => (await position('Member'))[0] > 9.5, 8000, 100)
    member.setControlState('forward', false)
    await sleep(1000)
    check('walking over the block joins the group', /Member/.test(await run('pd group info Cast')))
    check('enrollment can be closed', /closed/.test(await run('pd group enrollment false Cast')))
  }, { players: true })

  await section('portal travel, prepare and visibility', async () => {
    await until(`pd create portal Stage 20 ${SKY} 60 north world`, /linked to the Nether portal/)
    await until(`pd create portal Free 32 ${SKY} 60 north world`, /linked to the Nether portal/)
    await sleep(1500)
    check('a member is linked to a portal', /Stage/.test(await run('pd group link-to-portal Member Stage')))
    await run('pd group visibility-in-portal false Cast')
    await run(`tp Guest 20.5 ${SKY} 57.5 0 0`, 2000)
    check('before preparing, others can see the member', await waitFor(() => sees(guest, 'Member')))
    await run('pd group prepare Cast', 2500)
    const [x, , z] = await position('Member')
    check('prepare puts the member inside their portal', Math.abs(x - 20.5) < 2 && Math.abs(z - 60.5) < 1.5, `${x} ${z}`)
    check('a hidden member disappears for others', await waitFor(() => !sees(guest, 'Member')))

    await run('gamemode creative Member')
    await sleep(6000)
    check('a linked member does not travel from their own portal', dimension(member).includes('overworld'), dimension(member))
    await run('pd group visibility-in-portal true Cast')
    check('and appears again', await waitFor(() => sees(guest, 'Member')))

    await run('gamemode creative Guest')
    await run(`tp Guest 33 ${SKY + 0.2} 60.5`, 500)
    check('anyone else travels through a portal to the Nether', await waitFor(() => dimension(guest).includes('nether'), 25000), dimension(guest))
    await run(`execute in minecraft:overworld run tp Guest 20.5 ${SKY} 57.5`, 4000)
    check('and can be brought back', await waitFor(() => dimension(guest).includes('overworld'), 15000), dimension(guest))
  }, { players: true })

  await section('TNT minecarts', async () => {
    if (!PLAYERS) {
      await until(`pd create portal Stage 20 ${SKY} 60 north world`, /linked to the Nether portal/)
      await sleep(1500)
    }
    await run('pd tnt clear')
    await run('pd tnt mode safe')
    let out = await run('pd tnt launch Stage', 1500)
    check('a safe launch fires a minecart', /Launching 1/.test(out) && await entityCount('@e[type=minecraft:tnt_minecart]') >= 1, out)
    out = await run('pd tnt clear', 1500)
    check('/pd tnt clear removes it', await entityCount('@e[type=minecraft:tnt_minecart]') === 0, out)

    await run('pd tnt mode real')
    await run('pd tnt fuse 1')
    const portals = scene()
    await run('pd tnt launch all', 6000)
    const [x, y, z] = frameCorner(portals[0])
    check('a real explosion leaves the portal standing', await blockIs(x, y, z, 'obsidian') && await blockIs(x + 1, y + 1, z, 'nether_portal'))
    if (PLAYERS) check('and the road under it', await blockIs(8, SKY - 1, 60, 'obsidian'))
    await run('pd tnt clear')
    await run('pd tnt mode safe')
    await run('pd tnt fuse off')
  })

  await section('TNT Strike sequence', async () => {
    await run('pd sequence tnt-strike set portals 3')
    await run('pd sequence tnt-strike set radius 30')
    const out = await until('pd sequence tnt-strike run 20 ' + (SKY + 20) + ' 20 world', /TNT Strike (done|could not|failed|stopped)/, 120000)
    check('TNT Strike runs to the end', /TNT Strike done/.test(out), out)
    await run('pd tnt clear')
  })

  await section('sequences with players', async () => {
    await run('pd sequence sky-army set radius 30')
    await run('pd sequence sky-army set group Cast')
    let out = await until('pd sequence sky-army run 20 ' + SKY + ' 20 world', /Sky Army (ready|is only partly|could not|failed)/, 120000)
    check('Sky Army runs to ready', /Sky Army ready/.test(out), out)
    await run('pd sequence stop', 2000)

    await run('pd sequence nether-arrival set group Cast')
    out = await until(`pd sequence nether-arrival run 60 ${SKY} 20 north world`, /Nether Arrival (ready|is only partly|could not|failed)/, 120000)
    check('Nether Arrival moves the group to the Nether', /Nether Arrival ready/.test(out) && await waitFor(() => dimension(member).includes('nether')), out)
    check('stopping ends the arrival', /Nether Arrival ended/.test(await run('pd sequence stop', 1000)))
    await run(`execute in minecraft:overworld run tp Member 5.5 ${SKY} 60.5`, 3000)

    await run('pd clear', 6000)
    srv.command('pd sequence sky-army run 20 ' + SKY + ' 20 world')
    await sleep(1500)
    member.end()
    bots.delete('Member')
    await sleep(6000)
    out = await run('pd sequence status')
    check('a player leaving during a sequence does not break it', !/Exception/.test(out), out)
    await run('pd sequence stop', 2000)
    member = await connect('Member')
    check('and they can come back', dimension(member).includes('overworld'), dimension(member))
    await until('pd clear', /Cleared:|nothing to remove|no portals/, 120000)
  }, { players: true })

  await section('preview', async () => {
    await run('pd set layout random')
    await run('pd set mode air')
    await run('pd set count 3')
    await run('pd set radius 20')
    await run(`pd set center 0 ${SKY} 0 world`)
    await run(`tp Admin 0.5 ${SKY + 10} 0.5`)
    await run('gamemode spectator Admin', 3000)
    await run(`tp Guest 2.5 ${SKY + 10} 0.5`)
    await run('gamemode spectator Guest', 3000)
    // Some client libraries carry wrong block numbers (26.1), so ask what this client calls a real obsidian block.
    const mark = new Vec3(40, -50, 40)
    await run(`setblock ${mark.x} ${mark.y} ${mark.z} obsidian`, 2000)
    const obsidian = admin.blockAt(mark).name
    await run(`setblock ${mark.x} ${mark.y} ${mark.z} air`, 2000)
    const before = seen(guest, obsidian)

    admin.chat('/pd preview show')
    check('the admin sees preview frames', await waitFor(() => seen(admin, obsidian) > 0, 20000),
      obsidian + ' | ' + admin.messages.slice(-2).join(' | '))
    check('another player does not', seen(guest, obsidian) === before, `${before} then ${seen(guest, obsidian)}`)
    check('nothing is really built', scene().length === 0)
    admin.chat('/pd preview hide')
    check('hide removes the fake blocks', await waitFor(() => seen(admin, obsidian) === before, 15000), seen(admin, obsidian))
  }, { players: true })

  await section('takes', async () => {
    await run('pd group link-to-portal Member nothing')
    await run('pd sequence sky-army set radius 30')
    const out = await say(admin, '/pd take save shot sequence sky-army positions', /Saved take|cannot|could not/i)
    check('a take is saved by a player', /Saved take shot/.test(out), out)
    check('it is listed', /shot/.test(await run('pd take list', 1500)))
    check('start is refused before prepare', /Prepare it first/.test(await run('pd take start shot', 1000)))
    check('it prepares', /is prepared/.test(await run('pd take prepare shot', 1500)))
    check('the arena commands explain what is missing', /needs WorldEdit/.test(await run('pd take arena save shot', 1000)))
  }, { players: true })

  await section('restart', async () => {
    await run('pd clear', 6000)
    await run('pd set count 2')
    await until('pd create', /Built \d+/, 120000)
    await run('pd set count 5')
    await sleep(2000)
    const before = scene()
    await stop()
    await start()
    await run('forceload add -48 -48 96 96', 4000)
    check('portals survive a restart', scene().length === before.length && before.length > 0)
    if (PLAYERS) check('the group survives', /Cast/.test(await run('pd group list')))
    if (PLAYERS) check('closed enrollment survives', /enrollment closed/.test(await run('pd group info Cast')))
    if (PLAYERS) check('the take survives', /shot/.test(await run('pd take list', 1500)))
    check('settings survive', /count\D+5\b|\b5 portals/i.test(await run('pd settings all', 1500)))
    const [x, y, z] = frameCorner(before[0])
    await until('pd clear', /Cleared:/, 120000)
    await sleep(2000)
    check('portals from before the restart can still be cleared', await blockIs(x, y, z, 'air'))
    if (PLAYERS) check('the take can be deleted', /delet/i.test(await run('pd take delete shot', 1500)))
  })

  await section('killed server', async () => {
    await run('pd set generation delayed')
    await run('pd set generation delay 1')
    await run('pd set layout random')
    await run('pd set radius 60')
    srv.command('pd create 25')
    await sleep(5000)
    await run('save-all flush', 4000)

    const exited = new Promise(resolve => srv.once('exit', resolve))
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(srv.proc.pid), '/T', '/F'], { stdio: 'ignore' })
    else srv.proc.kill('SIGKILL')
    await exited
    await sleep(3000)

    await start()
    await run('forceload add -48 -48 96 96', 4000)
    const out = await until('pd diagnostics', /Operations cut off/)
    check('the interrupted build is reported', /Operations cut off at the last start: [1-9]/.test(out), out)
    const left = scene()
    check('its portals are still tracked', left.length > 0, left.length)
    await until('pd clear', /Cleared:/, 120000)
    await sleep(2000)
    check('and can be cleared', scene().length === 0)
  })

  await stop()
  const errors = srv.lines.filter(l => /(ERROR\]|Exception)/.test(l) && /portaldirector/i.test(l))
  check('no plugin errors in the last server run', errors.length === 0, errors.slice(0, 3).join(' | '))

  const failed = checks.filter(c => !c.ok).length
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`)
  process.exit(failed ? 1 : 0)
}

main().catch(async e => {
  console.log('  FAIL  the suite crashed  (' + e.message + ')')
  console.error(e.stack)
  for (const bot of bots.values()) bot.end()
  if (srv) await srv.stop().catch(() => {})
  process.exit(2)
})
