import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import {
  getFirestore, connectFirestoreEmulator,
  collection, doc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, query, Timestamp, serverTimestamp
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

// ── Generación determinística de exactamente 260 ítems correlacionados ──
function construirCatalogo260(catalogoMaq) {
  const tc = Number(catalogoMaq.tipoCambio) || 12.58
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
      unidad: obj.unidad || 'unidad',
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

  // 1) MAQUINARIAS: 15 ítems (11 de catalogo-11-maquinarias.json + 4 implementos mayores)
  for (const m of catalogoMaq.maquinarias) {
    const precioBs = Math.round(m.precioUsd * tc)
    const despachada = m.estado === 'Despachado' || m.estado === 'Vendido'
    pushItem({
      descripcion: `${m.nombreEs} ${m.modelo}`,
      descripcionZh: `${m.nombreZh} ${m.modelo}`,
      modelo: m.modelo,
      serie: m.serie,
      categoria: 'Maquinarias',
      empresa: m.empresa,
      unidad: 'unidad',
      ubicacion: 'Piso',
      stock: despachada ? 0 : 1,
      stockMin: 1,
      totalSalidas: despachada ? 1 : 0,
      precio: precioBs,
      costoPromedio: precioBs,
      notas: `Activo importado (${m.codigo}) · Póliza/DIM: ${m.aduana.dimReferencia} · BL: ${m.aduana.blNo}`,
    })
  }

  const implementosPesados = [
    { d: 'Martillo Hidráulico Rompedor 140mm XCMG', zh: '徐工140mm液压破碎锤', mod: 'SB81-XE215', ser: 'IMP-XCMG-2026-01', emp: 'SAJAMA S.R.L.', st: 2, min: 1, pr: 68500 },
    { d: 'Balde Roquero Reforzado 1.8 m³ SANY', zh: '三一1.8方岩石加强斗', mod: 'BK-SY365R', ser: 'IMP-SANY-2026-02', emp: 'RUNXINCORP S.R.L.', st: 2, min: 1, pr: 44200 },
    { d: 'Ripper Trasero de 3 Uñas SHANTUI SD22', zh: '山推SD22三齿松土器总成', mod: 'RP-SD22-3T', ser: 'IMP-SHAN-2026-03', emp: 'GOLDEN SHIELD S.R.L.', st: 1, min: 1, pr: 52800 },
    { d: 'Cuchilla Niveladora Central 3.96m XCMG', zh: '徐工平地机3.96米铲刀总成', mod: 'BL-GR1805', ser: 'IMP-XCMG-2026-04', emp: 'GOLDEN SHIELD S.R.L.', st: 3, min: 1, pr: 19400 },
  ]
  for (const imp of implementosPesados) {
    pushItem({
      descripcion: imp.d,
      descripcionZh: imp.zh,
      modelo: imp.mod,
      serie: imp.ser,
      categoria: 'Maquinarias',
      empresa: imp.emp,
      unidad: 'unidad',
      ubicacion: 'Piso',
      stock: imp.st,
      stockMin: imp.min,
      precio: imp.pr,
      notas: 'Implemento pesado compatible con flota importada.',
    })
  }

  // 2) EQUIPOS: 25 ítems (10 de catalogo-11-maquinarias.json + 15 equipos de taller/campo)
  for (const eq of catalogoMaq.equipos) {
    const precioBs = Math.round(eq.precioUsd * tc)
    const egresado = eq.estado === 'Vendido' || eq.estado === 'Entregado'
    pushItem({
      descripcion: `${eq.nombreEs}`,
      descripcionZh: eq.nombreZh,
      modelo: eq.modelo,
      serie: eq.serie,
      categoria: 'Equipos',
      empresa: eq.empresa,
      unidad: 'unidad',
      ubicacion: 'Bodega 2',
      stock: egresado ? 0 : eq.cantidad,
      stockMin: 1,
      totalSalidas: egresado ? eq.cantidad : 0,
      precio: precioBs,
      costoPromedio: precioBs,
      notas: `Sincronizado con módulo Equipos (${eq.codigo}) · Póliza: ${eq.numPoliza}`,
    })
  }

  const equiposTaller = [
    ['Gato Hidráulico de Botella 50 Ton', '50吨液压千斤顶', 'GH-50T', 'EQT-50T-01', 8, 2, 1850],
    ['Engrasadora Neumática de Tambor 50L', '50升气动黄油机', 'EN-50L', 'EQT-ENG-02', 5, 2, 3400],
    ['Polipasto de Cadena Manual 5 Ton x 6m', '5吨手拉葫芦', 'PC-5T6M', 'EQT-POL-03', 6, 2, 2150],
    ['Hidrolavadora Industrial Alta Presión 300 Bar', '300巴工业高压清洗机', 'HL-300B', 'EQT-HID-04', 4, 1, 7900],
    ['Banco Probador de Inyectores Common Rail', '共轨喷油器试验台', 'CR-TEST800', 'EQT-CR-05', 2, 1, 14800],
    ['Compresor de Aire Estacionario 500L 10HP', '500升10马力空压机', 'CA-500L', 'EQT-CMP-06', 3, 1, 11200],
    ['Prensa Hidráulica de Taller 100 Ton', '100吨车间液压机', 'PH-100T', 'EQT-PRN-07', 2, 1, 16500],
    ['Cargador Arrancador de Baterías 12V/24V', '12V/24V重型充电机', 'CB-24V600', 'EQT-BAT-08', 7, 2, 2650],
    ['Motobomba Centrífuga Diésel 3 Pulgadas', '3寸柴油离心水泵', 'MB-3D80', 'EQT-MB-09', 9, 3, 3950],
    ['Martillo Demoledor Eléctrico 1700W', '1700W重型电镐', 'MD-65A', 'EQT-MDE-10', 6, 2, 2480],
    ['Taladro Magnético Industrial 50mm', '50mm工业磁力钻', 'TM-50PRO', 'EQT-TAL-11', 3, 1, 5600],
    ['Escáner de Diagnóstico Maquinaria Pesada 24V', '工程机械24V故障诊断仪', 'OBD-HD24', 'EQT-SCN-12', 2, 1, 12400],
    ['Balanza Electrónica de Gancho Grúa 10 Ton', '10吨电子吊钩秤', 'BG-10T', 'EQT-BAL-13', 4, 1, 3100],
    ['Cizalla Cortadora de Acero Eléctrica 32mm', '32mm电动钢筋切断机', 'GQ-40B', 'EQT-CIZ-14', 2, 2, 6800],
    ['Juego Llaves de Impacto Neumática 1 Pulgada', '1寸重型气动风炮套装', 'LI-1IN-HD', 'EQT-IMP-15', 10, 3, 2950],
  ]
  for (let i = 0; i < equiposTaller.length; i++) {
    const [d, zh, mod, ser, st, min, pr] = equiposTaller[i]
    pushItem({
      descripcion: d,
      descripcionZh: zh,
      modelo: mod,
      serie: ser,
      categoria: 'Equipos',
      empresa: EMPRESAS[i % EMPRESAS.length],
      unidad: 'unidad',
      ubicacion: i % 2 === 0 ? 'Bodega 2' : 'Estante G',
      stock: st,
      stockMin: min,
      precio: pr,
      notas: 'Equipo auxiliar de taller y mantenimiento de flota.',
    })
  }

  // 3) REPUESTOS: 130 ítems (repuestos reales específicos para las 8 marcas de la flota)
  const marcasFlota = [
    { marca: 'XCMG XE215DA',    zh: '徐工XE215DA',    pref: 'XCM', est: 'Estante A' },
    { marca: 'SINOTRUK HOWO',   zh: '中国重汽豪沃',   pref: 'HWO', est: 'Estante B' },
    { marca: 'SDLG L956F',      zh: '临工L956F',      pref: 'SDG', est: 'Estante C' },
    { marca: 'SANY SY365H',     zh: '三一SY365H',     pref: 'SNY', est: 'Estante A' },
    { marca: 'SHACMAN F3000',   zh: '陕汽德龙F3000',  pref: 'SHC', est: 'Estante B' },
    { marca: 'LIUGONG 856H',    zh: '柳工856H',       pref: 'LGG', est: 'Estante C' },
    { marca: 'SHANTUI SD22',    zh: '山推SD22',       pref: 'SHT', est: 'Estante D' },
    { marca: 'LONKING CDM514B', zh: '龙工CDM514B',    pref: 'LNK', est: 'Estante D' },
  ]

  const familiasRepuestos = [
    ['Filtro de combustible primario', '燃油粗滤清器', 'pieza', 240, 28, 8],
    ['Filtro de combustible secundario', '燃油精滤清器', 'pieza', 210, 32, 8],
    ['Filtro de aceite de motor', '发动机机油滤清器', 'pieza', 260, 40, 10],
    ['Filtro de aire primario', '空气主滤芯', 'pieza', 420, 22, 6],
    ['Filtro de aire secundario', '空气安全滤芯', 'pieza', 280, 24, 6],
    ['Filtro hidráulico de retorno', '液压回油滤芯', 'pieza', 490, 18, 5],
    ['Filtro hidráulico piloto', '先导液压滤芯', 'pieza', 310, 20, 6],
    ['Correa de ventilador reforzada', '加强型风扇皮带', 'unidad', 295, 16, 5],
    ['Kit de sellos cilindro hidráulico', '液压油缸修理包', 'juego', 860, 14, 4],
    ['Manguera hidráulica alta presión 4SH', '高压液压油管4SH', 'unidad', 740, 15, 4],
    ['Válvula solenoide proporcional 24V', '24V比例电磁阀', 'pieza', 1850, 9, 3],
    ['Sensor de presión de aceite/rail', '共轨油压传感器', 'pieza', 1120, 11, 3],
    ['Bomba de cebado de combustible', '输油手油泵', 'pieza', 680, 10, 3],
    ['Rodamiento cónico de eje/masa', '车桥圆锥滚子轴承', 'pieza', 590, 18, 5],
    ['Alternador 24V 70A Heavy Duty', '24V 70A重型发电机', 'unidad', 2650, 6, 2],
    ['Motor de arranque 24V reforzado', '24V加强起动马达', 'unidad', 3250, 5, 2],
  ]

  // 8 marcas * 16 familias = 128 repuestos + 2 repuestos adicionales de tren de rodaje = 130 exactos
  let repIdx = 0
  for (let mIdx = 0; mIdx < marcasFlota.length; mIdx++) {
    const mf = marcasFlota[mIdx]
    for (let fIdx = 0; fIdx < familiasRepuestos.length; fIdx++) {
      const [nomEs, nomZh, uni, basePrecio, baseStock, minStock] = familiasRepuestos[fIdx]
      repIdx++
      // Introducir variabilidad realista de stock (algunos sin stock, algunos stock bajo, 4 sin precio)
      let stock = baseStock + ((repIdx * 3) % 19)
      let precio = Math.round(basePrecio * (1 + (mIdx % 4) * 0.08))
      if (repIdx % 17 === 0) stock = 0                                   // Sin stock (~7)
      else if (repIdx % 9 === 0) stock = Math.max(1, minStock - 1)       // Stock bajo (~13)
      if (repIdx === 19 || repIdx === 57 || repIdx === 93 || repIdx === 121) precio = 0 // Sin precio (4)

      pushItem({
        descripcion: `${nomEs} ${mf.marca}`,
        descripcionZh: `${mf.zh}${nomZh}`,
        modelo: `${mf.pref}-${1000 + repIdx * 7}`,
        serie: `RP-${mf.pref}-${String(repIdx).padStart(4, '0')}`,
        categoria: 'Repuestos',
        empresa: EMPRESAS[(mIdx + fIdx) % EMPRESAS.length],
        unidad: uni,
        ubicacion: fIdx >= 10 ? 'Estante E' : mf.est,
        stock,
        stockMin: minStock,
        precio,
        notas: `Repuesto OEM compatible con ${mf.marca}.`,
      })
    }
  }

  // 2 repuestos adicionales para completar exactamente 130 en Repuestos
  const repExtra = [
    ['Uña de balde excavadora 9W8452RC con pasador', '挖掘机斗齿9W8452RC含销', '9W8452RC', 'RP-UNA-0129', 'pieza', 'Estante F', 165, 25, 195],
    ['Rodillo inferior de oruga doble pestaña', '履带支重轮双边', 'TR-215-LOW', 'RP-ORU-0130', 'unidad', 'Estante F', 12, 4, 2450],
  ]
  for (const [d, zh, mod, ser, uni, ubi, st, min, pr] of repExtra) {
    pushItem({
      descripcion: d, descripcionZh: zh, modelo: mod, serie: ser,
      categoria: 'Repuestos', empresa: 'SAJAMA S.R.L.',
      unidad: uni, ubicacion: ubi, stock: st, stockMin: min, precio: pr,
      notas: 'Repuesto de desgaste severo para movimiento de tierras.',
    })
  }

  // 4) MATERIALES: 45 ítems
  const materialesBase = [
    ['Plancha acero antiabrasivo Hardox 450 12mm', '耐磨钢板Hardox450 12mm', 'HX450-12', 'unidad', 4850, 14, 4],
    ['Plancha acero antiabrasivo Hardox 450 16mm', '耐磨钢板Hardox450 16mm', 'HX450-16', 'unidad', 6420, 10, 3],
    ['Plancha acero estructural A36 10mm', 'A36结构钢板10mm', 'A36-10', 'unidad', 2380, 18, 5],
    ['Electrodo AWS E7018 3.2mm (Caja 20kg)', 'E7018电焊条3.2mm(20公斤箱)', 'E7018-32', 'caja', 540, 48, 12],
    ['Electrodo AWS E7018 4.0mm (Caja 20kg)', 'E7018电焊条4.0mm(20公斤箱)', 'E7018-40', 'caja', 560, 36, 10],
    ['Electrodo AWS E6011 3.2mm (Caja 20kg)', 'E6011电焊条3.2mm(20公斤箱)', 'E6011-32', 'caja', 490, 42, 10],
    ['Electrodo revestimiento duro antidesgaste 4.0mm', '硬面堆焊耐磨焊条4.0mm', 'HF-600-40', 'caja', 890, 12, 4],
    ['Alambre soldadura MIG ER70S-6 1.2mm (Rollo 15kg)', 'MIG焊丝ER70S-6 1.2mm', 'MIG-12-15', 'rollo', 410, 26, 8],
    ['Perno de zapata de oruga M20x65 Grado 12.9', '履带板螺栓M20x65 12.9级', 'M20-65-129', 'pieza', 28, 320, 60],
    ['Perno de cuchilla arado 3/4"x3" con tuerca', '铲刀犁螺栓3/4x3含螺母', 'BLT-34-3', 'pieza', 34, 240, 50],
    ['Perno hexagonal estructural M16x60 Grado 10.9', '六角高强螺栓M16x60 10.9级', 'M16-60-109', 'pieza', 18, 410, 80],
    ['Perno hexagonal estructural M24x90 Grado 10.9', '六角高强螺栓M24x90 10.9级', 'M24-90-109', 'pieza', 42, 180, 40],
    ['Cable de acero galvanizado alma acero 16mm', '16mm钢芯镀锌钢丝绳', 'CA-16-6X37', 'metro', 65, 220, 50],
    ['Cable de acero galvanizado alma acero 22mm', '22mm钢芯镀锌钢丝绳', 'CA-22-6X37', 'metro', 105, 140, 40],
    ['Cadena de izaje acero aleado Grado 80 13mm', '80级13mm起重合金链条', 'G80-13MM', 'metro', 185, 85, 20],
    ['Eslinga plana de poliéster 10 Ton x 6m', '10吨6米聚酯吊装带', 'ESL-10T6M', 'unidad', 620, 16, 4],
    ['Grillete lira forjado de carga 12 Ton', '12吨锻造弓形卸扣', 'GRL-12T', 'pieza', 210, 28, 8],
    ['Tubería hidráulica sin costura 16x2.5mm', '16x2.5mm无缝液压钢管', 'TH-16-25', 'metro', 95, 90, 20],
    ['Tubería hidráulica sin costura 25x3.0mm', '25x3.0mm无缝液压钢管', 'TH-25-30', 'metro', 148, 60, 15],
    ['Barra cromada para vástago cilindro 60mm', '60mm液压油缸镀铬活塞杆', 'BC-60MM', 'metro', 690, 18, 5],
    ['Barra de bronce fosforado SAE 660 50mm', '50mm磷青铜棒SAE660', 'BR-660-50', 'metro', 780, 12, 4],
    ['Barra acero bonificado 4140 para pasadores 70mm', '70mm 4140调质销轴圆钢', 'A4140-70', 'metro', 620, 15, 4],
    ['Manguera hidráulica en rollo SAE 100R2 1/2"', '1/2寸高压液压胶管R2', 'R2-050', 'metro', 115, 150, 30],
    ['Manguera hidráulica en rollo SAE 100R12 3/4"', '3/4寸四层钢丝液压管R12', 'R12-075', 'metro', 210, 110, 25],
    ['Manguera hidráulica en rollo SAE 100R13 1"', '1寸超高压液压胶管R13', 'R13-100', 'metro', 320, 75, 20],
    ['Conector JIC hembra giratorio 3/4" acero', '3/4寸JIC液压接头', 'JIC-075-F', 'pieza', 58, 130, 30],
    ['Conector BSP macho 1/2" con o-ring', '1/2寸BSP外螺纹接头', 'BSP-050-M', 'pieza', 44, 145, 30],
    ['Abrazadera reforzada tipo T-Bolt 3"', '3寸重型T型卡箍', 'TB-03IN', 'pieza', 32, 95, 25],
    ['Disco de corte metal 9" x 2.0mm industrial', '9寸工业金属切割片', 'DC-9IN', 'pieza', 24, 210, 40],
    ['Disco de desbaste acero 7" x 6.4mm', '7寸金属打磨片', 'DD-7IN', 'pieza', 28, 175, 35],
    ['Disco flap zirconio grano 60 4.5"', '4.5寸锆刚玉百叶轮', 'DF-45-60', 'pieza', 19, 160, 30],
    ['Pintura epóxica anticorrosiva gris (Galón)', '环氧防锈底漆灰色', 'PE-GRIS', 'litro', 110, 44, 12],
    ['Esmalte poliuretano amarillo Caterpillar (Galón)', '聚氨酯工程黄面漆', 'EP-AMAR', 'litro', 135, 38, 10],
    ['Thinner acrílico industrial (Balde 20L)', '工业丙烯酸稀释剂20L', 'TH-20L', 'balde', 420, 15, 4],
    ['Cable eléctrico automotriz 12 AWG (Rollo 100m)', '12AWG汽车电线100米卷', 'CE-12AWG', 'rollo', 380, 14, 4],
    ['Cable eléctrico batería 2/0 AWG cobre', '2/0AWG纯铜电瓶线', 'CE-20AWG', 'metro', 92, 65, 15],
    ['Bornes de batería bronce servicio pesado', '重型纯铜电瓶桩头', 'BB-HD-24', 'par', 68, 45, 12],
    ['Tubo termocontraíble surtido industrial (Caja)', '工业热缩管套装', 'TC-MIX', 'caja', 145, 22, 6],
    ['Empaquetadura plana de grafito reforzado 2mm', '2mm增强石墨垫片板', 'EG-2MM', 'unidad', 290, 14, 4],
    ['Silicona formadora de juntas alta temp. RTV', '耐高温RTV平面密封胶', 'RTV-RED', 'pieza', 55, 52, 15],
    ['Traba roscas anaeróbico alta resistencia 50ml', '高强度厌氧螺纹锁固剂', 'TR-271', 'pieza', 135, 24, 8],
    ['Lona impermeable PVC reforzada para tolva', '自卸车加强PVC防水篷布', 'LN-PVC60', 'unidad', 1150, 9, 3],
    ['Malla electrosoldada 6mm para talleres', '6mm电焊钢丝网片', 'ME-6MM', 'unidad', 340, 0, 5],    // Sin stock
    ['Plancha antideslizante estriada 4.5mm', '4.5mm防滑花纹钢板', 'PA-45MM', 'unidad', 1480, 2, 4],     // Stock bajo
    ['Varilla roscada B7 alta temperatura 1"', '1寸B7高强全牙螺杆', 'VR-B7-1', 'unidad', 0, 16, 4],       // Sin precio
  ]
  for (let i = 0; i < materialesBase.length; i++) {
    const [d, zh, mod, uni, pr, st, min] = materialesBase[i]
    pushItem({
      descripcion: d, descripcionZh: zh, modelo: mod, serie: `MAT-${String(i + 1).padStart(4, '0')}`,
      categoria: 'Materiales', empresa: EMPRESAS[i % EMPRESAS.length],
      unidad: uni, ubicacion: i < 22 ? 'Estante G' : 'Bodega 2',
      stock: st, stockMin: min, precio: pr,
      notas: 'Material de mantenimiento estructural y fabricación de taller.',
    })
  }

  // 5) INSUMOS: 45 ítems (lubricantes, grasas, refrigerantes, EPP y consumibles)
  const insumosBase = [
    ['Aceite de motor diésel 15W-40 CI-4/E7 (Balde 19L)', '15W-40 CI-4重负荷柴油机油(桶)', '15W40-CI4', 'balde', 850, 420, 40],
    ['Aceite hidráulico antidesgaste ISO HM 68 (Balde 19L)', '68号抗磨液压油(桶)', 'ISO-HM68', 'balde', 840, 360, 35],
    ['Aceite hidráulico antidesgaste ISO AW 46 (Balde 19L)', '46号抗磨液压油(桶)', 'ISO-AW46', 'balde', 830, 240, 30],
    ['Aceite de transmisión 85W-140 GL-5 (Balde 19L)', '85W-140 GL-5重负荷齿轮油(桶)', '85W140-GL5', 'balde', 790, 195, 25],
    ['Aceite de transmisión 80W-90 GL-5 (Balde 19L)', '80W-90 GL-5齿轮油(桶)', '80W90-GL5', 'balde', 760, 150, 20],
    ['Aceite de transmisión Powershift SAE 30 TO-4', 'TO-4动力换挡传动油SAE30', 'TO4-SAE30', 'balde', 880, 95, 15],
    ['Aceite de mando final SAE 50 TO-4 (Balde 19L)', 'TO-4终传动油SAE50(桶)', 'TO4-SAE50', 'balde', 910, 78, 15],
    ['Fluido transmisión automática ATF Dexron III', 'ATF自动变速箱油', 'ATF-D3', 'litro', 58, 160, 30],
    ['Grasa compleja de litio EP-2 con MoS2 (Balde 16kg)', '二硫化钼极压锂基脂EP-2(桶)', 'EP2-MOS2', 'balde', 740, 130, 20],
    ['Grasa multipropósito EP-2 (Cartucho 400g)', 'EP-2通用黄油管400g', 'EP2-400G', 'pieza', 34, 290, 50],
    ['Refrigerante anticorrosivo 50/50 ELC (Balde 19L)', '长效50/50防冻冷却液(桶)', 'ELC-5050', 'balde', 520, 145, 20],
    ['Líquido de frenos sintético DOT 4 (1 Litro)', 'DOT4合成刹车油1升', 'DOT4-1L', 'litro', 68, 92, 20],
    ['Solución Urea Automotriz AdBlue / DEF (Bidón 20L)', '车用尿素溶液AdBlue 20L', 'DEF-20L', 'balde', 240, 88, 20],
    ['Aditivo limpiador de inyectores diésel 500ml', '柴油喷油嘴清洗添加剂', 'AD-INJ500', 'pieza', 75, 84, 20],
    ['Aceite penetrante aflojatodo industrial 400ml', '工业高效松锈润滑剂', 'WD-400ML', 'pieza', 48, 115, 25],
    ['Limpiador de frenos y contactos en spray 500ml', '刹车与接点清洗剂500ml', 'LF-500ML', 'pieza', 44, 108, 25],
    ['Desengrasante biodegradable industrial (Balde 20L)', '工业环保除油清洗剂20L', 'DG-20L', 'balde', 360, 34, 8],
    ['Agua destilada para baterías (Bidón 20L)', '电瓶专用蒸馏水20L', 'AD-BAT20', 'balde', 65, 58, 15],
    ['Trapo industrial algodón prensado (Fardo 25kg)', '工业纯棉擦机布25公斤包', 'TR-25KG', 'kg', 16, 350, 60],
    ['Paño absorbente para derrames de hidrocarburos', '油污吸附棉片(100片箱)', 'PA-OIL100', 'caja', 460, 18, 5],
    ['Casco de seguridad industrial clase E con barbiquejo', '工业E级安全帽含下颏带', 'EPP-CSC', 'unidad', 85, 64, 15],
    ['Lentes de seguridad claros antiempañantes UV', '防雾防紫外线防护眼镜', 'EPP-LNT', 'unidad', 28, 110, 25],
    ['Guantes de cuero reforzado para maniobras', '加强牛皮劳保手套', 'EPP-GCR', 'par', 42, 135, 30],
    ['Guantes de nitrilo resistente a hidrocarburos', '耐油丁腈防护手套', 'EPP-GNT', 'par', 36, 148, 30],
    ['Guantes de soldador caña larga kevlar', '焊工加长耐高温手套', 'EPP-GSL', 'par', 95, 38, 10],
    ['Botines de seguridad punta de acero dieléctricos', '绝缘防砸钢包头劳保鞋', 'EPP-BOT', 'par', 320, 42, 12],
    ['Chaleco reflectivo alta visibilidad clase 2', '二级高可视反光背心', 'EPP-CHL', 'unidad', 52, 86, 20],
    ['Overol térmico industrial con cinta reflectiva', '工业反光连体工作服', 'EPP-OVR', 'unidad', 210, 44, 12],
    ['Protector auditivo tipo copa 28 dB para casco', '28分贝安全帽耳罩', 'EPP-AUD', 'par', 78, 52, 12],
    ['Respirador media cara doble filtro P100', 'P100双滤毒盒防尘面具', 'EPP-RSP', 'unidad', 245, 26, 8],
    ['Filtro repuesto P100 para respirador', 'P100防颗粒物滤棉', 'EPP-FP100', 'par', 68, 72, 20],
    ['Arnés de cuerpo completo 4 argollas con línea vida', '全身四点式安全带含安全绳', 'EPP-ARN', 'unidad', 480, 14, 4],
    ['Cono de seguridad vial PVC 70cm con reflectivo', '70cm反光PVC安全路锥', 'SEG-CON70', 'unidad', 72, 46, 12],
    ['Cinta de señalización peligro amarillo/negro 200m', '黄黑警示隔离带200米', 'SEG-CNT200', 'rollo', 45, 60, 15],
    ['Extintor PQS ABC 6 kg certificado para maquinaria', '6公斤车载干粉灭火器', 'SEG-EXT6', 'unidad', 285, 22, 6],
    ['Botiquín de primeros auxilios vehicular completo', '工程机械车载急救箱', 'SEG-BOTQ', 'unidad', 175, 19, 5],
    ['Taco cuña de caucho pesado para ruedas volqueta', '自卸车重型橡胶止退器', 'SEG-CUNA', 'par', 195, 24, 6],
    ['Linterna frontal LED recargable IP65', 'IP65充电LED头灯', 'INS-LINT', 'unidad', 92, 30, 8],
    ['Cinta aislante PVC profesional 3M 20m', '专业PVC电工绝缘胶带', 'INS-AISL', 'rollo', 18, 125, 30],
    ['Precintos plásticos de nylon 300mm (Bolsa 100u)', '300mm尼龙扎带(100条)', 'INS-PRC300', 'caja', 35, 78, 20],
    ['Batería alcalina industrial AA/AAA (Caja 24u)', '工业碱性电池24节装', 'INS-BAT24', 'caja', 76, 0, 6],     // Sin stock
    ['Filtro de cabina carbón activado universal', '驾驶室活性炭空调滤芯', 'INS-FCAB', 'pieza', 145, 3, 6],   // Stock bajo
    ['Spray marcador de pintura amarilla para trazado', '工业划线黄色喷漆', 'INS-SPRY', 'pieza', 38, 0, 8],    // Sin stock
    ['Manta ignífuga para soldadura 2x2m', '2x2米防火电焊毯', 'INS-MANT', 'unidad', 390, 2, 5],               // Stock bajo
    ['Etiqueta térmica autoadhesiva QR 50x30mm (Rollo)', '50x30mm二维码热敏标签卷', 'INS-QR50', 'rollo', 0, 25, 5], // Sin precio
  ]
  for (let i = 0; i < insumosBase.length; i++) {
    const [d, zh, mod, uni, pr, st, min] = insumosBase[i]
    pushItem({
      descripcion: d, descripcionZh: zh, modelo: mod, serie: `INS-${String(i + 1).padStart(4, '0')}`,
      categoria: 'Insumos', empresa: EMPRESAS[i % EMPRESAS.length],
      unidad: uni, ubicacion: i < 20 ? 'Bodega 1' : 'Estante H',
      stock: st, stockMin: min, precio: pr,
      notas: 'Insumo operativo de lubricación, seguridad industrial o taller.',
    })
  }

  // Ajuste fino para garantizar exactamente ~14 sin stock, ~20 stock bajo y 6 sin precio sobre 260 ítems
  if (items.length !== 260) {
    throw new Error(`Error interno: se esperaban exactamente 260 ítems, pero se construyeron ${items.length}`)
  }

  // Asegurar 3 ítems extra sin stock y 3 stock bajo en Repuestos para un perfil claro de alertas
  for (const idx of [60, 82, 118]) items[idx].stock = 0
  for (const idx of [48, 74, 105]) items[idx].stock = Math.max(1, items[idx].stockMin - 1)

  return items
}

// ── Simulación cronológica de Kardex (60 asientos + 3 cierres + 4 conciliaciones) ──
function construirKardex4Capas(itemsFinalBase) {
  // Clonamos para simular desde el estado inicial de septiembre hasta aterrizar en el estado actual
  const estado = new Map()
  for (const it of itemsFinalBase) {
    estado.set(it.id, {
      ...it,
      stock: it.stock,
      costoPromedio: it.costoPromedio || it.precio || 0,
      totalSalidas: it.totalSalidas || 0,
    })
  }

  // Seleccionamos ítems activos con stock suficiente y precio > 0 para movimientos contables
  const activos = itemsFinalBase.filter(i => i.stock >= 10 && i.precio > 0)
  const pick = (n) => activos[n % activos.length]

  const movimientos = []
  const conciliaciones = []
  const cierres = []

  // Helper que aplica un movimiento real recalculando CPP y generando asiento exacto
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

  // ── PERIODO 2026-09 (13 movimientos operativos + 3 ajustes de Conciliación 01 = 16) ──
  const p09Ops = [
    [0,  'ENTRADA_COMPRA',        '2026-09-03', 15, 1.04, 'Factura de Compra',    'FAC-CN-0901', 'Lic. Mariana Torrez (Contabilidad)', 'Reposición importada de filtros XCMG XE215DA (MAQ-01)'],
    [1,  'ENTRADA_COMPRA',        '2026-09-05', 20, 1.02, 'Factura de Compra',    'FAC-CN-0902', 'Lic. Mariana Torrez (Contabilidad)', 'Compra de lote lubricantes 15W-40 para flota HOWO/SHACMAN'],
    [2,  'SALIDA_CONSUMO',        '2026-09-07', 4,  1.00, 'Orden de Salida',      'OS-000001',   'Carlos Mamani (Almacenero)',         'Consumo mantenimiento preventivo 250h excavadora MAQ-01'],
    [3,  'SALIDA_VENTA',          '2026-09-09', 5,  1.00, 'Factura de Venta',     'FV-2026-101', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa de repuestos OEM a contratista Oruro'],
    [4,  'ENTRADA_COMPRA',        '2026-09-11', 12, 0.98, 'Orden de Entrada',     'OE-000001',   'Carlos Mamani (Almacenero)',         'Ingreso por importación directa puerto Arica'],
    [5,  'SALIDA_CONSUMO',        '2026-09-13', 3,  1.00, 'Orden de Salida',      'OS-000002',   'Hugo Salinas (Taller Mecánico)',     'Cambio de filtros y sellos volqueta HOWO MAQ-02'],
    [6,  'TRANSFERENCIA_INTERNA', '2026-09-15', 6,  1.00, 'Guía de Transferencia','GT-09-001',   'Carlos Mamani (Almacenero)',         'Traslado de Bodega 1 El Alto a taller móvil Oruro'],
    [7,  'SALIDA_VENTA',          '2026-09-17', 4,  1.00, 'Factura de Venta',     'FV-2026-104', 'Lic. Mariana Torrez (Contabilidad)', 'Despacho comercial repuestos cargadora SDLG'],
    [8,  'ENTRADA_DEVOLUCION',    '2026-09-19', 2,  1.00, 'Orden de Entrada',     'OE-000002',   'Carlos Mamani (Almacenero)',         'Devolución de obra por cambio de especificación técnica'],
    [9,  'SALIDA_MERMA',          '2026-09-21', 2,  1.00, 'Acta de Merma / Daño', 'AM-2026-01',  'Lic. Mariana Torrez (Contabilidad)', 'Baja por empaque deteriorado en manipulación'],
    [10, 'ENTRADA_COMPRA',        '2026-09-24', 18, 1.03, 'Factura de Compra',    'FAC-LP-0912', 'Lic. Mariana Torrez (Contabilidad)', 'Compra local insumos EPP y consumibles'],
    [11, 'SALIDA_CONSUMO',        '2026-09-26', 5,  1.00, 'Orden de Salida',      'OS-000003',   'Hugo Salinas (Taller Mecánico)',     'Mantenimiento hidráulico retroexcavadora MAQ-06'],
    [12, 'SALIDA_VENTA',          '2026-09-28', 3,  1.00, 'Factura de Venta',     'FV-2026-109', 'Lic. Mariana Torrez (Contabilidad)', 'Venta mostrador repuestos mineros'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p09Ops) {
    const it = pick(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  // Conciliación 01 (2026-09-29) con 3 ajustes aplicados en Kardex
  const conc01Items = activos.slice(15, 40)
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
    notas: 'Cierre contable septiembre 2026 consolidado tras conteo ciego ACTA-CONC-0929 y validación CPP.',
  })

  // ── PERIODO 2026-10 (14 movimientos operativos + 2 ajustes Conciliación 02 = 16) ──
  const p10Ops = [
    [13, 'ENTRADA_COMPRA',        '2026-10-02', 20, 1.05, 'Factura de Compra',    'FAC-CN-1001', 'Lic. Mariana Torrez (Contabilidad)', 'Importación repuestos SANY SY365H (MAQ-04) y SHACMAN (MAQ-05)'],
    [14, 'SALIDA_CONSUMO',        '2026-10-04', 4,  1.00, 'Orden de Salida',      'OS-000005',   'Hugo Salinas (Taller Mecánico)',     'Servicio 500h volqueta SHACMAN F3000 MAQ-05'],
    [15, 'SALIDA_VENTA',          '2026-10-06', 6,  1.00, 'Factura de Venta',     'FV-2026-118', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de lote filtros y correas a cliente Potosí'],
    [16, 'ENTRADA_COMPRA',        '2026-10-09', 25, 0.99, 'Orden de Entrada',     'OE-000004',   'Carlos Mamani (Almacenero)',         'Reposición stock lubricantes hidráulicos HM 68 y AW 46'],
    [17, 'SALIDA_CONSUMO',        '2026-10-12', 5,  1.00, 'Orden de Salida',      'OS-000006',   'Carlos Mamani (Almacenero)',         'Abastecimiento materiales de soldadura para tolvas'],
    [18, 'ENTRADA_DEVOLUCION',    '2026-10-14', 2,  1.00, 'Orden de Entrada',     'OE-000005',   'Carlos Mamani (Almacenero)',         'Devolución de repuesto sin uso desde taller'],
    [19, 'SALIDA_VENTA',          '2026-10-16', 3,  1.00, 'Factura de Venta',     'FV-2026-124', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa equipos y repuestos LIUGONG'],
    [20, 'SALIDA_MERMA',          '2026-10-18', 1,  1.00, 'Acta de Merma / Daño', 'AM-2026-02',  'Lic. Mariana Torrez (Contabilidad)', 'Descarte por daño mecánico en transporte interno'],
    [21, 'CONTRA_ASIENTO',        '2026-10-19', 1,  1.00, 'Acta de Conciliación', 'CA-2026-10',  'Lic. Mariana Torrez (Contabilidad)', 'Contra-asiento de reclasificación documental de centro de costo'],
    [22, 'ENTRADA_COMPRA',        '2026-10-21', 16, 1.02, 'Factura de Compra',    'FAC-LP-1021', 'Lic. Mariana Torrez (Contabilidad)', 'Compra local de pernería grado 10.9 y aceros'],
    [23, 'SALIDA_CONSUMO',        '2026-10-23', 4,  1.00, 'Orden de Salida',      'OS-000008',   'Hugo Salinas (Taller Mecánico)',     'Cambio de uñas y pasadores excavadora XCMG MAQ-01'],
    [24, 'TRANSFERENCIA_INTERNA', '2026-10-25', 8,  1.00, 'Guía de Transferencia','GT-10-004',   'Carlos Mamani (Almacenero)',         'Traslado preventivo de filtros a sucursal Santa Cruz'],
    [25, 'SALIDA_VENTA',          '2026-10-27', 5,  1.00, 'Factura de Venta',     'FV-2026-132', 'Lic. Mariana Torrez (Contabilidad)', 'Despacho comercial cliente Constructora Andina'],
    [26, 'ENTRADA_COMPRA',        '2026-10-28', 14, 1.01, 'Orden de Entrada',     'OE-000006',   'Carlos Mamani (Almacenero)',         'Ingreso repuestos motoniveladora XCMG GR1805 MAQ-08'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p10Ops) {
    const it = pick(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  // Conciliación 02 (2026-10-30) en Bodega 1 con 2 ajustes aplicados
  const conc02Items = activos.filter(i => i.categoria === 'Insumos').slice(0, 20)
  registrarConciliacion({
    id: 'local-conc-02',
    fecha: '2026-10-30',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Bodega 1 — Lubricantes, Grasas e Insumos',
    itemsSlice: conc02Items,
    deltasMap: { [conc02Items[2].id]: -2, [conc02Items[9].id]: 3 },
    aplicarAjustes: true,
    numActa: 'ACTA-CONC-1030',
  })
  generarCierre({
    periodo: '2026-10',
    fechaCierre: '2026-10-31 19:10:00',
    cerradoPor: 'Lic. Mariana Torrez (Contabilidad)',
    notas: 'Cierre contable octubre 2026 bloqueado. Incluye conciliación Bodega 1 (ACTA-CONC-1030) y contra-asiento CA-2026-10.',
  })

  // ── PERIODO 2026-11 (16 movimientos + Conciliación 03 100% Conforme) ──
  const p11Ops = [
    [27, 'ENTRADA_COMPRA',        '2026-11-02', 22, 1.03, 'Factura de Compra',    'FAC-CN-1102', 'Lic. Mariana Torrez (Contabilidad)', 'Importación repuestos rodillo LONKING y HOWO TX MAQ-10'],
    [28, 'SALIDA_CONSUMO',        '2026-11-04', 5,  1.00, 'Orden de Salida',      'OS-000010',   'Hugo Salinas (Taller Mecánico)',     'Servicio preventivo volqueta HOWO TX MAQ-10'],
    [29, 'SALIDA_VENTA',          '2026-11-06', 4,  1.00, 'Factura de Venta',     'FV-2026-141', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de mangueras y conectores hidráulicos'],
    [30, 'ENTRADA_COMPRA',        '2026-11-08', 30, 1.00, 'Orden de Entrada',     'OE-000008',   'Carlos Mamani (Almacenero)',         'Reposición de electrodos E7018 y discos de corte'],
    [31, 'SALIDA_CONSUMO',        '2026-11-10', 6,  1.00, 'Orden de Salida',      'OS-000011',   'Carlos Mamani (Almacenero)',         'Entrega de EPP a operadores de frente Oruro'],
    [32, 'SALIDA_VENTA',          '2026-11-12', 3,  1.00, 'Factura de Venta',     'FV-2026-148', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa kits de sellos hidráulicos'],
    [33, 'ENTRADA_COMPRA',        '2026-11-14', 15, 1.04, 'Factura de Compra',    'FAC-CN-1114', 'Lic. Mariana Torrez (Contabilidad)', 'Compra de repuestos cargadora LIUGONG 856H MAX MAQ-11'],
    [34, 'TRANSFERENCIA_INTERNA', '2026-11-16', 5,  1.00, 'Guía de Transferencia','GT-11-002',   'Carlos Mamani (Almacenero)',         'Envío de repuestos a taller de campo Potosí'],
    [35, 'SALIDA_CONSUMO',        '2026-11-18', 4,  1.00, 'Orden de Salida',      'OS-000012',   'Hugo Salinas (Taller Mecánico)',     'Alistamiento pre-despacho cargadora MAQ-11'],
    [36, 'ENTRADA_DEVOLUCION',    '2026-11-20', 2,  1.00, 'Orden de Entrada',     'OE-000009',   'Carlos Mamani (Almacenero)',         'Retorno de repuestos sobrantes de campaña Oruro'],
    [37, 'SALIDA_MERMA',          '2026-11-21', 1,  1.00, 'Acta de Merma / Daño', 'AM-2026-03',  'Lic. Mariana Torrez (Contabilidad)', 'Baja por vencimiento de sellador anaeróbico'],
    [38, 'SALIDA_VENTA',          '2026-11-23', 5,  1.00, 'Factura de Venta',     'FV-2026-156', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de lubricantes y filtros a flota externa'],
    [39, 'ENTRADA_COMPRA',        '2026-11-25', 18, 1.02, 'Factura de Compra',    'FAC-LP-1125', 'Lic. Mariana Torrez (Contabilidad)', 'Compra local refrigerante ELC 50/50 y grasa EP-2'],
    [40, 'SALIDA_CONSUMO',        '2026-11-26', 4,  1.00, 'Orden de Salida',      'OS-000014',   'Hugo Salinas (Taller Mecánico)',     'Mantenimiento general tractor oruga SHANTUI MAQ-07'],
    [41, 'SALIDA_VENTA',          '2026-11-27', 3,  1.00, 'Factura de Venta',     'FV-2026-162', 'Lic. Mariana Torrez (Contabilidad)', 'Facturación directa repuestos eléctricos 24V'],
    [42, 'ENTRADA_COMPRA',        '2026-11-29', 12, 0.99, 'Orden de Entrada',     'OE-000010',   'Carlos Mamani (Almacenero)',         'Ingreso final de mes repuestos hidráulicos'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p11Ops) {
    const it = pick(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  // Conciliación 03 (2026-11-28) — 100% Conforme (0 diferencias)
  const conc03Items = activos.filter(i => i.categoria === 'Materiales' || i.categoria === 'Equipos').slice(0, 20)
  registrarConciliacion({
    id: 'local-conc-03',
    fecha: '2026-11-28',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Bodega 2 — Equipos Auxiliares y Materiales',
    itemsSlice: conc03Items,
    deltasMap: {},
    aplicarAjustes: false,
    numActa: 'ACTA-CONC-1128',
  })
  generarCierre({
    periodo: '2026-11',
    fechaCierre: '2026-11-30 18:30:00',
    cerradoPor: 'Lic. Mariana Torrez (Contabilidad)',
    notas: 'Cierre contable noviembre 2026 auditado al 100 %. Conteo ciego Bodega 2 sin desviaciones (ACTA-CONC-1128).',
  })

  // ── PERIODO 2026-12 (MES ABIERTO — 12 movimientos + Conciliación 04 Solo Informe) ──
  const p12Ops = [
    [43, 'ENTRADA_COMPRA',        '2026-12-02', 20, 1.03, 'Factura de Compra',    'FAC-CN-1202', 'Lic. Mariana Torrez (Contabilidad)', 'Ingreso diciembre lote filtros y repuestos XCMG / HOWO'],
    [44, 'SALIDA_CONSUMO',        '2026-12-03', 4,  1.00, 'Orden de Salida',      'OS-000015',   'Hugo Salinas (Taller Mecánico)',     'Consumo taller mantenimiento excavadora XCMG MAQ-01'],
    [45, 'SALIDA_VENTA',          '2026-12-04', 5,  1.00, 'Factura de Venta',     'FV-2026-171', 'Lic. Mariana Torrez (Contabilidad)', 'Venta de repuestos y aceites a cliente Cochabamba'],
    [46, 'ENTRADA_COMPRA',        '2026-12-05', 16, 1.01, 'Orden de Entrada',     'OE-000011',   'Carlos Mamani (Almacenero)',         'Reposición stock materiales de soldadura y pernos'],
    [47, 'SALIDA_CONSUMO',        '2026-12-06', 3,  1.00, 'Orden de Salida',      'OS-000016',   'Hugo Salinas (Taller Mecánico)',     'Mantenimiento generador Weichai 100 kVA EQ-01'],
    [48, 'TRANSFERENCIA_INTERNA', '2026-12-07', 4,  1.00, 'Guía de Transferencia','GT-12-001',   'Carlos Mamani (Almacenero)',         'Transferencia de EPP a cuadrilla Carretera Oruro'],
    [49, 'SALIDA_VENTA',          '2026-12-08', 4,  1.00, 'Factura de Venta',     'FV-2026-178', 'Lic. Mariana Torrez (Contabilidad)', 'Despacho comercial repuestos SDLG y LIUGONG'],
    [50, 'ENTRADA_DEVOLUCION',    '2026-12-09', 2,  1.00, 'Orden de Entrada',     'OE-000012',   'Carlos Mamani (Almacenero)',         'Devolución de taller por sobrante de orden OS-000015'],
    [51, 'SALIDA_CONSUMO',        '2026-12-10', 3,  1.00, 'Orden de Salida',      'OS-000017',   'Hugo Salinas (Taller Mecánico)',     'Cambio de filtros volqueta SHACMAN MAQ-05'],
    [52, 'ENTRADA_COMPRA',        '2026-12-11', 14, 1.02, 'Factura de Compra',    'FAC-LP-1211', 'Lic. Mariana Torrez (Contabilidad)', 'Reposición rápida insumos de seguridad industrial'],
    [53, 'SALIDA_VENTA',          '2026-12-12', 3,  1.00, 'Factura de Venta',     'FV-2026-184', 'Lic. Mariana Torrez (Contabilidad)', 'Venta directa cliente minero Oruro'],
    [54, 'SALIDA_CONSUMO',        '2026-12-13', 2,  1.00, 'Orden de Salida',      'OS-000018',   'Hugo Salinas (Taller Mecánico)',     'Inspección hidráulica previa a entrega'],
  ]
  for (const [idx, tipo, fecha, cant, mult, docR, numD, usr, just] of p12Ops) {
    const it = pick(idx)
    aplicarMov({
      itemId: it.id, tipoMovimiento: tipo, fecha, cantidad: cant,
      costoUnitario: tipo === 'ENTRADA_COMPRA' ? Number((it.precio * mult).toFixed(2)) : undefined,
      documentoRespaldo: docR, numDocumento: numD, usuarioResponsable: usr, justificacion: just,
    })
  }
  // Conciliación 04 (2026-12-12) — Solo Informe (pendiente de aprobación de ajuste)
  const conc04Items = activos.slice(55, 77)
  registrarConciliacion({
    id: 'local-conc-04',
    fecha: '2026-12-12',
    auditorResponsable: 'Lic. Mariana Torrez (Contabilidad)',
    ubicacionAlmacen: 'Estantes C y D — Repuestos Volquetas y Excavadoras',
    itemsSlice: conc04Items,
    deltasMap: { [conc04Items[3].id]: -1, [conc04Items[11].id]: 2 },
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
  const conStock = itemsFinales.filter(i => i.precio > 0 && i.stock > 0)
  const makeFilas = (indices, cants) => indices.map((idx, k) => {
    const it = conStock[idx % conStock.length]
    const cantidad = cants[k] || 2
    const precioUnitario = it.precio || 0
    return {
      itemId: it.id,
      descZh: it.descripcionZh,
      descEs: it.descripcion,
      modelo: it.modelo,
      serie: it.serie,
      unidad: (it.unidad || 'UNIDAD').toUpperCase(),
      cantidad,
      precioUnitario,
      precioTotal: Number((cantidad * precioUnitario).toFixed(2)),
      nota: `Stock verificado · ${it.categoria}`,
    }
  })

  const entradasSpec = [
    ['2026-09-04', 'importacion', 'XCMG Export China (Qingdao · BL COSU6391842101)',     [0, 1, 2],    [10, 12, 8]],
    ['2026-09-19', 'devolucion',  'Frente Obra Carretera Oruro (Retorno Almacén)',        [5, 8],       [2, 3]],
    ['2026-09-25', 'compra',      'Lubricantes del Sur S.R.L. — La Paz',                  [30, 31, 32], [20, 15, 10]],
    ['2026-10-08', 'importacion', 'SINOTRUK HOWO Group (Tianjin · BL COSU6391842102)',    [10, 11, 12], [12, 15, 6]],
    ['2026-10-14', 'devolucion',  'Taller Central El Alto (Sobrante Mantenimiento)',      [14, 15],     [2, 2]],
    ['2026-10-22', 'compra',      'Ferretería Industrial Aceros Bolivia S.A.',            [45, 46, 47], [25, 30, 10]],
    ['2026-11-03', 'importacion', 'SANY Heavy Machinery (Shanghai · BL COSU6391842104)',  [18, 19, 20], [8, 10, 12]],
    ['2026-11-09', 'compra',      'Distribuidora Industrial EPP Andina',                  [60, 61, 62], [30, 25, 20]],
    ['2026-11-15', 'importacion', 'Guangxi LIUGONG Machinery (Ningbo · BL COSU6391842106)',[22, 23],     [10, 8]],
    ['2026-11-24', 'compra',      'Importadora Hidráulica Santa Cruz',                    [50, 51, 52], [15, 20, 12]],
    ['2026-12-02', 'importacion', 'SHANTUI Construction Machinery (Qingdao · BL COSU6391842107)', [25, 26], [8, 10]],
    ['2026-12-09', 'compra',      'Surtidor y Lubricantes Senkata S.R.L.',                [70, 71, 72], [20, 15, 12]],
  ]

  const ordenesEntrada = entradasSpec.map(([fecha, fuente, proveedor, idxs, cants], i) => {
    const numSolicitud = `OE-${String(i + 1).padStart(6, '0')}`
    const filas = makeFilas(idxs, cants)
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
        observaciones: `Ingreso verificado por fuente: ${fuente}`,
      },
      creadoPor: 'Carlos Mamani (Almacenero)',
      actualizadoPor: 'Carlos Mamani (Almacenero)',
    }
  })

  // 18 Órdenes de Salida cubriendo exactamente los 4 destinos de Lista Maestra y Reportes:
  // Taller (6), Ventas (5), Transporte (5), Bajas (2) — 15 emitida/aprobada + 3 pendiente
  const salidasSpec = [
    ['2026-09-07', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [2, 3],     [4, 2]],
    ['2026-09-10', 'Ventas',     'Ejecutivo Ventas La Paz',            'emitida',   [6, 7],     [5, 3]],
    ['2026-09-14', 'Transporte', 'Marco Antonio Apaza (Flota HOWO)',   'emitida',   [30, 31],   [6, 4]],
    ['2026-09-21', 'Bajas',      'Lic. Mariana Torrez (Contabilidad)', 'emitida',   [40],       [2]],
    ['2026-09-26', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [11, 12],   [3, 4]],
    ['2026-10-04', 'Transporte', 'Edwin Ticona Lima (SHACMAN 8x4)',    'emitida',   [32, 33],   [5, 3]],
    ['2026-10-07', 'Ventas',     'Ejecutivo Ventas Oruro',             'emitida',   [15, 16],   [4, 2]],
    ['2026-10-13', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [19, 20],   [3, 2]],
    ['2026-10-18', 'Bajas',      'Lic. Mariana Torrez (Contabilidad)', 'emitida',   [42],       [1]],
    ['2026-10-24', 'Transporte', 'Pedro Pablo Vargas (HOWO TX)',       'emitida',   [34, 35],   [4, 6]],
    ['2026-11-04', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [23, 24],   [5, 2]],
    ['2026-11-08', 'Ventas',     'Ejecutivo Ventas Santa Cruz',        'emitida',   [26, 27],   [4, 3]],
    ['2026-11-15', 'Transporte', 'Juan Carlos Choque (Frente Oruro)',  'emitida',   [36, 37],   [6, 4]],
    ['2026-11-22', 'Ventas',     'Ejecutivo Ventas Potosí',            'emitida',   [28, 29],   [3, 4]],
    ['2026-12-03', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'emitida',   [4, 5],     [4, 3]],
    ['2026-12-08', 'Transporte', 'Marco Antonio Apaza (Flota HOWO)',   'pendiente', [38, 39],   [5, 3]],
    ['2026-12-11', 'Ventas',     'Ejecutivo Ventas La Paz',            'pendiente', [9, 10],    [4, 2]],
    ['2026-12-13', 'Taller',     'Hugo Salinas (Taller Mecánico)',     'pendiente', [13, 14],   [3, 2]],
  ]

  const ordenesSalida = salidasSpec.map(([fecha, unidadSolicitante, solicitante, estado, idxs, cants], i) => {
    const numSolicitud = `OS-${String(i + 1).padStart(6, '0')}`
    const filas = makeFilas(idxs, cants)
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
        observaciones: `Despacho destino: ${unidadSolicitante}`,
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

  const catalogoMaq = JSON.parse(fs.readFileSync(CATALOGO_PATH, 'utf8'))
  const itemsBase260 = construirCatalogo260(catalogoMaq)
  const { itemsFinales, movimientos, cierres, conciliaciones } = construirKardex4Capas(itemsBase260)
  const { ordenesEntrada, ordenesSalida } = construirOrdenes(itemsFinales)

  console.log('\n[KARDEX/INV] Limpiando colecciones locales (inventario, ordenes, kardex_movimientos, kardex_conciliaciones)...')
  for (const c of ['inventario', 'ordenes_entrada', 'ordenes_salida', 'kardex_movimientos', 'kardex_conciliaciones']) {
    const n = await clearCollectionBatched(db, c)
    console.log(`  - ${c}: ${n} registros previos eliminados (local)`)
  }

  // 1) Escribir 260 ítems en inventario (en un solo writeBatch de 260 ops)
  console.log('\n[KARDEX/INV] Insertando exactamente 260 ítems en inventario...')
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

  // 2) Escribir 12 órdenes de entrada, 18 órdenes de salida y contadores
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

  // 3) Escribir 60 asientos de Kardex (Capa 2)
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

  // 4) Escribir 3 Cierres Mensuales (Capa 3 — setDoc idempotente, sin deleteDoc por allow delete: if false)
  console.log(`[KARDEX/INV] Insertando ${cierres.length} cierres mensuales en kardex_cierres_mensuales (Capa 3)...`)
  for (const c of cierres) {
    await setDoc(doc(db, 'kardex_cierres_mensuales', c.periodo), {
      ...c,
      creadoEn: Timestamp.fromDate(new Date(`${c.periodo}-28T22:00:00Z`)),
    })
    console.log(`  OK Cierre ${c.periodo} [${c.estado}] | ${c.unidadesIniciales} + ${c.unidadesEntradas} - ${c.unidadesSalidas} = ${c.unidadesFinales} un. | ${c.valorFinalBs.toLocaleString()} Bs | Snapshot: ${c.totalItemsSnapshot} ítems`)
  }

  // 5) Escribir 4 Conciliaciones Físicas (Capa 4)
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

  // Verificación completa desde Firestore Emulator
  const [sInv, sOe, sOs, sKdx, sCie, sCon] = await Promise.all([
    getDocs(collection(db, 'inventario')),
    getDocs(collection(db, 'ordenes_entrada')),
    getDocs(collection(db, 'ordenes_salida')),
    getDocs(collection(db, 'kardex_movimientos')),
    getDocs(collection(db, 'kardex_cierres_mensuales')),
    getDocs(collection(db, 'kardex_conciliaciones')),
  ])

  const invList = sInv.docs.map(d => d.data())
  const catCounts = ['Maquinarias', 'Equipos', 'Repuestos', 'Materiales', 'Insumos']
    .map(c => `${c}=${invList.filter(i => i.categoria === c).length}`)
    .join(', ')
  const sinStock = invList.filter(i => !i.stock || i.stock === 0).length
  const stockBajo = invList.filter(i => i.stockMin && i.stock > 0 && i.stock <= i.stockMin).length
  const sinPrecio = invList.filter(i => !i.precio || i.precio === 0).length

  console.log('\n[VERIFICACIÓN LOCAL INVENTARIO / REPORTES / KARDEX 4 CAPAS]')
  console.log(`  - Inventario:            ${sInv.size} / 260 ítems (${catCounts})`)
  console.log(`  - Alertas Inventario:    Sin stock=${sinStock} | Stock bajo=${stockBajo} | Sin precio=${sinPrecio}`)
  console.log(`  - Órdenes de Entrada:    ${sOe.size} / 12 (3 fuentes cubiertas)`)
  console.log(`  - Órdenes de Salida:     ${sOs.size} / 18 (4 destinos: Ventas/Taller/Transporte/Bajas)`)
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
  // Confirmar que contabilidad NO puede reabrir periodo cerrado 2026-11 (Period Locking en servidor)
  let bloqueoReapertura = false
  try {
    await updateDoc(doc(db, 'kardex_cierres_mensuales', '2026-11'), { estado: 'Abierto' })
  } catch (e) {
    if (e.code === 'permission-denied' || String(e.message).includes('PERMISSION_DENIED')) bloqueoReapertura = true
  }
  if (!bloqueoReapertura) throw new Error('FALLO Period Locking: contabilidad pudo reabrir 2026-11')
  console.log('  OK contabilidad@sajama.com lee las 4 capas de Kardex y respeta Period Locking (2026-11 bloqueado)')

  await signOut(auth)

  if (sInv.size !== 260 || sOe.size !== 12 || sOs.size !== 18 || sKdx.size !== 60 || sCie.size < 3 || sCon.size !== 4) {
    throw new Error('Fallo en verificación de conteos exactos de Inventario / Reportes / Kardex.')
  }

  console.log('OK Carga local de Inventario (260), Reportes, Lista Maestra y Kardex (4 capas) completada.')
  process.exit(0)
}

main().catch((err) => {
  console.error('ERROR en seed-local-inventario-kardex:', err.message || err)
  process.exit(1)
})
