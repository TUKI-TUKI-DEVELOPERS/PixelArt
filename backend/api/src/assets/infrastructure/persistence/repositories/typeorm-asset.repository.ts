import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AssetRepositoryPort } from '../../../domain/ports/asset-repository.port';
import { Asset } from '../../../domain/asset';
import { DuplicateContentHashError } from '../../../domain/errors/duplicate-content-hash.error';
import { AssetOrmEntity } from '../entities/asset.orm-entity';
import { AssetMapper } from '../mappers/asset.mapper';

const PG_UNIQUE_VIOLATION = '23505';
const CONTENT_HASH_UNIQUE_KEY = 'assets_content_hash_key';

type PgErrorFields = { code?: string; constraint?: string; driverError?: { code?: string; constraint?: string } };

function isContentHashUniqueViolation(error: unknown): boolean {
  const fields = (error ?? {}) as PgErrorFields;
  const code = fields.code ?? fields.driverError?.code;
  const constraint = fields.constraint ?? fields.driverError?.constraint;
  return code === PG_UNIQUE_VIOLATION && constraint === CONTENT_HASH_UNIQUE_KEY;
}

@Injectable()
export class TypeOrmAssetRepository extends AssetRepositoryPort {
  constructor(
    @InjectRepository(AssetOrmEntity)
    private readonly repo: Repository<AssetOrmEntity>,
  ) {
    super();
  }

  async findByContentHash(hash: string): Promise<Asset | null> {
    const entity = await this.repo.findOne({ where: { contentHash: hash } });
    return entity ? AssetMapper.toDomain(entity) : null;
  }

  async findById(id: number): Promise<Asset | null> {
    const entity = await this.repo.findOne({ where: { id: String(id) } });
    return entity ? AssetMapper.toDomain(entity) : null;
  }

  async findByStorageKey(key: string): Promise<Asset | null> {
    const entity = await this.repo.findOne({ where: { storageKey: key } });
    return entity ? AssetMapper.toDomain(entity) : null;
  }

  async save(data: {
    storageKey: string;
    originalFilename: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
    width: number | null;
    height: number | null;
    contentHash: string;
  }): Promise<Asset> {
    const entity = this.repo.create({
      storageKey: data.storageKey,
      originalFilename: data.originalFilename,
      mimeType: data.mimeType,
      sizeBytes: data.sizeBytes ? String(data.sizeBytes) : null,
      width: data.width,
      height: data.height,
      contentHash: data.contentHash,
    });
    try {
      const saved = await this.repo.save(entity);
      return AssetMapper.toDomain(saved);
    } catch (error) {
      // A concurrent upload of the same bytes inserted first.
      if (isContentHashUniqueViolation(error)) throw new DuplicateContentHashError(data.contentHash);
      throw error;
    }
  }
}
