/** The wordmark's sign: an open arc and a dot. One drawing, at any size. */
export function BrandMark({ className }: { readonly className: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" aria-hidden="true">
      <path pathLength="1" d="M14.61 5.85A6.2 6.2 0 1 0 14.61 14.15" />
      <circle cx="16.3" cy="10" r="1.3" />
    </svg>
  );
}
