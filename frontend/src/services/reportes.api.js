import { api } from './apiClient'

function queryString(params = {}) {
  const qs = new URLSearchParams()
  for (const [clave, valor] of Object.entries(params)) {
    if (valor !== undefined && valor !== null && valor !== '') qs.set(clave, String(valor))
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export const reportesApi = {
  medico: ({ desde, hasta } = {}) => api.get(`/reportes/medico${queryString({ desde, hasta })}`),
  gerente: ({ desde, hasta, id_clinica, id_medico } = {}) =>
    api.get(`/reportes/gerente${queryString({ desde, hasta, id_clinica, id_medico })}`),
}
