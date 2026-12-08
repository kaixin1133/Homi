/** Shared brand asset using the supplied artwork. */
export function HomiLogo({ className = 'h-12 w-auto' }: { className?: string }) {
  return <img src="/icons/homi-wordmark.svg" alt="Homi" className={`object-contain ${className}`} />
}
