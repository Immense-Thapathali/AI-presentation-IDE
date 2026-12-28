// Kernova Slides deck template (Typst + Touying).
// Every slide is compiled inside `deck-theme`, for single-slide previews and the full deck alike.
// Package versions are pinned and vendored by the managed toolchain; builds never download packages.
#import "@preview/touying:0.8.1": *
#import themes.simple: *
#import "@preview/fletcher:0.6.0" as fletcher: diagram, node, edge
#import "@preview/cetz:0.5.3"

#let accent = rgb("#1f6f8b")

#let deck-theme(body) = {
  // No slide counter: each slide is compiled on its own, so a counter would always read 1/1.
  show: simple-theme.with(
    aspect-ratio: "16-9",
    footer-right: none,
    config-colors(primary: accent),
  )
  set text(size: 22pt)
  show math.equation: set text(fill: rgb("#1b2430"))
  body
}
