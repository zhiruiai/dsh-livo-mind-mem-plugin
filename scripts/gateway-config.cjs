// Benchmarks receive the chosen endpoint from the caller. Keep credentials in
// the provider's dedicated environment variable and out of its base URL.
function gatewayBaseUrl(value = process.env.SODU_BASE_URL) {
  const invalid =
    'Set SODU_BASE_URL to an HTTPS base URL without credentials, query or fragment. HTTP is allowed on loopback.';
  if (
    typeof value !== 'string' ||
    !/^https?:\/\//iu.test(value) ||
    /[?#]/u.test(value) ||
    !URL.canParse(value)
  ) {
    throw new Error(invalid);
  }
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== 'https:' && !loopback)) {
    throw new Error(invalid);
  }
  return url.href.replace(/\/+$/u, '');
}

exports.gatewayBaseUrl = gatewayBaseUrl;
