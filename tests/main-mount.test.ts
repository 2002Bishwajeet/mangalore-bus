import { expect, test, vi } from 'vitest';

const root = { textContent: '<header class="top-area"><h1>Mangalore Bus</h1></header><section class="home"></section>' };
const seenAtRender: string[] = [];

vi.mock('preact', async (actual) => ({
  ...(await actual<typeof import('preact')>()),
  render: (_: unknown, container: typeof root) => seenAtRender.push(container.textContent),
}));
vi.mock('../src/app', () => ({ App: () => null }));
vi.mock('../src/splash', () => ({ addSplashLinks: () => {} }));
vi.mock('../src/i18n/t', () => ({ getLang: () => 'en', loadLang: () => Promise.resolve() }));

test('the static homepage block is cleared before the app mounts over it (#310)', async () => {
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'app' ? root : null) });
  await import('../src/main');
  await vi.waitFor(() => expect(seenAtRender).toEqual(['']));
});
