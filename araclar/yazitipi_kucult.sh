#!/bin/sh
# DejaVu Sans yazı tiplerini Türkçe ve sık kullanılan işaretlere küçültür (lib/DejaVuSans-TR.ttf, lib/DejaVuSans-Bold-TR.ttf).
# Kaşe, sayfa numarası ve filigran yazıları PDF'e bu yazı tipleriyle gömülür (pdf-lib'in Helvetica'sı İ, ş, ğ yazamaz).
# Gerekenler: fontTools (pip install fonttools) ve DejaVu Sans 2.37 TTF dosyaları (dejavu-fonts.github.io).
# Kullanım: sh araclar/yazitipi_kucult.sh <DejaVuSans.ttf> <DejaVuSans-Bold.ttf>
set -e
KOK=$(cd "$(dirname "$0")/.." && pwd)
ARALIK='U+0020-007E,U+00A0-017F,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+20BA,U+20AC,U+2116,U+2713,U+2717'
kucult() {
  pyftsubset "$1" --unicodes="$ARALIK" --layout-features='kern,liga' --no-hinting --desubroutinize --output-file="$2"
  echo "$2 · $(wc -c < "$2") bayt"
}
kucult "$1" "$KOK/lib/DejaVuSans-TR.ttf"
kucult "$2" "$KOK/lib/DejaVuSans-Bold-TR.ttf"
