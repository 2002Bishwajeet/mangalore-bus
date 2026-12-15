import { expect, test, type Page, type TestInfo } from '@playwright/test';
import {
  STATE_BANK_BUS_STAND,
  en,
  evidenceBoth,
  fill,
  BENGALURU,
  cards,
  failGeolocation,
  geoErrors,
  KAIKAMBA,
  net,
  planUrl,
  plate,
  prefix,
  read,
  searchDialog,
  settle,
  STATE_BANK,
  evidence,
} from './helpers';

type Box = { x: number; y: number; width: number; height: number };

const kn = read<Record<string, string>>('src/i18n/kn.json');

/** Evidence screenshots, once per run (Pixel 5). */
async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await evidence(page, testInfo, name);
}

const stopCards = (page: Page) => page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') });
const locateMe = (page: Page) => page.getByRole('button', { name: en['nearby.locate'] });

test.describe('near the service bus stand', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

  test('shows the 3 nearest stops with route chips', async ({ page }, testInfo) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(stopCards(page)).toHaveCount(3);
      for (const chips of await stopCards(page).all()) {
        await expect(chips.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+/);
      }
      await expect(page.getByText(en['locating'])).toHaveCount(0);
      await expect(page.locator('.stop-card-meta').first(), 'the fix is on State Bank').toHaveText(en['nearby.atStop']);
      const maps = page.getByRole('main').getByRole('link', { name: new RegExp(`^${en['maps.walk']}: `) });
      await expect(maps).toHaveCount(3);
      await expect(maps.first()).toHaveAttribute(
        'href',
        /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d+\.\d{6},-?\d+\.\d{6}&travelmode=walking$/,
      );
      await expect(maps.first()).toHaveAttribute('target', '_blank');
      await shot(page, testInfo, `nearby-${colorScheme}`);
    }

    expect(await page.evaluate(() => localStorage.getItem('mb:v1:lastfix'))).toContain('12.86');

    await page.getByRole('main').getByRole('link').filter({ has: page.getByRole('heading', { level: 2 }) }).first().click();
    await expect(page).toHaveURL(/#\/nearby\?stop=.+$/);
  });

  test('"All N buses" shows every bus at the stop in place, 48 px tall, and folds back (#134)', async ({ page }, testInfo) => {
    await page.goto('./');
    await expect(stopCards(page)).toHaveCount(3);
    const cardList = page.locator('.stop-card');
    const card = cardList.nth(await cardList.evaluateAll((els) => els.findIndex((el) => el.querySelector('button.all-routes'))));
    const toggle = card.locator('button.all-routes');
    const plates = card.getByRole('list', { name: prefix('nearby.routesAt') }).getByRole('img');
    await expect(toggle).toHaveText(new RegExp(`^${fill('nearby.allRoutes', { n: '\\d+' })}$`));
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    const n = Number((await toggle.textContent())!.replace(/\D/g, ''));
    await expect(plates).toHaveCount(8);

    await toggle.click();
    await expect(plates.and(page.locator(':not(.plate-unconfirmed)'))).toHaveCount(n);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveText(en['nearby.fewerRoutes']);
    await expect(page, 'on a phone the fold opens the buses in the card, not the stop screen').not.toHaveURL(/stop=/);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await shot(page, testInfo, `nearby-all-buses-${colorScheme}`);
    }

    await toggle.click();
    await expect(plates).toHaveCount(8);
  });

  test('a route recent is a 36 px chip with a small plate, beside place recents (#134)', async ({ page }, testInfo) => {
    const route = net.routes.find((r) => r.number === '45C')!;
    await page.addInitScript(
      (r) => localStorage.setItem('mb:v1:recents', JSON.stringify(r)),
      [
        { kind: 'route', id: route.id, label: route.number },
        { kind: 'stop', id: STATE_BANK, label: 'State Bank' },
      ],
    );
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      const chips = page.getByRole('list', { name: en['nearby.shortcuts'] }).locator('a.chip');
      await expect(chips).toHaveCount(2);
      const routeChip = chips.filter({ has: page.getByRole('img', { name: plate(route.number), exact: true }) });
      await expect(routeChip).toHaveAttribute('href', `#/route/${encodeURIComponent(route.id)}`);
      await expect(routeChip.locator('.plate-small')).toHaveCount(1);
      expect((await routeChip.boundingBox())!.height).toBe((await chips.last().boundingBox())!.height);
      await shot(page, testInfo, `nearby-recents-${colorScheme}`);
    }
  });

  test('the first two stop cards sit above the nav bar at 390×844 (#134)', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));
    await page.setViewportSize({ width: 390, height: 844 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(stopCards(page)).toHaveCount(3);
      const nav = (await page.getByRole('navigation').boundingBox())!;
      const second = (await page.locator('.stop-card').nth(1).boundingBox())!;
      expect(second.y + second.height).toBeLessThanOrEqual(nav.y);
      await shot(page, testInfo, `nearby-390-${colorScheme}`);
    }
  });

  test('the search hint stays on one line at 320 px (#134)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('./');
    const hint = page.getByRole('button', { name: en['search.hint'] }).locator('span');
    await expect(hint).toHaveCSS('white-space', 'nowrap');
    const box = (await hint.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(24);
  });

  test('pins a stop from its card', async ({ page }) => {
    await page.goto('./');
    const pin = page.getByRole('button', { name: prefix('nearby.pin') }).first();
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('list', { name: en['nearby.shortcuts'] }).getByRole('link')).toHaveCount(1);
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
  });

  test('live search from the first letter, grouped, and back closes it', async ({ page }, testInfo) => {
    await page.goto('./');
    await page.getByRole('button', { name: en['search.hint'] }).click();
    const dialog = page.getByRole('dialog', { name: en['search.hint'] });
    const input = dialog.getByRole('searchbox', { name: en['search.hint'] });
    await expect(input).toBeFocused();

    await input.fill('k');
    await expect(dialog.getByRole('region', { name: en['search.stops'] }).getByRole('button').first()).toBeVisible();

    await input.fill('kankanadi');
    const stops = dialog.getByRole('region', { name: en['search.stops'] });
    await expect(stops.getByRole('button').first()).toBeVisible();
    await shot(page, testInfo, 'search-results-light');

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\/plan/);

    await page.getByRole('button', { name: en['search.hint'] }).click();
    await input.fill('kankanadi');
    await stops.getByRole('button').first().click();
    await expect(page).toHaveURL(/#\/plan\?to=stop:.+$/);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]'));
    expect(saved).toHaveLength(1);
    expect(saved[0].kind).toBe('stop');

    // The picked stop comes back under Recent, and as a chip on Nearby.
    await page.goBack();
    await expect(page.getByRole('list', { name: en['nearby.shortcuts'] }).getByRole('link')).toHaveCount(1);
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await expect(dialog.getByRole('region', { name: en['search.recent'] }).getByRole('button')).toHaveCount(1);
  });

  test('the search dialog keeps keyboard focus inside and Escape still closes it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Focus is checked once, in Chromium');
    await page.goto('./');
    const open = page.getByRole('button', { name: en['search.hint'] });
    await open.click();
    const dialog = searchDialog(page);
    await expect(dialog.getByRole('searchbox', { name: en['search.hint'] })).toBeFocused();
    for (const behind of ['.rail', '.nav-bar', '.nearby-fab']) {
      await expect.poll(() => page.locator(behind).evaluate((el) => !!el.closest('[inert]'))).toBe(true);
    }

    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: en['action.back'] })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.rail')).toHaveJSProperty('inert', false);
    await expect(open).toBeFocused();
  });

  test('search results keep their order and distances while the fix moves', async ({ page, context }) => {
    await page.goto('./');
    await expect(stopCards(page)).toHaveCount(3);
    await page.getByRole('button', { name: en['search.hint'] }).click();
    const dialog = searchDialog(page);
    await dialog.getByRole('searchbox', { name: en['search.hint'] }).fill('k');
    const rows = dialog.getByRole('region', { name: en['search.stops'] }).getByRole('button');
    await expect(rows.first()).toContainText(/\d\s?k?m\b/);
    const before = await rows.allTextContents();

    await context.setGeolocation(BENGALURU);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('mb:v1:lastfix'))).toContain(String(BENGALURU.longitude));
    expect(await rows.allTextContents()).toEqual(before);
  });

  test('a route result opens the route', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await page.getByRole('searchbox', { name: en['search.hint'] }).fill('37');
    await page.getByRole('region', { name: en['search.routes'] }).getByRole('button').first().click();
    await expect(page).toHaveURL(/#\/route\/37$/);
  });
});

test.describe('location used before, while the browser still says prompt (iOS Safari, #102)', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const prompt = { state: 'prompt', addEventListener() {}, removeEventListener() {} };
      Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: () => Promise.resolve(prompt) } });
    });
  });

  test('the first open shows the card; later opens go straight to nearby stops', async ({ page }, testInfo) => {
    const askCard = page.getByRole('region', { name: en['location.nearbyTitle'] });
    await page.goto('./');
    await expect(askCard).toBeVisible();
    await askCard.getByRole('button', { name: en['location.use'] }).click();
    await expect(stopCards(page)).toHaveCount(3);

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.reload();
      await expect(stopCards(page)).toHaveCount(3);
      await expect(askCard).toHaveCount(0);
      await shot(page, testInfo, `nearby-reopen-${colorScheme}`);
    }
  });
});

test.describe('nothing hidden under the nav bar or the Locate me button (#102)', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 430, height: 932 },
  ]) {
    test(`at ${viewport.width} px, scrolled to the end`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      const cards = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2 }) });
      const overlaps = (a: Box, b: Box) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await page.goto('./');
        await expect(cards).toHaveCount(3);
        for (const at of ['top', 'end'] as const) {
          await page.evaluate((at) => {
            const end = document.documentElement.scrollHeight - innerHeight;
            scrollTo(0, at === 'top' ? 0 : end);
          }, at);
          await settle(page);

          const fab = (await page.getByRole('button', { name: en['nearby.locate'] }).boundingBox())!;
          const nav = (await page.getByRole('navigation').boundingBox())!;
          expect(fab.y + fab.height).toBeLessThanOrEqual(nav.y);
          if (at === 'top') await shot(page, testInfo, `nearby-top-${viewport.width}-${colorScheme}`);
          if (at === 'end') {
            for (const card of await cards.all()) expect(overlaps((await card.boundingBox())!, fab)).toBe(false);
            for (const card of await cards.all()) {
              const box = (await card.boundingBox())!;
              expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
            }
            await shot(page, testInfo, `nearby-end-${viewport.width}-${colorScheme}`);
          }
        }
      }
    });
  }
});

test.describe('location not allowed yet', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const geo = navigator.geolocation;
      const calls = { n: 0 };
      Object.assign(window, { geoCalls: calls });
      const watch = geo.watchPosition.bind(geo);
      const once = geo.getCurrentPosition.bind(geo);
      geo.watchPosition = (...args: Parameters<Geolocation['watchPosition']>) => (calls.n++, watch(...args));
      geo.getCurrentPosition = (...args: Parameters<Geolocation['getCurrentPosition']>) => (calls.n++, once(...args));
    });
  });
  const askCard = (page: Page) => page.getByRole('region', { name: en['location.nearbyTitle'] });
  const geoCalls = (page: Page) => page.evaluate(() => (window as unknown as { geoCalls: { n: number } }).geoCalls.n);

  test('opening the app never asks; the card says why and one tap asks', async ({ page }, testInfo) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(askCard(page)).toBeVisible();
      await expect(askCard(page)).toContainText(en['location.nearbyWhy']);
      await expect(page.getByRole('button', { name: en['search.hint'] })).toBeVisible();
      await expect(locateMe(page), 'one location action at a time').toHaveCount(0);
      await shot(page, testInfo, `nearby-ask-${colorScheme}`);
      expect(await geoCalls(page)).toBe(0);
    }

    await askCard(page).getByRole('button', { name: en['location.use'] }).click();
    await expect.poll(() => geoCalls(page)).toBeGreaterThan(0);
  });

  test('opening Plan never asks; My location in the picker does', async ({ page }) => {
    await page.goto('./#/plan?to=stop:state-bank');
    const fromField = page.getByRole('button', { name: new RegExp(`^${en['plan.from']}`) });
    await expect(fromField).toContainText(en['plan.whereFrom']);
    await expect(page.getByText(en['plan.pickHere'])).toBeVisible();
    expect(await geoCalls(page)).toBe(0);

    await fromField.click();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${en['plan.here']}`) }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => geoCalls(page)).toBeGreaterThan(0);
  });
});

test.describe('a pinned stop in Kannada', () => {
  const stop = net.stops.find((s) => s.name.kn && s.name.kn !== s.name.en);

  test('is labelled in Kannada, not in the language it was pinned in', async ({ page }) => {
    test.skip(!stop, 'No stop has a Kannada name');
    const pin = { name: stop!.name.en, kind: 'stop', id: stop!.id, lat: stop!.lat, lon: stop!.lon };
    await page.addInitScript((p) => {
      localStorage.setItem('mb:v1:lang', 'kn');
      localStorage.setItem('mb:v1:pinned', JSON.stringify([p]));
    }, pin);
    await page.goto('./');
    await expect(page.getByRole('list', { name: kn['nearby.shortcuts'] }).getByRole('link')).toHaveText(stop!.name.kn!);
  });
});

test.describe('location allowed but no fix', () => {
  test.use({ permissions: ['geolocation'] });
  test.beforeEach(async ({ page }) => {
    await failGeolocation(page, 2);
    await page.addInitScript(() => localStorage.setItem('mb:v1:locationOk', 'true'));
  });

  test('Nearby never says location is off', async ({ page }, testInfo) => {
    await page.goto('./');
    await expect.poll(() => geoErrors(page)).toBeGreaterThan(0);
    await expect(page.getByRole('region', { name: en['location.offTitle'] })).toHaveCount(0);
    await expect(page.getByText(en['here.off'])).toBeVisible();
    await expect(page.getByText(en['locating'])).toHaveCount(0);
    if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'nearby-no-fix');
  });

  test('Plan says it could not get a fix, not that location is off', async ({ page }) => {
    await page.goto('./#/plan?to=stop:state-bank');
    await expect.poll(() => geoErrors(page)).toBeGreaterThan(0);
    await expect(page.getByText(en['here.off'])).toBeVisible();
    await expect(page.getByText(en['state.locationOff'])).toHaveCount(0);
  });

  test('Plan from a stored fix says it could not update the location', async ({ page }) => {
    await page.addInitScript((f) => {
      localStorage.setItem('mb:v1:lastfix', JSON.stringify({ lat: f.latitude, lon: f.longitude, t: 0 }));
    }, STATE_BANK_BUS_STAND);
    await page.goto('./#/plan?to=stop:state-bank');
    await expect.poll(() => geoErrors(page)).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: new RegExp(`^${en['plan.from']}`) })).toContainText(en['plan.here']);
    await expect(page.locator('.plan-note[role="status"]')).toHaveText(en['here.off']);
  });

  test('a trip says it could not get a fix and offers Try again', async ({ page }) => {
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await cards(page).first().getByRole('button', { name: en['trip.start'] }).click();
    await expect(page).toHaveURL(/#\/trip$/);
    await expect(page.getByText(en['here.off'])).toBeVisible();
    await expect(page.getByRole('region', { name: en['location.offTitle'] })).toHaveCount(0);

    const errors = await geoErrors(page);
    await page.getByRole('button', { name: en['action.retry'] }).click();
    await expect.poll(() => geoErrors(page)).toBeGreaterThan(errors);
    await expect(page.getByText(en['here.off'])).toBeVisible();
  });

  test.describe('on the map', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');

    async function openMap(page: Page) {
      await page.goto(`./#/route/${net.routes[0].id}`);
      await page.getByRole('main').getByRole('button', { name: en['map.show'] }).click();
      const sheet = page.getByRole('dialog');
      await expect(sheet.locator('canvas')).toBeVisible();
      return sheet;
    }

    test('says it could not get a fix when asked to centre', async ({ page }) => {
      const sheet = await openMap(page);
      await expect(sheet.getByRole('status')).toHaveCount(0, { timeout: 20_000 });

      await sheet.getByRole('button', { name: en['map.centre'] }).click();
      await expect(sheet.getByRole('status')).toHaveText(en['here.off']);
      await expect(sheet.getByRole('region', { name: en['location.offTitle'] })).toHaveCount(0);
    });

    test('with an old stored fix, every tap asks again instead of offering direction', async ({ page }) => {
      await page.addInitScript((f) => {
        localStorage.setItem('mb:v1:lastfix', JSON.stringify({ lat: f.latitude, lon: f.longitude, t: 0 }));
      }, STATE_BANK_BUS_STAND);
      const sheet = await openMap(page);
      await expect(sheet.getByRole('status')).toHaveText(en['here.off'], { timeout: 20_000 });

      for (let tap = 0; tap < 2; tap++) {
        const errors = await geoErrors(page);
        await sheet.getByRole('button', { name: en['map.centre'] }).click();
        await expect.poll(() => geoErrors(page)).toBeGreaterThan(errors);
        await expect(sheet.getByRole('status')).toHaveText(en['here.off']);
      }
      await expect(sheet.getByRole('button', { name: en['map.showDirection'] })).toHaveCount(0);
    });
  });
});

test.describe('location denied', () => {
  test.beforeEach(({ page }) => failGeolocation(page, 1));

  test('shows how to turn it on, Try again and a search action', async ({ page }, testInfo) => {
    await page.goto('./');
    await page.getByRole('button', { name: en['location.use'] }).click();
    const card = page.getByRole('region', { name: en['location.offTitle'] });
    await expect(card).toBeVisible();
    await card.getByText(en['location.howOn']).click();
    const steps = testInfo.project.name === 'android-chromium' ? 'location.help.androidBrowser' : 'location.help.iphoneBrowser';
    await expect(card.getByText(en[steps])).toBeVisible();
    await expect(card.getByRole('button', { name: en['action.retry'] })).toBeVisible();
    await expect(locateMe(page), 'one location action at a time').toHaveCount(0);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await shot(page, testInfo, `nearby-denied-${colorScheme}`);
    }
    await card.getByRole('button', { name: en['nearby.search'] }).click();
    await expect(page.getByRole('searchbox', { name: en['search.hint'] })).toBeFocused();
  });
});

test.describe('location allowed after a denial', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND });

  test('the card turns into nearby stops without a reload', async ({ page, context, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright WebKit fires no PermissionStatus change event');
    await context.grantPermissions([]);
    await page.goto('./');
    await expect(page.getByRole('region', { name: en['location.offTitle'] })).toBeVisible();
    await page.evaluate(() => Object.assign(window, { sameLoad: true }));

    await context.grantPermissions(['geolocation']);
    await expect(stopCards(page)).toHaveCount(3);
    await expect(page.getByRole('region', { name: en['location.offTitle'] })).toHaveCount(0);
    expect(await page.evaluate(() => 'sameLoad' in window)).toBe(true);
  });
});

test.describe('far from every stop', () => {
  test.use({ geolocation: BENGALURU, permissions: ['geolocation'] });

  test('names the nearest stop and its distance', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByText(prefix('state.noStopNearby'))).toContainText(/km/);
    await expect(page.getByRole('button', { name: en['nearby.search'] })).toBeVisible();
  });
});
