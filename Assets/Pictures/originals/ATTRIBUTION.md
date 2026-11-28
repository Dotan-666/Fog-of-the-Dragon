# FOD Originals pictures

- `wyrmlight-tower-yard.svg`, `wyrmlight-undercroft.svg`: battle and dungeon maps drawn by hand as SVG for Fog of the Dragon.
- Every `.webp` picture (24 files, one per Original: `fod-*.webp` for the free Originals, the slug name for the Premium
  ones) is **AI-generated artwork made with Google Gemini** (`gemini-nano-banana-2.1`, 2026-11-26) for Fog of the Dragon,
  from prompts written for each Original. Google embeds a SynthID watermark in Gemini images. They depict original FOD
  content; no third-party characters, logos or artwork were requested.

The free Originals reference their picture in `JS/Dashboard/marketplace/originals-*.js` (`image`, with a descriptive
`imageAlt`); the Premium covers are mapped by listing id in `JS/Dashboard/marketplace/market-service.js` (`OFFICIAL_ART`).
