import { describe, expect, it } from 'vitest';

import { plainly } from './plainly.ts';

const said = (command: string): string => ((its) => [its.saying?.zh ?? '运行', its.object].filter((one) => one !== '').join(' | '))(plainly(command));

describe('a command in plain words', () => {
  it.each([
    ['pnpm test cart', '运行测试 | pnpm test cart'],
    ['cd web && NODE_OPTIONS=--max-old-space-size=4096 /tmp/shop-tools/pnpm run build > /tmp/shop-tools/build2.log 2>&1', '构建 | pnpm run build'],
    ['pnpm --filter web run build', '构建 | pnpm --filter web run build'],
    ['npx vitest run session/jobs.test.ts 2>&1 | tail -20', '运行测试 | npx vitest run session/jobs.test.ts'],
    ['node_modules/.bin/tsc --noEmit -p .', '检查类型 | tsc --noEmit -p .'],
    ['npm ci', '安装依赖 | npm ci'],
    ['git status --short', '查看改动 | git status --short'],
    ['git -C sub log -3 --oneline', '查看提交历史 | git -C sub log -3 --oneline'],
    ['cat deploy/release.sh | head -60', '读取 | deploy/release.sh'],
    ["sed -n '10,40p' src/cart.ts", '读取 | src/cart.ts'],
    ['rg -n "export const" src', '搜索 | export const  src'],
    ['curl -s -o /dev/null -w "%{http_code}" https://shop.example/health', '请求 | https://shop.example/health'],
    ['sleep 60', '等待 | 60 s'],
    ['git add -A && git commit -m "Keep the cart"', '运行 | git add -A && git commit -m "Keep the cart"'],
    ['git commit -am "Keep the cart"', '提交 | Keep the cart'],
    ['cp a.ts b.ts', '复制 | a.ts → b.ts'],
    ["python3 - <<'PY'\nimport json\nprint(json.load(open('version.json')))\nPY", "运行 Python | print(json.load(open('version.json')))"],
    ['python3 tools/check.py --all', '运行脚本 | python3 tools/check.py --all'],
  ])('%s', (command, words) => {
    expect(said(command)).toBe(words);
  });

  it('what is more than one thing, or not known, stands as it was given: nothing in it goes unsaid', () => {
    for (const command of ['cat a.txt && rm -rf build', 'cat list.txt | xargs rm', 'sleep 60; tail -5 build.log', 'for i in 1 2 3; do echo $i; done', 'ls $(cat where)', 'echo `whoami`', 'cat a.txt > b.txt', 'cat a.txt | tee b.txt', 'grep x a.txt >> found.txt']) expect(plainly(command)).toEqual({ object: command, whole: command });
    expect(plainly('find . -name "*.tmp" -delete').saying).toBeUndefined();
    expect(plainly("sed -n -i '1,2p' a.ts").saying).toBeUndefined();
    expect(plainly('tail -f app.log').saying).toBeUndefined();
    expect(plainly('docker compose up -d')).toEqual({ object: 'docker compose up -d', whole: 'docker compose up -d' });
    expect(plainly('nohup ./run.sh > out.log 2>&1 < /dev/null &')).toMatchObject({ object: 'nohup ./run.sh > out.log 2>&1 < /dev/null &' });
    expect(plainly('TAG=$(cat tag.txt) && SKIP=1 TAG="$TAG" ./deploy/release.sh --no-build').object).toBe('./deploy/release.sh --no-build');
    expect(plainly('nohup sleep 4 2>&1').whole).toBe('sleep 4');
    expect(plainly('curl -sLo tool.zip https://shop.example/tool.zip').saying?.zh).toBe('下载');
    expect(plainly('curl -L -o tool.zip https://shop.example/tool.zip').saying?.zh).toBe('下载');
  });

  it('a tool, a script or a target is known by what it does, and by nothing it is not asked for', () => {
    for (const command of ['make clean', 'make install', 'make -C web deploy', 'make lib app', 'cmake -S . -B build', 'cmake --build build --target clean', 'npx playwright install --with-deps', 'playwright show-report', 'npm run ci', 'pnpm run install', 'ruff format .', 'npx biome format --write .', 'yarn --version', 'npx vitest --version', 'git push --help', 'command -v node', 'nice -n 10 npm test', 'env -u CI npm test', 'time -p npm test']) expect(plainly(command), command).toEqual({ object: command, whole: command });
    for (const [command, words] of [['make', '构建'], ['make -j 8', '构建'], ['make -C web all', '构建'], ['make test', '运行测试'], ['cmake --build build -j 8', '构建'], ['npx playwright test', '运行测试'], ['ruff check .', '检查代码'], ['yarn', '安装依赖'], ['env CI=1 npm test', '运行测试'], ['rg --files src', '列出文件']] as const) expect(plainly(command).saying?.zh, command).toBe(words);
  });

  it('a look that writes a file is told whole: what it writes is not left out', () => {
    for (const command of ['git show HEAD~1:src/a.ts > src/a.ts', 'git diff > change.patch', 'git log --oneline >> log.txt', 'curl -s https://one.example/a > a.json']) expect(plainly(command)).toEqual({ object: command, whole: command });
  });

  it('a path of Windows stays as it is', () => {
    expect(plainly('cat src\\app\\cart.ts').object).toBe('src\\app\\cart.ts');
    expect(plainly('rm .\\dist -Recurse -Force').object).toBe('.\\dist');
    expect(plainly('cp src\\a.ts src\\b.ts').object).toBe('src\\a.ts → src\\b.ts');
    expect(plainly('C:\\Python312\\python.exe tools\\run.py').saying?.past).toBe('Ran a script');
    expect(plainly('cat my\\ notes.md').object).toBe('my notes.md');
  });

  it('whatever it is given comes back as words', () => {
    for (const command of ['', ' ', "echo 'open", '|', '>', '&&', 'A=1', '\\', 'a\\']) expect(typeof plainly(command).object).toBe('string');
  });
});
