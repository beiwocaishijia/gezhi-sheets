const { literal, columnName } = require('./formula.cjs');
const { newSheet } = require('./workbooks.cjs');
const { buildReport } = require('./reports.cjs');
const feedback = [
    ['每天手工整理销售数据，月底汇总很麻烦。', '报表自动化', '自动整理并汇总销售数据'],
    ['新员工总问同样的问题，希望他们能自己查资料。', '企业知识库', '支持员工自助查询常见问题'],
    ['产品说明都是英文，希望批量翻译成中文。', '多语言翻译', '批量翻译英文产品说明'],
];
function demoBook(type = 'feedback') {
    let sheet;
    if (type === 'procurement')
        sheet = newSheet(
            '采购明细',
            ['订单编号', '供应商', '数量', '单价'],
            [
                [literal('0001'), '晨光文具', 10, 35],
                [literal('0002'), '得力办公', 5, 38],
                [literal('0003'), '晨光文具', 8, 20],
                [literal('0004'), '绿联数码', 3, 129],
                [literal('0005'), '得力办公', 12, 15],
                [literal('0006'), '绿联数码', 2, 89],
            ]
        );
    else if (type === 'orders') sheet = newSheet('文字订单', ['内容', '备注'], [['请在右侧查看文字订单示例', '生成后预览，再创建工作表']]);
    else
        sheet = newSheet(
            '客户反馈',
            ['客户编号', '客户原话', '跟进状态'],
            feedback.map((r, i) => [literal(String(i + 1).padStart(4, '0')), r[0], i === 0 ? '待跟进' : '已记录'])
        );
    return {
        id: crypto.randomUUID(),
        name: type === 'procurement' ? '采购分析 · 示例' : type === 'orders' ? '文字订单 · 示例' : '客户反馈 · 示例',
        revision: 0,
        activeSheetId: sheet.id,
        sheets: [sheet],
    };
}
function demoResult(request, sheet) {
    const rows = Array.from({ length: request.range[3] - request.range[1] + 1 }, (_, i) => i + request.range[1]);
    const find = (name) => sheet.columns.findIndex((c) => c.title.includes(name));
    const column = (name) => {
        const x = find(name);
        if (x < 0) throw new Error('这个演示需要“' + name + '”列，请重新加载对应示例。');
        return x;
    };
    if (request.kind === 'fill') {
        const x = column('客户原话');
        if (rows.some((y) => !feedback.some((r) => r[0] === sheet.data[y][x])))
            throw new Error('演示只对预置客户原话提供固定响应。要处理自己的资料，请下载本地版并配置模型。');
        return {
            kind: 'fill',
            rows: rows.map((y) => ({
                rowId: 'r' + y,
                values: request.fields.map((f, i) => feedback.find((r) => r[0] === sheet.data[y][x])[i + 1] ?? null),
                reason: '固定示例响应，请核对左侧客户原话',
            })),
        };
    }
    if (request.kind === 'table')
        return {
            kind: 'table',
            columns: ['客户', '商品', '颜色', '数量', '单价'],
            rows: [
                ['张三', '水杯', '黑色', 10, 35],
                ['李四', '水杯', '蓝色', 5, 38],
            ],
        };
    if (request.kind === 'formula')
        return {
            kind: 'formula',
            formula: `=${columnName(column('数量'))}${request.range[1] + 1}*${columnName(column('单价'))}${request.range[1] + 1}`,
            explanation: '数量乘以单价。公式由程序逐行试算；此处为固定示例规划。',
        };
    if (request.kind === 'operate')
        return {
            kind: 'operations',
            explanation: '标记待跟进的反馈（固定示例规划）。',
            actions: [
                { type: 'highlight', filters: [{ column: column('跟进状态'), op: 'eq', value: '待跟进' }], columns: [column('跟进状态')], color: 'yellow' },
            ],
        };
    if (request.kind === 'report') {
        const amount = find('计算结果') >= 0 ? find('计算结果') : find('金额');
        if (amount < 0) throw new Error('请先使用“采购明细 → 供应商报告”流程计算金额，再生成报告。');
        return buildReport(
            sheet,
            rows,
            {
                kind: 'report',
                title: '供应商采购分析',
                chart: 'bar',
                query: {
                    filters: [],
                    groupBy: [column('供应商')],
                    aggregates: [
                        { op: 'sum', column: amount, name: '采购金额' },
                        { op: 'count', name: '订单数' },
                    ],
                    orderBy: { field: '采购金额', direction: 'desc' },
                    limit: 5,
                },
            },
            { ...request, workbookName: '采购分析 · 示例', demo: true }
        );
    }
    return { kind: 'clarify', question: '当前为固定示例体验。请选择上方“客户反馈”“文字订单”或“采购分析”场景。' };
}
module.exports = { demoBook, demoResult };
