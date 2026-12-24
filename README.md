# danielcluff.com

Repository for my personal website, built with Astro and Tailwind CSS.

## Development

- `npm run dev` starts the local site.
- `npm run build` writes the static site to `dist/`.
- `npm run preview` serves the production build locally.

## Clipboard Sync article and downloads

The homepage project links to `/blog/building-clipboard-sync`. Article metadata and
versioned download URLs live in `src/data/clipboard-sync.ts`. The reusable
`PromptExcerpt.astro` component uses native `<details>` / `<summary>` controls;
its collapsed preview shows two lines and expansion works without JavaScript.

Product artwork is in `public/images/clipboard-sync/`. `social.png` is a 1200×630
sharing image featuring the app icon. Shared layouts emit canonical URLs, Open
Graph and Twitter metadata; the article also emits BlogPosting JSON-LD.
`/sitemap.xml` discovers Astro page routes at build time.

Version 0.2.10 binaries are checked into `public/downloads/clipboard-sync/0.2.10/`:

- macOS Apple silicon: compressed, read-only DMG containing the complete ad-hoc-signed
  `.app` and an Applications shortcut, arranged for drag-and-drop installation.
  The app signature, resources, and executable permissions are preserved. Rebuild
  the image with `scripts/package_macos.py` in the Clipboard Sync repository.
- Windows x64: standalone GUI EXE (no debug symbols).
- `SHA256SUMS.txt`: hashes of both downloadable files.

Astro copies these files into `dist/downloads/` unchanged. Amplify should serve the
`dist` output, including these files, as static assets. No new hosting service is
required. The `.dmg` and `.exe` URLs must be served as files, not rewritten to HTML
by any catch-all SPA rule configured in the Amplify console. After deployment,
check both downloads and the social image at their public URLs.

For a new release, add a new version directory, regenerate hashes, update the
central metadata, and update the article's release details.
Keep the Mac and Windows versions identical: the app enforces exact matches.
These builds are not Developer ID signed/notarized (Mac) or Authenticode signed
(Windows); the download section calls out the current distribution status.
