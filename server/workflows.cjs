const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Workflow, FlowRunRequest, resolveMapping, resolveStep, presetWorkflows } = require('../shared/workflows.cjs');
const { makePreview } = require('../shared/preview.cjs');
const { AppError, readJson, atomicWrite } = require('./storage.cjs');
const copy = (v) => JSON.parse(JSON.stringify(v));
class Workflows {
    constructor(storage, jobs) {
        this.storage = storage;
        this.jobs = jobs;
        this.runs = new Map();
    }
    async list() {
        const dir = path.join(this.storage.root, 'workflows');
        await fs.mkdir(dir, { recursive: true });
        const saved = await Promise.all((await fs.readdir(dir)).filter((n) => n.endsWith('.json')).map((n) => readJson(path.join(dir, n))));
        return { templates: saved.map((v) => Workflow.parse(v)), presets: presetWorkflows() };
    }
    async put(input) {
        const flow = Workflow.parse(input);
        await this.storage.locked('flow-' + flow.id, () => atomicWrite(this.storage.file('workflows', flow.id), flow));
        return flow;
    }
    async remove(id) {
        const file = this.storage.file('workflows', id);
        await this.storage.locked('flow-' + id, async () => {
            await fs.rm(file, { force: true });
            await fs.rm(file + '.bak', { force: true });
        });
    }
    get(id) {
        const run = this.runs.get(id);
        if (!run) throw new AppError('流程运行已结束或服务已重启，请重新生成', 'NOT_FOUND', 404);
        return run;
    }
    public(run) {
        return {
            id: run.id,
            status: run.status,
            completed: run.steps.length,
            total: run.request.workflow.steps.length,
            steps: run.steps,
            request: run.request,
            error: run.error || null,
            childJob: run.childJob,
            result: run.status === 'completed' ? { next: run.next, changes: run.changes, reports: run.reports } : null,
        };
    }
    async create(input) {
        const request = FlowRunRequest.parse(input),
            book = await this.storage.get(request.workbookId);
        if (book.revision !== request.revision) throw new AppError('工作簿已修改，请重新打开流程', 'STALE', 409);
        const sheet = book.sheets.find((s) => s.id === request.sheetId);
        if (!sheet) throw new AppError('工作表不存在');
        let aliases;
        try {
            aliases = resolveMapping(request.workflow, sheet, request.mapping);
        } catch (e) {
            throw new AppError(e.message);
        }
        const [x1, y1, x2, y2] = request.range;
        if (x1 > x2 || y1 > y2 || x2 >= sheet.columns.length || y2 >= sheet.data.length) throw new AppError('流程范围无效');
        if (x1 !== 0 || x2 !== sheet.columns.length - 1) throw new AppError('多步骤流程需要完整列范围，请选择这些行的全部列，或切换为整张工作表');
        if (request.mapping.some((x) => x < x1 || x > x2)) throw new AppError('映射列必须全部位于选择的数据范围内');
        const run = { id: crypto.randomUUID(), request, status: 'running', next: copy(book), aliases, steps: [], changes: [], reports: [] };
        this.runs.set(run.id, run);
        // Runs are bounded in memory; recipes and workbook data are independently persisted.
        for (const [id, old] of this.runs) if (this.runs.size > 30 && old.status !== 'running') this.runs.delete(id);
        void this.execute(run);
        return this.public(run);
    }
    async execute(run) {
        try {
            for (const step of run.request.workflow.steps) {
                if (run.status === 'cancelled') return;
                const sheet = run.next.sheets.find((s) => s.id === run.request.sheetId);
                const resolved = resolveStep(step, run.aliases, sheet);
                const range = [...run.request.range];
                if (run.request.trial) range[3] = Math.min(range[3], range[1] + 2);
                range[2] = sheet.columns.length - 1;
                const job = await this.jobs.create(
                    {
                        kind: step.kind,
                        cleanMode: step.cleanMode,
                        fields: step.fields,
                        instruction: resolved.instruction,
                        providerId: run.request.providerId,
                        model: run.request.model,
                        workbookId: run.next.id,
                        sheetId: sheet.id,
                        revision: run.next.revision,
                        range,
                        text: '',
                    },
                    copy(run.next)
                );
                run.childJob = job.id;
                if (run.status === 'cancelled') {
                    await this.jobs.cancel(job.id);
                    return;
                }
                while (this.jobs.controllers.has(job.id) || ['queued', 'running'].includes(this.jobs.get(job.id).status)) {
                    if (run.status === 'cancelled') {
                        await this.jobs.cancel(job.id);
                        return;
                    }
                    await new Promise((resolve) => setTimeout(resolve, 80));
                }
                const completed = this.jobs.get(job.id);
                if (run.status === 'cancelled') return;
                if (completed.status !== 'completed') throw new Error(completed.error || '步骤执行失败');
                if (completed.result?.kind === 'clarify') throw new Error('请修改流程要求后重试：' + completed.result.question);
                if (completed.result?.kind === 'report') {
                    completed.result.notes.push('本报告基于流程各步骤的预览数据；原工作簿只有在点击应用后才会修改。');
                    run.reports.push(completed.result);
                    run.steps.push({ name: step.name, changes: 0, report: true });
                } else {
                    const before = sheet.columns.length;
                    const preview = makePreview(run.next, completed, { targets: resolved.targets, preset: step.cleanMode });
                    run.next = preview.next;
                    const after = run.next.sheets.find((s) => s.id === sheet.id);
                    if (step.kind === 'fill' || (step.kind === 'clean' && step.fields.length) || step.kind === 'formula') {
                        const fields = step.kind === 'formula' ? ['计算结果'] : step.fields;
                        let added = before;
                        fields.forEach((field, i) => {
                            run.aliases[field] = resolved.targets[i] < 0 ? added++ : resolved.targets[i];
                        });
                    }
                    run.changes.push(...preview.changes.map((c) => ({ ...c, step: step.name })));
                    run.steps.push({ name: step.name, changes: preview.changes.length });
                }
            }
            if (run.status !== 'cancelled') run.status = 'completed';
        } catch (e) {
            if (run.status !== 'cancelled') {
                run.status = 'failed';
                run.error = e.message;
            }
        }
    }
    async cancel(id) {
        const run = this.get(id);
        if (run.status === 'running') {
            run.status = 'cancelled';
            if (run.childJob) await this.jobs.cancel(run.childJob);
        }
        return this.public(run);
    }
}
module.exports = { Workflows };
