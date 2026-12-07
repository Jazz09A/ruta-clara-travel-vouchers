# Changelog

Todos los cambios notables de este proyecto se documentan en este archivo.
El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/)
y este proyecto adhiere a [Versionado Semántico](https://semver.org/lang/es/).

## [1.1.0] - 2026-12-07

### Añadido

- UI de verificación OTP del correo del titular en el paso Titular
  (`VerificacionCorreo` con `InputOTP` de 6 dígitos, reenvío con cuenta
  atrás de 60 s y aviso de `codigo_dev` en desarrollo/staging).
- Bloqueo de avance del paso Titular hasta verificar el correo; cambiar
  el correo reinicia la verificación.
- Persistencia de la verificación al recargar (`correo_verificado` de la
  reserva) y restauración de los datos de contacto del titular.
- Aviso «También enviamos tu voucher a {correo}» en la pantalla del
  voucher cuando está listo.
- Nuevos códigos de error OTP en `CodigoError`.
- Tests de `VerificacionCorreo` y polyfill de `elementFromPoint` para
  jsdom.
- E2E actualizados: `flujo-reserva` verifica el OTP por UI y
  `flujo-firma` lo hace por API.

## [1.0.0] - 2026-11-23

Primera versión estable del panel y la app pública de Escapate Tours.

### Añadido

- Flujo público de reserva completo: enlace por tour, datos del titular y
  acompañantes, formulario dinámico, firma y voucher PDF con QR de
  verificación.
- Panel administrativo: dashboard, reservas, pagos, salidas, tours,
  clientes, reportes y configuración (métodos de pago, tasas, políticas,
  plantillas, promos, puntos de salida, usuarios, firma de empresa).
- Onboarding del primer administrador en `/admin/setup` (sin registro
  abierto).
- Autenticación con access token en memoria + refresh por cookie HttpOnly,
  roles y permisos, aviso de inactividad y renovación silenciosa.
- Catálogo de tours por documento (`catalogo-escapate.json`) con asistente
  de alta en el panel.
- Exportaciones XLSX asincrónicas y vouchers PDF generados en worker.
- Marca Escapate Tours: logo oficial en panel, flujo público, voucher y
  favicon.

### Cambiado

- Rebranding completo de «Ruta Clara» a «Escapate Tours».
