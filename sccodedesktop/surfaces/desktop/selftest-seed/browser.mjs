// For the browser's walk: a small site on this computer (pages to sign in, to fill, to open another from, to scroll),
// and an address nobody answers at. Nothing outside this computer is reached.
import { createServer } from 'node:http';

const STYLE = `*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c2430;background:#f5f7fa}
header{display:flex;align-items:center;gap:24px;height:56px;padding:0 32px;background:#fff;border-bottom:1px solid #e3e8ef}header b{font-size:16px}header a{color:#4a5568;text-decoration:none}
main{max-width:960px;margin:0 auto;padding:28px 32px}.card{background:#fff;border:1px solid #e3e8ef;border-radius:12px;padding:20px;margin-bottom:16px}
h1{font-size:22px;margin:0 0 16px}label{display:block;margin:0 0 12px}label span{display:block;margin-bottom:4px;font-size:13px;color:#4a5568}
input,select{width:280px;height:38px;padding:0 12px;border:1px solid #cbd5e0;border-radius:8px;font:inherit;background:#fff}button,.b{display:inline-block;height:38px;padding:0 18px;line-height:36px;border:1px solid #2f6fed;border-radius:8px;background:#2f6fed;color:#fff;font:inherit;line-height:36px;text-decoration:none;cursor:pointer}
table{width:100%;border-collapse:collapse}td,th{padding:10px 8px;border-bottom:1px solid #edf0f5;text-align:left}.fixed{position:absolute;left:24px}`;
const ICON = `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#2f6fed"/><path d="M4 8h8M8 4v8" stroke="#fff" stroke-width="2"/></svg>')}">`;
const page = (title, body, script = '') => `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${title}</title>${ICON}<style>${STYLE}</style><body><header><b>示例商店</b><a href="/">订单</a><a href="/login">账户</a></header>${body}<script>${script}</script>`;

const ORDERS = Array.from({ length: 40 }, (_, n) => `<tr><td>#${2040 - n}</td><td>${['台灯', '键盘', '笔记本', '耳机'][n % 4]}</td><td>${['已发货', '待付款', '已完成'][n % 3]}</td><td>¥${(129 + n * 7).toFixed(2)}</td></tr>`).join('');
const PAGES = {
  '/': page('订单', `<main><h1>订单</h1><div class="card"><table><tr><th>编号</th><th>商品</th><th>状态</th><th>金额</th></tr>${ORDERS}</table></div></main>`, `addEventListener('scroll',()=>{document.title=scrollY>50?'订单（已滚动）':'订单'})`),
  '/login': page('登录', `<main><div class="card" style="max-width:360px;margin:40px auto"><h1>登录</h1><form action="/verify" method="post"><label><span>邮箱</span><input name="mail" type="email" autocomplete="off"></label><label><span>密码</span><input name="key" type="password" autocomplete="off"></label><button>登录</button></form></div></main>`),
  '/verify': page('订单详情', `<main><h1>订单 #2040</h1><div class="card"><table><tr><td>商品</td><td>台灯</td></tr><tr><td>状态</td><td>待付款</td></tr><tr><td>金额</td><td>¥129.00</td></tr></table></div><a class="b" href="/pay" target="_blank">前往支付</a></main>`),
  '/pay': page('支付确认', `<main><h1>支付确认</h1><div class="card"><p>应付金额 ¥129.00</p><button>确认支付</button></div></main>`),
  // Things to use by hand, each at a place the walk knows, in the first 290: on a screen 768 high the picture ends there.
  '/fields': page('表单', `<div class="fixed" style="top:80px"><input id="words" aria-label="文字" placeholder="输入文字"></div><div class="fixed" style="top:140px"><select id="kind" aria-label="种类"><option>标准</option><option>加急</option><option disabled>停用</option></select></div><div class="fixed" style="top:200px"><button id="ask">删除草稿</button></div><div class="fixed" style="top:200px;left:200px" id="note">双击选中 sample 文字</div><div class="fixed" style="top:140px;left:200px"><a class="b" href="/report.csv">下载报表</a></div>`,
    `const words=document.getElementById('words'),kind=document.getElementById('kind');words.addEventListener('input',()=>{document.title='文字：'+words.value});kind.addEventListener('change',()=>{document.title='种类：'+kind.value});document.getElementById('ask').addEventListener('click',()=>{document.title=confirm('删除这份草稿？')?'已删除':'已保留'})`),
};

export default async () => {
  const site = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://site.test').pathname;
    if (path === '/report.csv') {
      response.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="report.csv"' });
      return response.end('编号,金额\n2040,129.00\n');
    }
    const body = PAGES[path === '/slow' ? '/' : path];
    // One that takes its time: the agent is at work on it meanwhile.
    if (path === '/slow') return void setTimeout(() => response.end(body), 5000);
    response.writeHead(body === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': ['signed=1; Max-Age=86400; Path=/', 'look=plain; Max-Age=86400; Path=/'] });
    response.end(body ?? page('未找到', '<main><h1>未找到</h1></main>'));
  });
  const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
  const port = await listen(site);
  site.unref();
  const nobody = createServer();
  const dead = await listen(nobody);
  await new Promise((done) => nobody.close(done));
  return { SCCODE_SELFTEST_SITE: `${port} ${dead}` };
};
