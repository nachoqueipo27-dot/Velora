// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use bcrypt::{hash, verify, DEFAULT_COST};
use sha2::{Digest, Sha256};

mod impresion;
mod arca;
mod pantalla;
mod escritorio;

use tauri::{Manager, WindowEvent};

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

// Cifrado de contraseñas con bcrypt — SIEMPRE en Rust, nunca en JS.
#[tauri::command]
fn hash_password(password: String) -> Result<String, String> {
    hash(password, DEFAULT_COST).map_err(|e| e.to_string())
}

#[tauri::command]
fn verify_password(password: String, hash_str: String) -> Result<bool, String> {
    verify(password, &hash_str).map_err(|e| e.to_string())
}

// Licencias: id fijo de esta PC = sha256("velora:" + id de la máquina), en hex.
// No cambia al reinstalar Velora; sí al formatear o cambiar de computadora.
#[tauri::command]
fn id_equipo() -> Result<String, String> {
    // Solo en desarrollo (3.7.0): VELORA_ID_EQUIPO simula otra PC para probar la sincronización.
    #[cfg(debug_assertions)]
    if let Ok(otro) = std::env::var("VELORA_ID_EQUIPO") {
        let digest = Sha256::digest(format!("velora-prueba:{}", otro).as_bytes());
        return Ok(digest.iter().map(|b| format!("{:02x}", b)).collect());
    }
    let uid = machine_uid::get().map_err(|e| e.to_string())?;
    let digest = Sha256::digest(format!("velora:{}", uid).as_bytes());
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

// Solo en desarrollo (3.7.0): VELORA_DATOS_DIR pone las bases en otra carpeta, para tener dos
// "PCs" en la misma computadora. En release no existe (siempre None).
#[tauri::command]
fn carpeta_datos_prueba() -> Option<String> {
    #[cfg(debug_assertions)]
    {
        return std::env::var("VELORA_DATOS_DIR").ok().filter(|d| !d.trim().is_empty());
    }
    #[cfg(not(debug_assertions))]
    {
        None
    }
}

// Nombre de la PC, para reconocerla en la licencia ("CAJA-01"). Vacío si no se conoce.
#[tauri::command]
fn nombre_equipo() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default()
}

// Copiar la configuración de otra PC (38b): ¿la carpeta de backups de la otra PC existe acá?
// Solo dice si existe (no lee nada): el plugin fs no deja mirar fuera de los datos de la app.
#[tauri::command]
fn existe_carpeta(ruta: String) -> bool {
    !ruta.trim().is_empty() && std::path::Path::new(ruta.trim()).is_dir()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        // Actualizador automático: busca latest.json en los Releases de GitHub.
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Para reiniciar la app después de instalar una actualización.
        .plugin(tauri_plugin_process::init())
        // Pantalla externa: ventanas en los monitores extra (y el vigía que las cierra si se desenchufan).
        .manage(pantalla::Pantallas::default())
        .setup(|app| {
            pantalla::vigilar(app.handle().clone());
            Ok(())
        })
        // Al cerrar la ventana del cajero se cierra todo (las pantallas externas no quedan solas).
        .on_window_event(|w, e| {
            if w.label() == "main" {
                if let WindowEvent::Destroyed = e {
                    w.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            greet, hash_password, verify_password, id_equipo, nombre_equipo, carpeta_datos_prueba, existe_carpeta,
            impresion::listar_impresoras, impresion::imprimir_raw, impresion::imprimir_hoja,
            pantalla::listar_monitores, pantalla::abrir_pantalla, pantalla::cerrar_pantalla,
            pantalla::pantallas_abiertas, pantalla::identificar_pantallas,
            arca::arca_generar_pedido, arca::arca_pedido, arca::arca_cargar_certificado, arca::arca_estado,
            arca::arca_firmar_tra, arca::arca_borrar, arca::arca_soap,
            escritorio::copiar_archivo_portapapeles, escritorio::copiar_archivos_portapapeles, escritorio::capturar_ventana
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
