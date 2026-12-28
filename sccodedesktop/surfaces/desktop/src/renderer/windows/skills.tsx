/**
 * Skills and MCP servers: what the agent can use besides its own hands. What there is stands down the left, the one
 * that is chosen at the right; where there is no room for both, the list, then the one. With nothing chosen the first
 * is shown, and with nothing there what adds one. A server half written down is there again when something else was
 * looked at in between.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { Segmented } from '../controls.tsx';
import { extending, projectNow, showPart, watch } from '../extending.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { keysLost } from '../sections.tsx';
import { useStore } from '../store.ts';
import { backToList } from './extendparts.tsx';
import { AddSkill } from './install.tsx';
import { AddService } from './serviceform.tsx';
import { ServiceList, ServiceShown } from './services.tsx';
import { SkillList, SkillShown } from './skilllist.tsx';

export function Skills() {
  const part = extending.use((now) => now.part);
  const adding = extending.use((now) => now.adding);
  const picked = extending.use((now) => (now.part === 'skills' ? now.open : now.server) !== undefined);
  const skills = extending.use((now) => now.skills);
  const services = extending.use((now) => now.services);
  // The project it is about is the session's in front.
  const project = useStore(projectNow);
  useEffect(() => watch(project), [project]);
  const box = useRef<HTMLDivElement>(null);
  // The form of a new server: its number, a new one after each that was added; none before the first was asked for.
  const [form, setForm] = useState(0);
  const nothing = part === 'skills' ? skills?.skills.length === 0 && skills.gone.length === 0 : services !== undefined && services.services.length === 0 && services.presets.length === 0;
  const writing = part === 'services' && services?.problem === undefined && (adding || nothing);
  useEffect(() => {
    if (writing) setForm((now) => Math.max(now, 1));
  }, [writing]);
  // What was pressed to come here is gone with its page: the keys go on in this one.
  useEffect(() => {
    if (keysLost()) box.current?.focus({ preventScroll: true });
  }, [part, adding, picked]);
  const keys = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    // Alone in the window, the one that is shown is a layer over the list.
    const alone = box.current?.querySelector('.ext-main > :not([hidden]) [data-act="back"]')?.checkVisibility() === true;
    if (!adding && !(alone && picked)) return;
    event.stopPropagation();
    event.preventDefault();
    if (alone) backToList();
    else extending.set({ adding: false });
  };
  return (
    <div className={adding || picked ? 'ext in' : 'ext'} ref={box} tabIndex={-1} onKeyDown={keys}>
      <aside className="ext-side">
        <Segmented
          label={t('技能和 MCP 服务')}
          options={[
            { value: 'skills', name: t('技能'), count: skills?.skills.length },
            { value: 'services', name: t('MCP 服务'), count: services?.services.length },
          ]}
          value={part}
          onChange={showPart}
        />
        {part === 'skills' ? <SkillList /> : <ServiceList />}
        <AddButton />
      </aside>
      <section className="ext-main">
        {part === 'skills' ? adding || nothing ? <AddSkill /> : <SkillShown /> : writing ? null : <ServiceShown />}
        {form === 0 ? null : (
          <div className="ext-one" hidden={!writing}>
            <AddService key={form} shown={writing} onDone={() => (extending.set({ adding: false }), setForm(form + 1))} />
          </div>
        )}
      </section>
    </div>
  );
}

/** Under the list: what adds one, and whether a skill is on its way in meanwhile. */
function AddButton() {
  const part = extending.use((now) => now.part);
  const adding = extending.use((now) => now.adding);
  const broken = extending.use((now) => now.services?.problem !== undefined);
  const busy = extending.use(({ installing }) => installing?.step === 'looking' || (installing?.step === 'looked' && installing.busy));
  return (
    <div className="ext-foot">
      <button type="button" className="btn plain small" data-act="add" aria-pressed={adding} disabled={part === 'services' && broken} onClick={() => extending.set({ adding: true })}>
        {part === 'skills' && busy ? <span className="spin" /> : <Icon name="plus" />}
        {part === 'skills' ? t('添加技能') : t('添加服务')}
      </button>
    </div>
  );
}
