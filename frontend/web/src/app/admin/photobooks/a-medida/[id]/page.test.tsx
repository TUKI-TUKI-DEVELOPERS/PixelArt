import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('./CustomPhotobookAiProposalPanel', () => ({
  CustomPhotobookAiProposalPanel: () => <div data-testid="proposal-panel" />,
}));

import CustomPhotobookRequestDetailPage from './page';

const baseRequest = {
  id: 41,
  occasion: 'Viaje',
  requestedTheme: 'Japón',
  coverTitle: 'Japón, otoño de 2026',
  coverMode: 'PIXELART_DESIGNED',
  brief: 'Una cubierta sobria.',
  customerFullName: 'Ana Cliente',
  customerEmail: 'ana@example.com',
  customerPhone: '+51 999 111 222',
  createdAt: '2026-09-28T00:00:00.000Z',
};

describe('CustomPhotobookRequestDetailPage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('allows an admin to resend an editor code after editing has started', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...baseRequest,
        status: 'EDITOR_IN_PROGRESS',
        linkedPhotobookProjectId: 77,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'EDITOR_IN_PROGRESS' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reenviar código' }));

    expect(await screen.findByText('El código de acceso fue enviado al cliente.')).toBeTruthy();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/admin-api/photobook/custom-requests/41/editor-code/send',
      { method: 'POST' },
    );
  });

  it('shows the customer adjustment in the admin workspace', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      ...baseRequest,
      status: 'CHANGES_REQUESTED',
      linkedPhotobookProjectId: null,
      openCoverAdjustment: {
        surface: 'BACK_COVER',
        message: 'Quisiera una composición más limpia detrás de la foto.',
        createdAt: '2026-09-30T12:00:00.000Z',
      },
    }), { status: 200 })));

    render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

    expect(await screen.findByText('Ajuste solicitado por el cliente')).toBeTruthy();
    expect(screen.getByText('Revisar contratapa')).toBeTruthy();
    expect(screen.getByText('Quisiera una composición más limpia detrás de la foto.')).toBeTruthy();
  });

  it('shows both production downloads only after the request is finalized', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...baseRequest,
        status: 'READY_FOR_PRODUCTION',
        linkedPhotobookProjectId: 77,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        pdfUrl: 'https://assets.test/photobook-renders/77.pdf',
        coverWrapUrl: 'https://assets.test/photobook-renders/77-cover-wrap.pdf',
        generatedAt: '2026-09-29T12:00:00.000Z',
      }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

    expect((await screen.findByRole('link', { name: 'Descargar interior PDF' })).getAttribute('href')).toBe('https://assets.test/photobook-renders/77.pdf');
    expect(screen.getByRole('link', { name: 'Descargar cubierta y lomo PDF' }).getAttribute('href')).toBe('https://assets.test/photobook-renders/77-cover-wrap.pdf');
    expect(fetchMock).toHaveBeenCalledWith('/admin-api/photobook/projects/77/render');
  });

  describe('internal revision access', () => {
    const REVISION_TITLE = 'Editar photobook (revisión interna)';

    function stubRequestFetch(status: string, revisionResponse?: Response) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/admin-api/photobook/custom-requests/41') {
          return new Response(JSON.stringify({ ...baseRequest, status, linkedPhotobookProjectId: 77 }), { status: 200 });
        }
        if (path === '/admin-api/photobook/custom-requests/41/revision-code' && revisionResponse) return revisionResponse;
        return new Response('{}', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it.each(['AWAITING_PAYMENT', 'READY_FOR_PRODUCTION'])('offers the internal editor access once the request is %s', async (status) => {
      stubRequestFetch(status);

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

      expect(await screen.findByText(REVISION_TITLE)).toBeTruthy();
      expect(screen.getByText('Genera un acceso interno válido por 24 horas. El cliente no recibe ningún aviso. Úsalo para reemplazar páginas antes de enviar el photobook a imprenta.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Generar acceso al editor' })).toBeTruthy();
    });

    it.each(['EDITOR_READY', 'EDITOR_IN_PROGRESS', 'CHANGES_REQUESTED'])('hides the internal editor access while the request is %s', async (status) => {
      stubRequestFetch(status);

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

      expect(await screen.findByText('Ana Cliente')).toBeTruthy();
      expect(screen.queryByText(REVISION_TITLE)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Generar acceso al editor' })).toBeNull();
    });

    it('generates a revision code and links to the access page with the code prefilled', async () => {
      const expiresAt = '2026-11-28T15:00:00.000Z';
      const fetchMock = stubRequestFetch(
        'AWAITING_PAYMENT',
        new Response(JSON.stringify({ code: 'ABCD-EFGH-JKLM', expiresAt }), { status: 201 }),
      );

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Generar acceso al editor' }));

      const link = await screen.findByRole('link', { name: 'Abrir editor' });
      expect(link.getAttribute('href')).toBe('/photobooks/acceso?code=ABCD-EFGH-JKLM');
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      expect(screen.getByText('ABCD-EFGH-JKLM')).toBeTruthy();
      expect(screen.getByText(new Date(expiresAt).toLocaleString('es-PE'), { exact: false })).toBeTruthy();
      expect(fetchMock).toHaveBeenCalledWith('/admin-api/photobook/custom-requests/41/revision-code', { method: 'POST' });
    });

    it('shows the API message when the revision access cannot be generated', async () => {
      stubRequestFetch(
        'READY_FOR_PRODUCTION',
        new Response(JSON.stringify({ message: 'El photobook ya fue enviado.' }), { status: 400 }),
      );

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Generar acceso al editor' }));

      expect(await screen.findByText('El photobook ya fue enviado.')).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Abrir editor' })).toBeNull();
    });
  });
});
