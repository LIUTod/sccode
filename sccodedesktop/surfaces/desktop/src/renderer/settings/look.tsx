/** 外观: the window in small with the theme, the accent and the wallpaper it is made of; the conversation's type; movement. */

import { Segmented, Switch } from '../controls.tsx';
import { phrase, t } from '../i18n.ts';
import { live } from '../live.ts';
import { ACCENTS, CODE_SIZES, DENSITIES, keepNow, setPrefs, setTheme, TEXT_SIZES, usePref, usePrefs, ZOOMS, type Accent, type Density, type Theme } from '../prefs.ts';
import { Part } from '../sections.tsx';
import type { Controls } from './controls.ts';
import { isHere } from './entries.ts';
import { Piece, Row, Steps } from './parts.tsx';
import { systemControls } from './system.tsx';
import { wallControls, Wallpapers } from './wallpaper.tsx';

// The words in these tables are keys, translated where they are shown.
const ACCENT_NAMES: Readonly<Record<Accent, string>> = { blue: phrase('蓝'), violet: phrase('紫'), cyan: phrase('青'), pink: phrase('粉'), graphite: phrase('石墨') };
const DENSITY_NAMES: Readonly<Record<Density, string>> = { compact: phrase('紧凑'), normal: phrase('标准'), relaxed: phrase('宽松') };
const percent = (value: number): string => `${String(Math.round(value * 100))}%`;
const sizes = (list: readonly number[]) => list.map((size) => ({ value: String(size), name: String(size) }));

/** So long after the last press the window takes the size chosen: at once, the button would go from under the pointer. */
const REST_MS = 600;
/** The size chosen, until the window has it. */
const chosen = live<{ readonly zoom?: number | undefined }>({});
let rests: number | undefined;
function setZoom(zoom: number): void {
  chosen.set({ zoom });
  window.clearTimeout(rests);
  rests = window.setTimeout(takeZoom, REST_MS);
}
function takeZoom(): void {
  const { zoom } = chosen.get();
  if (zoom === undefined) return;
  window.clearTimeout(rests);
  setPrefs({ zoom });
  chosen.set({ zoom: undefined });
}
window.addEventListener('beforeunload', () => (takeZoom(), keepNow()));
const useZoom = (): number => {
  const { zoom } = usePrefs();
  return chosen.use((now) => now.zoom) ?? zoom;
};

function Themes() {
  const theme = usePref('theme');
  const options: { value: Theme; name: string }[] = [
    { value: 'system', name: t('跟随系统') },
    { value: 'light', name: t('浅色') },
    { value: 'dark', name: t('深色') },
    { value: 'wall', name: t('壁纸') },
  ];
  return <Segmented<Theme> label={t('主题')} options={options} value={theme} onChange={setTheme} />;
}

function Accents() {
  const { accent } = usePrefs();
  return (
    <div
      className="swatches"
      role="radiogroup"
      aria-label={t('强调色')}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = (ACCENTS.indexOf(accent) + step + ACCENTS.length) % ACCENTS.length;
        setPrefs({ accent: ACCENTS[next]! });
        (event.currentTarget.children[next] as HTMLElement).focus();
      }}
    >
      {ACCENTS.map((one) => (
        <button key={one} type="button" role="radio" aria-checked={accent === one} tabIndex={accent === one ? 0 : -1} aria-label={t(ACCENT_NAMES[one])} title={t(ACCENT_NAMES[one])} className={`swatch ${one}`} onClick={() => setPrefs({ accent: one })} />
      ))}
    </div>
  );
}

/** As a search gives them, each in a row of its own. */
export const lookControls = {
  ...wallControls,
  theme: ({ query }) => (
    <Row id="theme" query={query ?? ''}>
      <Themes />
    </Row>
  ),
  accent: ({ query }) => (
    <Row id="accent" query={query ?? ''}>
      <Accents />
    </Row>
  ),
  glance: ({ query }) => {
    const { glance } = usePrefs();
    return (
      <Row id="glance" query={query ?? ''}>
        <Switch label={t('Agent 操作画面')} on={glance} onChange={(next) => setPrefs({ glance: next })} />
      </Row>
    );
  },
  still: ({ query }) => {
    const { still } = usePrefs();
    const asked = matchMedia('(prefers-reduced-motion: reduce)').matches;
    return (
      <Row id="still" query={query ?? ''} note={asked ? t('系统已开启「减弱动态效果」，始终生效') : undefined}>
        <Switch label={t('减少动态效果')} on={still || asked} onChange={(next) => !asked && setPrefs({ still: next })} />
      </Row>
    );
  },
  zoom: ({ query }) => {
    const zoom = useZoom();
    return (
      <Row id="zoom" query={query ?? ''}>
        <Segmented<string> label={t('界面大小')} options={ZOOMS.map((one) => ({ value: String(one), name: percent(one) }))} value={String(zoom)} onChange={(next) => setZoom(Number(next))} />
      </Row>
    );
  },
  text: ({ query }) => {
    const { textSize } = usePrefs();
    return (
      <Row id="text" query={query ?? ''}>
        <Segmented<string> label={t('对话字号')} options={sizes(TEXT_SIZES)} value={String(textSize)} onChange={(next) => setPrefs({ textSize: Number(next) })} />
      </Row>
    );
  },
  code: ({ query }) => {
    const { codeSize } = usePrefs();
    return (
      <Row id="code" query={query ?? ''}>
        <Segmented<string> label={t('代码字号')} options={sizes(CODE_SIZES)} value={String(codeSize)} onChange={(next) => setPrefs({ codeSize: Number(next) })} />
      </Row>
    );
  },
  density: ({ query }) => {
    const { density } = usePrefs();
    return (
      <Row id="density" query={query ?? ''}>
        <Segmented<Density> label={t('对话间距')} options={DENSITIES.map((one) => ({ value: one, name: t(DENSITY_NAMES[one]) }))} value={density} onChange={(next) => setPrefs({ density: next })} />
      </Row>
    );
  },
} satisfies Controls;

/** A few lines as the conversation shows them, at the size and spacing chosen. */
export const Sample = () => (
  <div className="set-sample" aria-label={t('预览')} role="group">
    <div className="msg agent">
      <div className="md">
        <p>
          {t('原因已找到：')} <code>session.ts</code> {t('这段示例文字用来查看字号和间距。')}
        </p>
        <pre>
          <code>
            <span className="hljs-keyword">const</span> fresh = <span className="hljs-keyword">await</span> refresh(token, <span className="hljs-number">5_000</span>);
          </code>
        </pre>
      </div>
    </div>
  </div>
);

/** The sample, and under it what it is changed by. */
function Type() {
  const { textSize, codeSize, density } = usePrefs();
  const zoom = useZoom();
  const steps = <T,>(list: readonly T[], now: T, set: (to: T) => void): { readonly less: (() => void) | undefined; readonly more: (() => void) | undefined } => {
    const at = list.indexOf(now);
    return { less: at > 0 ? () => set(list[at - 1]!) : undefined, more: at < list.length - 1 ? () => set(list[at + 1]!) : undefined };
  };
  return (
    <div className="looks-type">
      <Sample />
      <div className="looks-sizes">
        <Steps id="zoom" name={t('界面|size')} shown={percent(zoom)} {...steps(ZOOMS, zoom, setZoom)} />
        <Steps id="text" name={t('对话|size')} shown={String(textSize)} {...steps(TEXT_SIZES, textSize, (to) => setPrefs({ textSize: to }))} />
        <Steps id="code" name={t('代码|size')} shown={String(codeSize)} {...steps(CODE_SIZES, codeSize, (to) => setPrefs({ codeSize: to }))} />
        <Steps id="density" name={t('间距|size')} shown={t(DENSITY_NAMES[density])} {...steps(DENSITIES, density, (to) => setPrefs({ density: to }))} />
      </div>
    </div>
  );
}

export function Look() {
  const { still: Still, glance: Glance } = lookControls;
  const { systemBar: SystemBar } = systemControls;
  return (
    <>
      <Wallpapers
        beside={
          <>
            <Piece id="theme">
              <Themes />
            </Piece>
            <Piece id="accent">
              <Accents />
            </Piece>
          </>
        }
      />
      <Part name={t('文字')} bare>
        <Type />
      </Part>
      <div className="part-body">
        <Glance />
        <Still />
        {isHere('systemBar') ? <SystemBar /> : null}
      </div>
    </>
  );
}
