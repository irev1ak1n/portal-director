'use strict'
/* Compiles the plugin against the server API of every supported version, so a removed method is caught early. */
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const versions = require('../bot-test/versions.json')

const root = path.resolve(__dirname, '..')
const gradlew = path.join(root, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')
let failed = 0

for (const [version, config] of Object.entries(versions)) {
  if (!config.api) {
    console.log(`SKIP ${version}: its published API cannot be resolved`)
    continue
  }

  const args = ['compileJava', '--console=plain', '-q', '--rerun-tasks', `-PtargetApi=${config.api}`, `-PtargetJava=${config.java}`]
  const result = spawnSync(gradlew, args, { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' })

  if (result.status === 0) {
    console.log(`OK   ${version}`)
  } else {
    failed++
    console.log(`FAIL ${version}\n${result.stdout}${result.stderr}`)
  }
}

process.exit(failed ? 1 : 0)
