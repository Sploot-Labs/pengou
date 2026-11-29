import { useT } from '../i18n/useT'
import { isSchemePreference, type SchemePreference, useSchemePreference } from './scheme'

export function SchemeSelect({ className }: { className?: string }) {
  const { t } = useT()
  const [preference, setPreference] = useSchemePreference()
  const labels: Record<SchemePreference, string> = {
    system: t('Thème du système'),
    light: t('Thème clair'),
    dark: t('Thème sombre'),
  }
  return (
    <label className={className}>
      <span className="visually-hidden">{t("Thème de l'interface")}</span>
      <select
        value={preference}
        onChange={(event) => {
          if (isSchemePreference(event.target.value)) setPreference(event.target.value)
        }}
      >
        {(Object.keys(labels) as SchemePreference[]).map((value) => (
          <option key={value} value={value}>
            {labels[value]}
          </option>
        ))}
      </select>
    </label>
  )
}
