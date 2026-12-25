/**
 * The project's sponsor, said to be one, at the head of the ways to add a model: its site, and its address filled in.
 * Nothing is loaded from it: the picture is the program's own.
 */

import { bridge } from '../bridge.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { SPONSOR, type Preset } from './sponsored.ts';
import logo from './todapi.png';

const SITE = 'https://todapi.work';

export function Sponsor({ onChoose }: { readonly onChoose: (preset: Preset) => void }) {
  return (
    <section className="sponsor" aria-label={t('赞助商')}>
      <img src={logo} alt="" width={96} height={33} />
      <span className="set-name">
        <span>
          {SPONSOR.name}
          <span className="tag">{t('赞助商')}</span>
        </span>
        <small>{t('DeepSeek、Kimi、MiniMax 等模型，共用一个密钥')}</small>
      </span>
      <span className="sponsor-acts">
        <button type="button" className="btn quiet" data-page={SITE} title={SITE} onClick={() => void bridge.openExternal(SITE)}>
          {t('官网')}
          <Icon name="external" />
        </button>
        <button type="button" className="btn primary" data-way="sponsor" onClick={() => onChoose(SPONSOR)}>
          {t('接入')}
        </button>
      </span>
    </section>
  );
}
