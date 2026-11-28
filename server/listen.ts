import type { Express } from 'express';
import { env } from './config';

/** Starts the HTTP server on HOST (0.0.0.0 by default, so it is reachable from outside a container). */
export const listen = (app: Express, port = env.PORT) => app.listen(port, env.HOST);
