import PDFDocument from 'pdfkit';
import { resolveBusinessLogoPath } from '../../lib/pdf-logo.js';
import type { FinanceConfig, InvoiceDetailDto, PaymentStatus, PaymentType } from './types.js';

const COLOR_MAROON = '#8F181B';
const COLOR_GOLD = '#C79645';
const COLOR_INK = '#1C1917';
const COLOR_INK_SECONDARY = '#44403C';
const COLOR_MUTED = '#57534E';
const COLOR_BORDER = '#E5E0D8';
const COLOR_SURFACE = '#FAF9F7';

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

function getPaymentStatusColors(status: PaymentStatus): {
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case 'PAID':
      return { bg: '#F0FDF4', border: '#BBF7D0', text: '#166534' };
    case 'PARTIALLY_PAID':
      return { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' };
    case 'UNPAID':
      return { bg: '#FEF2F2', border: '#FECACA', text: '#991B1B' };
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
      margin: 46,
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

    const fullWidth = doc.page.width;
    const leftX = doc.page.margins.left;
    const pageWidth = fullWidth - doc.page.margins.left - doc.page.margins.right;
    const rightX = leftX + pageWidth;
    const pageBottomLimit = doc.page.height - 76;

    const ensureSpace = (neededHeight: number, currentY: number): number => {
      if (currentY + neededHeight <= pageBottomLimit) {
        return currentY;
      }
      doc.addPage();
      doc.rect(0, 0, fullWidth, 5).fill(COLOR_MAROON);
      return 36;
    };

    // Top brand accent strip (maroon + subtle gold rule)
    doc.rect(0, 0, fullWidth, 7).fill(COLOR_MAROON);
    doc.rect(0, 7, fullWidth, 2).fill(COLOR_GOLD);

    // Header: Business Identity & Invoice Title
    const headerTopY = 34;
    const logoPath = resolveBusinessLogoPath();
    const textX = logoPath ? leftX + 60 : leftX;
    if (logoPath) {
      doc.image(logoPath, leftX, headerTopY + 2, { width: 48, height: 48 });
    }

    doc
      .font('Helvetica-Bold')
      .fontSize(17.5)
      .fillColor(COLOR_INK)
      .text(config.businessName, textX, headerTopY + 2, { width: 255 });
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_MUTED)
      .text(config.businessAddress, textX, headerTopY + 24, { width: 255 })
      .text(`Telp / WA: ${config.businessPhone}`, textX, headerTopY + 38, { width: 255 });

    doc
      .font('Helvetica-Bold')
      .fontSize(21)
      .fillColor(COLOR_MAROON)
      .text('INVOICE', leftX, headerTopY, { width: pageWidth, align: 'right' });

    const metaLabelX = rightX - 182;
    const metaValueX = rightX - 102;
    const metaValueW = 102;
    const metaRows: readonly [string, string][] = [
      ['No. Invoice', invoice.invoiceNumber],
      ['Tanggal Terbit', formatDateId(invoice.issuedAt)],
      ['Jatuh Tempo', formatDateId(invoice.dueDate)],
    ];
    let metaY = headerTopY + 26;
    for (const [label, value] of metaRows) {
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLOR_MUTED)
        .text(label, metaLabelX, metaY, { width: 76, align: 'right' });
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLOR_INK)
        .text(value, metaValueX, metaY, { width: metaValueW, align: 'right' });
      metaY += 13;
    }

    // Divider below header
    let cursorY = Math.max(headerTopY + 66, metaY + 8);
    doc
      .moveTo(leftX, cursorY)
      .lineTo(rightX, cursorY)
      .lineWidth(0.75)
      .strokeColor(COLOR_BORDER)
      .stroke();

    // Status Summary Bar
    cursorY += 12;
    const statusColors = getPaymentStatusColors(invoice.paymentStatus);
    const statusLabel = formatPaymentStatusLabel(invoice.paymentStatus);

    doc.roundedRect(leftX, cursorY, pageWidth, 30, 5).fillAndStroke(COLOR_SURFACE, COLOR_BORDER);

    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR_MUTED)
      .text('Status Pembayaran', leftX + 12, cursorY + 10.5);

    doc.font('Helvetica-Bold').fontSize(8.5);
    const badgeTextWidth = doc.widthOfString(statusLabel);
    const badgeW = badgeTextWidth + 16;
    const badgeX = leftX + 98;
    const badgeY = cursorY + 6.5;

    doc
      .roundedRect(badgeX, badgeY, badgeW, 17, 8)
      .fillAndStroke(statusColors.bg, statusColors.border);
    doc.fillColor(statusColors.text).text(statusLabel, badgeX + 8, badgeY + 4.5, {
      lineBreak: false,
    });

    doc.font('Helvetica-Bold').fontSize(8.5);
    const orderStatusWidth = doc.widthOfString(invoice.orderStatus);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR_MUTED)
      .text('Status Pesanan:', leftX, cursorY + 10.5, {
        width: pageWidth - 16 - orderStatusWidth,
        align: 'right',
        lineBreak: false,
      });
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(COLOR_INK)
      .text(invoice.orderStatus, leftX, cursorY + 10.5, {
        width: pageWidth - 12,
        align: 'right',
        lineBreak: false,
      });

    // Customer & Event Details Card
    cursorY += 44;
    const infoLeftW = 104;
    const infoValueX = leftX + 12 + infoLeftW;
    const infoValueW = pageWidth - 24 - infoLeftW;
    const addressHeight = doc
      .font('Helvetica')
      .fontSize(9)
      .heightOfString(invoice.deliveryAddress || '-', { width: infoValueW });
    const infoCardHeight = 24 + 4 * 15 + Math.max(15, addressHeight) + 12;

    doc
      .roundedRect(leftX, cursorY, pageWidth, infoCardHeight, 6)
      .fillAndStroke('#FFFFFF', COLOR_BORDER);
    doc.rect(leftX + 0.5, cursorY + 0.5, pageWidth - 1, 22).fill(COLOR_SURFACE);
    doc
      .moveTo(leftX, cursorY + 22.5)
      .lineTo(rightX, cursorY + 22.5)
      .lineWidth(0.5)
      .strokeColor(COLOR_BORDER)
      .stroke();

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(COLOR_MAROON)
      .text('Informasi Pemesan & Acara', leftX + 12, cursorY + 6.5);

    const customerRows: readonly [string, string, boolean][] = [
      ['No. Pesanan', invoice.orderNumber, true],
      ['Nama Pemesan', invoice.customerName, true],
      ['Kontak', invoice.customerPhone ?? '-', false],
      ['Tanggal Acara', `${formatDateId(invoice.eventDate)} (${invoice.eventTime})`, false],
      ['Alamat Antar', invoice.deliveryAddress || '-', false],
    ];

    let infoY = cursorY + 30;
    for (const [label, value, isBold] of customerRows) {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLOR_MUTED)
        .text(label, leftX + 12, infoY, { width: infoLeftW - 8 });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLOR_MUTED)
        .text(':', leftX + 12 + infoLeftW - 8, infoY);
      doc
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .fillColor(COLOR_INK)
        .text(value, infoValueX, infoY, { width: infoValueW });
      infoY = Math.max(doc.y + 3, infoY + 15);
    }

    cursorY += infoCardHeight + 18;

    // Order Items Table
    cursorY = ensureSpace(72, cursorY);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(COLOR_INK)
      .text('Rincian Pesanan', leftX, cursorY);
    cursorY += 15;

    const colMenu = leftX;
    const colMenuW = 246;
    const colPortion = leftX + 256;
    const colPortionW = 54;
    const colUnitPrice = leftX + 318;
    const colUnitPriceW = 90;
    const colSubtotal = leftX + 414;
    const colSubtotalW = rightX - colSubtotal - 8;

    const drawTableHeader = (y: number): number => {
      doc.roundedRect(leftX, y, pageWidth, 23, 4).fill(COLOR_MAROON);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#FFFFFF')
        .text('Menu', colMenu + 10, y + 7.5, { width: colMenuW - 10 })
        .text('Porsi', colPortion, y + 7.5, { width: colPortionW, align: 'right' })
        .text('Harga Satuan', colUnitPrice, y + 7.5, { width: colUnitPriceW, align: 'right' })
        .text('Subtotal', colSubtotal, y + 7.5, { width: colSubtotalW, align: 'right' });
      return y + 23;
    };

    cursorY = drawTableHeader(cursorY);

    if (invoice.items.length === 0) {
      doc.rect(leftX, cursorY, pageWidth, 24).fill(COLOR_SURFACE);
      doc
        .font('Helvetica-Oblique')
        .fontSize(9)
        .fillColor(COLOR_MUTED)
        .text('Tidak ada rincian item menu pada pesanan ini.', colMenu + 10, cursorY + 7);
      cursorY += 24;
      doc
        .moveTo(leftX, cursorY)
        .lineTo(rightX, cursorY)
        .lineWidth(0.5)
        .strokeColor(COLOR_BORDER)
        .stroke();
    } else {
      invoice.items.forEach((item, index) => {
        const nameHeight = doc
          .font('Helvetica')
          .fontSize(9)
          .heightOfString(item.menuName, { width: colMenuW - 10 });
        const rowHeight = Math.max(24, nameHeight + 12);

        if (cursorY + rowHeight > pageBottomLimit) {
          cursorY = ensureSpace(rowHeight + 28, cursorY);
          cursorY = drawTableHeader(cursorY);
        }

        if (index % 2 === 1) {
          doc.rect(leftX, cursorY, pageWidth, rowHeight).fill(COLOR_SURFACE);
        }

        const textTopY = cursorY + 7;
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLOR_INK)
          .text(item.menuName, colMenu + 10, textTopY, { width: colMenuW - 10 })
          .text(String(item.portion), colPortion, textTopY, {
            width: colPortionW,
            align: 'right',
          })
          .text(formatRupiah(item.unitPrice), colUnitPrice, textTopY, {
            width: colUnitPriceW,
            align: 'right',
          })
          .font('Helvetica-Bold')
          .text(formatRupiah(item.subtotal), colSubtotal, textTopY, {
            width: colSubtotalW,
            align: 'right',
          });

        cursorY += rowHeight;
        doc
          .moveTo(leftX, cursorY)
          .lineTo(rightX, cursorY)
          .lineWidth(0.5)
          .strokeColor(COLOR_BORDER)
          .stroke();
      });
    }

    // Totals Summary Card (Right-aligned)
    cursorY = ensureSpace(112, cursorY + 14);
    const summaryBoxW = 248;
    const summaryBoxX = rightX - summaryBoxW;
    const summaryLabelX = summaryBoxX + 12;
    const summaryValueX = summaryBoxX + 124;
    const summaryValueW = summaryBoxW - 136;
    const dpPercentText = `${Math.round(invoice.minDpPercentage * 100)}%`;

    doc
      .roundedRect(summaryBoxX, cursorY, summaryBoxW, 92, 6)
      .fillAndStroke('#FFFFFF', COLOR_BORDER);

    let sumY = cursorY + 10;
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(COLOR_INK)
      .text('Total Tagihan', summaryLabelX, sumY)
      .text(formatRupiah(invoice.totalAmount), summaryValueX, sumY, {
        width: summaryValueW,
        align: 'right',
      });

    sumY += 17;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_INK_SECONDARY)
      .text(`Minimum DP (${dpPercentText})`, summaryLabelX, sumY)
      .text(formatRupiah(invoice.minDpAmount), summaryValueX, sumY, {
        width: summaryValueW,
        align: 'right',
      });

    sumY += 16;
    doc
      .text('Total Terbayar', summaryLabelX, sumY)
      .text(formatRupiah(invoice.paidAmount), summaryValueX, sumY, {
        width: summaryValueW,
        align: 'right',
      });

    sumY += 18;
    const isPaidOff = invoice.remainingBalance <= 0;
    const highlightBg = isPaidOff ? '#F0FDF4' : '#FDF2F2';
    const highlightBorder = isPaidOff ? '#BBF7D0' : '#F3D0D1';
    const highlightText = isPaidOff ? '#166534' : COLOR_MAROON;

    doc
      .roundedRect(summaryBoxX + 6, sumY - 3, summaryBoxW - 12, 24, 4)
      .fillAndStroke(highlightBg, highlightBorder);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(highlightText)
      .text('Sisa Tagihan', summaryLabelX, sumY + 3.5)
      .text(formatRupiah(invoice.remainingBalance), summaryValueX, sumY + 3.5, {
        width: summaryValueW,
        align: 'right',
      });

    if (invoice.payments.length > 0) {
      const uniqueMethods = Array.from(
        new Set(invoice.payments.map((p) => formatPaymentMethodLabel(p.method))),
      );
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLOR_MUTED)
        .text(`Metode Pembayaran:`, leftX, cursorY + 12, { width: 220 })
        .font('Helvetica-Bold')
        .fillColor(COLOR_INK)
        .text(uniqueMethods.join(', '), leftX, cursorY + 25, { width: 220 });
    }

    cursorY += 108;

    // Payment History
    cursorY = ensureSpace(68, cursorY);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(COLOR_INK)
      .text('Riwayat Pembayaran', leftX, cursorY);
    cursorY += 15;

    if (invoice.payments.length === 0) {
      doc.roundedRect(leftX, cursorY, pageWidth, 26, 4).fillAndStroke(COLOR_SURFACE, COLOR_BORDER);
      doc
        .font('Helvetica-Oblique')
        .fontSize(8.5)
        .fillColor(COLOR_MUTED)
        .text('Belum ada pembayaran yang tercatat.', leftX + 10, cursorY + 8.5);
      cursorY += 36;
    } else {
      doc.roundedRect(leftX, cursorY, pageWidth, 20, 4).fill(COLOR_SURFACE);
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLOR_MUTED)
        .text('Tanggal', leftX + 10, cursorY + 6, { width: 78 })
        .text('Jenis', leftX + 92, cursorY + 6, { width: 112 })
        .text('Metode', leftX + 208, cursorY + 6, { width: 164 })
        .text('Jumlah', leftX + 378, cursorY + 6, { width: pageWidth - 388, align: 'right' });
      cursorY += 22;

      for (const payment of invoice.payments) {
        cursorY = ensureSpace(28, cursorY);
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor(COLOR_INK)
          .text(formatDateId(payment.paidAt), leftX + 10, cursorY + 4, { width: 78 })
          .text(formatPaymentTypeLabel(payment.paymentType), leftX + 92, cursorY + 4, {
            width: 112,
          })
          .text(formatPaymentMethodLabel(payment.method), leftX + 208, cursorY + 4, {
            width: 164,
          })
          .font('Helvetica-Bold')
          .text(formatRupiah(payment.amount), leftX + 378, cursorY + 4, {
            width: pageWidth - 388,
            align: 'right',
          });

        cursorY += 17;
        if (payment.notes) {
          doc
            .font('Helvetica-Oblique')
            .fontSize(8)
            .fillColor(COLOR_MUTED)
            .text(`Catatan: ${payment.notes}`, leftX + 10, cursorY, { width: pageWidth - 20 });
          cursorY = Math.max(doc.y + 4, cursorY + 11);
        }
        doc
          .moveTo(leftX, cursorY)
          .lineTo(rightX, cursorY)
          .lineWidth(0.5)
          .strokeColor(COLOR_BORDER)
          .stroke();
        cursorY += 4;
      }
      cursorY += 8;
    }

    // Payment Instructions & Terms Box
    const bankHeight = doc
      .font('Helvetica')
      .fontSize(8.5)
      .heightOfString(config.bankAccountInfo, { width: pageWidth - 28 });
    const termsHeight = doc
      .font('Helvetica')
      .fontSize(8)
      .heightOfString(config.paymentTerms, { width: pageWidth - 28 });
    const termsBoxH = 26 + bankHeight + termsHeight + 16;

    cursorY = ensureSpace(termsBoxH + 34, cursorY + 4);
    doc
      .roundedRect(leftX, cursorY, pageWidth, termsBoxH, 5)
      .fillAndStroke(COLOR_SURFACE, COLOR_BORDER);
    doc.rect(leftX, cursorY, 3.5, termsBoxH).fill(COLOR_MAROON);

    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor(COLOR_INK)
      .text('Informasi Pembayaran', leftX + 14, cursorY + 9);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR_INK_SECONDARY)
      .text(config.bankAccountInfo, leftX + 14, cursorY + 23, { width: pageWidth - 28 });
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(COLOR_MUTED)
      .text(config.paymentTerms, leftX + 14, doc.y + 5, { width: pageWidth - 28 });

    // Grounded Footer Line (stays safely inside bottom margin so single-page invoices stay 1 page)
    const maxFooterY = doc.page.height - doc.page.margins.bottom - 22;
    const footerY = Math.min(Math.max(cursorY + termsBoxH + 18, maxFooterY), maxFooterY);
    if (cursorY + termsBoxH + 10 <= maxFooterY) {
      doc
        .moveTo(leftX, footerY - 6)
        .lineTo(rightX, footerY - 6)
        .lineWidth(0.5)
        .strokeColor(COLOR_BORDER)
        .stroke();
      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor(COLOR_MUTED)
        .text(
          `Terima kasih atas kepercayaan Anda kepada ${config.businessName}. Dokumen ini diterbitkan secara elektronik dan sah tanpa tanda tangan basah.`,
          leftX,
          footerY,
          { width: pageWidth, align: 'center', lineBreak: false },
        );
    }

    doc.end();
  });
}
