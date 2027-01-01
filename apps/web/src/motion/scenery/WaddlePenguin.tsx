/** Manchot Pengou debout (décoratif, aria-hidden). Le dandinement éventuel vient de la classe. */
export function WaddlePenguin({ className, width = 150 }: { className: string; width?: number }) {
  return (
    <svg
      className={className}
      width={width}
      height={Math.round((width * 176) / 150)}
      viewBox="0 0 64 76"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="32" cy="40" rx="20" ry="28" fill="#12305a" />
      <ellipse cx="32" cy="46" rx="13" ry="20" fill="#ffffff" />
      <ellipse cx="13" cy="44" rx="4" ry="12" fill="#12305a" transform="rotate(18 13 44)" />
      <ellipse cx="51" cy="44" rx="4" ry="12" fill="#12305a" transform="rotate(-18 51 44)" />
      <circle cx="26" cy="27" r="3" fill="#ffffff" />
      <circle cx="38" cy="27" r="3" fill="#ffffff" />
      <circle cx="26.6" cy="27.6" r="1.5" fill="#0b2545" />
      <circle cx="38.6" cy="27.6" r="1.5" fill="#0b2545" />
      <path d="M28 32 L36 32 L32 37 Z" fill="#ff7a3c" />
      <ellipse cx="25" cy="69" rx="6" ry="2.6" fill="#ff7a3c" />
      <ellipse cx="39" cy="69" rx="6" ry="2.6" fill="#ff7a3c" />
    </svg>
  )
}
