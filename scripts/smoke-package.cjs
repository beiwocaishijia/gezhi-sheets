const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
async function cleanup(dir) {
    const resolved = path.resolve(dir);
    if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('gezhi-portable-smoke-'))
        throw new Error('Unexpected cleanup path');
    await fs.rm(resolved, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
}
async function main() {
    const version = require('../package.json').version,
        zip = path.resolve(__dirname, '../release', `Gezhi-AI-${version}-windows-x64.zip`);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gezhi-portable-smoke-'));
    let child, launcherApp, launcherEnv;
    function portableScript(name, args = []) {
        const result = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(launcherApp, name + '.ps1'), ...args],
            { cwd: launcherApp, windowsHide: true, encoding: 'utf8', env: launcherEnv, timeout: 30000 }
        );
        assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
        return result;
    }
    try {
        const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
        // Windows PowerShell may inherit PowerShell 7's Archive module on CI.
        // Use the .NET Framework-compatible two-argument overload directly.
        const command = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory(${quote(
            zip
        )}, ${quote(dir)})`;
        const extracted = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
            { windowsHide: true, encoding: 'utf8' }
        );
        if (extracted.status !== 0) throw new Error('无法解压便携包：' + extracted.stderr);
        const port = await new Promise((resolve) => {
            const server = net.createServer();
            server.listen(0, '127.0.0.1', () => {
                const p = server.address().port;
                server.close(() => resolve(p));
            });
        });
        const app = path.join(dir, 'Gezhi-AI'),
            data = path.join(dir, 'isolated-user-data');
        const manifest = JSON.parse(await fs.readFile(path.join(app, 'build-manifest.json'), 'utf8'));
        assert.ok(!manifest.files.some((f) => /providers\.json|workbooks\/|\.env|node_modules\//.test(f.path)));
        for (const file of manifest.files)
            assert.equal(
                crypto
                    .createHash('sha256')
                    .update(await fs.readFile(path.join(app, file.path)))
                    .digest('hex'),
                file.sha256,
                '打包文件校验失败：' + file.path
            );
        child = spawn(path.join(app, 'runtime/node.exe'), [path.join(app, 'server/index.cjs')], {
            cwd: app,
            windowsHide: true,
            env: {
                ...process.env,
                PORT: String(port),
                CE_LAB_DATA_DIR: data,
                NODE_PATH: '',
                PATH: process.env.SystemRoot + '\\System32;' + process.env.SystemRoot + '\\System32\\WindowsPowerShell\\v1.0',
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let errors = '';
        child.stderr.on('data', (d) => (errors += d));
        child.stdout.resume();
        const base = 'http://127.0.0.1:' + port;
        let healthy = false;
        for (let n = 0; n < 60; n++) {
            if (child.exitCode !== null) throw new Error('便携服务提前退出：' + errors);
            try {
                const h = await (await fetch(base + '/api/health', { signal: AbortSignal.timeout(500) })).json();
                healthy = h.ok && h.version === 2;
            } catch {
                /* Service is still starting. */
            }
            if (healthy) break;
            await new Promise((r) => setTimeout(r, 100));
        }
        assert.ok(healthy, '服务未启动：' + errors);
        assert.equal((await fetch(base + '/')).status, 200);
        assert.equal((await fetch(base + '/demo/')).status, 200);
        const templates = await (await fetch(base + '/api/workflows')).json();
        assert.equal(templates.presets.length, 3);
        const fake = 'PORTABLE_SMOKE_FAKE_KEY';
        const saved = await fetch(base + '/api/providers/kimi', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey: fake, model: 'smoke-only', baseUrl: 'https://api.moonshot.cn/v1', format: 'json_object' }),
        });
        assert.equal(saved.status, 200);
        assert.ok(!(await fs.readFile(path.join(data, 'providers.json'), 'utf8')).includes(fake));
        const published = await (await fetch(base + '/api/providers')).text();
        assert.ok(!published.includes(fake));
        const closed = new Promise((r) => child.once('exit', r));
        child.kill();
        await closed;
        child = null;
        launcherApp = app;
        launcherEnv = {
            ...process.env,
            CE_LAB_DATA_DIR: data,
            NODE_PATH: '',
            PATH: process.env.SystemRoot + '\\System32;' + process.env.SystemRoot + '\\System32\\WindowsPowerShell\\v1.0',
        };
        portableScript('启动格知 AI', ['-NoBrowser', '-Port', String(port)]);
        assert.equal((await (await fetch(base + '/api/health')).json()).release, version);
        const record = JSON.parse((await fs.readFile(path.join(data, `server-${port}.pid.json`), 'utf8')).replace(/^\uFEFF/, ''));
        portableScript('启动格知 AI', ['-NoBrowser', '-Port', String(port)]);
        assert.equal(
            JSON.parse((await fs.readFile(path.join(data, `server-${port}.pid.json`), 'utf8')).replace(/^\uFEFF/, '')).id,
            record.id,
            '启动器应复用同一服务'
        );
        portableScript('停止格知 AI');
        for (let n = 0; n < 30; n++) {
            try {
                await fetch(base + '/api/health', { signal: AbortSignal.timeout(300) });
            } catch {
                break;
            }
            await new Promise((r) => setTimeout(r, 100));
        }
        await assert.rejects(() => fetch(base + '/api/health', { signal: AbortSignal.timeout(500) }));
        console.log(
            JSON.stringify(
                {
                    passed: true,
                    version,
                    runtime: manifest.node,
                    checks: [
                        'extracted outside checkout',
                        'file hashes verified',
                        'no npm or Node installation needed',
                        'health and app routes',
                        'public demo route',
                        'workflow presets',
                        'real DPAPI encryption with fake key',
                        'PowerShell launcher start and reuse',
                        'stop launcher terminates its own server',
                        'no user data in artifact',
                    ],
                },
                null,
                2
            )
        );
    } finally {
        if (child && child.exitCode === null) {
            const closed = new Promise((r) => child.once('exit', r));
            child.kill();
            await closed;
        }
        if (launcherApp) portableScript('停止格知 AI');
        await cleanup(dir);
    }
}
main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
});
