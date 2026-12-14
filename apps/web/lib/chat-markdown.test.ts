import { describe, expect, it } from 'vitest';
import { parseChatMarkdownBlocks } from './chat-markdown';

describe('parseChatMarkdownBlocks', () => {
  it('parses GFM Markdown tables alongside intro paragraphs and notes', () => {
    const sample = [
      'Berikut estimasi kebutuhan bahan baku untuk **100 porsi**:',
      '',
      '| Bahan | Jumlah | Satuan |',
      '|---|:---:|---:|',
      '| Ayam Potong | 12,5 | kg |',
      '| Beras Putih | 15 | kg |',
      '',
      'Total 2 jenis bahan.',
    ].join('\n');

    const blocks = parseChatMarkdownBlocks(sample);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({
      type: 'paragraph',
      lines: ['Berikut estimasi kebutuhan bahan baku untuk **100 porsi**:'],
    });
    expect(blocks[1]).toEqual({
      type: 'table',
      headers: ['Bahan', 'Jumlah', 'Satuan'],
      alignments: ['left', 'center', 'right'],
      rows: [
        ['Ayam Potong', '12,5', 'kg'],
        ['Beras Putih', '15', 'kg'],
      ],
    });
    expect(blocks[2]).toEqual({
      type: 'paragraph',
      lines: ['Total 2 jenis bahan.'],
    });
  });

  it('parses unordered lists, ordered lists, headings, and plain fallback lines cleanly', () => {
    const sample = [
      '### Ringkasan Pesanan',
      '- **Kode**: `ORD-20261125-001`',
      '- **Status**: IN_PREPARATION',
      '',
      '1. Verifikasi DP minimal 60%',
      '2. Kunci jadwal produksi dapur',
      '',
      'Baris pertama',
      'Baris kedua tanpa jeda kosong',
    ].join('\n');

    const blocks = parseChatMarkdownBlocks(sample);
    expect(blocks).toEqual([
      { type: 'heading', level: 3, text: 'Ringkasan Pesanan' },
      {
        type: 'ul',
        items: ['**Kode**: `ORD-20261125-001`', '**Status**: IN_PREPARATION'],
      },
      {
        type: 'ol',
        items: ['Verifikasi DP minimal 60%', 'Kunci jadwal produksi dapur'],
      },
      {
        type: 'paragraph',
        lines: ['Baris pertama', 'Baris kedua tanpa jeda kosong'],
      },
    ]);
  });

  it('ignores malformed pipe lines without a valid delimiter row', () => {
    const blocks = parseChatMarkdownBlocks('Pilihan A | Pilihan B\nbukan tabel');
    expect(blocks).toEqual([
      {
        type: 'paragraph',
        lines: ['Pilihan A | Pilihan B', 'bukan tabel'],
      },
    ]);
  });
});
