# NIVORUN — Asset Credits

All third-party art assets used by NIVORUN are listed here with their source and license.
Everything not listed is original work made in this repository (see `public/ASSET_LICENSES.md`).

## HDRI skies

| Asset | File in repository | Author / Source | License |
| --- | --- | --- | --- |
| Passendorf Snow (2K HDR) | `public/hdri/passendorf_snow_2k.hdr` | Poly Haven — https://polyhaven.com/a/passendorf_snow | CC0 1.0 (public domain) |
| Passendorf Snow (1K HDR, derived) | `public/hdri/passendorf_snow_1k.hdr` | Derived from the file above (2× box filter, 1024 × 512) | CC0 1.0 (public domain) |

- Downloaded on 2026-12-30 from `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/passendorf_snow_2k.hdr`.
- Used for the "Winter Day" weather preset: image-based sky lighting (PMREM) and the visible
  sky above the horizon. Sun elevation (17.9°) and azimuth (126.1°) of the preset are taken from
  the brightest region of this HDRI, so the directional sun light matches the photo sky.
- The 2k file is unmodified. `passendorf_snow_1k.hdr` is a 2× box-filtered 1024 × 512 copy of the
  same CC0 file (linear light, RGBE RLE, 1.39 MB instead of 5.51 MB) used on low/medium texture
  quality; both are loaded at runtime with a relative path (`./hdri/...`).

## Runtime libraries (installed with npm, not vendored)

| Package | License |
| --- | --- |
| three (incl. CSM and HDRLoader addons) | MIT |
| @dimforge/rapier3d-compat | Apache-2.0 |
