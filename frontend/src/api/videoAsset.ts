export const isVideoFile = (file: File) =>
  /^video\/(?:mp4|webm)$/i.test(file.type) || /\.(?:mp4|webm)$/i.test(file.name)

export async function createVideoPoster(file: File): Promise<File> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  try {
    await waitFor(video, 'loadeddata', () => {
      video.src = url
      video.load()
    })
    if (Number.isFinite(video.duration) && video.duration > 0.1) {
      await waitFor(video, 'seeked', () => {
        video.currentTime = Math.min(0.1, video.duration / 10)
      })
    }
    const width = video.videoWidth
    const height = video.videoHeight
    if (!width || !height) {
      throw new Error('The video does not contain a decodable video frame.')
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context)
      throw new Error('A poster could not be generated in this browser.')
    context.drawImage(video, 0, 0, width, height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) =>
          value
            ? resolve(value)
            : reject(new Error('A poster could not be encoded.')),
        'image/png',
      )
    })
    const stem = file.name.replace(/\.[^.]+$/, '') || 'video'
    return new File([blob], `${stem}-poster.png`, { type: 'image/png' })
  } catch (cause) {
    throw new Error(
      `Could not create a poster for ${file.name}: ${
        cause instanceof Error ? cause.message : 'unsupported video.'
      }`,
      { cause },
    )
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

function waitFor(
  video: HTMLVideoElement,
  event: 'loadeddata' | 'seeked',
  start: () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(
      () => finish(new Error('Timed out while reading the video.')),
      10_000,
    )
    const finish = (error?: Error) => {
      window.clearTimeout(timeout)
      video.removeEventListener(event, loaded)
      video.removeEventListener('error', failed)
      if (error) reject(error)
      else resolve()
    }
    const loaded = () => finish()
    const failed = () =>
      finish(new Error('The browser cannot decode this video.'))
    video.addEventListener(event, loaded, { once: true })
    video.addEventListener('error', failed, { once: true })
    start()
  })
}
