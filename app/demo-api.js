import contracts from '../shared/contracts.cjs';
import recipes from '../shared/workflows.cjs';
import examples from '../shared/demo.cjs';
import preview from '../shared/preview.cjs';
const { Workflow, FlowRunRequest, resolveMapping, resolveStep, presetWorkflows } = recipes;
const copy = (v) => JSON.parse(JSON.stringify(v));
const key = 'gezhi-public-demo-v1';
let db;
try {
    db = JSON.parse(localStorage.getItem(key));
} catch {
    /* Reset an invalid demo workspace. */
}
if (!db?.books || !Array.isArray(db.templates)) {
    const b = examples.demoBook();
    db = { books: { [b.id]: b }, templates: [] };
}
const jobs = new Map(),
    runs = new Map();
function save() {
    localStorage.setItem(key, JSON.stringify(db));
}
function getBook(id) {
    const b = db.books[id];
    if (!b) throw new Error('示例工作簿不存在');
    return copy(b);
}
function resultJob(request, book) {
    const sheet = book.sheets.find((s) => s.id === request.sheetId);
    if (!sheet) throw new Error('工作表不存在');
    return {
        id: crypto.randomUUID(),
        request: copy(request),
        status: 'completed',
        completed: 1,
        total: 1,
        errors: [],
        usage: {},
        coveredRows: request.range[3] - request.range[1] + 1,
        result: examples.demoResult(request, sheet),
    };
}
export async function demoApi(path, method = 'GET', body) {
    const parts = path.split('/').filter(Boolean);
    if (path === '/providers')
        return { catalog: { kimi: { name: '内置示例 · 模拟响应', models: ['demo-fixture'] } }, configs: { kimi: { configured: true, model: 'demo-fixture' } } };
    if (parts[0] === 'providers') throw new Error('在线示例无需 API Key。真实模型请在本地版中配置。');
    if (path === '/workbooks' && method === 'GET') return Object.values(db.books).map((b) => ({ id: b.id, name: b.name, revision: b.revision }));
    if (parts[0] === 'workbooks') {
        if (method === 'GET') return getBook(parts[1]);
        const b = contracts.Workbook.parse(body);
        if (method === 'PUT') {
            if (getBook(b.id).revision !== b.revision) throw new Error('示例版本已变化，请刷新');
            b.revision++;
        }
        db.books[b.id] = b;
        save();
        return copy(b);
    }
    if (parts[0] === 'workflows') {
        if (method === 'GET') return { templates: copy(db.templates), presets: presetWorkflows() };
        if (method === 'DELETE') {
            db.templates = db.templates.filter((t) => t.id !== parts[1]);
            save();
            return { ok: true };
        }
        const flow = Workflow.parse(body);
        db.templates = db.templates.filter((t) => t.id !== flow.id).concat(flow);
        save();
        return copy(flow);
    }
    if (parts[0] === 'ai' && parts[1] === 'jobs') {
        if (method === 'POST' && parts.length === 2) {
            const request = contracts.JobRequest.parse(body),
                book = getBook(request.workbookId);
            if (book.revision !== request.revision) throw new Error('表格已修改，请重新生成');
            const job = {
                id: crypto.randomUUID(),
                request,
                status: 'running',
                completed: 0,
                total: 1,
                coveredRows: request.range[3] - request.range[1] + 1,
                errors: [],
            };
            jobs.set(job.id, job);
            setTimeout(() => {
                if (job.status === 'cancelled') return;
                try {
                    const done = resultJob(request, book);
                    Object.assign(job, done, { id: job.id });
                } catch (e) {
                    job.status = 'failed';
                    job.error = e.message;
                }
            }, 500);
            return copy(job);
        }
        const job = jobs.get(parts[2]);
        if (!job) throw new Error('演示任务不存在，请重新生成');
        if (parts[3] === 'cancel') job.status = 'cancelled';
        if (parts[3] === 'retry') return demoApi('/ai/jobs', 'POST', job.request);
        return copy(job);
    }
    if (parts[0] === 'workflow-runs') {
        if (method === 'POST' && parts.length === 1) {
            const req = FlowRunRequest.parse(body),
                base = getBook(req.workbookId),
                sheet = base.sheets.find((s) => s.id === req.sheetId);
            if (base.revision !== req.revision) throw new Error('表格已修改，请重新打开流程');
            if (req.range[0] !== 0 || req.range[2] !== sheet.columns.length - 1) throw new Error('多步骤流程需要完整列范围');
            const aliases = resolveMapping(req.workflow, sheet, req.mapping);
            const run = { id: crypto.randomUUID(), request: req, status: 'running', completed: 0, total: req.workflow.steps.length, steps: [], result: null };
            runs.set(run.id, run);
            void (async () => {
                let next = copy(base);
                const changes = [],
                    reports = [];
                try {
                    for (const step of req.workflow.steps) {
                        await new Promise((r) => setTimeout(r, 350));
                        if (run.status === 'cancelled') return;
                        const s = next.sheets.find((s) => s.id === req.sheetId),
                            resolved = resolveStep(step, aliases, s),
                            range = [...req.range];
                        range[2] = s.columns.length - 1;
                        if (req.trial) range[3] = Math.min(range[3], range[1] + 2);
                        const request = {
                            kind: step.kind,
                            cleanMode: step.cleanMode,
                            fields: step.fields,
                            instruction: resolved.instruction,
                            range,
                            workbookId: base.id,
                            sheetId: s.id,
                            revision: base.revision,
                            providerId: 'kimi',
                            model: 'demo-fixture',
                        };
                        const job = resultJob(request, next);
                        if (job.result.kind === 'clarify') throw new Error(job.result.question);
                        if (job.result.kind === 'report') {
                            job.result.notes.push('本报告基于流程各步骤的预览数据；原工作簿只有在点击应用后才会修改。');
                            reports.push(job.result);
                            run.steps.push({ name: step.name, changes: 0, report: true });
                        } else {
                            const before = s.columns.length,
                                p = preview.makePreview(next, job, { targets: resolved.targets, preset: step.cleanMode });
                            next = p.next;
                            let added = before;
                            const fields = step.kind === 'formula' ? ['计算结果'] : step.fields;
                            fields.forEach((f, i) => {
                                aliases[f] = resolved.targets[i] < 0 ? added++ : resolved.targets[i];
                            });
                            changes.push(...p.changes.map((c) => ({ ...c, step: step.name })));
                            run.steps.push({ name: step.name, changes: p.changes.length });
                        }
                        run.completed++;
                    }
                    if (run.status !== 'cancelled') {
                        run.status = 'completed';
                        run.result = { next, changes, reports };
                    }
                } catch (e) {
                    run.status = 'failed';
                    run.error = e.message;
                }
            })();
            return copy(run);
        }
        const run = runs.get(parts[1]);
        if (!run) throw new Error('演示流程已失效，请重新生成');
        if (parts[2] === 'cancel') run.status = 'cancelled';
        return copy(run);
    }
    throw new Error('在线示例暂不支持此操作');
}
export function demoSubscribe(id, onMessage, onError) {
    let stopped = false;
    const poll = () => {
        if (stopped) return;
        try {
            const job = jobs.get(id);
            if (!job) throw new Error('演示任务不存在');
            onMessage(copy(job));
            if (['running', 'queued'].includes(job.status)) setTimeout(poll, 100);
        } catch (e) {
            onError(e);
        }
    };
    setTimeout(poll, 0);
    return {
        close() {
            stopped = true;
        },
    };
}
