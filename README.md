# Sikshasetu AI

A multilingual classroom demo with adaptive practice, voice support and a teacher dashboard. Students can work in English, Hindi, Gujarati or Tamil.

## Run locally

Use Node.js 22 or 24 with npm. From the repository root run

```sh
npm ci
npm run dev
```

Open http://localhost:3000. To enable AI generation and tutoring, copy `.env.example` to `.env.local`, set `OPENROUTER_API_KEY` to a fresh server-side key and restart. Revoke any previously committed credential. Never expose it through a public environment variable. Without a key, both AI routes return HTTP 503 and the bundled practice questions remain available.

## Production check

Stop the development server, then run

```sh
npm run typecheck
npm run build
npm start
```

The production service worker caches the app shell. Download a chapter while online before testing offline practice. This demo has no provider usage controls. Restrict access and add request limits before enabling a paid key on a public deployment.

The original repository omitted its build metadata and lesson files. This version uses Next.js 16 and Tailwind CSS 4 with newly authored Grade 5 [sample chapters](public/content/chapters/) covering 15 concepts. Review translations and learning content before classroom use. Keep the [chapter index](public/content/index.json) in sync when changing lessons.

## Check the learning flow

Choose a demo student, switch language and answer a practice question. Inspect the teacher dashboard and compare its data with `GET /api/dashboard`. Run `npx tsc --noEmit` to identify compatibility issues in the reconstructed shell.

[Demo records](src/lib/vidya/hardstore.ts) seed the roster and class analytics. New attempts live in server memory and can disappear on restart. Browser storage and [offline logic](src/lib/vidya/offline.ts) support local practice. Remote AI requests still require connectivity. Use fictional records only.

| Route | Purpose |
| --- | --- |
| GET and POST /api/roster | Read roster data and check teacher login |
| POST /api/generate | Generate practice questions |
| POST /api/tutor | Request tutoring help |
| POST /api/sync | Submit practice activity |
| GET /api/dashboard | Read class analytics |

See the [route handlers](src/app/api/) for request fields and [shared types](src/lib/vidya/types.ts) for data structures.
