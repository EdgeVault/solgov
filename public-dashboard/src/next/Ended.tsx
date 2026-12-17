import { endedOf } from './graph'
import { label, linkText } from './linkText'

// Links that were real and have stopped, kept for the record.
export function Ended({ name }: { name: string }) {
  const l = endedOf(name)
  if (!l.length) return null
  return (
    <div className="sg-day">
      <h3>Ended</h3>
      <ul className="sg-list two">
        {l.map((e) => (
          <li key={`${e.user}${e.source}`}>
            <span className="who">
              {label(e.user)} on {label(e.source)}
            </span>
            <span>{linkText(e)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
