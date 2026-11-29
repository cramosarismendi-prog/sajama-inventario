import React from 'react'

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.error('Error de interfaz capturado por ErrorBoundary:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen flex flex-col items-center justify-center p-6 bg-[#F4F6F5] text-[#16241F]">
          <div className="max-w-md w-full bg-white border border-[#E2E7E4] rounded-2xl p-6 text-center shadow-sm">
            <h1 className="text-xl font-bold mb-2 text-[#16241F]">
              Ocurrió un error inesperado en la vista
            </h1>
            <p className="text-sm text-gray-600 mb-5">
              Recargue la aplicación para continuar operando con normalidad.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-lg bg-[#16241F] hover:bg-[#233830] text-white text-sm font-semibold transition-colors"
            >
              Recargar sistema
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}
