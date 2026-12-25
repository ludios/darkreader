// Pages that keep changing, for measuring what Dark Reader's Dynamic Mode costs after the theme is on.
// Every scenario has a page (HTML text) and `run`, which is serialized into the page and does the mutations.

const COLORS = ['#123456', '#fafafa', '#dddddd', 'rgb(20, 80, 160)', '#333', 'white', '#e8f0fe', 'rgba(0, 0, 0, 0.6)', '#0b57d0', '#c00'];

function rule(i, prefix = 'c') {
    const c = (k) => COLORS[(i + k) % COLORS.length];
    switch (i % 6) {
        case 0: return `.${prefix}${i} { color: ${c(0)}; background-color: ${c(1)}; }`;
        case 1: return `.${prefix}${i} { border: 1px solid ${c(2)}; padding: 2px; }`;
        case 2: return `.${prefix}${i}:hover { color: ${c(3)}; }`;
        case 3: return `.${prefix}${i} > span { margin: 0 2px; font-weight: 500; }`;
        case 4: return `.${prefix}${i} { color: var(--v${i % 20}); box-shadow: 0 1px 2px ${c(7)}; }`;
        default: return `.card .${prefix}${i} { background: linear-gradient(${c(4)}, ${c(5)}); }`;
    }
}

function rules(count, prefix) {
    return Array.from({length: count}, (_, i) => rule(i, prefix)).join('\n');
}

function card(i) {
    return `<div class="card c${i % 60}"><h3 class="t c${(i + 1) % 60}">Title ${i}</h3><p class="c${(i + 2) % 60}">Some text <a href="#" class="c${(i + 3) % 60}">a link</a> <span>and</span> <b>more</b></p><div class="f"><span class="c${(i + 4) % 60}">x</span></div></div>`;
}

// A card has 8 elements
function cards(count) {
    return Array.from({length: count}, (_, i) => card(i)).join('');
}

function page({elements = 3000, ruleCount = 300, head = '', body = '', script = ''}) {
    const vars = Array.from({length: 20}, (_, i) => `--v${i}: ${COLORS[i % COLORS.length]};`).join(' ');
    return `<!doctype html><html><head><meta charset="utf-8"><title>bench</title>
<style>:root { ${vars} } body { margin: 0; font: 14px sans-serif; color: #222; background: #fff; } .card { border-bottom: 1px solid #eee; } .card.on .t { color: #c00; } .on > p { background-color: #ffe; }
${rules(ruleCount)}</style>${head}</head><body><div id="app">${cards(Math.round(elements / 8))}</div>${body}<script>
const frames = (n, fn) => new Promise((resolve) => {
    let i = 0;
    const tick = () => {
        fn(i++);
        i < n ? requestAnimationFrame(tick) : resolve();
    };
    requestAnimationFrame(tick);
});
const tasks = (n, fn) => new Promise((resolve) => {
    let i = 0;
    const tick = () => {
        fn(i++);
        i < n ? setTimeout(tick) : resolve();
    };
    setTimeout(tick);
});
${script}
</script></body></html>`;
}

const boxes = (n) => `<div id="stage" style="position: relative; height: 400px; overflow: hidden">${Array.from({length: n}, (_, i) => `<div class="box c${i % 60}" style="position: absolute; left: ${(i % 20) * 60}px; top: ${Math.floor(i / 20) * 30}px; width: 50px; height: 20px">${i}</div>`).join('')}</div>`;

const row = `(i) => {
    const el = document.createElement('div');
    el.className = 'row c' + (i % 60);
    el.style.cssText = 'position: absolute; left: 0; width: 100%; height: 30px; top: ' + (i * 30) + 'px';
    el.innerHTML = '<span class="c1">Row ' + i + '</span><span style="color: ' + ['#345', '#a00', '#06c'][i % 3] + '">status</span><a href="#" class="c3">open</a><span>a</span><span>b</span><time>12:00</time>';
    return el;
}`;

const componentCSS = rules(12, 'w');

export const scenarios = {
    // The page animates what Dark Reader has nothing to do with
    'anim1': {
        page: page({body: boxes(1), script: `
            const box = document.querySelector('.box');
            window.__run = () => frames(180, (i) => box.style.transform = 'translateX(' + i + 'px)');
        `}),
    },
    'anim200': {
        page: page({body: boxes(200), script: `
            const all = [...document.querySelectorAll('.box')];
            window.__run = () => frames(180, (i) => all.forEach((box, k) => {
                box.style.transform = 'translateX(' + ((i + k) % 50) + 'px)';
                box.style.top = (Math.floor(k / 20) * 30 + i % 7) + 'px';
            }));
        `}),
    },
    // Each change is a color that Dark Reader has to change
    'animcolor200': {
        page: page({body: boxes(200), script: `
            const all = [...document.querySelectorAll('.box')];
            window.__run = () => frames(180, (i) => all.forEach((box, k) => {
                box.style.backgroundColor = 'hsl(' + ((i * 2 + k) % 360) + ', 60%, 80%)';
            }));
        `}),
    },
    // The same with 8 colors in all, and with colors that never repeat
    'animcolor200-few': {
        page: page({body: boxes(200), script: `
            const all = [...document.querySelectorAll('.box')];
            window.__run = () => frames(180, (i) => all.forEach((box, k) => {
                box.style.backgroundColor = 'hsl(' + ((i + k) % 8 * 45) + ', 60%, 80%)';
            }));
        `}),
    },
    'animcolor200-unique': {
        page: page({body: boxes(200), script: `
            const all = [...document.querySelectorAll('.box')];
            window.__run = () => frames(180, (i) => all.forEach((box, k) => {
                const n = i * 200 + k;
                box.style.backgroundColor = 'rgb(' + (n & 255) + ', ' + (n >> 8 & 255) + ', ' + (128 + (n >> 16)) + ')';
            }));
        `}),
    },
    // Rows with inline styles are removed and created while scrolling
    'vlist': {
        page: page({body: '<div id="list" style="position: relative; height: 600px; overflow: hidden"></div>', script: `
            const list = document.getElementById('list');
            const makeRow = ${row};
            let next = 0;
            for (; next < 40; next++) list.append(makeRow(next));
            window.__run = () => frames(180, () => {
                for (let k = 0; k < 2; k++) {
                    list.firstChild.remove();
                    list.append(makeRow(next++));
                }
            });
        `}),
    },
    // Rows are kept and get another position, text and color
    'vlist-recycle': {
        page: page({body: '<div id="list" style="position: relative; height: 600px; overflow: hidden"></div>', script: `
            const list = document.getElementById('list');
            const makeRow = ${row};
            let next = 0;
            for (; next < 40; next++) list.append(makeRow(next));
            const pool = [...list.children];
            window.__run = () => frames(180, () => {
                for (let k = 0; k < 2; k++) {
                    const el = pool[next % pool.length];
                    el.style.top = (next * 30) + 'px';
                    el.firstChild.textContent = 'Row ' + next;
                    el.children[1].style.color = ['#345', '#a00', '#06c'][next % 3];
                    next++;
                }
            });
        `}),
    },
    // Content without styles or shadow roots is added to a large page
    'append': {
        page: page({elements: 20000, script: `
            const app = document.getElementById('app');
            const html = ${JSON.stringify(cards(50))};
            window.__run = () => tasks(40, () => {
                const chunk = document.createElement('section');
                chunk.innerHTML = html;
                app.append(chunk);
            });
        `}),
    },
    // The same content, every card appended on its own, as frameworks do
    'append-each': {
        page: page({elements: 20000, script: `
            const app = document.getElementById('app');
            const template = document.createElement('template');
            template.innerHTML = ${JSON.stringify(card(7))};
            window.__run = () => tasks(40, () => {
                for (let k = 0; k < 50; k++) app.append(template.content.cloneNode(true));
            });
        `}),
    },
    // One element is added per frame to a large page, with an inline color that was used before, or never
    'samecolor': {
        page: page({elements: 20000, script: `
            const app = document.getElementById('app');
            window.__run = () => frames(60, (i) => {
                const el = document.createElement('span');
                el.style.color = 'rgb(10, 20, ' + (100 + i % 2) + ')';
                el.textContent = 'x';
                app.append(el);
            });
        `}),
    },
    'newcolor': {
        page: page({elements: 20000, script: `
            const app = document.getElementById('app');
            window.__run = () => frames(60, (i) => {
                const el = document.createElement('span');
                el.style.color = 'rgb(10, 20, ' + (100 + i) + ')';
                el.textContent = 'x';
                app.append(el);
            });
        `}),
    },
    'text200': {
        page: page({script: `
            const spans = [...document.querySelectorAll('.f > span')].slice(0, 200);
            window.__run = () => frames(120, (i) => spans.forEach((s, k) => s.textContent = String(i + k)));
        `}),
    },
    'classtoggle': {
        page: page({ruleCount: 2000, script: `
            const cardEls = [...document.querySelectorAll('.card')].slice(0, 200);
            window.__run = () => frames(120, () => cardEls.forEach((el) => el.classList.toggle('on')));
        `}),
    },
    // Style elements are added one by one to a head that already has 400
    'addstyle': {
        page: page({head: Array.from({length: 400}, (_, i) => `<style>.h${i} { color: ${COLORS[i % 10]}; } .h${i} b { background-color: ${COLORS[(i + 1) % 10]}; }</style>`).join(''), script: `
            window.__run = () => tasks(40, (i) => {
                const style = document.createElement('style');
                style.textContent = '.n' + i + ' { color: #246; } .n' + i + ' b { background-color: #eef; }';
                document.head.append(style);
            });
        `}),
    },
    // CSS-in-JS: rules are inserted into one sheet that has 2000
    'insertrule-task': {
        page: page({ruleCount: 50, script: `
            const style = document.createElement('style');
            document.head.append(style);
            const css = ${JSON.stringify(Array.from({length: 2060}, (_, i) => rule(i, 'j')))};
            for (let i = 0; i < 2000; i++) style.sheet.insertRule(css[i], i);
            window.__run = () => tasks(60, (i) => style.sheet.insertRule(css[2000 + i], style.sheet.cssRules.length));
        `}),
    },
    'insertrule-microtask': {
        page: page({ruleCount: 50, script: `
            const style = document.createElement('style');
            document.head.append(style);
            const css = ${JSON.stringify(Array.from({length: 2060}, (_, i) => rule(i, 'j')))};
            for (let i = 0; i < 2000; i++) style.sheet.insertRule(css[i], i);
            window.__run = () => tasks(6, async (t) => {
                for (let i = 0; i < 10; i++) {
                    await null;
                    style.sheet.insertRule(css[2000 + t * 10 + i], style.sheet.cssRules.length);
                }
            });
        `}),
    },
    // Web components with a style element in each shadow root
    'wc-style': {
        page: page({script: `
            customElements.define('x-card', class extends HTMLElement {
                constructor() {
                    super();
                    this.attachShadow({mode: 'open'}).innerHTML = '<style>${componentCSS.replaceAll('\n', ' ')}</style><div class="w0"><span class="w1">title</span><span class="w4">x</span><slot></slot></div>';
                }
            });
            const app = document.getElementById('app');
            window.__run = () => tasks(40, () => {
                for (let k = 0; k < 5; k++) {
                    const el = document.createElement('x-card');
                    el.textContent = 'content';
                    app.append(el);
                }
            });
        `}),
    },
    // Web components that all adopt one sheet
    'wc-adopted': {
        page: page({script: `
            const shared = new CSSStyleSheet();
            shared.replaceSync(${JSON.stringify(rules(36, 'w'))});
            customElements.define('x-card', class extends HTMLElement {
                constructor() {
                    super();
                    const root = this.attachShadow({mode: 'open'});
                    root.adoptedStyleSheets = [shared];
                    root.innerHTML = '<div class="w0"><span class="w1">title</span><span class="w4">x</span><slot></slot></div>';
                }
            });
            const app = document.getElementById('app');
            window.__run = () => tasks(40, () => {
                for (let k = 0; k < 5; k++) {
                    const el = document.createElement('x-card');
                    el.textContent = 'content';
                    app.append(el);
                }
            });
        `}),
    },
};
