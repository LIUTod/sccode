/** The skills there are, by where they are, those the program took out of use first; and the one that is shown. */

import { useDeferredValue, useState, type ReactNode } from 'react';

import type { SkillGone, SkillView } from '@sccode/session/protocol';

import { Waiting } from '../controls.tsx';
import { bringVersion, extending, useMending, type SkillList as List } from '../extending.ts';
import { notKeptWords, skillLine } from '../extendwords.ts';
import { Said } from '../growthparts.tsx';
import { t } from '../i18n.ts';
import { stamp } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { byArrows } from './byarrows.ts';
import { Cap, Head, Row, Sheet, Tile } from './extendparts.tsx';
import { SkillPage } from './skill.tsx';

/** So many skills are read at a glance; from here on they can be looked through. */
const MANY = 8;
/** What was removed, shown in the place of one: no skill has this path. */
const GONE = 'gone';

/** Taken out of use by the program, or back as it was before. */
const acted = (skill: SkillView): boolean => skill.harm !== undefined || skill.aside !== undefined;
/** In the order they stand in the list. */
const PLACES = ['home', 'project', 'shared'] as const;
const ordered = (skills: readonly SkillView[]): readonly SkillView[] => [...skills.filter(acted), ...PLACES.flatMap((place) => skills.filter((one) => one.place === place && !acted(one)))];

/** The skill that is shown: the one chosen, else the first; `gone`: those that were removed. */
function useShown(list: List | undefined): SkillView | typeof GONE | undefined {
  const open = extending.use((now) => now.open);
  if (list === undefined) return undefined;
  if (list.gone.length > 0 && (open === GONE || list.skills.length === 0)) return GONE;
  return list.skills.find((one) => one.path === open) ?? ordered(list.skills)[0];
}

export function SkillList() {
  const list = extending.use((now) => now.skills);
  const project = extending.use((now) => now.project);
  const adding = extending.use((now) => now.adding);
  const [query, setQuery] = useState('');
  const wanted = useDeferredValue(query.trim().toLowerCase());
  const shown = useShown(list);
  if (list === undefined) return <div className="ext-list late"><Waiting /></div>;
  const found = wanted === '' ? list.skills : list.skills.filter((one) => `${one.name}\n${one.description}\n${one.where}`.toLowerCase().includes(wanted));
  const group = (id: string, name: string, note: string, skills: readonly SkillView[], foot?: ReactNode): ReactNode =>
    skills.length === 0 ? null : (
      <div role="group" aria-label={name} data-group={id}>
        <Cap name={name} note={note} />
        {skills.map((skill) => (
          <SkillRow key={skill.path} skill={skill} on={!adding && shown === skill} />
        ))}
        {foot}
      </div>
    );
  const at = (place: SkillView['place']): readonly SkillView[] => found.filter((one) => one.place === place && !acted(one));
  const kept = notKeptWords(list);
  return (
    <>
      {list.skills.length <= MANY && query === '' ? null : <input className="search ext-search" type="search" aria-label={t('搜索技能')} placeholder={t('搜索技能')} value={query} onChange={(event) => setQuery(event.target.value)} />}
      <div className="ext-list" onKeyDown={byArrows}>
        {wanted !== '' && found.length === 0 ? <p className="ext-none">{t('没有匹配的技能。')}</p> : null}
        {list.skills.length === 0 ? <p className="ext-none">{t('暂无技能')}</p> : null}
        {group('acted', t('自动停用或恢复'), t('脚本连续出错，或使用后撤销、停止、更正增多'), found.filter(acted))}
        {group('home', t('个人'), t('用于所有项目'), at('home'), kept === undefined ? null : <p className="ext-note">{kept}</p>)}
        {group('project', project === undefined ? t('项目') : t('项目 · {name}', { name: folderName(project) }), t('随项目保存，仅用于此项目'), at('project'))}
        {group('shared', t('共用'), t('位于 ~/.agents 和 ~/.claude，其他 Agent 也可使用'), at('shared'))}
        {wanted !== '' || list.gone.length === 0 ? null : (
          <div className="ext-gone-row">
            <Row on={!adding && shown === GONE} off name={t('已移除')} words={t('{n} 个，可恢复', { n: list.gone.length })} tile={<Tile icon="trash" />} data={{ 'data-pick': GONE }} onPick={() => extending.set({ open: GONE, adding: false })} />
          </div>
        )}
      </div>
    </>
  );
}

function SkillRow({ skill, on }: { readonly skill: SkillView; readonly on: boolean }) {
  const mending = useMending(`skill/${skill.path}`)?.is;
  const off = skill.off !== undefined || skill.aside !== undefined || skill.coveredBy !== undefined;
  return <Row on={on} off={off} name={skill.name} words={mending === 'running' ? t('sccode 正在处理') : mending === 'waits' ? t('sccode 等待批准或回答') : skillLine(skill)} look={mending === 'running' ? 'live' : mending === 'waits' ? 'wait' : skill.problem !== undefined ? 'bad' : acted(skill) ? 'wait' : undefined} tile={<Sheet versions={skill.harm?.former === undefined ? 1 : 2} />} data={{ 'data-skill': skill.name }} onPick={() => extending.set({ open: skill.path, adding: false })} />;
}

/** What is chosen, at the right. */
export function SkillShown() {
  const list = extending.use((now) => now.skills);
  const shown = useShown(list);
  if (list === undefined || shown === undefined) return null;
  if (shown === GONE) return <Gone gone={list.gone} />;
  return <SkillPage key={shown.path} skill={shown} kept={list.kept} />;
}

/** Skills that were removed, the latest first. */
const Gone = ({ gone }: { readonly gone: readonly SkillGone[] }) => (
  <div className="ext-one">
    <Head tile={<Tile icon="trash" />} name={t('已移除')} words={t('{n} 个，可恢复', { n: gone.length })} />
    <div className="ext-page">
      <ul className="ext-gone">
        {gone.map((one) => (
          <li key={one.skill} data-gone={one.skill}>
            <Sheet versions={1} />
            <span className="text">
              <b>{one.skill}</b>
              <small>{`${one.by === 'agent' ? t('由 Agent 移除') : t('手动移除')} · ${stamp(one.at)}`}</small>
              {one.words === undefined ? null : <Said words={one.words} />}
            </span>
            <button type="button" className="btn quiet small" onClick={() => void bringVersion(one, one.id)}>
              {t('恢复')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  </div>
);
