import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const EXPORT_DIR = path.resolve(__dirname, process.env.SAJAMA_EMU_DIR || './emulator-data')
const HAS_EXISTING_EXPORT = fs.existsSync(path.join(EXPORT_DIR, 'firebase-export-metadata.json'))
const IS_WIN = process.platform === 'win32'

function checkPort(port) {
  return new Promise((resolve) => {
    const s = new net.Socket()
    let done = false
    const finish = (ok) => { if (!done) { done = true; s.destroy(); resolve(ok) } }
    s.setTimeout(1000)
    s.once('connect', () => finish(true))
    s.once('timeout', () => finish(false))
    s.once('error', () => finish(false))
    s.connect(port, '127.0.0.1')
  })
}

function runCmd(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit', shell: IS_WIN })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Comando finalizó con código ${code}`))
    })
  })
}

async function main() {
  const [authUp, fsUp, stUp] = await Promise.all([checkPort(9099), checkPort(8090), checkPort(9199)])

  if (authUp && fsUp && stUp) {
    console.log('\n[LOCAL] Emuladores ya activos (9099/8090/9199). Ejecutando carga completa en local...')
    await runCmd('node', ['seed-local-evidencias.mjs'], __dirname)
    await runCmd('node', ['seed-local-inventario-kardex.mjs'], __dirname)
    console.log(`\n[LOCAL] Guardando respaldo local del emulador en ${EXPORT_DIR}...`)
    await runCmd('firebase', ['emulators:export', '--force', EXPORT_DIR, '--project', 'sajama-inventario'], __dirname)
    return
  }

  if (authUp || fsUp || stUp) {
    throw new Error(
      'Solo algunos puertos de emuladores están activos (9099/8090/9199). ' +
      'Detén cualquier instancia previa de Firebase Emulators y vuelve a ejecutar "npm run seed:evidencias".'
    )
  }

  const args = [
    'emulators:exec',
    '--only', 'auth,firestore,storage',
    '--project', 'sajama-inventario',
    `--export-on-exit=${EXPORT_DIR}`,
  ]
  if (HAS_EXISTING_EXPORT) {
    console.log(`\n[LOCAL] Detectado estado previo en ${EXPORT_DIR} — se importará y actualizará.`)
    args.push(`--import=${EXPORT_DIR}`)
  } else {
    console.log(`\n[LOCAL] Equipo nuevo / sin emulator-data previo — iniciando emulador local limpio.`)
  }
  args.push('"node seed-local-evidencias.mjs && node seed-local-inventario-kardex.mjs"')

  await runCmd('firebase', args, __dirname)
}

main().catch((err) => {
  console.error('\nERROR:', err.message || err)
  process.exit(1)
})
