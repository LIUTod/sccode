// What runs inside a page to read it and to find what is to be acted on (`page.ts`). It runs in a world of its own
// beside the page's scripts: they neither see it nor reach it, and nothing is written on the page's elements.
// Plain JavaScript, read as text and handed to the browser: there is no build step, and nothing here is from outside.

(() => {
  if (globalThis.sccode !== undefined) return;

  /** Each element's number, kept as long as the element is: the same number never comes to mean another element. */
  const numbers = new WeakMap();
  const elements = new Map();
  let next = 0;
  /** The iframes met while reading last, by the mark left for each in the text. */
  let frames = [];
  /** Fields the person typed in: what stands in them is theirs, and is never read out. */
  const typedIn = new WeakSet();
  /** The agent is typing now. Any other real typing is the person's; a page's own made-up events are not typing. */
  let agentTypes = false;
  /** Something was put in or chosen here since it was loaded, by whomever. */
  let entered = false;
  addEventListener(
    'input',
    (event) => {
      if (!event.isTrusted) return;
      entered = true;
      const field = event.composedPath()[0];
      if (agentTypes) typedIn.delete(field);
      else typedIn.add(field);
    },
    true,
  );

  const ACT =
    'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option],[role=combobox],[role=textbox],[role=searchbox],[role=slider],[role=spinbutton],[role=treeitem],[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only],[onclick]';
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|LINK|META|OBJECT|EMBED|MAP|AREA|DATALIST|OPTION|OPTGROUP|SVG)$/i;
  /** How much of a page is read at all; past it the text says it was cut. */
  const MOST = 600_000;

  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
  const quoted = (text, most = 100) => `"${cut(clean(text), most).replaceAll('"', "'")}"`;
  const shown = (el) => el.checkVisibility({ visibilityProperty: true });

  const roleOf = (el) => {
    const given = clean(el.getAttribute('role')).split(' ')[0].toLowerCase();
    if (given !== '' && given !== 'presentation' && given !== 'none') return given === 'searchbox' ? 'textbox' : given;
    switch (el.tagName) {
      case 'A':
        return 'link';
      case 'BUTTON':
      case 'SUMMARY':
        return 'button';
      case 'SELECT':
        return 'select';
      case 'TEXTAREA':
        return 'textbox';
      case 'INPUT': {
        const type = el.type;
        if (type === 'submit' || type === 'reset' || type === 'button' || type === 'image') return 'button';
        return ['checkbox', 'radio', 'file', 'range', 'color', 'date', 'time', 'datetime-local', 'month', 'week'].includes(type) ? type : 'textbox';
      }
      default:
        return el.isContentEditable ? 'textbox' : 'clickable';
    }
  };

  /** A label's own words, without what stands in the control it holds (every choice of a select, say). */
  const wordsOf = (label) => {
    const said = [];
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
      node.nodeType === 1 ? (node.matches('select,textarea,script,style') || !shown(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT,
    );
    while (walker.nextNode()) said.push(walker.currentNode.data);
    return said.join(' ');
  };
  const nameOf = (el) => {
    const by = clean(el.getAttribute('aria-labelledby'));
    if (by !== '') {
      const root = el.getRootNode();
      const said = clean(by.split(' ').map((id) => root.getElementById?.(id)?.textContent ?? '').join(' '));
      if (said !== '') return said;
    }
    const field = el.matches('input,select,textarea') || el.isContentEditable;
    const told = clean(el.getAttribute('aria-label')) || clean([...(el.labels ?? [])].map(wordsOf).join(' '));
    if (told !== '') return told;
    if (el.tagName === 'INPUT' && ['submit', 'reset', 'button'].includes(el.type) && clean(el.value) !== '') return clean(el.value);
    if (!field && clean(el.innerText) !== '') return clean(el.innerText);
    return (
      clean(el.getAttribute('placeholder')) ||
      clean(el.getAttribute('title')) ||
      clean(el.getAttribute('alt')) ||
      clean(el.querySelector?.('img[alt]')?.getAttribute('alt')) ||
      clean(el.querySelector?.('svg title')?.textContent) ||
      clean(el.getAttribute('name')) ||
      clean(el.id) ||
      ''
    );
  };

  /** What had a number before the page was loaded again, and is there again: by the thing, for the first reading (`read`). */
  let again = new Map();
  const number = (el) => {
    let its = numbers.get(el);
    if (its === undefined) {
      its = again.get(el);
      if (its === undefined) {
        next += 1;
        its = `e${next}`;
      }
      numbers.set(el, its);
      elements.set(its, new WeakRef(el));
    }
    return its;
  };

  const focused = () => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  };

  /** One thing that can be acted on, as the text shows it: `[e5 textbox "Search" value=""]`. `el` is what is clicked, `of` what it stands for. */
  const itemOf = (el, of, name) => {
    const role = roleOf(of);
    const said = [`${number(el)} ${role} ${quoted(name ?? nameOf(of))}`];
    const flag = (attribute, yes, no) => {
      const value = of.getAttribute(attribute);
      if (value === 'true') said.push(yes);
      else if (value === 'false' && no !== undefined) said.push(no);
    };
    if (role === 'select' && of.tagName === 'SELECT') {
      const chosen = [...of.selectedOptions].map((option) => quoted(option.text, 40));
      const options = [...of.options].map((option) => quoted(option.text, 40));
      said.push(`value=${chosen.length === 0 ? '""' : chosen.join(', ')} of ${options.slice(0, 12).join(', ')}${options.length > 12 ? `, … (${options.length} in all)` : ''}`);
    } else if (role === 'file') {
      said.push(of.files?.length ? `holds ${[...of.files].map((file) => quoted(file.name)).join(', ')}` : 'empty');
    } else if ('value' in of && of.matches('input:not([type=checkbox],[type=radio],[type=submit],[type=reset],[type=button],[type=image]),textarea')) {
      said.push(`value=${of.value === '' ? '""' : of.type === 'password' ? '(hidden)' : typedIn.has(of) ? '(typed by the person)' : quoted(of.value)}`);
    } else if (of.isContentEditable) {
      said.push(`value=${clean(of.innerText) === '' ? '""' : typedIn.has(of) ? '(typed by the person)' : quoted(of.innerText)}`);
    }
    if (of.type === 'checkbox' || of.type === 'radio') said.push(of.indeterminate ? 'partly checked' : of.checked ? 'checked' : 'not checked');
    else flag('aria-checked', 'checked', 'not checked');
    if (of.tagName === 'SUMMARY') said.push(of.parentElement?.open ? 'expanded' : 'collapsed');
    else flag('aria-expanded', 'expanded', 'collapsed');
    flag('aria-selected', 'selected');
    flag('aria-pressed', 'pressed');
    if (of.required && (of.value === '' || (of.type === 'checkbox' && !of.checked))) said.push('required');
    if (of.readOnly) said.push('read-only');
    if (of.disabled || of.getAttribute('aria-disabled') === 'true') said.push('disabled');
    if (of.matches(':user-invalid') && clean(of.validationMessage) !== '') said.push(`invalid: ${quoted(of.validationMessage)}`);
    if (focused() === of) said.push('focused');
    if (of.tagName === 'A') {
      const href = clean(of.getAttribute('href'));
      if (href !== '' && !/^javascript:/i.test(href)) said.push(`→ ${cut(href, 200)}`);
    }
    return `[${said.join(' ')}]`;
  };

  /**
   * Text put together piece by piece: spaces between words as the page has them, one line per block, an empty line
   * where a paragraph ends. Only how the last piece ended is looked at, so a long page costs what its length does.
   */
  const writer = () => {
    const parts = [];
    let length = 0;
    /** 0 after words, 1 after a space, 2 at the start of a line, 3 after an empty line (and at the very start). */
    let end = 3;
    let afterItem = false;
    const push = (text, then) => {
      parts.push(text);
      length += text.length;
      end = then;
      afterItem = false;
    };
    return {
      words(raw) {
        let text = raw.replace(/\s+/g, ' ');
        if (end > 0) text = text.trimStart();
        if (text === '') return;
        if (afterItem && !/^[\s.,;:!?)\]、，。；：！？）」』]/.test(text)) push(' ', 1);
        push(text, text.endsWith(' ') ? 1 : 0);
      },
      item(text) {
        if (end === 0) push(' ', 1);
        push(text, 0);
        afterItem = true;
      },
      raw: (text, then = 0) => push(text, then),
      line() {
        if (end < 2) push('\n', 2);
      },
      gap() {
        if (end < 2) push('\n', 2);
        if (end === 2) push('\n', 3);
      },
      full: () => length > MOST,
      text: () => parts.join('').replace(/[ \t]+\n/g, '\n').trim(),
    };
  };

  const childrenOf = (el) => {
    if (el.shadowRoot) return el.shadowRoot.childNodes;
    if (el.tagName === 'SLOT') {
      const given = el.assignedNodes({ flatten: true });
      if (given.length > 0) return given;
    }
    return el.childNodes;
  };

  /** A table that holds data, not one that lays a page out: headed, or the same few plain cells in every row. */
  const holdsData = (table) => {
    if (/^(presentation|none)$/.test(table.getAttribute('role') ?? '') || table.querySelector('table') !== null) return false;
    if (table.tHead !== null || table.caption !== null || table.querySelector('th') !== null) return true;
    const rows = [...table.rows].slice(0, 20);
    const across = rows[0]?.cells.length ?? 0;
    return rows.length > 1 && across > 1 && rows.every((row) => row.cells.length === across) && table.querySelector('form,ul,ol,h1,h2,h3,h4,h5,h6,textarea') === null;
  };

  const walk = (node, w, at) => {
    if (w.full()) return;
    if (node.nodeType === 3) {
      if (at.seen) w.words(node.data);
      return;
    }
    if (node.nodeType !== 1 || SKIP.test(node.tagName) || node === at.skip) return;
    const el = node;
    const tag = el.tagName;
    const style = getComputedStyle(el);
    if (style.display === 'none' || (style.display !== 'contents' && !el.checkVisibility())) return;
    // A hidden element may hold one that is not.
    const seen = style.visibility === 'visible';
    // Folded away: no height, and what does not fit is not shown.
    if (style.overflowY !== 'visible' && el.clientHeight === 0 && el.scrollHeight > 0 && !/^(inline|contents)/.test(style.display)) return;
    const inside = (more) => {
      const then = { ...at, seen, cursor: style.cursor, ...more };
      for (const child of childrenOf(el)) walk(child, w, then);
    };
    if (seen) {
      if (tag === 'IFRAME' || tag === 'FRAME') {
        const box = el.getBoundingClientRect();
        if (box.width < 40 || box.height < 30) return;
        w.line();
        w.raw(`\u0000${frames.length}\u0000`);
        w.line();
        frames.push(el);
        return;
      }
      if (tag === 'IMG') {
        const alt = clean(el.alt);
        if (alt !== '') w.item(`[image ${quoted(alt)}]`);
        return;
      }
      if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'AUDIO') {
        w.item(`[${tag.toLowerCase()}${clean(el.getAttribute('aria-label')) === '' ? '' : ` ${quoted(el.getAttribute('aria-label'))}`}]`);
        return;
      }
      if (tag === 'BR') return w.line();
      if (tag === 'HR') return w.gap();
      if (tag === 'LABEL' && el.control !== null && !el.control.matches('[type=hidden]')) {
        const only = [...el.querySelectorAll(ACT)].every((one) => one === el.control);
        if (!shown(el.control)) {
          // The control itself is drawn by its label: the label is what is clicked.
          if (only) return w.item(itemOf(el, el.control));
        } else if (only) {
          // Its words are the control's name already.
          if (el.contains(el.control)) w.item(itemOf(el.control, el.control));
          return;
        }
      }
      // What a click does something to: known by what it is, or by the hand the page shows over it.
      const acts = tag !== 'BODY' && (el.matches(ACT) || (style.cursor === 'pointer' && at.cursor !== 'pointer' && !at.act));
      if (acts) {
        const words = clean(el.innerText);
        const field = el.matches('input,select,textarea') || el.isContentEditable;
        const whole = field || (words.length <= 100 && el.querySelector(ACT) === null && el.querySelector('table,ul,ol') === null);
        if (style.display !== 'inline' && !style.display.startsWith('inline')) w.line();
        w.item(itemOf(el, el, whole ? undefined : cut(clean(el.getAttribute('aria-label')) || words, 60)));
        if (whole) {
          if (style.display === 'block' || style.display === 'list-item') w.line();
          return;
        }
        inside({ act: true });
        if (!style.display.startsWith('inline')) w.line();
        return;
      }
      if (/^H[1-6]$/.test(tag)) {
        w.gap();
        w.raw(`${'#'.repeat(Number(tag[1]))} `, 1);
        inside({ inHeading: true });
        w.gap();
        return;
      }
      if (tag === 'PRE') {
        w.gap();
        w.raw(`\`\`\`\n${el.innerText.replace(/\n+$/, '')}\n\`\`\``);
        w.gap();
        return;
      }
      if (tag === 'TABLE' && holdsData(el)) {
        w.gap();
        if (el.caption !== null && shown(el.caption)) {
          for (const child of childrenOf(el.caption)) walk(child, w, { ...at, seen: true });
          w.line();
        }
        let headed = false;
        for (const row of el.rows) {
          if (w.full()) break;
          if (!row.checkVisibility()) continue;
          const cells = [...row.cells].map((cell) => {
            const inCell = writer();
            for (const child of childrenOf(cell)) walk(child, inCell, { ...at, seen: true, cursor: style.cursor });
            return inCell.text().replace(/\s*\n\s*/g, ' / ').replaceAll('|', '\\|');
          });
          w.raw(`| ${cells.join(' | ')} |\n`, 2);
          if (!headed && [...row.cells].every((cell) => cell.tagName === 'TH')) w.raw(`|${cells.map(() => '---').join('|')}|\n`, 2);
          headed = true;
        }
        w.gap();
        return;
      }
      if (el.getAttribute('role') === 'row') {
        const cells = [...childrenOf(el)].filter((child) => child.nodeType === 1).map((child) => {
          const inCell = writer();
          walk(child, inCell, { ...at, seen: true, cursor: style.cursor });
          return inCell.text().replace(/\s*\n\s*/g, ' / ');
        });
        w.line();
        w.raw(cells.filter((cell) => cell !== '').join(' | '));
        w.line();
        return;
      }
      if (tag === 'LI' || el.getAttribute('role') === 'listitem') {
        w.line();
        const { list } = at;
        if (list !== undefined) list.n = el.hasAttribute('value') ? el.value : list.n + list.by;
        w.raw(`${'  '.repeat(at.deep)}${list === undefined ? '-' : `${list.n}.`} `, 1);
        inside({ deep: at.deep + 1, list: undefined });
        w.line();
        return;
      }
    }
    // A block stands on lines of its own; inside a heading everything is the heading's line.
    const block = !at.inHeading && !/^(inline|contents|ruby|none)/.test(style.display) && style.display !== 'table-cell';
    if (block) tag === 'P' ? w.gap() : w.line();
    // Numbered where the page shows numbers.
    if (tag === 'OL' && style.listStyleType !== 'none') inside({ list: { n: el.start - (el.reversed ? -1 : 1), by: el.reversed ? -1 : 1 } });
    else inside(tag === 'UL' || tag === 'OL' ? { list: undefined } : {});
    if (block) tag === 'P' ? w.gap() : w.line();
    else if (style.display === 'table-cell') w.words(' ');
  };

  /** The element under a point, through the shadow roots it is in. */
  const under = (x, y) => {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot) {
      const deeper = hit.shadowRoot.elementFromPoint(x, y);
      if (deeper === null || deeper === hit) break;
      hit = deeper;
    }
    return hit;
  };
  const holds = (outer, inner) => {
    for (let at = inner; at !== null && at !== undefined; at = at.parentNode ?? at.host) if (at === outer) return true;
    return false;
  };
  const boxOf = (el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return { x: left, y: top, width, height };
  };
  const elementOf = (ref) => {
    const el = elements.get(ref)?.deref();
    return el?.isConnected ? el : undefined;
  };
  /** What a number on a label stands for: the control it draws. */
  const meantBy = (el) => (el.tagName === 'LABEL' && el.control !== null && !el.matches(ACT) ? el.control : el);
  /** Parts named as a check against programs is, and frames whose address is one's (`human.ts`). */
  const CHECKS = '[id*="captcha" i],[class*="captcha" i]';
  const checkFrame = (address) => /^\w+:\/\/[^/?#]*challenge/i.test(address) || /captcha/i.test(address.split(/[?#]/)[0]);
  const partOfCheck = (el) => {
    if (window !== window.top && checkFrame(location.href)) return true;
    const part = el.tagName === 'IFRAME' && checkFrame(el.src) ? el : el.closest(CHECKS);
    // A whole page put under that word is not one.
    return part !== null && part !== document.body && part !== document.documentElement && part.getBoundingClientRect().height < 700;
  };
  const aboutOf = (el) => {
    const of = meantBy(el);
    return { check: partOfCheck(of) || partOfCheck(el), role: roleOf(of), name: cut(nameOf(of), 100), secret: of.type === 'password', editable: (of.matches('input:not([type=checkbox],[type=radio],[type=submit],[type=reset],[type=button],[type=image],[type=file]),textarea,select') || of.isContentEditable) && !of.disabled && !of.readOnly };
  };
  /** The element a point is on, through frames of the same site; with where that frame begins. */
  const deepUnder = (x, y) => {
    let left = 0;
    let top = 0;
    let hit = under(x, y);
    while (hit?.tagName === 'IFRAME') {
      let its = null;
      try {
        its = hit.contentDocument;
      } catch {
        // Another site's: it is reached through its own reader.
      }
      if (its === null) break;
      const box = hit.getBoundingClientRect();
      left += box.left + hit.clientLeft;
      top += box.top + hit.clientTop;
      const deeper = its.elementFromPoint(x - left, y - top);
      if (deeper === null) break;
      hit = deeper;
    }
    return { hit, left, top };
  };
  /** What is meant by pointing there: a drawing is one thing with all its lines, and what says all that a control says is the control. */
  const meantThere = (hit) => {
    let el = hit;
    while (el.ownerSVGElement) el = el.ownerSVGElement;
    const control = el.closest(ACT);
    return control !== null && control !== el && clean(control.innerText) === clean(el.innerText) ? control : el;
  };
  /** The words in an element that are seen, up to `most`; not what the person typed. */
  const wordsIn = (el, most) => {
    const said = [];
    let length = 0;
    // A whole page of empty boxes is not looked through to its end.
    let parts = 5000;
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
      node.nodeType === 1 ? ((parts -= 1) < 0 || SKIP.test(node.tagName) || node.tagName === 'TEXTAREA' || typedIn.has(node) || !shown(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT,
    );
    while (length <= most && walker.nextNode()) {
      const { data } = walker.currentNode;
      said.push(data.slice(0, most + 1));
      if (clean(data) !== '') length += Math.min(data.length, most);
    }
    return cut(clean(said.join('')), most);
  };
  /** Its opening tag as it stands now, without what a field holds and what may run only once. */
  const openingOf = (el) => {
    const said = [...el.attributes].flatMap(({ name, value }) => (name === 'nonce' || (name === 'value' && el.tagName === 'INPUT') ? [] : [value === '' ? name : `${name}="${cut(clean(value), 200).replaceAll('"', "'")}"`]));
    return cut(`<${[el.localName, ...said].join(' ')}`, 600) + '>';
  };
  /** A name someone chose, not one made by a build step or a library: that one is another the next time. */
  const chosen = (name) => /^[a-z][\w-]*$/i.test(name) && !/\d{3}|^(?:css|sc|jsx|svelte|emotion|radix|headlessui|ember|mui)-/i.test(name) && !/(?:^|[_-])(?=[a-z\d]*\d)(?=[a-z\d]*[a-z])[a-z\d]{5,}$/i.test(name) && !/__[\w-]*[A-Z][\w-]*$/.test(name);
  /** A selector that finds it, and it alone, in the page or the shadow root it is in: the shortest way down from a name. */
  const selectorOf = (el) => {
    const root = el.getRootNode();
    const alone = (selector) => {
      const all = root.querySelectorAll(selector);
      return all.length === 1 && all[0] === el;
    };
    const steps = [];
    for (let at = el; at !== null; at = at.parentElement) {
      const tag = CSS.escape(at.localName);
      if (chosen(at.id) && root.querySelectorAll(`#${CSS.escape(at.id)}`).length === 1) {
        steps.unshift(`#${CSS.escape(at.id)}`);
        return steps.join(' > ');
      }
      const mark = ['data-testid', 'data-test', 'data-cy', 'name'].find((one) => /^[\w .:-]{1,60}$/.test(at.getAttribute(one) ?? ''));
      const its = mark === undefined ? `${tag}${[...at.classList].filter(chosen).slice(0, 2).map((name) => `.${CSS.escape(name)}`).join('')}` : `${tag}[${mark}="${at.getAttribute(mark)}"]`;
      const beside = at.parentNode === null ? [] : [...at.parentNode.children].filter((one) => one.localName === at.localName);
      steps.unshift(beside.filter((one) => one.matches(its)).length > 1 ? `${its}:nth-of-type(${beside.indexOf(at) + 1})` : its);
      const way = steps.join(' > ');
      // One told only by its place among others says more with what it stands in.
      if (alone(way) && !steps[0].includes(':nth-of-type')) return way;
    }
    return steps.join(' > ');
  };
  /** What it is in, from the nearest: a shadow root, a frame of this site. */
  const aroundOf = (el) => {
    const around = [];
    for (let at = el; around.length < 5; ) {
      const root = at.getRootNode();
      const frame = root.host === undefined ? root.defaultView?.frameElement : undefined;
      const by = root.host ?? frame;
      if (by === null || by === undefined) break;
      around.push({ what: root.host === undefined ? 'frame' : 'shadow root', selector: selectorOf(by), ...(root.host === undefined ? { url: root.URL } : {}) });
      at = by;
    }
    return around;
  };
  /** What the person pointed at last, to be handed on. */
  let pointedAt;
  const setValue = (field, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value);
    typedIn.delete(field);
    entered = true;
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const chooseIn = (select, option) => {
    if (!select.multiple) select.selectedIndex = option.index;
    else if (option !== undefined) option.selected = true;
    select.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** The choice with these words or this value; else the first whose words hold them. */
  const optionFor = (options, wanted) => options.find((one) => clean(one.text).toLowerCase() === wanted || one.value.toLowerCase() === wanted) ?? options.find((one) => wanted !== '' && clean(one.text).toLowerCase().includes(wanted));
  /** The dialog that lies over the page, when one does. */
  const dialogOver = () => [...document.querySelectorAll('dialog:modal,[aria-modal=true]')].filter((one) => shown(one)).at(-1);
  /** What moves when the wheel turns over an element: the nearest thing around it with room that way, else the nearest that scrolls at all, else the page. */
  const scrollerOf = (el, right, down) => {
    const root = document.scrollingElement ?? document.documentElement;
    const room = (one) => (down > 0 ? one.scrollTop + one.clientHeight < one.scrollHeight - 1 : down < 0 ? one.scrollTop > 0 : false) || (right > 0 ? one.scrollLeft + one.clientWidth < one.scrollWidth - 1 : right < 0 ? one.scrollLeft > 0 : false);
    let first;
    for (let at = el; at !== null && at !== undefined && at !== root; at = at.assignedSlot ?? at.parentElement ?? at.getRootNode().host) {
      if (at === document.body && at !== root) continue;
      const style = getComputedStyle(at);
      const scrolls = (/auto|scroll/.test(style.overflowY) && at.scrollHeight > at.clientHeight + 1) || (/auto|scroll/.test(style.overflowX) && at.scrollWidth > at.clientWidth + 1);
      if (!scrolls) continue;
      if (room(at)) return at;
      first ??= at;
    }
    return first !== undefined && !room(root) ? first : root;
  };
  const placeOf = (one) => ({ top: Math.round(one.scrollTop), left: Math.round(one.scrollLeft), high: one.clientHeight, wide: one.clientWidth, height: one.scrollHeight, width: one.scrollWidth });
  /** What was scrolled last. */
  let scrolled;
  /** How many times the page is drawn after the wheel was turned before it counts as not moving. */
  const BEGUN = 5;
  /** The select the person opened last: its choices are drawn by the window (a system menu is not in the picture). */
  let opened;

  /**
   * What can be acted on, by its kind and words, where only one thing here has both: that one is the same thing to
   * whoever reads the page, also after it was loaded again. Of several alike (a "Delete" on each line) nobody can
   * tell which it was, so none is here.
   */
  const MOST_TOLD = 1500;
  const told = () => {
    const found = new Map();
    const all = document.querySelectorAll(ACT);
    if (all.length > MOST_TOLD) return found;
    const twice = new Set();
    for (const el of all) {
      const { role, name } = aboutOf(el);
      if (name === '') continue;
      const its = `${role} ${name}`;
      if (found.has(its)) twice.add(its);
      else found.set(its, el);
    }
    for (const its of twice) found.delete(its);
    return found;
  };
  const place = (url) => url.replace(/#.*$/, '');

  globalThis.sccode = {
    /** The page as text, what can be acted on numbered from `from` + 1, or as before when `had` is an earlier reading of this address; each iframe leaves a mark where it stands. */
    read(from, had) {
      next = Math.max(next, from);
      again = new Map();
      if (had !== undefined && elements.size === 0 && place(had.url) === place(location.href)) for (const [its, el] of told()) if (Object.hasOwn(had.names, its)) again.set(el, had.names[its]);
      frames = [];
      for (const [ref, held] of elements) if (held.deref()?.isConnected !== true) elements.delete(ref);
      const w = writer();
      const at = { seen: true, cursor: '', deep: 0, act: false, inHeading: false, list: undefined, skip: undefined };
      // A dialog over the page comes first: what is under it cannot be reached meanwhile.
      const over = dialogOver();
      if (over !== undefined) {
        w.raw('[a dialog over the page]\n', 2);
        walk(over, w, at);
        w.gap();
        w.raw('[the page under it]\n', 2);
      }
      if (document.body !== null) walk(document.body, w, { ...at, skip: over });
      return { title: clean(document.title), url: location.href, text: `${w.text()}${w.full() ? '\n[the page is longer; it was read up to here]' : ''}`, next, frames: frames.length, names: Object.fromEntries([...told()].flatMap(([its, el]) => (numbers.has(el) ? [[its, numbers.get(el)]] : []))) };
    },
    frame: (at) => frames[at],
    element: (ref) => meantBy(elementOf(ref)),
    /** Where an iframe's own page begins, in this frame's view. */
    frameAt(at) {
      const el = frames[at];
      if (el?.isConnected !== true) return undefined;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { x: box.left + el.clientLeft + parseFloat(style.paddingLeft), y: box.top + el.clientTop + parseFloat(style.paddingTop) };
    },
    /** What a number stands for; undefined when it is not on the page now. */
    about(ref) {
      const el = ref === undefined ? document.activeElement : elementOf(ref);
      return el === undefined || el === null ? undefined : aboutOf(el);
    },
    /** Scrolls it into view (`near`: no further than it has to) and says where to click it; `covered` by what, when something else would get the click. */
    locate(ref, near = false) {
      const el = elementOf(ref);
      if (el === undefined) return undefined;
      el.scrollIntoView({ block: near ? 'nearest' : 'center', inline: near ? 'nearest' : 'center', behavior: 'instant' });
      const all = [...el.getClientRects()].filter((box) => box.width > 0 && box.height > 0);
      if (all.length === 0) return { hidden: true, ...aboutOf(el) };
      const box = boxOf(el);
      // The middle of what is in view, then near its corners; a link broken over two lines, on its first.
      const points = all.flatMap((one) => {
        const left = Math.max(one.left, 0);
        const right = Math.min(one.right, innerWidth);
        const top = Math.max(one.top, 0);
        const bottom = Math.min(one.bottom, innerHeight);
        if (right <= left || bottom <= top) return [];
        const across = (share) => left + (right - left) * share;
        const down = (share) => top + (bottom - top) * share;
        return [[across(0.5), down(0.5)], [across(0.2), down(0.3)], [across(0.8), down(0.3)], [across(0.2), down(0.7)], [across(0.8), down(0.7)]];
      });
      const of = meantBy(el);
      const gets = (hit) => hit !== null && (holds(el, hit) || holds(of, hit) || hit.closest?.('label')?.control === of);
      const at = points.find(([x, y]) => gets(under(x, y)));
      if (at !== undefined) return { x: at[0], y: at[1], box, ...aboutOf(el) };
      const first = points[0];
      if (first === undefined) return { hidden: true, ...aboutOf(el) };
      const hit = under(first[0], first[1]);
      const by = hit?.closest?.(ACT) ?? hit;
      return { box, covered: by === null ? 'something else' : `${numbers.get(by) ?? `<${by.tagName.toLowerCase()}>`} ${quoted(nameOf(by), 60)}`, ...aboutOf(el) };
    },
    /** Where a thing stands, the middle of its part in view, and nothing moved for it; without a number, what has the keys. */
    standing(ref) {
      const el = ref === undefined ? focused() : elementOf(ref);
      if (el === undefined || el === null || el === document.body || el === document.documentElement) return undefined;
      const box = boxOf(el);
      const [left, top, right, bottom] = [Math.max(box.x, 0), Math.max(box.y, 0), Math.min(box.x + box.width, innerWidth), Math.min(box.y + box.height, innerHeight)];
      return right <= left || bottom <= top ? undefined : { x: (left + right) / 2, y: (top + bottom) / 2, box };
    },
    /**
     * Makes a field ready to be typed in, all of it selected. A choice (a select) or a value with a form of its own (a
     * date, a colour, a range) is set here instead; says how it went.
     */
    fill(ref, text) {
      const el = elementOf(ref);
      if (el === undefined) return { gone: true };
      const field = meantBy(el);
      if (field.tagName === 'SELECT') {
        const option = optionFor([...field.options], clean(text).toLowerCase());
        if (option === undefined) return { choices: [...field.options].map((one) => clean(one.text)) };
        if (option.disabled) return { choices: [...field.options].filter((one) => !one.disabled).map((one) => clean(one.text)) };
        field.focus();
        chooseIn(field, option);
        return { set: clean(option.text) };
      }
      if (field.tagName === 'INPUT' && ['date', 'time', 'datetime-local', 'month', 'week', 'color', 'range'].includes(field.type)) {
        field.focus();
        setValue(field, text);
        return field.value === '' && text !== '' ? { form: field.type } : { set: field.value };
      }
      field.focus();
      if (typeof field.select === 'function') field.select();
      else if (field.isContentEditable) {
        const all = document.createRange();
        all.selectNodeContents(field);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(all);
      }
      return { type: true };
    },
    typing(on) {
      agentTypes = on;
    },
    /** Whether a thing is there, seen, and not switched off. */
    usable(ref) {
      const el = elementOf(ref);
      if (el === undefined || !shown(el)) return false;
      const of = meantBy(el);
      return !of.disabled && of.getAttribute('aria-disabled') !== 'true' && [...el.getClientRects()].some((box) => box.width > 0 && box.height > 0);
    },
    /** Whether something a selector names can be seen; undefined when it is no selector. */
    sees(selector) {
      try {
        return [...document.querySelectorAll(selector)].some((one) => shown(one));
      } catch {
        return undefined;
      }
    },
    /** Settles when something on the page changes, or `most` ms have passed. */
    changes: (most) =>
      new Promise((done) => {
        const end = () => {
          watcher.disconnect();
          clearTimeout(limit);
          done(true);
        };
        const limit = setTimeout(end, most);
        const watcher = new MutationObserver(end);
        if (document.documentElement !== null) watcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
      }),
    /**
     * Chooses these in a drop-down, by their words or values; in one that takes several, exactly these. Says what was
     * chosen, or why nothing was.
     */
    pick(ref, wanted) {
      const el = elementOf(ref);
      if (el === undefined) return { gone: true };
      const select = meantBy(el);
      if (select.tagName !== 'SELECT') return { other: roleOf(select) };
      if (select.disabled) return { off: true };
      if (!select.multiple && wanted.length !== 1) return { one: true };
      const options = [...select.options];
      const found = [];
      for (const words of wanted) {
        const said = clean(words).toLowerCase();
        const option = optionFor(options, said);
        if (option === undefined || option.disabled) return { none: words, choices: options.filter((one) => !one.disabled).map((one) => clean(one.text)) };
        found.push(option);
      }
      select.focus();
      if (select.multiple) for (const option of options) option.selected = found.includes(option);
      chooseIn(select, found[0]);
      return { chose: found.map((option) => clean(option.text)) };
    },
    /**
     * What a turn of the wheel would move, and where the pointer has to be for it: what the thing with this number
     * stands in; without one the page, or, where the page itself does not scroll, what fills its middle.
     */
    scroller(ref, right, down) {
      let x;
      let y;
      if (ref !== undefined) {
        const its = globalThis.sccode.locate(ref);
        if (its === undefined) return undefined;
        if (its.x === undefined) return { hidden: true, covered: its.covered };
        ({ x, y } = its);
        scrolled = scrollerOf(elementOf(ref), right, down);
      } else {
        const over = dialogOver()?.getBoundingClientRect();
        const middle = over === undefined ? [innerWidth / 2, innerHeight / 2] : [over.left + over.width / 2, over.top + over.height / 2];
        const points = over === undefined ? [middle, [8, middle[1]], [innerWidth - 24, middle[1]], [middle[0], 8], [middle[0], innerHeight - 8]] : [middle];
        const root = document.scrollingElement ?? document.documentElement;
        const at = points.find((point) => scrollerOf(under(...point), right, down) === root && under(...point)?.tagName !== 'IFRAME') ?? middle;
        [x, y] = at;
        const hit = under(x, y);
        if (hit?.tagName === 'IFRAME') return { x, y, frame: true };
        scrolled = scrollerOf(hit, right, down);
      }
      const root = document.scrollingElement ?? document.documentElement;
      return { x, y, ...(scrolled === root ? {} : { box: boxOf(scrolled) }), ...placeOf(scrolled) };
    },
    /** Moves it to its beginning or its end at once. */
    scrollTo(end) {
      scrolled?.scrollTo({ top: end ? scrolled.scrollHeight : 0, behavior: 'instant' });
    },
    /** Where it stands once it has stopped moving; `from`: where it stood before. */
    async scrolled(from) {
      const began = performance.now();
      // A machine that draws slowly has not moved it before it draws again.
      let drawn = 0;
      const count = () => (drawn += 1) < BEGUN && requestAnimationFrame(count);
      requestAnimationFrame(count);
      let last = placeOf(scrolled);
      for (let still = 0; performance.now() - began < 2000; ) {
        await new Promise((done) => setTimeout(done, 40));
        const now = placeOf(scrolled);
        still = now.top === last.top && now.left === last.left ? still + 1 : 0;
        last = now;
        // Given a moment to begin.
        if (still >= 3 && (now.top !== from.top || now.left !== from.left || (drawn >= BEGUN && performance.now() - began > 400))) break;
      }
      return last;
    },
    /** The address of what a thing leads to or shows: a link's, a picture's, a film's. */
    source(ref) {
      const el = elementOf(ref);
      if (el === undefined) return undefined;
      const link = el.closest('a[href]');
      if (link !== null && /^(?:https?|data|blob):/.test(link.href)) return link.href;
      const holds = el.matches('img,video,audio,embed,object,iframe') ? el : el.querySelector('img,video,audio,embed,object');
      return holds === null ? '' : holds.currentSrc || holds.src || holds.data || '';
    },
    /** What tells whether the page asks for proof that a person is there (`human.ts`). */
    checks() {
      const { body } = document;
      if (body === null) return { words: '', size: 0, fields: 0, parts: [] };
      const seen = (el) => el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
      const laidOver = (el) => {
        for (let one = el, up = 0; one !== null && up < 5; one = one.parentElement, up += 1) if (/fixed|absolute/.test(getComputedStyle(one).position)) return true;
        return false;
      };
      const found = [...document.querySelectorAll(`iframe,${CHECKS}`)].filter((el) => el !== body && partOfCheck(el) && seen(el));
      const parts = found.slice(0, 20).map((el) => {
        const { width, height, left, top, right, bottom } = el.getBoundingClientRect();
        return { width, height, over: right > 0 && bottom > 0 && left < innerWidth && top < innerHeight && laidOver(el) };
      });
      const long = body.textContent.length > 100000;
      const words = long ? '' : body.innerText;
      const fields = [...document.querySelectorAll('input:not([type="hidden"],[type="checkbox"],[type="radio"],[type="submit"],[type="button"],[type="image"],[type="file"],[type="range"],[type="reset"]),textarea')].filter((el) => seen(el) && !partOfCheck(el)).length;
      return { words: words.slice(0, 3000), size: long ? 100000 : words.length, fields, parts };
    },
    /** Next to nothing to read or use stands on it, and it has scripts or a refresh that may bring more. */
    bare() {
      const { body } = document;
      if (document.querySelector('script,meta[http-equiv="refresh" i]') === null) return false;
      if (body === null) return true;
      if (body.innerText.trim().length >= 40 || body.querySelector('a[href],button,input:not([type="hidden"]),select,textarea,canvas,video,iframe,object,embed') !== null) return false;
      return ![...body.querySelectorAll('*')].some((one) => one.shadowRoot !== null || (one.tagName === 'IMG' && one.naturalWidth >= 200));
    },
    /** Settles once nothing on the page has changed for `still` ms, or `most` ms have passed: whether it was the first. */
    quiet: (still, most) =>
      new Promise((done) => {
        const end = (quiet) => {
          watcher.disconnect();
          clearTimeout(timer);
          clearTimeout(limit);
          done(quiet);
        };
        let timer = setTimeout(end, still, true);
        const limit = setTimeout(end, most, false);
        const watcher = new MutationObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(end, still, true);
        });
        if (document.documentElement !== null) watcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'disabled', 'open', 'aria-expanded', 'aria-busy', 'value', 'src'] });
      }),
    /** For the person's pointer: the cursor there, and the choices when it is on a select. */
    at(x, y) {
      const { hit, left, top } = deepUnder(x, y);
      if (hit === null) return { cursor: 'default' };
      const cursor = hit.ownerDocument.defaultView.getComputedStyle(hit).cursor;
      const field = hit.closest?.('input,textarea,[contenteditable]');
      return { cursor: cursor === 'auto' ? (field !== null && field !== undefined && !/^(checkbox|radio|button|submit|reset|file|range|color|image)$/.test(field.type ?? '') ? 'text' : 'default') : cursor, frame: hit.tagName === 'IFRAME', left, top };
    },
    /** For a person who points at a thing: what it is and where; `whole`: also what says it to someone who does not see the page. */
    pointed(x, y, whole) {
      const { hit, left, top } = deepUnder(x, y);
      if (hit === null) return undefined;
      const el = meantThere(hit);
      const box = el.getBoundingClientRect();
      const its = { tag: el.localName, box: { x: box.left + left, y: box.top + top, width: box.width, height: box.height } };
      if (whole !== true) return its;
      pointedAt = new WeakRef(el);
      const field = el.matches('input,select,textarea') || el.isContentEditable;
      return {
        ...its,
        role: el.matches(ACT) || el.hasAttribute('role') ? roleOf(el) : '',
        // A field with no label has no words, whatever the page calls it in its code.
        words: field ? cut([clean(el.getAttribute('name')), clean(el.id)].includes(nameOf(el)) ? '' : nameOf(el), 300) : cut(clean(el.getAttribute('aria-label')), 300) || wordsIn(el, 300) || cut(clean(el.getAttribute('alt')) || clean(el.getAttribute('title')), 300),
        opening: openingOf(el),
        selector: selectorOf(el),
        around: aroundOf(el),
      };
    },
    pointedAt: () => pointedAt?.deref(),
    choicesAt(x, y) {
      const { hit, left, top } = deepUnder(x, y);
      const select = hit?.closest?.('select');
      if (select === null || select === undefined || select.disabled || select.multiple || select.size > 1) return undefined;
      opened = new WeakRef(select);
      const box = select.getBoundingClientRect();
      select.focus();
      return { box: { x: box.left + left, y: box.top + top, width: box.width, height: box.height }, options: [...select.options].slice(0, 500).map((option) => ({ text: clean(option.text), chosen: option.selected, off: option.disabled })) };
    },
    choose(at) {
      const select = opened?.deref();
      const option = select?.options[at];
      if (option !== undefined && !option.disabled) chooseIn(select, option);
    },
    /**
     * What the person copies, or cuts (`cuts`), for their clipboard: asked of the page first, as by any browser, for an
     * editor that draws its own words selects nothing here. `left`: the page leaves it to the browser to take the words
     * away. Nothing from a password; undefined where a frame that cannot be looked into has the keys, or another has.
     */
    selected(cuts) {
      if (window !== window.top && !document.hasFocus()) return undefined;
      let of = window;
      let at = focused();
      while (at?.tagName === 'IFRAME') {
        try {
          if (at.contentDocument === null) return undefined;
          of = at.contentWindow;
          at = at.contentDocument.activeElement;
        } catch {
          return undefined;
        }
      }
      if (at?.type === 'password') return { text: '' };
      const field = at?.matches?.('input,textarea') === true || at?.isContentEditable === true;
      const words = typeof at?.selectionStart === 'number' ? at.value.slice(at.selectionStart, at.selectionEnd) : of.getSelection()?.toString() ?? '';
      const clip = new DataTransfer();
      const body = of.document.body;
      const place = at != null && at !== body ? at : (of.getSelection()?.anchorNode?.parentElement ?? body);
      const left = place?.dispatchEvent(new ClipboardEvent(cuts ? 'cut' : 'copy', { clipboardData: clip, bubbles: true, cancelable: true, composed: true })) ?? true;
      const text = (left ? '' : clip.getData('text/plain')) || words;
      return { text, ...(cuts && left && field && words !== '' ? { left } : {}) };
    },
    /** Hands the page the person's paste, as their clipboard would; true when the page left it to the browser. */
    pasted(text) {
      let at = focused() ?? document.body;
      while (at?.tagName === 'IFRAME') {
        try {
          if (at.contentDocument?.activeElement == null) break;
          at = at.contentDocument.activeElement;
        } catch {
          break;
        }
      }
      const clip = new DataTransfer();
      clip.setData('text/plain', text);
      if (at?.matches?.('input,textarea') || at?.isContentEditable) typedIn.add(at);
      return at?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clip, bubbles: true, cancelable: true, composed: true })) ?? true;
    },
    /** What would be lost were it loaded again: what was put in here, or something heard that plays; else false. */
    holds: () => (entered ? 'entered' : [...document.querySelectorAll('audio,video')].some((one) => !one.paused && !one.ended && !one.muted) && 'plays'),
    icon() {
      const link = [...document.querySelectorAll('link[rel~="icon"],link[rel="shortcut icon"],link[rel="apple-touch-icon"]')].find((one) => one.href !== '');
      return link?.href ?? (/^https?:$/.test(location.protocol) ? new URL('/favicon.ico', location.href).href : '');
    },
    status: () => performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0,
  };
})();
