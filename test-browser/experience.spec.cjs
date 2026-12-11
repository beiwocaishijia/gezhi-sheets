const { test, expect } = require('@playwright/test');
const { CATALOG } = require('../server/providers.cjs');
const { book } = require('../test-ai/helpers.cjs');
const fs = require('node:fs/promises');
async function ready(page, request) {
    await request.put('/api/providers/kimi', {
        data: { apiKey: 'EXPERIENCE_TEST_ONLY', model: 'protocol-test-model', baseUrl: CATALOG.kimi.baseUrl, format: 'json_object' },
    });
    await page.goto('/');
    await expect(page.locator('#save-status')).toHaveText('已保存到本机');
    await page.locator('#provider').selectOption('kimi');
}
async function procurement(page) {
    await page.getByRole('button', { name: '体验三个场景', exact: true }).click();
    await page.locator('[data-scene="procurement"]').click();
    await expect(page.locator('#flow-name')).toHaveValue('采购明细 → 供应商报告');
}
test('public demo loads under a subpath with no API or external requests and supports preview/apply/undo', async ({ page }) => {
    const errors = [],
        requests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requests.push(r.url()));
    await page.goto('/demo/');
    await expect(page.locator('.experience-bar')).toContainText('免 Key 示例体验');
    await expect(page.locator('#api-key')).toHaveCount(0);
    await expect(page.locator('#table-count')).toHaveText('3 行 · 3 列');
    await page.locator('#generate').click();
    await expect(page.locator('#apply-result')).toBeEnabled();
    await expect(page.locator('#table-count')).toHaveText('3 行 · 3 列');
    await page.locator('#apply-result').click();
    await expect(page.locator('#table-count')).toHaveText('3 行 · 5 列');
    await page.locator('#undo').click();
    await expect(page.locator('#table-count')).toHaveText('3 行 · 3 列');
    expect(requests.filter((u) => u.includes('/api/') || !u.startsWith('http://127.0.0.1:8003/'))).toEqual([]);
    expect(errors).toEqual([]);
});
test('demo order preview and procurement workflow produce a computed report with image and standalone HTML export', async ({ page }) => {
    await page.goto('/demo/');
    await page.locator('[data-scene="orders"]').click();
    await page.locator('#generate').click();
    await expect(page.locator('#apply-result')).toBeEnabled();
    await page.locator('#apply-result').click();
    await expect(page.locator('#table-count')).toHaveText('2 行 · 5 列');
    await page.locator('[data-scene="procurement"]').click();
    await page.locator('#flow-generate').click();
    await expect(page.locator('#flow-result')).toContainText('报告已生成');
    await expect(page.locator('#table-count')).toHaveText('6 行 · 4 列');
    await page.locator('[data-flow-report]').click();
    const report = page.locator('.report-dialog');
    await expect(report.locator('.report-metrics')).toContainText('1445');
    await expect(report.locator('svg')).toBeVisible();
    const htmlDownload = page.waitForEvent('download');
    await report.locator('[data-export-html]').click();
    const html = await fs.readFile(await (await htmlDownload).path(), 'utf8');
    expect(html).toContain('计算规则与数据范围');
    expect(html).toContain('1445');
    expect(html).not.toContain('<script');
    const pngDownload = page.waitForEvent('download');
    await report.locator('[data-export-png]').click();
    const png = await fs.readFile(await (await pngDownload).path());
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.length).toBeGreaterThan(5000);
});
test('multi-step workflow preview is isolated, applies atomically and one undo/redo restores all steps', async ({ page, request }) => {
    await ready(page, request);
    await procurement(page);
    await page.locator('#flow-generate').click();
    await expect(page.locator('#flow-result')).toContainText('报告已生成');
    await expect(page.locator('#table-count')).toHaveText('6 行 · 4 列');
    await page.locator('#flow-apply').click();
    await expect(page.locator('#flow-status')).toContainText('已应用全部步骤');
    await page.locator('.flow-dialog .close-dialog').click();
    await expect(page.locator('#table-count')).toHaveText('6 行 · 5 列');
    await expect(page.locator('#grid td[data-x="4"][data-y="0"]')).toHaveText('350');
    await page.locator('#undo').click();
    await expect(page.locator('#table-count')).toHaveText('6 行 · 4 列');
    await page.locator('#redo').click();
    await expect(page.locator('#table-count')).toHaveText('6 行 · 5 列');
});
test('recipe save, export/import, field mapping and refresh persistence retain no workbook or key payload', async ({ page, request }) => {
    await ready(page, request);
    await procurement(page);
    const name = '采购流程 ' + Date.now();
    await page.locator('#flow-name').fill(name);
    await page.locator('#flow-save').click();
    await expect(page.locator('#flow-status')).toContainText('已保存');
    const waiting = page.waitForEvent('download');
    await page.locator('#flow-export').click();
    const exported = await fs.readFile(await (await waiting).path(), 'utf8');
    const recipe = JSON.parse(exported);
    expect(recipe.name).toBe(name);
    expect(recipe.steps).toHaveLength(2);
    expect(exported).not.toContain('EXPERIENCE_TEST_ONLY');
    expect(exported).not.toContain('晨光文具');
    await page.reload();
    await page.locator('#open-workflows').click();
    await expect(page.locator('#flow-library-list')).toContainText(name);
    await page.locator('#flow-file').setInputFiles({ name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
    await expect(page.locator('#flow-status')).toContainText('已导入');
    await page.locator('[data-flow-map="0"]').selectOption('2');
    await page.locator('#flow-scope').selectOption('all');
    await page.locator('#flow-trial').click();
    await expect(page.locator('#flow-status')).toContainText('不同');
    await page.locator('[data-flow-map="0"]').selectOption('1');
    await page.locator('#flow-trial').click();
    await expect(page.locator('#flow-status')).toContainText('3 行试跑完成');
    await expect(page.locator('#flow-apply')).toHaveCount(0);
});
test('editing the source in another window makes a completed workflow preview impossible to apply', async ({ page, request }) => {
    await ready(page, request);
    await procurement(page);
    await page.locator('#flow-generate').click();
    await expect(page.locator('#flow-apply')).toBeEnabled();
    const id = await page.locator('#book-list').inputValue();
    const old = await (await request.get('/api/workbooks/' + id)).json();
    old.name = '另一个窗口修改';
    await request.put('/api/workbooks/' + id, { data: old });
    await page.locator('#flow-apply').click();
    await expect(page.locator('#flow-status')).toContainText('其他窗口更新');
    const unchanged = await (await request.get('/api/workbooks/' + id)).json();
    expect(unchanged.sheets[0].columns).toHaveLength(4);
});
test('new flow builder supports multiple steps and stops a running flow without applying data', async ({ page, request }) => {
    await ready(page, request);
    await page.locator('#sample-book').click();
    await page.locator('#open-workflows').click();
    await page.locator('#flow-new').click();
    await page.locator('[data-step-kind="0"]').selectOption('clean');
    await page.locator('[data-clean-mode="0"]').selectOption('split');
    await expect(page.locator('[data-step-fields="0"]')).toHaveValue('拆分结果');
    await page.locator('[data-step-kind="0"]').selectOption('fill');
    await page.locator('[data-step-instruction="0"]').fill('慢速提取需求类别和摘要');
    await page.locator('#flow-add').click();
    await expect(page.locator('.flow-steps>li')).toHaveCount(2);
    await page.locator('#flow-scope').selectOption('all');
    await page.locator('#flow-generate').click();
    await page.locator('#flow-cancel').click();
    await expect(page.locator('#flow-status')).toContainText('已取消');
    await expect(page.locator('#table-count')).toHaveText('10 行 · 3 列');
});
test('natural-language report tab calculates on selected data and exports without changing the workbook', async ({ page, request }) => {
    await ready(page, request);
    const b = book(
        [
            ['甲', 0.1],
            ['甲', 0.2],
            ['乙', null],
        ],
        ['供应商', '金额']
    );
    await request.post('/api/workbooks', { data: b });
    await page.evaluate((id) => localStorage.setItem('ce-lab-last-book', id), b.id);
    await page.reload();
    await page.getByRole('button', { name: '分析报告', exact: true }).click();
    await page.locator('#scope').selectOption('all');
    await page.locator('#generate').click();
    await expect(page.locator('#view-report')).toBeVisible();
    await page.locator('#view-report').click();
    await expect(page.locator('.report-metrics')).toContainText('0.3');
    await expect(page.locator('.report-source')).toContainText('忽略 1 个');
    await expect(page.locator('#table-count')).toHaveText('3 行 · 2 列');
});
test('mobile example and workflow entry remain usable without horizontal page overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/demo/');
    await expect(page.locator('.experience-bar')).toBeVisible();
    await page.locator('[data-scene="procurement"]').click();
    await expect(page.locator('#flow-generate')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    expect(await page.locator('.flow-dialog .dialog-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
});
