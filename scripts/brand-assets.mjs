// Kernova Slides brand asset generator.
//
//   node scripts/brand-assets.mjs
//
// Writes every SVG master in frontend/public, then renders the PNG and ICO
// files from them with Playwright Chromium. Also writes desktop/icon.ico and
// desktop/icons/*.png. Needs no fonts: the lettering is stored as outlines in
// brand-lettering.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = path.join(root, 'frontend/public')
const desktopDir = path.join(root, 'desktop')
const lettering = JSON.parse(
  await readFile(path.join(root, 'scripts/brand-lettering.json'), 'utf8'),
)

// Values from frontend/src/styles/tokens.css.
const themes = {
  light: {
    mark: '#3d52c9',
    ink: '#1b1c21',
    soft: '#4a4e59',
    background: '#ffffff',
  },
  dark: {
    mark: '#9daaff',
    ink: '#eceef2',
    soft: '#b3b7c2',
    background: '#17181b',
  },
}
const TILE = '#3d52c9'
const TILE_DARK = '#4f5fd9'

// ---- geometry, on a 32 unit grid ----
// A slide cut into panes by a K. The stem is a straight cut; both arms are one
// parabola, x = vertex + a * (y - 16)^2, so a quadratic Bezier draws it exactly.
const STEM = [8, 12]
const MARK = {
  outer: { vertex: 9, a: 0.086 },
  inner: { vertex: 14.25, a: 0.11 },
  top: 4.75,
  bottom: 27.25,
}
const TILE_K = {
  outer: { vertex: 9, a: 0.058 },
  inner: { vertex: 14.75, a: 0.075 },
}
const num = (value) => String(+value.toFixed(3))
const at = (x, y) => `${num(x)} ${num(y)}`

function parabola({ vertex, a }, from, to) {
  const x = (y) => vertex + a * (y - 16) ** 2
  const middle = (from + to) / 2
  const control = x(from) + 2 * a * (from - 16) * (middle - from)
  return {
    start: at(x(from), from),
    curve: `Q${at(control, middle)} ${at(x(to), to)}`,
  }
}

/** The four panes left over when the K is cut out of the slide. */
function panes({ outer, inner, top, bottom }, left, right, radius) {
  const [stemLeft, stemRight] = STEM
  const meet = Math.sqrt((stemRight - outer.vertex) / outer.a)
  const upper = parabola(outer, top, 16 - meet)
  const lower = parabola(outer, bottom, 16 + meet)
  const face = parabola(inner, bottom, top)
  const corner = (x, y) =>
    radius ? `A${radius} ${radius} 0 0 1 ${at(x, y)}` : `L${at(x, y)}`
  const faceBottom = parabola(inner, bottom, bottom).start
  return [
    `M${at(left + radius, top)}H${stemLeft}V${num(bottom)}H${num(left + radius)}${corner(left, bottom - radius)}V${num(top + radius)}${corner(left + radius, top)}Z`,
    `M${at(stemRight, top)}L${upper.start}${upper.curve}Z`,
    `M${at(stemRight, bottom)}L${lower.start}${lower.curve}Z`,
    `M${faceBottom}${face.curve}H${num(right - radius)}${corner(right, top + radius)}V${num(bottom - radius)}${corner(right - radius, bottom)}Z`,
  ]
}

/** The K itself, for filled tiles. Both parts wind the same way, so they merge. */
function letter({ outer, inner }, top, bottom) {
  const left = parabola(outer, top, bottom)
  const right = parabola(inner, bottom, top)
  return `M${STEM[0]} ${top}V${bottom}H${STEM[1]}V${top}ZM${left.start}${left.curve}L${right.start}${right.curve}Z`
}

const markPaths = panes(MARK, 1, 31, 2.5)
/** Mark as one flat colour. Width of the slide in pixels, centred on (x, y). */
function mark(color, width, x, y) {
  const scale = width / 30
  return `<path fill="${color}" transform="translate(${num(x - 16 * scale)} ${num(y - 16 * scale)}) scale(${num(scale)})" d="${markPaths.join('')}"/>`
}

// ---- lettering ----
function text(value, weight, size, color) {
  const font = lettering[weight]
  const scale = size / font.upm
  const tracking = -0.02 * size
  let x = 0
  let body = ''
  for (const character of value) {
    const [advance, outline] = font.glyphs[character]
    if (outline)
      body += `<path transform="translate(${num(x)} 0) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${outline}"/>`
    x += advance * scale + tracking
  }
  return {
    width: x - tracking,
    at: (left, baseline) =>
      `<g fill="${color}" transform="translate(${num(left)} ${num(baseline)})">${body}</g>`,
  }
}

// ---- documents ----
function svg(width, height, body, { background, viewBox } = {}) {
  const fill = background
    ? `<rect width="100%" height="100%" fill="${background}"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox ?? `0 0 ${width} ${height}`}" width="${width}" height="${height}">${fill}${body}</svg>\n`
}

/**
 * App tile. The blue is drawn as panes that run slightly under the K instead of
 * as a full rectangle, so no blue hairline shows where the K meets the edge.
 */
function tile({ size = 1024, radius = 0, adaptive = false } = {}) {
  const shapes = panes({ ...TILE_K, top: 0, bottom: 32 }, 0, 40, 0)
  const clip = radius
    ? `<clipPath id="tile"><rect width="32" height="32" rx="${radius}"/></clipPath>`
    : `<rect width="32" height="32" fill="${TILE}"/>`
  const style = adaptive
    ? `<style>.t{fill:${TILE};stroke:${TILE}}@media (prefers-color-scheme:dark){.t{fill:${TILE_DARK};stroke:${TILE_DARK}}}</style>`
    : ''
  const paint = adaptive ? 'class="t"' : `fill="${TILE}" stroke="${TILE}"`
  return svg(
    size,
    size,
    `${style}${clip}<g${radius ? ' clip-path="url(#tile)"' : ''}><path ${paint} stroke-width=".5" d="${shapes.join('')}"/><path fill="#fff" d="${letter(TILE_K, 0, 32)}"/></g>`,
    { viewBox: '0 0 32 32' },
  )
}

/** K continued past the tile edge, for platforms that apply their own mask. */
function bleed(scale, background) {
  const reach = Math.ceil(16 / scale)
  const offset = 16 - 16 * scale
  const fill = background
    ? `<rect width="32" height="32" fill="${background}"/>`
    : ''
  return svg(
    1024,
    1024,
    `${fill}<path fill="#fff" transform="translate(${num(offset)} ${num(offset)}) scale(${scale})" d="${letter(TILE_K, 16 - reach, 16 + reach)}"/>`,
    { viewBox: '0 0 32 32' },
  )
}

function horizontalBody(theme) {
  const t = themes[theme]
  const kernova = text('Kernova', 'Bold', 230, t.ink)
  const slides = text('Slides', 'Regular', 230, t.soft)
  const markWidth = 344
  const gap = 84
  const space = 58
  const total = markWidth + gap + kernova.width + space + slides.width
  const left = (2103 - total) / 2
  const name = left + markWidth + gap
  return (
    mark(t.mark, markWidth, left + markWidth / 2, 240) +
    kernova.at(name, 323) +
    slides.at(name + kernova.width + space, 323)
  )
}

const horizontal = (theme, background) =>
  svg(2103, 480, horizontalBody(theme), {
    background: background && themes[theme].background,
  })

function stacked(theme) {
  const t = themes[theme]
  const kernova = text('Kernova', 'Bold', 200, t.ink)
  const slides = text('Slides', 'Regular', 200, t.soft)
  return svg(
    1000,
    1080,
    mark(t.mark, 620, 500, 325) +
      kernova.at(500 - kernova.width / 2, 790) +
      slides.at(500 - slides.width / 2, 990),
  )
}

function social(theme) {
  const t = themes[theme]
  const name = text('Kernova Slides', 'Bold', 88, t.ink)
  const line = text('From core idea to clear deck.', 'Regular', 40, t.soft)
  return svg(
    1200,
    630,
    name.at(80, 318) + line.at(84, 388) + mark(t.mark, 360, 940, 315),
    { background: t.background },
  )
}

function splash(theme) {
  const t = themes[theme]
  const name = text('Kernova Slides', 'Bold', 130, t.ink)
  return svg(
    2400,
    1800,
    mark(t.mark, 640, 1200, 760) + name.at(1200 - name.width / 2, 1230),
    { background: t.background },
  )
}

// ---- file list: svg path, document, and the PNGs rendered from it ----
const jobs = []
const add = (file, document, ...pngs) => jobs.push({ file, document, pngs })
const P = (file, width, height = width) => ({ file, width, height })

for (const theme of ['dark', 'light']) {
  const t = themes[theme]
  const single = svg(1024, 1024, mark(t.mark, 880, 512, 512))
  add(`logo/mark-${theme}.svg`, single, P(`logo/mark-${theme}.png`, 2048))
  // The root-level kernova-* files keep their original sizes and backgrounds.
  add(
    `kernova-mark-${theme}.svg`,
    svg(256, 256, mark(t.mark, 204, 128, 128), { background: t.background }),
  )
  for (const suffix of ['', '-bg'])
    add(
      `logo/lockup-horizontal-${theme}${suffix}.svg`,
      horizontal(theme, Boolean(suffix)),
      P(`logo/lockup-horizontal-${theme}${suffix}.png`, 4206, 960),
    )
  add(
    `kernova-lockup-${theme}.svg`,
    svg(
      780,
      256,
      `<g transform="translate(0 39) scale(.3709)">${horizontalBody(theme)}</g>`,
      { background: t.background },
    ),
  )
  add(
    `logo/lockup-stacked-${theme}.svg`,
    stacked(theme),
    P(`logo/lockup-stacked-${theme}.png`, 2000, 2160),
  )
  add(
    `social/social-${theme}.svg`,
    social(theme),
    P(`social/social-${theme}-1200x630.png`, 1200, 630),
  )
  add(
    `splash/splash-${theme}.svg`,
    splash(theme),
    P(`splash/splash-${theme}-2400x1800.png`, 2400, 1800),
  )
}
for (const [name, color] of [
  ['black', '#000000'],
  ['white', '#ffffff'],
])
  add(
    `logo/mark-mono-${name}.svg`,
    svg(1024, 1024, mark(color, 880, 512, 512)),
    P(`logo/mark-mono-${name}.png`, 2048),
  )

add(
  'icons/app-icon.svg',
  tile(),
  P('icons/ios-app-store-1024.png', 1024),
  P('icons/play-store-512.png', 512),
  P('icons/apple-touch-icon-180.png', 180),
  P('apple-touch-icon.png', 180),
)
add(
  'icons/icon-rounded.svg',
  tile({ radius: 6 }),
  P('icons/pwa-192.png', 192),
  P('icons/pwa-512.png', 512),
  P('kernova-app-icon.png', 512),
)
add(
  'icons/android-foreground.svg',
  bleed(0.7),
  P('icons/android-foreground-432.png', 432),
)
add(
  'icons/android-background.svg',
  svg(1024, 1024, '', { background: TILE }),
  P('icons/android-background-432.png', 432),
)
add(
  'icons/maskable.svg',
  bleed(0.8, TILE),
  P('icons/pwa-maskable-512.png', 512),
)
const favicon = tile({ radius: 6, adaptive: true })
add(
  'favicon/favicon.svg',
  favicon,
  P('favicon/favicon-16.png', 16),
  P('favicon/favicon-32.png', 32),
  P('favicon/favicon-48.png', 48),
  P('favicon-16.png', 16),
  P('favicon-32.png', 32),
)
add('favicon.svg', tile({ size: 256, radius: 6, adaptive: true }))

// ---- rendering ----
const browser = await chromium.launch()
const page = await browser.newPage({ colorScheme: 'light' })

async function write(file, data) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, data)
}

async function png(document, width, height = width) {
  await page.setViewportSize({ width, height })
  const scaled = document.replace(
    /width="\d+" height="\d+">/,
    `width="${width}" height="${height}" style="display:block">`,
  )
  await page.setContent(`<body style="margin:0">${scaled}`)
  return page.screenshot({ omitBackground: true })
}

/** Bottom-up BGRA rows plus an empty AND mask: the ICO bitmap format. */
async function bitmap(image, size) {
  const rgba = Buffer.from(
    await page.evaluate(
      async ([source, side]) => {
        const picture = new Image()
        picture.src = `data:image/png;base64,${source}`
        await picture.decode()
        const canvas = new OffscreenCanvas(side, side)
        const context = canvas.getContext('2d')
        context.drawImage(picture, 0, 0)
        return [...context.getImageData(0, 0, side, side).data]
      },
      [image.toString('base64'), size],
    ),
  )
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      const from = (y * size + x) * 4
      const to = ((size - 1 - y) * size + x) * 4
      pixels[to] = rgba[from + 2]
      pixels[to + 1] = rgba[from + 1]
      pixels[to + 2] = rgba[from]
      pixels[to + 3] = rgba[from + 3]
    }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size)
  return Buffer.concat([header, pixels, mask])
}

async function ico(document, sizes) {
  const images = []
  for (const size of sizes) {
    const image = await png(document, size)
    images.push(size === 256 ? image : await bitmap(image, size))
  }
  const directory = Buffer.alloc(6 + 16 * sizes.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  let offset = directory.length
  sizes.forEach((size, index) => {
    const entry = 6 + 16 * index
    directory[entry] = size % 256
    directory[entry + 1] = size % 256
    directory.writeUInt16LE(1, entry + 4)
    directory.writeUInt16LE(32, entry + 6)
    directory.writeUInt32LE(images[index].length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    offset += images[index].length
  })
  return Buffer.concat([directory, ...images])
}

for (const { file, document, pngs } of jobs) {
  await write(path.join(publicDir, file), document)
  for (const target of pngs)
    await write(
      path.join(publicDir, target.file),
      await png(document, target.width, target.height),
    )
}

const faviconIco = await ico(favicon, [16, 32, 48])
await write(path.join(publicDir, 'favicon/favicon.ico'), faviconIco)
await write(path.join(publicDir, 'favicon.ico'), faviconIco)

const appTile = tile({ radius: 6 })
await write(
  path.join(desktopDir, 'icon.ico'),
  await ico(appTile, [16, 20, 24, 32, 40, 48, 64, 128, 256]),
)
for (const size of [512, 1024])
  await write(
    path.join(desktopDir, `icons/icon-${size}.png`),
    await png(appTile, size),
  )

// ---- preview sheet ----
const find = (file) => jobs.find((job) => job.file === file).document
const show = (file, x, y, width, background = 'none') =>
  `<img src="data:image/svg+xml;base64,${Buffer.from(find(file)).toString('base64')}" style="position:absolute;left:${x}px;top:${y}px;width:${width}px;background:${background}">`
const { light, dark } = themes
await page.setViewportSize({ width: 1600, height: 2050 })
await page.setContent(
  `<body style="margin:0;background:#cfd2d9">` +
    show('logo/lockup-horizontal-light-bg.svg', 20, 20, 770) +
    show('logo/lockup-horizontal-dark-bg.svg', 810, 20, 770) +
    show('logo/lockup-stacked-light.svg', 20, 216, 500, light.background) +
    show('logo/lockup-stacked-dark.svg', 540, 216, 500, dark.background) +
    show('icons/icon-rounded.svg', 1070, 216, 500) +
    show('logo/mark-mono-black.svg', 20, 776, 375, '#fff') +
    show('logo/mark-mono-white.svg', 415, 776, 375, '#000') +
    show('icons/maskable.svg', 810, 776, 375) +
    `<div style="position:absolute;left:1205px;top:776px;width:375px;height:188px;background:#fafbfc"></div>` +
    `<div style="position:absolute;left:1205px;top:964px;width:375px;height:187px;background:#1e1f23"></div>` +
    [864, 1051]
      .flatMap((middle) =>
        [48, 32, 24, 16].map((size, index) =>
          show(
            'favicon/favicon.svg',
            1265 + index * 72,
            middle - size / 2,
            size,
          ),
        ),
      )
      .join('') +
    show('social/social-light.svg', 20, 1171, 770) +
    show('social/social-dark.svg', 810, 1171, 770) +
    show('splash/splash-light.svg', 20, 1595, 580) +
    show('splash/splash-dark.svg', 620, 1595, 580),
)
await write(path.join(publicDir, 'preview.png'), await page.screenshot())
await browser.close()
console.log(
  `Wrote ${jobs.length} SVG masters, their PNG/ICO renders, and desktop icons.`,
)
