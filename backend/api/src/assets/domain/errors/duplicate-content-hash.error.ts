/** Another asset with the same SHA-256 content hash was saved first. */
export class DuplicateContentHashError extends Error {
  constructor(public readonly contentHash: string) {
    super(`An asset with content hash ${contentHash} already exists`);
    this.name = 'DuplicateContentHashError';
  }
}
