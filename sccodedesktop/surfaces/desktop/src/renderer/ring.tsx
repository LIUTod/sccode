/** A share of a whole as a ring: how full the context is (the tools, the workbench). */
export const Ring = ({ share, warn = false }: { readonly share: number; readonly warn?: boolean }) => (
  <svg className={warn ? 'share-ring warn' : 'share-ring'} viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" />
    <circle className="done" cx="10" cy="10" r="7.5" pathLength="100" strokeDasharray={`${String(Math.min(1, share) * 100)} 100`} />
  </svg>
);
