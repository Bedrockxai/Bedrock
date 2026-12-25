import { LOGO_BOX, LOGO_PATH } from '../brand/logo';

/** The mark on its own. It says nothing to a screen reader: the name is always written next to it. */
export function Logo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={LOGO_BOX} aria-hidden="true" className="text-logo">
      <path d={LOGO_PATH} fill="currentColor" />
    </svg>
  );
}
