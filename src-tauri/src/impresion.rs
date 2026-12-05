// Impresión directa de tickets (desde 2.8.0): bytes ESC/POS a la impresora térmica, sin la
// ventana de impresión del sistema.
//  - Windows: el spooler con el tipo de dato RAW (OpenPrinter / StartDocPrinter / WritePrinter).
//  - macOS: `lpstat -p` para listar y `lp -d <impresora> -o raw` para imprimir.
// Los errores vuelven en español para mostrarlos tal cual en la app.

#[tauri::command]
pub fn listar_impresoras() -> Result<Vec<String>, String> {
    sistema::listar()
}

#[tauri::command]
pub fn imprimir_raw(impresora: String, bytes: Vec<u8>) -> Result<(), String> {
    if impresora.trim().is_empty() {
        return Err("Elegí una impresora en Configuración → Ticket.".into());
    }
    if bytes.is_empty() {
        return Err("No hay nada para imprimir.".into());
    }
    sistema::imprimir(&impresora, &bytes)
}

/// 4.0.4: el ticket en una hoja común (A4, carta…) con una impresora cualquiera. Llega como imagen de
/// 1 bit (`bits`: filas de `ancho_px` puntos, 8 por byte, cada fila completa a 4 bytes; 1 = negro) y se
/// dibuja en `x_mm`, `y_mm` (desde el borde de la hoja) con `ancho_mm` × `alto_mm`. `papel`: el código
/// DMPAPER de Windows (9 = A4, 1 = carta, 5 = oficio, 11 = A5); 0 = el que tenga la impresora.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn imprimir_hoja(
    impresora: String, papel: u16, x_mm: f64, y_mm: f64, ancho_mm: f64, alto_mm: f64, ancho_px: u32, alto_px: u32, bits: Vec<u8>,
) -> Result<(), String> {
    if impresora.trim().is_empty() {
        return Err("Elegí una impresora en Configuración → Ticket.".into());
    }
    let fila = ancho_px.div_ceil(32) * 4;
    if ancho_px == 0 || alto_px == 0 || bits.len() != (fila * alto_px) as usize {
        return Err("No hay nada para imprimir.".into());
    }
    sistema::imprimir_hoja(&impresora, papel, [x_mm, y_mm, ancho_mm, alto_mm], ancho_px, alto_px, &bits, None)
}

#[cfg(target_os = "windows")]
mod sistema {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Graphics::Printing::{
        ClosePrinter, EndDocPrinter, EndPagePrinter, EnumPrintersW, GetPrinterW, OpenPrinterW, StartDocPrinterW,
        StartPagePrinter, WritePrinter, DOC_INFO_1W, PRINTER_ATTRIBUTE_WORK_OFFLINE, PRINTER_ENUM_CONNECTIONS,
        PRINTER_ENUM_LOCAL, PRINTER_HANDLE, PRINTER_INFO_2W, PRINTER_INFO_4W, PRINTER_STATUS_DOOR_OPEN,
        PRINTER_STATUS_ERROR, PRINTER_STATUS_NOT_AVAILABLE, PRINTER_STATUS_OFFLINE, PRINTER_STATUS_PAPER_JAM,
        PRINTER_STATUS_PAPER_OUT, PRINTER_STATUS_PAUSED, PRINTER_STATUS_USER_INTERVENTION,
    };

    const ERROR_ACCESS_DENIED: i32 = 5;
    const ERROR_INVALID_PRINTER_NAME: i32 = 1801;

    fn ancho(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn texto(p: PWSTR) -> String {
        if p.is_null() { String::new() } else { p.to_string().unwrap_or_default() }
    }

    pub fn listar() -> Result<Vec<String>, String> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let mut necesarios = 0u32;
        let mut cantidad = 0u32;
        unsafe {
            // Primero se pregunta cuánto espacio hace falta (falla a propósito con buffer vacío).
            let _ = EnumPrintersW(flags, PCWSTR::null(), 4, None, &mut necesarios, &mut cantidad);
            if necesarios == 0 {
                return Ok(vec![]);
            }
            let mut buffer = vec![0u8; necesarios as usize];
            EnumPrintersW(flags, PCWSTR::null(), 4, Some(&mut buffer), &mut necesarios, &mut cantidad)
                .map_err(|e| format!("No se pudo leer la lista de impresoras: {}", e.message()))?;
            let infos = std::slice::from_raw_parts(buffer.as_ptr() as *const PRINTER_INFO_4W, cantidad as usize);
            let mut nombres: Vec<String> = infos.iter().map(|i| texto(i.pPrinterName)).filter(|n| !n.is_empty()).collect();
            nombres.sort();
            nombres.dedup();
            Ok(nombres)
        }
    }

    /// Lo que el spooler sabe del estado de la impresora (apagada, sin papel…), si algo anda mal.
    unsafe fn problema(h: PRINTER_HANDLE) -> Option<String> {
        let mut necesarios = 0u32;
        let _ = GetPrinterW(h, 2, None, &mut necesarios);
        if necesarios == 0 {
            return None;
        }
        let mut buffer = vec![0u8; necesarios as usize];
        if GetPrinterW(h, 2, Some(&mut buffer), &mut necesarios).is_err() {
            return None;
        }
        let info = &*(buffer.as_ptr() as *const PRINTER_INFO_2W);
        let s = info.Status;
        if s & PRINTER_STATUS_PAPER_OUT != 0 {
            return Some("La impresora no tiene papel. Poné un rollo nuevo y probá de nuevo.".into());
        }
        if s & PRINTER_STATUS_PAPER_JAM != 0 {
            return Some("Se trabó el papel en la impresora. Abrila, acomodá el rollo y probá de nuevo.".into());
        }
        if s & PRINTER_STATUS_DOOR_OPEN != 0 {
            return Some("La tapa de la impresora está abierta.".into());
        }
        if s & (PRINTER_STATUS_OFFLINE | PRINTER_STATUS_NOT_AVAILABLE) != 0 || info.Attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE != 0 {
            return Some("La impresora está apagada o desconectada. Revisá el cable y que esté prendida.".into());
        }
        if s & PRINTER_STATUS_PAUSED != 0 {
            return Some("La impresora está en pausa en Windows. Reanudala desde Impresoras y escáneres.".into());
        }
        if s & (PRINTER_STATUS_ERROR | PRINTER_STATUS_USER_INTERVENTION) != 0 {
            return Some("La impresora informa un error. Revisala (papel, tapa, cable) y probá de nuevo.".into());
        }
        None
    }

    /// Abre la impresora con un mensaje claro si no existe o no hay permiso.
    unsafe fn abrir(impresora: &str, nombre: &[u16]) -> Result<PRINTER_HANDLE, String> {
        let mut h = PRINTER_HANDLE::default();
        if let Err(e) = OpenPrinterW(PCWSTR(nombre.as_ptr()), &mut h, None) {
            return Err(match e.code().0 & 0xFFFF {
                ERROR_INVALID_PRINTER_NAME => format!("No se encontró la impresora «{}». Elegila de nuevo en Configuración → Ticket.", impresora),
                ERROR_ACCESS_DENIED => format!("Windows no da permiso para imprimir en «{}».", impresora),
                _ => format!("No se pudo abrir la impresora «{}»: {}", impresora, e.message()),
            });
        }
        Ok(h)
    }

    /// El ticket como imagen en una hoja (GDI: el driver de la impresora lo dibuja a su resolución).
    /// `caja`: x, y, ancho y alto en mm desde el borde de la hoja. `salida`: un archivo en vez del
    /// papel (solo para las pruebas, con «Microsoft Print to PDF»).
    #[allow(clippy::too_many_arguments)]
    pub fn imprimir_hoja(impresora: &str, papel: u16, caja: [f64; 4], ancho_px: u32, alto_px: u32, bits: &[u8], salida: Option<&str>) -> Result<(), String> {
        use windows::Win32::Graphics::Gdi::{
            CreateDCW, DeleteDC, GetDeviceCaps, StretchDIBits, BITMAPINFOHEADER, BI_RGB, DEVMODEW, DIB_RGB_COLORS, DM_IN_BUFFER,
            DM_ORIENTATION, DM_OUT_BUFFER, DM_PAPERSIZE, LOGPIXELSX, LOGPIXELSY, PHYSICALOFFSETX, PHYSICALOFFSETY, RGBQUAD, SRCCOPY,
        };
        use windows::Win32::Graphics::Printing::DocumentPropertiesW;
        use windows::Win32::Storage::Xps::{EndDoc, EndPage, StartDocW, StartPage, DOCINFOW};

        // BITMAPINFO con los dos colores de una imagen de 1 bit (0 = blanco, 1 = negro).
        #[repr(C)]
        struct InfoBn { cabecera: BITMAPINFOHEADER, colores: [RGBQUAD; 2] }

        let nombre = ancho(impresora);
        unsafe {
            // La hoja elegida (y vertical) en la configuración de la impresora, solo para este trabajo.
            let h = abrir(impresora, &nombre)?;
            if let Some(p) = problema(h) {
                let _ = ClosePrinter(h);
                return Err(p);
            }
            let tam = DocumentPropertiesW(None, h, PCWSTR(nombre.as_ptr()), None, None, 0);
            let mut modo: Vec<u8> = Vec::new();
            if tam > 0 {
                modo = vec![0u8; tam as usize];
                let dm = modo.as_mut_ptr() as *mut DEVMODEW;
                if DocumentPropertiesW(None, h, PCWSTR(nombre.as_ptr()), Some(dm), None, DM_OUT_BUFFER.0) < 0 {
                    modo.clear();
                } else {
                    let campos = &mut (*dm).Anonymous1.Anonymous1;
                    campos.dmOrientation = 1; // vertical
                    (*dm).dmFields |= DM_ORIENTATION;
                    if papel != 0 {
                        campos.dmPaperSize = papel as i16;
                        (*dm).dmFields |= DM_PAPERSIZE;
                    }
                    let _ = DocumentPropertiesW(None, h, PCWSTR(nombre.as_ptr()), Some(dm), Some(dm), DM_IN_BUFFER.0 | DM_OUT_BUFFER.0);
                }
            }
            let _ = ClosePrinter(h);

            let dm = if modo.is_empty() { None } else { Some(modo.as_ptr() as *const DEVMODEW) };
            let hdc = CreateDCW(windows::core::w!("WINSPOOL"), PCWSTR(nombre.as_ptr()), PCWSTR::null(), dm);
            if hdc.is_invalid() {
                return Err(format!("No se pudo preparar la impresora «{}».", impresora));
            }
            let resultado = (|| {
                let ppp_x = GetDeviceCaps(Some(hdc), LOGPIXELSX) as f64;
                let ppp_y = GetDeviceCaps(Some(hdc), LOGPIXELSY) as f64;
                // Las coordenadas arrancan donde la impresora puede imprimir, no en el borde de la hoja.
                let borde_x = GetDeviceCaps(Some(hdc), PHYSICALOFFSETX) as f64;
                let borde_y = GetDeviceCaps(Some(hdc), PHYSICALOFFSETY) as f64;
                if ppp_x <= 0.0 || ppp_y <= 0.0 {
                    return Err("La impresora no informó su resolución.".to_string());
                }
                let a_x = |mm: f64| (mm / 25.4 * ppp_x).round();
                let a_y = |mm: f64| (mm / 25.4 * ppp_y).round();
                let [x, y, w, alto] = caja;

                let doc_nombre = ancho("Ticket Velora");
                let archivo = salida.map(ancho);
                let doc = DOCINFOW {
                    cbSize: std::mem::size_of::<DOCINFOW>() as i32,
                    lpszDocName: PCWSTR(doc_nombre.as_ptr()),
                    lpszOutput: archivo.as_ref().map_or(PCWSTR::null(), |a| PCWSTR(a.as_ptr())),
                    ..Default::default()
                };
                if StartDocW(hdc, &doc) <= 0 {
                    return Err(format!("La impresora no aceptó el ticket: {}", windows::core::Error::from_win32().message()));
                }
                if StartPage(hdc) <= 0 {
                    let _ = EndDoc(hdc);
                    return Err("La impresora no aceptó la hoja.".into());
                }
                let blanco = RGBQUAD { rgbBlue: 255, rgbGreen: 255, rgbRed: 255, rgbReserved: 0 };
                let info = InfoBn {
                    cabecera: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: ancho_px as i32,
                        biHeight: -(alto_px as i32), // de arriba hacia abajo
                        biPlanes: 1,
                        biBitCount: 1,
                        biCompression: BI_RGB.0,
                        ..Default::default()
                    },
                    colores: [blanco, RGBQUAD::default()],
                };
                let dibujadas = StretchDIBits(
                    hdc, (a_x(x) - borde_x) as i32, (a_y(y) - borde_y) as i32, a_x(w) as i32, a_y(alto) as i32,
                    0, 0, ancho_px as i32, alto_px as i32, Some(bits.as_ptr() as *const core::ffi::c_void),
                    &info as *const InfoBn as *const _, DIB_RGB_COLORS, SRCCOPY,
                );
                let _ = EndPage(hdc);
                let fin = EndDoc(hdc);
                if dibujadas <= 0 {
                    return Err("La impresora no pudo dibujar el ticket.".into());
                }
                if fin <= 0 {
                    return Err("La impresora no terminó el trabajo. Revisá que esté prendida y con hojas.".into());
                }
                Ok(())
            })();
            let _ = DeleteDC(hdc);
            resultado
        }
    }

    pub fn imprimir(impresora: &str, bytes: &[u8]) -> Result<(), String> {
        let nombre = ancho(impresora);
        let mut h = PRINTER_HANDLE::default();
        unsafe {
            if let Err(e) = OpenPrinterW(PCWSTR(nombre.as_ptr()), &mut h, None) {
                return Err(match e.code().0 & 0xFFFF {
                    ERROR_INVALID_PRINTER_NAME => format!("No se encontró la impresora «{}». Elegila de nuevo en Configuración → Ticket.", impresora),
                    ERROR_ACCESS_DENIED => format!("Windows no da permiso para imprimir en «{}».", impresora),
                    _ => format!("No se pudo abrir la impresora «{}»: {}", impresora, e.message()),
                });
            }
            let resultado = (|| {
                if let Some(p) = problema(h) {
                    return Err(p);
                }
                let mut doc_nombre = ancho("Ticket Velora");
                let mut tipo = ancho("RAW");
                let doc = DOC_INFO_1W {
                    pDocName: PWSTR(doc_nombre.as_mut_ptr()),
                    pOutputFile: PWSTR::null(),
                    pDatatype: PWSTR(tipo.as_mut_ptr()),
                };
                if StartDocPrinterW(h, 1, &doc) == 0 {
                    let e = windows::core::Error::from_win32();
                    return Err(if e.code().0 & 0xFFFF == ERROR_ACCESS_DENIED {
                        "Windows no da permiso para imprimir en esa impresora.".to_string()
                    } else {
                        format!("La impresora no aceptó el ticket: {}", e.message())
                    });
                }
                let _ = StartPagePrinter(h);
                let mut escritos = 0u32;
                let ok = WritePrinter(h, bytes.as_ptr() as *const core::ffi::c_void, bytes.len() as u32, &mut escritos).as_bool();
                let _ = EndPagePrinter(h);
                let _ = EndDocPrinter(h);
                if !ok || escritos as usize != bytes.len() {
                    return Err("No se pudo mandar el ticket completo a la impresora. Revisá que esté prendida y con papel.".into());
                }
                Ok(())
            })();
            let _ = ClosePrinter(h);
            resultado
        }
    }
}

#[cfg(target_os = "macos")]
mod sistema {
    use std::io::Write;
    use std::process::{Command, Stdio};

    pub fn listar() -> Result<Vec<String>, String> {
        let salida = Command::new("lpstat").arg("-p").output().map_err(|e| format!("No se pudo leer la lista de impresoras: {}", e))?;
        // "printer Nombre is idle.  enabled since …"
        Ok(String::from_utf8_lossy(&salida.stdout)
            .lines()
            .filter_map(|l| l.strip_prefix("printer ").and_then(|r| r.split_whitespace().next()).map(String::from))
            .collect())
    }

    pub fn imprimir(impresora: &str, bytes: &[u8]) -> Result<(), String> {
        let mut hijo = Command::new("lp")
            .args(["-d", impresora, "-o", "raw"])
            .stdin(Stdio::piped())
            .stderr(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .map_err(|e| format!("No se pudo imprimir: {}", e))?;
        hijo.stdin.take().ok_or("No se pudo imprimir.")?.write_all(bytes).map_err(|e| format!("No se pudo imprimir: {}", e))?;
        let salida = hijo.wait_with_output().map_err(|e| format!("No se pudo imprimir: {}", e))?;
        if salida.status.success() {
            return Ok(());
        }
        let err = String::from_utf8_lossy(&salida.stderr).to_lowercase();
        Err(if err.contains("does not exist") || err.contains("unknown") {
            format!("No se encontró la impresora «{}». Elegila de nuevo en Configuración → Ticket.", impresora)
        } else if err.contains("not permitted") || err.contains("forbidden") {
            format!("El sistema no da permiso para imprimir en «{}».", impresora)
        } else {
            format!("La impresora no aceptó el ticket: {}", err.trim())
        })
    }

    pub fn imprimir_hoja(_: &str, _: u16, _: [f64; 4], _: u32, _: u32, _: &[u8], _: Option<&str>) -> Result<(), String> {
        Err("Imprimir el ticket en una hoja todavía no está disponible en este sistema: usá «Con la ventana del sistema».".into())
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod sistema {
    pub fn listar() -> Result<Vec<String>, String> {
        Ok(vec![])
    }
    pub fn imprimir(_impresora: &str, _bytes: &[u8]) -> Result<(), String> {
        Err("La impresión directa todavía no está disponible en este sistema.".into())
    }
    pub fn imprimir_hoja(_: &str, _: u16, _: [f64; 4], _: u32, _: u32, _: &[u8], _: Option<&str>) -> Result<(), String> {
        Err("Imprimir el ticket en una hoja todavía no está disponible en este sistema.".into())
    }
}

#[cfg(test)]
mod pruebas {
    #[test]
    fn lista_e_impresora_inexistente() {
        let lista = super::listar_impresoras();
        println!("impresoras: {:?}", lista);
        assert!(lista.is_ok());
        let err = super::imprimir_raw("Impresora que no existe 123".into(), vec![0x1b, 0x40]).unwrap_err();
        println!("error: {}", err);
        assert!(err.contains("No se encontró"));
    }

    /// El ticket en una hoja A4 con «Microsoft Print to PDF» a un archivo (sin papel). Lo corre
    /// `cargo test hoja_a_pdf -- --nocapture` con VELORA_PDF_PRUEBA=<ruta.pdf>.
    #[cfg(target_os = "windows")]
    #[test]
    fn hoja_a_pdf() {
        let Ok(ruta) = std::env::var("VELORA_PDF_PRUEBA") else { return };
        // 80 × 100 puntos: un marco y una diagonal (1 = negro), filas completas a 4 bytes.
        let (w, h) = (80u32, 100u32);
        let fila = (w.div_ceil(32) * 4) as usize;
        let mut bits = vec![0u8; fila * h as usize];
        let mut negro = |x: u32, y: u32| bits[y as usize * fila + (x / 8) as usize] |= 0x80 >> (x % 8);
        for x in 0..w { negro(x, 0); negro(x, h - 1); }
        for y in 0..h { negro(0, y); negro(w - 1, y); negro((y * (w - 1)) / (h - 1), y); }
        super::sistema::imprimir_hoja("Microsoft Print to PDF", 9, [20.0, 30.0, 80.0, 100.0], w, h, &bits, Some(&ruta)).unwrap();
        assert!(std::fs::metadata(&ruta).map(|m| m.len() > 0).unwrap_or(false));
    }
}
