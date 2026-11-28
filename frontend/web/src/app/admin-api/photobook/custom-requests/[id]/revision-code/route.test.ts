import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('custom photobook internal revision code proxy', () => {
  it('requires the httpOnly admin cookie', async () => {
    const response = await POST(
      new NextRequest('http://localhost/admin-api/photobook/custom-requests/41/revision-code', { method: 'POST' }),
      { params: Promise.resolve({ id: '41' }) },
    );

    expect(response.status).toBe(401);
  });

  it('rejects a non-numeric request id without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      new NextRequest('http://localhost/admin-api/photobook/custom-requests/x/revision-code', {
        method: 'POST',
        headers: { cookie: 'pa_admin_token=admin-jwt' },
      }),
      { params: Promise.resolve({ id: 'x' }) },
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the admin cookie as bearer auth and returns the generated code with its status', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'ABCD-EFGH-JKLM',
      expiresAt: '2026-11-28T15:00:00.000Z',
    }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      new NextRequest('http://localhost/admin-api/photobook/custom-requests/41/revision-code', {
        method: 'POST',
        headers: { cookie: 'pa_admin_token=admin-jwt' },
      }),
      { params: Promise.resolve({ id: '41' }) },
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://api:3001/api/admin/photobook/custom-requests/41/revision-code',
      expect.objectContaining({ method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer admin-jwt' } }),
    );
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ code: 'ABCD-EFGH-JKLM', expiresAt: '2026-11-28T15:00:00.000Z' });
  });

  it('passes a business-rule rejection from the API through to the admin page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      message: 'El photobook ya fue enviado.',
    }), { status: 400 })));

    const response = await POST(
      new NextRequest('http://localhost/admin-api/photobook/custom-requests/41/revision-code', {
        method: 'POST',
        headers: { cookie: 'pa_admin_token=admin-jwt' },
      }),
      { params: Promise.resolve({ id: '41' }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ message: 'El photobook ya fue enviado.' });
  });
});
