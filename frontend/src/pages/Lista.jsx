import { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '../services/firebase'
import { Package, ArrowDownLeft, ArrowUpRight, Truck, RefreshCw, ShieldCheck, Layers } from 'lucide-react'

const leerColeccionSegura = async (nombre) => {
  try {
    const snap = await getDocs(collection(db, nombre))
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
  } catch {
    return []
  }
}

export default function Lista() {
  const { i18n } = useTranslation()
  const isZh = i18n.language === 'zh'

  const [items, setItems] = useState([])
  const [ordenesEntrada, setOrdenesEntrada] = useState([])
  const [ordenesSalida, setOrdenesSalida] = useState([])
  const [maquinarias, setMaquinarias] = useState([])
  const [equipos, setEquipos] = useState([])
  const [cargando, setCargando] = useState(true)

  const cargarResumen = async () => {
    setCargando(true)
    const [inv, oEnt, oSal, maq, eq] = await Promise.all([
      leerColeccionSegura('inventario'),
      leerColeccionSegura('ordenes_entrada'),
      leerColeccionSegura('ordenes_salida'),
      leerColeccionSegura('maquinaria'),
      leerColeccionSegura('equipos'),
    ])
    setItems(inv)
    setOrdenesEntrada(oEnt)
    setOrdenesSalida(oSal)
    setMaquinarias(maq)
    setEquipos(eq)
    setCargando(false)
  }

  useEffect(() => {
    cargarResumen()
  }, [])

  const stats = useMemo(() => {
    const totalUnidadesInv = items.reduce((a, i) => a + (Number(i.stock) || 0), 0)
    const valorTotalInv = items.reduce((a, i) => a + ((Number(i.stock) || 0) * (Number(i.costoPromedio || i.precio) || 0)), 0)
    const totalUnidadesEntrada = ordenesEntrada.reduce((a, o) => a + (Number(o.totalCantidad) || 0), 0)
    const totalUnidadesSalida = ordenesSalida.reduce((a, o) => a + (Number(o.totalCantidad) || 0), 0)
    const totalUnidadesEquipos = equipos.reduce((a, e) => a + (Number(e.cantidad) || 1), 0)

    const porFuente = {
      importacion: { ordenes: 0, unidades: 0 },
      compra:      { ordenes: 0, unidades: 0 },
      devolucion:  { ordenes: 0, unidades: 0 },
    }
    ordenesEntrada.forEach(o => {
      const k = (o.fuente || 'compra').toLowerCase()
      if (porFuente[k]) {
        porFuente[k].ordenes += 1
        porFuente[k].unidades += Number(o.totalCantidad) || 0
      }
    })

    const porDestino = {
      ventas:     { ordenes: 0, unidades: 0 },
      taller:     { ordenes: 0, unidades: 0 },
      transporte: { ordenes: 0, unidades: 0 },
      bajas:      { ordenes: 0, unidades: 0 },
    }
    ordenesSalida.forEach(o => {
      const raw = (o.unidadSolicitante || o.destino || '').toLowerCase()
      const k = raw.includes('taller') ? 'taller'
        : raw.includes('venta') ? 'ventas'
        : raw.includes('transporte') ? 'transporte'
        : raw.includes('baja') ? 'bajas'
        : raw
      if (porDestino[k]) {
        porDestino[k].ordenes += 1
        porDestino[k].unidades += Number(o.totalCantidad) || 0
      }
    })

    const categoriasKeys = ['Repuestos', 'Lubricantes', 'Maquinarias', 'Equipos', 'Insumos']
    const porCategoria = {}
    categoriasKeys.forEach(cat => {
      if (cat === 'Maquinarias') {
        const valorMaq = maquinarias.reduce((a, m) => a + (Number(m.precio) || (Number(m.precioUsd) || 0) * (Number(m.tipoCambio) || 12.58)), 0)
        porCategoria[cat] = {
          items: maquinarias.length,
          stock: maquinarias.length,
          valor: valorMaq,
          porcentaje: (items.length + maquinarias.length + equipos.length) > 0
            ? Math.round((maquinarias.length / (items.length + maquinarias.length + equipos.length)) * 100)
            : 0,
        }
      } else if (cat === 'Equipos') {
        const valorEq = equipos.reduce((a, e) => {
          const cant = Number(e.cantidad) || 1
          const unitBs = Number(e.precioBs) || ((Number(e.precioUsd || e.precio) || 0) * (Number(e.tipoCambio) || 12.58))
          return a + cant * unitBs
        }, 0)
        porCategoria[cat] = {
          items: equipos.length,
          stock: totalUnidadesEquipos,
          valor: valorEq,
          porcentaje: (items.length + maquinarias.length + equipos.length) > 0
            ? Math.round((equipos.length / (items.length + maquinarias.length + equipos.length)) * 100)
            : 0,
        }
      } else {
        const sub = items.filter(i => i.categoria === cat)
        porCategoria[cat] = {
          items: sub.length,
          stock: sub.reduce((a, i) => a + (Number(i.stock) || 0), 0),
          valor: sub.reduce((a, i) => a + ((Number(i.stock) || 0) * (Number(i.costoPromedio || i.precio) || 0)), 0),
          porcentaje: items.length > 0 ? Math.round((sub.length / items.length) * 100) : 0,
        }
      }
    })

    return {
      totalUnidadesInv,
      valorTotalInv,
      totalUnidadesEntrada,
      totalUnidadesSalida,
      totalUnidadesEquipos,
      porFuente,
      porDestino,
      porCategoria,
    }
  }, [items, ordenesEntrada, ordenesSalida, maquinarias, equipos])

  const AUTORIZADORES = [
    {
      moduloEs: 'Salidas (todas)',
      moduloZh: '出库单据 (全量)',
      autorizadores: [
        { es: 'Administrador', zh: '超级管理员' },
        { es: 'Gerencia', zh: '总经理室' },
        { es: 'Almacenero', zh: '仓库主管' },
      ]
    },
    {
      moduloEs: 'Ingresos',
      moduloZh: '入库单据',
      autorizadores: [
        { es: 'Administrador', zh: '超级管理员' },
        { es: 'Almacenero', zh: '仓库主管' },
      ]
    },
    {
      moduloEs: 'Kardex Contable y Cierres',
      moduloZh: '财务卡片账与期末结账',
      autorizadores: [
        { es: 'Administrador', zh: '超级管理员' },
        { es: 'Contabilidad', zh: '财务部' },
        { es: 'Gerencia (lectura)', zh: '总经理室 (只读)' },
      ]
    },
    {
      moduloEs: 'Aduana e Importaciones',
      moduloZh: '海关通关与进口档案',
      autorizadores: [
        { es: 'Administrador', zh: '超级管理员' },
        { es: 'Aduanas', zh: '报关专员' },
        { es: 'Gerencia', zh: '总经理室' },
        { es: 'Almacenero', zh: '仓库主管' },
      ]
    },
    {
      moduloEs: 'Reportes',
      moduloZh: '统计报表与审计',
      autorizadores: [
        { es: 'Administrador', zh: '超级管理员' },
        { es: 'Gerencia', zh: '总经理室' },
        { es: 'Contabilidad', zh: '财务部' },
        { es: 'Personal Chino', zh: '中方管理层' },
      ]
    },
    {
      moduloEs: 'Catálogo y Usuarios',
      moduloZh: '物料主目录与用户管理',
      autorizadores: [
        { es: 'Administrador', zh: '超级管理员' },
        { es: 'Almacenero (catálogo)', zh: '仓库主管 (目录)' },
      ]
    },
  ]

  const FUENTES = [
    { key: 'importacion', es: 'Importación', zh: '进口', desc: isZh ? '海关清关直接进口物资' : 'Mercadería importada directamente' },
    { key: 'compra',      es: 'Compra local', zh: '本地采购', desc: isZh ? '本地市场与供应商采购' : 'Compras a proveedores locales' },
    { key: 'devolucion',  es: 'Devolución', zh: '退货', desc: isZh ? '施工现场或部门退库物料' : 'Ítems devueltos al almacén' },
  ]

  const DESTINOS = [
    { key: 'ventas',     es: 'Ventas',          zh: '销售',     desc: isZh ? '直接向外部客户销售出库' : 'Venta directa al cliente' },
    { key: 'taller',     es: 'Taller Mecánico', zh: '维修车间', desc: isZh ? '机修车间维保领用' : 'Uso interno en taller' },
    { key: 'transporte', es: 'Transporte',      zh: '运输',     desc: isZh ? '车队或运输领用派送' : 'Salida por transporte' },
    { key: 'bajas',      es: 'Bajas',           zh: '报废',     desc: isZh ? '损坏老化报废核销' : 'Ítem dado de baja' },
  ]

  const CATEGORIAS = [
    { key: 'Repuestos',   es: 'Repuestos',   zh: '零备件', desc: isZh ? '工程机械与车辆OEM零配件' : 'Almacén · Piezas de repuesto OEM' },
    { key: 'Lubricantes', es: 'Lubricantes', zh: '润滑油品', desc: isZh ? '机油、液压油、齿轮油与润滑脂' : 'Almacén · Aceites, grasas y fluidos' },
    { key: 'Maquinarias', es: 'Maquinarias', zh: '重型机械', desc: isZh ? '机械模块实有重型设备' : 'Módulo Maquinaria · Flota pesada' },
    { key: 'Equipos',     es: 'Equipos',     zh: '小型设备', desc: isZh ? '设备模块发电机与辅助设备' : 'Módulo Equipos · Auxiliares' },
    { key: 'Insumos',     es: 'Insumos',     zh: '其他耗材', desc: isZh ? '备用耗材分类' : 'Consumibles complementarios' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="flex items-center gap-2">
            <Layers size={22} className="text-primary" />
            {isZh ? '主数据目录 / Lista Maestra' : 'Lista Maestra / 主列表'}
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {isZh
              ? '全系统实时汇总：物料分类、入库通道、出库去向与权限矩阵'
              : 'Resumen maestro dinámico de categorías, fuentes de ingreso, destinos de salida y autorizaciones'}
          </p>
        </div>
        <button
          type="button"
          onClick={cargarResumen}
          disabled={cargando}
          className="btn-secondary btn-sm flex items-center gap-1.5"
        >
          <RefreshCw size={14} className={cargando ? 'animate-spin' : ''} />
          {isZh ? '刷新统计' : 'Actualizar contadores'}
        </button>
      </div>

      {/* KPIs dinámicos globales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4 border-l-4 border-l-[#16241F] flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              {isZh ? '主库存目录' : 'Catálogo Inventario'}
            </p>
            <p className="text-2xl font-black text-gray-900 mt-1">
              {items.length.toLocaleString()} <span className="text-xs font-semibold text-gray-500">{isZh ? '项' : 'ítems'}</span>
            </p>
            <p className="text-xs text-emerald-700 font-medium mt-1">
              {stats.totalUnidadesInv.toLocaleString()} {isZh ? '件在库' : 'un. físicas'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#EEF2F0] flex items-center justify-center text-[#16241F]">
            <Package size={22} />
          </div>
        </div>

        <div className="card p-4 border-l-4 border-l-emerald-600 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              {isZh ? '入库单汇总' : 'Órdenes de Entrada'}
            </p>
            <p className="text-2xl font-black text-emerald-900 mt-1">
              {ordenesEntrada.length.toLocaleString()} <span className="text-xs font-semibold text-gray-500">{isZh ? '单' : 'órdenes'}</span>
            </p>
            <p className="text-xs text-emerald-700 font-medium mt-1">
              +{stats.totalUnidadesEntrada.toLocaleString()} {isZh ? '件入库' : 'un. ingresadas'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-700">
            <ArrowDownLeft size={22} />
          </div>
        </div>

        <div className="card p-4 border-l-4 border-l-amber-500 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              {isZh ? '出库单汇总' : 'Órdenes de Salida'}
            </p>
            <p className="text-2xl font-black text-amber-900 mt-1">
              {ordenesSalida.length.toLocaleString()} <span className="text-xs font-semibold text-gray-500">{isZh ? '单' : 'órdenes'}</span>
            </p>
            <p className="text-xs text-amber-700 font-medium mt-1">
              -{stats.totalUnidadesSalida.toLocaleString()} {isZh ? '件出库' : 'un. despachadas'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-amber-50 flex items-center justify-center text-amber-700">
            <ArrowUpRight size={22} />
          </div>
        </div>

        <div className="card p-4 border-l-4 border-l-sky-600 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              {isZh ? '机械与设备资产' : 'Flota y Equipos'}
            </p>
            <p className="text-2xl font-black text-sky-950 mt-1">
              {maquinarias.length} <span className="text-xs font-semibold text-gray-500">{isZh ? '台机械' : 'maq.'}</span> · {equipos.length} <span className="text-xs font-semibold text-gray-500">{isZh ? '类设备' : 'eq.'}</span>
            </p>
            <p className="text-xs text-sky-700 font-medium mt-1">
              {stats.totalUnidadesEquipos.toLocaleString()} {isZh ? '台设备总量' : 'un. en módulo Equipos'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-sky-50 flex items-center justify-center text-sky-700">
            <Truck size={22} />
          </div>
        </div>
      </div>

      {/* Categorías con contadores y barra de participación */}
      <div className="card">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <h3>{isZh ? '物品主类别 / Categorías' : 'Categorías de ítems / 物品类别'}</h3>
          <span className="text-xs font-semibold text-gray-500">
            {isZh ? '在库总估值' : 'Valoración catálogo'}:{' '}
            <strong className="text-primary">{Math.round(stats.valorTotalInv).toLocaleString()} Bs</strong>
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {CATEGORIAS.map(cat => {
            const c = stats.porCategoria[cat.key] || { items: 0, stock: 0, valor: 0, porcentaje: 0 }
            return (
              <div key={cat.key} className="bg-primary-pale/70 border border-primary/15 rounded-xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-primary">{isZh ? cat.zh : cat.es}</p>
                    <span className="px-2 py-0.5 rounded-full bg-primary text-white text-[11px] font-bold font-mono">
                      {c.items} {isZh ? '项' : 'ítems'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600 mt-0.5">{isZh ? cat.es : cat.zh}</p>
                  <p className="text-xs text-gray-400 mt-1">{cat.desc}</p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-primary/10 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-gray-500">{isZh ? '库存' : 'Stock'}:</span>
                    <span className="font-bold text-gray-800 font-mono">{c.stock.toLocaleString()} un.</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-gray-500">{isZh ? '估值' : 'Valor'}:</span>
                    <span className="font-semibold text-emerald-700 font-mono">{Math.round(c.valor).toLocaleString()} Bs</span>
                  </div>
                  <div className="w-full h-1.5 bg-white rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-primary rounded-full transition-all"
                      style={{ width: `${Math.max(c.porcentaje, c.items > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-right text-gray-500 font-mono">{c.porcentaje}% {isZh ? '占比' : 'del catálogo'}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Autorizaciones */}
        <div className="card">
          <h3 className="mb-4 flex items-center gap-2">
            <ShieldCheck size={18} className="text-primary" />
            {isZh ? '模块审批权限矩阵' : 'Matriz de autorizaciones'}
          </h3>
          <div className="space-y-3">
            {AUTORIZADORES.map(a => (
              <div key={a.moduloEs} className="border border-gray-100 rounded-lg p-3">
                <p className="font-semibold text-sm text-primary mb-2">
                  {isZh ? a.moduloZh : a.moduloEs}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {a.autorizadores.map(r => (
                    <span key={r.es} className="bg-primary-pale text-primary text-xs px-2 py-0.5 rounded-full font-medium">
                      {isZh ? r.zh : r.es}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          {/* Fuentes de ingreso con contadores */}
          <div className="card">
            <div className="flex items-center justify-between mb-4">
              <h3>{isZh ? '入库来源与通道' : 'Fuentes de ingreso'}</h3>
              <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                {ordenesEntrada.length} {isZh ? '笔入库单' : 'órdenes'}
              </span>
            </div>
            {FUENTES.map(f => {
              const d = stats.porFuente[f.key] || { ordenes: 0, unidades: 0 }
              return (
                <div key={f.key} className="flex items-center justify-between gap-3 py-2.5 border-b border-gray-50 last:border-0">
                  <div className="flex items-start gap-3">
                    <div className="w-2 h-2 bg-primary rounded-full mt-1.5 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">{isZh ? `${f.zh} · ${f.es}` : `${f.es} / ${f.zh}`}</p>
                      <p className="text-xs text-gray-500">{f.desc}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold font-mono">
                      {d.ordenes} {isZh ? '单' : 'órd.'}
                    </span>
                    <p className="text-[11px] text-gray-500 font-mono mt-0.5">+{d.unidades.toLocaleString()} un.</p>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Destinos de salida con contadores */}
          <div className="card">
            <div className="flex items-center justify-between mb-4">
              <h3>{isZh ? '出库去向与部门' : 'Destinos de salida'}</h3>
              <span className="text-xs font-mono font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                {ordenesSalida.length} {isZh ? '笔出库单' : 'órdenes'}
              </span>
            </div>
            {DESTINOS.map(dest => {
              const d = stats.porDestino[dest.key] || { ordenes: 0, unidades: 0 }
              return (
                <div key={dest.key} className="flex items-center justify-between gap-3 py-2.5 border-b border-gray-50 last:border-0">
                  <div className="flex items-start gap-3">
                    <div className="w-2 h-2 bg-warning rounded-full mt-1.5 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">{isZh ? `${dest.zh} · ${dest.es}` : `${dest.es} / ${dest.zh}`}</p>
                      <p className="text-xs text-gray-500">{dest.desc}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-bold font-mono">
                      {d.ordenes} {isZh ? '单' : 'órd.'}
                    </span>
                    <p className="text-[11px] text-gray-500 font-mono mt-0.5">-{d.unidades.toLocaleString()} un.</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
