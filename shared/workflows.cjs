const { z } = require('zod');
const Name = z.string().trim().min(1).max(120);
const Step = z
    .object({
        name: Name,
        kind: z.enum(['fill', 'clean', 'formula', 'operate', 'report']),
        instruction: z.string().trim().min(1).max(12000),
        fields: z.array(Name).max(10).default([]),
        cleanMode: z.enum(['normalize', 'split', 'missing', 'duplicates']).default('normalize'),
        targets: z.array(z.string().max(120)).max(10).default([]),
    })
    .strict();
const Workflow = z
    .object({
        format: z.literal('gezhi-workflow/v1'),
        id: z.string().uuid(),
        name: Name,
        description: z.string().max(500).default(''),
        inputColumns: z.array(Name).min(1).max(100),
        steps: z.array(Step).min(1).max(8),
    })
    .strict()
    .superRefine((flow, ctx) => {
        if (new Set(flow.inputColumns).size !== flow.inputColumns.length) ctx.addIssue({ code: 'custom', message: '输入字段名不能重复' });
        for (const step of flow.steps) {
            if (
                new Set(step.fields).size !== step.fields.length ||
                ((step.kind === 'fill' || (step.kind === 'clean' && step.cleanMode === 'split')) && !step.fields.length)
            )
                ctx.addIssue({ code: 'custom', message: '输出字段不能为空或重复' });
            if (step.kind === 'report' && step !== flow.steps.at(-1)) ctx.addIssue({ code: 'custom', message: '分析报告必须放在最后一步' });
            if (step.targets.length && step.targets.length !== (step.kind === 'formula' ? 1 : step.fields.length))
                ctx.addIssue({ code: 'custom', message: '输出映射数量不匹配' });
        }
    });
const FlowRunRequest = z
    .object({
        workflow: Workflow,
        workbookId: z.string().uuid(),
        sheetId: z.string().uuid(),
        revision: z.number().int().nonnegative(),
        providerId: z.enum(['glm', 'kimi', 'doubao', 'deepseek', 'qwen']),
        model: z.string().min(1).max(180),
        mapping: z.array(z.number().int().min(0).max(99)).min(1).max(100),
        range: z.tuple([z.number().int().min(0), z.number().int().min(0), z.number().int().min(0), z.number().int().min(0)]),
        trial: z.boolean().default(false),
    })
    .strict();
function resolveMapping(flow, sheet, mapping) {
    if (mapping.length !== flow.inputColumns.length || new Set(mapping).size !== mapping.length || mapping.some((x) => !sheet.columns[x]))
        throw new Error('请为每个输入字段选择不同的有效列');
    return Object.assign(Object.create(null), Object.fromEntries(flow.inputColumns.map((name, i) => [name, mapping[i]])));
}
function resolveStep(step, aliases, sheet) {
    const instruction = step.instruction.replace(/\{\{([^{}]+)\}\}/g, (_, name) => {
        if (aliases[name] === undefined) throw new Error('流程引用了未定义字段：' + name);
        return `“${sheet.columns[aliases[name]].title}”列`;
    });
    const targets = (step.targets.length ? step.targets : step.kind === 'formula' ? [''] : step.fields.map(() => '')).map((name) => {
        if (!name) return -1;
        if (aliases[name] === undefined) throw new Error('找不到覆盖目标字段：' + name);
        return aliases[name];
    });
    return { instruction, targets };
}
function presetWorkflows() {
    const make = (id, name, description, inputColumns, steps) => Workflow.parse({ format: 'gezhi-workflow/v1', id, name, description, inputColumns, steps });
    return [
        make(
            'c31902b1-0e25-47cc-b003-6014e6f22101',
            '客户反馈 → 跟进摘要',
            '提取类别与摘要，再标出需要跟进的记录。',
            ['客户原话', '跟进状态'],
            [
                {
                    name: '提取需求',
                    kind: 'fill',
                    instruction: '从{{客户原话}}逐行提取需求类别与一句话摘要；原文未提供的信息留空。',
                    fields: ['需求类别', '需求摘要'],
                },
                { name: '标记待跟进', kind: 'operate', instruction: '把{{跟进状态}}等于“待跟进”的单元格标为黄色。' },
            ]
        ),
        make(
            'c31902b1-0e25-47cc-b003-6014e6f22102',
            '商品资料 → 中文简介',
            '先翻译，再依据原始资料生成简洁商品说明。',
            ['商品资料'],
            [
                { name: '翻译资料', kind: 'fill', instruction: '将{{商品资料}}翻译成中文，保留数字、规格与事实。', fields: ['中文资料'] },
                { name: '生成简介', kind: 'fill', instruction: '根据{{中文资料}}生成一句简洁商品简介，不增加原文没有的卖点。', fields: ['商品简介'] },
            ]
        ),
        make(
            'c31902b1-0e25-47cc-b003-6014e6f22103',
            '采购明细 → 供应商报告',
            '计算每笔金额，再按供应商汇总并生成报告。',
            ['供应商', '数量', '单价'],
            [
                { name: '计算金额', kind: 'formula', instruction: '计算{{数量}}乘以{{单价}}。', fields: [] },
                { name: '汇总采购', kind: 'report', instruction: '按{{供应商}}分组，对{{计算结果}}求和，按金额降序列出前五名，生成柱状图。' },
            ]
        ),
    ];
}
module.exports = { Workflow, FlowRunRequest, resolveMapping, resolveStep, presetWorkflows };
