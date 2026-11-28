import { BadRequestException } from '@nestjs/common';
import { PaymentsService } from './payments.service';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

describe('PaymentsService custom photobook payments', () => {
  function createManualPricingHarness() {
    const expiresAt = new Date('2026-10-22T12:00:00.000Z');
    const publicLinks = { validate: jest.fn().mockResolvedValue({ linkType: 'PAYMENT_UPLOAD', orderId: 41, expiresAt }) };
    const order = {
      id: 41, channel: 'PHOTOBOOK', status: 'AWAITING_PAYMENT_PROOF', photobookProjectId: 77,
      customerFullName: 'Ana Cliente', customerEmail: 'ana@example.com', totalAmountCents: 15000, currency: 'PEN',
    };
    const orders = { findById: jest.fn().mockResolvedValue(order), advanceStatus: jest.fn() };
    const repo = { findByOrderId: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 12, status: 'PENDING' }) };
    const fileStorage = { upload: jest.fn(), delete: jest.fn() };
    const queuedEmails = new Set<string>();
    const emailService: { queue: jest.Mock; queueOnce: jest.Mock } = {
      queue: jest.fn(),
      queueOnce: jest.fn(async (data: any) => {
        const key = `${data.eventType}:${data.orderId}:${data.toEmail}`;
        if (queuedEmails.has(key)) return;
        await emailService.queue(data);
        queuedEmails.add(key);
      }),
    };
    const dataSource = { query: jest.fn((sql: string) => Promise.resolve(sql.includes('custom_photobook_requests') ? [{ id: '9' }] : [])) };
    const service = new PaymentsService(repo as any, publicLinks as any, orders as any, fileStorage as any, emailService as any, dataSource as any);
    return { service, dataSource, emailService, repo, order, orders, fileStorage };
  }

  it('marks custom photobook links as manually priced', async () => {
    const h = createManualPricingHarness();
    const info = await h.service.getPaymentInfo('payment-token');
    expect(info).toMatchObject({ orderId: 41, manualPricing: true });
    expect(info).not.toHaveProperty('totalAmountCents');
    expect(h.dataSource.query).toHaveBeenCalledWith('SELECT id FROM custom_photobook_requests WHERE linked_photobook_project_id = $1 LIMIT 1', [77]);
  });

  it('returns the persisted cover surcharge and expected total for custom photobooks', async () => {
    const h = createManualPricingHarness();
    h.dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('custom_photobook_requests') ? [{ id: '9' }]
        : sql.includes('SELECT draft_state FROM photobook_projects') ? [{ draft_state: { customCoverSurchargeCents: 2500 } }] as any
          : [],
    ));

    const info = await h.service.getPaymentInfo('payment-token');

    expect(info).toMatchObject({ orderId: 41, manualPricing: true, totalAmountCents: 15000, customCoverSurchargeCents: 2500 });
  });

  it('exposes the promotion-code discount snapshot of the order', async () => {
    const h = createManualPricingHarness();
    Object.assign(h.order, { totalAmountCents: 14100, discountAmountCents: 900, promotionCode: 'Medida10', promotionPercent: 10 });
    h.dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('custom_photobook_requests') ? [{ id: '9' }]
        : sql.includes('SELECT draft_state FROM photobook_projects') ? [{ draft_state: { customCoverSurchargeCents: 2500 } }] as any
          : [],
    ));

    const info = await h.service.getPaymentInfo('payment-token');

    expect(info).toMatchObject({ totalAmountCents: 14100, discount: { code: 'Medida10', percent: 10, amountCents: 900 } });
  });

  it('omits the discount when the order has no promotion code', async () => {
    const h = createManualPricingHarness();
    h.order.photobookProjectId = null;
    const info = await h.service.getPaymentInfo('payment-token');
    expect(info).not.toHaveProperty('discount');
  });

  it('stores a null amount for manually priced proofs', async () => {
    const h = createManualPricingHarness();
    await h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png');
    expect(h.repo.create).toHaveBeenCalledWith(expect.objectContaining({ amountCents: null }));
  });

  it('retains the real amount for standard orders', async () => {
    const h = createManualPricingHarness();
    h.order.photobookProjectId = null;
    await h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png');
    expect(h.repo.create).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 15000 }));
    expect(h.emailService.queue).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ totalAmountCents: 15000 }) }));
  });

  it('notifies admin and customer without calculated amount', async () => {
    const h = createManualPricingHarness();
    await h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png');
    expect(h.emailService.queue).toHaveBeenCalledTimes(2);
    for (const call of h.emailService.queue.mock.calls) {
      expect(call[0].payload).not.toHaveProperty('totalAmountCents');
    }
  });

  it('reuses persisted proof to retry transition and notifications without duplicates', async () => {
    const h = createManualPricingHarness();
    const proof = { id: 12, status: 'PENDING' };
    h.repo.create.mockResolvedValue(proof);
    h.repo.findByOrderId.mockResolvedValueOnce(null).mockResolvedValue(proof);
    h.orders.advanceStatus.mockRejectedValueOnce(new Error('status failure'));
    h.emailService.queue.mockResolvedValue(undefined);
    await expect(h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png')).rejects.toThrow('status failure');
    await expect(h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png')).resolves.toMatchObject({ id: 12 });
    expect(h.repo.create).toHaveBeenCalledTimes(1);
    expect(h.fileStorage.upload).toHaveBeenCalledTimes(1);
    expect(h.emailService.queue).toHaveBeenCalledTimes(2);
  });

  it('retries a failed customer notification without re-queuing the admin event', async () => {
    const h = createManualPricingHarness();
    const proof = { id: 12, status: 'PENDING' };
    h.repo.create.mockResolvedValue(proof);
    h.repo.findByOrderId.mockResolvedValueOnce(null).mockResolvedValue(proof);
    let customerAttempts = 0;
    h.dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('custom_photobook_requests') ? [{ id: '9' }] : [],
    ));
    h.emailService.queue.mockImplementation(async (data: any) => {
      if (data.eventType === 'CUSTOM_PHOTOBOOK_PAYMENT_RECEIVED_TO_CUSTOMER') {
        customerAttempts += 1;
        if (customerAttempts === 1) throw new Error('outbox unavailable');
      }
    });

    await expect(h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png')).rejects.toThrow('outbox unavailable');
    await expect(h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png')).resolves.toMatchObject({ id: 12 });

    expect(h.emailService.queue.mock.calls.filter(([data]) => data.eventType === 'CUSTOM_PHOTOBOOK_PAYMENT_TO_ADMIN')).toHaveLength(1);
    expect(customerAttempts).toBe(2);
    expect(h.fileStorage.upload).toHaveBeenCalledTimes(1);
  });

  it('stores the type detected from the bytes with a matching extension, ignoring the client mimetype', async () => {
    const h = createManualPricingHarness();
    await h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.jpg', 'image/jpeg');
    const [storageKey, buffer, contentType] = h.fileStorage.upload.mock.calls[0];
    expect(storageKey).toMatch(/^uploads\/vouchers\/41-[0-9a-f-]+\.png$/);
    expect(buffer).toBe(PNG_BYTES);
    expect(contentType).toBe('image/png');
    expect(h.repo.create).toHaveBeenCalledWith(expect.objectContaining({ storageKey, mimeType: 'image/png' }));
  });

  it.each([
    ['an HTML page renamed to .jpg', Buffer.from('<html><script>alert(document.cookie)</script></html>'), 'voucher.jpg', 'image/jpeg'],
    ['an SVG image', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'voucher.svg', 'image/svg+xml'],
  ])('rejects %s with a Spanish 400 and stores nothing', async (_label, buffer, filename, mimeType) => {
    const h = createManualPricingHarness();
    const upload = h.service.uploadVoucher('payment-token', buffer, filename, mimeType);
    await expect(upload).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.uploadVoucher('payment-token', buffer, filename, mimeType)).rejects.toThrow('El comprobante debe ser una imagen JPG, PNG o WEBP.');
    expect(h.fileStorage.upload).not.toHaveBeenCalled();
    expect(h.repo.create).not.toHaveBeenCalled();
    expect(h.orders.advanceStatus).not.toHaveBeenCalled();
  });

  it('deletes uploaded object when proof persistence fails', async () => {
    const h = createManualPricingHarness();
    h.repo.create.mockRejectedValue(new Error('persistence failure'));
    await expect(h.service.uploadVoucher('payment-token', PNG_BYTES, 'voucher.png', 'image/png')).rejects.toThrow('persistence failure');
    expect(h.fileStorage.delete).toHaveBeenCalledWith(expect.stringMatching(/^uploads\/vouchers\/41-.+\.png$/));
  });
});

describe('PaymentsService.reviewPayment', () => {
  function createReviewHarness(proofStatus: string) {
    const repo = { findByOrderId: jest.fn().mockResolvedValue({ id: 12, orderId: 41, status: proofStatus }) };
    // TypeORM returns [rows, affectedCount] for raw UPDATE ... RETURNING on Postgres.
    const dataSource = { query: jest.fn().mockResolvedValue([[{ id: '12' }], 1]) };
    const service = new PaymentsService(repo as any, {} as any, {} as any, {} as any, {} as any, dataSource as any);
    return { service, repo, dataSource };
  }

  it('approves a pending proof with an atomic PENDING guard', async () => {
    const h = createReviewHarness('PENDING');

    await expect(h.service.reviewPayment(41, 'APPROVE', 8)).resolves.toEqual({ status: 'APPROVED' });

    const [approveSql, approveParams] = h.dataSource.query.mock.calls[0];
    expect(approveSql).toMatch(/UPDATE payment_proofs SET status = 'APPROVED'/);
    expect(approveSql).toMatch(/AND status = 'PENDING'/);
    expect(approveParams).toEqual([41, 8]);
  });

  it('records the reviewing admin instead of a fixed user id', async () => {
    const approval = createReviewHarness('PENDING');
    await approval.service.reviewPayment(41, 'APPROVE', 8);
    const [approveSql, approveParams] = approval.dataSource.query.mock.calls[0];
    expect(approveSql).toMatch(/reviewed_by_user_id = \$2/);
    expect(approveParams).toEqual([41, 8]);

    const rejection = createReviewHarness('PENDING');
    await expect(rejection.service.reviewPayment(41, 'REJECT', 8, 'Voucher no válido'))
      .resolves.toEqual({ status: 'REJECTED', rejectionReason: 'Voucher no válido' });
    const [rejectSql, rejectParams] = rejection.dataSource.query.mock.calls[0];
    expect(rejectSql).toMatch(/reviewed_by_user_id = \$3/);
    expect(rejectParams).toEqual([41, 'Voucher no válido', 8]);
  });

  it('treats a repeated approval as already reviewed without writing again', async () => {
    const h = createReviewHarness('APPROVED');

    await expect(h.service.reviewPayment(41, 'APPROVE', 8)).resolves.toEqual({ status: 'APPROVED', alreadyReviewed: true });
    expect(h.dataSource.query).not.toHaveBeenCalled();
  });

  it('treats a repeated rejection as already reviewed without writing again', async () => {
    const h = createReviewHarness('REJECTED');

    await expect(h.service.reviewPayment(41, 'REJECT', 8, 'Voucher no válido')).resolves.toEqual({ status: 'REJECTED', alreadyReviewed: true });
    expect(h.dataSource.query).not.toHaveBeenCalled();
  });

  it('refuses to reject a proof that was already approved', async () => {
    const h = createReviewHarness('APPROVED');

    await expect(h.service.reviewPayment(41, 'REJECT', 8, 'Voucher no válido')).rejects.toThrow('El voucher ya fue revisado');
    expect(h.dataSource.query).not.toHaveBeenCalled();
  });

  it('reports already reviewed when a concurrent approval wins the PENDING guard', async () => {
    const h = createReviewHarness('PENDING');
    h.repo.findByOrderId
      .mockResolvedValueOnce({ id: 12, orderId: 41, status: 'PENDING' })
      .mockResolvedValueOnce({ id: 12, orderId: 41, status: 'APPROVED' });
    h.dataSource.query.mockResolvedValueOnce([[], 0]);

    await expect(h.service.reviewPayment(41, 'APPROVE', 8)).resolves.toEqual({ status: 'APPROVED', alreadyReviewed: true });
    expect(h.dataSource.query).toHaveBeenCalledTimes(1);
  });

  it('reports not found when the proof disappears after losing the PENDING guard', async () => {
    const h = createReviewHarness('PENDING');
    h.repo.findByOrderId
      .mockResolvedValueOnce({ id: 12, orderId: 41, status: 'PENDING' })
      .mockResolvedValueOnce(null);
    h.dataSource.query.mockResolvedValueOnce([[], 0]);

    await expect(h.service.reviewPayment(41, 'APPROVE', 8)).rejects.toThrow('No se encontró voucher para esta orden');
  });

  it('refuses when a concurrent rejection wins the PENDING guard of an approval', async () => {
    const h = createReviewHarness('PENDING');
    h.repo.findByOrderId
      .mockResolvedValueOnce({ id: 12, orderId: 41, status: 'PENDING' })
      .mockResolvedValueOnce({ id: 12, orderId: 41, status: 'REJECTED' });
    h.dataSource.query.mockResolvedValueOnce([[], 0]);

    await expect(h.service.reviewPayment(41, 'APPROVE', 8)).rejects.toThrow('El voucher ya fue revisado');
  });
});
