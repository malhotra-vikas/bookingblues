import Image from 'next/image';

/**
 * Header brand mark — the wrench-in-a-text-bubble mark on its own (no wordmark text beside
 * it). The dark chip reads on both light and dark headers. The wrapping
 * <Link> in each layout carries the accessible name, so alt stays meaningful
 * but isn't double-announced. `priority` since it's above the fold on every
 * page.
 */
export function Logo({ className }: { className?: string }): JSX.Element {
  return (
    <Image
      src="/logo-mark.png"
      alt="Randy's Wrench"
      width={40}
      height={40}
      priority
      className={`rounded-md ${className ?? ''}`}
    />
  );
}
