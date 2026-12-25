use napi::{bindgen_prelude::Buffer, Error, Result};
use napi_derive::napi;

// Borrow the two Node buffers for this call only. Return authenticated plaintext
// directly to the caller, which clears both the device identity and the result.
#[napi]
pub fn open(identity: &[u8], sealed: &[u8]) -> Result<Buffer> {
    let invalid = || Error::from_reason("Cannot open device envelope");
    let id = std::str::from_utf8(identity)
        .map_err(|_| invalid())?
        .parse::<age::pq::Identity>()
        .map_err(|_| invalid())?;
    age::decrypt(&id, sealed)
        .map(Buffer::from)
        .map_err(|_| invalid())
}
