/** Text cleanup for messages that reach the model or the card. @module dsh-format-gate/text */

/** Matches ANSI colour and cursor sequences. */
const ANSI = /\u001B\[[0-9;]*[A-Za-z]/g

/**
 * Strip ANSI sequences and collapse a multi-line diagnostic to one readable line.
 * @param message - raw message, possibly carrying colour codes or a code frame.
 * @returns the cleaned message.
 */
export function cleanMessage(message: string): string {
  const plain = message.replace(ANSI, '')
  const firstLine = plain.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0) ?? ''
  return firstLine.length > 200 ? firstLine.slice(0, 197) + '...' : firstLine
}
