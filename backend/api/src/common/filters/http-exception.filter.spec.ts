import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  INestApplication,
  InternalServerErrorException,
  Logger,
  Module,
  NotFoundException,
  PayloadTooLargeException,
  Post,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'net';
import { AppModule } from '../../app.module';
import { configureBodyParsers } from '../../main';
import { HttpExceptionFilter } from './http-exception.filter';

@Controller('probe')
class ProbeController {
  @Get('bad-request') badRequest() { throw new BadRequestException('Falta el código'); }
  @Get('validation') validation() { throw new BadRequestException(['code must be a string', 'name should not be empty']); }
  @Get('not-found') notFound() { throw new NotFoundException(); }
  @Get('string-body') stringBody() { throw new HttpException('Cuerpo simple', 418); }
  @Get('custom-body') customBody() { throw new HttpException({ reason: 'custom' }, 409); }
  @Get('server-http') serverHttp() { throw new InternalServerErrorException('Storage down'); }
  @Get('crash') crash() { throw new Error('db exploded'); }
  // Shape of an SDK error (OpenAI, axios): a 4xx `status` from an upstream call, not from this request.
  @Get('upstream-4xx') upstream() { throw Object.assign(new Error('upstream said no'), { status: 400 }); }
  @Post('echo') echo(@Body() body: unknown) { return body; }
}

@Module({ controllers: [ProbeController] })
class NestDefaultModule {}

@Module({ controllers: [ProbeController], providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }] })
class FilteredModule {}

type Reply = { status: number; contentType: string | null; body: string };

async function start(module: unknown): Promise<{ app: INestApplication; call: (path: string, init?: RequestInit) => Promise<Reply> }> {
  // Same wiring as main.ts: our own body parsers and the /api prefix.
  const app = await NestFactory.create(module, { bodyParser: false, logger: false });
  configureBodyParsers(app);
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const call = async (path: string, init?: RequestInit) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    return { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
  };
  return { app, call };
}

const brotliPost: RequestInit = {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'content-encoding': 'br', authorization: 'Bearer secret-token' },
  body: '{"note":"secret-body"}',
};

describe('HttpExceptionFilter', () => {
  let nestDefault: Awaited<ReturnType<typeof start>>;
  let filtered: Awaited<ReturnType<typeof start>>;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeAll(async () => {
    nestDefault = await start(NestDefaultModule);
    filtered = await start(FilteredModule);
  });

  afterAll(async () => {
    await nestDefault?.app.close();
    await filtered?.app.close();
  });

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn');
    error = jest.spyOn(Logger.prototype, 'error');
  });

  afterEach(() => jest.restoreAllMocks());

  /** Calls the route on Nest's default handler first, then on the filtered app with fresh log spies. */
  async function compare(path: string, init?: RequestInit) {
    const expected = await nestDefault.call(path, init);
    warn.mockClear();
    error.mockClear();
    const actual = await filtered.call(path, init);
    return { expected, actual };
  }

  it('is registered globally on the application module', () => {
    const providers = Reflect.getMetadata('providers', AppModule) as unknown[];
    expect(providers).toContainEqual({ provide: APP_FILTER, useClass: HttpExceptionFilter });
  });

  it.each([
    ['/api/probe/bad-request', 400],
    ['/api/probe/validation', 400],
    ['/api/probe/not-found', 404],
    ['/api/probe/string-body', 418],
    ['/api/probe/custom-body', 409],
    ['/api/probe/server-http', 500],
  ])('answers %s byte-for-byte like Nest does (%i)', async (path, status) => {
    const { expected, actual } = await compare(path);

    expect(actual.status).toBe(status);
    expect(actual).toEqual(expected);
  });

  it('logs a client error as one warn line with method, path without query, status and message', async () => {
    await compare('/api/probe/bad-request?token=secret-token');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('GET /api/probe/bad-request 400 Falta el código');
    expect(error).not.toHaveBeenCalled();
  });

  it('joins validation messages into the single warn line', async () => {
    await compare('/api/probe/validation');

    expect(warn).toHaveBeenCalledWith('GET /api/probe/validation 400 code must be a string, name should not be empty');
  });

  it('logs a 5xx HttpException as an error with its stack', async () => {
    await compare('/api/probe/server-http');

    expect(error).toHaveBeenCalledWith('GET /api/probe/server-http 500 Storage down', expect.stringContaining('InternalServerErrorException'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers an unsupported Content-Encoding with 415 and the body of the equivalent HttpException', async () => {
    const { actual } = await compare('/api/probe/echo', brotliPost);

    expect(actual.status).toBe(415);
    expect(actual.body).toBe(JSON.stringify(new UnsupportedMediaTypeException('unsupported content encoding "br"').getResponse()));
    expect(warn).toHaveBeenCalledWith('POST /api/probe/echo 415 unsupported content encoding "br"');
    expect(error).not.toHaveBeenCalled();
  });

  it('never logs request headers or bodies', async () => {
    await compare('/api/probe/echo', brotliPost);

    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
    expect(logged).not.toContain('secret');
  });

  it('answers a body above the parser limit with 413 and the body of the equivalent HttpException', async () => {
    const { actual } = await compare('/api/probe/echo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value: 'x'.repeat(1024 * 1024) }),
    });

    expect(actual.status).toBe(413);
    expect(actual.body).toBe(JSON.stringify(new PayloadTooLargeException('request entity too large').getResponse()));
    expect(warn).toHaveBeenCalledWith('POST /api/probe/echo 413 request entity too large');
  });

  it('keeps Nest\'s 400 for malformed JSON and logs it as a warning', async () => {
    const { expected, actual } = await compare('/api/probe/echo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken":',
    });

    expect(actual.status).toBe(400);
    expect(actual).toEqual(expected);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });

  it('answers an unknown error with Nest\'s 500 body and logs it as an error with its stack', async () => {
    const { expected, actual } = await compare('/api/probe/crash');

    expect(actual.status).toBe(500);
    expect(actual.body).toBe('{"statusCode":500,"message":"Internal server error"}');
    expect(actual).toEqual(expected);
    expect(error).toHaveBeenCalledWith('GET /api/probe/crash 500 db exploded', expect.stringContaining('Error: db exploded'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers 500 for an upstream SDK error that only carries a 4xx status', async () => {
    const { expected, actual } = await compare('/api/probe/upstream-4xx');

    expect(actual.status).toBe(500);
    expect(actual).toEqual(expected);
    expect(error).toHaveBeenCalledWith('GET /api/probe/upstream-4xx 500 upstream said no', expect.any(String));
  });
});
