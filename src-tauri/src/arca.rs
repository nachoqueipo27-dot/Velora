// Facturación electrónica de ARCA (40): el certificado del comercio y la conexión directa con los
// web services de ARCA, todo desde esta PC.
//  - La clave RSA 2048 se genera acá y se guarda cifrada con DPAPI de Windows (atada al usuario de
//    Windows). Nunca sale de la PC, nunca va a Supabase ni a git, y no se loguea.
//  - El CSR lleva C=AR, O=razón social, CN=alias y serialNumber="CUIT <cuit>".
//  - El TRA del WSAA se firma en CMS/PKCS#7 (SignedData con el certificado), en Rust puro
//    (RustCrypto: rsa, x509-cert, cms, der): sin OpenSSL.
//  - Las llamadas SOAP salen de la PC directo a ARCA (solo a sus dominios).

use std::path::PathBuf;
use std::str::FromStr;
use std::time::Duration;

use cms::builder::{SignedDataBuilder, SignerInfoBuilder};
use cms::cert::{CertificateChoices, IssuerAndSerialNumber};
use cms::signed_data::{EncapsulatedContentInfo, SignerIdentifier};
use der::asn1::OctetString;
use der::pem::LineEnding;
use der::{Any, Decode, DecodePem, Encode, EncodePem, Tag};
use rsa::pkcs1v15::{Signature, SigningKey};
use rsa::pkcs8::{DecodePrivateKey, EncodePrivateKey, EncodePublicKey};
use rsa::{RsaPrivateKey, RsaPublicKey};
use serde::Serialize;
use sha2::Sha256;
use spki::AlgorithmIdentifierOwned;
use tauri::Manager;
use x509_cert::builder::{Builder, RequestBuilder};
use x509_cert::name::Name;
use x509_cert::Certificate;

const OID_SERIAL_NUMBER: &str = "2.5.4.5";
const OID_SHA256: &str = "2.16.840.1.101.3.4.2.1";
const OID_DATA: &str = "1.2.840.113549.1.7.1";

fn carpeta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    // En desarrollo, con VELORA_DATOS_DIR (PCs simuladas), junto a sus bases.
    let base = if cfg!(debug_assertions) {
        std::env::var("VELORA_DATOS_DIR").ok().filter(|d| !d.trim().is_empty()).map(PathBuf::from)
    } else {
        None
    };
    let base = match base {
        Some(b) => b,
        None => app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    };
    let dir = base.join("arca");
    std::fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta del certificado: {e}"))?;
    Ok(dir)
}

// ── DPAPI (almacén seguro de Windows) ─────────────────────────────────────────

#[cfg(windows)]
fn proteger(datos: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
    unsafe {
        let entrada = CRYPT_INTEGER_BLOB { cbData: datos.len() as u32, pbData: datos.as_ptr() as *mut u8 };
        let mut salida = CRYPT_INTEGER_BLOB::default();
        CryptProtectData(&entrada, windows::core::w!("Velora ARCA"), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut salida)
            .map_err(|e| format!("Windows no pudo cifrar la clave: {e}"))?;
        let v = std::slice::from_raw_parts(salida.pbData, salida.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(salida.pbData as _)));
        Ok(v)
    }
}

#[cfg(windows)]
fn desproteger(datos: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
    unsafe {
        let entrada = CRYPT_INTEGER_BLOB { cbData: datos.len() as u32, pbData: datos.as_ptr() as *mut u8 };
        let mut salida = CRYPT_INTEGER_BLOB::default();
        CryptUnprotectData(&entrada, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut salida)
            .map_err(|_| "No se pudo leer la clave del certificado en este usuario de Windows.".to_string())?;
        let v = std::slice::from_raw_parts(salida.pbData, salida.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(salida.pbData as _)));
        Ok(v)
    }
}

#[cfg(not(windows))]
fn proteger(_: &[u8]) -> Result<Vec<u8>, String> { Err("Solo en Windows".into()) }
#[cfg(not(windows))]
fn desproteger(_: &[u8]) -> Result<Vec<u8>, String> { Err("Solo en Windows".into()) }

fn leer_clave(ruta: &PathBuf) -> Result<RsaPrivateKey, String> {
    let cifrada = std::fs::read(ruta).map_err(|_| "No hay clave del certificado en esta PC.".to_string())?;
    let der = zeroize_vec(desproteger(&cifrada)?);
    RsaPrivateKey::from_pkcs8_der(&der.0).map_err(|_| "La clave guardada no es válida.".to_string())
}

/// Borra los bytes de la clave al soltarla.
struct Secreto(Vec<u8>);
impl Drop for Secreto { fn drop(&mut self) { for b in self.0.iter_mut() { *b = 0 } } }
fn zeroize_vec(v: Vec<u8>) -> Secreto { Secreto(v) }

// ── Nombre del CSR ────────────────────────────────────────────────────────────

/// Escapa un valor para un nombre RFC 4514 (",", "+", "\"", "\\", "<", ">", ";", "=").
fn escapar(v: &str) -> String {
    let mut s = String::new();
    for (i, c) in v.trim().chars().enumerate() {
        if matches!(c, ',' | '+' | '"' | '\\' | '<' | '>' | ';' | '=') || (i == 0 && c == '#') { s.push('\\'); }
        s.push(c);
    }
    s
}

/// El nombre del CSR (subject), en el orden de RFC 4514 (el último va primero en el DN).
pub fn nombre_csr(cuit: &str, razon: &str, alias: &str) -> Result<Name, String> {
    let dn = format!("serialNumber=CUIT {},CN={},O={},C=AR", escapar(cuit), escapar(alias), escapar(razon));
    Name::from_str(&dn).map_err(|e| format!("Datos inválidos para el certificado: {e}"))
}

pub fn armar_csr(clave: &RsaPrivateKey, cuit: &str, razon: &str, alias: &str) -> Result<String, String> {
    let firmante = SigningKey::<Sha256>::new(clave.clone());
    let constructor = RequestBuilder::new(nombre_csr(cuit, razon, alias)?, &firmante).map_err(|e| e.to_string())?;
    let csr = constructor.build::<Signature>().map_err(|e| e.to_string())?;
    csr.to_pem(LineEnding::LF).map_err(|e| e.to_string())
}

// ── Certificado ───────────────────────────────────────────────────────────────

pub fn leer_certificado(texto: &str) -> Result<Certificate, String> {
    let t = texto.trim();
    if t.starts_with("-----BEGIN") {
        Certificate::from_pem(t.as_bytes()).map_err(|_| "El archivo no es un certificado válido (.crt).".to_string())
    } else {
        // DER en base64 sin encabezado, o binario pasado como base64.
        let b = base64_decode(t).ok_or("El archivo no es un certificado válido (.crt).")?;
        Certificate::from_der(&b).map_err(|_| "El archivo no es un certificado válido (.crt).".to_string())
    }
}

fn base64_decode(s: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(s.split_whitespace().collect::<String>()).ok()
}

/// "CUIT 20123456789" del serialNumber del sujeto (o el número solo).
pub fn cuit_del_certificado(c: &Certificate) -> Option<String> {
    for rdn in c.tbs_certificate.subject.0.iter() {
        for atv in rdn.0.iter() {
            if atv.oid.to_string() == OID_SERIAL_NUMBER {
                let v = String::from_utf8_lossy(atv.value.value()).to_string();
                let digitos: String = v.chars().filter(|c| c.is_ascii_digit()).collect();
                if digitos.len() == 11 { return Some(digitos); }
            }
        }
    }
    None
}

fn spki_der(c: &Certificate) -> Result<Vec<u8>, String> {
    c.tbs_certificate.subject_public_key_info.to_der().map_err(|e| e.to_string())
}

pub fn coincide(c: &Certificate, clave: &RsaPrivateKey) -> Result<bool, String> {
    let publica = RsaPublicKey::from(clave).to_public_key_der().map_err(|e| e.to_string())?;
    Ok(spki_der(c)? == publica.as_bytes())
}

// ── Firma del TRA (CMS SignedData) ───────────────────────────────────────────

pub fn firmar_tra(tra: &str, cert: &Certificate, clave: &RsaPrivateKey) -> Result<String, String> {
    use base64::Engine;
    let contenido = EncapsulatedContentInfo {
        econtent_type: const_oid::ObjectIdentifier::new_unwrap(OID_DATA),
        econtent: Some(Any::new(Tag::OctetString, OctetString::new(tra.as_bytes()).map_err(|e| e.to_string())?.as_bytes()).map_err(|e| e.to_string())?),
    };
    let sid = SignerIdentifier::IssuerAndSerialNumber(IssuerAndSerialNumber {
        issuer: cert.tbs_certificate.issuer.clone(),
        serial_number: cert.tbs_certificate.serial_number.clone(),
    });
    let digest = AlgorithmIdentifierOwned { oid: const_oid::ObjectIdentifier::new_unwrap(OID_SHA256), parameters: None };
    let firmante = SigningKey::<Sha256>::new(clave.clone());
    let info = SignerInfoBuilder::new(&firmante, sid, digest.clone(), &contenido, None).map_err(|e| e.to_string())?;
    let mut b = SignedDataBuilder::new(&contenido);
    b.add_digest_algorithm(digest).map_err(|e| e.to_string())?;
    b.add_certificate(CertificateChoices::Certificate(cert.clone())).map_err(|e| e.to_string())?;
    b.add_signer_info::<SigningKey<Sha256>, Signature>(info).map_err(|e| e.to_string())?;
    let ci = b.build().map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(ci.to_der().map_err(|e| e.to_string())?))
}

// ── Comandos ──────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct EstadoCertificado {
    hay_clave: bool,
    hay_pedido: bool,
    hay_certificado: bool,
    cuit: Option<String>,
    /// Segundos Unix del vencimiento.
    vence: Option<u64>,
    sujeto: Option<String>,
}

/// Genera la clave (queda como "pedido" hasta cargar el .crt) y devuelve el CSR en PEM.
#[tauri::command]
pub async fn arca_generar_pedido(app: tauri::AppHandle, cuit: String, razon_social: String, alias: String) -> Result<String, String> {
    let dir = carpeta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if cuit.len() != 11 || !cuit.chars().all(|c| c.is_ascii_digit()) { return Err("El CUIT tiene que tener 11 números.".to_string()); }
        let mut rng = rand::thread_rng();
        let clave = RsaPrivateKey::new(&mut rng, 2048).map_err(|e| e.to_string())?;
        let csr = armar_csr(&clave, &cuit, &razon_social, &alias)?;
        let der = clave.to_pkcs8_der().map_err(|e| e.to_string())?;
        std::fs::write(dir.join("pedido.dpapi"), proteger(der.as_bytes())?).map_err(|e| e.to_string())?;
        std::fs::write(dir.join("pedido.csr"), &csr).map_err(|e| e.to_string())?;
        Ok(csr)
    }).await.map_err(|e| e.to_string())?
}

/// El CSR del pedido en curso (para volver a guardarlo).
#[tauri::command]
pub fn arca_pedido(app: tauri::AppHandle) -> Result<Option<String>, String> {
    Ok(std::fs::read_to_string(carpeta(&app)?.join("pedido.csr")).ok())
}

/// Carga el .crt: tiene que ser del CUIT y de la clave del pedido (o de la clave actual).
#[tauri::command]
pub fn arca_cargar_certificado(app: tauri::AppHandle, contenido: String, cuit: String) -> Result<EstadoCertificado, String> {
    let dir = carpeta(&app)?;
    let cert = leer_certificado(&contenido)?;
    let del = cuit_del_certificado(&cert).ok_or("El certificado no trae el CUIT. ¿Es el que te dio ARCA?")?;
    if del != cuit { return Err(format!("El certificado es del CUIT {del}, no del {cuit}.")); }
    let pedido = dir.join("pedido.dpapi");
    let actual = dir.join("clave.dpapi");
    if pedido.exists() && coincide(&cert, &leer_clave(&pedido)?)? {
        std::fs::rename(&pedido, &actual).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(dir.join("pedido.csr"));
    } else if !(actual.exists() && coincide(&cert, &leer_clave(&actual)?)?) {
        return Err("El certificado no coincide con el pedido que generó Velora en esta PC. Subí a ARCA el archivo .csr de esta PC y cargá el .crt que te devuelve.".into());
    }
    let pem = cert.to_pem(LineEnding::LF).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("certificado.crt"), pem).map_err(|e| e.to_string())?;
    arca_estado(app)
}

#[tauri::command]
pub fn arca_estado(app: tauri::AppHandle) -> Result<EstadoCertificado, String> {
    let dir = carpeta(&app)?;
    let cert = std::fs::read_to_string(dir.join("certificado.crt")).ok().and_then(|t| leer_certificado(&t).ok());
    Ok(EstadoCertificado {
        hay_clave: dir.join("clave.dpapi").exists(),
        hay_pedido: dir.join("pedido.dpapi").exists(),
        hay_certificado: cert.is_some(),
        cuit: cert.as_ref().and_then(cuit_del_certificado),
        vence: cert.as_ref().map(|c| c.tbs_certificate.validity.not_after.to_unix_duration().as_secs()),
        sujeto: cert.as_ref().map(|c| c.tbs_certificate.subject.to_string()),
    })
}

/// Firma el TRA (XML) con el certificado y la clave de esta PC: CMS en base64 para LoginCms.
#[tauri::command]
pub async fn arca_firmar_tra(app: tauri::AppHandle, tra: String) -> Result<String, String> {
    let dir = carpeta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let cert = leer_certificado(&std::fs::read_to_string(dir.join("certificado.crt")).map_err(|_| "No hay certificado cargado.".to_string())?)?;
        let clave = leer_clave(&dir.join("clave.dpapi"))?;
        firmar_tra(&tra, &cert, &clave)
    }).await.map_err(|e| e.to_string())?
}

/// Borra el certificado y la clave de esta PC (desconectar).
#[tauri::command]
pub fn arca_borrar(app: tauri::AppHandle) -> Result<(), String> {
    let dir = carpeta(&app)?;
    for f in ["clave.dpapi", "pedido.dpapi", "pedido.csr", "certificado.crt"] { let _ = std::fs::remove_file(dir.join(f)); }
    Ok(())
}

#[derive(Serialize)]
pub struct RespuestaSoap { status: u16, cuerpo: String }

/// POST SOAP a ARCA (solo a sus dominios, por HTTPS).
#[tauri::command]
pub async fn arca_soap(url: String, accion: String, cuerpo: String) -> Result<RespuestaSoap, String> {
    let host = url.strip_prefix("https://").and_then(|r| r.split('/').next()).unwrap_or("").to_lowercase();
    if !(host.ends_with(".afip.gov.ar") || host.ends_with(".arca.gob.ar")) { return Err("Dirección de ARCA no válida.".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let tls = native_tls::TlsConnector::new().map_err(|e| e.to_string())?;
        let agente = ureq::AgentBuilder::new().tls_connector(std::sync::Arc::new(tls)).timeout(Duration::from_secs(40)).build();
        let r = agente.post(&url).set("Content-Type", "text/xml; charset=utf-8").set("SOAPAction", &accion).send_string(&cuerpo);
        match r {
            Ok(res) => { let s = res.status(); Ok(RespuestaSoap { status: s, cuerpo: res.into_string().map_err(|e| e.to_string())? }) }
            Err(ureq::Error::Status(s, res)) => Ok(RespuestaSoap { status: s, cuerpo: res.into_string().unwrap_or_default() }),
            Err(e) => Err(format!("sin_conexion: {e}")),
        }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use x509_cert::builder::{CertificateBuilder, Profile};
    use x509_cert::serial_number::SerialNumber;
    use x509_cert::time::Validity;

    #[test]
    fn csr_certificado_y_firma() {
        let mut rng = rand::thread_rng();
        let clave = RsaPrivateKey::new(&mut rng, 2048).unwrap();
        let csr = armar_csr(&clave, "20123456786", "Fernández, Lucía & Cía", "velora").unwrap();
        assert!(csr.starts_with("-----BEGIN CERTIFICATE REQUEST-----"));
        let req = x509_cert::request::CertReq::from_pem(csr.as_bytes()).unwrap();
        let sujeto = req.info.subject.to_string();
        assert!(sujeto.contains("CUIT 20123456786"), "{sujeto}");
        // Un certificado firmado con la misma clave (como el que devuelve ARCA).
        let firmante = SigningKey::<Sha256>::new(clave.clone());
        let spki = spki::SubjectPublicKeyInfoOwned::from_key(RsaPublicKey::from(&clave)).unwrap();
        let cert = CertificateBuilder::new(Profile::Root, SerialNumber::from(42u32), Validity::from_now(Duration::from_secs(3600 * 24 * 730)).unwrap(),
            nombre_csr("20123456786", "Fernández Lucía", "velora").unwrap(), spki, &firmante).unwrap().build::<Signature>().unwrap();
        assert_eq!(cuit_del_certificado(&cert).as_deref(), Some("20123456786"));
        assert!(coincide(&cert, &clave).unwrap());
        let otra = RsaPrivateKey::new(&mut rng, 2048).unwrap();
        assert!(!coincide(&cert, &otra).unwrap());
        let pem = cert.to_pem(LineEnding::LF).unwrap();
        assert!(leer_certificado(&pem).is_ok());
        let cms = firmar_tra("<loginTicketRequest version=\"1.0\"></loginTicketRequest>", &cert, &clave).unwrap();
        use base64::Engine;
        let der = base64::engine::general_purpose::STANDARD.decode(cms).unwrap();
        let ci = cms::content_info::ContentInfo::from_der(&der).unwrap();
        assert_eq!(ci.content_type.to_string(), "1.2.840.113549.1.7.2");
    }
}

#[cfg(test)]
mod red {
    /// cargo test --lib arca::red -- --ignored: FEDummy real de homologación (sin certificado).
    #[test]
    #[ignore]
    fn fedummy_homologacion() {
        let cuerpo = r#"<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/"><soap:Body><ar:FEDummy/></soap:Body></soap:Envelope>"#;
        let r = tauri::async_runtime::block_on(super::arca_soap("https://wswhomo.afip.gov.ar/wsfev1/service.asmx".into(), "http://ar.gov.afip.dif.FEV1/FEDummy".into(), cuerpo.into())).unwrap();
        println!("FEDUMMY {} {}", r.status, r.cuerpo);
        assert_eq!(r.status, 200);
        assert!(r.cuerpo.contains("<AppServer>OK</AppServer>"));
    }
}
