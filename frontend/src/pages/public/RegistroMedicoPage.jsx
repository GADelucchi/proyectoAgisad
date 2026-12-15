import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../../components/ui/Button'
import PasswordInput from '../../components/ui/PasswordInput'
import { authApi } from '../../services/auth.api'
import { ApiError } from '../../services/apiClient'
import './AuthPages.css'
import { PASSWORD_HINT, validarPassword } from '../../utils/password'
import { PLANES, NOTA_TURNOS_ONLINE, planPorCodigo } from '../../utils/planes'

const ESPECIALIDADES = [
  'Clínica Médica',
  'Pediatría',
  'Cardiología',
  'Dermatología',
  'Ginecología',
  'Traumatología',
  'Neurología',
  'Oftalmología',
  'Psiquiatría',
  'Psicología',
  'Kinesiología',
  'Nutrición',
]

// Cómo se nombra al profesional en los mails a pacientes. Vacío: solo el nombre.
const TRATAMIENTOS = [
  { value: '', label: 'Sin título (solo el nombre)' },
  { value: 'Dr.', label: 'Dr.' },
  { value: 'Dra.', label: 'Dra.' },
  { value: 'Lic.', label: 'Lic.' },
]

const ESPECIALIDAD_OTRA = '__otra__'

export default function RegistroMedicoPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({
    nombre: '',
    apellido: '',
    tratamiento: '',
    dni: '',
    matricula: '',
    especialidad: ESPECIALIDADES[0],
    especialidad_nueva: '',
    provincia: 'Buenos Aires',
    ciudad: 'La Plata',
    telefono: '',
    email: '',
    bio: '',
    password: '',
    confirmar: '',
    plan: 'medio',
    clinica_nombre: '',
    clinica_telefono: '',
    direccion: '',
  })
  const [aceptaTyc, setAceptaTyc] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  function handleChange(e) {
    setForm(prev => ({ ...prev, [e.target.name]: e.target.value }))
    setError('')
  }

  const planEmpresarial = form.plan === 'empresarial'
  const planElegido = planPorCodigo(form.plan)

  function validate() {
    if (!form.nombre || !form.apellido) return 'Completá nombre y apellido.'
    if (!form.email || !form.email.includes('@')) return 'Email inválido.'
    if (!form.provincia || !form.ciudad) return 'Ingresá provincia y ciudad.'

    if (!planEmpresarial) {
      if (!form.dni || !/^\d{7,8}$/.test(form.dni)) return 'DNI inválido (7 u 8 dígitos).'
      if (!form.matricula) return 'Ingresá la matrícula.'
      if (!form.especialidad) return 'Seleccioná una especialidad.'
      if (form.especialidad === ESPECIALIDAD_OTRA && !form.especialidad_nueva.trim()) {
        return 'Ingresá la nueva especialidad.'
      }
    }

    if (planEmpresarial) {
      if (!form.clinica_nombre.trim()) return 'Ingresá el nombre de la clínica.'
      if (!form.direccion.trim()) return 'Ingresá la dirección de la clínica.'
    }

    const errorPassword = validarPassword(form.password)
    if (errorPassword) return errorPassword
    if (form.password !== form.confirmar) return 'Las contraseñas no coinciden.'
    if (!aceptaTyc) return 'Tenés que aceptar los términos y condiciones y la política de privacidad.'
    return null
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const err = validate()
    if (err) {
      setError(err)
      return
    }

    setLoading(true)
    try {
      const username = (form.email.split('@')[0] || 'medico').toLowerCase()
      const especialidadFinal =
        form.especialidad === ESPECIALIDAD_OTRA
          ? form.especialidad_nueva.trim()
          : form.especialidad

      if (planEmpresarial) {
        await authApi.registerGerente({
          username,
          email: form.email,
          password: form.password,
          nombre: form.nombre,
          apellido: form.apellido,
          telefono: form.telefono || null,
          plan: form.plan,
          clinica_nombre: form.clinica_nombre,
          clinica_telefono: form.clinica_telefono || null,
          provincia: form.provincia,
          ciudad: form.ciudad,
          direccion: form.direccion,
          acepta_tyc: aceptaTyc,
        })
      } else {
        await authApi.registerMedico({
          username,
          email: form.email,
          password: form.password,
          nombre: form.nombre,
          apellido: form.apellido,
          dni: form.dni,
          telefono: form.telefono || null,
          matricula: form.matricula,
          especialidad: especialidadFinal,
          provincia: form.provincia,
          ciudad: form.ciudad,
          bio: form.bio || null,
          tratamiento: form.tratamiento || null,
          plan: form.plan,
          acepta_tyc: aceptaTyc,
        })
      }

      navigate('/verificar-email', { state: { email: form.email } })
    } catch (apiErr) {
      if (apiErr instanceof ApiError) {
        setError(apiErr.message || 'No se pudo crear la cuenta.')
      } else {
        setError('No se pudo crear la cuenta.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card auth-card-wide surface-raised">
        <div className="auth-logo">Agisad</div>
        <p className="auth-kicker">Registro profesional</p>
        <h2>Crear cuenta profesional</h2>
        <p className="auth-sub">Si elegís el plan Clínica se crea una cuenta de gerente. En los demás planes se crea una cuenta profesional.</p>

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="auth-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="nombre">Nombre</label>
              <input id="nombre" name="nombre" type="text" className="form-input" placeholder="Ej: Juan" value={form.nombre} onChange={handleChange} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="apellido">Apellido</label>
              <input id="apellido" name="apellido" type="text" className="form-input" placeholder="Ej: Pérez" value={form.apellido} onChange={handleChange} />
            </div>
          </div>

          {!planEmpresarial && (
            <div className="auth-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="dni">DNI</label>
                <input id="dni" name="dni" type="text" className="form-input" placeholder="Ej: 30123456" value={form.dni} onChange={handleChange} inputMode="numeric" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="matricula">Matrícula</label>
                <input id="matricula" name="matricula" type="text" className="form-input" placeholder="Ej: MP-12345" value={form.matricula} onChange={handleChange} />
              </div>
            </div>
          )}

          {!planEmpresarial && (
            <div className="form-group">
              <label className="form-label" htmlFor="tratamiento">Tratamiento</label>
              <select id="tratamiento" name="tratamiento" className="form-select" value={form.tratamiento} onChange={handleChange}>
                {TRATAMIENTOS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
              <span className="auth-help">Así te nombramos en los mails a tus pacientes.</span>
            </div>
          )}

          {!planEmpresarial && (
            <div className="form-group">
              <label className="form-label" htmlFor="especialidad">Especialidad</label>
              <select id="especialidad" name="especialidad" className="form-select" value={form.especialidad} onChange={handleChange}>
                {ESPECIALIDADES.map(item => <option key={item} value={item}>{item}</option>)}
                <option value={ESPECIALIDAD_OTRA}>Otra (agregar nueva)</option>
              </select>
            </div>
          )}

          {!planEmpresarial && form.especialidad === ESPECIALIDAD_OTRA && (
            <div className="form-group">
              <label className="form-label" htmlFor="especialidad_nueva">Nueva especialidad</label>
              <input
                id="especialidad_nueva"
                name="especialidad_nueva"
                type="text"
                className="form-input"
                placeholder="Ej: Endocrinología"
                value={form.especialidad_nueva}
                onChange={handleChange}
              />
            </div>
          )}

          <div className="auth-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="provincia">Provincia</label>
              <input id="provincia" name="provincia" type="text" className="form-input" placeholder="Ej: Buenos Aires" value={form.provincia} onChange={handleChange} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ciudad">Ciudad</label>
              <input id="ciudad" name="ciudad" type="text" className="form-input" placeholder="Ej: La Plata" value={form.ciudad} onChange={handleChange} />
            </div>
          </div>

          <div className="auth-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="telefono">Teléfono</label>
              <input id="telefono" name="telefono" type="tel" className="form-input" placeholder="2214445566" value={form.telefono} onChange={handleChange} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="email">Email</label>
              <input id="email" name="email" type="email" className="form-input" placeholder="matricula@email.com" value={form.email} onChange={handleChange} />
            </div>
          </div>

          {!planEmpresarial && (
            <div className="form-group">
              <label className="form-label" htmlFor="bio">Bio profesional</label>
              <textarea id="bio" name="bio" className="form-textarea" placeholder="Especialidades, experiencia, enfoques de atención..." value={form.bio} onChange={handleChange} />
            </div>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="plan">Membresía</label>
            <select id="plan" name="plan" className="form-select" value={form.plan} onChange={handleChange}>
              {PLANES.map(item => <option key={item.codigo} value={item.codigo}>{item.nombre} — ${item.precio}/mes</option>)}
            </select>
            {planElegido && (
              <div className="registro-plan-incluye" aria-live="polite">
                <p className="registro-plan-desc">{planElegido.descripcion}. 30 días de prueba gratis.</p>
                <ul className="registro-plan-items">
                  {planElegido.items.map(item => (
                    <li key={item.text} className={item.ok ? '' : 'no'}>
                      <span aria-hidden="true">{item.ok ? '✓' : '–'}</span>
                      {item.ok ? item.text : `No incluye: ${item.text.toLowerCase()}`}
                    </li>
                  ))}
                </ul>
                <span className="auth-help">{NOTA_TURNOS_ONLINE}</span>
              </div>
            )}
          </div>

          {planEmpresarial && (
            <>
              <div className="auth-section-title">Datos de clínica</div>

              <div className="form-group">
                <label className="form-label" htmlFor="clinica_nombre">Nombre de la clínica</label>
                <input
                  id="clinica_nombre"
                  name="clinica_nombre"
                  type="text"
                  className="form-input"
                  placeholder="Ej: Clínica Centro"
                  value={form.clinica_nombre}
                  onChange={handleChange}
                />
              </div>

              <div className="auth-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="direccion">Dirección</label>
                  <input
                    id="direccion"
                    name="direccion"
                    type="text"
                    className="form-input"
                    placeholder="Ej: Av. 7 1234"
                    value={form.direccion}
                    onChange={handleChange}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="clinica_telefono">Teléfono clínica</label>
                  <input
                    id="clinica_telefono"
                    name="clinica_telefono"
                    type="tel"
                    className="form-input"
                    placeholder="2214445566"
                    value={form.clinica_telefono}
                    onChange={handleChange}
                  />
                </div>
              </div>
            </>
          )}

          <div className="auth-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="password">Contraseña</label>
              <PasswordInput id="password" name="password" value={form.password} onChange={handleChange} placeholder={PASSWORD_HINT} autoComplete="new-password" />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="confirmar">Confirmar contraseña</label>
              <PasswordInput id="confirmar" name="confirmar" value={form.confirmar} onChange={handleChange} placeholder="Repetí la contraseña" autoComplete="new-password" />
            </div>
          </div>

          <label className="auth-checkbox-row">
            <input
              type="checkbox"
              checked={aceptaTyc}
              onChange={e => { setAceptaTyc(e.target.checked); setError('') }}
            />
            <span>
              Acepto los <Link to="/terminos" target="_blank" rel="noopener noreferrer">términos y condiciones</Link> y la{' '}
              <Link to="/privacidad" target="_blank" rel="noopener noreferrer">política de privacidad</Link>.
            </span>
          </label>

          {error && <p className="auth-error">{error}</p>}

          <Button type="submit" fullWidth disabled={loading || !aceptaTyc}>
            {loading ? 'Creando cuenta...' : planEmpresarial ? 'Crear cuenta de gerente' : 'Crear cuenta de médico'}
          </Button>
        </form>

        <p className="auth-footer">
          ¿Querés elegir otro tipo de cuenta? <Link to="/registro">Volver al selector</Link>
        </p>
      </div>
    </div>
  )
}