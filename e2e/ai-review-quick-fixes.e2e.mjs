import { test, expect } from '@playwright/test';
import { startFieldReviewServer } from './field-review-server.mjs';

let server;
test.beforeAll(async () => {
  test.setTimeout(120000);
  server = await startFieldReviewServer({ quickFixes: true });
  // The legacy schema defaults view-all on; this journey starts with an
  // explicitly own-only uploader and later checks a separate view-all uploader.
  await server.db.verifiedNumber.update({ where: { id: 2 }, data: { viewAllWarehouseEntries: false } });
  const { warehouseData, ...form } = server.fixtures.completePptForm();
  const common = { ...form, zone: 'West', city: 'Bhiwandi', state: 'Maharashtra',
    handoverDate: new Date(form.handoverDate), micromarket: ['Bhiwandi North'],
    createdAt: new Date('2026-12-09T00:00:00Z'), uploadedBy: 'employee@wareongo.com',
    clearHeightFt: '30 feet', builtup_area: '10000 sq ft', carpet_area: '9000 sq ft' };
  await server.db.warehouse.update({ where: { id: 4821 }, data: { ...common, WarehouseData: { update: { ...warehouseData, powerKva: '5' } } } });
  for (const id of [4822, 4823, 4824]) await server.db.warehouse.create({ data: { ...common, id,
    uploadedBy: id === 4822 ? 'editor@wareongo.com' : common.uploadedBy,
    contactPerson: id === 4822 ? 'Saffron Logistics' : 'Fixture owner',
    warehouseType: id === 4823 ? 'RCC' : 'PEB',
    WarehouseData: { create: { ...warehouseData, powerKva: '5' } } } });
});
test.afterAll(async () => { await server?.close(); });
const card = (page, id) => page.locator('.simple-warehouse-card').filter({ has: page.getByRole('button', { name: `Copy warehouse ID ${id}`, exact: true }) });
async function option(page, name, text) {
  await page.getByRole('combobox', { name, exact: true }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(text, { exact: true }).click();
  await page.keyboard.press('Escape');
}
test('admin dashboard, bulk sending, queue resolution and employee visibility work together', async ({ page, browser }) => {
  test.setTimeout(180000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === server.url ? route.continue() : route.abort());
  // Edit after the dashboard has loaded its details but before its separate
  // status request. The Reviewed action must use the displayed snapshot.
  let raced = false;
  await page.route('**/warehouse-summaries?*', async route => {
    if (!raced) {
      raced = true;
      await server.db.warehouseData.update({ where: { warehouseId: 4821 }, data: { powerKva: '250' } });
    }
    await route.continue();
  });
  await page.goto(server.url + '/dashboard-reference?role=admin');
  await expect(card(page, 4821)).toBeVisible();
  await expect(card(page, 4823).getByRole('switch', { name: 'AI review WH4823' })).toBeDisabled();
  await expect(card(page, 4823)).toContainText('Not PEB, outside AI review for now');

  await card(page, 4821).getByRole('button', { name: 'Reviewed', exact: true }).click();
  await page.getByRole('button', { name: 'Mark Reviewed', exact: true }).click();
  await expect(page.getByText('The warehouse changed. Refresh and check its details before marking Reviewed.', { exact: true })).toBeVisible();
  expect(await server.db.$queryRaw`SELECT "warehouseId" FROM "WarehouseReviewStamp" WHERE "warehouseId"=4821 AND "invalidatedAt" IS NULL`).toEqual([]);
  await page.reload();
  await card(page, 4821).getByRole('button', { name: 'Reviewed', exact: true }).click();
  await page.getByRole('button', { name: 'Mark Reviewed', exact: true }).click();
  await expect(card(page, 4821)).toContainText('Reviewed ·');
  await option(page, 'Reviewed status', 'Reviewed');
  await expect(page.locator('.simple-warehouse-card')).toHaveCount(1);
  await server.db.warehouse.update({ where: { id: 4821 }, data: { ratePerSqft: '26' } });
  await page.reload();
  await expect(card(page, 4821).getByRole('button', { name: 'Reviewed', exact: true })).toBeEnabled();
  await expect(card(page, 4821)).not.toContainText('Reviewed ·');

  await card(page, 4821).getByRole('switch', { name: 'AI review WH4821' }).click();
  const sent = page.getByRole('dialog', { name: 'AI review send · WH4821' });
  await expect(sent).toContainText('1 sent · 0 not sent');
  await sent.getByRole('button', { name: 'Done' }).click();
  await expect(card(page, 4821).getByRole('button', { name: /Pending review · \d+ flags/ })).toBeVisible();

  const employeeContext = await browser.newContext();
  const employee = await employeeContext.newPage();
  employee.on('pageerror', error => errors.push(error.message));
  await employee.route('**/*', route => new URL(route.request().url()).origin === server.url ? route.continue() : route.abort());
  await employee.goto(server.url + '/dashboard-reference?role=employee');
  await expect(card(employee, 4821)).toBeVisible();
  await expect(employee.getByRole('switch', { name: /AI review WH/ })).toHaveCount(0);
  await expect(employee.getByText(/AI review:/)).toHaveCount(0);

  await card(page, 4821).getByRole('button', { name: /Pending review · \d+ flags/ }).click();
  const review = page.locator('.warehouse-details-modal');
  await review.getByRole('textbox', { name: /^Review comment for/ }).first().fill('Checked from the main dashboard; employee to reconfirm.');
  await review.getByRole('button', { name: 'Review flags', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Confirm flags for warehouse #4821' });
  await expect(confirmation).toContainText('Checked from the main dashboard; employee to reconfirm.');
  await confirmation.getByRole('button', { name: 'Confirm & flag for review' }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(review).toContainText('Assigned to the employee review queue.');
  await review.getByRole('button', { name: 'Close modal' }).click();
  await expect(card(page, 4821)).toContainText('Assigned to employee');
  await employee.reload();
  await expect(card(employee, 4821)).toContainText('AI review: Assigned to employee');
  await expect(card(employee, 4822)).toHaveCount(0);

  await page.getByRole('button', { name: 'Bulk send to AI review', exact: true }).click();
  const bulk = page.getByRole('dialog', { name: 'Bulk send to AI review' });
  await bulk.getByRole('combobox', { name: 'Entered by', exact: true }).click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle('Arjun Rao (employee@wareongo.com)', { exact: true }).click();
  await page.keyboard.press('Escape');
  await bulk.getByLabel('Entered from', { exact: true }).fill('2026-12-09');
  await bulk.getByLabel('Entered to', { exact: true }).fill('2026-12-09');
  await bulk.getByRole('button', { name: 'Preview count' }).click();
  await expect(bulk).toContainText('Send 1 of 3 matching warehouses to AI review?');
  await bulk.getByRole('button', { name: 'Send 1 warehouses' }).click();
  await expect(bulk).toContainText('1 sent · 2 not sent');
  await bulk.getByRole('button', { name: 'Done' }).click();

  await page.goto(server.url + '/field-reviews?stage=ai');
  await page.getByRole('button', { name: 'Run QA', exact: true }).click();
  const run = page.getByRole('dialog', { name: 'Run warehouse QA' });
  await expect(run.getByLabel('Warehouse IDs', { exact: true })).toHaveValue('');
  await run.getByLabel('Upload warehouse IDs').setInputFiles({ name: 'warehouses.csv', mimeType: 'text/csv', buffer: Buffer.from('Warehouse ID\n4821\n4822\n4823\n9999\n') });
  await expect(run).toContainText('4 unique warehouse IDs found');
  await run.getByRole('button', { name: 'Run QA', exact: true }).click();
  await expect(run).toContainText('1 sent · 3 not sent');
  await run.getByText('ID not found (1)', { exact: true }).click();
  await expect(run).toContainText('WH9999');
  await run.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('checkbox', { name: 'Select WH4822' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select WH4824' })).toBeVisible();
  await option(page, 'Sent for review by', 'admin@wareongo.com');
  await expect(page.getByRole('checkbox', { name: 'Select WH4822' })).toBeVisible();
  await option(page, 'Sort reviews', 'Most flags');
  await page.getByRole('checkbox', { name: 'Select WH4822' }).check();
  await page.getByRole('checkbox', { name: 'Select WH4824' }).check();
  await page.getByRole('button', { name: 'Approve selected' }).click();
  const approve = page.getByRole('dialog', { name: 'Approve 2 reviews?' });
  await approve.getByLabel('Bulk review comment').fill('Checked both warehouse reviews.');
  await approve.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(approve).not.toBeVisible();
  await option(page, 'Review stage', 'Approved for assignment (2)');
  await page.getByRole('checkbox', { name: 'Select WH4822' }).check();
  await page.getByRole('checkbox', { name: 'Select WH4824' }).check();
  await page.getByRole('button', { name: 'Dismiss selected' }).click();
  const dismiss = page.getByRole('dialog', { name: 'Dismiss 2 reviews?' });
  await dismiss.getByRole('combobox', { name: 'Bulk dismissal reason' }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle('Not actionable', { exact: true }).click();
  await dismiss.getByLabel('Bulk review comment').fill('Resolved with the owners during this review.');
  await dismiss.getByRole('button', { name: 'Confirm dismissal' }).click();
  await expect(dismiss).not.toBeVisible();
  await option(page, 'Review stage', 'Dismissed (2)');
  await page.getByRole('textbox', { name: 'Search AI flags' }).fill('Saffron');
  await expect(page.locator('.simple-warehouse-card')).toHaveCount(1);
  await expect(card(page, 4822)).toBeVisible();
  await expect(card(page, 4822)).toContainText('Entered by: editor@wareongo.com');
  await employee.goto(server.url + '/dashboard-reference?role=editor');
  await expect(card(employee, 4822)).toContainText('AI review: Dismissed');
  await expect(card(employee, 4824)).toBeVisible();
  await expect(card(employee, 4824)).not.toContainText('AI review:');
  await expect(employee.getByRole('switch', { name: /AI review WH/ })).toHaveCount(0);
  await employeeContext.close();
  await page.bringToFront();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath('desktop-review-queue.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Toggle navigation menu' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath('mobile-review-queue.png'), fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});
