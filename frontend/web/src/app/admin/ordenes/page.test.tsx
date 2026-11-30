import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('next/link', () => ({ default: ({ children, ...props }: any) => <a {...props}>{children}</a> }));
import OrdenesPage from './page';

const reviewing = {
  id: 37, channel: 'PHOTOBOOK', status: 'UNDER_PAYMENT_REVIEW', customerFullName: 'Ana Cliente',
  customerEmail: 'ana@example.com', totalAmountCents: 15000, createdAt: '2026-10-21T19:18:29.000Z',
};

describe('orders list payment review', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('keeps the approve button disabled until the reloaded list arrives', async () => {
    let resolveReload: (response: Response) => void = () => {};
    let listFetches = 0;
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/admin-api/orders')) {
        listFetches += 1;
        if (listFetches === 1) return Promise.resolve(Response.json([reviewing]));
        return new Promise<Response>((resolve) => { resolveReload = resolve; });
      }
      if (url.endsWith('/orders/37/review-payment')) return Promise.resolve(Response.json({ status: 'APPROVED' }, { status: 201 }));
      return Promise.resolve(Response.json({}));
    }));

    render(<OrdenesPage />);
    const table = within(await screen.findByRole('table', { name: 'Órdenes' }));
    fireEvent.click(table.getByRole('button', { name: '✓ Aprobar' }));

    await waitFor(() => expect(listFetches).toBe(2));
    expect(table.getByRole('button', { name: '…' }).hasAttribute('disabled')).toBe(true);

    resolveReload(Response.json([{ ...reviewing, status: 'PAYMENT_VERIFIED' }]));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Aprobar|…/ })).toBeNull());
  });

  it('shows the server message when the payment review is refused', async () => {
    const alertMock = vi.fn();
    vi.stubGlobal('alert', alertMock);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/admin-api/orders')) return Response.json([reviewing]);
      if (url.endsWith('/orders/37/review-payment')) return Response.json({ message: 'El voucher ya fue revisado' }, { status: 400 });
      return Response.json({});
    }));

    render(<OrdenesPage />);
    const table = within(await screen.findByRole('table', { name: 'Órdenes' }));
    fireEvent.click(table.getByRole('button', { name: '✓ Aprobar' }));

    await waitFor(() => expect(alertMock).toHaveBeenCalledWith('El voucher ya fue revisado'));
  });

  it('shows the promotion discount under the order total', async () => {
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/admin-api/orders')) {
        return Promise.resolve(Response.json([{ ...reviewing, totalAmountCents: 13500, discountAmountCents: 1500, promotionCode: 'Foto10', promotionPercent: 10 }]));
      }
      return Promise.resolve(Response.json({}));
    }));

    render(<OrdenesPage />);
    expect((await screen.findAllByText('Descuento (Foto10, 10%) −S/ 15.00')).length).toBeGreaterThan(0);
  });
});


describe('orders list on mobile', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  const verified = {
    id: 10, channel: 'PHOTOBOOK', status: 'PAYMENT_VERIFIED', customerFullName: 'Neals Paye',
    customerEmail: 'neals@example.com', totalAmountCents: 9000, createdAt: '2026-10-21T19:18:29.000Z',
  };

  it('shows the next-status action and a link to the order on each card', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([verified])));
    render(<OrdenesPage />);

    const cards = within(await screen.findByRole('list', { name: 'Órdenes' })).getAllByRole('listitem');
    expect(cards).toHaveLength(1);
    const card = within(cards[0]);
    expect(card.getByText('#10')).toBeTruthy();
    expect(card.getByText('Pago Verificado')).toBeTruthy();
    expect(card.getByText('Neals Paye')).toBeTruthy();
    expect(card.getByText('neals@example.com')).toBeTruthy();
    expect(card.getByText('S/ 90.00')).toBeTruthy();
    expect(card.getByRole('button', { name: '→ En Producción' })).toBeTruthy();
    expect(card.getByRole('link', { name: 'Ver' }).getAttribute('href')).toBe('/admin/ordenes/10');
  });

  it('offers approve and reject on a card whose payment is under review', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([reviewing])));
    render(<OrdenesPage />);

    const card = within(within(await screen.findByRole('list', { name: 'Órdenes' })).getAllByRole('listitem')[0]);
    expect(card.getByRole('button', { name: '✓ Aprobar' })).toBeTruthy();
    expect(card.getByRole('button', { name: 'Rechazar pago' })).toBeTruthy();
  });

  it('names the view toggle buttons and marks the current view', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([verified])));
    render(<OrdenesPage />);

    const table = await screen.findByRole('button', { name: 'Tabla' });
    expect(table.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
    expect(screen.getByRole('button', { name: 'Kanban' }).getAttribute('aria-pressed')).toBe('true');
  });
});
