# Self-Hosted Fonts (Inter + IBM Plex Mono)

This directory contains self-hosted WOFF2 fonts for GDPR compliance (zero external font CDN requests).

## Files

### Inter Variable (`100 900`, normal & italic)
- `inter-latin-wght-normal.woff2` / `inter-latin-ext-wght-normal.woff2`
- `inter-latin-wght-italic.woff2` / `inter-latin-ext-wght-italic.woff2`

### IBM Plex Mono (`400`, `500`, `600`, normal)
- `ibm-plex-mono-latin-{400,500,600}-normal.woff2`
- `ibm-plex-mono-latin-ext-{400,500,600}-normal.woff2`

## License

Both **Inter** and **IBM Plex Mono** are licensed under the SIL Open Font License 1.1 (OFL-1.1):
https://opensource.org/licenses/OFL-1.1

Files sourced from `@fontsource-variable/inter` (v5.3.2) and `@fontsource/ibm-plex-mono` (v5.3.2).

## Usage

See `/src/index.css` for `@font-face` declarations and `--font-family-base` / `--font-family-mono` tokens.
