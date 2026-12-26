// The file pm2 runs (see ecosystem.config.js). The work is in server.mjs:
// it installs and builds the app when needed, then serves it on PORT.
import('./server.mjs').catch((e) => {
  console.error('[esim] could not start:', e);
  process.exit(1);
});
