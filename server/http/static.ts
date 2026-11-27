import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

/** Serves the built web app (`npm run build` -> dist/) from the API, same origin as /api. Mounts nothing when dist/ is absent (development uses Vite). */
export function staticSite(dist = DIST): Router {
  const r = Router();
  if (!existsSync(join(dist, 'index.html'))) return r;
  r.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  r.use(express.static(dist, { index: false, maxAge: '10m' }));
  // Any other page address is a client-side route. API and webhook paths never get HTML.
  r.use(function spaFallback(req, res, next) {
    if (req.method !== 'GET' || /^\/(api|admin-api|webhook)(\/|$)/.test(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(dist, 'index.html'));
  });
  return r;
}
