import {
  collection, addDoc, getDocs, doc, updateDoc, query,
  orderBy, serverTimestamp, onSnapshot, runTransaction
} from 'firebase/firestore'
import { db } from './firebase'
import { registrarAccion } from './auditoria'

const COL = 'salidas'

export const solicitarSalida = async (data, usuario, rol) => {
  const ref = await addDoc(collection(db, COL), {
    ...data,
    estado: 'pendiente',
    solicitante: usuario,
    creadoEn: serverTimestamp(),
    autorizadoPor: null,
    autorizadoEn: null
  })
  await registrarAccion({
    usuario, rol, modulo: 'Salidas', accion: 'CREAR',
    detalle: `Solicitó salida de ${data.cantidad} x [${data.itemCodigo}] ${data.itemDescripcion} → ${data.destino}`,
    datosDespues: data
  })
  return ref
}

export const aprobarSalida = async (salidaId, itemId, cantidad, itemDesc, usuario, rol) => {
  const cantNum = Number(cantidad)
  if (!Number.isFinite(cantNum) || cantNum <= 0) {
    throw new Error(`Cantidad inválida para aprobar salida: ${cantidad}`)
  }

  const salidaRef = doc(db, COL, salidaId)
  const itemRef = doc(db, 'inventario', itemId)

  await runTransaction(db, async (tx) => {
    const salidaSnap = await tx.get(salidaRef)
    if (!salidaSnap.exists()) {
      throw new Error('La solicitud de salida no existe.')
    }
    if (salidaSnap.data().estado === 'aprobado') {
      throw new Error('La solicitud de salida ya fue aprobada anteriormente.')
    }

    const itemSnap = await tx.get(itemRef)
    if (!itemSnap.exists()) {
      throw new Error(`Ítem no encontrado en inventario: ${itemId}`)
    }

    const stockActual = Number(itemSnap.data().stock || 0)
    const salidasActuales = Number(itemSnap.data().totalSalidas || 0)
    if (stockActual < cantNum) {
      throw new Error(
        `STOCK_INSUFICIENTE: ${itemSnap.data().descripcion || itemDesc || itemId} tiene ${stockActual} disponibles y se solicitaron ${cantNum}.`
      )
    }

    tx.update(salidaRef, {
      estado: 'aprobado',
      autorizadoPor: usuario || 'Sistema',
      autorizadoEn: serverTimestamp()
    })
    tx.update(itemRef, {
      stock: stockActual - cantNum,
      totalSalidas: salidasActuales + cantNum,
      actualizadoEn: serverTimestamp()
    })
  })

  await registrarAccion({
    usuario, rol, modulo: 'Salidas', accion: 'APROBAR',
    detalle: `Aprobó salida de ${cantNum} x ${itemDesc || itemId} (ID: ${salidaId})`
  })
}

export const rechazarSalida = async (salidaId, motivo, itemDesc, usuario, rol) => {
  await updateDoc(doc(db, COL, salidaId), {
    estado: 'rechazado',
    motivoRechazo: motivo,
    autorizadoPor: usuario,
    autorizadoEn: serverTimestamp()
  })
  await registrarAccion({
    usuario, rol, modulo: 'Salidas', accion: 'RECHAZAR',
    detalle: `Rechazó salida de ${itemDesc} — Motivo: ${motivo}`
  })
}

export const getSalidas = async () => {
  const snap = await getDocs(query(collection(db, COL), orderBy('creadoEn', 'desc')))
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
}

export const suscribirSalidas = (callback) => {
  const q = query(collection(db, COL), orderBy('creadoEn', 'desc'))
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    err => { console.warn('Error suscribiendo salidas:', err.message); callback([]) }
  )
}
