const test = require('node:test');
const assert = require('node:assert/strict');
const { buildReport } = require('../shared/reports.cjs');
const { Workflow, presetWorkflows, resolveMapping } = require('../shared/workflows.cjs');
const { Workflows } = require('../server/workflows.cjs');
const { Jobs } = require('../server/jobs.cjs');
const { Storage } = require('../server/storage.cjs');
const { book, temporary, request, finished } = require('./helpers.cjs');
const plan = {
    kind: 'report',
    title: '采购统计',
    chart: 'bar',
    query: {
        filters: [],
        groupBy: [0],
        aggregates: [
            { op: 'sum', column: 1, name: '金额' },
            { op: 'count', name: '记录数' },
        ],
        orderBy: { field: '金额', direction: 'desc' },
        limit: 1,
    },
};
test('report totals cover all matched rows rather than just displayed top groups; decimals and missing values are exact', () => {
    const b = book([
        ['甲', 0.1],
        ['甲', 0.2],
        ['乙', 0.4],
        ['乙', null],
    ]);
    const report = buildReport(b.sheets[0], [0, 1, 2, 3], plan, { range: [0, 0, 1, 3], revision: 7 });
    assert.equal(report.metrics[0].value, '0.7');
    assert.equal(report.metrics[1].value, 4);
    assert.deepEqual(report.table.rows, [['乙', '0.4', 2]]);
    assert.equal(report.table.totalGroups, 2);
    assert.equal(report.table.skippedNumericValues, 1);
    assert.equal(report.source.revision, 7);
    assert.match(report.notes.join(' '), /全部符合/);
});
test('report filters, empty results, averages and out-of-range columns are handled without invented values', () => {
    const b = book();
    const filtered = { ...plan, query: { ...plan.query, filters: [{ column: 0, op: 'eq', value: '不存在' }] } };
    const empty = buildReport(b.sheets[0], [0, 1, 2], filtered);
    assert.equal(empty.table.matchedRows, 0);
    assert.equal(empty.metrics[0].value, null);
    const average = buildReport(b.sheets[0], [0, 1, 2], {
        ...plan,
        query: { ...plan.query, groupBy: [], aggregates: [{ op: 'average', column: 1, name: '平均值' }], orderBy: undefined },
    });
    assert.equal(average.metrics[0].value, '0.15');
    assert.throws(() => buildReport(b.sheets[0], [0], plan, { range: [0, 0, 0, 0] }), /范围/);
});
test('report labels and cells are escaped in HTML and SVG exports', async () => {
    const { reportMarkup, chartSvg } = await import('../app/report-view.js');
    const b = book([['<img src=x onerror=alert(1)>', 2]]);
    const report = buildReport(b.sheets[0], [0], { ...plan, title: '<script>alert(1)</script>' });
    for (const output of [reportMarkup(report), chartSvg(report, true)]) {
        assert.ok(!output.includes('<script>'));
        assert.ok(!output.includes('<img src=x'));
        assert.ok(output.includes('&lt;'));
    }
});
test('workflow export schema excludes secrets and workbook snapshots and validates mappings and report order', () => {
    const flow = presetWorkflows()[0];
    assert.throws(() => Workflow.parse({ ...flow, apiKey: 'secret' }));
    assert.throws(() => Workflow.parse({ ...flow, data: [['private']] }));
    assert.throws(() => resolveMapping(flow, book().sheets[0], [0, 0]), /不同/);
    const report = presetWorkflows()[2].steps[1];
    assert.throws(() => Workflow.parse({ ...flow, steps: [report, ...flow.steps] }));
});
async function setup(t, complete) {
    const storage = new Storage(await temporary(t));
    const jobs = new Jobs(storage, { complete });
    await jobs.init();
    return { storage, jobs, flows: new Workflows(storage, jobs) };
}
async function flowDone(flows, id) {
    for (let i = 0; i < 300; i++) {
        const run = flows.get(id);
        if (run.status !== 'running') return run;
        await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('flow timeout');
}
function runRequest(b, flow = presetWorkflows()[2], extra = {}) {
    return {
        workflow: flow,
        workbookId: b.id,
        sheetId: b.activeSheetId,
        revision: b.revision,
        providerId: 'kimi',
        model: 'simulated',
        mapping: [0, 1, 2],
        range: [0, 0, b.sheets[0].columns.length - 1, b.sheets[0].data.length - 1],
        trial: false,
        ...extra,
    };
}
const procurement = () =>
    book(
        [
            ['甲', 10, 35],
            ['乙', 5, 38],
            ['甲', 8, 20],
            ['乙', 2, 10],
        ],
        ['供货单位', '采购数量', '采购单价']
    );
async function planner(id, model, messages) {
    const s = messages[0].content;
    if (s.includes('"kind":"report"'))
        return {
            kind: 'report',
            title: '供应商报告',
            chart: 'bar',
            query: { filters: [], groupBy: [0], aggregates: [{ op: 'sum', column: 3, name: '采购金额' }], limit: 5 },
        };
    return { kind: 'formula', formula: '=B1*C1', explanation: '数量乘以单价' };
}
test('saved multi-step recipes survive service reconstruction and can be removed without retaining backups', async (t) => {
    const { storage, flows } = await setup(t, planner),
        flow = presetWorkflows()[0];
    await flows.put(flow);
    await flows.put({ ...flow, name: '修改后' });
    const other = new Workflows(storage, null);
    assert.equal((await other.list()).templates[0].name, '修改后');
    await other.remove(flow.id);
    assert.equal((await flows.list()).templates.length, 0);
    const fs = require('node:fs/promises');
    await assert.rejects(fs.access(storage.file('workflows', flow.id) + '.bak'));
});
test('mapped multi-step workflow computes on an isolated draft and reports on generated formulas', async (t) => {
    const seen = [];
    const { storage, flows } = await setup(t, async (...args) => {
        seen.push(args[2]);
        return planner(...args);
    });
    const b = await storage.create(procurement()),
        before = JSON.stringify(await storage.get(b.id));
    const started = await flows.create(runRequest(b));
    const done = await flowDone(flows, started.id);
    assert.equal(done.status, 'completed', done.error);
    assert.equal(done.steps.length, 2);
    assert.equal(done.reports[0].metrics[0].value, '720');
    assert.equal(done.next.sheets[0].columns.length, 4);
    assert.equal(done.next.sheets[0].data[1][3], '=B2*C2');
    assert.equal(JSON.stringify(await storage.get(b.id)), before);
    assert.match(JSON.parse(seen[0][1].content).task, /采购数量/);
});
test('three-row workflow trial never writes original data and report scope is limited to three rows', async (t) => {
    const { storage, flows } = await setup(t, planner),
        b = await storage.create(procurement());
    const done = await flowDone(flows, (await flows.create(runRequest(b, undefined, { trial: true }))).id);
    assert.equal(done.status, 'completed', done.error);
    assert.equal(done.reports[0].table.coveredRows, 3);
    assert.equal(done.next.sheets[0].data[3][3], '');
    assert.equal((await storage.get(b.id)).sheets[0].columns.length, 3);
});
test('a later workflow failure discards application of earlier successful steps', async (t) => {
    let calls = 0;
    const { storage, flows } = await setup(t, async (...args) => {
            if (++calls === 2) throw new Error('模拟模型失败');
            return planner(...args);
        }),
        b = await storage.create(procurement());
    const done = await flowDone(flows, (await flows.create(runRequest(b))).id);
    assert.equal(done.status, 'failed');
    assert.equal(flows.public(done).result, null);
    assert.equal((await storage.get(b.id)).sheets[0].columns.length, 3);
});
test('cancelled workflow ignores late responses and does not start the next step', async (t) => {
    let release,
        calls = 0;
    const gate = new Promise((r) => (release = r));
    const { storage, flows } = await setup(t, async (...args) => {
            calls++;
            await gate;
            return planner(...args);
        }),
        b = await storage.create(procurement());
    const started = await flows.create(runRequest(b));
    while (!calls) await new Promise((r) => setTimeout(r, 10));
    await flows.cancel(started.id);
    release();
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(flows.get(started.id).status, 'cancelled');
    assert.equal(calls, 1);
    assert.equal((await storage.get(b.id)).sheets[0].columns.length, 3);
});
test('workflow generation rejects stale workbooks, partial columns, ambiguous mappings and merged structures', async (t) => {
    const { storage, flows } = await setup(t, planner),
        b = await storage.create(procurement());
    await assert.rejects(flows.create(runRequest(b, undefined, { revision: 1 })), /修改/);
    await assert.rejects(flows.create(runRequest(b, undefined, { range: [0, 0, 1, 3] })), /完整列/);
    await assert.rejects(flows.create(runRequest(b, undefined, { mapping: [0, 0, 2] })), /不同/);
    b.sheets[0].mergeCells.A1 = [2, 1];
    const merged = await storage.save(b.id, b);
    const done = await flowDone(flows, (await flows.create(runRequest(merged))).id);
    assert.equal(done.status, 'failed');
    assert.match(done.error, /合并/);
});
test('report job accepts a constrained plan and returns computed results, never model-supplied totals', async (t) => {
    const { storage, jobs } = await setup(t, async () => plan),
        b = await storage.create(book());
    const job = await jobs.create(request(b, { kind: 'report' })),
        done = await finished(jobs, job.id);
    assert.equal(done.status, 'completed', done.error);
    assert.equal(done.result.kind, 'report');
    assert.equal(done.result.metrics[0].value, '0.3');
});
