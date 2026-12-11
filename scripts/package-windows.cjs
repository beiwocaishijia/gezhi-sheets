const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');
async function main() {
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请在 Windows x64 上制作便携包');
    const root = path.resolve(__dirname, '..'),
        pkg = require('../package.json');
    const release = path.join(root, 'release'),
        stage = path.join(release, 'build-' + Date.now(), 'Gezhi-AI');
    await fs.mkdir(path.join(stage, 'server'), { recursive: true });
    for (const dir of ['app-dist', 'demo-dist']) {
        await fs.access(path.join(root, dir, 'index.html'));
        await fs.cp(path.join(root, dir), path.join(stage, dir), { recursive: true });
    }
    const result = await esbuild.build({
        absWorkingDir: root,
        entryPoints: ['server/index.cjs'],
        outfile: path.join(stage, 'server/index.cjs'),
        bundle: true,
        define: { 'process.env.GEZHI_PORTABLE': '"1"' },
        platform: 'node',
        target: 'node22',
        format: 'cjs',
        metafile: true,
        legalComments: 'linked',
        external: ['webpack', 'webpack-dev-middleware'],
    });
    const packages = new Set(
        Object.keys(result.metafile.inputs)
            .filter((p) => p.startsWith('node_modules/'))
            .map((p) =>
                p
                    .split('/')
                    .slice(1, p.startsWith('node_modules/@') ? 3 : 2)
                    .join('/')
            )
    );
    const notices = [];
    for (const name of [...packages].sort()) {
        const dir = path.join(root, 'node_modules', name),
            info = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8'));
        notices.push(`\n\n===== ${name} ${info.version} (${JSON.stringify(info.license || 'See source license')}) =====\n`);
        for (const file of (await fs.readdir(dir)).filter((n) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(n))) {
            const target = path.join(dir, file);
            if ((await fs.stat(target)).isFile()) notices.push(await fs.readFile(target, 'utf8'));
        }
    }
    await fs.writeFile(path.join(stage, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n'));
    await fs.copyFile(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
    await fs.mkdir(path.join(stage, 'runtime'), { recursive: true });
    await fs.copyFile(process.execPath, path.join(stage, 'runtime/node.exe'));
    let nodeLicense;
    try {
        nodeLicense = await fs.readFile(path.join(path.dirname(process.execPath), 'LICENSE'), 'utf8');
    } catch {
        const response = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error('无法获取 Node.js 许可证');
        nodeLicense = await response.text();
    }
    await fs.writeFile(path.join(stage, 'runtime/LICENSE'), nodeLicense);
    for (const [source, name] of [
        ['portable-start.ps1', '启动格知 AI'],
        ['portable-stop.ps1', '停止格知 AI'],
    ]) {
        await fs.writeFile(path.join(stage, name + '.ps1'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), await fs.readFile(path.join(__dirname, source))]));
    }
    await fs.writeFile(
        path.join(stage, '启动格知 AI.cmd'),
        '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0启动格知 AI.ps1"\r\nif errorlevel 1 pause\r\n'
    );
    await fs.writeFile(
        path.join(stage, '停止格知 AI.cmd'),
        '@echo off\r\nchcp 65001 >nul\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0停止格知 AI.ps1"\r\nif errorlevel 1 pause\r\n'
    );
    await fs.writeFile(
        path.join(stage, '使用说明.txt'),
        `格知 AI ${pkg.version}\r\n\r\n解压整个文件夹后，双击“启动格知 AI.cmd”。无需安装 Node.js 或 npm。\r\n浏览器将自动打开；已有服务会复用，新服务在后台运行。\r\n关闭网页后服务仍在运行；双击“停止格知 AI.cmd”可退出本目录启动的服务。\r\n工作簿、流程与加密密钥保存在 %LOCALAPPDATA%\\CE-Lab，不会写入安装目录。\r\n升级前先停止旧服务，替换程序文件后再启动。\r\n在顶部“免 Key 示例”可体验固定示例；真实 AI 请在模型设置填入自己的 Key。\r\n服务默认使用 127.0.0.1:8001，端口冲突时会使用后续空闲端口。\r\n仅支持 Windows x64。便携包未做代码签名。\r\n源码与更新：https://github.com/beiwocaishijia/gezhi-sheets\r\n`
    );
    const inventory = {
        name: '格知 AI',
        version: pkg.version,
        node: process.version,
        architecture: process.arch,
        builtAt: new Date().toISOString(),
        files: [],
    };
    async function walk(dir) {
        for (const file of await fs.readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, file.name);
            if (file.isDirectory()) await walk(full);
            else
                inventory.files.push({
                    path: path.relative(stage, full).replaceAll('\\', '/'),
                    sha256: crypto
                        .createHash('sha256')
                        .update(await fs.readFile(full))
                        .digest('hex'),
                });
        }
    }
    await walk(stage);
    await fs.writeFile(path.join(stage, 'build-manifest.json'), JSON.stringify(inventory, null, 2));
    const zip = path.join(release, `Gezhi-AI-${pkg.version}-windows-x64.zip`);
    const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
    const command = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Compress-Archive -LiteralPath ${quote(
        stage
    )} -DestinationPath ${quote(zip)} -Force`;
    const zipped = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], {
        windowsHide: true,
        stdio: 'inherit',
    });
    if (zipped.status !== 0) throw new Error('ZIP 打包失败');
    const hash = crypto
        .createHash('sha256')
        .update(await fs.readFile(zip))
        .digest('hex');
    await fs.writeFile(zip + '.sha256', hash + '  ' + path.basename(zip) + '\n');
    console.log(JSON.stringify({ zip, stage, sha256: hash, bytes: (await fs.stat(zip)).size }, null, 2));
}
main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
});
