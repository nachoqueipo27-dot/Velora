// Pantalla externa (desde 3.3.0): los monitores extra de la PC muestran la venta al cliente
// (Pagos) o videos e imágenes (Videos). Cada monitor en uso es una ventana propia de Velora:
// sin bordes, ocupando todo el monitor, fuera de la barra de tareas y SIN TOMAR EL FOCO (el lector
// de códigos escribe en la ventana que tiene el foco: tiene que seguir siendo la del cajero).
//
// - No toma el foco: `focusable(false)` (en Windows, WS_EX_NOACTIVATE) y `focused(false)` (se
//   muestra con SW_SHOWNOACTIVATE). Por si igual lo recibe, se le devuelve a la principal.
// - Si se desenchufa el monitor, Windows movería la ventana a la pantalla del cajero: un hilo
//   revisa cada segundo y la cierra antes. Al volver a enchufarlo, la app la abre de nuevo.
// - Las ventanas externas usan otra carpeta de datos de WebView2 para poder reproducir sonido y
//   video sin que nadie toque la pantalla (autoplay sin gesto del usuario).
// - Salida de audio (38c): Chromium oculta los nombres de los parlantes hasta tener permiso de
//   micrófono, y en la pantalla externa nadie puede tocar "Permitir". Solo en estas ventanas se
//   concede el micrófono (nunca se graba: se abre y se cierra una vez para leer los nombres).
//   La ventana del cajero sigue con el permiso de siempre (lo pregunta WebView2).
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri::webview::{PermissionKind, PermissionResponse};

#[derive(Serialize, Clone)]
pub struct MonitorInfo {
    /// Nombre del sistema + resolución: identifica al monitor aunque se desenchufe.
    clave: String,
    nombre: String,
    ancho: u32,
    alto: u32,
    x: i32,
    y: i32,
    escala: f64,
    principal: bool,
    /// Modelo que informa el monitor ("LG TV", "DELL P2219H"), si Windows lo sabe (38c).
    modelo: Option<String>,
}

#[derive(Deserialize)]
pub struct Identificar {
    clave: String,
    numero: u32,
}

/// Ventanas externas abiertas: etiqueta → clave del monitor.
#[derive(Default)]
pub struct Pantallas(Mutex<HashMap<String, String>>);

fn clave(m: &Monitor) -> String {
    format!("{}|{}x{}", m.name().cloned().unwrap_or_default(), m.size().width, m.size().height)
}

fn buscar<R: Runtime>(app: &AppHandle<R>, c: &str) -> Result<Monitor, String> {
    app.available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|m| clave(m) == c)
        .ok_or_else(|| "Esa pantalla no está conectada.".to_string())
}

/// Ventana sin bordes que no toma el foco, en el rectángulo dado (píxeles físicos).
fn ventana<R: Runtime>(
    app: &AppHandle<R>, etiqueta: &str, ruta: &str, pos: PhysicalPosition<i32>, tam: PhysicalSize<u32>,
) -> Result<WebviewWindow<R>, String> {
    let datos = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("pantalla-webview");
    let w = WebviewWindowBuilder::new(app, etiqueta, WebviewUrl::App(format!("index.html#{}", ruta).into()))
        .title("Velora · pantalla externa")
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .always_on_top(true)
        .shadow(false)
        .visible(false)
        .disable_drag_drop_handler()
        .data_directory(datos)
        // Solo el micrófono (para leer los nombres de los parlantes); lo demás, como siempre.
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .additional_browser_args(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required",
        )
        .build()
        .map_err(|e| e.to_string())?;
    w.set_position(pos).map_err(|e| e.to_string())?;
    w.set_size(tam).map_err(|e| e.to_string())?;
    w.show().map_err(|e| e.to_string())?;
    // Respaldo: si la ventana externa recibe el foco, vuelve a la del cajero.
    let principal = app.get_webview_window("main");
    w.on_window_event(move |e| {
        if let WindowEvent::Focused(true) = e {
            if let Some(p) = &principal {
                let _ = p.set_focus();
            }
        }
    });
    if let Some(p) = app.get_webview_window("main") {
        let _ = p.set_focus();
    }
    Ok(w)
}

/// Nombre GDI del monitor (el que da Tauri, `\\.\DISPLAY2`) → modelo del monitor ("LG TV"), según Windows. Vacío si no se puede.
#[cfg(windows)]
fn modelos() -> HashMap<String, String> {
    use windows::Win32::Devices::Display::{
        DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
        DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
        DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ONLY_ACTIVE_PATHS,
    };
    use windows::Win32::Foundation::ERROR_SUCCESS;
    let texto = |b: &[u16]| String::from_utf16_lossy(b).trim_end_matches(char::from(0)).trim().to_string();
    let mut res = HashMap::new();
    unsafe {
        let (mut np, mut nm) = (0u32, 0u32);
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut np, &mut nm) != ERROR_SUCCESS {
            return res;
        }
        let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); np as usize];
        let mut modos = vec![DISPLAYCONFIG_MODE_INFO::default(); nm as usize];
        if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut np, paths.as_mut_ptr(), &mut nm, modos.as_mut_ptr(), None) != ERROR_SUCCESS {
            return res;
        }
        for p in paths.iter().take(np as usize) {
            let mut origen = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
            origen.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            origen.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
            origen.header.adapterId = p.sourceInfo.adapterId;
            origen.header.id = p.sourceInfo.id;
            let mut destino = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
            destino.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
            destino.header.size = std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
            destino.header.adapterId = p.targetInfo.adapterId;
            destino.header.id = p.targetInfo.id;
            if DisplayConfigGetDeviceInfo(&mut origen.header) == 0 && DisplayConfigGetDeviceInfo(&mut destino.header) == 0 {
                let modelo = texto(&destino.monitorFriendlyDeviceName);
                if !modelo.is_empty() {
                    res.insert(texto(&origen.viewGdiDeviceName), modelo);
                }
            }
        }
    }
    res
}

#[cfg(not(windows))]
fn modelos() -> HashMap<String, String> {
    HashMap::new()
}

#[tauri::command]
pub fn listar_monitores(app: AppHandle) -> Result<Vec<MonitorInfo>, String> {
    let principal = app.primary_monitor().ok().flatten().map(|m| clave(&m));
    let lista = app.available_monitors().map_err(|e| e.to_string())?;
    let modelos = modelos();
    Ok(lista
        .iter()
        .map(|m| MonitorInfo {
            clave: clave(m),
            nombre: m.name().cloned().unwrap_or_default(),
            ancho: m.size().width,
            alto: m.size().height,
            x: m.position().x,
            y: m.position().y,
            escala: m.scale_factor(),
            principal: principal.as_deref() == Some(clave(m).as_str()),
            modelo: m.name().and_then(|n| modelos.get(n).cloned()),
        })
        .collect())
}

/// Abre (o reubica) la ventana externa de un monitor. Async: crear ventanas desde un comando
/// sincrónico traba Windows.
#[tauri::command]
pub async fn abrir_pantalla(
    app: AppHandle, estado: tauri::State<'_, Pantallas>, etiqueta: String, monitor: String, ruta: String,
) -> Result<(), String> {
    let m = buscar(&app, &monitor)?;
    if let Some(w) = app.get_webview_window(&etiqueta) {
        w.set_position(*m.position()).map_err(|e| e.to_string())?;
        w.set_size(*m.size()).map_err(|e| e.to_string())?;
    } else {
        ventana(&app, &etiqueta, &ruta, *m.position(), *m.size())?;
    }
    estado.0.lock().map_err(|e| e.to_string())?.insert(etiqueta, monitor);
    Ok(())
}

#[tauri::command]
pub async fn cerrar_pantalla(app: AppHandle, estado: tauri::State<'_, Pantallas>, etiqueta: String) -> Result<(), String> {
    estado.0.lock().map_err(|e| e.to_string())?.remove(&etiqueta);
    if let Some(w) = app.get_webview_window(&etiqueta) {
        w.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Etiquetas de las ventanas externas abiertas.
#[tauri::command]
pub fn pantallas_abiertas(app: AppHandle, estado: tauri::State<'_, Pantallas>) -> Result<Vec<String>, String> {
    let mut mapa = estado.0.lock().map_err(|e| e.to_string())?;
    mapa.retain(|etiqueta, _| app.get_webview_window(etiqueta).is_some());
    Ok(mapa.keys().cloned().collect())
}

/// "Identificar": un número gigante en el centro de cada pantalla durante 3 segundos.
#[tauri::command]
pub async fn identificar_pantallas(app: AppHandle, lista: Vec<Identificar>) -> Result<(), String> {
    let mut abiertas = Vec::new();
    for i in lista {
        let Ok(m) = buscar(&app, &i.clave) else { continue };
        let lado = (m.size().height / 3).max(240);
        let pos = PhysicalPosition::new(
            m.position().x + (m.size().width as i32 - lado as i32) / 2,
            m.position().y + (m.size().height as i32 - lado as i32) / 2,
        );
        let etiqueta = format!("identificar-{}", i.numero);
        if let Some(w) = app.get_webview_window(&etiqueta) {
            let _ = w.destroy();
        }
        if let Ok(w) = ventana(&app, &etiqueta, &format!("/pantalla/numero?n={}", i.numero), pos, PhysicalSize::new(lado, lado)) {
            abiertas.push(w);
        }
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        for w in abiertas {
            let _ = w.destroy();
        }
    });
    Ok(())
}

/// Cada segundo: si el monitor de una ventana externa ya no está, la cierra (si no, Windows la
/// pasaría a la pantalla del cajero) y avisa a la ventana principal.
pub fn vigilar(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let Ok(monitores) = app.available_monitors() else { continue };
        let conectados: Vec<String> = monitores.iter().map(clave).collect();
        let estado = app.state::<Pantallas>();
        let sueltas: Vec<(String, String)> = match estado.0.lock() {
            Ok(mapa) => mapa.iter().filter(|(_, c)| !conectados.contains(c)).map(|(e, c)| (e.clone(), c.clone())).collect(),
            Err(_) => continue,
        };
        for (etiqueta, c) in sueltas {
            if let Some(w) = app.get_webview_window(&etiqueta) {
                let _ = w.destroy();
            }
            if let Ok(mut mapa) = estado.0.lock() {
                mapa.remove(&etiqueta);
            }
            let _ = app.emit_to("main", "pantalla:desconectada", c);
        }
    });
}
