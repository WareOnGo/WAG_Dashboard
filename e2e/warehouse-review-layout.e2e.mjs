import { test, expect } from '@playwright/test';
import { createServer } from 'vite';

let server, origin;
test.beforeAll(async () => {
  server = await createServer({
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') },
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  await server.listen();
  origin = 'http://127.0.0.1:' + server.httpServer.address().port;
});
test.afterAll(async () => { await server?.close(); });

const field = { key: 'listing_type', label: 'Listing Type', type: 'text' };
const assignee = { id: 1, name: 'Reviewer', email: 'reviewer@example.test' };
const comment = 'Confirm the listing type.\nCheck the owner’s agreement.\nKeep the existing terms.\nRecord the confirmation.';

test.beforeEach(async ({ page }) => {
  let row = {
    warehouse_id: 3552, fields: { listing_type: 'Lease' }, stage: 'AI_REVIEW', version: 0,
    execution_current: true, checks: [], events: [],
    coverage: { ai_status: 'COMPLETED', not_evaluated: 0, deferred: [] },
    candidates: [{ field_key: field.key, source: 'MACHINE', decision: 'PENDING', admin_note: '', suggested_note: '', findings: [] }],
    assignment: { assignees: [assignee], defaultAssigneeId: 1, activeFields: [] },
  };
  page.reviewErrors = [];
  page.on('pageerror', error => page.reviewErrors.push(error.message));
  // All API responses are local fixtures; no database or live account is used.
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/ai-qa/')) {
      if (route.request().method() === 'POST') row = { ...row, stage: 'ASSIGNED', version: 1 };
      return route.fulfill({ json: { data: row } });
    }
    if (url.pathname === '/api/field-reviews/setup/3552') return route.fulfill({ json: { data: {
      fields: [field], activeFields: [], assignees: [assignee], defaultAssigneeId: 1,
    } } });
    if (url.pathname.startsWith('/api/field-reviews')) return route.fulfill({ json: { data: [] } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: [] });
    return route.continue();
  });
});
test.afterEach(async ({ page }) => { expect(page.reviewErrors).toEqual([]); });

async function keyboardViewport(page, height, top = 0) {
  await page.evaluate(({ height, top }) => {
    if (height === null) {
      delete visualViewport.height;
      delete visualViewport.offsetTop;
    } else {
      Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => height });
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, get: () => top });
    }
    visualViewport.dispatchEvent(new Event('resize'));
    visualViewport.dispatchEvent(new Event('scroll'));
  }, { height, top });
}

async function fitsInBody(locator) {
  await expect.poll(() => locator.evaluate(element => {
    const box = element.getBoundingClientRect();
    const body = element.closest('.responsive-modal__body').getBoundingClientRect();
    return box.top >= body.top - 1 && box.bottom <= body.bottom + 1
      && element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  })).toBe(true);
}

async function usableLayout(modal) {
  await expect.poll(() => modal.evaluate(element => {
    const body = element.querySelector('.responsive-modal__body');
    const toolbar = element.querySelector('.fr-create-toolbar').getBoundingClientRect();
    const header = element.querySelector('h3').parentElement.getBoundingClientRect();
    const footer = element.querySelector('.responsive-modal__footer')?.getBoundingClientRect();
    return Math.abs(header.bottom - toolbar.top) <= 1
      && Math.abs(toolbar.bottom - body.getBoundingClientRect().top) <= 1
      && (!footer || footer.bottom <= visualViewport.offsetTop + visualViewport.height + 1)
      && body.scrollWidth <= body.clientWidth + 1;
  })).toBe(true);
  const button = modal.locator('.fr-create-toolbar').getByRole('button', { name: 'Review flags', exact: true });
  await expect.poll(() => button.evaluate(element => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  })).toBe(true);
}

for (const width of [1280, 768, 390, 320]) test.describe('review layout at ' + width + 'px', () => {
  test.use({ viewport: { width, height: 844 }, isMobile: width < 768, hasTouch: width < 768, reducedMotion: 'reduce' });
  for (const mode of ['manual', 'ai']) test(mode + ' review supports scrolling, errors, keyboard resize and confirmation', async ({ page }) => {
    await page.goto(origin + '/e2e/warehouse-review.html?mode=' + mode);
    const modal = page.locator('.warehouse-details-modal');
    const body = modal.locator('.responsive-modal__body');
    const toolbar = modal.locator('.fr-create-toolbar');
    if (mode === 'manual') {
      await toolbar.getByRole('button', { name: 'Flag for review (beta)', exact: true }).click();
      await modal.getByRole('checkbox', { name: 'Flag Listing Type', exact: true }).check();
    }
    const input = modal.getByRole('textbox', { name: 'Review comment for Listing Type', exact: true });
    const review = toolbar.getByRole('button', { name: 'Review flags', exact: true });
    await expect(input).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Review flags', exact: true })).toHaveCount(1);

    for (const fraction of [0, 0.5, 1]) {
      await body.evaluate((element, fraction) => element.scrollTo({ top: fraction * element.scrollHeight, behavior: 'instant' }), fraction);
      await usableLayout(modal);
    }
    await input.fill(comment);
    if (width < 768) {
      for (const [height, top] of [[480, 0], [380, 0], [320, 0], [320, 80]]) {
        await keyboardViewport(page, height, top);
        await fitsInBody(input);
        await usableLayout(modal);
      }
    } else {
      await page.setViewportSize({ width, height: 360 });
      await fitsInBody(input);
      await usableLayout(modal);
    }

    await input.clear();
    const alert = modal.getByRole('alert').filter({ hasText: 'Add a comment to every selected field.' });
    for (let attempt = 0; attempt < 2; attempt++) {
      await body.evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
      await review.click();
      await fitsInBody(alert);
      await usableLayout(modal);
    }
    await input.fill(comment);
    await fitsInBody(input);
    await expect(input).toBeFocused();
    await page.screenshot({ path: test.info().outputPath(mode + '-keyboard.png') });

    await keyboardViewport(page, null);
    await page.setViewportSize({ width, height: 844 });
    await review.click();
    const confirmation = page.getByRole('dialog', { name: 'Confirm flags for warehouse #3552', exact: true });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Back to fields', exact: true }).click();
    await expect(confirmation).not.toBeVisible();
    await expect(review).toBeFocused();
    await expect(input).toHaveValue(comment);
    await review.click();
    await confirmation.getByRole('button', { name: 'Confirm & flag for review', exact: true }).click();
    await expect(confirmation).not.toBeVisible();
    if (mode === 'ai') await expect(modal.locator('.responsive-modal__toolbar')).toHaveCount(0);
    else await expect(toolbar.getByRole('button', { name: 'Flag for review (beta)', exact: true })).toBeVisible();
  });
});

test('setup failure stays readable and can be retried from the pinned button', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/field-reviews/setup/3552', route => route.fulfill({ status: 503, json: { error: 'Review setup is unavailable. Please try again.' } }), { times: 1 });
  await page.goto(origin + '/e2e/warehouse-review.html?mode=manual');
  const modal = page.locator('.warehouse-details-modal');
  const start = modal.getByRole('button', { name: 'Flag for review (beta)', exact: true });
  await modal.locator('.responsive-modal__body').evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
  await start.click();
  await fitsInBody(modal.getByRole('alert').filter({ hasText: 'Review setup is unavailable.' }));
  await start.click();
  await expect(modal.getByRole('checkbox', { name: 'Flag Listing Type', exact: true })).toBeVisible();
  await expect(modal.getByRole('alert')).toHaveCount(0);
});

test('read-only viewers have no empty toolbar row', async ({ page }) => {
  await page.goto(origin + '/e2e/warehouse-review.html?mode=viewer');
  const modal = page.locator('.warehouse-details-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.responsive-modal__toolbar')).toHaveCount(0);
});
