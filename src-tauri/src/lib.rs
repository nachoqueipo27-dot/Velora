// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use bcrypt::{hash, verify, DEFAULT_COST};
use sha2::{Digest, Sha256};

mod impresion;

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
    let uid = machine_uid::get().map_err(|e| e.to_string())?;
    let digest = Sha256::digest(format!("velora:{}", uid).as_bytes());
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

// Nombre de la PC, para reconocerla en la licencia ("CAJA-01"). Vacío si no se conoce.
#[tauri::command]
fn nombre_equipo() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default()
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
        .invoke_handler(tauri::generate_handler![
            greet, hash_password, verify_password, id_equipo, nombre_equipo,
            impresion::listar_impresoras, impresion::imprimir_raw
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
