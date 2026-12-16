---
name: dietary-inquiry
description: Menjawab pertanyaan halal, alergi makanan, vegetarian, level pedas, dan penyesuaian bahan khusus secara aman.
metadata:
  version: '1.0.0'
  agent: knowledge
  tool_candidates: [search_catering_knowledge, get_menu_catalog]
---

# Dietary Inquiry

## Activation

Pengguna menanyakan sertifikasi/jaminan halal, bebas alergen (kacang, seafood, gluten, susu), opsi vegetarian, tanpa MSG, atau penyesuaian tingkat kepedasan.

## Procedure

1. Cari kebijakan resmi lewat `search_catering_knowledge` (kategori `faq` dan `menu`) serta cek katalog aktif lewat `get_menu_catalog` bila menyebut menu tertentu.
2. Sampaikan hanya klaim dietary/halal yang tertulis eksplisit pada dokumen tervalidasi.
3. Untuk pertanyaan alergi berat atau klaim bebas alergen/cross-contamination, wajib beri peringatan kehati-hatian dan arahkan konfirmasi langsung ke admin/dapur sebelum pemesanan.

## Tool candidates

`search_catering_knowledge`, `get_menu_catalog`

## Restrictions

- **ATURAN KESELAMATAN WAJIB:** DILARANG KERAS mengklaim suatu menu _"bebas alergen"_, _"100% aman dari alergi"_, atau bebas kontaminasi silang tanpa data terverifikasi PIC.
- Jangan mengarang komposisi bahan yang tidak tercantum di tool.

## Fallback

Jika data alergen menu tertentu belum tersedia secara rinci, nyatakan jujur bahwa komposisi alergen rinci perlu dikonfirmasi langsung dengan tim dapur/PIC Catering Si Kembar.

## Success

Pengguna mendapat informasi dietary yang akurat, aman, dan tidak menyesatkan.
