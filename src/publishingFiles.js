function base64(bytes) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  }
  return btoa(binary)
}

export function encodeWebsiteFiles(files) {
  return Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, base64(bytes)]))
}
