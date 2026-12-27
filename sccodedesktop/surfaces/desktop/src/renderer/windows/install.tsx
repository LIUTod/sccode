/** A skill on its way in: written by the agent, or where from and what was brought, with nothing in place until the person says so. */

import { useEffect, useRef } from 'react';

import type { LookedSkill } from '@sccode/session/protocol';

import { causeOf } from '../problems.ts';
import { Tick } from '../tick.tsx';
import { dropInstalling, extending, install, lookAt, newSkill, pickAndLook, type Installing } from '../extending.ts';
import { skillProblem, tail } from '../extendwords.ts';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Head, Tile } from './extendparts.tsx';

const HOW: Readonly<Record<'folder' | 'file' | 'git' | 'address', string>> = { folder: phrase('从文件夹安装'), file: phrase('从压缩包安装'), git: phrase('从仓库安装'), address: phrase('从链接安装') };

/** The ways one comes here, or the one on its way. */
export function AddSkill() {
  const installing = extending.use((now) => now.installing);
  const confined = extending.use((now) => now.skills?.confined === true);
  const kept = extending.use((now) => now.skills?.kept !== false);
  return (
    <div className="ext-one">
      <Head tile={<Tile icon="plus" />} name={t('添加技能')} words={t('技能是一份操作说明，可附带脚本，由 Agent 在需要时读取')} />
      <div className="ext-page">
        {installing !== undefined ? (
          <InstallCard installing={installing} confined={confined} kept={kept} onLook={(address) => void lookAt({ address })} />
        ) : (
          <div className="ext-btns">
            <button type="button" className="btn quiet" data-act="from-folder" onClick={() => void pickAndLook('folder')}>
              <Icon name="folder" />
              {t('从文件夹安装…')}
            </button>
            <button type="button" className="btn quiet" data-act="from-archive" onClick={() => void pickAndLook('archive')}>
              <Icon name="tray" />
              {t('从压缩包安装…')}
            </button>
            <button type="button" className="btn quiet" data-act="from-link" onClick={() => extending.set({ installing: { step: 'address', address: '' } })}>
              <Icon name="link" />
              {t('从链接安装…')}
            </button>
            <button type="button" className="btn quiet" data-act="from-agent" onClick={() => void newSkill()}>
              <Icon name="plus" />
              {t('由 Agent 新建')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function InstallCard({ installing, confined, kept, onLook }: { readonly installing: Installing; readonly confined: boolean; readonly kept: boolean; readonly onLook: (address: string) => void }) {
  if (installing.step === 'address') return <Address address={installing.address} why={installing.why} onLook={onLook} />;
  if (installing.step === 'looking') {
    const { from } = installing;
    const where = 'address' in from ? from.address : 'file' in from ? from.file : from.folder;
    return (
      <div className="ext-card late" role="group" aria-label={t('安装技能')}>
        <div className="card-head" role="status">
          <span className="spin" />
          <span>{'address' in from ? t('正在下载') : t('正在读取')}</span>
          <span className="path" title={where}>
            {tail(where)}
          </span>
          <button type="button" className="btn quiet small" onClick={dropInstalling}>
            {t('停止')}
          </button>
        </div>
      </div>
    );
  }
  return <Brought {...installing} confined={confined} kept={kept} />;
}

function Address({ address, why, onLook }: { readonly address: string; readonly why: string | undefined; readonly onLook: (address: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const look = (): void => {
    if (address.trim() !== '') onLook(address.trim());
  };
  return (
    <div className="ext-card" role="group" aria-label={t('从链接安装')}>
      <label className="field">
        {t('仓库或压缩包的地址')}
        <input
          ref={field}
          className="mono"
          type="url"
          spellCheck={false}
          placeholder="https://"
          value={address}
          aria-invalid={why !== undefined}
          onChange={(event) => extending.set({ installing: { step: 'address', address: event.target.value } })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) look();
          }}
        />
      </label>
      {why === undefined ? null : (
        <p className="bad" role="alert">
          {causeOf(why)}
        </p>
      )}
      <div className="ext-btns end">
        <button type="button" className="btn quiet small" onClick={dropInstalling}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" data-act="look" disabled={address.trim() === ''} onClick={look}>
          {t('查看内容')}
        </button>
      </div>
    </div>
  );
}

const scriptsIn = (skill: LookedSkill): readonly string[] => skill.files.filter((file) => file.script === true).map((file) => file.path);
/** What is in its folder: the description, the scripts, the rest. */
function contents(skill: LookedSkill): string {
  const scripts = scriptsIn(skill).length;
  const others = skill.files.length - scripts - 1;
  if (scripts > 0) return others > 0 ? t('SKILL.md、{scripts} 个脚本和 {others} 个其他文件', { scripts, others }) : t('SKILL.md 和 {n} 个脚本', { n: scripts });
  return others > 0 ? t('SKILL.md 和 {n} 个其他文件', { n: others }) : t('只有 SKILL.md');
}

function Brought({ looked, chosen, busy, why, confined, kept }: Extract<Installing, { readonly step: 'looked' }> & { readonly confined: boolean; readonly kept: boolean }) {
  const { skills, from } = looked;
  const one = skills.length === 1 ? skills[0]! : undefined;
  const choose = (folder: string, on: boolean): void => extending.set({ installing: { step: 'looked', looked, busy, chosen: on ? [...chosen, folder] : chosen.filter((name) => name !== folder) } });
  const replacing = skills.some((skill) => skill.there === true && chosen.includes(skill.folder));
  const scripts = skills.some((skill) => scriptsIn(skill).length > 0);
  const free = skills.filter((skill) => skill.problem === undefined);
  return (
    <div className="ext-card" role="group" aria-label={t('确认安装')} aria-busy={busy}>
      <div className="card-head">
        <span>{t(HOW[from.kind])}</span>
        <span className="path" title={from.where}>
          {tail(from.where)}
        </span>
      </div>
      {one === undefined ? (
        <>
          <div className="ext-line">
            <span className="time">{t('包含 {n} 个技能，已选 {chosen} 个', { n: skills.length, chosen: chosen.length })}</span>
            <span className="spacer" />
            <button type="button" className="btn quiet small" onClick={() => extending.set({ installing: { step: 'looked', looked, busy, chosen: chosen.length === free.length ? [] : free.map((skill) => skill.folder) } })}>
              {chosen.length === free.length ? t('取消全选') : t('全选')}
            </button>
          </div>
          <ul className="picks">
            {skills.map((skill) => (
              <li key={skill.folder}>
                <Tick on={chosen.includes(skill.folder)} disabled={skill.problem !== undefined || busy} onChange={(on) => choose(skill.folder, on)}>
                  <span>
                    {skill.name}
                    {skill.there === true ? <span className="kind">{t('替换现有')}</span> : null}
                  </span>
                  <span className={`why${skill.problem === undefined ? '' : ' bad'}`}>{skill.problem === undefined ? `${skill.description} · ${contents(skill)}` : skillProblem(skill.problem)}</span>
                </Tick>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <dl className="ext-brought">
          <dt>{t('名称')}</dt>
          <dd>
            {one.name}
            {one.problem === undefined ? <span className="muted"> · {one.description}</span> : null}
          </dd>
          <dt>{t('放入|skill')}</dt>
          <dd className="path">{`skills/${one.folder}/`}</dd>
          <dt>{t('包含|files')}</dt>
          <dd>
            {contents(one)}{' '}
            {scriptsIn(one)
              .slice(0, 6)
              .map((path) => (
                <code key={path}>{path}</code>
              ))}
          </dd>
        </dl>
      )}
      {one?.problem === undefined ? null : <p className="bad">{t('无法安装：{why}', { why: skillProblem(one.problem) })}</p>}
      {one?.problem !== undefined ? null : (
        <div className="risk">
          <Icon name="shield" />
          <span>
            {replacing ? (kept ? t('同名的技能将被替换，原内容可在变更记录中恢复。') : t('同名的技能将被替换，原内容不保留。')) : ''}
            {scripts ? (confined ? t('脚本在沙箱中运行，运行前按权限请求批准。') : t('脚本运行前按权限请求批准；本机没有沙箱，脚本可访问本机文件。')) : ''}
            {t('安装后 Agent 可以读取和修改此文件夹。')}
          </span>
        </div>
      )}
      {why === undefined ? null : (
        <p className="bad" role="alert">
          {causeOf(why)}
        </p>
      )}
      <div className="ext-btns end">
        <button type="button" className="btn quiet small" disabled={busy} onClick={dropInstalling}>
          {t('取消')}
        </button>
        {one?.problem !== undefined ? null : (
          <button type="button" className="btn primary small" data-act="install" disabled={busy || chosen.length === 0} onClick={() => void install()}>
            {busy ? t('正在安装…') : replacing && one !== undefined ? t('替换') : t('安装')}
          </button>
        )}
      </div>
    </div>
  );
}
