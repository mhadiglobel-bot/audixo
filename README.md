<div align="center">

<a href="https://audixo.vercel.app/" title="Open the official AUDIXO website">
  <img src="docs/readme/audixo-reference-layout.svg" alt="AUDIXO premium README design with the official logo, neon audio-wave hero, complete Studio overview, three tool cards and feature strip" width="100%" />
</a>

<p>
  <a href="https://audixo.vercel.app/"><strong>Launch AUDIXO</strong></a>
  &nbsp; · &nbsp; <a href="https://audixo.vercel.app/editor">Open Studio</a>
  &nbsp; · &nbsp; <a href="https://audixo.vercel.app/tools/vocals">Vocal Extractor</a>
  &nbsp; · &nbsp; <a href="https://audixo.vercel.app/tools/social-video-downloader">MP3 / MP4 Tools</a>
  &nbsp; · &nbsp; <a href="https://audixo.vercel.app/features">Explore Features</a>
</p>

<sub>Temporary official domain: <a href="https://audixo.vercel.app/">audixo.vercel.app</a> · Free browser-based audio studio · No subscription required</sub>

</div>

<details>
<summary><strong>About AUDIXO and its tools</strong></summary>

AUDIXO is a browser-based audio studio for recording, trimming, arranging tracks, adjusting effects and exporting finished mixes. Its supported workflows include a multitrack Studio, microphone recording, a five-layer vocal/instrument separator, a local mix library, and first-party MP3/MP4 conversion for authorized source media.

**Explore the live tools:** [Studio](https://audixo.vercel.app/editor) · [Recorder](https://audixo.vercel.app/tools/recorder) · [Vocal Extractor](https://audixo.vercel.app/tools/vocals) · [Trim](https://audixo.vercel.app/tools/trim-audio) · [Echo](https://audixo.vercel.app/tools/echo) · [Pitch](https://audixo.vercel.app/tools/pitch) · [Slowed + Reverb](https://audixo.vercel.app/tools/slowed-reverb) · [Library](https://audixo.vercel.app/library).

The README artwork is an illustrative overview of the product interface; the website itself is the authoritative view of current controls and capabilities.

</details>

<details>
<summary><strong>Run locally</strong></summary>

Requires Node.js 22.x, npm, a modern browser and internet access for build-time media binaries.

```bash
git clone https://github.com/mhadiglobel-bot/audixo.git
cd audixo
npm install
npm run dev
```

The Vite development server normally runs at http://localhost:5173. The first-party media API requires corresponding server-side configuration.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Validate TypeScript |
| `npm run test:ui` | Run UI and SEO checks |
| `npm run test:media` | Run media-service tests |
| `npm run build` | Build, prerender and run release checks |
| `npm run preview` | Preview the built `dist/` locally |

</details>
