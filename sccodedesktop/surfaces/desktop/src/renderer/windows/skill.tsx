/** One skill: who added it and where it holds, what is wrong with it, what it was before, and how its instructions read. */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { SkillFile, SkillVersionView, SkillView } from '@sccode/session/protocol';

import { useAnswer } from '../answer.ts';
import { Switch } from '../controls.tsx';
import { backSkill, bringVersion, extending, removeSkill, turnSkill } from '../extending.ts';
import { skillProblem, tail } from '../extendwords.ts';
import { projectName } from '../foldername.ts';
import { Against, Said } from '../growthparts.tsx';
import { trialWords } from '../growthwords.ts';
import { phrase, t } from '../i18n.ts';
import { Markdown } from '../markdown.tsx';
import { handOverTo, useMending, type About } from '../mending.ts';
import { inVain, mayMend } from '../mendingwords.ts';
import { MidPath } from '../midpath.tsx';
import { showPlace } from '../saved.ts';
import { harmTitle, instructionsOf, mendWords, numberOf } from '../skillpage.ts';
import { actions } from '../store.ts';
import { stamp } from '../when.ts';
import { Facts, Head, Sheet, useKeysAfter } from './extendparts.tsx';
import { Handled, OpenSession } from './handled.tsx';

/** Who added one of the home's. */
const FROM: Readonly<Record<string, string>> = { agent: phrase('Agent 添加'), person: phrase('手动添加'), import: phrase('导入'), installed: phrase('已安装|skill') };

/** Whose it is, where it holds, and how far it is tried. */
function whose(skill: SkillView): string {
  const its = [skill.named === true ? t('仅在消息中写明名称时使用') : undefined, skill.trial === undefined || skill.harm !== undefined ? undefined : trialWords(skill.trial)];
  const from = FROM[skill.by ?? ''];
  const where = skill.place === 'project' ? [t('随项目保存，仅用于此项目')] : skill.place === 'shared' ? [t('共用'), skill.where] : [from === undefined ? undefined : t(from), t('用于所有项目')];
  return [...where, ...its].filter((part) => part !== undefined).join(' · ');
}

export function SkillPage({ skill, kept }: { readonly skill: SkillView; readonly kept: boolean }) {
  const project = extending.use((now) => now.project);
  const read = useAnswer(() => actions.ask({ kind: 'skill-open', path: skill.path, ...(project === undefined ? {} : { project }) }), (answer) => ('skillOpened' in answer ? answer.skillOpened : undefined), `${skill.path} ${skill.version ?? ''}`);
  // Changed while it is looked at, what was read before stands until the new one is here.
  const before = useRef(read);
  if (read !== null) before.current = read;
  const opened = before.current;
  const versions = (opened?.versions as readonly SkillVersionView[] | undefined) ?? [];
  const useless = skill.problem !== undefined;
  const on = skill.off === undefined && skill.aside === undefined;
  return (
    <div className="ext-one" data-of={skill.name}>
      <Head
        tile={<Sheet versions={versions.length} />}
        name={skill.name}
        words={whose(skill)}
        side={useless ? null : <Switch label={t('启用 {name}', { name: skill.name })} on={on} onChange={(next) => void turnSkill(skill, next)} />}
        remove={skill.place !== 'home' ? undefined : { title: t('移除 {name}', { name: skill.name }), text: kept ? t('技能文件夹将被删除，可在「已移除」中恢复。') : t('技能文件夹将被删除，无法恢复。'), yes: t('移除'), run: () => void removeSkill(skill) }}
      />
      <div className="ext-page pair">
        {skill.elsewhere !== true ? null : <p className="quiet whole" title={skill.project}>{t('未使用：仅用于项目 {name}', { name: projectName(skill.project ?? '') })}</p>}
        {skill.coveredBy === undefined ? null : <p className="quiet whole">{t('未使用：同名技能 {where} 优先', { where: skill.coveredBy })}</p>}
        {opened === null ? null : <Wrong skill={skill} versions={versions} />}
        {skill.harm !== undefined || (skill.trial?.against.length ?? 0) === 0 ? null : (
          <div className="whole">
            <Against against={skill.trial!.against} folds />
          </div>
        )}
        {versions.length < 2 ? null : <Versions skill={skill} versions={versions} />}
        {opened === null ? null : (
          <>
            <Paper skill={skill} start={opened?.start} />
            <div className="ext-part">
              <Scripts files={(opened?.files ?? []).filter((file) => file.script === true)} />
              <Facts
                rows={[
                  [t('位置|skill'), <MidPath key="path" title={skill.path} path={`${skill.where}SKILL.md`} />],
                  skill.added === undefined ? undefined : [t('添加时间'), stamp(skill.added)],
                  skill.from === undefined || skill.from.kind === 'folder' ? undefined : [t('来源'), <span key="from" title={skill.from.where}>{tail(skill.from.where)}</span>],
                ]}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** It cannot be used, or did harm and was taken out of use: why, and what can be done; and how it goes on where that was given to the agent. */
function Wrong({ skill, versions }: { readonly skill: SkillView; readonly versions: readonly SkillVersionView[] }) {
  const of: About = { kind: 'skill', name: skill.path };
  const mending = useMending(of);
  const confined = extending.use((now) => now.skills?.confined === true);
  const worked = mending !== undefined && mending.is !== 'ended';
  useKeysAfter(worked);
  const { problem, harm } = skill;
  if (worked || (problem === undefined && harm === undefined && skill.aside === undefined)) return <Handled of={of} />;
  const title = problem === undefined ? harmTitle(skill, versions) : t('技能无法使用');
  const bad = numberOf(versions, harm?.version);
  const said = harm?.against.findLast((one) => one.said !== undefined)?.said;
  return (
    <div className={problem === undefined ? 'ext-why ask whole' : 'ext-why whole'} role="group" aria-label={title}>
      <div>
        <b>{title}</b>
        {problem === undefined ? null : <p>{skillProblem(problem)}</p>}
      </div>
      {mending === undefined ? null : <p className="ext-said">{inVain(mending)}</p>}
      {said === undefined ? null : (
        <pre className="out" tabIndex={0} aria-label={t('原始输出')}>
          {said}
        </pre>
      )}
      <Against against={harm?.against ?? []} folds />
      <div className="ext-btns">
        <button type="button" className="btn primary small" data-act="hand-over" onClick={() => void handOverTo(of, mendWords(skill, versions))}>
          {t('由 sccode 修复')}
        </button>
        {problem !== undefined || (skill.aside === undefined && harm?.former === undefined) ? null : (
          <button type="button" className="btn quiet small" data-act="again" onClick={() => void backSkill(skill)}>
            {skill.aside !== undefined ? t('恢复使用') : bad === undefined ? t('恢复使用新版本') : t('恢复使用第 {n} 版', { n: bad })}
          </button>
        )}
        {mending === undefined ? null : <OpenSession id={mending.session} />}
      </div>
      <p className="quiet">{mayMend(skill, confined)}</p>
    </div>
  );
}

/** Whose a version is. */
const MADE: Readonly<Record<NonNullable<SkillVersionView['by']>, string>> = { agent: phrase('Agent 编写'), person: phrase('手动修改|skill'), import: phrase('导入'), installed: phrase('安装|version'), app: phrase('自动恢复') };

/** Versions on the line before all of them are asked for. */
const FEW = 4;

/** What it was, one after the other, the latest last; the one that is chosen is told below, and can be had again. */
function Versions({ skill, versions }: { readonly skill: SkillView; readonly versions: readonly SkillVersionView[] }) {
  const [all, setAll] = useState(false);
  /** None: what it is now. */
  const [picked, setPicked] = useState<string | undefined>();
  const list = useRef<HTMLOListElement>(null);
  // What was pressed for all of them is gone: the keys go on at the one that is chosen.
  useEffect(() => {
    if (all) list.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [all]);
  const now = versions[0]!;
  const one = versions.find(({ id }) => id === picked) ?? now;
  const name = (version: SkillVersionView): string => {
    const n = numberOf(versions, version.id);
    return n === undefined ? stamp(version.at) : t('第 {n} 版', { n });
  };
  // It is what it is now from here on, and the button is gone with that: the keys go on at the line's end.
  const restore = (id: string): void => {
    setPicked(undefined);
    list.current?.querySelector<HTMLElement>('li:last-child button')?.focus({ preventScroll: true });
    void bringVersion(skill, id);
  };
  const broke = (version: SkillVersionView): boolean => version.id === skill.harm?.version;
  return (
    <section className="ext-versions whole">
      <div className="ext-bar">
        <h4>{t('修改记录')}</h4>
        {all || versions.length <= FEW ? null : (
          <button type="button" className="ext-more" data-act="all" onClick={() => setAll(true)}>
            {t('全部 {n} 个版本', { n: versions.length })}
          </button>
        )}
      </div>
      <ol ref={list} className={all ? 'all' : undefined}>
        {(all ? versions : versions.slice(0, FEW)).toReversed().map((version) => (
          <li key={version.id} className={broke(version) ? 'bad' : undefined}>
            <button type="button" aria-pressed={version === one} data-version={version.id} onClick={() => setPicked(version.id)}>
              <i />
              <b>
                {name(version)}
                <em>{version === now ? t('使用中|skill') : broke(version) ? t('出错|version') : numberOf(versions, version.id) === undefined ? '' : stamp(version.at)}</em>
              </b>
              <small>{version.words === undefined ? (version.by === undefined ? '' : t(MADE[version.by])) : t('「{said}」', { said: version.words.text })}</small>
            </button>
          </li>
        ))}
      </ol>
      <div className="ext-version" key={one.id}>
        <span className="text">
          <span>{[name(one), one.by === undefined ? undefined : t(MADE[one.by]), numberOf(versions, one.id) === undefined ? undefined : stamp(one.at), one !== now && one.now === true ? t('与当前版本相同') : undefined].filter((part) => part !== undefined).join(' · ')}</span>
          {one.words === undefined ? null : <Said words={one.words} />}
        </span>
        {one.now === true ? null : (
          <button type="button" className="btn quiet small" data-act="version" onClick={() => restore(one.id)}>
            {t('恢复此版本')}
          </button>
        )}
      </div>
    </section>
  );
}

/** Its instructions, read as a page; as they are written where that cannot be read. */
function Paper({ skill, start }: { readonly skill: SkillView; readonly start: string | undefined }) {
  let page: ReactNode;
  if (start === undefined) page = <p className="bad">{t('无法读取，文件可能已被移动或删除。')}</p>;
  else {
    const { head, text, cut } = instructionsOf(start, skill.problem === undefined);
    page = (
      <div className="ext-paper" tabIndex={0} role="region" aria-label={t('说明|skill')}>
        {skill.problem !== undefined || skill.description === '' ? null : <p className="lead">{skill.description}</p>}
        {head === '' ? null : <pre className="h">{head}</pre>}
        {text === '' ? null : <Markdown text={text} />}
        {cut ? <p className="cut">{t('仅显示开头部分')}</p> : null}
      </div>
    );
  }
  return (
    <section>
      <div className="ext-bar">
        <h4>{t('说明|skill')}</h4>
        <button type="button" className="btn quiet small" data-act="folder" onClick={() => void showPlace(skill.path)}>
          {t('打开文件夹')}
        </button>
      </div>
      {page}
    </section>
  );
}

/** Scripts shown before all of them are asked for. */
const SCRIPTS = 6;
function Scripts({ files }: { readonly files: readonly SkillFile[] }) {
  if (files.length === 0) return null;
  return (
    <section>
      <h4>
        {t('脚本')}
        <span className="num">{files.length}</span>
      </h4>
      <ul className="ext-scripts">
        {files.slice(0, SCRIPTS).map((file) => (
          <li key={file.path}>
            <code>{file.path}</code>
          </li>
        ))}
      </ul>
      {files.length > SCRIPTS ? <p className="quiet">{t('其余 {n} 个', { n: files.length - SCRIPTS })}</p> : null}
    </section>
  );
}
