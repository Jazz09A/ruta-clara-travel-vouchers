# Changelog

Todos los cambios notables de este proyecto se documentan en este archivo.
El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/)
y este proyecto adhiere a [Versionado Semántico](https://semver.org/lang/es/).

## [1.5.0](https://github.com/Jazz09A/ruta-clara-travel-vouchers/compare/v1.4.0...v1.5.0) (2026-12-28)


### Features

* **precios:** cobro por pareja en UI + chrome persistente del panel ([e8be3ff](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/e8be3ff84aa084cf0fc34301ca08d3b56e160189))
* **precios:** cobro por pareja en UI + chrome persistente del panel admin ([ef28aea](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/ef28aea1193fc784cc2875c770782443618153c8))
* **salidas:** selector de unidad de cobro por salida ([3d8a01b](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/3d8a01baf3d2007de62fe8ce0d93e7abb822fa76))
* **salidas:** selector de unidad de cobro por salida ([8102883](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/8102883c5d05956fee661e96038702239499eb4f))


### Bug Fixes

* **ci:** path del CLI importar-escapate movido a dist/scripts (backend CA-318) ([#61](https://github.com/Jazz09A/ruta-clara-travel-vouchers/issues/61)) ([d05ba5a](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d05ba5a089279a4e2036cc22073a687fbed0a8d5))
* **pagos:** tasa USD/Bs con formato es-VE (1000.0000 → 1.000,00) ([#62](https://github.com/Jazz09A/ruta-clara-travel-vouchers/issues/62)) ([043d84c](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/043d84ce1766c92d4165fe92fc30f13a4a97069c))
* **reservas:** bloquear avance con pasajeros incompletos y pintar errores del servidor ([d3fb948](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d3fb9481d7e6a5701ae3ba10d484436387566ebd))
* **reservas:** bloquear avance con pasajeros incompletos y pintar errores del servidor ([92cac83](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/92cac831b2bddab467007f9eb52b87c724b7d863))

## [1.4.0](https://github.com/Jazz09A/ruta-clara-travel-vouchers/compare/v1.3.0...v1.4.0) (2026-12-14)


### Features

* duplicar tour con overrides + tarifas por categoría en detalle de salida ([3547522](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/354752273d00c62262e2388663e6e4bed3aebfb4))
* **formularios:** espejo del régimen de comidas en el editor ([187a780](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/187a7804cf6da774292b4fc4b515017eb933bebe))
* **formularios:** espejo del régimen de comidas en el editor ([c5d182c](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/c5d182c5185c8d7a6da9035e956ae2a21b8a39b1))
* **reservas:** mostrar enlace regenerado con URL completa y copia al portapapeles ([81f2181](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/81f21817fceabff15f18e71d751b21ee0f9ca459))
* **reservas:** resalta la opcion seleccionada en los selectores publicos ([d303e10](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d303e10428779520953292ad8accda0b6cda0f2a))
* **reservas:** resalta la opcion seleccionada en los selectores publicos ([d2558ef](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d2558ef6b939e93147df3b7be350f65418f8d7cb))
* **reservas:** separar qué incluye y qué no incluye en secciones propias ([cf2cc29](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/cf2cc299936e91b866709ddbc0a2cf902b5ddd87))
* **reservas:** separar qué incluye y qué no incluye en secciones propias ([dae6457](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/dae6457203d782ebe5fad4abdff6e71a42b0cd41))
* **salidas:** muestra las tarifas por categoría en el detalle de salida ([4dd244c](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/4dd244c8e39a5b1f9563945b205ab2acb0b7c809))
* **tours:** admite overrides y activación al duplicar un tour ([3653426](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/365342680ed503414d36d54285475b2a724cf1b4))
* **tours:** cenas de viaje en admin y formulario público ([d5a571f](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d5a571f967bce0c1d1343029681760fc4c5a32e6))
* **tours:** cenas de viaje en admin y formulario público ([8dc28ed](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/8dc28edb7c6e0f495990f8193d67b6a709a0535c))
* **tours:** comidas por día agrupadas en el formulario público ([f0703e8](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/f0703e849b1afa66b504e6d8c613aec0ba2b0d86))
* **tours:** comidas por día agrupadas en el formulario público ([e7c437f](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/e7c437f3297ad629c759096ff9cafaeb8cc013db))
* **tours:** comidas por día en el constructor de formularios ([07fd55d](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/07fd55dbe051b573098f884dc0debbcbe2099ef4))
* **tours:** comidas por día en el constructor de formularios ([1b9e4de](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/1b9e4de2548064bacf2839e133f56bc2bfbd09d5))


### Bug Fixes

* **config:** campo emite name para que FormData funcione en formularios ([86a45ab](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/86a45ab0ba74c1bedfdc77fa0356fbdde1e78bab))
* **config:** FormData sin name rompia todos los formularios de configuración ([816b872](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/816b872026bd57e67a85c574c6475fb456abf740))
* **registro:** errores de paso navegables al campo exacto y guardado sin fallos silenciosos ([af94e7a](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/af94e7a2d5d82948cded9d485b4d312642a32778))
* **registro:** errores navegables al campo exacto y guardado sin fallos silenciosos ([0bb699f](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/0bb699fb9322084ec3d20f0a3213cb68d21d2297))
* **registro:** reflejar respuestas guardadas en los pasajeros de la caché ([1d74755](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/1d7475595658f169eb27bccd8d4959c7b499f7e2))
* **registro:** respuestas en caché tras guardar + feat(reservas): enlace regenerado copiable ([b28b75c](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/b28b75c46492dcb08c4028284e505c29cd7fd49f))
* **reservas:** evita reenviar la foto del documento en guardados duplicados ([ac70a6e](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/ac70a6e629e740347e21ac6567c987cadc08856e))
* **reservas:** evita reenviar la foto del documento en guardados duplicados ([c3ca05b](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/c3ca05bb3f072aac93277fcfac4c5e311db7dbf5))
* **reservas:** muestra estado de carga en Continuar y limita espera de red ([d4dc4cc](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d4dc4ccdcf6e4e5096eebfa84312381a9522229a))
* **reservas:** muestra estado de carga en Continuar y limita espera de red ([474149e](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/474149e08ae2e2fc965d0d139033e073bb183e71))
* **reservas:** reactiva la cola de guardado tras un drenaje vacío ([bb64732](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/bb64732639aff1923364f46d6d0816413601ae80))
* **reservas:** reactiva la cola de guardado tras un drenaje vacío ([aa7d808](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/aa7d80844d223fbceba28a1cc073813b247fe98e))
* **tours:** cenas de viaje para fin de semana y multi día ([63bc483](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/63bc483119bc44a4c32c61bc39e7b0b3bd3fe9ce))
* **tours:** cenas de viaje para fin de semana y multi día ([fe250b8](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/fe250b82f43e48933c8079197aa29afc2591995c))
* **tours:** permite publicar salidas en borrador desde la ficha del tour ([701caaf](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/701caaf190151c6224707987519e9a8cc424ec0a))
* **tours:** permite publicar salidas en borrador desde la ficha del tour ([4a4abf1](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/4a4abf17df38c6661e13d28a45496073166cd579))


### Performance Improvements

* **reservas:** carga fechas sólo al elegir tour y agrega staleTime ([5d32b48](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5d32b48252fe617865d2759067b9dd1d0e351a59))
* **reservas:** carga fechas sólo al elegir tour y agrega staleTime ([4de513c](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/4de513c9be07a15ae42e023f143466579d1afcc2))

## [1.3.0](https://github.com/Jazz09A/ruta-clara-travel-vouchers/compare/v1.2.0...v1.3.0) (2026-12-10)


### Features

* **usuarios:** gestión real de usuarios y cambio de contraseña obligatorio ([508f8d9](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/508f8d9fe5ef8497e74a430dcf311507fd889413))
* **usuarios:** gestión real de usuarios y cambio de contraseña obligatorio ([4e37f6d](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/4e37f6d0d420b0ec414346dae8b90bf91f24267e))


### Performance Improvements

* **build:** manualChunks de vendor, limpieza bun y healthcheck real en CD (Fase 3) ([5bda163](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5bda1633d4aaeea5ab0b20d8ad107f7b3d08e75a))
* **build:** manualChunks de vendor, limpieza de artefactos y healthcheck real en CD ([d6a4de1](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d6a4de1a45131259f9529b54d52b371cae40e9b0))
* Fase 1 auditoría de navegación (preload, pending UI, staleTime, toaster único, fonts) ([9195ffb](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/9195ffbfd51a6f82b065a2a9d069fc04ebc6caf7))
* Fase 3 auditoría (manualChunks vendor, limpieza bun, healthcheck CD) ([527b119](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/527b1192dfdb4c60470363e9f38819fd4814b49f))
* **navegacion:** precarga de rutas, pending UI y staleTime (Fase 1 auditoría) ([d089c27](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d089c27ebbe5a4512730bc522c9c6f48f75c75f4))
* **navegacion:** precarga rutas al detectar intención y evita refetch redundante ([8242b42](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/8242b42cab65abe02940d0bf767f635fa49a9ded))

## [1.2.0](https://github.com/Jazz09A/ruta-clara-travel-vouchers/compare/v1.1.0...v1.2.0) (2026-12-08)


### Features

* **admin:** pestaña de logs internos en auditoría ([210e8a0](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/210e8a0f42bb3d59b3f4c7b7cadf00a051f3af74))
* **admin:** pestaña de logs internos en auditoría ([6cb7033](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/6cb7033bf1ff92653ea4a89f7afdb6dd61c40d29))
* **admin:** skeletons, buscadores y apartados de salidas/tours pasados ([5d2b342](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5d2b342240e9005269ab91ebfd1e30a8e6e7c2a5))
* **auditoria:** pestaña Correos con logs de envíos para superadmin ([065a8ba](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/065a8bafdab23516139e202aaa03f0b41898a9cd))
* **frontend:** configuración editable de hold, enlace y WhatsApp; RESERVA_EXPIRADA; validarHold en publico/reservas; whatsappAgencia helper; guardarOpcional; normalizarWhatsapp ([a202f25](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/a202f25e2931025bccb03e627bb7f19743f87b0c))
* **publica:** oculta la verificación OTP cuando el correo está off ([a43281b](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/a43281bc10c34078412dedba0ab34f8bc857ef97))
* **publica:** oculta OTP cuando el correo está deshabilitado ([af46f17](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/af46f17986dce30ea71be8f08526fe340d2176eb))
* **publica:** verificación OTP del correo del titular ([1532e2f](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/1532e2fbe7f1d5b15e02e6cdc81251d0bb4a8860))
* **reservas:** alerta de cumpleaños y filtros avanzados ([686c615](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/686c6154da5bba7dd5c055d7b49a8a44070ea1f9))
* **reservas:** fecha de nacimiento visible en tarjeta de pasajero ([5b38f2f](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5b38f2f5aa0c3d9905799f005d114fcdaf4a85e5))
* **reservas:** hereda verificacion OTP del correo entre reservas ([fc0e77e](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/fc0e77ee491c16e51498ac2991b7389248597e60))
* **voucher:** barra de progreso con aviso WebSocket y sin envío por WhatsApp/correo ([5b216bd](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5b216bdb05fd2e9112e48a80ef307f4ffa2deda2))


### Bug Fixes

* **admin:** migra las páginas al contrato paginado del backend ([7f4d61d](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/7f4d61dc2464176aff6963b36ce554b8c537d917))
* **admin:** migra las páginas al contrato paginado del backend ([c7d37d4](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/c7d37d42d888121024658bf16aa29cac56628a54))
* **ci:** normaliza respuesta paginada de tours en el cliente ([ce5fe43](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/ce5fe4312576ad6c81090c9f03b4f6cca84f9e35))
* **ci:** normaliza tours paginados y estabiliza e2e de firma ([e03a0a3](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/e03a0a347ffbfe6b8db865a7d4526b00ff6ead3e))
* **ci:** usa correo único por proyecto en e2e de reserva ([5f3b60e](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5f3b60e48b942904e4cf281716a6cdc121fa26b2))
* **tours:** conserva el foco y permite texto multilínea en el itinerario ([9a2aa60](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/9a2aa60fc4ec9dad39c460fea8dc80db6d6c203b))

## [1.1.0](https://github.com/Jazz09A/ruta-clara-travel-vouchers/compare/v1.0.0...v1.1.0) (2026-12-01)


### Features

* adjust voucher to show only total, payments in comprobante separado ([43ea947](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/43ea947e371559943531c18d3b3945f027192a24))
* **auth:** onboarding del primer administrador (/admin/setup) ([f39b21f](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/f39b21fd0b50b2c64c0fabfc3611d59423b50e26))
* **auth:** onboarding del primer administrador en /admin/setup ([2707944](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/270794403912f90c7eec30ba1ec09a2fae1229a7))
* **auth:** rol Administrador (AD) en el panel ([d0a1e40](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d0a1e409d882c8cfb79640b698d9949b8d6b3ca5))
* **auth:** rol Administrador (AD) en el panel ([d818b13](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/d818b1357cbe22570a90670bdf6f0c06cc11c582))
* **brand:** rebranding a Escapate Tours con logo oficial ([557670b](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/557670b35977a0aa38f85eaa38804eddc3a15ad8))
* implement Ruta Clara plan (1/5 WhatsApp hour notice, 2/5 voucher on signing, 3/5 0% cancellation, 4/5 breakfast flavors, 5/5 payment at link creation) ([1f2c9f6](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/1f2c9f65e149f9f3e1624cfad24bc8a723a0ab5c))
* **pagos:** comprobante por abono, tope de pago y desayuno único ([a44733b](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/a44733bb533beeca8cea9dc838f7d744811939d3))
* puntos de salida por pasajero, desayuno y correcciones de voucher ([393cada](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/393cada10d9b22bceb0bb38b75c3c3d7bf9865f3))
* **reportes:** describe detalle por pasajero en exportación de cocina ([e5e01e2](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/e5e01e22909ab9b90a8d7db03b145ac60b08389f))
* **reservas:** puntos de salida por pasajero, desayuno y correcciones de voucher ([5e289c4](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/5e289c4e477246e2862a704e77cce06214684d3f))
* **voucher:** recortar firma escaneada y aumentar tamaño en voucher ([2c31238](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/2c312383335bd23c4895ab067397f11487983f14))


### Bug Fixes

* **ci:** preset node-server en el CD y ssh por el puerto 2222 ([ba44369](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/ba443692d582c921f3791664d836fa82dcbe3214))
* **config:** botón Guardar firma no hacía nada tras drag & drop ([3ec3725](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/3ec372526e5542a0048c900655e79bf68d4afc2c))
* **config:** guardar firma de empresa fallaba tras arrastrar la imagen ([8d5d3e8](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/8d5d3e8f3de51fad067efad21e3a6b0474200471))
* **reserva:** mostrar errores de validación por campo y scroll animado ([157c774](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/157c7747af941220fe0cd4f2dada4dc93061f688))
* **reservas:** auto-selección de ciudad activa + e2e y CI alineados ([60ed3b8](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/60ed3b8e5f3b1d4d7b00abc74be4a9d46e4a1005))


### Performance Improvements

* **sesion:** refresh de token compartido entre pestañas + lazy en imágenes ([3fe409e](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/3fe409ed4084917ffab4c079d8c160556b0de2e6))
* **sesion:** refresh de token compartido entre pestañas + lazy en imágenes ([a73c4a2](https://github.com/Jazz09A/ruta-clara-travel-vouchers/commit/a73c4a2bbbe5564265c254e0002009e6ada435fa))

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
