import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { downloadPdf } from '@/lib/download';

vi.mock('@/lib/download', () => ({ downloadPdf: vi.fn() }));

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

  describe('production files', () => {
    const coversUrl = 'https://assets.test/photobook-renders/77/generation-1/covers.pdf';
    const interiorUrl = 'https://assets.test/photobook-renders/77/generation-1/interior.pdf';
    const legacyUrl = 'https://assets.test/photobook-renders/77.pdf';

    function stubReady(renderBody: object) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/admin-api/photobook/custom-requests/41') {
          return new Response(JSON.stringify({ ...baseRequest, status: 'READY_FOR_PRODUCTION', linkedPhotobookProjectId: 77 }), { status: 200 });
        }
        if (path === '/admin-api/photobook/projects/77/render') return new Response(JSON.stringify(renderBody), { status: 200 });
        return new Response('{}', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it('downloads the covers and the interior separately with the render contract of the API', async () => {
      const fetchMock = stubReady({ pdfUrl: coversUrl, coversUrl, interiorUrl, isLegacyCombined: false, legacyCombinedUrl: null, generatedAt: '2026-09-29T12:00:00.000Z' });

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

      fireEvent.click(await screen.findByRole('button', { name: 'Descargar tapa / cubiertas RGB' }));
      expect(downloadPdf).toHaveBeenCalledWith(coversUrl, 'photobook_77_cubiertas-rgb.pdf');
      fireEvent.click(screen.getByRole('button', { name: 'Descargar interior RGB' }));
      expect(downloadPdf).toHaveBeenCalledWith(interiorUrl, 'photobook_77_interior-rgb.pdf');

      expect(screen.getByText('Para imprenta, usa las exportaciones CMYK desde la orden.')).toBeTruthy();
      expect(screen.queryByText(/aún no se generaron/)).toBeNull();
      expect(screen.queryByRole('button', { name: /Archivo anterior/ })).toBeNull();
      expect(screen.queryByRole('link', { name: /Descargar/ })).toBeNull();
      expect(fetchMock).toHaveBeenCalledWith('/admin-api/photobook/projects/77/render');
    });

    it('offers a legacy combined render as a single file with its explanation', async () => {
      stubReady({ pdfUrl: legacyUrl, coversUrl: null, interiorUrl: null, isLegacyCombined: true, legacyCombinedUrl: legacyUrl, generatedAt: '2026-09-29T12:00:00.000Z' });

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

      fireEvent.click(await screen.findByRole('button', { name: 'Archivo anterior: tapa e interior juntos' }));
      expect(downloadPdf).toHaveBeenCalledWith(legacyUrl, 'photobook_77_legacy-combinado.pdf');
      expect(screen.getByText('Este archivo anterior contiene la tapa y el interior juntos. Para imprenta, usa las exportaciones CMYK desde la orden.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /tapa \/ cubiertas RGB/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /interior RGB/ })).toBeNull();
      expect(screen.queryByText(/aún no se generaron/)).toBeNull();
    });

    it('shows the download error instead of saving a broken file', async () => {
      const alertMock = vi.fn();
      vi.stubGlobal('alert', alertMock);
      vi.mocked(downloadPdf).mockRejectedValueOnce(new Error('El servidor no devolvió un PDF válido. No se guardó nada.'));
      stubReady({ pdfUrl: coversUrl, coversUrl, interiorUrl, isLegacyCombined: false, legacyCombinedUrl: null, generatedAt: '2026-09-29T12:00:00.000Z' });

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Descargar interior RGB' }));

      await waitFor(() => expect(alertMock).toHaveBeenCalledWith('El servidor no devolvió un PDF válido. No se guardó nada.'));
    });

    it('puts the production files before the cover preparation, which folds as completed', async () => {
      stubReady({ pdfUrl: coversUrl, coversUrl, interiorUrl, isLegacyCombined: false, legacyCombinedUrl: null, generatedAt: '2026-09-29T12:00:00.000Z' });

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

      const files = await screen.findByRole('region', { name: 'Archivos de producción' });
      const revision = screen.getByRole('region', { name: 'Revisión interna del photobook' });
      const toggle = screen.getByRole('button', { name: /Preparación de cubierta.*Completada/ });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      const panel = document.querySelector('[data-testid="proposal-panel"]')!;
      expect(files.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(revision.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('keeps the cover preparation open and first while the request is still in progress', async () => {
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/admin-api/photobook/custom-requests/41') {
          return new Response(JSON.stringify({ ...baseRequest, status: 'AWAITING_PAYMENT', linkedPhotobookProjectId: 77 }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }));

      render(<CustomPhotobookRequestDetailPage params={Promise.resolve({ id: '41' })} />);

      const revision = await screen.findByRole('region', { name: 'Revisión interna del photobook' });
      expect(screen.queryByRole('button', { name: /Preparación de cubierta/ })).toBeNull();
      const panel = screen.getByTestId('proposal-panel');
      expect(panel.compareDocumentPosition(revision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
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
      expect(screen.getByText('Genera un acceso interno válido por 4 días. El cliente no recibe ningún aviso. Úsalo para reemplazar páginas antes de enviar el photobook a imprenta.')).toBeTruthy();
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
