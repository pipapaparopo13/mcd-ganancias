# MCD · Ganancias

Panel privado para ver lo que gana la tienda (Shopify + Printful + Meta + Google) por día, semana, mes, trimestre o fechas. Next.js, sin más dependencias.

- Claves: solo en variables de entorno de Vercel (ver `.env.example`). Nunca llegan al navegador.
- Entrar: contraseña `APP_PASSWORD` (o `DASHBOARD_PASSWORD`).
- Datos de prueba: `DEMO=1`.
- Tests: `npm test`.

Cálculo: ventas sin cancelados/reembolsados (IVA incl.) → sin IVA − Printful (total − IVA) − comisión (2,9 % + 0,30 €) − Meta − Google − fijos (cuota × 12 ÷ 365 por día). Todo en hora de Madrid.
