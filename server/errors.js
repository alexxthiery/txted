// Error kinds the request handler turns into specific HTTP statuses.
// Anything else is an unexpected failure (500).

/** The request, the document or a setting is not acceptable; the message says why (400). */
export class InvalidInput extends Error {}

/** The file on disk is not the version the editor last saw (409). */
export class ConflictError extends Error {}
