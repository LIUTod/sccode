/** One skill: who added it and where it holds, how its instructions begin, its scripts, what it was before. */

import { useState } from 'react';

import type { SkillFile, SkillVersionView, SkillView } from '@sccode/session/protocol';

import { useAnswer } from '../answer.ts';
import { Switch } from '../controls.tsx';
import { backSkill, bringVersion, extending, removeSkill, turnSkill } from '../extending.ts';
import { skillLine, tail } from '../extendwords.ts';
import { Against, Said } from '../growthparts.tsx';
import { phrase, t } from '../i18n.ts';
import { MidPath } from '../midpath.tsx';
import { showPlace } from '../saved.ts';
import { actions } from '../store.ts';
import { stamp } from '../when.ts';
import { Head, Sheet } from './extendparts.tsx';

/** Who added one of the home's. */
const FROM: Readonly<Record<string, string>> = { agent: phrase('Agent 添加'), person: phrase('手动添加'), import: phrase('导入'), installed: phrase('已安装|skill') };

/** Whose it is, and where it holds. */
function whose(skill: SkillView): string {
  if (skill.place === 'project') return t('随项目保存，仅用于此项目');
  if (skill.place === 'shared') return `${t('共用')} · ${skill.where}`;
  const from = FROM[skill.by ?? ''];
  return [from === undefined ? undefined : t(from), t('用于所有项目')].filter((part) => part !== undefined).join(' · ');
}

export function SkillPage({ skill, kept }: { readonly skill: SkillView; readonly kept: boolean }) {
  const project = extending.use((now) => now.project);
  const opened = useAnswer(() => actions.ask({ kind: 'skill-open', path: skill.path, ...(project === undefined ? {} : { project }) }), (answer) => ('skillOpened' in answer ? answer.skillOpened : undefined), `${skill.path} ${skill.version ?? ''}`);
  const versions = (opened?.versions as readonly SkillVersionView[] | undefined) ?? [];
  const useless = skill.problem !== undefined;
  const on = skill.off === undefined && skill.aside === undefined;
  const [head, rest] = halves(opened?.start ?? '');
  return (
    <div className="ext-one" data-of={skill.name}>
      <Head
        tile={<Sheet versions={versions.length} />}
        name={skill.name}
        words={whose(skill)}
        side={useless ? null : <Switch label={t('启用 {name}', { name: skill.name })} on={on} onChange={(next) => void turnSkill(skill, next)} />}
        items={[{ id: 'folder', icon: 'folder', name: t('打开文件夹'), run: () => void showPlace(skill.path) }]}
        remove={skill.place !== 'home' ? undefined : { title: t('移除 {name}', { name: skill.name }), text: kept ? t('技能文件夹将被删除，可在「已移除」中恢复。') : t('技能文件夹将被删除，无法恢复。'), yes: t('移除'), run: () => void removeSkill(skill) }}
      />
      <div className="ext-page">
        <p className={useless ? 'bad' : undefined}>{skillLine(skill)}</p>
        {skill.aside === undefined && skill.harm?.former === undefined ? null : (
          <div className="ext-btns">
            <button type="button" className="btn quiet small" data-act="again" onClick={() => void backSkill(skill)}>
              {skill.aside === undefined ? t('恢复使用新版本') : t('恢复使用')}
            </button>
          </div>
        )}
        <Against against={(skill.harm ?? skill.trial)?.against ?? []} folds />
        {opened === null ? null : (
          <>
            <div className="ext-line">
              <MidPath className="path" title={skill.path} path={`${skill.where}SKILL.md`} />
              <span className="spacer" />
              {skill.added === undefined ? null : <span>{t('{date} 添加', { date: stamp(skill.added) })}</span>}
            </div>
            {opened === undefined ? (
              <p className="bad">{t('无法读取，文件可能已被移动或删除。')}</p>
            ) : (
              <pre className="ext-text" tabIndex={0} aria-label={t('说明的开头')}>
                <span className="h">{head}</span>
                {rest}
              </pre>
            )}
            <Scripts files={(opened?.files ?? []).filter((file) => file.script === true)} />
            <Versions skill={skill} versions={versions} />
          </>
        )}
        {skill.from === undefined || skill.from.kind === 'folder' ? null : <div className="ext-line">{t('来自 {where}', { where: tail(skill.from.where) })}</div>}
      </div>
    </div>
  );
}

/** The front matter told apart from what follows it. */
const halves = (start: string): readonly [string, string] => {
  const head = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(start)?.[0] ?? '';
  return [head, start.slice(head.length)];
};

/** Whose a version is. */
const MADE: Readonly<Record<NonNullable<SkillVersionView['by']>, string>> = { agent: phrase('Agent 编写'), person: phrase('手动修改|skill'), import: phrase('导入'), installed: phrase('安装|version'), app: phrase('自动恢复') };
const madeBy = ({ by }: SkillVersionView): string => (by === undefined ? '' : ` · ${t(MADE[by])}`);

/** Versions shown before all of them are asked for. */
const FEW = 5;

/** What the skill was, the latest first, each to be had again; nothing while it has only been what it is. */
function Versions({ skill, versions }: { readonly skill: SkillView; readonly versions: readonly SkillVersionView[] }) {
  const [all, setAll] = useState(false);
  if (versions.length < 2) return null;
  return (
    <div className="ext-versions">
      <span className="muted small">{t('版本|skill')}</span>
      <ul>
        {(all ? versions : versions.slice(0, FEW)).map((version, at) => (
          <li key={version.id}>
            <span className="time">{`${stamp(version.at)}${madeBy(version)}`}</span>
            {version.words === undefined ? <span className="spacer" /> : <Said words={version.words} />}
            {version.now === true ? (
              <span className="muted">{at === 0 ? t('当前版本|skill') : t('与当前版本相同')}</span>
            ) : (
              <button type="button" className="btn quiet small" data-act="version" onClick={() => void bringVersion(skill, version.id)}>
                {t('恢复此版本')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {all || versions.length <= FEW ? null : (
        <button type="button" className="more" onClick={() => setAll(true)}>
          {t('全部 {n} 个版本', { n: versions.length })}
        </button>
      )}
    </div>
  );
}

/** The scripts beside a skill's description, a few by name. */
function Scripts({ files }: { readonly files: readonly SkillFile[] }) {
  if (files.length === 0) return null;
  return (
    <div className="ext-line scripts">
      {t('同一文件夹中的脚本')}
      {files.slice(0, 6).map((file) => (
        <code key={file.path}>{file.path}</code>
      ))}
      {files.length > 6 ? t('等 {n} 个', { n: files.length }) : null}
    </div>
  );
}
