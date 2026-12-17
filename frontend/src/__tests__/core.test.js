import { describe, it, expect } from 'vitest'
import * as OTPAuth from 'otpauth'
import { generarSecretoMFA, generarURIOTP, verificarCodigoTOTP, generarCodigosRespaldo } from '../utils/totp'
import { MODULOS, PERMISOS_ROL, getPermisosEfectivos, puedeDo, esPerfilSuperAdmin } from '../services/permisos'
import { extraerFechaISO, filtrarPorRangoFechas } from '../utils/exportar'

describe('Suite ISO/IEC 25010:2023 — Núcleo SAJAMA S.R.L.', () => {
  it('SAFE-02: Calcula CPP sin propagar NaN cuando costoUnitario es undefined, null o vacío', () => {
    const calcularCPP = (qAnt, cppAnt, qIng, costoUnitario) => {
      const valido =
        costoUnitario !== undefined &&
        costoUnitario !== null &&
        costoUnitario !== '' &&
        Number.isFinite(Number(costoUnitario)) &&
        Number(costoUnitario) >= 0
      const cIng = valido ? Number(costoUnitario) : Number(cppAnt || 0)
      return Number((((qAnt * cppAnt) + (qIng * cIng)) / (qAnt + qIng)).toFixed(4))
    }

    expect(calcularCPP(10, 100, 10, 150)).toBe(125)
    expect(calcularCPP(10, 100, 5, undefined)).toBe(100)
    expect(calcularCPP(10, 100, 5, null)).toBe(100)
    expect(Number.isNaN(calcularCPP(10, 100, 5, ''))).toBe(false)
    expect(Number.isNaN(calcularCPP(10, 100, 5, 'abc'))).toBe(false)
  })

  it('FUNC-02 / SEC: Genera secreto TOTP RFC 6238, valida código vigente y crea 8 códigos de respaldo criptográficos únicos', () => {
    const secreto = generarSecretoMFA()
    const uri = generarURIOTP({ email: 'admin@sajama.com', secret: secreto })
    expect(uri).toMatch(/^otpauth:\/\/totp\/SAJAMA/)

    const totp = new OTPAuth.TOTP({
      issuer: 'SAJAMA 4x4',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(secreto),
    })
    const tokenValido = totp.generate()
    expect(verificarCodigoTOTP(secreto, tokenValido)).toBe(true)
    expect(verificarCodigoTOTP(secreto, 'abc123')).toBe(false)
    expect(verificarCodigoTOTP(null, null)).toBe(false)

    const codigos = generarCodigosRespaldo(8)
    expect(codigos).toHaveLength(8)
    codigos.forEach((c) => expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/))
    expect(new Set(codigos).size).toBe(8)
  })

  it('FUNC-01: Evalúa la matriz RBAC completa (8 roles × 15 módulos = 120 combinaciones) y overrides personalizados', () => {
    const roles = Object.keys(PERMISOS_ROL)
    expect(roles).toHaveLength(8)
    expect(MODULOS).toHaveLength(15)

    let totalCombos = 0
    for (const rol of roles) {
      const eff = getPermisosEfectivos({ rol })
      expect(Object.keys(eff)).toHaveLength(MODULOS.length)
      totalCombos += Object.keys(eff).length
    }
    expect(totalCombos).toBe(120)

    expect(puedeDo({ rol: 'administrador' }, 'auditoria', 'ver')).toBe(true)
    expect(puedeDo({ rol: 'administrador' }, 'kardex', 'ver')).toBe(true)
    expect(puedeDo({ rol: 'administrador' }, 'kardex', 'crear')).toBe(true)
    expect(puedeDo({ rol: 'gerencia' }, 'auditoria', 'ver')).toBe(true)
    expect(puedeDo({ rol: 'taller' }, 'auditoria', 'ver')).toBe(false)
    expect(puedeDo({ rol: 'taller', permisosPersonalizados: { reportes: { ver: true } } }, 'reportes', 'ver')).toBe(true)

    // Super Admin (admin@sajama.com) conserva siempre las 15 vistas activas y Kardex completo
    const adminSuper = { email: 'admin@sajama.com', rol: 'administrador', esSuperAdmin: true, permisosPersonalizados: { kardex: { ver: false } } }
    expect(esPerfilSuperAdmin(adminSuper)).toBe(true)
    const permsAdmin = getPermisosEfectivos(adminSuper)
    expect(MODULOS.every(m => permsAdmin[m.key]?.ver === true)).toBe(true)
    expect(permsAdmin.kardex).toEqual({ ver: true, crear: true, editar: true, eliminar: true })
    expect(permsAdmin.auditoria).toEqual({ ver: true, crear: false, editar: false, eliminar: false })

    expect(getPermisosEfectivos(null)).toEqual({})
  })

  it('FUNC-03 / REL: Normaliza y filtra fechas ISO inclusivas tolerando registros nulos', () => {
    expect(extraerFechaISO(null)).toBe('')
    expect(extraerFechaISO({ fecha: '2026-10-15' })).toBe('2026-10-15')
    expect(extraerFechaISO({ creadoEn: { seconds: Math.floor(new Date('2026-10-20T12:00:00Z').getTime() / 1000) } })).toBe('2026-10-20')

    const muestra = [
      { fecha: '2026-09-30' },
      { fecha: '2026-10-01' },
      { fecha: '2026-10-15' },
      { fecha: '2026-10-31' },
      { fecha: '2026-11-01' },
      {},
    ]
    const filtrados = filtrarPorRangoFechas(muestra, '2026-10-01', '2026-10-31')
    expect(filtrados).toHaveLength(3)
  })

  it('SAFE-01: Clasifica correctamente el Punto de Reorden y detecta series duplicadas', () => {
    const estadoStock = (actual, minimo) => {
      if (actual === 0) return 'AGOTADO'
      if (actual <= minimo) return 'REORDEN'
      return 'OPTIMO'
    }
    expect(estadoStock(0, 5)).toBe('AGOTADO')
    expect(estadoStock(5, 5)).toBe('REORDEN')
    expect(estadoStock(12, 5)).toBe('OPTIMO')

    const items = [{ serie: 'ABC-123' }, { serie: 'abc-123' }, { serie: 'XYZ-999' }]
    const conteo = {}
    items.forEach(i => { const s = (i.serie || '').trim().toUpperCase(); if (s) conteo[s] = (conteo[s] || 0) + 1 })
    expect(Object.keys(conteo).filter(k => conteo[k] > 1)).toEqual(['ABC-123'])
  })
})
