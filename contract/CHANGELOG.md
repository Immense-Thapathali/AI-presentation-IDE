# Contract changelog

## 1.0.2 — build artifact metadata

- Define the JSON response schema for `build/meta.json`, including its input
  hash, builder mode, timestamp, page count, and optional video quality.

## 1.0.1 — B1 identifier range

- Permit slide numeric prefixes of three or more digits, so projects can exceed
  999 slides without generating identifiers that violate the schema.
- Cap slide IDs at 128 characters to keep generated project paths portable.
- Keep phase-1 video metadata null and constrain source filenames and scene class
  names to portable, non-injectable identifiers.

## 1.0.0 — B0 initial contract

- Defined the version 1 project manifest and text/video slide metadata.
- Defined REST operations for project lifecycle, files, slides, builds, videos,
  jobs, diagnostics, exports, events, and build artifacts.
- Standardized structured errors, job/diagnostic shapes, status values, and
  project-root-relative path restrictions.
- Documented that mock output must be labelled and source files remain separate
  from generated outputs.
