/** Every hook is called each time its part is drawn: none after a way out of it, in a condition or in a loop. One that is not takes the whole page down the first time the way changes. */

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';
import { expect, it } from 'vitest';

const here = import.meta.dirname;
/** Named like one, and none. */
const NONE: ReadonlySet<string> = new Set(['useOf']);

function strays(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const isHook = (node: ts.Node): boolean => {
    if (!ts.isCallExpression(node)) return false;
    const { expression: called } = node;
    const name = ts.isIdentifier(called) ? called.text : ts.isPropertyAccessExpression(called) ? called.name.text : '';
    return !NONE.has(name) && (/^use[A-Z]/.test(name) || (name === 'use' && ts.isPropertyAccessExpression(called)));
  };
  const within = (body: ts.Node): void => {
    let left = false;
    const go = (node: ts.Node, maybe: boolean): void => {
      if (node !== body && ts.isFunctionLike(node)) return;
      if (isHook(node) && (left || maybe)) found.push(`${file}:${String(source.getLineAndCharacterOfPosition(node.getStart()).line + 1)} ${node.getText().slice(0, 60)}`);
      const [sure, unsure]: readonly [readonly ts.Node[], readonly (ts.Node | undefined)[]] = ts.isIfStatement(node)
        ? [[node.expression], [node.thenStatement, node.elseStatement]]
        : ts.isConditionalExpression(node)
          ? [[node.condition], [node.whenTrue, node.whenFalse]]
          : ts.isBinaryExpression(node) && ['&&', '||', '??'].includes(node.operatorToken.getText())
            ? [[node.left], [node.right]]
            : ts.isIterationStatement(node, false)
              ? [[], node.getChildren()]
              : [node.getChildren(), []];
      for (const one of sure) go(one, maybe);
      for (const one of unsure) if (one !== undefined) go(one, true);
      if (ts.isReturnStatement(node)) left = true;
    };
    go(body, false);
  };
  const each = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) && 'body' in node && node.body !== undefined) within(node.body as ts.Node);
    ts.forEachChild(node, each);
  };
  each(source);
  return found;
}

it('sees one after a return, in a condition and in a loop, and none where it belongs', () => {
  const part = (body: string): string => `function Part({ on }) { ${body} }`;
  expect(strays('a.tsx', part('if (on) return null; const one = useOne(); return one;'))).toHaveLength(1);
  expect(strays('a.tsx', part('return on ? useOne() : all.use((now) => now.on);'))).toHaveLength(2);
  expect(strays('a.tsx', part('for (const one of on) useOne(one); return null;'))).toHaveLength(1);
  expect(strays('a.tsx', part('const one = useOne(() => { if (on) return; go(); }); if (on) return null; return one;'))).toEqual([]);
});

it('calls each hook every time', () => {
  const files = globSync('**/*.{ts,tsx}', { cwd: here }).filter((file) => !file.includes('.test.'));
  expect(files.length).toBeGreaterThan(300);
  expect(files.flatMap((file) => strays(file, readFileSync(join(here, file), 'utf8')))).toEqual([]);
});
