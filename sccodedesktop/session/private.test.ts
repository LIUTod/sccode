/** What is taken out of a text before it is handed on, however it is written there, and what is left as it is. */

import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { patience } from '../limits.ts';
import { holdsKey } from './notes.ts';
import { hidingOf, keyGiven, readable, type Hidden, type Person } from './private.ts';

const ADA: Person = { folder: '/Users/ada' };
const told = (text: string, person: Person = ADA): string => readable(hidingOf(person)(text)).text;
const counts = (text: string, person: Person = ADA): Hidden => readable(hidingOf(person)(text)).hidden;
const NONE: Hidden = { key: 0, link: 0, ip: 0, name: 0 };

/** Made up, and put together here: a whole one in a file is taken for a real one by what looks through repositories. */
const made = (...parts: string[]): string => parts.join('');
const SK = made('sk-demo-', '7Qm2vT9xLr4Kd8Wb1ZpY');
const GH = made('gh', 'p_', '16C7e42F292c6912E7710c838347Ae178B4a');
const JWT = made('ey', 'JhbGciOiJIUzI1NiJ9.', 'ey', 'JzdWIiOiJzaG9wLTQyIn0.', 'x9Kd2LmQ7vRt4Yb8NcWz1PsHf6GjE3uA5oTi0XeVwMk');
const RUN = 'q7Lm2XvB9tKd4RzP1wYc8NsG5hJf3EuA6oTi0VeW';
const BODY = ['MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7Zk3v', 'uXq9Lw2TnB4eRz8KpHs1VdYc6JmFa0GiQtEoWbNxSr5UlDyPkCgMhZf7', 'Tz+4/Q=='];
const BEGIN = made('-----BEGIN ', 'PRIVATE KEY-----');
const PEM = [BEGIN, ...BODY, '-----END PRIVATE KEY-----'].join('\n');
const HEX = made('4f9a0c7d21b84e6a', 'b1c20d9e8f7a6b5c');
const UUID = made('4f9a0c7d', '-21b8-4e6a', '-b1c2-0d9e8f7a6b5c');
const LOGIN = 'https://login.shop.test/authorize?client_id=shop-cli&state=9f2c71ab&code_challenge=Yx81kQ';

describe('keys', () => {
  it.each([
    ['in a header', `curl -H "Authorization: Bearer ${SK}" https://api.shop.test/deploy`, 'curl -H "Authorization: Bearer •••" https://api.shop.test/deploy'],
    ['a user and a password as one', 'Authorization: Basic bGlueGlhbzpodW50ZXIy', 'Authorization: Basic •••'],
    ['of any form, in a header', "-H 'X-Api-Key: 4f9a0c7d21b84e6a'", "-H 'X-Api-Key: •••'"],
    ['by its form alone', `use ${GH}, please`, 'use •••, please'],
    ['one in three parts', `token ${JWT} is sent`, 'token ••• is sent'],
    ['one of digits, a colon and the rest', made('110201543', ':AA', 'HdqTcvCH1vGWJxfSeofSAs0K5PALDsawx'), '•••'],
    ['long and random, with no name', `the id is ${RUN}.`, 'the id is •••.'],
    ['in the environment of a program', 'DB_PASSWORD=hunter2 API_TOKEN=abcdefghij PORT=3000 node app.js', 'DB_PASSWORD=••• API_TOKEN=••• PORT=3000 node app.js'],
    ['with marks in it', 'DB_PASS=p@ss&w0rd;1,x"y\nPORT=3000', 'DB_PASS=•••\nPORT=3000'],
    ['in JSON', `{"user":"shop","password":"hun ter2","access_token":"${RUN}","expires_in":3600}`, '{"user":"shop","password":"•••","access_token":"•••","expires_in":3600}'],
    ['in YAML', 'db:\n  user: shop\n  password: hunter\n  port: 5432', 'db:\n  user: shop\n  password: •••\n  port: 5432'],
    ['by a name on the line before', '- name: DB_PASSWORD\n  value: hunter2\n- name: PORT\n  value: "3000"', '- name: DB_PASSWORD\n  value: •••\n- name: PORT\n  value: "3000"'],
    ['in XML', '<user>shop</user><password>hunter2</password>', '<user>shop</user><password>•••</password>'],
    ['in the registry settings of a package manager', `//registry.shop.test/:_authToken=${made('4f9a0c7d', '-21b8-4e6a', '-b1c2-0d9e8f7a6b5c')}`, '//registry.shop.test/:_authToken=•••'],
    ['as an option', 'tool login --user shop --password hunter2 --token=4f9a0c7d21b84e6a --port 80', 'tool login --user shop --password ••• --token=••• --port 80'],
    ['as an option of one letter', 'mysql -u root -phunter2 shop && sshpass -p hunter2 ssh box && curl -u shop:hunter2 https://api.shop.test', 'mysql -u root -p••• shop && sshpass -p ••• ssh box && curl -u shop:••• https://api.shop.test'],
    ['in an address', 'postgres://shop:hun/ter@2@db.internal:5432/shop', 'postgres://shop:•••@db.internal:5432/shop'],
    ['in a question to a database', "CREATE USER shop WITH PASSWORD 'hunter2';", "CREATE USER shop WITH PASSWORD '•••';"],
    ['what the browser is known by', 'Cookie: theme=dark; sid=s%3A9f2c71ab.Xk28Lq; lang=zh', 'Cookie: theme=dark; sid=•••; lang=zh'],
    ['in the address of a hook', 'https://hooks.shop.test/services/T024BE7LD/B08FX2K1Q/x9Kd2LmQ7vRt4Yb8NcWz1PsH', 'https://hooks.shop.test/services/T024BE7LD/B08FX2K1Q/•••'],
    ['said in words', 'the password is Tr0ub4dor, 数据库密码是 hunter2，口令：letmein。', 'the password is •••, 数据库密码是 •••，口令：•••。'],
    ['said in words, with a colon as well', 'the password is: hunter2\n密码是：hunter2\n密码改成了 hunter2\n授权码为：abcdefghijklmnop', 'the password is: •••\n密码是：•••\n密码改成了 •••\n授权码为：•••'],
    ['said of someone, or between quotes', 'The password for root is Abc12345\n密码「Abc12345」，密码“Abc12345”\nPassword -> Abc12345', 'The password for root is •••\n密码「•••」，密码“•••”\nPassword -> •••'],
    ['by the shortest name', 'user: root, pass: Abc12345, dbPass = Abc12345', 'user: root, pass: •••, dbPass = •••'],
    ['in the field of a page', '<input type="password" name="pw" value="Abc12345">', '<input type="password" name="pw" value="•••">'],
    ['as people type it', '服务器 192.168.1.8 root 密码 Abc12345，端口 22\n密码Abc12345', '服务器 192.168.1.8 root 密码 •••，端口 22\n密码•••'],
    ['after the name it goes with', '账号密码：root/Abc12345\n用户名/密码 admin Abc12345\nuser/password: shop : hunter2', '账号密码：root/•••\n用户名/密码 admin •••\nuser/password: shop : •••'],
    ['in Markdown', '- **密码**：Abc12345\n- **Password:** `Abc12345`\n| 密码 | Abc12345 |\n| **API Key** | 4f9a0c7d21b84e6a |\n| `password` | `Abc12345` |', '- **密码**：•••\n- **Password:** `•••`\n| 密码 | ••• |\n| **API Key** | ••• |\n| `password` | `•••` |'],
    ['handed to a program that asks', "echo 'Abc12345' | sudo -S apt-get update && echo Abc12345 | docker login --password-stdin", "echo '•••' | sudo -S apt-get update && echo ••• | docker login --password-stdin"],
    ['given to a function', "db.setPassword('Abc12345'); ConvertTo-SecureString 'Abc12345' -AsPlainText", "db.setPassword('•••'); ConvertTo-SecureString '•••' -AsPlainText"],
    ['given to a function, in JSON', JSON.stringify('db.setPassword("Abc12345"); echo "Abc12345" | sudo -S ls'), JSON.stringify('db.setPassword("•••"); echo "•••" | sudo -S ls')],
    ['among other settings on its line', 'Server=db;User Id=sa;Password=Abc12345;Encrypt=true jdbc:mysql://db/shop?user=shop&password=Abc12345&useSSL=false', 'Server=db;User Id=sa;Password=•••;Encrypt=true jdbc:mysql://db/shop?user=shop&password=•••&useSSL=false'],
    ['set in Windows', 'setx SHOP_API_KEY "4f9a0c7d21b84e6a" & set SHOP_TOKEN=4f9a0c7d21b84e6a&& node a.js', 'setx SHOP_API_KEY "•••" & set SHOP_TOKEN=•••&& node a.js'],
    ['of two parts', `use ${made('4f9a0c7d21b84e6a', '4f9a0c7d21b84e6a', '.x9Kd2LmQ7vRt4Yb8')} for it`, 'use ••• for it'],
    ['with spaces in it', 'MAIL_PASS=abcd efgh ijkl mnop\nMAIL_PORT=465', 'MAIL_PASS=•••\nMAIL_PORT=465'],
    ['by the word key alone', `我的 key：${UUID}\nkey 是 ${HEX}，the key is ${HEX}.\nkey = "${HEX}"\n{"key":"${UUID}","name":"shop"}`, '我的 key：•••\nkey 是 •••，the key is •••.\nkey = "•••"\n{"key":"•••","name":"shop"}'],
    ['a user and a password as one, in a settings file', `{"auths":{"registry.shop.test":{"auth":"${btoa('shop:hunter2')}"}}}`, '{"auths":{"registry.shop.test":{"auth":"•••"}}}'],
    ['typed for a program that asks', `expect -c 'spawn ssh root@box; expect "password:"; send "Abc12345\\r"; interact'`, `expect -c 'spawn ssh root@box; expect "password:"; send "•••\\r"; interact'`],
    ['the same on lines of its own, and in Python', `expect "*assword:"\nsend -- "Abc12345\\r"\nchild.expect('Password:')\nchild.sendline('Abc12345')`, `expect "*assword:"\nsend -- "•••\\r"\nchild.expect('Password:')\nchild.sendline('•••')`],
    ['typed into a page', `await page.getByLabel("密码：").fill("Abc12345"); await page.fill('input[name="password"]', 'Abc12345');`, `await page.getByLabel("密码：").fill("•••"); await page.fill('input[name="password"]', '•••');`],
    ['a part of a path', `https://docs.shop.test/document/d/${RUN}/edit`, 'https://docs.shop.test/document/d/•••/edit'],
    ['whole, on its lines', `before\n${PEM}\nafter`, 'before\n•••\nafter'],
    ['with no end, cut off there', `${PEM.slice(0, 90)}\n\n[… 1200 characters in between …]`, '•••\n\n[… 1200 characters in between …]'],
    ['with no beginning, cut off there', `[… 1200 characters in between …]\n\n${PEM.slice(60)}\nDone.`, '[… 1200 characters in between …]\n\n•••\nDone.'],
  ])('%s', (_how, text, said) => {
    expect(told(text)).toBe(said);
  });

  it('a name for a password at the end of what stands between quotes says nothing of what comes after them', () => {
    for (const text of [
      'await expect(page.getByText("密码：")).toBeVisible();',
      '{"text":"Enter password:","other":"value 12"}',
      JSON.stringify('print("Password:", end="")'),
      '“密码：”和“账号：”两项',
      `echo "password:" && ls 'a b'`,
    ])
      expect(told(text)).toBe(text);
  });

  it('the text around a key that is only spoken of stays', () => {
    const text = `A file that begins with ${BEGIN} and ends with -----END PRIVATE KEY----- holds one.`;
    expect(told(text)).toBe(text);
  });

  it('is one with what notes take for a key', () => {
    for (const text of [
      ...['ghp_abcdefghijklmnop1234567890abcdef', 'use sk-proj-abcdefghijklmnopqrstu', `${BEGIN}\n${BODY[0]!}`, '数据库密码是 hunter2!x', 'password: Tr0ub4dor', 'token aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW'],
      ...['路由器的密码是 12345678', '后台密码：letmein', 'the password is 0417', 'password=opensesame', 'postgres://shop:s3cret@db.internal:5432/shop', 'redis://:hunter22@cache:6379', 'Authorization: Bearer 4f9a0c7d21b84e6ab1', 'api key: a81bc81b-dead-4e5d', '密钥是 a1b2c3d4e5f6g7h8', 'AWS 的是 wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'npm_a1B2c3D4e5F6g7H8i9J0k1L2'],
    ]) {
      expect(holdsKey(text), text).toBe(true);
      // Without the mark: between a user and a host, it looks like a password itself.
      expect(holdsKey(told(text).replaceAll('•••', '')), told(text)).toBe(false);
      expect(counts(text), text).toEqual({ ...NONE, key: 1 });
    }
  });
});

describe('a key met once', () => {
  it('is found where nothing says what it is, from then on', () => {
    const [known, person] = [new Set<string>(), ADA];
    const read = (text: string): string => readable(hidingOf(person, known)(text)).text;
    const later = "client.connect('192.168.1.8', 22, 'root', 'Abc12345')\nxAbc12345 Abc123456 abc12345";
    expect(read(later)).toBe(later);
    expect(read('服务器 192.168.1.8 root 密码 Abc12345')).toBe('服务器 192.168.1.8 root 密码 •••');
    // Alone, and not as a part of something longer, nor in other letters.
    expect(read(later)).toBe("client.connect('192.168.1.8', 22, 'root', '•••')\nxAbc12345 Abc123456 abc12345");
  });

  it('is found in another way of writing it', () => {
    const known = new Set<string>();
    const hide = hidingOf(ADA, known);
    expect(readable(hide('DB_PASSWORD=p@ss/w0rd')).text).toBe('DB_PASSWORD=•••');
    expect(readable(hide('open https://shop:p%40ss%2Fw0rd@db.test, "p@ss\\/w0rd", p@ss/w0rd')).text).toBe('open https://shop:•••@db.test, "•••", •••');
  });

  it('a word, a small number or a place is not looked for: it could stand there for itself', () => {
    const known = new Set<string>();
    const hide = hidingOf(ADA, known);
    hide('password: letmein\nDB_PASSWORD=opensesame\nPASSWORD=123456\npassword=3.14.15\n--password shop');
    expect([...known]).toEqual([]);
    hide('password: 20261230\npwd=hunter2');
    expect([...known]).toEqual(['20261230', 'hunter2']);
  });

  it('is found from the first when the person has it in their settings, whatever its form; a word they gave instead of one is not', () => {
    const text = 'relay-2026-spring and ollama, lm-studio, local1';
    expect(told(text)).toBe(text);
    expect(told(text, { ...ADA, keys: ['relay-2026-spring', 'ollama', 'lm-studio', 'local1', ''] })).toBe('••• and ollama, lm-studio, local1');
  });
});

describe('a key given to words that ask for one', () => {
  it.each([
    ['请输入测试账号的密码', 'Abc12345!'],
    ['数据库密码是什么？', 'hunter2'],
    ['Which password should I use for the staging server?', 'x9-Kd2!'],
    ['Password', '20261230'],
    ['短信验证码', '493018'],
    ['Paste the API key:', made('4f9a0c7d', '21b84e6a')],
    ['Token?', RUN],
  ])('%s', (asked, answer) => {
    expect(keyGiven(asked, answer)).toBe(answer);
    expect(keyGiven(asked, ` ${answer}\n`)).toBe(answer);
  });

  it.each([
    ['nothing asks for one', 'Which name?', 'Abc12345!'],
    ['of tests that pass', 'Which tests should pass?', 'unit-2'],
    ['a number of tokens', '每个请求的 token 上限设为多少？', '200000'],
    ['how long it may be', '密码最少几位？', '12'],
    ['how it is kept', '密码用什么算法保存？', 'argon2id'],
    ['where it is', 'Which file holds the password?', 'config/db2.yml'],
    ['a file alone', 'Which file holds the password?', 'secrets2.json'],
    ['a sentence', '数据库密码是什么？', 'the one in .env, line 3'],
    ['a word', '数据库密码是什么？', 'none'],
    ['a place for one', 'API key?', '$API_KEY_2'],
    ['nothing', '数据库密码是什么？', ''],
  ])('but not: %s', (_what, asked, answer) => {
    expect(keyGiven(asked, answer)).toBeUndefined();
  });
});

describe('links that sign someone in', () => {
  it.each([
    ['whole after its question mark', `open ${LOGIN}.`, 'open https://login.shop.test/authorize?•••.'],
    ['in JSON, whose & may be a code', `{"open":"${LOGIN.replaceAll('/', '\\/').replaceAll('&', '\\u0026')}"}`, '{"open":"https:\\/\\/login.shop.test\\/authorize?•••"}'],
    ['in Markdown and in words', `[here](${LOGIN})，或者打开${LOGIN}，然后`, '[here](https://login.shop.test/authorize?•••)，或者打开https://login.shop.test/authorize?•••，然后'],
    ['back from it, in the log of a server', 'GET /auth/callback?code=4%2F0AX4XfWh2Kq9Lm7&scope=openid HTTP/1.1" 200', 'GET /auth/callback?••• HTTP/1.1" 200'],
    ['after a #', 'http://localhost:3000/#access_token=4f9a0c7d21b8&expires_in=3600', 'http://localhost:3000/#•••'],
    ['within another address', `https://shop.test/go?to=${encodeURIComponent(LOGIN)}`, 'https://shop.test/go?•••'],
    ['signed, for a file', 'https://files.shop.test/a.zip?X-Amz-Date=20261229T060200Z&X-Amz-Signature=9f2c71ab44e0', 'https://files.shop.test/a.zip?•••'],
    ['by its path', 'https://shop.test/magic/x9Kd2LmQ7vRt4Yb8NcWz1PsH and /reset-password/9f2c71ab44e09f2c71ab44e0', 'https://shop.test/magic/••• and /reset-password/•••'],
    ['that opens a program', 'shopapp://signed-in?code=9f2c71ab44e09f2c&state=x81kQ2', 'shopapp://signed-in?•••'],
    ['broken at the width of a terminal', `${LOGIN.slice(0, 76)}\n${LOGIN.slice(76)}\nWaiting…`, 'https://login.shop.test/authorize?•••\nWaiting…'],
    ['broken before its question mark', `${LOGIN.slice(0, 30)}\n${LOGIN.slice(30)}\nWaiting…`, `${LOGIN.slice(0, 30)}\n${LOGIN.slice(30, 33)}?•••\nWaiting…`],
  ])('%s', (_how, text, said) => {
    expect(told(text)).toBe(said);
  });

  it('one is one, however much of it there was', () => {
    expect(counts(`${LOGIN}\n${LOGIN.slice(0, 76)}\n${LOGIN.slice(76)}`)).toEqual({ ...NONE, link: 2 });
  });
});

describe('addresses of computers on the internet', () => {
  it.each([
    ['connect ETIMEDOUT 11.22.33.44:443', 'connect ETIMEDOUT •••:443'],
    ['ssh deploy@11.22.33.44 "node --version"', 'ssh deploy@••• "node --version"'],
    ['公网是 11.22.33.44，内网是 192.168.1.8', '公网是 •••，内网是 192.168.1.8'],
    ['http://1.2.3.4:8080/a, PING 8.8.8.8 (8.8.8.8): 56 data bytes', 'http://•••:8080/a, PING ••• (•••): 56 data bytes'],
    ['[2408:8207:1e2f:3a4b::17]:443 via fe80::1%en0', '[•••]:443 via fe80::1%en0'],
    ['2408:8207:1e2f:3a4b:9c1d:22:7:18:443', '•••:443'],
    ['::ffff:11.22.33.44', '::ffff:•••'],
    ['host-11-22-33-44.isp.example is it', 'host-•••.isp.example is it'],
    ['HOST=11.22.33.44 HOST="1.2.3.4" ssh -v 11.22.33.44', 'HOST=••• HOST="•••" ssh -v •••'],
    ['https://ipinfo.test/11.22.33.44/json and access-11.22.33.44.log', 'https://ipinfo.test/•••/json and access-•••.log'],
    ['在11.22.33.44上，<11.22.33.44>，[11.22.33.44]，"11.22.33.44"', '在•••上，<•••>，[•••]，"•••"'],
  ])('%s', (text, said) => {
    expect(told(text)).toBe(said);
  });

  it('those of this computer, of a local network and those kept for examples stay', () => {
    const text = '127.0.0.1 0.0.0.0 10.1.2.3 172.16.0.1 172.31.255.254 192.168.1.8 169.254.3.4 100.64.0.7 198.18.0.1 255.255.255.0 224.0.0.251 192.0.2.1 198.51.100.24 203.0.113.7 ::1 fe80::a1 fd12:3456:789a::1 2001:db8::8:800:200c:417a';
    expect(told(text)).toBe(text);
    expect(counts(text)).toEqual(NONE);
  });
});

describe('the name of the person', () => {
  it.each([
    ['their folder', 'cd /Users/ada/Projects/shop && ls "/Users/ada"', ADA, 'cd ~/Projects/shop && ls "~"'],
    ['their folder, in an address', 'file:///Users/ada/a%20b.html and %2FUsers%2Fada%2FProjects', ADA, 'file://~/a%20b.html and ~%2FProjects'],
    ['the name alone, in capitals too', 'ada@shop.test, ADA-PC, com.ada.shop, ada_dev', ADA, '•••@shop.test, •••-PC, com.•••.shop, •••_dev'],
    ['the name a system gives a computer by it', 'adadeMacBook-Pro:shop ada$ and adas-MacBook-Air.local', ADA, '•••deMacBook-Pro:shop •••$ and •••s-MacBook-Air.local'],
    ['not where it is a part of another word', 'adamant in Canada, adaptive', ADA, 'adamant in Canada, adaptive'],
    ["another's folder", made('/Users/mei/a /home/mei/b C:\\Users\\mei\\c /Users/ada', '2/d'), ADA, '/Users/•••/a /home/•••/b C:\\Users\\•••\\c /Users/•••/d'],
    ['on Windows, however its slashes are', 'C:\\Users\\Ada Lin\\shop C:/Users/ada lin/shop /c/Users/Ada\\ Lin/shop /mnt/c/Users/Ada Lin/shop', { folder: 'C:\\Users\\Ada Lin' }, '~\\shop ~/shop ~/shop ~/shop'],
    ['on Windows, in JSON', JSON.stringify({ path: 'C:\\Users\\Ada Lin\\shop', said: JSON.stringify('C:\\Users\\Ada Lin') }), { folder: 'C:\\Users\\Ada Lin' }, '{"path":"~\\\\shop","said":"\\"~\\""}'],
    ['the short name Windows makes of it', 'C:\\Users\\ADALOV~1\\AppData\\Local\\Temp', { folder: 'C:\\Users\\Adalovelace' }, 'C:\\Users\\•••\\AppData\\Local\\Temp'],
    ['on Linux', '/home/ada/shop: owned by ada:ada', { folder: '/home/ada' }, '~/shop: owned by •••:•••'],
    ['in letters that are written in codes', '/Users/林晓/a /Users/%E6%9E%97%E6%99%93/b "\\u6797\\u6653" "/Users/\\346\\236\\227\\346\\231\\223/c" 林晓的电脑', { folder: '/Users/林晓' }, '~/a ~/b "•••" "~/c" •••的电脑'],
    ['with no space before it, as in Chinese', '在/Users/x/shop里，在/Users/x里，在/home/y里', { folder: '/Users/x' }, '在~/shop里，在~里，在/home/•••里'],
    ['with marks in it', "/home/o'brien-w/a \"/home/o'brien-w\" o'brien-w", { folder: "/home/o'brien-w" }, '~/a "~" •••'],
    ['on another computer of the network', '\\\\files\\homes\\ada\\a', { folder: '\\\\files\\homes\\ada' }, '~\\a'],
    ["another's, with a space in it", 'C:\\Users\\Xiao Ming\\a C:\\Users\\Default D:\\b', ADA, 'C:\\Users\\•••\\a C:\\Users\\Default D:\\b'],
    ['by which their account goes, where it is another', 'whoami: al_shop, /Users/ada', { folder: '/Users/ada', names: ['al_shop'] }, 'whoami: •••, ~'],
  ] as const)('%s', (_how, text, person, said) => {
    expect(told(text, person)).toBe(said);
  });

  it('that is a word like others is taken out of paths alone', () => {
    const admin = { folder: '/home/admin' };
    expect(told('/home/admin/shop: the admin page of admin@shop.test', admin)).toBe('~/shop: the admin page of admin@shop.test');
    expect(told('C:\\Users\\User\\shop: a user and a User', { folder: 'C:\\Users\\User' })).toBe('~\\shop: a user and a User');
    expect(told('/root/shop of root', { folder: '/root' })).toBe('~/shop of root');
    expect(told('/Users/runner/shop, a runner', ADA)).toBe('/Users/•••/shop, a runner');
  });

  it('the folders of a system, and what stands for a name, stay', () => {
    const text = made('/Users/', 'Shared/a C:\\Users\\Public\\b C:\\Users\\Default /Users/<name>/c /home/$USER/d /home/${USER} C:\\Users\\%USERNAME%\\e https://shop.test/home/orders /home/index.html');
    expect(told(text)).toBe(text);
  });
});

/** Ways a thing comes to stand in a text: as it is, in a string of code or JSON, in an address, coloured, broken at the end of lines. */
const WRITTEN: Readonly<Record<string, (text: string) => string>> = {
  plain: (text) => text,
  'in JSON': (text) => JSON.stringify(text),
  'in JSON in JSON': (text) => JSON.stringify(JSON.stringify({ a: text })),
  'in an address': (text) => encodeURIComponent(text),
  coloured: (text) => `\u001b[1;32m${text.slice(0, 9)}\u001b[0m\u001b[33m${text.slice(9)}\u001b[39m`,
  'coloured, in JSON': (text) => JSON.stringify(`\u001b[1;32m${text}\u001b[0m`),
  'in lines of Windows': (text) => text.replaceAll('\n', '\r\n'),
};
const BROKEN: Readonly<Record<string, (text: string) => string>> = {
  'in two lines': (text) => `${text.slice(0, 26)}\n${text.slice(26)}`,
  'in two lines of a command': (text) => `"${text.slice(0, 26)}\\\n${text.slice(26)}"`,
  'in two strings': (text) => `'${text.slice(0, 26)}' +\n    '${text.slice(26)}'`,
};
const STANDS: readonly ((text: string) => string)[] = [
  (text) => text,
  (text) => `use ${text}, then go on`,
  (text) => `first\n${text}\nlast`,
  (text) => `(${text})`,
  (text) => `\`${text}\``,
  (text) => `用的是${text}，没有别的`,
  (text) => `a=1;b=${text};c=2`,
];

describe('however it is written', () => {
  const secrets: Readonly<Record<string, readonly [text: string, kind: keyof Hidden, secret: string]>> = {
    'a key by its form': [SK, 'key', SK.slice(8)],
    'another key': [GH, 'key', GH.slice(4)],
    'a key in three parts': [JWT, 'key', JWT.slice(3)],
    'a private key': [PEM, 'key', BODY[1]!],
    'a password by its name': ['DB_PASSWORD="hunter2x9K"', 'key', 'hunter2x9K'],
    'a password in an address': ['postgres://shop:hunter2x9K@db.internal/shop', 'key', 'hunter2x9K'],
    'a link that signs in': [LOGIN, 'link', 'state=9f2c71ab&code_challenge=Yx81kQ'],
    'an address': ['http://11.22.33.44:8080/a', 'ip', '11.22.33.44'],
    'another address': ['http://[2408:8207:1e2f:3a4b::17]/a', 'ip', '2408:8207:1e2f:3a4b::17'],
    'their folder': ['/Users/ada/Projects/shop', 'name', 'ada'],
  };
  /** Whether as much as that of it is still there. */
  const left = (text: string, secret: string, most = Math.min(7, secret.length)): string | undefined => {
    for (let at = 0; at + most <= secret.length; at += 1) if (text.includes(secret.slice(at, at + most))) return secret.slice(at, at + most);
    return undefined;
  };

  for (const [what, [text, kind, secret]] of Object.entries(secrets))
    it(`${what} is found, once`, () => {
      for (const [how, write] of Object.entries(WRITTEN))
        for (const stand of STANDS) {
          for (const said of [stand(write(text)), write(stand(text))]) {
            const { text: out, hidden } = readable(hidingOf(ADA)(said));
            expect(left(out, secret), `${how}: ${said}\n→ ${out}`).toBeUndefined();
            expect(hidden, `${how}: ${said}\n→ ${out}`).toEqual({ ...NONE, [kind]: 1 });
          }
        }
    });

  it('a long one broken in two is one', () => {
    for (const [name, text] of [['', GH], ['', JWT], ['API_KEY=', RUN]] as const)
      for (const [how, breaks] of Object.entries(BROKEN)) {
        const said = `it is\n${name}${breaks(text)}\nnext line`;
        const { text: out, hidden } = readable(hidingOf(ADA)(said));
        expect(left(out, text), `${how}: ${said}\n→ ${out}`).toBeUndefined();
        expect(hidden, `${how}: ${said}\n→ ${out}`).toEqual({ ...NONE, key: 1 });
        expect(out).toContain('\nnext line');
      }
  });
});

describe('what is no secret stays as it is', () => {
  it.each([
    'sccode 1.0.6.2, v2.10.0.4, Chrome/143.0.0.0, sccode-1.0.6.2.dmg, pkg==1.2.3.4, 版本 12.34.56.78, 1.0.6.2 已发布',
    '2026-12-29 14:02:33.123 +08:00, 2026-12-29T06:02:00.000Z, 14:02:33, 20261229T060200Z-7c31',
    'commit 3f786850e387550fdab836ed7e6dc881de23001b, sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    'id 7d9f1c1e-3b0a-4c7e-9a53-0f5b1c2d3e4f, integrity sha512-q7Lm2XvB9tKd4RzP1wYc8NsG5hJf3EuA6oTi0VeW+/x9Kd2LmQ7vRt4Yb8NcWz1PsHf6GjE3uA5oTi0XeVwMkA==',
    'SHA256:q7Lm2XvB9tKd4RzP1wYc8NsG5hJf3EuA6oTi0VeWx9K, aa:bb:cc:dd:ee:ff, 12:30:45, a::b, std::dec',
    'the token is checked by the gateway; a token has expired; max_tokens: 4096; token: 200000; "tokens":1200, 每个 token 的价格',
    '每次预算 token: 200000，令牌过期后重新登录，token：用于登录，令牌桶：100',
    'password: string; password?: string; "password": "string", token: null, secret: undefined, password: true, apiKey: string | undefined',
    'const token = await getToken(); password = hash(plain); token: req.headers.token, secret = process.env.SECRET, api_key=os.environ["KEY"]',
    'password: ${{ secrets.PASSWORD }}, DB_PASSWORD=$PASSWORD, API_KEY=${API_KEY}, API_KEY=<your key>, API_KEY=YOUR_API_KEY, token=***, password=xxxxxx',
    '密码是必填项，密码至少 8 位，密码为空时要提示，密码是 bcrypt 加密后存的，password: \'密码\', password: "Password"',
    "password: 'Password must be at least 8 characters', the password is required, the password is stored hashed",
    'PASSWORD_MIN_LENGTH=8, password_hash, tokenizer: fast, secretName: shop, PWD=/work/shop, --password-stdin, --no-password shop',
    'https://shop.test/orders?state=open&page=2, /search?key=title&code=200, https://shop.test/a?session=3#top, a ? b : c',
    'https://example.com:8080/a@b, postgres://user:<password>@host/db, http://localhost:3000/a:b@c',
    'pkg-config-settings-file, npm_config_registry_for_the_team, skills-installed-from-a-folder, sk-learn is used, pk-folding-cube-container, sk_buff_head_init_callback',
    'src/components/settings/ModelConnectionEditorPanel.tsx, surfaces/desktop/src/MainWindowController2/AppDelegate/View',
    'KEEP_FILE_CHECKPOINTS_FOR_EVERY_SESSION=1, TestParseX509CertificateWithSHA256AndRSA2048KeyPair, getElementById2AndParseIso8601DateStringToUTC',
    'docker run -p 8080:80 -u 1000:1000 shop, mysql -u root -p shop, git push -u origin main, rsync -u a box:b',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'Cookie: a small file, cookies: 3, theme=dark; lang=zh',
    'pass `undefined` or pass "null1", pass \'x\' down; identified by `ERR_1` or identified by \'ERR_2\'; bypass: "x1"; {"pass": 12, "fail": 0}, allPass: \'every\'',
    'the password `hash`, a password "field", password sha256 hash, 密码 `bcrypt` 加密，用户名和密码 are required, user/password login form, 账号密码登录',
    'pass: 12, PASS: session/a1.test.ts, 12 pass, pass: v1.2.3, the password for the shop is kept there, <input type="password" value="">',
    '| 密码 | 说明 |\n| --- | --- |\n| Password | string |\n| token | the token of the session |',
    'if (password === undefined) return; url.password = target.username; const isPassword = (name: string): boolean => true; `type ${secret ? \'a password \' : \'\'}into`',
    'const token = `end-${id}-of-1`; this.password = await bcrypt.hash(password, 10); authorization: pending, Authorization = enabled',
    '[`Uint8Array`](https://docs.shop.test/en-US/docs/Web/JavaScript/Reference/Global_Objects/Uint8Array), https://code.shop.test/inspect-js/hasOwn/commit/7e415ce0f5e8e0d8f6f0f3a8e1f8a8c8b8a8f8a8',
    'MinimumVersion 2.8.5.201, version: "12.34.56.78", pkg>=12.34.56.78, v12.34.56.78, 12.4.254.21-node.33, // 21.1.3.3 String, OID 1.3.101.110',
    'request req_011CPx9Kd2LmQ7vRt4Yb8NcWzAbCd, call_9f2c71ab44e09f2C71ab44e0Xk28Lq9f, _ZN4core3fmt9Formatter9write_str17h4f9a0c7d21b84e6aE',
    'Basic understanding, bearer of news, Bearer <token>, Basic auth',
    '1.1.1.1 Overview, 3.4.2.1 Scope, 1.3.6.1.4.1.311',
    '-----BEGIN CERTIFICATE-----, primary_key=id, cache_key: orders, key: "id"',
  ])('%s', (text) => {
    expect(told(text)).toBe(text);
    expect(counts(text)).toEqual(NONE);
  });

  it('colours go, and a line written over is as it ended up; the rest of a text is untouched', () => {
    expect(told('\u001b[32m✓\u001b[39m orders \u001b]8;;https://shop.test\u0007open\u001b]8;;\u0007\r\n 10%\r 55%\r100%\n\tnext')).toBe('✓ orders open\n100%\n\tnext');
    // The marks that stand for what is hidden are of this program alone: a text cannot bring its own.
    expect(readable(hidingOf()('a\uFDD0b\uFDD4c'))).toEqual({ text: 'abc', hidden: NONE });
    expect(told('')).toBe('');
  });
});

/** What a text may be made of over and over, so that a pattern finds a beginning everywhere, or never an end. */
const OVER_AND_OVER = [
  ...['a', '1', 'A1b', ' ', '/', '\\', '.', '1.', '1.1.1.1.', ':', '::', '2001:', 'f:', '%', '%2F', '"', '\\"', '\\n', '\\u0026', '-', '--', '_', '=', '==', '\n', '\n ', '…', '\r', '\u001b[', '\u001b]', '\u001b[1m'],
  ...['&a=b', '?a=', '?code=', 'state=', '@', '//', '://', 'http://a:', 'http://a:b', 'a.', 'a-', 'a/', 'magic/', 'hook/', '/Users/', '/Users/ada', 'ada', 'ad', '/home/a', 'C:\\Users\\'],
  ...['password', 'password ', 'password=', 'password:"', '--password ', 'token: ', 'key=', '密码', '密码是', 'Bearer ', 'Basic a', 'Cookie: a=b;', 'sk-', 'eyJ', 'gh', 'A1b2C3d4-', 'mysql ', 'curl -u a', 'name: PASSWORD\n'],
  ...['-----BEGIN ', BEGIN, '-----END PRIVATE KEY-----', `${BODY[0]!}\n`, `${BODY[0]!}\\n`],
];

describe('however long a line is', () => {
  const hide = hidingOf({ folder: '/Users/ada', names: ['al_shop'] });
  /** How long it takes at its fastest. Cut off after `most` ms, also in the middle of a pattern: one that goes astray holds up nothing here. */
  const takes = (text: string, most: number): number => {
    let ms = most;
    const run = (): void => {
      for (let n = 0; n < 3; n += 1) {
        const began = performance.now();
        hide(text);
        ms = Math.min(ms, performance.now() - began);
      }
    };
    try {
      runInNewContext('run()', { run }, { timeout: most });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw error;
    }
    return ms;
  };

  it('one twice as long takes twice as long, not four times', () => {
    for (const piece of OVER_AND_OVER) {
      const of = (length: number): string => `${piece.repeat(Math.ceil(length / piece.length))}x`;
      const [once, twice] = [takes(of(4000), 300), takes(of(8000), 300)];
      // So little is no matter of the length: a pattern that looks at each place again from every other takes far more.
      expect(twice < Math.max(patience(60, 12), 3 * once), `${JSON.stringify(piece)}: ${once.toFixed(1)} ms, twice as long ${twice.toFixed(1)} ms`).toBe(true);
    }
  });
});
