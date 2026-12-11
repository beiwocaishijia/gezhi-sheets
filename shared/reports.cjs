const { z } = require('zod');
const { Query } = require('./contracts.cjs');
const { runQuery, numeric } = require('./analytics.cjs');
const { address } = require('./formula.cjs');

const ReportPlan = z
    .object({
        kind: z.literal('report'),
        title: z.string().min(1).max(100),
        chart: z.enum(['bar', 'line']).default('bar'),
        query: Query,
    })
    .strict();

function buildReport(sheet, rowIndexes, raw, source = {}) {
    const plan = ReportPlan.parse(raw);
    const usedColumns = [
        ...plan.query.groupBy,
        ...plan.query.filters.map((f) => f.column),
        ...plan.query.aggregates.flatMap((a) => (a.column === undefined ? [] : [a.column])),
    ];
    if (usedColumns.some((x) => !sheet.columns[x] || (source.range && (x < source.range[0] || x > source.range[2])))) throw new Error('报告引用了范围以外的列');
    if (rowIndexes.some((y) => y < 0 || y >= sheet.data.length)) throw new Error('报告行范围无效');
    const table = runQuery(sheet, rowIndexes, plan.query);
    const totals = runQuery(sheet, rowIndexes, { ...plan.query, groupBy: [], orderBy: undefined, limit: 1 });
    const metrics = plan.query.aggregates.map((a, i) => ({ label: a.name, value: totals.rows[0]?.[i] ?? null, operation: a.op }));
    const insights = [`分析 ${table.coveredRows} 行，筛选后 ${table.matchedRows} 行；共 ${table.totalGroups} 个分组。`];
    metrics.forEach((m) => insights.push(`${m.label}：${m.value === null ? '没有有效数字' : m.value}（基于全部符合条件的记录）。`));
    const metricIndex = plan.query.groupBy.length;
    const valid = table.rows.filter((r) => numeric(r[metricIndex]) !== null);
    if (valid.length && plan.query.groupBy.length) {
        const top = valid.reduce((a, b) => (numeric(a[metricIndex]).gte(numeric(b[metricIndex])) ? a : b));
        insights.push(
            `在展示的 ${table.rows.length} 组中，“${top.slice(0, metricIndex).join(' / ')}”的${table.columns[metricIndex]}最高，为 ${top[metricIndex]}。`
        );
    }
    const rules = [
        `分组：${plan.query.groupBy.map((x) => sheet.columns[x].title).join('、') || '不分组'}`,
        `指标：${plan.query.aggregates.map((a) => `${a.name} = ${a.op}(${a.column === undefined ? '记录' : sheet.columns[a.column].title})`).join('；')}`,
        `筛选：${plan.query.filters.map((f) => `${sheet.columns[f.column].title} ${f.op} ${f.value ?? ''}`).join('；') || '无'}`,
        `排序：${plan.query.orderBy ? plan.query.orderBy.field + ' ' + plan.query.orderBy.direction : '首次出现顺序'}；结果最多 ${plan.query.limit} 组`,
    ];
    const notes = [`忽略 ${table.skippedNumericValues} 个空值、公式错误或非数字值，未将其当作零。`, '结论由程序依据计算结果生成，不包含因果推断。'];
    if (table.rows.length < table.totalGroups) notes.push(`表格只展示前 ${table.rows.length} 组；上方指标仍覆盖全部符合条件的记录。`);
    if (table.rows.length > 20) notes.push('图表仅绘制结果中的前 20 组，完整结果见下方表格。');
    return {
        kind: 'report',
        title: plan.title,
        chart: plan.chart,
        table,
        metrics,
        insights,
        rules,
        notes,
        groupCount: metricIndex,
        query: plan.query,
        source: {
            workbookId: source.workbookId || '',
            workbookName: source.workbookName || '',
            sheetId: sheet.id,
            sheetName: sheet.name,
            revision: source.revision ?? 0,
            range: source.range ? `${address(source.range[0], source.range[1])}:${address(source.range[2], source.range[3])}` : '',
            generatedAt: new Date().toISOString(),
            demo: !!source.demo,
        },
    };
}
module.exports = { ReportPlan, buildReport };
