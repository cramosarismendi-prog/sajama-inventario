import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import {
  getFirestore, connectFirestoreEmulator,
  collection, doc, getDocs, setDoc, updateDoc, writeBatch, query, Timestamp, serverTimestamp
} from 'firebase/firestore'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const CATALOGO_PATH = path.join(__dirname, 'local-data', 'catalogo-11-maquinarias.json')

const EMPRESAS = [
  'SAJAMA S.R.L.',
  'RUNXINCORP S.R.L.',
  'GOLDEN SHIELD S.R.L.',
  'EMPRESA JIM ALEX',
  'SUPERCADENA',
]

const TIPOS_META = {
  ENTRADA_COMPRA:        { label: 'Entrada por Compra',               signo: 1,  tipo: 'entrada'       },
  ENTRADA_DEVOLUCION:    { label: 'Entrada por Devolución de Cliente', signo: 1, tipo: 'entrada'       },
  SALIDA_VENTA:          { label: 'Salida por Venta (COGS)',          signo: -1, tipo: 'salida'        },
  SALIDA_MERMA:          { label: 'Salida por Merma / Daño / Venc.',  signo: -1, tipo: 'salida'        },
  SALIDA_CONSUMO:        { label: 'Salida por Consumo Interno',       signo: -1, tipo: 'salida'        },
  TRANSFERENCIA_INTERNA: { label: 'Transferencia entre Sucursales',   signo: 0,  tipo: 'transferencia' },
  AJUSTE_SOBRANTE:       { label: 'Ajuste de Auditoría (Sobrante +)', signo: 1,  tipo: 'ajuste'        },
  AJUSTE_FALTANTE:       { label: 'Ajuste de Auditoría (Faltante -)', signo: -1, tipo: 'ajuste'        },
  CONTRA_ASIENTO:        { label: 'Contra-Asiento de Corrección',     signo: 0,  tipo: 'correccion'    },
}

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
  for (const ep of [
    { name: 'Auth Emulator', host: '127.0.0.1', port: 9099 },
    { name: 'Firestore Emulator', host: '127.0.0.1', port: 8090 },
  ]) {
    const ok = await checkTcpPort(ep.host, ep.port)
    if (!ok) {
      throw new Error(
        `ABORTADO POR SEGURIDAD: ${ep.name} no responde en ${ep.host}:${ep.port}. ` +
        `Este script solo opera contra Emuladores Locales.`
      )
    }
  }
}

async function clearCollectionBatched(db, colName) {
  const snap = await getDocs(query(collection(db, colName)))
  let count = 0
  const docs = snap.docs
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db)
    for (const d of docs.slice(i, i + 400)) {
      batch.delete(doc(db, colName, d.id))
      count++
    }
    await batch.commit()
  }
  return count
}

// ── Generación determinística de exactamente 260 ítems: SOLO Repuestos (195) y Lubricantes (65) ──
function construirCatalogo260SoloRepuestosYLubricantes() {
  const items = []
  let seq = 1

  const pushItem = (obj) => {
    const codigo = String(seq)
    const id = `local-inv-${String(seq).padStart(3, '0')}`
    seq++
    const precio = Number(obj.precio || 0)
    const costoPromedio = Number(obj.costoPromedio ?? precio)
    items.push({
      id,
      codigo,
      descripcion: obj.descripcion,
      descripcionZh: obj.descripcionZh,
      modelo: obj.modelo || '',
      serie: obj.serie || '',
      categoria: obj.categoria,
      empresa: obj.empresa || EMPRESAS[(seq - 2) % EMPRESAS.length],
      unidad: obj.unidad || 'pieza',
      ubicacion: obj.ubicacion || 'Estante A',
      stock: Number(obj.stock ?? 0),
      stockMin: Number(obj.stockMin ?? 5),
      totalSalidas: Number(obj.totalSalidas ?? 0),
      precio,
      costoPromedio,
      fotoUrl: null,
      notas: obj.notas || '',
    })
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 1) REPUESTOS: 195 ítems (100 % repuestos para flota de 11 maquinarias y 10 equipos)
  // ═══════════════════════════════════════════════════════════════════════
  const marcasFlota = [
    { marca: 'XCMG XE215DA',      zh: '徐工XE215DA',    pref: 'XCM', est: 'Estante A' },
    { marca: 'SINOTRUK HOWO 6x4', zh: '中国重汽豪沃',   pref: 'HWO', est: 'Estante B' },
    { marca: 'SDLG L956F',        zh: '临工L956F',      pref: 'SDG', est: 'Estante C' },
    { marca: 'SANY SY365H',       zh: '三一SY365H',     pref: 'SNY', est: 'Estante A' },
    { marca: 'SHACMAN F3000 8x4', zh: '陕汽德龙F3000',  pref: 'SHC', est: 'Estante B' },
    { marca: 'LIUGONG 856H/777A', zh: '柳工856H/777A',  pref: 'LGG', est: 'Estante C' },
    { marca: 'SHANTUI SD22',      zh: '山推SD22',       pref: 'SHT', est: 'Estante D' },
    { marca: 'LONKING CDM514B',   zh: '龙工CDM514B',    pref: 'LNK', est: 'Estante D' },
  ]

  // 8 marcas × 22 familias = 176 repuestos OEM
  const familiasRepuestos = [
    ['Filtro de combustible primario',        '燃油粗滤清器',       'pieza',  240, 32,  8],
    ['Filtro de combustible secundario',      '燃油精滤清器',       'pieza',  215, 34,  8],
    ['Filtro separador agua-diésel',          '油水分离滤芯',       'pieza',  295, 24,  6],
    ['Filtro de aceite de motor',             '发动机机油滤清器',   'pieza',  260, 42, 10],
    ['Filtro de aire primario',               '空气主滤芯',         'pieza',  430, 22,  6],
    ['Filtro de aire secundario',             '空气安全滤芯',       'pieza',  285, 24,  6],
    ['Filtro hidráulico de retorno',          '液压回油滤芯',       'pieza',  495, 20,  5],
    ['Filtro hidráulico piloto',              '先导液压滤芯',       'pieza',  315, 22,  6],
    ['Filtro de aire acondicionado cabina',   '驾驶室空调滤芯',     'pieza',  175, 18,  5],
    ['Correa de ventilador reforzada',        '加强型风扇皮带',     'unidad', 295, 18,  5],
    ['Polea tensora de correa de motor',      '发动机皮带张紧轮',   'pieza',  540, 12,  4],
    ['Kit de sellos cilindro hidráulico',     '液压油缸修理包',     'juego',  880, 14,  4],
    ['Manguera hidráulica alta presión 4SH',  '高压液压油管4SH',    'unidad', 760, 16,  4],
    ['Válvula solenoide proporcional 24V',    '24V比例电磁阀',      'pieza', 1890,  9,  3],
    ['Sensor de presión de aceite / rail',    '共轨油压传感器',     'pieza', 1140, 11,  3],
    ['Sensor de temperatura refrigerante',    '冷却液温度传感器',   'pieza',  460, 14,  4],
    ['Bomba de cebado de combustible',        '输油手油泵',         'pieza',  690, 10,  3],
    ['Bomba de agua de refrigeración motor',  '发动机冷却水泵',     'unidad',1680,  8,  2],
    ['Rodamiento cónico de masa / eje',       '车桥圆锥滚子轴承',   'pieza',  610, 18,  5],
    ['Cruceta de cardán servicio pesado',     '重型传动轴十字轴',   'pieza',  485, 16,  5],
    ['Alternador 24V 70A Heavy Duty',         '24V 70A重型发电机',  'unidad',2690,  6,  2],
    ['Motor de arranque 24V reforzado',       '24V加强起动马达',    'unidad',3280,  5,  2],
  ]

  let repIdx = 0
  for (let mIdx = 0; mIdx < marcasFlota.length; mIdx++) {
    const mf = marcasFlota[mIdx]
    for (let fIdx = 0; fIdx < familiasRepuestos.length; fIdx++) {
      const [nomEs, nomZh, uni, basePrecio, baseStock, minStock] = familiasRepuestos[fIdx]
      repIdx++
      let stock = baseStock + ((repIdx * 3) % 19)
      let precio = Math.round(basePrecio * (1 + (mIdx % 4) * 0.08))
      if (repIdx % 19 === 0) stock = 0                                   // ~9 Sin stock
      else if (repIdx % 11 === 0) stock = Math.max(1, minStock - 1)      // ~15 Stock bajo
      if (repIdx === 23 || repIdx === 67 || repIdx === 113 || repIdx === 158) precio = 0 // 4 Sin precio

      pushItem({
        descripcion: `${nomEs} ${mf.marca}`,
        descripcionZh: `${mf.zh}${nomZh}`,
        modelo: `${mf.pref}-${1000 + repIdx * 7}`,
        serie: `RP-${mf.pref}-${String(repIdx).padStart(4, '0')}`,
        categoria: 'Repuestos',
        empresa: EMPRESAS[(mIdx + fIdx) % EMPRESAS.length],
        unidad: uni,
        ubicacion: fIdx >= 14 ? 'Estante E' : mf.est,
        stock,
        stockMin: minStock,
        precio,
        notas: `Repuesto OEM para mantenimiento de ${mf.marca}.`,
      })
    }
  }

  // + 19 repuestos críticos adicionales (tren de rodaje, frenos, inyección y equipos Weichai/Kaishan/Loncin) = 195 exactos
  const repCriticos = [
    ['Uña de balde excavadora 9W8452RC con pasador',     '挖掘机斗齿9W8452RC含销',    '9W8452RC',    'pieza',  'Estante F', 165, 25,  195],
    ['Adaptador portauña excavadora 3G8354',              '挖掘机齿座3G8354',          '3G8354',      'pieza',  'Estante F',  48, 12,  460],
    ['Rodillo inferior de oruga doble pestaña XE215',     '徐工履带支重轮双边',        'TR-215-LOW',  'unidad', 'Estante F',  16,  4, 2450],
    ['Rodillo superior portador de cadena SY365H',        '三一履带托链轮',            'TR-365-TOP',  'unidad', 'Estante F',  14,  4, 1890],
    ['Rueda guía delantera (Idler) SHANTUI SD22',         '山推SD22引导轮总成',        'ID-SD22-01',  'unidad', 'Estante F',   4,  2, 6850],
    ['Segmento de rueda motriz (Sprocket) SD22',          '山推SD22驱动齿块',          'SP-SD22-09',  'juego',  'Estante F',   9,  3, 3420],
    ['Zapata de oruga triple garra 600mm XCMG',           '徐工600mm三筋履带板',       'ZP-600-3G',   'pieza',  'Estante F',  40, 10,  780],
    ['Cuchilla lateral cortadora de balde L956F',         '临工L956F侧刃板',           'CL-956-RH',   'par',    'Estante F',  12,  4, 1650],
    ['Disco de embrague cerámico 430mm HOWO/SHACMAN',     '重汽陕汽430mm离合器片',     'AZ9921160200','unidad', 'Estante E',  14,  4, 2180],
    ['Plato opresor de embrague 430mm SINOTRUK',          '中国重汽430mm离合器压盘',   'WG9921160100','unidad', 'Estante E',  10,  3, 2890],
    ['Juego zapatas de freno trasero HOWO 6x4',           '豪沃6x4后桥刹车蹄片',       'WG9231342068','juego',  'Estante E',  24,  6, 1240],
    ['Cámara de freno neumática doble T30/30',            '双膜片T30/30制动气室',      'WG9000360601','unidad', 'Estante E',  18,  5,  680],
    ['Válvula pedal de freno principal WABCO',            '威伯科主制动踏板阀',        '4613150080',  'pieza',  'Estante E',   7,  3, 1490],
    ['Turbocompresor motor Weichai WD10 / WP12',          '潍柴WD10/WP12涡轮增压器',   '612601110925','unidad', 'Estante E',   5,  2, 5450],
    ['Inyector Common Rail Bosch motor MC11/WP12',        '博世共轨喷油器MC11/WP12',   '0445120218',  'pieza',  'Estante E',  12,  4, 2980],
    ['Bomba hidráulica principal pistones XE215DA',       '徐工XE215DA主液压柱塞泵',   'K3V112DT',    'unidad', 'Estante F',   2,  1,28500],
    ['Regulador AVR automático generador Weichai 100kVA', '潍柴100kVA发电机AVR稳压器', 'SX460-AVR',   'pieza',  'Estante G',  11,  3,  920],
    ['Kit filtros y separador aire compresor Kaishan',    '开山空压机油气分离器套装',  'KS-SEP-107',  'juego',  'Estante G',   8,  3, 1540],
    ['Carburador y bujía kit generador Loncin LC10000D',  '隆鑫发电机化油器及火花塞包','LC-CARB-10K', 'juego',  'Estante G',   0,  4,  490], // Sin stock
  ]
  for (let i = 0; i < repCriticos.length; i++) {
    const [d, zh, mod, uni, ubi, st, min, pr] = repCriticos[i]
    pushItem({
      descripcion: d, descripcionZh: zh, modelo: mod,
      serie: `RP-CRT-${String(i + 1).padStart(4, '0')}`,
      categoria: 'Repuestos', empresa: EMPRESAS[i % EMPRESAS.length],
      unidad: uni, ubicacion: ubi, stock: st, stockMin: min, precio: pr,
      notas: 'Repuesto crítico de alta rotación para flota pesada y equipos auxiliares.',
    })
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 2) LUBRICANTES: 65 ítems (100 % aceites, grasas, refrigerantes y fluidos)
  // ═══════════════════════════════════════════════════════════════════════
  const lubricantesCatalogo = [
    // Aceites de Motor Diésel (16 ítems)
    ['Aceite Motor Diésel 15W-40 CI-4/E7 (Balde 19L)',          '15W-40 CI-4重负荷柴油机油(19L桶)',    'LUB-15W40-19L', 'balde',  'Bodega 1', 420, 40,   850],
    ['Aceite Motor Diésel 15W-40 CI-4/E7 (Tambor 208L)',        '15W-40 CI-4柴油机油(208L大桶)',       'LUB-15W40-208', 'unidad', 'Bodega 1',  28,  6,  8950],
    ['Aceite Motor Diésel 15W-40 CI-4/E7 (Galón 4L)',           '15W-40 CI-4柴油机油(4L壶)',           'LUB-15W40-4L',  'litro',  'Bodega 1', 180, 30,   195],
    ['Aceite Motor Diésel 15W-40 CK-4 Sintético (Balde 19L)',   '15W-40 CK-4全合成柴油机油(19L)',      'LUB-CK4-19L',   'balde',  'Bodega 1',  96, 15,  1120],
    ['Aceite Motor Diésel 15W-40 CK-4 Sintético (Tambor 208L)', '15W-40 CK-4全合成柴油机油(208L)',     'LUB-CK4-208',   'unidad', 'Bodega 1',  12,  3, 11800],
    ['Aceite Motor Diésel 10W-30 CJ-4 Altura (Balde 19L)',      '10W-30 CJ-4高原柴油机油(19L)',        'LUB-10W30-19L', 'balde',  'Bodega 1',  64, 12,   920],
    ['Aceite Motor Diésel 20W-50 CF-4 Turbo (Balde 19L)',       '20W-50 CF-4涡轮柴油机油(19L)',        'LUB-20W50-19L', 'balde',  'Bodega 1',  88, 15,   790],
    ['Aceite Motor Diésel 20W-50 CF-4 (Tambor 208L)',           '20W-50 CF-4柴油机油(208L)',           'LUB-20W50-208', 'unidad', 'Bodega 1',  10,  3,  8350],
    ['Aceite Motor Sintético 5W-40 API SP/CF (Galón 4L)',       '5W-40全合成机油(4L)',                 'LUB-5W40-4L',   'litro',  'Bodega 1',  72, 15,   265],
    ['Aceite Motor 10W-40 Semisintético Flota (Balde 19L)',     '10W-40半合成车队机油(19L)',           'LUB-10W40-19L', 'balde',  'Bodega 1',  54, 12,   960],
    ['Aceite Motor Monogrado SAE 40 CF (Balde 19L)',            'SAE 40单级柴油机油(19L)',             'LUB-SAE40-19L', 'balde',  'Bodega 1',  48, 10,   720],
    ['Aceite Motor Monogrado SAE 50 CF (Balde 19L)',            'SAE 50单级重负荷机油(19L)',           'LUB-SAE50-19L', 'balde',  'Bodega 1',  36, 10,   745],
    ['Aceite Motor Generador 15W-40 Weichai OEM (Balde 19L)',   '潍柴原厂15W-40发电机专用机油',        'LUB-WC15W40',   'balde',  'Bodega 1',  42, 10,   895],
    ['Aceite Motor 4T Gasolina 10W-30 Equipos (1 Litro)',       '小型设备10W-30四冲程汽油机油(1L)',    'LUB-4T-10W30',  'litro',  'Bodega 1', 140, 25,    62],
    ['Aceite Motor 4T Gasolina 20W-50 Compactadoras (1 Litro)', '冲击夯20W-50四冲程机油(1L)',          'LUB-4T-20W50',  'litro',  'Bodega 1', 110, 20,    58],
    ['Aceite Compresor de Tornillo ISO VG 46 Sintético (20L)',  '螺杆空压机46号合成专用油(20L)',       'LUB-CMP46-20L', 'balde',  'Bodega 1',  22,  6,  1480],

    // Aceites Hidráulicos (13 ítems)
    ['Aceite Hidráulico Antidesgaste ISO HM 68 (Balde 19L)',    '68号抗磨液压油ISO HM68(19L桶)',       'HID-HM68-19L',  'balde',  'Bodega 1', 360, 35,   840],
    ['Aceite Hidráulico Antidesgaste ISO HM 68 (Tambor 208L)',  '68号抗磨液压油ISO HM68(208L大桶)',    'HID-HM68-208',  'unidad', 'Bodega 1',  26,  6,  8750],
    ['Aceite Hidráulico Antidesgaste ISO AW 46 (Balde 19L)',    '46号抗磨液压油ISO AW46(19L桶)',       'HID-AW46-19L',  'balde',  'Bodega 1', 240, 30,   830],
    ['Aceite Hidráulico Antidesgaste ISO AW 46 (Tambor 208L)',  '46号抗磨液压油ISO AW46(208L大桶)',    'HID-AW46-208',  'unidad', 'Bodega 1',  18,  5,  8650],
    ['Aceite Hidráulico Alto Índice Viscosidad HV 46 (19L)',    '46号低温高粘度指数液压油HV46(19L)',   'HID-HV46-19L',  'balde',  'Bodega 1',  84, 15,   960],
    ['Aceite Hidráulico Alto Índice Viscosidad HV 68 (19L)',    '68号低温高粘度指数液压油HV68(19L)',   'HID-HV68-19L',  'balde',  'Bodega 1',  72, 15,   980],
    ['Aceite Hidráulico Baja Temperatura ISO AW 32 (19L)',      '32号低温抗磨液压油AW32(19L)',         'HID-AW32-19L',  'balde',  'Bodega 1',  46, 10,   820],
    ['Aceite Hidráulico Alta Presión ISO HM 100 (Balde 19L)',   '100号高压抗磨液压油HM100(19L)',       'HID-HM100-19L', 'balde',  'Bodega 1',  32,  8,   870],
    ['Aceite Hidráulico Sin Zinc HLP 68 Excavadoras (19L)',     '挖掘机专用无灰抗磨液压油HLP68',       'HID-HLP68-19L', 'balde',  'Bodega 1',  54, 12,  1040],
    ['Aceite Hidráulico XCMG/SANY OEM 46 (Balde 18L)',          '徐工/三一原厂46号液压油(18L)',        'HID-OEM46-18L', 'balde',  'Bodega 1',  66, 14,   910],
    ['Aceite Hidráulico Martillo Rompedor ISO 68 HD (19L)',     '液压破碎锤专用68号重负荷液压油',      'HID-BRK68-19L', 'balde',  'Bodega 1',  28,  8,   940],
    ['Aceite Hidráulico Biodegradable HEES 46 (Balde 19L)',     '环保可降解HEES 46液压油(19L)',        'HID-BIO46-19L', 'balde',  'Bodega 1',   4,  8,  1560], // Stock bajo
    ['Aceite Hidráulico Dirección Asistida PSF (1 Litro)',      '重卡动力转向液压油PSF(1L)',           'HID-PSF-1L',    'litro',  'Bodega 1',  92, 20,    68],

    // Aceites de Transmisión, Diferencial y Mando Final (13 ítems)
    ['Aceite Transmisión 85W-140 GL-5 (Balde 19L)',             '85W-140 GL-5重负荷齿轮油(19L桶)',     'TRN-85W140-19', 'balde',  'Bodega 1', 195, 25,   790],
    ['Aceite Transmisión 85W-140 GL-5 (Tambor 208L)',           '85W-140 GL-5重负荷齿轮油(208L)',      'TRN-85W140-208','unidad', 'Bodega 1',  14,  4,  8450],
    ['Aceite Transmisión 80W-90 GL-5 (Balde 19L)',              '80W-90 GL-5双曲线齿轮油(19L)',        'TRN-80W90-19',  'balde',  'Bodega 1', 150, 20,   760],
    ['Aceite Transmisión 80W-90 GL-5 (Tambor 208L)',            '80W-90 GL-5齿轮油(208L)',             'TRN-80W90-208', 'unidad', 'Bodega 1',  11,  3,  8120],
    ['Aceite Caja FAST/ZF Sintético 75W-90 GL-4/5 (19L)',       '法士特/采埃孚75W-90合成变速箱油',     'TRN-75W90-19',  'balde',  'Bodega 1',  44, 10,  1240],
    ['Aceite Transmisión Powershift TO-4 SAE 30 (Balde 19L)',   'TO-4动力换挡传动油SAE 30(19L)',       'TRN-TO4-30',    'balde',  'Bodega 1',  95, 15,   880],
    ['Aceite Mando Final / Diferencial TO-4 SAE 50 (19L)',      'TO-4终传动及差速器油SAE 50(19L)',     'TRN-TO4-50',    'balde',  'Bodega 1',  78, 15,   910],
    ['Aceite Hidráulico-Transmisión TO-4 SAE 10W (Balde 19L)',  'TO-4 SAE 10W液力传动油(19L)',         'TRN-TO4-10W',   'balde',  'Bodega 1',  62, 12,   865],
    ['Aceite Eje Húmedo / Frenos Sumergidos UTTO (19L)',        '湿式制动车桥专用油UTTO(19L)',         'TRN-UTTO-19',   'balde',  'Bodega 1',  48, 10,   920],
    ['Fluido Transmisión Automática ATF Dexron III (19L)',      'ATF Dexron III自动变速箱油(19L)',     'TRN-ATF3-19',   'balde',  'Bodega 1',  38,  8,   940],
    ['Fluido Transmisión Automática ATF Dexron III (1 Litro)',  'ATF Dexron III自动变速箱油(1L)',      'TRN-ATF3-1L',   'litro',  'Bodega 1', 160, 30,    58],
    ['Aceite Caja Transferencia 85W-90 LSD Antideslizante',     '85W-90防滑差速器齿轮油LSD(19L)',      'TRN-LSD8590',   'balde',  'Bodega 1',   5, 10,  1020], // Stock bajo
    ['Aceite Mando Final Sintético 75W-140 GL-5 (Balde 19L)',   '75W-140 GL-5全合成重载齿轮油',        'TRN-75W140',    'balde',  'Bodega 1',   0,  6,  1390], // Sin stock

    // Grasas Lubricantes Especiales (11 ítems)
    ['Grasa Compleja de Litio EP-2 con 3% MoS2 (Balde 16kg)',   '3%二硫化钼极压锂基脂EP-2(16kg桶)',    'GRS-MOS2-16',   'balde',  'Estante H', 130, 20,   740],
    ['Grasa Compleja de Litio EP-2 con MoS2 (Tambor 180kg)',    '二硫化钼极压锂基脂EP-2(180kg桶)',     'GRS-MOS2-180',  'unidad', 'Bodega 1',   8,  2,  7950],
    ['Grasa Compleja de Litio EP-2 Azul Alta Temp (Balde 16kg)','耐高温蓝色复合锂基润滑脂EP-2(16kg)',  'GRS-AZUL-16',   'balde',  'Estante H',  94, 15,   710],
    ['Grasa Multipropósito de Litio EP-2 (Cartucho 400g)',      'EP-2通用锂基黄油管400g',              'GRS-EP2-400G',  'pieza',  'Estante H', 290, 50,    34],
    ['Grasa con Bisulfuro Molibdeno EP-2 (Cartucho 400g)',      '二硫化钼重负荷黄油管400g',            'GRS-MOS2-400G', 'pieza',  'Estante H', 210, 40,    42],
    ['Grasa Semifluida EP-00 para Engranajes Centralizados',    '集中润滑系统专用EP-00半流体脂(16kg)', 'GRS-EP00-16',   'balde',  'Estante H',  32,  8,   760],
    ['Grasa Sulfonato de Calcio Resistente al Agua (16kg)',     '防水磺酸钙基极压润滑脂(16kg)',        'GRS-CALC-16',   'balde',  'Estante H',  26,  6,   890],
    ['Grasa Pasta de Cobre para Martillo Hidráulico (400g)',    '液压破碎锤专用耐高温铜基润滑膏',      'GRS-CU-400G',   'pieza',  'Estante H',  68, 15,    78],
    ['Grasa Alta Temperatura Poliurea Rodamientos (16kg)',      '高温聚脲轴承润滑脂(16kg)',            'GRS-POLI-16',   'balde',  'Estante H',  18,  5,   980],
    ['Grasa Quinta Rueda / Corona de Giro Grafito (16kg)',      '回转支承及鞍座石墨重负荷脂(16kg)',    'GRS-GRAF-16',   'balde',  'Estante H',   3,  6,   720], // Stock bajo
    ['Grasa Dieléctrica Siliconada para Conectores 24V',        '24V电气接点防水硅脂(250g)',           'GRS-DIEL-250',  'pieza',  'Estante H',   0,  8,    95], // Sin stock

    // Refrigerantes, Fluidos de Freno, AdBlue y Aditivos Lubricantes (12 ítems)
    ['Refrigerante Anticorrosivo 50/50 ELC Rojo (Balde 19L)',   '长效50/50红色防冻冷却液ELC(19L)',     'FLU-ELC50-19',  'balde',  'Bodega 1', 145, 20,   520],
    ['Refrigerante Anticorrosivo 50/50 ELC (Tambor 208L)',      '长效50/50防冻冷却液ELC(208L)',        'FLU-ELC50-208', 'unidad', 'Bodega 1',   9,  3,  5350],
    ['Refrigerante Concentrado Puro ELC -40°C (Balde 19L)',     '-40℃纯浓缩长效防冻液(19L)',           'FLU-ELC100-19', 'balde',  'Bodega 1',  52, 10,   780],
    ['Refrigerante Verde Glicol 50/50 Flota (Galón 4L)',        '绿色乙二醇50/50防冻液(4L)',           'FLU-VRD50-4L',  'litro',  'Bodega 1', 124, 25,   115],
    ['Líquido de Frenos Sintético DOT 4 (Botella 1L)',          'DOT 4合成刹车油(1L)',                 'FLU-DOT4-1L',   'litro',  'Estante H',  92, 20,    68],
    ['Líquido de Frenos DOT 4 Alta Temp. (Envase 500ml)',       '耐高温DOT 4制动液(500ml)',            'FLU-DOT4-500',  'pieza',  'Estante H',  76, 18,    38],
    ['Solución Urea Automotriz AdBlue / DEF (Bidón 20L)',       '车用尿素溶液AdBlue/DEF(20L)',         'FLU-DEF-20L',   'balde',  'Bodega 1',  88, 20,   240],
    ['Aditivo Limpiador de Inyectores Diésel 500ml',            '柴油共轨喷油嘴清洗添加剂500ml',       'FLU-INJ-500',   'pieza',  'Estante H',  84, 20,    75],
    ['Aditivo Mejorador de Cetano y Lubricidad Diésel 1L',      '柴油十六烷值及润滑改进剂1L',          'FLU-CET-1L',    'litro',  'Estante H',  46, 12,   118],
    ['Aditivo Estabilizador y Antigel Diésel Altura 1L',        '高原柴油防凝稳定添加剂1L',            'FLU-AGEL-1L',   'litro',  'Estante H',   4, 10,   125], // Stock bajo
    ['Aceite Penetrante Lubricante Aflojatodo 400ml',           '工业高效渗透润滑松锈剂400ml',         'FLU-PEN-400',   'pieza',  'Estante H', 115, 25,    48],
    ['Aceite Lubricante Neumático ISO 32 Herramientas (4L)',    '气动工具专用ISO 32润滑油(4L)',        'FLU-NEU32-4L',  'litro',  'Estante H',  24,  6,     0], // Sin precio
  ]

  for (let i = 0; i < lubricantesCatalogo.length; i++) {
    const [d, zh, mod, uni, ubi, st, min, pr] = lubricantesCatalogo[i]
    const precioFinal = i === 33 ? 0 : pr // 2 ítems sin precio en Lubricantes (total 6 sin precio en catálogo)
    pushItem({
      descripcion: d,
      descripcionZh: zh,
      modelo: mod,
      serie: `LUB-${String(i + 1).padStart(4, '0')}`,
      categoria: 'Lubricantes',
      empresa: EMPRESAS[i % EMPRESAS.length],
      unidad: uni,
      ubicacion: ubi,
      stock: st,
      stockMin: min,
      precio: precioFinal,
      notas: 'Lubricante o fluido técnico certificado para maquinaria pesada y equipos SAJAMA 4x4.',
    })
  }

  if (items.length !== 260) {
    throw new Error(`Error interno: se esperaban exactamente 260 ítems (195 Repuestos + 65 Lubricantes), pero se construyeron ${items.length}`)
  }

  // Perfil limpio de alertas (~14 sin stock, ~24 stock bajo, 6 sin precio)
  for (const idx of [52, 89, 134]) items[idx].stock = 0
  for (const idx of [41, 77, 118, 210]) items[idx].stock = Math.max(1, items[idx].stockMin - 1)

  return items
}

// ── Simulación cronológica de Kardex (60 asientos + 3 cierres + 4 conciliaciones) ──
function construirKardex4Capas(itemsFinalBase) {
  const estado = new Map()
  for (const it of itemsFinalBase) {
    estado.set(it.id, {
      ...it,
      stock: it.stock,
      costoPromedio: it.costoPromedio || it.precio || 0,
      totalSalidas: it.totalSalidas || 0,
    })
  }

  const repuestosActivos = itemsFinalBase.filter(i => i.categoria === 'Repuestos' && i.stock >= 10 && i.precio > 0)
  const lubricantesActivos = itemsFinalBase.filter(i => i.categoria === 'Lubricantes' && i.stock >= 10 && i.precio > 0)
  const pickRep = (n) => repuestosActivos[n % repuestosActivos.length]
  const pickLub = (n) => lubricantesActivos[n % lubricantesActivos.length]
  const pickMix = (n) => (n % 3 === 0 ? pickLub(n) : pickRep(n))

  const movimientos = []
  const conciliaciones = []
  const cierres = []

  let movCounter = 0
  const aplicarMov = ({ itemId, tipoMovimiento, fecha, hora = '10:00:00', cantidad, costoUnitario, documentoRespaldo, numDocumento, usuarioResponsable, justificacion, contraAsientoDe = null }) => {
    const it = estado.get(itemId)
    const meta = TIPOS_META[tipoMovimiento]
    const cantNum = Math.abs(Number(cantidad))
    const stockAnterior = it.stock
    const costoAnterior = it.costoPromedio
    const saldoMonetarioAnterior = Number((stockAnterior * costoAnterior).toFixed(2))
    const costoUnitNum = costoUnitario !== undefined ? Number(costoUnitario) : costoAnterior
    const costoTotalMovimiento = Number((cantNum * costoUnitNum).toFixed(2))

    let deltaStock = 0
    if (meta.signo === 1) deltaStock = cantNum
    else if (meta.signo === -1) deltaStock = -Math.min(cantNum, stockAnterior)

    const stockPosterior = Math.max(0, stockAnterior + deltaStock)
    let nuevoCPP = costoAnterior
    if (tipoMovimiento === 'ENTRADA_COMPRA' && stockPosterior > 0) {
      nuevoCPP = Number(((saldoMonetarioAnterior + cantNum * costoUnitNum) / stockPosterior).toFixed(4))
    } else if (costoAnterior === 0 && costoUnitNum > 0) {
      nuevoCPP = costoUnitNum
    }
    const saldoMonetarioPosterior = Number((stockPosterior * nuevoCPP).toFixed(2))

    it.stock = stockPosterior
    it.costoPromedio = nuevoCPP
    if (deltaStock < 0) it.totalSalidas += Math.abs(deltaStock)

    movCounter++
    const movId = `local-kdx-${String(movCounter).padStart(3, '0')}`
    const periodo = fecha.substring(0, 7)

    const docMov = {
      id: movId,
      itemId: it.id,
      codigo: it.codigo,
      descripcion: it.descripcion,
      descripcionZh: it.descripcionZh,
      categoria: it.categoria,
      tipoMovimiento,
      tipoLabel: meta.label,
      tipoOperacion: meta.tipo,
      fecha,
      fechaHora: `${fecha}T${hora}.000Z`,
      periodo,
      cantidad: cantNum,
      deltaStock,
      costoUnitario: costoUnitNum,
      costoTotalMovimiento,
      stockAnterior,
      stockPosterior,
      saldoMonetarioAnterior,
      saldoMonetarioPosterior,
      costoPromedioPonderado: nuevoCPP,
      documentoRespaldo,
      numDocumento,
      usuarioResponsable,
      justificacion,
      contraAsientoDe,
    }
    movimientos.push(docMov)
    return docMov
  }

  const generarCierre = ({ periodo, fechaCierre, cerradoPor, notas }) => {
    const movsPeriodo = movimientos.filter(m => m.periodo === periodo)
    let unidadesEntradas = 0, valorEntradasBs = 0, unidadesSalidas = 0, valorSalidasBs = 0
    for (const m of movsPeriodo) {
      if (m.deltaStock > 0) {
        unidadesEntradas += m.cantidad
        valorEntradasBs += m.costoTotalMovimiento
      } else if (m.deltaStock < 0) {
        unidadesSalidas += Math.abs(m.deltaStock)
        valorSalidasBs += m.costoTotalMovimiento
      }
    }

    const snapList = Array.from(estado.values()).map(i => {
      const cu = Number(i.costoPromedio || i.precio || 0)
      return {
        itemId: i.id,
        codigo: i.codigo,
        descripcion: i.descripcion,
        descripcionZh: i.descripcionZh,
        stock: i.stock,
        costoUnitario: Number(cu.toFixed(2)),
        valorTotal: Number((i.stock * cu).toFixed(2)),
      }
    })

    const unidadesFinales = snapList.reduce((a, i) => a + i.stock, 0)
    const valorFinalBs = Number(snapList.reduce((a, i) => a + i.valorTotal, 0).toFixed(2))
    const unidadesIniciales = Math.max(0, unidadesFinales - unidadesEntradas + unidadesSalidas)
    const valorInicialBs = Number(Math.max(0, valorFinalBs - valorEntradasBs + valorSalidasBs).toFixed(2))

    cierres.push({
      periodo,
      fechaCierre,
      cerradoPor,
      estado: 'Cerrado',
      cerrado: true,
      unidadesIniciales,
      unidadesEntradas,
      unidadesSalidas,
      unidadesFinales,
      valorInicialBs,
      valorEntradasBs: Number(valorEntradasBs.toFixed(2)),
      valorSalidasBs: Number(valorSalidasBs.toFixed(2)),
      valorFinalBs,
      totalMovimientos: movsPeriodo.length,
      totalItemsSnapshot: snapList.length,
      snapshotItems: snapList,
      notas,
    })
  }

  const registrarConciliacion = ({ id, fecha, auditorResponsable, ubicacionAlmacen, itemsSlice, deltasMap, aplicarAjustes, numActa }) => {
    const itemsProcesados = []
    let itemsConDiferencia = 0, totalDiferenciaUnidades = 0, totalImpactoEconomicoBs = 0

    for (const refItem of itemsSlice) {
      const live = estado.get(refItem.id)
      const stockTeorico = live.stock
      const delta = deltasMap[refItem.id] || 0
      const conteoFisico = Math.max(0, stockTeorico + delta)
      const dif = conteoFisico - stockTeorico
      const cu = Number(live.costoPromedio || live.precio || 0)
      const impacto = Number((dif * cu).toFixed(2))

      if (dif !== 0) itemsConDiferencia++
      totalDiferenciaUnidades += dif
      totalImpactoEconomicoBs = Number((totalImpactoEconomicoBs + impacto).toFixed(2))

      itemsProcesados.push({
        itemId: live.id,
        codigo: live.codigo,
        descripcion: live.descripcion,
        descripcionZh: live.descripcionZh,
        stockTeorico,
        conteoFisico,
        diferencia: dif,
        costoUnitario: Number(cu.toFixed(2)),
        impactoEconomicoBs: impacto,
        estado: dif === 0 ? 'Conforme' : dif > 0 ? 'Sobrante' : 'Faltante',
      })
    }

    conciliaciones.push({
      id,
      fecha,
      fechaHora: `${fecha}T16:30:00.000Z`,
      periodo: fecha.substring(0, 7),
      auditorResponsable,
      ubicacionAlmacen,
      totalItemsAuditados: itemsProcesados.length,
      itemsConDiferencia,
      totalDiferenciaUnidades,
      totalImpactoEconomicoBs,
      ajustesAplicados: aplicarAjustes,
      items: itemsProcesados,
    })

    if (aplicarAjustes) {
      let idxAdj = 0
      for (const it of itemsProcesados) {
        if (it.diferencia !== 0) {
          idxAdj++
          const esSobrante = it.diferencia > 0
          aplicarMov({
            itemId: it.itemId,
            tipoMovimiento: esSobrante ? 'AJUSTE_SOBRANTE' : 'AJUSTE_FALTANTE',
            fecha,
            hora: `17:0${idxAdj}:00`,
            cantidad: Math.abs(it.diferencia),
            costoUnitario: it.costoUnitario,
            documentoRespaldo: 'Acta de Conciliación Física',
            numDocumento: numActa,
            usuarioResponsable: auditorResponsable,
            justificacion: `Ajuste automático por conteo ciego en ${ubicacionAlmacen} (${esSobrante ? 'Sobrante' : 'Faltante'} de ${Math.abs(it.diferencia)} un.).`,
          })
        }
      }
    }
  }

  // ── PERIODO 2026-09 (13 ops + 3 ajustes Conciliación 01 = 16) ──
  const p09Ops = [
    [0,  'ENTRADA_COMPRA',        '2026-09-03', 20, 1.04, 'Factura de Compra',    'FAC-CN-0901', 'Lic. Mariana Torrez (Contabilidad)', 'Compra de aceite 15W-40 CI-4 y filtros XCMG XE215DA'],
    [1,  'ENTRADA_COMPRA',        '2026-09-05', 16, 1.02, 'Factura de Compra',    'FAC-CN-0902', 'Lic. Mariana Torrez (Contabilidad)', 'Importación repuestos OEM SINOTRUK HOWO 6x4'],
    [2,  'SALIDA_CONSUMO',        '2026-09-07',  4, 1.00, 'Orden de Salida',      'OS-000001',   'Carlos Mamani (Almacenero)',         'Consumo mantenimiento preventivo 250h excavadora MAQ-01'],
    [3,  'SALIDA_VENTA',          '2026-09-09',  5, 1.00, 'Factura de Venta',     'FV-2026-101', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa lubricantes hidráulicos a contratista Oruro'],
    [4,  'ENTRADA_COMPRA',        '2026-09-11', 15, 0.99, 'Orden de Entrada',     'OE-000001',   'Carlos Mamani (Almacenero)',         'Ingreso importación directa repuestos SDLG / SANY'],
    [5,  'SALIDA_CONSUMO',        '2026-09-13',  3, 1.00, 'Orden de Salida',      'OS-000002',   'Hugo Salinas (Taller Mecánico)',     'Cambio de filtros y sellos volqueta HOWO MAQ-02'],
    [6,  'TRANSFERENCIA_INTERNA', '2026-09-15',  8, 1.00, 'Guía de Transferencia','GT-09-001',   'Carlos Mamani (Almacenero)',         'Traslado lubricantes Bodega 1 El Alto a frente Oruro'],
    [7,  'SALIDA_VENTA',          '2026-09-17',  4, 1.00, 'Factura de Venta',     'FV-2026-104', 'Lic. Mariana Torrez (Contabilidad)', 'Despacho comercial repuestos cargadora SDLG L956F'],
    [8,  'ENTRADA_DEVOLUCION',    '2026-09-19',  2, 1.00, 'Orden de Entrada',     'OE-000002',   'Carlos Mamani (Almacenero)',         'Devolución de repuesto sin uso desde frente de obra'],
    [9,  'SALIDA_MERMA',          '2026-09-21',  2, 1.00, 'Acta de Merma / Daño', 'AM-2026-01',  'Lic. Mariana Torrez (Contabilidad)', 'Baja por envase de lubricante perforado en descarga'],
    [10, 'ENTRADA_COMPRA',        '2026-09-24', 22, 1.03, 'Factura de Compra',    'FAC-LP-0912', 'Lic. Mariana Torrez (Contabilidad)', 'Reposición local aceites hidráulicos HM 68 y AW 46'],
    [11, 'SALIDA_CONSUMO',        '2026-09-26',  5, 1.00, 'Orden de Salida',      'OS-000003',   'Hugo Salinas (Taller Mecánico)',     'Mantenimiento hidráulico retroexcavadora MAQ-06'],
    [12, 'SALIDA_VENTA',          '2026-09-28',  4, 1.00, 'Factura de Venta',     'FV-2026-109', 'Lic. Mariana Torrez (Contabilidad)', 'Venta mostrador filtros y grasas EP-2 MoS2'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p09Ops) {
    const it = pickMix(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  const conc01Items = repuestosActivos.slice(10, 35)
  registrarConciliacion({
    id: 'local-conc-01',
    fecha: '2026-09-29',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Almacén Central — Estantes A y B (Repuestos Maquinaria)',
    itemsSlice: conc01Items,
    deltasMap: { [conc01Items[1].id]: 2, [conc01Items[7].id]: -1, [conc01Items[14].id]: 1 },
    aplicarAjustes: true,
    numActa: 'ACTA-CONC-0929',
  })
  generarCierre({
    periodo: '2026-09',
    fechaCierre: '2026-09-30 18:45:00',
    cerradoPor: 'Lic. Mariana Torrez (Contabilidad)',
    notas: 'Cierre contable septiembre 2026 (260 ítems Repuestos y Lubricantes) consolidado con ACTA-CONC-0929.',
  })

  // ── PERIODO 2026-10 (14 ops + 2 ajustes Conciliación 02 = 16) ──
  const p10Ops = [
    [13, 'ENTRADA_COMPRA',        '2026-10-02', 24, 1.05, 'Factura de Compra',    'FAC-CN-1001', 'Lic. Mariana Torrez (Contabilidad)', 'Importación repuestos SANY SY365H (MAQ-04) y SHACMAN (MAQ-05)'],
    [14, 'SALIDA_CONSUMO',        '2026-10-04',  5, 1.00, 'Orden de Salida',      'OS-000005',   'Hugo Salinas (Taller Mecánico)',     'Servicio 500h volqueta SHACMAN F3000 MAQ-05'],
    [15, 'SALIDA_VENTA',          '2026-10-06',  6, 1.00, 'Factura de Venta',     'FV-2026-118', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de lote aceites de transmisión 85W-140 a cliente Potosí'],
    [16, 'ENTRADA_COMPRA',        '2026-10-09', 26, 0.99, 'Orden de Entrada',     'OE-000004',   'Carlos Mamani (Almacenero)',         'Reposición stock aceites hidráulicos y filtros piloto'],
    [17, 'SALIDA_CONSUMO',        '2026-10-12',  4, 1.00, 'Orden de Salida',      'OS-000006',   'Carlos Mamani (Almacenero)',         'Despacho de grasas EP-2 y mangueras 4SH para frente minero'],
    [18, 'ENTRADA_DEVOLUCION',    '2026-10-14',  2, 1.00, 'Orden de Entrada',     'OE-000005',   'Carlos Mamani (Almacenero)',         'Devolución de filtros y sellos sobrantes de taller'],
    [19, 'SALIDA_VENTA',          '2026-10-16',  4, 1.00, 'Factura de Venta',     'FV-2026-124', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa repuestos LIUGONG 856H'],
    [20, 'SALIDA_MERMA',          '2026-10-18',  1, 1.00, 'Acta de Merma / Daño', 'AM-2026-02',  'Lic. Mariana Torrez (Contabilidad)', 'Descarte de manguera dañada en maniobra de estiba'],
    [21, 'CONTRA_ASIENTO',        '2026-10-19',  1, 1.00, 'Acta de Conciliación', 'CA-2026-10',  'Lic. Mariana Torrez (Contabilidad)', 'Contra-asiento de reclasificación documental de centro de costo'],
    [22, 'ENTRADA_COMPRA',        '2026-10-21', 20, 1.02, 'Factura de Compra',    'FAC-LP-1021', 'Lic. Mariana Torrez (Contabilidad)', 'Compra local refrigerantes ELC 50/50 y líquido DOT 4'],
    [23, 'SALIDA_CONSUMO',        '2026-10-23',  5, 1.00, 'Orden de Salida',      'OS-000008',   'Hugo Salinas (Taller Mecánico)',     'Cambio de uñas y pasadores excavadora XCMG MAQ-01'],
    [24, 'TRANSFERENCIA_INTERNA', '2026-10-25',  8, 1.00, 'Guía de Transferencia','GT-10-004',   'Carlos Mamani (Almacenero)',         'Traslado preventivo de lubricantes a sucursal Santa Cruz'],
    [25, 'SALIDA_VENTA',          '2026-10-27',  5, 1.00, 'Factura de Venta',     'FV-2026-132', 'Lic. Mariana Torrez (Contabilidad)', 'Despacho comercial repuestos OEM Constructora Andina'],
    [26, 'ENTRADA_COMPRA',        '2026-10-28', 18, 1.01, 'Orden de Entrada',     'OE-000006',   'Carlos Mamani (Almacenero)',         'Ingreso repuestos motoniveladora XCMG GR1805 MAQ-08'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p10Ops) {
    const it = pickMix(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  const conc02Items = lubricantesActivos.slice(0, 20)
  registrarConciliacion({
    id: 'local-conc-02',
    fecha: '2026-10-30',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Bodega 1 — Lubricantes, Aceites Hidráulicos y Grasas',
    itemsSlice: conc02Items,
    deltasMap: { [conc02Items[2].id]: -2, [conc02Items[9].id]: 3 },
    aplicarAjustes: true,
    numActa: 'ACTA-CONC-1030',
  })
  generarCierre({
    periodo: '2026-10',
    fechaCierre: '2026-10-31 19:10:00',
    cerradoPor: 'Lic. Mariana Torrez (Contabilidad)',
    notas: 'Cierre contable octubre 2026 bloqueado. Incluye conciliación Bodega 1 Lubricantes (ACTA-CONC-1030).',
  })

  // ── PERIODO 2026-11 (16 ops + Conciliación 03 100% Conforme) ──
  const p11Ops = [
    [27, 'ENTRADA_COMPRA',        '2026-11-02', 24, 1.03, 'Factura de Compra',    'FAC-CN-1102', 'Lic. Mariana Torrez (Contabilidad)', 'Importación repuestos rodillo LONKING y HOWO TX MAQ-10'],
    [28, 'SALIDA_CONSUMO',        '2026-11-04',  5, 1.00, 'Orden de Salida',      'OS-000010',   'Hugo Salinas (Taller Mecánico)',     'Servicio preventivo volqueta HOWO TX MAQ-10'],
    [29, 'SALIDA_VENTA',          '2026-11-06',  4, 1.00, 'Factura de Venta',     'FV-2026-141', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de mangueras hidráulicas y sensores 24V'],
    [30, 'ENTRADA_COMPRA',        '2026-11-08', 30, 1.01, 'Orden de Entrada',     'OE-000008',   'Carlos Mamani (Almacenero)',         'Reposición aceites TO-4 SAE 30 / SAE 50 y grasas MoS2'],
    [31, 'SALIDA_CONSUMO',        '2026-11-10',  6, 1.00, 'Orden de Salida',      'OS-000011',   'Carlos Mamani (Almacenero)',         'Entrega de filtros y lubricantes a frente Oruro'],
    [32, 'SALIDA_VENTA',          '2026-11-12',  4, 1.00, 'Factura de Venta',     'FV-2026-148', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa kits de sellos hidráulicos'],
    [33, 'ENTRADA_COMPRA',        '2026-11-14', 20, 1.04, 'Factura de Compra',    'FAC-CN-1114', 'Lic. Mariana Torrez (Contabilidad)', 'Compra de repuestos cargadora LIUGONG 856H MAX MAQ-11'],
    [34, 'TRANSFERENCIA_INTERNA', '2026-11-16',  6, 1.00, 'Guía de Transferencia','GT-11-002',   'Carlos Mamani (Almacenero)',         'Envío de repuestos a taller de campo Potosí'],
    [35, 'SALIDA_CONSUMO',        '2026-11-18',  4, 1.00, 'Orden de Salida',      'OS-000012',   'Hugo Salinas (Taller Mecánico)',     'Alistamiento pre-despacho cargadora MAQ-11'],
    [36, 'ENTRADA_DEVOLUCION',    '2026-11-20',  2, 1.00, 'Orden de Entrada',     'OE-000009',   'Carlos Mamani (Almacenero)',         'Retorno de baldes de refrigerante sobrantes de campaña'],
    [37, 'SALIDA_MERMA',          '2026-11-21',  1, 1.00, 'Acta de Merma / Daño', 'AM-2026-03',  'Lic. Mariana Torrez (Contabilidad)', 'Baja por vencimiento de aditivo diésel'],
    [38, 'SALIDA_VENTA',          '2026-11-23',  5, 1.00, 'Factura de Venta',     'FV-2026-156', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de lubricantes y filtros a flota externa'],
    [39, 'ENTRADA_COMPRA',        '2026-11-25', 22, 1.02, 'Factura de Compra',    'FAC-LP-1125', 'Lic. Mariana Torrez (Contabilidad)', 'Compra local aceites 15W-40 CK-4 y AdBlue DEF'],
    [40, 'SALIDA_CONSUMO',        '2026-11-26',  4, 1.00, 'Orden de Salida',      'OS-000014',   'Hugo Salinas (Taller Mecánico)',     'Mantenimiento general tractor oruga SHANTUI MAQ-07'],
    [41, 'SALIDA_VENTA',          '2026-11-27',  3, 1.00, 'Factura de Venta',     'FV-2026-162', 'Lic. Mariana Torrez (Contabilidad)', 'Facturación directa repuestos eléctricos 24V'],
    [42, 'ENTRADA_COMPRA',        '2026-11-29', 18, 0.99, 'Orden de Entrada',     'OE-000010',   'Carlos Mamani (Almacenero)',         'Ingreso final de mes repuestos hidráulicos y grasas'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p11Ops) {
    const it = pickMix(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  const conc03Items = repuestosActivos.slice(40, 60)
  registrarConciliacion({
    id: 'local-conc-03',
    fecha: '2026-11-28',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Estante E y F — Tren de Rodaje, Frenos y Sistema Eléctrico',
    itemsSlice: conc03Items,
    deltasMap: {},
    aplicarAjustes: false,
    numActa: 'ACTA-CONC-1128',
  })
  generarCierre({
    periodo: '2026-11',
    fechaCierre: '2026-11-30 18:30:00',
    cerradoPor: 'Lic. Mariana Torrez (Contabilidad)',
    notas: 'Cierre contable noviembre 2026 auditado al 100 %. Conteo ciego Estantes E y F sin desviaciones (ACTA-CONC-1128).',
  })

  // ── PERIODO 2026-12 (MES ABIERTO — 12 movimientos + Conciliación 04 Solo Informe) ──
  const p12Ops = [
    [43, 'ENTRADA_COMPRA',        '2026-12-02', 24, 1.03, 'Factura de Compra',    'FAC-CN-1202', 'Lic. Mariana Torrez (Contabilidad)', 'Ingreso diciembre filtros y repuestos XCMG / HOWO'],
    [44, 'SALIDA_CONSUMO',        '2026-12-03',  4, 1.00, 'Orden de Salida',      'OS-000015',   'Hugo Salinas (Taller Mecánico)',     'Consumo taller mantenimiento excavadora XCMG MAQ-01'],
    [45, 'SALIDA_VENTA',          '2026-12-04',  5, 1.00, 'Factura de Venta',     'FV-2026-171', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de aceites 15W-40 y filtros a cliente Cochabamba'],
    [46, 'ENTRADA_COMPRA',        '2026-12-05', 22, 1.01, 'Orden de Entrada',     'OE-000011',   'Carlos Mamani (Almacenero)',         'Reposición stock grasas MoS2 y aceites hidráulicos'],
    [47, 'SALIDA_CONSUMO',        '2026-12-06',  3, 1.00, 'Orden de Salida',      'OS-000016',   'Hugo Salinas (Taller Mecánico)',     'Mantenimiento generador Weichai 100 kVA EQ-01'],
    [48, 'TRANSFERENCIA_INTERNA', '2026-12-07',  5, 1.00, 'Guía de Transferencia','GT-12-001',   'Carlos Mamani (Almacenero)',         'Transferencia de lubricantes a cuadrilla Carretera Oruro'],
    [49, 'SALIDA_VENTA',          '2026-12-08',  4, 1.00, 'Factura de Venta',     'FV-2026-178', 'Lic. Mariana Torrez (Contabilidad)', 'Despacho comercial repuestos SDLG y LIUGONG'],
    [50, 'ENTRADA_DEVOLUCION',    '2026-12-09',  2, 1.00, 'Orden de Entrada',     'OE-000012',   'Carlos Mamani (Almacenero)',         'Devolución de taller por sobrante de orden OS-000015'],
    [51, 'SALIDA_CONSUMO',        '2026-12-10',  4, 1.00, 'Orden de Salida',      'OS-000017',   'Hugo Salinas (Taller Mecánico)',     'Cambio de aceites y filtros volqueta SHACMAN MAQ-05'],
    [52, 'ENTRADA_COMPRA',        '2026-12-11', 20, 1.02, 'Factura de Compra',    'FAC-LP-1211', 'Lic. Mariana Torrez (Contabilidad)', 'Reposición rápida refrigerantes y aditivos diésel'],
    [53, 'SALIDA_VENTA',          '2026-12-12',  3, 1.00, 'Factura de Venta',     'FV-2026-184', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa repuestos OEM a cliente minero Oruro'],
    [54, 'SALIDA_CONSUMO',        '2026-12-13',  3, 1.00, 'Orden de Salida',      'OS-000018',   'Hugo Salinas (Taller Mecánico)',     'Inspección hidráulica y lubricación previa a entrega'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p12Ops) {
    const it = pickMix(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  const conc04Items = [...repuestosActivos.slice(60, 72), ...lubricantesActivos.slice(20, 30)]
  registrarConciliacion({
    id: 'local-conc-04',
    fecha: '2026-12-12',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Estantes C, D y H — Repuestos Flota y Lubricantes',
    itemsSlice: conc04Items,
    deltasMap: { [conc04Items[3].id]: -1, [conc04Items[14].id]: 2 },
    aplicarAjustes: false,
    numActa: 'ACTA-CONC-1212',
  })

  return {
    itemsFinales: Array.from(estado.values()),
    movimientos,
    cierres,
    conciliaciones,
  }
}

// ── 12 Órdenes de Entrada (3 fuentes) y 18 Órdenes de Salida (4 destinos) ──
function construirOrdenes(itemsFinales) {
  const repuestos = itemsFinales.filter(i => i.categoria === 'Repuestos' && i.precio > 0 && i.stock > 0)
  const lubricantes = itemsFinales.filter(i => i.categoria === 'Lubricantes' && i.precio > 0 && i.stock > 0)
  const makeFilas = (specs) => specs.map(([tipo, idx, cantidad]) => {
    const src = tipo === 'L' ? lubricantes : repuestos
    const it = src[idx % src.length]
    const precioUnitario = it.precio || 0
    return {
      itemId: it.id,
      descZh: it.descripcionZh,
      descEs: it.descripcion,
      modelo: it.modelo,
      serie: it.serie,
      unidad: (it.unidad || 'PIEZA').toUpperCase(),
      cantidad,
      precioUnitario,
      precioTotal: Number((cantidad * precioUnitario).toFixed(2)),
      nota: `Almacén · ${it.categoria}`,
    }
  })

  const entradasSpec = [
    ['2026-09-04', 'importacion', 'XCMG Export China (Qingdao · BL COSU6391842101)',            [['R',0,10], ['R',1,12], ['R',6,8]]],
    ['2026-09-19', 'devolucion',  'Frente Obra Carretera Oruro (Retorno Almacén)',               [['R',12,2], ['L',4,3]]],
    ['2026-09-25', 'compra',      'Lubricantes del Sur S.R.L. — La Paz',                         [['L',0,25], ['L',16,20], ['L',29,15]]],
    ['2026-10-08', 'importacion', 'SINOTRUK HOWO Group (Tianjin · BL COSU6391842102)',           [['R',22,12], ['R',25,14], ['R',30,8]]],
    ['2026-10-14', 'devolucion',  'Taller Central El Alto (Sobrante Mantenimiento)',             [['R',18,2], ['L',18,2]]],
    ['2026-10-22', 'compra',      'Distribuidora Industrial de Lubricantes Bolivia S.A.',        [['L',3,18], ['L',34,15], ['L',42,20]]],
    ['2026-11-03', 'importacion', 'SANY Heavy Machinery (Shanghai · BL COSU6391842104)',         [['R',60,10], ['R',63,12], ['R',66,8]]],
    ['2026-11-09', 'compra',      'PetroLub Andina S.R.L. — Santa Cruz',                         [['L',1,6], ['L',17,6], ['L',50,24]]],
    ['2026-11-15', 'importacion', 'Guangxi LIUGONG Machinery (Ningbo · BL COSU6391842106)',      [['R',100,10], ['R',104,8], ['R',108,6]]],
    ['2026-11-24', 'compra',      'Importadora Hidráulica y Lubricantes El Alto',                [['L',20,16], ['L',35,14], ['R',140,12]]],
    ['2026-12-02', 'importacion', 'SHANTUI Construction Machinery (Qingdao · BL COSU6391842107)',[['R',120,8], ['R',124,10], ['R',150,6]]],
    ['2026-12-09', 'compra',      'Surtidor y Lubricantes Senkata S.R.L.',                       [['L',0,22], ['L',16,18], ['L',52,15]]],
  ]

  const ordenesEntrada = entradasSpec.map(([fecha, fuente, proveedor, fSpecs], i) => {
    const numSolicitud = `OE-${String(i + 1).padStart(6, '0')}`
    const filas = makeFilas(fSpecs)
    const totalCantidad = filas.reduce((a, f) => a + f.cantidad, 0)
    const montoTotal = Number(filas.reduce((a, f) => a + f.precioTotal, 0).toFixed(2))
    return {
      id: `local-oe-${String(i + 1).padStart(2, '0')}`,
      tipo: 'entrada',
      numSolicitud,
      fecha,
      fuente,
      proveedor,
      recibidoPor: 'Carlos Mamani (Almacenero)',
      filas,
      totalCantidad,
      montoTotal,
      estado: 'emitida',
      firmas: {
        firmaSolicitante: 'Carlos Mamani',
        aprobadoGerencia: 'Lic. Valeria Mendoza',
        entregadoPor: proveedor.split('(')[0].trim(),
        recibidoPor: 'Carlos Mamani',
        observaciones: `Ingreso repuestos/lubricantes por fuente: ${fuente}`,
      },
      creadoPor: 'Carlos Mamani (Almacenero)',
      actualizadoPor: 'Carlos Mamani (Almacenero)',
    }
  })

  const salidasSpec = [
    ['2026-09-07', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [['R',2,4],  ['L',0,6]]],
    ['2026-09-10', 'Ventas',     'Ejecutivo Ventas La Paz',            'emitida',   [['R',15,5], ['L',16,4]]],
    ['2026-09-14', 'Transporte', 'Marco Antonio Apaza (Flota HOWO)',   'emitida',   [['L',0,8],  ['L',29,4], ['R',24,4]]],
    ['2026-09-21', 'Bajas',      'Lic. Mariana Torrez (Contabilidad)', 'emitida',   [['L',44,2]]],
    ['2026-09-26', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [['R',32,3], ['L',16,5]]],
    ['2026-10-04', 'Transporte', 'Edwin Ticona Lima (SHACMAN 8x4)',    'emitida',   [['L',3,6],  ['R',80,4]]],
    ['2026-10-07', 'Ventas',     'Ejecutivo Ventas Oruro',             'emitida',   [['R',44,4], ['L',42,6]]],
    ['2026-10-13', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [['R',64,3], ['L',18,4]]],
    ['2026-10-18', 'Bajas',      'Lic. Mariana Torrez (Contabilidad)', 'emitida',   [['R',72,1]]],
    ['2026-10-24', 'Transporte', 'Pedro Pablo Vargas (HOWO TX)',       'emitida',   [['L',29,6], ['L',50,5], ['R',26,3]]],
    ['2026-11-04', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [['R',102,4],['L',34,4]]],
    ['2026-11-08', 'Ventas',     'Ejecutivo Ventas Santa Cruz',        'emitida',   [['R',112,4],['L',16,6]]],
    ['2026-11-15', 'Transporte', 'Juan Carlos Choque (Frente Oruro)',  'emitida',   [['L',0,10], ['L',42,8]]],
    ['2026-11-22', 'Ventas',     'Ejecutivo Ventas Potosí',            'emitida',   [['R',130,3],['L',35,5]]],
    ['2026-12-03', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [['R',4,4],  ['L',16,5]]],
    ['2026-12-08', 'Transporte', 'Marco Antonio Apaza (Flota HOWO)',   'pendiente', [['L',0,8],  ['R',28,4]]],
    ['2026-12-11', 'Ventas',     'Ejecutivo Ventas La Paz',            'pendiente', [['R',50,4], ['L',20,3]]],
    ['2026-12-13', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'pendiente', [['R',145,3],['L',52,4]]],
  ]

  const ordenesSalida = salidasSpec.map(([fecha, unidadSolicitante, solicitante, estado, fSpecs], i) => {
    const numSolicitud = `OS-${String(i + 1).padStart(6, '0')}`
    const filas = makeFilas(fSpecs)
    const totalCantidad = filas.reduce((a, f) => a + f.cantidad, 0)
    const montoTotal = Number(filas.reduce((a, f) => a + f.precioTotal, 0).toFixed(2))
    return {
      id: `local-os-${String(i + 1).padStart(2, '0')}`,
      tipo: 'salida',
      numSolicitud,
      fecha,
      unidadSolicitante,
      solicitante,
      filas,
      totalCantidad,
      montoTotal,
      estado,
      firmas: {
        firmaSolicitante: solicitante,
        aprobadoJefeArea: 'Carlos Mamani',
        fechaJefeArea: fecha,
        aprobadoGerencia: estado === 'pendiente' ? '' : 'Lic. Valeria Mendoza',
        fechaGerencia: estado === 'pendiente' ? '' : fecha,
        entregadoPor: 'Carlos Mamani',
        recibidoPor: solicitante,
        observaciones: `Despacho repuestos/lubricantes destino: ${unidadSolicitante}`,
      },
      creadoPor: solicitante,
      actualizadoPor: 'Carlos Mamani (Almacenero)',
    }
  })

  return { ordenesEntrada, ordenesSalida }
}

async function main() {
  await preflightEmulators()

  const app = initializeApp({
    apiKey: 'demo-key',
    projectId: 'sajama-inventario',
    storageBucket: 'sajama-inventario-b5b17.firebasestorage.app',
  })
  const auth = getAuth(app)
  const db = getFirestore(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8090)

  await signInWithEmailAndPassword(auth, 'admin@sajama.com', 'admin123')

  // Verificar que exista el catálogo maestro de referencia (solo lectura)
  JSON.parse(fs.readFileSync(CATALOGO_PATH, 'utf8'))

  const itemsBase260 = construirCatalogo260SoloRepuestosYLubricantes()
  const { itemsFinales, movimientos, cierres, conciliaciones } = construirKardex4Capas(itemsBase260)
  const { ordenesEntrada, ordenesSalida } = construirOrdenes(itemsFinales)

  console.log('\n[KARDEX/INV] Limpiando colecciones locales (inventario, ordenes, kardex_movimientos, kardex_conciliaciones)...')
  for (const c of ['inventario', 'ordenes_entrada', 'ordenes_salida', 'kardex_movimientos', 'kardex_conciliaciones']) {
    const n = await clearCollectionBatched(db, c)
    console.log(`  - ${c}: ${n} registros previos eliminados (local)`)
  }

  console.log('\n[KARDEX/INV] Insertando 260 ítems en inventario (SOLO Repuestos y Lubricantes)...')
  {
    const batch = writeBatch(db)
    for (const it of itemsFinales) {
      const { id, ...data } = it
      batch.set(doc(db, 'inventario', id), {
        ...data,
        creadoPor: 'Administrador',
        creadoEn: Timestamp.fromDate(new Date('2026-09-01T08:00:00Z')),
        actualizadoPor: 'Lic. Mariana Torrez (Contabilidad)',
        actualizadoEn: serverTimestamp(),
      })
    }
    await batch.commit()
  }

  console.log('[KARDEX/INV] Insertando 12 órdenes de entrada, 18 órdenes de salida y contadores...')
  {
    const batch = writeBatch(db)
    for (const oe of ordenesEntrada) {
      const { id, ...data } = oe
      batch.set(doc(db, 'ordenes_entrada', id), {
        ...data,
        creadoEn: Timestamp.fromDate(new Date(`${oe.fecha}T10:00:00Z`)),
        actualizadoEn: serverTimestamp(),
      })
    }
    for (const os of ordenesSalida) {
      const { id, ...data } = os
      batch.set(doc(db, 'ordenes_salida', id), {
        ...data,
        creadoEn: Timestamp.fromDate(new Date(`${os.fecha}T15:00:00Z`)),
        actualizadoEn: serverTimestamp(),
      })
    }
    batch.set(doc(db, 'contadores', 'ordenEntrada'), { ultimo: ordenesEntrada.length })
    batch.set(doc(db, 'contadores', 'ordenSalida'), { ultimo: ordenesSalida.length })
    await batch.commit()
  }

  console.log(`[KARDEX/INV] Insertando ${movimientos.length} asientos en kardex_movimientos (Capa 2)...`)
  {
    const batch = writeBatch(db)
    for (const m of movimientos) {
      const { id, ...data } = m
      batch.set(doc(db, 'kardex_movimientos', id), {
        ...data,
        creadoEn: Timestamp.fromDate(new Date(m.fechaHora)),
      })
    }
    await batch.commit()
  }

  console.log(`[KARDEX/INV] Insertando ${cierres.length} cierres mensuales en kardex_cierres_mensuales (Capa 3)...`)
  for (const c of cierres) {
    await setDoc(doc(db, 'kardex_cierres_mensuales', c.periodo), {
      ...c,
      creadoEn: Timestamp.fromDate(new Date(`${c.periodo}-28T22:00:00Z`)),
    })
    console.log(`  OK Cierre ${c.periodo} [${c.estado}] | ${c.unidadesIniciales} + ${c.unidadesEntradas} - ${c.unidadesSalidas} = ${c.unidadesFinales} un. | ${c.valorFinalBs.toLocaleString()} Bs | Snapshot: ${c.totalItemsSnapshot} ítems`)
  }

  console.log(`[KARDEX/INV] Insertando ${conciliaciones.length} conciliaciones físicas en kardex_conciliaciones (Capa 4)...`)
  {
    const batch = writeBatch(db)
    for (const conc of conciliaciones) {
      const { id, ...data } = conc
      batch.set(doc(db, 'kardex_conciliaciones', id), {
        ...data,
        creadoEn: Timestamp.fromDate(new Date(conc.fechaHora)),
      })
    }
    await batch.commit()
  }

  const [sInv, sOe, sOs, sKdx, sCie, sCon] = await Promise.all([
    getDocs(collection(db, 'inventario')),
    getDocs(collection(db, 'ordenes_entrada')),
    getDocs(collection(db, 'ordenes_salida')),
    getDocs(collection(db, 'kardex_movimientos')),
    getDocs(collection(db, 'kardex_cierres_mensuales')),
    getDocs(collection(db, 'kardex_conciliaciones')),
  ])

  const invList = sInv.docs.map(d => d.data())
  const repCount = invList.filter(i => i.categoria === 'Repuestos').length
  const lubCount = invList.filter(i => i.categoria === 'Lubricantes').length
  const otrasCount = invList.length - repCount - lubCount
  const sinStock = invList.filter(i => !i.stock || i.stock === 0).length
  const stockBajo = invList.filter(i => i.stockMin && i.stock > 0 && i.stock <= i.stockMin).length
  const sinPrecio = invList.filter(i => !i.precio || i.precio === 0).length

  console.log('\n[VERIFICACIÓN LOCAL INVENTARIO / REPORTES / KARDEX 4 CAPAS]')
  console.log(`  - Inventario:            ${sInv.size} / 260 ítems (Repuestos=${repCount}, Lubricantes=${lubCount}, Otras=${otrasCount})`)
  console.log(`  - Alertas Inventario:    Sin stock=${sinStock} | Stock bajo=${stockBajo} | Sin precio=${sinPrecio}`)
  console.log(`  - Órdenes de Entrada:    ${sOe.size} / 12`)
  console.log(`  - Órdenes de Salida:     ${sOs.size} / 18`)
  console.log(`  - Kardex Capa 2 (Libro): ${sKdx.size} / 60 asientos CPP`)
  console.log(`  - Kardex Capa 3 (Cierre):${sCie.size} / 3 cierres (2026-09, 2026-10, 2026-11 cerrados; 2026-12 abierto)`)
  console.log(`  - Kardex Capa 4 (Audit): ${sCon.size} / 4 actas de conciliación física`)

  // Verificación RBAC + Period Locking con contabilidad@sajama.com
  await signInWithEmailAndPassword(auth, 'contabilidad@sajama.com', 'contabilidad123')
  const [cInv, cMov, cCie, cCon] = await Promise.all([
    getDocs(collection(db, 'inventario')),
    getDocs(collection(db, 'kardex_movimientos')),
    getDocs(collection(db, 'kardex_cierres_mensuales')),
    getDocs(collection(db, 'kardex_conciliaciones')),
  ])
  if (cInv.size !== 260 || cMov.size !== 60 || cCie.size < 3 || cCon.size !== 4) {
    throw new Error('contabilidad@sajama.com no pudo leer las 4 capas completas de Kardex.')
  }
  let bloqueoReapertura = false
  try {
    await updateDoc(doc(db, 'kardex_cierres_mensuales', '2026-11'), { estado: 'Abierto' })
  } catch (e) {
    if (e.code === 'permission-denied' || String(e.message).includes('PERMISSION_DENIED')) bloqueoReapertura = true
  }
  if (!bloqueoReapertura) throw new Error('FALLO Period Locking: contabilidad pudo reabrir 2026-11')
  console.log('  OK contabilidad@sajama.com lee las 4 capas de Kardex y respeta Period Locking (2026-11 bloqueado)')

  await signOut(auth)

  if (sInv.size !== 260 || repCount !== 195 || lubCount !== 65 || otrasCount !== 0) {
    throw new Error(`Fallo en verificación estricta Repuestos+Lubricantes: rep=${repCount}, lub=${lubCount}, otras=${otrasCount}`)
  }

  console.log('OK Carga local de 260 ítems (195 Repuestos + 65 Lubricantes), Órdenes y Kardex (4 capas) completada.')
  process.exit(0)
}

main().catch((err) => {
  console.error('ERROR en seed-local-inventario-kardex:', err.message || err)
  process.exit(1)
})
