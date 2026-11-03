/**
 * File downloads (marksheet / receipt PDFs, CSV) are fetched as blobs and
 * saved under the filename the API sends in Content-Disposition
 * (CLAUDE.md rule 10). Fetching (not a plain <a href>) lets the request
 * carry the Bearer token.
 */

/** Reads the filename from a Content-Disposition header, or returns fallback. */
export function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback
  // RFC 5987: filename*=UTF-8''receipt-%E0%A6%95.pdf (used for non-ASCII names)
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header)
  if (star?.[2]) {
    try {
      return decodeURIComponent(star[2].trim().replace(/^"|"$/g, ''))
    } catch {
      // malformed encoding: fall through to the plain filename
    }
  }
  const plain = /filename\s*=\s*("((?:\\.|[^"\\])*)"|[^;]+)/i.exec(header)
  if (plain) {
    const name = plain[2] !== undefined ? plain[2].replace(/\\(.)/g, '$1') : (plain[1] ?? '').trim()
    if (name) return name
  }
  return fallback
}

/** Saves a blob through a temporary <a download> link. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
  // Give the browser a moment to start the download before freeing it.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Saves a successful file response; the caller has already checked response.ok. */
export function saveResponse(blob: Blob, response: Response, fallback: string) {
  saveBlob(blob, filenameFromContentDisposition(response.headers.get('Content-Disposition'), fallback))
}
