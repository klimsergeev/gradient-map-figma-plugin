// Сборка двух бандлов Figma-плагина:
//   1) main thread  -> dist/code.js (iife)
//   2) UI thread    -> JS инлайнится в dist/ui.html (Figma требует один HTML-файл)
// Флаг --watch включает пересборку обоих бандлов.

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const watch = process.argv.includes('--watch');

const distDir = path.join(__dirname, 'dist');
const htmlTemplatePath = path.join(__dirname, 'src', 'ui', 'ui.html');

// Конфиг main-бандла.
// target es2017: песочница main-треда Figma не поддерживает ?? и ?. (es2020) —
// esbuild при target < es2020 транспилирует их в совместимый код.
const mainConfig = {
    entryPoints: [path.join(__dirname, 'src', 'main', 'code.ts')],
    bundle: true,
    outfile: path.join(distDir, 'code.js'),
    target: 'es2017',
    format: 'iife',
};

// Конфиг UI-бандла: сначала собираем JS в память, затем инлайним в HTML
const uiConfig = {
    entryPoints: [path.join(__dirname, 'src', 'ui', 'ui.ts')],
    bundle: true,
    target: 'es2020',
    format: 'iife',
    write: false, // отдаём результат в outputFiles, не пишем на диск
    loader: {
        '.css': 'text',
    },
};

// Инлайн собранного UI JS в HTML-шаблон -> dist/ui.html
function writeUiHtml(jsCode) {
    const template = fs.readFileSync(htmlTemplatePath, 'utf8');
    const marker = '<!-- Скрипт UI инлайнится сюда при сборке (esbuild.config.js) -->';
    const scriptTag = `<script>${jsCode}</script>`;
    const html = template.includes(marker)
        ? template.replace(marker, scriptTag)
        : template.replace('</body>', `${scriptTag}\n</body>`);
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, 'ui.html'), html);
}

// Плагин esbuild: после каждой сборки UI пересобирает dist/ui.html
const inlineHtmlPlugin = {
    name: 'inline-ui-html',
    setup(build) {
        build.onEnd((result) => {
            if (result.errors.length > 0) return;
            const out = result.outputFiles && result.outputFiles[0];
            if (out) {
                writeUiHtml(out.text);
                console.log('[ui] dist/ui.html собран');
            }
        });
    },
};

async function run() {
    if (watch) {
        const mainCtx = await esbuild.context(mainConfig);
        const uiCtx = await esbuild.context({
            ...uiConfig,
            plugins: [inlineHtmlPlugin],
        });
        await Promise.all([mainCtx.watch(), uiCtx.watch()]);
        console.log('[watch] слежу за изменениями...');
    } else {
        await esbuild.build(mainConfig);
        console.log('[main] dist/code.js собран');
        const uiResult = await esbuild.build(uiConfig);
        writeUiHtml(uiResult.outputFiles[0].text);
        console.log('[ui] dist/ui.html собран');
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
