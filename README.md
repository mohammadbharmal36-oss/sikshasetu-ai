# Sikshasetu AI

A multilingual classroom demo with adaptive practice, voice support and a teacher dashboard. Students can work in English, Hindi, Gujarati or Tamil.

> **Source snapshot** — This checkout contains only `src/`. It lacks the package manifest, lockfile, build configuration and public assets. The steps below reconstruct a development shell. Exact original dependency versions are unknown.

## Prepare a local demo

1. Use Node.js 22.12+ and npm. From the repository root create a sibling Next.js App Router project with TypeScript, Tailwind CSS 4, a `src/` directory and the `@/*` alias. The commands below use a POSIX shell and a fresh destination.

```sh
npx create-next-app@latest ../sikshasetu-local --ts --tailwind --app --src-dir --import-alias "@/*" --use-npm --yes
cp -R src/. ../sikshasetu-local/src/
cd ../sikshasetu-local
npm install @radix-ui/react-dropdown-menu @radix-ui/react-slot @radix-ui/react-tabs @radix-ui/react-toast class-variance-authority clsx lucide-react tailwind-merge tw-animate-css zustand
```

2. Before starting the server, remove the hardcoded fallback in [openrouter.ts](src/lib/vidya/openrouter.ts) in the local copy. Treat the committed credential as compromised. Its owner should revoke it. Set the declaration to `const API_KEY = process.env.OPENROUTER_API_KEY ?? "";` and supply a fresh server-only key in `.env.local` for AI requests. Never commit that file.
3. Run `npm run dev` and open the URL printed by Next.js. The manifest and icons referenced in [layout.tsx](src/app/layout.tsx) are missing. Restore those assets before testing installation or deploying.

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
