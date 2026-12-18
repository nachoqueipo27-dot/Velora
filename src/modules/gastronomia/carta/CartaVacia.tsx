// Editor de la carta sin nada cargado: los tres pasos y «Empezar con un ejemplo».

const PASOS = [
  { t: 'Creá las categorías', d: 'Platos, Bebidas, Postres… Cada una sale por su estación: Cocina o Barra.' },
  { t: 'Sumá los platos', d: 'Con foto, precio y opciones. Se guardan solos en el inventario.' },
  { t: 'Publicá', d: 'Tus clientes la ven al escanear el QR de la mesa.' },
]

export const CartaVacia = ({ sinCrear, ocupado, onEjemplo, onCategoria }: { sinCrear?: string; ocupado: boolean; onEjemplo: () => void; onCategoria: () => void }) => (
  <div data-ayuda="carta-vacia" className="flex flex-1 flex-col gap-[22px] overflow-y-auto rounded-[18px] border border-borde bg-superficie px-9 pb-7 pt-9">
    <div>
      <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-acento-texto">Tu carta está vacía</span>
      <h2 className="mt-1.5 text-[32px] font-semibold leading-tight tracking-[-0.03em]">Armá tu carta en 3 pasos</h2>
      <p className="mt-2 max-w-[520px] text-[14px] leading-normal text-texto-2">Todo se hace acá. Los platos se guardan solos en el inventario, así que no tenés que ir a ningún otro lado.</p>
    </div>
    <div className="grid grid-cols-3 gap-3">
      {PASOS.map((p, i) => (
        <div key={p.t} className="flex flex-col gap-2 rounded-panel border border-borde bg-fondo p-4">
          <span className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-pastilla bg-texto text-[13px] font-bold text-superficie">{i + 1}</span>
          <b className="text-[15px]">{p.t}</b>
          <span className="text-[12.5px] leading-snug text-texto-2">{p.d}</span>
        </div>
      ))}
    </div>
    <div className="flex flex-col gap-3 rounded-panel border border-acento/30 bg-acento-suave/50 p-[18px]">
      <div>
        <b className="text-[15px]">¿Querés ahorrar tiempo?</b>
        <div className="mt-[3px] text-[13px] leading-normal text-texto-2">Empezá con un ejemplo de Platos, Bebidas y Postres, con algunos platos cargados. Cambiá los nombres y los precios, y borrá lo que no uses.</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onEjemplo} disabled={!!sinCrear || ocupado} title={sinCrear}
          className="min-h-11 rounded-[12px] bg-texto px-[18px] text-[14px] font-semibold text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">{ocupado ? 'Cargando…' : 'Empezar con un ejemplo'}</button>
        <button type="button" onClick={onCategoria} disabled={!!sinCrear || ocupado} title={sinCrear}
          className="min-h-11 rounded-[12px] border border-borde-fuerte bg-superficie px-[18px] text-[14px] font-semibold text-texto hover:bg-superficie-suave disabled:cursor-not-allowed disabled:opacity-50">Crear mi primera categoría</button>
      </div>
    </div>
  </div>
)
