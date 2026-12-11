const express = require('express');
const path = require('node:path');
const app = express();
// No API, keys, uploads or external model requests: deploy this directory on any static host.
app.use('/gezhi-sheets', express.static(path.join(__dirname, '../demo-dist')));
app.use('/', express.static(path.join(__dirname, '../demo-dist')));
app.listen(Number(process.env.PORT || 8005), '127.0.0.1', () => console.log('格知 AI 示例：http://127.0.0.1:' + (process.env.PORT || 8005) + '/gezhi-sheets/'));
