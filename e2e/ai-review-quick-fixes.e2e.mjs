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
async function checkReviewActions(page, width, id) {
  const warehouse = card(page, id);
  const excluded = id === 4823;
  const send = container => container.getByRole('button', { name: 'Send to AI review', exact: true });
  if (excluded) {
    await expect(send(warehouse)).toBeDisabled();
    await expect(send(warehouse)).toHaveAccessibleDescription('Outside QA scope');
    await expect(send(warehouse).getByText('Outside QA scope')).toBeVisible();
    await warehouse.screenshot({ path: test.info().outputPath(`excluded-card-${width}.png`), animations: 'disabled' });
  } else {
    await expect(send(warehouse)).toBeEnabled();
  }
  await warehouse.getByRole('button', { name: /View$/ }).click();
  const modal = page.locator('.warehouse-details-modal');
  const toolbar = modal.getByRole('group', { name: 'Warehouse review actions' });
  const flag = toolbar.getByRole('button', { name: 'Flag for review (beta)' });
  await expect(flag).toBeEnabled();
  if (excluded) {
    await expect(send(toolbar)).toBeDisabled();
    await expect(send(toolbar).getByText('Outside QA scope')).toBeVisible();
  } else {
    await expect(send(toolbar)).toBeEnabled();
  }
  const filename = `${excluded ? 'excluded' : 'eligible'}-toolbar-${width}.png`;
  await toolbar.screenshot({ path: test.info().outputPath(filename), animations: 'disabled' });
  const outer = await toolbar.boundingBox();
  const left = await flag.boundingBox();
  const right = await send(toolbar).boundingBox();
  const inset = width < 768 ? 16 : 24;
  expect(left.x - outer.x).toBeCloseTo(inset);
  expect(right.y).toBeCloseTo(left.y);
  expect(right.height).toBeCloseTo(left.height);
  expect(right.height).toBeGreaterThanOrEqual(44);
  expect(right.x - (left.x + left.width)).toBeGreaterThanOrEqual(8);
  expect(right.x + right.width).toBeLessThanOrEqual(outer.x + outer.width - inset + 1);
  expect(await toolbar.evaluate(el => [el, ...el.querySelectorAll('button')].every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
  await modal.getByRole('button', { name: 'Close modal' }).click();
  await expect(modal).not.toBeVisible();
}
async function markReviewed(page, id) {
  await card(page, id).getByRole('switch', { name: `Warehouse ${id} reviewed status` }).click();
  await page.getByRole('button', { name: 'Mark as reviewed', exact: true }).click();
}
async function option(page, name, text) {
  const filtersButton = page.getByRole('button', { name: 'Filters', exact: true });
  if (await filtersButton.getAttribute('aria-expanded') !== 'true') await filtersButton.click();
  await page.getByRole('combobox', { name, exact: true }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(text, { exact: true }).click();
  await page.keyboard.press('Escape');
}
async function checkStickySelection(page, width) {
  await page.setViewportSize({ width, height: 844 });
  const toolbar = page.locator('.aiq-stage .fr-queue-actions');
  if (width < 768) {
    await expect(page.getByRole('button', { name: 'Toggle navigation menu' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Review stats' })).toHaveText('Stats');
    const filter = await toolbar.getByRole('button', { name: 'Filters' }).boundingBox();
    const stats = await toolbar.getByRole('button', { name: 'Review stats' }).boundingBox();
    expect(Math.abs(filter.y - stats.y)).toBeLessThan(2);
  }
  const actions = page.getByRole('group', { name: 'Selected reviews' });
  await expect(actions.getByRole('status')).toHaveText('2 selected');
  const positions = [];
  const start = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - 520);
  for (const top of [start, start + 260]) {
    await page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), top);
    await expect(actions).toBeInViewport({ ratio: 1 });
    positions.push(await actions.evaluate(element => ({
      scroll: scrollY, bottom: innerHeight - element.getBoundingClientRect().bottom,
      fits: document.documentElement.scrollWidth <= innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1,
    })));
  }
  expect(positions[1].scroll - positions[0].scroll).toBeGreaterThan(150);
  expect(Math.abs(positions[1].bottom - positions[0].bottom)).toBeLessThan(2);
  expect(positions.every(position => position.fits && position.bottom >= 0 && position.bottom < 48)).toBe(true);
  for (const action of ['Approve selected', 'Dismiss selected', 'Clear selection']) {
    const button = actions.getByRole('button', { name: action });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: test.info().outputPath(`review-selection-${width}.png`), animations: 'disabled' });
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
  await expect(page.getByRole('combobox', { name: 'Entered by' })).toHaveCount(0);
  await checkReviewActions(page, 1280, 4821);
  await checkReviewActions(page, 1280, 4823);
  await expect(page.getByRole('switch', { name: /AI review WH/ })).toHaveCount(0);

  await markReviewed(page, 4821);
  await expect(page.getByText('The warehouse changed. Refresh and check its details before marking Reviewed.', { exact: true })).toBeVisible();
  expect(await server.db.$queryRaw`SELECT "warehouseId" FROM "WarehouseReviewStamp" WHERE "warehouseId"=4821 AND "invalidatedAt" IS NULL`).toEqual([]);
  await page.reload();
  await markReviewed(page, 4821);
  const reviewedChip = card(page, 4821).locator('.simple-warehouse-card__statuses').getByRole('switch', { name: 'Warehouse 4821 reviewed status' });
  await expect(reviewedChip).toBeChecked();
  // The fixture JWT contains an email only, so the audit uses that identity.
  await expect(reviewedChip).toHaveAttribute('title', /Reviewed by admin@wareongo\.com/);
  await card(page, 4821).screenshot({ path: test.info().outputPath('desktop-reviewed-chip.png'), animations: 'disabled' });
  const beforeClear = await server.db.warehouse.findUnique({ where: { id: 4821 } });
  await reviewedChip.press('Enter');
  const clearReview = page.getByRole('dialog', { name: 'Mark WH4821 not reviewed?' });
  await expect(clearReview).toContainText('audit history');
  await clearReview.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(reviewedChip).toBeChecked();
  await reviewedChip.click();
  await clearReview.getByRole('button', { name: 'Mark not reviewed', exact: true }).click();
  await expect(reviewedChip).not.toBeChecked();
  await expect(reviewedChip).toBeEnabled();
  expect(await server.db.warehouse.findUnique({ where: { id: 4821 } })).toEqual(beforeClear);
  expect(await server.db.$queryRaw`SELECT count(*)::int AS n FROM "WarehouseReviewStampEvent" WHERE "warehouseId"=4821`).toEqual([{ n: 1 }]);
  expect(await server.db.auditLog.count({ where: { action: 'REVIEW_STAMP_CLEARED', entityId: '4821' } })).toBe(1);
  await markReviewed(page, 4821);
  await expect(reviewedChip).toBeChecked();
  await option(page, 'Reviewed status', 'Reviewed');
  await expect(page.locator('.simple-warehouse-card')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('dashboard-review-filters.png'), fullPage: true, animations: 'disabled' });
  await server.db.warehouse.update({ where: { id: 4821 }, data: { ratePerSqft: '26' } });
  await page.reload();
  await expect(reviewedChip).toBeEnabled();
  await expect(reviewedChip).not.toBeChecked();
  await card(page, 4821).screenshot({ path: test.info().outputPath('desktop-review-card.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Toggle navigation menu' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const mobileSend = card(page, 4821).getByRole('button', { name: 'Send to AI review', exact: true });
  await expect(mobileSend).toBeVisible();
  await expect.poll(async () => (await mobileSend.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await reviewedChip.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await card(page, 4821).screenshot({ path: test.info().outputPath('mobile-review-card.png'), animations: 'disabled' });
  await checkReviewActions(page, 390, 4821);
  await checkReviewActions(page, 390, 4823);
  await page.setViewportSize({ width: 1280, height: 900 });

  await card(page, 4821).getByRole('button', { name: 'Send to AI review', exact: true }).click();
  const sent = page.getByRole('dialog', { name: 'AI review send · WH4821' });
  await expect(sent).toContainText('1 sent · 0 not sent');
  await sent.getByRole('button', { name: 'Done' }).click();
  await expect(card(page, 4821).getByRole('button', { name: 'Review findings', exact: true })).toBeVisible();
  await expect(card(page, 4821)).toContainText('Pending review');
  await card(page, 4821).screenshot({ path: test.info().outputPath('desktop-review-findings.png'), animations: 'disabled' });

  const employeeContext = await browser.newContext();
  const employee = await employeeContext.newPage();
  const employeeAiReads = [];
  employee.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/ai-qa/')) employeeAiReads.push(request.url());
  });
  employee.on('pageerror', error => errors.push(error.message));
  await employee.route('**/*', route => new URL(route.request().url()).origin === server.url ? route.continue() : route.abort());
  await employee.goto(server.url + '/dashboard-reference?role=employee');
  await expect(card(employee, 4821)).toBeVisible();
  await expect(employee.getByRole('button', { name: /^(Send to AI review|Review findings|More review actions for WH\d+)$/ })).toHaveCount(0);
  await expect(employee.getByRole('switch', { name: /reviewed status/ })).toHaveCount(0);
  await expect(employee.getByText(/AI review:/)).toHaveCount(0);

  await card(page, 4821).getByRole('button', { name: 'Review findings', exact: true }).click();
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
  await expect(card(employee, 4821)).not.toContainText('AI review:');
  await expect(employee.locator('.reviewed-chip')).toHaveCount(0);
  await employee.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(employee.getByRole('combobox', { name: 'Entered by' })).toHaveCount(0);
  await expect(card(employee, 4822)).toHaveCount(0);
  await expect(card(employee, 4821).getByRole('link', { name: /Flagged for review/ })).toBeVisible();
  await employee.goto(server.url + '/field-reviews?stage=ai');
  await expect(employee.getByText('Assigned to me', { exact: true })).toBeVisible();
  await employee.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(employee.getByRole('group', { name: 'Review filters' })).toHaveCount(0);
  await expect(employee.getByRole('region', { name: 'AI flags stage' })).toHaveCount(0);

  const reviewerContext = await browser.newContext();
  const reviewer = await reviewerContext.newPage();
  reviewer.on('pageerror', error => errors.push(error.message));
  await reviewer.route('**/*', route => new URL(route.request().url()).origin === server.url ? route.continue() : route.abort());
  await reviewer.goto(server.url + '/dashboard-reference?role=reviewer');
  await expect(card(reviewer, 4821)).toBeVisible();
  await expect(reviewer.getByRole('combobox', { name: 'Entered by' })).toHaveCount(0);
  const reviewerOptions = reviewer.waitForResponse(response => response.url().endsWith('/ai-qa/options'));
  const reviewerCounts = reviewer.waitForResponse(response => response.url().includes('/ai-qa/stage-counts'));
  await reviewer.getByRole('button', { name: 'Filters', exact: true }).click();
  expect((await reviewerOptions).status()).toBe(200);
  expect((await reviewerCounts).status()).toBe(200);
  await expect(reviewer.getByRole('region', { name: 'Warehouse filters' }).getByRole('combobox', { name: 'Entered by' })).toBeVisible();
  await expect(reviewer.getByRole('button', { name: 'Bulk send to AI review', exact: true })).toHaveCount(0);
  await reviewerContext.close();

  const lookup = Promise.withResolvers();
  await page.route('**/ai-qa/options', async route => {
    await lookup.promise;
    await route.continue();
  }, { times: 1 });
  await page.getByRole('button', { name: 'Bulk send to AI review', exact: true }).click();
  const bulk = page.getByRole('dialog', { name: 'Bulk send to AI review' });
  const enteredBy = bulk.getByRole('combobox', { name: 'Entered by', exact: true });
  try {
    const picker = bulk.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: 'Entered by', exact: true }) });
    await picker.hover();
    // Click the icon's actual screen position to catch a spinner swallowing the click.
    const { x, y, width, height } = await picker.locator('.ant-select-arrow').boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(page.getByText('Loading employees…', { exact: true })).toBeVisible();
    await enteredBy.fill('arjun');
  } finally {
    lookup.resolve();
  }
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle('Arjun Rao (employee@wareongo.com)', { exact: true }).click();
  await page.keyboard.press('Escape');
  await bulk.getByLabel('Entered from', { exact: true }).fill('2026-12-09');
  await bulk.getByLabel('Entered to', { exact: true }).fill('2026-12-09');
  await bulk.getByRole('button', { name: 'Preview count' }).click();
  await expect(bulk).toContainText('1 of 3 warehouses ready');
  await bulk.screenshot({ path: test.info().outputPath('bulk-ready.png'), animations: 'disabled' });
  await bulk.getByRole('button', { name: 'Send 1 warehouse', exact: true }).click();
  await expect(bulk).toContainText('1 sent · 2 not sent');
  await bulk.getByRole('button', { name: 'Done' }).click();

  await page.goto(server.url + '/field-reviews?stage=employee');
  await expect(page.getByRole('combobox', { name: 'Review stage' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Warehouse filters' }).getByRole('combobox', { name: 'Review stage' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('manual-review-filters.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Review stage' })).toHaveCount(0);

  await page.goto(server.url + '/field-reviews?stage=ai');
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Review stage' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Refresh|Run QA|Bulk send/ })).toHaveCount(0);
  const sendMenu = page.getByRole('button', { name: 'Send to AI review', exact: true });
  await sendMenu.click();
  await page.getByRole('menuitem', { name: 'Select by filters' }).click();
  await expect(bulk.getByRole('button', { name: 'Preview count' })).toBeVisible();
  await bulk.getByLabel('Entered to', { exact: true }).fill('2026-12-08');
  await bulk.getByRole('button', { name: 'Preview count' }).click();
  await expect(bulk).toContainText('No warehouses match these filters');
  await expect(bulk.getByRole('button', { name: /^Send / })).toHaveCount(0);
  await bulk.screenshot({ path: test.info().outputPath('bulk-no-matches.png'), animations: 'disabled' });
  await bulk.getByRole('button', { name: 'Clear filters' }).click();
  await expect(bulk.getByLabel('Entered to', { exact: true })).toHaveValue('');
  await expect(bulk.getByText('No warehouses match these filters')).toHaveCount(0);
  await enteredBy.click();
  await enteredBy.fill('editor@wareongo.com');
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: 'editor@wareongo.com' }).click();
  await page.keyboard.press('Escape');
  await bulk.getByRole('button', { name: 'Preview count' }).click();
  await expect(bulk).toContainText('1 warehouse ready');
  await expect(bulk).toContainText('WH4822');
  await bulk.getByRole('button', { name: 'Cancel' }).click();
  await expect(bulk).not.toBeVisible();
  await sendMenu.press('Enter');
  const chooseIds = page.getByRole('menuitem', { name: 'Enter IDs or upload a file' });
  await expect(chooseIds).toBeEnabled();
  await expect(chooseIds).toBeInViewport({ ratio: 1 });
  await chooseIds.hover();
  await page.screenshot({ path: test.info().outputPath('send-to-ai-review.png'), animations: 'disabled' });
  await chooseIds.click();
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
  await expect(page.getByRole('region', { name: 'Warehouse filters' }).getByRole('combobox', { name: 'Review stage' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('ai-review-filters.png'), fullPage: true, animations: 'disabled' });
  await expect(page.getByRole('checkbox', { name: 'Select WH4822' })).toBeVisible();
  await option(page, 'Sort reviews', 'Most flags');
  await page.getByRole('checkbox', { name: 'Select WH4822' }).check();
  await page.getByRole('checkbox', { name: 'Select WH4824' }).check();
  await checkStickySelection(page, 1280);
  await checkStickySelection(page, 390);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole('button', { name: 'Review stats' })).toHaveText('Review stats');
  await page.getByRole('button', { name: 'Approve selected' }).click();
  const approve = page.getByRole('dialog', { name: 'Approve 2 reviews?' });
  await approve.getByLabel('Bulk review comment').fill('Checked both warehouse reviews.');
  await approve.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(approve).not.toBeVisible();
  await expect(page.getByRole('group', { name: 'Selected reviews' })).toHaveCount(0);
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
  await expect(card(employee, 4822)).not.toContainText('AI review:');
  await expect(card(employee, 4824)).toBeVisible();
  await expect(card(employee, 4824)).not.toContainText('AI review:');
  expect(employeeAiReads).toEqual([]);
  await expect(employee.getByRole('button', { name: /^(Send to AI review|Review findings|More review actions for WH\d+)$/ })).toHaveCount(0);
  await employeeContext.close();
  await page.bringToFront();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath('desktop-review-queue.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Toggle navigation menu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Warehouse filters' }).getByRole('combobox', { name: 'Review stage' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath('mobile-review-queue.png'), fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});
