import { Boton } from '../../../components/ui/kit'

// Importar el historial desde Excel (FidelidadImportar.dc.html): se completa en la fase 4.
export const ImportarHistorial = ({ onVolver }: { onVolver: () => void }) => (
  <div className="flex flex-col gap-3"><p className="text-[13px] text-texto-2">Importar historial desde Excel.</p><Boton onClick={onVolver}>Volver</Boton></div>
)
