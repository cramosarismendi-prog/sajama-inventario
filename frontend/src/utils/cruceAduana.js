/**
 * Utilidad de cruce rápido entre Maquinaria y sus 4 documentos oficiales de Aduana
 * (BL / Factura Comercial / Lista de Empaque / DIM)
 */

const norm = (val) => String(val ?? '').trim().toUpperCase()

export const dataURLaBlob = (dataURL) => {
  const [meta, base64] = String(dataURL).split(',')
  const mime = meta.match(/:(.*?);/)?.[1] || 'application/pdf'
  const binario = atob(base64)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export const abrirPdfBase64 = (dataUrl) => {
  if (!dataUrl) return false
  try {
    if (String(dataUrl).startsWith('http://') || String(dataUrl).startsWith('https://')) {
      window.open(dataUrl, '_blank', 'noopener,noreferrer')
      return true
    }
    const blobUrl = URL.createObjectURL(dataURLaBlob(dataUrl))
    window.open(blobUrl, '_blank')
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
    return true
  } catch {
    return false
  }
}

export const descargarPdfBase64 = (dataUrl, nombreArchivo = 'documento-aduana.pdf') => {
  if (!dataUrl) return false
  try {
    const a = document.createElement('a')
    if (String(dataUrl).startsWith('http://') || String(dataUrl).startsWith('https://')) {
      a.href = dataUrl
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
    } else {
      const blobUrl = URL.createObjectURL(dataURLaBlob(dataUrl))
      a.href = blobUrl
      setTimeout(() => URL.revokeObjectURL(blobUrl), 30000)
    }
    a.download = nombreArchivo || 'documento-aduana.pdf'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    return true
  } catch {
    return false
  }
}

/**
 * Encuentra el trámite de aduana correspondiente a una máquina por triple clave:
 * 1) numPoliza === dimReferencia
 * 2) Chasis / VIN (maquina.serie) presente en descripcionMercaderia
 * 3) Código BL mencionado en observaciones de la máquina
 */
export function emparejarAduanaParaMaquina(maquina, registrosAduana = []) {
  if (!maquina || !Array.isArray(registrosAduana) || registrosAduana.length === 0) return null

  const poliza = norm(maquina.numPoliza)
  const serie = norm(maquina.serie)
  const obs = norm(maquina.observaciones)

  // 1) Coincidencia exacta Póliza === DIM
  if (poliza) {
    const matchPoliza = registrosAduana.find(r => norm(r.dimReferencia) === poliza)
    if (matchPoliza) return { registro: matchPoliza, criterio: 'Póliza / DIM exacto' }
  }

  // 2) Coincidencia por Chasis / Placa / VIN en descripción de mercadería
  if (serie && serie.length >= 4) {
    const matchSerie = registrosAduana.find(r => norm(r.descripcionMercaderia).includes(serie))
    if (matchSerie) return { registro: matchSerie, criterio: 'Chasis / VIN verificado' }
  }

  // 3) Coincidencia por BL en observaciones
  if (obs) {
    const matchBl = registrosAduana.find(r => {
      const bl = norm(r.blReferencia).split('/')[0]?.trim()
      return bl && bl.length >= 6 && obs.includes(bl)
    })
    if (matchBl) return { registro: matchBl, criterio: 'Referencia BL' }
  }

  return null
}

/**
 * Construye la ficha de los 4 documentos de aduana + semáforo de consistencia (单单相符)
 */
export function construirResumenDocumentosAduana(maquina, registro) {
  const docs = [
    {
      key: 'bl',
      orden: '01',
      tituloEs: 'Conocimiento de Embarque (BL)',
      tituloZh: '海运提单 (Ocean B/L)',
      referencia: registro?.blReferencia || '',
      url: registro?.blUrl || '',
      nombre: registro?.blNombre || 'BL.pdf',
      color: 'border-sky-200 bg-sky-50/70 text-sky-900',
      badge: 'bg-sky-600 text-white',
    },
    {
      key: 'factura',
      orden: '02',
      tituloEs: 'Factura Comercial',
      tituloZh: '商业发票 (Commercial Invoice)',
      referencia: registro?.facturaReferencia || '',
      url: registro?.facturaUrl || '',
      nombre: registro?.facturaNombre || 'Factura.pdf',
      color: 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
      badge: 'bg-emerald-700 text-white',
    },
    {
      key: 'lista',
      orden: '03',
      tituloEs: 'Lista de Empaque',
      tituloZh: '装箱单 (Packing List)',
      referencia: registro?.listaEmpaqueReferencia || '',
      url: registro?.listaEmpaqueUrl || '',
      nombre: registro?.listaEmpaqueNombre || 'PackingList.pdf',
      color: 'border-amber-200 bg-amber-50/70 text-amber-900',
      badge: 'bg-amber-600 text-white',
    },
    {
      key: 'dim',
      orden: '04',
      tituloEs: 'Declaración Aduanera (DIM / Póliza)',
      tituloZh: '中华人民共和国海关出口货物报关单',
      referencia: registro?.dimReferencia || '',
      url: registro?.dimUrl || '',
      nombre: registro?.dimNombre || 'DIM.pdf',
      color: 'border-[#16241F]/25 bg-[#EEF2F0] text-[#16241F]',
      badge: 'bg-[#16241F] text-[#E4D825]',
    },
  ]

  const disponibles = docs.filter(d => Boolean(d.url)).length
  const polizaCoincide = Boolean(
    maquina?.numPoliza && registro?.dimReferencia && norm(maquina.numPoliza) === norm(registro.dimReferencia)
  )
  const vinCoincide = Boolean(
    maquina?.serie && registro?.descripcionMercaderia && norm(registro.descripcionMercaderia).includes(norm(maquina.serie))
  )

  return {
    docs,
    disponibles,
    completo: disponibles === 4,
    polizaCoincide,
    vinCoincide,
  }
}

/**
 * Filtra maquinarias por nombre ES/ZH, modelo, placa/chasis (VIN), empresa, póliza/DIM o BL
 */
export function buscarMaquinasConAduana(termino, maquinas = [], registrosAduana = []) {
  const q = norm(termino)
  return maquinas
    .map(m => {
      const match = emparejarAduanaParaMaquina(m, registrosAduana)
      const resumen = construirResumenDocumentosAduana(m, match?.registro || null)
      return {
        maquina: m,
        registro: match?.registro || null,
        criterio: match?.criterio || null,
        resumen,
      }
    })
    .filter(({ maquina, registro }) => {
      if (!q) return true
      const haystack = [
        maquina.nombreEs,
        maquina.nombreZh,
        maquina.modelo,
        maquina.serie,
        maquina.empresa,
        maquina.numPoliza,
        maquina.unidad,
        maquina.estado,
        registro?.blReferencia,
        registro?.facturaReferencia,
        registro?.listaEmpaqueReferencia,
        registro?.dimReferencia,
        registro?.descripcionMercaderia,
      ].map(norm).join(' ')
      return haystack.includes(q)
    })
}
