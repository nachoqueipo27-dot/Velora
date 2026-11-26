import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { loginLocal, obtenerUsuarioMaster } from '../db/master'
import { CLAVE_POR_DEFECTO } from '../db/claves'
import { olvidarClaveHoy } from '../db/pin'
import { ficharEntrada, ficharSalida } from '../lib/empleados/fichaje'
import {
  resolverAcceso, estaDadoDeBaja, guardarClaveElegida, MENSAJE_BAJA, type UsuarioGlobal,
} from '../db/acceso'

// Sesión del sistema (desde 2.7.0 se entra con DNI + PIN en la pantalla de bloqueo).
//  - usuario: quién está usando Velora. Se guarda entre aperturas solo como identidad (para
//    saber de quién era la sesión), nunca claves.
//  - bloqueado: la pantalla de bloqueo tapa la app sin cerrarla (la venta en curso sigue).
//    Al abrir Velora siempre arranca bloqueada.
//  - Fichaje: entrar con el PIN registra la entrada del empleado; "Terminar mi turno", la salida.

/** Entrada del fichaje (el dueño no ficha). Un error no impide entrar. */
function fichar(u: UsuarioGlobal) {
  if (u.esAdminGeneral || !u.empleadoId) return
  ficharEntrada(u.empleadoId).catch(e => console.error('fichaje de entrada', e))
}

interface AuthGlobalStore {
  usuario: UsuarioGlobal | null
  bloqueado: boolean
  /** Quién usaba Velora antes de cerrar sesión (para avisar de su venta sin terminar). */
  ultimo: { dni: string; nombre: string } | null
  /** Ingresó bien pero con la contraseña por defecto: no entra hasta elegir otra. */
  pendienteClave: UsuarioGlobal | null
  loginError: string | null
  cargando: boolean
  /** DNI + contraseña (lo usa la confirmación de la contraseña). */
  login: (dni: string, password: string) => Promise<boolean>
  /**
   * Entra con un DNI ya confirmado (PIN y, si corresponde, contraseña) en la pantalla de
   * bloqueo. Devuelve el usuario, o un mensaje si no puede entrar.
   */
  entrar: (dni: string, opciones?: { claveUsada?: string }) => Promise<{ ok: true; usuario: UsuarioGlobal } | { ok: false; mensaje: string }>
  /** Bloquea sin cerrar la sesión (inactividad, Ctrl+L, "Bloquear"). */
  bloquear: () => void
  /** "Terminar mi turno": registra la salida del fichaje y bloquea. Devuelve la hora, si fichó. */
  terminarTurno: () => Promise<string | null>
  /** Vuelve a resolver el acceso de la sesión guardada (al abrir la app): rol y bajas. */
  revalidar: () => Promise<void>
  completarCambioClave: (clave: string) => Promise<void>
  /** Cerrar sesión: la próxima vez el dueño o el encargado vuelve a poner la contraseña. */
  logout: () => void
  clearError: () => void
}

export const useAuthGlobalStore = create<AuthGlobalStore>()(
  persist(
    (set, get) => ({
      usuario: null,
      bloqueado: true,
      ultimo: null,
      pendienteClave: null,
      loginError: null,
      cargando: false,

      login: async (dni, password) => {
        set({ cargando: true, loginError: null })
        try {
          const usuarioLocal = await loginLocal(dni, password)
          if (!usuarioLocal) {
            const baja = await estaDadoDeBaja(dni)
            set({ loginError: baja ? MENSAJE_BAJA : 'DNI o contraseña incorrectos.', cargando: false })
            return false
          }
          set({ cargando: false })
          return true
        } catch (e) {
          set({ loginError: String(e), cargando: false })
          return false
        }
      },

      entrar: async (dni, opciones = {}) => {
        try {
          const enMaster = await obtenerUsuarioMaster(dni)
          if (!enMaster) {
            return { ok: false, mensaje: (await estaDadoDeBaja(dni)) ? MENSAJE_BAJA : 'No hay un usuario con ese DNI en esta PC.' }
          }
          const acceso = await resolverAcceso(enMaster)
          if (acceso.tipo === 'baja') return { ok: false, mensaje: MENSAJE_BAJA }
          if (acceso.debeCambiarClave || opciones.claveUsada === CLAVE_POR_DEFECTO) {
            set({ pendienteClave: acceso.usuario })
            return { ok: true, usuario: acceso.usuario }
          }
          set({ usuario: acceso.usuario, bloqueado: false, loginError: null, ultimo: null })
          fichar(acceso.usuario)
          return { ok: true, usuario: acceso.usuario }
        } catch (e) {
          console.error('entrar', e)
          return { ok: false, mensaje: 'No se pudo entrar. Probá de nuevo.' }
        }
      },

      bloquear: () => { if (get().usuario) set({ bloqueado: true }) },

      terminarTurno: async () => {
        const u = get().usuario
        if (!u) return null
        const hora = u.empleadoId && !u.esAdminGeneral ? await ficharSalida(u.empleadoId) : null
        set({ bloqueado: true })
        return hora
      },

      revalidar: async () => {
        const actual = get().usuario
        if (!actual) return
        try {
          const enMaster = await obtenerUsuarioMaster(actual.dni)
          if (!enMaster) {
            const baja = await estaDadoDeBaja(actual.dni)
            set({ usuario: null, loginError: baja ? MENSAJE_BAJA : null })
            return
          }
          const acceso = await resolverAcceso(enMaster)
          if (acceso.tipo === 'baja') set({ usuario: null, loginError: MENSAJE_BAJA })
          else if (acceso.debeCambiarClave) set({ usuario: null, pendienteClave: acceso.usuario })
          else set({ usuario: acceso.usuario })
        } catch (e) {
          // Sin poder verificarlo no se conserva la sesión: que vuelva a ingresar.
          console.error('revalidar sesión', e)
          set({ usuario: null })
        }
      },

      completarCambioClave: async (clave) => {
        const usuario = get().pendienteClave
        if (!usuario) return
        await guardarClaveElegida(usuario, clave)
        set({ usuario, pendienteClave: null, bloqueado: false })
        fichar(usuario)
      },

      logout: () => {
        const u = get().usuario
        if (u) olvidarClaveHoy(u.dni).catch(e => console.error('olvidar contraseña del día', e))
        set({ usuario: null, pendienteClave: null, bloqueado: true, ultimo: u ? { dni: u.dni, nombre: u.nombre } : get().ultimo })
      },
      clearError: () => set({ loginError: null }),
    }),
    {
      name: 'velora-auth-global',
      // Solo datos de identidad: nunca contraseñas, PIN ni hashes. Al abrir arranca bloqueada.
      partialize: (s) => ({
        usuario: s.usuario && {
          nombre: s.usuario.nombre,
          dni: s.usuario.dni,
          rol: s.usuario.rol,
          esAdminGeneral: s.usuario.esAdminGeneral,
          empleadoId: s.usuario.empleadoId,
        },
      }),
      merge: (guardado, actual) => ({ ...actual, ...(guardado as object), bloqueado: true }),
    }
  )
)
