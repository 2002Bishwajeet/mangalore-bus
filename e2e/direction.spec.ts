import { expect, test } from '@playwright/test';
import { plan } from '../src/routing/plan';
import { rides } from '../src/trip';
import { cards, coords, DESKTOP, detailPane, en, evidenceBoth, fill, net, planUrl, prefix, STATE_BANK, stopCardLink, stopName } from './helpers';

const JUNCTION = 'kankanady';
const [ride] = rides(plan(net, { stopId: JUNCTION }, { stopId: STATE_BANK })[0]);
const next = stopName(ride.stopIds[1]);

test('the plan names where the bus is going, its next stop and the side to wait on (#297)', async ({ page }, testInfo) => {
  expect(net.routes.find((r) => r.id === ride.routeId)!.from, 'the bus runs back toward State Bank').toBe(STATE_BANK);
  await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));
  await page.goto(planUrl(JUNCTION, STATE_BANK));
  const first = cards(page).first();
  await expect(first).toContainText(fill('plan.board', { stop: stopName(JUNCTION) }));
  await expect(first.getByText(prefix('plan.heading')).first()).toHaveText(fill('plan.heading', { to: stopName(STATE_BANK), next }));
  await expect(first.getByText(fill('plan.side', { stop: next }))).toBeVisible();
  if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'direction-plan-phone');
});

test.describe('phone at Kankanady', () => {
  test.use({ geolocation: coords(JUNCTION), permissions: ['geolocation'] });

  test('the stop card opens the stop screen, its buses grouped by the way they go (#301)', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));
    await page.goto('./');
    const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(JUNCTION) }).first();
    await stopCardLink(card).click();
    await expect(page).toHaveURL(new RegExp(`#/nearby\\?stop=${JUNCTION}$`));
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2 })).toHaveText(stopName(JUNCTION));
    expect(await main.getByRole('heading', { level: 3, name: prefix('nearby.toward') }).count()).toBeGreaterThan(1);
    const toFalnir = main.getByRole('list', { name: new RegExp(`^${fill('nearby.toward', { stop: stopName('falnir') })}`) });
    await expect(toFalnir.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+$/);
    await expect(main.getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
    if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'direction-stop-phone');

    await page.getByRole('button', { name: en['action.back'] }).click();
    await expect(page).toHaveURL(/#\/nearby$/);
    await expect(card).toBeVisible();
  });
});

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('the stop screen groups its buses by the way they go (#297)', async ({ page }, testInfo) => {
    await page.goto(`./#/nearby?stop=${JUNCTION}`);
    const pane = detailPane(page);
    await expect(pane.getByRole('heading', { level: 2 })).toHaveText(stopName(JUNCTION));
    const groups = pane.getByRole('heading', { level: 3, name: prefix('nearby.toward') });
    expect(await groups.count()).toBeGreaterThan(1);
    const toFalnir = pane.getByRole('list', { name: new RegExp(`^${fill('nearby.toward', { stop: stopName('falnir') })}`) });
    await expect(toFalnir.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+$/);
    if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'direction-stop-desktop');
  });
});
