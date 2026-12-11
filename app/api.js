export const DEMO = typeof __GEZHI_DEMO__ !== 'undefined' && __GEZHI_DEMO__;
const demoReady = typeof __GEZHI_DEMO__ !== 'undefined' && __GEZHI_DEMO__ ? import('./demo-api.js') : null;
export async function api(path, method = 'GET', body) {
    if (demoReady) return (await demoReady).demoApi(path, method, body);
    let response;
    try {
        response = await fetch('/api' + path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        throw new Error('无法连接本地服务，请确认 格知 AI 正在运行');
    }
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data.error || '请求失败');
        error.code = data.code;
        error.status = response.status;
        throw error;
    }
    return data;
}
export function subscribeJob(id, onMessage, onError) {
    if (demoReady) {
        let closed = false,
            subscription;
        demoReady
            .then((d) => {
                if (!closed) subscription = d.demoSubscribe(id, onMessage, onError);
            })
            .catch(onError);
        return {
            close() {
                closed = true;
                subscription?.close();
            },
        };
    }
    const stream = new EventSource('/api/ai/jobs/' + id + '/events');
    stream.onmessage = (event) => {
        try {
            onMessage(JSON.parse(event.data));
        } catch (e) {
            onError(e);
        }
    };
    stream.onerror = onError;
    return stream;
}
