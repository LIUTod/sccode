/** 外观: the theme, what lies behind the window, how much shows through, and the conversation's type. */

import { Segmented, Slider, Switch } from '../controls.tsx';
import { phrase, t } from '../i18n.ts';
import { More, Part } from '../sections.tsx';
import { ACCENTS, CODE_SIZES, setPrefs, TEXT_SIZES, usePrefs, ZOOMS, type Accent, type Density, type Theme } from '../prefs.ts';
import type { Controls } from './controls.ts';
import { isHere } from './entries.ts';
import { nav } from './nav.ts';
import { Row } from './parts.tsx';
import { systemControls } from './system.tsx';
import { hiddenBy } from './wall.ts';
import { wallControls, Wallpapers } from './wallpaper.tsx';

// The words in these tables are keys, translated where they are shown.
const ACCENT_NAMES: Readonly<Record<Accent, string>> = { blue: phrase('蓝'), violet: phrase('紫'), cyan: phrase('青'), pink: phrase('粉'), graphite: phrase('石墨') };
const percent = (value: number): string => `${String(Math.round(value * 100))}%`;
const sizes = (list: readonly number[]) => list.map((size) => ({ value: String(size), name: String(size) }));

export const lookControls = {
  ...wallControls,
  theme: ({ query }) => {
    const { theme } = usePrefs();
    const options: { value: Theme; name: string }[] = [
      { value: 'system', name: t('跟随系统') },
      { value: 'light', name: t('浅色') },
      { value: 'dark', name: t('深色') },
    ];
    return (
      <Row id="theme" query={query ?? ''}>
        <Segmented<Theme> label={t('主题')} options={options} value={theme} onChange={(next) => setPrefs({ theme: next })} />
      </Row>
    );
  },
  accent: ({ query }) => {
    const { accent } = usePrefs();
    return (
      <Row id="accent" query={query ?? ''}>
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
    const { zoom } = usePrefs();
    return (
      <Row id="zoom" query={query ?? ''}>
        <Segmented<string> label={t('界面大小')} options={ZOOMS.map((one) => ({ value: String(one), name: percent(one) }))} value={String(zoom)} onChange={(next) => setPrefs({ zoom: Number(next) })} />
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
    const options: { value: Density; name: string }[] = [
      { value: 'compact', name: t('紧凑') },
      { value: 'normal', name: t('标准') },
      { value: 'relaxed', name: t('宽松') },
    ];
    return (
      <Row id="density" query={query ?? ''}>
        <Segmented<Density> label={t('对话间距')} options={options} value={density} onChange={(next) => setPrefs({ density: next })} />
      </Row>
    );
  },
} satisfies Controls;

/** A few lines as the conversation shows them, at the size and spacing chosen. */
export function Sample() {
  const { textSize, codeSize } = usePrefs();
  return (
    <div className="set-sample" aria-label={t('预览')} role="group">
      <header>
        <span>{t('预览')}</span>
        <span>{t('正文 {text} · 代码 {code}', { text: textSize, code: codeSize })}</span>
      </header>
      <div className="msg agent">
        <div className="md">
          <p>
            {t('原因已找到：')} <code>session.ts</code> {t('刷新令牌时没有设置超时，上游变慢时请求会一直等待。')}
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
}

export function Look() {
  const { theme: ThemeRow, accent: Accents, still: Still, zoom: Zoom, text: Text, code: Code, density: Spacing } = lookControls;
  const { systemBar: SystemBar } = systemControls;
  const asked = nav.use((now) => now.row);
  return (
    <>
      <Part name={t('颜色')}>
        <ThemeRow />
        <Accents />
        {isHere('systemBar') ? <SystemBar /> : null}
      </Part>
      <Wallpapers />
      <Part name={t('文字')}>
        <Zoom />
        <Text />
        <More name={t('代码字号和对话间距')} open={asked === 'code' || asked === 'density'}>
          <Code />
          <Spacing />
        </More>
        <Sample />
      </Part>
      <Part name={t('动态')}>
        <Still />
      </Part>
    </>
  );
}
