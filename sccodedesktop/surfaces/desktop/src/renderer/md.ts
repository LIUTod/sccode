/**
 * The rules behind the parts of the model's Markdown: when long code folds, how a table is copied,
 * and the alert quotes (`> [!NOTE]` and its four siblings) as a remark plugin. No drawing here.
 */

import { defaultUrlTransform, type UrlTransform } from 'react-markdown';

/**
 * The address of a link or a picture as it is kept: the library's own rule (what would run is dropped), but for files
 * by their whole path, whose drive reads as a scheme, and pictures written into the words.
 */
export const addressOf = (url: string, name: Parameters<UrlTransform>[1]): string => (/^(?:file:|[a-z]:(?:[\\/]|%5c))/i.test(url) || (name === 'src' && /^data:image\//i.test(url)) ? url : defaultUrlTransform(url));

/** Code longer than this many lines is folded. */
export const FOLD_OVER = 20;
/** A folded block shows this many lines: with the line under them no less high than the most that is whole, so a block that grows past it does not shrink. */
export const FOLD_TO = 19;

/** A block of code: how many lines it has, whether it folds, and what shows while folded. */
export function foldOf(code: string): { readonly lines: number; readonly folded: boolean; readonly head: string } {
  const all = code.replace(/\n$/, '').split('\n');
  const folded = all.length > FOLD_OVER;
  return { lines: all.length, folded, head: folded ? all.slice(0, FOLD_TO).join('\n') : all.join('\n') };
}

/** A table's cells as CSV: a cell with a comma, quote or line break is quoted, quotes doubled; rows end in CRLF. */
export function csvOf(rows: readonly (readonly string[])[]): string {
  const cell = (text: string): string => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

/** A table's cells as Markdown: the first row is the header; pipes are escaped, line breaks become spaces. */
export function markdownTableOf(rows: readonly (readonly string[])[]): string {
  const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  const line = (row: readonly string[]): string => `| ${row.map(cell).join(' | ')} |`;
  const [head, ...body] = rows;
  if (head === undefined) return '';
  return [line(head), `| ${head.map(() => '---').join(' | ')} |`, ...body.map(line)].join('\n');
}

/** A formula, told from code by the classes the math plugin gives it: inline, on its own line, or not a formula. */
export function mathOf(classes: readonly string[] | undefined): 'inline' | 'display' | undefined {
  if (classes?.includes('math-display') === true) return 'display';
  if (classes?.includes('math-inline') === true) return 'inline';
  return undefined;
}

/**
 * A diagram's SVG as a file of its own. The renderer leaves its colours to the page as variables (`--pele-fg` and its
 * siblings, taken up as `--_fg`…); outside the page nothing sets them, and most programs that open SVG do not know
 * variables at all, so each is written out. `ground` is what it stands on.
 */
export function standaloneSvg(svg: string, values: Readonly<Record<string, string>>, ground: string): string {
  const own = Object.fromEntries([...svg.matchAll(/--(_\w+):var\(--pele-([\w-]+),/g)].map((found) => [found[1]!, values[found[2]!]]));
  const attribute = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return svg
    .replace(/--_\w+:var\(--pele-[\w-]+,(?:&\w+;|[^();]|\([^()]*\))*\);?/g, '')
    .replace(/var\(--pele-([\w-]+),(?:[^()]|\([^()]*\))*\)/g, (whole, name: string) => (values[name] === undefined ? whole : attribute(values[name])))
    .replace(/var\((--)(_\w+)\)/g, (whole, _dashes, name: string) => (own[name] === undefined ? whole : attribute(own[name])))
    .replace(/max-width:100%;height:auto;/, '')
    .replace(/^(\s*<svg\b[^>]*>)/, `$1<rect width="100%" height="100%" fill="${attribute(ground)}"/>`);
}

export type DiagramKind = 'flowchart' | 'sequence' | 'class' | 'state' | 'er' | 'gantt' | 'pie' | 'mindmap' | 'timeline' | 'journey' | 'git' | 'quadrant' | 'other';

const KINDS: readonly (readonly [RegExp, DiagramKind])[] = [
  [/^(flowchart|graph)\b/, 'flowchart'],
  [/^sequenceDiagram\b/, 'sequence'],
  [/^classDiagram\b/, 'class'],
  [/^stateDiagram\b/, 'state'],
  [/^erDiagram\b/, 'er'],
  [/^gantt\b/, 'gantt'],
  [/^pie\b/, 'pie'],
  [/^mindmap\b/, 'mindmap'],
  [/^timeline\b/, 'timeline'],
  [/^journey\b/, 'journey'],
  [/^gitGraph\b/, 'git'],
  [/^quadrantChart\b/, 'quadrant'],
  [/^(requirementDiagram|C4\w+|sankey|xychart|block|packet|kanban|architecture|radar|treemap)\b/, 'other'],
];

/** The kind of a Mermaid diagram, from its first word after comments and front matter; undefined when it is none. */
export function diagramKind(source: string): DiagramKind | undefined {
  const lines = source.split('\n');
  let at = 0;
  if (lines[0]?.trim() === '---') {
    at = lines.findIndex((line, index) => index > 0 && line.trim() === '---') + 1;
    if (at === 0) return undefined;
  }
  for (; at < lines.length; at += 1) {
    const line = lines[at]!.trim();
    if (line === '' || line.startsWith('%%')) continue;
    return KINDS.find(([pattern]) => pattern.test(line))?.[1];
  }
  return undefined;
}

/**
 * What a diagram shows now: its source while the fence is open; its source while it is drawn; the drawing, unless the
 * person asked for the source; the source with the reason when it cannot be drawn (`null`: the engine did not load).
 * Only the person's own choice keeps the source up, so a drawing that comes after a failure is shown.
 */
export function diagramView(state: { readonly receiving: boolean; readonly drawn: { readonly ok: boolean } | null | undefined; readonly wantsSource: boolean }): 'receiving' | 'drawing' | 'drawn' | 'source' | 'failed' {
  if (state.receiving) return 'receiving';
  if (state.drawn === undefined) return 'drawing';
  if (state.drawn === null || !state.drawn.ok) return 'failed';
  return state.wantsSource ? 'source' : 'drawn';
}

/** How tall a diagram is drawn in an answer (`.diagram-art`), and how much smaller than made its words can still be read. */
export const DIAGRAM_TALL = 480;
const LEAST = 0.6;

/** The widest a diagram is drawn in an answer: as it was made, or smaller so that the whole of it is seen; a very tall one stops at a size that can be read, and scrolls. */
export const diagramWidth = (made: { readonly width: number; readonly height: number }): number => Math.floor(made.width * Math.min(1, Math.max(LEAST, DIAGRAM_TALL / made.height)));

export type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

const MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n)?/i;

/** The kind of alert a quote's first text marks, and that text without the marker; undefined for a plain quote. */
export function alertOf(first: string): { readonly kind: AlertKind; readonly rest: string } | undefined {
  const found = MARKER.exec(first);
  if (found === null) return undefined;
  return { kind: found[1]!.toLowerCase() as AlertKind, rest: first.slice(found[0].length) };
}

interface Node {
  type: string;
  value?: string;
  children?: Node[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

/** A remark plugin: a quote that starts with an alert marker becomes `<div class="alert alert-<kind>">`. */
export function remarkAlerts(): (tree: unknown) => void {
  const visit = (node: Node): void => {
    if (node.type === 'blockquote') {
      const text = node.children?.[0]?.type === 'paragraph' ? node.children[0].children?.[0] : undefined;
      const alert = text?.type === 'text' && text.value !== undefined ? alertOf(text.value) : undefined;
      if (alert !== undefined && text !== undefined) {
        text.value = alert.rest;
        node.data = { hName: 'div', hProperties: { className: ['alert', `alert-${alert.kind}`], dataAlert: alert.kind } };
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  return (tree) => visit(tree as Node);
}
