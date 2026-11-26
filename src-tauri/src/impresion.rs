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
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod sistema {
    pub fn listar() -> Result<Vec<String>, String> {
        Ok(vec![])
    }
    pub fn imprimir(_impresora: &str, _bytes: &[u8]) -> Result<(), String> {
        Err("La impresión directa todavía no está disponible en este sistema.".into())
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
}
