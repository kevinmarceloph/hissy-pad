export const SITE: string
export const WINDOW: { width: number; height: number }
export function captureUrl(site: string, shared?: { url?: string; title?: string; note?: string }): string
export const LINKS_MAX: number
export function linkKey(raw: unknown): string | null
export function readLinks(detail: unknown): string[] | null
