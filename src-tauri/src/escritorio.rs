// Escritorio de Windows (42b):
//  - copiar_archivo_portapapeles: deja un archivo en el portapapeles COMO ARCHIVO (CF_HDROP), así se
//    pega con Ctrl V en WhatsApp (wa.me no puede adjuntar). Lo usan Documentos y Soporte.
//  - copiar_archivos_portapapeles: lo mismo con varios archivos juntos (Soporte: captura y diagnóstico).
//  - capturar_ventana: la captura de la ventana de Velora (solo esa ventana), en PNG, para soporte.

#[tauri::command]
pub fn copiar_archivo_portapapeles(ruta: String) -> Result<(), String> {
    if !std::path::Path::new(&ruta).is_file() {
        return Err("No se encontró el archivo.".into());
    }
    #[cfg(windows)]
    {
        return portapapeles::copiar(&[ruta]);
    }
    #[cfg(not(windows))]
    {
        let _ = ruta;
        Err("Solo en Windows.".into())
    }
}

#[tauri::command]
pub fn copiar_archivos_portapapeles(rutas: Vec<String>) -> Result<(), String> {
    if rutas.is_empty() || rutas.iter().any(|r| !std::path::Path::new(r).is_file()) {
        return Err("No se encontró el archivo.".into());
    }
    #[cfg(windows)]
    {
        return portapapeles::copiar(&rutas);
    }
    #[cfg(not(windows))]
    {
        let _ = rutas;
        Err("Solo en Windows.".into())
    }
}

#[tauri::command]
pub fn capturar_ventana(window: tauri::WebviewWindow, ruta: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        return captura::guardar(hwnd.0 as isize, &ruta);
    }
    #[cfg(not(windows))]
    {
        let _ = (window, ruta);
        Err("Solo en Windows.".into())
    }
}

#[cfg(windows)]
mod portapapeles {
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT};
    use windows::Win32::UI::Shell::DROPFILES;

    const CF_HDROP: u32 = 15;

    /// CF_HDROP: las rutas separadas por un 0 y la lista terminada en otro 0.
    pub fn copiar(rutas: &[String]) -> Result<(), String> {
        let mut ancha: Vec<u16> = Vec::new();
        for r in rutas {
            ancha.extend(r.encode_utf16());
            ancha.push(0);
        }
        ancha.push(0);
        let cabecera = std::mem::size_of::<DROPFILES>();
        let tam = cabecera + ancha.len() * 2;
        unsafe {
            let h: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, tam).map_err(|e| e.to_string())?;
            let p = GlobalLock(h) as *mut u8;
            if p.is_null() {
                let _ = GlobalFree(Some(h));
                return Err("No se pudo preparar el portapapeles.".into());
            }
            let df = p as *mut DROPFILES;
            (*df).pFiles = cabecera as u32;
            (*df).fWide = true.into();
            std::ptr::copy_nonoverlapping(ancha.as_ptr() as *const u8, p.add(cabecera), ancha.len() * 2);
            let _ = GlobalUnlock(h);
            if OpenClipboard(None).is_err() {
                let _ = GlobalFree(Some(h));
                return Err("El portapapeles está ocupado. Probá de nuevo.".into());
            }
            let _ = EmptyClipboard();
            let r = SetClipboardData(CF_HDROP, Some(HANDLE(h.0)));
            let _ = CloseClipboard();
            if r.is_err() {
                let _ = GlobalFree(Some(h));
                return Err("No se pudo copiar el archivo.".into());
            }
        }
        Ok(())
    }
}

#[cfg(windows)]
mod captura {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC, SelectObject,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
    use windows::Win32::UI::WindowsAndMessaging::GetClientRect;

    pub fn guardar(hwnd_raw: isize, ruta: &str) -> Result<(), String> {
        let hwnd = HWND(hwnd_raw as *mut core::ffi::c_void);
        let (ancho, alto, mut bgra) = unsafe {
            let mut rc = RECT::default();
            GetClientRect(hwnd, &mut rc).map_err(|e| e.to_string())?;
            let (w, h) = (rc.right - rc.left, rc.bottom - rc.top);
            if w <= 0 || h <= 0 {
                return Err("La ventana está minimizada.".into());
            }
            let dc = GetDC(Some(hwnd));
            let mem = CreateCompatibleDC(Some(dc));
            let bmp = CreateCompatibleBitmap(dc, w, h);
            let viejo = SelectObject(mem, bmp.into());
            // PW_CLIENTONLY | PW_RENDERFULLCONTENT: también el contenido del WebView2.
            let _ = PrintWindow(hwnd, mem, PRINT_WINDOW_FLAGS(3));
            let mut bi = BITMAPINFO::default();
            bi.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            };
            let mut buf = vec![0u8; (w * h * 4) as usize];
            let lineas = GetDIBits(mem, bmp, 0, h as u32, Some(buf.as_mut_ptr() as *mut _), &mut bi, DIB_RGB_COLORS);
            SelectObject(mem, viejo);
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem);
            ReleaseDC(Some(hwnd), dc);
            if lineas == 0 {
                return Err("No se pudo sacar la captura.".into());
            }
            (w as u32, h as u32, buf)
        };
        // BGRA → RGBA, opaco.
        for px in bgra.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        let archivo = std::fs::File::create(ruta).map_err(|e| e.to_string())?;
        let mut enc = png::Encoder::new(std::io::BufWriter::new(archivo), ancho, alto);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(&bgra).map_err(|e| e.to_string())?;
        Ok(())
    }
}
