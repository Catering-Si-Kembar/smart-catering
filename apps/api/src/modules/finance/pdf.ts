import PDFDocument from 'pdfkit';
import { resolveBusinessLogoPath } from '../../lib/pdf-logo.js';
import type { FinanceConfig, InvoiceDetailDto, PaymentStatus, PaymentType } from './types.js';

export function formatRupiah(amount: number): string {
  const absolute = Math.abs(Math.trunc(amount));
  const formatted = absolute.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

function formatDateId(isoString: string | null): string {
  if (!isoString) {
    return '-';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function formatPaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case 'PAID':
      return 'LUNAS (PAID)';
    case 'PARTIALLY_PAID':
      return 'DP TERCATAT (PARTIALLY PAID)';
    case 'UNPAID':
      return 'BELUM BAYAR (UNPAID)';
  }
}

function formatPaymentTypeLabel(type: PaymentType): string {
  return type === 'DOWN_PAYMENT' ? 'Uang Muka (DP)' : 'Pelunasan';
}

export function sanitizeInvoiceFilename(invoiceNumber: string): string {
  const safe = invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, '-');
  return `invoice-${safe}.pdf`;
}

export function formatPaymentMethodLabel(method: string): string {
  const normalized = method.trim().toUpperCase();
  const map: Record<string, string> = {
    CASH: 'Tunai (Cash)',
    TUNAI: 'Tunai (Cash)',
    TRANSFER_BCA: 'Transfer Bank BCA',
    TRANSFER_MANDIRI: 'Transfer Bank Mandiri',
    TRANSFER_BRI: 'Transfer Bank BRI',
    TRANSFER_BANK: 'Transfer Bank',
    QRIS: 'QRIS',
    EWALLET: 'E-Wallet',
  };
  return map[normalized] ?? method;
}

export function renderInvoicePdfBuffer(
  invoice: InvoiceDetailDto,
  config: FinanceConfig,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: `Invoice ${invoice.invoiceNumber}`,
        Author: config.businessName,
        Subject: `Invoice Pesanan ${invoice.orderNumber}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', (error: Error) => {
      reject(error);
    });

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const leftX = doc.page.margins.left;
    const rightX = leftX + pageWidth;

    // Header: Business Identity & Invoice Title
    const logoPath = resolveBusinessLogoPath();
    const textX = logoPath ? leftX + 58 : leftX;
    if (logoPath) {
      doc.image(logoPath, leftX, 46, { width: 48, height: 48 });
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor('#111827')
      .text(config.businessName, textX, 48, { width: 260 });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#4B5563')
      .text(config.businessAddress, textX, 70, { width: 260 })
      .text(`Telp / WA: ${config.businessPhone}`, textX, 84, { width: 260 });

    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor('#111827')
      .text('INVOICE', leftX, 48, { width: pageWidth, align: 'right' });
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#374151')
      .text(`No. Invoice: ${invoice.invoiceNumber}`, leftX, 72, {
        width: pageWidth,
        align: 'right',
      })
      .text(`Tanggal Terbit: ${formatDateId(invoice.issuedAt)}`, leftX, 86, {
        width: pageWidth,
        align: 'right',
      })
      .text(`Jatuh Tempo: ${formatDateId(invoice.dueDate)}`, leftX, 100, {
        width: pageWidth,
        align: 'right',
      });

    // Status Banner
    let cursorY = 122;
    doc.moveTo(leftX, cursorY).lineTo(rightX, cursorY).lineWidth(1).strokeColor('#D1D5DB').stroke();

    cursorY += 12;
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#111827')
      .text(
        `Status Pembayaran: ${formatPaymentStatusLabel(invoice.paymentStatus)}`,
        leftX,
        cursorY,
      );
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#374151')
      .text(`Status Pesanan: ${invoice.orderStatus}`, leftX, cursorY, {
        width: pageWidth,
        align: 'right',
      });

    // Customer & Event Details
    cursorY += 24;
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#111827')
      .text('Informasi Pemesan & Acara', leftX, cursorY);
    cursorY += 16;

    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#374151')
      .text(`No. Pesanan   : ${invoice.orderNumber}`, leftX, cursorY)
      .text(`Nama Pemesan  : ${invoice.customerName}`, leftX, cursorY + 14)
      .text(`Kontak        : ${invoice.customerPhone ?? '-'}`, leftX, cursorY + 28)
      .text(
        `Tanggal Acara : ${formatDateId(invoice.eventDate)} (${invoice.eventTime})`,
        leftX,
        cursorY + 42,
      )
      .text(`Alamat Antar  : ${invoice.deliveryAddress}`, leftX, cursorY + 56, {
        width: pageWidth,
      });

    cursorY = Math.max(doc.y + 14, cursorY + 78);

    // Order Items Table
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#111827')
      .text('Rincian Pesanan', leftX, cursorY);
    cursorY += 16;

    const colMenu = leftX;
    const colPortion = leftX + 250;
    const colUnitPrice = leftX + 315;
    const colSubtotal = leftX + 410;

    doc.rect(leftX, cursorY, pageWidth, 20).fill('#F3F4F6');
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#111827')
      .text('Menu', colMenu + 6, cursorY + 6, { width: 238 })
      .text('Porsi', colPortion, cursorY + 6, { width: 55, align: 'right' })
      .text('Harga Satuan', colUnitPrice, cursorY + 6, { width: 88, align: 'right' })
      .text('Subtotal', colSubtotal, cursorY + 6, { width: 82, align: 'right' });

    cursorY += 24;

    if (invoice.items.length === 0) {
      doc
        .font('Helvetica-Oblique')
        .fontSize(9)
        .fillColor('#6B7280')
        .text('Tidak ada rincian item menu pada pesanan ini.', colMenu + 6, cursorY);
      cursorY += 18;
    } else {
      for (const item of invoice.items) {
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#1F2937')
          .text(item.menuName, colMenu + 6, cursorY, { width: 238 })
          .text(String(item.portion), colPortion, cursorY, { width: 55, align: 'right' })
          .text(formatRupiah(item.unitPrice), colUnitPrice, cursorY, {
            width: 88,
            align: 'right',
          })
          .text(formatRupiah(item.subtotal), colSubtotal, cursorY, { width: 82, align: 'right' });

        cursorY = Math.max(doc.y + 4, cursorY + 18);
        doc
          .moveTo(leftX, cursorY)
          .lineTo(rightX, cursorY)
          .lineWidth(0.5)
          .strokeColor('#E5E7EB')
          .stroke();
        cursorY += 6;
      }
    }

    // Totals Summary
    cursorY += 8;
    const summaryLabelX = leftX + 270;
    const summaryValueX = leftX + 390;
    const summaryValueWidth = rightX - summaryValueX;
    const dpPercentText = `${Math.round(invoice.minDpPercentage * 100)}%`;

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#111827')
      .text('Total Tagihan', summaryLabelX, cursorY)
      .text(formatRupiah(invoice.totalAmount), summaryValueX, cursorY, {
        width: summaryValueWidth,
        align: 'right',
      });

    cursorY += 16;
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#374151')
      .text(`Minimum DP (${dpPercentText})`, summaryLabelX, cursorY)
      .text(formatRupiah(invoice.minDpAmount), summaryValueX, cursorY, {
        width: summaryValueWidth,
        align: 'right',
      });

    cursorY += 16;
    doc
      .text('Total Terbayar', summaryLabelX, cursorY)
      .text(formatRupiah(invoice.paidAmount), summaryValueX, cursorY, {
        width: summaryValueWidth,
        align: 'right',
      });

    cursorY += 16;
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#111827')
      .text('Sisa Tagihan', summaryLabelX, cursorY)
      .text(formatRupiah(invoice.remainingBalance), summaryValueX, cursorY, {
        width: summaryValueWidth,
        align: 'right',
      });

    if (invoice.payments.length > 0) {
      const uniqueMethods = Array.from(
        new Set(invoice.payments.map((p) => formatPaymentMethodLabel(p.method))),
      );
      cursorY += 16;
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#4B5563')
        .text(`Dibayar melalui: ${uniqueMethods.join(', ')}`, leftX, cursorY, {
          width: pageWidth,
        });
    }

    // Payment History
    cursorY += 28;
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#111827')
      .text('Riwayat Pembayaran', leftX, cursorY);
    cursorY += 16;

    if (invoice.payments.length === 0) {
      doc
        .font('Helvetica-Oblique')
        .fontSize(9)
        .fillColor('#6B7280')
        .text('Belum ada pembayaran yang tercatat.', leftX, cursorY);
      cursorY += 18;
    } else {
      for (const payment of invoice.payments) {
        const line = `${formatDateId(payment.paidAt)} | ${formatPaymentTypeLabel(payment.paymentType)} | ${formatPaymentMethodLabel(payment.method)} | ${formatRupiah(payment.amount)}`;
        doc.font('Helvetica').fontSize(9).fillColor('#1F2937').text(line, leftX, cursorY);
        cursorY = Math.max(doc.y + 2, cursorY + 14);
        if (payment.notes) {
          doc
            .font('Helvetica-Oblique')
            .fontSize(8.5)
            .fillColor('#4B5563')
            .text(`Catatan: ${payment.notes}`, leftX + 12, cursorY, { width: pageWidth - 12 });
          cursorY = Math.max(doc.y + 4, cursorY + 12);
        }
      }
    }

    // Payment Instructions & Terms
    cursorY += 14;
    doc
      .moveTo(leftX, cursorY)
      .lineTo(rightX, cursorY)
      .lineWidth(0.75)
      .strokeColor('#D1D5DB')
      .stroke();
    cursorY += 10;

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#111827')
      .text('Informasi Pembayaran', leftX, cursorY);
    cursorY += 14;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#374151')
      .text(config.bankAccountInfo, leftX, cursorY, { width: pageWidth });
    cursorY = doc.y + 6;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#6B7280')
      .text(config.paymentTerms, leftX, cursorY, { width: pageWidth });

    doc.end();
  });
}
