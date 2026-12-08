use axum::http::{HeaderMap, HeaderValue, header};
use base64::{Engine, engine::general_purpose::STANDARD};
use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

/// The token forms must send back, and the cookie to set when the visitor had no valid one.
pub struct Csrf {
    pub token: String,
    pub set_cookie: Option<HeaderValue>,
}

fn sign(nonce: &str, secret: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC accepts a key of any length");
    mac.update(nonce.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

fn is_signed(token: &str, secret: &str) -> bool {
    token
        .split_once('.')
        .is_some_and(|(nonce, signature)| constant_time_eq(sign(nonce, secret).as_bytes(), signature.as_bytes()))
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .find_map(|pair| {
            let (key, value) = pair.trim().split_once('=')?;
            (key == name).then_some(value)
        })
}

/// Returns the visitor's CSRF token, reusing their signed cookie or creating a new one.
pub fn csrf_token(headers: &HeaderMap, secret: &str) -> Csrf {
    if let Some(token) = cookie(headers, "csrf_token").filter(|token| is_signed(token, secret)) {
        return Csrf {
            token: token.to_owned(),
            set_cookie: None,
        };
    }

    let nonce = hex::encode(rand::random::<[u8; 16]>());
    let token = format!("{nonce}.{}", sign(&nonce, secret));
    let set_cookie = HeaderValue::from_str(&format!("csrf_token={token}; Path=/; HttpOnly; SameSite=Lax")).ok();

    Csrf { token, set_cookie }
}

/// Returns whether the form's token matches the visitor's signed cookie.
pub fn verify_csrf(headers: &HeaderMap, form_token: &str, secret: &str) -> bool {
    cookie(headers, "csrf_token")
        .is_some_and(|cookie| is_signed(cookie, secret) && constant_time_eq(cookie.as_bytes(), form_token.as_bytes()))
}

/// Returns whether the request carries the guide's HTTP Basic credentials.
pub fn has_basic_auth(headers: &HeaderMap) -> bool {
    let credentials = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Basic "))
        .and_then(|encoded| STANDARD.decode(encoded).ok())
        .and_then(|decoded| String::from_utf8(decoded).ok());

    credentials
        .as_deref()
        .and_then(|credentials| credentials.split_once(':'))
        .is_some_and(|(name, password)| {
            constant_time_eq(name.as_bytes(), b"dhh") & constant_time_eq(password.as_bytes(), b"secret")
        })
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0, |difference, (x, y)| difference | (x ^ y)) == 0
}
