import { DEMO } from './api.js';
import examples from '../shared/demo.cjs';
import { openWorkflows } from './workflow-ui.js';
const orderText = '张三订了 10 个黑色水杯，每个 35 元；李四订了 5 个蓝色水杯，每个 38 元。';
export function mountExperience(ctx) {
    const host = document.createElement('div');
    host.className = 'experience-bar';
    host.innerHTML = DEMO
        ? `<div class="experience-note"><strong>免 Key 示例体验</strong><span>固定示例响应 · 不调用真实 AI · 数据仅存当前浏览器</span></div><div class="experience-actions"><button data-scene="feedback">客户反馈</button><button data-scene="orders">文字订单</button><button data-scene="procurement">采购分析</button><a class="download-link" href="https://github.com/beiwocaishijia/gezhi-sheets/releases" target="_blank" rel="noopener noreferrer">下载 Windows 版 ↗</a></div>`
        : `<div class="experience-note"><strong>让重复工作，变成一个流程。</strong><span>保存处理步骤，下次换一份表继续用。</span></div><div class="experience-actions"><button id="open-workflows">我的 AI 流程</button><button id="open-scenarios">体验三个场景</button><a href="demo/" target="_blank" rel="noopener noreferrer">免 Key 示例 ↗</a></div>`;
    document.querySelector('.app-header').after(host);
    const openFlow = (id) => openWorkflows(ctx, id).catch((e) => ctx.toast(e.message, true));
    if (!DEMO) {
        host.querySelector('#open-workflows').onclick = () => openFlow();
        host.querySelector('#open-scenarios').onclick = () => {
            const dialog = ctx.modal(
                '从一个真实任务开始',
                `<p class="muted">载入合成示例到新的工作簿，再用你配置的模型处理。已有工作簿会保留。</p><div class="scenario-list"><button data-scene="feedback"><b>01 / 客户反馈</b><strong>原话变成跟进线索</strong><span>提取需求，再标出待跟进记录。</span></button><button data-scene="orders"><b>02 / 文字订单</b><strong>一句话变成明细表</strong><span>从文字中拆出客户、规格和数量。</span></button><button data-scene="procurement"><b>03 / 采购分析</b><strong>明细变成可分享的报告</strong><span>计算金额，汇总供应商，导出图表。</span></button></div>`
            );
            dialog.querySelectorAll('[data-scene]').forEach(
                (b) =>
                    (b.onclick = () =>
                        choose(b.dataset.scene)
                            .then(() => dialog.close())
                            .catch((e) => ctx.toast(e.message, true)))
            );
        };
    } else {
        document.body.classList.add('demo-mode');
        const model = document.querySelector('.model-controls');
        model.innerHTML = '<div class="demo-model-note">示例由固定响应驱动，不代表真实模型效果。表格修改、撤销和统计计算正常运行。</div>';
        // Keep the normal controls for state synchronization, but never show a secret input in the public build.
        model.insertAdjacentHTML(
            'beforeend',
            '<div hidden><select id="provider"></select><input id="model"><datalist id="models"></datalist><span id="model-state"></span></div>'
        );
        for (const id of ['settings', 'configure-key', 'import', 'new-book', 'sample-book']) document.getElementById(id).hidden = true;
        document.getElementById('instruction').readOnly = true;
        document.getElementById('fields').readOnly = true;
        document.getElementById('pasted-text').readOnly = true;
        document.querySelector('.privacy-note').textContent = '此处为固定示例体验；表格不会发送至任何模型厂商。';
        document.querySelector('.local-pill').textContent = '浏览器示例空间';
        document.querySelector('.file-bar').insertAdjacentHTML('beforeend', '<button id="demo-workflows" class="secondary">体验 AI 流程</button>');
        document.getElementById('demo-workflows').onclick = () => openFlow();
        host.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => choose(b.dataset.scene).catch((e) => ctx.toast(e.message, true))));
    }
    async function choose(scene) {
        await ctx.createBook(examples.demoBook(scene));
        if (scene === 'orders') ctx.selectTask('table', { text: orderText, instruction: '把这段文字订单整理成客户、商品、颜色、数量和单价。' });
        else if (scene === 'procurement') {
            ctx.selectTask('report', { instruction: '按供应商汇总采购金额，并列出前五名。' });
            const flow = await openWorkflows(ctx, 'c31902b1-0e25-47cc-b003-6014e6f22103');
            flow.querySelector('#flow-scope').value = 'all';
        } else {
            ctx.selectTask('fill', { instruction: '逐行提取需求类别和一句话摘要。没有提供的信息留空。' });
        }
    }
    if (DEMO) ctx.selectTask('fill', {});
}
