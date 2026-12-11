import { api } from './api.js';
import recipes from '../shared/workflows.cjs';
import { showReport } from './report-view.js';
const copy = (v) => JSON.parse(JSON.stringify(v));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const labels = { fill: '批量填列', clean: '整理数据', formula: '生成公式', operate: '操作表格', report: '分析报告' };
function download(flow) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(recipes.Workflow.parse(flow), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = flow.name.replace(/[\\/:*?"<>|]/g, '-') + '.gezhi-flow.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function openWorkflows(ctx, initialId) {
    let library = await api('/workflows'),
        draft,
        activeRun,
        disposed = false;
    const baseBook = ctx.book(),
        baseSheet = baseBook.sheets.find((s) => s.id === baseBook.activeSheetId);
    const dialog = ctx.modal(
        '我的 AI 流程',
        `<div class="flow-layout"><aside class="flow-library"><p class="small-label">保存一次，下次复用</p><div id="flow-library-list"></div><button class="secondary" id="flow-new">新建流程</button><button class="quiet" id="flow-import">导入流程文件</button><input id="flow-file" type="file" accept=".json" hidden></aside><section id="flow-detail"></section></div>`,
        true
    );
    dialog.classList.add('flow-dialog');
    const $ = (s) => dialog.querySelector(s),
        fail = (e) => ctx.toast(e.message, true);
    const status = (message, error = false) => {
        const el = $('#flow-status');
        if (el) {
            el.textContent = message;
            el.className = 'inline-note' + (error ? ' error-box' : '');
        }
    };
    const all = () => [...library.templates, ...library.presets.filter((p) => !library.templates.some((t) => t.id === p.id))];
    function list() {
        $('#flow-library-list').innerHTML = all()
            .map(
                (f) =>
                    `<button class="flow-item ${draft?.id === f.id ? 'selected' : ''}" data-flow="${f.id}"><strong>${esc(f.name)}</strong><span>${
                        f.steps.length
                    } 个步骤 · ${library.templates.some((t) => t.id === f.id) ? '已保存' : '内置模板'}</span></button>`
            )
            .join('');
        dialog.querySelectorAll('[data-flow]').forEach(
            (b) =>
                (b.onclick = () => {
                    if (activeRun?.status === 'running') return;
                    draft = copy(all().find((f) => f.id === b.dataset.flow));
                    render();
                    list();
                })
        );
    }
    function currentStep() {
        const task = ctx.task();
        if (!labels[task.kind]) throw new Error('当前任务暂不能保存为流程。请先选择批量填列、整理、公式、操作或报告。');
        return { name: labels[task.kind], ...task };
    }
    function fresh() {
        const step = currentStep();
        draft = {
            format: 'gezhi-workflow/v1',
            id: crypto.randomUUID(),
            name: '我的处理流程',
            description: '',
            inputColumns: baseSheet.columns.map((c) => c.title),
            steps: [step],
        };
        render();
        list();
    }
    function read(validate = true) {
        draft.name = $('#flow-name').value.trim();
        draft.description = $('#flow-description').value.trim();
        draft.steps.forEach((step, i) => {
            step.name = $(`[data-step-name="${i}"]`).value.trim();
            step.instruction = $(`[data-step-instruction="${i}"]`).value.trim();
            if (step.kind === 'fill' || (step.kind === 'clean' && step.cleanMode === 'split'))
                step.fields = $(`[data-step-fields="${i}"]`)
                    .value.split(/[,，\n]/)
                    .map((v) => v.trim())
                    .filter(Boolean);
            step.targets = Array.from(dialog.querySelectorAll(`[data-target-step="${i}"]`)).map((el) => el.value);
        });
        return validate ? recipes.Workflow.parse(draft) : draft;
    }
    function render() {
        activeRun = null;
        $(
            '#flow-detail'
        ).innerHTML = `<div class="flow-editor"><div class="flow-heading"><span class="eyebrow">可复用的工作方法</span><button class="quiet" id="flow-export">导出模板</button></div><label>流程名称<input id="flow-name" maxlength="120" value="${esc(
            draft.name
        )}"></label><label>用途说明<input id="flow-description" maxlength="500" value="${esc(
            draft.description
        )}"></label><p class="help">用 {{字段名}} 引用输入字段。模板只保存要求、字段和步骤，不自动携带工作簿数据或密钥。</p><ol class="flow-steps">${draft.steps
            .map((step, i) => {
                const aliases = [...draft.inputColumns, ...draft.steps.slice(0, i).flatMap((s) => (s.kind === 'formula' ? ['计算结果'] : s.fields))];
                const fields = step.kind === 'formula' ? ['计算结果'] : step.fields;
                return `<li><details ${draft.steps.length === 1 ? 'open' : ''}><summary><b>${i + 1}</b><span>${esc(step.name)}</span><small>${
                    labels[step.kind]
                }</small></summary><div class="flow-step-body"><label>步骤类型<select data-step-kind="${i}">${Object.entries(labels)
                    .map(([id, title]) => `<option value="${id}" ${step.kind === id ? 'selected' : ''}>${title}</option>`)
                    .join('')}</select></label><label>步骤名称<input data-step-name="${i}" value="${esc(
                    step.name
                )}" maxlength="120"></label><label>处理要求<textarea data-step-instruction="${i}" rows="3">${esc(step.instruction)}</textarea></label>${
                    step.kind === 'clean'
                        ? `<label>整理方式<select data-clean-mode="${i}">${Object.entries({
                              normalize: '名称统一',
                              split: '信息拆分',
                              missing: '缺失提示',
                              duplicates: '疑似重复',
                          })
                              .map(([id, title]) => `<option value="${id}" ${step.cleanMode === id ? 'selected' : ''}>${title}</option>`)
                              .join('')}</select></label>`
                        : ''
                }${
                    step.kind === 'fill' || (step.kind === 'clean' && step.cleanMode === 'split')
                        ? `<label>输出字段（逗号分隔）<input data-step-fields="${i}" value="${esc(step.fields.join('，'))}"></label>`
                        : ''
                }${
                    ['fill', 'formula'].includes(step.kind) || (step.kind === 'clean' && step.cleanMode === 'split')
                        ? fields
                              .map(
                                  (f, j) =>
                                      `<label>${esc(f)}写入位置<select data-target-step="${i}" data-target-index="${j}"><option value="">新增结果列</option>${[
                                          ...new Set(aliases),
                                      ]
                                          .map((a) => `<option value="${esc(a)}" ${step.targets?.[j] === a ? 'selected' : ''}>覆盖 ${esc(a)}</option>`)
                                          .join('')}</select></label>`
                              )
                              .join('')
                        : ''
                }<div class="flow-step-actions"><button data-move="${i}" ${i === 0 ? 'disabled' : ''}>上移</button><button data-remove="${i}" ${
                    draft.steps.length === 1 ? 'disabled' : ''
                }>移除步骤</button></div></div></details></li>`;
            })
            .join('')}</ol><div class="flow-editor-actions"><button id="flow-add" class="secondary" ${
            draft.steps.length >= 8 ? 'disabled' : ''
        }>添加当前任务</button><button id="flow-add-report" class="secondary" ${
            draft.steps.length >= 8 ? 'disabled' : ''
        }>添加报告步骤</button><button id="flow-save" class="primary">保存流程</button><button id="flow-delete" class="quiet">删除已保存流程</button></div></div><section class="flow-run"><h3>在当前表中运行</h3><p class="help">先检查字段映射。所有步骤只生成预览，确认后一次应用，也可一次撤销。</p><div class="flow-mappings">${draft.inputColumns
            .map((name, i) => {
                const matches = baseSheet.columns.map((c, x) => ({ c, x })).filter((v) => v.c.title === name),
                    found = matches.length === 1 ? matches[0].x : -1;
                return `<label>${esc(name)}<select data-flow-map="${i}"><option value="-1">选择当前表中的列</option>${baseSheet.columns
                    .map((c, x) => `<option value="${x}" ${found === x ? 'selected' : ''}>${esc(c.title)} · 第 ${x + 1} 列</option>`)
                    .join('')}</select></label>`;
            })
            .join('')}</div><label>流程数据范围<select id="flow-scope"><option value="selection">当前选区</option><option value="all">整张工作表（${
            baseSheet.data.length
        } 行 · ${
            baseSheet.columns.length
        } 列）</option></select></label><p class="help">多步骤流程需选择所处理行的全部列；试跑只处理范围内前 3 行，不能应用到原表。</p><div class="flow-run-actions"><button id="flow-trial" class="secondary">先试跑 3 行</button><button id="flow-generate" class="primary">生成流程预览</button><button id="flow-cancel" class="quiet" hidden>取消运行</button></div><p id="flow-status" role="status" class="inline-note"></p><div id="flow-result"></div></section>`;
        $('#flow-save').onclick = async () => {
            try {
                const flow = read();
                if (library.presets.some((p) => p.id === flow.id)) {
                    flow.id = crypto.randomUUID();
                    draft.id = flow.id;
                }
                await api('/workflows', 'POST', flow);
                library = await api('/workflows');
                list();
                status('流程已保存，重启后仍可使用。');
            } catch (e) {
                status(e.message, true);
            }
        };
        $('#flow-export').onclick = () => {
            try {
                download(read());
            } catch (e) {
                status(e.message, true);
            }
        };
        $('#flow-delete').onclick = async () => {
            try {
                await api('/workflows/' + draft.id, 'DELETE');
                library = await api('/workflows');
                list();
                status('已删除保存的副本；内置模板仍可使用。');
            } catch (e) {
                fail(e);
            }
        };
        $('#flow-add').onclick = () => {
            try {
                read(false);
                draft.steps.push(currentStep());
                render();
            } catch (e) {
                status(e.message, true);
            }
        };
        $('#flow-add-report').onclick = () => {
            try {
                read(false);
                draft.steps.push({
                    name: '生成分析报告',
                    kind: 'report',
                    instruction: '根据这些列生成分组统计报告，说明统计范围。',
                    fields: [],
                    targets: [],
                    cleanMode: 'normalize',
                });
                render();
            } catch (e) {
                status(e.message, true);
            }
        };
        dialog.querySelectorAll('[data-remove]').forEach(
            (b) =>
                (b.onclick = () => {
                    try {
                        read(false);
                        draft.steps.splice(Number(b.dataset.remove), 1);
                        render();
                    } catch (e) {
                        status(e.message, true);
                    }
                })
        );
        dialog.querySelectorAll('[data-move]').forEach(
            (b) =>
                (b.onclick = () => {
                    try {
                        read(false);
                        const i = Number(b.dataset.move);
                        [draft.steps[i - 1], draft.steps[i]] = [draft.steps[i], draft.steps[i - 1]];
                        render();
                    } catch (e) {
                        status(e.message, true);
                    }
                })
        );
        dialog.querySelectorAll('[data-step-kind]').forEach(
            (select) =>
                (select.onchange = () => {
                    read(false);
                    const step = draft.steps[Number(select.dataset.stepKind)];
                    step.kind = select.value;
                    step.name = labels[step.kind];
                    step.fields = step.kind === 'fill' ? ['AI 结果'] : [];
                    step.targets = [];
                    step.cleanMode = 'normalize';
                    step.instruction = {
                        fill: '根据原文逐行提取信息，没有依据则留空。',
                        clean: '统一同一名称的不同写法，逐项说明理由。',
                        formula: '根据列名生成需要的计算公式。',
                        operate: '请根据我指定的条件修改样式。',
                        report: '按类别分组汇总金额，生成柱状图报告。',
                    }[step.kind];
                    render();
                })
        );
        dialog.querySelectorAll('[data-clean-mode]').forEach(
            (select) =>
                (select.onchange = () => {
                    read(false);
                    const step = draft.steps[Number(select.dataset.cleanMode)];
                    step.cleanMode = select.value;
                    step.fields = step.cleanMode === 'split' ? ['拆分结果'] : [];
                    step.targets = [];
                    render();
                })
        );
        dialog.querySelectorAll('[data-step-fields]').forEach(
            (input) =>
                (input.onchange = () => {
                    const i = Number(input.dataset.stepFields),
                        fields = input.value
                            .split(/[,，\n]/)
                            .map((v) => v.trim())
                            .filter(Boolean);
                    // Preserve edits before refreshing target selectors for a changed field count.
                    draft.steps.forEach((s, j) => {
                        s.name = $(`[data-step-name="${j}"]`).value;
                        s.instruction = $(`[data-step-instruction="${j}"]`).value;
                    });
                    draft.name = $('#flow-name').value;
                    draft.description = $('#flow-description').value;
                    draft.steps[i].fields = fields;
                    draft.steps[i].targets = fields.map(() => '');
                    render();
                })
        );
        $('#flow-trial').onclick = () => run(true);
        $('#flow-generate').onclick = () => run(false);
        $('#flow-cancel').onclick = async () => {
            if (activeRun) activeRun = await api('/workflow-runs/' + activeRun.id + '/cancel', 'POST', {});
        };
    }
    async function run(trial) {
        if (activeRun?.status === 'running') return;
        try {
            const flow = read();
            await ctx.ensureSaved();
            const base = ctx.book(),
                s = base.sheets.find((s) => s.id === base.activeSheetId);
            if (base.id !== baseBook.id || s.id !== baseSheet.id) throw new Error('工作表已切换，请关闭并重新打开流程');
            const range = $('#flow-scope').value === 'all' ? [0, 0, s.columns.length - 1, s.data.length - 1] : ctx.selection();
            if (!range) throw new Error('请先选择完整行区域，或明确切换为整张工作表');
            const mapping = Array.from(dialog.querySelectorAll('[data-flow-map]')).map((el) => Number(el.value));
            recipes.resolveMapping(flow, s, mapping);
            const model = ctx.model();
            if (!model.configured) throw new Error('请先在模型设置中配置 API Key');
            const req = {
                workflow: flow,
                workbookId: base.id,
                sheetId: s.id,
                revision: base.revision,
                providerId: model.providerId,
                model: model.model,
                mapping,
                range,
                trial,
            };
            $('#flow-result').innerHTML = '';
            status('正在创建预览…');
            setBusy(true);
            activeRun = await api('/workflow-runs', 'POST', req);
            while (!disposed && activeRun.status === 'running') {
                status(`已完成 ${activeRun.completed} / ${activeRun.total} 个步骤，原表未修改。`);
                await new Promise((resolve) => setTimeout(resolve, 350));
                if (disposed) break;
                activeRun = await api('/workflow-runs/' + activeRun.id);
            }
            if (disposed) return;
            if (activeRun.status !== 'completed')
                throw new Error(activeRun.status === 'cancelled' ? '流程已取消，原表未修改。' : activeRun.error || '流程未完成');
            const result = activeRun.result;
            status(
                trial
                    ? `${Math.min(3, range[3] - range[1] + 1)} 行试跑完成。检查后可生成整个范围的预览。`
                    : `流程预览完成：${result.changes.length} 项变化，尚未写入。`
            );
            $('#flow-result').innerHTML = `<div class="flow-preview"><ol>${activeRun.steps
                .map((s) => `<li>${esc(s.name)}：${s.report ? '报告已生成' : s.changes + ' 项变化'}</li>`)
                .join('')}</ol><div class="flow-diff"><table><thead><tr><th>步骤 / 位置</th><th>原内容</th><th>建议内容</th></tr></thead><tbody>${result.changes
                .map((c) => `<tr><td>${esc(c.step)} / ${esc(c.position)}</td><td>${esc(c.before)}</td><td>${esc(c.after)}</td></tr>`)
                .join('')}</tbody></table></div>${result.reports
                .map((r, i) => `<button class="secondary" data-flow-report="${i}">查看报告：${esc(r.title)}</button>`)
                .join('')}${!trial && result.changes.length ? '<button class="primary" id="flow-apply">一次应用全部变化</button>' : ''}</div>`;
            dialog
                .querySelectorAll('[data-flow-report]')
                .forEach((b) => (b.onclick = () => showReport(result.reports[Number(b.dataset.flowReport)], ctx.modal, fail)));
            if ($('#flow-apply'))
                $('#flow-apply').onclick = async () => {
                    const button = $('#flow-apply');
                    button.disabled = true;
                    try {
                        await ctx.apply(result.next, base);
                        status('已应用全部步骤，可使用主工具栏一次撤销。');
                        button.textContent = '已应用';
                    } catch (e) {
                        status(e.message, true);
                        button.textContent = '预览已过期，请重新生成';
                    }
                };
        } catch (e) {
            status(e.message, true);
        } finally {
            if (!disposed) setBusy(false);
        }
    }
    function setBusy(busy) {
        dialog
            .querySelectorAll(
                '.flow-library button,.flow-editor button,.flow-editor input,.flow-editor textarea,.flow-editor select,.flow-mappings select,#flow-scope,#flow-trial,#flow-generate'
            )
            .forEach((b) => (b.disabled = busy));
        $('#flow-cancel').hidden = !busy;
        if (!busy) {
            const first = dialog.querySelector('[data-move="0"]');
            if (first) first.disabled = true;
            if (draft.steps.length === 1) dialog.querySelector('[data-remove]').disabled = true;
            if (draft.steps.length >= 8) {
                $('#flow-add').disabled = true;
                $('#flow-add-report').disabled = true;
            }
        }
    }
    $('#flow-new').onclick = () => {
        try {
            fresh();
        } catch (e) {
            fail(e);
        }
    };
    $('#flow-import').onclick = () => $('#flow-file').click();
    $('#flow-file').onchange = async (e) => {
        try {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 200000) throw new Error('流程文件不能超过 200 KB');
            const flow = recipes.Workflow.parse(JSON.parse(await file.text()));
            flow.id = crypto.randomUUID();
            await api('/workflows', 'POST', flow);
            library = await api('/workflows');
            draft = copy(flow);
            render();
            list();
            status('已导入为新的流程副本，请检查要求和字段映射。');
        } catch (e) {
            fail(e);
        }
    };
    dialog.addEventListener('close', () => {
        disposed = true;
        if (activeRun?.status === 'running') void api('/workflow-runs/' + activeRun.id + '/cancel', 'POST', {}).catch(() => {});
    });
    draft = copy(all().find((f) => f.id === initialId) || all()[0]);
    render();
    list();
    return dialog;
}
