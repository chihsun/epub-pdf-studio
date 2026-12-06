# Studio font analysis extension

The bundled `pdf.worker.mjs` has two small, opt-in changes for `fontExtraProperties: true`:

- Disable descriptor/hash alias deduplication so different PDF font objects retain separate loaded font IDs.
- Include the source dictionary's `objId` as `extra.sourceRef` in the exported font object. The existing `FontFaceObject` extra-data path exposes it to `pdf-font-analysis.js`.

Normal PDF preview/rendering uses the default `fontExtraProperties: false` and retains upstream behavior. Reapply these changes when upgrading PDF.js, then run `tests/pdf-font-encodings.html` to check exact object matching, Type1 Differences, Adobe CNS1 recovery, and spacing. Font names must never be used as object identifiers.
