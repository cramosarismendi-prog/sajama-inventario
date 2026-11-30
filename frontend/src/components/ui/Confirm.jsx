import { AlertTriangle } from 'lucide-react'

export function Confirm({
  open,
  title,
  mensaje,
  message,
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  onConfirm,
  onCancel,
  tipo = 'danger',
  danger,
}) {
  if (!open) return null
  const tipoEfectivo = danger === true ? 'danger' : (danger === false ? 'warning' : tipo)
  const texto = mensaje || message || ''
  const colores = {
    danger:  'bg-red-50 border-red-200 text-red-700',
    warning: 'bg-yellow-50 border-yellow-200 text-yellow-700',
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6">
        {title && (
          <h3 className="text-base font-bold text-gray-900 mb-3">{title}</h3>
        )}
        <div className={`flex items-start gap-3 mb-4 p-3 rounded-lg border ${colores[tipoEfectivo] || colores.danger}`}>
          <AlertTriangle size={20} className="shrink-0 mt-0.5" />
          <p className="text-sm">{texto}</p>
        </div>
        <div className="flex gap-3 justify-end">
          <button type="button" onClick={onCancel} className="btn-secondary btn-sm">{cancelText}</button>
          <button type="button" onClick={onConfirm} className={tipoEfectivo === 'danger' ? 'btn-danger btn-sm' : 'btn-primary btn-sm'}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}