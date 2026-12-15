import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  STATE_BANK_BUS_STAND,
  busList,
  cardStopId,
  chooseStop,
  detailPane,
  en,
  failGeolocation,
  fill,
  KAIKAMBA,
  listPane,
  net,
  planEnd,
  planUrl,
  plate,
  prefix,
  searchDialog,
  settle,
  STATE_BANK,
  stopCardLink,
  stopName,
  evidence,
  stillMap,
} from './helpers';

const TRIP_LINK = new RegExp(fill('aboutMin', { min: '\\d+' }));
const PLAN = planUrl(STATE_BANK, KAIKAMBA);
const route = net.routes.find((r) => r.number === '45C')!;
const ROUTE = `./#/route/${route.id}`;
const DESKTOP = { isMobile: false, hasTouch: false, deviceScaleFactor: 1 };
const SEARCH_RECENTS = [
  { kind: 'stop', id: KAIKAMBA, label: stopName(KAIKAMBA) },
  { kind: 'route', id: route.id, label: route.number },
  { kind: 'stop', id: STATE_BANK, label: stopName(STATE_BANK) },
];

const rail = (page: Page) => page.locator('.rail');
const nav = (page: Page) => page.getByRole('navigation');
const plateLink = (scope: Locator, number: string) =>
  scope.getByRole('link').filter({ has: scope.page().getByRole('img', { name: plate(number), exact: true }) });
const tripCard = (scope: Locator, number: string) =>
  scope.getByRole('article').filter({ has: scope.page().getByRole('img', { name: plate(number), exact: true }) }).first();

async function expectNoSideScroll(page: Page, where = '') {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where)
    .toBeLessThanOrEqual(0);
}

async function expectNavKeepsFocus(page: Page, browserName: string) {
  test.skip(browserName !== 'chromium', 'Focus is checked once, in Chromium');
  await page.goto('./');
  for (const [key, hash] of [
    ['nav.plan', /#\/plan$/],
    ['nav.nearby', /#\/nearby$/],
  ] as const) {
    const tab = nav(page).getByRole('link', { name: en[key] });
    await tab.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(hash);
    await expect(tab, `${en[key]} keeps focus after switching tabs`).toBeFocused();
  }
}

async function expectRailListDetail(page: Page) {
  const [r, l, d] = await Promise.all([rail(page), listPane(page), detailPane(page)].map((x) => x.boundingBox()));
  expect(r && l && d, 'rail, list pane and detail pane are laid out').toBeTruthy();
  expect(r!.x).toBe(0);
  expect(r!.width).toBe(264);
  expect(r!.x + r!.width).toBeLessThanOrEqual(l!.x);
  expect(l!.x + l!.width).toBeLessThanOrEqual(d!.x);
  expect(l!.width).toBeGreaterThanOrEqual(320);
  expect(l!.width).toBeLessThanOrEqual(464);
  expect(d!.width, 'the detail pane has room for a route or a trip (#139)').toBeGreaterThanOrEqual(400);
}

async function expectSearchDocked(page: Page, where: string) {
  const field = (await rail(page).getByRole('button', { name: en['search.hint'] }).boundingBox())!;
  const panel = (await searchDialog(page).boundingBox())!;
  expect(panel.width, where).toBeGreaterThanOrEqual(560);
  expect(panel.width, where).toBeLessThanOrEqual(720);
  expect(panel.x, `${where}: opens where the rail field is`).toBeCloseTo(field.x, -1);
  expect(panel.y, `${where}: opens where the rail field is`).toBeCloseTo(field.y, -1);
  const { width, height } = page.viewportSize()!;
  for (const at of [
    [width - 8, 8],
    [width - 8, height - 8],
    [8, height - 8],
  ]) {
    await expect
      .poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, at), {
        message: `${where}: the scrim covers the page at ${at} once the open transition ends`,
      })
      .toBe('search-view');
  }
}

const tripHeading = (page: Page) => detailPane(page).getByRole('article').getByRole('heading', { level: 3 });
const rideStops = (page: Page) => detailPane(page).getByRole('region', { name: en['route.stops'] });
const pageHeading = (page: Page, name: string) => page.getByRole('main').getByRole('heading', { level: 1, name, exact: true });
const settingsGroup = (page: Page, key: string) =>
  page.locator('main section', { has: page.getByRole('heading', { level: 2, name: en[key], exact: true }) }).first();

const nearbyPane = (page: Page) =>
  detailPane(page).locator('canvas').or(detailPane(page).getByText(en['pane.stop'])).or(detailPane(page).getByText(en['pane.noMap']));

test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
]) {
  test.describe(`desktop ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, ...DESKTOP });

    test('every tab shows the rail beside a list pane and a detail pane', async ({ page }) => {
      await page.goto('./');
      await expect(rail(page).getByRole('heading', { level: 1, name: 'Mangalore Bus' })).toBeVisible();
      await expect(rail(page).getByRole('button', { name: en['search.hint'] })).toBeVisible();

      for (const [key, hash, empty] of [
        ['nav.nearby', /#\/nearby$/, undefined],
        ['nav.plan', /#\/plan$/, 'pane.trip'],
        ['nav.routes', /#\/routes$/, 'pane.route'],
      ] as const) {
        const tab = nav(page).getByRole('link', { name: en[key] });
        await tab.click();
        await expect(page).toHaveURL(hash);
        await expect(tab).toHaveAttribute('aria-current', 'page');
        if (empty) await expect(detailPane(page)).toHaveText(en[empty]);
        else await expect(nearbyPane(page)).toBeVisible();
        await expectRailListDetail(page);
        await expectNoSideScroll(page, key);
      }

      const settings = nav(page).getByRole('link', { name: en['nav.settings'] });
      await settings.click();
      await expect(page).toHaveURL(/#\/settings$/);
      await expect(settings).toHaveAttribute('aria-current', 'page');
      await expect(listPane(page)).toHaveCount(0);
      const settingsBox = (await settings.boundingBox())!;
      expect(settingsBox.y + settingsBox.height, 'Settings sits at the bottom of the rail').toBeGreaterThan(
        viewport.height - 80,
      );
      const column = (await page.locator('main .settings').boundingBox())!;
      const vw = await page.evaluate(() => document.documentElement.clientWidth);
      expect(column.x + column.width / 2, 'Settings is centred in the content area').toBeCloseTo((264 + vw) / 2, 0);
    });

    test('each screen starts with its headline, and a chosen stop or route names the detail pane (#213)', async ({ page }) => {
      for (const [url, key] of [
        ['./#/nearby', 'page.nearby'],
        ['./#/plan', 'page.plan'],
        ['./#/routes', 'nav.routes'],
        ['./#/settings', 'nav.settings'],
      ] as const) {
        await page.goto(url);
        await expect(pageHeading(page, en[key]), url).toBeVisible();
        await expect(page.getByRole('main').getByRole('heading', { level: 1 }), url).toHaveCount(1);
      }

      await page.goto('./');
      const card = stopCardLink(listPane(page));
      const name = (await card.getByRole('heading', { level: 2 }).textContent())!;
      await card.click();
      await expect(detailPane(page).getByRole('heading', { level: 2 })).toHaveText(name);

      await page.goto(ROUTE);
      await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toHaveText(`${stopName(route.from)} → ${stopName(route.to)}`);
    });

    test('Settings groups Display, Buses, Your data and About into titled cards, in that order (#213)', async ({ page }) => {
      await page.goto('./#/settings');
      const display = settingsGroup(page, 'settings.display');
      await expect(display.getByRole('group', { name: en['settings.language'] })).toBeVisible();
      await expect(display.getByRole('group', { name: en['settings.theme'] })).toBeVisible();
      await expect(settingsGroup(page, 'settings.buses').getByRole('group', { name: en['filter.label'] })).toBeVisible();
      const yours = settingsGroup(page, 'settings.yourData');
      await expect(yours.getByRole('heading', { name: en['settings.pinned'] })).toBeVisible();
      await expect(yours.getByRole('button', { name: en['settings.clearRecents'] })).toBeVisible();
      const about = settingsGroup(page, 'settings.about');
      await expect(about.getByRole('heading', { name: 'Mangalore Bus', exact: true })).toBeVisible();
      await expect(about.getByRole('heading', { name: en['settings.attribution'] })).toBeVisible();
      await expect(about.getByRole('link', { name: en['settings.codeLicence'] })).toBeVisible();

      const order = await page
        .getByRole('main')
        .getByRole('heading', { level: 2 })
        .evaluateAll((all) => all.map((h) => h.textContent));
      const groups = [en['settings.display'], en['settings.buses'], en['settings.yourData'], en['settings.about']];
      expect(order.filter((t) => groups.includes(t!))).toEqual(groups);
    });

    test('pinned places sit in one column under the search, one line each; recents stay in the search view (#208)', async ({ page }) => {
      const longest = [...net.stops].sort((a, b) => b.name.en.length - a.name.en.length).slice(0, 5);
      const pins = longest.slice(0, 4).map((s) => ({ name: s.name.en, kind: 'stop', id: s.id, lat: s.lat, lon: s.lon }));
      const recents = longest.slice(4).map((s) => ({ kind: 'stop', id: s.id, label: s.name.en }));
      await page.addInitScript(
        ([p, r]) => {
          localStorage.setItem('mb:v1:pinned', JSON.stringify(p));
          localStorage.setItem('mb:v1:recents', JSON.stringify(r));
        },
        [pins, recents] as const,
      );
      await page.goto('./');
      await expect(rail(page).getByRole('list', { name: en['nearby.shortcuts'] })).toHaveCount(0);
      const chips = rail(page).getByRole('list', { name: en['settings.pinned'] }).getByRole('link');
      await expect(chips).toHaveCount(pins.length);

      const box = (await rail(page).boundingBox())!;
      const boxes = await Promise.all((await chips.all()).map((c) => c.boundingBox()));
      for (const [i, b] of boxes.entries()) {
        expect(b!.x + b!.width, 'chip ends inside the rail').toBeLessThanOrEqual(box.x + box.width);
        expect(b!.height, 'chip keeps to one line').toBeLessThanOrEqual(40);
        expect(b!.height + 12, 'chip with its tap area is 48 px').toBeGreaterThanOrEqual(48);
        expect(b!.x, 'chips form one column').toBe(boxes[0]!.x);
        if (i) expect(b!.y, 'one chip per row').toBeGreaterThan(boxes[i - 1]!.y + boxes[i - 1]!.height);
      }
      const railOverflow = await rail(page).evaluate((r) => r.scrollWidth - r.clientWidth);
      expect(railOverflow).toBeLessThanOrEqual(0);
      await expectNoSideScroll(page);

      await rail(page).getByRole('button', { name: en['search.hint'] }).click();
      await expect(searchDialog(page).getByRole('region', { name: en['settings.pinned'] }).getByRole('button')).toHaveCount(pins.length);
      await expect(searchDialog(page).getByRole('region', { name: en['search.recent'] }).getByRole('button')).toHaveCount(1);
    });

    test('the rail search waits for the data and does not open on its own later', async ({ page }) => {
      let release: (value: void) => void = () => {};
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/data/network.json', async (r) => {
        await held;
        await r.continue();
      });
      await page.goto('./#/routes');
      const search = rail(page).getByRole('button', { name: en['search.hint'] });
      await expect(search).toBeDisabled();
      await search.click({ force: true });

      release();
      await expect(listPane(page)).toBeVisible();
      await expect(search).toBeEnabled();
      await settle(page);
      await expect(searchDialog(page)).toHaveCount(0);
    });

    test('search docks over the rail field under a scrim: / opens it, arrows and Enter pick, Esc closes (#210)', async ({ page }) => {
      await page.goto('./#/routes');
      const field = rail(page).getByRole('button', { name: en['search.hint'] });
      await expect(field).toBeEnabled();

      await page.keyboard.press('/');
      const input = searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('');
      await expectSearchDocked(page, 'Routes');

      await input.fill(stopName(KAIKAMBA));
      const first = searchDialog(page).getByRole('region', { name: en['search.stops'] }).getByRole('button').first();
      await expect(first).toBeVisible();
      expect((await first.boundingBox())!.height, 'one-line rows').toBeLessThanOrEqual(52);
      await page.keyboard.press('ArrowDown');
      await expect(first).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(first).not.toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(first).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(input).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(searchDialog(page)).toHaveCount(0);
      await expect(field).toBeFocused();

      await field.click();
      await input.fill('kankanady');
      const inputBox = (await input.boundingBox())!;
      await page.mouse.move(inputBox.x + inputBox.width - 4, inputBox.y + inputBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(viewport.width - 8, viewport.height - 8);
      await page.mouse.up();
      await expect(input, 'a drag from the field onto the scrim keeps search open').toHaveValue('kankanady');
      await expect(searchDialog(page)).toHaveCount(1);
      await page.mouse.click(viewport.width - 8, viewport.height - 8);
      await expect(searchDialog(page)).toHaveCount(0);
      await expect(field).toBeFocused();

      await page.keyboard.press('/');
      await input.fill(stopName(KAIKAMBA));
      await expect(first).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#\/plan\?to=stop:.+$/);
    });

    test('search covers the whole screen from Nearby, Plan from here and Plan From; / does not stack a second one (#210)', async ({ page }) => {
      await page.goto('./');
      await rail(page).getByRole('button', { name: en['search.hint'] }).click();
      await expectSearchDocked(page, 'Nearby');
      await page.keyboard.press('Escape');

      await stopCardLink(listPane(page)).click();
      await detailPane(page).getByRole('button', { name: en['nearby.planFrom'] }).click();
      await expectSearchDocked(page, 'Plan from here');
      await page.keyboard.press('Escape');

      await page.goto(PLAN);
      await planEnd(page, 'plan.from').click();
      await expectSearchDocked(page, 'Plan From');
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.keyboard.press('/');
      await expect(searchDialog(page)).toHaveCount(1);
    });

    test('a route link opens Routes with that route beside the list', async ({ page }) => {
      await page.goto(ROUTE);
      await expect(nav(page).getByRole('link', { name: en['nav.routes'] })).toHaveAttribute('aria-current', 'page');
      await expect(plateLink(listPane(page), '45C')).toHaveAttribute('aria-current', 'true');
      await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toHaveText(
        `${stopName(route.from)} → ${stopName(route.to)}`,
      );
      await expect(detailPane(page).getByRole('img', { name: plate('45C'), exact: true })).toBeVisible();
      await expectRailListDetail(page);
    });

    test('the rail search and the route filter are two named search landmarks', async ({ page }) => {
      await page.goto('./#/routes');
      await expect(page.getByRole('search')).toHaveCount(2);
      await expect(rail(page).getByRole('search', { name: en['search.hint'] })).toHaveCount(1);
      await expect(listPane(page).getByRole('search', { name: en['routes.search'] })).toHaveCount(1);
    });

    test('choosing a route fills the detail pane and moves focus there; Escape returns to it', async ({ page }) => {
      await page.goto('./#/routes');
      await page.getByRole('searchbox', { name: en['routes.search'] }).fill('45C');
      const item = plateLink(listPane(page), '45C');
      await item.click();

      await expect(page).toHaveURL(new RegExp(`#/route/${route.id}$`));
      await expect(item).toHaveAttribute('aria-current', 'true');
      const heading = detailPane(page).getByRole('heading', { level: 2 }).first();
      await expect(heading).toHaveText(`${stopName(route.from)} → ${stopName(route.to)}`);
      await expect(heading).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(item).toBeFocused();
    });

    test('choosing a stop shows its buses and Plan from here', async ({ page }) => {
      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      const card = stopCardLink(listPane(page));
      await expect(card).toHaveAttribute('href', /^#\/nearby\?stop=.+$/);
      const name = (await card.getByRole('heading', { level: 2 }).textContent())!;
      await card.click();

      await expect(page).toHaveURL(/#\/nearby\?stop=.+$/);
      await expect(card).toHaveAttribute('aria-current', 'true');
      const heading = detailPane(page).getByRole('heading', { level: 2 });
      await expect(heading).toHaveText(name);
      await expect(heading).toBeFocused();
      const buses = busList(detailPane(page));
      await expect(buses.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+$/);
      await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(card).toBeFocused();
    });

    test('"All N buses" links to the stop beside the list (#134)', async ({ page }) => {
      await page.goto('./');
      const all = listPane(page)
        .getByRole('link', { name: new RegExp(`^${fill('nearby.allRoutes', { n: '\\d+' })}$`) })
        .first();
      await all.click();
      await expect(page).toHaveURL(/#\/nearby\?stop=.+$/);
      await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
    });

    test('Plan from here asks where to, then plans from that stop', async ({ page }) => {
      await page.goto('./');
      const card = stopCardLink(listPane(page));
      const stop = await cardStopId(card);
      await card.click();
      const planFrom = detailPane(page).getByRole('button', { name: en['nearby.planFrom'] });

      await planFrom.click();
      const input = searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
      await expect(input).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(searchDialog(page)).toHaveCount(0);
      await expect(planFrom).toBeFocused();

      await planFrom.click();
      await chooseStop(page, KAIKAMBA);
      await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}&from=stop:${stop}$`));
      await expect(planEnd(page, 'plan.from')).toContainText(stopName(stop));
      await expect(planEnd(page, 'plan.to')).toContainText(stopName(KAIKAMBA));
    });

    test('choosing a trip shows its ride strip and Start trip in the detail pane', async ({ page }) => {
      await page.goto(PLAN);
      const first = listPane(page).getByRole('article').first();
      await expect(first).toBeVisible();
      await expect(listPane(page).getByRole('button', { name: en['trip.start'] })).toHaveCount(0);
      await expect(detailPane(page)).toHaveText(en['pane.trip']);

      const pick = first.getByRole('link', { name: TRIP_LINK });
      await pick.click();
      await expect(page).toHaveURL(/#\/plan\?.*trip=.+$/);
      await expect(pick).toHaveAttribute('aria-current', 'true');

      const trip = detailPane(page).getByRole('article');
      await expect(trip).toContainText(fill('plan.board', { stop: stopName(STATE_BANK) }));
      await expect(trip).toContainText(fill('plan.getOff', { stop: stopName(KAIKAMBA) }));
      await expect(trip.getByRole('button', { name: en['trip.start'] })).toBeVisible();
      await expect(trip.getByRole('heading', { level: 3 })).toBeFocused();

      const stops = rideStops(page).getByRole('listitem');
      await expect(stops.first()).toHaveText(fill('plan.board', { stop: stopName(STATE_BANK) }));
      await expect(stops.last()).toHaveText(fill('plan.getOff', { stop: stopName(KAIKAMBA) }));
      await expect(stops.first().locator('strong')).toHaveCount(1);
      await expect(stops.last().locator('strong')).toHaveCount(1);
      expect(await stops.count(), 'every stop of the ride, not just its ends').toBeGreaterThan(2);

      await page.keyboard.press('Escape');
      await expect(pick).toBeFocused();
    });

    test('each trip link names its buses and changes, so no two read alike', async ({ page }) => {
      await page.goto(PLAN);
      const card = tripCard(listPane(page), '45C');
      await expect(card.getByRole('link', { name: TRIP_LINK })).toHaveAccessibleName(
        new RegExp(`^${plate('45C')}, ${TRIP_LINK.source}, ${en['plan.changes.0']}$`),
      );
      const links = listPane(page).getByRole('article').getByRole('link', { name: TRIP_LINK });
      const names = await links.evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')));
      expect(new Set(names).size).toBe(names.length);
    });

    test('a trip card in the list is one link; the chosen trip links its routes', async ({ page }) => {
      await page.goto(PLAN);
      const card = tripCard(listPane(page), '45C');
      await expect(plateLink(card, '45C')).toHaveCount(0);
      const box = (await card.getByRole('img', { name: plate('45C'), exact: true }).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page).toHaveURL(/#\/plan\?.*trip=.+$/);

      await plateLink(detailPane(page), '45C').click();
      await expect(page).toHaveURL(new RegExp(`#/route/${route.id}$`));
    });

    test('the From and To search draws over the chosen trip', async ({ page }) => {
      await page.goto(PLAN);
      await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
      await expect(detailPane(page).getByRole('button', { name: en['trip.start'] })).toBeVisible();

      await planEnd(page, 'plan.from').click();
      await expect(searchDialog(page)).toBeVisible();
      const onTop = await searchDialog(page).evaluate((d) => {
        const r = d.getBoundingClientRect();
        return [0.25, 0.5, 0.75].flatMap((x) =>
          [0.05, 0.5].map((y) => d.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))),
        );
      });
      expect(onTop, 'nothing paints over the search').toEqual(Array(6).fill(true));
    });

    test('a filter change or a deep-linked trip leaves focus where it was', async ({ page }) => {
      await page.goto(PLAN);
      await tripCard(listPane(page), '45C').getByRole('link', { name: TRIP_LINK }).click();
      const start = detailPane(page).getByRole('button', { name: en['trip.start'] });
      await expect(tripHeading(page)).toBeFocused();

      const operator = listPane(page).getByRole('radio', { name: en[`operator.${route.operator}`] });
      await operator.focus();
      await page.keyboard.press('Space');
      await expect(operator).toBeChecked();
      await expect(listPane(page).getByRole('article').first()).toBeVisible();
      await expect(start).toBeVisible();
      await settle(page);
      await expect(operator).toBeFocused();

      await page.reload();
      await expect(start).toBeVisible();
      await settle(page);
      await expect(tripHeading(page)).not.toBeFocused();
    });

    test('the nav keeps focus when it switches tabs', async ({ page, browserName }) => {
      await expectNavKeepsFocus(page, browserName);
    });

    test('maps open in the detail pane, never in a modal sheet (#139)', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');
      const paneMap = detailPane(page).locator('canvas');
      const noSheet = async () => {
        await expect(page.getByRole('main').getByRole('button', { name: en['map.show'] })).toHaveCount(0);
        await expect(page.getByRole('dialog')).toHaveCount(0);
      };

      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expect(paneMap).toBeVisible();
      await noSheet();
      await stopCardLink(listPane(page)).click();
      await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
      await expect(paneMap).toBeVisible();
      await noSheet();

      await page.goto(ROUTE);
      await expect(paneMap).toBeVisible();
      await noSheet();

      await page.goto(PLAN);
      await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
      await expect(detailPane(page).getByRole('button', { name: en['trip.start'] })).toBeVisible();
      await expect(paneMap).toBeVisible();
      await noSheet();
      const [start, map] = await Promise.all([
        detailPane(page).getByRole('button', { name: en['trip.start'] }).boundingBox(),
        paneMap.boundingBox(),
      ]);
      expect(start!.width, 'the filled button stops at 360 px').toBeLessThanOrEqual(360);
      expect(map!.width, 'the detail stops at 640 px').toBeLessThanOrEqual(640);
    });

    test('with location off, the detail pane maps no stops near an old fix (#139)', async ({ page }) => {
      await failGeolocation(page, 1);
      await page.addInitScript(
        (fix) => localStorage.setItem('mb:v1:lastfix', JSON.stringify(fix)),
        { lat: STATE_BANK_BUS_STAND.latitude, lon: STATE_BANK_BUS_STAND.longitude, t: 0 },
      );
      await page.goto('./');
      await expect(listPane(page).getByRole('region', { name: en['location.offTitle'] })).toBeVisible();
      await expect(detailPane(page).getByText(en['pane.stop'])).toBeVisible();
      await expect(detailPane(page).locator('canvas')).toHaveCount(0);
    });

    test('offline with no saved map, the detail pane says so in one line and draws no map (#139)', async ({ page }) => {
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expect(detailPane(page).getByText(en['pane.noMap'])).toBeVisible();
      await expect(detailPane(page).locator('canvas')).toHaveCount(0);
      await expect(page.getByRole('status').getByRole('button', { name: en['action.reload'] })).toHaveCount(0);
    });

    test('the wheel over a map in the route pane scrolls the page, not the map (#139)', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');
      await page.goto(ROUTE);
      const map = detailPane(page).locator('canvas');
      await expect(map).toBeVisible();
      await map.hover();
      const before = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 400);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
    });

    test('the route map sits under the route header, above the stops, in view (#208)', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');
      await page.goto(ROUTE);
      const map = detailPane(page).locator('canvas');
      await expect(map).toBeInViewport();
      const [mapBox, stops] = await Promise.all([map.boundingBox(), detailPane(page).getByRole('list', { name: en['route.stops'] }).boundingBox()]);
      expect(mapBox!.y, 'the map comes before the stops').toBeLessThan(stops!.y);
    });

    test('each trip in the list says where to board, so options compare at a glance (#139)', async ({ page }) => {
      await page.goto(PLAN);
      const cards = listPane(page).getByRole('article');
      await expect(cards.first()).toBeVisible();
      for (const card of await cards.all()) await expect(card).toContainText(new RegExp(fill('plan.board', { stop: '.+' })));
    });

    test('keyboard order runs rail, list, detail', async ({ page, browserName }) => {
      await page.goto(ROUTE);
      await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
      const order = await page.evaluate(() => {
        const [r, l, d] = ['.rail', '.pane-list', '.pane-detail'].map((s) => document.querySelector(s)!);
        return [r.compareDocumentPosition(l), l.compareDocumentPosition(d)].map(
          (p) => (p & Node.DOCUMENT_POSITION_FOLLOWING) > 0,
        );
      });
      expect(order).toEqual([true, true]);

      // WebKit leaves links out of the Tab order unless the user turns that on.
      if (browserName !== 'chromium') return;
      await nav(page).getByRole('link', { name: en['nav.settings'] }).focus();
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('.pane-list'))).toBe(true);
    });
  });
}

const locateFab = (page: Page) => page.getByRole('button', { name: en['nearby.locate'] });

async function scrollListToEnd(page: Page) {
  await page.evaluate(() => {
    const list = document.querySelector('.pane-list')!;
    list.scrollTop = list.scrollHeight;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await settle(page);
}

async function expectBottomRight(page: Page, control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  const box = (await control.boundingBox())!;
  const [width, height] = await page.evaluate(() => [document.documentElement.clientWidth, innerHeight]);
  expect(box.x, 'in the right half of the window').toBeGreaterThan(width / 2);
  expect(box.y, 'in the bottom half of the window').toBeGreaterThan(height / 2);
  const centre = [box.x + box.width / 2, box.y + box.height / 2];
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('button'), centre), 'nothing covers it').toBe(true);
}

async function expectFabFloating(page: Page) {
  const fab = locateFab(page);
  await expect(fab).toHaveCSS('position', 'fixed');
  await expectBottomRight(page, fab);
  const box = (await fab.boundingBox())!;
  const [width, height] = await page.evaluate(() => [document.documentElement.clientWidth, innerHeight]);
  expect(width - box.x - box.width, '24 px from the right edge').toBeCloseTo(24, 0);
  expect(height - box.y - box.height, '24 px from the bottom edge').toBeCloseTo(24, 0);
  const list = (await listPane(page).boundingBox())!;
  expect(box.x, 'beside the list, not after its last card').toBeGreaterThanOrEqual(list.x + list.width);
}

test.describe('desktop Nearby: Locate bottom right, the map pane never blank (#221)', () => {
  test.use({ serviceWorkers: 'block' });
  test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium'));

  for (const viewport of [
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport, ...DESKTOP });

      for (const colorScheme of ['light', 'dark'] as const) {
        test(`${colorScheme}: with the list scrolled to the end, the map stays in view and its Locate sits bottom right`, async ({ page }, testInfo) => {
          await page.emulateMedia({ colorScheme });
          await page.goto('./');
          await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
          await stillMap(detailPane(page));
          await scrollListToEnd(page);
          await expect(detailPane(page).locator('canvas')).toBeInViewport({ ratio: 0.9 });
          await expect(locateFab(page)).toBeHidden();
          await expectBottomRight(page, detailPane(page).getByRole('button', { name: en['map.centre'] }));
          await evidence(page, testInfo, `nearby-scrolled-${viewport.width}-${colorScheme}`);
        });

        test(`${colorScheme}: when the map fails to load, the pane says so and Locate floats bottom right`, async ({ page }, testInfo) => {
          await page.route(/\/map\/style-/, (r) => r.fulfill({ status: 503 }));
          await page.emulateMedia({ colorScheme });
          await page.goto('./');
          await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
          await expect(detailPane(page).getByText(en['pane.noMap'])).toBeVisible();
          await expect(detailPane(page).locator('canvas')).toHaveCount(0);
          await scrollListToEnd(page);
          await expect(detailPane(page).getByText(en['pane.noMap'])).toBeInViewport();
          await expectFabFloating(page);
          await evidence(page, testInfo, `nearby-map-failed-${viewport.width}-${colorScheme}`);
        });
      }
    });
  }

  test.describe('with the map code stale after a deploy', () => {
    test.use({ viewport: { width: 1440, height: 900 }, ...DESKTOP });

    test('the pane says the map is unavailable instead of going blank', async ({ page }) => {
      await page.route(/\/assets\/map-[^/]+\.js$/, (r) => r.fulfill({ status: 404 }));
      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expect(detailPane(page).getByText(en['pane.noMap'])).toBeVisible();
      await expectFabFloating(page);
    });
  });
});

test.describe('tablet 820×1180', () => {
  test.use({ viewport: { width: 820, height: 1180 }, ...DESKTOP });

  test('one centred 720 px column under a full-width top field, bottom nav bar', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    const vw = await page.evaluate(() => document.documentElement.clientWidth);

    const main = (await page.getByRole('main').boundingBox())!;
    expect(main.width).toBe(720);
    expect(main.x).toBeCloseTo((vw - 720) / 2, 0);
    expect((await page.getByRole('banner').boundingBox())!.width).toBeCloseTo(vw, 0);
    expect((await page.getByRole('search').boundingBox())!.width).toBeCloseTo(vw, 0);

    await expect(nav(page).getByRole('link')).toHaveCount(3);
    const bar = (await nav(page).boundingBox())!;
    expect(bar.y + bar.height).toBeCloseTo(1180, 0);
    await expect(listPane(page)).toHaveCount(0);
    await expect(stopCardLink(page.getByRole('main'))).toHaveAttribute('href', /^#\/nearby\?stop=.+$/);
  });
});

test.describe('phone 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('keeps the top bar, the bottom nav bar and one column', async ({ page }) => {
    for (const url of ['./#/nearby', './#/plan', './#/routes', './#/settings']) {
      await page.goto(url);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 }), `${url} keeps its title in the app bar`).toHaveCount(0);
    }
    await page.goto('./');
    await expect(page.getByRole('banner').getByRole('link', { name: en['nav.settings'] })).toBeVisible();
    await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    await expect(nav(page).getByRole('link')).toHaveCount(3);
    const bar = (await nav(page).boundingBox())!;
    expect(bar.width).toBe(390);
    expect(bar.y + bar.height).toBeCloseTo(844, 0);
    await expect(listPane(page)).toHaveCount(0);
    await expect(stopCardLink(page.getByRole('main'))).toHaveAttribute('href', /^#\/nearby\?stop=.+$/);

    await page.goto(ROUTE);
    await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
    await expect(page.getByRole('button', { name: en['action.back'] })).toBeVisible();
    await expect(listPane(page)).toHaveCount(0);
    await expectNoSideScroll(page);

    const navFollowsMain = await page.evaluate(
      () =>
        (document.querySelector('main')!.compareDocumentPosition(document.querySelector('nav')!) &
          Node.DOCUMENT_POSITION_FOLLOWING) >
        0,
    );
    expect(navFollowsMain, 'the bottom nav bar comes after the content in reading order').toBe(true);
  });

  test('the nav keeps focus when it switches tabs', async ({ page, browserName }) => {
    await expectNavKeepsFocus(page, browserName);
  });

  test('search stays a full-screen view with no scrim (#210)', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: en['search.hint'] }).click();
    expect(await searchDialog(page).boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  });

  test('search on Nearby measures from the live fix with storage blocked', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    await page.goto('./');
    await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(KAIKAMBA));
    const result = searchDialog(page)
      .getByRole('region', { name: en['search.stops'] })
      .getByRole('button')
      .filter({ hasText: stopName(KAIKAMBA) })
      .first();
    await expect(result).toContainText(/\d\s?k?m\b/);
  });
});

test.describe('every width', () => {
  test.use(DESKTOP);

  test('no sideways scroll at any width from 320 to 2560 px', async ({ page }) => {
    for (const url of ['./#/nearby', PLAN, ROUTE, './#/settings']) {
      await page.goto(url);
      await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
      for (const width of [320, 390, 600, 820, 1023, 1024, 1280, 1440, 1599, 1600, 1920, 2048, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoSideScroll(page, `${url} at ${width} px`);
      }
    }
  });
});

test.describe('ultrawide 2048×1080 (#208)', () => {
  test.use({ viewport: { width: 2048, height: 1080 }, ...DESKTOP });

  async function expectWidthUsed(...parts: Locator[]) {
    const spans = (await Promise.all(parts.map((p) => p.boundingBox())))
      .map((b) => [b!.x, b!.x + b!.width])
      .sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let end = 0;
    for (const [from, to] of spans) {
      if (to > end) covered += to - Math.max(from, end);
      end = Math.max(end, to);
    }
    expect(2048 - covered, 'no more than a third of the width is empty').toBeLessThanOrEqual(2048 / 3);
  }
  const detail = (page: Page) => detailPane(page).locator(':scope > *').first();
  const paneMap = (page: Page) => detailPane(page).locator('canvas');
  const beside = async (left: Locator, right: Locator) => {
    const [l, r] = await Promise.all([left.boundingBox(), right.boundingBox()]);
    expect(l!.x + l!.width, 'side by side').toBeLessThanOrEqual(r!.x);
    expect(l!.y, 'at the same height').toBeLessThan(r!.y + r!.height);
    expect(r!.y).toBeLessThan(l!.y + l!.height);
  };

  test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium'));

  test('Nearby: a 480 px list beside the map of the stops, with Locate on the map', async ({ page }) => {
    await page.goto('./');
    await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    await expect(paneMap(page)).toBeVisible();
    expect((await listPane(page).boundingBox())!.width).toBe(480);
    await expect(listPane(page).getByRole('button', { name: en['nearby.locate'] })).toHaveCount(0);
    await expect(detailPane(page).getByRole('button', { name: en['map.centre'] })).toBeVisible();
    await expectWidthUsed(rail(page), listPane(page), paneMap(page));
  });

  test('Nearby with a stop: its buses beside its map', async ({ page }) => {
    await page.goto('./');
    await stopCardLink(listPane(page)).click();
    await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
    await expect(paneMap(page)).toBeVisible();
    await beside(busList(detailPane(page)), paneMap(page));
    await expect(detailPane(page).getByRole('button', { name: en['map.centre'] })).toBeVisible();
    await expectWidthUsed(rail(page), listPane(page), detail(page), paneMap(page));
  });

  test('a route: its stops beside its map', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(paneMap(page)).toBeVisible();
    await beside(detailPane(page).getByRole('list', { name: en['route.stops'] }), paneMap(page));
    await expectWidthUsed(rail(page), listPane(page), detail(page), paneMap(page));
  });

  test('offline with no saved map, a route or a stop takes the 640 px column the map would have shared (#208)', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
    await page.goto(ROUTE);
    await expect(detailPane(page).getByRole('list', { name: en['route.stops'] })).toBeVisible();
    await expect(paneMap(page)).toHaveCount(0);
    expect((await detail(page).boundingBox())!.width).toBe(640);
    await expectWidthUsed(rail(page), listPane(page), detail(page));

    await page.goto('./');
    await stopCardLink(listPane(page)).click();
    await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
    await expect(paneMap(page)).toHaveCount(0);
    await expectWidthUsed(rail(page), listPane(page), detail(page));
  });

  test('Plan: the map takes the spare width and the From and To card stays the list width', async ({ page }) => {
    await page.goto(PLAN);
    await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
    await expect(paneMap(page)).toBeVisible();
    await beside(detail(page), paneMap(page));
    expect((await planEnd(page, 'plan.from').boundingBox())!.width).toBeLessThanOrEqual(480);
    await expectWidthUsed(rail(page), listPane(page), detail(page), paneMap(page));
  });

  test('with nothing chosen, the detail pane is a placeholder as wide as the pane (#208)', async ({ page }) => {
    for (const [url, key] of [
      ['./#/routes', 'pane.route'],
      ['./#/plan', 'pane.trip'],
    ] as const) {
      await page.goto(url);
      const empty = detailPane(page).getByText(en[key]);
      await expect(empty).toBeVisible();
      await expectWidthUsed(rail(page), listPane(page), empty);
    }

    await failGeolocation(page, 1);
    await page.goto('./');
    await expect(listPane(page).getByRole('region', { name: en['location.offTitle'] })).toBeVisible();
    await expectWidthUsed(rail(page), listPane(page), detailPane(page).getByText(en['pane.stop']));
  });

  test('focus reaches a route or a trip before its map, the way they read (#208)', async ({ page }) => {
    const mapIsLast = () =>
      detailPane(page).evaluate((pane) => {
        const inMap = [...pane.querySelectorAll('a[href], button, [tabindex]:not([tabindex="-1"])')].map((el) => !!el.closest('.map-inline'));
        return inMap.includes(true) && inMap.indexOf(true) > inMap.lastIndexOf(false);
      });

    await page.goto(ROUTE);
    await expect(paneMap(page)).toBeVisible();
    expect(await mapIsLast(), 'the route').toBe(true);

    await page.goto(PLAN);
    await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
    await expect(paneMap(page)).toBeVisible();
    expect(await mapIsLast(), 'the trip').toBe(true);
  });

  test('Settings: two columns of cards, centred', async ({ page }) => {
    await page.goto('./#/settings');
    await beside(settingsGroup(page, 'settings.display'), settingsGroup(page, 'settings.yourData'));
    await expectWidthUsed(rail(page), page.locator('main .settings'));
  });

  test("Plan: the ride's stops fill the column under the chosen trip, beside the map (#213)", async ({ page }) => {
    await page.goto(PLAN);
    await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
    await expect(paneMap(page)).toBeVisible();
    const [card, stops] = await Promise.all([detail(page).boundingBox(), rideStops(page).boundingBox()]);
    expect(stops!.y, 'the stops come under the trip card').toBeGreaterThan(card!.y + card!.height);
    expect(stops!.x).toBe(card!.x);
    expect(stops!.width).toBe(card!.width);
    await beside(rideStops(page), paneMap(page));
  });

  test('type steps up a size beside the list: body text 16 px, stop and route names title-medium (#213)', async ({ page }) => {
    await page.goto(ROUTE);
    const font = (l: Locator) => l.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight]);
    await expect(listPane(page).locator('.list-item-supporting').first()).toBeVisible();
    expect(await font(listPane(page).locator('.list-note').first())).toEqual(['16px', '400']);
    expect(await font(listPane(page).locator('.list-item-supporting').first())).toEqual(['16px', '400']);
    expect(await font(listPane(page).locator('.route-list .list-item-text').first())).toEqual(['16px', '500']);
    expect(await font(detailPane(page).locator('.stops .list-item-text').first())).toEqual(['16px', '500']);
  });
});

test.describe('evidence screenshots', () => {
  test.use(DESKTOP);

  test('desktop Nearby with approximate stops, light and dark (#250)', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken once, in Chromium');
    const approx = net.stops.find((s) => s.approx)!;
    await context.setGeolocation({ latitude: approx.lat, longitude: approx.lon });
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./#/nearby');
      await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).not.toHaveCount(0);
      await stillMap(detailPane(page));
      await page.mouse.move(0, 0);
      await evidence(page, testInfo, `nearby-approximate-${colorScheme}`);
    }
  });

  for (const [size, viewport] of [
    ['desktop-1024', { width: 1024, height: 768 }],
    ['desktop-1440', { width: 1440, height: 900 }],
    ['desktop-2048', { width: 2048, height: 1080 }],
    ['tablet', { width: 820, height: 1180 }],
  ] as const) {
    test(`Nearby, Plan, Routes and Settings at ${size}, light and dark`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken once, in Chromium');
      test.slow();
      const wide = size !== 'tablet';
      const shot = async (name: string) => {
        await page.mouse.move(0, 0);
        await evidence(page, testInfo, `${size}-${name}`);
      };
      await page.setViewportSize(viewport);

      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });

        await page.goto('./#/nearby');
        await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
        await expect(page.getByText(en['locating'])).toHaveCount(0);
        if (wide) await stillMap(detailPane(page));
        await shot(`nearby-${colorScheme}`);

        if (wide) {
          await listPane(page).getByRole('link').filter({ has: page.getByRole('heading', { level: 2 }) }).nth(1).focus();
          await stillMap(detailPane(page));
          await evidence(page, testInfo, `${size}-nearby-lit-${colorScheme}`);
        }

        if (wide) {
          await stopCardLink(listPane(page)).click();
          await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
          await stillMap(detailPane(page));
          await shot(`nearby-stop-${colorScheme}`);

          await page.evaluate((r) => localStorage.setItem('mb:v1:recents', JSON.stringify(r)), SEARCH_RECENTS);
          await rail(page).getByRole('button', { name: en['search.hint'] }).click();
          const input = searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
          const stops = searchDialog(page).getByRole('region', { name: en['search.stops'] }).getByRole('button').first();
          await expect(searchDialog(page).getByRole('region', { name: en['search.recent'] })).toBeVisible();
          await shot(`search-empty-${colorScheme}`);
          await input.fill('kan');
          await expect(stops).toBeVisible();
          await shot(`search-typing-${colorScheme}`);
          await input.fill('kankanady');
          await expect(stops).toContainText('Kankanady');
          await page.keyboard.press('ArrowDown');
          await expect(stops).toBeFocused();
          await shot(`search-results-${colorScheme}`);
          await input.fill('zqxjv');
          await expect(searchDialog(page).getByText(en['search.none'])).toBeVisible();
          await shot(`search-none-${colorScheme}`);
          await page.keyboard.press('Escape');
          await expect(searchDialog(page)).toHaveCount(0);
          await page.evaluate(() => localStorage.removeItem('mb:v1:recents'));
        }

        await page.goto(PLAN);
        const first = page.getByRole('main').getByRole('article').first();
        await expect(first).toBeVisible();
        if (wide) {
          await first.getByRole('link', { name: TRIP_LINK }).click();
          await expect(detailPane(page).getByRole('button', { name: en['trip.start'] })).toBeVisible();
          await stillMap(detailPane(page));
        }
        await shot(`plan-${colorScheme}`);

        if (wide) {
          await page.goto('./#/routes');
          await page.getByRole('searchbox', { name: en['routes.search'] }).fill('45C');
          await plateLink(listPane(page), '45C').click();
        } else {
          await page.goto(ROUTE);
        }
        await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toHaveText(
          `${stopName(route.from)} → ${stopName(route.to)}`,
        );
        if (wide) await stillMap(detailPane(page));
        await shot(`routes-${colorScheme}`);

        if (wide) {
          await page.goto(ROUTE);
          await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
          await stillMap(detailPane(page));
          await shot(`route-link-${colorScheme}`);
        }

        await page.goto('./#/settings');
        await expect(page.getByRole('radio', { name: 'English' })).toBeVisible();
        await shot(`settings-${colorScheme}`);
      }
    });
  }
});
