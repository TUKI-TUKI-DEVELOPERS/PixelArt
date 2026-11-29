import { DuplicateContentHashError } from '../../../domain/errors/duplicate-content-hash.error';
import { TypeOrmAssetRepository } from './typeorm-asset.repository';

const DATA = {
  storageKey: 'uploads/photobooks/abc.jpg',
  originalFilename: 'foto.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 3,
  width: 1,
  height: 1,
  contentHash: 'abc',
};

/** Shape of TypeORM's QueryFailedError: the pg error fields are copied onto it. */
function pgError(code: string, constraint?: string) {
  return Object.assign(new Error('pg failure'), { code, constraint, driverError: { code, constraint } });
}

function createRepository() {
  const orm = { create: jest.fn((entity: unknown) => entity), save: jest.fn() };
  return { orm, repository: new TypeOrmAssetRepository(orm as any) };
}

describe('TypeOrmAssetRepository.save', () => {
  it('reports a unique violation on content_hash as a duplicate content hash', async () => {
    const { orm, repository } = createRepository();
    orm.save.mockRejectedValueOnce(pgError('23505', 'assets_content_hash_key'));

    const error = await repository.save(DATA).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(DuplicateContentHashError);
    expect((error as DuplicateContentHashError).contentHash).toBe('abc');
  });

  it('rethrows a unique violation on any other constraint unchanged', async () => {
    const { orm, repository } = createRepository();
    const failure = pgError('23505', 'assets_pkey');
    orm.save.mockRejectedValueOnce(failure);

    await expect(repository.save(DATA)).rejects.toBe(failure);
  });

  it('rethrows non-unique database errors unchanged', async () => {
    const { orm, repository } = createRepository();
    const failure = pgError('23502', 'assets_content_hash_key');
    orm.save.mockRejectedValueOnce(failure);

    await expect(repository.save(DATA)).rejects.toBe(failure);
  });
});
