import type { Line } from '@sccode/home/format';

/** Which model a `set model` names, without the thinking level it may add: `<connection> (<model>)`. */
export const modelOf = (label: unknown): string | undefined => (typeof label === 'string' ? label.replace(/ thinking=\S+$/, '') : undefined);

/**
 * How a record is read for the model it is to be sent to, line after line from its beginning (undefined: left out):
 * another model's thinking taken out (its `opaque` is that service's signature, which no other accepts), and empty
 * words with it; words left with nothing are left out. Who said what is on each line (`model`), or for older lines, the
 * `set model` before them. So with the id a service gave a call (`given`): the `model` line of the answer the call came
 * in says whose it is. `writing`: a handoff is being written from this line on, and what was said of it is in what is sent.
 */
export const forSpeaker = (to: string | undefined, writing = Infinity) => (): ((line: Line) => Line | undefined) => {
  let before: string | undefined;
  let answered: string | undefined;
  const said = (line: Line): Line => {
    if (line.kind !== 'said' || line.handoff !== true || line.line < writing) return line;
    const { handoff: _handoff, ...rest } = line;
    return rest;
  };
  return (line) => {
    if (line.kind === 'set' && line.what === 'model') before = modelOf(line.to);
    if (line.kind === 'model') answered = line.standIn?.by ?? line.asked ?? before;
    if (line.kind === 'call' && line.given !== undefined && answered !== to) {
      const { given: _given, ...rest } = line;
      return rest;
    }
    if (line.kind !== 'said' || line.who !== 'agent' || line.parts === undefined) return said(line);
    const by = line.model ?? before;
    const other = to !== undefined && by !== undefined && by !== to;
    const parts = line.parts.filter((part) => !(part.type === 'text' && part.text === '') && !(other && part.type === 'think'));
    if (parts.length === line.parts.length) return said(line);
    return parts.length > 0 ? said({ ...line, parts }) : undefined;
  };
};
