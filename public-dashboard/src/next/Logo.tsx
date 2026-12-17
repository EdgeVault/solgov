// A protocol's logo in a small circle, next to its name. The name always says it too, so the picture is
// hidden from screen readers. Without a logo the first letter stands in.
import { roundSrc } from '../lib/logos'

export function Logo({ name, size = 22 }: { name: string; size?: number }) {
  const src = roundSrc(name)
  return (
    <span className="sg-logo" aria-hidden="true" style={{ width: size, height: size }}>
      {src ? <img src={src} alt="" width={size} height={size} decoding="async" fetchPriority="low" /> : <i>{name.charAt(0)}</i>}
    </span>
  )
}
