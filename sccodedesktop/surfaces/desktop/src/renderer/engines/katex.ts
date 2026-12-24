// The formula engine, built on its own (`build.mjs`) and loaded the first time an answer has a formula (`engines.ts`).
import katex from 'katex';

(window as unknown as { __sccodeKatex?: typeof katex }).__sccodeKatex = katex;
