import { Asset } from '../../domain/asset';
import { DuplicateContentHashError } from '../../domain/errors/duplicate-content-hash.error';
import { UploadAssetUseCase } from './upload-asset.use-case';

// file-type is ESM-only; GIF also keeps sharp out of these tests.
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn(async () => ({ mime: 'image/gif', ext: 'gif' })) }), { virtual: true });

const winner = new Asset(7, 'uploads/photobooks/abc.gif', 'first.gif', 'image/gif', 3, null, null, 'abc', new Date('2026-11-28T00:00:00Z'));

function createHarness() {
  const assetRepo = { findByContentHash: jest.fn(), findById: jest.fn(), findByStorageKey: jest.fn(), save: jest.fn() };
  const fileStorage = {
    upload: jest.fn(),
    exists: jest.fn(),
    getPublicUrl: jest.fn((key: string) => `/assets/${key}`),
  };
  const useCase = new UploadAssetUseCase(assetRepo as any, fileStorage as any);
  const input = { buffer: Buffer.from('GIF89a'), originalFilename: 'second.gif', mimeType: 'image/gif', folder: 'uploads/photobooks' };
  return { assetRepo, fileStorage, useCase, input };
}

describe('UploadAssetUseCase when two uploads of the same bytes race', () => {
  it('returns the asset the other upload saved when the insert hits the content_hash unique key', async () => {
    const h = createHarness();
    h.assetRepo.findByContentHash.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    h.assetRepo.save.mockRejectedValueOnce(new DuplicateContentHashError('abc'));
    h.fileStorage.exists.mockResolvedValue(true);

    const result = await h.useCase.execute(h.input);

    expect(result).toEqual({
      asset: winner,
      url: '/assets/uploads/photobooks/abc.gif',
      thumbnailUrl: '/assets/uploads/photobooks/thumb_abc.webp',
      wasExisting: true,
    });
    const [[checkedHash], [rereadHash]] = h.assetRepo.findByContentHash.mock.calls;
    expect(rereadHash).toBe(checkedHash);
    expect(h.assetRepo.save).toHaveBeenCalledWith(expect.objectContaining({ contentHash: checkedHash }));
  });

  it('re-uploads the bytes to the saved asset key when its object is missing from storage', async () => {
    const h = createHarness();
    h.assetRepo.findByContentHash.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    h.assetRepo.save.mockRejectedValueOnce(new DuplicateContentHashError('abc'));
    h.fileStorage.exists.mockResolvedValue(false);

    const result = await h.useCase.execute(h.input);

    expect(result.asset).toBe(winner);
    expect(result.wasExisting).toBe(true);
    expect(h.fileStorage.upload).toHaveBeenCalledWith(winner.storageKey, expect.any(Buffer), 'image/gif');
  });

  it('rethrows the duplicate error when the saved asset cannot be read back', async () => {
    const h = createHarness();
    const duplicate = new DuplicateContentHashError('abc');
    h.assetRepo.findByContentHash.mockResolvedValue(null);
    h.assetRepo.save.mockRejectedValueOnce(duplicate);

    await expect(h.useCase.execute(h.input)).rejects.toBe(duplicate);
  });

  it('lets any other save error propagate without re-reading', async () => {
    const h = createHarness();
    const failure = new Error('connection terminated');
    h.assetRepo.findByContentHash.mockResolvedValue(null);
    h.assetRepo.save.mockRejectedValueOnce(failure);

    await expect(h.useCase.execute(h.input)).rejects.toBe(failure);
    expect(h.assetRepo.findByContentHash).toHaveBeenCalledTimes(1);
  });
});
