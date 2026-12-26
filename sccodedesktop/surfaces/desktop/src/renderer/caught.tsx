/**
 * A part of the window that could not be drawn says so in its own place, with why, and can be drawn again; the rest
 * stays as it is. Where nothing catches it, React takes the whole window away.
 */

import { Component, type ReactNode } from 'react';

import { t } from './i18n.ts';

interface Props {
  readonly children: ReactNode;
  /** How it is tried again; drawn anew by default. */
  readonly again?: () => void;
  /** It is a whole page: said where the page's words begin. */
  readonly page?: true;
}

export class Caught extends Component<Props, { readonly why?: string | undefined }> {
  static getDerivedStateFromError = (error: unknown): { readonly why: string } => ({ why: error instanceof Error ? error.message : String(error) });
  override state: { readonly why?: string | undefined } = {};
  override render(): ReactNode {
    const { why } = this.state;
    if (why === undefined) return this.props.children;
    const said = (
      <section className="failure" role="alert" aria-label={t('显示时出错')}>
        <header>
          <span className="slot">
            <i className="dot bad" />
          </span>
          <b>{t('显示时出错')}</b>
        </header>
        <p>{t('会话和文件未受影响。')}</p>
        <div className="row start">
          <pre className="failure-said">{why}</pre>
          <button type="button" className="btn quiet small" onClick={this.props.again ?? (() => this.setState({ why: undefined }))}>
            {t('重新显示')}
          </button>
        </div>
      </section>
    );
    if (this.props.page === undefined) return said;
    return (
      <div className="chat">
        <div className="col">{said}</div>
      </div>
    );
  }
}
