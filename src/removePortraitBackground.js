import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'

const wasmPath = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm'
const modelPath = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite'
const maxImageBytes = 15 * 1024 * 1024
const maxPortraitSize = 960

async function loadPortrait(url, signal) {
  let response
  try {
    response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal })
  } catch {
    signal.throwIfAborted()
    throw new Error('This image host blocks background removal or is unavailable. Try another direct image URL.')
  }
  if (!response.ok) throw new Error('The image could not be downloaded. Check that the URL opens without signing in.')
  if (Number(response.headers.get('Content-Length')) > maxImageBytes) {
    throw new Error('Choose an image smaller than 15 MB.')
  }
  const blob = await response.blob()
  if (blob.size > maxImageBytes) throw new Error('Choose an image smaller than 15 MB.')
  try {
    return await createImageBitmap(blob)
  } catch {
    throw new Error('Use a direct link to an image file, such as a JPG, PNG, or WebP.')
  }
}

function applyPersonMask(context, mask) {
  if (!mask) throw new Error('The background remover could not read this photo.')
  const confidence = mask.getAsFloat32Array()
  const matte = document.createElement('canvas')
  matte.width = mask.width
  matte.height = mask.height
  const alpha = matte.getContext('2d')
  const pixels = alpha.createImageData(mask.width, mask.height)
  let foundPerson = false
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      const i = y * mask.width + x
      const center = confidence[i]
      if (center > 0.6) foundPerson = true

      // Pull the uncertain edge inward by about one mask pixel to reduce the background fringe.
      const neighbor = Math.min(center,
        confidence[i - (x > 0 ? 1 : 0)], confidence[i + (x + 1 < mask.width ? 1 : 0)],
        confidence[i - (y > 0 ? mask.width : 0)], confidence[i + (y + 1 < mask.height ? mask.width : 0)])
      const edge = center * 0.25 + neighbor * 0.75
      const strength = Math.max(0, Math.min(1, (edge - 0.37) / 0.43))
      pixels.data[i * 4 + 3] = 255 * strength * strength * (3 - 2 * strength)
    }
  }
  if (!foundPerson) throw new Error('No clear person was detected. Try a photo with a well-lit face and shoulders.')
  alpha.putImageData(pixels, 0, 0)
  context.globalCompositeOperation = 'destination-in'
  context.imageSmoothingQuality = 'high'
  context.drawImage(matte, 0, 0, context.canvas.width, context.canvas.height)
}

export async function removePortraitBackground(source, signal) {
  const image = source instanceof Blob ? await createImageBitmap(source) : await loadPortrait(source, signal)
  const canvas = document.createElement('canvas')
  try {
    signal.throwIfAborted()
    const scale = Math.min(1, maxPortraitSize / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }

  let segmenter
  try {
    const files = await FilesetResolver.forVisionTasks(wasmPath)
    signal.throwIfAborted()
    segmenter = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
      runningMode: 'IMAGE',
      outputConfidenceMasks: true,
    })
  } catch {
    signal.throwIfAborted()
    throw new Error('The background remover could not load. Check your connection and try again.')
  }

  try {
    signal.throwIfAborted()
    segmenter.segment(canvas, result => {
      const masks = result.confidenceMasks ?? []
      // Some releases export only foreground. Two-channel releases put the person second.
      applyPersonMask(canvas.getContext('2d'), masks.length === 1 ? masks[0] : masks[1])
    })
    return canvas.toDataURL('image/webp', 0.96)
  } finally {
    segmenter.close()
  }
}
