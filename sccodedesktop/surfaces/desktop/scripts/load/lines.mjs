// Where each number has its line, and why there: what the product promises where it says one,
// else what a person begins to feel. A number with no line here is told, not judged. The same lines hold where the page is slowed, as an
// ordinary laptop is: a person there feels the same.
const LINES = [
  // Promised: no frame lost: 16 ms for the work of one, for nineteen of twenty.
  [/: frame, p95 ms$/, 16],
  // A task over 50 ms is felt as a stop (the web's own measure).
  [/longest task, ms$/, 50],
  // Promised: a session's content within 100 ms of going to it. Opened the first time it is read from the disk too.
  [/^(its tab again|from tab to tab.*): ms$/, 100],
  [/^open .*: ms$/, 150],
  // Windows and lists: at once, as a switch is; with much behind them, 150.
  [/^(sessions|sessions at a key|sessions found|search in what was said|usage|projects|its turns|change of .*|folder of .*|.* files not committed): ms$/, 150],
  // Promised: able to type within 1.5 s of the start.
  [/^start: ms to typing$/, 1500],
  [/^workbench: ms from loading$/, 1500],
  // Typing answered within 50 ms, the wait for the screen in it.
  [/key to frame, p95 ms$/, 50],
  [/work for a key, p95 ms$/, 16],
  // Half the thread is left for the person's own doing.
  [/thread at work, %$/, 50],
  // What is being read stays where it is.
  [/: moved, px$/, 1],
  [/frames without it$/, 0],
  [/^from tab to tab: .*, times$/, 0],
  [/frames with empty room, %$/, 1],
  // Idle: close to nothing.
  [/^idle.*: processor, % of a core$/, 0.5],
  // Memory: what was closed is let go.
  [/grown, %$/, 10],
  // What an ordinary laptop (8 GB, of which its system leaves some 4) can spare for one program: a gigabyte with much
  // open in it, less with nothing.
  [/^(just opened|tabs closed|stopped and closed|their session closed): memory, MB$/, 850],
  [/^(\d+ tabs?|twenty tabs|two of them gone to|a session|three terminals|at work|at rest|and one of 3,000 turns): memory, MB$/, 1000],
  // Out of view: a page or a program that never rests may not keep a processor busy, nor the window's own marks.
  [/^(three pages, none in view|a while later): processor, %$/, 10],
  [/^(it prints out of view|it prints, the window hidden): processor, %$/, 50],
  [/^at work: processor, %$/, 15],
  [/window hidden: processor, %$/, 10],
  // Nothing goes on once the app has gone.
  [/^processes left behind$/, 0],
];
export const lineOf = (name) => LINES.find(([which]) => which.test(name))?.[1];
