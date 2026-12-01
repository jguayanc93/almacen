# Despliegue en el servidor (Ubuntu + pm2, puerto 3006)

La app es un solo proceso de Node.js (Express + Socket.IO) que se conecta a SQL Server.
No necesita wkhtmltopdf, Chrome ni compiladores: la hoja de picking se imprime desde el navegador.

## Requisitos

- Node.js 20 (el servidor tiene 20.16) y pm2.
- Acceso desde el servidor a SQL Server (192.168.1.101) con un usuario que pueda leer las tablas del ERP
  y leer/escribir las tablas `tbl01_api_*` y ejecutar los SP `jc_*`.
- Puerto **3006** abierto para las PCs del almacén.

## Instalación

```bash
cd /ruta/de/las/apps
git clone https://github.com/jguayanc93/almacen.git almacen
cd almacen
git checkout main              # o la rama que se vaya a publicar
npm ci --omit=dev              # instala exactamente las versiones probadas (package-lock.json)
cp .env.example .env
nano .env                      # ver la sección siguiente
```

### `.env` de producción

```ini
DB_SERVER=192.168.1.101
DB_NAME=bdnava01
DB_USER=...
DB_PASSWORD=...
PORT=3006
ADMINISTRADORES=jc,CARLOS,jsantos,LUIS
```

- `ADMINISTRADORES`: usuarios (campo `usuario` de `tbl01_api_almacen_usuarios`) que pueden entrar a
  Rutas de clientes, Modificar despacho, Retirar documento y Usuarios de almacén. Cada una pide el
  número de trabajador al entrar; el acceso se cierra al ir a otra pantalla o cambiar de pestaña.
  Buscar documento queda libre (solo consulta).
- Con `DB_NAME=bdnava01` la pantalla de Inicio muestra **Producción**; con otra base muestra **Pruebas**.
- Se recomienda un usuario de SQL Server propio para la app (no `sa`) y cambiar la contraseña de `sa`:
  la anterior quedó en el historial de git.

### Salida de prueba (simulación con la base bdnava08)

Para la simulación con los operarios se usa la base de pruebas: en el `.env` va `DB_NAME=bdnava08`
(el resto igual). Inicio muestra **Pruebas · bdnava08**. Cuando se pase a producción: cambiar a
`DB_NAME=bdnava01` y `pm2 restart almacen`.

La base de pruebas ya tiene cargado un día con mucho movimiento (160 documentos reales en todas las
pantallas y en distintos pasos del flujo). Para armarlo o quitarlo:

```bash
npm run datos:prueba             # programa ~160 facturas y las avanza en el flujo (o: npm run datos:prueba -- 250)
npm run datos:prueba -- --quitar # quita lo que creó y restaura las rutas que asignó
```

Lo creado se anota en `registros/datos-de-prueba.json` de la máquina donde se corrió: `--quitar` se corre
en esa misma máquina. El script se niega a correr contra producción.

## Primera puesta en marcha (reemplaza a la versión anterior en el 3006)

```bash
pm2 list                           # identificar el proceso que hoy usa el puerto 3006
pm2 stop <proceso-anterior>        # lo detiene; NO lo borre: es la vuelta atrás
pm2 start ecosystem.config.js      # arranca "almacen" (una sola instancia)
pm2 logs almacen --lines 20        # debe decir: [almacen] servidor en http://localhost:3006/
pm2 save                           # recordar los procesos al reiniciar el servidor
```

Si pm2 aún no arranca solo con el servidor: `pm2 startup` (y ejecutar el comando que muestra) y luego `pm2 save`.

**Importante:** una sola instancia. No usar `pm2 start -i max` ni modo cluster: la sincronización entre
equipos vive en la memoria del proceso.

### Verificación (5 minutos, con dos PCs)

1. Abrir `http://<servidor>:3006/` → Inicio muestra **Producción · bdnava01** y "Conectado".
2. En dos PCs abrir la misma zona (p. ej. Zona Desconocido): imprimir en una y ver que la otra se
   actualiza sola en menos de un segundo.
3. Imprimir una hoja de picking (sale la hoja con código de barras).
4. Hacer un checking y verlo aparecer en Despacho.
5. Opciones → Buscar documento: abrir uno y revisar su recorrido.

Las PCs que tenían guardado `http://<servidor>:3006/v2/` llegan solas a la nueva dirección.

### Volver atrás (si algo falla)

```bash
pm2 stop almacen
pm2 start <proceso-anterior>
```

Ambas versiones usan las mismas tablas y SP: no hay que migrar ni restaurar datos.
Lo único: los documentos retirados desde la app nueva vuelven a verse en la versión anterior.

Cuando la app nueva lleve unos días estable: `pm2 delete <proceso-anterior>` y `pm2 save`.

## Actualizar a una versión nueva

```bash
cd /ruta/de/las/apps/almacen
git pull
npm ci --omit=dev
pm2 reload almacen
```

El CSS ya va compilado en `public/css/app.css`: no hay que compilar nada en el servidor.

## Operación diaria

| Qué | Cómo |
|---|---|
| Ver el log | `pm2 logs almacen` (cada acción queda registrada: impreso, checking, embalado, retiros…) |
| Reiniciar | `pm2 restart almacen` (los equipos se reconectan solos) |
| Estado / memoria | `pm2 status` |
| Acciones administrativas | `registros/administracion.log`: quién retiró un documento, cambió una salida, asignó rutas o modificó usuarios, con el motivo (nunca claves) |

Para que el log de pm2 no crezca sin límite: `pm2 install pm2-logrotate`.

## Desarrollo y pruebas (PC de desarrollo, no en el servidor)

```bash
npm install              # incluye las herramientas de prueba (puppeteer, socket.io-client)
npm run demo             # app contra la base de pruebas (se niega a usar bdnava01)
npm test                 # pruebas de servidor y en navegador contra la base de pruebas
npm run prueba:carga     # 90 equipos simulados + 4 navegadores (≈2 min)
npm run prueba:sincronizacion   # 50 PCs simuladas + 3 Chrome con 15 ventanas/pestañas: tras cada etapa
                                # TODAS deben mostrar exactamente lo mismo que la base (≈2 min; -- 80 para 80 PCs)
npm run css              # recompilar estilos si se cambian clases en public/ o src/estilos/
```

Las pruebas crean datos temporales en la base de pruebas (facturas, un usuario, una ruta) y los
borran al terminar. Se niegan a correr contra producción.
