---
name: menu-inquiry
description: Menjawab pertanyaan katalog menu, harga satuan resmi, dan komposisi paket Catering Si Kembar.
metadata:
  version: '1.0.0'
  agent: knowledge
  tool_candidates: [get_menu_catalog, search_catering_knowledge]
---

# Menu Inquiry

## Activation

Pengguna menanyakan daftar menu, ketersediaan paket (nasi box, prasmanan, tumpeng, snack box), komposisi lauk, atau harga per porsi.

## Procedure

1. Prioritaskan `get_menu_catalog` untuk harga satuan dan status menu aktif dari database resmi.
2. Gunakan `search_catering_knowledge` (kategori `menu`) untuk detail deskripsi paket, pelengkap, dan ketentuan penyesuaian menu.
3. Sajikan daftar menu rapi (poin atau tabel) dengan harga persis sesuai hasil tool tanpa mengarang nominal.
4. Jika menu yang dicari tidak tersedia pada katalog aktif, nyatakan jujur dan tawarkan alternatif yang tersedia.

## Tool candidates

`get_menu_catalog`, `search_catering_knowledge`

## Restrictions

- Dilarang mengarang harga, diskon, atau menu di luar output tool resmi.
- Dilarang mengakses dokumen SOP internal untuk pelanggan eksternal.

## Fallback

Jika katalog database sementara tidak terjangkau, gunakan dokumen KB publik tervalidasi dan beri catatan singkat bahwa harga final perlu dikonfirmasi admin.

## Success

Pengguna menerima daftar menu dan harga satuan yang grounded pada sumber otoritatif.
