import toast from 'react-hot-toast'

/**
 * Abre una ventana emergente segura para impresión HTML/PDF.
 * Evita excepciones TypeError si el navegador bloquea las ventanas emergentes (pop-ups).
 */
export function abrirVentanaImpresion(html, specs = 'width=1100,height=750') {
  const w = window.open('', '_blank', specs)
  if (!w) {
    toast.error('Tu navegador bloqueó la ventana de impresión. Permite las ventanas emergentes para este sitio e intenta nuevamente.')
    return null
  }
  w.document.write(html)
  w.document.close()
  return w
}
