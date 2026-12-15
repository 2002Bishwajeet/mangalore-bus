import { expect, test } from '@playwright/test';
import { awaitFix, coords, en, evidence, fill, fixStrings, KAIKAMBA, openFixSheet, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

test.describe('Mark this stop', () => {
  test.use({ geolocation: { ...STATE_BANK_BUS_STAND, accuracy: 12 }, permissions: ['geolocation'] });

  test("Fix this stop → I'm at the stop now asks for the bus and its direction, then the location, only on a tap", async ({ page, context }, testInfo) => {
    const sheet = await openFixSheet(page);
    await expect(sheet.getByRole('group', { name: en['mark.bus'] })).toHaveCount(0);

    await sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true }).click();
    await awaitFix(sheet, context);

    const buses = sheet.getByRole('group', { name: en['mark.bus'] });
    await expect(buses.getByRole('radio')).toHaveCount(8);
    await buses.locator('.filter-chip').first().click();
    const toward = sheet.getByRole('group', { name: en['mark.toward'] });
    await expect(toward.getByRole('radio')).not.toHaveCount(0);
    await toward.locator('.filter-chip').first().click();
    await expect(toward.getByRole('radio').first()).toBeChecked();
    await expect(sheet.getByRole('button', { name: en['here.send'] })).toBeVisible();

    if (testInfo.project.name !== 'android-chromium') return;
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await evidence(page, testInfo, `mark-stop-${colorScheme}`);
    }
  });

  test('far from the stop, it says how far and offers the stop the rider is at, or to send anyway (#319)', async ({ page, context }, testInfo) => {
    const sheet = await openFixSheet(page);
    await sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true }).click();
    await awaitFix(sheet, context);
    await context.setGeolocation({ ...coords(KAIKAMBA), accuracy: 12 });

    await expect(sheet.getByRole('status').filter({ hasText: stopName(STATE_BANK) })).toBeVisible();
    await expect(sheet.getByRole('button', { name: en['here.send'] })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: fill('here.instead', { stop: stopName(KAIKAMBA) }) })).toBeVisible();
    const anyway = sheet.getByRole('button', { name: fill('here.farAnyway', { stop: stopName(STATE_BANK) }) });
    await expect(anyway).toBeVisible();

    if (testInfo.project.name !== 'android-chromium') return;
    await page.emulateMedia({ colorScheme: 'light' });
    await anyway.evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
    await evidence(page, testInfo, 'mark-stop-far-light');
  });
});
