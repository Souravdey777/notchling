import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Tests pick their brain themselves. Without this, Windows with no API key would default to the signed-in
  // Claude Code subscription, and a test could make a real call through it.
  test: { env: { BOB_PROVIDER: 'claude' } },
});
