const path = require('node:path');
const webpack = require('webpack');
const base = require('./webpack.app.config.cjs');
module.exports = {
    ...base,
    output: { ...base.output, path: path.resolve(__dirname, 'demo-dist'), publicPath: 'auto' },
    plugins: [...base.plugins.filter((p) => !(p instanceof webpack.DefinePlugin)), new webpack.DefinePlugin({ __GEZHI_DEMO__: 'true' })],
};
