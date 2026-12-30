/** The line a command, or code in Python, is known by. */

import { expect, it } from 'vitest';

import { tellingLine } from './telling.ts';

it('code in Python: the line that does something, not what it brings in, names given a value written out, or a remark', () => {
  expect(tellingLine('import time\nrows = 0\nfor n in range(140):\n    rows += 5000')).toBe('for n in range(140):');
  expect(tellingLine('import os, sys\nfrom pathlib import Path\n\n# The orders of a month\nfolder = "data"\nlimit, page = 50, 1\ndf = pd.read_csv(f"{folder}/orders.csv")\ndf.describe()')).toBe('df = pd.read_csv(f"{folder}/orders.csv")');
  expect(tellingLine('from collections import (\n    Counter,\n    deque,\n)\nCounter(open("log.txt").read().split()).most_common(5)')).toBe('Counter(open("log.txt").read().split()).most_common(5)');
  expect(tellingLine('sizes = [1, 2,\n         3]\nDEBUG = True\nprint(sum(sizes))')).toBe('print(sum(sizes))');
  // It only makes ready: known by that.
  expect(tellingLine('import numpy as np')).toBe('import numpy as np');
  expect(tellingLine('import numpy as np\nrows = 40')).toBe('import numpy as np');
});

it('what only looks like these does something', () => {
  expect(tellingLine('set -e\nimportant --now\nmake')).toBe('important --now');
  expect(tellingLine('import re\nrows = [load(name) for name in names]\nlen(rows)')).toBe('rows = [load(name) for name in names]');
  expect(tellingLine('import re\nimport_all()\nfrom_disk()')).toBe('import_all()');
});
