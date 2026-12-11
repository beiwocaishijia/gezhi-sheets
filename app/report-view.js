const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function number(v) {
    return v === null ? '—' : String(v);
}
export function chartSvg(report, full = false) {
    const table = report.table,
        rows = table.rows.slice(0, 20),
        index = report.groupCount;
    const width = 1000,
        top = full ? 220 : 60,
        height = top + (report.chart === 'line' ? 320 : Math.max(120, rows.length * 36)) + (full ? 140 : 50);
    const values = rows.map((r) => Number(r[index])),
        max = Math.max(1, ...values.filter(Number.isFinite).map(Math.abs));
    const left = 270,
        plot = 600,
        zero = values.some((v) => v < 0) ? left + plot / 2 : left;
    const scale = (values.some((v) => v < 0) ? plot / 2 : plot) / max;
    const label = (r) => (index ? r.slice(0, index).join(' / ') : '全部记录');
    const trim = (v, n = 22) => ([...String(v)].length > n ? [...String(v)].slice(0, n).join('') + '…' : String(v));
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(
        report.title
    )}"><rect width="100%" height="100%" fill="#fff"/><g font-family="Segoe UI,Microsoft YaHei,sans-serif" fill="#162637">`;
    if (full) {
        svg += `<text x="40" y="38" font-size="15" fill="#087f70">格知 AI · ${
            report.source.demo ? '演示报告（固定规划）' : '数据分析报告'
        }</text><text x="40" y="80" font-size="28" font-weight="700">${esc(trim(report.title, 36))}</text>`;
        report.metrics.slice(0, 3).forEach((m, i) => {
            svg += `<text x="${40 + i * 315}" y="126" font-size="14" fill="#667d89">${esc(trim(m.label, 18))}</text><text x="${
                40 + i * 315
            }" y="164" font-size="30" font-weight="600">${esc(trim(number(m.value), 18))}</text>`;
        });
    }
    svg += `<text x="40" y="${top - 20}" font-size="15" font-weight="600">${esc(table.columns[index] || '统计结果')} · ${
        report.chart === 'line' ? '折线图' : '条形图'
    }</text>`;
    if (!rows.length) svg += `<text x="40" y="${top + 40}" font-size="18">当前条件下没有记录</text>`;
    if (report.chart === 'line' && rows.length) {
        const validValues = rows
            .filter((r) => r[index] !== null)
            .map((r) => Number(r[index]))
            .filter(Number.isFinite);
        const low = Math.min(0, ...validValues),
            high = Math.max(1, ...validValues),
            plotHeight = 220;
        const yOf = (value) => top + plotHeight - ((value - low) / (high - low)) * plotHeight;
        const segments = [[]];
        for (let tick = 0; tick <= 4; tick++) {
            const v = low + ((high - low) * tick) / 4,
                y = yOf(v);
            svg += `<line x1="110" x2="910" y1="${y}" y2="${y}" stroke="#e1e9ec"/><text x="40" y="${y + 4}" font-size="12">${esc(
                Number(v.toPrecision(4))
            )}</text>`;
        }
        rows.forEach((r, i) => {
            const x = rows.length === 1 ? 510 : 110 + (i / (rows.length - 1)) * 800,
                v = values[i];
            if (r[index] !== null && Number.isFinite(v)) {
                const y = yOf(v);
                segments.at(-1).push(`${x},${y}`);
                svg += `<circle cx="${x}" cy="${y}" r="4" fill="#087f70"><title>${esc(label(r) + ': ' + r[index])}</title></circle>`;
            } else segments.push([]);
            if (i % Math.max(1, Math.ceil(rows.length / 7)) === 0 || i === rows.length - 1)
                svg += `<text x="${x}" y="${top + plotHeight + 28}" text-anchor="middle" font-size="11">${esc(trim(label(r), 10))}</text>`;
        });
        for (const points of segments) if (points.length > 1) svg += `<polyline points="${points.join(' ')}" fill="none" stroke="#087f70" stroke-width="2"/>`;
        svg += `<text x="110" y="${top + plotHeight + 62}" font-size="11" fill="#667d89">按查询结果的顺序展示；缺失数据保留断点。</text>`;
    } else
        rows.forEach((r, i) => {
            const y = top + i * 36,
                v = values[i],
                present = r[index] !== null && Number.isFinite(v),
                size = present ? Math.abs(v) * scale : 0;
            svg += `<text x="40" y="${y + 18}" font-size="13">${esc(trim(label(r), 20))}</text>`;
            if (present)
                svg += `<rect x="${v < 0 ? zero - size : zero}" y="${y}" width="${Math.max(size, 1)}" height="24" rx="4" fill="${
                    v < 0 ? '#bb634f' : '#087f70'
                }"/>`;
            svg += `<text x="900" y="${y + 18}" font-size="13">${esc(trim(number(r[index]), 13))}</text>`;
        });
    if (full) {
        const y = height - 110;
        svg += `<text x="40" y="${y}" font-size="13">${esc(trim(report.insights[0], 75))}</text><text x="40" y="${y + 28}" font-size="12" fill="#667d89">${esc(
            trim(report.source.workbookName + ' / ' + report.source.sheetName + ' · ' + report.source.range + ' · 版本 ' + report.source.revision, 85)
        )}</text><text x="40" y="${y + 52}" font-size="12" fill="#667d89">忽略 ${table.skippedNumericValues} 个非数字值；图示前 ${
            rows.length
        } 组。完整规则、结论和结果可导出 HTML 查看。</text><text x="40" y="${y + 76}" font-size="11" fill="#667d89">${esc(report.source.generatedAt)}</text>`;
    }
    return svg + '</g></svg>';
}
const reportCss = `body{font:15px/1.7 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;color:#162637;background:#f4f7f8;margin:0;padding:32px}.report-paper{max-width:1100px;margin:auto;padding:36px;background:#fff;border-radius:16px}.report-brand{color:#087f70;font-weight:650}.report-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:24px 0}.report-metric{padding:18px;background:#f3f8f7;border-radius:12px}.report-metric strong{display:block;font-size:27px;overflow-wrap:anywhere}.report-metric span,.report-meta{color:#667d89;font-size:13px}.report-chart svg{width:100%;height:auto}.report-table{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}td,th{padding:10px;text-align:left;border-bottom:1px solid #e1e9ec}th{background:#f4f8f8}.report-source{padding:16px;background:#f4f8f8;border-radius:8px;font-size:12px;overflow-wrap:anywhere}.report-paper h2{font-size:17px;margin-top:26px}@media(max-width:650px){body{padding:8px}.report-paper{padding:16px}.report-metrics{grid-template-columns:1fr}.report-metric strong{font-size:22px}}`;
export function reportMarkup(report) {
    return `<article class="report-paper"><div class="report-brand">格知 AI / ${
        report.source.demo ? '示例报告 · 固定规划，真实计算' : '数据分析报告'
    }</div><h1>${esc(report.title)}</h1><p class="report-meta">${esc(report.source.workbookName)} / ${esc(report.source.sheetName)} · ${esc(
        report.source.range
    )} · 版本 ${report.source.revision}</p><div class="report-metrics">${report.metrics
        .map((m) => `<div class="report-metric"><span>${esc(m.label)}</span><strong>${esc(number(m.value))}</strong></div>`)
        .join('')}</div><div class="report-chart">${chartSvg(report)}</div><h2>从数据中看到</h2><ul>${report.insights
        .map((s) => `<li>${esc(s)}</li>`)
        .join('')}</ul><h2>计算结果</h2><div class="report-table"><table><thead><tr>${report.table.columns
        .map((c) => `<th>${esc(c)}</th>`)
        .join('')}</tr></thead><tbody>${report.table.rows
        .map((r) => `<tr>${r.map((v) => `<td>${esc(number(v))}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div><h2>计算规则与数据范围</h2><div class="report-source">${[
        ...report.rules,
        ...report.notes,
        '生成于 ' + report.source.generatedAt,
    ]
        .map((s) => `<div>${esc(s)}</div>`)
        .join('')}</div></article>`;
}
function download(blob, name) {
    const url = URL.createObjectURL(blob),
        a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function exportReportHtml(report) {
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><title>${esc(
        report.title
    )}</title><style>${reportCss}</style><body>${reportMarkup(report)}</body></html>`;
    download(new Blob([html], { type: 'text/html;charset=utf-8' }), report.title.replace(/[\\/:*?"<>|]/g, '-') + '.html');
}
export async function exportReportPng(report) {
    const svg = chartSvg(report, true),
        url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error('图片生成失败，请使用 HTML 导出'));
            img.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = 2000;
        canvas.height = Math.round((img.height / img.width) * 2000);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('无法生成 PNG');
        download(blob, report.title.replace(/[\\/:*?"<>|]/g, '-') + '.png');
    } finally {
        URL.revokeObjectURL(url);
    }
}
export function showReport(report, modal, onError = () => {}) {
    const dialog = modal(
        '分析报告',
        `<div class="report-toolbar"><span>报告是生成时的数据快照，不修改工作表。</span><button class="secondary" data-export-html>导出 HTML</button><button class="primary" data-export-png>导出 PNG</button></div>${reportMarkup(
            report
        )}`,
        true
    );
    dialog.classList.add('report-dialog');
    dialog.querySelector('[data-export-html]').onclick = () => exportReportHtml(report);
    dialog.querySelector('[data-export-png]').onclick = () => exportReportPng(report).catch(onError);
    return dialog;
}
