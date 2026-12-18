# Kodchat

Telefon raqam bilan kirish, shaxsiy chat / guruh / kanal, kodni jonli ochish, ovozli xabar,
dumaloq video, rasm va fayl, ovozli va video qo'ng'iroq. Bepul va premium tariflar (premium: admin tasdiqlaydi, keyin to'lov qilinadi).

## Ishga tushirish

Kerak: Node.js 18+ (boshqa paket o'rnatish shart emas).

    node server.js

Brauzerda: http://localhost:3000

## Imkoniyatlar

- **Kirish:** telefon raqam, 5 xonali kod. Demo rejimda kod ekranda ko'rinadi. Bir brauzerda bir nechta hisob.
- **Chatlar:** shaxsiy, guruh (hamma yozadi), kanal (faqat admin yozadi), saqlangan xabarlar, onlayn holati.
- **Kod:** `</>` tugmasi yoki ```html ... ``` — HTML, SVG, JavaScript yuborilsa, kartochka bosilganda live ochiladi
  (Kompyuter / Planshet / Telefon o'lchamida, sandbox ichida).
- **Ovozli xabar** (to'lqin bilan), **dumaloq video**, **rasm** (skrepka yoki Ctrl+V), **fayl**.
- **Qo'ng'iroq:** shaxsiy chatda tepada telefon va video tugmalari. Qo'ng'iroqlar tarixi yon menyuda.
- **Chat profili:** tepadagi nomga bosiladi — a'zolar, ulashilgan narsalar, ovozsiz qilish, boshqarish, chiqish.
  Kanalda boshqarish faqat adminda, guruhda istalgan a'zoda.
- **Yon menyu (☰):** profil, hisoblar, kontaktlar, qo'ng'iroqlar, sozlamalar, tungi rejim.

- **Xabar menyusi:** xabarga o'ng tugma (telefonda uzoq bosish) — reaksiya (👍❤️😂😮😢🙏), javob berish, nusxa, tahrirlash,
  hamma uchun o'chirish. Xabarga ikki marta bosish — tezkor 👍. Bo'sh maydonda ↑ — oxirgi xabaringizni tahrirlash, Esc — bekor.
- **Javob (reply):** iqtibos ustiga bosilsa, asl xabarga o'tadi. **"Yozmoqda…"** ko'rsatkichi real vaqtda ishlaydi.

## Muhim: HTTPS

Brauzer mikrofon va kamerani (ovoz, video, qo'ng'iroq) faqat `https://` yoki `http://localhost` da beradi.
Telefondan `http://192.168.x.x:3000` ochsangiz yozish va qo'ng'iroq ISHLAMAYDI.
Sinash uchun: hostingga qo'ying yoki `cloudflared tunnel --url http://localhost:3000`.

## Qo'ng'iroq va TURN

Qo'ng'iroq to'g'ridan-to'g'ri (WebRTC) ulanadi, Google STUN ishlatiladi. Ba'zi tarmoqlarda
(mobil internet, qattiq NAT) to'g'ridan-to'g'ri ulanish bo'lmaydi, shunda TURN server kerak:

    TURN_URL=turn:turn.sizning-domen.uz:3478 TURN_USER=... TURN_PASS=... node server.js

## Haqiqiy SMS

1. `.env.example` ni `.env` ga nusxalang, Eskiz yoki Twilio ma'lumotlarini kiriting.
2. `node --env-file=.env server.js` (Node 20+) yoki o'zgaruvchilarni hosting panelida bering.

Provayder sozlangan bo'lsa kod ekranda ko'rinmaydi, faqat SMS bilan boradi. SMS ketmasa, foydalanuvchiga
xato chiqadi va sababi terminalda `[SMS XATO]` bilan yoziladi. Eskiz faqat o'zida tasdiqlangan shablon
matnini o'tkazadi, shuning uchun `SMS_TEXT` ni shunga moslang.

## Profil rasmi

Profilingizda rasm qo'yish: yon menyu → Mening profilim → rasmga bosing. PNG, JPG yoki WebP, 2 MB gacha.
Rasm chat ro'yxatida va chat sarlavhasida ko'rinadi.

## Premium

- **Admin** — telefon 913593198 (`server.js`dagi `ADMIN_PHONE`). Faqat u premium so'rovlarini tasdiqlaydi.
- **Oqim:** foydalanuvchi reja tanlab so'rov yuboradi → admin tasdiqlaydi → foydalanuvchi "To'lovga o'tish"
  tugmasini bosadi → Payme yoki Click sahifasiga o'tadi, karta ma'lumotlarini **o'sha sahifada** kiritadi →
  provayder to'lovni tasdiqlagach premium yoqiladi.
- **Narxlar:** oylik 35 990 UZS (30 kun), yillik 269 990 UZS (365 kun).
- **Bepul / premium:** guruh/kanal 3 / 100, kod 20 / 200 KB, ovoz 2 / 10 daqiqa, video 30 / 60 soniya, fayl 15 / 100 MB.
  Bepul foydalanuvchiga chat ro'yxatida reklama ko'rinadi, premiumda ko'rinmaydi.
- Muddat tugagach premium avtomatik o'chadi (har daqiqada tekshiriladi).

### Pul qayerga tushadi

Karta ma'lumotlari serveringizga umuman kelmaydi — ular Payme/Click sahifasida kiritiladi (PCI talablari shu sababli).
Pul **sizning Payme yoki Click merchant hisobingizga** tushadi. Shu hisobga bog'langan karta/hisob raqami
provayder kabinetida (Payme Business yoki Click merchant) sozlanadi — ilovada u raqamni kiritish shart emas.

### To'lov tizimini ulash

Kerak: Payme yoki Click'da tadbirkor (merchant) hisobi va API kalitlari. Tanlang:

**Payme** (`.env`):
```
PAYMENT_PROVIDER=payme
PAYME_MERCHANT_ID=...     # Payme kabinetidagi merchant ID
PAYME_KEY=...             # Payme kaliti (Basic auth uchun)
PUBLIC_URL=https://sizning-domen.uz
```
Payme kabinetida webhook (Merchant API) manzili: `https://sizning-domen.uz/api/pay/payme`

**Click** (`.env`):
```
PAYMENT_PROVIDER=click
CLICK_SERVICE_ID=...
CLICK_MERCHANT_ID=...
CLICK_SECRET_KEY=...
PUBLIC_URL=https://sizning-domen.uz
```
Click kabinetida: Prepare URL — `https://sizning-domen.uz/api/pay/click/prepare`,
Complete URL — `https://sizning-domen.uz/api/pay/click/complete`.

Provayder sozlanmagan bo'lsa, "To'lovga o'tish" tugmasi o'chiq turadi va server 503 qaytaradi.
Webhook'lar HTTPS talab qiladi (`PUBLIC_URL`).

## Chegaralar

Bepul va premium chegaralari `server.js`dagi `TIERS` da. Bular faqat suiiste'moldan himoya uchun.

## Joylashtirish

Ma'lumotlar `data/db.json`, fayllar `data/media/` da (ularni zaxiralang). Internetga chiqarishda
Nginx yoki Caddy orqali HTTPS qo'ying. Katta loyiha uchun JSON fayl o'rniga PostgreSQL tavsiya etiladi.

## Kanal adminlari

Kanal egasi a'zolar ro'yxatida (kanal haqida → a'zolar) biror a'zoni **Admin qilish** tugmasi bilan admin qiladi.
Admin kanalga yozadi; egasi adminlikni olib tashlashi mumkin. Egani admin qilib bo'lmaydi.

## Hisoblar

Yon menyudagi hisoblar ro'yxatida har bir hisob telefon raqami bilan ko'rinadi. Bir telefon raqami bitta hisob
bo'lib saqlanadi: u raqam bilan ikkinchi marta kirilsa, ro'yxatda dublikat paydo bo'lmaydi.
