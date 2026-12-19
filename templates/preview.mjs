// Compatibility entry point for local previews. The builder owns the site layout.
process.argv.splice(2, 0, "--preview");
await import("../scripts/build-html.mjs");
