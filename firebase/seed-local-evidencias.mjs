import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase/app'
import {
  getAuth, connectAuthEmulator,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut
} from 'firebase/auth'
import {
  getFirestore, connectFirestoreEmulator,
  collection, doc, getDoc, setDoc, updateDoc, getDocs, deleteDoc, query, Timestamp, serverTimestamp
} from 'firebase/firestore'
import {
  getStorage, connectStorageEmulator,
  ref, uploadBytes, getDownloadURL
} from 'firebase/storage'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')

const CATALOGO_PATH = path.join(__dirname, 'local-data', 'catalogo-11-maquinarias.json')
const EVIDENCIAS_DIR = path.join(ROOT_DIR, 'evidencias-locales', 'aduanas-china')
const VISUALES_DIR = path.join(ROOT_DIR, 'evidencias-locales', 'placas-visuales')

const EMULATOR_PORTS = [
  { name: 'Auth Emulator', host: '127.0.0.1', port: 9099 },
  { name: 'Firestore Emulator', host: '127.0.0.1', port: 8090 },
  { name: 'Storage Emulator', host: '127.0.0.1', port: 9199 },
]

const USUARIOS_LOCALES = [
  // Cuenta Super Administrador principal con acceso completo a los 15 módulos (rol base actualizado)
  {
    nombre: 'Administrador',
    email: 'admin@sajama.com',
    password: 'admin123',
    rol: 'administrador',
    esSuperAdmin: true,
    esEncargadoIT: true,
    permisosPersonalizados: null,
  },
  // Usuarios locales NO administradores para demostración de control RBAC
  {
    nombre: 'Lic. Valeria Mendoza (Gerencia)',
    email: 'gerencia@sajama.com',
    password: 'gerencia123',
    rol: 'gerencia',
    esSuperAdmin: false,
    permisosPersonalizados: { kardex: { ver: true, crear: false, editar: false, eliminar: false } },
  },
  {
    nombre: 'Carlos Mamani (Almacenero)',
    email: 'almacenero@sajama.com',
    password: 'almacen123',
    rol: 'almacenero',
    esSuperAdmin: false,
    permisosPersonalizados: null,
  },
  {
    nombre: 'Hugo Salinas (Taller Mecánico)',
    email: 'taller@sajama.com',
    password: 'taller123',
    rol: 'taller',
    esSuperAdmin: false,
    permisosPersonalizados: null,
  },
  {
    nombre: 'Sofía Paredes (Aduanas)',
    email: 'aduanas@sajama.com',
    password: 'aduanas123',
    rol: 'aduanas',
    esSuperAdmin: false,
    permisosPersonalizados: null,
  },
  {
    nombre: 'Lic. Mariana Torrez (Contabilidad)',
    email: 'contabilidad@sajama.com',
    password: 'contabilidad123',
    rol: 'contabilidad',
    esSuperAdmin: false,
    permisosPersonalizados: { kardex: { ver: true, crear: true, editar: true, eliminar: true } },
  },
]

function checkTcpPort(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
    socket.connect(port, host)
  })
}

async function preflightEmulators() {
  console.log('\n[PREFLIGHT] Verificando aislamiento 100% LOCAL (Firebase Emulators)...')
  for (const ep of EMULATOR_PORTS) {
    const ok = await checkTcpPort(ep.host, ep.port)
    if (!ok) {
      throw new Error(
        `ABORTADO POR SEGURIDAD: ${ep.name} no responde en ${ep.host}:${ep.port}. ` +
        `Inicia los emuladores locales con "npm run emulators" antes de ejecutar este script. Producción NO será tocada.`
      )
    }
    console.log(`  OK ${ep.name} activo en ${ep.host}:${ep.port}`)
  }
}

function pdfToBase64DataUrl(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Falta archivo PDF de evidencia: ${filePath}. Ejecuta primero generar-evidencias-china.mjs`)
  }
  const buf = fs.readFileSync(filePath)
  if (buf.length > 200 * 1024) {
    throw new Error(`PDF excede límite de 200 KB en Aduana.jsx (${buf.length} bytes): ${filePath}`)
  }
  return {
    dataUrl: `data:application/pdf;base64,${buf.toString('base64')}`,
    buffer: buf,
    name: path.basename(filePath),
    bytes: buf.length,
  }
}

async function clearCollection(db, colName) {
  const snap = await getDocs(query(collection(db, colName)))
  for (const d of snap.docs) {
    await deleteDoc(doc(db, colName, d.id))
  }
  return snap.docs.length
}

async function bootstrapAdminLocalEmulator(adminUid) {
  // SOLO 127.0.0.1:8090 (Firestore Emulator). Permite crear el primer perfil de admin
  // en un equipo nuevo con emulador vacío sin debilitar firebase/firestore.rules.
  const url = `http://127.0.0.1:8090/v1/projects/sajama-inventario/databases/(default)/documents/usuarios/${encodeURIComponent(adminUid)}`
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer owner',
    },
    body: JSON.stringify({
      fields: {
        uid: { stringValue: adminUid },
        nombre: { stringValue: 'Administrador' },
        email: { stringValue: 'admin@sajama.com' },
        rol: { stringValue: 'administrador' },
        activo: { booleanValue: true },
        esSuperAdmin: { booleanValue: true },
        esEncargadoIT: { booleanValue: true },
        creadoEn: { timestampValue: new Date().toISOString() },
      },
    }),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(`No se pudo inicializar perfil admin en Firestore Emulator (${res.status}): ${txt}`)
  }
}

async function uploadLocalFile(storage, storagePath, localPath, contentType) {
  if (!fs.existsSync(localPath)) return ''
  const buf = fs.readFileSync(localPath)
  const r = ref(storage, storagePath)
  await uploadBytes(r, new Uint8Array(buf), { contentType })
  return await getDownloadURL(r)
}

async function main() {
  // Barrera 1: Preflight obligatorio — aborta si no están los 3 emuladores locales
  await preflightEmulators()

  // Barrera 2: Configuración 100% local (idéntica a DEV en frontend/src/services/firebase.js)
  const app = initializeApp({
    apiKey: 'demo-key',
    projectId: 'sajama-inventario',
    storageBucket: 'sajama-inventario-b5b17.firebasestorage.app',
  })

  const auth = getAuth(app)
  const db = getFirestore(app)
  const storage = getStorage(app)

  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8090)
  connectStorageEmulator(storage, '127.0.0.1', 9199)

  // Verificar / crear usuarios locales en Auth Emulator y Firestore Emulator
  console.log('\n[1/6] Verificando usuarios locales en Auth Emulator...')
  const uidsPorEmail = new Map()
  for (const u of USUARIOS_LOCALES) {
    try {
      const cred = await createUserWithEmailAndPassword(auth, u.email, u.password)
      uidsPorEmail.set(u.email, cred.user.uid)
      console.log(`  + Creado [${u.rol}]: ${u.email} / ${u.password}`)
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') {
        const cred = await signInWithEmailAndPassword(auth, u.email, u.password)
        uidsPorEmail.set(u.email, cred.user.uid)
        console.log(`  = Existente [${u.rol}]: ${u.email}`)
      } else {
        throw e
      }
    }
  }

  // Iniciar sesión como SuperAdmin local para cumplir todas las reglas de firestore.rules y storage.rules
  await signInWithEmailAndPassword(auth, 'admin@sajama.com', 'admin123')

  // Bootstrap seguro si el emulador parte vacío (otro equipo sin emulator-data previo)
  const adminUid = uidsPorEmail.get('admin@sajama.com')
  const adminRef = doc(db, 'usuarios', adminUid)
  const adminSnap = await getDoc(adminRef)
  if (!adminSnap.exists()) {
    await bootstrapAdminLocalEmulator(adminUid)
    console.log('  + Bootstrap inicial del perfil admin@sajama.com en Firestore Emulator vacío')
  }

  // Garantizar perfiles de usuarios en Firestore respetando campos inmutables (creadoEn)
  for (const u of USUARIOS_LOCALES) {
    const targetUid = uidsPorEmail.get(u.email)
    const userRef = doc(db, 'usuarios', targetUid)
    const snap = await getDoc(userRef)
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: targetUid,
        nombre: u.nombre,
        email: u.email,
        rol: u.rol,
        activo: true,
        esSuperAdmin: Boolean(u.esSuperAdmin),
        esEncargadoIT: Boolean(u.esEncargadoIT),
        permisosPersonalizados: u.permisosPersonalizados || null,
        creadoEn: serverTimestamp(),
      })
    } else {
      await updateDoc(userRef, {
        nombre: u.nombre,
        rol: u.rol,
        activo: true,
        esSuperAdmin: Boolean(u.esSuperAdmin),
        esEncargadoIT: Boolean(u.esEncargadoIT),
        permisosPersonalizados: u.permisosPersonalizados || null,
        actualizadoEn: serverTimestamp(),
      })
    }
  }

  const catalogo = JSON.parse(fs.readFileSync(CATALOGO_PATH, 'utf8'))
  const tc = Number(catalogo.tipoCambio) || 12.58

  // Configurar tipo de cambio local
  await setDoc(doc(db, 'configuracion', 'tipoCambio'), {
    precioActual: tc,
    precioAnterior: tc,
    tasaBcb: tc,
    tendencia: 'STABLE',
    fuente: 'BCB Oficial (Entorno Local)',
    esManual: false,
    ultimaActualizacion: serverTimestamp(),
  }, { merge: true })

  // Limpiar únicamente los 4 módulos objetivo en el emulador local
  console.log('\n[2/6] Limpiando datos previos de los 4 módulos SOLO en Emulador Local...')
  const colsToClear = [
    'maquinaria',
    'aduana',
    'equipos',
    'abastecimiento_entradas',
    'abastecimiento_salidas',
    'abastecimiento_saldos',
  ]
  for (const c of colsToClear) {
    const n = await clearCollection(db, c)
    console.log(`  - ${c}: ${n} registros previos eliminados (local)`)
  }

  // Cargar las 11 Maquinarias + 11 Trámites de Aduana en correspondencia exacta 1:1
  console.log('\n[3/6] Cargando 11 Maquinarias y 11 Expedientes de Aduana (44 PDFs chinos)...')
  const tsBase = Date.now()
  let totalPdfsCargados = 0

  for (let i = 0; i < catalogo.maquinarias.length; i++) {
    const m = catalogo.maquinarias[i]
    const a = m.aduana
    const maqId = `local-maq-${String(i + 1).padStart(2, '0')}`
    const aduId = `local-adu-${String(i + 1).padStart(2, '0')}`
    const dirMaq = path.join(EVIDENCIAS_DIR, m.codigo)

    const blPdf = pdfToBase64DataUrl(path.join(dirMaq, `01_BL_${m.codigo}_${a.blNo}.pdf`))
    const facPdf = pdfToBase64DataUrl(path.join(dirMaq, `02_Factura_${m.codigo}_${a.facturaReferencia}.pdf`))
    const plPdf = pdfToBase64DataUrl(path.join(dirMaq, `03_PackingList_${m.codigo}_${a.listaEmpaqueReferencia}.pdf`))
    const dimPdf = pdfToBase64DataUrl(path.join(dirMaq, `04_DIM_${m.codigo}_${a.dimReferencia}.pdf`))

    const totalDocBytes = blPdf.dataUrl.length + facPdf.dataUrl.length + plPdf.dataUrl.length + dimPdf.dataUrl.length
    if (totalDocBytes > 980 * 1024) {
      throw new Error(`Documento de aduana ${m.codigo} supera el margen seguro de Firestore (${totalDocBytes} bytes)`)
    }

    // Subir foto de ficha, placa técnica y Póliza PDF (DIM en chino) al Storage Emulator
    const fotoMaquinaUrl = await uploadLocalFile(
      storage,
      `maquinaria/${maqId}_maquina_${tsBase + i}.png`,
      path.join(VISUALES_DIR, 'maquinaria', `${m.codigo}_maquina.png`),
      'image/png'
    )
    const fotoPlacaUrl = await uploadLocalFile(
      storage,
      `maquinaria/${maqId}_placa_${tsBase + i}.png`,
      path.join(VISUALES_DIR, 'maquinaria', `${m.codigo}_placa.png`),
      'image/png'
    )
    const polizaUrl = await uploadLocalFile(
      storage,
      `maquinaria/${maqId}_poliza_${tsBase + i}.pdf`,
      path.join(dirMaq, `04_DIM_${m.codigo}_${a.dimReferencia}.pdf`),
      'application/pdf'
    )

    const fechaDoc = Timestamp.fromDate(new Date(`${m.fecha}T12:00:00Z`))
    const precioBs = Number((m.precioUsd * tc).toFixed(2))

    await setDoc(doc(db, 'maquinaria', maqId), {
      empresa: m.empresa,
      nombreEs: m.nombreEs,
      nombreZh: m.nombreZh,
      modelo: m.modelo,
      serie: m.serie,
      precioUsd: m.precioUsd,
      precio: precioBs,
      tipoCambio: tc,
      unidad: m.unidad,
      estado: m.estado,
      numPoliza: a.dimReferencia,
      polizaUrl,
      polizaNombre: dimPdf.name,
      fotoMaquinaUrl,
      fotoPlacaUrl,
      fecha: m.fecha,
      observaciones: `${m.observaciones} [BL: ${a.blNo} | Factura: ${a.facturaReferencia} | HS: ${a.hsCode}]`,
      creadoPor: 'Administrador',
      creadoEn: fechaDoc,
      actualizadoPor: 'Administrador',
      actualizadoEn: serverTimestamp(),
    })

    await setDoc(doc(db, 'aduana', aduId), {
      descripcionMercaderia: `${m.codigo} · ${m.nombreEs} (${m.nombreZh}) — Mod. ${m.modelo} · Chasis/VIN: ${m.serie} [${m.empresa}]`,
      fecha: m.fecha,
      blReferencia: a.blReferencia,
      blUrl: blPdf.dataUrl,
      blNombre: blPdf.name,
      facturaReferencia: a.facturaReferencia,
      facturaUrl: facPdf.dataUrl,
      facturaNombre: facPdf.name,
      listaEmpaqueReferencia: a.listaEmpaqueReferencia,
      listaEmpaqueUrl: plPdf.dataUrl,
      listaEmpaqueNombre: plPdf.name,
      dimReferencia: a.dimReferencia,
      dimUrl: dimPdf.dataUrl,
      dimNombre: dimPdf.name,
      creadoPor: 'Administrador',
      creadoEn: fechaDoc,
      actualizadoPor: 'Administrador',
      actualizadoEn: serverTimestamp(),
    })

    totalPdfsCargados += 4
    console.log(
      `  OK ${m.codigo} | ${m.nombreEs} | VIN ${m.serie} | DIM=${a.dimReferencia} | ` +
      `4 PDFs chinos (${(totalDocBytes / 1024).toFixed(1)} KB Base64)`
    )
  }

  // Cargar los 10 Equipos Auxiliares
  console.log('\n[4/6] Cargando 10 Equipos Auxiliares...')
  for (let i = 0; i < catalogo.equipos.length; i++) {
    const eq = catalogo.equipos[i]
    const eqId = `local-eq-${String(i + 1).padStart(2, '0')}`
    const fotoEquipoUrl = await uploadLocalFile(
      storage,
      `equipos/${eqId}/equipo-${tsBase + i}-${eq.codigo}.png`,
      path.join(VISUALES_DIR, 'equipos', `${eq.codigo}_equipo.png`),
      'image/png'
    )
    const fotoPlacaUrl = await uploadLocalFile(
      storage,
      `equipos/${eqId}/placa-${tsBase + i}-${eq.codigo}.png`,
      path.join(VISUALES_DIR, 'equipos', `${eq.codigo}_placa.png`),
      'image/png'
    )
    const precioBs = Number((eq.precioUsd * tc).toFixed(2))
    const fechaDoc = Timestamp.fromDate(new Date(`${eq.fecha}T12:00:00Z`))

    await setDoc(doc(db, 'equipos', eqId), {
      empresa: eq.empresa,
      nombreEs: eq.nombreEs,
      nombreZh: eq.nombreZh,
      modelo: eq.modelo,
      serie: eq.serie,
      categoria: eq.categoria || 'Equipos',
      cantidad: eq.cantidad,
      precio: eq.precioUsd,
      precioUsd: eq.precioUsd,
      precioBs,
      tipoCambio: tc,
      estado: eq.estado,
      fecha: eq.fecha,
      numPoliza: eq.numPoliza,
      observaciones: eq.observaciones,
      polizaUrl: '',
      polizaNombre: '',
      fotoEquipoUrl,
      fotoPlacaUrl,
      creadoPor: 'Administrador',
      creadoEn: fechaDoc,
      actualizadoPor: 'Administrador',
      actualizadoEn: serverTimestamp(),
    })
    console.log(`  OK ${eq.codigo} | ${eq.nombreEs} (x${eq.cantidad}) | USD ${eq.precioUsd} | ${eq.estado}`)
  }

  // Cargar Abastecimiento (Entradas, Salidas correlacionadas y Saldos conciliados)
  console.log('\n[5/6] Cargando Abastecimiento y Despacho (Compras, Despachos y Saldos)...')
  let inGas = 0, inDiesel = 0, outGas = 0, outDiesel = 0

  for (let i = 0; i < catalogo.abastecimiento.entradas.length; i++) {
    const e = catalogo.abastecimiento.entradas[i]
    const id = `local-ab-in-${String(i + 1).padStart(2, '0')}`
    if (e.combustible === 'Gasolina') inGas += e.cantidad
    else inDiesel += e.cantidad

    await setDoc(doc(db, 'abastecimiento_entradas', id), {
      ...e,
      creadoPor: 'Administrador',
      creadoEn: Timestamp.fromDate(new Date(`${e.fecha}T09:00:00Z`)),
      actualizadoPor: 'Administrador',
      actualizadoEn: serverTimestamp(),
    })
  }

  for (let i = 0; i < catalogo.abastecimiento.salidas.length; i++) {
    const s = catalogo.abastecimiento.salidas[i]
    const id = `local-ab-out-${String(i + 1).padStart(2, '0')}`
    if (s.combustible === 'Gasolina') outGas += s.cantidad
    else outDiesel += s.cantidad

    await setDoc(doc(db, 'abastecimiento_salidas', id), {
      ...s,
      creadoPor: 'Administrador',
      creadoEn: Timestamp.fromDate(new Date(`${s.fecha}T14:30:00Z`)),
      actualizadoPor: 'Administrador',
      actualizadoEn: serverTimestamp(),
    })
  }

  const saldoGas = inGas - outGas
  const saldoDiesel = inDiesel - outDiesel
  if (saldoGas < 0 || saldoDiesel < 0) {
    throw new Error(`Saldo negativo detectado: gasolina=${saldoGas}, diesel=${saldoDiesel}`)
  }

  await setDoc(doc(db, 'abastecimiento_saldos', 'combustibles'), {
    gasolina: saldoGas,
    diesel: saldoDiesel,
    ultimaActualizacion: serverTimestamp(),
    actualizadoEn: serverTimestamp(),
  })
  console.log(`  OK Entradas: ${catalogo.abastecimiento.entradas.length} (Diésel +${inDiesel} L | Gasolina +${inGas} L)`)
  console.log(`  OK Salidas:  ${catalogo.abastecimiento.salidas.length} (Diésel -${outDiesel} L | Gasolina -${outGas} L)`)
  console.log(`  OK Saldos:   Diésel = ${saldoDiesel} L | Gasolina = ${saldoGas} L`)

  // Registrar evento en auditoría local con snapshot visible en columna "Ver"
  await setDoc(doc(db, 'auditoria', `local-seed-evidencias-${tsBase}`), {
    accion: 'CARGA_LOCAL_EVIDENCIAS',
    modulo: 'Sistema (Local)',
    usuario: 'Administrador',
    rol: 'administrador',
    detalle: `Carga local de evidencias: 11 maquinarias, 11 trámites de aduana (44 PDFs chinos), 10 equipos, ${catalogo.abastecimiento.entradas.length} compras y ${catalogo.abastecimiento.salidas.length} despachos de combustible.`,
    datosDespues: {
      maquinariasCargadas: '11 unidades',
      tramitesAduana: '11 expedientes (44 PDFs chinos)',
      equiposCargados: '10 unidades',
      saldoDieselLitros: `${saldoDiesel} L`,
      saldoGasolinaLitros: `${saldoGas} L`,
      tipoCambioDolar: tc,
    },
    fecha: serverTimestamp(),
  })

  // Ejemplos idempotentes de cambios Antes/Después en auditoría local (solo se crean si no existen)
  const ejemplosAuditoria = [
    {
      id: 'local-aud-ejemplo-inv-01',
      data: {
        accion: 'EDITAR',
        modulo: 'Inventario',
        usuario: 'Administrador',
        rol: 'administrador',
        detalle: 'Editó ítem [4] Aceite 85W-140 GL-5 — ajuste de precio y ubicación en almacén',
        datosAntes: {
          codigo: 4,
          descripcion: 'Aceite 85W-140 GL-5',
          categoria: 'Lubricantes',
          ubicacion: 'ALMACEN ORURO - ESTANTE B1',
          stock: 180,
          precio: 740,
        },
        datosDespues: {
          codigo: 4,
          descripcion: 'Aceite 85W-140 GL-5',
          categoria: 'Lubricantes',
          ubicacion: 'ALMACEN ORURO - LUBRICANTES A2',
          stock: 215,
          precio: 780,
        },
        fecha: serverTimestamp(),
      },
    },
    {
      id: 'local-aud-ejemplo-usr-01',
      data: {
        accion: 'EDITAR',
        modulo: 'Usuarios',
        usuario: 'Administrador',
        rol: 'administrador',
        detalle: 'Actualizó permisos e IT de Lic. Mariana Torrez (Contabilidad)',
        datosAntes: {
          nombre: 'Lic. Mariana Torrez (Contabilidad)',
          rol: 'contabilidad',
          esEncargadoIT: 'No',
          'Kardex Contable': 'Sin acceso',
        },
        datosDespues: {
          nombre: 'Lic. Mariana Torrez (Contabilidad)',
          rol: 'contabilidad',
          esEncargadoIT: 'No',
          'Kardex Contable': 'Ver, Crear, Editar, Eliminar',
        },
        fecha: serverTimestamp(),
      },
    },
  ]
  for (const ej of ejemplosAuditoria) {
    const refEj = doc(db, 'auditoria', ej.id)
    const snapEj = await getDoc(refEj)
    if (!snapEj.exists()) {
      await setDoc(refEj, ej.data)
    }
  }

  // Verificación de lectura integral desde Firestore Emulator
  console.log('\n[6/6] Verificando integridad 1:1 desde Firestore Emulator...')
  const [snapMaq, snapAdu, snapEq, snapIn, snapOut] = await Promise.all([
    getDocs(collection(db, 'maquinaria')),
    getDocs(collection(db, 'aduana')),
    getDocs(collection(db, 'equipos')),
    getDocs(collection(db, 'abastecimiento_entradas')),
    getDocs(collection(db, 'abastecimiento_salidas')),
  ])

  const maqMap = new Map(snapMaq.docs.map(d => [d.data().numPoliza, d.data()]))
  let matches1a1 = 0
  for (const d of snapAdu.docs) {
    const adu = d.data()
    const maq = maqMap.get(adu.dimReferencia)
    const has4Pdfs = Boolean(
      adu.blUrl?.startsWith('data:application/pdf;base64,') &&
      adu.facturaUrl?.startsWith('data:application/pdf;base64,') &&
      adu.listaEmpaqueUrl?.startsWith('data:application/pdf;base64,') &&
      adu.dimUrl?.startsWith('data:application/pdf;base64,')
    )
    if (maq && has4Pdfs && adu.descripcionMercaderia.includes(maq.serie) && maq.polizaUrl) {
      matches1a1++
    }
  }

  const maqVins = new Set(snapMaq.docs.map(d => d.data().serie))
  const eqSeries = new Set(snapEq.docs.map(d => d.data().serie))
  let despachosVinculados = 0
  for (const d of snapOut.docs) {
    const s = d.data()
    if (maqVins.has(s.seriePlaca) || eqSeries.has(s.seriePlaca)) despachosVinculados++
  }

  console.log(`  - Maquinaria en Firestore Local:  ${snapMaq.size} / 11`)
  console.log(`  - Aduana en Firestore Local:      ${snapAdu.size} / 11 (${totalPdfsCargados} PDFs chinos embebidos)`)
  console.log(`  - Correspondencia 1:1 verificada: ${matches1a1} / 11 (numPoliza == dimReferencia + VIN + 4 PDFs + polizaUrl)`)
  console.log(`  - Equipos en Firestore Local:     ${snapEq.size} / 10`)
  console.log(`  - Abastecimiento Entradas:        ${snapIn.size} / 6`)
  console.log(`  - Abastecimiento Salidas:         ${snapOut.size} / 12 (${despachosVinculados} vinculadas a VIN/Serie de activos cargados)`)

  // Verificación rápida RBAC de los 4 usuarios NO administradores en Firestore Emulator
  console.log('\n[7/7] Verificando login y reglas RBAC de los 4 usuarios demo (sin admin)...')
  const checkDenied = async (fn, desc) => {
    try {
      await fn()
      throw new Error(`FALLO RBAC: se esperaba bloqueo en "${desc}" pero fue permitido`)
    } catch (e) {
      if (e.code === 'permission-denied' || String(e.message).includes('PERMISSION_DENIED')) {
        console.log(`  OK Bloqueo RBAC verificado: ${desc}`)
      } else {
        throw e
      }
    }
  }

  // 1) Gerencia: lee usuarios y maquinaria, NO puede modificar configuracion/seguridad
  await signInWithEmailAndPassword(auth, 'gerencia@sajama.com', 'gerencia123')
  await getDocs(collection(db, 'maquinaria'))
  await getDocs(collection(db, 'auditoria'))
  await checkDenied(
    () => setDoc(doc(db, 'configuracion', 'seguridad'), { notas: 'test-rbac' }, { merge: true }),
    'gerencia -> escribir configuracion/seguridad'
  )

  // 2) Almacenero: lee maquinaria y aduana, NO puede leer auditoria ni listar usuarios
  await signInWithEmailAndPassword(auth, 'almacenero@sajama.com', 'almacen123')
  await getDocs(collection(db, 'maquinaria'))
  await getDocs(collection(db, 'aduana'))
  await checkDenied(
    () => getDocs(collection(db, 'auditoria')),
    'almacenero -> leer auditoria'
  )

  // 3) Taller: lee equipos/abastecimiento, NO puede leer aduana ni crear maquinaria
  await signInWithEmailAndPassword(auth, 'taller@sajama.com', 'taller123')
  await getDocs(collection(db, 'equipos'))
  await checkDenied(
    () => getDocs(collection(db, 'aduana')),
    'taller -> leer aduana (PDFs chinos)'
  )
  await checkDenied(
    () => setDoc(doc(db, 'maquinaria', 'test-rbac-taller'), { nombreEs: 'Intento no autorizado', estado: 'A la venta' }),
    'taller -> crear maquinaria'
  )

  // 4) Aduanas: lee aduana y maquinaria, NO puede editar maquinaria ni leer auditoria
  await signInWithEmailAndPassword(auth, 'aduanas@sajama.com', 'aduanas123')
  await getDocs(collection(db, 'aduana'))
  await getDocs(collection(db, 'maquinaria'))
  await checkDenied(
    () => updateDoc(doc(db, 'maquinaria', 'local-maq-01'), { estado: 'Vendido' }),
    'aduanas -> modificar maquinaria (solo lectura)'
  )

  // 5) Contabilidad: lee inventario/auditoria y tiene Kardex completo, NO puede escribir maquinaria ni seguridad
  await signInWithEmailAndPassword(auth, 'contabilidad@sajama.com', 'contabilidad123')
  await getDocs(collection(db, 'auditoria'))
  await checkDenied(
    () => setDoc(doc(db, 'configuracion', 'seguridad'), { notas: 'test-rbac-conta' }, { merge: true }),
    'contabilidad -> escribir configuracion/seguridad'
  )
  await checkDenied(
    () => updateDoc(doc(db, 'maquinaria', 'local-maq-01'), { estado: 'Vendido' }),
    'contabilidad -> modificar maquinaria'
  )

  await signOut(auth)

  if (snapMaq.size !== 11 || snapAdu.size !== 11 || matches1a1 !== 11 || snapEq.size !== 10) {
    throw new Error('Fallo en verificación de integridad local.')
  }

  console.log('\nLISTO! Todos los datos y los 4 usuarios RBAC fueron cargados y verificados EXCLUSIVAMENTE en Local.')
  process.exit(0)
}

main().catch(err => {
  console.error('\nERROR:', err.message || err)
  process.exit(1)
})
