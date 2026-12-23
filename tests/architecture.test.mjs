// 对发布目录与运行时代码的边界做快速检查，浏览器行为另行验证。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { themeKeys } from '../src/bridge/protocol.js';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');

function files(folder) {
    return readdirSync(new URL(folder, root), { withFileTypes: true }).flatMap(entry => {
        const name = folder + entry.name;
        return entry.isDirectory() ? files(name + '/') : [name];
    });
}

test('酒馆只加载 JS 入口，测试与 Node 依赖不能进入运行代码', () => {
    const manifest = JSON.parse(read('manifest.json'));
    assert.equal(manifest.js, 'index.js');
    assert.ok(!manifest.css);
    assert.equal(manifest.generate_interceptor, 'gufaBeforeGeneration');
    assert.equal(manifest.version, JSON.parse(read('package.json')).version);
    assert.match(read('index.js'), /from ['"]\.\/src\/host\//);
    for (const file of ['index.js', ...files('src/')]) {
        const source = read(file);
        assert.match(source, /^(?:\/\/|\/\*|<!--)/, file);
        assert.doesNotMatch(source, /['"](?:node:|(?:\.\.?\/)*tests\/)|\.test\.m?js\b/, file);
        if (!file.endsWith('.js')) continue;
        for (const [, path] of source.matchAll(/\b(?:from|import)\s*['"](\.[^'"]+)['"]/g)) {
            const url = new URL(path, new URL(file, root));
            assert.ok(url.href.startsWith(new URL('src/', root).href), file + ' imports ' + path);
            assert.ok(readFileSync(url).length, path);
        }
    }
});

test('面板和楼层各自加载本地样式，不导入酒馆适配层和全局对象', () => {
    for (const name of ['floor', 'panel']) {
        const html = read('src/ui/' + name + '.html');
        assert.deepEqual(Array.from(html.matchAll(/<link[^>]+href="([^"]+)"/g), m => m[1]),
            ['./theme.css', './' + name + '.css']);
        assert.ok(html.includes('type="module" src="./' + name + '.js"'));
    }
    for (const file of files('src/ui/')) {
        const source = read(file);
        assert.doesNotMatch(source, /@import\b|url\(|\bSillyTavern\b|\/host\/|(?:parent|top)\s*[.[]|\b(?:fetch|localStorage|sessionStorage)\b/, file);
        if (file !== 'src/ui/client.js') assert.doesNotMatch(source, /window\.parent\b|\.postMessage\(/, file);
    }
    for (const file of files('src/host/')) {
        assert.doesNotMatch(read(file), /contentDocument|createElement\(['"](?:link|style)['"]\)|\.css['"]/, file);
    }
});

test('主题允许列表恰好包含指定的五个变量', () => {
    assert.deepEqual([...themeKeys].sort(), [
        '--SmartThemeBlurTintColor', '--SmartThemeBodyColor', '--SmartThemeBorderColor',
        '--mainFontFamily', '--monoFontFamily',
    ]);
    const css = read('src/ui/theme.css');
    for (const key of themeKeys) assert.ok(css.includes('var(' + key + ','), key + ' 缺少回退值');
});
