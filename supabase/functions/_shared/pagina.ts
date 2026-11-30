// Página simple que ven los comercios al volver de autorizar una conexión (OAuth): "Listo, volvé a Velora".
export const pagina = (titulo: string, texto: string, ok: boolean) => new Response(
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title></head>
  <body style="font-family:system-ui,sans-serif;background:#EFEDE8;color:#1A1915;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
  <main style="background:#fff;border:1px solid #E3E0D9;border-radius:16px;padding:32px;max-width:420px;text-align:center">
  <div style="font-size:40px">${ok ? '✓' : '!'}</div><h1 style="font-size:20px;margin:8px 0">${titulo}</h1><p style="color:#55524B;line-height:1.5">${texto}</p></main></body></html>`,
  { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
