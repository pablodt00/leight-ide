// Scripts stay strict. xterm and CodeMirror inject <style> elements at runtime, so inline styles
// are allowed (they cannot run code). Tried without: 11 violations from xterm and CodeMirror, and a
// nonce would need a custom protocol that rewrites the HTML on each load. Dev also needs a websocket for hot reload.
export function contentSecurityPolicy(dev: boolean): string {
  const rules = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    dev ? "connect-src 'self' ws://localhost:*" : "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]
  return rules.join('; ')
}
