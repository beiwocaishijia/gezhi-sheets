// Capture the real static demo with synthetic data. No API key or model request is used.
const { chromium } = require('@playwright/test');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
async function main() {
    const root = path.resolve(__dirname, '..'),
        assets = path.join(root, 'docs/assets'),
        evidence = path.join(root, 'release/checks');
    await fs.mkdir(evidence, { recursive: true });
    const port = await new Promise((resolve) => {
        const s = net.createServer();
        s.listen(0, '127.0.0.1', () => {
            const p = s.address().port;
            s.close(() => resolve(p));
        });
    });
    const server = spawn(process.execPath, [path.join(__dirname, 'serve-demo.cjs')], {
        cwd: root,
        windowsHide: true,
        env: { ...process.env, PORT: String(port) },
        stdio: 'ignore',
    });
    let browser;
    try {
        const url = `http://127.0.0.1:${port}/gezhi-sheets/`;
        for (let i = 0; i < 50; i++) {
            try {
                if ((await fetch(url)).ok) break;
            } catch {
                /* Server is starting. */
            }
            await new Promise((r) => setTimeout(r, 100));
        }
        browser = await chromium.launch({ headless: true, executablePath: process.env.CE_LAB_TEST_CHROMIUM || undefined });
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(url);
        await page.locator('#generate').click();
        await page.locator('#apply-result').waitFor({ state: 'visible' });
        await page.locator('#apply-result').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(evidence, 'desktop-example.png') });
        await page.locator('[data-scene="procurement"]').click();
        await page.locator('#flow-generate').waitFor({ state: 'visible' });
        await page.screenshot({ path: path.join(assets, 'workflow-overview.png') });
        await page.locator('#flow-generate').click();
        await page.locator('[data-flow-report]').waitFor({ state: 'visible' });
        await page.locator('[data-flow-report]').click();
        await page.locator('.report-dialog').screenshot({ path: path.join(assets, 'analysis-report.png') });
        const download = page.waitForEvent('download');
        await page.locator('[data-export-png]').click();
        await (await download).saveAs(path.join(evidence, 'exported-report.png'));
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({ path: path.join(evidence, 'mobile-report.png') });
        await page.locator('.report-dialog .close-dialog').click();
        await page.screenshot({ path: path.join(evidence, 'mobile-workflow.png') });
        await page.locator('.flow-dialog .close-dialog').click();
        await page.locator('[data-scene="feedback"]').click();
        await page.screenshot({ path: path.join(evidence, 'mobile-example.png') });
        if (errors.length) throw new Error(errors.join('\n'));
        console.log(JSON.stringify({ captured: 7, consoleErrors: errors, assets, evidence }, null, 2));
    } finally {
        if (browser) await browser.close();
        if (server.exitCode === null) {
            const closed = new Promise((r) => server.once('exit', r));
            server.kill();
            await closed;
        }
    }
}
main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
});
