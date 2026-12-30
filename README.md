# AviLab website

Static site for **AviLab**, an independent software studio. No build step, no framework, no backend. Designed to be served as-is from GitHub Pages.

This repository is only the website. It is not inside the SUPKA, Car Wallet, or Sea Battle app projects.

## Local preview

From this folder:

```bash
python3 -m http.server 8080
```

Open [http://localhost:8080](http://localhost:8080).

## GitHub Pages

The live site is a **project** site:

**English (default):** https://avi-ca.github.io/avilab/  
**Ukrainian:** https://avi-ca.github.io/avilab/uk/

`https://avi-ca.github.io/` (no `/avilab/`) will 404 until you create a user site repo named `AVI-CA.github.io`.

`https://avi-ca.github.io/` (no `/avilab/`) will 404 until you create a user site repo named `AVI-CA.github.io`.

Pages deploys from `main` / `/ (root)`. After a push it usually takes 30–90 seconds.

If you later add a custom domain, put the host in a `CNAME` file (see `CNAME.example`) and update the canonical URLs in `index.html`, `privacy.html`, `terms.html`, `robots.txt`, and `sitemap.xml`.

`.nojekyll` is included so GitHub Pages does not run Jekyll.

## Page design

All pages share `worlds.css` on top of `styles.css`. The home page has one "world" section per released app, then the apps in development. Each world has a swipeable rail with every screenshot, taken from `assets/apps/<app>/*.webp` (same files as the product pages, 880 px wide; tap to enlarge). App icons shown on pages are `assets/apps/<app>/icon.webp` (256×256).

| App | Status |
| --- | --- |
| Car Wallet, Sea Battle, SUPKA, TANK '84 | On the App Store |
| OhSteps, PayWork | In development |

App product pages carry an `apple-itunes-app` meta tag (Safari Smart App Banner).
