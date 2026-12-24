// The diagram engine, built on its own (`build.mjs`) and loaded the first time an answer has a diagram (`engines.ts`).
// Mermaid source is drawn as SVG by pele, which takes its colours from CSS variables, so a theme switch needs no redraw.
// The SVG is sanitised again before it reaches the page: no links, pictures, scripts or forms.
import DOMPurify from 'dompurify';
import { PeleError, renderAsync } from 'pele/lazy';

const FORBIDDEN = ['style', 'foreignObject', 'a', 'image', 'form', 'input', 'button', 'select', 'textarea', 'option', 'label', 'output'];

export type Drawn = { readonly ok: true; readonly svg: string; readonly width: number; readonly height: number } | { readonly ok: false; readonly line?: number; readonly message: string };

const engine = {
  async render(source: string, idPrefix: string, font: string, mono: string): Promise<Drawn> {
    try {
      // Mermaid's own bounds: 500 edges, and room for comments in a long source.
      const drawn = await renderAsync(source, { idPrefix, fontFamily: font, fontFamilyMono: mono, fontSize: 14, links: false, images: false, maxEdges: 500, limit: 100_000 });
      return { ok: true, svg: DOMPurify.sanitize(drawn.svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: FORBIDDEN }), width: drawn.width, height: drawn.height };
    } catch (error) {
      if (error instanceof PeleError) return { ok: false, ...(error.line > 0 ? { line: error.line } : {}), message: error.message };
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  },
};

(window as unknown as { __sccodeDiagram?: typeof engine }).__sccodeDiagram = engine;
