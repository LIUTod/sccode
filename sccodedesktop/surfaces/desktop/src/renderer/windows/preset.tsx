/** One known beforehand that is not connected yet: what it is for, what of it this computer has, and what connecting it brings. */

import { useState, type ReactNode } from 'react';

import { addPreset, tryInSession } from '../extending.ts';
import { t } from '../i18n.ts';
import { Icon, type IconName } from '../icons.tsx';
import { MidPath } from '../midpath.tsx';
import { broughtFrom, examplesOf, glyphOf, noteOf, textOf, whatOf } from '../presetwords.ts';
import { openPage } from '../saved.ts';
import type { PresetView } from '../servicechain.ts';
import { Facts, Head, PageLink, Tile } from './extendparts.tsx';
import { PresetPicture } from './presetpicture.tsx';

export function PresetPage({ preset }: { readonly preset: PresetView }) {
  const [busy, setBusy] = useState(false);
  const { id, title, program, part, version } = preset;
  const connect = async (): Promise<void> => {
    setBusy(true);
    await addPreset(preset);
    setBusy(false);
  };
  const from = broughtFrom(preset.line);
  const text = textOf(preset);
  return (
    <div className="ext-one" data-of={id}>
      <Head
        tile={<Tile icon={glyphOf(id)} />}
        name={title}
        words={whatOf(preset)}
        side={
          <button type="button" className="btn primary" data-act="connect" disabled={busy} onClick={() => void connect()}>
            {t('安装')}
          </button>
        }
      />
      <div className="ext-page pair">
        <PresetPicture id={id} name={title} />
        <div className="ext-part">
          {text === undefined ? null : <p>{text}</p>}
          <section>
            <h4>{t('安装内容')}</h4>
            <ul className="ext-needs">
              <Need name={t('{name} {least} 或更高版本', { name: program.name, least: program.least })} at={program.at} page={program.page} />
              {preset.needs.map((need) => (
                <Need key={need.name} name={need.name} at={need.at} page={need.page} />
              ))}
              <Line glyph="tray" name={t('MCP 服务 {version}', { version })}>
                {from === undefined ? null : <small>{t('来自 {where}', { where: from })}</small>}
              </Line>
              <Line glyph="box" name={t('{program} 插件 {name}', { program: program.name, name: `${part.name} ${part.version}` })}>
                <small>{t('需安装到 {program} 并启用', { program: program.name })}</small>
              </Line>
            </ul>
          </section>
        </div>
        <div className="ext-part">
          <Examples of={id} title={title} />
          <Facts rows={presetFacts(preset)} />
          <p className="quiet">{noteOf(preset)}</p>
        </div>
      </div>
    </div>
  );
}

function Line({ glyph, name, is, children }: { readonly glyph: IconName; readonly name: string; readonly is?: 'has' | 'lacks'; readonly children: ReactNode }) {
  return (
    <li className={is}>
      <Icon name={glyph} />
      <span>{name}</span>
      {children}
    </li>
  );
}

/** Something that has to be on this computer: where it was found, or where it comes from. */
const Need = ({ name, at, page }: { readonly name: string; readonly at?: string | undefined; readonly page: string }) =>
  at === undefined ? (
    <Line glyph="warn" name={name} is="lacks">
      <button type="button" className="ext-link" onClick={() => void openPage(page)}>
        {t('未找到 · 下载页面')}
        <Icon name="external" />
      </button>
    </Line>
  ) : (
    <Line glyph="check" name={name} is="has">
      <small>
        <MidPath path={at} />
      </small>
    </Line>
  );

/** What can be asked of it; pressed, it stands in the input of a new session. */
export function Examples({ of, title }: { readonly of: string; readonly title: string }) {
  const examples = examplesOf(of);
  if (examples.length === 0) return null;
  return (
    <section>
      <h4>{t('示例')}</h4>
      <ul className="ext-says">
        {examples.map((words) => (
          <li key={words}>
            <button type="button" title={t('在新会话中使用')} onClick={() => void tryInSession(t('在 {title} 中{words}', { title, words }))}>
              {words}
              <Icon name="right" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where it comes from. */
export const whence = (preset: PresetView): readonly (readonly [string, ReactNode] | undefined)[] => [
  [t('来源'), <PageLink key="page" page={preset.page} name={preset.by} />],
  [t('许可证'), preset.license],
];
/** That, and what it would be connected with. */
const presetFacts = (preset: PresetView): readonly (readonly [string, ReactNode] | undefined)[] => [
  ...whence(preset),
  [t('命令'), <code key="line">{preset.line}</code>],
  preset.writes.length === 0 ? undefined : [t('可写入'), <code key="writes">{preset.writes.join(', ')}</code>],
  preset.sets.length === 0 ? undefined : [t('环境变量'), <code key="sets">{preset.sets.join(', ')}</code>],
];
