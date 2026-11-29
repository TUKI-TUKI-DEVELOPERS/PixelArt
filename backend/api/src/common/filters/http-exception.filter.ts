import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { STATUS_CODES } from 'http';
import { inspect } from 'util';

/** Same body Nest's BaseExceptionFilter answers for an unknown error. */
const INTERNAL_ERROR_BODY = { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Internal server error' };

type HttpErrorsError = Error & { status?: unknown; statusCode?: unknown; expose?: unknown };

/**
 * Global filter for every exception that reaches the HTTP layer, including
 * errors from the Express body parsers.
 *
 * - HttpException: same status and body as Nest's default filter.
 * - An `http-errors` error with a 4xx status (body-parser: 400, 413, 415): that
 *   status, with the body of the equivalent HttpException. Nest's default
 *   answers it without the `error` field and logs it as an ERROR.
 * - Anything else: Nest's 500 body.
 *
 * 4xx log as a single warn line; 5xx log as an error with the stack. Logs carry
 * method and path only, never the query string, headers or body.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<{ method?: string; originalUrl?: string; url?: string }>();
    const route = `${request.method} ${(request.originalUrl ?? request.url ?? '').split('?')[0]}`;

    const httpException = exception instanceof HttpException ? exception : toHttpException(exception);
    if (!httpException) {
      const error = exception instanceof Error ? exception : undefined;
      this.logger.error(`${route} 500 ${singleLine(error?.message ?? inspect(exception, { breakLength: Infinity }))}`, error?.stack);
      this.reply(http.getResponse(), INTERNAL_ERROR_BODY, HttpStatus.INTERNAL_SERVER_ERROR);
      return;
    }

    const status = httpException.getStatus();
    const response = httpException.getResponse();
    const line = `${route} ${status} ${singleLine(messageOf(response, httpException))}`;
    if (status >= 500) this.logger.error(line, httpException.stack);
    else this.logger.warn(line);

    // Exactly what BaseExceptionFilter replies, so the body stays byte-identical.
    const body = typeof response === 'object' && response !== null ? response : { statusCode: status, message: response };
    this.reply(http.getResponse(), body, status);
  }

  private reply(response: unknown, body: unknown, status: number) {
    const adapter = this.adapterHost.httpAdapter;
    if (adapter.isHeadersSent(response)) adapter.end(response);
    else adapter.reply(response, body, status);
  }
}

/**
 * The HttpException Nest would use for an `http-errors` 4xx error, or null.
 * `expose` marks http-errors' client errors; SDK errors (OpenAI, axios) carry a
 * 4xx `status` from an upstream call and must stay a 500.
 */
function toHttpException(exception: unknown): HttpException | null {
  const error = exception as HttpErrorsError | null;
  if (!error || typeof error !== 'object' || error.expose !== true) return null;
  const status = Number(error.statusCode ?? error.status);
  if (!Number.isInteger(status) || status < 400 || status > 499) return null;
  return new HttpException(HttpException.createBody(error.message, STATUS_CODES[status], status), status);
}

function messageOf(response: string | object, exception: HttpException): string {
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join(', ');
  if (typeof message === 'string') return message;
  return exception.message;
}

function singleLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ');
}
