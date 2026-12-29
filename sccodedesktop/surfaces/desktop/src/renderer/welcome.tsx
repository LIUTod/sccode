/**
 * The first run: from nothing to the first task in three steps, all of them done on
 * this page. On the left what sccode does, where one is, and the language it is said in; on the right the step itself:
 * the services to choose from, the folder, tasks to begin with. What is there already (a model set up, a folder worked
 * in) is not asked for again; a finished step can be gone back to. With the model and the folder there it goes on in a
 * session, whose page has the tasks as well (`newpage.tsx`); it gives way to the workbench once a task has been given.
 */

import { useEffect, useRef, useState, type DragEvent } from 'react';

import { useAnswer } from './answer.ts';
import { BrandMark } from './brand.tsx';
import { bridge } from './bridge.ts';
import { hasNew } from './bringchoice.ts';
import { apps, bringing } from './bringing.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { MidPath } from './midpath.tsx';
import { Examples, SkipGuide } from './newpage.tsx';
import { Connect } from './settings/connect.tsx';
import { LanguageSwitch } from './settings/input.tsx';
import { tries } from './settings/models.tsx';
import { openSessions } from './sessionsview.ts';
import { usePrefs } from './prefs.ts';
import { nav } from './settings/nav.ts';
import { useModelTitle } from './modeltitle.ts';
import { actions, setSettings, useStore } from './store.ts';
import { AppMarks } from './windows/appmarks.tsx';

/** What is still missing before the first task: undefined once there is a session, or the steps were left with nothing missing. */
export function useFirstRun(): { readonly model: boolean; readonly folder: string | undefined } | undefined {
  const connected = useStore((state) => state.connected && state.settings !== undefined && state.listedOnce);
  const model = useStore((state) => state.settings !== undefined && state.settings.problem === undefined);
  const folder = useStore((state) => state.projects[0]);
  const begun = useStore((state) => state.summaries.length > 0);
  const { guide } = usePrefs();
  return !connected || (model && (begun || (!guide && folder !== undefined))) ? undefined : { model, folder };
}

const folderName = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;

type Step = 1 | 2 | 3;

export function Welcome({ model, folder }: { readonly model: boolean; readonly folder: string | undefined }) {
  const elsewhere = bringing.use((state) => state.sources?.some(hasNew));
  useEffect(() => void apps(), []);
  const settings = useStore((state) => state.settings);
  // The first one not done is the one to do now.
  const titled = useModelTitle();
  const now: Step = !model ? 1 : folder === undefined ? 2 : 3;
  const old = useAnswer(() => actions.ask({ kind: 'old-setup' }), (answer) => ('setup' in answer ? answer.setup.connections.filter((one) => one.state === 'new') : undefined));
  /** A finished step gone back to: until something is done there, or the next one is. */
  const [back, setBack] = useState<{ readonly to: Step; readonly from: Step } | undefined>();
  /** One service is being connected: nothing else is offered beside it, and it is not taken away when another got there meanwhile. */
  const [alone, setAlone] = useState(false);
  const at = alone ? 1 : back?.from === now ? back.to : now;
  const sheet = useRef<HTMLDivElement>(null);
  // The settings, opened at the models, offer the same services: one list of them at a time.
  const settingsOpen = useStore((state) => state.panels[state.active]?.tool === 'settings');
  const there = nav.use((state) => state.section === 'models' && !state.finding) && settingsOpen;
  const onward = (): void => {
    setBack(undefined);
    // Said here by the step being done; the settings have nothing to add when they are opened next.
    tries.set({ first: undefined });
  };
  // The last of what was missing is there: on to a session, where the first task is typed.
  const was = useRef(now);
  useEffect(() => {
    if (alone) return;
    if (was.current !== 3 && now === 3 && !settingsOpen) void actions.newSession(folder);
    was.current = now;
  }, [now, alone]);
  // Known within a frame or two: drawn then, so nothing moves when it comes.
  if (elsewhere === null || old === null) return <div className="overview center" />;
  const steps: readonly { readonly name: string; readonly note: string; readonly full?: string }[] = [
    { name: t('配置模型服务'), note: model ? (titled(settings?.default ?? '') || t('已完成')) : t('选择服务商并填写密钥，或填写自定义 API') },
    { name: t('选择项目文件夹'), note: folder === undefined ? t('在其中读写文件、运行命令') : folderName(folder), ...(folder === undefined ? {} : { full: folder }) },
    { name: t('输入第一个任务'), note: t('在新会话中输入，或从示例开始') },
  ];
  return (
    <div className="overview center">
      <div className="welcome">
        <div className="w-side">
          <BrandMark className="w-mark" />
          <h2>{t('开始使用 sccode')}</h2>
          <p className="w-lead">{t('在项目中读取代码、修改文件、运行命令。步骤可查看，每轮可停止和撤销。')}</p>
          <ol className="w-steps">
            {steps.map((step, index) => {
              const n = (index + 1) as Step;
              const done = n < now;
              return (
                <li key={n}>
                  <button type="button" data-step={n} className={done ? 'done' : undefined} disabled={n > now} {...(n === at ? { 'aria-current': 'step' as const } : {})} onClick={() => (n === 1 ? undefined : setAlone(false), setBack(n === now ? undefined : { to: n, from: now }))}>
                    <i className="w-n">{done ? <Icon name="check" /> : n}</i>
                    <span className="w-words">
                      <span>{step.name}</span>
                      <small className="ell" {...(step.full === undefined ? {} : { title: step.full })}>
                        {step.note}
                      </small>
                    </span>
                    {done ? <span className="sr">{t('已完成')}</span> : null}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="w-foot">
            {elsewhere !== true ? null : (
              <button type="button" className="link w-import" onClick={() => openSessions({ page: {} })}>
                <AppMarks />
                {t('从其他平台导入')}
                <Icon name="right" />
              </button>
            )}
            <LanguageSwitch />
          </div>
        </div>
        {/* The settings' own form is in it, so its controls have the settings' sizes (`is-settings`). */}
        <div className="w-sheet is-settings" ref={sheet} key={at} data-at={at} {...(at === 1 && there ? { style: { visibility: 'hidden' as const } } : {})}>
          {at === 1 ? (
            <>
              {model || alone || old === undefined || old.length === 0 ? null : <FromBefore ids={old.map((one) => one.id)} names={old.map((one) => one.name)} />}
              <Connect
                first={!model}
                onAlone={(on, kept) => {
                  setAlone(on);
                  if (kept === true) onward();
                  sheet.current?.scrollTo(0, 0);
                }}
              />
            </>
          ) : at === 2 ? (
            <Folder folder={folder} onChosen={onward} />
          ) : (
            <Tasks project={folder!} />
          )}
        </div>
      </div>
    </div>
  );
}

/** The models the earlier version was set up with: brought in with their keys, and the first step is done. */
function FromBefore({ ids, names }: { readonly ids: readonly string[]; readonly names: readonly string[] }) {
  const [busy, setBusy] = useState(false);
  const bring = async (): Promise<void> => {
    setBusy(true);
    const answer = await actions.ask({ kind: 'import-setup', what: 'connections', ids });
    setBusy(false);
    if (!('took' in answer)) return actions.fail(t('未能导入'), 'error' in answer ? answer.error : '');
    if (answer.settings !== undefined) setSettings(answer.settings);
  };
  return (
    <div className="w-before">
      <span className="set-name">
        <span>{t('旧版已配置 {n} 个模型', { n: ids.length })}</span>
        <small className="ell" title={names.join('\n')}>
          {names.join(' · ')}
        </small>
      </span>
      <button type="button" className="btn primary" data-act="before" disabled={busy} onClick={() => void bring()}>
        {busy ? t('正在导入…') : t('连同密钥导入')}
      </button>
    </div>
  );
}

/** The folder to work in: let go here, or chosen in the system's window. */
function Folder({ folder, onChosen }: { readonly folder: string | undefined; readonly onChosen: () => void }) {
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState(false);
  const add = async (path?: string): Promise<void> => {
    setRefused(false);
    if ((await actions.addProject(path)) !== undefined) onChosen();
  };
  const moving = (event: DragEvent): void => {
    if (!event.dataTransfer.types.includes('Files')) return;
    // Said, so that the window does not take it as something to send.
    event.preventDefault();
    event.dataTransfer.dropEffect = 'link';
    setOver(true);
  };
  const dropped = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    const one = [...event.dataTransfer.items].find((item) => item.kind === 'file' && item.webkitGetAsEntry()?.isDirectory === true)?.getAsFile();
    const path = one == null ? '' : bridge.pathOf(one);
    if (path === '') setRefused(true);
    else void add(path);
  };
  return (
    <section className="w-page" aria-label={t('选择项目文件夹')}>
      <h4>{t('选择项目文件夹')}</h4>
      <div className="w-drop" data-over={over || undefined} onDragEnter={moving} onDragOver={moving} onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)} onDrop={dropped}>
        <Icon name="folder" />
        {folder === undefined ? (
          <span>{over ? t('松开以选择此文件夹') : t('将文件夹拖到这里')}</span>
        ) : (
          <>
            <span className="ell">{folderName(folder)}</span>
            <MidPath className="w-path" path={folder} />
          </>
        )}
        {refused ? (
          <small className="bad" role="alert">
            {t('拖入的不是文件夹')}
          </small>
        ) : null}
        <button type="button" className={folder === undefined ? 'btn primary' : 'btn quiet'} data-act="folder" onClick={() => void add()}>
          {folder === undefined ? t('选择文件夹') : t('更改')}
        </button>
      </div>
      <p className="set-hint">{t('可以是已有的代码仓库，也可以是空文件夹。之后可在标题栏中切换或添加项目。')}</p>
    </section>
  );
}

/** Come back to with nothing said yet: what can be asked for in the folder. */
function Tasks({ project }: { readonly project: string }) {
  return (
    <section className="w-page" aria-label={t('输入第一个任务')}>
      <h4>{t('输入第一个任务')}</h4>
      <SkipGuide project={project} />
      <h5>{t('示例任务')}</h5>
      <Examples project={project} />
      <p className="set-hint">{t('修改文件、运行命令、访问网络前请求批准。可在输入框左下角更改权限。')}</p>
    </section>
  );
}
