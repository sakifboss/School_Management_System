/** Reads a Blob as a data: URL (an <img src> that needs no cleanup, unlike object URLs). */
export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('could not read the photo'))
    r.readAsDataURL(blob)
  })
}
