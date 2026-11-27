export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',')
  const mime = head.match(/:(.*?);/)?.[1] || 'image/png'
  const bytes = Uint8Array.from(atob(b64), character => character.charCodeAt(0))
  return new Blob([bytes], { type: mime })
}
