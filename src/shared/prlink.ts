// The "open a pull request" link GitHub prints after a push. Only github.com https links pass.
const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(?:new\/[^\s?#]+|\d+)/

export const prLink = (output: string): string | null => PR_URL.exec(output)?.[0] ?? null

export const isPrLink = (url: string): boolean => prLink(url) === url
