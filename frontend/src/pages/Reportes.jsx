import { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ComposedChart, BarChart, Bar, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '../services/firebase'
import { useAuth } from '../context/AuthContext'
import { getItems } from '../services/inventario'
import { getSalidas } from '../services/salidas'
import { getIngresos } from '../services/ingresos'
import { suscribirCotizacionUSD } from '../services/cotizacion'
import { exportarInventarioExcel } from '../utils/exportar'
import { abrirVentanaImpresion } from '../utils/imprimir'
import { buscarMaquinasConAduana } from '../utils/cruceAduana'
import { PageLoader } from '../components/ui/Spinner'
import {
  Download, Printer, RefreshCw, TrendingUp, TrendingDown,
  Package, Truck, Fuel, ShieldCheck, Building2, AlertTriangle
} from 'lucide-react'

const EMPRESAS = [
  'SAJAMA S.R.L.',
  'RUNXINCORP S.R.L.',
  'GOLDEN SHIELD S.R.L.',
  'EMPRESA JIM ALEX',
  'SUPERCADENA',
]

const DONUT_COLORS = ['#E4D825', '#38BDF8', '#22C55E', '#F97316', '#A78BFA']
const DESTINO_COLORS = ['#16241F', '#15803D', '#C9B81A', '#DC2626']

const leerSeguro = async (col) => {
  try {
    const snap = await getDocs(collection(db, col))
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
  } catch {
    return []
  }
}

const fmtCompact = (val, moneda = 'Bs') => {
  const num = Number(val) || 0
  const pref = moneda === 'USD' ? 'USD ' : ''
  const suf = moneda === 'Bs' ? ' Bs' : ''
  if (Math.abs(num) >= 1_000_000) return `${pref}${(num / 1_000_000).toFixed(2)}M${suf}`
  if (Math.abs(num) >= 1_000) return `${pref}${(num / 1_000).toFixed(1)}k${suf}`
  return `${pref}${Math.round(num).toLocaleString('es-BO')}${suf}`
}

const fmtFull = (val, moneda = 'Bs') => {
  const num = Math.round(Number(val) || 0)
  return moneda === 'USD'
    ? `USD ${num.toLocaleString('en-US')}`
    : `${num.toLocaleString('es-BO')} Bs`
}

// ── Velocímetro semicircular ejecutivo (SVG fiel al diseño de referencia) ──
function GaugeSaludInventario({ porcentaje = 0, labelBajo = 'Bajo', labelAlto = 'Alto', subtitulo = '' }) {
  const pct = Math.max(0, Math.min(100, Number(porcentaje) || 0))
  const angleDeg = -90 + (pct / 100) * 180
  const rad = ((angleDeg - 90) * Math.PI) / 180
  const cx = 130
  const cy = 122
  const rNeedle = 76
  const nx = cx + rNeedle * Math.cos(rad)
  const ny = cy + rNeedle * Math.sin(rad)

  const arcPath = (startDeg, endDeg, radius) => {
    const a1 = ((startDeg - 90) * Math.PI) / 180
    const a2 = ((endDeg - 90) * Math.PI) / 180
    const x1 = cx + radius * Math.cos(a1)
    const y1 = cy + radius * Math.sin(a1)
    const x2 = cx + radius * Math.cos(a2)
    const y2 = cy + radius * Math.sin(a2)
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`
  }

  return (
    <div className="flex flex-col items-center justify-center w-full">
      <svg viewBox="0 0 260 154" className="w-full max-w-[260px] overflow-visible">
        <path d={arcPath(-90, -45, 92)} fill="none" stroke="#DC2626" strokeWidth="22" strokeLinecap="butt" />
        <path d={arcPath(-45, 0, 92)}   fill="none" stroke="#E4D825" strokeWidth="22" strokeLinecap="butt" />
        <path d={arcPath(0, 45, 92)}    fill="none" stroke="#84CC16" strokeWidth="22" strokeLinecap="butt" />
        <path d={arcPath(45, 90, 92)}   fill="none" stroke="#10B981" strokeWidth="22" strokeLinecap="butt" />

        {/* Valor central */}
        <text x={cx} y="92" textAnchor="middle" fill="#FFFFFF" fontSize="27" fontWeight="800" fontFamily="Inter, Arial, sans-serif">
          {pct.toFixed(1)}%
        </text>

        {/* Aguja */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#E2E8F0" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="7.5" fill="#94A3B8" stroke="#101B17" strokeWidth="2" />

        {/* Etiquetas Bajo / Alto */}
        <text x="28" y="145" textAnchor="middle" fill="#CBD5CF" fontSize="11" fontWeight="600">{labelBajo}</text>
        <text x="232" y="145" textAnchor="middle" fill="#CBD5CF" fontSize="11" fontWeight="600">{labelAlto}</text>
      </svg>
      {subtitulo && (
        <p className="text-[11px] text-[#A8BEB4] text-center mt-1">{subtitulo}</p>
      )}
    </div>
  )
}

export default function Reportes() {
  const { i18n } = useTranslation()
  const isZh = i18n.language === 'zh'
  const { puede, esSuperAdmin } = useAuth()

  const [items, setItems] = useState([])
  const [maquinas, setMaquinas] = useState([])
  const [equipos, setEquipos] = useState([])
  const [aduanaDocs, setAduanaDocs] = useState([])
  const [salidas, setSalidas] = useState([])
  const [ingresos, setIngresos] = useState([])
  const [kardexMovs, setKardexMovs] = useState([])
  const [kardexCierres, setKardexCierres] = useState([])
  const [abastSaldos, setAbastSaldos] = useState({ gasolina: 0, diesel: 0 })
  const [abastEntradas, setAbastEntradas] = useState([])
  const [abastSalidas, setAbastSalidas] = useState([])
  const [cotizacionBcb, setCotizacionBcb] = useState(12.58)

  const [empresaFiltro, setEmpresaFiltro] = useState('')
  const [moneda, setMoneda] = useState('Bs')
  const [tabDetalle, setTabDetalle] = useState('inventario') // 'inventario' | 'flota' | 'combustible'
  const [filtroTopCat, setFiltroTopCat] = useState('Todos')
  const [loading, setLoading] = useState(true)

  const canReadAduana = Boolean(esSuperAdmin || puede('aduana', 'ver'))

  const cargarTodo = async () => {
    setLoading(true)
    const [
      inv, sLegacy, gLegacy, oSal, oEnt,
      maq, eq, kMov, kCie, abSaldos, abIn, abOut, adu
    ] = await Promise.all([
      getItems().catch(() => []),
      getSalidas().catch(() => []),
      getIngresos().catch(() => []),
      leerSeguro('ordenes_salida'),
      leerSeguro('ordenes_entrada'),
      leerSeguro('maquinaria'),
      leerSeguro('equipos'),
      leerSeguro('kardex_movimientos'),
      leerSeguro('kardex_cierres_mensuales'),
      leerSeguro('abastecimiento_saldos'),
      leerSeguro('abastecimiento_entradas'),
      leerSeguro('abastecimiento_salidas'),
      canReadAduana ? leerSeguro('aduana') : Promise.resolve([]),
    ])

    setItems(inv)
    setMaquinas(maq)
    setEquipos(eq)
    setAduanaDocs(adu)
    setKardexMovs(kMov)
    setKardexCierres(kCie)

    const combDoc = abSaldos.find(d => d.id === 'combustibles') || abSaldos[0] || { gasolina: 0, diesel: 0 }
    setAbastSaldos({ gasolina: Number(combDoc.gasolina) || 0, diesel: Number(combDoc.diesel) || 0 })
    setAbastEntradas(abIn)
    setAbastSalidas(abOut)

    const salidasCombinadas = oSal.length > 0
      ? [...oSal.map(o => ({ ...o, destino: (o.unidadSolicitante || '').toLowerCase() })), ...sLegacy]
      : sLegacy
    const ingresosCombinados = oEnt.length > 0 ? [...oEnt, ...gLegacy] : gLegacy
    setSalidas(salidasCombinadas)
    setIngresos(ingresosCombinados)
    setLoading(false)
  }

  useEffect(() => {
    const unsubTc = suscribirCotizacionUSD(tc => { if (tc) setCotizacionBcb(Number(tc) || 12.58) })
    cargarTodo()
    return () => unsubTc()
  }, [canReadAduana])

  const analytics = useMemo(() => {
    const tc = Number(cotizacionBcb) || 12.58
    const conv = (bs) => (moneda === 'USD' ? bs / tc : bs)

    const invF = empresaFiltro ? items.filter(i => (i.empresa || 'SAJAMA S.R.L.') === empresaFiltro) : items
    const maqF = empresaFiltro ? maquinas.filter(m => (m.empresa || 'SAJAMA S.R.L.') === empresaFiltro) : maquinas
    const eqF  = empresaFiltro ? equipos.filter(e => (e.empresa || 'SAJAMA S.R.L.') === empresaFiltro) : equipos

    // Valoraciones reales sin duplicaciones
    const valorMaquinariaBs = maqF.reduce((a, m) => {
      const bs = Number(m.precio) || ((Number(m.precioUsd) || 0) * tc)
      return a + bs
    }, 0)

    const unidadesEquipos = eqF.reduce((a, e) => a + (Number(e.cantidad) || 1), 0)
    const valorEquiposBs = eqF.reduce((a, e) => {
      const cant = Number(e.cantidad) || 1
      const unitBs = Number(e.precioBs) || ((Number(e.precioUsd || e.precio) || 0) * tc)
      return a + cant * unitBs
    }, 0)

    const repuestos = invF.filter(i => i.categoria === 'Repuestos')
    const lubricantes = invF.filter(i => i.categoria === 'Lubricantes')
    const valorRepuestosBs = repuestos.reduce((a, i) => a + (Number(i.stock) || 0) * (Number(i.costoPromedio || i.precio) || 0), 0)
    const valorLubricantesBs = lubricantes.reduce((a, i) => a + (Number(i.stock) || 0) * (Number(i.costoPromedio || i.precio) || 0), 0)
    const valorOtrosInvBs = invF
      .filter(i => i.categoria !== 'Repuestos' && i.categoria !== 'Lubricantes')
      .reduce((a, i) => a + (Number(i.stock) || 0) * (Number(i.costoPromedio || i.precio) || 0), 0)
    const valorInventarioBs = valorRepuestosBs + valorLubricantesBs + valorOtrosInvBs

    // Combustibles (tanque global; si se filtra empresa no se prorratea artificialmente, se muestra solo en vista global)
    const precioPromDiesel = abastEntradas.filter(e => e.combustible !== 'Gasolina').at(-1)?.precioUnitario || 3.72
    const precioPromGas = abastEntradas.filter(e => e.combustible === 'Gasolina').at(-1)?.precioUnitario || 3.74
    const valorCombustibleBs = empresaFiltro
      ? 0
      : (abastSaldos.diesel * Number(precioPromDiesel)) + (abastSaldos.gasolina * Number(precioPromGas))
    const totalLitrosTanque = abastSaldos.diesel + abastSaldos.gasolina

    const patrimonioTotalBs = valorMaquinariaBs + valorEquiposBs + valorInventarioBs + valorCombustibleBs
    const valorFlotaBs = valorMaquinariaBs + valorEquiposBs

    // Salud de Inventario (Repuestos + Lubricantes)
    const sinStock = invF.filter(i => !i.stock || Number(i.stock) === 0).length
    const stockBajo = invF.filter(i => i.stockMin && Number(i.stock) > 0 && Number(i.stock) <= Number(i.stockMin)).length
    const sinPrecio = invF.filter(i => !i.precio || Number(i.precio) === 0).length
    const stockOptimo = Math.max(0, invF.length - sinStock - stockBajo)
    const saludPct = invF.length > 0 ? (stockOptimo / invF.length) * 100 : 0

    // Cobertura aduanera
    const crucesMaq = buscarMaquinasConAduana('', maqF, aduanaDocs)
    const maqCon4Docs = crucesMaq.filter(c => c.resumen.completo).length
    const coberturaAduanaPct = maqF.length > 0 ? (maqCon4Docs / maqF.length) * 100 : 0

    // Distribución Patrimonial (Donut Chart)
    const rawDonut = [
      { name: isZh ? '重型机械' : 'Maquinaria',  bs: valorMaquinariaBs },
      { name: isZh ? '小型设备' : 'Equipos',     bs: valorEquiposBs },
      { name: isZh ? '零备件'   : 'Repuestos',   bs: valorRepuestosBs + valorOtrosInvBs },
      { name: isZh ? '润滑油品' : 'Lubricantes', bs: valorLubricantesBs },
      { name: isZh ? '燃油库存' : 'Combustible', bs: valorCombustibleBs },
    ].filter(d => d.bs > 0)

    const donutTotal = rawDonut.reduce((a, d) => a + d.bs, 0) || 1
    const donutData = rawDonut.map((d, idx) => ({
      ...d,
      value: Math.round(conv(d.bs)),
      pct: Math.round((d.bs / donutTotal) * 100),
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
    }))

    // Flujo quincenal / mensual Entradas vs Salidas (Sep..Dic -> 8 puntos como en el gráfico de referencia)
    const periodosQuincena = [
      { key: '2026-09-1', label: 'Sep Q1' },
      { key: '2026-09-2', label: 'Sep Q2' },
      { key: '2026-10-1', label: 'Oct Q1' },
      { key: '2026-10-2', label: 'Oct Q2' },
      { key: '2026-11-1', label: 'Nov Q1' },
      { key: '2026-11-2', label: 'Nov Q2' },
      { key: '2026-12-1', label: 'Dic Q1' },
      { key: '2026-12-2', label: 'Dic Q2' },
    ]
    const buckets = Object.fromEntries(periodosQuincena.map(p => [p.key, { name: p.label, entradas: 0, salidas: 0 }]))
    const toBucketKey = (fechaStr) => {
      if (!fechaStr || fechaStr.length < 10) return null
      const ym = fechaStr.slice(0, 7)
      const day = parseInt(fechaStr.slice(8, 10), 10) || 1
      const q = day <= 15 ? '1' : '2'
      return `${ym}-${q}`
    }

    // Sumar órdenes de entrada/salida + movimientos Kardex + compras/despachos combustible
    ingresos.forEach(o => {
      const k = toBucketKey(o.fecha)
      if (k && buckets[k]) buckets[k].entradas += Number(o.montoTotal) || 0
    })
    salidas.forEach(o => {
      const k = toBucketKey(o.fecha)
      if (k && buckets[k]) buckets[k].salidas += Number(o.montoTotal) || 0
    })
    kardexMovs.forEach(m => {
      const k = toBucketKey(m.fecha)
      if (!k || !buckets[k]) return
      const monto = Number(m.costoTotalMovimiento) || 0
      if (m.deltaStock > 0) buckets[k].entradas += monto
      else if (m.deltaStock < 0) buckets[k].salidas += monto
    })
    if (!empresaFiltro) {
      abastEntradas.forEach(e => {
        const k = toBucketKey(e.fecha)
        if (k && buckets[k]) buckets[k].entradas += Number(e.precioTotal) || 0
      })
      abastSalidas.forEach(s => {
        const k = toBucketKey(s.fecha)
        if (k && buckets[k]) buckets[k].salidas += Number(s.precioTotal) || 0
      })
    }

    const flujoMensual = periodosQuincena.map(p => ({
      name: p.label,
      entradas: Math.round(conv(buckets[p.key].entradas)),
      salidas: Math.round(conv(buckets[p.key].salidas)),
    }))

    // Evolución de Cierres Kardex (Sep, Oct, Nov cerrados + Dic vivo)
    const cierresOrdenados = [...kardexCierres].sort((a, b) => (a.periodo || '').localeCompare(b.periodo || ''))
    const nombresMes = { '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Dic' }
    const evolucionKardex = [
      ...cierresOrdenados.slice(-3).map(c => ({
        name: nombresMes[c.periodo?.slice(5, 7)] || c.periodo,
        periodo: c.periodo,
        valor: Math.round(conv(Number(c.valorFinalBs) || 0)),
        valorBs: Number(c.valorFinalBs) || 0,
      })),
      {
        name: 'Dic',
        periodo: '2026-12',
        valor: Math.round(conv(valorInventarioBs)),
        valorBs: valorInventarioBs,
      },
    ]

    const primerCierreBs = evolucionKardex[0]?.valorBs || valorInventarioBs || 1
    const variacionKardexPct = primerCierreBs > 0
      ? ((valorInventarioBs - primerCierreBs) / primerCierreBs) * 100
      : 0

    // Salidas por destino (4 destinos de Lista Maestra)
    const porDestino = ['taller', 'ventas', 'transporte', 'bajas'].map((d, idx) => ({
      key: d,
      name: {
        taller:     isZh ? '机修车间' : 'Taller',
        ventas:     isZh ? '销售出库' : 'Ventas',
        transporte: isZh ? '车队运输' : 'Transporte',
        bajas:      isZh ? '报废核销' : 'Bajas',
      }[d],
      value: salidas.filter(s => s.destino === d).length,
      color: DESTINO_COLORS[idx % DESTINO_COLORS.length],
    })).filter(d => d.value > 0)

    // Consolidado por empresa (5 empresas)
    const porEmpresa = EMPRESAS.map(emp => {
      const mList = maquinas.filter(m => (m.empresa || 'SAJAMA S.R.L.') === emp)
      const eList = equipos.filter(e => (e.empresa || 'SAJAMA S.R.L.') === emp)
      const iList = items.filter(i => (i.empresa || 'SAJAMA S.R.L.') === emp)
      const vMaq = mList.reduce((a, m) => a + (Number(m.precio) || (Number(m.precioUsd) || 0) * tc), 0)
      const vEq = eList.reduce((a, e) => a + (Number(e.cantidad) || 1) * (Number(e.precioBs) || (Number(e.precioUsd || e.precio) || 0) * tc), 0)
      const vInv = iList.reduce((a, i) => a + (Number(i.stock) || 0) * (Number(i.costoPromedio || i.precio) || 0), 0)
      return {
        empresa: emp,
        maquinas: mList.length,
        equiposUn: eList.reduce((a, e) => a + (Number(e.cantidad) || 1), 0),
        itemsInv: iList.length,
        totalBs: vMaq + vEq + vInv,
        total: conv(vMaq + vEq + vInv),
      }
    })

    // Estados de Maquinaria
    const estadosMaqMap = {}
    maqF.forEach(m => {
      const st = m.estado || 'Sin estado'
      estadosMaqMap[st] = (estadosMaqMap[st] || 0) + 1
    })
    const estadosMaquinaria = Object.entries(estadosMaqMap).map(([estado, cantidad]) => ({ estado, cantidad }))

    return {
      tc,
      conv,
      invF,
      maqF,
      eqF,
      repuestos,
      lubricantes,
      unidadesEquipos,
      valorMaquinariaBs,
      valorEquiposBs,
      valorRepuestosBs,
      valorLubricantesBs,
      valorInventarioBs,
      valorCombustibleBs,
      totalLitrosTanque,
      patrimonioTotalBs,
      valorFlotaBs,
      sinStock,
      stockBajo,
      sinPrecio,
      stockOptimo,
      saludPct,
      maqCon4Docs,
      coberturaAduanaPct,
      donutData,
      flujoMensual,
      evolucionKardex,
      variacionKardexPct,
      porDestino,
      porEmpresa,
      estadosMaquinaria,
    }
  }, [
    items, maquinas, equipos, aduanaDocs, salidas, ingresos,
    kardexMovs, kardexCierres, abastSaldos, abastEntradas, abastSalidas,
    cotizacionBcb, empresaFiltro, moneda, isZh
  ])

  const imprimirInformeGerencia = () => {
    const a = analytics
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Informe Ejecutivo Gerencia - SAJAMA 4x4</title>
    <style>
      body{font-family:Arial,sans-serif;color:#111;padding:18px;font-size:11px}
      h1{color:#16241F;font-size:18px;margin:0 0 4px}
      .sub{color:#555;margin-bottom:14px}
      .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
      .kpi{border:1px solid #cbd5cf;border-top:4px solid #16241F;border-radius:6px;padding:10px}
      .kpi b{font-size:15px;display:block;margin-top:4px;color:#16241F}
      table{width:100%;border-collapse:collapse;margin-top:10px}
      th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}
      th{background:#eef2f0;color:#16241F}
      .right{text-align:right}
    </style></head><body>
      <h1>SAJAMA S.R.L. · INFORME EJECUTIVO CONSOLIDADO DE GERENCIA</h1>
      <div class="sub">Filtro empresa: <b>${empresaFiltro || 'Todas las empresas'}</b> · Moneda: <b>${moneda}</b> (TC BCB: 1 USD = ${a.tc.toFixed(2)} BOB)</div>
      <div class="kpis">
        <div class="kpi">Patrimonio Consolidado<b>${fmtFull(a.conv(a.patrimonioTotalBs), moneda)}</b></div>
        <div class="kpi">Flota Maquinaria y Equipos<b>${fmtFull(a.conv(a.valorFlotaBs), moneda)}</b></div>
        <div class="kpi">Almacén Repuestos y Lubricantes<b>${fmtFull(a.conv(a.valorInventarioBs), moneda)}</b></div>
        <div class="kpi">Salud de Stock (${a.invF.length} ítems)<b>${a.saludPct.toFixed(1)}% Óptimo</b></div>
      </div>
      <h3>Balance por Dominio Operativo</h3>
      <table>
        <thead><tr><th>Dominio</th><th>Cantidad</th><th class="right">Valor (${moneda})</th></tr></thead>
        <tbody>
          <tr><td>Maquinaria Pesada</td><td>${a.maqF.length} unidades</td><td class="right">${fmtFull(a.conv(a.valorMaquinariaBs), moneda)}</td></tr>
          <tr><td>Equipos Auxiliares</td><td>${a.eqF.length} registros (${a.unidadesEquipos} un.)</td><td class="right">${fmtFull(a.conv(a.valorEquiposBs), moneda)}</td></tr>
          <tr><td>Repuestos OEM</td><td>${a.repuestos.length} ítems</td><td class="right">${fmtFull(a.conv(a.valorRepuestosBs), moneda)}</td></tr>
          <tr><td>Lubricantes y Fluidos</td><td>${a.lubricantes.length} ítems</td><td class="right">${fmtFull(a.conv(a.valorLubricantesBs), moneda)}</td></tr>
          <tr><td>Combustibles en Tanque</td><td>Diésel ${abastSaldos.diesel} L · Gasolina ${abastSaldos.gasolina} L</td><td class="right">${fmtFull(a.conv(a.valorCombustibleBs), moneda)}</td></tr>
        </tbody>
      </table>
      <h3>Consolidado por Empresa</h3>
      <table>
        <thead><tr><th>Empresa</th><th>Maquinarias</th><th>Equipos (un.)</th><th>Repuestos/Lub.</th><th class="right">Valor Total (${moneda})</th></tr></thead>
        <tbody>
          ${a.porEmpresa.map(e => `<tr><td>${e.empresa}</td><td>${e.maquinas}</td><td>${e.equiposUn}</td><td>${e.itemsInv}</td><td class="right"><b>${fmtFull(e.total, moneda)}</b></td></tr>`).join('')}
        </tbody>
      </table>
      <script>window.onload=()=>setTimeout(()=>window.print(),300)</script>
    </body></html>`
    abrirVentanaImpresion(html, 'width=1100,height=780')
  }

  if (loading) return <PageLoader />

  const topItems = [...analytics.invF]
    .filter(i => filtroTopCat === 'Todos' || i.categoria === filtroTopCat)
    .sort((a, b) => ((Number(b.stock) || 0) * (Number(b.costoPromedio || b.precio) || 0)) - ((Number(a.stock) || 0) * (Number(a.costoPromedio || a.precio) || 0)))
    .slice(0, 10)

  const totalDespachadoL = abastSalidas.reduce((a, s) => a + (Number(s.cantidad) || 0), 0)
  const totalCompradoL = abastEntradas.reduce((a, e) => a + (Number(e.cantidad) || 0), 0)

  return (
    <div className="space-y-6">
      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* TABLERO EJECUTIVO DE GERENCIA — DISEÑO INSPIRADO EN REFERENCIA    */}
      {/* PALETA OFICIAL SAJAMA 4x4 (#101B17 / #16241F / #E4D825 / #22C55E) */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0F1A16] via-[#15241F] to-[#1A2E27] border border-[#2B463B] p-5 sm:p-6 text-white shadow-xl space-y-5">
        {/* Encabezado ejecutivo + controles */}
        <div className="flex items-center justify-between flex-wrap gap-3 pb-3 border-b border-white/10">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex items-center gap-2">
              <span className="w-2.5 h-6 rounded-full bg-[#E4D825] inline-block" />
              {isZh ? '管理层综合决策报表中心' : 'Panel Ejecutivo de Reportes — Gerencia'}
            </h1>
            <p className="text-xs text-[#A8BEB4] mt-1">
              {isZh
                ? `整合分析：${analytics.maqF.length} 台机械 · ${analytics.unidadesEquipos} 台设备 · ${analytics.invF.length} 项零备件与润滑油 · 汇率 1 USD = ${analytics.tc.toFixed(2)} BOB`
                : `Consolidado en vivo: ${analytics.maqF.length} Maquinarias · ${analytics.eqF.length} Equipos (${analytics.unidadesEquipos} un.) · ${analytics.invF.length} Repuestos y Lubricantes · TC BCB ${analytics.tc.toFixed(2)}`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Filtro empresa */}
            <div className="flex items-center gap-1.5 bg-[#1B2F28] border border-white/15 rounded-xl px-2.5 py-1.5">
              <Building2 size={14} className="text-[#E4D825]" />
              <select
                value={empresaFiltro}
                onChange={(e) => setEmpresaFiltro(e.target.value)}
                className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
              >
                <option value="" className="text-gray-900">{isZh ? '全部公司' : 'Todas las empresas'}</option>
                {EMPRESAS.map(emp => (
                  <option key={emp} value={emp} className="text-gray-900">{emp}</option>
                ))}
              </select>
            </div>

            {/* Selector moneda Bs / USD */}
            <div className="inline-flex rounded-xl bg-[#1B2F28] border border-white/15 p-0.5 text-xs font-bold">
              {['Bs', 'USD'].map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMoneda(m)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    moneda === m ? 'bg-[#E4D825] text-[#101B17]' : 'text-[#A8BEB4] hover:text-white'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={cargarTodo}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold inline-flex items-center gap-1 transition"
              title={isZh ? '刷新' : 'Actualizar datos'}
            >
              <RefreshCw size={13} />
            </button>

            <button
              type="button"
              onClick={imprimirInformeGerencia}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Printer size={13} className="text-[#E4D825]" /> {isZh ? '打印报告' : 'Informe PDF'}
            </button>

            <button
              type="button"
              onClick={() => exportarInventarioExcel(analytics.invF)}
              className="px-3 py-1.5 rounded-xl bg-[#E4D825] hover:bg-[#d6ca1e] text-[#101B17] text-xs font-extrabold inline-flex items-center gap-1.5 transition shadow-sm"
            >
              <Download size={13} /> {isZh ? '导出 Excel' : 'Excel Almacén'}
            </button>
          </div>
        </div>

        {/* ── FILA 1: 4 TARJETAS KPI EJECUTIVAS (replicando el top row de la imagen) ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1 */}
          <div className="rounded-xl bg-[#1C3028]/95 border border-white/10 p-4 shadow-md hover:border-[#E4D825]/40 transition">
            <p className="text-xs font-medium text-[#B8CCC3]">
              {isZh ? '集团合并总资产估值' : 'Patrimonio Total Consolidado'}
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold text-white mt-2 tracking-tight font-mono">
              {fmtCompact(analytics.conv(analytics.patrimonioTotalBs), moneda)}
            </p>
            <div className="flex items-center justify-between mt-2 text-xs">
              <span className="inline-flex items-center gap-1 font-bold text-[#4ADE80]">
                <TrendingUp size={13} /> ▲ {analytics.maqF.length + analytics.eqF.length + analytics.invF.length} {isZh ? '项在册资产' : 'activos totales'}
              </span>
              <span className="text-[10px] text-[#94ABA0] font-mono">
                {fmtFull(analytics.conv(analytics.patrimonioTotalBs), moneda)}
              </span>
            </div>
          </div>

          {/* KPI 2 */}
          <div className="rounded-xl bg-[#1C3028]/95 border border-white/10 p-4 shadow-md hover:border-[#E4D825]/40 transition">
            <p className="text-xs font-medium text-[#B8CCC3]">
              {isZh ? '重型机械与设备资产总值' : 'Flota Maquinaria y Equipos'}
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold text-white mt-2 tracking-tight font-mono">
              {fmtCompact(analytics.conv(analytics.valorFlotaBs), moneda)}
            </p>
            <div className="flex items-center justify-between mt-2 text-xs">
              <span className="inline-flex items-center gap-1 font-bold text-[#E4D825]">
                <Truck size={13} /> {analytics.maqF.length} Maq. · {analytics.unidadesEquipos} Eq.
              </span>
              {canReadAduana && analytics.maqF.length > 0 && (
                <span className="text-[10px] text-[#4ADE80] font-semibold">
                  ✓ {analytics.maqCon4Docs}/{analytics.maqF.length} Aduana
                </span>
              )}
            </div>
          </div>

          {/* KPI 3 */}
          <div className="rounded-xl bg-[#1C3028]/95 border border-white/10 p-4 shadow-md hover:border-[#E4D825]/40 transition">
            <p className="text-xs font-medium text-[#B8CCC3]">
              {isZh ? '仓库健康度 (零备件+润滑油)' : 'Salud de Almacén (Stock Óptimo)'}
            </p>
            <div className="flex items-baseline gap-2 mt-2">
              <p className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight font-mono">
                {analytics.saludPct.toFixed(1)}%
              </p>
              <span className={`inline-flex items-center gap-0.5 text-xs font-bold ${analytics.saludPct >= 75 ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                {analytics.saludPct >= 75 ? '▲' : '▼'} {analytics.stockOptimo}/{analytics.invF.length}
              </span>
            </div>
            <div className="flex items-center gap-3 mt-2 text-[11px]">
              <span className="text-[#F87171] font-semibold">▼ {analytics.sinStock} {isZh ? '缺货' : 'sin stock'}</span>
              <span className="text-[#FBBF24] font-semibold">● {analytics.stockBajo} {isZh ? '低库存' : 'stock bajo'}</span>
            </div>
          </div>

          {/* KPI 4 */}
          <div className="rounded-xl bg-[#1C3028]/95 border border-white/10 p-4 shadow-md hover:border-[#E4D825]/40 transition">
            <p className="text-xs font-medium text-[#B8CCC3]">
              {isZh ? '零备件与润滑油账面余额' : 'Capital Repuestos y Lubricantes'}
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold text-white mt-2 tracking-tight font-mono">
              {fmtCompact(analytics.conv(analytics.valorInventarioBs), moneda)}
            </p>
            <div className="flex items-center justify-between mt-2 text-xs text-[#A8BEB4]">
              <span>{analytics.repuestos.length} Rep. · {analytics.lubricantes.length} Lub.</span>
              <span className="font-mono text-[#38BDF8] font-semibold">
                ⛽ {analytics.totalLitrosTanque.toLocaleString()} L
              </span>
            </div>
          </div>
        </div>

        {/* ── FILA 2: COMBO CHART (8 cols) + DONUT CHART (4 cols) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Izquierda: Flujo Entradas vs Salidas (Barras Doradas + Línea con puntos) */}
          <div className="lg:col-span-8 rounded-xl bg-[#1C3028]/90 border border-white/10 p-4 sm:p-5">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white">
                  {isZh ? '月度入库与出库流转对比' : 'Entradas vs. Salidas Operativas (Sep – Dic)'}
                </h2>
                <p className="text-[11px] text-[#9EB3A9]">
                  {isZh ? '汇总入库单、出库单、财务卡片账及燃油流水' : `Flujo valorado en ${moneda} combinando Órdenes, Kardex y Abastecimiento`}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#CBD5CF]">
                  <span className="w-3.5 h-1.5 rounded-full bg-[#38BDF8]" />
                  {isZh ? '入库 / 采购' : 'Entradas'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#CBD5CF]">
                  <span className="w-3.5 h-2.5 rounded-sm bg-[#E4D825]" />
                  {isZh ? '出库 / 消耗' : 'Salidas'}
                </span>
              </div>
            </div>

            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={analytics.flujoMensual} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="sajamaGoldBar" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#F5E942" />
                      <stop offset="100%" stopColor="#C4B212" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#CBD5CF', fontSize: 11 }} axisLine={{ stroke: 'rgba(255,255,255,0.12)' }} tickLine={false} />
                  <YAxis tick={{ fill: '#9EB3A9', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => fmtCompact(v, moneda).replace(' Bs', '').replace('USD ', '$')} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#101B17', border: '1px solid #2F4C40', borderRadius: '10px', fontSize: '12px', color: '#fff' }}
                    formatter={(value, name) => [fmtFull(value, moneda), name === 'entradas' ? (isZh ? '入库总额' : 'Entradas') : (isZh ? '出库总额' : 'Salidas')]}
                  />
                  <Bar dataKey="salidas" name="salidas" fill="url(#sajamaGoldBar)" radius={[4, 4, 0, 0]} maxBarSize={30} />
                  <Line
                    type="monotone"
                    dataKey="entradas"
                    name="entradas"
                    stroke="#38BDF8"
                    strokeWidth={3}
                    dot={{ r: 4.5, fill: '#38BDF8', stroke: '#101B17', strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#E4D825', stroke: '#fff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Derecha: Distribución Patrimonial (Donut + Leyenda % lateral como la imagen) */}
          <div className="lg:col-span-4 rounded-xl bg-[#1C3028]/90 border border-white/10 p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">
                {isZh ? '集团资产结构分布' : 'Distribución Patrimonial'}
              </h2>
              <p className="text-[11px] text-[#9EB3A9]">
                {isZh ? '按机械、设备、零备件、润滑油及燃油占比' : 'Peso real por dominio (sin duplicación)'}
              </p>
            </div>

            <div className="grid grid-cols-12 items-center gap-2 my-2">
              <div className="col-span-6 h-[195px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.donutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={40}
                      outerRadius={74}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {analytics.donutData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: '#101B17', border: '1px solid #2F4C40', borderRadius: '10px', fontSize: '12px', color: '#fff' }}
                      formatter={(val) => fmtFull(val, moneda)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="col-span-6 space-y-2.5 pl-1">
                {analytics.donutData.map((d) => (
                  <div key={d.name} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
                      <span className="text-[#DCE6E1] truncate">{d.name}</span>
                    </div>
                    <span className="font-extrabold text-white font-mono shrink-0">{d.pct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── FILA 3: 3 PANELES EJECUTIVOS INFERIORES (Gauge + Balance 4 filas + Evolución con Flecha) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Panel 1: Velocímetro de Salud Operativa */}
          <div className="rounded-xl bg-[#1C3028]/90 border border-white/10 p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-bold text-white">
                {isZh ? '库存健康度与清关达标率' : 'Índice de Salud de Almacén'}
              </h3>
              {canReadAduana && analytics.maqF.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22C55E]/15 text-[#4ADE80] text-[10px] font-bold">
                  <ShieldCheck size={11} /> Aduana {analytics.coberturaAduanaPct.toFixed(0)}%
                </span>
              )}
            </div>
            <GaugeSaludInventario
              porcentaje={analytics.saludPct}
              labelBajo={isZh ? '低' : 'Bajo'}
              labelAlto={isZh ? '高' : 'Alto'}
              subtitulo={
                isZh
                  ? `${analytics.stockOptimo} / ${analytics.invF.length} 项零备件及润滑油处于安全库存`
                  : `${analytics.stockOptimo} de ${analytics.invF.length} repuestos y lubricantes en stock óptimo`
              }
            />
          </div>

          {/* Panel 2: Balance Consolidado por Módulo (4 filas exactas como "Reporte de Ingresos") */}
          <div className="rounded-xl bg-[#1C3028]/90 border border-white/10 p-4 sm:p-5 flex flex-col justify-between">
            <h3 className="text-sm font-bold text-white mb-3">
              {isZh ? '各业务模块资产汇总表' : 'Resumen Consolidado para Gerencia'}
            </h3>
            <div className="divide-y divide-white/10 text-xs sm:text-sm flex-1 flex flex-col justify-center">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#B8CCC3]">{isZh ? '重型机械' : 'Maquinaria Pesada'} ({analytics.maqF.length})</span>
                <span className="font-extrabold font-mono text-white">{fmtFull(analytics.conv(analytics.valorMaquinariaBs), moneda)}</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#B8CCC3]">{isZh ? '辅助设备' : 'Equipos Auxiliares'} ({analytics.unidadesEquipos} un.)</span>
                <span className="font-extrabold font-mono text-white">{fmtFull(analytics.conv(analytics.valorEquiposBs), moneda)}</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#B8CCC3]">{isZh ? '零备件与润滑油' : 'Repuestos y Lubricantes'} ({analytics.invF.length})</span>
                <span className="font-extrabold font-mono text-[#E4D825]">{fmtFull(analytics.conv(analytics.valorInventarioBs), moneda)}</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#B8CCC3]">{isZh ? '卡片账资产增长率' : 'Variación Cierres Kardex'}</span>
                <span className={`font-extrabold font-mono inline-flex items-center gap-1 ${analytics.variacionKardexPct >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'}`}>
                  {analytics.variacionKardexPct >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                  {analytics.variacionKardexPct >= 0 ? '+' : ''}{analytics.variacionKardexPct.toFixed(1)}%
                </span>
              </div>
            </div>
          </div>

          {/* Panel 3: Evolución Patrimonial de Cierres Kardex (Barras Esmeralda + Línea Tendencia Verde) */}
          <div className="rounded-xl bg-[#1C3028]/90 border border-white/10 p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-white">
                {isZh ? '月度结账存货净值趋势' : 'Evolución Cierres Kardex'}
              </h3>
              <span className="text-[11px] font-mono text-[#4ADE80] font-bold">
                {kardexCierres.length} {isZh ? '次已结账' : 'cierres'}
              </span>
            </div>

            <div className="h-[168px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={analytics.evolucionKardex} margin={{ top: 12, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="sajamaEmeraldBar" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#34D399" />
                      <stop offset="100%" stopColor="#0F766E" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#CBD5CF', fontSize: 11 }} axisLine={{ stroke: 'rgba(255,255,255,0.12)' }} tickLine={false} />
                  <YAxis tick={{ fill: '#9EB3A9', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => fmtCompact(v, moneda).replace(' Bs', '').replace('USD ', '$')} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#101B17', border: '1px solid #2F4C40', borderRadius: '10px', fontSize: '12px', color: '#fff' }}
                    formatter={(val) => [fmtFull(val, moneda), isZh ? '期末净值' : 'Patrimonio almacén']}
                  />
                  <Bar dataKey="valor" fill="url(#sajamaEmeraldBar)" radius={[5, 5, 0, 0]} maxBarSize={36} />
                  <Line
                    type="monotone"
                    dataKey="valor"
                    stroke="#84CC16"
                    strokeWidth={3}
                    dot={{ r: 4, fill: '#84CC16', stroke: '#101B17', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* SECCIÓN OPERATIVA DE DETALLE POR PESTAÑAS (ANÁLISIS GERENCIAL)    */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <div className="flex gap-2 border-b border-gray-200 pb-2 overflow-x-auto">
        {[
          { id: 'inventario',  icon: Package, label: isZh ? '零备件与润滑油明细 (260)' : `Repuestos y Lubricantes (${analytics.invF.length})` },
          { id: 'flota',       icon: Truck,   label: isZh ? '机械与设备公司分布' : `Flota Maquinaria y Equipos (${analytics.maqF.length + analytics.eqF.length})` },
          { id: 'combustible', icon: Fuel,    label: isZh ? '燃油库存与派送分析' : 'Abastecimiento y Combustibles' },
        ].map(t => {
          const Icon = t.icon
          const active = tabDetalle === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTabDetalle(t.id)}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition whitespace-nowrap ${
                active ? 'bg-[#16241F] text-[#E4D825] shadow-sm' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Icon size={15} /> {t.label}
            </button>
          )
        })}
      </div>

      {/* TAB 1: REPUESTOS Y LUBRICANTES (ALERTAS + DESTINOS + TOP 10) */}
      {tabDetalle === 'inventario' && (
        <div className="space-y-5">
          {/* Alertas de almacén */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl p-4 border bg-red-50 border-red-200 text-red-800 flex items-center justify-between">
              <div>
                <p className="text-3xl font-black font-mono">{analytics.sinStock}</p>
                <p className="text-sm font-semibold">{isZh ? '缺货断货项目' : 'Ítems sin stock (agotados)'}</p>
              </div>
              <AlertTriangle size={28} className="text-red-500 opacity-80" />
            </div>
            <div className="rounded-xl p-4 border bg-amber-50 border-amber-200 text-amber-800 flex items-center justify-between">
              <div>
                <p className="text-3xl font-black font-mono">{analytics.stockBajo}</p>
                <p className="text-sm font-semibold">{isZh ? '库存预警 (再订货点)' : 'En punto de reorden (stock bajo)'}</p>
              </div>
              <AlertTriangle size={28} className="text-amber-500 opacity-80" />
            </div>
            <div className="rounded-xl p-4 border bg-orange-50 border-orange-200 text-orange-800 flex items-center justify-between">
              <div>
                <p className="text-3xl font-black font-mono">{analytics.sinPrecio}</p>
                <p className="text-sm font-semibold">{isZh ? '未核定单价物料' : 'Ítems sin precio asignado'}</p>
              </div>
              <Package size={28} className="text-orange-500 opacity-80" />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Repuestos vs Lubricantes */}
            <div className="card">
              <h3 className="mb-3">{isZh ? '零备件 vs 润滑油在库对比' : 'Comparativa Almacén: Repuestos vs. Lubricantes'}</h3>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[
                      {
                        name: isZh ? '零备件 (Repuestos)' : 'Repuestos',
                        stock: analytics.repuestos.reduce((a, i) => a + (Number(i.stock) || 0), 0),
                        valor: Math.round(analytics.conv(analytics.valorRepuestosBs)),
                      },
                      {
                        name: isZh ? '润滑油 (Lubricantes)' : 'Lubricantes',
                        stock: analytics.lubricantes.reduce((a, i) => a + (Number(i.stock) || 0), 0),
                        valor: Math.round(analytics.conv(analytics.valorLubricantesBs)),
                      },
                    ]}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E7E4" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val, key) => key === 'valor' ? [fmtFull(val, moneda), 'Valor'] : [`${Number(val).toLocaleString()} un.`, 'Unidades']} />
                    <Bar dataKey="stock" fill="#16241F" radius={[6, 6, 0, 0]} maxBarSize={64} name="stock" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Salidas por destino */}
            <div className="card">
              <div className="flex items-center justify-between mb-3">
                <h3>{isZh ? '出库去向分布' : 'Salidas por destino'}</h3>
                <span className="text-xs font-mono font-bold text-gray-500">
                  {salidas.length} {isZh ? '笔出库' : 'órdenes'} ({salidas.filter(s => s.estado === 'pendiente').length} {isZh ? '待处理' : 'pendientes'})
                </span>
              </div>
              {analytics.porDestino.length === 0 ? (
                <p className="text-gray-400 text-sm text-center py-16">{isZh ? '暂无出库统计记录' : 'Sin salidas registradas'}</p>
              ) : (
                <div className="grid grid-cols-12 items-center">
                  <div className="col-span-7 h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={analytics.porDestino} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={78} paddingAngle={2}>
                          {analytics.porDestino.map((d, idx) => <Cell key={idx} fill={d.color} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="col-span-5 space-y-2.5 text-xs">
                    {analytics.porDestino.map(d => (
                      <div key={d.key} className="flex items-center justify-between border-b border-gray-100 pb-1.5">
                        <span className="flex items-center gap-2 font-medium text-gray-700">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                          {d.name}
                        </span>
                        <span className="font-mono font-bold text-gray-900">{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Top 10 Repuestos y Lubricantes por valor en libros */}
          <div className="card">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
              <h3>{isZh ? '账面价值前 10 名零备件与润滑油' : 'Top 10 Repuestos y Lubricantes por Valor en Libros'}</h3>
              <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-xs font-semibold">
                {['Todos', 'Repuestos', 'Lubricantes'].map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFiltroTopCat(cat)}
                    className={`px-3 py-1 rounded-md transition ${
                      filtroTopCat === cat ? 'bg-[#16241F] text-white' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="table-auto w-full">
                <thead>
                  <tr>
                    {['#', isZh ? '编码' : 'Código', isZh ? '物料描述' : 'Descripción', isZh ? '类别' : 'Categoría', isZh ? '库存' : 'Stock', isZh ? '单价' : 'Costo Unit.', isZh ? '总价值' : `Valor Total (${moneda})`].map(h => (
                      <th key={h} className="th">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {topItems.map((it, idx) => {
                    const unitBs = Number(it.costoPromedio || it.precio) || 0
                    const valBs = (Number(it.stock) || 0) * unitBs
                    return (
                      <tr key={it.id} className="tr-hover">
                        <td className="td text-xs text-gray-400">{idx + 1}</td>
                        <td className="td font-mono font-semibold text-primary">{it.codigo}</td>
                        <td className="td font-medium">
                          <div>{(isZh && it.descripcionZh) ? it.descripcionZh : it.descripcion}</div>
                          {it.modelo && <span className="text-[11px] text-gray-400 font-mono">Mod: {it.modelo}</span>}
                        </td>
                        <td className="td">
                          <span className={`badge ${it.categoria === 'Lubricantes' ? 'bg-amber-100 text-amber-900' : 'bg-[#EEF2F0] text-[#16241F]'}`}>
                            {it.categoria}
                          </span>
                        </td>
                        <td className="td font-bold text-emerald-700 font-mono">{it.stock ?? 0} {it.unidad}</td>
                        <td className="td font-mono text-xs">{fmtFull(analytics.conv(unitBs), moneda)}</td>
                        <td className="td font-mono font-bold text-primary">{fmtFull(analytics.conv(valBs), moneda)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FLOTA MAQUINARIA Y EQUIPOS + CONSOLIDADO POR EMPRESA */}
      {tabDetalle === 'flota' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 card">
            <h3 className="mb-4">{isZh ? '集团各公司资产估值汇总' : 'Consolidado Patrimonial por Empresa'}</h3>
            <div className="overflow-x-auto">
              <table className="table-auto w-full">
                <thead>
                  <tr>
                    {[isZh ? '公司' : 'Empresa', isZh ? '机械' : 'Maquinarias', isZh ? '设备(台)' : 'Equipos (un.)', isZh ? '零备件/润滑油' : 'Rep. / Lub.', isZh ? '合并总值' : `Patrimonio (${moneda})`].map(h => (
                      <th key={h} className="th">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {analytics.porEmpresa.map(e => (
                    <tr key={e.empresa} className="tr-hover">
                      <td className="td font-bold text-primary">{e.empresa}</td>
                      <td className="td font-mono font-semibold">{e.maquinas}</td>
                      <td className="td font-mono">{e.equiposUn}</td>
                      <td className="td font-mono">{e.itemsInv}</td>
                      <td className="td font-mono font-bold text-emerald-800">{fmtFull(e.total, moneda)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 card">
            <h3 className="mb-4">{isZh ? '重型机械运营状态分布' : 'Estado Actual de la Flota de Maquinaria'}</h3>
            <div className="space-y-3">
              {analytics.estadosMaquinaria.map(e => {
                const pct = analytics.maqF.length > 0 ? Math.round((e.cantidad / analytics.maqF.length) * 100) : 0
                return (
                  <div key={e.estado} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-gray-700">{e.estado}</span>
                      <span className="font-mono text-primary">{e.cantidad} ({pct}%)</span>
                    </div>
                    <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full bg-[#16241F] rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ABASTECIMIENTO Y COMBUSTIBLES */}
      {tabDetalle === 'combustible' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="card border-l-4 border-l-amber-500">
            <p className="text-xs font-semibold text-gray-500 uppercase">Stock Diésel en Tanque</p>
            <p className="text-2xl font-black text-amber-900 font-mono mt-1">{abastSaldos.diesel.toLocaleString()} L</p>
            <p className="text-xs text-emerald-700 mt-1">{abastSaldos.diesel > 500 ? 'Stock suficiente' : 'Stock bajo'}</p>
          </div>
          <div className="card border-l-4 border-l-sky-500">
            <p className="text-xs font-semibold text-gray-500 uppercase">Stock Gasolina en Tanque</p>
            <p className="text-2xl font-black text-sky-900 font-mono mt-1">{abastSaldos.gasolina.toLocaleString()} L</p>
            <p className="text-xs text-emerald-700 mt-1">{abastSaldos.gasolina > 500 ? 'Stock suficiente' : 'Stock bajo'}</p>
          </div>
          <div className="card border-l-4 border-l-emerald-600">
            <p className="text-xs font-semibold text-gray-500 uppercase">Total Comprado ({abastEntradas.length})</p>
            <p className="text-2xl font-black text-emerald-900 font-mono mt-1">+{totalCompradoL.toLocaleString()} L</p>
            <p className="text-xs text-gray-500 mt-1">
              {fmtFull(analytics.conv(abastEntradas.reduce((a, e) => a + (Number(e.precioTotal) || 0), 0)), moneda)}
            </p>
          </div>
          <div className="card border-l-4 border-l-[#16241F]">
            <p className="text-xs font-semibold text-gray-500 uppercase">Total Despachado ({abastSalidas.length})</p>
            <p className="text-2xl font-black text-[#16241F] font-mono mt-1">-{totalDespachadoL.toLocaleString()} L</p>
            <p className="text-xs text-gray-500 mt-1">
              {fmtFull(analytics.conv(abastSalidas.reduce((a, s) => a + (Number(s.precioTotal) || 0), 0)), moneda)}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
