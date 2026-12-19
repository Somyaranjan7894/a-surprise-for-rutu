# Birthday Surprise – A Personal Animated Gift Website

A six-chapter interactive digital birthday gift website crafted for **RutuPrajna** ("Rutu"), combining pure HTML5 Canvas generative art, bespoke 2.5D layered animations, and page-wise synchronized music—built with zero frameworks, zero external CDNs, and 100% client-side ES6 modules.

---

## Features

- **Six Separate Chapters & Independent Routes**:
  1. **Landing Page (`index.html`)** — Animated romantic dark rose-velvet welcome with twinkling stars, rising hearts, drifting petals, and a warm piano/celesta *"Happy Birthday"* instrumental.
  2. **Surprise 1 · Digital ASCII Portrait (`portrait.html`)** — 46,000 individually coloured monospace characters assembling smoothly over ~17.5 seconds into RutuPrajna's exact portrait (pure Canvas text glyphs, never a photo underlay) with synchronized romantic Bollywood audio.
  3. **Surprise 2 · Animated Flower Bouquet (`bouquet.html`)** — 2.5D layered pink Stargazer lilies, blush garden roses, flower buds, foliage, blush-cream paper wrapping, satin bow, and an articulated Blue Morpho butterfly orbiting in 3D front/back depth.
  4. **Surprise 3 · Animated Chocolate Gift (`chocolate.html`)** — Luxury velvet chocolate gift box whose golden satin ribbon unties and lid opens in 2.5D to reveal artisanal heart & round Belgian truffles with floating hearts.
  5. **Personal Birthday Wishes (`wishes.html`)** — Candlelit birthday letter revealing paragraph by paragraph over floating warm bokeh.
  6. **Jagannath Blessings (`blessings.html`)** — Peaceful midnight-gold devotional sanctum featuring traditional Odisha Pattachitra Lord Jagannath artwork, rising golden diya embers, and a Raag Bhupali bansuri flute instrumental.
- **Music-Synchronised Progression**: Each surprise's **Next Surprise** button stays hidden while the page's music segment plays and fades in gently only after the final musical fade-out completes (with automatic fallback if audio is unavailable or blocked so no visitor is ever trapped).
- **Persistent Zero-Overlap Audio Engine**: Single `<audio>` controller mounted outside the swappable page stage, using lightweight History API navigation so each page fades out and completely stops the previous song before starting the next curated `[start, end]` section.
- **Responsive Across Android, iPhone, Tablet & PC**: Safe-area aware (`viewport-fit=cover`), touch-optimized (`touch-action: manipulation`), landscape-friendly, and verified with `0px` horizontal overflow across `360px`–`1920px` viewports.

---

## Technology Stack

- **HTML5** — Six standalone semantic pages (`index.html` through `blessings.html`) + Canvas 2D
- **CSS3** — Custom properties, responsive media queries, safe-area insets, glassmorphic themes, `prefers-reduced-motion` support
- **JavaScript (ES6+ Modules)** — Vanilla modular architecture with zero npm runtime dependencies and zero build step
- **HTML5 Audio API + History API** — Persistent single-deck timed music playback across separate page routes

---

## Folder Structure

```text
Birthday_ASCII_Portrait/
├── index.html                  # Chapter 01 — Animated Birthday Welcome
├── portrait.html               # Chapter 02 — Surprise 1: Digital ASCII Portrait
├── bouquet.html                # Chapter 03 — Surprise 2: Animated Flower Bouquet
├── chocolate.html              # Chapter 04 — Surprise 3: Animated Chocolate Gift
├── wishes.html                 # Chapter 05 — Personal Birthday Wishes
├── blessings.html              # Chapter 06 — Traditional Jagannath Blessings
├── studio.html                 # Preserved calibration/export studio (unlinked from gift flow)
│
├── css/
│   ├── shared.css              # Shared typography, page transitions, gated CTA & topbar
│   ├── musicPlayer.css         # Minimal floating music player (Rose & Gold themes)
│   ├── landing.css             # Page 01 styles
│   ├── portrait.css            # Page 02 styles
│   ├── bouquet.css             # Page 03 styles
│   ├── chocolate.css           # Page 04 styles
│   ├── wishes.css              # Page 05 styles
│   ├── blessings.css           # Page 06 styles
│   └── style.css               # Preserved studio.html styles
│
├── js/
│   ├── navigation.js           # Lightweight History API multi-page router & persistent shell
│   ├── musicController.js      # Single-deck timed music controller, fade engine & floating UI
│   ├── config.js               # Calibrated Consolas character ramp & rendering presets
│   ├── imageProcessor.js       # Image decoding, aspect-ratio sampling & Rec. 709 luminance
│   ├── asciiRenderer.js        # Run-length batched Canvas 2D pure-character renderer
│   ├── animation.js            # 4-stage ASCII character formation engine
│   ├── bouquetAnimation.js     # Independent 6-stage 2.5D bouquet & butterfly engine
│   ├── chocolateAnimation.js   # Independent 6-stage 2.5D chocolate gift box engine
│   ├── landingPage.js          # Page 01 controller
│   ├── portraitPage.js         # Page 02 controller (music-gated Next Surprise + replay sync)
│   ├── bouquetPage.js          # Page 03 controller (music-gated Next Surprise + replay sync)
│   ├── chocolatePage.js        # Page 04 controller (music-gated Next Surprise + replay sync)
│   ├── wishesPage.js           # Page 05 controller (music-gated Next Surprise)
│   ├── blessingsPage.js        # Page 06 controller
│   ├── main.js / controls.js / exporter.js  # Preserved studio.html modules
│
├── assets/
│   ├── audio/
│   │   ├── playlist.json       # Central page-wise audio manifest (paths, start/end, volume)
│   │   ├── landing/birthday-intro.mp3                    # Included original instrumental
│   │   ├── portrait/           # Place personal/licensed romantic track locally
│   │   ├── bouquet/            # Place personal/licensed floral track locally
│   │   ├── chocolate/          # Place personal/licensed playful track locally
│   │   ├── wishes/             # Place personal/licensed emotional track locally
│   │   └── blessings/peaceful-jagannath-instrumental.mp3 # Included original instrumental
│   └── images/
│       ├── friend_enhanced_original_preserved.png
│       ├── bouquet/            # 9 bespoke transparent botanical & butterfly PNG layers
│       ├── chocolate/          # 5 bespoke transparent chocolate box & truffle PNG layers
│       └── blessings/          # Traditional Odisha Pattachitra Lord Jagannath artwork PNG
│
├── output/                     # Local PNG exports (git-ignored)
├── .gitignore
└── README.md
```

---

## Installation & Running Locally

No build tools or package installations are required. You only need a modern browser and any local static HTTP server (required for native ES6 `<script type="module">` imports).

1. Open a terminal in the project folder (`Birthday_ASCII_Portrait/`).
2. Start a local HTTP server:

   ```bash
   python -m http.server 8000
   ```

   *(Alternative with Node.js: `npx serve -l 8000`)*

3. Open in your browser:

   ```text
   http://localhost:8000
   ```

---

## Audio Replacement & Local Setup Instructions

To respect copyright law, **commercial songs are excluded from the public Git repository via `.gitignore`**. Only the two original synthesized instrumentals (`assets/audio/landing/birthday-intro.mp3` and `assets/audio/blessings/peaceful-jagannath-instrumental.mp3`) are included in the repository.

If a page's audio file is not present (such as on a public deployment without commercial tracks), the website automatically falls back without errors and unlocks the **Next Surprise** button right after each page's animation finishes.

### Adding Your Own Songs Locally (or Royalty-Free Tracks for Public Hosting)

1. Place your `.mp3`, `.m4a`, or `.wav` files into the corresponding chapter folders:
   - `assets/audio/landing/`
   - `assets/audio/portrait/`
   - `assets/audio/bouquet/`
   - `assets/audio/chocolate/`
   - `assets/audio/wishes/`
   - `assets/audio/blessings/`
2. Edit `assets/audio/playlist.json` with your exact filenames, desired `start` / `end` timestamps (in seconds), display `title`, and `volume` (`0.0`–`1.0`):

```json
{
  "settings": {
    "fadeInMs": 950,
    "fadeOutMs": 420,
    "sectionEndFadeMs": 1600,
    "blessingsAutoFadeOut": true
  },
  "landing": {
    "src": "assets/audio/landing/birthday-intro.mp3",
    "title": "Birthday Celebration",
    "start": 0,
    "end": 30.5,
    "volume": 0.35,
    "loopSection": true
  },
  "portrait": {
    "src": "assets/audio/portrait/your-portrait-song.m4a",
    "title": "Romantic Song",
    "start": 34.4,
    "end": 68.4,
    "volume": 0.30,
    "loopSection": false
  }
}
```

---

## Browser Autoplay Limitations

Modern mobile and desktop browsers (Chrome, Edge, Safari, Firefox) block unmuted audio autoplay until the visitor interacts with the page:

- **On the Landing Page (`index.html`)**, music begins cleanly upon the visitor's first interaction (tapping anywhere on the page, tapping Play, or clicking **`OPEN YOUR GIFT 💝`**).
- Once unlocked by that initial interaction, navigating across **Portrait → Bouquet → Chocolate → Wishes → Blessings** starts each chapter's curated music segment automatically without requiring extra Play clicks.
- If a visitor opens a sub-page directly via URL (e.g., `/portrait.html`) in a browser that blocks autoplay, the floating music player gently pulses to invite a single tap while still unlocking the **Next Surprise** button after the animation completes so navigation is never blocked.

---

## Deploying to GitHub Pages

All HTML, CSS, JavaScript, image, and audio references use strictly relative paths, and every chapter is a real standalone `.html` file (`index.html`, `portrait.html`, `bouquet.html`, `chocolate.html`, `wishes.html`, `blessings.html`), so **direct URL access, browser refresh, and Back/Forward work natively on GitHub Pages** (including subpath URLs like `https://<username>.github.io/Birthday_ASCII_Portrait/`).

```bash
git init
git add .
git commit -m "Birthday Surprise — Six-Chapter Interactive Gift Website"
git branch -M main
git remote add origin https://github.com/<your-username>/Birthday_ASCII_Portrait.git
git push -u origin main
```

Then on GitHub:
1. Open **Settings → Pages**.
2. Under **Build and deployment**, select **Deploy from a branch** → **`main`** → **`/ (root)`** → **Save**.
3. Open your live site at `https://<your-username>.github.io/Birthday_ASCII_Portrait/`.

---

## Credits & Asset Licensing Notes

- **Code & Generative Engines**: Original HTML5 Canvas, CSS3, and ES6 JavaScript implementation (ASCII portrait engine, 2.5D bouquet animation, 2.5D chocolate box animation, and persistent timed music controller).
- **Included Original Instrumentals**:
  - `assets/audio/landing/birthday-intro.mp3`: Original synthesized piano/celesta/strings arrangement of the public-domain *"Happy Birthday to You"* melody.
  - `assets/audio/blessings/peaceful-jagannath-instrumental.mp3`: Original synthesized Raag Bhupali devotional flute/sitar/tanpura instrumental.
- **Visual Artwork**: Custom-generated botanical, chocolate, and devotional layers plus the personal source portrait.
- **Commercial Songs**: Any third-party commercial music files placed locally in `assets/audio/portrait/`, `bouquet/`, `chocolate/`, or `wishes/` remain the copyright of their respective owners and are excluded from Git tracking by `.gitignore`.
