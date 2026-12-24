/** 关于: the version and its updates; whether this computer has what is needed, and facts for a report. The licences of what is bundled lie beside the app as a file (`licences.mjs`). */

import { useEffect, useState } from 'react';

import type { ComputerView } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { actions } from '../store.ts';
import { More, Part } from '../sections.tsx';
import { ComputerWay } from './computer.tsx';
import type { Controls } from './controls.ts';
import { Row } from './parts.tsx';
import { reportOf, type SystemFacts } from './report.ts';
import { Updates } from './updates.tsx';

const versionNow = (): string => (bridge.about.version === undefined || bridge.about.version === '' ? t('开发版') : bridge.about.version);

/** The facts as they will be copied, read when shown. */
function useReport(): string | undefined {
  const [text, setText] = useState<string | undefined>();
  useEffect(() => {
    void Promise.all([bridge.call('settings.system') as Promise<SystemFacts | undefined>, actions.ask({ kind: 'computer' })]).then(([system, answer]) => setText(reportOf(system, 'computer' in answer ? (answer.computer as ComputerView) : undefined)));
  }, []);
  return text;
}

export const aboutControls = {
  version: ({ query }) => (
    <Row id="version" query={query ?? ''}>
      <span className="num">{versionNow()}</span>
    </Row>
  ),
  report: ({ query }) => {
    const text = useReport();
    const [copied, setCopied] = useState(false);
    return (
      <Row id="report" query={query ?? ''} more={query === undefined ? <More name={t('查看内容')}><pre className="set-report">{text ?? '…'}</pre></More> : undefined}>
        <button
          type="button"
          className="btn quiet"
          disabled={text === undefined}
          onClick={() => {
            void navigator.clipboard.writeText(text ?? '').then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          <Icon name={copied ? 'check' : 'copy'} />
          {copied ? t('已复制') : t('复制')}
        </button>
      </Row>
    );
  },
} satisfies Controls;

export function About() {
  const { version: Version, report: Report } = aboutControls;
  return (
    <>
      <Part name={t('版本和更新')}>
        <Version />
        <Updates />
      </Part>
      <Part name={t('帮助和反馈')}>
        <ComputerWay />
        <Report />
      </Part>
    </>
  );
}
