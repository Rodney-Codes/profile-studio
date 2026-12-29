import { useEffect, useEffectEvent, useState } from 'react'

const maxImageBytes = 15 * 1024 * 1024
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10]

function hasTransparency(context) {
  const pixels = context.getImageData(0, 0, context.canvas.width, context.canvas.height).data
  for (let alpha = 3; alpha < pixels.length; alpha += 4) if (pixels[alpha] === 0) return true
  return false
}

async function detectTransparency(image) {
  const bitmap = await createImageBitmap(image)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return hasTransparency(context)
  } finally {
    bitmap.close()
  }
}

export async function prepareDrivePortrait(file) {
  if (file.size > maxImageBytes) throw new Error('Choose a PNG photo of 15 MB or less.')
  const header = new Uint8Array(await file.slice(0, pngSignature.length).arrayBuffer())
  if (!pngSignature.every((byte, index) => header[index] === byte)) {
    throw new Error('Choose a PNG photo. For a cutout, use a PNG with a transparent background.')
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photo could not be opened. Choose a valid PNG.')
  })
  try {
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const transparent = hasTransparency(context)
    const portrait = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.88))
    if (portrait?.type !== 'image/webp') throw new Error('This browser could not prepare the photo for upload.')
    return { image: portrait, transparent }
  } finally {
    image.close()
  }
}

function dataUrl(image) {
  if (image.type !== 'image/webp' || image.size > maxImageBytes) throw new Error('The saved photo is not a supported image.')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('The saved photo could not be opened.'))
    reader.readAsDataURL(image)
  })
}

export function useDrivePortrait(store, draft, photo, onExpired, onRecovered, sessionActive = true, assertSessionActive) {
  const fromDrive = photo.source === 'drive'
  const selected = photo.source === 'drive' ? photo.driveCutout ?? photo.upload : null
  const id = selected?.id
  const version = selected?.version
  const variant = photo.driveCutout ? 'cutout' : 'original'
  const [loaded, setLoaded] = useState(null)
  const restore = useEffectEvent(onRecovered)

  useEffect(() => {
    if (!store || !fromDrive || !sessionActive) return
    let active = true
    async function load() {
      try {
        assertSessionActive?.()
        if (id) {
          const url = await dataUrl(await store.readPhoto(draft, id, variant))
          if (active) setLoaded({ store, draft, id, version, url })
          return
        }
        const recovered = await store.findSavedPhoto(draft)
        if (!active) return
        if (!recovered) {
          setLoaded({ store, draft, id, version, missing: true })
          return
        }
        const selected = recovered.driveCutout ?? recovered.upload
        const image = await store.readPhoto(draft, selected.id, recovered.driveCutout ? 'cutout' : 'original')
        const url = await dataUrl(image)
        if (!recovered.driveCutout) recovered.upload.transparent = await detectTransparency(image)
        if (!active) return
        assertSessionActive?.()
        if (restore(store, draft, recovered)) {
          setLoaded({ store, draft, id: selected.id, version: selected.version, url })
        }
      } catch (error) {
        if (!active) return
        if (error.code === 'expired') onExpired(store)
        else if (error.code !== 'inactive-session') setLoaded({ store, draft, id, version, error: error.message })
      }
    }
    load()
    return () => { active = false }
  }, [store, draft, fromDrive, id, version, variant, onExpired, sessionActive, assertSessionActive])

  return fromDrive && store && sessionActive && loaded?.store === store && loaded.draft === draft && loaded.id === id && loaded.version === version
    ? loaded : null
}
