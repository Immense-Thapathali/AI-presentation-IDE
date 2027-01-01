KERNOVA SLIDES - brand kit
Tagline: From core idea to clear deck.

The mark is a slide cut into panes by a K. The stem is a straight cut and both
arms are one parabola. It is always one flat colour: no gradients, outlines,
shadows or mesh.

logo/       mark (dark, light, mono) and lockups. Files ending -bg have a background.
icons/      iOS, Play Store, Android adaptive, PWA and maskable
favicon/    .svg, .ico and PNGs. The SVG lightens slightly in a dark browser.
social/     1200x630 share images
splash/     splash screens
kernova-*, favicon*, apple-touch-icon.png
            root-level copies kept for old links, same artwork
preview.png overview of the kit
icons.svg   unrelated sprite, not part of the brand kit and not generated

The Windows app icon (16-256 px) is desktop/icon.ico, with 512 and 1024 px PNGs
in desktop/icons/.

Regenerate everything from the repository root:

    npm run brand:generate

It needs the repository's npm install and Playwright Chromium. The SVG masters
are written by that script (scripts/brand-assets.mjs), so edit the script, not
the files here. If you change
the tile shape, copy the white path from favicon/favicon.svg into BrandMark in
frontend/src/ui/index.tsx.

Colours: Ink blue #3D52C9 (light and tile) | #9DAAFF (dark mark) | #4F5FD9 (dark tile)
         Text #1B1C21 / #4A4E59 on white, #ECEEF2 / #B3B7C2 on #17181B
Typeface: Inter Display (SIL Open Font License). Logo text is already outlined.
Use "-dark" files on dark backgrounds, "-light" on light ones.
Below 48 px use the favicon tile, not the transparent mark.
