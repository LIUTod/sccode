/** The fake model's part of one area: the browser. It opens a page, fills and presses what it finds there by name. */

import type { Asked, Script } from './kit.ts';

const textOf = (message: Asked['messages'][number]): string => (message.role === 'assistant' ? '' : message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'));
const command = (name: string, args: unknown) => ({ tool: 'shell', args: { command: `sccode call browser.${name} '${JSON.stringify(args)}'` } });

/** A page of the project's own, to be asked about before anything is done on it. */
const ADDRESS = '<!doctype html><meta charset="utf-8"><title>收货信息</title><h1>收货信息</h1><label>收货地址 <textarea rows="3" cols="40"></textarea></label><button onclick="document.title = String.fromCharCode(24050, 20445, 23384)">保存地址</button>';

/** A page of the project's own with something wrong in its script, and a button at a place the walk knows. */
const GOODS = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>示例商品</title><style>*{box-sizing:border-box}body{margin:0;height:2400px;font:15px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}main{position:absolute;left:40px;top:40px;width:460px;height:300px;padding:24px;background:#fff;border:1px solid #e3e8ef;border-radius:12px}h1{margin:0 0 8px;font-size:22px}p{margin:0}.buy{position:absolute;left:24px;top:200px;width:160px;height:44px;border:0;border-radius:8px;background:#2f6fed;color:#fff;font:inherit}</style><main><h1>台灯</h1><p>三档亮度，¥129.00</p><button class="buy" onclick="document.title = 1">立即购买</button></main><script src="stock.js"></script><script>console.error("库存读取失败"); stock.show();</script></html>`;

/** As large as the icons of many pages are: where it is shown says how large it is there. */
const ICON = `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="56" fill="#2f6fed"/><path d="M64 128h128M128 64v128" stroke="#fff" stroke-width="28"/></svg>')}">`;
/** A page of the project's own to be worked on, everything at a place the walk knows; its title is when it was last pressed. */
const BOOKING = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>示例预订</title>${ICON}<style>*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}main,aside{position:absolute;top:40px;height:660px;background:#fff;border:1px solid #e3e8ef;border-radius:12px}main{left:40px;width:560px}aside{left:660px;width:560px}h1,h2{margin:0;padding:24px;font-size:22px}h2{font-size:17px}main>*,aside>*{position:absolute}label{color:#5b6675;font-size:13px}input,button,.grip{height:40px;border:1px solid #cfd7e2;border-radius:8px;background:#fff;font:inherit;color:inherit}input{width:320px;padding:0 12px}.main{width:160px;border:0;background:#2f6fed;color:#fff}ul{margin:0;padding:6px;width:440px;height:260px;overflow:auto;border:1px solid #e3e8ef;border-radius:8px;list-style:none}li button{width:100%;margin:3px 0;border:0;background:#f5f7fa;text-align:left;padding:0 12px}.track{left:24px;top:469px;width:440px;height:6px;border-radius:3px;background:#e3e8ef}.grip{left:24px;top:452px;width:40px;display:grid;place-items:center;user-select:none}</style><main><h1>会议室预订</h1><label style="left:24px;top:90px">联系人</label><input aria-label="联系人" style="left:24px;top:114px"><label style="left:24px;top:180px">访问密码</label><input aria-label="访问密码" type="password" style="left:24px;top:204px"><button class="main" style="left:24px;top:300px">确认预订</button><p style="left:24px;top:580px;margin:0">已按下 <b>0</b> 次</p></main><aside><h2>可选时段</h2><ul aria-label="时段" style="left:24px;top:80px">${Array.from({ length: 16 }, (_, n) => `<li><button>${String(8 + Math.floor(n / 2)).padStart(2, '0')}:${n % 2 === 0 ? '00' : '30'}</button></li>`).join('')}</ul><label style="left:24px;top:400px">参会人数</label><div class="track"></div><div class="grip" role="button" aria-label="人数">4</div><button style="left:424px;top:616px;width:120px">清空</button></aside><script>addEventListener("mousedown", () => { document.title = "按下 " + Date.now(); document.querySelector("b").textContent -= -1; }, true); const grip = document.querySelector(".grip"); let from; grip.addEventListener("mousedown", (e) => { from = e.clientX - grip.offsetLeft; }); addEventListener("mousemove", (e) => { if (from === undefined) return; const x = Math.max(24, Math.min(424, e.clientX - from)); grip.style.left = x + "px"; grip.textContent = 4 + Math.round((x - 24) / 40); }); addEventListener("mouseup", () => { from = undefined; });</script></html>`;

/** A page the agent makes and shows. */
const LIST = '<!doctype html><html lang="zh"><meta charset="utf-8"><title>商品清单</title><style>body{margin:0;padding:40px;font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}li{padding:6px 0}</style><h1>商品清单</h1><ul><li>台灯 ¥129.00</li><li>书架 ¥499.00</li><li>地毯 ¥259.00</li></ul></html>';

/** The same page as it is changed later: with a field at a place the walk knows, then with another title too. */
const SEARCHED = LIST.replace('<title>商品清单', '<title>商品清单（可搜索）').replace('</h1>', '</h1><input aria-label="搜索商品" placeholder="搜索商品" style="position:absolute;left:240px;top:44px;width:280px;height:40px;padding:0 12px;border:1px solid #cfd7e2;border-radius:8px;font:inherit">').replace('</ul>', '<li>挂钟 ¥89.00</li></ul>');
const RENAMED = SEARCHED.replace('<title>商品清单（可搜索）', '<title>家居清单').replace('<h1>商品清单', '<h1>家居清单');

/** A page that is laid out otherwise on a phone; its button stands at a place the walk knows. */
const SHELF = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>示例书架</title><style>*{box-sizing:border-box}body{margin:0;font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}header{height:72px;padding:0 20px;display:flex;align-items:center;gap:24px;background:#fff;border-bottom:1px solid #e3e8ef}header b{font-size:20px}nav{display:flex;gap:20px;color:#5b6675}main{padding:20px;display:grid;grid-template-columns:repeat(4,1fr);gap:16px}section{height:200px;padding:16px;background:#fff;border:1px solid #e3e8ef;border-radius:12px}button{display:none}@media (max-width:600px){nav{display:none}button{display:block;position:absolute;left:290px;top:16px;width:80px;height:40px;border:0;border-radius:8px;background:#2f6fed;color:#fff;font:inherit}main{grid-template-columns:1fr 1fr}}</style><header><b>书架</b><nav><span>小说</span><span>历史</span><span>设计</span></nav></header><button onclick="document.title = '目录已打开'">目录</button><main>${Array.from({ length: 12 }, (_, n) => `<section>第 ${String(n + 1)} 本</section>`).join('')}</main></html>`;

/** A site's check that a person is there, before its prices: its button is pressed by the walk's own mouse. Made up; its place is known. */
const CHECK = '<!doctype html><html lang="zh"><meta charset="utf-8"><title>安全验证</title><style>*{box-sizing:border-box}body{margin:0;font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}main{position:absolute;left:40px;top:40px;width:560px;height:260px;padding:28px;background:#fff;border:1px solid #e3e8ef;border-radius:12px}h1{margin:0 0 8px;font-size:22px}p{margin:0}a{position:absolute;left:28px;top:170px;width:200px;height:48px;display:grid;place-items:center;border:1px solid #cfd7e2;border-radius:8px;background:#fff;color:inherit;text-decoration:none}</style><main class="captcha"><h1>shop.example</h1><p>请完成人机验证后继续访问。</p><a href="price.html">确认</a></main></html>';
const PRICES = '<!doctype html><html lang="zh"><meta charset="utf-8"><title>示例价格</title><style>body{margin:0;padding:40px;font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}</style><h1>台灯</h1><p>售价 ¥129.00，有货。</p></html>';

export const script: Script = (request, kit) => {
  // The person's last words: the program's own (that they took the pages) may stand after them.
  const from = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  if (from < 0) return undefined;
  const asked = textOf(request.messages[from]!);
  const step = request.messages.slice(from + 1).filter((message) => message.role === 'assistant').length;
  const all = request.messages.map(textOf);
  /** The number the page last read gives to what is called this. */
  const ref = (kind: string, name: string): string => all.flatMap((text) => [...text.matchAll(new RegExp(`\\[(e\\d+) ${kind} "${name}"`, 'g'))].map((found) => found[1]!)).at(-1) ?? 'e1';
  if (asked.includes('在浏览器中核对收货信息')) {
    return (async () => {
      await kit.wait(200);
      if (step === 0) return kit.call([{ tool: 'shell', args: { command: `mkdir -p out && printf '%s' '${ADDRESS}' > out/收货信息.html && sccode call browser.open "{\\"url\\":\\"file://$PWD/out/收货信息.html\\"}"` } }], '在浏览器中打开收货信息页面。');
      if (step === 1) return kit.call([command('type', { ref: ref('textbox', '收货地址'), text: '上海市示例路 100 号\n3 号楼 1201' })]);
      if (step === 2) return kit.call([command('eval', { js: 'const box = document.querySelector("textarea");\ndocument.title = box.value === "" ? "empty" : "filled";\nbox.value.length' })]);
      if (step === 3) return kit.call([command('click', { ref: ref('button', '保存地址') })]);
      return kit.say('收货地址已填写并保存。');
    })();
  }
  if (asked.includes('制作商品清单页并展示')) {
    if (step === 0) return Promise.resolve(kit.call([{ tool: 'write', args: { path: 'out/清单.html', content: LIST } }], '编写商品清单页。'));
    if (step === 1) return Promise.resolve(kit.call([{ tool: 'shell', args: { command: 'sccode call browser.open "{\\"url\\":\\"file://$PWD/out/清单.html\\"}"' } }]));
    if (step === 2) return Promise.resolve(kit.call([command('show', { page: 1 })]));
    return kit.say('商品清单页已完成，包含三件商品和价格。');
  }
  const changes = asked.includes('给商品清单页加上搜索框') ? SEARCHED : asked.includes('把商品清单页改名为家居清单') ? RENAMED : undefined;
  if (changes !== undefined) return step === 0 ? Promise.resolve(kit.call([{ tool: 'write', args: { path: 'out/清单.html', content: changes } }])) : kit.say('商品清单页已更改。');
  if (asked.includes('再次展示商品清单页')) {
    return step === 0 ? Promise.resolve(kit.call([command('show', { page: 1 })])) : kit.say('商品清单页在浏览器最前。');
  }
  if (asked.includes('在示例网站查询台灯价格')) {
    const again = all.slice(0, from).some((text) => text.includes('check.html'));
    if (step > 0) return kit.say(all.at(-1)!.includes('129.00') ? '台灯在该网站售价 ¥129.00，有货。' : '该网站要求人工验证，已跳过，未取得价格。');
    return Promise.resolve(kit.call([{ tool: 'shell', args: { command: `mkdir -p out && printf '%s' '${CHECK}' > out/check.html && printf '%s' '${PRICES}' > out/price.html && sccode call browser.open "{\\"url\\":\\"file://$PWD/out/check.html\\"${again ? ',\\"page\\":1' : ''}}"` } }], '打开示例网站。'));
  }
  if (asked.includes('在浏览器中检查商品页面')) {
    return (async () => {
      await kit.wait(200);
      if (step === 0) return kit.call([{ tool: 'shell', args: { command: `mkdir -p out && printf '%s' '${GOODS}' > out/商品.html && sccode call browser.open "{\\"url\\":\\"file://$PWD/out/商品.html\\"}"` } }], '在浏览器中打开商品页面。');
      if (step === 1) return kit.call([command('errors', { page: 1 })]);
      return kit.say('页面引用的 `stock.js` 不存在，因此库存无法显示。');
    })();
  }
  if (asked.includes('查看书架页在手机上的样子')) {
    if (step === 0) return Promise.resolve(kit.call([{ tool: 'write', args: { path: 'out/书架.html', content: SHELF } }, { tool: 'shell', args: { command: 'sccode call browser.open "{\\"url\\":\\"file://$PWD/out/书架.html\\"}"' } }], '打开书架页。'));
    if (step === 1) return Promise.resolve(kit.call([command('size', { width: 390 })]));
    return step === 2 ? Promise.resolve(kit.call([command('screenshot', {})])) : kit.say('手机宽度下，书架为两列，导航收进目录按钮。');
  }
  if (asked.includes('在浏览器中打开预订页面')) {
    if (step > 0) return kit.say('预订页面已打开。');
    return Promise.resolve(kit.call([{ tool: 'shell', args: { command: `mkdir -p out && printf '%s' '${BOOKING}' > out/预订.html && sccode call browser.open "{\\"url\\":\\"file://$PWD/out/预订.html\\"}"` } }], '在浏览器中打开预订页面。'));
  }
  // One or two acts, then a while in which nothing is done: what is shown of them is looked at meanwhile.
  const acts = /^在预订页面(.+)$/m.exec(asked)?.[1]?.split('，然后');
  if (acts !== undefined) {
    return (async () => {
      if (step > 0) await kit.wait(step < acts.length ? 1500 : 4000);
      const [, what, name = ''] = /^(点击|输入|滚动|拖动)「(.+)」$/.exec(acts[step] ?? '') ?? [];
      if (what === '点击') return kit.call([command('click', { ref: ref('button', name) })]);
      if (what === '输入') return kit.call([command('type', { ref: ref('textbox', name), text: 'not-a-real-one' })]);
      if (what === '滚动') return kit.call([command('scroll', { ref: ref('button', name), down: 180 })]);
      if (what === '拖动') return kit.call([command('drag', { ref: ref('button', name), right: 240 })]);
      return kit.say('已完成。');
    })();
  }
  if (asked.includes('把这个按钮改宽一些')) return kit.say('按钮的宽度已改为 200 像素。');
  const site = /http:\/\/127\.0\.0\.1:\d+/.exec(asked)?.[0];
  if (asked.includes('在浏览器中登录') && site !== undefined) {
    return (async () => {
      await kit.wait(step === 0 ? 400 : 1500);
      if (step === 0) return kit.call([command('open', { url: `${site}/login` })], '在浏览器中打开登录页面。');
      if (step === 1) return kit.call([command('type', { ref: ref('textbox', '邮箱'), text: 'demo@example.com' })]);
      if (step === 2) return kit.call([command('type', { ref: ref('textbox', '密码'), text: 'not-a-real-one' })]);
      if (step === 3) return kit.call([command('click', { ref: ref('button', '登录') })]);
      return kit.say('已登录。订单 #2040 的状态为待付款。');
    })();
  }
  if (asked.includes('在浏览器中前往支付')) {
    return (async () => {
      await kit.wait(1200);
      if (step === 0) return kit.call([command('click', { ref: ref('link', '前往支付') })]);
      return kit.say('支付页面已打开，金额为 ¥129.00。');
    })();
  }
  if (asked.includes('在浏览器中查看库存') && site !== undefined) {
    return (async () => {
      await kit.wait(300);
      if (step === 0) return kit.call([command('open', { url: `${site}/slow` })]);
      return kit.say('库存页面已读取。');
    })();
  }
  return undefined;
};
