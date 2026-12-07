# 🎵 Bot de Stickers con Sonido para WhatsApp

Bot personal para WhatsApp que corre en **Termux** (Android) y crea stickers — incluidos **stickers con sonido** que suenan al tocarlos — además de varias utilidades extra.

Basado en [BotStickers](https://github.com/opgbl/BotStickers) de **opgbl** (licencia MIT), con plugins personalizados agregados.

## ✨ Qué hace

- **Stickers normales y con sonido** desde fotos, videos y enlaces (TikTok, YouTube, Facebook, X, Instagram, Pinterest).
- **Flujo cuadrado** (sticker que llena todo el cuadro): `#descargar` → `#recortar` → `#sticker`.
- **`#audio`** — saca el sonido de un sticker con sonido o de un video y lo devuelve como **MP3** descargable.
- **`#pegar` / `#copiar`** — guarda un audio (nota de voz, MP3) y pégalo en una foto o video para crear un sticker con ese sonido.
- **`#fotoaudio`** — foto + nota de voz en un solo paso = sticker fijo con sonido (el audio se recorta a 10 segundos).
- **Extras:** `#mex` (palabras mexicanas → peruanas), `#dolar` (dólares ⇄ soles con el tipo de cambio del día), `#yape` (nota de voz estilo Yape con nombre y monto).

## 📋 Comandos

### Stickers
| Comando | Qué hace |
|---|---|
| `#s` | Sticker desde una foto o video (respondiendo al mensaje). Con `#s "texto"` agrega texto. |
| `#s <enlace>` | Sticker desde un enlace de video. Con `#s <enlace> completo`, sin recortar. |
| `#sticker` | Sticker **con sonido** desde un video o enlace. |
| `#recortar` | Recorta un video a cuadrado (1:1). Modos: `#recortar barras`, `#recortar blur`. |
| `#toimg` | Convierte un sticker en imagen. |
| `#tomp4` | Convierte un sticker animado en video. |
| `#s-name "paquete" "autor"` | Cambia el nombre del paquete y el autor de los stickers. |

### Plugins personalizados
| Comando | Qué hace |
|---|---|
| `#descargar <enlace>` | Descarga el video del enlace y lo envía al chat (alias: `#dl`, `#video`, `#descarga`). |
| `#audio` | Respondiendo a un sticker con sonido o a un video, devuelve su audio en MP3 (alias: `#extraer`, `#sacaraudio`). |
| `#guardaraudio` / `#copiar` | Respondiendo a un audio, lo guarda como tu audio para pegar. |
| `#pegar` | Respondiendo a una foto o video, crea un sticker con tu audio guardado. |
| `#fotoaudio` | Responde a una nota de voz con una foto con este pie (o al revés): sticker fijo con sonido, audio recortado a 10 s (alias: `#foto_audio`, `#fotovoz`). |
| `#mex <palabra>` | Equivalente peruano de una palabra mexicana. `#mex lista` muestra todas. |
| `#dolar 2500` | Convierte dólares a soles. `#dolar 100 soles` convierte soles a dólares (alias: `#dollar`, `#usd`). |
| `#yape Nombre Monto` | Nota de voz estilo Yape: «Recibiste un pago de…». Ej.: `#yape Jorge 50`. |

### Solo el dueño
| Comando | Qué hace |
|---|---|
| `#menu` / `#menu-owner` | Menú de comandos / menú del dueño. |
| `#grupos on/off` | Permite o bloquea el bot en grupos. |
| `#permitir` / `#quitar` | Autoriza o retira el grupo actual. |
| `#listagrupos` | Lista los grupos autorizados. |
| `#privado on/off` | Permite o bloquea comandos en chats privados. |
| `#limite on/off` | Activa el límite de uso por persona. |
| `#paquete <nombre>` | Nombre del paquete de stickers. |
| `#duracion <seg>` | Duración máxima de los stickers con sonido. |

## 📲 Instalación en Termux

1. Instala **Termux** (desde F-Droid o GitHub, no desde Play Store).
2. Descarga este repositorio en tu celular (botón **Code → Download ZIP** en GitHub, o con `git clone`).
3. Abre Termux y ejecuta el instalador:

```bash
bash instalar.sh
```

El instalador actualiza Termux, instala Node.js, ffmpeg, Python y git, instala **yt-dlp** y las dependencias del bot. Solo hay que correrlo **una vez**.

> Si clonaste el repo con otro nombre o lo subes a tu propia cuenta, edita la línea `REPO_URL` al inicio de `instalar.sh`.

**Requisitos:** Node.js ≥ 22 (el instalador trae el actual de Termux), ffmpeg y yt-dlp.

## ▶️ Encender y vincular

```bash
cd botstickers && bash start.sh
```

- Si pregunta por actualizaciones, responde **sí**: conserva tu sesión y tu configuración.
- La **primera vez** (o si se pierde la sesión) el bot pide tu número y te da un **código de vinculación**: en WhatsApp ve a **Dispositivos vinculados → Vincular un dispositivo → Vincular con número de teléfono** e ingrésalo.
- Cuando salga **«Bot Conectado»**, ya está funcionando. El bot se recupera solo de caídas de conexión (error 428).
- Consejo: en los ajustes de Android, deja la batería de Termux en **Sin restricciones** para que no lo apague.

## 🙏 Créditos

- Bot base: [BotStickers](https://github.com/opgbl/BotStickers) de **opgbl** — licencia **MIT** (ver `LICENSE`).
- Plugins personalizados (`#descargar`, `#audio`, `#pegar`/`#copiar`, `#fotoaudio`, `#mex`, `#dolar`, `#yape`) agregados sobre esa base.
- Usa la librería [Baileys](https://github.com/WhiskeySockets/Baileys) para conectarse a WhatsApp.
