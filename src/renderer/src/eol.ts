// CRLF only when every line break in the text is CRLF; anything else keeps the default (LF), so
// saving writes the same line endings that were loaded.
export function detectEol(text: string): '\r\n' | '\n' {
  const crlf = text.split('\r\n').length - 1
  return crlf > 0 && text.split('\n').length - 1 === crlf && !/\r(?!\n)/.test(text) ? '\r\n' : '\n'
}
