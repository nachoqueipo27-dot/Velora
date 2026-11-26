import { useOnboardingStore } from '../../store/onboardingStore'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Button } from '../../components/ui/Button'
import { useState } from 'react'
import { PREGUNTAS_SEGURIDAD } from '../../lib/preguntasSeguridad'
import type { PasoProps } from './types'

export const Paso2 = ({ onNext, onBack }: PasoProps) => {
  const { data, updateData, relanzado } = useOnboardingStore()
  const [confirm, setConfirm] = useState('')
  const [touched, setTouched] = useState(false)

  const nombre = data.adminNombre ?? ''
  const dni = data.adminDni ?? ''
  const password = data.adminPassword ?? ''
  const preguntaId = data.adminPreguntaId ?? ''
  const respuestaSeguridad = data.adminRespuestaSeguridad ?? ''
  const dniValido = /^\d{7,}$/.test(dni.trim())
  const mismatch = touched && confirm !== '' && password !== confirm
  const valido = nombre.trim() !== '' && dniValido && password !== '' && password === confirm
    && preguntaId !== '' && respuestaSeguridad.trim() !== ''

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-texto">
          Usuario administrador
        </h2>
        <p className="text-[14px] text-texto-2 leading-relaxed">
          Esta cuenta tendrá acceso completo al sistema. Guardá la contraseña en un lugar seguro.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <Input
          label="Nombre completo *"
          placeholder="Ej. María González"
          hint="Así aparece en las ventas y en el historial de actividad."
          value={nombre}
          onChange={e => updateData({ adminNombre: e.target.value })}
        />
        <Input
          label="DNI *"
          placeholder="Solo números (mín. 7 dígitos)"
          inputMode="numeric"
          value={dni}
          disabled={relanzado}
          hint={relanzado ? 'Es el DNI con el que ingresás. Se cambia desde Usuarios y roles.' : 'Con el DNI entrás a Velora.'}
          onChange={e => updateData({ adminDni: e.target.value.replace(/\D/g, '') })}
          error={dni !== '' && !dniValido ? 'DNI inválido (mínimo 7 dígitos)' : undefined}
        />
        <Input
          label="Contraseña *"
          type="password"
          placeholder="••••••••"
          hint="Se guarda cifrada: nadie la puede ver, ni Velora."
          value={password}
          onChange={e => updateData({ adminPassword: e.target.value })}
        />
        <Input
          label="Confirmar contraseña *"
          type="password"
          placeholder="••••••••"
          value={confirm}
          onChange={e => { setConfirm(e.target.value); setTouched(true) }}
          error={mismatch ? 'Las contraseñas no coinciden' : undefined}
        />
      </div>

      <div className="flex flex-col gap-3 pt-1">
        <p className="text-[14px] text-texto-2 leading-relaxed">
          Pregunta de seguridad — se usa para recuperar el acceso si olvidás la contraseña.
        </p>
        <Select
          label="Pregunta de seguridad *"
          value={preguntaId}
          onChange={e => updateData({ adminPreguntaId: e.target.value })}
        >
          <option value="" disabled>Elegí una pregunta</option>
          {PREGUNTAS_SEGURIDAD.map(p => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </Select>
        <Input
          label="Respuesta *"
          placeholder="Tu respuesta"
          hint="Escribila tal como la vas a recordar."
          value={respuestaSeguridad}
          onChange={e => updateData({ adminRespuestaSeguridad: e.target.value })}
        />
      </div>

      <div className="flex justify-between pt-2">
        <Button variant="ghost" onClick={onBack}>Anterior</Button>
        <Button disabled={!valido} onClick={onNext}>Siguiente</Button>
      </div>
    </div>
  )
}
