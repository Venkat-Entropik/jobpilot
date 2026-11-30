# JobPilot AI — frontend

React 18 + TypeScript + Vite + Chakra UI. Talks only to the backend at `/api` (httpOnly session cookie; no secrets in browser storage).

```bash
npm install
npm run dev        # http://localhost:5173, proxies /api -> VITE_API_PROXY (default http://localhost:4000)
npm test           # vitest
npm run build      # type-check + production build into dist/
```
