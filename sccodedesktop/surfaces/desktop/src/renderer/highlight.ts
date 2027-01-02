/** Code in the model's words, coloured: the common languages only, so the page stays small; the rest stays plain. */

import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

import { lately } from './bytext.ts';

const LANGUAGES = { bash, c, cpp, csharp, css, diff, go, ini, java, javascript, json, kotlin, markdown, php, python, ruby, rust, shell, sql, swift, typescript, xml, yaml };
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language);
hljs.registerAliases(['sh', 'zsh', 'console'], { languageName: 'bash' });
hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' });
hljs.registerAliases(['js', 'jsx', 'mjs', 'cjs'], { languageName: 'javascript' });
hljs.registerAliases(['html', 'svg'], { languageName: 'xml' });
hljs.registerAliases(['py'], { languageName: 'python' });
hljs.registerAliases(['yml'], { languageName: 'yaml' });
hljs.registerAliases(['rs'], { languageName: 'rust' });
hljs.registerAliases(['toml'], { languageName: 'ini' });

/** Very long code is left plain: colouring it costs more than it gives. */
const LONGEST = 40_000;
/** A whole file, coloured off the page's thread (`offpage.ts`), may be longer. */
const LONGEST_FILE = 1_500_000;

/** The code as coloured HTML (highlight.js escapes what it is given), or undefined for a language not known. */
export function highlighted(code: string, language: string | undefined): string | undefined {
  if (language === undefined || code.length > LONGEST || hljs.getLanguage(language) === undefined) return undefined;
  return coloured(`${language}\n${code}`);
}
/** By the language and the code under it. */
const coloured = lately(400_000, (asked) => {
  const end = asked.indexOf('\n');
  return hljs.highlight(asked.slice(end + 1), { language: asked.slice(0, end), ignoreIllegals: true }).value;
});

/** The same for a whole file, where nothing on the page waits for it. */
export function highlightedWhole(code: string, language: string | undefined): string | undefined {
  if (language === undefined || code.length > LONGEST_FILE || hljs.getLanguage(language) === undefined) return undefined;
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}

/** What a language is called where that is not its name with a capital letter. */
const CALLED: Readonly<Record<string, string>> = {
  sh: 'Shell', shell: 'Shell', zsh: 'Shell', console: 'Shell', powershell: 'PowerShell', ps1: 'PowerShell', bat: 'Batch', cmd: 'Batch',
  js: 'JavaScript', javascript: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX',
  py: 'Python', rs: 'Rust', rb: 'Ruby', kt: 'Kotlin', cs: 'C#', csharp: 'C#', cpp: 'C++', golang: 'Go', objc: 'Objective-C',
  md: 'Markdown', yml: 'YAML', yaml: 'YAML', json: 'JSON', jsonc: 'JSON', json5: 'JSON5', toml: 'TOML', ini: 'INI', xml: 'XML', html: 'HTML', svg: 'SVG', css: 'CSS', scss: 'SCSS', less: 'Less', sql: 'SQL', php: 'PHP', graphql: 'GraphQL', latex: 'LaTeX', tex: 'TeX',
  text: 'Text', txt: 'Text', plaintext: 'Text', dockerfile: 'Dockerfile', makefile: 'Makefile',
};
/** A language as its block says it; one not known, as it was given. */
export const languageName = (language: string | undefined): string | undefined =>
  language === undefined ? undefined : (CALLED[language.toLowerCase()] ?? (/^[a-z]{2,}$/.test(language) ? language[0]!.toUpperCase() + language.slice(1) : language));
export const isShell = (language: string | undefined): boolean => /^(?:bash|sh|shell|zsh|console|fish|powershell|ps1|bat|cmd)$/i.test(language ?? '');
