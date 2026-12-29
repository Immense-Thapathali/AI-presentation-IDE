# Maxwell demo build log

- **Date:** 2026-12-29
- **Source:** `main` at `620331091392797938befef4ef63a71f78798a9b`
- **Command:** `SLIDEFORGE_AI_PROVIDER=fake npm run dev`, then **Build all**
- **Builder:** live API with the mock builder (placeholder output, not LaTeX)
- **Job:** `build-all`, succeeded, 0.5 s, 11 info / 0 warning / 0 error entries
- **Toolchain note:** pdfLaTeX reported missing; the mock builder does not need it

```text
INFO Starting labelled mock build for 001-maxwell-s-equations-the-rules-of-electromagnetism.
INFO Starting labelled mock build for 002-a-field-theory-with-four-rules.
INFO Starting labelled mock build for 003-source-first-the-four-local-laws.
INFO Starting labelled mock build for 004-gauss-law-charge-is-an-electric-source.
INFO Starting labelled mock build for 005-gauss-law-for-magnetism-no-isolated-poles.
INFO Starting labelled mock build for 006-faraday-law-changing-b-induces-e.
INFO Starting labelled mock build for 007-ampere-maxwell-law-current-and-changing-e-make-b.
INFO Starting labelled mock build for 008-together-the-laws-make-electromagnetic-waves.
INFO Starting labelled mock build for 009-watch-the-fields-travel-together.
INFO Starting labelled mock build for 010-one-system-four-takeaways.
INFO Assembled 10-page deck from 10 slide(s).
```

## Observed issue (not changed here)

The browser console logs a React "two children with the same key" warning from
`BuildConsole` when the Problems tab lists the 11 identical toolchain
diagnostics.
