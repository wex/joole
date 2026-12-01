import { defineConfig, devices } from '@playwright/test';

const chromiumArgs = ['--use-angle=swiftshader'];

export default defineConfig({
  testDir: 'tests/e2e',
  // WebKit wedges roughly every ~65 page loads per browser process in a long
  // run: the navigation never reaches the wire and the test times out inside
  // page.goto with zero requests issued (microsoft/playwright#42385, closed
  // upstream as a WebKit engine defect; the Firefox build shows the same
  // class of hang at a lower rate). The wedge is per-process, so a retried
  // test runs in a fresh browser and passes — one CI retry absorbs it. Real
  // failures fail every attempt, so nothing is masked.
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      name: 'dev',
      command: 'pnpm dev --host 127.0.0.1 --port 5173',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      name: 'preview',
      command: 'pnpm build && pnpm preview --host 127.0.0.1 --port 4173',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: chromiumArgs,
        },
      },
    },
    // Firefox and WebKit are defined here but disabled until P5.5.
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: {
          firefoxUserPrefs: {
            // CI hosts have no GPU; force the software WebGL path.
            'webgl.force-enabled': true,
            'webgl.out-of-process': false,
          },
        },
      },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
