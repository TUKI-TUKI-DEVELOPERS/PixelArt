import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: '5' }) }));
vi.mock('next/link', () => ({ default: ({ children, ...props }: { children: ReactNode; href: string }) => <a {...props}>{children}</a> }));
import DemoRequestDetailPage from './page';

const request = {
  id: 5,
  customerFullName: 'Ana Cliente',
  customerEmail: 'ana.cliente.con.un.correo.largo@example.com',
  customerPhone: '+51 999 111 222',
  shippingAddressLine1: 'Av. Ejército 123',
  shippingAddressLine2: null,
  shippingCity: 'Arequipa',
  shippingRegion: 'Arequipa',
  deliveryDate: null,
  wantsRush: true,
  packagePreference: 'STANDARD',
  coverType: 'TAPA_DURA',
  wantsCustomDedication: true,
  dedicationText: 'Para Rocky, con cariño.',
  recipientName: null,
  recipientNickname: null,
  dedicatorName: null,
  genderDirection: null,
  characterMeta: {
    mode: 'mascotas-aventura',
    pet: { name: 'Rocky', assetIds: [1, 2] },
    owners: [{ name: 'Mateo', assetIds: [3] }, { name: 'Sofía', assetIds: [4] }],
  },
  messageOptional: null,
  status: 'RECEIVED',
  catalogBookVariantId: 1,
  templateSelections: [
    { id: 11, templateId: 101, templateName: 'Piratas del Tesoro Escondido', templatePreviewUrl: null },
    { id: 12, templateId: 102, templateName: 'Superhéroes al Rescate', templatePreviewUrl: null },
    { id: 13, templateId: 103, templateName: 'Exploradores del Espacio', templatePreviewUrl: null },
  ],
  assetIds: [1, 2, 3, 4],
  proposals: [],
  checkoutLink: null,
  hasPaymentProof: false,
};

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/admin-api/demo/requests/5') return Response.json(request);
    const asset = url.match(/\/admin-api\/assets\/(\d+)\/url$/);
    if (asset) return Response.json({ url: `https://files.test/${asset[1]}.jpg` });
    return Response.json({});
  }));
}

describe('demo request detail', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('lists the client and order data as label/value pairs', async () => {
    stubFetch();
    render(<DemoRequestDetailPage />);

    const client = await screen.findByRole('region', { name: 'Datos del cliente' });
    const clientPairs = Array.from(client.querySelectorAll('dt')).map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(clientPairs).toEqual([
      ['Email', 'ana.cliente.con.un.correo.largo@example.com'],
      ['Teléfono', '+51 999 111 222'],
      ['Dirección', 'Av. Ejército 123, Arequipa, Arequipa'],
      ['Dedicatoria', 'Para Rocky, con cariño.'],
    ]);

    const order = screen.getByRole('region', { name: 'Detalles del pedido' });
    const orderPairs = Array.from(order.querySelectorAll('dt')).map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(orderPairs).toEqual([
      ['Tipo de tapa', 'Tapa DURA'],
      ['Plantillas', '10 plantillas'],
      ['Tipo de entrega', 'Express'],
    ]);
  });

  it('shows the client photos one role card at a time with a pager', async () => {
    stubFetch();
    render(<DemoRequestDetailPage />);

    const photos = await screen.findByRole('group', { name: 'Fotos del cliente' });
    expect(within(photos).getByText('1 de 3')).toBeTruthy();
    expect(within(photos).getByText('Rocky')).toBeTruthy();
    expect(within(photos).getByText('Sofía')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Descargar todas/ })).toBeTruthy();
  });

  it('keeps every template proposal control reachable through the pager', async () => {
    stubFetch();
    render(<DemoRequestDetailPage />);

    const proposals = await screen.findByRole('group', { name: 'Propuestas por plantilla' });
    expect(within(proposals).getByText('1 de 3')).toBeTruthy();
    expect(within(proposals).getAllByRole('button', { name: 'Generar con IA' })).toHaveLength(3);
    expect(within(proposals).getAllByRole('textbox')).toHaveLength(3);
    expect(within(proposals).getByRole('button', { name: /Superhéroes al Rescate.*subir propuesta a mano/i })).toBeTruthy();

    fireEvent.click(within(proposals).getByRole('button', { name: 'Siguiente' }));
    expect(within(proposals).getByText('2 de 3')).toBeTruthy();
  });
});
