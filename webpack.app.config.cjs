const path = require('node:path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const webpack = require('webpack');
module.exports = {
    mode: 'production',
    entry: './app/main.js',
    output: { path: path.resolve(__dirname, 'app-dist'), filename: 'app.js', clean: true },
    devtool: false,
    module: {
        rules: [
            { test: /\.css$/, use: ['style-loader', 'css-loader'] },
            { test: /\.(woff2?|ttf|eot|svg)$/, type: 'asset/resource' },
        ],
    },
    plugins: [
        new webpack.DefinePlugin({ __GEZHI_DEMO__: 'false' }),
        new HtmlWebpackPlugin({ template: './app/index.html', favicon: './docs/assets/logo.svg' }),
    ],
    performance: { hints: false },
};
