#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
#  Instalador de una sola vez — Bot de Stickers con Sonido
#  Para Termux (Android). Deja el bot listo para arrancar.
# ============================================================

# >>> EDITAR AQUÍ: la dirección de TU repositorio <<<
REPO_URL="https://github.com/edrickaltamira-jpg/bot-stickers-audio.git"

set -e
cd "$HOME"

echo "==> Actualizando Termux e instalando lo necesario..."
pkg update -y
pkg install -y nodejs ffmpeg python git

echo "==> Instalando yt-dlp (para #descargar y los enlaces)..."
pip install -U yt-dlp || pkg install -y yt-dlp

REPO_DIR="$(basename "$REPO_URL" .git)"

if [ -d "$REPO_DIR" ]; then
  echo "==> La carpeta $REPO_DIR ya existe; entrando..."
  cd "$REPO_DIR"
else
  echo "==> Descargando tu repositorio..."
  git clone "$REPO_URL"
  cd "$REPO_DIR"
fi

echo "==> Instalando dependencias del bot..."
npm install

echo ""
echo "============================================================"
echo " ¡Listo! El bot quedó instalado en ~/$REPO_DIR"
echo ""
echo " Para encenderlo:"
echo "   cd ~/$REPO_DIR && bash start.sh"
echo ""
echo " La primera vez te pedirá tu número para darte el código"
echo " de vinculación (WhatsApp > Dispositivos vinculados >"
echo " Vincular con número de teléfono)."
echo "============================================================"
