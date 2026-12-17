import { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../context/AuthContext'
import { db } from '../services/firebase'
import { registrarAccion } from '../services/auditoria'
import {
  collection, doc, setDoc, updateDoc, deleteDoc,
  query, orderBy, onSnapshot, serverTimestamp
} from 'firebase/firestore'
import { PageLoader } from '../components/ui/Spinner'
import { Modal } from '../components/ui/Modal'
import { ModalVerFotoZoom } from '../components/ui/ModalVerFotoZoom'
import { EmptyState } from '../components/ui/EmptyState'
import { Confirm } from '../components/ui/Confirm'
import {
  Plus, Edit2, Trash2, Paperclip, FileArchive, ExternalLink, Loader2,
  Search, Truck, CheckCircle2, AlertCircle, Download, X, FileCheck2
} from 'lucide-react'
import { format } from 'date-fns'
import toast from 'react-hot-toast'
import {
  abrirPdfBase64,
  descargarPdfBase64,
  buscarMaquinasConAduana
} from '../utils/cruceAduana'

// Firestore limita cada documento a ~1 MiB. Como aquí guardamos hasta 4 PDFs
// codificados en base64 (que pesan ~37% más que el archivo original) dentro
// del mismo documento, limitamos cada archivo a 200 KB para dejar margen.
const MAX_PDF_BYTES = 200 * 1024 // 200 KB

// Convierte un File a un data URL en base64 (ej: "data:application/pdf;base64,....")
const leerArchivoComoBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(new Error('No se pudo leer el archivo'))
  reader.readAsDataURL(file)
})

const verPDF = (dataUrl) => {
  if (!dataUrl) return
  if (!abrirPdfBase64(dataUrl)) {
    toast.error('No se pudo abrir el PDF')
  }
}

// ── Selector de archivo con estado de subida + campo de referencia editable ──
function CampoArchivo({ label, requerido, urlActual, nombreActual, onSeleccionar, archivoSeleccionado,
  valorTexto, onCambiarTexto, placeholderTexto, textoRequerido }) {
  const { i18n } = useTranslation()
  const isZh = i18n.language === 'zh'
  const inputId = 'file-' + label.replace(/\s+/g, '-')

  const handleChange = (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (file.type !== 'application/pdf') {
      toast.error(isZh ? '仅支持PDF格式文件' : 'Solo se permiten archivos PDF')
      e.target.value = ''
      return
    }
    if (file.size > MAX_PDF_BYTES) {
      toast.error(isZh ? `PDF文件大小超出限制 (${Math.round(MAX_PDF_BYTES / 1024)} KB)` : `El PDF supera el máximo permitido (${Math.round(MAX_PDF_BYTES / 1024)} KB)`)
      e.target.value = ''
      return
    }
    onSeleccionar(file)
  }

  const nombreArchivo = archivoSeleccionado?.name || nombreActual

  return (
    <div>
      <label className="label">{label}{(requerido || textoRequerido) && ' *'}</label>
      <div className="flex items-center gap-2">
        <input
          className="input flex-1"
          value={valorTexto}
          onChange={e => onCambiarTexto(e.target.value)}
          placeholder={placeholderTexto}
        />
        <input id={inputId} type="file" accept="application/pdf" className="hidden"
          onChange={handleChange} />
        <label htmlFor={inputId} className="btn-secondary btn-sm cursor-pointer whitespace-nowrap">
          <Paperclip size={13}/> {isZh ? '上传PDF附件' : 'Adjuntar PDF'}
        </label>
        {urlActual && !archivoSeleccionado && (
          <button type="button" onClick={() => verPDF(urlActual)}
            className="p-1.5 rounded-lg hover:bg-primary-pale text-primary transition-colors" title={isZh ? '查看当前PDF' : 'Ver PDF actual'}>
            <ExternalLink size={14}/>
          </button>
        )}
      </div>
      <div className="flex items-center justify-between mt-1">
        <p className="text-xs text-gray-400">{isZh ? `仅限PDF格式，最大 ${Math.round(MAX_PDF_BYTES / 1024)} KB` : `Solo PDF, máximo ${Math.round(MAX_PDF_BYTES / 1024)} KB`}</p>
        {nombreArchivo && (
          <p className="text-xs text-gray-500 flex items-center gap-1"><Paperclip size={11}/> {nombreArchivo}</p>
        )}
      </div>
    </div>
  )
}

function FormAduana({ registro, onGuardar, onCancelar }) {
  const { i18n } = useTranslation()
  const isZh = i18n.language === 'zh'
  const [descripcion, setDescripcion] = useState(registro?.descripcionMercaderia || '')
  const [fecha,       setFecha]       = useState(registro?.fecha || format(new Date(), 'yyyy-MM-dd'))
  const [refBL,       setRefBL]       = useState(registro?.blReferencia || '')
  const [refFactura,  setRefFactura]  = useState(registro?.facturaReferencia || '')
  const [refLista,    setRefLista]    = useState(registro?.listaEmpaqueReferencia || '')
  const [refDIM,      setRefDIM]      = useState(registro?.dimReferencia || '')
  const [archBL,      setArchBL]      = useState(null)
  const [archFactura, setArchFactura] = useState(null)
  const [archLista,   setArchLista]   = useState(null)
  const [archDIM,     setArchDIM]     = useState(null)
  const [guardando,   setGuardando]   = useState(false)
  const [error,       setError]       = useState('')

  const onSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!descripcion.trim()) { setError(isZh ? '申报货物描述为必填项' : 'La descripción de la mercadería es requerida'); return }
    if (!registro?.blUrl && !archBL) { setError(isZh ? '提单 (BL) 文件为必填项' : 'El archivo de BL es requerido'); return }
    if (!refBL.trim()) { setError(isZh ? '集装箱号或提单参考文本为必填项' : 'El número o texto del contenedor (BL) es requerido'); return }
    setGuardando(true)
    try {
      await onGuardar({
        descripcionMercaderia: descripcion.trim(),
        fecha,
        refBL: refBL.trim(), refFactura: refFactura.trim(), refLista: refLista.trim(), refDIM: refDIM.trim(),
        archBL, archFactura, archLista, archDIM,
      })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="label">{isZh ? '申报物资 / 货物描述 *' : 'Descripción de la mercadería *'}</label>
        <input className="input" value={descripcion} onChange={e => setDescripcion(e.target.value)}
          placeholder={isZh ? '例如: 重型机械滤清器及备件' : 'Ej: Repuestos y filtros para maquinaria pesada'} />
      </div>

      <CampoArchivo label="BL" requerido textoRequerido
        urlActual={registro?.blUrl} nombreActual={registro?.blNombre}
        archivoSeleccionado={archBL} onSeleccionar={setArchBL}
        valorTexto={refBL} onCambiarTexto={setRefBL}
        placeholderTexto={isZh ? '集装箱号或提单编号' : 'N° o texto del contenedor'} />

      <CampoArchivo label={isZh ? '商业发票 (Factura)' : 'Factura'}
        urlActual={registro?.facturaUrl} nombreActual={registro?.facturaNombre}
        archivoSeleccionado={archFactura} onSeleccionar={setArchFactura}
        valorTexto={refFactura} onCambiarTexto={setRefFactura}
        placeholderTexto={isZh ? '发票编号 (选填)' : 'Referencia (opcional)'} />

      <CampoArchivo label={isZh ? '装箱单 (Lista de empaque)' : 'Lista de empaque'}
        urlActual={registro?.listaEmpaqueUrl} nombreActual={registro?.listaEmpaqueNombre}
        archivoSeleccionado={archLista} onSeleccionar={setArchLista}
        valorTexto={refLista} onCambiarTexto={setRefLista}
        placeholderTexto={isZh ? '装箱单参考 (选填)' : 'Referencia (opcional)'} />

      <CampoArchivo label={isZh ? '报关单 (DIM)' : 'DIM'}
        urlActual={registro?.dimUrl} nombreActual={registro?.dimNombre}
        archivoSeleccionado={archDIM} onSeleccionar={setArchDIM}
        valorTexto={refDIM} onCambiarTexto={setRefDIM}
        placeholderTexto={isZh ? '报关单参考 (选填)' : 'Referencia (opcional)'} />

      <div>
        <label className="label">{isZh ? '业务日期' : 'Fecha'}</label>
        <input className="input" type="date" value={fecha} onChange={e => setFecha(e.target.value)} />
      </div>

      {error && <p className="text-red-500 text-sm">{error}</p>}

      <div className="flex gap-3 justify-end pt-2 border-t border-gray-100">
        <button type="button" onClick={onCancelar} className="btn-secondary">{isZh ? '取消' : 'Cancelar'}</button>
        <button type="submit" disabled={guardando} className="btn-primary">
          {guardando ? <><Loader2 size={14} className="animate-spin inline mr-1"/> {isZh ? '正在保存...' : 'Guardando...'}</> : registro ? (isZh ? '更新' : 'Actualizar') : (isZh ? '保存' : 'Guardar')}
        </button>
      </div>
    </form>
  )
}

export default function Aduana() {
  const { i18n } = useTranslation()
  const isZh = i18n.language === 'zh'
  const { perfil, puede, esSuperAdmin } = useAuth()
  const [registros, setRegistros] = useState([])
  const [maquinas,  setMaquinas]  = useState([])
  const [loading,   setLoading]   = useState(true)
  const [modalOpen, setModal]     = useState(false)
  const [editando,  setEditando]  = useState(null)
  const [delRegistro, setDelRegistro] = useState(null)

  // Buscador rápido Maquinaria -> 4 Documentos de Aduana
  const [busquedaMaq, setBusquedaMaq] = useState('')
  const [maquinaActivaId, setMaquinaActivaId] = useState('')
  const [verFoto, setVerFoto] = useState(null)

  useEffect(() => {
    const unsubAdu = onSnapshot(
      query(collection(db, 'aduana'), orderBy('creadoEn', 'desc')),
      snap => { setRegistros(snap.docs.map(d => ({ id: d.id, ...d.data() }))); setLoading(false) },
      err => { console.warn('Error cargando aduana:', err.message); setLoading(false) }
    )
    const unsubMaq = onSnapshot(
      query(collection(db, 'maquinaria'), orderBy('creadoEn', 'desc')),
      snap => { setMaquinas(snap.docs.map(d => ({ id: d.id, ...d.data() }))) },
      err => { console.warn('Error cargando maquinaria para cruce:', err.message) }
    )
    return () => {
      unsubAdu()
      unsubMaq()
    }
  }, [])

  const canEdit = Boolean(esSuperAdmin || puede('aduana', 'crear') || puede('aduana', 'editar'))
  const canDelete = Boolean(esSuperAdmin || puede('aduana', 'eliminar'))

  const resultadosCruce = useMemo(
    () => buscarMaquinasConAduana(busquedaMaq, maquinas, registros),
    [busquedaMaq, maquinas, registros]
  )

  const totalEmparejadas = useMemo(
    () => buscarMaquinasConAduana('', maquinas, registros).filter(x => x.resumen.completo).length,
    [maquinas, registros]
  )

  const cruceSeleccionado = useMemo(() => {
    if (resultadosCruce.length === 0) return null
    if (maquinaActivaId) {
      const found = resultadosCruce.find(r => r.maquina.id === maquinaActivaId)
      if (found) return found
    }
    return busquedaMaq.trim() ? resultadosCruce[0] : null
  }, [resultadosCruce, maquinaActivaId, busquedaMaq])

  const handleGuardar = async (data) => {
    try {
      const esNuevo = !editando
      const docRef = esNuevo ? doc(collection(db, 'aduana')) : doc(db, 'aduana', editando.id)

      const payload = {
        descripcionMercaderia: data.descripcionMercaderia,
        fecha: data.fecha,
        blReferencia: data.refBL || '',
        facturaReferencia: data.refFactura || '',
        listaEmpaqueReferencia: data.refLista || '',
        dimReferencia: data.refDIM || '',
      }

      if (data.archBL) {
        payload.blUrl = await leerArchivoComoBase64(data.archBL)
        payload.blNombre = data.archBL.name
      }
      if (data.archFactura) {
        payload.facturaUrl = await leerArchivoComoBase64(data.archFactura)
        payload.facturaNombre = data.archFactura.name
      }
      if (data.archLista) {
        payload.listaEmpaqueUrl = await leerArchivoComoBase64(data.archLista)
        payload.listaEmpaqueNombre = data.archLista.name
      }
      if (data.archDIM) {
        payload.dimUrl = await leerArchivoComoBase64(data.archDIM)
        payload.dimNombre = data.archDIM.name
      }

      const resumenAduana = (reg = {}) => ({
        descripcion: reg.descripcionMercaderia || '',
        fecha: reg.fecha || '',
        numPoliza: reg.dimReferencia || '',
        blReferencia: reg.blReferencia || '',
        facturaReferencia: reg.facturaReferencia || '',
        listaEmpaqueReferencia: reg.listaEmpaqueReferencia || '',
        blArchivo: reg.blNombre || (reg.blUrl ? 'PDF adjunto' : 'Sin archivo'),
        facturaArchivo: reg.facturaNombre || (reg.facturaUrl ? 'PDF adjunto' : 'Sin archivo'),
        listaArchivo: reg.listaEmpaqueNombre || (reg.listaEmpaqueUrl ? 'PDF adjunto' : 'Sin archivo'),
        dimArchivo: reg.dimNombre || (reg.dimUrl ? 'PDF adjunto' : 'Sin archivo'),
      })

      if (esNuevo) {
        await setDoc(docRef, {
          ...payload,
          creadoPor: perfil?.nombre, creadoEn: serverTimestamp(),
        })
        await registrarAccion({
          usuario: perfil?.nombre, rol: perfil?.rol, modulo: 'Aduana', accion: 'CREAR',
          detalle: `Registró trámite de aduana: ${payload.descripcionMercaderia}`,
          datosDespues: resumenAduana(payload),
        })
        toast.success(isZh ? '海关清关手续保存成功' : 'Trámite de aduana guardado correctamente')
      } else {
        await updateDoc(docRef, {
          ...payload,
          actualizadoPor: perfil?.nombre, actualizadoEn: serverTimestamp(),
        })
        await registrarAccion({
          usuario: perfil?.nombre, rol: perfil?.rol, modulo: 'Aduana', accion: 'EDITAR',
          detalle: `Editó trámite de aduana: ${payload.descripcionMercaderia}`,
          datosAntes: resumenAduana(editando),
          datosDespues: resumenAduana({ ...editando, ...payload }),
        })
        toast.success(isZh ? '清关手续更新成功' : 'Trámite actualizado correctamente')
      }
      setModal(false); setEditando(null)
    } catch (e) {
      toast.error((isZh ? '保存失败: ' : 'Error al guardar: ') + e.message)
    }
  }

  const handleEliminar = async () => {
    try {
      await deleteDoc(doc(db, 'aduana', delRegistro.id))
      await registrarAccion({
        usuario: perfil?.nombre, rol: perfil?.rol, modulo: 'Aduana', accion: 'ELIMINAR',
        detalle: `Eliminó trámite de aduana: ${delRegistro.descripcionMercaderia}`,
        datosAntes: {
          descripcion: delRegistro.descripcionMercaderia || '',
          fecha: delRegistro.fecha || '',
          numPoliza: delRegistro.dimReferencia || '',
          blReferencia: delRegistro.blReferencia || '',
          facturaReferencia: delRegistro.facturaReferencia || '',
          listaEmpaqueReferencia: delRegistro.listaEmpaqueReferencia || '',
        },
      })
      toast.success(isZh ? '清关手续已删除' : 'Trámite eliminado')
      setDelRegistro(null)
    } catch (e) {
      toast.error((isZh ? '删除失败: ' : 'Error al eliminar: ') + e.message)
    }
  }

  const linkArchivo = (url, referencia) => url
    ? <div className="flex flex-col gap-0.5">
        <button type="button" onClick={() => verPDF(url)}
          className="inline-flex items-center gap-1 text-primary hover:underline text-xs"><ExternalLink size={12}/> {isZh ? '查看' : 'Ver'}</button>
        {referencia && <span className="text-xs text-gray-400">{referencia}</span>}
      </div>
    : <span className="text-gray-300 text-xs">—</span>

  if (loading) return <PageLoader />

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="flex items-center gap-2">
            <FileArchive size={22} className="text-primary"/> {isZh ? '海关通关管理' : 'Aduana'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {isZh
              ? `已登记 ${registros.length} 笔进口清关档案 · ${totalEmparejadas}/${maquinas.length} 台机械单证齐全 (4/4)`
              : `${registros.length} trámite(s) de importación registrados · ${totalEmparejadas}/${maquinas.length} máquinas con expediente completo (4/4)`}
          </p>
        </div>
        {canEdit && (
          <button onClick={() => { setEditando(null); setModal(true) }} className="btn-primary btn-sm">
            <Plus size={14}/> {isZh ? '新建清关手续' : 'Nuevo trámite'}
          </button>
        )}
      </div>

      {/* ── BUSCADOR RÁPIDO DE MAQUINARIA → 4 DOCUMENTOS DE ADUANA ── */}
      <div className="rounded-2xl bg-gradient-to-br from-[#16241F] via-[#1C2F28] to-[#233830] text-white p-5 shadow-md border border-[#2F4C40]">
        <div className="flex items-start justify-between flex-wrap gap-3 mb-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <FileCheck2 size={20} className="text-[#E4D825]" />
              {isZh ? '机械与海关四联单快速核验检索' : 'Buscador Rápido de Maquinaria → 4 Documentos de Aduana'}
            </h2>
            <p className="text-xs text-[#CBD5CF] mt-0.5">
              {isZh
                ? '输入机械名称、型号、车架号/铭牌号、报关单号或提单号，立即调取对应中文四联单据 (BL / 商业发票 / 装箱单 / 报关单)'
                : 'Busca cualquier máquina por nombre, modelo, placa o número de chasis (VIN), póliza/DIM o BL para abrir al instante sus 4 documentos de aduana.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E4D825]/15 border border-[#E4D825]/40 text-[#E4D825] text-xs font-bold font-mono">
            <CheckCircle2 size={13} />
            {totalEmparejadas}/{maquinas.length} {isZh ? '单单相符' : 'Cruces 4/4'}
          </span>
        </div>

        {/* Barra de búsqueda + selector rápido */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="relative lg:col-span-7">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9EB3A9]" />
            <input
              type="text"
              value={busquedaMaq}
              onChange={(e) => { setBusquedaMaq(e.target.value); setMaquinaActivaId('') }}
              placeholder={isZh ? '搜索：如 Excavadora XCMG、XE215DA、XUG0215...、DIM-2026...' : 'Ej: Excavadora XCMG, HOWO, XE215DA, chasis XUG0215DVPB014821 o DIM-2026-401-00101...'}
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder:text-[#9EB3A9] text-sm focus:outline-none focus:border-[#E4D825] focus:bg-white/15 transition"
            />
            {busquedaMaq && (
              <button
                type="button"
                onClick={() => { setBusquedaMaq(''); setMaquinaActivaId('') }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9EB3A9] hover:text-white"
                title={isZh ? '清除' : 'Limpiar búsqueda'}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="lg:col-span-5">
            <select
              value={cruceSeleccionado?.maquina.id || ''}
              onChange={(e) => setMaquinaActivaId(e.target.value)}
              className="w-full py-2.5 px-3 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:border-[#E4D825] cursor-pointer"
            >
              <option value="" className="text-gray-900">
                {isZh ? `-- 直接选择机械 (${resultadosCruce.length} 台匹配) --` : `-- Seleccionar máquina directamente (${resultadosCruce.length} disponibles) --`}
              </option>
              {resultadosCruce.map(({ maquina, resumen }) => (
                <option key={maquina.id} value={maquina.id} className="text-gray-900">
                  {maquina.nombreEs} ({maquina.modelo || 's/m'}) · {maquina.serie || 's/s'} [{resumen.disponibles}/4 PDFs]
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Chips rápidos cuando hay múltiples coincidencias de búsqueda */}
        {busquedaMaq.trim() && resultadosCruce.length > 1 && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {resultadosCruce.slice(0, 8).map(({ maquina, resumen }) => {
              const activa = cruceSeleccionado?.maquina.id === maquina.id
              return (
                <button
                  key={maquina.id}
                  type="button"
                  onClick={() => setMaquinaActivaId(maquina.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                    activa
                      ? 'bg-[#E4D825] text-[#16241F] font-bold'
                      : 'bg-white/10 text-white/90 hover:bg-white/20'
                  }`}
                >
                  <Truck size={12} />
                  <span>{maquina.nombreEs} · {maquina.modelo}</span>
                  <span className="font-mono text-[10px] opacity-80">({resumen.disponibles}/4)</span>
                </button>
              )
            })}
          </div>
        )}

        {/* Sin coincidencias */}
        {busquedaMaq.trim() && resultadosCruce.length === 0 && (
          <div className="mt-4 p-4 rounded-xl bg-white/5 border border-white/10 text-center text-sm text-[#CBD5CF]">
            {isZh
              ? `未找到匹配 "${busquedaMaq}" 的机械或海关记录`
              : `No se encontró ninguna maquinaria ni expediente aduanero que coincida con "${busquedaMaq}".`}
          </div>
        )}

        {/* Resultado del cruce: Ficha de Maquinaria + Sus 4 Documentos de Aduana */}
        {cruceSeleccionado && (
          <div className="mt-4 grid grid-cols-1 xl:grid-cols-12 gap-4 bg-white text-gray-800 rounded-xl p-4 shadow-inner">
            {/* Izquierda: Ficha resumida de la máquina encontrada */}
            <div className="xl:col-span-5 flex flex-col justify-between gap-3 border-b xl:border-b-0 xl:border-r border-gray-200 pb-4 xl:pb-0 xl:pr-4">
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-[#16241F] text-[#E4D825] text-[10px] font-bold uppercase tracking-wide">
                    {cruceSeleccionado.maquina.empresa || 'SAJAMA S.R.L.'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                    {cruceSeleccionado.maquina.estado || 'Registrada'}
                  </span>
                </div>

                <h3 className="text-base font-extrabold text-gray-900 mt-2">
                  {cruceSeleccionado.maquina.nombreEs}
                </h3>
                {cruceSeleccionado.maquina.nombreZh && (
                  <p className="text-xs text-gray-500 font-medium">{cruceSeleccionado.maquina.nombreZh}</p>
                )}

                <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                  <div className="bg-gray-50 rounded-lg p-2 border border-gray-100">
                    <span className="text-[10px] text-gray-400 uppercase block">{isZh ? '型号' : 'Modelo'}</span>
                    <span className="font-bold text-gray-800 font-mono">{cruceSeleccionado.maquina.modelo || '—'}</span>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2 border border-gray-100">
                    <span className="text-[10px] text-gray-400 uppercase block">{isZh ? '车架号 / 铭牌' : 'Placa / Chasis (VIN)'}</span>
                    <span className="font-bold text-primary font-mono break-all">{cruceSeleccionado.maquina.serie || '—'}</span>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2 border border-gray-100">
                    <span className="text-[10px] text-gray-400 uppercase block">{isZh ? '报关单 / 保单号' : 'N° Póliza / DIM'}</span>
                    <span className="font-bold text-emerald-800 font-mono">{cruceSeleccionado.maquina.numPoliza || '—'}</span>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2 border border-gray-100">
                    <span className="text-[10px] text-gray-400 uppercase block">{isZh ? '参考估值' : 'Valor USD / Bs'}</span>
                    <span className="font-bold text-gray-800 font-mono">
                      USD {Number(cruceSeleccionado.maquina.precioUsd || 0).toLocaleString('en-US')}
                    </span>
                  </div>
                </div>

                {/* Miniaturas de foto y placa */}
                {(cruceSeleccionado.maquina.fotoMaquinaUrl || cruceSeleccionado.maquina.fotoPlacaUrl) && (
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    {cruceSeleccionado.maquina.fotoMaquinaUrl && (
                      <button
                        type="button"
                        onClick={() => setVerFoto({
                          fotoUrl: cruceSeleccionado.maquina.fotoMaquinaUrl,
                          titulo: cruceSeleccionado.maquina.nombreEs,
                          subtitulo: `Modelo: ${cruceSeleccionado.maquina.modelo} | Chasis: ${cruceSeleccionado.maquina.serie}`,
                        })}
                        className="group relative rounded-lg overflow-hidden border border-gray-200 h-20 bg-gray-900"
                      >
                        <img src={cruceSeleccionado.maquina.fotoMaquinaUrl} alt="Máquina" className="w-full h-full object-cover group-hover:scale-105 transition" />
                        <span className="absolute bottom-1 left-1 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                          {isZh ? '设备卡片' : 'Foto máquina'}
                        </span>
                      </button>
                    )}
                    {cruceSeleccionado.maquina.fotoPlacaUrl && (
                      <button
                        type="button"
                        onClick={() => setVerFoto({
                          fotoUrl: cruceSeleccionado.maquina.fotoPlacaUrl,
                          titulo: `${cruceSeleccionado.maquina.nombreEs} (Placa / VIN)`,
                          subtitulo: `Chasis: ${cruceSeleccionado.maquina.serie} | DIM: ${cruceSeleccionado.maquina.numPoliza}`,
                        })}
                        className="group relative rounded-lg overflow-hidden border border-gray-200 h-20 bg-gray-900"
                      >
                        <img src={cruceSeleccionado.maquina.fotoPlacaUrl} alt="Placa" className="w-full h-full object-cover group-hover:scale-105 transition" />
                        <span className="absolute bottom-1 left-1 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                          {isZh ? '铭牌 / 底盘' : 'Placa / Chasis'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Semáforo de consistencia del cruce */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100 text-[11px]">
                {cruceSeleccionado.registro ? (
                  <>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                      <CheckCircle2 size={12} /> {cruceSeleccionado.resumen.disponibles}/4 {isZh ? '单证已就绪' : 'PDFs listos'}
                    </span>
                    {cruceSeleccionado.resumen.polizaCoincide && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-semibold">
                        ✓ Póliza = DIM
                      </span>
                    )}
                    {cruceSeleccionado.resumen.vinCoincide && (
                      <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-semibold">
                        ✓ VIN verificado
                      </span>
                    )}
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                    <AlertCircle size={12} /> {isZh ? '未关联海关清关档案' : 'Sin trámite de aduana vinculado todavía'}
                  </span>
                )}
              </div>
            </div>

            {/* Derecha: Los 4 documentos oficiales de Aduana */}
            <div className="xl:col-span-7 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-sm font-extrabold text-[#16241F] flex items-center gap-1.5">
                  <FileArchive size={16} className="text-primary" />
                  {isZh ? '对应中文海关四联单证 (一键查阅/下载)' : '4 Documentos Oficiales de Aduana (Chino)'}
                </h4>
                {cruceSeleccionado.registro?.fecha && (
                  <span className="text-xs text-gray-500 font-mono">
                    {isZh ? '日期' : 'Fecha trámite'}: {format(new Date(cruceSeleccionado.registro.fecha + 'T00:00:00'), 'dd/MM/yyyy')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cruceSeleccionado.resumen.docs.map(d => (
                  <div
                    key={d.key}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${
                      d.url ? d.color : 'border-dashed border-gray-300 bg-gray-50 text-gray-400'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black font-mono ${d.url ? d.badge : 'bg-gray-300 text-gray-600'}`}>
                          DOC {d.orden}
                        </span>
                        <span className="text-[10px] font-semibold opacity-75">
                          {d.url ? (isZh ? 'PDF 可用' : 'PDF disponible') : (isZh ? '未上传' : 'Pendiente')}
                        </span>
                      </div>
                      <p className="font-bold text-xs mt-1.5 leading-snug">
                        {isZh ? d.tituloZh : d.tituloEs}
                      </p>
                      <p className="text-[11px] opacity-80">{isZh ? d.tituloEs : d.tituloZh}</p>
                      <p className="text-[11px] font-mono font-bold mt-1 truncate" title={d.referencia}>
                        Ref: {d.referencia || '—'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-black/10">
                      <button
                        type="button"
                        disabled={!d.url}
                        onClick={() => verPDF(d.url)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16241F] text-white hover:bg-[#233830] disabled:opacity-40 text-xs font-semibold transition"
                      >
                        <ExternalLink size={12} /> {isZh ? '查看 PDF' : 'Ver PDF'}
                      </button>
                      <button
                        type="button"
                        disabled={!d.url}
                        onClick={() => descargarPdfBase64(d.url, d.nombre)}
                        className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-40 text-xs transition"
                        title={isZh ? '下载 PDF' : 'Descargar PDF'}
                      >
                        <Download size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tabla principal de trámites de Aduana */}
      <div className="card p-0 overflow-hidden">
        {registros.length === 0 ? <EmptyState mensaje={isZh ? '暂无海关清关手续记录' : 'No hay trámites de aduana registrados'}/> : (
          <div className="overflow-x-auto">
            <table className="table-auto w-full">
              <thead><tr>
                {[isZh ? '申报货物描述' : 'Descripción de la mercadería', 'BL', isZh ? '发票' : 'Factura', isZh ? '装箱单' : 'Lista de empaque', 'DIM', isZh ? '日期' : 'Fecha', isZh ? '经办人' : 'Registrado por', canEdit ? (isZh ? '操作' : 'Acciones') : null].filter(Boolean).map(h => (
                  <th key={h} className="th">{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {registros.map(r => (
                  <tr key={r.id} className="tr-hover">
                    <td className="td font-medium max-w-xs">
                      <div className="truncate" title={r.descripcionMercaderia}>{r.descripcionMercaderia}</div>
                    </td>
                    <td className="td">{linkArchivo(r.blUrl, r.blReferencia)}</td>
                    <td className="td">{linkArchivo(r.facturaUrl, r.facturaReferencia)}</td>
                    <td className="td">{linkArchivo(r.listaEmpaqueUrl, r.listaEmpaqueReferencia)}</td>
                    <td className="td">{linkArchivo(r.dimUrl, r.dimReferencia)}</td>
                    <td className="td text-xs text-gray-500">
                      {r.fecha ? format(new Date(r.fecha + 'T00:00:00'), 'dd/MM/yyyy') : '—'}
                    </td>
                    <td className="td text-xs text-gray-400">{r.creadoPor}</td>
                    {canEdit && (
                      <td className="td">
                        <div className="flex gap-1.5">
                          <button onClick={() => { setEditando(r); setModal(true) }}
                            className="p-1.5 rounded-lg hover:bg-primary-pale text-primary transition-colors" title={isZh ? '编辑' : 'Editar'}>
                            <Edit2 size={14}/>
                          </button>
                          {canDelete && (
                            <button onClick={() => setDelRegistro(r)}
                              className="p-1.5 rounded-lg hover:bg-red-50 text-red-500 transition-colors" title={isZh ? '删除' : 'Eliminar'}>
                              <Trash2 size={14}/>
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={modalOpen} onClose={() => { setModal(false); setEditando(null) }}
        title={editando ? (isZh ? '编辑海关手续' : 'Editar trámite de aduana') : (isZh ? '新建海关清关手续' : 'Nuevo trámite de aduana')} size="md">
        <FormAduana registro={editando} onGuardar={handleGuardar}
          onCancelar={() => { setModal(false); setEditando(null) }} />
      </Modal>

      <Confirm open={!!delRegistro}
        mensaje={isZh ? `确定要删除手续 "${delRegistro?.descripcionMercaderia}" 吗？此操作无法撤销。` : `¿Eliminar el trámite "${delRegistro?.descripcionMercaderia}"? Esta acción no se puede deshacer.`}
        onConfirm={handleEliminar} onCancel={() => setDelRegistro(null)} />

      <ModalVerFotoZoom
        open={Boolean(verFoto)}
        onClose={() => setVerFoto(null)}
        fotoUrl={verFoto?.fotoUrl}
        titulo={verFoto?.titulo}
        subtitulo={verFoto?.subtitulo}
      />
    </div>
  )
}
