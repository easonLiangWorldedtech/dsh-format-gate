/** Rule ids, defaults, groups, and labels shared by the gate and the Web settings form. @module dsh-format-gate/catalog */

/** Severity a rule resolves to when config does not override it. */
export type CatalogSeverity = 'warn' | 'error'

/** Group a rule belongs to in the settings form. */
export type CatalogGroup =
  | 'Markdown'
  | 'YAML'
  | 'JavaScript / TypeScript'
  | 'JSON'
  | 'CSS'
  | 'HTML'
  | 'Shell'
  | 'Hidden characters'
  | 'Custom formats'
  | 'Report'

/** One catalog rule as the gate and the settings form read it. */
export interface RuleCatalogEntry {
  /** Rule id used in findings and config. */
  readonly id: string
  /** Settings-form group. */
  readonly group: CatalogGroup
  /** Short label for the settings form. */
  readonly label: string
  /** Severity used when config omits the rule. */
  readonly default: CatalogSeverity
}

/** Every rule the gate can report, in settings-form order. */
export const RULE_CATALOG: readonly RuleCatalogEntry[] = [
  { id: 'md-unclosed-fence', group: 'Markdown', label: 'Unclosed code fence', default: 'error' },
  { id: 'md-heading-jump', group: 'Markdown', label: 'Heading level jump', default: 'warn' },
  { id: 'md-crlf', group: 'Markdown', label: 'CRLF line endings', default: 'warn' },
  { id: 'md-trailing-whitespace', group: 'Markdown', label: 'Trailing whitespace', default: 'warn' },
  { id: 'yaml-parse', group: 'YAML', label: 'Parse error', default: 'error' },
  { id: 'yaml-duplicate-key', group: 'YAML', label: 'Duplicate mapping key', default: 'error' },
  { id: 'yaml-tab-indent', group: 'YAML', label: 'Tab indentation', default: 'warn' },
  { id: 'yaml-trailing-newline', group: 'YAML', label: 'Missing final newline', default: 'error' },
  { id: 'js-parse', group: 'JavaScript / TypeScript', label: 'Parse error', default: 'error' },
  { id: 'js-trailing-newline', group: 'JavaScript / TypeScript', label: 'Missing final newline', default: 'error' },
  { id: 'json-parse', group: 'JSON', label: 'Parse error', default: 'error' },
  { id: 'json-trailing-newline', group: 'JSON', label: 'Missing final newline', default: 'error' },
  { id: 'css-parse', group: 'CSS', label: 'Parse error', default: 'error' },
  { id: 'css-trailing-newline', group: 'CSS', label: 'Missing final newline', default: 'error' },
  { id: 'html-parse', group: 'HTML', label: 'Parse error', default: 'error' },
  { id: 'html-trailing-newline', group: 'HTML', label: 'Missing final newline', default: 'error' },
  { id: 'sh-parse', group: 'Shell', label: 'Shell syntax', default: 'error' },
  { id: 'sh-trailing-newline', group: 'Shell', label: 'Shell final newline', default: 'error' },
  { id: 'ps-parse', group: 'Shell', label: 'PowerShell syntax', default: 'error' },
  { id: 'ps-trailing-newline', group: 'Shell', label: 'PowerShell final newline', default: 'error' },
  { id: 'cmd-parse', group: 'Shell', label: 'Batch syntax', default: 'error' },
  { id: 'cmd-trailing-newline', group: 'Shell', label: 'Batch final newline', default: 'error' },
  { id: 'hidden-bom', group: 'Hidden characters', label: 'Byte-order mark', default: 'warn' },
  { id: 'hidden-zero-width', group: 'Hidden characters', label: 'Zero-width character', default: 'error' },
  { id: 'hidden-bidi', group: 'Hidden characters', label: 'Bidi control', default: 'warn' },
  { id: 'hidden-controls', group: 'Hidden characters', label: 'Control character', default: 'error' },
  { id: 'hidden-nbsp', group: 'Hidden characters', label: 'Non-breaking space', default: 'warn' },
  { id: 'parse', group: 'Custom formats', label: 'Parse error', default: 'error' },
  { id: 'trailing-newline', group: 'Custom formats', label: 'Missing final newline', default: 'error' },
  { id: 'file-missing', group: 'Report', label: 'File missing', default: 'error' },
  { id: 'file-unreadable', group: 'Report', label: 'File unreadable', default: 'error' },
  { id: 'file-too-large', group: 'Report', label: 'File too large', default: 'warn' },
  { id: 'unsupported-format', group: 'Report', label: 'Unsupported format', default: 'warn' },
  { id: 'formatter-unsupported', group: 'Report', label: 'Formatter unavailable', default: 'warn' },
  { id: 'formatting-disabled', group: 'Report', label: 'Formatting disabled', default: 'warn' },
  { id: 'format-write-failed', group: 'Report', label: 'Format write failed', default: 'error' },
  { id: 'format-failed', group: 'Report', label: 'Formatter failed', default: 'error' },
  { id: 'gate-failed', group: 'Report', label: 'Gate failed', default: 'error' },
]

/** Catalog default severity per rule id. */
export const RULE_DEFAULTS: Record<string, CatalogSeverity> = Object.fromEntries(
  RULE_CATALOG.map((entry) => [entry.id, entry.default]),
)

/** Groups the settings form renders, in order. */
export const SETTINGS_GROUPS: readonly CatalogGroup[] = [
  'Markdown',
  'YAML',
  'JavaScript / TypeScript',
  'JSON',
  'CSS',
  'HTML',
  'Shell',
  'Hidden characters',
  'Custom formats',
]
