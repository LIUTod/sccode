/**
 * Skills and MCP servers: what the agent can use besides its own hands, a page for each. The skills in parts by where
 * they are, those the program took out of use first. On either page one button adds; a server half written down is there
 * again when the other page was looked at in between.
 */

import { memo, useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import type { SkillFile, SkillGone, SkillVersionView, SkillView } from '@sccode/session/protocol';

import { useAnswer } from '../answer.ts';
import { bridge } from '../bridge.ts';
import { Switch, Waiting } from '../controls.tsx';
import { backSkill, bringVersion, extending, lookAt, newSkill, pickAndLook, projectNow, removeSkill, showPart, turnSkill, watch, type SkillList } from '../extending.ts';
import { skillLine, tail } from '../extendwords.ts';
import { Confirm, Menu } from '../floating.tsx';
import { Against, Said } from '../growthparts.tsx';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { MidPath } from '../midpath.tsx';
import { More, Part, Sectioned } from '../sections.tsx';
import { actions, useStore } from '../store.ts';
import { stamp } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { InstallCard } from './install.tsx';
import { AddService } from './serviceform.tsx';
import { ServicesPage } from './services.tsx';

/** So many skills are read at a glance; from here on they can be looked through. */
const MANY = 8;

const PAGES = [
  { value: 'skills', name: phrase('技能'), icon: 'bolt' },
  { value: 'services', name: phrase('MCP 服务'), icon: 'external' },
] as const;

export function Skills() {
  const part = extending.use((now) => now.part);
  const broken = extending.use((now) => now.services?.problem !== undefined);
  // The project it is about is the session's in front.
  const project = useStore(projectNow);
  useEffect(() => watch(project), [project]);
  useEffect(() => () => extending.set({ open: undefined }), []);
  // The form of a new server: its number, a new one after each that was added; none before the first was asked for.
  const [form, setForm] = useState(0);
  const [adding, setAdding] = useState(false);
  const writing = part === 'services' && adding;
  const page = useRef<HTMLDivElement>(null);
  const open = extending.use((now) => now.open);
  useLayoutEffect(() => {
    if (extending.get().open === undefined) page.current?.scrollTo({ top: 0 });
  }, [part, writing]);
  // One that was asked for from elsewhere is brought into view.
  const listed = extending.use((now) => now.skills !== undefined);
  useEffect(() => {
    if (open !== undefined && listed) page.current?.querySelector('.ext-list > li.open')?.scrollIntoView({ block: 'nearest' });
  }, [listed]);
  return (
    <Sectioned
      label={t('技能和 MCP 服务')}
      options={PAGES.map((one) => ({ value: one.value, name: t(one.name), icon: one.icon }))}
      value={part}
      onChange={(to) => (setAdding(false), showPart(to))}
      page={page}
      name={writing ? t('添加 MCP 服务') : part === 'skills' ? t('技能') : t('MCP 服务')}
      back={writing ? { name: t('MCP 服务'), run: () => setAdding(false) } : undefined}
      side={
        writing ? null : part === 'skills' ? (
          <AddSkill />
        ) : broken ? null : (
          <button type="button" className="btn primary small" data-act="add-service" onClick={() => (setAdding(true), setForm(Math.max(form, 1)))}>
            <Icon name="plus" />
            {t('添加服务')}
          </button>
        )
      }
    >
      <div className="ext page-parts">
        {part === 'skills' ? <SkillsPage /> : writing ? null : <ServicesPage />}
        {form === 0 ? null : (
          <div hidden={!writing}>
            <AddService key={form} shown={writing} onDone={() => (setAdding(false), setForm(form + 1))} />
          </div>
        )}
      </div>
    </Sectioned>
  );
}

/** The ways a skill comes here. */
function AddSkill() {
  const busy = extending.use(({ installing }) => installing?.step === 'looking' || (installing?.step === 'looked' && installing.busy));
  const [at, setAt] = useState<Element | undefined>();
  return (
    <>
      <button type="button" className="btn primary small" data-act="add-skill" aria-haspopup="menu" aria-expanded={at !== undefined} disabled={busy} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
        <Icon name="plus" />
        {t('添加技能')}
      </button>
      {at === undefined ? null : (
        <Menu
          at={at}
          label={t('添加技能')}
          items={[
            { id: 'from-folder', icon: 'folder', name: t('从文件夹安装…'), run: () => void pickAndLook('folder') },
            { id: 'from-archive', icon: 'tray', name: t('从压缩包安装…'), run: () => void pickAndLook('archive') },
            { id: 'from-link', icon: 'link', name: t('从链接安装…'), run: () => extending.set({ installing: { step: 'address', address: '' } }) },
            null,
            { id: 'from-agent', icon: 'plus', name: t('由 Agent 新建'), run: () => void newSkill() },
          ]}
          onClose={() => setAt(undefined)}
        />
      )}
    </>
  );
}

/** Who added one of the home's. */
const FROM: Readonly<Record<string, string>> = { agent: phrase('Agent 添加'), person: phrase('手动添加'), import: phrase('导入'), installed: phrase('已安装|skill') };

/** Taken out of use by the program, or back as it was before. */
const acted = (skill: SkillView): boolean => skill.harm !== undefined || skill.aside !== undefined;

function SkillsPage() {
  const list = extending.use((now) => now.skills);
  const installing = extending.use((now) => now.installing);
  const project = extending.use((now) => now.project);
  const [query, setQuery] = useState('');
  const wanted = useDeferredValue(query.trim().toLowerCase());
  if (list === undefined)
    return (
      <div className="late">
        <Waiting />
      </div>
    );
  const shown = wanted === '' ? list.skills : list.skills.filter((one) => `${one.name}\n${one.description}\n${one.where}`.toLowerCase().includes(wanted));
  const placed = (place: SkillView['place']): readonly SkillView[] => shown.filter((one) => one.place === place && !acted(one));
  const home = placed('home');
  return (
    <>
      {installing === undefined ? null : (
        <Part name={t('安装技能')} bare>
          <InstallCard installing={installing} confined={list.confined} kept={list.kept} onLook={(address) => void lookAt({ address })} />
        </Part>
      )}
      {list.skills.length <= MANY && query === '' ? null : (
        <input className="search" type="search" aria-label={t('搜索技能')} placeholder={t('搜索技能')} value={query} onChange={(event) => setQuery(event.target.value)} />
      )}
      {list.skills.length === 0 && list.gone.length === 0 && installing === undefined ? (
        <div className="page-none">
          <p>{t('暂无技能。技能是一份操作说明，可附带脚本，由 Agent 在需要时读取。')}</p>
        </div>
      ) : wanted !== '' && shown.length === 0 ? (
        <div className="page-none">
          <p>{t('没有匹配的技能。')}</p>
        </div>
      ) : (
        <>
          <Group id="acted" name={t('自动停用或恢复')} note={t('脚本连续出错，或使用后撤销、停止、更正增多')} skills={shown.filter(acted)} list={list} />
          <Group id="home" name={t('个人技能')} note={t('用于所有项目')} skills={home} list={list} foot={list.kept ? undefined : t('本机未安装 git，变更不会被记录，无法撤销。')}>
            {wanted === '' && list.gone.length > 0 ? <Gone gone={list.gone} /> : null}
          </Group>
          <Group id="project" name={project === undefined ? t('项目技能') : t('项目技能 · {name}', { name: folderName(project) })} note={t('随项目保存，仅用于此项目')} skills={placed('project')} list={list} />
          <Group id="shared" name={t('共用技能')} note={t('位于 ~/.agents 和 ~/.claude，其他 Agent 也可使用')} skills={placed('shared')} list={list} />
        </>
      )}
    </>
  );
}

/** The skills of one place; no part of its own while there are none. */
function Group({ id, name, note, skills, list, foot, children }: {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  readonly skills: readonly SkillView[];
  readonly list: SkillList;
  readonly foot?: string | undefined;
  readonly children?: ReactNode;
}) {
  const open = extending.use((now) => now.open);
  if (skills.length === 0 && (children === undefined || children === null)) return null;
  return (
    <Part name={name} count={skills.length} note={note} foot={foot}>
      {skills.length === 0 ? null : (
        <ul className="ext-list" data-group={id}>
          {skills.map((skill) => (
            <SkillRow key={skill.path} skill={skill} open={open === skill.path} kept={list.kept} />
          ))}
        </ul>
      )}
      {children}
    </Part>
  );
}
const setOpen = (open: string | undefined): void => extending.set({ open });

const SkillRow = memo(function SkillRow({ skill, open, kept }: { readonly skill: SkillView; readonly open: boolean; readonly kept: boolean }) {
  const id = useId();
  const kind = skill.place === 'home' ? FROM[skill.by ?? ''] : undefined;
  const useless = skill.problem !== undefined;
  const on = skill.off === undefined && skill.aside === undefined;
  const line = skillLine(skill);
  return (
    <li className={`${open ? 'open' : ''}${!on || skill.coveredBy !== undefined ? ' off' : ''}`} data-skill={skill.name}>
      <div className="line">
        <button type="button" className="ext-row" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(open ? undefined : skill.path)}>
          <span className="text">
            <span className="name">
              {skill.name}
              {kind === undefined ? null : <span className="kind">{t(kind)}</span>}
            </span>
            <span className={`why${useless ? ' bad' : ''}`} title={line}>
              {line}
            </span>
          </span>
          <Icon name="right" />
        </button>
        {useless ? null : <Switch label={t('启用 {name}', { name: skill.name })} on={on} onChange={(next) => void turnSkill(skill, next)} />}
      </div>
      {open ? <SkillOpen id={id} skill={skill} kept={kept} /> : null}
    </li>
  );
});

/** The front matter told apart from what follows it. */
const halves = (start: string): readonly [string, string] => {
  const head = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(start)?.[0] ?? '';
  return [head, start.slice(head.length)];
};

function SkillOpen({ id, skill, kept }: { readonly id: string; readonly skill: SkillView; readonly kept: boolean }) {
  const project = extending.use((now) => now.project);
  const [asked, setAsked] = useState<Element | undefined>();
  const opened = useAnswer(() => actions.ask({ kind: 'skill-open', path: skill.path, ...(project === undefined ? {} : { project }) }), (answer) => ('skillOpened' in answer ? answer.skillOpened : undefined), `${skill.path} ${skill.version ?? ''}`);
  if (opened === null) return <div className="indent" id={id} />;
  const [head, rest] = halves(opened?.start ?? '');
  const scripts = (opened?.files ?? []).filter((file) => file.script === true);
  return (
    <div className="indent" id={id}>
      <div className="file-head">
        <MidPath className="path" title={skill.path} path={`${skill.where}SKILL.md`} />
        <span className="spacer" />
        {skill.added === undefined ? null : <span className="time">{t('{date} 添加', { date: stamp(skill.added) })}</span>}
      </div>
      {opened === undefined ? (
        <p className="why bad">{t('无法读取，文件可能已被移动或删除。')}</p>
      ) : (
        <pre className="well-text" tabIndex={0} aria-label={t('说明的开头')}>
          <span className="h">{head}</span>
          {rest}
        </pre>
      )}
      <Scripts files={scripts} />
      <Against against={(skill.harm ?? skill.trial)?.against ?? []} folds />
      <Versions skill={skill} versions={(opened?.versions as readonly SkillVersionView[] | undefined) ?? []} />
      {skill.from === undefined || skill.from.kind === 'folder' ? null : <div className="file-head">{t('来自 {where}', { where: tail(skill.from.where) })}</div>}
      <div className="row start">
        {skill.aside === undefined && skill.harm?.former === undefined ? null : (
          <button type="button" className="btn quiet small" data-act="again" onClick={() => void backSkill(skill)}>
            {skill.aside === undefined ? t('恢复使用新版本') : t('恢复使用')}
          </button>
        )}
        <button type="button" className="btn quiet small" onClick={() => void bridge.showFile(skill.path)}>
          {t('打开文件夹')}
        </button>
        {skill.place === 'home' ? (
          <button type="button" className="btn quiet small danger apart" data-act="remove" onClick={(event) => setAsked(event.currentTarget)}>
            {t('移除')}
          </button>
        ) : null}
      </div>
      {asked === undefined ? null : (
        <Confirm
          at={asked}
          title={t('移除 {name}', { name: skill.name })}
          text={kept ? t('技能文件夹将被删除，可在「已移除」中恢复。') : t('技能文件夹将被删除，无法恢复。')}
          yes={t('移除')}
          onYes={() => void removeSkill(skill)}
          onClose={() => setAsked(undefined)}
        />
      )}
    </div>
  );
}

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

/** Skills that were removed, the latest first. */
const Gone = ({ gone }: { readonly gone: readonly SkillGone[] }) => (
  <More name={t('已移除')} now={t('{n} 个|skills', { n: gone.length })}>
    <ul className="ext-gone">
      {gone.map((one) => (
        <li key={one.skill} data-gone={one.skill}>
          <span className="set-name">
            <span>{one.skill}</span>
            <small>
              {`${one.by === 'agent' ? t('由 Agent 移除') : t('手动移除')} · ${stamp(one.at)}`}
              {one.words === undefined ? null : <Said words={one.words} />}
            </small>
          </span>
          <button type="button" className="btn quiet small" onClick={() => void bringVersion(one, one.id)}>
            {t('恢复')}
          </button>
        </li>
      ))}
    </ul>
  </More>
);

/** The scripts beside a skill's description, a few by name. */
export function Scripts({ files }: { readonly files: readonly SkillFile[] }) {
  if (files.length === 0) return null;
  return (
    <div className="file-head scripts">
      {t('同一文件夹中的脚本')}
      {files.slice(0, 6).map((file) => (
        <code key={file.path}>{file.path}</code>
      ))}
      {files.length > 6 ? t('等 {n} 个', { n: files.length }) : null}
    </div>
  );
}
